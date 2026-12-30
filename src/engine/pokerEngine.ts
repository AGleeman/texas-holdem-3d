import {
  BODY_PART_CHIP_VALUES,
  BODY_PART_LABELS,
  BODY_PART_REDEEM_COSTS,
  BODY_PART_SEQUENCE,
  HOLD_POSE_LABELS,
  computeBribeZoneWidth,
  createFullBodyParts,
  getBodyPartChipValue,
  getBodyPartRedeemCost,
  getBossReturnStyle,
  getCheatTwitchProfile,
  getHoldPose,
  getNextBodyPart,
  getNextRedeemPart,
  getQteDifficulty,
  getRedeemableParts,
  getVisionState,
  loseNextBodyPart,
} from './bodyParts.js';
import {
  createDeck,
  evaluateBestHand,
  formatCard,
  scoreCardAttractiveness,
  shuffleDeck,
} from './pokerEval.js';
import {
  COCKTAIL_DURATION_MS,
  SPIRIT_DURATION_MS,
  WAITER_DELIVERY_MS,
  getCocktailDrink,
  getDefaultSeatAppearance,
  getPropItem,
  getSpiritDrink,
  isValidHexColor,
  pickRandomSpirit,
  scaleTableChipPrice,
} from './items.js';
import { pickRandomBotPersona } from './botAi.js';
import type {
  BetActionType,
  BodyPartKey,
  BribeRewardType,
  Card,
  ClientRoomView,
  ClientSeatView,
  EngineResult,
  LobbyMember,
  ObjectionResultEvent,
  PotSlice,
  PropItemId,
  PropThrowEvent,
  RoomConfig,
  RoomState,
  SeatPlayer,
  ShowdownSummary,
  ShowdownWinner,
  AiCatchLevel,
  WaiterDeliveryEvent,
} from './types.js';

export const MAX_SEATS = 10;
export const SWAP_CANDIDATE_COUNT = 12;
export const CARRYOVER_PROFIT_RATE = 0.5;

export const DEFAULT_ROOM_CONFIG: RoomConfig = {
  roomName: '',
  startingChips: 1000,
  smallBlind: 10,
  bigBlind: 20,
  allowCheating: true,
  allowBotCheating: false,
  durationMinutes: 0,
  autoDeal: false,
  turnTimeoutSeconds: 0,
  persistent: false,
  aiCatchLevel: 'medium',
  maxCarryoverRatio: 0.5,
  paused: false,
  botRotateMinutes: 0,
};

function normalizeBotRotateMinutes(raw: unknown): number {
  const num = Math.floor(Number(raw));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.max(1, Math.min(240, num));
}

function normalizeAiCatchLevel(raw: unknown): AiCatchLevel {
  if (raw === 'low' || raw === 'medium' || raw === 'high') return raw;
  return 'medium';
}

function normalizeMaxCarryoverRatio(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0.5;
  return Math.max(0, Math.min(1, Number(num.toFixed(2))));
}

export function getMaxCarryoverChips(
  config: Pick<RoomConfig, 'startingChips' | 'maxCarryoverRatio'>
): number {
  const base = Math.max(0, Math.floor(Number(config.startingChips) || 0));
  return Math.max(0, Math.floor(base * normalizeMaxCarryoverRatio(config.maxCarryoverRatio)));
}

export function computeCarryoverBank(
  seat: Pick<SeatPlayer, 'chips' | 'baseStartingChips' | 'initialChips' | 'exchangedChips' | 'carryoverChips'>,
  maxCarryoverRatio = 0.5
): number {
  const baseBuyIn = seat.baseStartingChips ?? seat.initialChips ?? 0;
  const exchanged = seat.exchangedChips || 0;
  const carriedIn = Math.max(0, Math.floor(seat.carryoverChips || 0));
  const netProfit = (seat.chips || 0) - ((seat.initialChips || baseBuyIn) + exchanged);
  const rawKept =
    netProfit >= 0
      ? carriedIn + Math.floor(netProfit * CARRYOVER_PROFIT_RATE)
      : Math.max(0, carriedIn + netProfit);
  const cap = Math.max(0, Math.floor(baseBuyIn * normalizeMaxCarryoverRatio(maxCarryoverRatio)));
  return Math.max(0, Math.min(cap, rawKept));
}

let seqCounter = 1;
function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${(seqCounter++).toString(36)}`;
}

function appendLog(state: RoomState, text: string, now: number = Date.now()): void {
  state.logs.push({ id: state.nextLogId++, text, timestamp: now });
  if (state.logs.length > 60) {
    state.logs.splice(0, state.logs.length - 60);
  }
  state.updatedAt = now;
}

export function seatLabel(seatIndex: number): string {
  return `#${seatIndex + 1}`;
}

export function createRoomState(
  roomCode: string,
  hostPlayerId: string,
  hostName: string,
  partialConfig?: Partial<RoomConfig>
): RoomState {
  const now = Date.now();
  const rawChips = partialConfig?.startingChips !== undefined
    ? Math.max(100, Math.min(100000, Math.floor(Number(partialConfig.startingChips))))
    : DEFAULT_ROOM_CONFIG.startingChips;
  const startingChips = Number.isFinite(rawChips) ? rawChips : DEFAULT_ROOM_CONFIG.startingChips;
  const defaultSb = Math.max(1, Math.round(startingChips / 100));
  const smallBlind =
    partialConfig?.smallBlind !== undefined
      ? Math.max(1, Math.floor(Number(partialConfig.smallBlind)))
      : defaultSb;
  const bigBlind =
    partialConfig?.bigBlind !== undefined
      ? Math.max(smallBlind * 2, Math.floor(Number(partialConfig.bigBlind)))
      : smallBlind * 2;
  const rawDuration =
    partialConfig?.durationMinutes !== undefined
      ? Math.floor(Number(partialConfig.durationMinutes))
      : DEFAULT_ROOM_CONFIG.durationMinutes;
  const durationMinutes =
    Number.isFinite(rawDuration) && rawDuration > 0
      ? Math.max(5, Math.min(720, rawDuration))
      : 0;
  const autoDeal = Boolean(partialConfig?.autoDeal ?? DEFAULT_ROOM_CONFIG.autoDeal);
  const rawTurnTimeout =
    partialConfig?.turnTimeoutSeconds !== undefined
      ? Math.floor(Number(partialConfig.turnTimeoutSeconds))
      : DEFAULT_ROOM_CONFIG.turnTimeoutSeconds;
  const turnTimeoutSeconds =
    Number.isFinite(rawTurnTimeout) && rawTurnTimeout > 0
      ? Math.max(5, Math.min(300, rawTurnTimeout))
      : 0;
  const cleanHostName = sanitizeName(hostName);
  const roomName = sanitizeRoomName(partialConfig?.roomName, cleanHostName);
  const persistent = Boolean(partialConfig?.persistent ?? DEFAULT_ROOM_CONFIG.persistent);
  const aiCatchLevel = normalizeAiCatchLevel(partialConfig?.aiCatchLevel);
  const maxCarryoverRatio =
    partialConfig?.maxCarryoverRatio !== undefined
      ? normalizeMaxCarryoverRatio(partialConfig.maxCarryoverRatio)
      : DEFAULT_ROOM_CONFIG.maxCarryoverRatio;
  const botRotateMinutes =
    partialConfig?.botRotateMinutes !== undefined
      ? normalizeBotRotateMinutes(partialConfig.botRotateMinutes)
      : persistent
      ? 15
      : 0;
  const config: RoomConfig = {
    roomName,
    startingChips,
    smallBlind,
    bigBlind,
    allowCheating: partialConfig?.allowCheating ?? DEFAULT_ROOM_CONFIG.allowCheating,
    allowBotCheating: partialConfig?.allowBotCheating ?? DEFAULT_ROOM_CONFIG.allowBotCheating,
    durationMinutes,
    autoDeal,
    turnTimeoutSeconds,
    persistent,
    aiCatchLevel,
    maxCarryoverRatio,
    paused: Boolean(partialConfig?.paused ?? false),
    botRotateMinutes,
  };
  const state: RoomState = {
    roomCode,
    roomName,
    hostPlayerId,
    config,
    street: 'WAITING',
    handNumber: 0,
    dealerSeatIndex: -1,
    smallBlindSeatIndex: -1,
    bigBlindSeatIndex: -1,
    currentTurnSeatIndex: null,
    currentBet: 0,
    minRaise: config.bigBlind,
    pot: 0,
    deadPotContribution: 0,
    communityCards: [],
    riggedCommunityQueue: [],
    riggedCardOwnerSeat: null,
    streetBribes: [],
    deck: [],
    seats: Array.from({ length: MAX_SEATS }, () => null),
    members: {
      [hostPlayerId]: {
        playerId: hostPlayerId,
        name: cleanHostName,
        connected: true,
        seatIndex: null,
      },
    },
    lastShowdown: null,
    lastObjection: null,
    gameOverReason: null,
    logs: [],
    nextLogId: 1,
    createdAt: now,
    updatedAt: now,
    expiresAt: durationMinutes > 0 ? now + durationMinutes * 60_000 : null,
    autoDealAt: null,
    turnDeadlineAt: null,
    turnSeq: 0,
    lastBotRotateAt: now,
  };
  appendLog(state, `${state.members[hostPlayerId].name} 创建了房间 ${roomCode}`, now);
  return state;
}

function sanitizeName(name: string): string {
  const trimmed = (name || '').trim().slice(0, 14);
  return trimmed || '无名火柴人';
}

function sanitizeRoomName(raw: unknown, fallbackHostName: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim().slice(0, 20) : '';
  return trimmed || `${fallbackHostName}的牌局`;
}

export function findPlayerSeat(state: RoomState, playerId: string): SeatPlayer | null {
  for (const s of state.seats) {
    if (s && s.playerId === playerId) return s;
  }
  return null;
}

export function getOccupiedSeats(state: RoomState): SeatPlayer[] {
  const list: SeatPlayer[] = [];
  for (const s of state.seats) {
    if (s) list.push(s);
  }
  return list;
}

function getNextOccupiedSeatIndex(
  state: RoomState,
  fromSeat: number,
  predicate: (p: SeatPlayer) => boolean
): number | null {
  for (let offset = 1; offset <= MAX_SEATS; offset++) {
    const idx = (fromSeat + offset + MAX_SEATS) % MAX_SEATS;
    const p = state.seats[idx];
    if (p && predicate(p)) return idx;
  }
  return null;
}

export function isRoomExpired(state: RoomState, now: number = Date.now()): boolean {
  return state.expiresAt !== null && now >= state.expiresAt;
}

export function closeExpiredRoom(state: RoomState, now: number = Date.now()): boolean {
  if (!isRoomExpired(state, now)) return false;
  if (isHandInProgress(state) || state.street === 'GAME_OVER') return false;
  state.street = 'GAME_OVER';
  state.currentTurnSeatIndex = null;
  state.autoDealAt = null;
  state.turnDeadlineAt = null;
  state.gameOverReason = '本场限时牌局时间已到，已自动封桌结算！';
  appendLog(state, state.gameOverReason, now);
  return true;
}

export function countDealEligiblePlayers(state: RoomState): number {
  return getOccupiedSeats(state).filter(
    (p) =>
      !p.dead &&
      !p.bossAway &&
      (p.isBot || p.connected) &&
      (p.chips > 0 || (p.isBot && getNextBodyPart(p.bodyParts) !== null))
  ).length;
}

export function hasHumanAwaitingWashCut(state: RoomState): boolean {
  return getOccupiedSeats(state).some(
    (p) =>
      !p.isBot &&
      !p.dead &&
      !p.bossAway &&
      p.connected &&
      p.chips <= 0 &&
      getNextBodyPart(p.bodyParts) !== null
  );
}

function isHandInProgress(state: RoomState): boolean {
  return state.street !== 'WAITING' && state.street !== 'SHOWDOWN' && state.street !== 'GAME_OVER';
}

function ensureValidHost(state: RoomState): string | null {
  const members = Object.values(state.members);
  if (members.length === 0) {
    state.hostPlayerId = '';
    return null;
  }

  const prevHostId = state.hostPlayerId;
  const current = prevHostId ? state.members[prevHostId] : undefined;
  if (current && current.connected) {
    return null;
  }

  const connected = members.filter((m) => m.connected);
  let nextHost: LobbyMember | undefined;

  if (connected.length > 0) {
    const aliveSeated = connected
      .map((m) => ({ member: m, seat: findPlayerSeat(state, m.playerId) }))
      .filter((x): x is { member: LobbyMember; seat: SeatPlayer } => x.seat !== null && !x.seat.dead)
      .sort((a, b) => a.seat.seatIndex - b.seat.seatIndex);
    if (aliveSeated.length > 0) {
      nextHost = aliveSeated[0].member;
    } else {
      const anySeated = connected
        .map((m) => ({ member: m, seat: findPlayerSeat(state, m.playerId) }))
        .filter((x): x is { member: LobbyMember; seat: SeatPlayer } => x.seat !== null)
        .sort((a, b) => a.seat.seatIndex - b.seat.seatIndex);
      nextHost = anySeated.length > 0 ? anySeated[0].member : connected[0];
    }
  } else {
    nextHost = current ?? members[0];
  }

  if (nextHost && nextHost.playerId !== prevHostId) {
    state.hostPlayerId = nextHost.playerId;
    if (prevHostId) {
      appendLog(state, `原房主已离开，${nextHost.name} 自动接任新房主`);
    } else {
      appendLog(state, `${nextHost.name} 成为房主`);
    }
    return nextHost.playerId;
  }
  return null;
}

export function joinRoom(state: RoomState, playerId: string, name: string): EngineResult {
  const cleanName = sanitizeName(name);
  const existing = state.members[playerId];
  if (existing) {
    existing.connected = true;
    if (cleanName) existing.name = cleanName;
    const seat = findPlayerSeat(state, playerId);
    if (seat) {
      seat.connected = true;
      seat.name = existing.name;
    }
    ensureValidHost(state);
    state.updatedAt = Date.now();
    return { ok: true };
  }
  state.members[playerId] = {
    playerId,
    name: cleanName,
    connected: true,
    seatIndex: null,
  };
  appendLog(state, `${cleanName} 进入了房间`);
  ensureValidHost(state);
  return { ok: true };
}

export function markPlayerDisconnected(state: RoomState, playerId: string): void {
  const member = state.members[playerId];
  if (member) member.connected = false;
  const seat = findPlayerSeat(state, playerId);
  if (seat) seat.connected = false;
  ensureValidHost(state);
  state.updatedAt = Date.now();
}

export function leaveRoom(state: RoomState, playerId: string): EngineResult {
  const seat = findPlayerSeat(state, playerId);
  if (seat) {
    vacateSeat(state, playerId);
  }
  const member = state.members[playerId];
  const name = member?.name ?? '玩家';
  delete state.members[playerId];
  appendLog(state, `${name} 离开了房间`);
  ensureValidHost(state);
  return { ok: true };
}

export function sitDown(
  state: RoomState,
  playerId: string,
  seatIndex: number,
  carryoverChips = 0
): EngineResult {
  const member = state.members[playerId];
  if (!member) return { ok: false, error: '未加入房间' };
  const prevSeat = findPlayerSeat(state, playerId);
  if (prevSeat) {
    return { ok: false, error: '已打上席位烙印，只能留在原位，无法更换座位' };
  }
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= MAX_SEATS) {
    return { ok: false, error: '无效的座位编号' };
  }
  if (state.seats[seatIndex]) {
    return { ok: false, error: '该座位已有玩家' };
  }

  const roomCap = getMaxCarryoverChips(state.config);
  const bonus = Math.max(0, Math.min(roomCap, Math.floor(Number(carryoverChips) || 0)));
  const totalStart = state.config.startingChips + bonus;
  const appearance = getDefaultSeatAppearance(seatIndex);
  const player: SeatPlayer = {
    seatIndex,
    playerId,
    name: member.name,
    isBot: false,
    connected: true,
    ready: false,
    chips: totalStart,
    baseStartingChips: state.config.startingChips,
    carryoverChips: bonus,
    initialChips: totalStart,
    exchangedChips: 0,
    dead: false,
    beheaded: false,
    bodyParts: createFullBodyParts(),
    holeCards: [],
    folded: isHandInProgress(state),
    allIn: false,
    streetBet: 0,
    totalContribution: 0,
    actedThisStreet: isHandInProgress(state),
    voluntarilyActedThisHand: false,
    unpunishedCheatCount: 0,
    cheatedThisStreet: false,
    falseObjectedThisHand: false,
    peekInfo: null,
    bribeOffer: null,
    bribeSpecifyPending: false,
    pendingSpecifyAmount: 0,
    bribeRefundNotice: null,
    activeSwapSession: null,
    activeBribeSession: null,
    lastActionLabel: isHandInProgress(state) ? '观战待入局' : '',
    handsParticipated: 0,
    tableDrink: null,
    drunkEffect: null,
    bodyColor: appearance.bodyColor,
    hatColor: appearance.hatColor,
    bossAway: false,
    parked: false,
  };
  state.seats[seatIndex] = player;
  member.seatIndex = seatIndex;
  if (bonus > 0) {
    appendLog(
      state,
      `${member.name} 在 ${seatLabel(seatIndex)} 号位坐下（带入上局赢余 +${bonus} 筹码，共 ${totalStart}）`
    );
  } else {
    appendLog(state, `${member.name} 在 ${seatLabel(seatIndex)} 号位坐下`);
  }
  return { ok: true };
}

function vacateSeat(state: RoomState, playerId: string): EngineResult {
  const seat = findPlayerSeat(state, playerId);
  if (!seat) return { ok: false, error: '你尚未入座' };
  const wasActive = isHandInProgress(state) && !seat.folded && seat.holeCards.length > 0;
  const seatIdx = seat.seatIndex;
  const wasTurn = state.currentTurnSeatIndex === seatIdx;
  if (isHandInProgress(state) && seat.totalContribution > 0) {
    state.deadPotContribution += seat.totalContribution;
  }
  if (wasActive) {
    seat.folded = true;
  }
  state.seats[seatIdx] = null;
  const member = state.members[playerId];
  if (member) member.seatIndex = null;
  if (wasActive) {
    appendLog(state, `${seat.name} 中途退出 ${seatLabel(seatIdx)} 号位，视作弃牌（已投入筹码保留在底池中）`);
  } else {
    appendLog(state, `${seat.name} 离开了 ${seatLabel(seatIdx)} 号位`);
  }

  if (wasTurn) {
    state.turnSeq += 1;
  }
  if (wasActive && state.streetBribes.length > 0) {
    reconcileRiggedQueueWithStreetBribes(state);
  }
  if (wasActive || wasTurn) {
    checkHandCompletionOrAdvance(state, wasTurn ? seatIdx : null);
    autoActBossAwayTurns(state);
  }
  return { ok: true };
}

export function kickPlayer(
  state: RoomState,
  requesterId: string,
  targetSeatIndex: number
): EngineResult<{ kickedPlayerId: string; kickedName: string; isBot: boolean }> {
  if (requesterId !== state.hostPlayerId) {
    return { ok: false, error: '仅房主可踢出玩家' };
  }
  if (!Number.isInteger(targetSeatIndex) || targetSeatIndex < 0 || targetSeatIndex >= MAX_SEATS) {
    return { ok: false, error: '无效的座位编号' };
  }
  const target = state.seats[targetSeatIndex];
  if (!target) return { ok: false, error: '该座位空着' };
  if (target.playerId === requesterId) return { ok: false, error: '不能踢出自己' };

  const kickedPlayerId = target.playerId;
  const kickedName = target.name;
  const isBot = target.isBot;

  if (isBot) {
    vacateSeat(state, kickedPlayerId);
    appendLog(state, `房主将机器人 ${kickedName} 移出了房间`);
  } else {
    appendLog(state, `房主将 ${seatLabel(targetSeatIndex)} ${kickedName} 移出了房间`);
    leaveRoom(state, kickedPlayerId);
  }

  return { ok: true, data: { kickedPlayerId, kickedName, isBot } };
}

export function standUp(state: RoomState, playerId: string): EngineResult {
  const seat = findPlayerSeat(state, playerId);
  if (!seat) return { ok: false, error: '你尚未入座' };
  return { ok: false, error: '已打上席位烙印，不可离座' };
}

export function toggleReady(state: RoomState, playerId: string, ready?: boolean): EngineResult {
  const seat = findPlayerSeat(state, playerId);
  if (!seat) return { ok: false, error: '请先点击座位坐下' };
  if (isHandInProgress(state)) return { ok: false, error: '对局进行中无法切换准备' };
  seat.ready = ready !== undefined ? Boolean(ready) : !seat.ready;
  state.updatedAt = Date.now();
  return { ok: true };
}

export function addBot(
  state: RoomState,
  requesterId: string,
  preferredSeat?: number,
  rng: () => number = Math.random
): EngineResult {
  const canSelfManage = state.config.persistent && Boolean(state.members[requesterId]);
  if (requesterId !== state.hostPlayerId && !canSelfManage) {
    return { ok: false, error: '仅房主可添加机器人' };
  }
  return addBotAsAdmin(state, preferredSeat, rng);
}

export function addBotAsAdmin(
  state: RoomState,
  preferredSeat?: number,
  rng: () => number = Math.random
): EngineResult {
  if (isHandInProgress(state) || state.street === 'GAME_OVER') {
    return { ok: false, error: '请在本手结束后添加 AI' };
  }
  let seatIndex = -1;
  if (
    preferredSeat !== undefined &&
    Number.isInteger(preferredSeat) &&
    preferredSeat >= 0 &&
    preferredSeat < MAX_SEATS &&
    !state.seats[preferredSeat]
  ) {
    seatIndex = preferredSeat;
  } else {
    seatIndex = state.seats.findIndex((s) => s === null);
  }
  if (seatIndex === -1) return { ok: false, error: '牌桌已坐满 10 人' };
  const usedNames = new Set(getOccupiedSeats(state).map((s) => s.name));
  const persona = pickRandomBotPersona(usedNames, undefined, rng);
  const botName = persona.name;
  const botAppearance = getDefaultSeatAppearance(seatIndex);
  state.seats[seatIndex] = {
    seatIndex,
    playerId: makeId('bot'),
    name: botName,
    isBot: true,
    botStyleId: persona.id,
    connected: true,
    ready: true,
    chips: state.config.startingChips,
    baseStartingChips: state.config.startingChips,
    carryoverChips: 0,
    initialChips: state.config.startingChips,
    exchangedChips: 0,
    dead: false,
    beheaded: false,
    bodyParts: createFullBodyParts(),
    holeCards: [],
    folded: false,
    allIn: false,
    streetBet: 0,
    totalContribution: 0,
    actedThisStreet: false,
    voluntarilyActedThisHand: false,
    unpunishedCheatCount: 0,
    cheatedThisStreet: false,
    falseObjectedThisHand: false,
    peekInfo: null,
    bribeOffer: null,
    bribeSpecifyPending: false,
    pendingSpecifyAmount: 0,
    bribeRefundNotice: null,
    activeSwapSession: null,
    activeBribeSession: null,
    lastActionLabel: '已准备',
    handsParticipated: 0,
    tableDrink: null,
    drunkEffect: null,
    bodyColor: botAppearance.bodyColor,
    hatColor: botAppearance.hatColor,
    bossAway: false,
    parked: false,
  };
  appendLog(state, `机器人 ${botName} 加入 ${seatLabel(seatIndex)} 号位`);
  return { ok: true };
}

export function removeBot(state: RoomState, requesterId: string, seatIndex: number): EngineResult {
  const canSelfManage = state.config.persistent && Boolean(state.members[requesterId]);
  if (requesterId !== state.hostPlayerId && !canSelfManage) {
    return { ok: false, error: '仅房主可移除机器人' };
  }
  if (isHandInProgress(state) || state.street === 'GAME_OVER') return { ok: false, error: '对局进行中无法移除' };
  const seat = state.seats[seatIndex];
  if (!seat || !seat.isBot) return { ok: false, error: '该座位不是机器人' };
  state.seats[seatIndex] = null;
  appendLog(state, `移除了机器人 ${seat.name}`);
  return { ok: true };
}

export function rotateBots(
  state: RoomState,
  rng: () => number = Math.random,
  now: number = Date.now()
): EngineResult<{ rotatedCount: number }> {
  if (isHandInProgress(state) || state.street === 'GAME_OVER') {
    return { ok: false, error: '请在本手结束后切换 AI' };
  }
  const bots = getOccupiedSeats(state).filter((s) => s.isBot && !s.dead);
  state.lastBotRotateAt = now;
  if (bots.length === 0) {
    return { ok: true, data: { rotatedCount: 0 } };
  }
  const usedNames = new Set(
    getOccupiedSeats(state)
      .filter((s) => !s.isBot || s.dead)
      .map((s) => s.name)
  );
  for (const bot of bots) {
    const prevName = bot.name;
    const next = pickRandomBotPersona(usedNames, new Set([prevName]), rng);
    usedNames.add(next.name);
    bot.name = next.name;
    bot.botStyleId = next.id;
    appendLog(state, `${seatLabel(bot.seatIndex)} ${prevName} 离桌休息，${next.name} 顶替入座`, now);
  }
  state.updatedAt = now;
  return { ok: true, data: { rotatedCount: bots.length } };
}

export function shuffleBots(
  state: RoomState,
  requesterId: string,
  rng: () => number = Math.random
): EngineResult<{ rotatedCount: number }> {
  const canSelfManage = state.config.persistent && Boolean(state.members[requesterId]);
  if (requesterId !== state.hostPlayerId && !canSelfManage) {
    return { ok: false, error: '仅房主可更换机器人' };
  }
  return rotateBots(state, rng);
}

export function adminUpdateConfig(state: RoomState, partial: Partial<RoomConfig>): EngineResult {
  if (partial.startingChips !== undefined) {
    const val = Math.max(100, Math.min(100000, Math.floor(Number(partial.startingChips))));
    if (Number.isFinite(val)) {
      state.config.startingChips = val;
      if (partial.smallBlind === undefined && partial.bigBlind === undefined) {
        const autoSb = Math.max(1, Math.round(val / 100));
        state.config.smallBlind = autoSb;
        state.config.bigBlind = autoSb * 2;
      }
      if (state.street === 'WAITING') {
        const cap = getMaxCarryoverChips(state.config);
        for (const s of getOccupiedSeats(state)) {
          const carry = s.isBot ? 0 : Math.min(cap, s.carryoverChips || 0);
          s.baseStartingChips = val;
          s.carryoverChips = carry;
          s.chips = val + carry;
          s.initialChips = val + carry;
          s.exchangedChips = 0;
          s.dead = false;
        }
      }
    }
  }
  if (partial.smallBlind !== undefined) {
    const val = Math.max(1, Math.min(10000, Math.floor(Number(partial.smallBlind))));
    if (Number.isFinite(val)) state.config.smallBlind = val;
  }
  if (partial.bigBlind !== undefined) {
    const val = Math.max(state.config.smallBlind * 2, Math.min(20000, Math.floor(Number(partial.bigBlind))));
    if (Number.isFinite(val)) state.config.bigBlind = val;
  }
  if (partial.allowCheating !== undefined) {
    state.config.allowCheating = Boolean(partial.allowCheating);
  }
  if (partial.allowBotCheating !== undefined) {
    state.config.allowBotCheating = Boolean(partial.allowBotCheating);
  }
  if (partial.autoDeal !== undefined) {
    state.config.autoDeal = Boolean(partial.autoDeal);
  }
  if (partial.aiCatchLevel !== undefined) {
    state.config.aiCatchLevel = normalizeAiCatchLevel(partial.aiCatchLevel);
  }
  if (partial.maxCarryoverRatio !== undefined) {
    state.config.maxCarryoverRatio = normalizeMaxCarryoverRatio(partial.maxCarryoverRatio);
  }
  if (partial.persistent !== undefined) {
    state.config.persistent = Boolean(partial.persistent);
    if (state.config.persistent && partial.durationMinutes === undefined && state.config.durationMinutes === 0) {
      state.expiresAt = null;
    }
  }
  if (partial.paused !== undefined) {
    state.config.paused = Boolean(partial.paused);
  }
  if (partial.botRotateMinutes !== undefined) {
    state.config.botRotateMinutes = normalizeBotRotateMinutes(partial.botRotateMinutes);
    state.lastBotRotateAt = Date.now();
  }
  if (partial.durationMinutes !== undefined) {
    const raw = Math.floor(Number(partial.durationMinutes));
    const val = Number.isFinite(raw) && raw > 0 ? Math.max(5, Math.min(720, raw)) : 0;
    state.config.durationMinutes = val;
    state.expiresAt = val > 0 ? Date.now() + val * 60_000 : null;
  }
  if (partial.turnTimeoutSeconds !== undefined) {
    const raw = Math.floor(Number(partial.turnTimeoutSeconds));
    state.config.turnTimeoutSeconds =
      Number.isFinite(raw) && raw > 0 ? Math.max(5, Math.min(300, raw)) : 0;
  }
  if (partial.roomName !== undefined) {
    const fallback = state.members[state.hostPlayerId]?.name || '服主';
    const nextRoomName = sanitizeRoomName(partial.roomName, fallback);
    state.config.roomName = nextRoomName;
    state.roomName = nextRoomName;
  }
  state.updatedAt = Date.now();
  appendLog(state, '服主更新了房间设置');
  return { ok: true };
}

export function resetRoomToWaiting(state: RoomState, logText?: string): void {
  state.street = 'WAITING';
  state.gameOverReason = null;
  state.currentTurnSeatIndex = null;
  state.currentBet = 0;
  state.minRaise = state.config.bigBlind;
  state.pot = 0;
  state.deadPotContribution = 0;
  state.communityCards = [];
  state.riggedCommunityQueue = [];
  state.riggedCardOwnerSeat = null;
  state.streetBribes = [];
  state.deck = [];
  state.lastShowdown = null;
  state.lastObjection = null;
  state.autoDealAt = null;
  state.turnDeadlineAt = null;
  state.turnSeq += 1;

  for (const s of getOccupiedSeats(state)) {
    s.chips = state.config.startingChips;
    s.baseStartingChips = state.config.startingChips;
    s.carryoverChips = 0;
    s.initialChips = state.config.startingChips;
    s.exchangedChips = 0;
    s.dead = false;
    s.beheaded = false;
    s.bodyParts = createFullBodyParts();
    s.holeCards = [];
    s.folded = false;
    s.allIn = false;
    s.streetBet = 0;
    s.totalContribution = 0;
    s.actedThisStreet = false;
    s.voluntarilyActedThisHand = false;
    s.unpunishedCheatCount = 0;
    s.cheatedThisStreet = false;
    s.falseObjectedThisHand = false;
    s.peekInfo = null;
    s.bribeOffer = null;
    s.bribeSpecifyPending = false;
    s.pendingSpecifyAmount = 0;
    s.bribeRefundNotice = null;
    s.activeSwapSession = null;
    s.activeBribeSession = null;
    s.ready = s.isBot;
    s.lastActionLabel = s.isBot ? '已准备' : '';
    s.handsParticipated = 0;
    s.tableDrink = null;
    s.drunkEffect = null;
    s.bossAway = false;
    s.parked = false;
  }

  state.updatedAt = Date.now();
  if (logText) appendLog(state, logText);
}

export function updateConfig(
  state: RoomState,
  requesterId: string,
  partial: Partial<RoomConfig>
): EngineResult {
  if (requesterId !== state.hostPlayerId) return { ok: false, error: '仅房主可修改房间设置' };
  if (isHandInProgress(state)) return { ok: false, error: '对局进行中无法修改设置' };
  if (partial.startingChips !== undefined) {
    const val = Math.max(100, Math.min(100000, Math.floor(Number(partial.startingChips))));
    if (Number.isFinite(val)) {
      state.config.startingChips = val;
      if (partial.smallBlind === undefined && partial.bigBlind === undefined) {
        const autoSb = Math.max(1, Math.round(val / 100));
        state.config.smallBlind = autoSb;
        state.config.bigBlind = autoSb * 2;
      }
      if (state.street === 'WAITING') {
        const cap = getMaxCarryoverChips(state.config);
        for (const s of getOccupiedSeats(state)) {
          const carry = s.isBot ? 0 : Math.min(cap, s.carryoverChips || 0);
          s.baseStartingChips = val;
          s.carryoverChips = carry;
          s.chips = val + carry;
          s.initialChips = val + carry;
          s.exchangedChips = 0;
          s.dead = false;
        }
      }
    }
  }
  if (partial.smallBlind !== undefined) {
    const val = Math.max(1, Math.min(10000, Math.floor(Number(partial.smallBlind))));
    if (Number.isFinite(val)) state.config.smallBlind = val;
  }
  if (partial.bigBlind !== undefined) {
    const val = Math.max(state.config.smallBlind * 2, Math.min(20000, Math.floor(Number(partial.bigBlind))));
    if (Number.isFinite(val)) state.config.bigBlind = val;
  }
  if (partial.allowCheating !== undefined) {
    state.config.allowCheating = Boolean(partial.allowCheating);
  }
  if (partial.allowBotCheating !== undefined) {
    state.config.allowBotCheating = Boolean(partial.allowBotCheating);
  }
  if (partial.autoDeal !== undefined) {
    state.config.autoDeal = Boolean(partial.autoDeal);
  }
  if (partial.aiCatchLevel !== undefined) {
    state.config.aiCatchLevel = normalizeAiCatchLevel(partial.aiCatchLevel);
  }
  if (partial.maxCarryoverRatio !== undefined) {
    state.config.maxCarryoverRatio = normalizeMaxCarryoverRatio(partial.maxCarryoverRatio);
  }
  if (partial.durationMinutes !== undefined) {
    const raw = Math.floor(Number(partial.durationMinutes));
    const val = Number.isFinite(raw) && raw > 0 ? Math.max(5, Math.min(720, raw)) : 0;
    state.config.durationMinutes = val;
    state.expiresAt = val > 0 ? Date.now() + val * 60_000 : null;
  }
  if (partial.turnTimeoutSeconds !== undefined) {
    const raw = Math.floor(Number(partial.turnTimeoutSeconds));
    state.config.turnTimeoutSeconds =
      Number.isFinite(raw) && raw > 0 ? Math.max(5, Math.min(300, raw)) : 0;
  }
  if (partial.botRotateMinutes !== undefined) {
    state.config.botRotateMinutes = normalizeBotRotateMinutes(partial.botRotateMinutes);
    state.lastBotRotateAt = Date.now();
  }
  if (partial.roomName !== undefined) {
    const fallback = state.members[state.hostPlayerId]?.name || '房主';
    const nextRoomName = sanitizeRoomName(partial.roomName, fallback);
    state.config.roomName = nextRoomName;
    state.roomName = nextRoomName;
  }
  state.updatedAt = Date.now();
  return { ok: true };
}

export function rebuyChips(state: RoomState, playerId: string): EngineResult {
  const seat = findPlayerSeat(state, playerId);
  if (!seat) return { ok: false, error: '未入座' };
  if (seat.dead) return { ok: false, error: '已阵亡，无法补充筹码' };
  if (isHandInProgress(state) && !seat.folded) {
    return { ok: false, error: '请等待本手结束后再补充筹码' };
  }
  if (seat.chips > 0) return { ok: false, error: '还有筹码时无需补充' };
  seat.chips = state.config.startingChips;
  seat.bodyParts = createFullBodyParts();
  seat.lastActionLabel = '重整旗鼓';
  appendLog(state, `${seatLabel(seat.seatIndex)} ${seat.name} 补充了 ${seat.chips} 筹码`);
  return { ok: true };
}

function isPlayableSeat(p: SeatPlayer): boolean {
  return !p.dead && !p.bossAway && p.chips > 0 && (p.isBot || p.connected);
}

export function startGame(
  state: RoomState,
  requesterId: string,
  rng: () => number = Math.random,
  force = false
): EngineResult {
  if (requesterId !== state.hostPlayerId) {
    return { ok: false, error: '只有房主可以开始游戏' };
  }
  if (state.street === 'GAME_OVER') {
    return { ok: false, error: '游戏已结束，请点击重新开始' };
  }
  if (isHandInProgress(state)) {
    return { ok: false, error: '当前手牌仍在进行中' };
  }
  const seated = getOccupiedSeats(state).filter(isPlayableSeat);
  if (seated.length < 2) {
    return { ok: false, error: '至少需要 2 名在线存活且有筹码的玩家才能开局' };
  }
  const unready = seated.filter((p) => !p.ready && !p.isBot);
  if (unready.length > 0) {
    const names = unready.map((p) => `${seatLabel(p.seatIndex)} ${p.name}`).join('、');
    if (!force) {
      return {
        ok: false,
        error: `还有玩家未准备：${names}`,
      };
    }
    for (const p of unready) {
      p.ready = true;
    }
    appendLog(state, `房主强行开启对局（未准备玩家已自动就绪：${names}）`);
  }
  return beginNewHand(state, rng);
}

export function startNextHand(
  state: RoomState,
  requesterId: string | null,
  rng: () => number = Math.random
): EngineResult {
  if (requesterId && requesterId !== state.hostPlayerId) {
    return { ok: false, error: '仅房主可开启下一手' };
  }
  if (state.street === 'GAME_OVER') {
    return { ok: false, error: '游戏已结束，请点击重新开始' };
  }
  if (isHandInProgress(state)) {
    return { ok: false, error: '本手尚未结束' };
  }
  // AI bots automatically wash-cut a body part to stay in the game when busted
  for (const p of getOccupiedSeats(state)) {
    if (p.isBot && !p.dead && p.chips <= 0 && getNextBodyPart(p.bodyParts) !== null) {
      exchangeBodyPartForChips(state, p.playerId);
    }
  }
  const eligible = getOccupiedSeats(state).filter(isPlayableSeat);
  if (eligible.length < 2) {
    const waitingCut = getOccupiedSeats(state).some(
      (p) =>
        !p.dead &&
        !p.bossAway &&
        p.chips <= 0 &&
        (p.isBot || p.connected) &&
        getNextBodyPart(p.bodyParts) !== null
    );
    if (waitingCut) {
      return { ok: false, error: '有玩家筹码归零，请先洗切身体部位换取本金后再开启下一手' };
    }
    processBustDeaths(state);
    return { ok: false, error: '在线存活玩家不足 2 人' };
  }
  return beginNewHand(state, rng);
}

function beginNewHand(state: RoomState, rng: () => number): EngineResult {
  const eligiblePredicate = isPlayableSeat;
  const eligible = getOccupiedSeats(state).filter(eligiblePredicate);
  if (eligible.length < 2) return { ok: false, error: '在线玩家不足 2 人' };

  const rotMin = state.config.botRotateMinutes ?? 0;
  const nowStart = Date.now();
  if (rotMin > 0 && nowStart - state.lastBotRotateAt >= rotMin * 60_000) {
    rotateBots(state, rng, nowStart);
  }

  state.handNumber += 1;
  state.street = 'PREFLOP';
  state.autoDealAt = null;
  state.turnDeadlineAt = null;
  state.turnSeq += 1;
  state.deck = shuffleDeck(createDeck(), rng);
  state.communityCards = [];
  state.riggedCommunityQueue = [];
  state.riggedCardOwnerSeat = null;
  state.streetBribes = [];
  state.pot = 0;
  state.deadPotContribution = 0;
  state.currentBet = 0;
  state.minRaise = state.config.bigBlind;
  state.lastShowdown = null;

  for (const s of getOccupiedSeats(state)) {
    s.holeCards = [];
    s.streetBet = 0;
    s.totalContribution = 0;
    s.actedThisStreet = false;
    s.voluntarilyActedThisHand = false;
    s.allIn = false;
    s.unpunishedCheatCount = 0;
    s.cheatedThisStreet = false;
    s.falseObjectedThisHand = false;
    s.peekInfo = null;
    s.bribeOffer = null;
    s.bribeSpecifyPending = false;
    s.pendingSpecifyAmount = 0;
    s.bribeRefundNotice = null;
    s.activeSwapSession = null;
    s.activeBribeSession = null;
    s.lastActionLabel = '';
    if (!s.dead && !s.bossAway && s.chips > 0 && (s.isBot || s.connected)) {
      s.folded = false;
    } else {
      s.folded = true;
      s.actedThisStreet = true;
      s.lastActionLabel = s.dead
        ? '已阵亡'
        : s.bossAway
        ? '老板来了·暂离'
        : !s.isBot && !s.connected
        ? '离线观望'
        : '筹码归零';
    }
  }

  // Rotate dealer button
  const prevDealer = state.dealerSeatIndex >= 0 ? state.dealerSeatIndex : -1;
  const nextDealer = getNextOccupiedSeatIndex(state, prevDealer, eligiblePredicate)!;
  state.dealerSeatIndex = nextDealer;

  // Determine blinds: heads-up (2 players) dealer posts SB & acts first preflop
  let sbSeat: number;
  let bbSeat: number;
  if (eligible.length === 2) {
    sbSeat = nextDealer;
    bbSeat = getNextOccupiedSeatIndex(state, sbSeat, eligiblePredicate)!;
  } else {
    sbSeat = getNextOccupiedSeatIndex(state, nextDealer, eligiblePredicate)!;
    bbSeat = getNextOccupiedSeatIndex(state, sbSeat, eligiblePredicate)!;
  }
  state.smallBlindSeatIndex = sbSeat;
  state.bigBlindSeatIndex = bbSeat;

  // Post blinds
  postForcedBet(state, state.seats[sbSeat]!, state.config.smallBlind, '小盲');
  postForcedBet(state, state.seats[bbSeat]!, state.config.bigBlind, '大盲');
  state.currentBet = Math.max(
    state.seats[sbSeat]!.streetBet,
    state.seats[bbSeat]!.streetBet,
    state.config.bigBlind
  );
  // Make sure currentBet doesn't exceed actual posted max if both short-stacked
  state.currentBet = Math.max(state.seats[sbSeat]!.streetBet, state.seats[bbSeat]!.streetBet);
  state.minRaise = state.config.bigBlind;

  // Deal 2 hole cards clockwise starting at SB
  for (let round = 0; round < 2; round++) {
    let cursor: number | null = sbSeat;
    const seen = new Set<number>();
    while (cursor !== null && !seen.has(cursor)) {
      seen.add(cursor);
      const p = state.seats[cursor]!;
      if (!p.folded) {
        p.holeCards.push(state.deck.shift()!);
        if (round === 0) {
          p.handsParticipated += 1;
        }
      }
      cursor = getNextOccupiedSeatIndex(state, cursor, (pl) => !pl.folded);
    }
  }

  // First actor preflop: UTG (left of BB). In heads-up, that's dealer/SB.
  const firstActor = getNextOccupiedSeatIndex(state, bbSeat, (pl) => !pl.folded && !pl.allIn);
  state.currentTurnSeatIndex = firstActor;

  appendLog(
    state,
    `第 ${state.handNumber} 手开始 · 庄家 ${seatLabel(nextDealer)}，小盲 ${seatLabel(sbSeat)}，大盲 ${seatLabel(bbSeat)}`
  );

  const actionable = getActionablePlayers(state);
  if (
    firstActor === null ||
    actionable.length === 0 ||
    (actionable.length === 1 && actionable[0].streetBet >= state.currentBet)
  ) {
    runOutAndShowdown(state);
  }
  return { ok: true };
}

function postForcedBet(state: RoomState, player: SeatPlayer, amount: number, label: string): void {
  const pay = Math.min(player.chips, amount);
  player.chips -= pay;
  player.streetBet += pay;
  player.totalContribution += pay;
  state.pot += pay;
  if (player.chips === 0) {
    player.allIn = true;
    player.lastActionLabel = `${label}全下 ${pay}`;
  } else {
    player.lastActionLabel = `${label} ${pay}`;
  }
}

export function handleBetAction(
  state: RoomState,
  playerId: string,
  action: BetActionType,
  raiseTo?: number,
  isAuto = false
): EngineResult {
  if (!isHandInProgress(state)) return { ok: false, error: '当前没有正在进行的手牌' };
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '你尚未入座' };
  if (state.currentTurnSeatIndex !== player.seatIndex) {
    return { ok: false, error: '还没轮到你行动' };
  }
  if (player.folded || player.allIn) {
    return { ok: false, error: '当前无法行动' };
  }

  const toCall = Math.max(0, state.currentBet - player.streetBet);

  if (action === 'FOLD') {
    player.folded = true;
    player.actedThisStreet = true;
    player.lastActionLabel = '弃牌';
    player.activeSwapSession = null;
    player.activeBribeSession = null;
    if (state.streetBribes.length > 0) {
      reconcileRiggedQueueWithStreetBribes(state);
    }
    appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 弃牌`);
  } else if (action === 'CHECK') {
    if (toCall > 0) return { ok: false, error: `需跟注 ${toCall} 才能继续，无法过牌` };
    player.actedThisStreet = true;
    player.lastActionLabel = '过牌';
    appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 过牌`);
  } else if (action === 'CALL') {
    if (toCall === 0) {
      player.actedThisStreet = true;
      player.lastActionLabel = '过牌';
      appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 过牌`);
    } else {
      const pay = Math.min(player.chips, toCall);
      player.chips -= pay;
      player.streetBet += pay;
      player.totalContribution += pay;
      state.pot += pay;
      player.actedThisStreet = true;
      if (player.chips === 0) {
        player.allIn = true;
        player.lastActionLabel = `全下 ${player.streetBet}`;
        appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 跟注全下 ${pay}`);
      } else {
        player.lastActionLabel = `跟注 ${pay}`;
        appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 跟注 ${pay}`);
      }
    }
  } else if (action === 'RAISE') {
    const maxTotal = player.streetBet + player.chips;
    const target = Math.floor(Number(raiseTo ?? state.currentBet + state.minRaise));
    if (!Number.isFinite(target) || target <= state.currentBet) {
      return { ok: false, error: '加注金额必须大于当前最高注' };
    }
    const clampedTarget = Math.min(target, maxTotal);
    const minLegalRaise = state.currentBet + state.minRaise;
    if (clampedTarget < minLegalRaise && clampedTarget < maxTotal) {
      return { ok: false, error: `最小加注至 ${minLegalRaise}` };
    }
    const pay = clampedTarget - player.streetBet;
    const raiseDelta = clampedTarget - state.currentBet;
    player.chips -= pay;
    player.streetBet = clampedTarget;
    player.totalContribution += pay;
    state.pot += pay;
    if (raiseDelta >= state.minRaise) {
      state.minRaise = raiseDelta;
    }
    state.currentBet = clampedTarget;
    // Re-open action for other non-folded, non-all-in players
    for (const p of getOccupiedSeats(state)) {
      if (p.seatIndex !== player.seatIndex && !p.folded && !p.allIn) {
        p.actedThisStreet = false;
      }
    }
    player.actedThisStreet = true;
    if (player.chips === 0) {
      player.allIn = true;
      player.lastActionLabel = `全下 ${clampedTarget}`;
      appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 全下至 ${clampedTarget}`);
    } else {
      player.lastActionLabel = `加注至 ${clampedTarget}`;
      appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 加注至 ${clampedTarget}`);
    }
  } else if (action === 'ALL_IN') {
    const pay = player.chips;
    const newStreetBet = player.streetBet + pay;
    const raiseDelta = newStreetBet - state.currentBet;
    player.chips = 0;
    player.streetBet = newStreetBet;
    player.totalContribution += pay;
    state.pot += pay;
    player.allIn = true;
    player.actedThisStreet = true;
    if (newStreetBet > state.currentBet) {
      if (raiseDelta >= state.minRaise) state.minRaise = raiseDelta;
      state.currentBet = newStreetBet;
      for (const p of getOccupiedSeats(state)) {
        if (p.seatIndex !== player.seatIndex && !p.folded && !p.allIn) {
          p.actedThisStreet = false;
        }
      }
    }
    player.lastActionLabel = `全下 ${newStreetBet}`;
    appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 全下 (${newStreetBet})`);
  } else {
    return { ok: false, error: '未知操作' };
  }

  if (!isAuto) {
    player.voluntarilyActedThisHand = true;
  }
  state.turnSeq += 1;
  checkHandCompletionOrAdvance(state, player.seatIndex);
  autoActBossAwayTurns(state);
  return { ok: true };
}

export function handleTurnTimeout(
  state: RoomState,
  playerId: string,
  isOffline = false
): EngineResult {
  if (!isHandInProgress(state)) return { ok: false, error: '当前没有正在进行的手牌' };
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '玩家未入座' };
  if (state.currentTurnSeatIndex !== player.seatIndex) {
    return { ok: false, error: '当前未轮到该玩家行动' };
  }
  if (player.folded || player.allIn) {
    return { ok: false, error: '当前无法行动' };
  }
  const toCall = Math.max(0, state.currentBet - player.streetBet);
  const action: BetActionType = toCall === 0 ? 'CHECK' : 'FOLD';
  const res = handleBetAction(state, playerId, action, undefined, true);
  if (res.ok) {
    player.lastActionLabel = isOffline
      ? toCall === 0
        ? '离线过牌'
        : '离线弃牌'
      : toCall === 0
      ? '超时过牌'
      : '超时弃牌';
    appendLog(
      state,
      `${seatLabel(player.seatIndex)} ${player.name} ${isOffline ? '离线超时' : '出牌超时'}，已自动${toCall === 0 ? '过牌' : '弃牌'}`
    );
  }
  return res;
}

function getActivePlayers(state: RoomState): SeatPlayer[] {
  return getOccupiedSeats(state).filter((p) => !p.folded && p.holeCards.length > 0);
}

function getActionablePlayers(state: RoomState): SeatPlayer[] {
  return getActivePlayers(state).filter((p) => !p.allIn);
}

function autoActBossAwayTurns(state: RoomState): void {
  let guard = 0;
  while (isHandInProgress(state) && state.currentTurnSeatIndex !== null && guard < 60) {
    guard += 1;
    const turnSeat = state.seats[state.currentTurnSeatIndex];
    if (!turnSeat || !turnSeat.bossAway || turnSeat.folded || turnSeat.allIn) {
      break;
    }
    const toCall = Math.max(0, state.currentBet - turnSeat.streetBet);
    if (toCall === 0) {
      turnSeat.actedThisStreet = true;
      turnSeat.lastActionLabel = '老板暂离·过牌';
      appendLog(state, `${seatLabel(turnSeat.seatIndex)} ${turnSeat.name}（老板暂离）自动过牌`);
    } else {
      turnSeat.folded = true;
      turnSeat.actedThisStreet = true;
      turnSeat.activeSwapSession = null;
      turnSeat.activeBribeSession = null;
      turnSeat.lastActionLabel = '老板暂离·弃牌';
      appendLog(state, `${seatLabel(turnSeat.seatIndex)} ${turnSeat.name}（老板暂离）面对加注自动弃牌`);
    }
    state.turnSeq += 1;
    checkHandCompletionOrAdvance(state, turnSeat.seatIndex);
  }
}

function checkHandCompletionOrAdvance(state: RoomState, lastActorSeat: number | null): void {
  const active = getActivePlayers(state);
  if (active.length <= 1) {
    resolveLastStanding(state, active[0] ?? null);
    return;
  }

  const actionable = getActionablePlayers(state);
  // Check if everyone who can act has acted and matched currentBet
  const allSettled = actionable.every((p) => p.actedThisStreet && p.streetBet === state.currentBet);

  if (actionable.length === 0) {
    runOutAndShowdown(state);
    return;
  }

  if (allSettled) {
    advanceStreet(state);
    return;
  }

  // If only 1 actionable player remains and they already matched the highest bet (all others all-in)
  if (actionable.length === 1 && actionable[0].actedThisStreet && actionable[0].streetBet >= state.currentBet) {
    runOutAndShowdown(state);
    return;
  }

  // Move turn to next actionable player
  if (lastActorSeat !== null) {
    const nextSeat = getNextOccupiedSeatIndex(
      state,
      lastActorSeat,
      (p) => !p.folded && !p.allIn && p.holeCards.length > 0 && (!p.actedThisStreet || p.streetBet < state.currentBet)
    );
    state.currentTurnSeatIndex = nextSeat;
    if (nextSeat === null) {
      advanceStreet(state);
    }
  } else if (state.currentTurnSeatIndex === null) {
    state.currentTurnSeatIndex = getNextOccupiedSeatIndex(
      state,
      state.dealerSeatIndex,
      (p) => !p.folded && !p.allIn && p.holeCards.length > 0 && (!p.actedThisStreet || p.streetBet < state.currentBet)
    );
  }
}

function dealCommunityCards(state: RoomState, count: number): void {
  for (let i = 0; i < count; i++) {
    const nextCard = state.riggedCommunityQueue.shift() ?? state.deck.shift();
    if (nextCard) {
      state.communityCards.push(nextCard);
    }
  }
}

function resetStreetFlags(state: RoomState): void {
  state.currentBet = 0;
  state.minRaise = state.config.bigBlind;
  for (const p of getOccupiedSeats(state)) {
    p.streetBet = 0;
    p.actedThisStreet = false;
    p.cheatedThisStreet = false;
    if (!p.folded && !p.allIn) {
      p.lastActionLabel = p.bossAway ? '老板暂离·托管' : '';
    }
  }
}

function advanceStreet(state: RoomState): void {
  settleStreetBribes(state);
  resetStreetFlags(state);
  state.turnSeq += 1;

  if (state.street === 'PREFLOP') {
    state.street = 'FLOP';
    dealCommunityCards(state, 3);
    appendLog(state, `翻牌：${state.communityCards.map(formatCard).join(' ')}`);
  } else if (state.street === 'FLOP') {
    state.street = 'TURN';
    dealCommunityCards(state, 1);
    appendLog(state, `转牌：${formatCard(state.communityCards[state.communityCards.length - 1])}`);
  } else if (state.street === 'TURN') {
    state.street = 'RIVER';
    dealCommunityCards(state, 1);
    appendLog(state, `河牌：${formatCard(state.communityCards[state.communityCards.length - 1])}`);
  } else if (state.street === 'RIVER') {
    resolveShowdown(state);
    return;
  }

  const actionable = getActionablePlayers(state);
  if (actionable.length <= 1) {
    runOutAndShowdown(state);
    return;
  }

  // Postflop: first to act is left of dealer button
  state.currentTurnSeatIndex = getNextOccupiedSeatIndex(
    state,
    state.dealerSeatIndex,
    (p) => !p.folded && !p.allIn && p.holeCards.length > 0
  );
}

function runOutAndShowdown(state: RoomState): void {
  settleStreetBribes(state);
  while (state.communityCards.length < 5) {
    const nextCard = state.riggedCommunityQueue.shift() ?? state.deck.shift();
    if (!nextCard) break;
    state.communityCards.push(nextCard);
  }
  resolveShowdown(state);
}

function processBustDeaths(state: RoomState): void {
  const now = Date.now();
  const occupied = getOccupiedSeats(state);
  for (const p of occupied) {
    if (!p.dead && p.chips <= 0) {
      p.chips = 0;
      const canCutMore = getNextBodyPart(p.bodyParts) !== null;
      if (canCutMore) {
        p.lastActionLabel = '待洗切续命';
        appendLog(
          state,
          `${seatLabel(p.seatIndex)} ${p.name} 筹码归零，可洗切身体部位换取本金继续游戏！`,
          now
        );
      } else {
        p.dead = true;
        p.folded = true;
        p.activeSwapSession = null;
        p.activeBribeSession = null;
        p.bribeOffer = null;
        p.lastActionLabel = '无部位可换·阵亡';
        appendLog(
          state,
          `${seatLabel(p.seatIndex)} ${p.name} 筹码归零且已无部位可换，彻底阵亡！`,
          now
        );
      }
    }
  }

  const canContinue = (p: SeatPlayer) =>
    !p.dead && (p.chips > 0 || getNextBodyPart(p.bodyParts) !== null);
  const alive = occupied.filter(canContinue);
  const humans = occupied.filter((p) => !p.isBot);
  const aliveHumans = humans.filter(canContinue);
  const isTimedOpen =
    state.config.durationMinutes > 0 && state.expiresAt !== null && now < state.expiresAt;
  const keepOpen = isTimedOpen || Boolean(state.config.persistent);
  const anyDead = occupied.some((p) => p.dead);

  if (humans.length > 0 && aliveHumans.length === 0) {
    state.street = 'GAME_OVER';
    state.currentTurnSeatIndex = null;
    state.autoDealAt = null;
    state.turnDeadlineAt = null;
    state.gameOverReason = '所有筹码与身体部位均已耗尽，游戏结束';
    appendLog(state, state.gameOverReason, now);
  } else if (alive.length < 2 && !keepOpen && (anyDead || occupied.length === 0)) {
    state.street = 'GAME_OVER';
    state.currentTurnSeatIndex = null;
    state.autoDealAt = null;
    state.turnDeadlineAt = null;
    if (alive.length === 1) {
      state.gameOverReason = `${seatLabel(alive[0].seatIndex)} ${alive[0].name} 成为最后幸存者，赢得整场胜利！`;
    } else {
      state.gameOverReason = '所有玩家均已耗尽筹码与部位，游戏结束';
    }
    appendLog(state, state.gameOverReason, now);
  }
}

export function isPlayerCheatStabilized(player: SeatPlayer, now: number = Date.now()): boolean {
  return Boolean(
    player.drunkEffect &&
    player.drunkEffect.stabilizeCheat &&
    now < player.drunkEffect.endsAt
  );
}

function finalizeHandSettlement(state: RoomState): void {
  settleStreetBribes(state);
  if (state.riggedCommunityQueue.length > 0) {
    state.deck.push(...state.riggedCommunityQueue.splice(0));
  }
  state.riggedCardOwnerSeat = null;
  state.pot = 0;
  state.deadPotContribution = 0;
  state.currentBet = 0;
  state.currentTurnSeatIndex = null;
  state.turnDeadlineAt = null;
  state.riggedCommunityQueue = [];
  for (const p of getOccupiedSeats(state)) {
    p.streetBet = 0;
    p.actedThisStreet = false;
    p.voluntarilyActedThisHand = false;
    p.cheatedThisStreet = false;
    p.activeSwapSession = null;
    p.activeBribeSession = null;
    p.bribeOffer = null;
    p.bribeSpecifyPending = false;
    p.pendingSpecifyAmount = 0;
    p.peekInfo = null;
  }
  processBustDeaths(state);
}

function resolveLastStanding(state: RoomState, winner: SeatPlayer | null): void {
  const winners: ShowdownWinner[] = [];
  if (winner) {
    winner.chips += state.pot;
    winners.push({
      seatIndex: winner.seatIndex,
      name: winner.name,
      amount: state.pot,
      handLabel: '其余玩家已弃牌',
      bestFive: [],
    });
    appendLog(state, `${seatLabel(winner.seatIndex)} ${winner.name} 赢得底池 ${state.pot}`);
  }
  const summary: ShowdownSummary = {
    winners,
    pots: winner ? [{ amount: state.pot, eligibleSeats: [winner.seatIndex] }] : [],
    reason: 'LAST_STANDING',
    revealedHands: {},
  };
  state.lastShowdown = summary;
  state.street = 'SHOWDOWN';
  finalizeHandSettlement(state);
}

export function buildSidePots(seats: Array<SeatPlayer | null>): PotSlice[] {
  const contributors = seats.filter((s): s is SeatPlayer => s !== null && s.totalContribution > 0);
  if (contributors.length === 0) return [];

  const levels = Array.from(new Set(contributors.map((p) => p.totalContribution))).sort((a, b) => a - b);
  const pots: PotSlice[] = [];
  let prevLevel = 0;

  for (const level of levels) {
    const slice = level - prevLevel;
    if (slice <= 0) continue;
    let amount = 0;
    const eligibleSeats: number[] = [];
    for (const p of contributors) {
      if (p.totalContribution >= level) {
        amount += slice;
        if (!p.folded && p.holeCards.length > 0) {
          eligibleSeats.push(p.seatIndex);
        }
      }
    }
    if (amount > 0) {
      // Merge with previous pot if identical eligible set
      const prev = pots[pots.length - 1];
      if (
        prev &&
        prev.eligibleSeats.length === eligibleSeats.length &&
        prev.eligibleSeats.every((v, idx) => v === eligibleSeats[idx])
      ) {
        prev.amount += amount;
      } else {
        pots.push({ amount, eligibleSeats });
      }
    }
    prevLevel = level;
  }

  return pots;
}

function clockwiseOffsetFromDealer(dealerSeat: number, seat: number): number {
  return (seat - dealerSeat - 1 + MAX_SEATS * 2) % MAX_SEATS;
}

function resolveShowdown(state: RoomState): void {
  const active = getActivePlayers(state);
  const evalMap = new Map<number, ReturnType<typeof evaluateBestHand>>();
  const revealedHands: Record<number, { holeCards: Card[]; handLabel: string }> = {};

  for (const p of active) {
    const ev = evaluateBestHand([...p.holeCards, ...state.communityCards]);
    evalMap.set(p.seatIndex, ev);
    revealedHands[p.seatIndex] = {
      holeCards: p.holeCards.slice(),
      handLabel: ev.label,
    };
  }

  const pots = buildSidePots(state.seats);
  if (state.deadPotContribution > 0) {
    if (pots.length > 0) {
      pots[0].amount += state.deadPotContribution;
    } else if (active.length > 0) {
      pots.push({
        amount: state.deadPotContribution,
        eligibleSeats: active.map((a) => a.seatIndex),
      });
    }
  }
  const payoutMap = new Map<number, number>();
  const labelMap = new Map<number, string>();

  for (const pot of pots) {
    const contenders = pot.eligibleSeats.length > 0 ? pot.eligibleSeats : active.map((a) => a.seatIndex);
    if (contenders.length === 0) continue;
    let bestScore = -1;
    let potWinners: number[] = [];
    for (const seatIdx of contenders) {
      const ev = evalMap.get(seatIdx);
      if (!ev) continue;
      if (ev.score > bestScore) {
        bestScore = ev.score;
        potWinners = [seatIdx];
      } else if (ev.score === bestScore) {
        potWinners.push(seatIdx);
      }
    }
    if (potWinners.length === 0) continue;

    // Sort winners clockwise from dealer for odd chip rule
    potWinners.sort(
      (a, b) => clockwiseOffsetFromDealer(state.dealerSeatIndex, a) - clockwiseOffsetFromDealer(state.dealerSeatIndex, b)
    );
    const share = Math.floor(pot.amount / potWinners.length);
    const remainder = pot.amount % potWinners.length;

    potWinners.forEach((seatIdx, idx) => {
      const win = share + (idx < remainder ? 1 : 0);
      payoutMap.set(seatIdx, (payoutMap.get(seatIdx) ?? 0) + win);
      labelMap.set(seatIdx, evalMap.get(seatIdx)!.label);
    });
  }

  const winners: ShowdownWinner[] = [];
  for (const [seatIdx, amount] of payoutMap.entries()) {
    const p = state.seats[seatIdx];
    if (!p) continue;
    p.chips += amount;
    winners.push({
      seatIndex: seatIdx,
      name: p.name,
      amount,
      handLabel: labelMap.get(seatIdx) ?? '',
      bestFive: evalMap.get(seatIdx)?.bestFive ?? [],
    });
  }
  winners.sort((a, b) => b.amount - a.amount);

  state.lastShowdown = {
    winners,
    pots,
    reason: 'SHOWDOWN',
    revealedHands,
  };
  state.street = 'SHOWDOWN';

  for (const w of winners) {
    appendLog(state, `${seatLabel(w.seatIndex)} ${w.name} 凭「${w.handLabel}」赢得 ${w.amount}`);
  }
  finalizeHandSettlement(state);
}

// ======================= CHEATING: SWAP =======================

export function startCheatSwap(
  state: RoomState,
  playerId: string,
  slotIndex: 0 | 1,
  rng: () => number = Math.random
): EngineResult<{ session: NonNullable<SeatPlayer['activeSwapSession']> }> {
  if (!state.config.allowCheating) return { ok: false, error: '本房间已禁用作弊功能' };
  if (!isHandInProgress(state)) return { ok: false, error: '当前没有进行中的牌局' };
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '未入座' };
  if (player.dead) return { ok: false, error: '已阵亡，无法操作' };
  if (player.folded) return { ok: false, error: '弃牌后无法换牌' };
  if (player.holeCards.length < 2) return { ok: false, error: '尚无完整手牌' };
  if (player.activeSwapSession || player.activeBribeSession) {
    return { ok: false, error: '当前已有进行中的 QTE' };
  }
  if (slotIndex !== 0 && slotIndex !== 1) return { ok: false, error: '无效的手牌槽位' };
  if (state.deck.length < 1) return { ok: false, error: '牌堆已空' };

  const count = Math.min(SWAP_CANDIDATE_COUNT, state.deck.length);
  const candidates = shuffleDeck(state.deck, rng).slice(0, count);
  const now = Date.now();
  const difficulty = getQteDifficulty(player.bodyParts, isPlayerCheatStabilized(player, now));

  const session = {
    sessionId: makeId('swap'),
    slotIndex,
    candidates,
    difficulty,
    createdAt: now,
  };

  player.activeSwapSession = session;
  player.unpunishedCheatCount += 1;
  state.updatedAt = Date.now();

  const twitch = getCheatTwitchProfile(player.bodyParts);
  return {
    ok: true,
    data: { session },
    effects: {
      twitch: {
        seatIndex: player.seatIndex,
        kind: 'SWAP',
        durationMs: twitch.durationMs,
        amplitude: twitch.amplitude,
        frequency: twitch.frequency,
        missingCount: twitch.missingCount,
        timestamp: Date.now(),
      },
    },
  };
}

export function resolveCheatSwap(
  state: RoomState,
  playerId: string,
  sessionId: string,
  hitSuccess: boolean,
  chosenIndex: number,
  rng: () => number = Math.random
): EngineResult<{ swapped: boolean; newCard?: Card }> {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '未入座' };
  const session = player.activeSwapSession;
  if (!session || session.sessionId !== sessionId) {
    return { ok: false, error: 'QTE 会话已失效' };
  }
  player.activeSwapSession = null;

  if (!isHandInProgress(state) || player.folded) {
    return { ok: true, data: { swapped: false } };
  }

  if (!hitSuccess || chosenIndex < 0 || chosenIndex >= session.candidates.length) {
    state.updatedAt = Date.now();
    return { ok: true, data: { swapped: false } };
  }

  const targetCard = session.candidates[chosenIndex];
  const deckIdx = state.deck.findIndex((c) => c.id === targetCard.id);
  if (deckIdx === -1) {
    // Card was dealt or swapped away while QTE was open; preserve 52-card invariant
    return { ok: false, error: '手慢了一步，目标牌已不在牌堆中' };
  }

  const oldCard = player.holeCards[session.slotIndex];
  const [drawnCard] = state.deck.splice(deckIdx, 1);
  player.holeCards[session.slotIndex] = drawnCard;
  state.deck.push(oldCard);
  state.deck = shuffleDeck(state.deck, rng);
  state.updatedAt = Date.now();

  return { ok: true, data: { swapped: true, newCard: drawnCard } };
}

// ======================= CHEATING: BRIBE =======================

function pickWinningStreetBribe(
  state: RoomState,
  requireActive = true
): RoomState['streetBribes'][number] | null {
  const filtered = state.streetBribes.filter((bid) => {
    const s = state.seats[bid.seatIndex];
    if (!s || s.playerId !== bid.playerId) return false;
    if (requireActive && (s.dead || s.folded)) return false;
    return true;
  });
  if (filtered.length === 0) return null;
  const fulfilled = filtered.filter(
    (b) => b.rewardType === 'DEAL_FAVOR' || b.desiredCardId !== null
  );
  const pool = fulfilled.length > 0 ? fulfilled : filtered;
  pool.sort((a, b) => {
    if (b.amount !== a.amount) return b.amount - a.amount;
    return a.firstSucceededAt - b.firstSucceededAt;
  });
  return pool[0] ?? null;
}

function reconcileRiggedQueueWithStreetBribes(
  state: RoomState,
  rng: () => number = Math.random
): void {
  if (state.riggedCommunityQueue.length > 0) {
    state.deck.push(...state.riggedCommunityQueue.splice(0));
  }
  state.riggedCardOwnerSeat = null;
  if (state.communityCards.length >= 5) return;

  const winner = pickWinningStreetBribe(state, true);
  if (!winner) return;
  const winnerSeat = state.seats[winner.seatIndex];
  if (!winnerSeat) return;

  if (winner.rewardType === 'SPECIFY_DEAL') {
    if (!winner.desiredCardId) return;
    const deckIdx = state.deck.findIndex((c) => c.id === winner.desiredCardId);
    if (deckIdx !== -1) {
      const [drawnCard] = state.deck.splice(deckIdx, 1);
      state.riggedCommunityQueue.push(drawnCard);
      state.riggedCardOwnerSeat = winner.seatIndex;
    }
    return;
  }

  // DEAL_FAVOR
  let deckIdx = -1;
  if (winner.desiredCardId) {
    deckIdx = state.deck.findIndex((c) => c.id === winner.desiredCardId);
  }
  if (deckIdx === -1) {
    const scored = state.deck
      .map((card) => ({
        card,
        score: scoreCardAttractiveness(card, winnerSeat.holeCards, state.communityCards) + rng() * 3,
      }))
      .sort((a, b) => b.score - a.score);
    if (scored.length === 0) return;
    const bestCard = scored[0].card;
    winner.desiredCardId = bestCard.id;
    deckIdx = state.deck.findIndex((c) => c.id === bestCard.id);
  }
  if (deckIdx !== -1) {
    const [drawnCard] = state.deck.splice(deckIdx, 1);
    state.riggedCommunityQueue.push(drawnCard);
    state.riggedCardOwnerSeat = winner.seatIndex;
  }
}

function settleStreetBribes(state: RoomState, rng: () => number = Math.random): void {
  if (state.streetBribes.length === 0) return;
  reconcileRiggedQueueWithStreetBribes(state, rng);
  const winner = pickWinningStreetBribe(state, true) ?? pickWinningStreetBribe(state, false);
  const now = Date.now();

  for (const bid of state.streetBribes) {
    if (winner && bid.playerId === winner.playerId) continue;
    const loser = state.seats[bid.seatIndex];
    if (loser && loser.playerId === bid.playerId && bid.amount > 0) {
      // Secret refund: NO public log entry!
      loser.chips += bid.amount;
      loser.bribeSpecifyPending = false;
      loser.pendingSpecifyAmount = 0;
      loser.bribeRefundNotice = {
        id: makeId('bref'),
        amount: bid.amount,
        message: `荷官在下一轮开始前悄悄将 ${bid.amount} 筹码退回你手里（本轮有人出价更高，荷官帮了对方）`,
        timestamp: now,
      };
      if (loser.peekInfo?.kind === 'COMMUNITY') {
        loser.peekInfo = null;
      }
    }
  }

  state.streetBribes = [];
  state.riggedCardOwnerSeat = null;
}

export function startCheatBribe(
  state: RoomState,
  playerId: string,
  amount: number,
  rewardType: BribeRewardType
): EngineResult<{ session: NonNullable<SeatPlayer['activeBribeSession']> }> {
  if (!state.config.allowCheating) return { ok: false, error: '本房间已禁用作弊功能' };
  if (!isHandInProgress(state)) return { ok: false, error: '当前没有进行中的牌局' };
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '未入座' };
  if (player.dead) return { ok: false, error: '已阵亡，无法操作' };
  if (player.folded) return { ok: false, error: '弃牌后无法贿赂荷官' };
  if (player.activeSwapSession || player.activeBribeSession) {
    return { ok: false, error: '当前已有进行中的 QTE' };
  }
  if (
    (rewardType === 'SPECIFY_DEAL' || rewardType === 'DEAL_FAVOR') &&
    state.communityCards.length >= 5
  ) {
    return { ok: false, error: '5 张公共牌已发满，当前仅可选择偷窥暗牌' };
  }

  const minBribe = Math.min(state.config.bigBlind, player.chips);
  const cleanAmount = Math.floor(Number(amount));
  if (player.chips <= 0 || !Number.isFinite(cleanAmount) || cleanAmount < minBribe) {
    return { ok: false, error: `贿赂筹码至少需要 ${minBribe}` };
  }
  if (cleanAmount > player.chips) {
    return { ok: false, error: '筹码不足' };
  }

  // Deduct bribe chips immediately regardless of QTE outcome
  player.chips -= cleanAmount;
  const now = Date.now();
  const stabilized = isPlayerCheatStabilized(player, now);
  const holdPose = getHoldPose(player.bodyParts);
  const difficulty = getQteDifficulty(player.bodyParts, stabilized);
  const zoneWidth = computeBribeZoneWidth(cleanAmount, state.config.bigBlind, holdPose, stabilized);
  const half = zoneWidth / 2;
  const zoneCenter = Math.max(half + 0.04, Math.min(1 - half - 0.04, 0.5));

  const session = {
    sessionId: makeId('bribe'),
    amount: cleanAmount,
    rewardType,
    zoneWidth,
    zoneCenter,
    difficulty,
    createdAt: now,
  };

  player.activeBribeSession = session;
  player.unpunishedCheatCount += 1;
  player.cheatedThisStreet = true;
  state.updatedAt = Date.now();

  const twitch = getCheatTwitchProfile(player.bodyParts);
  return {
    ok: true,
    data: { session },
    effects: {
      twitch: {
        seatIndex: player.seatIndex,
        kind: 'BRIBE',
        durationMs: twitch.durationMs,
        amplitude: twitch.amplitude,
        frequency: twitch.frequency,
        missingCount: twitch.missingCount,
        timestamp: Date.now(),
      },
    },
  };
}

export function resolveCheatBribe(
  state: RoomState,
  playerId: string,
  sessionId: string,
  success: boolean,
  rng: () => number = Math.random
): EngineResult<{ succeeded: boolean; rewardType: BribeRewardType }> {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '未入座' };
  const session = player.activeBribeSession;
  if (!session || session.sessionId !== sessionId) {
    return { ok: false, error: '贿赂会话已失效' };
  }
  player.activeBribeSession = null;

  if (!isHandInProgress(state) || player.folded || !success) {
    state.updatedAt = Date.now();
    return { ok: true, data: { succeeded: false, rewardType: session.rewardType } };
  }

  if (session.rewardType === 'PEEK') {
    if (state.communityCards.length < 5 && (state.riggedCommunityQueue.length > 0 || state.deck.length > 0)) {
      const nextCard = state.riggedCommunityQueue[0] ?? state.deck[0];
      player.peekInfo = {
        kind: 'COMMUNITY',
        card: nextCard,
        description: `荷官暗示：下一张公共牌是 ${formatCard(nextCard)}`,
      };
    } else {
      const opponents = getActivePlayers(state).filter((p) => p.seatIndex !== player.seatIndex);
      if (opponents.length > 0) {
        const opp = opponents[Math.floor(rng() * opponents.length)];
        const oppCard = opp.holeCards[Math.floor(rng() * opp.holeCards.length)];
        player.peekInfo = {
          kind: 'OPPONENT',
          card: oppCard,
          description: `荷官暗示：${seatLabel(opp.seatIndex)} ${opp.name} 有一张 ${formatCard(oppCard)}`,
        };
      }
    }
  } else if (session.rewardType === 'SPECIFY_DEAL') {
    const now = Date.now();
    player.bribeSpecifyPending = true;
    player.pendingSpecifyAmount += session.amount;
    const existing = state.streetBribes.find((b) => b.playerId === player.playerId);
    if (existing) {
      existing.amount += session.amount;
      existing.rewardType = 'SPECIFY_DEAL';
    } else {
      state.streetBribes.push({
        seatIndex: player.seatIndex,
        playerId: player.playerId,
        amount: session.amount,
        rewardType: 'SPECIFY_DEAL',
        desiredCardId: null,
        firstSucceededAt: now,
      });
    }
  } else {
    // DEAL_FAVOR: record bid and let highest bidder control next community card
    if (state.communityCards.length < 5) {
      const now = Date.now();
      const existing = state.streetBribes.find((b) => b.playerId === player.playerId);
      if (existing) {
        existing.amount += session.amount;
        existing.rewardType = 'DEAL_FAVOR';
        existing.desiredCardId = null;
      } else {
        state.streetBribes.push({
          seatIndex: player.seatIndex,
          playerId: player.playerId,
          amount: session.amount,
          rewardType: 'DEAL_FAVOR',
          desiredCardId: null,
          firstSucceededAt: now,
        });
      }
      reconcileRiggedQueueWithStreetBribes(state, rng);
      if (state.riggedCardOwnerSeat === player.seatIndex && state.riggedCommunityQueue[0]) {
        const queued = state.riggedCommunityQueue[0];
        player.peekInfo = {
          kind: 'COMMUNITY',
          card: queued,
          description: `荷官已暗中安排好牌：下一张公共牌为 ${formatCard(queued)}`,
        };
      } else if (player.holeCards[0]) {
        player.peekInfo = {
          kind: 'COMMUNITY',
          card: player.holeCards[0],
          description: '荷官暗中点了点头收下筹码，将在下一轮发牌时酌情照应',
        };
      }
    }
  }

  state.updatedAt = Date.now();
  return {
    ok: true,
    data: { succeeded: true, rewardType: session.rewardType },
    effects: {
      dealerNod: {
        eventId: makeId('nod'),
        seatIndex: player.seatIndex,
        timestamp: Date.now(),
      },
    },
  };
}

export function acceptBribeCard(
  state: RoomState,
  playerId: string,
  cardId: string,
  slotIndex: 0 | 1,
  rng: () => number = Math.random
): EngineResult {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '未入座' };
  const offer = player.bribeOffer;
  if (!offer) return { ok: false, error: '没有待挑选的暗牌' };
  player.bribeOffer = null;

  if (!isHandInProgress(state) || player.folded) {
    return { ok: false, error: '本手已结束或已弃牌' };
  }
  if (!offer.cards.some((c) => c.id === cardId)) {
    return { ok: false, error: '所选牌不在荷官提供的列表中' };
  }
  const deckIdx = state.deck.findIndex((c) => c.id === cardId);
  if (deckIdx === -1) {
    return { ok: false, error: '该牌已离开牌堆' };
  }
  if (slotIndex !== 0 && slotIndex !== 1) return { ok: false, error: '无效的槽位' };

  const oldCard = player.holeCards[slotIndex];
  const [drawnCard] = state.deck.splice(deckIdx, 1);
  player.holeCards[slotIndex] = drawnCard;
  state.deck.push(oldCard);
  state.deck = shuffleDeck(state.deck, rng);
  state.updatedAt = Date.now();
  return { ok: true };
}

export function specifyBribeDeal(
  state: RoomState,
  playerId: string,
  cardId: string
): EngineResult {
  if (!isHandInProgress(state)) return { ok: false, error: '当前没有进行中的牌局' };
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '未入座' };
  if (player.dead || player.folded) {
    player.bribeSpecifyPending = false;
    return { ok: false, error: '当前无法指定发牌' };
  }
  if (!player.bribeSpecifyPending) {
    return { ok: false, error: '没有待指定的发牌权限' };
  }
  if (state.communityCards.length >= 5) {
    player.bribeSpecifyPending = false;
    player.pendingSpecifyAmount = 0;
    return { ok: false, error: '公共牌已发满 5 张' };
  }

  const inDeck = state.deck.some((c) => c.id === cardId);
  const inQueued = state.riggedCommunityQueue.some((c) => c.id === cardId);
  if (!inDeck && !inQueued) {
    // Do NOT clear bribeSpecifyPending so player can retry choosing another card
    return { ok: false, error: '该牌不在牌堆中（可能已发出或在他人手中），请换一张指定' };
  }

  const existing = state.streetBribes.find((b) => b.playerId === player.playerId);
  if (existing) {
    existing.rewardType = 'SPECIFY_DEAL';
    existing.desiredCardId = cardId;
  } else {
    state.streetBribes.push({
      seatIndex: player.seatIndex,
      playerId: player.playerId,
      amount: player.pendingSpecifyAmount,
      rewardType: 'SPECIFY_DEAL',
      desiredCardId: cardId,
      firstSucceededAt: Date.now(),
    });
  }
  player.bribeSpecifyPending = false;
  player.pendingSpecifyAmount = 0;

  reconcileRiggedQueueWithStreetBribes(state);
  if (state.riggedCardOwnerSeat === player.seatIndex && state.riggedCommunityQueue[0]) {
    const queued = state.riggedCommunityQueue[0];
    player.peekInfo = {
      kind: 'COMMUNITY',
      card: queued,
      description: `荷官已安排：下一张公共牌将发出 ${formatCard(queued)}`,
    };
  } else if (player.holeCards[0]) {
    player.peekInfo = {
      kind: 'COMMUNITY',
      card: player.holeCards[0],
      description: '荷官已收下筹码并记下你的要求，将在下一轮发牌时酌情照应',
    };
  }
  state.updatedAt = Date.now();
  return { ok: true };
}

export function resetGame(state: RoomState, requesterId: string): EngineResult {
  if (requesterId !== state.hostPlayerId) {
    return { ok: false, error: '只有房主可以重新开始' };
  }
  state.street = 'WAITING';
  state.gameOverReason = null;
  state.handNumber = 0;
  state.autoDealAt = null;
  state.turnDeadlineAt = null;
  if (state.config.durationMinutes > 0) {
    state.expiresAt = Date.now() + state.config.durationMinutes * 60_000;
  }
  state.dealerSeatIndex = -1;
  state.smallBlindSeatIndex = -1;
  state.bigBlindSeatIndex = -1;
  state.currentTurnSeatIndex = null;
  state.currentBet = 0;
  state.minRaise = state.config.bigBlind;
  state.pot = 0;
  state.communityCards = [];
  state.riggedCommunityQueue = [];
  state.riggedCardOwnerSeat = null;
  state.streetBribes = [];
  state.deck = [];
  state.lastShowdown = null;
  state.lastObjection = null;

  for (const s of getOccupiedSeats(state)) {
    const nextCarry = s.isBot ? 0 : computeCarryoverBank(s, state.config.maxCarryoverRatio);
    s.baseStartingChips = state.config.startingChips;
    s.carryoverChips = nextCarry;
    s.chips = state.config.startingChips + nextCarry;
    s.initialChips = state.config.startingChips + nextCarry;
    s.exchangedChips = 0;
    s.dead = false;
    s.beheaded = false;
    s.bodyParts = createFullBodyParts();
    s.holeCards = [];
    s.folded = false;
    s.allIn = false;
    s.streetBet = 0;
    s.totalContribution = 0;
    s.actedThisStreet = false;
    s.voluntarilyActedThisHand = false;
    s.unpunishedCheatCount = 0;
    s.cheatedThisStreet = false;
    s.falseObjectedThisHand = false;
    s.peekInfo = null;
    s.bribeOffer = null;
    s.bribeSpecifyPending = false;
    s.pendingSpecifyAmount = 0;
    s.bribeRefundNotice = null;
    s.activeSwapSession = null;
    s.activeBribeSession = null;
    s.ready = s.isBot;
    s.lastActionLabel = s.isBot ? '已准备' : nextCarry > 0 ? `带入赢余 +${nextCarry}` : '';
    s.handsParticipated = 0;
    s.tableDrink = null;
    s.drunkEffect = null;
    s.bossAway = false;
    s.parked = false;
  }

  appendLog(state, '对局已重置，所有玩家身体部位与基础筹码已恢复（赢余按比例封顶带入）');
  return { ok: true };
}

// ======================= EXCHANGE BODY PART FOR CHIPS =======================

export function exchangeBodyPartForChips(
  state: RoomState,
  playerId: string
): EngineResult<{ lostPart: string; gainedChips: number; isBlind: boolean }> {
  if (state.street === 'GAME_OVER') {
    return { ok: false, error: '游戏已结束' };
  }
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '请先入座' };
  if (player.dead) return { ok: false, error: '已阵亡，无法兑换' };

  const { nextParts, lostPart, isBlind } = loseNextBodyPart(player.bodyParts);
  if (!lostPart) {
    return { ok: false, error: '没有可兑换的身体部位了' };
  }

  const gainedChips = getBodyPartChipValue(lostPart, state.config.startingChips);
  player.bodyParts = nextParts;
  player.chips += gainedChips;
  player.exchangedChips += gainedChips;
  const now = Date.now();
  const partText = BODY_PART_LABELS[lostPart];

  appendLog(
    state,
    `${seatLabel(player.seatIndex)} ${player.name} 洗切「${partText}」换取了 ${gainedChips} 筹码`,
    now
  );

  if (isBlind) {
    appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 双目失明，之后只能看字幕出牌！`, now);
  }
  state.updatedAt = now;

  return {
    ok: true,
    data: { lostPart, gainedChips, isBlind },
    effects: {
      partLoss: {
        seatIndex: player.seatIndex,
        part: lostPart,
        timestamp: now,
      },
    },
  };
}

// ======================= REDEEM BODY PART =======================

export function redeemBodyPart(
  state: RoomState,
  playerId: string,
  targetPart?: BodyPartKey
): EngineResult<{ redeemedPart: BodyPartKey; cost: number }> {
  if (state.street === 'GAME_OVER') return { ok: false, error: '游戏已结束' };
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '请先入座' };
  if (player.dead) return { ok: false, error: '已阵亡，无法赎回' };

  const part = targetPart ?? getNextRedeemPart(player.bodyParts);
  if (!part || !BODY_PART_SEQUENCE.includes(part)) {
    return { ok: false, error: '所有身体部位均完好，无需赎回' };
  }
  if (player.bodyParts[part]) {
    return { ok: false, error: `「${BODY_PART_LABELS[part]}」完好，无需赎回` };
  }

  const cost = getBodyPartRedeemCost(part, state.config.startingChips);
  if (player.chips <= cost) {
    return {
      ok: false,
      error: `赎回「${BODY_PART_LABELS[part]}」需要 ${cost} 筹码（且至少保留 1 筹码）`,
    };
  }

  player.chips -= cost;
  player.bodyParts[part] = true;
  player.exchangedChips = Math.max(
    0,
    player.exchangedChips - getBodyPartChipValue(part, state.config.startingChips)
  );
  const now = Date.now();
  appendLog(
    state,
    `${seatLabel(player.seatIndex)} ${player.name} 花费 ${cost} 筹码赎回了「${BODY_PART_LABELS[part]}」`,
    now
  );
  state.updatedAt = now;
  return { ok: true, data: { redeemedPart: part, cost } };
}

// ======================= OBJECTION =======================

export function callObjection(
  state: RoomState,
  accuserPlayerId: string,
  targetSeatIndex: number
): EngineResult<ObjectionResultEvent> {
  if (state.street === 'WAITING' || state.street === 'GAME_OVER') {
    return { ok: false, error: '当前阶段无法提出异议' };
  }
  const accuser = findPlayerSeat(state, accuserPlayerId);
  if (!accuser) return { ok: false, error: '只有入座玩家才能提出异议' };
  if (accuser.dead) return { ok: false, error: '已阵亡，无法提出异议' };
  if (!Number.isInteger(targetSeatIndex) || targetSeatIndex < 0 || targetSeatIndex >= MAX_SEATS) {
    return { ok: false, error: '无效的玩家编号' };
  }
  const target = state.seats[targetSeatIndex];
  if (!target) return { ok: false, error: '该座位空着' };
  if (target.dead) return { ok: false, error: '该玩家已阵亡' };
  if (target.seatIndex === accuser.seatIndex) return { ok: false, error: '不能对自己提出异议' };

  const penaltyUnit = state.config.bigBlind * 2;
  const now = Date.now();

  if (target.unpunishedCheatCount > 0) {
    // Caught red-handed!
    target.unpunishedCheatCount = 0;
    target.activeSwapSession = null;
    target.activeBribeSession = null;
    target.bribeOffer = null;
    target.bribeSpecifyPending = false;
    target.pendingSpecifyAmount = 0;
    state.streetBribes = state.streetBribes.filter((b) => b.playerId !== target.playerId);
    reconcileRiggedQueueWithStreetBribes(state);

    const { nextParts, lostPart, isBlind } = loseNextBodyPart(target.bodyParts);
    target.bodyParts = nextParts;
    const newHoldPose = getHoldPose(nextParts);
    const newVisionState = getVisionState(nextParts);

    const bounty = Math.min(target.chips, penaltyUnit);
    target.chips -= bounty;
    accuser.chips += bounty;

    const event: ObjectionResultEvent = {
      eventId: makeId('obj'),
      accuserSeat: accuser.seatIndex,
      accuserName: accuser.name,
      targetSeat: target.seatIndex,
      targetName: target.name,
      caught: true,
      lostPart,
      newHoldPose,
      newVisionState,
      isBlind,
      beheaded: false,
      bountyAmount: bounty,
      timestamp: now,
    };
    state.lastObjection = event;

    const partText = lostPart ? BODY_PART_LABELS[lostPart] : '无';
    appendLog(
      state,
      `异议成立！${seatLabel(accuser.seatIndex)} 指认 ${seatLabel(target.seatIndex)} ${target.name} 成功，失去「${partText}」，改为${HOLD_POSE_LABELS[newHoldPose]}（赏金 ${bounty}）`,
      now
    );
    if (isBlind) {
      appendLog(state, `${seatLabel(target.seatIndex)} ${target.name} 双目失明，之后只能看字幕出牌！`, now);
    }

    const wasInHand = isHandInProgress(state) && !target.folded && target.holeCards.length > 0;
    const wasTurn = state.currentTurnSeatIndex === target.seatIndex;
    if (wasInHand) {
      target.folded = true;
      target.lastActionLabel = '被抓弃牌';
    }

    if (wasInHand) {
      checkHandCompletionOrAdvance(state, wasTurn ? target.seatIndex : null);
      autoActBossAwayTurns(state);
    }
    if (target.chips <= 0 && (target.folded || !isHandInProgress(state))) {
      processBustDeaths(state);
    }

    return { ok: true, data: event, effects: { objection: event } };
  }

  // False accusation: if ALREADY blind -> BEHEADED & GAME OVER!
  accuser.falseObjectedThisHand = true;
  const wasAlreadyBlind = !accuser.bodyParts.rightEye && !accuser.bodyParts.leftEye;
  if (wasAlreadyBlind) {
    accuser.dead = true;
    accuser.beheaded = true;
    accuser.folded = true;
    accuser.activeSwapSession = null;
    accuser.activeBribeSession = null;
    accuser.bribeOffer = null;
    accuser.bribeSpecifyPending = false;
    accuser.lastActionLabel = '砍头出局';

    state.street = 'GAME_OVER';
    state.currentTurnSeatIndex = null;
    state.gameOverReason = `${seatLabel(accuser.seatIndex)} ${accuser.name} 双目失明指认失败，已被砍头，游戏结束`;

    const event: ObjectionResultEvent = {
      eventId: makeId('obj'),
      accuserSeat: accuser.seatIndex,
      accuserName: accuser.name,
      targetSeat: target.seatIndex,
      targetName: target.name,
      caught: false,
      lostPart: null,
      newHoldPose: getHoldPose(accuser.bodyParts),
      newVisionState: 'blind',
      isBlind: true,
      beheaded: true,
      bountyAmount: 0,
      timestamp: now,
    };
    state.lastObjection = event;
    appendLog(state, state.gameOverReason, now);
    return {
      ok: true,
      data: event,
      effects: {
        objection: event,
        partLoss: { seatIndex: accuser.seatIndex, part: 'head', timestamp: now },
      },
    };
  }

  const { nextParts, lostPart, isBlind } = loseNextBodyPart(accuser.bodyParts);
  accuser.bodyParts = nextParts;
  const newHoldPose = getHoldPose(nextParts);
  const newVisionState = getVisionState(nextParts);

  const event: ObjectionResultEvent = {
    eventId: makeId('obj'),
    accuserSeat: accuser.seatIndex,
    accuserName: accuser.name,
    targetSeat: target.seatIndex,
    targetName: target.name,
    caught: false,
    lostPart,
    newHoldPose,
    newVisionState,
    isBlind,
    beheaded: false,
    bountyAmount: 0,
    timestamp: now,
  };
  state.lastObjection = event;

  const accuserPartText = lostPart ? `失去「${BODY_PART_LABELS[lostPart]}」` : '已无剩余部位';
  appendLog(
    state,
    `异议驳回！${seatLabel(accuser.seatIndex)} ${accuser.name} 误报 ${seatLabel(target.seatIndex)} ${target.name}，${accuserPartText}`,
    now
  );
  if (isBlind) {
    appendLog(state, `${seatLabel(accuser.seatIndex)} ${accuser.name} 双目失明，之后只能看字幕出牌！`, now);
  }

  return { ok: true, data: event, effects: { objection: event } };
}

// ======================= BOSS KEY =======================

export function setBossAway(
  state: RoomState,
  playerId: string,
  away: boolean,
  rng: () => number = Math.random
): EngineResult {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '请先入座' };
  const targetAway = Boolean(away);
  if (player.bossAway === targetAway) {
    return { ok: true };
  }
  const now = Date.now();

  if (targetAway) {
    player.bossAway = true;
    const wasInHand = isHandInProgress(state) && !player.folded && player.holeCards.length > 0;
    player.activeSwapSession = null;
    player.activeBribeSession = null;

    if (!wasInHand) {
      player.lastActionLabel = '老板来了·暂离';
      appendLog(
        state,
        `${seatLabel(player.seatIndex)} ${player.name} 触发老板键暂离，被绅士一拳放倒捆手拖走！`,
        now
      );
    } else {
      const isBlindSeat =
        player.seatIndex === state.smallBlindSeatIndex ||
        player.seatIndex === state.bigBlindSeatIndex;
      const anyVoluntaryAction = getOccupiedSeats(state).some(
        (s) => s.voluntarilyActedThisHand
      );

      if (
        isBlindSeat &&
        !player.voluntarilyActedThisHand &&
        state.street === 'PREFLOP' &&
        !anyVoluntaryAction
      ) {
        // Case A1: Blind-only hand — refund all forced blinds and restart hand to re-pick SB/BB
        for (const s of getOccupiedSeats(state)) {
          if (s.totalContribution > 0) {
            s.chips += s.totalContribution;
            s.totalContribution = 0;
            s.streetBet = 0;
            s.allIn = false;
          }
          if (s.holeCards.length > 0 && s.handsParticipated > 0) {
            s.handsParticipated -= 1;
          }
        }
        state.pot = 0;
        state.deadPotContribution = 0;
        state.currentBet = 0;
        state.handNumber = Math.max(0, state.handNumber - 1);

        const remainingPlayable = getOccupiedSeats(state).filter(isPlayableSeat);
        if (remainingPlayable.length >= 2) {
          appendLog(
            state,
            `${seatLabel(player.seatIndex)} ${player.name} 触发老板键暂离（本手仅下盲注），已取消盲注并重开本手、重新决定大小盲！`,
            now
          );
          beginNewHand(state, rng);
        } else {
          state.street = 'WAITING';
          state.currentTurnSeatIndex = null;
          state.turnDeadlineAt = null;
          state.autoDealAt = null;
          state.communityCards = [];
          state.riggedCommunityQueue = [];
          state.riggedCardOwnerSeat = null;
          state.streetBribes = [];
          state.deck = [];
          state.dealerSeatIndex = -1;
          state.smallBlindSeatIndex = -1;
          state.bigBlindSeatIndex = -1;
          state.minRaise = state.config.bigBlind;
          state.turnSeq += 1;
          for (const s of getOccupiedSeats(state)) {
            s.holeCards = [];
            s.folded = false;
            s.allIn = false;
            s.streetBet = 0;
            s.totalContribution = 0;
            s.actedThisStreet = false;
            s.voluntarilyActedThisHand = false;
            s.unpunishedCheatCount = 0;
            s.cheatedThisStreet = false;
            s.falseObjectedThisHand = false;
            s.peekInfo = null;
            s.bribeOffer = null;
            s.bribeSpecifyPending = false;
            s.pendingSpecifyAmount = 0;
            s.bribeRefundNotice = null;
            s.activeSwapSession = null;
            s.activeBribeSession = null;
            s.lastActionLabel = s.bossAway ? '老板来了·暂离' : s.isBot ? '已准备' : '';
          }
          appendLog(
            state,
            `${seatLabel(player.seatIndex)} ${player.name} 触发老板键暂离（本手仅下盲注），已退还全部盲注，因在线玩家不足 2 人，牌桌回到等待状态！`,
            now
          );
        }
      } else if (
        isBlindSeat &&
        !player.voluntarilyActedThisHand &&
        player.totalContribution > 0
      ) {
        // Case A2: Unacted blind after another player voluntarily acted — cancel & refund own blind
        const wasTurn = state.currentTurnSeatIndex === player.seatIndex;
        const refund = Math.min(state.pot, Math.max(0, player.totalContribution));
        player.chips += refund;
        state.pot -= refund;
        player.totalContribution = 0;
        player.streetBet = 0;
        player.allIn = false;
        state.currentBet = getOccupiedSeats(state).reduce(
          (max, s) => Math.max(max, s.streetBet),
          0
        );
        player.folded = true;
        player.actedThisStreet = true;
        player.lastActionLabel = '老板暂离·退盲';
        if (state.streetBribes.length > 0) {
          reconcileRiggedQueueWithStreetBribes(state);
        }
        appendLog(
          state,
          `${seatLabel(player.seatIndex)} ${player.name} 触发老板键暂离（仅下盲注未行动），已取消并退还盲注 ${refund}！`,
          now
        );
        if (wasTurn) {
          state.turnSeq += 1;
          checkHandCompletionOrAdvance(state, player.seatIndex);
        } else {
          checkHandCompletionOrAdvance(state, null);
        }
        autoActBossAwayTurns(state);
      } else {
        // Case B: Voluntarily acted or non-blind seat — autopilot check/fold
        player.lastActionLabel = '老板暂离·托管';
        appendLog(
          state,
          `${seatLabel(player.seatIndex)} ${player.name} 触发老板键暂离，被绅士一拳放倒捆手拖走（本手托管：无人加注自动过牌，遇加注自动弃牌）！`,
          now
        );
        autoActBossAwayTurns(state);
      }
    }

    state.updatedAt = now;
    return {
      ok: true,
      effects: {
        bossAway: {
          eventId: makeId('boss-away'),
          seatIndex: player.seatIndex,
          playerName: player.name,
          bodyColor: player.bodyColor,
          hatColor: player.hatColor,
          timestamp: now,
        },
      },
    };
  }

  player.bossAway = false;
  player.lastActionLabel =
    isHandInProgress(state) && !player.folded && player.holeCards.length > 0
      ? '已归位继续本手'
      : isHandInProgress(state)
      ? '回归待下一手'
      : '已归位';
  const returnStyle = getBossReturnStyle(player.bodyParts);
  const styleText =
    returnStyle === 'crawl'
      ? '手脚并用爬'
      : returnStyle === 'squat'
      ? '没手下蹲蹦'
      : '没手没脚滚';
  appendLog(
    state,
    `${seatLabel(player.seatIndex)} ${player.name} ${styleText}回了原座位！`,
    now
  );
  state.updatedAt = now;
  return {
    ok: true,
    effects: {
      bossReturn: {
        eventId: makeId('boss-ret'),
        seatIndex: player.seatIndex,
        playerName: player.name,
        bodyColor: player.bodyColor,
        hatColor: player.hatColor,
        returnStyle,
        timestamp: now,
      },
    },
  };
}

// ======================= MULTI-TABLE SEAT PARKING =======================

export function setSeatParked(
  state: RoomState,
  playerId: string,
  parked: boolean
): EngineResult {
  const player = findPlayerSeat(state, playerId);
  if (parked) {
    if (state.config.turnTimeoutSeconds !== 0) {
      return { ok: false, error: '仅出牌不限时房间支持留座去别桌' };
    }
    if (!player) return { ok: false, error: '请先入座后再留座去别桌' };
    if (player.dead) return { ok: false, error: '已阵亡，无法留座去别桌' };
    if (
      isHandInProgress(state) &&
      state.currentTurnSeatIndex === player.seatIndex &&
      !player.folded &&
      !player.allIn
    ) {
      return { ok: false, error: '当前正轮到你出牌，请先行动后再留座去别桌' };
    }
    if (!player.parked) {
      player.parked = true;
      const now = Date.now();
      state.updatedAt = now;
      appendLog(
        state,
        `${seatLabel(player.seatIndex)} ${player.name} 留座前往其他房间（轮到其回合将自动提示）`,
        now
      );
    }
    return { ok: true };
  }

  if (player && player.parked) {
    player.parked = false;
    const now = Date.now();
    state.updatedAt = now;
    appendLog(state, `${seatLabel(player.seatIndex)} ${player.name} 已回到本桌继续游戏`, now);
  }
  return { ok: true };
}

// ======================= APPEARANCE =======================

export function updatePlayerAppearance(
  state: RoomState,
  playerId: string,
  partial: { bodyColor?: unknown; hatColor?: unknown }
): EngineResult<{ bodyColor: string; hatColor: string }> {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '请先入座后再调整火柴人外观' };
  let changed = false;
  if (partial.bodyColor !== undefined) {
    if (!isValidHexColor(partial.bodyColor)) {
      return { ok: false, error: '无效的火柴人颜色格式（需 #RRGGBB）' };
    }
    player.bodyColor = partial.bodyColor.trim().toLowerCase();
    changed = true;
  }
  if (partial.hatColor !== undefined) {
    if (!isValidHexColor(partial.hatColor)) {
      return { ok: false, error: '无效的帽子颜色格式（需 #RRGGBB）' };
    }
    player.hatColor = partial.hatColor.trim().toLowerCase();
    changed = true;
  }
  if (!changed) {
    return { ok: false, error: '请选择要修改的颜色' };
  }
  state.updatedAt = Date.now();
  return { ok: true, data: { bodyColor: player.bodyColor, hatColor: player.hatColor } };
}

// ======================= PROPS & DRINKS =======================

export function useTableProp(
  state: RoomState,
  playerId: string,
  targetSeatIndex: number,
  itemId: PropItemId,
  paidFromInventory = false
): EngineResult<PropThrowEvent> {
  const sender = findPlayerSeat(state, playerId);
  if (!sender) return { ok: false, error: '请先入座' };
  if (sender.dead) return { ok: false, error: '已阵亡，无法使用道具' };
  if (!Number.isInteger(targetSeatIndex) || targetSeatIndex < 0 || targetSeatIndex >= MAX_SEATS) {
    return { ok: false, error: '无效的目标座位' };
  }
  const target = state.seats[targetSeatIndex];
  if (!target) return { ok: false, error: '目标座位空着' };
  if (target.seatIndex === sender.seatIndex) return { ok: false, error: '不能对自己使用道具' };
  const prop = getPropItem(itemId);
  if (!prop) return { ok: false, error: '未知道具' };
  const chipPrice = scaleTableChipPrice(prop.tableChipPrice, state.config.startingChips);

  if (!paidFromInventory) {
    if (sender.chips < chipPrice) {
      return { ok: false, error: `筹码不足，需要 ${chipPrice} 筹码` };
    }
    sender.chips -= chipPrice;
  }

  const now = Date.now();
  const event: PropThrowEvent = {
    eventId: makeId('prop'),
    fromSeat: sender.seatIndex,
    fromName: sender.name,
    toSeat: target.seatIndex,
    toName: target.name,
    itemId: prop.id,
    itemName: prop.name,
    emoji: prop.emoji,
    friendly: prop.friendly,
    usedChips: !paidFromInventory,
    timestamp: now,
  };

  appendLog(
    state,
    `${seatLabel(sender.seatIndex)} ${sender.name} ${prop.actionVerb} ${seatLabel(target.seatIndex)} ${target.name} ${prop.emoji}${prop.name}${!paidFromInventory ? `（-${chipPrice} 筹码）` : ''}`,
    now
  );
  state.updatedAt = now;
  return { ok: true, data: event, effects: { propThrow: event } };
}

export function orderCocktail(
  state: RoomState,
  playerId: string,
  drinkId: string
): EngineResult<WaiterDeliveryEvent> {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '请先入座' };
  if (player.dead) return { ok: false, error: '已阵亡，无法点酒' };
  const drink = getCocktailDrink(drinkId);
  if (!drink) return { ok: false, error: '酒单中没有这款鸡尾酒' };
  const chipPrice = scaleTableChipPrice(drink.chipPrice, state.config.startingChips);
  if (player.chips < chipPrice) {
    return { ok: false, error: `筹码不足，点「${drink.name}」需要 ${chipPrice} 筹码` };
  }

  player.chips -= chipPrice;
  const now = Date.now();
  const readyAt = now + WAITER_DELIVERY_MS;
  player.tableDrink = {
    drinkId: drink.id,
    name: drink.name,
    category: 'cocktail',
    colorHex: drink.colorHex,
    effectHint: drink.effectHint,
    orderedAt: now,
    readyAt,
  };

  const event: WaiterDeliveryEvent = {
    eventId: makeId('waiter'),
    targetSeat: player.seatIndex,
    targetName: player.name,
    drinkId: drink.id,
    drinkName: drink.name,
    category: 'cocktail',
    colorHex: drink.colorHex,
    orderedAt: now,
    readyAt,
  };

  appendLog(
    state,
    `${seatLabel(player.seatIndex)} ${player.name} 花费 ${chipPrice} 筹码点了一杯「${drink.name}」，服务生正送往桌边`,
    now
  );
  state.updatedAt = now;
  return { ok: true, data: event, effects: { waiterDelivery: event } };
}

export function serveFreeSpirit(
  state: RoomState,
  playerId: string,
  drinkId?: string,
  rng: () => number = Math.random
): EngineResult<WaiterDeliveryEvent> {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '请先入座' };
  if (player.dead) return { ok: false, error: '已阵亡，无法送酒' };
  const spirit = (drinkId ? getSpiritDrink(drinkId) : null) ?? pickRandomSpirit(rng);

  const now = Date.now();
  const readyAt = now + WAITER_DELIVERY_MS;
  player.tableDrink = {
    drinkId: spirit.id,
    name: spirit.name,
    category: 'spirit',
    colorHex: spirit.colorHex,
    effectHint: spirit.effectHint,
    orderedAt: now,
    readyAt,
  };

  const event: WaiterDeliveryEvent = {
    eventId: makeId('waiter'),
    targetSeat: player.seatIndex,
    targetName: player.name,
    drinkId: spirit.id,
    drinkName: spirit.name,
    category: 'spirit',
    colorHex: spirit.colorHex,
    orderedAt: now,
    readyAt,
  };

  appendLog(
    state,
    `服务生为 ${seatLabel(player.seatIndex)} ${player.name} 送上赠酒「${spirit.name}」（${spirit.effectHint}）`,
    now
  );
  state.updatedAt = now;
  return { ok: true, data: event, effects: { waiterDelivery: event } };
}

export function drinkTableDrink(state: RoomState, playerId: string): EngineResult {
  const player = findPlayerSeat(state, playerId);
  if (!player) return { ok: false, error: '请先入座' };
  if (player.dead) return { ok: false, error: '已阵亡' };
  const drink = player.tableDrink;
  if (!drink) return { ok: false, error: '桌边目前没有酒' };
  const now = Date.now();
  if (now < drink.readyAt) {
    return { ok: false, error: '服务生正在送酒过来，请稍等片刻' };
  }

  player.tableDrink = null;
  const addMs = drink.category === 'cocktail' ? COCKTAIL_DURATION_MS : SPIRIT_DURATION_MS;
  const prev = player.drunkEffect && now < player.drunkEffect.endsAt ? player.drunkEffect : null;

  if (prev) {
    player.drunkEffect = {
      drinkId: drink.drinkId,
      drinkName: drink.name,
      category: prev.category === 'spirit' || drink.category === 'spirit' ? 'spirit' : 'cocktail',
      startedAt: prev.startedAt,
      endsAt: prev.endsAt + addMs,
      stabilizeCheat: Boolean(prev.stabilizeCheat || drink.category === 'cocktail'),
    };
    const addMins = Math.round(addMs / 60_000);
    const leftMins = ((player.drunkEffect.endsAt - now) / 60_000).toFixed(1).replace(/\.0$/, '');
    appendLog(
      state,
      `${seatLabel(player.seatIndex)} ${player.name} 又喝了一杯「${drink.name}」，眩晕时间叠加 +${addMins} 分钟（共剩约 ${leftMins} 分钟）${drink.category === 'cocktail' ? '，出千更稳了！' : '！'}`,
      now
    );
  } else if (drink.category === 'cocktail') {
    player.drunkEffect = {
      drinkId: drink.drinkId,
      drinkName: drink.name,
      category: 'cocktail',
      startedAt: now,
      endsAt: now + COCKTAIL_DURATION_MS,
      stabilizeCheat: true,
    };
    appendLog(
      state,
      `${seatLabel(player.seatIndex)} ${player.name} 品了一口「${drink.name}」，微醺上头但手稳了不少！`,
      now
    );
  } else {
    player.drunkEffect = {
      drinkId: drink.drinkId,
      drinkName: drink.name,
      category: 'spirit',
      startedAt: now,
      endsAt: now + SPIRIT_DURATION_MS,
      stabilizeCheat: false,
    };
    appendLog(
      state,
      `${seatLabel(player.seatIndex)} ${player.name} 饮下「${drink.name}」……一阵头晕目眩慢慢袭来！`,
      now
    );
  }

  state.updatedAt = now;
  return { ok: true };
}

// ======================= SANITIZED CLIENT VIEW =======================

export function buildClientView(state: RoomState, viewerPlayerId: string): ClientRoomView {
  const now = Date.now();
  const isShowdown = state.street === 'SHOWDOWN';
  let selfPrivate: ClientRoomView['selfPrivate'] = null;

  const seats: Array<ClientSeatView | null> = state.seats.map((s) => {
    if (!s) return null;
    if (s.drunkEffect && now >= s.drunkEffect.endsAt) {
      s.drunkEffect = null;
    }
    const isSelf = s.playerId === viewerPlayerId;
    const holdPose = getHoldPose(s.bodyParts);
    const visionState = getVisionState(s.bodyParts);
    const showHoleCards = isSelf || (isShowdown && !s.folded && s.holeCards.length > 0);

    if (isSelf) {
      const nextPart = getNextBodyPart(s.bodyParts);
      selfPrivate = {
        seatIndex: s.seatIndex,
        activeSwapSession: s.activeSwapSession,
        activeBribeSession: s.activeBribeSession,
        bribeOffer: s.bribeOffer,
        bribeSpecifyPending: s.bribeSpecifyPending,
        bribeRefundNotice: s.bribeRefundNotice ? { ...s.bribeRefundNotice } : null,
        peekInfo: s.peekInfo,
        cheatedThisStreet: s.cheatedThisStreet,
        unpunishedCheatCount: s.unpunishedCheatCount,
        falseObjectedThisHand: s.falseObjectedThisHand,
        qteDifficulty: getQteDifficulty(s.bodyParts, isPlayerCheatStabilized(s, now)),
        nextExchangePart: nextPart
          ? {
              part: nextPart,
              label: BODY_PART_LABELS[nextPart],
              chips: getBodyPartChipValue(nextPart, state.config.startingChips),
              willCauseBlind: nextPart === 'leftEye',
            }
          : null,
        redeemableParts: getRedeemableParts(s.bodyParts, state.config.startingChips),
      };
    }

    return {
      seatIndex: s.seatIndex,
      playerId: s.playerId,
      name: s.name,
      isBot: s.isBot,
      connected: s.connected,
      ready: s.ready,
      chips: s.chips,
      baseStartingChips: s.baseStartingChips,
      carryoverChips: s.carryoverChips,
      initialChips: s.initialChips,
      exchangedChips: s.exchangedChips,
      netProfit: s.chips - (s.initialChips + s.exchangedChips),
      dead: s.dead,
      beheaded: s.beheaded,
      bodyParts: { ...s.bodyParts },
      holdPose,
      visionState,
      holeCardCount: s.holeCards.length,
      holeCards: showHoleCards ? s.holeCards.slice() : null,
      folded: s.folded,
      allIn: s.allIn,
      streetBet: s.streetBet,
      totalContribution: s.totalContribution,
      lastActionLabel: s.lastActionLabel,
      falseObjectedThisHand: s.falseObjectedThisHand,
      isSelf,
      isDealer: s.seatIndex === state.dealerSeatIndex,
      isSmallBlind: s.seatIndex === state.smallBlindSeatIndex,
      isBigBlind: s.seatIndex === state.bigBlindSeatIndex,
      isTurn: s.seatIndex === state.currentTurnSeatIndex,
      handsParticipated: s.handsParticipated,
      tableDrink: s.tableDrink ? { ...s.tableDrink } : null,
      drunkEffect: s.drunkEffect ? { ...s.drunkEffect } : null,
      bodyColor: s.bodyColor || getDefaultSeatAppearance(s.seatIndex).bodyColor,
      hatColor: s.hatColor || getDefaultSeatAppearance(s.seatIndex).hatColor,
      bossAway: Boolean(s.bossAway),
      parked: Boolean(s.parked),
    };
  });

  return {
    roomCode: state.roomCode,
    roomName: state.roomName,
    hostPlayerId: state.hostPlayerId,
    selfPlayerId: viewerPlayerId,
    isHost: state.hostPlayerId === viewerPlayerId,
    config: { ...state.config },
    street: state.street,
    handNumber: state.handNumber,
    dealerSeatIndex: state.dealerSeatIndex,
    smallBlindSeatIndex: state.smallBlindSeatIndex,
    bigBlindSeatIndex: state.bigBlindSeatIndex,
    currentTurnSeatIndex: state.currentTurnSeatIndex,
    currentBet: state.currentBet,
    minRaise: state.minRaise,
    pot: state.pot,
    communityCards: state.communityCards.slice(),
    seats,
    members: Object.values(state.members).map((m) => ({ ...m })),
    selfPrivate,
    lastShowdown: state.lastShowdown,
    lastObjection: state.lastObjection,
    gameOverReason: state.gameOverReason,
    logs: state.logs.slice(-25),
    updatedAt: state.updatedAt,
    expiresAt: state.expiresAt,
    autoDealAt: state.autoDealAt,
    turnDeadlineAt: state.turnDeadlineAt,
  };
}

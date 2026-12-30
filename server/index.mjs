import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

import {
  acceptBribeCard,
  addBot,
  addBotAsAdmin,
  adminUpdateConfig,
  buildClientView,
  callObjection,
  closeExpiredRoom,
  countDealEligiblePlayers,
  createRoomState,
  drinkTableDrink,
  exchangeBodyPartForChips,
  findPlayerSeat,
  getMaxCarryoverChips,
  getOccupiedSeats,
  handleBetAction,
  handleTurnTimeout,
  hasHumanAwaitingWashCut,
  isRoomExpired,
  joinRoom,
  kickPlayer,
  leaveRoom,
  markPlayerDisconnected,
  orderCocktail,
  rebuyChips,
  redeemBodyPart,
  removeBot,
  resetGame,
  resetRoomToWaiting,
  resolveCheatBribe,
  resolveCheatSwap,
  serveFreeSpirit,
  setBossAway,
  sitDown,
  specifyBribeDeal,
  standUp,
  startCheatBribe,
  startCheatSwap,
  startGame,
  startNextHand,
  toggleReady,
  updateConfig,
  updatePlayerAppearance,
  useTableProp,
} from './dist-engine/pokerEngine.js';
import { getPropItem } from './dist-engine/items.js';
import { decideBotAction, maybeBotCheatOrObject } from './dist-engine/botAi.js';
import { createStatsStore } from './statsStore.mjs';
import { createAdminStore, DEFAULT_ADMIN_PASSWORD } from './adminStore.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DIST_DIR = path.resolve(__dirname, '../dist');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function generateRoomCode(existing) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 40; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function generatePlayerId() {
  return `p-${crypto.randomBytes(6).toString('hex')}`;
}

function safeSend(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function getLocalLanIps() {
  const ips = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push(info.address);
      }
    }
  }
  return ips;
}

export function createPokerServer(options = {}) {
  const distDir = path.resolve(options.distDir || DEFAULT_DIST_DIR);
  const host = options.host || process.env.HOST || '0.0.0.0';
  const port = options.port !== undefined ? Number(options.port) : Number(process.env.PORT || 3001);
  const keepaliveMs = options.keepaliveMs ?? 25000;
  const botDelayMinMs = options.botDelayMinMs ?? 850;
  const botDelayMaxMs = options.botDelayMaxMs ?? 1500;
  const roomCleanupDelayMs = options.roomCleanupDelayMs ?? 10 * 60 * 1000;
  const disconnectGraceMs = options.disconnectGraceMs ?? 120000;
  const disconnectTurnTimeoutMs = options.disconnectTurnTimeoutMs ?? 5000;
  const autoDealWaitMs = options.autoDealWaitMs ?? 4000;
  const autoNextHandMs = options.autoNextHandMs ?? 5000;
  const humanTurnTimeoutMs = options.humanTurnTimeoutMs ?? null;
  const statsFilePath =
    options.statsFilePath !== undefined
      ? options.statsFilePath
      : path.resolve(__dirname, 'data/player-stats.json');
  const statsStore = createStatsStore(statsFilePath);
  const adminConfigFilePath =
    options.adminConfigFilePath !== undefined
      ? options.adminConfigFilePath
      : options.statsFilePath === null
      ? null
      : path.resolve(__dirname, 'data/admin-config.json');
  const persistentRoomsFilePath =
    options.persistentRoomsFilePath !== undefined
      ? options.persistentRoomsFilePath
      : options.statsFilePath === null
      ? null
      : path.resolve(__dirname, 'data/persistent-rooms.json');
  const seedDefaultRoom = options.seedDefaultRoom ?? options.statsFilePath !== null;
  const adminStore = createAdminStore({
    adminConfigFilePath,
    persistentRoomsFilePath,
    adminPassword: options.adminPassword ?? null,
  });
  /** @type {Map<string, number>} token -> expiresAt */
  const adminSessions = new Map();
  const ADMIN_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

  /**
   * @type {Map<string, {
   *   state: any,
   *   clients: Map<string, WebSocket>,
   *   botTimer: ReturnType<typeof setTimeout> | null,
   *   turnTimeoutTimer: ReturnType<typeof setTimeout> | null,
   *   turnTimerKey: string | null,
   *   autoDealTimer: ReturnType<typeof setTimeout> | null,
   *   autoDealMode: 'WAITING' | 'SHOWDOWN' | null,
   *   expiryTimer: ReturnType<typeof setTimeout> | null,
   *   disconnectTimers: Map<string, ReturnType<typeof setTimeout>>,
   *   cleanupTimer: ReturnType<typeof setTimeout> | null,
   *   lastRecordedHand: number,
   * }>}
   */
  const rooms = new Map();

  /** @type {WeakMap<WebSocket, { playerId: string, roomCode: string | null, isAlive: boolean }>} */
  const socketMeta = new WeakMap();

  function isHandActive(state) {
    return state.street !== 'WAITING' && state.street !== 'SHOWDOWN' && state.street !== 'GAME_OVER';
  }

  function isRoomRetainedWhenEmpty(state, now = Date.now()) {
    if (state.config.persistent) return true;
    return state.expiresAt !== null && now < state.expiresAt && state.street !== 'GAME_OVER';
  }

  function syncPersistentRoomsToDisk() {
    const list = [];
    for (const [code, entry] of rooms.entries()) {
      if (!entry.state.config.persistent && !entry.state.config.paused) continue;
      list.push({
        roomCode: code,
        config: { ...entry.state.config },
        botCount: getOccupiedSeats(entry.state).filter((s) => s.isBot).length,
      });
    }
    adminStore.savePersistentRooms(list);
    return list.length;
  }

  function createManagedRoom(roomCode, config = {}, botCount = 0) {
    const code = String(roomCode || '').trim().toUpperCase() || generateRoomCode(rooms);
    const mergedCfg = {
      ...config,
      persistent: config.persistent !== undefined ? Boolean(config.persistent) : true,
      autoDeal: config.autoDeal !== undefined ? Boolean(config.autoDeal) : true,
      durationMinutes: config.durationMinutes !== undefined ? Number(config.durationMinutes) : 0,
    };
    const state = createRoomState(code, '', '服主', mergedCfg);
    state.members = {};
    state.hostPlayerId = '';
    const safeBots = Math.max(0, Math.min(8, Math.floor(Number(botCount) || 0)));
    for (let i = 0; i < safeBots; i++) {
      addBotAsAdmin(state);
    }
    const entry = {
      state,
      clients: new Map(),
      botTimer: null,
      turnTimeoutTimer: null,
      turnTimerKey: null,
      autoDealTimer: null,
      autoDealMode: null,
      expiryTimer: null,
      disconnectTimers: new Map(),
      cleanupTimer: null,
      lastRecordedHand: 0,
      lastSeatByPlayer: new Map(),
    };
    rooms.set(code, entry);
    scheduleRoomExpiry(code);
    return entry;
  }

  function serializeAdminRoom(code, entry) {
    const seated = getOccupiedSeats(entry.state);
    return {
      roomCode: code,
      roomName: entry.state.roomName || `房间 ${code}`,
      persistent: Boolean(entry.state.config.persistent),
      paused: Boolean(entry.state.config.paused),
      hostName:
        entry.clients.size === 0
          ? '暂无在线'
          : entry.state.members[entry.state.hostPlayerId]?.name || '服主',
      playerCount: seated.length,
      humanCount: seated.filter((s) => !s.isBot).length,
      botCount: seated.filter((s) => s.isBot).length,
      street: entry.state.street,
      handNumber: entry.state.handNumber,
      expiresAt: entry.state.expiresAt,
      config: { ...entry.state.config },
    };
  }

  function listPublicRooms() {
    const out = [];
    const now = Date.now();
    for (const [code, entry] of rooms.entries()) {
      if (entry.state.config.paused) continue;
      const retained = isRoomRetainedWhenEmpty(entry.state, now);
      if (entry.clients.size === 0 && !retained) continue;
      if (entry.clients.size === 0 && entry.state.street === 'GAME_OVER' && !entry.state.config.persistent) {
        continue;
      }
      const seated = getOccupiedSeats(entry.state);
      out.push({
        roomCode: code,
        roomName: entry.state.roomName || `房间 ${code}`,
        hostName:
          entry.clients.size === 0
            ? '暂无在线'
            : entry.state.members[entry.state.hostPlayerId]?.name || '房主',
        playerCount: seated.length,
        humanCount: seated.filter((s) => !s.isBot).length,
        maxSeats: 10,
        street: entry.state.street,
        handNumber: entry.state.handNumber,
        allowCheating: entry.state.config.allowCheating,
        blinds: `${entry.state.config.smallBlind}/${entry.state.config.bigBlind}`,
        durationMinutes: entry.state.config.durationMinutes,
        expiresAt: entry.state.expiresAt,
        autoDeal: entry.state.config.autoDeal,
        turnTimeoutSeconds: entry.state.config.turnTimeoutSeconds,
        persistent: Boolean(entry.state.config.persistent),
        startingChips: entry.state.config.startingChips,
        aiCatchLevel: entry.state.config.aiCatchLevel || 'medium',
        maxCarryoverRatio: entry.state.config.maxCarryoverRatio ?? 0.5,
      });
    }
    out.sort((a, b) => {
      if (a.persistent !== b.persistent) return a.persistent ? -1 : 1;
      if (b.humanCount !== a.humanCount) return b.humanCount - a.humanCount;
      return b.playerCount - a.playerCount;
    });
    return out;
  }

  function broadcastLobbyRoomList() {
    if (!wss) return;
    const payload = JSON.stringify({ type: 'ROOM_LIST', rooms: listPublicRooms() });
    for (const ws of wss.clients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const meta = socketMeta.get(ws);
      if (meta && meta.roomCode === null) {
        ws.send(payload);
      }
    }
  }

  function recordHandIfSettled(room) {
    const st = room.state;
    if (
      st.handNumber > (room.lastRecordedHand || 0) &&
      (st.street === 'SHOWDOWN' || st.street === 'GAME_OVER') &&
      st.lastShowdown
    ) {
      room.lastRecordedHand = st.handNumber;
      statsStore.recordHandResult(st);
    }
  }

  function recordSeatSessionBeforeExit(room, playerId) {
    const seat = findPlayerSeat(room.state, playerId);
    if (seat && !seat.isBot) {
      statsStore.recordSessionEnd(
        playerId,
        seat,
        room.state.roomCode,
        room.state.handNumber,
        room.state.config.maxCarryoverRatio
      );
    }
  }

  function broadcastRoomState(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return;
    recordHandIfSettled(room);
    for (const [playerId, ws] of room.clients.entries()) {
      if (ws.readyState === WebSocket.OPEN) {
        safeSend(ws, {
          type: 'ROOM_STATE',
          view: buildClientView(room.state, playerId),
        });
      }
    }
  }

  function broadcastEvent(roomCode, payload) {
    const room = rooms.get(roomCode);
    if (!room) return;
    for (const ws of room.clients.values()) {
      safeSend(ws, payload);
    }
  }

  function emitSideEffects(roomCode, effects) {
    if (!effects) return;
    if (effects.twitch) {
      broadcastEvent(roomCode, { type: 'TWITCH', twitch: effects.twitch });
    }
    if (effects.objection) {
      broadcastEvent(roomCode, { type: 'OBJECTION_EVENT', event: effects.objection });
    }
    if (effects.dealerNod) {
      broadcastEvent(roomCode, { type: 'DEALER_NOD', nod: effects.dealerNod });
    }
    if (effects.partLoss) {
      broadcastEvent(roomCode, { type: 'PART_LOSS', partLoss: effects.partLoss });
    }
    if (effects.propThrow) {
      broadcastEvent(roomCode, { type: 'PROP_THROW', event: effects.propThrow });
    }
    if (effects.waiterDelivery) {
      broadcastEvent(roomCode, { type: 'WAITER_DELIVERY', event: effects.waiterDelivery });
    }
    if (effects.bossAway) {
      broadcastEvent(roomCode, { type: 'BOSS_AWAY', event: effects.bossAway });
    }
    if (effects.bossReturn) {
      broadcastEvent(roomCode, { type: 'BOSS_RETURN', event: effects.bossReturn });
    }
  }

  function clearBotTimer(room) {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  function clearTurnTimeout(room) {
    if (room.turnTimeoutTimer) {
      clearTimeout(room.turnTimeoutTimer);
      room.turnTimeoutTimer = null;
    }
    room.turnTimerKey = null;
  }

  function clearDisconnectTimer(room, playerId) {
    const t = room.disconnectTimers.get(playerId);
    if (t) {
      clearTimeout(t);
      room.disconnectTimers.delete(playerId);
    }
  }

  function clearAutoDeal(room) {
    if (room.autoDealTimer) {
      clearTimeout(room.autoDealTimer);
      room.autoDealTimer = null;
    }
    room.autoDealMode = null;
  }

  function clearExpiryTimer(room) {
    if (room.expiryTimer) {
      clearTimeout(room.expiryTimer);
      room.expiryTimer = null;
    }
  }

  function clearAllRoomTimers(room) {
    clearBotTimer(room);
    clearTurnTimeout(room);
    clearAutoDeal(room);
    clearExpiryTimer(room);
    for (const t of room.disconnectTimers.values()) clearTimeout(t);
    room.disconnectTimers.clear();
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
  }

  function scheduleRoomExpiry(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return;
    clearExpiryTimer(room);
    const { expiresAt, street } = room.state;
    if (!expiresAt || street === 'GAME_OVER') return;
    const delay = Math.max(0, expiresAt - Date.now());
    room.expiryTimer = setTimeout(() => {
      const cur = rooms.get(roomCode);
      if (!cur) return;
      cur.expiryTimer = null;
      if (cur.clients.size === 0) {
        clearAllRoomTimers(cur);
        rooms.delete(roomCode);
        broadcastLobbyRoomList();
        return;
      }
      if (!isHandActive(cur.state)) {
        if (closeExpiredRoom(cur.state)) {
          clearAutoDeal(cur);
          broadcastRoomState(roomCode);
          broadcastLobbyRoomList();
        }
      }
    }, delay);
    if (typeof room.expiryTimer.unref === 'function') room.expiryTimer.unref();
  }

  function scheduleAutoDealIfNeeded(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return;
    const state = room.state;

    if (isRoomExpired(state) && !isHandActive(state) && state.street !== 'GAME_OVER') {
      clearAutoDeal(room);
      if (closeExpiredRoom(state)) {
        broadcastRoomState(roomCode);
      }
      return;
    }

    if (state.street === 'GAME_OVER' || isHandActive(state)) {
      clearAutoDeal(room);
      if (state.autoDealAt !== null) {
        state.autoDealAt = null;
        broadcastRoomState(roomCode);
      }
      return;
    }

    if (state.street === 'WAITING') {
      const eligible =
        room.clients.size > 0 &&
        countDealEligiblePlayers(state) >= 2 &&
        Boolean(state.config.autoDeal);
      if (!eligible) {
        clearAutoDeal(room);
        if (state.autoDealAt !== null) {
          state.autoDealAt = null;
          broadcastRoomState(roomCode);
        }
        return;
      }
      if (room.autoDealMode === 'WAITING' && room.autoDealTimer) return;
      clearAutoDeal(room);
      room.autoDealMode = 'WAITING';
      state.autoDealAt = Date.now() + autoDealWaitMs;
      broadcastRoomState(roomCode);
      room.autoDealTimer = setTimeout(() => {
        const cur = rooms.get(roomCode);
        if (!cur) return;
        clearAutoDeal(cur);
        const st = cur.state;
        if (st.street !== 'WAITING' || !st.config.autoDeal || cur.clients.size === 0) return;
        if (isRoomExpired(st)) {
          if (closeExpiredRoom(st)) broadcastRoomState(roomCode);
          return;
        }
        if (countDealEligiblePlayers(st) < 2) {
          scheduleAutoDealIfNeeded(roomCode);
          return;
        }
        startGame(st, st.hostPlayerId, Math.random, true);
        broadcastRoomState(roomCode);
        scheduleBotTurnIfNeeded(roomCode);
        scheduleTurnTimeoutIfNeeded(roomCode);
        scheduleAutoDealIfNeeded(roomCode);
      }, autoDealWaitMs);
      if (typeof room.autoDealTimer.unref === 'function') room.autoDealTimer.unref();
      return;
    }

    if (state.street === 'SHOWDOWN') {
      if (room.clients.size > 0 && countDealEligiblePlayers(state) >= 2) {
        if (room.autoDealMode === 'SHOWDOWN' && room.autoDealTimer) return;
        clearAutoDeal(room);
        room.autoDealMode = 'SHOWDOWN';
        state.autoDealAt = Date.now() + autoNextHandMs;
        broadcastRoomState(roomCode);
        room.autoDealTimer = setTimeout(() => {
          const cur = rooms.get(roomCode);
          if (!cur) return;
          clearAutoDeal(cur);
          const st = cur.state;
          if (st.street !== 'SHOWDOWN' || cur.clients.size === 0) return;
          if (isRoomExpired(st)) {
            if (closeExpiredRoom(st)) broadcastRoomState(roomCode);
            return;
          }
          if (countDealEligiblePlayers(st) >= 2) {
            startNextHand(st, null);
            broadcastRoomState(roomCode);
            scheduleBotTurnIfNeeded(roomCode);
            scheduleTurnTimeoutIfNeeded(roomCode);
            scheduleAutoDealIfNeeded(roomCode);
          } else {
            scheduleAutoDealIfNeeded(roomCode);
          }
        }, autoNextHandMs);
        if (typeof room.autoDealTimer.unref === 'function') room.autoDealTimer.unref();
        return;
      }

      clearAutoDeal(room);
      clearTurnTimeout(room);
      if (state.street !== 'GAME_OVER' && !hasHumanAwaitingWashCut(state)) {
        state.street = 'WAITING';
        state.autoDealAt = null;
        state.turnDeadlineAt = null;
        broadcastRoomState(roomCode);
      } else if (state.autoDealAt !== null || state.turnDeadlineAt !== null) {
        state.autoDealAt = null;
        state.turnDeadlineAt = null;
        broadcastRoomState(roomCode);
      }
    }
  }

  function scheduleTurnTimeoutIfNeeded(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return;
    const state = room.state;

    const turnSeat = state.currentTurnSeatIndex;
    const occupiedCount = getOccupiedSeats(state).length;
    if (
      !isHandActive(state) ||
      turnSeat === null ||
      turnSeat === undefined ||
      occupiedCount < 2 ||
      room.clients.size === 0
    ) {
      clearTurnTimeout(room);
      if (state.turnDeadlineAt !== null) {
        state.turnDeadlineAt = null;
        broadcastRoomState(roomCode);
      }
      return;
    }

    const player = state.seats[turnSeat];
    if (!player || player.isBot) {
      clearTurnTimeout(room);
      if (state.turnDeadlineAt !== null) {
        state.turnDeadlineAt = null;
        broadcastRoomState(roomCode);
      }
      return;
    }

    const isOffline = !player.connected;
    let delayMs;
    if (isOffline) {
      delayMs = disconnectTurnTimeoutMs;
    } else if (state.config.turnTimeoutSeconds > 0) {
      delayMs = humanTurnTimeoutMs !== null ? humanTurnTimeoutMs : state.config.turnTimeoutSeconds * 1000;
    } else {
      clearTurnTimeout(room);
      if (state.turnDeadlineAt !== null) {
        state.turnDeadlineAt = null;
        broadcastRoomState(roomCode);
      }
      return;
    }

    const expectedHand = state.handNumber;
    const expectedSeq = state.turnSeq;
    const key = `${expectedHand}:${expectedSeq}:${turnSeat}:${isOffline ? 'off' : 'on'}:${state.config.turnTimeoutSeconds}`;
    if (room.turnTimerKey === key && room.turnTimeoutTimer) return;

    clearTurnTimeout(room);
    room.turnTimerKey = key;
    state.turnDeadlineAt = Date.now() + delayMs;
    broadcastRoomState(roomCode);

    room.turnTimeoutTimer = setTimeout(() => {
      const activeRoom = rooms.get(roomCode);
      if (!activeRoom) return;
      activeRoom.turnTimeoutTimer = null;
      activeRoom.turnTimerKey = null;
      const st = activeRoom.state;
      if (!isHandActive(st)) return;
      if (st.handNumber !== expectedHand || st.turnSeq !== expectedSeq || st.currentTurnSeatIndex !== turnSeat) {
        scheduleTurnTimeoutIfNeeded(roomCode);
        return;
      }
      if (getOccupiedSeats(st).length < 2 || activeRoom.clients.size === 0) {
        st.turnDeadlineAt = null;
        broadcastRoomState(roomCode);
        return;
      }
      const p = st.seats[turnSeat];
      if (!p || p.isBot) return;

      handleTurnTimeout(st, p.playerId, isOffline);
      broadcastRoomState(roomCode);
      scheduleBotTurnIfNeeded(roomCode);
      scheduleTurnTimeoutIfNeeded(roomCode);
      scheduleAutoDealIfNeeded(roomCode);
    }, delayMs);
    if (typeof room.turnTimeoutTimer.unref === 'function') room.turnTimeoutTimer.unref();
  }

  function scheduleCleanupIfEmpty(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return;
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    if (room.state.config.persistent || room.state.config.paused) return;
    if (room.clients.size === 0) {
      const remainingToExpiry =
        room.state.expiresAt !== null && room.state.street !== 'GAME_OVER'
          ? Math.max(0, room.state.expiresAt - Date.now()) + 60_000
          : 0;
      const delay = Math.max(roomCleanupDelayMs, remainingToExpiry);
      room.cleanupTimer = setTimeout(() => {
        const cur = rooms.get(roomCode);
        if (cur && cur.clients.size === 0 && !cur.state.config.persistent) {
          clearAllRoomTimers(cur);
          rooms.delete(roomCode);
          broadcastLobbyRoomList();
        }
      }, delay);
      if (typeof room.cleanupTimer.unref === 'function') room.cleanupTimer.unref();
    }
  }

  function scheduleBotTurnIfNeeded(roomCode) {
    const room = rooms.get(roomCode);
    if (!room) return;
    clearBotTimer(room);

    const state = room.state;
    if (state.street === 'WAITING' || state.street === 'SHOWDOWN' || state.street === 'GAME_OVER') return;
    const turnSeat = state.currentTurnSeatIndex;
    if (turnSeat === null || turnSeat === undefined) return;
    const seatPlayer = state.seats[turnSeat];
    if (!seatPlayer || !seatPlayer.isBot) return;

    const span = Math.max(0, botDelayMaxMs - botDelayMinMs);
    const delay = botDelayMinMs + Math.floor(Math.random() * (span + 1));

    room.botTimer = setTimeout(() => {
      const activeRoom = rooms.get(roomCode);
      if (!activeRoom) return;
      activeRoom.botTimer = null;
      const st = activeRoom.state;
      if (st.street === 'WAITING' || st.street === 'SHOWDOWN' || st.street === 'GAME_OVER') return;
      if (st.currentTurnSeatIndex !== turnSeat) {
        scheduleBotTurnIfNeeded(roomCode);
        return;
      }
      const bot = st.seats[turnSeat];
      if (!bot || !bot.isBot) return;

      // AI bots do not cheat; they only occasionally catch a cheating human
      const cheatDecision = maybeBotCheatOrObject(st, turnSeat);
      if (cheatDecision && cheatDecision.kind === 'OBJECT') {
        const objRes = callObjection(st, bot.playerId, cheatDecision.targetSeatIndex);
        if (objRes.ok) {
          emitSideEffects(roomCode, objRes.effects);
          broadcastRoomState(roomCode);
          scheduleBotTurnIfNeeded(roomCode);
          scheduleTurnTimeoutIfNeeded(roomCode);
          scheduleAutoDealIfNeeded(roomCode);
          return;
        }
      }

      if (
        st.street === 'WAITING' ||
        st.street === 'SHOWDOWN' ||
        st.street === 'GAME_OVER' ||
        st.currentTurnSeatIndex !== turnSeat
      ) {
        scheduleBotTurnIfNeeded(roomCode);
        scheduleTurnTimeoutIfNeeded(roomCode);
        scheduleAutoDealIfNeeded(roomCode);
        return;
      }

      const move = decideBotAction(st, turnSeat);
      const res = handleBetAction(st, bot.playerId, move.action, move.raiseTo);
      if (!res.ok) {
        // Fallback safety
        handleBetAction(st, bot.playerId, 'CHECK');
        if (st.currentTurnSeatIndex === turnSeat) {
          handleBetAction(st, bot.playerId, 'FOLD');
        }
      }
      broadcastRoomState(roomCode);
      scheduleBotTurnIfNeeded(roomCode);
      scheduleTurnTimeoutIfNeeded(roomCode);
      scheduleAutoDealIfNeeded(roomCode);
    }, delay);
  }

  function resetEmptyTimedRoomToWaiting(room) {
    const st = room.state;
    if (room.clients.size > 0 || !isRoomRetainedWhenEmpty(st)) return;
    clearBotTimer(room);
    clearTurnTimeout(room);
    clearAutoDeal(room);
    resetRoomToWaiting(st);
  }

  function maybeBroadcastSackKidnap(room, roomCode, playerId) {
    const seat = findPlayerSeat(room.state, playerId);
    if (!seat || seat.isBot) return;
    const netProfit = (seat.chips || 0) - ((seat.initialChips || 0) + (seat.exchangedChips || 0));
    const actuallyPlayed =
      (seat.handsParticipated || 0) > 0 ||
      netProfit < 0 ||
      (seat.exchangedChips || 0) > 0 ||
      seat.dead;
    if (actuallyPlayed && (netProfit < 0 || seat.dead || seat.beheaded)) {
      broadcastEvent(roomCode, {
        type: 'SACK_KIDNAP',
        event: {
          eventId: `kidnap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          seatIndex: seat.seatIndex,
          playerName: seat.name,
          netProfit,
          timestamp: Date.now(),
        },
      });
    }
  }

  function detachSocketFromRoom(ws, permanentLeave) {
    const meta = socketMeta.get(ws);
    if (!meta || !meta.roomCode) return;
    const roomCode = meta.roomCode;
    const playerId = meta.playerId;
    const room = rooms.get(roomCode);
    meta.roomCode = null;
    if (!room) return;
    if (room.clients.get(playerId) === ws) {
      room.clients.delete(playerId);
    }
    if (permanentLeave) {
      clearDisconnectTimer(room, playerId);
      recordHandIfSettled(room);
      recordSeatSessionBeforeExit(room, playerId);
      maybeBroadcastSackKidnap(room, roomCode, playerId);
      leaveRoom(room.state, playerId);
      resetEmptyTimedRoomToWaiting(room);
      broadcastRoomState(roomCode);
      scheduleBotTurnIfNeeded(roomCode);
      scheduleTurnTimeoutIfNeeded(roomCode);
      scheduleAutoDealIfNeeded(roomCode);
    } else {
      markPlayerDisconnected(room.state, playerId);
      // Do NOT reset the room during the grace window so brief disconnects/refreshes restore the exact seat & hand!
      broadcastRoomState(roomCode);
      scheduleTurnTimeoutIfNeeded(roomCode);
      scheduleAutoDealIfNeeded(roomCode);
      clearDisconnectTimer(room, playerId);
      const timer = setTimeout(() => {
        const cur = rooms.get(roomCode);
        if (!cur) return;
        cur.disconnectTimers.delete(playerId);
        if (cur.clients.has(playerId)) return;
        recordHandIfSettled(cur);
        recordSeatSessionBeforeExit(cur, playerId);
        maybeBroadcastSackKidnap(cur, roomCode, playerId);
        leaveRoom(cur.state, playerId);
        resetEmptyTimedRoomToWaiting(cur);
        broadcastRoomState(roomCode);
        scheduleBotTurnIfNeeded(roomCode);
        scheduleTurnTimeoutIfNeeded(roomCode);
        scheduleAutoDealIfNeeded(roomCode);
        scheduleCleanupIfEmpty(roomCode);
        broadcastLobbyRoomList();
      }, disconnectGraceMs);
      if (typeof timer.unref === 'function') timer.unref();
      room.disconnectTimers.set(playerId, timer);
    }
    scheduleCleanupIfEmpty(roomCode);
    broadcastLobbyRoomList();
  }

  function sendError(ws, error) {
    safeSend(ws, { type: 'ERROR', error });
  }

  function seatPlayerWithPerks(room, roomCode, pid, seatIdx) {
    const state = room.state;
    const canSit =
      Boolean(state.members[pid]) &&
      !findPlayerSeat(state, pid) &&
      Number.isInteger(seatIdx) &&
      seatIdx >= 0 &&
      seatIdx < 10 &&
      !state.seats[seatIdx];
    const roomCap = getMaxCarryoverChips(state.config);
    const bonus = canSit ? statsStore.consumeCarryoverChips(pid, roomCap) : 0;
    let res = sitDown(state, pid, seatIdx, bonus);
    if (!res.ok && bonus > 0) {
      statsStore.refundCarryoverChips(pid, bonus);
    } else if (res.ok) {
      if (room.lastSeatByPlayer) {
        room.lastSeatByPlayer.set(pid, seatIdx);
      }
      if (statsStore.consumePendingFreeSpirit(pid)) {
        const spiritRes = serveFreeSpirit(state, pid);
        if (spiritRes.ok && spiritRes.effects?.waiterDelivery) {
          res = {
            ...res,
            effects: { ...(res.effects || {}), waiterDelivery: spiritRes.effects.waiterDelivery },
          };
        }
      }
    }
    return res;
  }

  function autoSitPlayerIfRequested(room, roomCode, pid, msg) {
    if (!msg || msg.autoSit !== true) return;
    const state = room.state;
    if (findPlayerSeat(state, pid)) return;
    const emptySeats = state.seats
      .map((s, idx) => (s ? -1 : idx))
      .filter((idx) => idx >= 0);
    if (emptySeats.length === 0) return;

    const rawPref = msg.preferredSeatIndex;
    const prefNum = rawPref !== undefined && rawPref !== null && rawPref !== '' ? Number(rawPref) : NaN;
    const memSeat = room.lastSeatByPlayer?.get(pid);
    let targetIdx = -1;
    if (Number.isInteger(prefNum) && prefNum >= 0 && prefNum < 10 && !state.seats[prefNum]) {
      targetIdx = prefNum;
    } else if (typeof memSeat === 'number' && Number.isInteger(memSeat) && memSeat >= 0 && memSeat < 10 && !state.seats[memSeat]) {
      targetIdx = memSeat;
    } else {
      targetIdx = emptySeats[Math.floor(Math.random() * emptySeats.length)];
    }

    const res = seatPlayerWithPerks(room, roomCode, pid, targetIdx);
    if (res.ok && res.effects) {
      emitSideEffects(roomCode, res.effects);
    }
  }

  function handleMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(raw.toString('utf-8'));
    } catch {
      sendError(ws, '无效的 JSON 消息');
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    const meta = socketMeta.get(ws);
    if (!meta) return;

    const type = String(msg.type || '');

    if (type === 'PING') {
      safeSend(ws, { type: 'PONG', ts: Date.now() });
      return;
    }

    if (type === 'LIST_ROOMS') {
      safeSend(ws, { type: 'ROOM_LIST', rooms: listPublicRooms() });
      return;
    }

    if (type === 'CREATE_ROOM') {
      detachSocketFromRoom(ws, true);
      const token = typeof msg.playerToken === 'string' && msg.playerToken.trim() ? msg.playerToken.trim().slice(0, 64) : generatePlayerId();
      meta.playerId = token;
      const roomCode = generateRoomCode(rooms);
      const state = createRoomState(roomCode, token, String(msg.name || '玩家'), msg.config || undefined);
      statsStore.ensurePlayer(token, String(msg.name || '玩家'));
      const createdRoom = {
        state,
        clients: new Map([[token, ws]]),
        botTimer: null,
        turnTimeoutTimer: null,
        turnTimerKey: null,
        autoDealTimer: null,
        autoDealMode: null,
        expiryTimer: null,
        disconnectTimers: new Map(),
        cleanupTimer: null,
        lastRecordedHand: 0,
        lastSeatByPlayer: new Map(),
      };
      rooms.set(roomCode, createdRoom);
      meta.roomCode = roomCode;
      safeSend(ws, { type: 'IDENTITY', playerId: token, roomCode });
      autoSitPlayerIfRequested(createdRoom, roomCode, token, msg);
      broadcastRoomState(roomCode);
      scheduleRoomExpiry(roomCode);
      scheduleAutoDealIfNeeded(roomCode);
      broadcastLobbyRoomList();
      return;
    }

    if (type === 'JOIN_ROOM') {
      const code = String(msg.roomCode || '').trim().toUpperCase();
      const room = rooms.get(code);
      if (!room) {
        sendError(ws, `房间 ${code || '(空)'} 不存在`);
        return;
      }
      if (room.state.config.paused) {
        sendError(ws, `房间 ${code} 已被服主暂停开放，请稍后再试`);
        return;
      }
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      if (meta.roomCode && meta.roomCode !== code) {
        detachSocketFromRoom(ws, true);
      }
      const token = typeof msg.playerToken === 'string' && msg.playerToken.trim() ? msg.playerToken.trim().slice(0, 64) : meta.playerId;
      meta.playerId = token;
      const oldWs = room.clients.get(token);
      if (oldWs && oldWs !== ws) {
        try {
          oldWs.close(4001, 'Replaced by new connection');
        } catch {}
      }
      room.clients.set(token, ws);
      clearDisconnectTimer(room, token);
      meta.roomCode = code;
      joinRoom(room.state, token, String(msg.name || '玩家'));
      statsStore.ensurePlayer(token, String(msg.name || '玩家'));
      safeSend(ws, { type: 'IDENTITY', playerId: token, roomCode: code });
      autoSitPlayerIfRequested(room, code, token, msg);
      broadcastRoomState(code);
      scheduleBotTurnIfNeeded(code);
      scheduleTurnTimeoutIfNeeded(code);
      scheduleAutoDealIfNeeded(code);
      broadcastLobbyRoomList();
      return;
    }

    if (type === 'LEAVE_ROOM') {
      detachSocketFromRoom(ws, true);
      safeSend(ws, { type: 'LEFT_ROOM' });
      return;
    }

    // All remaining actions require an active room
    const roomCode = meta.roomCode;
    if (!roomCode) {
      sendError(ws, '尚未加入房间');
      return;
    }
    const room = rooms.get(roomCode);
    if (!room) {
      sendError(ws, '房间已关闭');
      meta.roomCode = null;
      return;
    }
    const state = room.state;
    const pid = meta.playerId;
    let res;

    switch (type) {
      case 'SIT_DOWN': {
        res = seatPlayerWithPerks(room, roomCode, pid, Number(msg.seatIndex));
        break;
      }
      case 'STAND_UP':
        res = standUp(state, pid);
        break;
      case 'TOGGLE_READY':
        res = toggleReady(state, pid, msg.ready);
        break;
      case 'ADD_BOT':
        res = addBot(state, pid, msg.seatIndex !== undefined ? Number(msg.seatIndex) : undefined);
        break;
      case 'REMOVE_BOT':
        res = removeBot(state, pid, Number(msg.seatIndex));
        break;
      case 'KICK_PLAYER': {
        const targetSeatObj = state.seats[Number(msg.seatIndex)];
        const willKickHuman =
          pid === state.hostPlayerId &&
          targetSeatObj &&
          !targetSeatObj.isBot &&
          targetSeatObj.playerId !== pid;
        if (willKickHuman) {
          recordHandIfSettled(room);
          recordSeatSessionBeforeExit(room, targetSeatObj.playerId);
        }
        res = kickPlayer(state, pid, Number(msg.seatIndex));
        if (res.ok && res.data && !res.data.isBot) {
          const targetId = res.data.kickedPlayerId;
          clearDisconnectTimer(room, targetId);
          const targetWs = room.clients.get(targetId);
          if (targetWs) {
            room.clients.delete(targetId);
            const tMeta = socketMeta.get(targetWs);
            if (tMeta) tMeta.roomCode = null;
            safeSend(targetWs, { type: 'ERROR', error: '你已被房主移出房间' });
            safeSend(targetWs, { type: 'LEFT_ROOM' });
          }
        }
        break;
      }
      case 'UPDATE_CONFIG':
        res = updateConfig(state, pid, msg.config || {});
        if (res.ok) {
          scheduleRoomExpiry(roomCode);
          scheduleTurnTimeoutIfNeeded(roomCode);
          broadcastLobbyRoomList();
        }
        break;
      case 'REBUY':
        res = rebuyChips(state, pid);
        break;
      case 'START_GAME':
        res = startGame(state, pid, Math.random, Boolean(msg.force));
        break;
      case 'NEXT_HAND':
        res = startNextHand(state, pid);
        break;
      case 'RESET_GAME':
        recordHandIfSettled(room);
        room.lastRecordedHand = 0;
        res = resetGame(state, pid);
        if (res.ok) scheduleRoomExpiry(roomCode);
        break;
      case 'EXCHANGE_BODY_PART':
        res = exchangeBodyPartForChips(state, pid);
        if (res.ok) {
          const seat = findPlayerSeat(state, pid);
          statsStore.recordPartCut(pid, seat?.name);
        }
        break;
      case 'REDEEM_BODY_PART':
        res = redeemBodyPart(state, pid, msg.part || undefined);
        if (res.ok) {
          const seat = findPlayerSeat(state, pid);
          statsStore.recordPartRedeem(pid, seat?.name);
        }
        break;
      case 'BET_ACTION':
        res = handleBetAction(state, pid, msg.action, msg.raiseTo);
        break;
      case 'CHEAT_SWAP_START':
        res = startCheatSwap(state, pid, Number(msg.slotIndex) === 1 ? 1 : 0);
        break;
      case 'CHEAT_SWAP_RESOLVE':
        res = resolveCheatSwap(
          state,
          pid,
          String(msg.sessionId || ''),
          Boolean(msg.hitSuccess),
          Number(msg.chosenIndex)
        );
        break;
      case 'CHEAT_BRIBE_START': {
        const rewardType =
          msg.rewardType === 'PEEK' ? 'PEEK' : msg.rewardType === 'DEAL_FAVOR' ? 'DEAL_FAVOR' : 'SPECIFY_DEAL';
        res = startCheatBribe(state, pid, Number(msg.amount), rewardType);
        break;
      }
      case 'CHEAT_BRIBE_RESOLVE':
        res = resolveCheatBribe(state, pid, String(msg.sessionId || ''), Boolean(msg.success));
        break;
      case 'CHEAT_BRIBE_PICK':
        res = acceptBribeCard(state, pid, String(msg.cardId || ''), Number(msg.slotIndex) === 1 ? 1 : 0);
        break;
      case 'CHEAT_BRIBE_SPECIFY':
        res = specifyBribeDeal(state, pid, String(msg.cardId || ''));
        break;
      case 'CALL_OBJECTION': {
        const targetSeat = state.seats[Number(msg.targetSeatIndex)];
        res = callObjection(state, pid, Number(msg.targetSeatIndex));
        if (res.ok && res.data) {
          statsStore.recordObjection(res.data, pid, targetSeat?.playerId);
        }
        break;
      }
      case 'USE_PROP': {
        const prop = getPropItem(String(msg.itemId || ''));
        if (!prop) {
          sendError(ws, '未知道具');
          return;
        }
        const targetSeatIndex = Number(msg.targetSeatIndex);
        let usedInventory = false;
        if (!msg.useChips && statsStore.consumeInventoryItem(pid, prop.inventoryKey)) {
          usedInventory = true;
        }
        res = useTableProp(state, pid, targetSeatIndex, prop.id, usedInventory);
        if (!res.ok && usedInventory) {
          statsStore.refundInventoryItem(pid, prop.inventoryKey);
        }
        break;
      }
      case 'ORDER_COCKTAIL':
        res = orderCocktail(state, pid, String(msg.drinkId || ''));
        break;
      case 'DRINK_TABLE_DRINK':
        res = drinkTableDrink(state, pid);
        break;
      case 'UPDATE_APPEARANCE':
        res = updatePlayerAppearance(state, pid, {
          bodyColor: msg.bodyColor,
          hatColor: msg.hatColor,
        });
        break;
      case 'BOSS_KEY':
        res = setBossAway(state, pid, Boolean(msg.away));
        break;
      default:
        sendError(ws, `未知消息类型: ${type}`);
        return;
    }

    if (!res.ok) {
      sendError(ws, res.error || '操作失败');
      return;
    }

    emitSideEffects(roomCode, res.effects);
    broadcastRoomState(roomCode);
    scheduleBotTurnIfNeeded(roomCode);
    scheduleTurnTimeoutIfNeeded(roomCode);
    scheduleAutoDealIfNeeded(roomCode);
  }

  function sendJson(res, status, data) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  }

  function readJsonBody(req, res, maxBytes = 8192) {
    return new Promise((resolve) => {
      let body = '';
      let aborted = false;
      req.on('data', (chunk) => {
        if (aborted) return;
        body += chunk.toString('utf-8');
        if (body.length > maxBytes) {
          aborted = true;
          sendJson(res, 413, { ok: false, error: '请求体过大' });
          req.destroy();
          resolve(null);
        }
      });
      req.on('end', () => {
        if (aborted) return;
        try {
          resolve(JSON.parse(body || '{}'));
        } catch {
          sendJson(res, 400, { ok: false, error: '无效的 JSON 请求' });
          resolve(null);
        }
      });
    });
  }

  function getAdminTokenFromReq(req) {
    const raw = req.headers['x-admin-token'];
    return typeof raw === 'string' ? raw.trim() : '';
  }

  function isValidAdminToken(token) {
    if (!token) return false;
    const exp = adminSessions.get(token);
    if (!exp) return false;
    if (Date.now() > exp) {
      adminSessions.delete(token);
      return false;
    }
    return true;
  }

  function requireAdmin(req, res) {
    const token = getAdminTokenFromReq(req);
    if (!isValidAdminToken(token)) {
      sendJson(res, 401, { ok: false, error: '请先输入服主密码登录' });
      return false;
    }
    return true;
  }

  if (seedDefaultRoom) {
    const persisted = adminStore.loadPersistentRooms();
    for (const item of persisted) {
      if (!item || !item.roomCode) continue;
      const code = String(item.roomCode).trim().toUpperCase();
      if (!code || rooms.has(code)) continue;
      createManagedRoom(code, item.config || {}, item.botCount || 0);
    }
  }

  // HTTP server: static files + health + public room list + admin API
  const httpServer = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname === '/api/health') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          service: 'cheat-texas-holdem',
          rooms: rooms.size,
          uptimeSec: Math.floor(process.uptime()),
        })
      );
      return;
    }

    if (pathname === '/api/rooms') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, rooms: listPublicRooms() }));
      return;
    }

    if (pathname === '/api/leaderboard') {
      const viewer = reqUrl.searchParams.get('viewer') || '';
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, players: statsStore.getLeaderboard(30, viewer) }));
      return;
    }

    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const parsed = await readJsonBody(req, res);
      if (!parsed) return;
      if (!adminStore.verifyPassword(parsed.password)) {
        sendJson(res, 401, { ok: false, error: '服主密码错误' });
        return;
      }
      const token = crypto.randomBytes(24).toString('hex');
      adminSessions.set(token, Date.now() + ADMIN_SESSION_TTL_MS);
      sendJson(res, 200, {
        ok: true,
        token,
        usingDefaultPassword: adminStore.isUsingDefaultPassword(),
      });
      return;
    }

    if (pathname === '/api/admin/status' && req.method === 'GET') {
      const token = getAdminTokenFromReq(req);
      sendJson(res, 200, {
        ok: true,
        authenticated: isValidAdminToken(token),
        usingDefaultPassword: adminStore.isUsingDefaultPassword(),
      });
      return;
    }

    if (pathname === '/api/admin/logout' && req.method === 'POST') {
      const token = getAdminTokenFromReq(req);
      if (token) adminSessions.delete(token);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (pathname === '/api/admin/password' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const parsed = await readJsonBody(req, res);
      if (!parsed) return;
      const pwRes = adminStore.setPassword(parsed.newPassword);
      sendJson(res, pwRes.ok ? 200 : 400, pwRes);
      return;
    }

    if (pathname === '/api/admin/save' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const savedCount = syncPersistentRoomsToDisk();
      sendJson(res, 200, { ok: true, savedCount });
      return;
    }

    if (pathname === '/api/admin/rooms' && req.method === 'GET') {
      if (!requireAdmin(req, res)) return;
      const list = Array.from(rooms.entries()).map(([code, entry]) =>
        serializeAdminRoom(code, entry)
      );
      list.sort((a, b) => (a.persistent === b.persistent ? 0 : a.persistent ? -1 : 1));
      sendJson(res, 200, { ok: true, rooms: list });
      return;
    }

    if (pathname === '/api/admin/rooms' && req.method === 'POST') {
      if (!requireAdmin(req, res)) return;
      const parsed = await readJsonBody(req, res);
      if (!parsed) return;
      let code = '';
      if (parsed.roomCode && String(parsed.roomCode).trim()) {
        code = String(parsed.roomCode).trim().toUpperCase();
        if (!/^[A-Z0-9]{2,8}$/.test(code)) {
          sendJson(res, 400, { ok: false, error: '房间号需为 2–8 位字母或数字' });
          return;
        }
        if (rooms.has(code)) {
          sendJson(res, 400, { ok: false, error: `房间号 ${code} 已存在` });
          return;
        }
      } else {
        code = generateRoomCode(rooms);
      }
      const entry = createManagedRoom(code, parsed.config || {}, parsed.botCount || 0);
      syncPersistentRoomsToDisk();
      broadcastLobbyRoomList();
      sendJson(res, 200, { ok: true, room: serializeAdminRoom(code, entry) });
      return;
    }

    if (pathname.startsWith('/api/admin/rooms/')) {
      if (!requireAdmin(req, res)) return;
      const code = pathname.slice('/api/admin/rooms/'.length).trim().toUpperCase();
      const entry = rooms.get(code);
      if (!entry) {
        sendJson(res, 404, { ok: false, error: `房间 ${code} 不存在` });
        return;
      }

      if (req.method === 'PATCH') {
        const parsed = await readJsonBody(req, res);
        if (!parsed) return;
        if (parsed.config && typeof parsed.config === 'object') {
          adminUpdateConfig(entry.state, parsed.config);
        }
        if (parsed.action === 'reset') {
          recordHandIfSettled(entry);
          for (const clientId of entry.clients.keys()) {
            recordSeatSessionBeforeExit(entry, clientId);
          }
          clearBotTimer(entry);
          clearTurnTimeout(entry);
          clearAutoDeal(entry);
          resetRoomToWaiting(entry.state, '服主重置了本桌牌局');
        } else if (parsed.action === 'add_bot') {
          const botRes = addBotAsAdmin(entry.state);
          if (!botRes.ok) {
            sendJson(res, 400, { ok: false, error: botRes.error || '无法添加 AI' });
            return;
          }
        } else if (parsed.action === 'clear_bots') {
          for (let i = 0; i < entry.state.seats.length; i++) {
            if (entry.state.seats[i]?.isBot) {
              entry.state.seats[i] = null;
            }
          }
        } else if (parsed.action === 'pause') {
          entry.state.config.paused = true;
          recordHandIfSettled(entry);
          for (const clientId of entry.clients.keys()) {
            recordSeatSessionBeforeExit(entry, clientId);
          }
          for (const ws of entry.clients.values()) {
            const meta = socketMeta.get(ws);
            if (meta) meta.roomCode = null;
            safeSend(ws, { type: 'ERROR', error: '服主已暂停开放该房间（配置已保留）' });
            safeSend(ws, { type: 'LEFT_ROOM' });
          }
          entry.clients.clear();
          clearBotTimer(entry);
          clearTurnTimeout(entry);
          clearAutoDeal(entry);
          resetRoomToWaiting(entry.state, '服主已暂停开放该房间');
        } else if (parsed.action === 'resume') {
          entry.state.config.paused = false;
        }
        scheduleRoomExpiry(code);
        scheduleTurnTimeoutIfNeeded(code);
        scheduleAutoDealIfNeeded(code);
        broadcastRoomState(code);
        broadcastLobbyRoomList();
        syncPersistentRoomsToDisk();
        sendJson(res, 200, { ok: true, room: serializeAdminRoom(code, entry) });
        return;
      }

      if (req.method === 'DELETE') {
        recordHandIfSettled(entry);
        for (const clientId of entry.clients.keys()) {
          recordSeatSessionBeforeExit(entry, clientId);
        }
        for (const ws of entry.clients.values()) {
          const meta = socketMeta.get(ws);
          if (meta) meta.roomCode = null;
          safeSend(ws, { type: 'ERROR', error: '服主已关闭该房间' });
          safeSend(ws, { type: 'LEFT_ROOM' });
        }
        entry.clients.clear();
        clearAllRoomTimers(entry);
        rooms.delete(code);
        syncPersistentRoomsToDisk();
        broadcastLobbyRoomList();
        sendJson(res, 200, { ok: true });
        return;
      }
    }

    if (pathname === '/api/accounts/merge' && req.method === 'POST') {
      let body = '';
      let aborted = false;
      req.on('data', (chunk) => {
        if (aborted) return;
        body += chunk.toString('utf-8');
        if (body.length > 4096) {
          aborted = true;
          res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: '请求体过大' }));
          req.destroy();
        }
      });
      req.on('end', () => {
        if (aborted) return;
        let parsed;
        try {
          parsed = JSON.parse(body || '{}');
        } catch {
          res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: false, error: '无效的 JSON 请求' }));
          return;
        }
        const mergeRes = statsStore.mergeAccounts(parsed.sourceId, parsed.targetId);
        res.writeHead(mergeRes.ok ? 200 : 400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(mergeRes));
      });
      return;
    }

    if (pathname === '/api/shop/buy' && req.method === 'POST') {
      const parsed = await readJsonBody(req, res);
      if (!parsed) return;
      const buyRes = statsStore.buyShopItem(parsed.playerId, parsed.itemId, parsed.qty ?? 1);
      sendJson(res, buyRes.ok ? 200 : 400, buyRes);
      return;
    }

    if (pathname.startsWith('/api/stats/')) {
      const targetId = pathname.slice('/api/stats/'.length).trim();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: true, stats: statsStore.getPlayerStats(targetId) }));
      return;
    }

    // Serve static frontend from dist/
    if (!fs.existsSync(distDir)) {
      res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('前端尚未构建，请先运行 npm run build');
      return;
    }

    let filePath = path.join(distDir, pathname === '/' ? 'index.html' : pathname);
    // Prevent path traversal
    if (!filePath.startsWith(distDir)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      // SPA fallback
      filePath = path.join(distDir, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const headers = { 'Content-Type': contentType };
    if (ext === '.html') {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
    }
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  wss.on('connection', (ws) => {
    const meta = {
      playerId: generatePlayerId(),
      roomCode: null,
      isAlive: true,
    };
    socketMeta.set(ws, meta);

    safeSend(ws, { type: 'CONNECTED', serverTime: Date.now() });

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    ws.on('message', (data) => handleMessage(ws, data));

    ws.on('close', () => {
      detachSocketFromRoom(ws, false);
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      const meta = socketMeta.get(ws);
      if (!meta) continue;
      if (!meta.isAlive) {
        ws.terminate();
        continue;
      }
      meta.isAlive = false;
      ws.ping();
    }
  }, keepaliveMs);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  return {
    httpServer,
    wss,
    rooms,
    listen() {
      return new Promise((resolve) => {
        httpServer.listen(port, host, () => {
          const addr = httpServer.address();
          resolve(addr);
        });
      });
    },
    close() {
      clearInterval(heartbeat);
      for (const room of rooms.values()) {
        clearAllRoomTimers(room);
      }
      rooms.clear();
      return new Promise((resolve) => {
        for (const ws of wss.clients) ws.terminate();
        wss.close(() => httpServer.close(() => resolve()));
      });
    },
  };
}

const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectRun) {
  const srv = createPokerServer();
  srv.listen().then((addr) => {
    const actualPort = typeof addr === 'object' && addr ? addr.port : Number(process.env.PORT || 3001);
    const ips = getLocalLanIps();
    console.log('');
    console.log('  德州扑克 · 自建一体化服务器已启动！');
    console.log(`  本机访问:   http://127.0.0.1:${actualPort}`);
    for (const ip of ips) {
      console.log(`  局域网访问: http://${ip}:${actualPort}`);
    }
    console.log(`  WebSocket:  ws://127.0.0.1:${actualPort}/ws`);
    console.log(`  健康检查:   http://127.0.0.1:${actualPort}/api/health`);
    console.log('  常驻房间:   MAIN（官方常驻牌桌 · 满 2 人自动开始 · 无人不关闭）');
    if (!process.env.ADMIN_PASSWORD) {
      console.log(`  服主后台:   大厅点「服主管理」（默认初始密码: ${DEFAULT_ADMIN_PASSWORD}，登录后可改）`);
    }
    console.log('');
  });
}

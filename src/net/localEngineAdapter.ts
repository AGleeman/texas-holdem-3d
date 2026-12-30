import { decideBotAction, maybeBotCheatOrObject } from '../engine/botAi.js';
import {
  acceptBribeCard,
  addBot,
  buildClientView,
  callObjection,
  closeExpiredRoom,
  computeCarryoverBank,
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
  kickPlayer,
  orderCocktail,
  rebuyChips,
  redeemBodyPart,
  removeBot,
  resetGame,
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
  triggerManualFidget,
  updateConfig,
  updatePlayerAppearance,
  useTableProp,
} from '../engine/pokerEngine.js';
import type { BetActionType, BodyPartKey, BribeRewardType, EngineSideEffects, PropItemId, RoomConfig, RoomState } from '../engine/types.js';
import type { GameTransport, ServerMessage } from './wsClient.js';

const LOCAL_CARRYOVER_KEY = 'holdem_local_carryover_chips';
const LOCAL_PENDING_SPIRIT_KEY = 'holdem_local_pending_spirit';

function loadLocalPendingSpirit(): boolean {
  try {
    return localStorage.getItem(LOCAL_PENDING_SPIRIT_KEY) === '1';
  } catch {
    return false;
  }
}

function saveLocalPendingSpirit(pending: boolean): void {
  try {
    if (pending) {
      localStorage.setItem(LOCAL_PENDING_SPIRIT_KEY, '1');
    } else {
      localStorage.removeItem(LOCAL_PENDING_SPIRIT_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function loadLocalCarryover(): number {
  try {
    const raw = Number(localStorage.getItem(LOCAL_CARRYOVER_KEY) || 0);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  } catch {
    return 0;
  }
}

function saveLocalCarryover(amount: number): void {
  try {
    const safe = Math.max(0, Math.floor(Number(amount) || 0));
    localStorage.setItem(LOCAL_CARRYOVER_KEY, String(safe));
  } catch {
    // ignore storage errors
  }
}

/**
 * Pure in-browser game engine runner so the game can be played and tested locally
 * with AI opponents without starting any backend server.
 */
export class LocalGameClient implements GameTransport {
  private listeners = new Set<(msg: ServerMessage) => void>();
  private statusListeners = new Set<(connected: boolean) => void>();
  private state: RoomState | null = null;
  private playerId = 'local-player';
  private botTimer: number | null = null;
  private turnTimeoutTimer: number | null = null;
  private turnTimerKey: string | null = null;
  private autoDealTimer: number | null = null;
  private autoDealMode: 'WAITING' | 'SHOWDOWN' | null = null;
  private expiryTimer: number | null = null;
  private readonly autoDealWaitMs = 3500;
  private readonly autoNextHandMs = 5000;

  private isHandActive(state: RoomState): boolean {
    return state.street !== 'WAITING' && state.street !== 'SHOWDOWN' && state.street !== 'GAME_OVER';
  }

  public onMessage(cb: (msg: ServerMessage) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public onStatus(cb: (connected: boolean) => void): () => void {
    this.statusListeners.add(cb);
    cb(true);
    return () => this.statusListeners.delete(cb);
  }

  public connect(): void {
    this.statusListeners.forEach((cb) => cb(true));
  }

  public disconnect(): void {
    this.clearAllTimers();
  }

  public clearPendingRoom(): void {
    this.bankLocalCarryover();
    this.clearAllTimers();
    this.state = null;
  }

  private bankLocalCarryover(): void {
    if (!this.state) return;
    const seat = findPlayerSeat(this.state, this.playerId);
    if (!seat || seat.isBot) return;
    const played = seat.handsParticipated > 0 || seat.exchangedChips > 0 || seat.chips !== seat.initialChips;
    if (!played) {
      if (seat.carryoverChips > 0) {
        saveLocalCarryover(loadLocalCarryover() + seat.carryoverChips);
      }
      return;
    }
    const cap = getMaxCarryoverChips(this.state.config);
    const bank = computeCarryoverBank(seat, this.state.config.maxCarryoverRatio);
    const prev = loadLocalCarryover();
    saveLocalCarryover(cap > 0 ? Math.min(cap, prev + bank) : prev);
    const netProfit = seat.chips - (seat.initialChips + seat.exchangedChips);
    if (netProfit < 0) {
      saveLocalPendingSpirit(true);
    }
  }

  private emit(msg: ServerMessage): void {
    this.listeners.forEach((cb) => cb(msg));
  }

  private emitState(): void {
    if (!this.state) return;
    this.emit({ type: 'ROOM_STATE', view: buildClientView(this.state, this.playerId) });
  }

  private emitEffects(effects?: EngineSideEffects): void {
    if (!effects) return;
    if (effects.twitch) this.emit({ type: 'TWITCH', twitch: effects.twitch });
    if (effects.idleTwitch) this.emit({ type: 'IDLE_TWITCH', twitch: effects.idleTwitch });
    if (effects.objection) this.emit({ type: 'OBJECTION_EVENT', event: effects.objection });
    if (effects.dealerNod) this.emit({ type: 'DEALER_NOD', nod: effects.dealerNod });
    if (effects.partLoss) this.emit({ type: 'PART_LOSS', partLoss: effects.partLoss });
    if (effects.propThrow) this.emit({ type: 'PROP_THROW', event: effects.propThrow });
    if (effects.waiterDelivery) this.emit({ type: 'WAITER_DELIVERY', event: effects.waiterDelivery });
    if (effects.bossAway) this.emit({ type: 'BOSS_AWAY', event: effects.bossAway });
    if (effects.bossReturn) this.emit({ type: 'BOSS_RETURN', event: effects.bossReturn });
  }

  private clearBotTimer(): void {
    if (this.botTimer !== null) {
      window.clearTimeout(this.botTimer);
      this.botTimer = null;
    }
  }

  private clearAutoDeal(): void {
    if (this.autoDealTimer !== null) {
      window.clearTimeout(this.autoDealTimer);
      this.autoDealTimer = null;
    }
    this.autoDealMode = null;
  }

  private clearExpiryTimer(): void {
    if (this.expiryTimer !== null) {
      window.clearTimeout(this.expiryTimer);
      this.expiryTimer = null;
    }
  }

  private clearTurnTimeout(): void {
    if (this.turnTimeoutTimer !== null) {
      window.clearTimeout(this.turnTimeoutTimer);
      this.turnTimeoutTimer = null;
    }
    this.turnTimerKey = null;
  }

  private clearAllTimers(): void {
    this.clearBotTimer();
    this.clearTurnTimeout();
    this.clearAutoDeal();
    this.clearExpiryTimer();
  }

  private scheduleTurnTimeoutIfNeeded(): void {
    const state = this.state;
    if (!state) return;
    const turnSeat = state.currentTurnSeatIndex;
    const occupiedCount = getOccupiedSeats(state).length;
    if (
      !this.isHandActive(state) ||
      turnSeat === null ||
      occupiedCount < 2 ||
      state.config.turnTimeoutSeconds <= 0
    ) {
      this.clearTurnTimeout();
      if (state.turnDeadlineAt !== null) {
        state.turnDeadlineAt = null;
        this.emitState();
      }
      return;
    }
    const player = state.seats[turnSeat];
    if (!player || player.isBot) {
      this.clearTurnTimeout();
      if (state.turnDeadlineAt !== null) {
        state.turnDeadlineAt = null;
        this.emitState();
      }
      return;
    }
    const expectedHand = state.handNumber;
    const expectedSeq = state.turnSeq;
    const key = `${expectedHand}:${expectedSeq}:${turnSeat}:${state.config.turnTimeoutSeconds}`;
    if (this.turnTimerKey === key && this.turnTimeoutTimer !== null) return;

    this.clearTurnTimeout();
    this.turnTimerKey = key;
    const delayMs = state.config.turnTimeoutSeconds * 1000;
    state.turnDeadlineAt = Date.now() + delayMs;
    this.emitState();

    this.turnTimeoutTimer = window.setTimeout(() => {
      this.turnTimeoutTimer = null;
      this.turnTimerKey = null;
      const st = this.state;
      if (!st || !this.isHandActive(st)) return;
      if (st.handNumber !== expectedHand || st.turnSeq !== expectedSeq || st.currentTurnSeatIndex !== turnSeat) {
        this.scheduleTurnTimeoutIfNeeded();
        return;
      }
      if (getOccupiedSeats(st).length < 2) {
        st.turnDeadlineAt = null;
        this.emitState();
        return;
      }
      const p = st.seats[turnSeat];
      if (!p || p.isBot) return;
      handleTurnTimeout(st, p.playerId, false);
      this.emitState();
      this.scheduleBotTurnIfNeeded();
      this.scheduleTurnTimeoutIfNeeded();
      this.scheduleAutoDealIfNeeded();
    }, delayMs);
  }

  private scheduleRoomExpiry(): void {
    this.clearExpiryTimer();
    const state = this.state;
    if (!state || !state.expiresAt || state.street === 'GAME_OVER') return;
    const delay = Math.max(0, state.expiresAt - Date.now());
    this.expiryTimer = window.setTimeout(() => {
      this.expiryTimer = null;
      const st = this.state;
      if (!st || this.isHandActive(st)) return;
      if (closeExpiredRoom(st)) {
        this.clearAutoDeal();
        this.emitState();
      }
    }, delay);
  }

  private scheduleAutoDealIfNeeded(): void {
    const state = this.state;
    if (!state) return;

    if (isRoomExpired(state) && !this.isHandActive(state) && state.street !== 'GAME_OVER') {
      this.clearAutoDeal();
      if (closeExpiredRoom(state)) {
        this.emitState();
      }
      return;
    }

    if (state.street === 'GAME_OVER' || this.isHandActive(state)) {
      this.clearAutoDeal();
      if (state.autoDealAt !== null) {
        state.autoDealAt = null;
        this.emitState();
      }
      return;
    }

    if (state.street === 'WAITING') {
      const eligible = countDealEligiblePlayers(state) >= 2 && Boolean(state.config.autoDeal);
      if (!eligible) {
        this.clearAutoDeal();
        if (state.autoDealAt !== null) {
          state.autoDealAt = null;
          this.emitState();
        }
        return;
      }
      if (this.autoDealMode === 'WAITING' && this.autoDealTimer !== null) return;
      this.clearAutoDeal();
      this.autoDealMode = 'WAITING';
      state.autoDealAt = Date.now() + this.autoDealWaitMs;
      this.emitState();
      this.autoDealTimer = window.setTimeout(() => {
        this.clearAutoDeal();
        const st = this.state;
        if (!st || st.street !== 'WAITING' || !st.config.autoDeal) return;
        if (isRoomExpired(st)) {
          if (closeExpiredRoom(st)) this.emitState();
          return;
        }
        if (countDealEligiblePlayers(st) < 2) {
          this.scheduleAutoDealIfNeeded();
          return;
        }
        startGame(st, st.hostPlayerId, Math.random, true);
        this.emitState();
        this.scheduleBotTurnIfNeeded();
        this.scheduleTurnTimeoutIfNeeded();
        this.scheduleAutoDealIfNeeded();
      }, this.autoDealWaitMs);
      return;
    }

    if (state.street === 'SHOWDOWN') {
      if (countDealEligiblePlayers(state) >= 2) {
        if (this.autoDealMode === 'SHOWDOWN' && this.autoDealTimer !== null) return;
        this.clearAutoDeal();
        this.autoDealMode = 'SHOWDOWN';
        state.autoDealAt = Date.now() + this.autoNextHandMs;
        this.emitState();
        this.autoDealTimer = window.setTimeout(() => {
          this.clearAutoDeal();
          const st = this.state;
          if (!st || st.street !== 'SHOWDOWN') return;
          if (isRoomExpired(st)) {
            if (closeExpiredRoom(st)) this.emitState();
            return;
          }
          if (countDealEligiblePlayers(st) >= 2) {
            startNextHand(st, null);
            this.emitState();
            this.scheduleBotTurnIfNeeded();
            this.scheduleTurnTimeoutIfNeeded();
            this.scheduleAutoDealIfNeeded();
          } else {
            this.scheduleAutoDealIfNeeded();
          }
        }, this.autoNextHandMs);
        return;
      }

      this.clearAutoDeal();
      this.clearTurnTimeout();
      if (!hasHumanAwaitingWashCut(state)) {
        state.street = 'WAITING';
        state.autoDealAt = null;
        state.turnDeadlineAt = null;
        this.emitState();
      } else if (state.autoDealAt !== null || state.turnDeadlineAt !== null) {
        state.autoDealAt = null;
        state.turnDeadlineAt = null;
        this.emitState();
      }
    }
  }

  private scheduleBotTurnIfNeeded(): void {
    this.clearBotTimer();
    const state = this.state;
    if (!state) return;
    if (state.street === 'WAITING' || state.street === 'SHOWDOWN' || state.street === 'GAME_OVER') return;
    const turnSeat = state.currentTurnSeatIndex;
    if (turnSeat === null) return;
    const seatPlayer = state.seats[turnSeat];
    if (!seatPlayer || !seatPlayer.isBot) return;

    const delay = 700 + Math.floor(Math.random() * 450);
    this.botTimer = window.setTimeout(() => {
      this.botTimer = null;
      const st = this.state;
      if (!st) return;
      if (st.street === 'WAITING' || st.street === 'SHOWDOWN' || st.street === 'GAME_OVER') return;
      if (st.currentTurnSeatIndex !== turnSeat) {
        this.scheduleBotTurnIfNeeded();
        return;
      }
      const bot = st.seats[turnSeat];
      if (!bot || !bot.isBot) return;

      const cheatDecision = maybeBotCheatOrObject(st, turnSeat);
      if (cheatDecision && cheatDecision.kind === 'OBJECT') {
        const objRes = callObjection(st, bot.playerId, cheatDecision.targetSeatIndex);
        if (objRes.ok) {
          this.emitEffects(objRes.effects);
          this.emitState();
          this.scheduleBotTurnIfNeeded();
          this.scheduleAutoDealIfNeeded();
          return;
        }
      }

      const afterCheat = this.state;
      if (
        !afterCheat ||
        afterCheat.street === 'WAITING' ||
        afterCheat.street === 'SHOWDOWN' ||
        afterCheat.street === 'GAME_OVER' ||
        afterCheat.currentTurnSeatIndex !== turnSeat
      ) {
        this.scheduleBotTurnIfNeeded();
        this.scheduleAutoDealIfNeeded();
        return;
      }

      const move = decideBotAction(afterCheat, turnSeat);
      const res = handleBetAction(afterCheat, bot.playerId, move.action, move.raiseTo);
      if (!res.ok) {
        handleBetAction(afterCheat, bot.playerId, 'CHECK');
        if (afterCheat.currentTurnSeatIndex === turnSeat) {
          handleBetAction(afterCheat, bot.playerId, 'FOLD');
        }
      }
      this.emitState();
      this.scheduleBotTurnIfNeeded();
      this.scheduleTurnTimeoutIfNeeded();
      this.scheduleAutoDealIfNeeded();
    }, delay);
  }

  public send(payload: Record<string, unknown>): void {
    const type = String(payload.type || '');

    if (type === 'CREATE_ROOM') {
      this.bankLocalCarryover();
      this.clearAllTimers();
      this.playerId = String(payload.playerToken || 'local-player');
      const name = String(payload.name || '玩家');
      this.state = createRoomState('LOCAL', this.playerId, name, payload.config as Partial<RoomConfig> | undefined);
      // Seat player at a random seat (#1-#10) for local play with capped carried-over chips
      const avail = loadLocalCarryover();
      const roomCap = getMaxCarryoverChips(this.state.config);
      const bonus = Math.min(avail, roomCap);
      if (bonus > 0) saveLocalCarryover(avail - bonus);
      const randomSeat = Math.floor(Math.random() * 10);
      sitDown(this.state, this.playerId, randomSeat, bonus);
      let spiritEffects: EngineSideEffects | undefined;
      if (loadLocalPendingSpirit()) {
        saveLocalPendingSpirit(false);
        const spiritRes = serveFreeSpirit(this.state, this.playerId);
        if (spiritRes.ok) spiritEffects = spiritRes.effects;
      }
      this.emit({ type: 'IDENTITY', playerId: this.playerId, roomCode: 'LOCAL' });
      this.emitEffects(spiritEffects);
      this.emitState();
      this.scheduleRoomExpiry();
      this.scheduleAutoDealIfNeeded();
      return;
    }

    if (type === 'LEAVE_ROOM') {
      this.clearPendingRoom();
      this.emit({ type: 'LEFT_ROOM' });
      return;
    }

    if (!this.state) {
      this.emit({ type: 'ERROR', error: '本地对局尚未初始化' });
      return;
    }

    const st = this.state;
    const pid = this.playerId;
    let res;

    switch (type) {
      case 'SIT_DOWN':
        res = sitDown(st, pid, Number(payload.seatIndex));
        break;
      case 'STAND_UP':
        res = standUp(st, pid);
        break;
      case 'TOGGLE_READY':
        res = toggleReady(st, pid, payload.ready as boolean | undefined);
        break;
      case 'ADD_BOT':
        res = addBot(st, pid, payload.seatIndex !== undefined ? Number(payload.seatIndex) : undefined);
        break;
      case 'REMOVE_BOT':
        res = removeBot(st, pid, Number(payload.seatIndex));
        break;
      case 'KICK_PLAYER':
        res = kickPlayer(st, pid, Number(payload.seatIndex));
        break;
      case 'UPDATE_CONFIG':
        res = updateConfig(st, pid, (payload.config || {}) as Partial<RoomConfig>);
        if (res.ok) {
          this.scheduleRoomExpiry();
          this.scheduleTurnTimeoutIfNeeded();
        }
        break;
      case 'REBUY':
        res = rebuyChips(st, pid);
        break;
      case 'START_GAME':
        res = startGame(st, pid, Math.random, Boolean(payload.force));
        break;
      case 'NEXT_HAND':
        res = startNextHand(st, pid);
        break;
      case 'RESET_GAME':
        res = resetGame(st, pid);
        if (res.ok) this.scheduleRoomExpiry();
        break;
      case 'EXCHANGE_BODY_PART':
        res = exchangeBodyPartForChips(st, pid);
        break;
      case 'REDEEM_BODY_PART':
        res = redeemBodyPart(st, pid, payload.part as BodyPartKey | undefined);
        break;
      case 'BET_ACTION':
        res = handleBetAction(st, pid, payload.action as BetActionType, payload.raiseTo as number | undefined);
        break;
      case 'CHEAT_SWAP_START':
        res = startCheatSwap(st, pid, Number(payload.slotIndex) === 1 ? 1 : 0);
        break;
      case 'CHEAT_SWAP_RESOLVE':
        res = resolveCheatSwap(
          st,
          pid,
          String(payload.sessionId || ''),
          Boolean(payload.hitSuccess),
          Number(payload.chosenIndex)
        );
        break;
      case 'CHEAT_BRIBE_START': {
        const rt = payload.rewardType;
        const rewardType: BribeRewardType =
          rt === 'PEEK' ? 'PEEK' : rt === 'DEAL_FAVOR' ? 'DEAL_FAVOR' : 'SPECIFY_DEAL';
        res = startCheatBribe(st, pid, Number(payload.amount), rewardType);
        break;
      }
      case 'CHEAT_BRIBE_RESOLVE':
        res = resolveCheatBribe(st, pid, String(payload.sessionId || ''), Boolean(payload.success));
        break;
      case 'CHEAT_BRIBE_PICK':
        res = acceptBribeCard(st, pid, String(payload.cardId || ''), Number(payload.slotIndex) === 1 ? 1 : 0);
        break;
      case 'CHEAT_BRIBE_SPECIFY':
        res = specifyBribeDeal(st, pid, String(payload.cardId || ''));
        break;
      case 'CALL_OBJECTION':
        res = callObjection(st, pid, Number(payload.targetSeatIndex));
        break;
      case 'USE_PROP':
        res = useTableProp(
          st,
          pid,
          Number(payload.targetSeatIndex),
          payload.itemId as PropItemId,
          false
        );
        break;
      case 'ORDER_COCKTAIL':
        res = orderCocktail(st, pid, String(payload.drinkId || ''));
        break;
      case 'DRINK_TABLE_DRINK':
        res = drinkTableDrink(st, pid);
        break;
      case 'UPDATE_APPEARANCE':
        res = updatePlayerAppearance(st, pid, {
          bodyColor: payload.bodyColor,
          hatColor: payload.hatColor,
        });
        break;
      case 'BOSS_KEY':
        res = setBossAway(st, pid, Boolean(payload.away));
        break;
      case 'FAUX_TWITCH':
        res = triggerManualFidget(st, pid, payload.variant as 'slow' | 'fast' | undefined);
        break;
      default:
        this.emit({ type: 'ERROR', error: `未知本地指令: ${type}` });
        return;
    }

    if (!res.ok) {
      this.emit({ type: 'ERROR', error: res.error || '操作失败' });
      return;
    }

    this.emitEffects(res.effects);
    this.emitState();
    this.scheduleBotTurnIfNeeded();
    this.scheduleTurnTimeoutIfNeeded();
    this.scheduleAutoDealIfNeeded();
  }
}

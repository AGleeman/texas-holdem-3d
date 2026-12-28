import { decideBotAction, maybeBotCheatOrObject } from '../engine/botAi.js';
import {
  acceptBribeCard,
  addBot,
  buildClientView,
  callObjection,
  createRoomState,
  exchangeBodyPartForChips,
  handleBetAction,
  kickPlayer,
  rebuyChips,
  redeemBodyPart,
  removeBot,
  resetGame,
  resolveCheatBribe,
  resolveCheatSwap,
  sitDown,
  specifyBribeDeal,
  standUp,
  startCheatBribe,
  startCheatSwap,
  startGame,
  startNextHand,
  toggleReady,
  updateConfig,
} from '../engine/pokerEngine.js';
import type { BetActionType, BodyPartKey, BribeRewardType, EngineSideEffects, RoomConfig, RoomState } from '../engine/types.js';
import type { GameTransport, ServerMessage } from './wsClient.js';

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
    this.clearBotTimer();
  }

  public clearPendingRoom(): void {
    this.clearBotTimer();
    this.state = null;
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
    if (effects.objection) this.emit({ type: 'OBJECTION_EVENT', event: effects.objection });
    if (effects.dealerNod) this.emit({ type: 'DEALER_NOD', nod: effects.dealerNod });
    if (effects.partLoss) this.emit({ type: 'PART_LOSS', partLoss: effects.partLoss });
  }

  private clearBotTimer(): void {
    if (this.botTimer !== null) {
      window.clearTimeout(this.botTimer);
      this.botTimer = null;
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
    }, delay);
  }

  public send(payload: Record<string, unknown>): void {
    const type = String(payload.type || '');

    if (type === 'CREATE_ROOM') {
      this.clearBotTimer();
      this.playerId = String(payload.playerToken || 'local-player');
      const name = String(payload.name || '玩家');
      this.state = createRoomState('LOCAL', this.playerId, name, payload.config as Partial<RoomConfig> | undefined);
      // Seat player at a random seat (#1-#10) for local play
      const randomSeat = Math.floor(Math.random() * 10);
      sitDown(this.state, this.playerId, randomSeat);
      this.emit({ type: 'IDENTITY', playerId: this.playerId, roomCode: 'LOCAL' });
      this.emitState();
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
  }
}

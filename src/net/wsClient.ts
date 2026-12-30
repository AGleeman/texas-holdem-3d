import type {
  AiCatchLevel,
  BossAwayEvent,
  BossReturnEvent,
  ClientRoomView,
  DealerNodEvent,
  IdleTwitchEvent,
  ObjectionResultEvent,
  ParkedRoomSummary,
  PartLossEvent,
  PropThrowEvent,
  SackKidnapEvent,
  TwitchEvent,
  WaiterDeliveryEvent,
} from '../engine/types.js';

export type { ParkedRoomSummary };

export interface PublicRoomSummary {
  roomCode: string;
  roomName?: string;
  hostName: string;
  playerCount: number;
  humanCount: number;
  maxSeats: number;
  street: string;
  handNumber: number;
  allowCheating: boolean;
  blinds: string;
  durationMinutes?: number;
  expiresAt?: number | null;
  autoDeal?: boolean;
  turnTimeoutSeconds?: number;
  persistent?: boolean;
  startingChips?: number;
  aiCatchLevel?: AiCatchLevel;
  maxCarryoverRatio?: number;
}

export type ServerMessage =
  | { type: 'CONNECTED'; serverTime: number }
  | { type: 'IDENTITY'; playerId: string; roomCode: string }
  | { type: 'ROOM_STATE'; view: ClientRoomView }
  | { type: 'ROOM_LIST'; rooms: PublicRoomSummary[] }
  | { type: 'TWITCH'; twitch: TwitchEvent }
  | { type: 'IDLE_TWITCH'; twitch: IdleTwitchEvent }
  | { type: 'OBJECTION_EVENT'; event: ObjectionResultEvent }
  | { type: 'DEALER_NOD'; nod: DealerNodEvent }
  | { type: 'PART_LOSS'; partLoss: PartLossEvent }
  | { type: 'PROP_THROW'; event: PropThrowEvent }
  | { type: 'WAITER_DELIVERY'; event: WaiterDeliveryEvent }
  | { type: 'SACK_KIDNAP'; event: SackKidnapEvent }
  | { type: 'BOSS_AWAY'; event: BossAwayEvent }
  | { type: 'BOSS_RETURN'; event: BossReturnEvent }
  | { type: 'PARKED_ROOM'; roomCode: string; rooms: ParkedRoomSummary[] }
  | { type: 'PARKED_ROOMS_UPDATE'; rooms: ParkedRoomSummary[] }
  | { type: 'PARKED_TURN_ALERT'; room: ParkedRoomSummary }
  | { type: 'LEFT_ROOM' }
  | { type: 'ERROR'; error: string }
  | { type: 'PONG'; ts: number };

export interface GameTransport {
  connect(): void;
  disconnect(): void;
  send(payload: Record<string, unknown>): void;
  onMessage(cb: (msg: ServerMessage) => void): () => void;
  onStatus(cb: (connected: boolean) => void): () => void;
  clearPendingRoom(): void;
}

const TOKEN_KEY = 'cheat_holdem_player_token';
const NAME_KEY = 'cheat_holdem_player_name';
const ACTIVE_ROOM_KEY = 'cheat_holdem_active_room';
const ACTIVE_ROOM_TTL_MS = 15 * 60 * 1000;
const RECONNECT_DELAYS_MS = [800, 1500, 2500, 3500];
const PING_INTERVAL_MS = 15000;
const PONG_TIMEOUT_MS = 10000;
const ID_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateReadablePlayerId(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
  }
  return `TX-${code}`;
}

export function setPlayerToken(rawId: string): string | null {
  const clean = String(rawId || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,24}$/.test(clean)) return null;
  try {
    localStorage.setItem(TOKEN_KEY, clean);
  } catch {
    // ignore storage errors
  }
  try {
    sessionStorage.setItem(TOKEN_KEY, clean);
  } catch {
    // ignore storage errors
  }
  return clean;
}

interface SavedRoomRef {
  roomCode: string;
  name: string;
  savedAt: number;
  seatIndex?: number | null;
}

function loadSavedRoom(): SavedRoomRef | null {
  try {
    const raw = localStorage.getItem(ACTIVE_ROOM_KEY) || sessionStorage.getItem(ACTIVE_ROOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedRoomRef>;
    if (!parsed.roomCode || typeof parsed.savedAt !== 'number') return null;
    if (Date.now() - parsed.savedAt > ACTIVE_ROOM_TTL_MS) {
      try { localStorage.removeItem(ACTIVE_ROOM_KEY); } catch {}
      try { sessionStorage.removeItem(ACTIVE_ROOM_KEY); } catch {}
      return null;
    }
    const rawSeat = parsed.seatIndex;
    const seatIndex =
      typeof rawSeat === 'number' && Number.isInteger(rawSeat) && rawSeat >= 0 && rawSeat < 10
        ? rawSeat
        : null;
    return {
      roomCode: String(parsed.roomCode).toUpperCase(),
      name: String(parsed.name || loadSavedName() || '玩家'),
      savedAt: parsed.savedAt,
      seatIndex,
    };
  } catch {
    return null;
  }
}

function saveActiveRoom(roomCode: string, name: string, seatIndex?: number | null): void {
  const code = roomCode.toUpperCase();
  const prev = loadSavedRoom();
  const nextSeat =
    seatIndex !== undefined
      ? seatIndex
      : prev && prev.roomCode === code
      ? prev.seatIndex ?? null
      : null;
  const serialized = JSON.stringify({
    roomCode: code,
    name,
    savedAt: Date.now(),
    seatIndex: nextSeat,
  });
  try {
    localStorage.setItem(ACTIVE_ROOM_KEY, serialized);
  } catch {
    // ignore storage errors
  }
  try {
    sessionStorage.setItem(ACTIVE_ROOM_KEY, serialized);
  } catch {
    // ignore storage errors
  }
}

export function saveActiveRoomSeat(roomCode: string, seatIndex: number): void {
  if (!Number.isInteger(seatIndex) || seatIndex < 0 || seatIndex >= 10) return;
  const code = String(roomCode || '').trim().toUpperCase();
  if (!code || code === 'LOCAL') return;
  const prev = loadSavedRoom();
  if (prev && prev.roomCode === code && prev.seatIndex === seatIndex) return;
  const name = (prev && prev.roomCode === code ? prev.name : '') || loadSavedName() || '玩家';
  saveActiveRoom(code, name, seatIndex);
}

export function loadSavedRoomSeat(roomCode: string): number | null {
  const code = String(roomCode || '').trim().toUpperCase();
  if (!code) return null;
  const saved = loadSavedRoom();
  if (!saved || saved.roomCode !== code) return null;
  return saved.seatIndex ?? null;
}

function clearSavedRoom(): void {
  try {
    localStorage.removeItem(ACTIVE_ROOM_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    sessionStorage.removeItem(ACTIVE_ROOM_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getOrCreatePlayerToken(): string {
  try {
    const persistent = localStorage.getItem(TOKEN_KEY);
    if (persistent && persistent.trim()) {
      return persistent.trim().toUpperCase();
    }
  } catch {
    // ignore storage errors
  }
  try {
    const legacy = sessionStorage.getItem(TOKEN_KEY);
    if (legacy && legacy.trim()) {
      const clean = legacy.trim().toUpperCase();
      try {
        localStorage.setItem(TOKEN_KEY, clean);
      } catch {
        // ignore
      }
      return clean;
    }
  } catch {
    // ignore storage errors
  }
  const token = generateReadablePlayerId();
  setPlayerToken(token);
  return token;
}

export function loadSavedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // ignore storage errors
  }
}

export function buildWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export class GameWsClient implements GameTransport {
  private ws: WebSocket | null = null;
  private url: string;
  private listeners = new Set<(msg: ServerMessage) => void>();
  private statusListeners = new Set<(connected: boolean) => void>();
  private reconnectTimer: number | null = null;
  private pingInterval: number | null = null;
  private pongTimeout: number | null = null;
  private reconnectAttempt = 0;
  private closedManually = false;
  private inRoom = false;
  private listenersBound = false;
  private pendingRoomJoin: { roomCode: string; name: string } | null = null;

  public connected = false;

  constructor(url: string = buildWsUrl()) {
    this.url = url;
    const saved = loadSavedRoom();
    if (saved) {
      this.pendingRoomJoin = { roomCode: saved.roomCode, name: saved.name };
    }
  }

  public onMessage(cb: (msg: ServerMessage) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  public onStatus(cb: (connected: boolean) => void): () => void {
    this.statusListeners.add(cb);
    cb(this.connected);
    return () => this.statusListeners.delete(cb);
  }

  public hasPendingRoom(): boolean {
    return this.pendingRoomJoin !== null;
  }

  private onOnline = (): void => {
    if (!this.closedManually && !this.connected) {
      this.reconnectNow();
    }
  };

  private onVisibilityChange = (): void => {
    if (document.visibilityState === 'visible' && !this.closedManually && !this.connected) {
      this.reconnectNow();
    }
  };

  private bindNetworkListeners(): void {
    if (this.listenersBound) return;
    this.listenersBound = true;
    window.addEventListener('online', this.onOnline);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
  }

  private unbindNetworkListeners(): void {
    if (!this.listenersBound) return;
    this.listenersBound = false;
    window.removeEventListener('online', this.onOnline);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  private clearHeartbeat(): void {
    if (this.pingInterval !== null) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.pongTimeout !== null) {
      clearTimeout(this.pongTimeout);
      this.pongTimeout = null;
    }
  }

  private clearPongTimeout(): void {
    if (this.pongTimeout !== null) {
      clearTimeout(this.pongTimeout);
      this.pongTimeout = null;
    }
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.pingInterval = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      this.send({ type: 'PING' });
      this.clearPongTimeout();
      this.pongTimeout = window.setTimeout(() => {
        // Half-open TCP socket detected: force close so onclose schedules immediate reconnect
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          try {
            this.ws.close(4002, 'Heartbeat timeout');
          } catch {
            // ignore
          }
        }
      }, PONG_TIMEOUT_MS);
    }, PING_INTERVAL_MS);
  }

  public connect(): void {
    this.closedManually = false;
    this.bindNetworkListeners();
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.connected = true;
      this.reconnectAttempt = 0;
      this.startHeartbeat();
      this.statusListeners.forEach((cb) => cb(true));
      this.send({ type: 'IDENTIFY', playerToken: getOrCreatePlayerToken() });
      this.send({ type: 'LIST_ROOMS' });
      if (this.pendingRoomJoin) {
        this.send({
          type: 'JOIN_ROOM',
          roomCode: this.pendingRoomJoin.roomCode,
          name: this.pendingRoomJoin.name,
          playerToken: getOrCreatePlayerToken(),
          autoSit: true,
          preferredSeatIndex: loadSavedRoomSeat(this.pendingRoomJoin.roomCode),
        });
      }
    };

    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.clearPongTimeout();
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        if (msg.type === 'IDENTITY') {
          this.inRoom = true;
          const playerName = loadSavedName() || this.pendingRoomJoin?.name || '玩家';
          this.pendingRoomJoin = { roomCode: msg.roomCode, name: playerName };
          saveActiveRoom(msg.roomCode, playerName);
        } else if (msg.type === 'LEFT_ROOM' || msg.type === 'PARKED_ROOM') {
          this.inRoom = false;
          this.pendingRoomJoin = null;
          clearSavedRoom();
        } else if (msg.type === 'ERROR' && !this.inRoom && (msg.error.includes('不存在') || msg.error.includes('暂停开放'))) {
          this.pendingRoomJoin = null;
          clearSavedRoom();
        }
        this.listeners.forEach((cb) => cb(msg));
      } catch {
        // ignore bad JSON
      }
    };

    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.clearHeartbeat();
      this.connected = false;
      this.ws = null;
      this.statusListeners.forEach((cb) => cb(false));
      // 4001 means another tab with the same playerToken took over; stop auto-reconnecting here
      if (ev.code === 4001) {
        this.inRoom = false;
        this.pendingRoomJoin = null;
        return;
      }
      if (!this.closedManually) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };
  }

  public reconnectNow(): void {
    if (this.closedManually) return;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.connect();
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = RECONNECT_DELAYS_MS[Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)];
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public identify(playerToken?: string): void {
    this.send({ type: 'IDENTIFY', playerToken: playerToken || getOrCreatePlayerToken() });
  }

  public clearPendingRoom(): void {
    this.inRoom = false;
    this.pendingRoomJoin = null;
    clearSavedRoom();
  }

  public disconnect(): void {
    this.closedManually = true;
    this.unbindNetworkListeners();
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const ws = this.ws;
    this.ws = null;
    ws?.close();
  }
}

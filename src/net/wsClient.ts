import type {
  ClientRoomView,
  DealerNodEvent,
  ObjectionResultEvent,
  PartLossEvent,
  TwitchEvent,
} from '../engine/types.js';

export interface PublicRoomSummary {
  roomCode: string;
  hostName: string;
  playerCount: number;
  humanCount: number;
  maxSeats: number;
  street: string;
  handNumber: number;
  allowCheating: boolean;
  blinds: string;
}

export type ServerMessage =
  | { type: 'CONNECTED'; serverTime: number }
  | { type: 'IDENTITY'; playerId: string; roomCode: string }
  | { type: 'ROOM_STATE'; view: ClientRoomView }
  | { type: 'ROOM_LIST'; rooms: PublicRoomSummary[] }
  | { type: 'TWITCH'; twitch: TwitchEvent }
  | { type: 'OBJECTION_EVENT'; event: ObjectionResultEvent }
  | { type: 'DEALER_NOD'; nod: DealerNodEvent }
  | { type: 'PART_LOSS'; partLoss: PartLossEvent }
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

export function getOrCreatePlayerToken(): string {
  try {
    const existing = sessionStorage.getItem(TOKEN_KEY);
    if (existing) return existing;
    const token = `p-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    sessionStorage.setItem(TOKEN_KEY, token);
    return token;
  } catch {
    return `p-${Math.random().toString(36).slice(2, 10)}`;
  }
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
  private closedManually = false;
  private pendingRoomJoin: { roomCode: string; name: string } | null = null;

  public connected = false;

  constructor(url: string = buildWsUrl()) {
    this.url = url;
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

  public connect(): void {
    this.closedManually = false;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const ws = new WebSocket(this.url);
    this.ws = ws;

    ws.onopen = () => {
      this.connected = true;
      this.statusListeners.forEach((cb) => cb(true));
      this.send({ type: 'LIST_ROOMS' });
      if (this.pendingRoomJoin) {
        this.send({
          type: 'JOIN_ROOM',
          roomCode: this.pendingRoomJoin.roomCode,
          name: this.pendingRoomJoin.name,
          playerToken: getOrCreatePlayerToken(),
        });
      }
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        if (msg.type === 'IDENTITY') {
          this.pendingRoomJoin = {
            roomCode: msg.roomCode,
            name: loadSavedName() || '玩家',
          };
        } else if (msg.type === 'LEFT_ROOM') {
          this.pendingRoomJoin = null;
        }
        this.listeners.forEach((cb) => cb(msg));
      } catch {
        // ignore bad JSON
      }
    };

    ws.onclose = () => {
      this.connected = false;
      this.statusListeners.forEach((cb) => cb(false));
      if (!this.closedManually) {
        this.scheduleReconnect();
      }
    };

    ws.onerror = () => {
      // onclose will trigger reconnect
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 1800);
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  public clearPendingRoom(): void {
    this.pendingRoomJoin = null;
  }

  public disconnect(): void {
    this.closedManually = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.ws?.close();
    this.ws = null;
  }
}

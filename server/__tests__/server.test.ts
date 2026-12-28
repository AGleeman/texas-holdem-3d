import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { createPokerServer } from '../index.mjs';

interface TestClient {
  ws: WebSocket;
  messages: any[];
  waitFor: (pred: (msg: any) => boolean, label?: string, timeoutMs?: number) => Promise<any>;
  send: (payload: Record<string, unknown>) => void;
  close: () => Promise<void>;
}

async function openClient(port: number): Promise<TestClient> {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const messages: any[] = [];
  const waiters: Array<{ pred: (msg: any) => boolean; resolve: (m: any) => void; reject: (e: Error) => void; timer: any }> = [];

  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString('utf-8'));
    messages.push(msg);
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].pred(msg)) {
        const w = waiters.splice(i, 1)[0];
        clearTimeout(w.timer);
        w.resolve(msg);
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  return {
    ws,
    messages,
    waitFor(pred, label = 'matching message', timeoutMs = 4000) {
      const existing = messages.find(pred);
      if (existing) return Promise.resolve(existing);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timeout waiting for ${label}`)), timeoutMs);
        waiters.push({ pred, resolve, reject, timer });
      });
    },
    send(payload) {
      ws.send(JSON.stringify(payload));
    },
    close() {
      return new Promise((resolve) => {
        if (ws.readyState === WebSocket.CLOSED) return resolve();
        ws.once('close', () => resolve());
        ws.close();
      });
    },
  };
}

describe('WebSocket authoritative poker server', () => {
  let srv: ReturnType<typeof createPokerServer> | null = null;

  afterEach(async () => {
    if (srv) {
      await srv.close();
      srv = null;
    }
  });

  it('serves /api/health and runs full create -> sit -> ready -> start -> cheat -> twitch -> objection flow', async () => {
    srv = createPokerServer({ port: 0, host: '127.0.0.1', botDelayMinMs: 20, botDelayMaxMs: 40 });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    expect(healthRes.ok).toBe(true);
    const health = await healthRes.json();
    expect(health.ok).toBe(true);

    const c1 = await openClient(port);
    const c2 = await openClient(port);

    try {
      // Create room
      const id1Promise = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 IDENTITY');
      c1.send({ type: 'CREATE_ROOM', name: 'Alice' });
      const id1 = await id1Promise;
      const roomCode = id1.roomCode;

      // Join room
      const id2Promise = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 IDENTITY');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'Bob' });
      await id2Promise;

      // Sit down & ready (await server sync so both sockets are guaranteed ready before START_GAME)
      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      c1.send({ type: 'TOGGLE_READY', ready: true });
      c2.send({ type: 'TOGGLE_READY', ready: true });

      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0]?.ready && m.view.seats[1]?.ready),
        'both players seated and ready'
      );

      // Start game
      c1.send({ type: 'START_GAME' });

      const v1Msg = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'c1 PREFLOP'
      );
      const v2Msg = await c2.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'c2 PREFLOP'
      );
      const v1 = v1Msg.view;
      const v2 = v2Msg.view;
      // Verify hole card sanitization
      expect(v1.seats[0].holeCards).toHaveLength(2);
      expect(v1.seats[1].holeCards).toBeNull();
      expect(v2.seats[1].holeCards).toHaveLength(2);
      expect(v2.seats[0].holeCards).toBeNull();

      // Alice cheats -> Bob receives subtle TWITCH event
      const twitchPromise = c2.waitFor((m) => m.type === 'TWITCH', 'TWITCH');
      c1.send({ type: 'CHEAT_SWAP_START', slotIndex: 0 });
      const twitchMsg = await twitchPromise;
      expect(twitchMsg.twitch.seatIndex).toBe(0);

      // Bob calls objection on #1 (seatIndex 0)
      const objPromise = c1.waitFor((m) => m.type === 'OBJECTION_EVENT', 'OBJECTION_EVENT');
      c2.send({ type: 'CALL_OBJECTION', targetSeatIndex: 0 });
      const objMsg = await objPromise;
      expect(objMsg.event.caught).toBe(true);
      expect(objMsg.event.lostPart).toBe('rightHand');
    } finally {
      await c1.close();
      await c2.close();
    }
  });

  it('automatically transfers host privileges when the host leaves or disconnects', async () => {
    srv = createPokerServer({ port: 0, host: '127.0.0.1', botDelayMinMs: 20, botDelayMaxMs: 40 });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);

    try {
      const id1Promise = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 IDENTITY');
      c1.send({ type: 'CREATE_ROOM', name: 'HostA' });
      const id1 = await id1Promise;
      const roomCode = id1.roomCode;

      const id2Promise = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 IDENTITY');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'PlayerB' });
      await id2Promise;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      await c2.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1]),
        'both seated'
      );

      // Host leaves -> c2 immediately becomes host
      c1.send({ type: 'LEAVE_ROOM' });
      const handoverState = await c2.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.isHost === true,
        'c2 becomes host'
      );
      expect(handoverState.view.hostPlayerId).toBe(handoverState.view.selfPlayerId);

      // New host can execute host-only ADD_BOT command and force-start without readying up
      c2.send({ type: 'ADD_BOT' });
      await c2.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats.some((s: any) => s && s.isBot),
        'new host added bot'
      );
      c2.send({ type: 'START_GAME', force: true });
      await c2.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'new host force-started game'
      );
    } finally {
      await c1.close();
      await c2.close();
    }
  });
});

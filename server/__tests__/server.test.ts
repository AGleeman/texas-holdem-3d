import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
    srv = createPokerServer({ port: 0, host: '127.0.0.1', botDelayMinMs: 20, botDelayMaxMs: 40, statsFilePath: null });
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
    srv = createPokerServer({ port: 0, host: '127.0.0.1', botDelayMinMs: 20, botDelayMaxMs: 40, statsFilePath: null });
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

  it('auto-folds and vacates seat on player disconnect and supports host kick', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      disconnectGraceMs: 140,
      disconnectTurnTimeoutMs: 60,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);
    const c3 = await openClient(port);

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'CREATE_ROOM', name: 'Host' });
      const { roomCode } = await id1P;

      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'Crasher' });
      await id2P;

      const id3P = c3.waitFor((m) => m.type === 'IDENTITY', 'c3 ID');
      c3.send({ type: 'JOIN_ROOM', roomCode, name: 'Stayer' });
      await id3P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      c3.send({ type: 'SIT_DOWN', seatIndex: 2 });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1] && m.view.seats[2]),
        '3 players seated'
      );

      c1.send({ type: 'START_GAME', force: true });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        '3p PREFLOP'
      );

      // c2 crashes (closes socket) -> seat 1 is vacated after grace timer
      await c2.close();
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats[1] === null,
        'c2 seat vacated after disconnect',
        3000
      );

      // Host kicks c3 -> c3 receives LEFT_ROOM and seat 2 becomes null
      const kickedLeft = c3.waitFor((m) => m.type === 'LEFT_ROOM', 'c3 LEFT_ROOM');
      c1.send({ type: 'KICK_PLAYER', seatIndex: 2 });
      await kickedLeft;
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats[2] === null,
        'c3 seat cleared after kick'
      );
    } finally {
      await c1.close();
      await c2.close();
      await c3.close();
    }
  });

  it('restores original seat and hole cards when disconnected player auto-reconnects within grace period', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      disconnectGraceMs: 320,
      disconnectTurnTimeoutMs: 500,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);
    let c2Re: TestClient | null = null;

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'CREATE_ROOM', name: 'Host' });
      const { roomCode } = await id1P;

      const fixedToken = 'tok-reconnect-player';
      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'Flaky', playerToken: fixedToken });
      await id2P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1]),
        'both seated'
      );

      c1.send({ type: 'START_GAME', force: true });
      const pre = await c2.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'PREFLOP started'
      );
      const origCardIds = pre.view.seats[1].holeCards.map((c: any) => c.id);

      // Simulate brief network drop
      await c2.close();
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats[1]?.connected === false,
        'c2 marked disconnected'
      );

      // Reconnect within grace period using the same playerToken
      c2Re = await openClient(port);
      const reIdP = c2Re.waitFor((m) => m.type === 'IDENTITY', 'c2Re ID');
      c2Re.send({ type: 'JOIN_ROOM', roomCode, name: 'Flaky', playerToken: fixedToken });
      await reIdP;

      const reState = await c2Re.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats[1]?.connected === true,
        'c2Re restored online'
      );
      expect(reState.view.seats[1].holeCards.map((c: any) => c.id)).toEqual(origCardIds);

      // Waiting past grace period must NOT kick the reconnected player
      await new Promise((r) => setTimeout(r, 400));
      expect(c1.messages[c1.messages.length - 1].view.seats[1]).not.toBeNull();
      expect(c1.messages[c1.messages.length - 1].view.seats[1].connected).toBe(true);
    } finally {
      await c1.close();
      await c2.close();
      if (c2Re) await c2Re.close();
    }
  });

  it('persists career history stats and leaderboard keyed by unique player ID', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holdem-stats-'));
    const statsFile = path.join(tmpDir, 'player-stats.json');
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      statsFilePath: statsFile,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'CREATE_ROOM', name: 'Alpha', playerToken: 'TX-ALPHA1' });
      const { roomCode } = await id1P;

      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'Beta', playerToken: 'TX-BETA02' });
      await id2P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1]),
        'both seated'
      );

      c1.send({ type: 'START_GAME', force: true });
      const pre = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'hand started'
      );

      // Alpha wash-cuts a body part
      c1.send({ type: 'EXCHANGE_BODY_PART' });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && (m.view.seats[0]?.exchangedChips ?? 0) > 0,
        'wash-cut recorded'
      );

      // First actor folds to end hand quickly
      const foldSocket = pre.view.currentTurnSeatIndex === 0 ? c1 : c2;
      foldSocket.send({ type: 'BET_ACTION', action: 'FOLD' });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'SHOWDOWN',
        'hand settled'
      );

      // Alpha leaves room -> session recorded
      const leftP = c1.waitFor((m) => m.type === 'LEFT_ROOM', 'c1 LEFT_ROOM');
      c1.send({ type: 'LEAVE_ROOM' });
      await leftP;

      const alphaRes = await fetch(`http://127.0.0.1:${port}/api/stats/TX-ALPHA1`);
      expect(alphaRes.ok).toBe(true);
      const alphaJson = await alphaRes.json();
      expect(alphaJson.stats.playerId).toBe('TX-ALPHA1');
      expect(alphaJson.stats.handsPlayed).toBe(1);
      expect(alphaJson.stats.partsCut).toBe(1);
      expect(alphaJson.stats.sessionsPlayed).toBe(1);
      expect(alphaJson.stats.recentSessions).toHaveLength(1);

      const boardRes = await fetch(`http://127.0.0.1:${port}/api/leaderboard?viewer=TX-ALPHA1`);
      const boardJson = await boardRes.json();
      expect(boardJson.players.length).toBeGreaterThanOrEqual(2);
      // Private IDs MUST never be exposed on the public leaderboard
      for (const row of boardJson.players) {
        expect(row.playerId).toBeUndefined();
      }
      expect(boardJson.players.some((p: any) => p.isSelf === true)).toBe(true);
      expect(fs.existsSync(statsFile)).toBe(true);
    } finally {
      await c1.close();
      await c2.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('auto-starts timed room, auto-deals next hand after showdown pause, stays open when one leaves, and closes on expiry', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      autoDealWaitMs: 60,
      autoNextHandMs: 80,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({
        type: 'CREATE_ROOM',
        name: 'TimedHost',
        config: { startingChips: 1000, durationMinutes: 60, autoDeal: true },
      });
      const { roomCode } = await id1P;

      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'TimedGuest' });
      await id2P;

      // Sit down WITHOUT readying or clicking START_GAME -> should auto-start hand #1!
      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });

      const hand1 = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.handNumber === 1 && m.view.street === 'PREFLOP',
        'auto-started hand 1 PREFLOP',
        3000
      );
      expect(hand1.view.expiresAt).toBeGreaterThan(Date.now());

      // Fold hand #1 -> SHOWDOWN -> server auto-deals hand #2 without NEXT_HAND!
      const folder1 = hand1.view.currentTurnSeatIndex === 0 ? c1 : c2;
      folder1.send({ type: 'BET_ACTION', action: 'FOLD' });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.handNumber === 1 && m.view.street === 'SHOWDOWN',
        'hand 1 showdown',
        3000
      );

      const hand2 = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.handNumber === 2 && m.view.street === 'PREFLOP',
        'auto-dealt hand 2 PREFLOP',
        3000
      );
      expect(hand2.view.handNumber).toBe(2);

      // Guest leaves during hand #2 -> unexpired timed room returns to WAITING (not GAME_OVER)
      c2.send({ type: 'LEAVE_ROOM' });
      await c1.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.handNumber === 2 &&
          m.view.seats[1] === null &&
          m.view.street === 'WAITING',
        'unexpired timed room stays open in WAITING',
        3000
      );

      // Force expiry and trigger state check via TOGGLE_READY -> room closes cleanly into GAME_OVER
      const roomEntry = srv.rooms.get(roomCode);
      expect(roomEntry).toBeTruthy();
      roomEntry!.state.expiresAt = Date.now() - 10;
      c1.send({ type: 'TOGGLE_READY', ready: true });
      const closed = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'GAME_OVER',
        'expired room closed to GAME_OVER',
        3000
      );
      expect(closed.view.gameOverReason).toContain('时间已到');
    } finally {
      await c1.close();
      await c2.close();
    }
  });

  it('enforces configurable turn timeout only when >=2 players active, auto-acts on expiry, and handles mid-hand exits cleanly', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      humanTurnTimeoutMs: 120,
      autoNextHandMs: 6000,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);
    const c3 = await openClient(port);

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({
        type: 'CREATE_ROOM',
        name: 'TimerHost',
        config: { startingChips: 1000, turnTimeoutSeconds: 30 },
      });
      const { roomCode } = await id1P;

      // Single player seated -> NO turn timeout running
      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      const solo = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0]),
        'c1 seated solo'
      );
      expect(solo.view.turnDeadlineAt).toBeNull();

      // Join c2 and c3 -> start 3-player game
      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'P2' });
      await id2P;
      const id3P = c3.waitFor((m) => m.type === 'IDENTITY', 'c3 ID');
      c3.send({ type: 'JOIN_ROOM', roomCode, name: 'P3' });
      await id3P;

      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      c3.send({ type: 'SIT_DOWN', seatIndex: 2 });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1] && m.view.seats[2]),
        'all 3 seated'
      );

      c1.send({ type: 'START_GAME', force: true });
      const pre = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP' && m.view.turnDeadlineAt !== null,
        'PREFLOP with active turnDeadlineAt',
        3000
      );
      const timedOutSeat = pre.view.currentTurnSeatIndex;

      // Do nothing -> server auto-folds/checks after humanTurnTimeoutMs (120ms)
      await c1.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.street === 'PREFLOP' &&
          m.view.currentTurnSeatIndex !== timedOutSeat,
        'turn advanced by server timeout',
        3000
      );

      // Have remaining player exit one by one until only 1 non-folded player remains -> room returns to WAITING with no turn timer
      c2.send({ type: 'LEAVE_ROOM' });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats[1] === null,
        'c2 left mid-hand',
        3000
      );
      c3.send({ type: 'LEAVE_ROOM' });
      const backToWait = await c1.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.handNumber === 1 &&
          m.view.seats[1] === null &&
          m.view.seats[2] === null &&
          m.view.street === 'WAITING',
        'lone survivor wins pot and returns to WAITING',
        3000
      );
      expect(backToWait.view.turnDeadlineAt).toBeNull();
      expect(backToWait.view.lastShowdown?.reason).toBe('LAST_STANDING');
      expect(backToWait.view.seats[0].chips).toBeGreaterThan(0);
    } finally {
      await c1.close();
      await c2.close();
      await c3.close();
    }
  });

  it('keeps named empty timed rooms listed until expiry and supports private leaderboard + cross-device account merge', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const cMain = await openClient(port);
    const cPhone = await openClient(port);
    const cJoin = await openClient(port);

    try {
      // 1. Create custom-named 60-minute room
      const idMainP = cMain.waitFor((m) => m.type === 'IDENTITY', 'cMain ID');
      cMain.send({
        type: 'CREATE_ROOM',
        name: '老王电脑',
        playerToken: 'TX-MAIN01',
        config: { roomName: '周五深夜德州局', startingChips: 1000, durationMinutes: 60 },
      });
      const { roomCode } = await idMainP;

      // Also join with second device account TX-PHONE2 and play 1 hand so both have stats
      const idPhoneP = cPhone.waitFor((m) => m.type === 'IDENTITY', 'cPhone ID');
      cPhone.send({ type: 'JOIN_ROOM', roomCode, name: '老王手机', playerToken: 'TX-PHONE2' });
      await idPhoneP;

      cMain.send({ type: 'SIT_DOWN', seatIndex: 0 });
      cPhone.send({ type: 'SIT_DOWN', seatIndex: 1 });
      await cMain.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1]),
        'both seated'
      );

      cMain.send({ type: 'START_GAME', force: true });
      const pre = await cMain.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'hand started'
      );
      const folder = pre.view.currentTurnSeatIndex === 0 ? cMain : cPhone;
      folder.send({ type: 'BET_ACTION', action: 'FOLD' });
      await cMain.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'SHOWDOWN',
        'hand settled'
      );

      // Both players leave -> room MUST remain in /api/rooms with custom name and 0 players!
      const mainLeftP = cMain.waitFor((m) => m.type === 'LEFT_ROOM', 'cMain LEFT_ROOM');
      const phoneLeftP = cPhone.waitFor((m) => m.type === 'LEFT_ROOM', 'cPhone LEFT_ROOM');
      cMain.send({ type: 'LEAVE_ROOM' });
      cPhone.send({ type: 'LEAVE_ROOM' });
      await Promise.all([mainLeftP, phoneLeftP]);

      const roomsRes = await fetch(`http://127.0.0.1:${port}/api/rooms`);
      const roomsJson = await roomsRes.json();
      const targetRoom = roomsJson.rooms.find((r: any) => r.roomCode === roomCode);
      expect(targetRoom).toBeTruthy();
      expect(targetRoom.roomName).toBe('周五深夜德州局');
      expect(targetRoom.playerCount).toBe(0);
      expect(targetRoom.humanCount).toBe(0);

      // A new player joins the empty timed room anytime and becomes host
      const joinIdP = cJoin.waitFor((m) => m.type === 'IDENTITY', 'cJoin ID');
      cJoin.send({ type: 'JOIN_ROOM', roomCode, name: '新来的', playerToken: 'TX-NEW003' });
      await joinIdP;
      const joinState = await cJoin.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomCode && m.view.isHost === true,
        'newcomer joined empty timed room and became host'
      );
      expect(joinState.view.roomName).toBe('周五深夜德州局');

      // 2. Leaderboard hides playerId and shows 3 separate entries (TX-MAIN01, TX-PHONE2, TX-NEW003) before merge
      const beforeRes = await fetch(`http://127.0.0.1:${port}/api/leaderboard?viewer=TX-MAIN01`);
      const beforeJson = await beforeRes.json();
      expect(beforeJson.players.length).toBe(3);
      expect(beforeJson.players.every((p: any) => p.playerId === undefined)).toBe(true);
      expect(beforeJson.players.filter((p: any) => p.isSelf).length).toBe(1);

      // 3. Merge TX-PHONE2 into TX-MAIN01 -> sums handsPlayed (1+1=2) and removes duplicate entry!
      const mergeRes = await fetch(`http://127.0.0.1:${port}/api/accounts/merge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: 'TX-PHONE2', targetId: 'TX-MAIN01' }),
      });
      expect(mergeRes.ok).toBe(true);
      const mergeJson = await mergeRes.json();
      expect(mergeJson.ok).toBe(true);
      expect(mergeJson.stats.handsPlayed).toBe(2);

      const afterRes = await fetch(`http://127.0.0.1:${port}/api/leaderboard?viewer=TX-MAIN01`);
      const afterJson = await afterRes.json();
      expect(afterJson.players.length).toBe(2);
      const mergedSelf = afterJson.players.find((p: any) => p.isSelf === true);
      expect(mergedSelf).toBeTruthy();
      expect(mergedSelf.playerId).toBeUndefined();
      expect(mergedSelf.handsPlayed).toBe(2);
    } finally {
      await cMain.close();
      await cPhone.close();
      await cJoin.close();
    }
  });

  it('seeds permanent MAIN room that survives human+AI exit and supports password-protected admin CRUD', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holdem-admin-'));
    const adminFile = path.join(tmpDir, 'admin-config.json');
    const roomsFile = path.join(tmpDir, 'persistent-rooms.json');

    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      autoDealWaitMs: 60,
      statsFilePath: null,
      seedDefaultRoom: true,
      adminPassword: 'boss-pass',
      adminConfigFilePath: adminFile,
      persistentRoomsFilePath: roomsFile,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);

    try {
      // 1. Default MAIN persistent room exists immediately on boot
      const r1 = await (await fetch(`http://127.0.0.1:${port}/api/rooms`)).json();
      const mainRoom = r1.rooms.find((r: any) => r.roomCode === 'MAIN');
      expect(mainRoom).toBeTruthy();
      expect(mainRoom.roomName).toBe('官方常驻牌桌');
      expect(mainRoom.persistent).toBe(true);
      expect(mainRoom.autoDeal).toBe(true);

      // 2. Human joins MAIN, sits, adds 1 AI -> auto-starts -> verify non-host can ALSO add AI in persistent room!
      const idP = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'SoloHuman', playerToken: 'TX-SOLO01' });
      await idP;
      const c2 = await openClient(port);
      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'GuestPlayer', playerToken: 'TX-GUEST2' });
      await id2P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      // Non-host c2 adds an AI bot in the persistent room to trigger auto-start
      c2.send({ type: 'ADD_BOT' });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === 'MAIN' && m.view.street === 'PREFLOP',
        'MAIN auto-started with human + AI added by non-host',
        3000
      );
      const c2LeftP = c2.waitFor((m) => m.type === 'LEFT_ROOM', 'c2 LEFT_ROOM');
      c2.send({ type: 'LEAVE_ROOM' });
      await c2LeftP;
      await c2.close();
      const leftP = c1.waitFor((m) => m.type === 'LEFT_ROOM', 'c1 LEFT_ROOM');
      c1.send({ type: 'LEAVE_ROOM' });
      await leftP;

      const r2 = await (await fetch(`http://127.0.0.1:${port}/api/rooms`)).json();
      const mainAfter = r2.rooms.find((r: any) => r.roomCode === 'MAIN');
      expect(mainAfter).toBeTruthy();
      expect(mainAfter.persistent).toBe(true);
      expect(mainAfter.street).toBe('WAITING');
      expect(mainAfter.humanCount).toBe(0);

      // 3. Admin auth: wrong password rejected, correct password accepted
      const badLogin = await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong' }),
      });
      expect(badLogin.status).toBe(401);

      const goodLogin = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: 'boss-pass' }),
        })
      ).json();
      expect(goodLogin.ok).toBe(true);
      const headers = {
        'Content-Type': 'application/json',
        'X-Admin-Token': goodLogin.token,
      };

      // 4. Patch MAIN settings
      const patchMain = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/rooms/MAIN`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({
            config: { roomName: '服主大厅桌', startingChips: 5000, turnTimeoutSeconds: 45 },
          }),
        })
      ).json();
      expect(patchMain.ok).toBe(true);
      expect(patchMain.room.roomName).toBe('服主大厅桌');
      expect(patchMain.room.config.startingChips).toBe(5000);
      expect(patchMain.room.config.turnTimeoutSeconds).toBe(45);

      // 5. Create new persistent room VIP1 with 1 AI and confirm disk persistence
      const created = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/rooms`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            roomCode: 'VIP1',
            botCount: 1,
            config: { roomName: '高额常驻桌', startingChips: 2000, persistent: true, autoDeal: true },
          }),
        })
      ).json();
      expect(created.ok).toBe(true);
      expect(created.room.roomCode).toBe('VIP1');
      expect(created.room.botCount).toBe(1);
      expect(fs.existsSync(roomsFile)).toBe(true);

      const r3 = await (await fetch(`http://127.0.0.1:${port}/api/rooms`)).json();
      expect(r3.rooms.some((r: any) => r.roomCode === 'MAIN')).toBe(true);
      expect(r3.rooms.some((r: any) => r.roomCode === 'VIP1')).toBe(true);

      // 6. Delete VIP1
      const del = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/rooms/VIP1`, {
          method: 'DELETE',
          headers,
        })
      ).json();
      expect(del.ok).toBe(true);

      // 7. Change admin password -> new works, old fails
      const pwCh = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/password`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ newPassword: 'new-strong-pw' }),
        })
      ).json();
      expect(pwCh.ok).toBe(true);
      expect(fs.existsSync(adminFile)).toBe(true);

      const oldLogin = await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'boss-pass' }),
      });
      expect(oldLogin.status).toBe(401);

      const newLogin = await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'new-strong-pw' }),
      });
      expect(newLogin.status).toBe(200);
    } finally {
      await c1.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('banks 50% capped carryover chips across rooms, refunds on 0-hand exit, and propagates aiCatchLevel', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);

    try {
      // Create room 1 with startingChips 1000, maxCarryoverRatio 0.5 (cap 500), aiCatchLevel 'high'
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({
        type: 'CREATE_ROOM',
        name: 'Winner',
        playerToken: 'TX-WIN001',
        config: { startingChips: 1000, aiCatchLevel: 'high', maxCarryoverRatio: 0.5 },
      });
      const { roomCode: r1Code } = await id1P;

      const roomsList = await (await fetch(`http://127.0.0.1:${port}/api/rooms`)).json();
      const r1Summary = roomsList.rooms.find((r: any) => r.roomCode === r1Code);
      expect(r1Summary.aiCatchLevel).toBe('high');
      expect(r1Summary.maxCarryoverRatio).toBe(0.5);

      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode: r1Code, name: 'Loser', playerToken: 'TX-LOS002' });
      await id2P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1]),
        'both seated in r1'
      );

      c1.send({ type: 'START_GAME', force: true });
      const pre = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'r1 PREFLOP'
      );

      // Have c2 raise 200 and c1 call? No, simpler: make c2 post/raise 200 then fold after re-raise,
      // OR directly adjust c2's turn: let whoever acts first raise to 200 and c2 fold so c1 wins!
      if (pre.view.currentTurnSeatIndex === 1) {
        c2.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 200 });
        await c1.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 0 && m.view.currentBet === 200,
          'c2 raised to 200'
        );
        c1.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 500 });
        await c2.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 1 && m.view.currentBet === 500,
          'c1 reraised to 500'
        );
        c2.send({ type: 'BET_ACTION', action: 'FOLD' });
      } else {
        c1.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 200 });
        await c2.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 1 && m.view.currentBet === 200,
          'c1 raised to 200'
        );
        c2.send({ type: 'BET_ACTION', action: 'FOLD' });
      }
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'SHOWDOWN',
        'r1 settled'
      );

      const left1P = c1.waitFor((m) => m.type === 'LEFT_ROOM', 'c1 left r1');
      c1.send({ type: 'LEAVE_ROOM' });
      await left1P;

      const s1 = await (await fetch(`http://127.0.0.1:${port}/api/stats/TX-WIN001`)).json();
      expect(s1.stats.totalNetProfit).toBeGreaterThan(0);
      const expectedCarry = Math.min(500, Math.floor(s1.stats.totalNetProfit * 0.5));
      expect(s1.stats.carryoverChips).toBe(expectedCarry);
      expect(expectedCarry).toBeGreaterThan(0);

      // Join Room 2 (startingChips 1000, maxCarryoverRatio 0.5) -> sits with 1000 + expectedCarry
      const id1R2P = c1.waitFor(
        (m) => m.type === 'IDENTITY' && m.roomCode !== r1Code,
        'c1 room2 ID'
      );
      c1.send({
        type: 'CREATE_ROOM',
        name: 'Winner',
        playerToken: 'TX-WIN001',
        config: { startingChips: 1000, maxCarryoverRatio: 0.5 },
      });
      await id1R2P;
      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      const r2Seated = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode !== r1Code && Boolean(m.view.seats[0]),
        'c1 seated in r2 with carryover'
      );
      expect(r2Seated.view.seats[0].carryoverChips).toBe(expectedCarry);
      expect(r2Seated.view.seats[0].chips).toBe(1000 + expectedCarry);
      expect(r2Seated.view.seats[0].netProfit).toBe(0);

      // Account bank should now be 0 while seated
      const sWhileSeated = await (await fetch(`http://127.0.0.1:${port}/api/stats/TX-WIN001`)).json();
      expect(sWhileSeated.stats.carryoverChips).toBe(0);

      // Leave Room 2 with 0 hands played -> refunded intact!
      const left2P = c1.waitFor((m) => m.type === 'LEFT_ROOM', 'c1 left r2');
      c1.send({ type: 'LEAVE_ROOM' });
      await left2P;

      const sAfterRefund = await (await fetch(`http://127.0.0.1:${port}/api/stats/TX-WIN001`)).json();
      expect(sAfterRefund.stats.carryoverChips).toBe(expectedCarry);
    } finally {
      await c1.close();
      await c2.close();
    }
  });

  it('supports stickman appearance sync, winner shop & prop throws, cocktail waiter delivery, SACK_KIDNAP broadcast, and loser spirit', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({
        type: 'CREATE_ROOM',
        name: 'ShopWinner',
        playerToken: 'TX-SHOPW1',
        config: { startingChips: 1000 },
      });
      const { roomCode } = await id1P;

      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'SackLoser', playerToken: 'TX-SACKL2' });
      await id2P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1]),
        'both seated'
      );

      // Stickman appearance syncs to other players
      c1.send({ type: 'UPDATE_APPEARANCE', bodyColor: '#86efac', hatColor: '#9333ea' });
      const appSync = await c2.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.seats[0]?.bodyColor === '#86efac' &&
          m.view.seats[0]?.hatColor === '#9333ea',
        'c2 sees c1 custom body & hat color'
      );
      expect(appSync.view.seats[0].hatColor).toBe('#9333ea');

      // Play 1 hand where c1 raises big and c2 folds so c1 wins > 100 walletCoins
      c1.send({ type: 'START_GAME', force: true });
      const pre = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'PREFLOP',
        'hand started'
      );
      if (pre.view.currentTurnSeatIndex === 1) {
        c2.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 200 });
        await c1.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 0 && m.view.currentBet === 200,
          'c2 raised 200'
        );
        c1.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 400 });
        await c2.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 1 && m.view.currentBet === 400,
          'c1 reraised 400'
        );
        c2.send({ type: 'BET_ACTION', action: 'FOLD' });
      } else {
        c1.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 200 });
        await c2.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 1 && m.view.currentBet === 200,
          'c1 raised 200'
        );
        c2.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 400 });
        await c1.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 0 && m.view.currentBet === 400,
          'c2 reraised 400'
        );
        c1.send({ type: 'BET_ACTION', action: 'RAISE', raiseTo: 600 });
        await c2.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.currentTurnSeatIndex === 1 && m.view.currentBet === 600,
          'c1 reraised 600'
        );
        c2.send({ type: 'BET_ACTION', action: 'FOLD' });
      }
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.street === 'SHOWDOWN',
        'hand settled'
      );

      // c2 (loser) leaves -> remaining player c1 MUST receive SACK_KIDNAP broadcast!
      const kidnapP = c1.waitFor(
        (m) => m.type === 'SACK_KIDNAP' && m.event.seatIndex === 1,
        'c1 sees SACK_KIDNAP animation event'
      );
      const c2LeftP = c2.waitFor((m) => m.type === 'LEFT_ROOM', 'c2 LEFT_ROOM');
      c2.send({ type: 'LEAVE_ROOM' });
      await Promise.all([kidnapP, c2LeftP]);

      // c1 leaves -> walletCoins credited from profit (>= 200)
      const c1LeftP = c1.waitFor((m) => m.type === 'LEFT_ROOM', 'c1 LEFT_ROOM');
      c1.send({ type: 'LEAVE_ROOM' });
      await c1LeftP;

      const s1 = await (await fetch(`http://127.0.0.1:${port}/api/stats/TX-SHOPW1`)).json();
      expect(s1.stats.walletCoins).toBeGreaterThanOrEqual(80);

      // Buy 1 coffee from winner shop (80 walletCoins)
      const buyRes = await (
        await fetch(`http://127.0.0.1:${port}/api/shop/buy`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: 'TX-SHOPW1', itemId: 'coffee', qty: 1 }),
        })
      ).json();
      expect(buyRes.ok).toBe(true);
      expect(buyRes.stats.inventory.coffee).toBe(1);

      // Both rejoin a new room; c2 (previous loser) receives free spirit via WAITER_DELIVERY!
      const id1R2P = c1.waitFor((m) => m.type === 'IDENTITY' && m.roomCode !== roomCode, 'c1 room2');
      c1.send({
        type: 'CREATE_ROOM',
        name: 'ShopWinner',
        playerToken: 'TX-SHOPW1',
        config: { startingChips: 1000 },
      });
      const { roomCode: r2 } = await id1R2P;
      const id2R2P = c2.waitFor((m) => m.type === 'IDENTITY' && m.roomCode === r2, 'c2 room2');
      c2.send({ type: 'JOIN_ROOM', roomCode: r2, name: 'SackLoser', playerToken: 'TX-SACKL2' });
      await id2R2P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      await c1.waitFor((m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0]), 'c1 seated r2');

      const spiritWaiterP = c1.waitFor(
        (m) => m.type === 'WAITER_DELIVERY' && m.event.targetSeat === 1 && m.event.category === 'spirit',
        'c2 gets free spirit via waiter'
      );
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      await spiritWaiterP;

      // c1 splashes coffee using FREE inventory first, then table chips on second throw
      const chipsBeforeFirst = (
        await c1.waitFor(
          (m) => m.type === 'ROOM_STATE' && m.view.roomCode === r2 && Boolean(m.view.seats[0]),
          'c1 chips in r2'
        )
      ).view.seats[0].chips;
      const throw1P = c2.waitFor(
        (m) => m.type === 'PROP_THROW' && m.event.itemId === 'coffee_splash',
        'first coffee splash from inventory'
      );
      c1.send({ type: 'USE_PROP', targetSeatIndex: 1, itemId: 'coffee_splash' });
      const throw1 = await throw1P;
      expect(throw1.event.usedChips).toBe(false);

      const throw2P = c2.waitFor(
        (m) => m.type === 'PROP_THROW' && m.event.itemId === 'coffee_splash' && m.event.usedChips === true,
        'second coffee splash paid with chips'
      );
      c1.send({ type: 'USE_PROP', targetSeatIndex: 1, itemId: 'coffee_splash' });
      await throw2P;
      const afterChips = await c1.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.roomCode === r2 &&
          m.view.seats[0]?.chips === chipsBeforeFirst - 80,
        'table chips deducted 80 on second throw'
      );
      expect(afterChips.view.seats[0].chips).toBe(chipsBeforeFirst - 80);

      // c1 orders cocktail -> WAITER_DELIVERY
      const cocktailWaiterP = c1.waitFor(
        (m) => m.type === 'WAITER_DELIVERY' && m.event.targetSeat === 0 && m.event.category === 'cocktail',
        'cocktail waiter delivery'
      );
      c1.send({ type: 'ORDER_COCKTAIL', drinkId: 'martini' });
      await cocktailWaiterP;

      // Fast-forward readyAt in test server room state and drink cocktail
      const roomObj = srv.rooms.get(r2);
      roomObj.state.seats[0].tableDrink.readyAt = Date.now() - 10;
      c1.send({ type: 'DRINK_TABLE_DRINK' });
      const drunkCocktail = await c1.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.roomCode === r2 &&
          m.view.seats[0]?.drunkEffect?.category === 'cocktail',
        'c1 drunk cocktail stabilized'
      );
      expect(drunkCocktail.view.seats[0].drunkEffect.stabilizeCheat).toBe(true);
    } finally {
      await c1.close();
      await c2.close();
    }
  });

  it('keeps original seat and active hand across brief disconnect/reconnect in permanent MAIN room', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 400,
      botDelayMaxMs: 600,
      disconnectGraceMs: 2000,
      autoDealWaitMs: 60,
      statsFilePath: null,
      seedDefaultRoom: true,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    let c1b: Awaited<ReturnType<typeof openClient>> | null = null;
    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'Reconnecter', playerToken: 'TX-RECON9' });
      await id1P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 4 });
      c1.send({ type: 'ADD_BOT', seatIndex: 1 });
      const started = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === 'MAIN' && m.view.street === 'PREFLOP',
        'MAIN started mid-hand',
        3000
      );
      const originalCards = started.view.seats[4].holeCards;
      expect(originalCards).toHaveLength(2);

      // Brief disconnect (page refresh / mobile sleep) — must NOT reset MAIN to WAITING
      await c1.close();
      c1b = await openClient(port);
      const id1bP = c1b.waitFor((m) => m.type === 'IDENTITY', 'c1b ID');
      c1b.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'Reconnecter', playerToken: 'TX-RECON9' });
      await id1bP;
      const restored = await c1b.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.roomCode === 'MAIN' &&
          m.view.seats[4]?.isSelf === true,
        'restored straight into seat #5',
        3000
      );
      expect(restored.view.street).toBe('PREFLOP');
      expect(restored.view.seats[4].seatIndex).toBe(4);
      expect(restored.view.seats[4].holeCards).toEqual(originalCards);
    } finally {
      await c1.close();
      if (c1b) await c1b.close();
    }
  });

  it('keeps 3-player game progressing into next hand while an offline player sits out with seat preserved', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      botDelayMinMs: 20,
      botDelayMaxMs: 40,
      disconnectGraceMs: 5000,
      disconnectTurnTimeoutMs: 60,
      autoNextHandMs: 80,
      statsFilePath: null,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);
    const c3 = await openClient(port);
    let c2Re: Awaited<ReturnType<typeof openClient>> | null = null;

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'CREATE_ROOM', name: 'P1', playerToken: 'TX-OFF001' });
      const { roomCode } = await id1P;

      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode, name: 'P2', playerToken: 'TX-OFF002' });
      await id2P;

      const id3P = c3.waitFor((m) => m.type === 'IDENTITY', 'c3 ID');
      c3.send({ type: 'JOIN_ROOM', roomCode, name: 'P3', playerToken: 'TX-OFF003' });
      await id3P;

      c1.send({ type: 'SIT_DOWN', seatIndex: 0 });
      c2.send({ type: 'SIT_DOWN', seatIndex: 1 });
      c3.send({ type: 'SIT_DOWN', seatIndex: 2 });
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1] && m.view.seats[2]),
        '3 seated'
      );

      c1.send({ type: 'START_GAME', force: true });
      const h1 = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.handNumber === 1 && m.view.street === 'PREFLOP',
        'hand 1 started'
      );

      // c2 drops offline mid-hand (seat stays reserved for 5s grace window)
      await c2.close();
      await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats[1]?.connected === false,
        'c2 marked offline'
      );

      // Wait or act for online players until hand #1 reaches SHOWDOWN
      const actTurn = async (view: any) => {
        if (view.street === 'SHOWDOWN' || view.handNumber >= 2) return;
        if (view.currentTurnSeatIndex === 0) c1.send({ type: 'BET_ACTION', action: 'FOLD' });
        else if (view.currentTurnSeatIndex === 2) c3.send({ type: 'BET_ACTION', action: 'FOLD' });
      };
      await actTurn(h1.view);

      // Hand #2 MUST auto-start between P1 & P3 while P2 stays reserved offline in seat #2!
      const h2 = await c1.waitFor(
        (m) => {
          if (m.type === 'ROOM_STATE' && m.view.handNumber === 1 && m.view.street === 'PREFLOP') {
            if (m.view.currentTurnSeatIndex === 0) c1.send({ type: 'BET_ACTION', action: 'FOLD' });
            else if (m.view.currentTurnSeatIndex === 2) c3.send({ type: 'BET_ACTION', action: 'FOLD' });
          }
          return (
            m.type === 'ROOM_STATE' &&
            m.view.handNumber === 2 &&
            m.view.street === 'PREFLOP'
          );
        },
        'hand 2 auto-started with c2 sitting out',
        4000
      );
      expect(h2.view.seats[1]).not.toBeNull();
      expect(h2.view.seats[1].connected).toBe(false);
      expect(h2.view.seats[1].lastActionLabel).toBe('离线观望');
      expect(h2.view.seats[1].folded).toBe(true);
      expect(h2.view.smallBlindSeatIndex).not.toBe(1);
      expect(h2.view.bigBlindSeatIndex).not.toBe(1);

      // c2 reconnects and immediately lands back in seat #2 (index 1)!
      c2Re = await openClient(port);
      const id2ReP = c2Re.waitFor((m) => m.type === 'IDENTITY', 'c2Re ID');
      c2Re.send({ type: 'JOIN_ROOM', roomCode, name: 'P2', playerToken: 'TX-OFF002' });
      await id2ReP;
      const reState = await c2Re.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.seats[1]?.isSelf === true,
        'c2 restored to seat #2'
      );
      expect(reState.view.seats[1].connected).toBe(true);
      expect(reState.view.seats[1].seatIndex).toBe(1);
    } finally {
      await c1.close();
      await c2.close();
      await c3.close();
      if (c2Re) await c2Re.close();
    }
  });

  it('atomically auto-seats player into preferredSeatIndex on JOIN_ROOM even after grace expiry', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      disconnectGraceMs: 80,
      statsFilePath: null,
      seedDefaultRoom: true,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    let c2: Awaited<ReturnType<typeof openClient>> | null = null;
    try {
      // First join & sit at seat #7 (index 6)
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({
        type: 'JOIN_ROOM',
        roomCode: 'MAIN',
        name: 'AutoSitter',
        playerToken: 'TX-AUTO77',
        autoSit: true,
        preferredSeatIndex: 6,
      });
      await id1P;
      const firstState = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === 'MAIN',
        'first state already seated'
      );
      expect(firstState.view.seats[6]?.isSelf).toBe(true);

      // Disconnect long enough for grace timer to vacate seat #7
      await c1.close();
      await new Promise((r) => setTimeout(r, 180));

      // Reconnect with autoSit: true & preferredSeatIndex: 6 -> FIRST ROOM_STATE is already seated back in seat #7!
      c2 = await openClient(port);
      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({
        type: 'JOIN_ROOM',
        roomCode: 'MAIN',
        name: 'AutoSitter',
        playerToken: 'TX-AUTO77',
        autoSit: true,
        preferredSeatIndex: 6,
      });
      await id2P;
      const reState = await c2.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === 'MAIN',
        'reconnect state already seated'
      );
      expect(reState.view.seats[6]?.isSelf).toBe(true);
      expect(reState.view.seats[6]?.seatIndex).toBe(6);
    } finally {
      await c1.close();
      if (c2) await c2.close();
    }
  });

  it('broadcasts BOSS_AWAY/BOSS_RETURN without stalling others and supports admin save & pause/resume', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holdem-pause-'));
    const adminFile = path.join(tmpDir, 'admin-config.json');
    const roomsFile = path.join(tmpDir, 'persistent-rooms.json');

    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      statsFilePath: null,
      seedDefaultRoom: true,
      adminPassword: 'pw1234',
      adminConfigFilePath: adminFile,
      persistentRoomsFilePath: roomsFile,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);
    const c2 = await openClient(port);
    const c3 = await openClient(port);

    try {
      // 1. Boss Key away & return broadcast
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'BossUser', playerToken: 'TX-BOSS01', autoSit: true, preferredSeatIndex: 0 });
      await id1P;
      const id2P = c2.waitFor((m) => m.type === 'IDENTITY', 'c2 ID');
      c2.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'Observer', playerToken: 'TX-OBS002', autoSit: true, preferredSeatIndex: 1 });
      await id2P;
      await c2.waitFor((m) => m.type === 'ROOM_STATE' && Boolean(m.view.seats[0] && m.view.seats[1]), 'both seated');

      const awayP = c2.waitFor((m) => m.type === 'BOSS_AWAY' && m.event.seatIndex === 0, 'BOSS_AWAY broadcast');
      c1.send({ type: 'BOSS_KEY', away: true });
      await awayP;

      const retP = c2.waitFor(
        (m) => m.type === 'BOSS_RETURN' && m.event.seatIndex === 0 && m.event.returnStyle === 'crawl',
        'BOSS_RETURN broadcast'
      );
      c1.send({ type: 'BOSS_KEY', away: false });
      await retP;

      // 2. Admin login -> edit & save -> pause MAIN -> hidden from /api/rooms & rejects JOIN_ROOM -> resume!
      const login = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: 'pw1234' }),
        })
      ).json();
      const headers = { 'Content-Type': 'application/json', 'X-Admin-Token': login.token };

      const saveRes = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/save`, { method: 'POST', headers })
      ).json();
      expect(saveRes.ok).toBe(true);
      expect(fs.existsSync(roomsFile)).toBe(true);

      const left1P = c1.waitFor((m) => m.type === 'LEFT_ROOM', 'c1 ejected on pause');
      const pauseRes = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/rooms/MAIN`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ action: 'pause', config: { startingChips: 3000 } }),
        })
      ).json();
      expect(pauseRes.ok).toBe(true);
      expect(pauseRes.room.paused).toBe(true);
      await left1P;

      const pubPaused = await (await fetch(`http://127.0.0.1:${port}/api/rooms`)).json();
      expect(pubPaused.rooms.some((r: any) => r.roomCode === 'MAIN')).toBe(false);

      const errP = c3.waitFor((m) => m.type === 'ERROR' && m.error.includes('暂停开放'), 'join rejected while paused');
      c3.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'LateUser', playerToken: 'TX-LATE03', autoSit: true });
      await errP;

      const resumeRes = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/rooms/MAIN`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ action: 'resume' }),
        })
      ).json();
      expect(resumeRes.ok).toBe(true);
      expect(resumeRes.room.paused).toBe(false);

      const pubResumed = await (await fetch(`http://127.0.0.1:${port}/api/rooms`)).json();
      const mainResumed = pubResumed.rooms.find((r: any) => r.roomCode === 'MAIN');
      expect(mainResumed).toBeTruthy();
      expect(mainResumed.startingChips).toBe(3000);
    } finally {
      await c1.close();
      await c2.close();
      await c3.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('parks seat in untimed room A while playing in room B, pushes turn alert, and returns cleanly', async () => {
    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      statsFilePath: null,
      seedDefaultRoom: false,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const cThinker = await openClient(port);
    const cParker = await openClient(port);
    const cPeerB = await openClient(port);

    try {
      // 1. Create untimed Room A with cThinker & cParker
      const id1P = cThinker.waitFor((m) => m.type === 'IDENTITY', 'cThinker ID');
      cThinker.send({
        type: 'CREATE_ROOM',
        name: 'Thinker',
        playerToken: 'TX-THK001',
        autoSit: true,
        preferredSeatIndex: 0,
        config: { roomName: '不限时慢桌', startingChips: 1000, turnTimeoutSeconds: 0 },
      });
      const { roomCode: roomA } = await id1P;

      const id2P = cParker.waitFor((m) => m.type === 'IDENTITY', 'cParker ID');
      cParker.send({
        type: 'JOIN_ROOM',
        roomCode: roomA,
        name: 'Parker',
        playerToken: 'TX-PRK002',
        autoSit: true,
        preferredSeatIndex: 1,
      });
      await id2P;

      // Also create Room B hosted by cPeerB
      const idBP = cPeerB.waitFor((m) => m.type === 'IDENTITY', 'cPeerB ID');
      cPeerB.send({
        type: 'CREATE_ROOM',
        name: 'PeerB',
        playerToken: 'TX-PRB003',
        autoSit: true,
        preferredSeatIndex: 0,
        config: { roomName: '快速串桌', startingChips: 1000, turnTimeoutSeconds: 30 },
      });
      const { roomCode: roomB } = await idBP;

      await cThinker.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomA && Boolean(m.view.seats[0] && m.view.seats[1]),
        'both seated in room A'
      );
      cThinker.send({ type: 'START_GAME', force: true });
      const preA = await cThinker.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomA && m.view.street === 'PREFLOP',
        'room A preflop started'
      );

      // Determine who is acting and who is waiting in Room A
      const actingIsThinker = preA.view.currentTurnSeatIndex === 0;
      const actorClient = actingIsThinker ? cThinker : cParker;
      const waitClient = actingIsThinker ? cParker : cThinker;
      const waitSeatIdx = actingIsThinker ? 1 : 0;
      const waitToken = actingIsThinker ? 'TX-PRK002' : 'TX-THK001';
      const waitName = actingIsThinker ? 'Parker' : 'Thinker';

      // Snapshot waiting player's hole cards before parking
      const waitViewBefore = await waitClient.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomA && Boolean(m.view.seats[waitSeatIdx]?.holeCards),
        'waiter hole cards before park'
      );
      const holeBefore = waitViewBefore.view.seats[waitSeatIdx].holeCards.map((c: any) => c.id);

      // 2. Active turn player MUST be rejected when trying to PARK_ROOM
      const parkErrP = actorClient.waitFor(
        (m) => m.type === 'ERROR' && m.error.includes('轮到你出牌'),
        'active turn park rejected'
      );
      actorClient.send({ type: 'PARK_ROOM' });
      await parkErrP;

      // 3. Waiting player parks in Room A -> actor sees parked: true
      const parkedAckP = waitClient.waitFor(
        (m) => m.type === 'PARKED_ROOM' && m.roomCode === roomA && m.rooms.length === 1,
        'waiter parked ack'
      );
      const actorSeesParkedP = actorClient.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomA && m.view.seats[waitSeatIdx]?.parked === true,
        'actor sees parked seat'
      );
      waitClient.send({ type: 'PARK_ROOM' });
      await Promise.all([parkedAckP, actorSeesParkedP]);

      // 4. Parked player enters Room B to play while waiting
      const joinBP = waitClient.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomB && m.view.seats.some((s: any) => s?.isSelf),
        'parked player joined Room B'
      );
      waitClient.send({
        type: 'JOIN_ROOM',
        roomCode: roomB,
        name: waitName,
        playerToken: waitToken,
        autoSit: true,
      });
      await joinBP;

      // 5. Active player in Room A finally CALLs -> server pushes PARKED_TURN_ALERT to waiter inside Room B!
      const alertP = waitClient.waitFor(
        (m) => m.type === 'PARKED_TURN_ALERT' && m.room.roomCode === roomA && m.room.isMyTurn === true,
        'parked turn alert pushed in Room B'
      );
      actorClient.send({ type: 'BET_ACTION', action: 'CALL' });
      const alertMsg = await alertP;
      expect(alertMsg.room.seatIndex).toBe(waitSeatIdx);
      expect(alertMsg.room.toCall).toBe(0);

      // 6. Waiter returns to Room A -> auto-leaves Room B, keeps original seat & hole cards, parked cleared, and CHECKs!
      const peerSeesLeaveBP = cPeerB.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomB && m.view.seats.filter(Boolean).length === 1,
        'Room B vacated on return to Room A'
      );
      const returnedAP = waitClient.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.roomCode === roomA &&
          m.view.seats[waitSeatIdx]?.isSelf === true &&
          m.view.seats[waitSeatIdx]?.parked === false,
        'returned to Room A original seat'
      );
      const clearedParkedP = waitClient.waitFor(
        (m) => m.type === 'PARKED_ROOMS_UPDATE' && m.rooms.length === 0,
        'parked list cleared after return'
      );
      waitClient.send({
        type: 'JOIN_ROOM',
        roomCode: roomA,
        name: waitName,
        playerToken: waitToken,
        autoSit: true,
      });
      const [, returnedState] = await Promise.all([peerSeesLeaveBP, returnedAP, clearedParkedP]);
      expect(returnedState.view.seats[waitSeatIdx].holeCards.map((c: any) => c.id)).toEqual(holeBefore);

      // Play CHECK cleanly -> advances Room A to FLOP!
      const flopP = actorClient.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomA && m.view.street === 'FLOP',
        'Room A advanced to FLOP'
      );
      waitClient.send({ type: 'BET_ACTION', action: 'CHECK' });
      await flopP;

      // 7. Test LEAVE_PARKED_ROOM abandons seat cleanly
      const actorTurnOnFlop = (await actorClient.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === roomA,
        'flop state'
      )).view.currentTurnSeatIndex;
      const parker2 = actorTurnOnFlop === 0 ? cParker : cThinker;
      const ack2P = parker2.waitFor((m) => m.type === 'PARKED_ROOM' && m.roomCode === roomA, 'park again');
      parker2.send({ type: 'PARK_ROOM' });
      await ack2P;
      const emptyParkedP = parker2.waitFor((m) => m.type === 'PARKED_ROOMS_UPDATE' && m.rooms.length === 0, 'abandoned parked room');
      parker2.send({ type: 'LEAVE_PARKED_ROOM', roomCode: roomA });
      await emptyParkedP;
    } finally {
      await cThinker.close();
      await cParker.close();
      await cPeerB.close();
    }
  });

  it('auto-rotates persistent room AI bots periodically and supports admin shuffle_bots', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'holdem-botrot-'));
    const adminFile = path.join(tmpDir, 'admin-config.json');
    const roomsFile = path.join(tmpDir, 'persistent-rooms.json');

    srv = createPokerServer({
      port: 0,
      host: '127.0.0.1',
      statsFilePath: null,
      seedDefaultRoom: true,
      adminPassword: 'pw1234',
      adminConfigFilePath: adminFile,
      persistentRoomsFilePath: roomsFile,
      botRotateIntervalMs: 120,
    });
    const addr = await srv.listen();
    const port = typeof addr === 'object' && addr ? addr.port : 3001;

    const c1 = await openClient(port);

    try {
      const id1P = c1.waitFor((m) => m.type === 'IDENTITY', 'c1 ID');
      c1.send({ type: 'JOIN_ROOM', roomCode: 'MAIN', name: 'Observer', playerToken: 'TX-ROT001' });
      await id1P;

      c1.send({ type: 'ADD_BOT' });
      const firstBotState = await c1.waitFor(
        (m) => m.type === 'ROOM_STATE' && m.view.roomCode === 'MAIN' && m.view.seats.some((s: any) => s?.isBot),
        'first bot seated'
      );
      const initialBotName = firstBotState.view.seats.find((s: any) => s?.isBot).name;

      // Timer should automatically rotate the bot name while waiting
      const rotatedState = await c1.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.roomCode === 'MAIN' &&
          m.view.seats.some((s: any) => s?.isBot && s.name !== initialBotName),
        'bot auto rotated by timer',
        2500
      );
      const rotatedBotName = rotatedState.view.seats.find((s: any) => s?.isBot).name;
      expect(rotatedBotName).not.toBe(initialBotName);

      // Admin shuffle_bots immediately switches the bot to a new persona
      const login = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: 'pw1234' }),
        })
      ).json();
      const headers = { 'Content-Type': 'application/json', 'X-Admin-Token': login.token };

      const shuffledStateP = c1.waitFor(
        (m) =>
          m.type === 'ROOM_STATE' &&
          m.view.roomCode === 'MAIN' &&
          m.view.seats.some((s: any) => s?.isBot && s.name !== rotatedBotName),
        'bot shuffled by admin',
        2000
      );
      const patchRes = await (
        await fetch(`http://127.0.0.1:${port}/api/admin/rooms/MAIN`, {
          method: 'PATCH',
          headers,
          body: JSON.stringify({ action: 'shuffle_bots' }),
        })
      ).json();
      expect(patchRes.ok).toBe(true);
      await shuffledStateP;
    } finally {
      await c1.close();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

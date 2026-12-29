import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AiCatchLevel, Card, ClientRoomView, ObjectionResultEvent } from './engine/types.js';
import { BODY_PART_SEQUENCE } from './engine/bodyParts.js';
import { formatRank } from './engine/pokerEval.js';
import { PokerTableScene } from './scene/PokerTableScene.js';
import {
  GameWsClient,
  getOrCreatePlayerToken,
  loadSavedName,
  saveName,
  setPlayerToken,
  type GameTransport,
  type PublicRoomSummary,
  type ServerMessage,
} from './net/wsClient.js';
import { LocalGameClient } from './net/localEngineAdapter.js';
import { LobbyScreen } from './ui/LobbyScreen.js';
import { PlayerStatusStrip } from './ui/PlayerStatusStrip.js';
import { ActionBar } from './ui/ActionBar.js';
import { CheatSwapQteModal } from './ui/CheatSwapQteModal.js';
import { CheatBribeQteModal } from './ui/CheatBribeQteModal.js';
import { ObjectionModal } from './ui/ObjectionModal.js';
import { PenaltyBanner } from './ui/PenaltyBanner.js';
import { ScoreboardModal } from './ui/ScoreboardModal.js';
import { RedeemModal } from './ui/RedeemModal.js';
import { RulesModal } from './ui/RulesModal.js';
import { TwitchDemoModal } from './ui/TwitchDemoModal.js';
import { AdminPanelModal } from './ui/AdminPanelModal.js';
import { HistoryModal, type HistoryTab } from './ui/HistoryModal.js';
import { DevilIntroOverlay, type IntroPhase } from './ui/DevilIntroOverlay.js';
import { DevilExitOverlay, type DevilExitData } from './ui/DevilExitOverlay.js';
import { Card2D } from './ui/Card2D.js';

type PendingRoomEntry =
  | {
      mode: 'local';
      name: string;
      startingChips: number;
      durationMinutes: number;
      autoDeal: boolean;
      turnTimeoutSeconds: number;
      roomName: string;
      aiCatchLevel: AiCatchLevel;
      maxCarryoverRatio: number;
    }
  | {
      mode: 'create';
      name: string;
      startingChips: number;
      durationMinutes: number;
      autoDeal: boolean;
      turnTimeoutSeconds: number;
      roomName: string;
      aiCatchLevel: AiCatchLevel;
      maxCarryoverRatio: number;
    }
  | { mode: 'join'; roomCode: string; name: string };

const SPOKEN_SUIT: Record<Card['suit'], string> = {
  S: '黑桃',
  H: '红桃',
  D: '方块',
  C: '梅花',
};

function formatCardSubtitle(card: Card): string {
  return `${SPOKEN_SUIT[card.suit]} ${formatRank(card.rank)}`;
}

export function App() {
  const wsClientRef = useRef<GameWsClient | null>(null);
  const localClientRef = useRef<LocalGameClient | null>(null);
  const activeClientRef = useRef<GameTransport | null>(null);
  const sceneContainerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<PokerTableScene | null>(null);

  const [isLocal, setIsLocal] = useState(false);
  const [connected, setConnected] = useState(false);
  const [rooms, setRooms] = useState<PublicRoomSummary[]>([]);
  const [view, setView] = useState<ClientRoomView | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);

  const [yawDeg, setYawDeg] = useState(0);
  const [webglFallback, setWebglFallback] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showTwitchDemo, setShowTwitchDemo] = useState(false);
  const [showAdminPanel, setShowAdminPanel] = useState(false);
  const [showScoreboard, setShowScoreboard] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyInitialTab, setHistoryInitialTab] = useState<HistoryTab>('profile');
  const [playerId, setPlayerId] = useState(() => getOrCreatePlayerToken());
  const [carryoverChips, setCarryoverChips] = useState(0);
  const [savedName, setSavedName] = useState(() => loadSavedName());
  const [showRedeemModal, setShowRedeemModal] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [showBribeModal, setShowBribeModal] = useState(false);
  const [showObjectionModal, setShowObjectionModal] = useState(false);
  const [penaltyEvent, setPenaltyEvent] = useState<ObjectionResultEvent | null>(null);
  const [pendingEntry, setPendingEntry] = useState<PendingRoomEntry | null>(null);
  const [introPhase, setIntroPhase] = useState<IntroPhase | null>(null);
  const [autoSeatPending, setAutoSeatPending] = useState(false);
  const [devilExitData, setDevilExitData] = useState<DevilExitData | null>(null);

  const introTimersRef = useRef<number[]>([]);
  const pendingWalkInRef = useRef(false);
  const hasViewRef = useRef(false);
  const hasSelfSeatRef = useRef(false);
  const prevHostRef = useRef<{ roomCode: string; hostPlayerId: string } | null>(null);
  const wasDisconnectedInRoomRef = useRef(false);
  const isLocalRef = useRef(false);
  const introActiveRef = useRef(false);

  const clearIntroTimers = useCallback(() => {
    introTimersRef.current.forEach((id) => window.clearTimeout(id));
    introTimersRef.current = [];
  }, []);

  const initialRoomFromUrl = useMemo(() => {
    try {
      return (new URLSearchParams(window.location.search).get('room') || '').toUpperCase();
    } catch {
      return '';
    }
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 2600);
  }, []);

  const handleServerMsg = useCallback(
    (msg: ServerMessage) => {
      if (msg.type === 'ROOM_LIST') {
        setRooms(msg.rooms);
      } else if (msg.type === 'ROOM_STATE') {
        const wasEmpty = !hasViewRef.current;
        setLobbyError(null);
        setView(msg.view);
        if (wasEmpty && !isLocalRef.current && !introActiveRef.current && msg.view.roomCode !== 'LOCAL') {
          showToast(`已自动连回房间 ${msg.view.roomCode}`);
        }
      } else if (msg.type === 'TWITCH') {
        sceneRef.current?.triggerTwitch(
          msg.twitch.seatIndex,
          msg.twitch.durationMs,
          msg.twitch.amplitude,
          msg.twitch.frequency
        );
      } else if (msg.type === 'DEALER_NOD') {
        sceneRef.current?.triggerDealerNod();
      } else if (msg.type === 'PART_LOSS') {
        sceneRef.current?.triggerPopOff(msg.partLoss.seatIndex, msg.partLoss.part);
      } else if (msg.type === 'OBJECTION_EVENT') {
        if (msg.event.beheaded) {
          sceneRef.current?.triggerPopOff(msg.event.accuserSeat, 'head');
        } else if (msg.event.lostPart) {
          const victimSeat = msg.event.caught ? msg.event.targetSeat : msg.event.accuserSeat;
          sceneRef.current?.triggerPopOff(victimSeat, msg.event.lostPart);
        }
        setPenaltyEvent(msg.event);
      } else if (msg.type === 'LEFT_ROOM') {
        clearIntroTimers();
        setIntroPhase(null);
        setPendingEntry(null);
        setAutoSeatPending(false);
        pendingWalkInRef.current = false;
        setView(null);
        setIsLocal(false);
        setShowScoreboard(false);
        setShowRedeemModal(false);
        activeClientRef.current = wsClientRef.current;
        wsClientRef.current?.send({ type: 'LIST_ROOMS' });
      } else if (msg.type === 'ERROR') {
        if (!hasViewRef.current) {
          clearIntroTimers();
          setIntroPhase(null);
          setPendingEntry(null);
          setAutoSeatPending(false);
          pendingWalkInRef.current = false;
        }
        setLobbyError(msg.error);
        showToast(msg.error);
      }
    },
    [clearIntroTimers, showToast]
  );

  useEffect(() => {
    const localClient = new LocalGameClient();
    const wsClient = new GameWsClient();
    localClientRef.current = localClient;
    wsClientRef.current = wsClient;
    activeClientRef.current = wsClient;

    const unsubStatus = wsClient.onStatus((ok) => setConnected(ok));
    const unsubWsMsg = wsClient.onMessage(handleServerMsg);
    const unsubLocalMsg = localClient.onMessage(handleServerMsg);

    wsClient.connect();

    return () => {
      clearIntroTimers();
      unsubStatus();
      unsubWsMsg();
      unsubLocalMsg();
      localClient.disconnect();
      wsClient.disconnect();
    };
  }, [clearIntroTimers, handleServerMsg]);

  useEffect(() => {
    isLocalRef.current = isLocal;
  }, [isLocal]);

  useEffect(() => {
    introActiveRef.current = introPhase !== null;
  }, [introPhase]);

  useEffect(() => {
    if (view && !isLocal) {
      if (!connected) {
        wasDisconnectedInRoomRef.current = true;
      } else if (wasDisconnectedInRoomRef.current) {
        wasDisconnectedInRoomRef.current = false;
        showToast('网络已恢复，已自动连回房间！');
      }
    } else {
      wasDisconnectedInRoomRef.current = false;
    }
  }, [connected, isLocal, view, showToast]);

  useEffect(() => {
    hasViewRef.current = Boolean(view);
    hasSelfSeatRef.current = Boolean(view?.seats.some((s) => s?.isSelf));
    if (!view) {
      prevHostRef.current = null;
      return;
    }
    const prev = prevHostRef.current;
    if (
      prev &&
      prev.roomCode === view.roomCode &&
      prev.hostPlayerId &&
      view.hostPlayerId &&
      prev.hostPlayerId !== view.hostPlayerId
    ) {
      if (view.isHost) {
        showToast('原房主已离场，你已自动成为新房主！');
      } else {
        const nextName =
          view.members.find((m) => m.playerId === view.hostPlayerId)?.name ||
          view.seats.find((s) => s?.playerId === view.hostPlayerId)?.name ||
          '新玩家';
        showToast(`原房主已离场，${nextName} 已自动接任房主`);
      }
    }
    prevHostRef.current = { roomCode: view.roomCode, hostPlayerId: view.hostPlayerId };
  }, [view, showToast]);

  useEffect(() => {
    if (!autoSeatPending || !view) return;
    const alreadySeated = view.seats.some((s) => s?.isSelf);
    if (!alreadySeated) {
      const emptySeats = view.seats
        .map((s, idx) => (s ? -1 : idx))
        .filter((idx) => idx >= 0);
      if (emptySeats.length > 0) {
        const targetIdx = emptySeats[Math.floor(Math.random() * emptySeats.length)];
        activeClientRef.current?.send({ type: 'SIT_DOWN', seatIndex: targetIdx });
      }
    }
    setAutoSeatPending(false);
  }, [autoSeatPending, view]);

  useEffect(() => {
    if (view || !connected) return;
    let cancelled = false;
    fetch(`/api/stats/${encodeURIComponent(playerId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; stats?: { carryoverChips?: number } | null } | null) => {
        if (cancelled) return;
        const val = data?.ok && data.stats ? Number(data.stats.carryoverChips || 0) : 0;
        setCarryoverChips(Number.isFinite(val) && val > 0 ? Math.floor(val) : 0);
      })
      .catch(() => {
        if (!cancelled) setCarryoverChips(0);
      });
    return () => {
      cancelled = true;
    };
  }, [view, connected, playerId]);

  useEffect(() => {
    if (!view) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        setShowScoreboard((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view]);

  useEffect(() => {
    if (!view || !sceneContainerRef.current) {
      if (sceneRef.current) {
        sceneRef.current.dispose();
        sceneRef.current = null;
      }
      return;
    }

    if (!sceneRef.current && !webglFallback) {
      try {
        sceneRef.current = new PokerTableScene(sceneContainerRef.current, {
          onSeatClick: (seatIndex) => {
            if (!hasSelfSeatRef.current) {
              activeClientRef.current?.send({ type: 'SIT_DOWN', seatIndex });
            }
          },
          onYawChange: (deg) => setYawDeg(deg),
        });
      } catch (err) {
        console.error('[WebGL Fallback]', err);
        setWebglFallback(true);
        showToast('当前设备不支持 3D WebGL，已自动切换为 2D 牌桌模式');
        return;
      }
    }
    if (sceneRef.current) {
      sceneRef.current.syncState(view);
      if (pendingWalkInRef.current) {
        sceneRef.current.playSeatWalkIn(1.4);
        pendingWalkInRef.current = false;
      }
    }
  }, [view, webglFallback, showToast]);

  useEffect(() => {
    if (view?.selfPrivate?.activeSwapSession) setShowSwapModal(true);
    if (view?.selfPrivate?.activeBribeSession || view?.selfPrivate?.bribeSpecifyPending) {
      setShowBribeModal(true);
    }
  }, [
    view?.selfPrivate?.activeSwapSession,
    view?.selfPrivate?.activeBribeSession,
    view?.selfPrivate?.bribeSpecifyPending,
  ]);

  useEffect(() => {
    if (view && (view.street === 'WAITING' || view.street === 'SHOWDOWN' || view.street === 'GAME_OVER')) {
      setShowSwapModal(false);
      setShowBribeModal(false);
    }
  }, [view?.street]);

  const handleCopyId = useCallback(
    (id: string) => {
      navigator.clipboard?.writeText(id).then(
        () => showToast(`已复制专属 ID：${id}`),
        () => showToast(`专属 ID：${id}`)
      );
    },
    [showToast]
  );

  const handleChangePlayerId = useCallback(
    async (rawId: string, prevIdForMergeHint?: string) => {
      const next = setPlayerToken(rawId);
      if (!next) {
        showToast('ID 格式无效（需 4–24 位字母、数字或短横线）');
        return;
      }
      setPlayerId(next);
      try {
        const res = await fetch(`/api/stats/${encodeURIComponent(next)}`);
        if (res.ok) {
          const data = (await res.json()) as {
            ok: boolean;
            stats: { name?: string; handsPlayed?: number } | null;
          };
          if (data.ok && data.stats) {
            if (data.stats.name) {
              saveName(data.stats.name);
              setSavedName(data.stats.name);
            }
            const mergeHint =
              prevIdForMergeHint && prevIdForMergeHint !== next
                ? `（如需合并旧 ID ${prevIdForMergeHint}，请在「多端同步 / 合并」中操作）`
                : '';
            showToast(
              `跨端登录成功！欢迎回来，${data.stats.name || next}（已同步 ${data.stats.handsPlayed ?? 0} 手战绩）${mergeHint}`
            );
            return;
          }
        }
      } catch {
        // Offline or unreachable stats API; still switch token locally
      }
      showToast(`已切换专属 ID 为 ${next}`);
    },
    [showToast]
  );

  const handleCopySyncLink = useCallback(() => {
    const url = `${window.location.origin}${window.location.pathname}?syncId=${encodeURIComponent(playerId)}`;
    navigator.clipboard?.writeText(url).then(
      () => showToast('已复制一键跨端同步链接（请勿发到公开群）'),
      () => showToast(`同步链接：${url}`)
    );
  }, [playerId, showToast]);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const syncId = (url.searchParams.get('syncId') || '').trim().toUpperCase();
      if (!syncId) return;
      const prevId = getOrCreatePlayerToken();
      url.searchParams.delete('syncId');
      window.history.replaceState({}, '', url.toString());
      if (syncId !== prevId) {
        void handleChangePlayerId(syncId, prevId);
      } else {
        showToast(`当前已登录专属 ID：${syncId}`);
      }
    } catch {
      // ignore invalid URL
    }
  }, [handleChangePlayerId, showToast]);

  const executeRoomEntry = useCallback((entry: PendingRoomEntry) => {
    if (entry.mode === 'local') {
      setIsLocal(true);
      setAutoSeatPending(false);
      activeClientRef.current = localClientRef.current;
      localClientRef.current?.send({
        type: 'CREATE_ROOM',
        name: entry.name,
        playerToken: getOrCreatePlayerToken(),
        config: {
          startingChips: entry.startingChips,
          durationMinutes: entry.durationMinutes,
          autoDeal: entry.autoDeal,
          turnTimeoutSeconds: entry.turnTimeoutSeconds,
          roomName: entry.roomName,
          aiCatchLevel: entry.aiCatchLevel,
          maxCarryoverRatio: entry.maxCarryoverRatio,
        },
      });
    } else if (entry.mode === 'create') {
      setIsLocal(false);
      setAutoSeatPending(true);
      activeClientRef.current = wsClientRef.current;
      wsClientRef.current?.send({
        type: 'CREATE_ROOM',
        name: entry.name,
        playerToken: getOrCreatePlayerToken(),
        config: {
          startingChips: entry.startingChips,
          durationMinutes: entry.durationMinutes,
          autoDeal: entry.autoDeal,
          turnTimeoutSeconds: entry.turnTimeoutSeconds,
          roomName: entry.roomName,
          aiCatchLevel: entry.aiCatchLevel,
          maxCarryoverRatio: entry.maxCarryoverRatio,
        },
      });
    } else {
      setIsLocal(false);
      setAutoSeatPending(true);
      activeClientRef.current = wsClientRef.current;
      wsClientRef.current?.send({
        type: 'JOIN_ROOM',
        roomCode: entry.roomCode,
        name: entry.name,
        playerToken: getOrCreatePlayerToken(),
      });
    }
  }, []);

  const handleStartLocal = (
    name: string,
    startingChips: number,
    durationMinutes: number,
    autoDeal: boolean,
    turnTimeoutSeconds: number,
    roomName: string,
    aiCatchLevel: AiCatchLevel,
    maxCarryoverRatio: number
  ) => {
    saveName(name);
    setSavedName(name);
    setLobbyError(null);
    clearIntroTimers();
    setPendingEntry({
      mode: 'local',
      name,
      startingChips,
      durationMinutes,
      autoDeal,
      turnTimeoutSeconds,
      roomName,
      aiCatchLevel,
      maxCarryoverRatio,
    });
    setIntroPhase('devil_ask');
  };

  const handleCreateRoom = (
    name: string,
    startingChips: number,
    durationMinutes: number,
    autoDeal: boolean,
    turnTimeoutSeconds: number,
    roomName: string,
    aiCatchLevel: AiCatchLevel,
    maxCarryoverRatio: number
  ) => {
    saveName(name);
    setSavedName(name);
    setLobbyError(null);
    clearIntroTimers();
    setPendingEntry({
      mode: 'create',
      name,
      startingChips,
      durationMinutes,
      autoDeal,
      turnTimeoutSeconds,
      roomName,
      aiCatchLevel,
      maxCarryoverRatio,
    });
    setIntroPhase('devil_ask');
  };

  const handleJoinRoom = (roomCode: string, name: string) => {
    saveName(name);
    setSavedName(name);
    setLobbyError(null);
    clearIntroTimers();
    setPendingEntry({ mode: 'join', roomCode, name });
    setIntroPhase('devil_ask');
  };

  const handleIntroConfirm = () => {
    if (!pendingEntry) return;
    clearIntroTimers();
    executeRoomEntry(pendingEntry);
    setIntroPhase('branding');
    const t1 = window.setTimeout(() => {
      setIntroPhase('entering');
      pendingWalkInRef.current = true;
      if (sceneRef.current) {
        sceneRef.current.playSeatWalkIn(1.4);
        pendingWalkInRef.current = false;
      }
    }, 2200);
    const t2 = window.setTimeout(() => {
      setIntroPhase(null);
      setPendingEntry(null);
      showToast('席位烙印已成，欢迎入座');
    }, 3650);
    introTimersRef.current = [t1, t2];
  };

  const handleIntroDecline = () => {
    clearIntroTimers();
    setIntroPhase(null);
    setPendingEntry(null);
    setAutoSeatPending(false);
    pendingWalkInRef.current = false;
  };

  const handleIntroSkip = () => {
    clearIntroTimers();
    if (introPhase === 'devil_ask' && pendingEntry) {
      executeRoomEntry(pendingEntry);
    }
    pendingWalkInRef.current = false;
    sceneRef.current?.skipSeatWalkIn();
    setIntroPhase(null);
    setPendingEntry(null);
  };

  const handleCopyRoomInvite = useCallback(
    (roomCode: string, roomName?: string) => {
      const url = `${window.location.origin}${window.location.pathname}?room=${roomCode}`;
      const label = roomName ? `「${roomName}」` : `房间 ${roomCode}`;
      navigator.clipboard?.writeText(url).then(
        () => showToast(`已复制${label}邀请链接`),
        () => showToast(`邀请链接：${url}`)
      );
    },
    [showToast]
  );

  const handleCopyInvite = () => {
    if (!view || isLocal) return;
    handleCopyRoomInvite(view.roomCode, view.roomName);
  };

  const selfSeat = view?.seats.find((s) => s?.isSelf) ?? null;
  const isBlindMode = Boolean(selfSeat && !selfSeat.dead && selfSeat.visionState === 'blind' && view?.street !== 'GAME_OVER');

  const handleRequestLeaveRoom = () => {
    const leavingSeat = selfSeat;
    const actuallyPlayed = Boolean(
      leavingSeat &&
        (leavingSeat.handsParticipated > 0 ||
          leavingSeat.netProfit < 0 ||
          leavingSeat.exchangedChips > 0 ||
          leavingSeat.dead)
    );
    if (leavingSeat && leavingSeat.netProfit <= 0 && actuallyPlayed) {
      setDevilExitData({
        playerName: leavingSeat.name,
        seatNumber: leavingSeat.seatIndex + 1,
        netProfit: leavingSeat.netProfit,
        chips: leavingSeat.chips,
        dead: leavingSeat.dead,
        beheaded: leavingSeat.beheaded,
      });
    } else if (leavingSeat && leavingSeat.netProfit > 0) {
      showToast(`带着 +${leavingSeat.netProfit} 盈利活着走出赌局！`);
    }
    activeClientRef.current?.clearPendingRoom();
    activeClientRef.current?.send({ type: 'LEAVE_ROOM' });
  };

  return (
    <div className="app-root">
      {!view ? (
        <LobbyScreen
          connected={connected}
          playerId={playerId}
          carryoverChips={carryoverChips}
          initialName={savedName}
          initialRoomCode={initialRoomFromUrl}
          rooms={rooms}
          error={lobbyError}
          onChangePlayerId={handleChangePlayerId}
          onCopyId={handleCopyId}
          onOpenHistory={() => {
            setHistoryInitialTab('profile');
            setShowHistory(true);
          }}
          onOpenSync={() => {
            setHistoryInitialTab('sync');
            setShowHistory(true);
          }}
          onOpenTwitchDemo={() => setShowTwitchDemo(true)}
          onOpenAdmin={() => setShowAdminPanel(true)}
          onStartLocal={handleStartLocal}
          onCreateRoom={handleCreateRoom}
          onJoinRoom={handleJoinRoom}
          onCopyRoomInvite={handleCopyRoomInvite}
          onRefreshRooms={() => wsClientRef.current?.send({ type: 'LIST_ROOMS' })}
          onOpenRules={() => setShowRules(true)}
        />
      ) : (
        <div className="game-viewport">
          <div className="scene-container" ref={sceneContainerRef}>
            {webglFallback && (
              <div className="fallback-table-2d">
                <div className="fallback-center">
                  <div className="fallback-pot">
                    底池 <strong className="gold-text">{view.pot}</strong>
                  </div>
                  {view.street !== 'WAITING' && selfSeat?.visionState !== 'blind' && (
                    <div className="fallback-community-row">
                      {[0, 1, 2, 3, 4].map((idx) => {
                        const c = view.communityCards[idx];
                        return c ? (
                          <Card2D key={c.id} card={c} size="md" />
                        ) : (
                          <div key={idx} className="card-slot-empty" />
                        );
                      })}
                    </div>
                  )}
                </div>
                <div className="fallback-seat-grid">
                  {view.seats.map((s, idx) => {
                    if (!s) {
                      return (
                        <button
                          key={idx}
                          type="button"
                          className="fallback-seat-card is-empty"
                          disabled={Boolean(selfSeat)}
                          onClick={() => activeClientRef.current?.send({ type: 'SIT_DOWN', seatIndex: idx })}
                        >
                          <div className="fallback-seat-head">#{idx + 1} 空位</div>
                          <div className="fallback-seat-sub">{selfSeat ? '等待入座' : '点击坐下'}</div>
                        </button>
                      );
                    }
                    const missing = BODY_PART_SEQUENCE.filter((k) => !s.bodyParts[k]).length;
                    return (
                      <div
                        key={idx}
                        className={`fallback-seat-card ${s.isSelf ? 'is-self' : ''} ${s.isTurn ? 'is-turn' : ''} ${s.dead ? 'is-dead' : ''} ${s.folded ? 'is-folded' : ''}`}
                      >
                        <div className="fallback-seat-head">
                          <span>#{idx + 1} {s.name}</span>
                          {s.isDealer && <span className="fallback-badge">庄</span>}
                        </div>
                        <div className="fallback-seat-sub">
                          筹码 <strong className="gold-text">{s.chips}</strong>
                          {s.streetBet > 0 && ` · 注 ${s.streetBet}`}
                        </div>
                        <div className="fallback-seat-meta">
                          {s.lastActionLabel || (s.dead ? '阵亡' : s.ready ? '已准备' : '等待')}
                          {missing > 0 && ` · 缺 ${missing}`}
                          {!s.isBot && !s.connected && ' · 离线'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {selfSeat?.visionState === 'left_only' && !selfSeat.dead && view.street !== 'GAME_OVER' && (
            <>
              <div className="vision-overlay vision-left-only" aria-hidden="true" />
              <div className="right-eye-hint">
                右眼已失（右侧视野变黑，不影响看牌）
              </div>
            </>
          )}

          {selfSeat?.visionState === 'right_only' && !selfSeat.dead && view.street !== 'GAME_OVER' && (
            <div className="vision-overlay vision-right-only" aria-hidden="true" />
          )}

          {isBlindMode && selfSeat && (
            <>
              <div className="vision-overlay vision-blind" aria-hidden="true" />
              <div className="blind-subtitles">
                <div className="blind-sub-title">【双目失明 · 字幕模式】</div>
                <div className="blind-sub-line">
                  <strong>你的底牌：</strong>
                  {selfSeat.folded
                    ? '已弃牌'
                    : selfSeat.holeCards && selfSeat.holeCards.length > 0
                    ? selfSeat.holeCards.map(formatCardSubtitle).join('、')
                    : '尚未发牌'}
                </div>
                <div className="blind-sub-line">
                  <strong>公共牌：</strong>
                  {view.communityCards.length > 0
                    ? view.communityCards.map(formatCardSubtitle).join('、')
                    : '尚未发出'}
                </div>
                <div className="blind-sub-line">
                  <strong>牌局：</strong>
                  底池 {view.pot} · 当前最高注 {view.currentBet} ·{' '}
                  {view.currentTurnSeatIndex !== null
                    ? view.currentTurnSeatIndex === selfSeat.seatIndex
                      ? '轮到你行动'
                      : `轮到 #${view.currentTurnSeatIndex + 1} 号行动`
                    : view.street === 'SHOWDOWN'
                    ? '本手已摊牌'
                    : '等待开始'}
                </div>
                {view.selfPrivate?.peekInfo && (
                  <div className="blind-sub-peek">
                    <strong>荷官暗语：</strong>
                    {view.selfPrivate.peekInfo.description}
                  </div>
                )}
                <div className="blind-sub-logs">
                  {view.logs.slice(-3).map((l) => (
                    <div key={l.id}>• {l.text}</div>
                  ))}
                </div>
              </div>
            </>
          )}

          {selfSeat?.dead && view.street !== 'GAME_OVER' && (
            <div className="dead-spectator-banner">你已输光阵亡 · 观战中</div>
          )}

          {selfSeat?.holdPose === 'mouth' &&
            !isBlindMode &&
            !selfSeat.dead &&
            view.street !== 'WAITING' &&
            view.street !== 'GAME_OVER' && (
              <div className="mouth-pose-badge">
                牙齿叼牌视角：看不见荷官
              </div>
            )}

          {(selfSeat?.holdPose === 'right_foot' || selfSeat?.holdPose === 'left_foot') &&
            !isBlindMode &&
            !selfSeat.dead &&
            view.street !== 'WAITING' &&
            view.street !== 'GAME_OVER' && (
              <div className="foot-pose-badge">
                翘凳仰视视角：{selfSeat.holdPose === 'right_foot' ? '右脚' : '左脚'}拿牌
              </div>
            )}

          <PlayerStatusStrip
            view={view}
            isLocal={isLocal}
            yawDeg={yawDeg}
            onCopyInvite={handleCopyInvite}
            onResetYaw={() => sceneRef.current?.resetCameraYaw()}
            onOpenScoreboard={() => setShowScoreboard(true)}
            onOpenHistory={() => {
              setHistoryInitialTab('profile');
              setShowHistory(true);
            }}
            onOpenRules={() => setShowRules(true)}
            onLeaveRoom={handleRequestLeaveRoom}
          />

          {!isLocal && !connected && (
            <div className="reconnect-banner" role="alert">
              <span>网络已断开，正在自动重连回原座位…</span>
              <button
                type="button"
                className="btn btn-gold btn-xs"
                onClick={() => wsClientRef.current?.reconnectNow()}
              >
                立即重连
              </button>
            </div>
          )}

          {selfSeat && !isBlindMode && !webglFallback && view.street !== 'GAME_OVER' && (
            <div className="camera-hint hide-sm">
              左右拖动鼠标或按 A / D 观察 · Tab 计分榜
            </div>
          )}

          {!isBlindMode && view.street !== 'GAME_OVER' && (
            <div className="activity-log hide-sm">
              {view.logs.slice(-5).map((entry) => (
                <div key={entry.id} className="log-line">{entry.text}</div>
              ))}
            </div>
          )}

          <ActionBar
            view={view}
            webglFallback={webglFallback}
            onLookLeft={() => sceneRef.current?.nudgeCameraYaw(0.45)}
            onLookReset={() => sceneRef.current?.resetCameraYaw()}
            onLookRight={() => sceneRef.current?.nudgeCameraYaw(-0.45)}
            onToggleReady={() => activeClientRef.current?.send({ type: 'TOGGLE_READY' })}
            onStartGame={(force) => activeClientRef.current?.send({ type: 'START_GAME', force: Boolean(force) })}
            onAddBot={() => activeClientRef.current?.send({ type: 'ADD_BOT' })}
            onRemoveLastBot={() => {
              const lastBot = [...view.seats].reverse().find((s) => s?.isBot);
              if (lastBot) activeClientRef.current?.send({ type: 'REMOVE_BOT', seatIndex: lastBot.seatIndex });
            }}
            onUpdateConfig={(partial) => activeClientRef.current?.send({ type: 'UPDATE_CONFIG', config: partial })}
            onRebuy={() => activeClientRef.current?.send({ type: 'REBUY' })}
            onExchangeBodyPart={() => activeClientRef.current?.send({ type: 'EXCHANGE_BODY_PART' })}
            onOpenRedeem={() => setShowRedeemModal(true)}
            onBetAction={(action, raiseTo) =>
              activeClientRef.current?.send({ type: 'BET_ACTION', action, raiseTo })
            }
            onOpenSwapQte={() => setShowSwapModal(true)}
            onOpenBribeQte={() => setShowBribeModal(true)}
            onOpenObjection={() => setShowObjectionModal(true)}
          />

          {view.street === 'GAME_OVER' && (
            <div className="gameover-overlay">
              <div className="gameover-card">
                <div className="gameover-tag">
                  {selfSeat?.beheaded ? 'BEHEADED' : selfSeat?.dead ? 'YOU DIED' : 'GAME OVER'}
                </div>
                <h1>
                  {selfSeat?.beheaded
                    ? '已被砍头 · 游戏结束'
                    : selfSeat?.dead
                    ? '你死了 · 游戏结束'
                    : '对局结束'}
                </h1>
                <p className="gameover-reason">{view.gameOverReason || '对局已结束'}</p>
                {view.lastShowdown && Object.keys(view.lastShowdown.revealedHands).length > 0 && (
                  <div className="showdown-hands" style={{ marginBottom: 14 }}>
                    {Object.entries(view.lastShowdown.revealedHands).map(([seatIdx, data]) => {
                      const numericIdx = Number(seatIdx);
                      const seat = view.seats[numericIdx];
                      if (!seat) return null;
                      const winner = view.lastShowdown!.winners.find((w) => w.seatIndex === numericIdx);
                      return (
                        <div
                          key={seatIdx}
                          className={`showdown-hand-chip ${winner ? 'is-winner' : ''}`}
                        >
                          <span className="showdown-player-name">
                            #{numericIdx + 1} {seat.name}
                            {winner && <span className="showdown-win-pill">赢 +{winner.amount}</span>}
                          </span>
                          <div className="mini-card-pair">
                            {data.holeCards.map((c) => <Card2D key={c.id} card={c} size="sm" />)}
                          </div>
                          <small className="showdown-hand-label">{data.handLabel}</small>
                        </div>
                      );
                    })}
                  </div>
                )}
                {selfSeat && (
                  <div className="gameover-chips">
                    最终筹码：<strong className="gold-text">{selfSeat.chips}</strong>
                    {' · '}
                    <span
                      className={
                        selfSeat.netProfit > 0
                          ? 'profit-up'
                          : selfSeat.netProfit < 0
                          ? 'profit-down'
                          : 'profit-even'
                      }
                    >
                      {selfSeat.netProfit > 0
                        ? `+${selfSeat.netProfit} 水上`
                        : selfSeat.netProfit < 0
                        ? `${selfSeat.netProfit} 水下`
                        : '0 平水'}
                    </span>
                  </div>
                )}
                <div className="gameover-actions">
                  <button
                    className="btn btn-secondary btn-lg"
                    onClick={() => setShowScoreboard(true)}
                  >
                    查看计分榜
                  </button>
                  {view.isHost && (
                    <button
                      className="btn btn-gold btn-lg"
                      onClick={() => activeClientRef.current?.send({ type: 'RESET_GAME' })}
                    >
                      重新开始
                    </button>
                  )}
                  <button
                    className="btn btn-ghost btn-lg"
                    onClick={handleRequestLeaveRoom}
                  >
                    返回首页
                  </button>
                </div>
              </div>
            </div>
          )}

          {showSwapModal && selfSeat?.holeCards && view.selfPrivate && view.street !== 'GAME_OVER' && (
            <CheatSwapQteModal
              holeCards={selfSeat.holeCards}
              session={view.selfPrivate.activeSwapSession}
              difficulty={view.selfPrivate.qteDifficulty}
              onStartSwap={(slotIndex) =>
                activeClientRef.current?.send({ type: 'CHEAT_SWAP_START', slotIndex })
              }
              onResolveSwap={(sessionId, hitSuccess, chosenIndex) => {
                activeClientRef.current?.send({
                  type: 'CHEAT_SWAP_RESOLVE',
                  sessionId,
                  hitSuccess,
                  chosenIndex,
                });
                setShowSwapModal(false);
              }}
              onCancel={() => setShowSwapModal(false)}
            />
          )}

          {showBribeModal && selfSeat?.holeCards && view.selfPrivate && view.street !== 'GAME_OVER' && (
            <CheatBribeQteModal
              chips={selfSeat.chips}
              bigBlind={view.config.bigBlind}
              holdPose={selfSeat.holdPose}
              holeCards={selfSeat.holeCards}
              communityCards={view.communityCards}
              difficulty={view.selfPrivate.qteDifficulty}
              session={view.selfPrivate.activeBribeSession}
              specifyPending={view.selfPrivate.bribeSpecifyPending}
              onStartBribe={(amount, rewardType) =>
                activeClientRef.current?.send({ type: 'CHEAT_BRIBE_START', amount, rewardType })
              }
              onResolveBribe={(sessionId, success) => {
                const rt = view.selfPrivate?.activeBribeSession?.rewardType;
                activeClientRef.current?.send({ type: 'CHEAT_BRIBE_RESOLVE', sessionId, success });
                if (!success || rt !== 'SPECIFY_DEAL') {
                  setShowBribeModal(false);
                }
              }}
              onSpecifyDeal={(cardId) => {
                activeClientRef.current?.send({ type: 'CHEAT_BRIBE_SPECIFY', cardId });
                setShowBribeModal(false);
              }}
              onCancel={() => setShowBribeModal(false)}
            />
          )}

          {showObjectionModal && view.street !== 'GAME_OVER' && (
            <ObjectionModal
              seats={view.seats}
              bigBlind={view.config.bigBlind}
              onAccuse={(targetSeatIndex) => {
                activeClientRef.current?.send({ type: 'CALL_OBJECTION', targetSeatIndex });
                setShowObjectionModal(false);
              }}
              onClose={() => setShowObjectionModal(false)}
            />
          )}

          {penaltyEvent && view.street !== 'GAME_OVER' && (
            <PenaltyBanner
              event={penaltyEvent}
              onDismiss={() => setPenaltyEvent(null)}
            />
          )}

          {showRedeemModal && selfSeat && view.selfPrivate && view.street !== 'GAME_OVER' && (
            <RedeemModal
              chips={selfSeat.chips}
              parts={view.selfPrivate.redeemableParts}
              onRedeem={(part) => {
                activeClientRef.current?.send({ type: 'REDEEM_BODY_PART', part });
              }}
              onClose={() => setShowRedeemModal(false)}
            />
          )}

          {showScoreboard && (
            <ScoreboardModal
              view={view}
              onKickSeat={
                view.isHost
                  ? (seatIndex) =>
                      activeClientRef.current?.send({ type: 'KICK_PLAYER', seatIndex })
                  : undefined
              }
              onClose={() => setShowScoreboard(false)}
            />
          )}
        </div>
      )}

      {showRules && <RulesModal onClose={() => setShowRules(false)} />}

      {showTwitchDemo && <TwitchDemoModal onClose={() => setShowTwitchDemo(false)} />}

      {showAdminPanel && (
        <AdminPanelModal
          connected={connected}
          onRoomsChanged={() => wsClientRef.current?.send({ type: 'LIST_ROOMS' })}
          onClose={() => setShowAdminPanel(false)}
        />
      )}

      {showHistory && (
        <HistoryModal
          selfPlayerId={playerId}
          connected={connected}
          initialTab={historyInitialTab}
          onChangePlayerId={(id) => handleChangePlayerId(id)}
          onCopySyncLink={handleCopySyncLink}
          onClose={() => setShowHistory(false)}
          onCopyId={handleCopyId}
        />
      )}

      {introPhase !== null && (
        <DevilIntroOverlay
          phase={introPhase}
          playerName={pendingEntry?.name || selfSeat?.name || '旅人'}
          seatNumber={selfSeat ? selfSeat.seatIndex + 1 : null}
          onConfirm={handleIntroConfirm}
          onDecline={handleIntroDecline}
          onSkip={handleIntroSkip}
        />
      )}

      {devilExitData && (
        <DevilExitOverlay
          data={devilExitData}
          onFinish={() => setDevilExitData(null)}
        />
      )}

      {toast && <div className="toast-bar">{toast}</div>}
    </div>
  );
}
export default App;

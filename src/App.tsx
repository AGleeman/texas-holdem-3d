import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AiCatchLevel,
  BossKeyMode,
  Card,
  ClientRoomView,
  ObjectionResultEvent,
  ParkedRoomSummary,
  PlayerInventory,
  PropItemId,
} from './engine/types.js';
import { computeDrunkIntensity, createEmptyInventory } from './engine/items.js';
import { BODY_PART_SEQUENCE } from './engine/bodyParts.js';
import { formatRank } from './engine/pokerEval.js';
import { PokerTableScene } from './scene/PokerTableScene.js';
import {
  GameWsClient,
  getOrCreatePlayerToken,
  loadSavedName,
  loadSavedRoomSeat,
  saveActiveRoomSeat,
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
import { ShopModal, type ShopStatsPayload } from './ui/ShopModal.js';
import { TableInteractModal, type InteractModalTab } from './ui/TableInteractModal.js';
import { DevilExitOverlay, type DevilExitData } from './ui/DevilExitOverlay.js';
import { BossKeyOverlay } from './ui/BossKeyOverlay.js';
import { ParkedRoomsBar } from './ui/ParkedRoomsBar.js';
import { Card2D } from './ui/Card2D.js';

function playTurnAlertChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const tones = [
      { freq: 660, start: 0, dur: 0.14 },
      { freq: 880, start: 0.16, dur: 0.18 },
    ];
    for (const t of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(t.freq, now + t.start);
      gain.gain.setValueAtTime(0.0001, now + t.start);
      gain.gain.exponentialRampToValueAtTime(0.11, now + t.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + t.start + t.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + t.start);
      osc.stop(now + t.start + t.dur + 0.02);
    }
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // ignore autoplay / audio errors
  }
}

const BOSS_KEY_MODE_STORAGE = 'holdem_boss_key_mode';

function loadSavedBossKeyMode(): BossKeyMode {
  try {
    const raw = localStorage.getItem(BOSS_KEY_MODE_STORAGE);
    if (raw === 'report' || raw === 'copywriting' || raw === 'spc_case') return raw;
  } catch {
    // ignore storage errors
  }
  return 'report';
}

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
  const [walletCoins, setWalletCoins] = useState(0);
  const [inventory, setInventory] = useState<PlayerInventory>(() => createEmptyInventory());
  const [savedName, setSavedName] = useState(() => loadSavedName());
  const [showShopModal, setShowShopModal] = useState(false);
  const [showInteractModal, setShowInteractModal] = useState(false);
  const [interactInitialTab, setInteractInitialTab] = useState<InteractModalTab>('props');
  const [bossKeyMode, setBossKeyMode] = useState<BossKeyMode>(() => loadSavedBossKeyMode());
  const [bossKeyActive, setBossKeyActive] = useState(false);
  const bossKeyActiveRef = useRef(false);
  const [parkedRooms, setParkedRooms] = useState<ParkedRoomSummary[]>([]);
  const [kidnapBanner, setKidnapBanner] = useState<string | null>(null);
  const kidnapTimersRef = useRef<number[]>([]);
  const [showRedeemModal, setShowRedeemModal] = useState(false);
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [showBribeModal, setShowBribeModal] = useState(false);
  const [showObjectionModal, setShowObjectionModal] = useState(false);
  const [penaltyEvent, setPenaltyEvent] = useState<ObjectionResultEvent | null>(null);
  const [devilExitData, setDevilExitData] = useState<DevilExitData | null>(null);
  const [drunkNow, setDrunkNow] = useState(() => Date.now());

  const autoSitAttemptKeyRef = useRef<string | null>(null);
  const prevSpecifyPendingRef = useRef(false);
  const lastBribeRefundIdRef = useRef<string | null>(null);
  const pendingWalkInRef = useRef(false);
  const hasViewRef = useRef(false);
  const hasSelfSeatRef = useRef(false);
  const selfSeatIndexRef = useRef<number | null>(null);
  const prevHostRef = useRef<{ roomCode: string; hostPlayerId: string } | null>(null);
  const wasDisconnectedInRoomRef = useRef(false);
  const isLocalRef = useRef(false);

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

  const refreshPlayerStats = useCallback(
    (targetId: string) => {
      fetch(`/api/stats/${encodeURIComponent(targetId)}`)
        .then((res) => (res.ok ? res.json() : null))
        .then(
          (
            data: {
              ok?: boolean;
              stats?: {
                carryoverChips?: number;
                walletCoins?: number;
                inventory?: Partial<PlayerInventory>;
              } | null;
            } | null
          ) => {
            if (!data?.ok || !data.stats) return;
            const carry = Number(data.stats.carryoverChips || 0);
            const wallet = Number(data.stats.walletCoins || 0);
            setCarryoverChips(Number.isFinite(carry) && carry > 0 ? Math.floor(carry) : 0);
            setWalletCoins(Number.isFinite(wallet) && wallet > 0 ? Math.floor(wallet) : 0);
            const inv = createEmptyInventory();
            if (data.stats.inventory && typeof data.stats.inventory === 'object') {
              for (const k of Object.keys(inv) as Array<keyof PlayerInventory>) {
                inv[k] = Math.max(0, Math.floor(Number(data.stats.inventory[k]) || 0));
              }
            }
            setInventory(inv);
          }
        )
        .catch(() => {
          // ignore network errors
        });
    },
    []
  );

  const handleServerMsg = useCallback(
    (msg: ServerMessage) => {
      if (msg.type === 'ROOM_LIST') {
        setRooms(msg.rooms);
      } else if (msg.type === 'ROOM_STATE') {
        const wasEmpty = !hasViewRef.current;
        setLobbyError(null);
        setView(msg.view);
        if (wasEmpty && !isLocalRef.current && msg.view.roomCode !== 'LOCAL') {
          showToast(`已自动连回房间 ${msg.view.roomCode}`);
        }
      } else if (msg.type === 'TWITCH') {
        sceneRef.current?.triggerTwitch(
          msg.twitch.seatIndex,
          msg.twitch.durationMs,
          msg.twitch.amplitude,
          msg.twitch.frequency
        );
      } else if (msg.type === 'IDLE_TWITCH') {
        sceneRef.current?.triggerIdleTwitch(
          msg.twitch.seatIndex,
          msg.twitch.durationMs,
          msg.twitch.amplitude,
          msg.twitch.frequency
        );
        if (msg.twitch.manual && msg.twitch.seatIndex === selfSeatIndexRef.current) {
          showToast(
            `👋 已主动${msg.twitch.variant === 'slow' ? '慢速' : '快速'}晃手（钓鱼假动作）`
          );
        }
      } else if (msg.type === 'DEALER_NOD') {
        sceneRef.current?.triggerDealerNod();
      } else if (msg.type === 'PART_LOSS') {
        sceneRef.current?.triggerPopOff(msg.partLoss.seatIndex, msg.partLoss.part);
      } else if (msg.type === 'PROP_THROW') {
        sceneRef.current?.triggerPropThrow(msg.event);
        const ev = msg.event;
        const verb =
          ev.itemId === 'flower'
            ? '送给'
            : ev.itemId === 'coffee'
            ? '请喝'
            : ev.itemId === 'coffee_splash'
            ? '泼向'
            : ev.itemId === 'egg'
            ? '砸向'
            : '丢向';
        showToast(`${ev.emoji} #${ev.fromSeat + 1} ${ev.fromName} ${verb} #${ev.toSeat + 1} ${ev.toName} ${ev.itemName}`);
      } else if (msg.type === 'WAITER_DELIVERY') {
        sceneRef.current?.triggerWaiterDelivery(msg.event);
        const ev = msg.event;
        showToast(
          ev.category === 'cocktail'
            ? `🎩 服务生正为 #${ev.targetSeat + 1} ${ev.targetName} 送上「${ev.drinkName}」`
            : `🎩 服务生为 #${ev.targetSeat + 1} ${ev.targetName} 送上赠酒「${ev.drinkName}」`
        );
      } else if (msg.type === 'SACK_KIDNAP') {
        const ev = msg.event;
        sceneRef.current?.triggerSackKidnap(ev);
        kidnapTimersRef.current.forEach((id) => window.clearTimeout(id));
        kidnapTimersRef.current = [];
        setKidnapBanner(`💥 一群大汉冲进赌场，给 #${ev.seatIndex + 1} ${ev.playerName} 套上麻袋打晕！`);
        const t1 = window.setTimeout(() => {
          setKidnapBanner(`🚗 汽车轰鸣冲入撞开赌桌，把 #${ev.seatIndex + 1} ${ev.playerName} 带走！`);
        }, 1700);
        const t2 = window.setTimeout(() => {
          setKidnapBanner('👷 建筑工火速冲进来，以极快速度把赌场修复回原样！');
        }, 3400);
        const t3 = window.setTimeout(() => {
          setKidnapBanner(null);
        }, 5450);
        kidnapTimersRef.current = [t1, t2, t3];
      } else if (msg.type === 'BOSS_AWAY') {
        sceneRef.current?.triggerBossAway(msg.event);
        showToast(`🎩 #${msg.event.seatIndex + 1} ${msg.event.playerName} 老板来了！被绅士一拳放倒捆手拖走`);
      } else if (msg.type === 'BOSS_RETURN') {
        sceneRef.current?.triggerBossReturn(msg.event);
        const verb =
          msg.event.returnStyle === 'crawl'
            ? '手脚并用爬'
            : msg.event.returnStyle === 'squat'
            ? '没手下蹲蹦'
            : '没手没脚滚';
        showToast(`🐾 #${msg.event.seatIndex + 1} ${msg.event.playerName} ${verb}回了原座位！`);
      } else if (msg.type === 'PARKED_ROOM') {
        autoSitAttemptKeyRef.current = null;
        pendingWalkInRef.current = false;
        setBossKeyActive(false);
        setView(null);
        setIsLocal(false);
        setShowScoreboard(false);
        setShowRedeemModal(false);
        setShowInteractModal(false);
        setParkedRooms(msg.rooms);
        activeClientRef.current = wsClientRef.current;
        wsClientRef.current?.send({ type: 'LIST_ROOMS' });
        showToast(`已在房间 ${msg.roomCode} 保留座位！去其他房间玩吧，轮到你出牌时会提醒`);
      } else if (msg.type === 'PARKED_ROOMS_UPDATE') {
        setParkedRooms(msg.rooms);
      } else if (msg.type === 'PARKED_TURN_ALERT') {
        setParkedRooms((prev) => {
          const idx = prev.findIndex((r) => r.roomCode === msg.room.roomCode);
          if (idx === -1) return [...prev, msg.room];
          const copy = prev.slice();
          copy[idx] = msg.room;
          return copy;
        });
        if (!bossKeyActiveRef.current) {
          playTurnAlertChime();
          showToast(`🔔 房间「${msg.room.roomName} #${msg.room.roomCode}」轮到你出牌了！`);
        }
      } else if (msg.type === 'OBJECTION_EVENT') {
        if (msg.event.beheaded) {
          sceneRef.current?.triggerPopOff(msg.event.accuserSeat, 'head');
        } else if (msg.event.lostPart) {
          const victimSeat = msg.event.caught ? msg.event.targetSeat : msg.event.accuserSeat;
          sceneRef.current?.triggerPopOff(victimSeat, msg.event.lostPart);
        }
        setPenaltyEvent(msg.event);
      } else if (msg.type === 'LEFT_ROOM') {
        autoSitAttemptKeyRef.current = null;
        pendingWalkInRef.current = false;
        setBossKeyActive(false);
        setView(null);
        setIsLocal(false);
        setShowScoreboard(false);
        setShowRedeemModal(false);
        setShowInteractModal(false);
        activeClientRef.current = wsClientRef.current;
        wsClientRef.current?.send({ type: 'LIST_ROOMS' });
      } else if (msg.type === 'ERROR') {
        if (!hasViewRef.current) {
          autoSitAttemptKeyRef.current = null;
          pendingWalkInRef.current = false;
        }
        setLobbyError(msg.error);
        showToast(msg.error);
      }
    },
    [showToast]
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
      kidnapTimersRef.current.forEach((id) => window.clearTimeout(id));
      unsubStatus();
      unsubWsMsg();
      unsubLocalMsg();
      localClient.disconnect();
      wsClient.disconnect();
    };
  }, [handleServerMsg]);

  useEffect(() => {
    isLocalRef.current = isLocal;
  }, [isLocal]);

  useEffect(() => {
    bossKeyActiveRef.current = bossKeyActive;
    if (bossKeyActive) return;
    const currentCode = view && !isLocal ? view.roomCode : null;
    const hasUrgent = parkedRooms.some((r) => r.isMyTurn && r.roomCode !== currentCode);
    document.title = hasUrgent ? '【轮到你出牌！】德州扑克' : '德州扑克';
  }, [bossKeyActive, parkedRooms, view, isLocal]);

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
    const selfFound = view?.seats.find((s) => s?.isSelf) ?? null;
    hasSelfSeatRef.current = Boolean(selfFound);
    selfSeatIndexRef.current = selfFound ? selfFound.seatIndex : null;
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
    if (!view || isLocal || !connected) {
      autoSitAttemptKeyRef.current = null;
      return;
    }
    const existingSelf = view.seats.find((s) => s?.isSelf) ?? null;
    if (existingSelf) {
      autoSitAttemptKeyRef.current = null;
      saveActiveRoomSeat(view.roomCode, existingSelf.seatIndex);
      return;
    }
    const emptySeats = view.seats
      .map((s, idx) => (s ? -1 : idx))
      .filter((idx) => idx >= 0);
    if (emptySeats.length === 0) return;

    const attemptKey = `${view.roomCode}:${emptySeats.join(',')}`;
    if (autoSitAttemptKeyRef.current === attemptKey) return;
    autoSitAttemptKeyRef.current = attemptKey;

    const preferred = loadSavedRoomSeat(view.roomCode);
    const targetIdx =
      preferred !== null && view.seats[preferred] === null
        ? preferred
        : emptySeats[Math.floor(Math.random() * emptySeats.length)];
    activeClientRef.current?.send({ type: 'SIT_DOWN', seatIndex: targetIdx });
  }, [view, isLocal, connected]);

  useEffect(() => {
    if (!connected) return;
    refreshPlayerStats(playerId);
  }, [view === null, connected, playerId, refreshPlayerStats]);

  const handleChangeBossKeyMode = useCallback((mode: BossKeyMode) => {
    setBossKeyMode(mode);
    try {
      localStorage.setItem(BOSS_KEY_MODE_STORAGE, mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleToggleBossKey = useCallback(
    (forceNext?: boolean) => {
      setBossKeyActive((prev) => {
        const next = forceNext !== undefined ? forceNext : !prev;
        if (next === prev) return prev;
        if (hasViewRef.current && hasSelfSeatRef.current) {
          activeClientRef.current?.send({ type: 'BOSS_KEY', away: next });
        }
        return next;
      });
    },
    []
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        handleToggleBossKey();
        return;
      }
      if (e.key === 'Escape' && bossKeyActive) {
        e.preventDefault();
        handleToggleBossKey(false);
        return;
      }
      if (!view) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        setShowScoreboard((v) => !v);
        return;
      }
      if (
        (e.key === 'f' || e.key === 'F') &&
        !bossKeyActive &&
        !showSwapModal &&
        !showBribeModal &&
        !showObjectionModal &&
        view.config.allowCheating &&
        view.street !== 'WAITING' &&
        view.street !== 'GAME_OVER'
      ) {
        activeClientRef.current?.send({ type: 'FAUX_TWITCH' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, bossKeyActive, showSwapModal, showBribeModal, showObjectionModal, handleToggleBossKey]);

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
    const pendingNow = Boolean(view?.selfPrivate?.bribeSpecifyPending);
    if (prevSpecifyPendingRef.current && !pendingNow) {
      setShowBribeModal(false);
    }
    prevSpecifyPendingRef.current = pendingNow;
  }, [view?.selfPrivate?.bribeSpecifyPending]);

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
    const notice = view?.selfPrivate?.bribeRefundNotice;
    if (!notice || notice.id === lastBribeRefundIdRef.current) return;
    lastBribeRefundIdRef.current = notice.id;
    if (!bossKeyActiveRef.current) {
      showToast(`🤫 ${notice.message}`);
    }
  }, [view?.selfPrivate?.bribeRefundNotice, showToast]);

  useEffect(() => {
    if (view && (view.street === 'WAITING' || view.street === 'SHOWDOWN' || view.street === 'GAME_OVER')) {
      setShowSwapModal(false);
      setShowBribeModal(false);
    }
    if (view && (view.street === 'WAITING' || view.street === 'GAME_OVER')) {
      setShowObjectionModal(false);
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
      wsClientRef.current?.identify(next);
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
    autoSitAttemptKeyRef.current = null;
    if (entry.mode === 'local') {
      setIsLocal(true);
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
      activeClientRef.current = wsClientRef.current;
      wsClientRef.current?.send({
        type: 'CREATE_ROOM',
        name: entry.name,
        playerToken: getOrCreatePlayerToken(),
        autoSit: true,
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
      activeClientRef.current = wsClientRef.current;
      wsClientRef.current?.send({
        type: 'JOIN_ROOM',
        roomCode: entry.roomCode,
        name: entry.name,
        playerToken: getOrCreatePlayerToken(),
        autoSit: true,
        preferredSeatIndex: loadSavedRoomSeat(entry.roomCode),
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
    pendingWalkInRef.current = true;
    executeRoomEntry({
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
    pendingWalkInRef.current = true;
    executeRoomEntry({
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
  };

  const handleJoinRoom = (roomCode: string, name: string) => {
    saveName(name);
    setSavedName(name);
    setLobbyError(null);
    pendingWalkInRef.current = true;
    executeRoomEntry({ mode: 'join', roomCode, name });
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

  useEffect(() => {
    if (!selfSeat?.drunkEffect) return;
    setDrunkNow(Date.now());
    const id = window.setInterval(() => setDrunkNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [selfSeat?.drunkEffect]);

  const drunkIntensity = useMemo(
    () => computeDrunkIntensity(selfSeat?.drunkEffect, drunkNow),
    [selfSeat?.drunkEffect, drunkNow]
  );

  const handleParkCurrentRoom = useCallback(() => {
    if (!view || isLocal) return;
    wsClientRef.current?.send({ type: 'PARK_ROOM' });
  }, [view, isLocal]);

  const handleReturnToParkedRoom = useCallback(
    (roomCode: string, parkCurrent: boolean) => {
      if (isLocal) {
        localClientRef.current?.clearPendingRoom();
        setIsLocal(false);
        activeClientRef.current = wsClientRef.current;
      }
      pendingWalkInRef.current = true;
      autoSitAttemptKeyRef.current = null;
      const name = savedName || loadSavedName() || '火柴人玩家';
      wsClientRef.current?.send({
        type: 'JOIN_ROOM',
        roomCode,
        name,
        playerToken: getOrCreatePlayerToken(),
        autoSit: true,
        parkCurrent: Boolean(parkCurrent && !isLocal),
      });
    },
    [isLocal, savedName]
  );

  const handleAbandonParkedRoom = useCallback((roomCode: string) => {
    wsClientRef.current?.send({ type: 'LEAVE_PARKED_ROOM', roomCode });
  }, []);

  const handleRequestLeaveRoom = () => {
    const leavingSeat = selfSeat;
    const actuallyPlayed = Boolean(
      leavingSeat &&
        (leavingSeat.handsParticipated > 0 ||
          leavingSeat.netProfit < 0 ||
          leavingSeat.exchangedChips > 0 ||
          leavingSeat.dead)
    );
    if (
      leavingSeat &&
      actuallyPlayed &&
      (leavingSeat.netProfit < 0 || leavingSeat.dead || leavingSeat.beheaded)
    ) {
      setDevilExitData({
        playerName: leavingSeat.name,
        seatNumber: leavingSeat.seatIndex + 1,
        netProfit: leavingSeat.netProfit,
        chips: leavingSeat.chips,
        dead: leavingSeat.dead,
        beheaded: leavingSeat.beheaded,
      });
    } else if (leavingSeat && leavingSeat.netProfit > 0) {
      showToast(`带着 +${leavingSeat.netProfit} 盈利离场，赢家币已入账！`);
    }
    activeClientRef.current?.clearPendingRoom();
    activeClientRef.current?.send({ type: 'LEAVE_ROOM' });
  };

  const handleShopBought = useCallback((stats: ShopStatsPayload, _itemName: string) => {
    if (typeof stats.walletCoins === 'number') {
      setWalletCoins(Math.max(0, Math.floor(stats.walletCoins)));
    }
    if (stats.inventory && typeof stats.inventory === 'object') {
      const next = createEmptyInventory();
      for (const k of Object.keys(next) as Array<keyof PlayerInventory>) {
        next[k] = Math.max(0, Math.floor(Number(stats.inventory[k]) || 0));
      }
      setInventory(next);
    }
  }, []);

  const currentRoomCanPark = Boolean(
    view &&
      !isLocal &&
      selfSeat &&
      !selfSeat.dead &&
      view.config.turnTimeoutSeconds === 0 &&
      !(
        selfSeat.isTurn &&
        view.street !== 'WAITING' &&
        view.street !== 'SHOWDOWN' &&
        view.street !== 'GAME_OVER'
      )
  );

  return (
    <div className="app-root">
      {!view ? (
        <LobbyScreen
          connected={connected}
          playerId={playerId}
          carryoverChips={carryoverChips}
          walletCoins={walletCoins}
          initialName={savedName}
          initialRoomCode={initialRoomFromUrl}
          rooms={rooms}
          parkedRooms={parkedRooms}
          error={lobbyError}
          onChangePlayerId={handleChangePlayerId}
          onCopyId={handleCopyId}
          onOpenHistory={() => {
            setHistoryInitialTab('profile');
            setShowHistory(true);
          }}
          onOpenShop={() => setShowShopModal(true)}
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
          <div
            className="scene-container"
            ref={sceneContainerRef}
            style={
              !webglFallback && drunkIntensity > 0.02
                ? { filter: `blur(${(drunkIntensity * 2.2).toFixed(2)}px)` }
                : undefined
            }
          >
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
                          <div className="fallback-seat-sub">{selfSeat ? '等待入座' : '自动分配中…'}</div>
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
                          <span className="fallback-seat-name-wrap">
                            <span className="seat-color-dot" style={{ backgroundColor: s.hatColor }} title="帽子颜色" />
                            <span className="seat-color-dot is-body" style={{ backgroundColor: s.bodyColor }} title="火柴人颜色" />
                            #{idx + 1} {s.name}
                          </span>
                          {s.isDealer && <span className="fallback-badge">庄</span>}
                        </div>
                        <div className="fallback-seat-sub">
                          筹码 <strong className="gold-text">{s.chips}</strong>
                          {s.streetBet > 0 && ` · 注 ${s.streetBet}`}
                        </div>
                        <div className="fallback-seat-meta">
                          {s.bossAway
                            ? '👔 老板暂离'
                            : s.parked
                            ? '💺 留座串桌'
                            : s.lastActionLabel || (s.dead ? '阵亡' : s.ready ? '已准备' : '等待')}
                          {missing > 0 && ` · 缺 ${missing}`}
                          {!s.isBot && !s.connected && ' · 离线'}
                          {s.tableDrink && ` · 🍸${s.tableDrink.name}`}
                          {s.drunkEffect && drunkNow < s.drunkEffect.endsAt && ' · 🥴眩晕'}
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

          {drunkIntensity > 0.02 && view.street !== 'GAME_OVER' && (
            <div
              className="drunk-vignette"
              aria-hidden="true"
              style={{ opacity: Math.min(0.82, drunkIntensity * 0.8) }}
            />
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

          {kidnapBanner && (
            <div className="kidnap-live-banner" role="status">
              {kidnapBanner}
            </div>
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
            bossKeyMode={bossKeyMode}
            onTriggerBossKey={() => handleToggleBossKey(true)}
            onChangeBossKeyMode={handleChangeBossKeyMode}
            onCopyInvite={handleCopyInvite}
            onResetYaw={() => sceneRef.current?.resetCameraYaw()}
            onOpenScoreboard={() => setShowScoreboard(true)}
            onOpenHistory={() => {
              setHistoryInitialTab('profile');
              setShowHistory(true);
            }}
            onOpenRules={() => setShowRules(true)}
            onParkRoom={handleParkCurrentRoom}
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
            onManualFidget={() => activeClientRef.current?.send({ type: 'FAUX_TWITCH' })}
            onOpenObjection={() => setShowObjectionModal(true)}
            onOpenInteract={() => {
              setInteractInitialTab('props');
              setShowInteractModal(true);
            }}
            onOpenAppearance={() => {
              setInteractInitialTab('appearance');
              setShowInteractModal(true);
            }}
            onDrinkTableDrink={() => activeClientRef.current?.send({ type: 'DRINK_TABLE_DRINK' })}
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

      {showShopModal && (
        <ShopModal
          playerId={playerId}
          connected={connected}
          walletCoins={walletCoins}
          inventory={inventory}
          onBought={handleShopBought}
          onClose={() => setShowShopModal(false)}
        />
      )}

      {showInteractModal && view && selfSeat && (
        <TableInteractModal
          view={view}
          selfSeat={selfSeat}
          inventory={inventory}
          initialTab={interactInitialTab}
          onUseProp={(targetSeatIndex, itemId: PropItemId, useChips) => {
            activeClientRef.current?.send({
              type: 'USE_PROP',
              targetSeatIndex,
              itemId,
              useChips,
            });
            if (!isLocal && !useChips) {
              window.setTimeout(() => refreshPlayerStats(playerId), 350);
            }
          }}
          onOrderCocktail={(drinkId) => {
            activeClientRef.current?.send({
              type: 'ORDER_COCKTAIL',
              drinkId,
            });
          }}
          onUpdateAppearance={(partial) => {
            activeClientRef.current?.send({
              type: 'UPDATE_APPEARANCE',
              ...partial,
            });
          }}
          onClose={() => setShowInteractModal(false)}
        />
      )}

      {devilExitData && (
        <DevilExitOverlay
          data={devilExitData}
          onFinish={() => setDevilExitData(null)}
        />
      )}

      {bossKeyActive && (
        <BossKeyOverlay
          mode={bossKeyMode}
          onChangeMode={handleChangeBossKeyMode}
          onExit={() => handleToggleBossKey(false)}
        />
      )}

      {!bossKeyActive && parkedRooms.length > 0 && (
        <ParkedRoomsBar
          parkedRooms={parkedRooms}
          currentRoomCode={view ? (isLocal ? 'LOCAL' : view.roomCode) : null}
          currentRoomCanPark={currentRoomCanPark}
          isLocal={isLocal}
          onReturnToRoom={handleReturnToParkedRoom}
          onAbandonParked={handleAbandonParkedRoom}
        />
      )}

      {toast && <div className="toast-bar">{toast}</div>}
    </div>
  );
}
export default App;

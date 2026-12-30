import React, { useEffect, useState } from 'react';
import type { BossKeyMode, ClientRoomView } from '../engine/types.js';
import { BODY_PART_LABELS, BODY_PART_SEQUENCE, HOLD_POSE_LABELS, VISION_STATE_LABELS } from '../engine/bodyParts.js';
import { Card2D } from './Card2D.js';

interface PlayerStatusStripProps {
  view: ClientRoomView;
  isLocal: boolean;
  yawDeg: number;
  bossKeyMode: BossKeyMode;
  onTriggerBossKey: () => void;
  onChangeBossKeyMode: (mode: BossKeyMode) => void;
  onCopyInvite: () => void;
  onResetYaw: () => void;
  onOpenScoreboard: () => void;
  onOpenHistory: () => void;
  onOpenRules: () => void;
  onParkRoom?: () => void;
  onLeaveRoom: () => void;
}

const STREET_LABEL: Record<string, string> = {
  WAITING: '等待准备',
  PREFLOP: '翻前',
  FLOP: '翻牌',
  TURN: '转牌',
  RIVER: '河牌',
  SHOWDOWN: '摊牌结算',
  GAME_OVER: '对局结束',
};

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export const PlayerStatusStrip: React.FC<PlayerStatusStripProps> = ({
  view,
  isLocal,
  yawDeg,
  bossKeyMode,
  onTriggerBossKey,
  onChangeBossKeyMode,
  onCopyInvite,
  onResetYaw,
  onOpenScoreboard,
  onOpenHistory,
  onOpenRules,
  onParkRoom,
  onLeaveRoom,
}) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (view.expiresAt === null) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [view.expiresAt]);

  const remainingMs = view.expiresAt !== null ? view.expiresAt - now : null;
  const timerClass =
    remainingMs === null
      ? ''
      : remainingMs < 60_000
      ? 'timer-pill timer-urgent'
      : remainingMs < 5 * 60_000
      ? 'timer-pill timer-warn'
      : 'timer-pill';

  const selfSeat = view.seats.find((s) => s?.isSelf) ?? null;
  const offlineCount = view.seats.filter((s) => s && !s.isBot && !s.connected).length;
  const hostName =
    view.members.find((m) => m.playerId === view.hostPlayerId)?.name ||
    view.seats.find((s) => s?.playerId === view.hostPlayerId)?.name ||
    '';
  // Single-eye blackout must NOT hide community cards; only total blindness switches to subtitle-only mode
  const hideTopCommunityCards = selfSeat?.visionState === 'blind';

  return (
    <div className="top-hud">
      <div className="hud-group hud-left">
        <div className="hud-chip">
          {isLocal ? (
            <strong>单机</strong>
          ) : (
            <>
              <strong>{view.roomName || view.roomCode}</strong>
              <span className="hud-room-code hide-xs">#{view.roomCode}</span>
              <button className="hud-link-btn" onClick={onCopyInvite}>
                邀请
              </button>
            </>
          )}
        </div>
        <div className="hud-chip hide-xs">
          盲注 <strong>{view.config.smallBlind}/{view.config.bigBlind}</strong>
        </div>
        <div className="hud-chip">
          底池 <strong className="gold-text">{view.pot}</strong>
        </div>
        <div className="hud-chip">{STREET_LABEL[view.street] || view.street}</div>
        {view.config.turnTimeoutSeconds > 0 && (
          <div className="hud-chip hide-xs">限 {view.config.turnTimeoutSeconds}s</div>
        )}
        {remainingMs !== null && (
          <div className={`hud-chip ${timerClass}`}>
            {remainingMs > 0 ? `剩余 ${formatCountdown(remainingMs)}` : '时间已到'}
          </div>
        )}
        {view.isHost ? (
          <span className="host-pill">房主</span>
        ) : (
          !isLocal && hostName && (
            <span className="host-pill host-pill-other hide-sm">房主：{hostName}</span>
          )
        )}
      </div>

      {view.street !== 'WAITING' && !hideTopCommunityCards && (
        <div className="hud-community">
          {[0, 1, 2, 3, 4].map((idx) => {
            const c = view.communityCards[idx];
            return c ? (
              <Card2D key={c.id} card={c} size="sm" />
            ) : (
              <div key={idx} className="card-slot-empty" />
            );
          })}
        </div>
      )}

      <div className="hud-group hud-right">
        {selfSeat && (
          <div className="hud-self-info">
            <span className="seat-pill">#{selfSeat.seatIndex + 1}</span>
            <span className="pose-pill hide-sm">{HOLD_POSE_LABELS[selfSeat.holdPose]}</span>
            {selfSeat.visionState !== 'normal' && (
              <span className="warn-pill">{VISION_STATE_LABELS[selfSeat.visionState]}</span>
            )}
            <div className="parts-mini hide-sm" title="当前身体部位状态">
              {BODY_PART_SEQUENCE.map((k) => (
                <span
                  key={k}
                  className={`part-dot ${selfSeat.bodyParts[k] ? 'part-ok' : 'part-lost'}`}
                  title={`${BODY_PART_LABELS[k]}：${selfSeat.bodyParts[k] ? '完好' : '已失去'}`}
                >
                  {BODY_PART_LABELS[k]}
                </span>
              ))}
            </div>
          </div>
        )}

        <select
          className="boss-mode-select hide-sm"
          aria-label="老板键伪装界面"
          title="选择老板键切换的伪装页面"
          value={bossKeyMode}
          onChange={(e) => onChangeBossKeyMode(e.target.value as BossKeyMode)}
        >
          <option value="report">报表</option>
          <option value="copywriting">文案</option>
          <option value="spc_case">最高院案例</option>
        </select>
        <button
          className="btn btn-boss btn-xs"
          title="快捷键 F2：立即切换伪装界面并暂离"
          onClick={onTriggerBossKey}
        >
          老板键
        </button>
        <button className="btn btn-secondary btn-xs" onClick={onOpenScoreboard}>
          计分榜
        </button>
        <button className="btn btn-ghost btn-xs" onClick={onOpenHistory}>
          战绩
        </button>
        {view.isHost && offlineCount > 0 && (
          <button className="btn btn-danger btn-xs" onClick={onOpenScoreboard}>
            离线({offlineCount}) · 踢人
          </button>
        )}
        {selfSeat && Math.abs(yawDeg) > 5 && (
          <button className="btn btn-ghost btn-xs hide-sm" onClick={onResetYaw}>
            回正 ({yawDeg}°)
          </button>
        )}
        <button className="btn btn-ghost btn-xs" onClick={onOpenRules}>
          规则
        </button>
        {!isLocal && selfSeat && !selfSeat.dead && view.config.turnTimeoutSeconds === 0 && onParkRoom && (
          <button
            className="btn btn-park btn-xs"
            disabled={
              selfSeat.isTurn &&
              view.street !== 'WAITING' &&
              view.street !== 'SHOWDOWN' &&
              view.street !== 'GAME_OVER'
            }
            title={
              selfSeat.isTurn
                ? '正轮到你出牌，请先行动后再留座去别桌'
                : '保留当前不限时房间座位，先去其他房间游玩；轮到你出牌时会收到提醒'
            }
            onClick={onParkRoom}
          >
            留座去别桌
          </button>
        )}
        <button className="btn btn-danger-outline btn-xs" onClick={onLeaveRoom}>
          退出
        </button>
      </div>
    </div>
  );
};

import React from 'react';
import type { ClientRoomView } from '../engine/types.js';
import { BODY_PART_LABELS, BODY_PART_SEQUENCE, HOLD_POSE_LABELS, VISION_STATE_LABELS } from '../engine/bodyParts.js';
import { Card2D } from './Card2D.js';

interface PlayerStatusStripProps {
  view: ClientRoomView;
  isLocal: boolean;
  yawDeg: number;
  onCopyInvite: () => void;
  onResetYaw: () => void;
  onOpenScoreboard: () => void;
  onOpenHistory: () => void;
  onOpenRules: () => void;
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

export const PlayerStatusStrip: React.FC<PlayerStatusStripProps> = ({
  view,
  isLocal,
  yawDeg,
  onCopyInvite,
  onResetYaw,
  onOpenScoreboard,
  onOpenHistory,
  onOpenRules,
  onLeaveRoom,
}) => {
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
              <strong>{view.roomCode}</strong>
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
        <button className="btn btn-danger-outline btn-xs" onClick={onLeaveRoom}>
          退出
        </button>
      </div>
    </div>
  );
};

import React from 'react';
import type { ObjectionResultEvent } from '../engine/types.js';
import { BODY_PART_LABELS, HOLD_POSE_LABELS } from '../engine/bodyParts.js';

interface PenaltyBannerProps {
  event: ObjectionResultEvent;
  onDismiss: () => void;
}

export const PenaltyBanner: React.FC<PenaltyBannerProps> = ({ event, onDismiss }) => {
  const partLabel = event.lostPart ? BODY_PART_LABELS[event.lostPart] : '';

  return (
    <div className="penalty-overlay" onClick={onDismiss}>
      <div className={`penalty-card ${event.caught ? 'penalty-caught' : 'penalty-miss'}`} onClick={(e) => e.stopPropagation()}>
        <div className="penalty-tag">
          {event.beheaded ? '砍头处决' : event.caught ? '异议成立' : '异议驳回'}
        </div>
        <h2>
          {event.beheaded
            ? `双目失明指认失败 · #${event.accuserSeat + 1} ${event.accuserName} 已被砍头！`
            : event.caught
            ? `#${event.targetSeat + 1} ${event.targetName} 作弊成立`
            : `#${event.accuserSeat + 1} ${event.accuserName} 误报 #${event.targetSeat + 1} ${event.targetName}`}
        </h2>

        {event.beheaded ? (
          <div className="penalty-detail">
            <div className="penalty-exhausted">游戏结束</div>
          </div>
        ) : event.caught ? (
          <div className="penalty-detail">
            <div>
              失去部位：<strong>{partLabel || '无'}</strong>
            </div>
            {event.newHoldPose && (
              <div>
                当前持牌：<strong>{HOLD_POSE_LABELS[event.newHoldPose]}</strong>
              </div>
            )}
            <div>
              筹码赔付：<strong className="gold-text">{event.bountyAmount}</strong> → #{event.accuserSeat + 1} {event.accuserName}
            </div>
            {event.isBlind && (
              <div className="penalty-exhausted">双目失明，进入盲听字幕模式</div>
            )}
          </div>
        ) : (
          <div className="penalty-detail">
            <div>
              误报惩罚：#{event.accuserSeat + 1} {event.accuserName}{' '}
              <strong>{partLabel ? `失去「${partLabel}」` : '已无剩余部位'}</strong>
            </div>
            {event.newHoldPose && (
              <div>
                当前持牌：<strong>{HOLD_POSE_LABELS[event.newHoldPose]}</strong>
              </div>
            )}
            {event.isBlind && (
              <div className="penalty-exhausted">双目失明，之后只能看字幕出牌</div>
            )}
          </div>
        )}

        <button className="btn btn-secondary btn-sm" onClick={onDismiss}>
          确定
        </button>
      </div>
    </div>
  );
};

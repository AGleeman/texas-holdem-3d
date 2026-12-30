import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  BribeQteSession,
  BribeRewardType,
  Card,
  HoldPose,
  QteDifficulty,
  Rank,
  Suit,
} from '../engine/types.js';
import { computeBribeZoneWidth } from '../engine/bodyParts.js';
import { formatRank, formatSuit, isRedSuit } from '../engine/pokerEval.js';

interface CheatBribeQteModalProps {
  chips: number;
  bigBlind: number;
  holdPose: HoldPose;
  holeCards: Card[];
  communityCards: Card[];
  difficulty: QteDifficulty;
  session: BribeQteSession | null;
  specifyPending: boolean;
  onStartBribe: (amount: number, rewardType: BribeRewardType) => void;
  onResolveBribe: (sessionId: string, success: boolean) => void;
  onSpecifyDeal: (cardId: string) => void;
  onCancel: () => void;
}

const ALL_SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
const ALL_RANKS_DESC: readonly Rank[] = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2];

export const CheatBribeQteModal: React.FC<CheatBribeQteModalProps> = ({
  chips,
  bigBlind,
  holdPose,
  holeCards,
  communityCards,
  difficulty,
  session,
  specifyPending,
  onStartBribe,
  onResolveBribe,
  onSpecifyDeal,
  onCancel,
}) => {
  const canDealNext = communityCards.length < 5;
  const minBribe = Math.min(bigBlind, Math.max(1, chips));
  const [amount, setAmount] = useState(Math.min(chips, Math.max(minBribe, bigBlind * 4)));
  const [rewardType, setRewardType] = useState<BribeRewardType>(canDealNext ? 'SPECIFY_DEAL' : 'PEEK');

  const [cursorNorm, setCursorNorm] = useState(0.05);
  const [locked, setLocked] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [wobbleStyle, setWobbleStyle] = useState<React.CSSProperties>({});

  const cursorRef = useRef(0.05);
  const dirRef = useRef(1);
  const lockedRef = useRef(false);
  const rafRef = useRef(0);
  const lastTsRef = useRef(0);

  const previewZoneWidth = computeBribeZoneWidth(amount, bigBlind, holdPose);

  useEffect(() => {
    if (!canDealNext && rewardType !== 'PEEK') {
      setRewardType('PEEK');
    }
  }, [canDealNext, rewardType]);

  useEffect(() => {
    setLocked(false);
    lockedRef.current = false;
    setFeedback(null);
    cursorRef.current = 0.05;
    dirRef.current = 1;
    lastTsRef.current = 0;
    if (session && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, [session?.sessionId]);

  useEffect(() => {
    if (!session) return;
    const d = session.difficulty;

    const tick = (ts: number) => {
      if (!lastTsRef.current) lastTsRef.current = ts;
      const dt = Math.min(0.05, (ts - lastTsRef.current) / 1000);
      lastTsRef.current = ts;

      if (!lockedRef.current) {
        const speed = 0.68 * d.speedMultiplier;
        let next = cursorRef.current + dirRef.current * speed * dt;
        if (next >= 0.99) {
          next = 0.99;
          dirRef.current = -1;
        } else if (next <= 0.01) {
          next = 0.01;
          dirRef.current = 1;
        }
        cursorRef.current = next;
        setCursorNorm(next);

        const t = ts / 1000;
        const jx = d.jitterPx > 0 ? (Math.random() - 0.5) * 2 * d.jitterPx : 0;
        const jy = d.jitterPx > 0 ? (Math.random() - 0.5) * 2 * d.jitterPx : 0;
        const sx = d.swayPx > 0 ? Math.sin(t * 2.6) * d.swayPx : 0;
        const rot = d.rotateDeg > 0 ? Math.sin(t * 2.2) * d.rotateDeg : 0;
        setWobbleStyle({
          transform: `translate(${(sx + jx).toFixed(1)}px, ${jy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg)`,
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [session]);

  const handleConfirmTiming = useCallback(() => {
    if (!session || lockedRef.current) return;
    lockedRef.current = true;
    setLocked(true);

    const half = session.zoneWidth / 2;
    const hit = Math.abs(cursorRef.current - session.zoneCenter) <= half;
    if (hit) {
      setFeedback(
        session.rewardType === 'PEEK'
          ? '荷官收下筹码，悄悄点了点头！'
          : session.rewardType === 'SPECIFY_DEAL'
          ? '贿赂成功！请指定下一张要发的公共牌'
          : '贿赂成功！荷官已暗中安排好下一张公共牌'
      );
    } else {
      setFeedback('时机不对，荷官装作没看见（筹码已损失）');
    }

    window.setTimeout(() => {
      onResolveBribe(session.sessionId, hit);
    }, 520);
  }, [session, onResolveBribe]);

  useEffect(() => {
    if (!session) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        handleConfirmTiming();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [session, handleConfirmTiming]);

  // Step 3: SPECIFY_DEAL 4x13 picker for next community card only
  if (specifyPending) {
    const knownIds = new Set([...holeCards.map((c) => c.id), ...communityCards.map((c) => c.id)]);

    return (
      <div className="modal-backdrop">
        <div className="modal-card modal-xl">
          <div className="modal-header">
            <h2>指定下一张公共牌</h2>
          </div>
          <p className="qte-desc">
            点击任意一张牌，荷官将在下一街优先发出该公共牌（若已在他人手中，系统会提示你改选）：
          </p>

          <div className="specify-grid-scroll">
            {ALL_SUITS.map((suit) => (
              <div key={suit} className="specify-suit-row">
                <span className={`specify-suit-label ${isRedSuit(suit) ? 'card2d-red' : 'card2d-black'}`}>
                  {formatSuit(suit)}
                </span>
                {ALL_RANKS_DESC.map((rank) => {
                  const id = `${suit}${rank}`;
                  const used = knownIds.has(id);
                  return (
                    <button
                      key={id}
                      className={`specify-card-btn ${isRedSuit(suit) ? 'red' : 'black'}`}
                      disabled={used}
                      onClick={() => onSpecifyDeal(id)}
                    >
                      {formatRank(rank)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop">
      <div className="modal-card modal-md">
        <div className="modal-header">
          <h2>贿赂荷官（操控发牌）</h2>
          {!session && (
            <button className="modal-close" onClick={onCancel}>×</button>
          )}
        </div>

        {!session ? (
          <div className="bribe-setup">
            {holdPose === 'mouth' && (
              <div className="warn-banner">
                你正用牙齿叼牌，<strong>看不见荷官</strong>，贿赂绿区缩小至 65%。
              </div>
            )}
            <p className="qte-desc">
              换底牌请使用「暗中换牌」；贿赂荷官专用于<strong>操控发牌</strong>。筹码越多，绿色成功范围越大。若本轮有多人同时贿赂荷官，荷官只帮出价最高者，下一轮开始前会将其他人的筹码悄悄退回。
            </p>

            <div className="reward-tabs">
              <button
                className={`btn btn-sm ${rewardType === 'SPECIFY_DEAL' ? 'btn-gold' : 'btn-ghost'}`}
                disabled={!canDealNext}
                onClick={() => setRewardType('SPECIFY_DEAL')}
              >
                指定下张公共牌
              </button>
              <button
                className={`btn btn-sm ${rewardType === 'DEAL_FAVOR' ? 'btn-primary' : 'btn-ghost'}`}
                disabled={!canDealNext}
                onClick={() => setRewardType('DEAL_FAVOR')}
              >
                荷官暗发好牌
              </button>
              <button
                className={`btn btn-sm ${rewardType === 'PEEK' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setRewardType('PEEK')}
              >
                偷窥暗牌
              </button>
            </div>

            <div className="slider-box">
              <div className="slider-meta">
                <span>贿赂金额：<strong className="gold-text">{amount}</strong> 筹码</span>
                <span>成功绿区宽度：<strong>{Math.round(previewZoneWidth * 100)}%</strong></span>
              </div>
              <input
                type="range"
                min={minBribe}
                max={Math.max(minBribe, chips)}
                step={Math.max(1, Math.floor(bigBlind / 2))}
                value={amount}
                onChange={(e) => setAmount(Number(e.target.value))}
              />
              <div className="bribe-bar-preview">
                <div
                  className="bribe-zone"
                  style={{
                    width: `${previewZoneWidth * 100}%`,
                    left: `${(1 - previewZoneWidth) * 50}%`,
                  }}
                />
              </div>
            </div>

            <div className="qte-diff-badges">
              <span>缺损部位：{difficulty.missingCount}/7</span>
              <span>速度：{difficulty.speedMultiplier.toFixed(2)}×</span>
              {difficulty.jitterPx > 0 && <span className="warn-badge">抖动 {difficulty.jitterPx}px</span>}
              {difficulty.swayPx > 0 && <span className="warn-badge">晃动 {difficulty.swayPx}px</span>}
              {difficulty.rotateDeg > 0 && <span className="warn-badge">旋转 {difficulty.rotateDeg}°</span>}
            </div>

            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={onCancel}>取消</button>
              <button
                className="btn btn-primary"
                disabled={chips < minBribe}
                onClick={() => onStartBribe(amount, rewardType)}
              >
                递出 {amount} 筹码并开始 QTE
              </button>
            </div>
          </div>
        ) : (
          <div
            className="bribe-qte-run qte-tap-zone"
            onPointerDown={(e) => {
              e.preventDefault();
              handleConfirmTiming();
            }}
          >
            <p className="qte-desc">
              指针滑入<strong>绿色区间</strong>时：电脑按 <code>空格键</code>，手机<strong>轻触任意位置</strong>确认！
            </p>
            <div className="bribe-bar-outer" style={wobbleStyle}>
              <div
                className="bribe-zone"
                style={{
                  width: `${session.zoneWidth * 100}%`,
                  left: `${(session.zoneCenter - session.zoneWidth / 2) * 100}%`,
                }}
              />
              <div
                className="bribe-cursor"
                style={{ left: `${cursorNorm * 100}%` }}
              />
            </div>

            {feedback && (
              <div className={`qte-feedback ${feedback.includes('成功') || feedback.includes('点头') ? 'fb-ok' : 'fb-miss'}`}>
                {feedback}
              </div>
            )}

            <div className="modal-footer">
              <button
                className="btn btn-primary btn-lg btn-qte-action"
                disabled={locked}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleConfirmTiming();
                }}
                onClick={handleConfirmTiming}
              >
                暗号确认！（空格 / 轻触任意处）
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

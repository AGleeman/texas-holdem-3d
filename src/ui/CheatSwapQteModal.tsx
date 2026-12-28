import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Card, QteDifficulty, SwapQteSession } from '../engine/types.js';
import { formatCard } from '../engine/pokerEval.js';
import { Card2D } from './Card2D.js';

interface CheatSwapQteModalProps {
  holeCards: Card[];
  session: SwapQteSession | null;
  difficulty: QteDifficulty;
  onStartSwap: (slotIndex: 0 | 1) => void;
  onResolveSwap: (sessionId: string, hitSuccess: boolean, chosenIndex: number) => void;
  onCancel: () => void;
}

export const CheatSwapQteModal: React.FC<CheatSwapQteModalProps> = ({
  holeCards,
  session,
  difficulty,
  onStartSwap,
  onResolveSwap,
  onCancel,
}) => {
  const [cursorNorm, setCursorNorm] = useState(0.5);
  const [locked, setLocked] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [wobbleStyle, setWobbleStyle] = useState<React.CSSProperties>({});

  const cursorRef = useRef(0.02);
  const dirRef = useRef(1);
  const lockedRef = useRef(false);
  const rafRef = useRef(0);
  const lastTsRef = useRef(0);

  useEffect(() => {
    setLocked(false);
    lockedRef.current = false;
    setFeedback(null);
    cursorRef.current = 0.04;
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
        const speed = 0.42 * d.speedMultiplier;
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
        const sx = d.swayPx > 0 ? Math.sin(t * 2.8) * d.swayPx : 0;
        const rot = d.rotateDeg > 0 ? Math.sin(t * 2.1) * d.rotateDeg : 0;

        // Zero blur / zero flicker so cards remain 100% crisp and readable
        setWobbleStyle({
          transform: `translate(${(sx + jx).toFixed(1)}px, ${jy.toFixed(1)}px) rotate(${rot.toFixed(2)}deg)`,
        });
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [session]);

  const handleCut = useCallback(() => {
    if (!session || lockedRef.current) return;
    lockedRef.current = true;
    setLocked(true);

    const n = session.candidates.length;
    const pos = cursorRef.current;
    const idx = Math.max(0, Math.min(n - 1, Math.floor(pos * n)));
    const localPos = pos * n - idx;
    const halfSweet = session.difficulty.sweetSpotRatio / 2;
    const exactHit = Math.abs(localPos - 0.5) <= halfSweet;

    let finalIdx = idx;
    if (exactHit) {
      setFeedback(`精准手切！换入 ${formatCard(session.candidates[finalIdx])}`);
    } else {
      const slipDir = localPos < 0.5 ? -1 : 1;
      finalIdx = n > 1 ? (idx + slipDir + n) % n : 0;
      setFeedback(`手滑切偏！换成了旁边的 ${formatCard(session.candidates[finalIdx])}`);
    }

    window.setTimeout(() => {
      // No "miss = nothing swapped" punishment: always swap into either target or adjacent card
      onResolveSwap(session.sessionId, true, finalIdx);
    }, 520);
  }, [session, onResolveSwap]);

  useEffect(() => {
    if (!session) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        handleCut();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [session, handleCut]);

  return (
    <div className="modal-backdrop">
      <div className="modal-card modal-xl">
        <div className="modal-header">
          <h2>暗中换牌 QTE</h2>
          {!session && (
            <button className="modal-close" onClick={onCancel}>×</button>
          )}
        </div>

        {!session ? (
          <div className="qte-step-pick">
            <p className="qte-desc">
              选择要调换的一张底牌，进入 QTE 后电脑按 <strong>空格键</strong>、手机<strong>轻触任意轨道区域</strong>切牌。
            </p>
            <div className="qte-diff-badges">
              <span>缺损部位：{difficulty.missingCount}/7</span>
              <span>速度：{difficulty.speedMultiplier.toFixed(2)}×</span>
              <span>绿区：{Math.round(difficulty.sweetSpotRatio * 100)}%</span>
              {difficulty.jitterPx > 0 && <span className="warn-badge">抖动 {difficulty.jitterPx}px</span>}
              {difficulty.swayPx > 0 && <span className="warn-badge">晃动 {difficulty.swayPx}px</span>}
              {difficulty.rotateDeg > 0 && <span className="warn-badge">旋转 {difficulty.rotateDeg}°</span>}
            </div>
            <div className="pick-hole-row">
              {holeCards.map((card, idx) => (
                <button
                  key={card.id}
                  className="pick-hole-btn"
                  onClick={() => onStartSwap(idx === 1 ? 1 : 0)}
                >
                  <Card2D card={card} size="lg" />
                  <span>替换底牌 #{idx + 1}</span>
                </button>
              ))}
            </div>
            <div className="modal-footer">
              <button className="btn btn-ghost" onClick={onCancel}>取消</button>
            </div>
          </div>
        ) : (
          <div
            className="qte-run-wrap qte-tap-zone"
            onPointerDown={(e) => {
              e.preventDefault();
              handleCut();
            }}
          >
            <p className="qte-desc">
              切中<strong>绿色中心区</strong>换入该牌；切偏到两侧<strong>橙色区</strong>会手滑换成相邻的牌（不会空切）。
              电脑按 <code>空格键</code>，手机<strong>轻触任意位置</strong>手切！
            </p>

            <div className="swap-track-outer" style={wobbleStyle}>
              <div className="swap-track-cards">
                {session.candidates.map((card, idx) => {
                  const sweetWidthPct = session.difficulty.sweetSpotRatio * 100;
                  return (
                    <div key={card.id} className="swap-slot">
                      <Card2D card={card} size="sm" />
                      <div className="swap-slot-bar">
                        <div
                          className="swap-slot-sweet"
                          style={{ width: `${sweetWidthPct}%`, left: `${(100 - sweetWidthPct) / 2}%` }}
                        />
                      </div>
                      <span className="swap-slot-idx">#{idx + 1}</span>
                    </div>
                  );
                })}
              </div>

              <div
                className="swap-cursor"
                style={{ left: `${cursorNorm * 100}%` }}
              />
            </div>

            {feedback && (
              <div className={`qte-feedback ${feedback.includes('精准') ? 'fb-ok' : 'fb-slip'}`}>
                {feedback}
              </div>
            )}

            <div className="modal-footer">
              <button
                className="btn btn-primary btn-lg btn-qte-action"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCut();
                }}
                onClick={handleCut}
                disabled={locked}
              >
                手切！（空格 / 轻触任意处）
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

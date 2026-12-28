import React, { useEffect, useState } from 'react';

export type IntroPhase = 'devil_ask' | 'branding' | 'entering';

export interface DevilIntroOverlayProps {
  phase: IntroPhase;
  playerName: string;
  seatNumber: number | null;
  onConfirm: () => void;
  onDecline: () => void;
  onSkip: () => void;
}

const SPARKS = [
  { left: '12%', delay: '0s', dur: '3.4s', size: 4 },
  { left: '24%', delay: '0.7s', dur: '4.1s', size: 3 },
  { left: '36%', delay: '1.3s', dur: '3.2s', size: 5 },
  { left: '48%', delay: '0.3s', dur: '3.8s', size: 3 },
  { left: '61%', delay: '1.1s', dur: '4.3s', size: 4 },
  { left: '72%', delay: '0.5s', dur: '3.5s', size: 5 },
  { left: '84%', delay: '1.6s', dur: '3.9s', size: 3 },
  { left: '91%', delay: '0.9s', dur: '4.0s', size: 4 },
];

export const DevilIntroOverlay: React.FC<DevilIntroOverlayProps> = ({
  phase,
  playerName,
  seatNumber,
  onConfirm,
  onDecline,
  onSkip,
}) => {
  const [visibleLines, setVisibleLines] = useState(1);

  useEffect(() => {
    if (phase !== 'devil_ask') return;
    setVisibleLines(1);
    const t1 = window.setTimeout(() => setVisibleLines(2), 950);
    const t2 = window.setTimeout(() => setVisibleLines(3), 2100);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [phase]);

  const lines = [
    `「欢迎推开这扇门，${playerName}……你确定要参加这场德州扑克赌局吗？」`,
    '「哦，没关系的。只要稍微牺牲你身体的一部分，你就可以继续游戏。」',
    '「来吧……希望你还能活着走出来。」',
  ];

  const brandText = seatNumber !== null ? `#${seatNumber}` : phase === 'branding' ? '...' : '观战';
  const brandSub =
    seatNumber !== null
      ? `席位烙印 · NO.${seatNumber}`
      : phase === 'branding'
      ? '正在烙印席位'
      : '席位烙印 · 观战席';
  const enterLabel = seatNumber !== null ? `#${seatNumber} 号座位` : '牌桌';

  return (
    <div
      className={`devil-intro-overlay phase-${phase}`}
      role="dialog"
      aria-modal="true"
      aria-label="魔鬼迎门开场"
    >
      <button type="button" className="intro-skip-btn" onClick={onSkip}>
        跳过动画 ⏭
      </button>

      {/* Rising ember sparks */}
      {phase !== 'entering' && (
        <div className="intro-sparks" aria-hidden="true">
          {SPARKS.map((sp, i) => (
            <span
              key={i}
              className="intro-spark"
              style={{
                left: sp.left,
                animationDelay: sp.delay,
                animationDuration: sp.dur,
                width: sp.size,
                height: sp.size,
              }}
            />
          ))}
        </div>
      )}

      {/* Stage 1: Devil greets the player at the door */}
      {phase === 'devil_ask' && (
        <div className="intro-stage intro-devil-stage">
          <div className="intro-archway" aria-hidden="true">
            <div className="intro-arch-glow" />
            <svg className="devil-svg" viewBox="0 0 320 260" fill="none">
              <defs>
                <radialGradient id="devilEyeGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#fef08a" />
                  <stop offset="45%" stopColor="#f97316" />
                  <stop offset="100%" stopColor="#dc2626" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="devilBodyGrad" x1="160" y1="20" x2="160" y2="250" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#2a0a0d" />
                  <stop offset="100%" stopColor="#090306" />
                </linearGradient>
                <linearGradient id="cardEdgeGlow" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fbbf24" />
                  <stop offset="100%" stopColor="#ef4444" />
                </linearGradient>
              </defs>

              {/* Soft aura halo */}
              <circle cx="160" cy="118" r="92" fill="#991b1b" opacity="0.24" />

              {/* Curved horns */}
              <path
                d="M114 82 C88 64, 72 34, 88 14 C94 34, 108 50, 128 62 Z"
                fill="url(#devilBodyGrad)"
                stroke="#dc2626"
                strokeWidth="2"
              />
              <path
                d="M206 82 C232 64, 248 34, 232 14 C226 34, 212 50, 192 62 Z"
                fill="url(#devilBodyGrad)"
                stroke="#dc2626"
                strokeWidth="2"
              />

              {/* Shoulders / cloak silhouette */}
              <path
                d="M42 252 C56 184, 96 154, 160 150 C224 154, 264 184, 278 252 Z"
                fill="url(#devilBodyGrad)"
                stroke="#7f1d1d"
                strokeWidth="2"
              />
              {/* Collar */}
              <path
                d="M118 158 L160 198 L202 158"
                stroke="#f59e0b"
                strokeWidth="2"
                opacity="0.7"
              />

              {/* Head */}
              <path
                d="M112 96 C112 62, 134 48, 160 48 C186 48, 208 62, 208 96 C208 134, 186 158, 160 162 C134 158, 112 134, 112 96 Z"
                fill="url(#devilBodyGrad)"
                stroke="#b91c1c"
                strokeWidth="2.2"
              />

              {/* Glowing eyes */}
              <ellipse cx="137" cy="100" rx="18" ry="12" fill="url(#devilEyeGlow)" opacity="0.7" />
              <ellipse cx="183" cy="100" rx="18" ry="12" fill="url(#devilEyeGlow)" opacity="0.7" />
              <path d="M124 98 L149 103 L143 108 L127 104 Z" fill="#fde047" />
              <path d="M196 98 L171 103 L177 108 L193 104 Z" fill="#fde047" />

              {/* Sly grin */}
              <path
                d="M134 128 Q160 144 186 128"
                stroke="#f59e0b"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
              <path
                d="M139 131 Q160 140 181 131"
                stroke="#fef08a"
                strokeWidth="1.1"
                strokeDasharray="3 5"
                fill="none"
                opacity="0.85"
              />

              {/* Fan of glowing playing cards */}
              <g transform="translate(216 188) rotate(-14)">
                <rect x="-18" y="-30" width="36" height="52" rx="4" fill="#1c0d11" stroke="url(#cardEdgeGlow)" strokeWidth="2" />
                <text x="0" y="3" textAnchor="middle" fill="#fbbf24" fontSize="22" fontWeight="900">♠</text>
              </g>
              <g transform="translate(238 192) rotate(10)">
                <rect x="-18" y="-30" width="36" height="52" rx="4" fill="#1f0a0e" stroke="url(#cardEdgeGlow)" strokeWidth="2" />
                <text x="0" y="3" textAnchor="middle" fill="#ef4444" fontSize="22" fontWeight="900">♥</text>
              </g>
              <g transform="translate(82 192) rotate(-12)">
                <rect x="-18" y="-30" width="36" height="52" rx="4" fill="#1c0d11" stroke="url(#cardEdgeGlow)" strokeWidth="2" />
                <text x="0" y="3" textAnchor="middle" fill="#fbbf24" fontSize="22" fontWeight="900">♦</text>
              </g>
            </svg>
          </div>

          <div
            className="intro-dialog-box"
            onClick={() => setVisibleLines(3)}
            title="点击显示全部台词"
          >
            <div className="intro-speaker">门后的魔鬼</div>
            <div className="intro-lines">
              {lines.map((text, idx) => (
                <p
                  key={idx}
                  className={`intro-line ${idx < visibleLines ? 'is-visible' : ''}`}
                >
                  {text}
                </p>
              ))}
            </div>
            <div className="intro-actions">
              <button type="button" className="btn btn-gold btn-lg intro-btn" onClick={onConfirm}>
                确认参加，接受烙印
              </button>
              <button type="button" className="btn btn-ghost intro-btn" onClick={onDecline}>
                转身离开
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stage 2: Seat number brand mark */}
      {phase === 'branding' && (
        <div className="intro-stage intro-brand-stage">
          <div className="intro-brand-flash" aria-hidden="true" />
          <div className="brand-seal-wrap">
            <svg className="brand-seal-svg" viewBox="0 0 260 260" fill="none" aria-hidden="true">
              <circle cx="130" cy="130" r="116" stroke="#ef4444" strokeWidth="3" strokeDasharray="10 8" opacity="0.85" />
              <circle cx="130" cy="130" r="98" stroke="#f59e0b" strokeWidth="4.5" />
              <circle cx="130" cy="130" r="84" stroke="#fca5a5" strokeWidth="1.5" opacity="0.7" />
              <text x="130" y="34" textAnchor="middle" fill="#fbbf24" fontSize="18">♠</text>
              <text x="130" y="238" textAnchor="middle" fill="#ef4444" fontSize="18">♥</text>
              <text x="26" y="136" textAnchor="middle" fill="#ef4444" fontSize="18">♦</text>
              <text x="234" y="136" textAnchor="middle" fill="#fbbf24" fontSize="18">♣</text>
            </svg>
            <div className="brand-seal-center">
              <div className="brand-seal-number">{brandText}</div>
              <div className="brand-seal-sub">{brandSub}</div>
            </div>
          </div>
          <div className="intro-brand-caption">
            「契约已成。你的席位烙印是 {seatNumber !== null ? `#${seatNumber} 号` : '观战席'}……入座吧。」
          </div>
        </div>
      )}

      {/* Stage 3: Double doors swing open onto 3D poker table walk-in */}
      {phase === 'entering' && (
        <div className="intro-doors" aria-hidden="true">
          <div className="intro-door intro-door-left">
            <span className="intro-door-glyph">♠</span>
          </div>
          <div className="intro-door intro-door-right">
            <span className="intro-door-glyph">♥</span>
          </div>
          <div className="intro-entering-banner">
            推门入场 · 正在前往 {enterLabel}...
          </div>
        </div>
      )}
    </div>
  );
};

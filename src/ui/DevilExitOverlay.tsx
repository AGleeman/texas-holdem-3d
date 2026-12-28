import React, { useEffect, useState } from 'react';

export interface DevilExitData {
  playerName: string;
  seatNumber: number;
  netProfit: number;
  chips: number;
  dead: boolean;
  beheaded: boolean;
}

export interface DevilExitOverlayProps {
  data: DevilExitData;
  onFinish: () => void;
}

const EXIT_SPARKS = [
  { left: '16%', delay: '0s', dur: '3.2s', size: 4 },
  { left: '30%', delay: '0.6s', dur: '3.8s', size: 3 },
  { left: '44%', delay: '1.1s', dur: '3.4s', size: 5 },
  { left: '58%', delay: '0.4s', dur: '4.0s', size: 4 },
  { left: '72%', delay: '0.9s', dur: '3.5s', size: 3 },
  { left: '85%', delay: '1.4s', dur: '3.9s', size: 5 },
];

export const DevilExitOverlay: React.FC<DevilExitOverlayProps> = ({ data, onFinish }) => {
  const [absorbed, setAbsorbed] = useState(false);

  useEffect(() => {
    setAbsorbed(false);
    const t = window.setTimeout(() => setAbsorbed(true), 1950);
    return () => window.clearTimeout(t);
  }, [data]);

  const { playerName, seatNumber, netProfit, chips, dead, beheaded } = data;
  const line = beheaded
    ? `「#${seatNumber} 号 ${playerName}，连头都输掉了……你的灵魂，我就不客气地收下了。」`
    : dead || chips <= 0
    ? `「#${seatNumber} 号 ${playerName}，筹码归零，净亏 ${Math.abs(netProfit)}……愿赌服输，把你的灵魂留下吧。」`
    : netProfit < 0
    ? `「想就这么逃走吗，#${seatNumber} 号 ${playerName}？你还水下 ${netProfit} 呢……没有盈利，你的灵魂归我了。」`
    : `「一分没赢就想转身离开？契约可不是这么写的，#${seatNumber} 号 ${playerName}……没有盈利，交出你的灵魂吧！」`;

  const profitText = netProfit > 0 ? `+${netProfit}` : `${netProfit}`;

  return (
    <div
      className={`devil-exit-overlay ${absorbed ? 'is-absorbed' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="魔鬼收走灵魂"
    >
      <button type="button" className="intro-skip-btn" onClick={onFinish}>
        跳过动画 ⏭
      </button>

      <div className="intro-sparks" aria-hidden="true">
        {EXIT_SPARKS.map((sp, i) => (
          <span
            key={i}
            className="intro-spark exit-spark-violet"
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

      <div className="exit-devil-stage">
        <div className="exit-scene-art" aria-hidden="true">
          <div className="exit-soul-beam" />
          <svg className="exit-devil-svg" viewBox="0 0 340 210" fill="none">
            <defs>
              <linearGradient id="exitBodyGrad" x1="170" y1="10" x2="170" y2="200" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#2e0a1a" />
                <stop offset="100%" stopColor="#09030a" />
              </linearGradient>
              <radialGradient id="exitEyeGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="50%" stopColor="#ef4444" />
                <stop offset="100%" stopColor="#7e22ce" stopOpacity="0" />
              </radialGradient>
            </defs>

            <ellipse cx="170" cy="100" rx="120" ry="72" fill="#581c87" opacity="0.28" />

            {/* Outstretched claws */}
            <path
              d="M95 130 C64 148, 44 176, 38 198 C56 184, 72 172, 92 162 M54 198 L72 168 M72 200 L88 172"
              stroke="#c084fc"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            <path
              d="M245 130 C276 148, 296 176, 302 198 C284 184, 268 172, 248 162 M286 198 L268 168 M268 200 L252 172"
              stroke="#c084fc"
              strokeWidth="3.2"
              strokeLinecap="round"
            />

            {/* Curved horns */}
            <path
              d="M126 68 C100 50, 84 22, 102 6 C108 24, 122 38, 140 50 Z"
              fill="url(#exitBodyGrad)"
              stroke="#ef4444"
              strokeWidth="2"
            />
            <path
              d="M214 68 C240 50, 256 22, 238 6 C232 24, 218 38, 200 50 Z"
              fill="url(#exitBodyGrad)"
              stroke="#ef4444"
              strokeWidth="2"
            />

            {/* Shoulders & cloak */}
            <path
              d="M72 198 C86 138, 120 118, 170 116 C220 118, 254 138, 268 198 Z"
              fill="url(#exitBodyGrad)"
              stroke="#7e22ce"
              strokeWidth="2"
            />

            {/* Head */}
            <path
              d="M126 78 C126 48, 146 36, 170 36 C194 36, 214 48, 214 78 C214 112, 194 130, 170 134 C146 130, 126 112, 126 78 Z"
              fill="url(#exitBodyGrad)"
              stroke="#dc2626"
              strokeWidth="2.2"
            />

            {/* Eyes */}
            <ellipse cx="149" cy="80" rx="18" ry="12" fill="url(#exitEyeGlow)" opacity="0.85" />
            <ellipse cx="191" cy="80" rx="18" ry="12" fill="url(#exitEyeGlow)" opacity="0.85" />
            <path d="M136 78 L161 83 L154 88 L139 84 Z" fill="#fef08a" />
            <path d="M204 78 L179 83 L186 88 L201 84 Z" fill="#fef08a" />

            {/* Open devouring grin */}
            <path
              d="M144 106 Q170 124 196 106 Q170 112 144 106 Z"
              fill="#0f0412"
              stroke="#f59e0b"
              strokeWidth="2"
            />
          </svg>

          {/* Rising blue soul orb drawn up from the cracked brand seal */}
          <div className="exit-soul-orb">
            <span className="exit-soul-core" />
          </div>

          <div className="exit-brand-cracked">
            <svg viewBox="0 0 120 120" className="exit-crack-svg">
              <circle cx="60" cy="60" r="52" stroke="#ef4444" strokeWidth="3" strokeDasharray="8 6" opacity="0.7" />
              <circle cx="60" cy="60" r="42" stroke="#a855f7" strokeWidth="2.5" opacity="0.85" />
              <path d="M36 26 L56 54 L46 66 L74 96" stroke="#c084fc" strokeWidth="2.2" fill="none" opacity="0.9" />
            </svg>
            <span className="exit-brand-num">#{seatNumber}</span>
          </div>
        </div>

        <div className="exit-verdict-box">
          <div className="exit-verdict-stamp">灵魂已被魔鬼收走</div>
          <p className="exit-verdict-line">{line}</p>
          <div className="exit-verdict-meta">
            烙印 <strong>#{seatNumber}</strong> · 最终筹码 <strong className="gold-text">{chips}</strong> · 净盈亏{' '}
            <strong className={netProfit < 0 ? 'profit-down' : 'profit-even'}>{profitText}</strong>
          </div>
          <div className="exit-verdict-actions">
            <button type="button" className="btn btn-gold btn-lg intro-btn" onClick={onFinish}>
              接受命运 · 返回大厅
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

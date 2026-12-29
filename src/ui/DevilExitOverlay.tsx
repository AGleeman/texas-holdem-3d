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

export const DevilExitOverlay: React.FC<DevilExitOverlayProps> = ({ data, onFinish }) => {
  const [stage, setStage] = useState<'bonk' | 'sacked' | 'dragged'>('bonk');

  useEffect(() => {
    setStage('bonk');
    const t1 = window.setTimeout(() => setStage('sacked'), 1100);
    const t2 = window.setTimeout(() => setStage('dragged'), 2300);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [data]);

  const { playerName, seatNumber, netProfit, chips, dead, beheaded } = data;
  const line = beheaded
    ? `「#${seatNumber} 号 ${playerName}，连头都输掉了，保镖只能把你装进麻袋一棍子敲晕拖走啦！」`
    : dead || chips <= 0
    ? `「#${seatNumber} 号 ${playerName} 输光了筹码（净亏 ${Math.abs(netProfit)}），保镖提着麻袋和木棍来了——砰！打晕拖走！」`
    : `「#${seatNumber} 号 ${playerName} 还没赢钱就想溜（水下 ${netProfit}）？保安大叔举起木棍：砰！装进麻袋打包带走！」`;

  const profitText = netProfit > 0 ? `+${netProfit}` : `${netProfit}`;

  return (
    <div
      className={`devil-exit-overlay sack-exit-overlay stage-${stage}`}
      role="dialog"
      aria-modal="true"
      aria-label="输钱装进麻袋打晕带走"
    >
      <button type="button" className="intro-skip-btn" onClick={onFinish}>
        跳过动画 ⏭
      </button>

      <div className="sack-exit-stage">
        <div className="sack-scene-art" aria-hidden="true">
          <svg className="sack-svg" viewBox="0 0 360 190" fill="none">
            {/* Ground shadow */}
            <ellipse cx="180" cy="166" rx="110" ry="12" fill="rgba(0,0,0,0.45)" />

            {/* Phase 1: Stickman + bonking wooden club + BONK stars */}
            <g className="sack-bonk-group">
              {/* Stickman standing dazed */}
              <circle cx="170" cy="74" r="22" fill="#f8fafc" stroke="#1e293b" strokeWidth="3" />
              {/* Dizzy spiral eyes */}
              <text x="159" y="79" fill="#0f172a" fontSize="13" fontWeight="bold">@</text>
              <text x="171" y="79" fill="#0f172a" fontSize="13" fontWeight="bold">@</text>
              <line x1="170" y1="96" x2="170" y2="138" stroke="#f8fafc" strokeWidth="8" strokeLinecap="round" />
              <line x1="170" y1="108" x2="144" y2="124" stroke="#f8fafc" strokeWidth="6" strokeLinecap="round" />
              <line x1="170" y1="108" x2="196" y2="124" stroke="#f8fafc" strokeWidth="6" strokeLinecap="round" />
              <line x1="170" y1="138" x2="152" y2="164" stroke="#f8fafc" strokeWidth="6" strokeLinecap="round" />
              <line x1="170" y1="138" x2="188" y2="164" stroke="#f8fafc" strokeWidth="6" strokeLinecap="round" />

              {/* Cartoon wooden club swinging down */}
              <g className="sack-club">
                <rect x="206" y="20" width="22" height="72" rx="10" transform="rotate(38 217 56)" fill="#92400e" stroke="#451a03" strokeWidth="3" />
                <circle cx="204" cy="40" r="6" fill="#78350f" />
              </g>

              {/* BONK comic burst */}
              <g className="sack-bonk-burst">
                <polygon
                  points="170,18 178,34 196,28 184,42 200,52 181,52 178,68 168,54 150,62 158,46 142,36 160,36"
                  fill="#facc15"
                  stroke="#dc2626"
                  strokeWidth="2.5"
                />
                <text x="148" y="49" fill="#991b1b" fontSize="14" fontWeight="900">BONK!</text>
              </g>
            </g>

            {/* Phase 2 & 3: Tied burlap sack wobbling and being whisked away by getaway car */}
            <g className="sack-bag-group">
              {/* Getaway car visible in phase 3 */}
              <g className="sack-getaway-car">
                <rect x="242" y="114" width="96" height="36" rx="8" fill="#dc2626" stroke="#7f1d1d" strokeWidth="2.5" />
                <path d="M256 114 L270 92 H316 L332 114 Z" fill="#ef4444" stroke="#7f1d1d" strokeWidth="2.5" />
                <rect x="272" y="96" width="22" height="14" rx="2" fill="#bae6fd" />
                <rect x="298" y="96" width="18" height="14" rx="2" fill="#bae6fd" />
                <circle cx="264" cy="152" r="11" fill="#0f172a" stroke="#94a3b8" strokeWidth="2.5" />
                <circle cx="316" cy="152" r="11" fill="#0f172a" stroke="#94a3b8" strokeWidth="2.5" />
                <circle cx="337" cy="128" r="4.5" fill="#fef08a" />
              </g>
              {/* Drag rope */}
              <path d="M214 114 Q232 118 244 126" stroke="#d6d3d1" strokeWidth="4" strokeDasharray="5 3" />
              {/* Burlap sack body */}
              <path
                d="M148 80 C122 102, 118 158, 175 162 C232 166, 232 108, 206 80 L216 58 L190 68 L176 54 L164 68 L140 58 Z"
                fill="#b4834e"
                stroke="#6b4423"
                strokeWidth="3.5"
                strokeLinejoin="round"
              />
              {/* Rope tie */}
              <ellipse cx="177" cy="79" rx="30" ry="6" fill="#78350f" stroke="#451a03" strokeWidth="2" />
              {/* Patch */}
              <rect x="164" y="114" width="26" height="22" rx="4" fill="#d6a56e" stroke="#6b4423" strokeWidth="2" />
              <text x="168" y="130" fill="#451a03" fontSize="12" fontWeight="bold">#{seatNumber}</text>
              {/* Orbiting dizzy stars */}
              <text x="132" y="46" fill="#fde047" fontSize="18">★</text>
              <text x="206" y="42" fill="#facc15" fontSize="16">✦</text>
              <text x="168" y="34" fill="#fef08a" fontSize="14">★</text>
              {/* Cartoon dust puffs */}
              <circle cx="106" cy="154" r="11" fill="rgba(226,232,240,0.45)" />
              <circle cx="88" cy="158" r="8" fill="rgba(226,232,240,0.35)" />
            </g>
          </svg>
        </div>

        <div className="exit-verdict-box sack-verdict-box">
          <div className="exit-verdict-stamp sack-verdict-stamp">
            装进麻袋 · 棍子打晕带走！
          </div>
          <p className="exit-verdict-line">{line}</p>
          <p className="sack-spirit-tip">
            酒保悄悄塞给你一张纸条：下次入座将免费赠送一杯烈酒（可能会为这场牌局加一点好运）……
          </p>
          <div className="exit-verdict-meta">
            座位 <strong>#{seatNumber}</strong> · 最终筹码 <strong className="gold-text">{chips}</strong> · 净盈亏{' '}
            <strong className={netProfit < 0 ? 'profit-down' : 'profit-even'}>{profitText}</strong>
          </div>
          <div className="exit-verdict-actions">
            <button type="button" className="btn btn-gold btn-lg intro-btn" onClick={onFinish}>
              爬出麻袋 · 返回大厅
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

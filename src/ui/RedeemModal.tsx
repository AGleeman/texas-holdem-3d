import React from 'react';
import type { BodyPartKey, RedeemablePartInfo } from '../engine/types.js';

interface RedeemModalProps {
  chips: number;
  parts: RedeemablePartInfo[];
  onRedeem: (part: BodyPartKey) => void;
  onClose: () => void;
}

export const RedeemModal: React.FC<RedeemModalProps> = ({
  chips,
  parts,
  onRedeem,
  onClose,
}) => {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>赎回身体部位</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <p className="qte-desc">
          你可以自由选择赎回任意缺失的身体部位（当前筹码：<strong className="gold-text">{chips}</strong>，赎回后至少需保留 1 筹码）。
        </p>

        {parts.length === 0 ? (
          <div className="lobby-empty">所有身体部位均完好，无需赎回。</div>
        ) : (
          <div className="redeem-list">
            {parts.map((item) => {
              const affordable = chips > item.cost;
              return (
                <div key={item.part} className="redeem-card">
                  <div className="redeem-info">
                    <div className="redeem-title">{item.label}</div>
                    <div className="redeem-effect">{item.effectText}</div>
                  </div>
                  <button
                    className={`btn btn-sm ${affordable ? 'btn-redeem' : 'btn-ghost'}`}
                    disabled={!affordable}
                    onClick={() => onRedeem(item.part)}
                  >
                    {affordable ? `赎回 (-${item.cost})` : `需 ${item.cost + 1}+`}
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <div className="modal-footer">
          <button className="btn btn-secondary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
};

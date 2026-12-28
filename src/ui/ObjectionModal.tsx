import React, { useState } from 'react';
import type { ClientSeatView } from '../engine/types.js';
import { BODY_PART_LABELS, BODY_PART_SEQUENCE, HOLD_POSE_LABELS } from '../engine/bodyParts.js';

interface ObjectionModalProps {
  seats: Array<ClientSeatView | null>;
  bigBlind: number;
  onAccuse: (targetSeatIndex: number) => void;
  onClose: () => void;
}

export const ObjectionModal: React.FC<ObjectionModalProps> = ({
  seats,
  bigBlind,
  onAccuse,
  onClose,
}) => {
  const [selectedSeat, setSelectedSeat] = useState<number | null>(null);
  const candidates = seats.filter((s): s is ClientSeatView => s !== null && !s.isSelf && !s.dead);
  const penalty = bigBlind * 2;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>异议 · 编号指认</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>
        <p className="qte-desc">
          请选择存在作弊行为的玩家编号：
          <br />
          指认成功：对方弃牌、赔付 <strong>{penalty}</strong> 筹码并失去下一部位；
          <br />
          指认错误：<strong>你自己将按顺序失去一个身体部位（不扣筹码）</strong>。
        </p>

        <div className="objection-grid">
          {candidates.map((s) => (
            <button
              key={s.seatIndex}
              className={`objection-seat-card ${selectedSeat === s.seatIndex ? 'selected' : ''}`}
              onClick={() => setSelectedSeat(s.seatIndex)}
            >
              <div className="obj-seat-num">#{s.seatIndex + 1}</div>
              <div className="obj-seat-info">
                <div className="obj-seat-name">
                  {s.name} {s.isBot && <span className="bot-tag">AI</span>}
                </div>
                <div className="obj-seat-sub">
                  筹码 {s.chips} · {HOLD_POSE_LABELS[s.holdPose]}
                </div>
                <div className="obj-parts-row">
                  {BODY_PART_SEQUENCE.map((k) => (
                    <span key={k} className={`part-mini ${s.bodyParts[k] ? 'ok' : 'lost'}`}>
                      {BODY_PART_LABELS[k]}
                    </span>
                  ))}
                </div>
              </div>
            </button>
          ))}
        </div>

        <div className="modal-footer">
          <button className="btn btn-ghost" onClick={onClose}>取消</button>
          <button
            className="btn btn-danger btn-lg"
            disabled={selectedSeat === null}
            onClick={() => {
              if (selectedSeat !== null) onAccuse(selectedSeat);
            }}
          >
            {selectedSeat !== null ? `指认 #${selectedSeat + 1} 号` : '请选择玩家编号'}
          </button>
        </div>
      </div>
    </div>
  );
};

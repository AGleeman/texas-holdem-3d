import React, { useEffect } from 'react';
import type { ClientRoomView, ClientSeatView } from '../engine/types.js';
import { BODY_PART_LABELS, BODY_PART_SEQUENCE, getMissingPartKeys } from '../engine/bodyParts.js';

interface ScoreboardModalProps {
  view: ClientRoomView;
  onKickSeat?: (seatIndex: number) => void;
  onClose: () => void;
}

export const ScoreboardModal: React.FC<ScoreboardModalProps> = ({ view, onKickSeat, onClose }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const players = view.seats
    .filter((s): s is ClientSeatView => s !== null)
    .sort((a, b) => {
      if (b.netProfit !== a.netProfit) return b.netProfit - a.netProfit;
      return b.chips - a.chips;
    });

  const aliveCount = players.filter((p) => !p.dead && p.chips > 0).length;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>计分榜（水上 / 水下 &amp; 身体状态）</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="scoreboard-meta">
          <span>第 <strong>{view.handNumber}</strong> 手</span>
          <span>存活 <strong>{aliveCount}</strong>/{players.length}</span>
          <span>当前底池 <strong className="gold-text">{view.pot}</strong></span>
        </div>

        <div className="scoreboard-scroll">
          <table className="scoreboard-table">
            <thead>
              <tr>
                <th>#</th>
                <th>玩家</th>
                <th>状态</th>
                <th>身体部位</th>
                <th>总投入</th>
                <th>当前筹码</th>
                <th>水上 / 水下</th>
                {view.isHost && onKickSeat && <th>操作</th>}
              </tr>
            </thead>
            <tbody>
              {players.map((p) => {
                const missingKeys = getMissingPartKeys(p.bodyParts);
                const remainParts = BODY_PART_SEQUENCE.length - missingKeys.length;
                const buyIn = p.initialChips + p.exchangedChips;
                const profitClass =
                  p.netProfit > 0 ? 'profit-up' : p.netProfit < 0 ? 'profit-down' : 'profit-even';
                const profitLabel =
                  p.netProfit > 0
                    ? `+${p.netProfit} 水上`
                    : p.netProfit < 0
                    ? `${p.netProfit} 水下`
                    : '0 平水';
                return (
                  <tr key={p.seatIndex} className={p.isSelf ? 'row-self' : p.dead ? 'row-dead' : ''}>
                    <td className="col-num">#{p.seatIndex + 1}</td>
                    <td className="col-name">
                      <div>
                        {p.name}
                        {p.playerId === view.hostPlayerId && <span className="host-tag">房主</span>}
                        {p.isSelf && <span className="self-tag">我</span>}
                        {p.isBot && <span className="bot-tag">AI</span>}
                      </div>
                      {p.isSelf && <code className="player-id-mini">{p.playerId}</code>}
                    </td>
                    <td>
                      {!p.isBot && !p.connected ? (
                        <span className="dead-badge">已离线</span>
                      ) : p.parked ? (
                        <span className="parked-badge">留座串桌</span>
                      ) : (
                        <span className={p.dead ? 'dead-badge' : 'alive-badge'}>
                          {p.beheaded ? '已砍头' : p.dead ? '已阵亡' : '存活'}
                        </span>
                      )}
                    </td>
                    <td>
                      {p.beheaded ? (
                        <span className="missing-parts-txt">已砍头</span>
                      ) : missingKeys.length === 0 ? (
                        <span className="ok-parts-txt">完好 (7/7)</span>
                      ) : (
                        <span className="missing-parts-txt">
                          {remainParts}/7 · 缺：{missingKeys.map((k) => BODY_PART_LABELS[k]).join('、')}
                        </span>
                      )}
                    </td>
                    <td>
                      {buyIn}
                      {p.carryoverChips > 0 && (
                        <small className="buyin-sub"> (带入+{p.carryoverChips})</small>
                      )}
                      {p.exchangedChips > 0 && (
                        <small className="buyin-sub"> (洗切+{p.exchangedChips})</small>
                      )}
                    </td>
                    <td className="gold-text"><strong>{p.chips}</strong></td>
                    <td className={profitClass}><strong>{profitLabel}</strong></td>
                    {view.isHost && onKickSeat && (
                      <td>
                        {!p.isSelf && (
                          <button
                            type="button"
                            className="btn btn-danger btn-xs"
                            onClick={() => {
                              if (!p.isBot && p.connected) {
                                const ok = window.confirm(`确定将 #${p.seatIndex + 1} ${p.name} 移出房间吗？`);
                                if (!ok) return;
                              }
                              onKickSeat(p.seatIndex);
                            }}
                          >
                            踢出
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="modal-footer">
          <span className="sb-hint">按 Tab 键或点击「计分榜」随时开关</span>
          <button className="btn btn-primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
};

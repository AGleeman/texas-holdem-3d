import React from 'react';
import type { ParkedRoomSummary } from '../engine/types.js';

interface ParkedRoomsBarProps {
  parkedRooms: ParkedRoomSummary[];
  currentRoomCode: string | null;
  currentRoomCanPark: boolean;
  isLocal: boolean;
  onReturnToRoom: (roomCode: string, parkCurrent: boolean) => void;
  onAbandonParked: (roomCode: string) => void;
}

export const ParkedRoomsBar: React.FC<ParkedRoomsBarProps> = ({
  parkedRooms,
  currentRoomCode,
  currentRoomCanPark,
  isLocal,
  onReturnToRoom,
  onAbandonParked,
}) => {
  const visible = parkedRooms.filter((r) => r.roomCode !== currentRoomCode);
  if (visible.length === 0) return null;

  return (
    <div
      className={`parked-bar-wrap ${currentRoomCode === null ? 'is-lobby' : 'is-ingame'}`}
      role="status"
      aria-live="polite"
    >
      {visible.map((r) => {
        const primaryLabel =
          currentRoomCode === null
            ? `立即回 #${r.roomCode} 出牌`
            : isLocal
            ? `离开单机，回 #${r.roomCode} 出牌`
            : `离开当前房，回 #${r.roomCode} 出牌`;
        return (
          <div
            key={r.roomCode}
            className={`parked-card ${r.isMyTurn ? 'is-urgent' : ''}`}
          >
            <div className="parked-card-text">
              {r.isMyTurn ? (
                <>
                  <strong>轮到你出牌！</strong>
                  「{r.roomName} #{r.roomCode}」第 {r.handNumber} 手 · 底池 {r.pot}（
                  {r.toCall > 0 ? `需跟注 ${r.toCall}` : '可过牌'}）
                </>
              ) : (
                <>
                  <strong>已留座</strong>「{r.roomName} #{r.roomCode}」#{r.seatIndex + 1} 号位 ·{' '}
                  {r.street === 'WAITING'
                    ? '等待开局'
                    : r.currentActorName
                    ? `等待 ${r.currentActorName} 思考中`
                    : `第 ${r.handNumber} 手`}
                </>
              )}
            </div>
            <div className="parked-card-actions">
              <button
                type="button"
                className={`btn btn-xs ${r.isMyTurn ? 'btn-gold' : 'btn-primary'}`}
                onClick={() => onReturnToRoom(r.roomCode, false)}
              >
                {r.isMyTurn ? primaryLabel : '回去'}
              </button>
              {currentRoomCanPark && (
                <button
                  type="button"
                  className="btn btn-park btn-xs"
                  onClick={() => onReturnToRoom(r.roomCode, true)}
                >
                  留座切回
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onAbandonParked(r.roomCode)}
              >
                放弃留座
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
};

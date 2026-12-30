import React, { useEffect, useState } from 'react';
import type { AiCatchLevel, ParkedRoomSummary } from '../engine/types.js';
import type { PublicRoomSummary } from '../net/wsClient.js';

const AI_CATCH_LABELS: Record<AiCatchLevel, string> = {
  low: '低等级',
  medium: '中等级',
  high: '高等级',
};
const AI_CATCH_PRESETS: Array<{ label: string; value: AiCatchLevel }> = [
  { label: '低等级', value: 'low' },
  { label: '中等级', value: 'medium' },
  { label: '高等级', value: 'high' },
];
const CARRYOVER_CAP_PRESETS = [
  { label: '禁止带入', value: 0 },
  { label: '上限 25%', value: 0.25 },
  { label: '上限 50%', value: 0.5 },
  { label: '上限 100%', value: 1 },
];

interface LobbyScreenProps {
  connected: boolean;
  playerId: string;
  carryoverChips?: number;
  walletCoins?: number;
  initialName: string;
  initialRoomCode: string;
  rooms: PublicRoomSummary[];
  parkedRooms?: ParkedRoomSummary[];
  error: string | null;
  onChangePlayerId: (id: string) => void;
  onCopyId: (id: string) => void;
  onOpenHistory: () => void;
  onOpenShop: () => void;
  onOpenSync: () => void;
  onOpenTwitchDemo: () => void;
  onOpenAdmin: () => void;
  onStartLocal: (
    name: string,
    startingChips: number,
    durationMinutes: number,
    autoDeal: boolean,
    turnTimeoutSeconds: number,
    roomName: string,
    aiCatchLevel: AiCatchLevel,
    maxCarryoverRatio: number
  ) => void;
  onCreateRoom: (
    name: string,
    startingChips: number,
    durationMinutes: number,
    autoDeal: boolean,
    turnTimeoutSeconds: number,
    roomName: string,
    aiCatchLevel: AiCatchLevel,
    maxCarryoverRatio: number
  ) => void;
  onJoinRoom: (roomCode: string, name: string) => void;
  onCopyRoomInvite: (roomCode: string, roomName?: string) => void;
  onRefreshRooms: () => void;
  onOpenRules: () => void;
}

const CHIP_PRESETS = [500, 1000, 2000, 5000, 10000];
const DURATION_PRESETS = [
  { label: '30 分钟', value: 30 },
  { label: '1 小时', value: 60 },
  { label: '2 小时', value: 120 },
  { label: '3 小时', value: 180 },
  { label: '不限时', value: 0 },
];
const TURN_TIMEOUT_PRESETS = [
  { label: '15 秒', value: 15 },
  { label: '30 秒', value: 30 },
  { label: '45 秒', value: 45 },
  { label: '60 秒', value: 60 },
  { label: '不限时', value: 0 },
];

function formatRoomRemaining(expiresAt?: number | null): string | null {
  if (!expiresAt) return null;
  const diff = expiresAt - Date.now();
  if (diff <= 0) return '即将封桌';
  const mins = Math.ceil(diff / 60_000);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `剩 ${h}小时${m}分` : `剩 ${h}小时`;
  }
  return `剩 ${mins} 分钟`;
}

export const LobbyScreen: React.FC<LobbyScreenProps> = ({
  connected,
  playerId,
  carryoverChips = 0,
  walletCoins = 0,
  initialName,
  initialRoomCode,
  rooms,
  parkedRooms = [],
  error,
  onChangePlayerId,
  onCopyId,
  onOpenHistory,
  onOpenShop,
  onOpenSync,
  onOpenTwitchDemo,
  onOpenAdmin,
  onStartLocal,
  onCreateRoom,
  onJoinRoom,
  onCopyRoomInvite,
  onRefreshRooms,
  onOpenRules,
}) => {
  const [name, setName] = useState(initialName || '火柴人玩家');
  const [roomName, setRoomName] = useState('');
  const [chipsText, setChipsText] = useState('1000');
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [autoDeal, setAutoDeal] = useState(true);
  const [turnTimeoutSeconds, setTurnTimeoutSeconds] = useState(30);
  const [aiCatchLevel, setAiCatchLevel] = useState<AiCatchLevel>('medium');
  const [maxCarryoverRatio, setMaxCarryoverRatio] = useState(0.5);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [editingId, setEditingId] = useState(false);
  const [idDraft, setIdDraft] = useState(playerId);

  useEffect(() => {
    if (initialName) setName(initialName);
  }, [initialName]);

  const validName = name.trim() || '火柴人玩家';
  const validRoomName = roomName.trim().slice(0, 20);
  const parsedChips = Math.floor(Number(chipsText));
  const safeChips = Number.isFinite(parsedChips) && parsedChips >= 100 ? Math.min(100000, parsedChips) : 1000;
  const previewSb = Math.max(1, Math.round(safeChips / 100));
  const previewBb = previewSb * 2;

  return (
    <div className="lobby-backdrop">
      <div className="lobby-card">
        <div className="lobby-header">
          <div className="lobby-badge">2–10 人 3D 多人联机</div>
          <h1>德州扑克</h1>
          <p className="lobby-subtitle">
            2–10 人 3D 多人联机德州扑克 · 道具互动与酒吧桌
          </p>
        </div>

        <div className="lobby-status-row">
          <span className={`conn-pill ${connected ? 'conn-ok' : 'conn-wait'}`}>
            {connected ? '多人服务器已连接' : '正在连接多人服务器…（离线时可先单人练习）'}
          </span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-gold btn-sm" onClick={onOpenShop}>
              赢家商店{walletCoins > 0 ? ` (${walletCoins})` : ''}
            </button>
            <button className="btn btn-cheat btn-sm" onClick={onOpenTwitchDemo}>
              出千演示
            </button>
            <button className="btn btn-secondary btn-sm" onClick={onOpenHistory}>
              历史战绩
            </button>
            <button className="btn btn-ghost btn-sm" onClick={onOpenRules}>
              玩法说明
            </button>
            <button className="btn btn-gold btn-xs" onClick={onOpenAdmin}>
              服主管理
            </button>
          </div>
        </div>

        <div className="lobby-id-strip">
          {!editingId ? (
            <>
              <span className="lobby-id-label">专属 ID（仅自己可见）</span>
              <code className="player-id-code">{playerId}</code>
              {carryoverChips > 0 && (
                <span className="carryover-pill">可带入赢余 +{carryoverChips}</span>
              )}
              {walletCoins > 0 && (
                <span className="wallet-pill">赢家币 {walletCoins}</span>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => onCopyId(playerId)}
              >
                复制
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => {
                  setIdDraft('');
                  setEditingId(true);
                }}
              >
                跨端登录
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={onOpenSync}
              >
                同步 / 合并
              </button>
            </>
          ) : (
            <form
              className="lobby-id-form"
              onSubmit={(e) => {
                e.preventDefault();
                onChangePlayerId(idDraft);
                setEditingId(false);
              }}
            >
              <input
                type="text"
                maxLength={24}
                value={idDraft}
                onChange={(e) => setIdDraft(e.target.value.toUpperCase())}
                placeholder="如 TX-XXXXXX"
              />
              <button type="submit" className="btn btn-primary btn-xs">保存</button>
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={() => setEditingId(false)}
              >
                取消
              </button>
            </form>
          )}
        </div>

        {error && <div className="lobby-error">{error}</div>}

        <div className="lobby-form">
          <label className="field-label">
            你的昵称
            <input
              type="text"
              maxLength={14}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="输入昵称"
            />
          </label>

          <label className="field-label">
            自定义房间名（选填，留空自动生成）
            <input
              type="text"
              maxLength={20}
              value={roomName}
              onChange={(e) => setRoomName(e.target.value)}
              placeholder="如：周五深夜德州局"
            />
          </label>

          <div className="field-label">
            开局初始筹码（多人与练习通用，默认盲注 {previewSb}/{previewBb}）
            <div className="chip-preset-row">
              {CHIP_PRESETS.map((val) => (
                <button
                  key={val}
                  type="button"
                  className={`btn btn-xs ${safeChips === val ? 'btn-gold' : 'btn-ghost'}`}
                  onClick={() => setChipsText(String(val))}
                >
                  {val}
                </button>
              ))}
              <input
                type="number"
                className="chip-custom-input"
                min={100}
                max={100000}
                step={100}
                value={chipsText}
                onChange={(e) => setChipsText(e.target.value)}
                onBlur={() => setChipsText(String(safeChips))}
                placeholder="自定义"
              />
            </div>
          </div>

          <div className="field-label">
            牌局持续时间（小时制大厅 · 到点自动封桌）
            <div className="duration-preset-row">
              {DURATION_PRESETS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`btn btn-xs ${durationMinutes === opt.value ? 'btn-gold' : 'btn-ghost'}`}
                  onClick={() => setDurationMinutes(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <label className="check-label" style={{ marginTop: 4 }}>
              <input
                type="checkbox"
                checked={autoDeal}
                onChange={(e) => setAutoDeal(e.target.checked)}
              />
              人齐荷官自动发牌（开局满 2 人免手动点开始）
            </label>
          </div>

          <div className="field-label">
            出牌时间限制（超时自动过牌或弃牌 · 人数不足/无人时不计时）
            <div className="duration-preset-row">
              {TURN_TIMEOUT_PRESETS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`btn btn-xs ${turnTimeoutSeconds === opt.value ? 'btn-gold' : 'btn-ghost'}`}
                  onClick={() => setTurnTimeoutSeconds(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field-label">
            AI 抓出千等级
            <div className="duration-preset-row">
              {AI_CATCH_PRESETS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`btn btn-xs ${aiCatchLevel === opt.value ? 'btn-gold' : 'btn-ghost'}`}
                  onClick={() => setAiCatchLevel(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="field-label">
            上局赢余带入上限（新赢筹码按 50% 折算，防滚雪球）
            <div className="duration-preset-row">
              {CARRYOVER_CAP_PRESETS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`btn btn-xs ${maxCarryoverRatio === opt.value ? 'btn-gold' : 'btn-ghost'}`}
                  onClick={() => setMaxCarryoverRatio(opt.value)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="online-panel">
            <button
              className="btn btn-gold btn-lg"
              disabled={!connected}
              onClick={() =>
                onCreateRoom(
                  validName,
                  safeChips,
                  durationMinutes,
                  autoDeal,
                  turnTimeoutSeconds,
                  validRoomName,
                  aiCatchLevel,
                  maxCarryoverRatio
                )
              }
            >
              创建多人房间（{durationMinutes > 0 ? `${durationMinutes}分钟 · ` : ''}{safeChips} 筹码）
            </button>

            <div className="join-row">
              <input
                type="text"
                maxLength={6}
                value={roomCode}
                onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                placeholder="输入房间号 (如 ABCD)"
              />
              <button
                className="btn btn-primary"
                disabled={!connected || !roomCode.trim()}
                onClick={() => onJoinRoom(roomCode.trim().toUpperCase(), validName)}
              >
                加入房间
              </button>
            </div>

            <div className="lobby-rooms">
              <div className="lobby-rooms-head">
                <span>活跃联机房间 ({rooms.length})</span>
                <button className="btn btn-ghost btn-xs" onClick={onRefreshRooms} disabled={!connected}>
                  刷新
                </button>
              </div>
              {rooms.length === 0 ? (
                <div className="lobby-empty">暂无公开房间，点上方创建即可邀请好友</div>
              ) : (
                <div className="room-list">
                  {rooms.map((r) => {
                    const parked = parkedRooms.find((p) => p.roomCode === r.roomCode);
                    return (
                    <div key={r.roomCode} className="room-item">
                      <div>
                        <div className="room-item-title">
                          <strong>{r.roomName || `房间 ${r.roomCode}`}</strong>
                          <code className="room-code-tag">{r.roomCode}</code>
                          {r.persistent && <span className="room-persistent-tag">常驻</span>}
                          {parked && (
                            <span className={`room-parked-tag ${parked.isMyTurn ? 'is-urgent' : ''}`}>
                              {parked.isMyTurn ? '轮到你!' : '已留座'}
                            </span>
                          )}
                          {' · '}
                          {r.humanCount > 0 ? `房主 ${r.hostName}` : '当前无人 · 随时可加入'}
                        </div>
                        <div className="room-item-meta">
                          {r.playerCount}/{r.maxSeats} 人 · 盲注 {r.blinds} · {r.street === 'WAITING' ? '等待中' : `第 ${r.handNumber} 手`}
                          {r.autoDeal && ' · 自动发牌'}
                          {(r.turnTimeoutSeconds ?? 0) > 0 && ` · 限 ${r.turnTimeoutSeconds}秒`}
                          {` · 抓千:${AI_CATCH_LABELS[r.aiCatchLevel || 'medium']}`}
                          {r.maxCarryoverRatio !== undefined &&
                            (r.maxCarryoverRatio > 0
                              ? ` · 带入≤${Math.round(r.maxCarryoverRatio * 100)}%`
                              : ' · 禁带入')}
                          {r.persistent && !r.expiresAt
                            ? ' · 不限时常驻'
                            : formatRoomRemaining(r.expiresAt) && ` · ${formatRoomRemaining(r.expiresAt)}`}
                        </div>
                      </div>
                      <div className="room-item-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onCopyRoomInvite(r.roomCode, r.roomName)}
                        >
                          邀请
                        </button>
                        <button
                          className={`btn btn-sm ${parked?.isMyTurn ? 'btn-gold' : 'btn-secondary'}`}
                          disabled={!connected}
                          onClick={() => onJoinRoom(r.roomCode, validName)}
                        >
                          {parked ? (parked.isMyTurn ? '轮到你！回去' : '回到座位') : '进入'}
                        </button>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <button
            className="btn btn-secondary"
            onClick={() =>
              onStartLocal(
                validName,
                safeChips,
                durationMinutes,
                autoDeal,
                turnTimeoutSeconds,
                validRoomName,
                aiCatchLevel,
                maxCarryoverRatio
              )
            }
          >
            单人本地练习（免服务器 · 可加 AI）
          </button>
        </div>
      </div>
    </div>
  );
};

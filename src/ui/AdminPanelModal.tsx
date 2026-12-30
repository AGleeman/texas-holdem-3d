import React, { useCallback, useEffect, useState } from 'react';
import type { AiCatchLevel, RoomConfig } from '../engine/types.js';

const AI_CATCH_LABELS: Record<AiCatchLevel, string> = {
  low: '低等级',
  medium: '中等级',
  high: '高等级',
};

interface AdminRoomItem {
  roomCode: string;
  roomName: string;
  persistent: boolean;
  paused?: boolean;
  hostName: string;
  playerCount: number;
  humanCount: number;
  botCount: number;
  street: string;
  handNumber: number;
  expiresAt: number | null;
  config: RoomConfig;
}

interface AdminPanelModalProps {
  connected: boolean;
  onRoomsChanged: () => void;
  onClose: () => void;
}

const ADMIN_TOKEN_KEY = 'holdem_admin_token';

function loadAdminToken(): string {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveAdminToken(token: string): void {
  try {
    if (token) sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    else sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export const AdminPanelModal: React.FC<AdminPanelModalProps> = ({
  connected,
  onRoomsChanged,
  onClose,
}) => {
  const [token, setToken] = useState(() => loadAdminToken());
  const [authenticated, setAuthenticated] = useState(false);
  const [usingDefaultPassword, setUsingDefaultPassword] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [rooms, setRooms] = useState<AdminRoomItem[]>([]);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Partial<RoomConfig>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create new room form state
  const [createName, setCreateName] = useState('好友常驻桌');
  const [createCode, setCreateCode] = useState('');
  const [createChips, setCreateChips] = useState('1000');
  const [createSb, setCreateSb] = useState('10');
  const [createBb, setCreateBb] = useState('20');
  const [createTurnSec, setCreateTurnSec] = useState('30');
  const [createDurationMin, setCreateDurationMin] = useState('0');
  const [createBotCount, setCreateBotCount] = useState('0');
  const [createBotRotateMin, setCreateBotRotateMin] = useState('15');
  const [createPersistent, setCreatePersistent] = useState(true);
  const [createPaused, setCreatePaused] = useState(false);
  const [createAutoDeal, setCreateAutoDeal] = useState(true);
  const [createAllowCheat, setCreateAllowCheat] = useState(true);
  const [createAiCatch, setCreateAiCatch] = useState<AiCatchLevel>('medium');
  const [createCarryCap, setCreateCarryCap] = useState('0.5');

  const authHeaders = useCallback(
    (tok: string = token): Record<string, string> => ({
      'Content-Type': 'application/json',
      'X-Admin-Token': tok,
    }),
    [token]
  );

  const fetchRooms = useCallback(
    async (tok: string = token) => {
      if (!tok) return;
      try {
        const res = await fetch('/api/admin/rooms', { headers: authHeaders(tok) });
        if (res.status === 401) {
          saveAdminToken('');
          setToken('');
          setAuthenticated(false);
          return;
        }
        const data = (await res.json()) as { ok: boolean; rooms?: AdminRoomItem[]; error?: string };
        if (data.ok && Array.isArray(data.rooms)) {
          setRooms(data.rooms);
        }
      } catch {
        setError('读取房间列表失败，请确认服务器已连接');
      }
    },
    [token, authHeaders]
  );

  useEffect(() => {
    const checkStatus = async () => {
      const saved = loadAdminToken();
      if (!saved) return;
      setLoading(true);
      try {
        const res = await fetch('/api/admin/status', { headers: authHeaders(saved) });
        const data = (await res.json()) as {
          ok: boolean;
          authenticated?: boolean;
          usingDefaultPassword?: boolean;
        };
        if (data.ok && data.authenticated) {
          setToken(saved);
          setAuthenticated(true);
          setUsingDefaultPassword(Boolean(data.usingDefaultPassword));
          await fetchRooms(saved);
        } else {
          saveAdminToken('');
          setToken('');
          setAuthenticated(false);
        }
      } catch {
        // ignore offline error
      } finally {
        setLoading(false);
      }
    };
    void checkStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: passwordInput }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        token?: string;
        usingDefaultPassword?: boolean;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.token) {
        setError(data.error || '服主密码错误');
        return;
      }
      saveAdminToken(data.token);
      setToken(data.token);
      setAuthenticated(true);
      setUsingDefaultPassword(Boolean(data.usingDefaultPassword));
      setPasswordInput('');
      await fetchRooms(data.token);
    } catch {
      setError('登录失败，请确认多人服务器已启动');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders() });
    } catch {
      // ignore
    }
    saveAdminToken('');
    setToken('');
    setAuthenticated(false);
    setRooms([]);
    setEditingCode(null);
  };

  const handlePatchRoom = async (
    code: string,
    payload: {
      config?: Partial<RoomConfig>;
      action?: 'reset' | 'add_bot' | 'clear_bots' | 'shuffle_bots' | 'pause' | 'resume';
    }
  ) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(code)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || '更新失败');
        return;
      }
      const msg =
        payload.action === 'pause'
          ? `已暂停开放房间 ${code}（配置已保存保留）`
          : payload.action === 'resume'
          ? `已恢复开放房间 ${code}`
          : payload.action === 'shuffle_bots'
          ? `已更换房间 ${code} 内的 AI`
          : `已更新并保存房间 ${code}`;
      setNotice(msg);
      setEditingCode(null);
      await fetchRooms();
      onRoomsChanged();
    } catch {
      setError('更新请求失败');
    }
  };

  const handleSaveAllConfigs = async () => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/save', {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { ok: boolean; savedCount?: number; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || '保存配置失败');
        return;
      }
      setNotice(`已保存全部服务器房间配置（共 ${data.savedCount ?? 0} 个常驻／已暂停房间）`);
    } catch {
      setError('保存配置请求失败');
    }
  };

  const handleDeleteRoom = async (code: string) => {
    const ok = window.confirm(`确定关闭并删除服务器房间 ${code} 吗？房间内在线玩家将返回大厅。`);
    if (!ok) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/rooms/${encodeURIComponent(code)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || '删除失败');
        return;
      }
      setNotice(`已关闭房间 ${code}`);
      await fetchRooms();
      onRoomsChanged();
    } catch {
      setError('删除请求失败');
    }
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/rooms', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          roomCode: createCode.trim() ? createCode.trim().toUpperCase() : undefined,
          botCount: Number(createBotCount) || 0,
          config: {
            roomName: createName.trim() || '常驻牌桌',
            startingChips: Math.max(100, Number(createChips) || 1000),
            smallBlind: Math.max(1, Number(createSb) || 10),
            bigBlind: Math.max(2, Number(createBb) || 20),
            turnTimeoutSeconds: Math.max(0, Number(createTurnSec) || 0),
            durationMinutes: Math.max(0, Number(createDurationMin) || 0),
            persistent: createPersistent,
            paused: createPaused,
            autoDeal: createAutoDeal,
            allowCheating: createAllowCheat,
            aiCatchLevel: createAiCatch,
            maxCarryoverRatio: Number(createCarryCap),
            botRotateMinutes: Math.max(0, Number(createBotRotateMin) || 0),
          },
        }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string; room?: AdminRoomItem };
      if (!res.ok || !data.ok) {
        setError(data.error || '创建失败');
        return;
      }
      setCreateCode('');
      setNotice(`已新开房间 ${data.room?.roomName || ''} (${data.room?.roomCode || ''})`);
      await fetchRooms();
      onRoomsChanged();
    } catch {
      setError('创建房间请求失败');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/password', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ newPassword: newPasswordInput }),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || '修改密码失败');
        return;
      }
      setUsingDefaultPassword(false);
      setNewPasswordInput('');
      setNotice('服主密码已更新并持久化保存');
    } catch {
      setError('修改密码请求失败');
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>服主管理后台</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        {!connected && (
          <div className="lobby-error" style={{ marginBottom: 10 }}>
            当前未连接到多人服务器，服主后台仅在联机服务器上生效。
          </div>
        )}
        {error && <div className="lobby-error" style={{ marginBottom: 10 }}>{error}</div>}
        {notice && <div className="sync-feedback-ok">{notice}</div>}

        {!authenticated ? (
          <form className="admin-section" onSubmit={(e) => void handleLogin(e)}>
            <h3>输入服主密码</h3>
            <p className="modal-desc">
              登录后可调整常驻服务器设置、重置牌局、管理 AI 以及新开多个常驻房间。初始默认密码可在启动日志中查看（默认 <code>888888</code>）。
            </p>
            <div className="sync-inline-form">
              <input
                type="password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="输入服主密码"
                autoFocus
              />
              <button
                type="submit"
                className="btn btn-gold btn-sm"
                disabled={!connected || loading || !passwordInput}
              >
                {loading ? '登录中…' : '登录服主后台'}
              </button>
            </div>
          </form>
        ) : (
          <div className="sync-card">
            {usingDefaultPassword && (
              <div className="admin-warn-banner">
                当前仍在使用默认服主密码（888888），建议在下方「修改服主密码」中及时更改。
              </div>
            )}

            <div className="admin-section">
              <div className="admin-room-head">
                <h3>当前服务器房间（{rooms.length}）</h3>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn-gold btn-xs" onClick={() => void handleSaveAllConfigs()}>
                    保存全部配置
                  </button>
                  <button type="button" className="btn btn-ghost btn-xs" onClick={() => void fetchRooms()}>
                    刷新
                  </button>
                  <button type="button" className="btn btn-danger-outline btn-xs" onClick={() => void handleLogout()}>
                    退出后台
                  </button>
                </div>
              </div>

              {rooms.length === 0 ? (
                <div className="lobby-empty">暂无运行中的房间</div>
              ) : (
                <div className="admin-room-list">
                  {rooms.map((r) => {
                    const isEditing = editingCode === r.roomCode;
                    return (
                      <div key={r.roomCode} className="admin-room-card">
                        <div className="admin-room-head">
                          <div>
                            <strong>{r.roomName}</strong>
                            <code className="room-code-tag">{r.roomCode}</code>
                            {r.persistent && <span className="room-persistent-tag">常驻</span>}
                            {(r.paused || r.config.paused) && (
                              <span className="room-paused-tag">已暂停开放</span>
                            )}
                          </div>
                          <span className="room-item-meta">
                            真人 {r.humanCount} / AI {r.botCount} · {r.street}
                          </span>
                        </div>
                        <div className="room-item-meta" style={{ marginTop: 4 }}>
                          初始 {r.config.startingChips} · 盲注 {r.config.smallBlind}/{r.config.bigBlind}
                          {' · '}{r.config.turnTimeoutSeconds > 0 ? `出牌限 ${r.config.turnTimeoutSeconds}s` : '出牌不限时'}
                          {' · '}{r.config.autoDeal ? '满2人自动开局' : '手动开局'}
                          {' · '}{r.config.allowCheating ? '允许出千' : '禁用出千'}
                          {' · '}AI抓千 {AI_CATCH_LABELS[r.config.aiCatchLevel || 'medium']}
                          {' · '}{(r.config.maxCarryoverRatio ?? 0.5) > 0
                            ? `带入上限 ${Math.round((r.config.maxCarryoverRatio ?? 0.5) * 100)}%`
                            : '禁止带入'}
                          {' · '}{r.config.durationMinutes > 0 ? `限时 ${r.config.durationMinutes}分` : '不限时'}
                          {(r.config.botRotateMinutes ?? 0) > 0 ? ` · AI每${r.config.botRotateMinutes}分换人` : ''}
                        </div>

                        <div className="admin-room-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => {
                              const url = `${window.location.origin}${window.location.pathname}?room=${r.roomCode}`;
                              navigator.clipboard?.writeText(url).then(
                                () => setNotice(`已复制房间 ${r.roomCode} 邀请链接`),
                                () => setNotice(`邀请链接：${url}`)
                              );
                            }}
                          >
                            邀请链接
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-xs"
                            onClick={() => {
                              if (isEditing) {
                                setEditingCode(null);
                              } else {
                                setEditingCode(r.roomCode);
                                setEditDraft({ ...r.config });
                              }
                            }}
                          >
                            {isEditing ? '收起设置' : '编辑设置'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-add-ai btn-xs"
                            onClick={() => void handlePatchRoom(r.roomCode, { action: 'add_bot' })}
                          >
                            +AI
                          </button>
                          {r.botCount > 0 && (
                            <>
                              <button
                                type="button"
                                className="btn btn-secondary btn-xs"
                                onClick={() => void handlePatchRoom(r.roomCode, { action: 'shuffle_bots' })}
                              >
                                换AI
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-xs"
                                onClick={() => void handlePatchRoom(r.roomCode, { action: 'clear_bots' })}
                              >
                                清AI
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs"
                            onClick={() => void handlePatchRoom(r.roomCode, { action: 'reset' })}
                          >
                            重置牌局
                          </button>
                          {r.paused || r.config.paused ? (
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() => void handlePatchRoom(r.roomCode, { action: 'resume' })}
                            >
                              恢复开放
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-exchange btn-xs"
                              onClick={() => void handlePatchRoom(r.roomCode, { action: 'pause' })}
                            >
                              暂停开放
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-danger btn-xs"
                            onClick={() => void handleDeleteRoom(r.roomCode)}
                          >
                            关闭房间
                          </button>
                        </div>

                        {isEditing && (
                          <div className="admin-edit-box">
                            <div className="admin-form-grid">
                              <label>
                                房间名
                                <input
                                  type="text"
                                  maxLength={20}
                                  value={editDraft.roomName ?? ''}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, roomName: e.target.value }))}
                                />
                              </label>
                              <label>
                                初始筹码
                                <input
                                  type="number"
                                  min={100}
                                  max={100000}
                                  step={100}
                                  value={editDraft.startingChips ?? 1000}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, startingChips: Number(e.target.value) }))}
                                />
                              </label>
                              <label>
                                小盲 / 大盲
                                <div className="inline-inputs">
                                  <input
                                    type="number"
                                    min={1}
                                    value={editDraft.smallBlind ?? 10}
                                    onChange={(e) => setEditDraft((d) => ({ ...d, smallBlind: Number(e.target.value) }))}
                                  />
                                  <span>/</span>
                                  <input
                                    type="number"
                                    min={2}
                                    value={editDraft.bigBlind ?? 20}
                                    onChange={(e) => setEditDraft((d) => ({ ...d, bigBlind: Number(e.target.value) }))}
                                  />
                                </div>
                              </label>
                              <label>
                                出牌限时（秒，0=不限）
                                <input
                                  type="number"
                                  min={0}
                                  max={300}
                                  value={editDraft.turnTimeoutSeconds ?? 0}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, turnTimeoutSeconds: Number(e.target.value) }))}
                                />
                              </label>
                              <label>
                                持续时长（分，0=不限）
                                <input
                                  type="number"
                                  min={0}
                                  max={720}
                                  value={editDraft.durationMinutes ?? 0}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, durationMinutes: Number(e.target.value) }))}
                                />
                              </label>
                              <label>
                                AI 抓出千等级
                                <select
                                  value={editDraft.aiCatchLevel || 'medium'}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      aiCatchLevel: e.target.value as AiCatchLevel,
                                    }))
                                  }
                                >
                                  <option value="low">低等级</option>
                                  <option value="medium">中等级</option>
                                  <option value="high">高等级</option>
                                </select>
                              </label>
                              <label>
                                带入赢余上限
                                <select
                                  value={String(editDraft.maxCarryoverRatio ?? 0.5)}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      maxCarryoverRatio: Number(e.target.value),
                                    }))
                                  }
                                >
                                  <option value="0">禁止带入</option>
                                  <option value="0.25">最多 25%</option>
                                  <option value="0.5">最多 50%</option>
                                  <option value="1">最多 100%</option>
                                </select>
                              </label>
                              <label>
                                AI 定时换人（分，0=不轮换）
                                <input
                                  type="number"
                                  min={0}
                                  max={240}
                                  value={editDraft.botRotateMinutes ?? 0}
                                  onChange={(e) =>
                                    setEditDraft((d) => ({
                                      ...d,
                                      botRotateMinutes: Number(e.target.value),
                                    }))
                                  }
                                />
                              </label>
                            </div>
                            <div className="admin-checks-row">
                              <label className="check-label">
                                <input
                                  type="checkbox"
                                  checked={Boolean(editDraft.persistent)}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, persistent: e.target.checked }))}
                                />
                                常驻（无人不关闭）
                              </label>
                              <label className="check-label">
                                <input
                                  type="checkbox"
                                  checked={Boolean(editDraft.autoDeal)}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, autoDeal: e.target.checked }))}
                                />
                                满 2 人自动开局
                              </label>
                              <label className="check-label">
                                <input
                                  type="checkbox"
                                  checked={Boolean(editDraft.allowCheating)}
                                  onChange={(e) => setEditDraft((d) => ({ ...d, allowCheating: e.target.checked }))}
                                />
                                允许出千
                              </label>
                            </div>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                              <button type="button" className="btn btn-ghost btn-xs" onClick={() => setEditingCode(null)}>
                                取消
                              </button>
                              <button
                                type="button"
                                className="btn btn-gold btn-xs"
                                onClick={() => void handlePatchRoom(r.roomCode, { config: editDraft })}
                              >
                                保存设置
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <form className="admin-section" onSubmit={(e) => void handleCreateRoom(e)}>
              <h3>新开常驻／自定义服务器房间</h3>
              <div className="admin-form-grid">
                <label>
                  房间名
                  <input
                    type="text"
                    maxLength={20}
                    value={createName}
                    onChange={(e) => setCreateName(e.target.value)}
                    placeholder="如：高额常驻桌"
                  />
                </label>
                <label>
                  房间号（选填 2–8 位）
                  <input
                    type="text"
                    maxLength={8}
                    value={createCode}
                    onChange={(e) => setCreateCode(e.target.value.toUpperCase())}
                    placeholder="如：VIP1"
                  />
                </label>
                <label>
                  初始筹码
                  <input type="number" min={100} max={100000} step={100} value={createChips} onChange={(e) => setCreateChips(e.target.value)} />
                </label>
                <label>
                  小盲 / 大盲
                  <div className="inline-inputs">
                    <input type="number" min={1} value={createSb} onChange={(e) => setCreateSb(e.target.value)} />
                    <span>/</span>
                    <input type="number" min={2} value={createBb} onChange={(e) => setCreateBb(e.target.value)} />
                  </div>
                </label>
                <label>
                  出牌限时（秒，0=不限）
                  <input type="number" min={0} max={300} value={createTurnSec} onChange={(e) => setCreateTurnSec(e.target.value)} />
                </label>
                <label>
                  持续时长（分，0=不限）
                  <input type="number" min={0} max={720} value={createDurationMin} onChange={(e) => setCreateDurationMin(e.target.value)} />
                </label>
                <label>
                  预置 AI 数量（0–4）
                  <input type="number" min={0} max={4} value={createBotCount} onChange={(e) => setCreateBotCount(e.target.value)} />
                </label>
                <label>
                  AI 定时换人（分，0=不轮换）
                  <input type="number" min={0} max={240} value={createBotRotateMin} onChange={(e) => setCreateBotRotateMin(e.target.value)} />
                </label>
                <label>
                  AI 抓出千等级
                  <select value={createAiCatch} onChange={(e) => setCreateAiCatch(e.target.value as AiCatchLevel)}>
                    <option value="low">低等级</option>
                    <option value="medium">中等级</option>
                    <option value="high">高等级</option>
                  </select>
                </label>
                <label>
                  带入赢余上限
                  <select value={createCarryCap} onChange={(e) => setCreateCarryCap(e.target.value)}>
                    <option value="0">禁止带入</option>
                    <option value="0.25">最多 25%</option>
                    <option value="0.5">最多 50%</option>
                    <option value="1">最多 100%</option>
                  </select>
                </label>
              </div>
              <div className="admin-checks-row">
                <label className="check-label">
                  <input type="checkbox" checked={createPersistent} onChange={(e) => setCreatePersistent(e.target.checked)} />
                  常驻不限时（无人不关闭）
                </label>
                <label className="check-label">
                  <input type="checkbox" checked={createPaused} onChange={(e) => setCreatePaused(e.target.checked)} />
                  仅保存配置（暂不开放）
                </label>
                <label className="check-label">
                  <input type="checkbox" checked={createAutoDeal} onChange={(e) => setCreateAutoDeal(e.target.checked)} />
                  满 2 人自动开局
                </label>
                <label className="check-label">
                  <input type="checkbox" checked={createAllowCheat} onChange={(e) => setCreateAllowCheat(e.target.checked)} />
                  允许出千
                </label>
              </div>
              <div style={{ marginTop: 10 }}>
                <button type="submit" className="btn btn-gold btn-sm">新开房间</button>
              </div>
            </form>

            <form className="admin-section" onSubmit={(e) => void handleChangePassword(e)}>
              <h3>修改服主密码</h3>
              <div className="sync-inline-form">
                <input
                  type="password"
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="输入新密码（4–64 位）"
                />
                <button type="submit" className="btn btn-secondary btn-sm" disabled={newPasswordInput.trim().length < 4}>
                  保存新密码
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="modal-footer">
          <span className="sb-hint">常驻房间配置会自动保存在服务器本地，重启后自动恢复</span>
          <button type="button" className="btn btn-primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
};

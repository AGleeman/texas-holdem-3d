import React, { useCallback, useEffect, useState } from 'react';

interface RecentSessionItem {
  roomCode: string;
  endedAt: number;
  handsPlayed: number;
  netProfit: number;
  finalChips: number;
  outcome: 'escaped' | 'soul_taken' | 'beheaded';
}

interface PlayerCareerStats {
  playerId: string;
  name: string;
  handsPlayed: number;
  handsWon: number;
  sessionsPlayed: number;
  totalNetProfit: number;
  bestSingleProfit: number;
  soulsClaimed: number;
  escapedAlive: number;
  partsCut: number;
  partsRedeemed: number;
  cheatsCaught: number;
  objectionsWon: number;
  beheadings: number;
  carryoverChips?: number;
  walletCoins?: number;
  lastPlayedAt: number;
  recentSessions: RecentSessionItem[];
}

interface LeaderboardEntry {
  isSelf: boolean;
  name: string;
  handsPlayed: number;
  handsWon: number;
  sessionsPlayed: number;
  totalNetProfit: number;
  escapedAlive: number;
  soulsClaimed: number;
  partsCut: number;
  beheadings: number;
}

export type HistoryTab = 'profile' | 'leaderboard' | 'sync';

interface HistoryModalProps {
  selfPlayerId: string;
  connected: boolean;
  initialTab?: HistoryTab;
  onChangePlayerId: (id: string) => Promise<void> | void;
  onCopySyncLink: () => void;
  onClose: () => void;
  onCopyId: (id: string) => void;
}

const OUTCOME_LABEL: Record<RecentSessionItem['outcome'], { text: string; cls: string }> = {
  escaped: { text: '盈利离场', cls: 'alive-badge' },
  soul_taken: { text: '麻袋带走', cls: 'dead-badge' },
  beheaded: { text: '被砍头', cls: 'dead-badge' },
};

function formatTime(ts: number): string {
  try {
    const d = new Date(ts);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '-';
  }
}

export const HistoryModal: React.FC<HistoryModalProps> = ({
  selfPlayerId,
  connected,
  initialTab = 'profile',
  onChangePlayerId,
  onCopySyncLink,
  onClose,
  onCopyId,
}) => {
  const [tab, setTab] = useState<HistoryTab>(initialTab);
  const [stats, setStats] = useState<PlayerCareerStats | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [switchIdInput, setSwitchIdInput] = useState('');
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [merging, setMerging] = useState(false);

  const fetchStats = useCallback(async (targetId: string) => {
    const clean = targetId.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/stats/${encodeURIComponent(clean)}`);
      if (!res.ok) throw new Error('无法连接战绩服务');
      const data = (await res.json()) as { ok: boolean; stats: PlayerCareerStats | null };
      setStats(data.stats);
    } catch {
      setError('获取历史战绩失败，请确认已连接多人服务器。');
      setStats(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchLeaderboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/leaderboard?viewer=${encodeURIComponent(selfPlayerId)}`);
      if (!res.ok) throw new Error('无法连接战绩服务');
      const data = (await res.json()) as { ok: boolean; players: LeaderboardEntry[] };
      setLeaderboard(Array.isArray(data.players) ? data.players : []);
    } catch {
      setError('获取全服战绩榜失败，请确认已连接多人服务器。');
      setLeaderboard([]);
    } finally {
      setLoading(false);
    }
  }, [selfPlayerId]);

  useEffect(() => {
    if (tab === 'profile') {
      void fetchStats(selfPlayerId);
    } else if (tab === 'leaderboard') {
      void fetchLeaderboard();
    } else {
      setError(null);
    }
  }, [tab, selfPlayerId, fetchStats, fetchLeaderboard]);

  const handleSwitchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = switchIdInput.trim().toUpperCase();
    if (!clean) return;
    setError(null);
    setSyncMessage(null);
    await onChangePlayerId(clean);
    setSwitchIdInput('');
    setSyncMessage(`已切换到专属 ID ${clean}，正在同步云端战绩…`);
    void fetchStats(clean);
  };

  const handleMergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const src = mergeSourceId.trim().toUpperCase();
    if (!src) {
      setError('请输入另一台设备的旧专属 ID');
      return;
    }
    if (src === selfPlayerId.trim().toUpperCase()) {
      setError('不能把当前账号合并到它自己');
      return;
    }
    const ok = window.confirm(
      `确定将旧账号 ${src} 的全部历史战绩合并到当前账号 ${selfPlayerId} 吗？\n合并后 ${src} 将被移除，排行榜重复记录会自动消重，此操作不可撤销。`
    );
    if (!ok) return;

    setMerging(true);
    setError(null);
    setSyncMessage(null);
    try {
      const res = await fetch('/api/accounts/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: src, targetId: selfPlayerId }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        stats?: PlayerCareerStats;
        mergedFrom?: string;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || '合并失败，请检查旧专属 ID 是否正确');
        return;
      }
      setMergeSourceId('');
      if (data.stats) setStats(data.stats);
      setSyncMessage(`已成功将 ${src} 的全部战绩合并到 ${selfPlayerId}！排行榜同名记录已去重。`);
      void fetchLeaderboard();
    } catch {
      setError('合并请求失败，请确认多人服务器已连接');
    } finally {
      setMerging(false);
    }
  };

  const winRate =
    stats && stats.handsPlayed > 0
      ? `${Math.round((stats.handsWon / stats.handsPlayed) * 100)}%`
      : '0%';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>专属 ID、历史战绩与多端同步</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="history-id-bar">
          <div className="history-self-id">
            <span>你的专属 ID（仅自己可见）：</span>
            <code className="player-id-code">{selfPlayerId}</code>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onCopyId(selfPlayerId)}
            >
              复制 ID
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-xs"
              onClick={onCopySyncLink}
            >
              复制同步链接
            </button>
          </div>
        </div>

        <div className="history-tabs">
          <button
            type="button"
            className={`btn btn-sm ${tab === 'profile' ? 'btn-gold' : 'btn-ghost'}`}
            onClick={() => setTab('profile')}
          >
            个人战绩
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'leaderboard' ? 'btn-gold' : 'btn-ghost'}`}
            onClick={() => setTab('leaderboard')}
          >
            全服战绩榜
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'sync' ? 'btn-gold' : 'btn-ghost'}`}
            onClick={() => setTab('sync')}
          >
            多端同步 / 合并
          </button>
        </div>

        {!connected && (
          <div className="lobby-error" style={{ marginBottom: 10 }}>
            当前未连接多人服务器，历史战绩、全服排行榜与账号合并仅在联机服务器上生效。
          </div>
        )}

        {error && <div className="lobby-error" style={{ marginBottom: 10 }}>{error}</div>}
        {syncMessage && <div className="sync-feedback-ok">{syncMessage}</div>}

        {tab === 'sync' ? (
          <div className="sync-card">
            <div className="sync-section">
              <h3>方式一：跨端登录 / 多端同步（手机与电脑共用同一账号）</h3>
              <p className="modal-desc">
                在其他设备打开下方「同步链接」，或输入原设备的专属 ID，即可直接登录旧账号并自动恢复昵称与全部历史战绩。
              </p>
              <div className="sync-inline-form">
                <button
                  type="button"
                  className="btn btn-gold btn-sm"
                  onClick={onCopySyncLink}
                >
                  复制一键同步链接
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onCopyId(selfPlayerId)}
                >
                  复制当前 ID（{selfPlayerId}）
                </button>
              </div>
              <form className="sync-inline-form" onSubmit={(e) => void handleSwitchSubmit(e)}>
                <input
                  type="text"
                  maxLength={24}
                  value={switchIdInput}
                  onChange={(e) => setSwitchIdInput(e.target.value.toUpperCase())}
                  placeholder="输入原设备专属 ID，如 TX-XXXXXX"
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={!switchIdInput.trim()}>
                  用此 ID 登录
                </button>
              </form>
            </div>

            <div className="sync-section">
              <h3>方式二：合并重复账号（解决电脑端／手机端排行榜同名重复）</h3>
              <p className="modal-desc">
                将另一台设备的旧专属 ID 合并到当前账号（<strong>{selfPlayerId}</strong>）。手数、胜场、盈亏、洗切、赢家币、道具背包、盈利／麻袋与最近对局记录会自动相加合并，旧 ID 从排行榜中移除。
              </p>
              <form className="sync-inline-form" onSubmit={(e) => void handleMergeSubmit(e)}>
                <input
                  type="text"
                  maxLength={24}
                  value={mergeSourceId}
                  onChange={(e) => setMergeSourceId(e.target.value.toUpperCase())}
                  placeholder="输入待合并的旧 ID，如 TX-XXXXXX"
                />
                <button
                  type="submit"
                  className="btn btn-danger btn-sm"
                  disabled={!connected || merging || !mergeSourceId.trim()}
                >
                  {merging ? '合并中…' : '合并到当前账号（不可撤销）'}
                </button>
              </form>
            </div>
          </div>
        ) : loading ? (
          <div className="history-empty">加载战绩中…</div>
        ) : tab === 'profile' ? (
          !stats ? (
            <div className="history-empty">
              暂无 <strong>{selfPlayerId}</strong> 的历史战绩记录。<br />
              完成任意一手多人对局或离场结算后会自动永久存档。
            </div>
          ) : (
            <div className="history-profile">
              <div className="history-profile-head">
                <strong>{stats.name}</strong>
                <code className="player-id-code">{stats.playerId}</code>
                <span className="self-tag">我</span>
              </div>

              <div className="history-stat-grid">
                <div className="history-stat-card">
                  <span className="stat-label">累计净盈亏</span>
                  <strong className={stats.totalNetProfit > 0 ? 'profit-up' : stats.totalNetProfit < 0 ? 'profit-down' : 'profit-even'}>
                    {stats.totalNetProfit > 0 ? `+${stats.totalNetProfit}` : stats.totalNetProfit}
                  </strong>
                </div>
                <div className="history-stat-card">
                  <span className="stat-label">总手数 / 胜率</span>
                  <strong>{stats.handsWon}/{stats.handsPlayed} ({winRate})</strong>
                </div>
                <div className="history-stat-card">
                  <span className="stat-label">盈利离场 / 麻袋带走</span>
                  <strong>{stats.escapedAlive} / {stats.soulsClaimed}</strong>
                </div>
                <div className="history-stat-card">
                  <span className="stat-label">洗切 / 赎回部位</span>
                  <strong>{stats.partsCut} / {stats.partsRedeemed}</strong>
                </div>
                <div className="history-stat-card">
                  <span className="stat-label">抓包成功 / 被抓</span>
                  <strong>{stats.objectionsWon} / {stats.cheatsCaught}</strong>
                </div>
                <div className="history-stat-card">
                  <span className="stat-label">单场最高 / 砍头</span>
                  <strong>+{stats.bestSingleProfit} / {stats.beheadings}</strong>
                </div>
                {(stats.carryoverChips ?? 0) > 0 && (
                  <div className="history-stat-card">
                    <span className="stat-label">可带入下局筹码</span>
                    <strong className="gold-text">+{stats.carryoverChips}</strong>
                  </div>
                )}
                {(stats.walletCoins ?? 0) > 0 && (
                  <div className="history-stat-card">
                    <span className="stat-label">赢家币余额</span>
                    <strong className="gold-text">{stats.walletCoins}</strong>
                  </div>
                )}
              </div>

              <h3 className="history-sub-title">最近对局记录（{stats.recentSessions.length}）</h3>
              {stats.recentSessions.length === 0 ? (
                <div className="history-empty">已完成 {stats.handsPlayed} 手，离开房间后生成完整场次结算记录。</div>
              ) : (
                <div className="scoreboard-scroll">
                  <table className="scoreboard-table">
                    <thead>
                      <tr>
                        <th>时间</th>
                        <th>房间</th>
                        <th>手数</th>
                        <th>最终筹码</th>
                        <th>净盈亏</th>
                        <th>结局</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.recentSessions.map((r, i) => {
                        const out = OUTCOME_LABEL[r.outcome] || OUTCOME_LABEL.escaped;
                        return (
                          <tr key={`${r.roomCode}-${r.endedAt}-${i}`}>
                            <td>{formatTime(r.endedAt)}</td>
                            <td><code>{r.roomCode}</code></td>
                            <td>{r.handsPlayed}</td>
                            <td className="gold-text">{r.finalChips}</td>
                            <td className={r.netProfit > 0 ? 'profit-up' : r.netProfit < 0 ? 'profit-down' : 'profit-even'}>
                              <strong>{r.netProfit > 0 ? `+${r.netProfit}` : r.netProfit}</strong>
                            </td>
                            <td><span className={out.cls}>{out.text}</span></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )
        ) : leaderboard.length === 0 ? (
          <div className="history-empty">全服暂无已存档的玩家战绩。</div>
        ) : (
          <div className="scoreboard-scroll">
            <table className="scoreboard-table">
              <thead>
                <tr>
                  <th>排名</th>
                  <th>玩家</th>
                  <th>手数(胜)</th>
                  <th>场次</th>
                  <th>赢/袋</th>
                  <th>洗切</th>
                  <th>累计盈亏</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((p, idx) => (
                  <tr
                    key={`${idx}-${p.name}-${p.isSelf ? 'me' : 'other'}`}
                    className={p.isSelf ? 'leaderboard-row row-self' : ''}
                    onClick={() => {
                      if (p.isSelf) setTab('profile');
                    }}
                  >
                    <td className="col-num">#{idx + 1}</td>
                    <td className="col-name">
                      <span>{p.name}</span>
                      {p.isSelf && <span className="self-tag">我</span>}
                    </td>
                    <td>{p.handsPlayed}({p.handsWon})</td>
                    <td>{p.sessionsPlayed}</td>
                    <td>{p.escapedAlive}/{p.soulsClaimed}</td>
                    <td>{p.partsCut}</td>
                    <td className={p.totalNetProfit > 0 ? 'profit-up' : p.totalNetProfit < 0 ? 'profit-down' : 'profit-even'}>
                      <strong>{p.totalNetProfit > 0 ? `+${p.totalNetProfit}` : p.totalNetProfit}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="modal-footer">
          <span className="sb-hint">专属 ID 仅本人可见，请勿随意泄露给他人</span>
          <button className="btn btn-primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
};

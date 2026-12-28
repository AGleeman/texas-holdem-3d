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
  lastPlayedAt: number;
  recentSessions: RecentSessionItem[];
}

interface LeaderboardEntry {
  playerId: string;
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

interface HistoryModalProps {
  selfPlayerId: string;
  connected: boolean;
  onClose: () => void;
  onCopyId: (id: string) => void;
}

const OUTCOME_LABEL: Record<RecentSessionItem['outcome'], { text: string; cls: string }> = {
  escaped: { text: '盈利逃出', cls: 'alive-badge' },
  soul_taken: { text: '灵魂被收走', cls: 'dead-badge' },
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
  onClose,
  onCopyId,
}) => {
  const [tab, setTab] = useState<'profile' | 'leaderboard'>('profile');
  const [queryId, setQueryId] = useState(selfPlayerId);
  const [activeId, setActiveId] = useState(selfPlayerId);
  const [stats, setStats] = useState<PlayerCareerStats | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchStats = useCallback(async (targetId: string) => {
    const clean = targetId.trim().toUpperCase();
    if (!clean) return;
    setLoading(true);
    setError(null);
    setActiveId(clean);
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
      const res = await fetch('/api/leaderboard');
      if (!res.ok) throw new Error('无法连接战绩服务');
      const data = (await res.json()) as { ok: boolean; players: LeaderboardEntry[] };
      setLeaderboard(Array.isArray(data.players) ? data.players : []);
    } catch {
      setError('获取全服战绩榜失败，请确认已连接多人服务器。');
      setLeaderboard([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'profile') {
      void fetchStats(activeId);
    } else {
      void fetchLeaderboard();
    }
  }, [tab, activeId, fetchStats, fetchLeaderboard]);

  const winRate =
    stats && stats.handsPlayed > 0
      ? `${Math.round((stats.handsWon / stats.handsPlayed) * 100)}%`
      : '0%';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>专属 ID 与历史战绩</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="history-id-bar">
          <div className="history-self-id">
            <span>你的专属 ID：</span>
            <code className="player-id-code">{selfPlayerId}</code>
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() => onCopyId(selfPlayerId)}
            >
              复制
            </button>
          </div>
          <form
            className="history-search-form"
            onSubmit={(e) => {
              e.preventDefault();
              setTab('profile');
              void fetchStats(queryId);
            }}
          >
            <input
              type="text"
              maxLength={24}
              value={queryId}
              onChange={(e) => setQueryId(e.target.value.toUpperCase())}
              placeholder="输入任意玩家 ID 查询"
            />
            <button type="submit" className="btn btn-secondary btn-xs">
              查询
            </button>
          </form>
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
        </div>

        {!connected && (
          <div className="lobby-error" style={{ marginBottom: 10 }}>
            当前未连接多人服务器，历史战绩与全服排行榜仅在联机服务器上持久化保存。
          </div>
        )}

        {error && <div className="lobby-error" style={{ marginBottom: 10 }}>{error}</div>}

        {loading ? (
          <div className="history-empty">加载战绩中…</div>
        ) : tab === 'profile' ? (
          !stats ? (
            <div className="history-empty">
              暂无 <strong>{activeId}</strong> 的历史战绩记录。<br />
              完成任意一手多人对局或离场结算后会自动永久存档。
            </div>
          ) : (
            <div className="history-profile">
              <div className="history-profile-head">
                <strong>{stats.name}</strong>
                <code className="player-id-code">{stats.playerId}</code>
                {stats.playerId === selfPlayerId && <span className="self-tag">我</span>}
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
                  <span className="stat-label">逃出 / 被收灵魂</span>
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
                  <th>玩家 / ID</th>
                  <th>手数(胜)</th>
                  <th>场次</th>
                  <th>逃/魂</th>
                  <th>洗切</th>
                  <th>累计盈亏</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((p, idx) => (
                  <tr
                    key={p.playerId}
                    className={`leaderboard-row ${p.playerId === selfPlayerId ? 'row-self' : ''}`}
                    onClick={() => {
                      setQueryId(p.playerId);
                      setActiveId(p.playerId);
                      setTab('profile');
                    }}
                  >
                    <td className="col-num">#{idx + 1}</td>
                    <td className="col-name">
                      <div>
                        {p.name}
                        {p.playerId === selfPlayerId && <span className="self-tag">我</span>}
                      </div>
                      <code className="player-id-mini">{p.playerId}</code>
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
          <span className="sb-hint">换设备登录可在大厅点击「更换 ID」找回战绩</span>
          <button className="btn btn-primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
};

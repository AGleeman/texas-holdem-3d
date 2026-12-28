import fs from 'node:fs';
import path from 'node:path';

const MAX_RECENT_SESSIONS = 15;

function normalizeId(rawId) {
  return String(rawId || '').trim().toUpperCase();
}

function createEmptyPlayerStats(playerId, name = '玩家') {
  return {
    playerId,
    name: String(name || '玩家').slice(0, 14),
    handsPlayed: 0,
    handsWon: 0,
    sessionsPlayed: 0,
    totalNetProfit: 0,
    bestSingleProfit: 0,
    soulsClaimed: 0,
    escapedAlive: 0,
    partsCut: 0,
    partsRedeemed: 0,
    cheatsCaught: 0,
    objectionsWon: 0,
    beheadings: 0,
    lastPlayedAt: Date.now(),
    recentSessions: [],
  };
}

/**
 * Lightweight atomic JSON store for persistent player career stats.
 * Pass filePath = null for in-memory test mode.
 */
export function createStatsStore(filePath = null) {
  const players = new Map();

  function loadFromDisk() {
    if (!filePath) return;
    try {
      if (!fs.existsSync(filePath)) return;
      const raw = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.players && typeof parsed.players === 'object') {
        for (const [id, data] of Object.entries(parsed.players)) {
          if (data && typeof data === 'object') {
            const norm = normalizeId(data.playerId || id);
            if (!norm) continue;
            players.set(norm, {
              ...createEmptyPlayerStats(norm, data.name),
              ...data,
              playerId: norm,
              recentSessions: Array.isArray(data.recentSessions) ? data.recentSessions.slice(0, MAX_RECENT_SESSIONS) : [],
            });
          }
        }
      }
    } catch {
      // Ignore corrupt file and start fresh safely
    }
  }

  function saveToDisk() {
    if (!filePath) return;
    try {
      const dir = path.dirname(filePath);
      fs.mkdirSync(dir, { recursive: true });
      const payload = JSON.stringify({ players: Object.fromEntries(players.entries()), updatedAt: Date.now() }, null, 2);
      const tmp = `${filePath}.tmp`;
      fs.writeFileSync(tmp, payload, 'utf-8');
      fs.renameSync(tmp, filePath);
    } catch {
      // Keep running in memory even if disk write fails
    }
  }

  function getOrCreate(playerId, name) {
    const id = normalizeId(playerId);
    if (!id) return null;
    let entry = players.get(id);
    if (!entry) {
      entry = createEmptyPlayerStats(id, name);
      players.set(id, entry);
    } else if (name && typeof name === 'string' && name.trim()) {
      entry.name = name.trim().slice(0, 14);
    }
    entry.lastPlayedAt = Date.now();
    return entry;
  }

  loadFromDisk();

  return {
    ensurePlayer(playerId, name) {
      const entry = getOrCreate(playerId, name);
      if (!entry) return null;
      saveToDisk();
      return entry;
    },

    recordHandResult(state) {
      if (!state || !state.lastShowdown) return;
      const winnerSet = new Set((state.lastShowdown.winners || []).map((w) => w.seatIndex));
      let changed = false;

      for (const s of state.seats || []) {
        if (!s || s.isBot) continue;
        // Count every human who participated (posted chips or held cards)
        if (s.totalContribution <= 0 && (!s.holeCards || s.holeCards.length === 0)) continue;
        const entry = getOrCreate(s.playerId, s.name);
        if (!entry) continue;
        entry.handsPlayed += 1;
        if (winnerSet.has(s.seatIndex)) {
          entry.handsWon += 1;
        }
        changed = true;
      }

      if (changed) saveToDisk();
    },

    recordPartCut(playerId, name) {
      const entry = getOrCreate(playerId, name);
      if (!entry) return;
      entry.partsCut += 1;
      saveToDisk();
    },

    recordPartRedeem(playerId, name) {
      const entry = getOrCreate(playerId, name);
      if (!entry) return;
      entry.partsRedeemed += 1;
      saveToDisk();
    },

    recordObjection(event, accuserPlayerId, targetPlayerId) {
      if (!event) return;
      let changed = false;
      if (event.caught) {
        if (accuserPlayerId && !String(accuserPlayerId).startsWith('bot-')) {
          const acc = getOrCreate(accuserPlayerId, event.accuserName);
          if (acc) {
            acc.objectionsWon += 1;
            changed = true;
          }
        }
        if (targetPlayerId && !String(targetPlayerId).startsWith('bot-')) {
          const tgt = getOrCreate(targetPlayerId, event.targetName);
          if (tgt) {
            tgt.cheatsCaught += 1;
            changed = true;
          }
        }
      } else if (event.beheaded) {
        if (accuserPlayerId && !String(accuserPlayerId).startsWith('bot-')) {
          const acc = getOrCreate(accuserPlayerId, event.accuserName);
          if (acc) {
            acc.beheadings += 1;
            changed = true;
          }
        }
      }
      if (changed) saveToDisk();
    },

    recordSessionEnd(playerId, seat, roomCode, handNumber) {
      if (!seat || seat.isBot) return;
      const buyIn = (seat.initialChips || 0) + (seat.exchangedChips || 0);
      const netProfit = (seat.chips || 0) - buyIn;
      // Avoid polluting history with empty zero-hand misclicks
      if (handNumber <= 0 && netProfit === 0 && (seat.exchangedChips || 0) === 0) {
        return;
      }
      const entry = getOrCreate(playerId, seat.name);
      if (!entry) return;

      let outcome = 'escaped';
      if (seat.beheaded) {
        outcome = 'beheaded';
        entry.soulsClaimed += 1;
      } else if (netProfit <= 0) {
        outcome = 'soul_taken';
        entry.soulsClaimed += 1;
      } else {
        entry.escapedAlive += 1;
      }

      entry.sessionsPlayed += 1;
      entry.totalNetProfit += netProfit;
      if (netProfit > entry.bestSingleProfit) {
        entry.bestSingleProfit = netProfit;
      }

      entry.recentSessions.unshift({
        roomCode: String(roomCode || 'ROOM'),
        endedAt: Date.now(),
        handsPlayed: Math.max(0, Number(handNumber || 0)),
        netProfit,
        finalChips: Number(seat.chips || 0),
        outcome,
      });
      if (entry.recentSessions.length > MAX_RECENT_SESSIONS) {
        entry.recentSessions = entry.recentSessions.slice(0, MAX_RECENT_SESSIONS);
      }
      saveToDisk();
    },

    getPlayerStats(playerId) {
      const id = normalizeId(playerId);
      if (!id) return null;
      return players.get(id) ?? null;
    },

    getLeaderboard(limit = 30) {
      return Array.from(players.values())
        .sort((a, b) => {
          if (b.totalNetProfit !== a.totalNetProfit) return b.totalNetProfit - a.totalNetProfit;
          if (b.handsWon !== a.handsWon) return b.handsWon - a.handsWon;
          return b.lastPlayedAt - a.lastPlayedAt;
        })
        .slice(0, Math.max(1, Math.min(100, limit)))
        .map((p) => ({
          playerId: p.playerId,
          name: p.name,
          handsPlayed: p.handsPlayed,
          handsWon: p.handsWon,
          sessionsPlayed: p.sessionsPlayed,
          totalNetProfit: p.totalNetProfit,
          escapedAlive: p.escapedAlive,
          soulsClaimed: p.soulsClaimed,
          partsCut: p.partsCut,
          beheadings: p.beheadings,
        }));
    },
  };
}

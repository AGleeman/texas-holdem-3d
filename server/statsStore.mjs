import fs from 'node:fs';
import path from 'node:path';
import {
  computeNormalizedWalletCoins,
  createEmptyInventory,
  getShopItem,
} from './dist-engine/items.js';

const MAX_RECENT_SESSIONS = 15;

function normalizeId(rawId) {
  return String(rawId || '').trim().toUpperCase();
}

function normalizeInventory(raw) {
  const base = createEmptyInventory();
  if (raw && typeof raw === 'object') {
    for (const key of Object.keys(base)) {
      const val = Math.floor(Number(raw[key]) || 0);
      base[key] = Math.max(0, val);
    }
  }
  return base;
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
    carryoverChips: 0,
    walletCoins: 0,
    inventory: createEmptyInventory(),
    pendingFreeSpirit: false,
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
              walletCoins: Math.max(0, Math.floor(Number(data.walletCoins) || 0)),
              inventory: normalizeInventory(data.inventory),
              pendingFreeSpirit: Boolean(data.pendingFreeSpirit),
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

    recordSessionEnd(playerId, seat, roomCode, handNumber, maxCarryoverRatio = 0.5) {
      if (!seat || seat.isBot) return;
      const baseBuyIn = Number(seat.baseStartingChips ?? seat.initialChips ?? 0);
      const exchanged = Number(seat.exchangedChips || 0);
      const carriedIn = Math.max(0, Math.floor(Number(seat.carryoverChips || 0)));
      const buyIn = Number(seat.initialChips || 0) + exchanged;
      const netProfit = (seat.chips || 0) - buyIn;
      const ratio = Number.isFinite(Number(maxCarryoverRatio))
        ? Math.max(0, Math.min(1, Number(maxCarryoverRatio)))
        : 0.5;
      const cap = Math.max(0, Math.floor(baseBuyIn * ratio));
      const rawKept =
        netProfit >= 0
          ? carriedIn + Math.floor(netProfit * 0.5)
          : Math.max(0, carriedIn + netProfit);
      const bankAmount = Math.max(0, Math.min(cap, rawKept));
      const playedHands =
        seat.handsParticipated !== undefined
          ? Number(seat.handsParticipated || 0)
          : Number(handNumber || 0);
      // Avoid polluting history with empty zero-hand entries/exits; still refund carried-in chips
      if (playedHands <= 0 && netProfit === 0 && exchanged === 0) {
        if (carriedIn > 0) {
          const entry = getOrCreate(playerId, seat.name);
          if (entry) {
            entry.carryoverChips = Math.max(0, Math.floor(Number(entry.carryoverChips || 0))) + carriedIn;
            saveToDisk();
          }
        }
        return;
      }
      const entry = getOrCreate(playerId, seat.name);
      if (!entry) return;

      const prevBank = Math.max(0, Math.floor(Number(entry.carryoverChips || 0)));
      entry.carryoverChips = cap > 0 ? Math.min(cap, prevBank + bankAmount) : prevBank;

      if (netProfit > 0) {
        entry.walletCoins =
          Math.max(0, Math.floor(Number(entry.walletCoins || 0))) +
          computeNormalizedWalletCoins(netProfit, baseBuyIn);
      } else if (netProfit < 0) {
        entry.pendingFreeSpirit = true;
      }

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
        handsPlayed: Math.max(0, playedHands),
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

    consumeCarryoverChips(playerId, maxAmount = Infinity) {
      const id = normalizeId(playerId);
      if (!id) return 0;
      const entry = players.get(id);
      if (!entry) return 0;
      const available = Math.max(0, Math.floor(Number(entry.carryoverChips || 0)));
      const cap = Number.isFinite(Number(maxAmount))
        ? Math.max(0, Math.floor(Number(maxAmount)))
        : available;
      const take = Math.min(available, cap);
      if (take > 0) {
        entry.carryoverChips = available - take;
        saveToDisk();
      }
      return take;
    },

    refundCarryoverChips(playerId, amount) {
      const safe = Math.max(0, Math.floor(Number(amount) || 0));
      if (safe <= 0) return;
      const entry = getOrCreate(playerId);
      if (!entry) return;
      entry.carryoverChips = Math.max(0, Math.floor(Number(entry.carryoverChips || 0))) + safe;
      saveToDisk();
    },

    buyShopItem(playerId, itemId, qty = 1) {
      const id = normalizeId(playerId);
      if (!id) return { ok: false, error: '无效的玩家 ID' };
      const item = getShopItem(String(itemId || ''));
      if (!item) return { ok: false, error: '商品不存在' };
      const count = Math.floor(Number(qty) || 1);
      if (!Number.isFinite(count) || count < 1 || count > 99) {
        return { ok: false, error: '购买数量须在 1–99 之间' };
      }
      const entry = getOrCreate(id);
      if (!entry) return { ok: false, error: '无法读取玩家档案' };
      entry.walletCoins = Math.max(0, Math.floor(Number(entry.walletCoins || 0)));
      entry.inventory = normalizeInventory(entry.inventory);
      const totalCost = item.shopPrice * count;
      if (entry.walletCoins < totalCost) {
        return { ok: false, error: `赢家币不足，需要 ${totalCost}（当前 ${entry.walletCoins}）` };
      }
      entry.walletCoins -= totalCost;
      entry.inventory[item.id] = (entry.inventory[item.id] || 0) + count;
      saveToDisk();
      return { ok: true, stats: entry, itemId: item.id, qty: count, totalCost };
    },

    consumeInventoryItem(playerId, shopItemId) {
      const id = normalizeId(playerId);
      if (!id) return false;
      const item = getShopItem(String(shopItemId || ''));
      if (!item) return false;
      const entry = players.get(id);
      if (!entry) return false;
      entry.inventory = normalizeInventory(entry.inventory);
      if ((entry.inventory[item.id] || 0) <= 0) return false;
      entry.inventory[item.id] -= 1;
      saveToDisk();
      return true;
    },

    refundInventoryItem(playerId, shopItemId) {
      const id = normalizeId(playerId);
      if (!id) return;
      const item = getShopItem(String(shopItemId || ''));
      if (!item) return;
      const entry = getOrCreate(id);
      if (!entry) return;
      entry.inventory = normalizeInventory(entry.inventory);
      entry.inventory[item.id] = (entry.inventory[item.id] || 0) + 1;
      saveToDisk();
    },

    consumePendingFreeSpirit(playerId) {
      const id = normalizeId(playerId);
      if (!id) return false;
      const entry = players.get(id);
      if (!entry || !entry.pendingFreeSpirit) return false;
      entry.pendingFreeSpirit = false;
      saveToDisk();
      return true;
    },

    mergeAccounts(sourceId, targetId) {
      const srcId = normalizeId(sourceId);
      const dstId = normalizeId(targetId);
      if (!srcId || !dstId) {
        return { ok: false, error: '请填写有效的专属 ID' };
      }
      if (srcId === dstId) {
        return { ok: false, error: '不能合并到同一个账号' };
      }
      const src = players.get(srcId);
      if (!src) {
        return { ok: false, error: `未找到待合并账号 ${srcId} 的战绩记录` };
      }
      const existingDst = players.get(dstId);
      const dst = existingDst
        ? existingDst
        : createEmptyPlayerStats(dstId, src.name);

      dst.handsPlayed += src.handsPlayed || 0;
      dst.handsWon += src.handsWon || 0;
      dst.sessionsPlayed += src.sessionsPlayed || 0;
      dst.totalNetProfit += src.totalNetProfit || 0;
      dst.bestSingleProfit = Math.max(dst.bestSingleProfit || 0, src.bestSingleProfit || 0);
      dst.soulsClaimed += src.soulsClaimed || 0;
      dst.escapedAlive += src.escapedAlive || 0;
      dst.partsCut += src.partsCut || 0;
      dst.partsRedeemed += src.partsRedeemed || 0;
      dst.cheatsCaught += src.cheatsCaught || 0;
      dst.objectionsWon += src.objectionsWon || 0;
      dst.beheadings += src.beheadings || 0;
      dst.carryoverChips =
        Math.max(0, Math.floor(Number(dst.carryoverChips || 0))) +
        Math.max(0, Math.floor(Number(src.carryoverChips || 0)));
      dst.walletCoins =
        Math.max(0, Math.floor(Number(dst.walletCoins || 0))) +
        Math.max(0, Math.floor(Number(src.walletCoins || 0)));
      const dstInv = normalizeInventory(dst.inventory);
      const srcInv = normalizeInventory(src.inventory);
      for (const key of Object.keys(dstInv)) {
        dstInv[key] += srcInv[key];
      }
      dst.inventory = dstInv;
      dst.pendingFreeSpirit = Boolean(dst.pendingFreeSpirit || src.pendingFreeSpirit);
      dst.lastPlayedAt = Math.max(dst.lastPlayedAt || 0, src.lastPlayedAt || 0);

      const mergedSessions = [
        ...(Array.isArray(dst.recentSessions) ? dst.recentSessions : []),
        ...(Array.isArray(src.recentSessions) ? src.recentSessions : []),
      ]
        .sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0))
        .slice(0, MAX_RECENT_SESSIONS);
      dst.recentSessions = mergedSessions;

      players.set(dstId, dst);
      players.delete(srcId);
      saveToDisk();
      return { ok: true, stats: dst, mergedFrom: srcId };
    },

    getLeaderboard(limit = 30, viewerPlayerId = null) {
      const viewerNorm = normalizeId(viewerPlayerId);
      return Array.from(players.values())
        .sort((a, b) => {
          if (b.totalNetProfit !== a.totalNetProfit) return b.totalNetProfit - a.totalNetProfit;
          if (b.handsWon !== a.handsWon) return b.handsWon - a.handsWon;
          return b.lastPlayedAt - a.lastPlayedAt;
        })
        .slice(0, Math.max(1, Math.min(100, limit)))
        .map((p) => ({
          isSelf: viewerNorm !== '' && p.playerId === viewerNorm,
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

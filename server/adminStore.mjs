import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DEFAULT_ADMIN_PASSWORD = '888888';

export const DEFAULT_PERSISTENT_ROOMS = [
  {
    roomCode: 'MAIN',
    config: {
      roomName: '官方常驻牌桌',
      startingChips: 1000,
      smallBlind: 10,
      bigBlind: 20,
      allowCheating: true,
      allowBotCheating: false,
      durationMinutes: 0,
      autoDeal: true,
      turnTimeoutSeconds: 30,
      persistent: true,
      aiCatchLevel: 'medium',
      maxCarryoverRatio: 0.5,
      paused: false,
      botRotateMinutes: 15,
    },
    botCount: 0,
  },
];

function writeJsonAtomic(filePath, data) {
  if (!filePath) return;
  try {
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  } catch {
    // Keep operating in memory even if disk write fails
  }
}

function hashPassword(password, salt) {
  return crypto.scryptSync(String(password), String(salt), 32).toString('hex');
}

function timingSafeHexEqual(aHex, bHex) {
  try {
    const a = Buffer.from(aHex, 'hex');
    const b = Buffer.from(bHex, 'hex');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(aStr, bStr) {
  const aHash = crypto.createHash('sha256').update(String(aStr)).digest();
  const bHash = crypto.createHash('sha256').update(String(bStr)).digest();
  return crypto.timingSafeEqual(aHash, bHash);
}

/**
 * Persistent server-owner ("服主") password & permanent room config store.
 * Pass null file paths for pure in-memory testing.
 */
export function createAdminStore({
  adminConfigFilePath = null,
  persistentRoomsFilePath = null,
  adminPassword = null,
} = {}) {
  let savedSalt = null;
  let savedHash = null;
  let inMemoryCustomPassword = null;

  if (adminConfigFilePath && fs.existsSync(adminConfigFilePath)) {
    try {
      const raw = JSON.parse(fs.readFileSync(adminConfigFilePath, 'utf-8'));
      if (raw && typeof raw.salt === 'string' && typeof raw.hash === 'string') {
        savedSalt = raw.salt;
        savedHash = raw.hash;
      }
    } catch {
      // Ignore corrupt config safely
    }
  }

  function hasCustomConfiguredPassword() {
    if (inMemoryCustomPassword !== null) return true;
    if (savedSalt && savedHash) return true;
    if (adminPassword !== null && String(adminPassword).length > 0) return true;
    if (process.env.ADMIN_PASSWORD && String(process.env.ADMIN_PASSWORD).length > 0) return true;
    return false;
  }

  return {
    verifyPassword(input) {
      const candidate = String(input ?? '');
      if (!candidate) return false;
      // If password was changed via admin API during this process, honor it first
      if (savedSalt && savedHash) {
        return timingSafeHexEqual(hashPassword(candidate, savedSalt), savedHash);
      }
      if (inMemoryCustomPassword !== null) {
        return timingSafeStringEqual(candidate, inMemoryCustomPassword);
      }
      if (adminPassword !== null && String(adminPassword).length > 0) {
        return timingSafeStringEqual(candidate, String(adminPassword));
      }
      if (process.env.ADMIN_PASSWORD && String(process.env.ADMIN_PASSWORD).length > 0) {
        return timingSafeStringEqual(candidate, String(process.env.ADMIN_PASSWORD));
      }
      return timingSafeStringEqual(candidate, DEFAULT_ADMIN_PASSWORD);
    },

    setPassword(newPassword) {
      const clean = String(newPassword ?? '').trim();
      if (clean.length < 4 || clean.length > 64) {
        return { ok: false, error: '服主密码长度需为 4–64 个字符' };
      }
      const salt = crypto.randomBytes(16).toString('hex');
      const hash = hashPassword(clean, salt);
      savedSalt = salt;
      savedHash = hash;
      inMemoryCustomPassword = clean;
      writeJsonAtomic(adminConfigFilePath, { salt, hash, updatedAt: Date.now() });
      return { ok: true };
    },

    isUsingDefaultPassword() {
      return !hasCustomConfiguredPassword();
    },

    loadPersistentRooms() {
      if (persistentRoomsFilePath && fs.existsSync(persistentRoomsFilePath)) {
        try {
          const parsed = JSON.parse(fs.readFileSync(persistentRoomsFilePath, 'utf-8'));
          if (parsed && Array.isArray(parsed.rooms)) {
            return parsed.rooms;
          }
        } catch {
          // Fall back to default seeded room if file is corrupted
        }
      }
      return DEFAULT_PERSISTENT_ROOMS.map((r) => ({
        roomCode: r.roomCode,
        config: { ...r.config },
        botCount: r.botCount || 0,
      }));
    },

    savePersistentRooms(list) {
      const safe = Array.isArray(list) ? list : [];
      writeJsonAtomic(persistentRoomsFilePath, {
        rooms: safe,
        updatedAt: Date.now(),
      });
    },
  };
}

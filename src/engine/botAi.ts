import { evaluateBestHand } from './pokerEval.js';
import type { AiCatchLevel, BetActionType, Card, RoomState } from './types.js';

export const AI_CATCH_LEVEL_LABELS: Record<AiCatchLevel, string> = {
  low: '低等级',
  medium: '中等级',
  high: '高等级',
};

export interface BotPersona {
  id: string;
  name: string;
  /** Higher = tighter hand selection (-0.12 .. +0.14) */
  tightness: number;
  /** Higher = lowers raise threshold (-0.10 .. +0.18) */
  aggression: number;
  /** Probability of bluff bet when checked to (0.02 .. 0.32) */
  bluffRate: number;
  /** Probability of checking/smooth-calling a strong hand to trap (0.05 .. 0.45) */
  slowPlayRate: number;
  /** Preferred bet/raise sizing as fraction of pot (0.40 .. 1.15) */
  raiseSizePotRatio: number;
  /** Extra strength required above potOdds to call (0.06 .. 0.20) */
  callMargin: number;
  /** Minimum eff to call a single big blind preflop/cheap bet (0.22 .. 0.42) */
  limpCallThreshold: number;
  /** Minimum eff to call an all-in (0.48 .. 0.68) */
  allInThreshold: number;
  /** Random judgment noise range (0.08 .. 0.24) */
  noiseScale: number;
}

export const BOT_PERSONAS: readonly BotPersona[] = [
  {
    id: 'xiao_zhang',
    name: '小张',
    tightness: 0.09,
    aggression: 0.04,
    bluffRate: 0.08,
    slowPlayRate: 0.42,
    raiseSizePotRatio: 0.78,
    callMargin: 0.16,
    limpCallThreshold: 0.38,
    allInThreshold: 0.6,
    noiseScale: 0.11,
  },
  {
    id: 'xiao_jiang',
    name: '小江',
    tightness: -0.09,
    aggression: 0.16,
    bluffRate: 0.3,
    slowPlayRate: 0.06,
    raiseSizePotRatio: 1.05,
    callMargin: 0.06,
    limpCallThreshold: 0.24,
    allInThreshold: 0.5,
    noiseScale: 0.24,
  },
  {
    id: 'xiao_wang',
    name: '小王',
    tightness: -0.11,
    aggression: 0.11,
    bluffRate: 0.22,
    slowPlayRate: 0.08,
    raiseSizePotRatio: 0.88,
    callMargin: 0.08,
    limpCallThreshold: 0.22,
    allInThreshold: 0.48,
    noiseScale: 0.22,
  },
  {
    id: 'xiao_lin',
    name: '小林',
    tightness: 0.13,
    aggression: 0.05,
    bluffRate: 0.05,
    slowPlayRate: 0.35,
    raiseSizePotRatio: 1.15,
    callMargin: 0.19,
    limpCallThreshold: 0.42,
    allInThreshold: 0.64,
    noiseScale: 0.09,
  },
  {
    id: 'xiao_yao',
    name: '小姚',
    tightness: -0.04,
    aggression: 0.08,
    bluffRate: 0.26,
    slowPlayRate: 0.1,
    raiseSizePotRatio: 0.42,
    callMargin: 0.18,
    limpCallThreshold: 0.31,
    allInThreshold: 0.66,
    noiseScale: 0.15,
  },
  {
    id: 'xiao_li',
    name: '小李',
    tightness: 0.07,
    aggression: -0.09,
    bluffRate: 0.03,
    slowPlayRate: 0.12,
    raiseSizePotRatio: 0.48,
    callMargin: 0.14,
    limpCallThreshold: 0.36,
    allInThreshold: 0.68,
    noiseScale: 0.1,
  },
  {
    id: 'xiao_zhao',
    name: '小赵',
    tightness: -0.03,
    aggression: 0.07,
    bluffRate: 0.18,
    slowPlayRate: 0.2,
    raiseSizePotRatio: 0.65,
    callMargin: 0.11,
    limpCallThreshold: 0.29,
    allInThreshold: 0.56,
    noiseScale: 0.13,
  },
  {
    id: 'xiao_deng',
    name: '小邓',
    tightness: 0.02,
    aggression: 0.06,
    bluffRate: 0.12,
    slowPlayRate: 0.18,
    raiseSizePotRatio: 0.72,
    callMargin: 0.1,
    limpCallThreshold: 0.33,
    allInThreshold: 0.55,
    noiseScale: 0.08,
  },
  {
    id: 'xiao_hu',
    name: '小胡',
    tightness: 0.06,
    aggression: -0.03,
    bluffRate: 0.05,
    slowPlayRate: 0.14,
    raiseSizePotRatio: 0.5,
    callMargin: 0.14,
    limpCallThreshold: 0.36,
    allInThreshold: 0.65,
    noiseScale: 0.09,
  },
  {
    id: 'xiao_xi',
    name: '小习',
    tightness: 0.01,
    aggression: 0.13,
    bluffRate: 0.15,
    slowPlayRate: 0.06,
    raiseSizePotRatio: 0.92,
    callMargin: 0.11,
    limpCallThreshold: 0.32,
    allInThreshold: 0.54,
    noiseScale: 0.11,
  },
];

const DEFAULT_PERSONA = BOT_PERSONAS[7]; // 小邓

export function getBotPersona(styleIdOrName?: string): BotPersona {
  if (!styleIdOrName) return DEFAULT_PERSONA;
  return (
    BOT_PERSONAS.find((p) => p.id === styleIdOrName || p.name === styleIdOrName) ??
    DEFAULT_PERSONA
  );
}

export function pickRandomBotPersona(
  usedNames: Set<string>,
  excludeNames?: Set<string>,
  rng: () => number = Math.random
): BotPersona {
  const isExcluded = (p: BotPersona) => Boolean(excludeNames && excludeNames.has(p.name));
  const isUsed = (p: BotPersona) => usedNames.has(p.name);

  let pool = BOT_PERSONAS.filter((p) => !isUsed(p) && !isExcluded(p));
  if (pool.length === 0) pool = BOT_PERSONAS.filter((p) => !isUsed(p));
  if (pool.length === 0) pool = BOT_PERSONAS.filter((p) => !isExcluded(p));
  if (pool.length === 0) pool = [...BOT_PERSONAS];

  return pool[Math.floor(rng() * pool.length) % pool.length];
}

export function getAiCatchProbability(
  level: AiCatchLevel | undefined,
  unpunishedCheatCount: number
): number {
  const extra = Math.max(0, Math.floor(unpunishedCheatCount) - 1);
  if (level === 'low') {
    return Math.min(0.15, 0.06 + extra * 0.02);
  }
  if (level === 'high') {
    return Math.min(0.72, 0.34 + extra * 0.1);
  }
  return Math.min(0.38, 0.16 + extra * 0.05);
}

function estimatePreflopStrength(holeCards: Card[]): number {
  if (holeCards.length < 2) return 0.3;
  const [a, b] = holeCards[0].rank >= holeCards[1].rank ? [holeCards[0], holeCards[1]] : [holeCards[1], holeCards[0]];
  const suited = a.suit === b.suit;
  const gap = a.rank - b.rank;
  let score = 0.25 + (a.rank - 2) * 0.032 + (b.rank - 2) * 0.018;
  if (a.rank === b.rank) score += 0.28 + (a.rank / 14) * 0.16;
  if (suited) score += 0.06;
  if (gap === 1) score += 0.05;
  else if (gap === 2) score += 0.02;
  return Math.max(0.05, Math.min(0.99, score));
}

function estimatePostflopStrength(holeCards: Card[], communityCards: Card[]): number {
  if (holeCards.length < 2 || communityCards.length < 3) return estimatePreflopStrength(holeCards);
  const ev = evaluateBestHand([...holeCards, ...communityCards]);
  const base = ev.category / 9;
  const highKick = (ev.bestFive[0]?.rank ?? 8) / 14;
  return Math.min(0.99, 0.22 + base * 0.68 + highKick * 0.09);
}

export function decideBotAction(
  state: RoomState,
  seatIndex: number,
  rng: () => number = Math.random
): { action: BetActionType; raiseTo?: number } {
  const player = state.seats[seatIndex];
  if (!player || player.folded || player.allIn) {
    return { action: 'CHECK' };
  }

  const persona = getBotPersona(player.botStyleId || player.name);
  const toCall = Math.max(0, state.currentBet - player.streetBet);
  const strength =
    state.street === 'PREFLOP'
      ? estimatePreflopStrength(player.holeCards)
      : estimatePostflopStrength(player.holeCards, state.communityCards);
  const potOdds = toCall > 0 ? toCall / Math.max(1, state.pot + toCall) : 0;
  const noise = (rng() - 0.5) * persona.noiseScale;
  const eff = strength - persona.tightness + noise;

  const computeRaiseTarget = (sizeMultiplier = 1): number =>
    Math.min(
      player.streetBet + player.chips,
      state.currentBet +
        Math.max(
          state.minRaise,
          Math.floor(state.pot * persona.raiseSizePotRatio * sizeMultiplier)
        )
    );

  if (toCall === 0) {
    const canSlowPlay =
      (state.street === 'FLOP' || state.street === 'TURN') && strength >= 0.72;
    if (canSlowPlay && rng() < persona.slowPlayRate) {
      return { action: 'CHECK' };
    }
    if (eff > 0.66 - persona.aggression && player.chips > state.config.bigBlind) {
      const target = computeRaiseTarget(1);
      if (target > state.currentBet) return { action: 'RAISE', raiseTo: target };
    }
    if (player.chips > state.config.bigBlind && rng() < persona.bluffRate) {
      const bluffTarget = computeRaiseTarget(0.8);
      if (bluffTarget > state.currentBet) return { action: 'RAISE', raiseTo: bluffTarget };
    }
    return { action: 'CHECK' };
  }

  if (toCall >= player.chips) {
    return eff > persona.allInThreshold ? { action: 'ALL_IN' } : { action: 'FOLD' };
  }

  // Ambush shove with monster hand for heavy-sizing personas
  if (
    strength > 0.84 &&
    persona.raiseSizePotRatio >= 1.0 &&
    player.chips > toCall &&
    rng() < 0.35
  ) {
    return { action: 'ALL_IN' };
  }

  // Smooth-call slow-play trap with strong hands
  if (
    (state.street === 'FLOP' || state.street === 'TURN') &&
    strength >= 0.74 &&
    rng() < persona.slowPlayRate * 0.75
  ) {
    return { action: 'CALL' };
  }

  if (eff > 0.78 - persona.aggression && player.chips > toCall + state.minRaise) {
    const raiseTo = computeRaiseTarget(1.1);
    if (raiseTo > state.currentBet) return { action: 'RAISE', raiseTo };
  }

  if (
    player.chips > toCall + state.minRaise &&
    eff > 0.36 &&
    rng() < persona.bluffRate * 0.35
  ) {
    const bluffRaise = computeRaiseTarget(0.95);
    if (bluffRaise > state.currentBet) return { action: 'RAISE', raiseTo: bluffRaise };
  }

  if (
    eff > potOdds + persona.callMargin ||
    (toCall <= state.config.bigBlind && eff > persona.limpCallThreshold)
  ) {
    return { action: 'CALL' };
  }

  return { action: 'FOLD' };
}

export interface BotCheatDecision {
  kind: 'OBJECT';
  targetSeatIndex: number;
}

/**
 * AI bots never cheat — they play honest Texas Hold'em and occasionally catch a cheating human.
 */
export function maybeBotCheatOrObject(
  state: RoomState,
  botSeatIndex: number,
  rng: () => number = Math.random
): BotCheatDecision | null {
  const bot = state.seats[botSeatIndex];
  if (!bot || !bot.isBot || bot.folded || bot.dead) return null;

  if (!bot.falseObjectedThisHand && state.street !== 'WAITING') {
    const cheaters = state.seats.filter(
      (s): s is NonNullable<typeof s> => s !== null && s.seatIndex !== botSeatIndex && s.unpunishedCheatCount > 0
    );
    if (cheaters.length > 0) {
      const target = cheaters[Math.floor(rng() * cheaters.length)];
      const prob = getAiCatchProbability(state.config.aiCatchLevel, target.unpunishedCheatCount);
      if (rng() < prob) {
        return { kind: 'OBJECT', targetSeatIndex: target.seatIndex };
      }
    }
  }

  return null;
}

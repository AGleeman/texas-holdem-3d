import { evaluateBestHand } from './pokerEval.js';
import type { AiCatchLevel, BetActionType, Card, RoomState } from './types.js';

export const AI_CATCH_LEVEL_LABELS: Record<AiCatchLevel, string> = {
  low: '低等级',
  medium: '中等级',
  high: '高等级',
};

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

  const toCall = Math.max(0, state.currentBet - player.streetBet);
  const strength =
    state.street === 'PREFLOP'
      ? estimatePreflopStrength(player.holeCards)
      : estimatePostflopStrength(player.holeCards, state.communityCards);
  const potOdds = toCall > 0 ? toCall / Math.max(1, state.pot + toCall) : 0;
  const noise = (rng() - 0.5) * 0.16;
  const eff = strength + noise;

  if (toCall === 0) {
    if (eff > 0.66 && player.chips > state.config.bigBlind) {
      const target = Math.min(
        player.streetBet + player.chips,
        state.currentBet + Math.max(state.minRaise, Math.floor(state.pot * 0.55))
      );
      if (target > state.currentBet) return { action: 'RAISE', raiseTo: target };
    }
    return { action: 'CHECK' };
  }

  if (toCall >= player.chips) {
    return eff > 0.58 ? { action: 'ALL_IN' } : { action: 'FOLD' };
  }

  if (eff > 0.78 && player.chips > toCall + state.minRaise) {
    const raiseTo = Math.min(
      player.streetBet + player.chips,
      state.currentBet + Math.max(state.minRaise, Math.floor(state.pot * 0.7))
    );
    if (raiseTo > state.currentBet) return { action: 'RAISE', raiseTo };
  }

  if (eff > potOdds + 0.14 || (toCall <= state.config.bigBlind && eff > 0.34)) {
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

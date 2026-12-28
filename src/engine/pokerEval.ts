import type { Card, HandEvaluation, Rank, Suit } from './types.js';

export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const SUIT_SYMBOL: Record<Suit, string> = {
  S: '♠',
  H: '♥',
  D: '♦',
  C: '♣',
};

const RANK_LABEL: Record<Rank, string> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank, id: `${suit}${rank}` });
    }
  }
  return deck;
}

export function shuffleDeck<T>(items: T[], rng: () => number = Math.random): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function formatRank(rank: Rank): string {
  return RANK_LABEL[rank];
}

export function formatSuit(suit: Suit): string {
  return SUIT_SYMBOL[suit];
}

export function formatCard(card: Card): string {
  return `${SUIT_SYMBOL[card.suit]}${RANK_LABEL[card.rank]}`;
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'H' || suit === 'D';
}

/**
 * Base-15 positional encoding so any category (0..9) + up to 5 tiebreaker ranks (2..14)
 * maps cleanly to a unique comparable integer (< 15^6 = 11,390,625, exact in JS number).
 */
function encodeScore(category: number, tiebreakers: number[]): number {
  let score = category;
  for (let i = 0; i < 5; i++) {
    score = score * 15 + (tiebreakers[i] ?? 0);
  }
  return score;
}

function getStraightHigh(sortedDescRanks: number[]): number {
  const unique: number[] = [];
  for (const r of sortedDescRanks) {
    if (unique.length === 0 || unique[unique.length - 1] !== r) unique.push(r);
  }
  if (unique.length !== 5) return 0;
  // Normal straight
  if (unique[0] - unique[4] === 4) return unique[0];
  // Ace-low wheel: A, 5, 4, 3, 2
  if (
    unique[0] === 14 &&
    unique[1] === 5 &&
    unique[2] === 4 &&
    unique[3] === 3 &&
    unique[4] === 2
  ) {
    return 5;
  }
  return 0;
}

function evaluateFive(cards: Card[]): HandEvaluation {
  const sorted = cards.slice().sort((a, b) => b.rank - a.rank);
  const ranks = sorted.map((c) => c.rank);
  const isFlush = sorted.every((c) => c.suit === sorted[0].suit);
  const straightHigh = getStraightHigh(ranks);

  if (isFlush && straightHigh > 0) {
    if (straightHigh === 14) {
      return {
        category: 9,
        score: encodeScore(9, [14]),
        bestFive: sorted,
        label: '皇家同花顺',
      };
    }
    return {
      category: 8,
      score: encodeScore(8, [straightHigh]),
      bestFive: sorted,
      label: `同花顺 (${formatRank(straightHigh as Rank)}高)`,
    };
  }

  const countMap = new Map<number, number>();
  for (const r of ranks) {
    countMap.set(r, (countMap.get(r) ?? 0) + 1);
  }
  const groups = Array.from(countMap.entries()).sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0] - a[0];
  });

  if (groups[0][1] === 4) {
    const quad = groups[0][0];
    const kicker = groups[1][0];
    return {
      category: 7,
      score: encodeScore(7, [quad, kicker]),
      bestFive: sorted,
      label: `四条 ${formatRank(quad as Rank)}`,
    };
  }

  if (groups[0][1] === 3 && groups[1][1] === 2) {
    const trips = groups[0][0];
    const pair = groups[1][0];
    return {
      category: 6,
      score: encodeScore(6, [trips, pair]),
      bestFive: sorted,
      label: `葫芦 (${formatRank(trips as Rank)}带${formatRank(pair as Rank)})`,
    };
  }

  if (isFlush) {
    return {
      category: 5,
      score: encodeScore(5, ranks),
      bestFive: sorted,
      label: `同花 (${formatRank(ranks[0] as Rank)}高)`,
    };
  }

  if (straightHigh > 0) {
    return {
      category: 4,
      score: encodeScore(4, [straightHigh]),
      bestFive: sorted,
      label: `顺子 (${formatRank(straightHigh as Rank)}高)`,
    };
  }

  if (groups[0][1] === 3) {
    const trips = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 3,
      score: encodeScore(3, [trips, kickers[0], kickers[1]]),
      bestFive: sorted,
      label: `三条 ${formatRank(trips as Rank)}`,
    };
  }

  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const highPair = groups[0][0];
    const lowPair = groups[1][0];
    const kicker = groups[2][0];
    return {
      category: 2,
      score: encodeScore(2, [highPair, lowPair, kicker]),
      bestFive: sorted,
      label: `两对 (${formatRank(highPair as Rank)}/${formatRank(lowPair as Rank)})`,
    };
  }

  if (groups[0][1] === 2) {
    const pair = groups[0][0];
    const kickers = groups.slice(1).map((g) => g[0]);
    return {
      category: 1,
      score: encodeScore(1, [pair, kickers[0], kickers[1], kickers[2]]),
      bestFive: sorted,
      label: `一对 ${formatRank(pair as Rank)}`,
    };
  }

  return {
    category: 0,
    score: encodeScore(0, ranks),
    bestFive: sorted,
    label: `高牌 ${formatRank(ranks[0] as Rank)}`,
  };
}

export function evaluateBestHand(cards: Card[]): HandEvaluation {
  if (cards.length < 5) {
    throw new Error(`Need at least 5 cards to evaluate a hand, got ${cards.length}`);
  }
  if (cards.length === 5) {
    return evaluateFive(cards);
  }
  let best: HandEvaluation | null = null;
  const n = cards.length;
  for (let a = 0; a < n - 4; a++) {
    for (let b = a + 1; b < n - 3; b++) {
      for (let c = b + 1; c < n - 2; c++) {
        for (let d = c + 1; d < n - 1; d++) {
          for (let e = d + 1; e < n; e++) {
            const ev = evaluateFive([cards[a], cards[b], cards[c], cards[d], cards[e]]);
            if (!best || ev.score > best.score) best = ev;
          }
        }
      }
    }
  }
  return best!;
}

export function compareHands(a: HandEvaluation, b: HandEvaluation): number {
  return a.score - b.score;
}

/**
 * Simple card attractiveness score used when the dealer secretly offers 3 better cards on bribe.
 */
export function scoreCardAttractiveness(card: Card, holeCards: Card[], communityCards: Card[]): number {
  let score = card.rank;
  const known = [...holeCards, ...communityCards];
  const matches = known.filter((c) => c.rank === card.rank).length;
  if (matches >= 1) score += 10 * matches;
  const suitMatches = known.filter((c) => c.suit === card.suit).length;
  if (suitMatches >= 2) score += 5 * suitMatches;
  if (card.rank >= 12) score += 4;
  return score;
}

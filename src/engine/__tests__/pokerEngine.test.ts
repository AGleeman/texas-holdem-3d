import { describe, expect, it } from 'vitest';
import {
  BODY_PART_CHIP_VALUES,
  BODY_PART_REDEEM_COSTS,
  BODY_PART_SEQUENCE,
  computeBribeZoneWidth,
  countMissingParts,
  createFullBodyParts,
  getBodyPartChipValue,
  getBodyPartRedeemCost,
  getBossReturnStyle,
  getCheatTwitchProfile,
  getHoldPose,
  getIdleTwitchProfile,
  getIdleTwitchTierPreview,
  getQteDifficulty,
  getVisionState,
  loseNextBodyPart,
} from '../bodyParts.js';
import { createDeck, evaluateBestHand, compareHands } from '../pokerEval.js';
import {
  BOT_PERSONAS,
  decideBotAction,
  getAiCatchProbability,
  maybeBotCheatOrObject,
} from '../botAi.js';
import {
  addBot,
  addBotAsAdmin,
  adminUpdateConfig,
  buildClientView,
  buildSidePots,
  callObjection,
  computeCarryoverBank,
  createRoomState,
  drinkTableDrink,
  exchangeBodyPartForChips,
  getMaxCarryoverChips,
  handleBetAction,
  handleTurnTimeout,
  joinRoom,
  kickPlayer,
  leaveRoom,
  markPlayerDisconnected,
  orderCocktail,
  redeemBodyPart,
  resetGame,
  resolveCheatBribe,
  resolveCheatSwap,
  rotateBots,
  serveFreeSpirit,
  setBossAway,
  setSeatParked,
  sitDown,
  specifyBribeDeal,
  standUp,
  startCheatBribe,
  startCheatSwap,
  startGame,
  startNextHand,
  toggleReady,
  updateConfig,
  updatePlayerAppearance,
  useTableProp,
} from '../pokerEngine.js';
import {
  COCKTAIL_DURATION_MS,
  SPIRIT_DURATION_MS,
  computeDrunkIntensity,
  computeNormalizedWalletCoins,
  scaleTableChipPrice,
} from '../items.js';
import type { Card } from '../types.js';

function c(id: string): Card {
  const suit = id[0] as Card['suit'];
  const rank = Number(id.slice(1)) as Card['rank'];
  return { suit, rank, id };
}

function assertDeckInvariant(
  deck: Card[],
  holeCardsList: Card[][],
  community: Card[],
  riggedQueue: Card[] = []
) {
  const all = [...deck, ...riggedQueue, ...community, ...holeCardsList.flat()];
  expect(all.length).toBe(52);
  const uniq = new Set(all.map((x) => x.id));
  expect(uniq.size).toBe(52);
}

describe('pokerEval', () => {
  it('recognizes all 10 hand categories and wheel straight', () => {
    const royal = evaluateBestHand([c('S14'), c('S13'), c('S12'), c('S11'), c('S10'), c('H2'), c('C3')]);
    const sf = evaluateBestHand([c('H9'), c('H8'), c('H7'), c('H6'), c('H5'), c('D2'), c('C14')]);
    const wheel = evaluateBestHand([c('S14'), c('H2'), c('D3'), c('C4'), c('S5'), c('H9'), c('D13')]);
    const highStraight = evaluateBestHand([c('S6'), c('H2'), c('D3'), c('C4'), c('S5'), c('H9'), c('D13')]);
    const quads = evaluateBestHand([c('S8'), c('H8'), c('D8'), c('C8'), c('S14')]);
    const fullHouse = evaluateBestHand([c('S7'), c('H7'), c('D7'), c('C2'), c('S2')]);
    const flush = evaluateBestHand([c('D14'), c('D10'), c('D7'), c('D4'), c('D2')]);
    const trips = evaluateBestHand([c('S9'), c('H9'), c('D9'), c('C13'), c('S2')]);
    const twoPair = evaluateBestHand([c('S11'), c('H11'), c('D4'), c('C4'), c('S14')]);
    const onePair = evaluateBestHand([c('S10'), c('H10'), c('D14'), c('C7'), c('S2')]);
    const highCard = evaluateBestHand([c('S14'), c('H11'), c('D8'), c('C4'), c('S2')]);

    expect(royal.category).toBe(9);
    expect(sf.category).toBe(8);
    expect(quads.category).toBe(7);
    expect(fullHouse.category).toBe(6);
    expect(flush.category).toBe(5);
    expect(wheel.category).toBe(4);
    expect(highStraight.category).toBe(4);
    expect(compareHands(highStraight, wheel)).toBeGreaterThan(0);
    expect(trips.category).toBe(3);
    expect(twoPair.category).toBe(2);
    expect(onePair.category).toBe(1);
    expect(highCard.category).toBe(0);
    expect(createDeck().length).toBe(52);
  });
});

describe('bodyParts progression, part-driven QTE, wash-cut, and selective redemption', () => {
  it('loses parts strictly rightHand -> leftHand -> rightFoot -> leftFoot -> nose -> rightEye -> leftEye', () => {
    let parts = createFullBodyParts();
    const lostOrder: string[] = [];
    for (let i = 0; i < BODY_PART_SEQUENCE.length; i++) {
      const res = loseNextBodyPart(parts);
      parts = res.nextParts;
      lostOrder.push(res.lostPart!);
    }
    expect(lostOrder).toEqual(['rightHand', 'leftHand', 'rightFoot', 'leftFoot', 'nose', 'rightEye', 'leftEye']);
    expect(countMissingParts(parts)).toBe(7);
    expect(getHoldPose(parts)).toBe('mouth');
    expect(getVisionState(parts)).toBe('blind');
  });

  it('ties QTE jitter/sway/rotate to exact missing parts with zero card blur', () => {
    const parts = createFullBodyParts();
    const d0 = getQteDifficulty(parts);
    expect(d0.jitterPx).toBe(0);
    expect(d0.swayPx).toBe(0);
    expect(d0.rotateDeg).toBe(0);
    expect(d0.blurLevel).toBe(0);
    expect(d0.blindFlicker).toBe(false);

    parts.rightHand = false;
    const d1 = getQteDifficulty(parts);
    expect(d1.jitterPx).toBe(1.5);
    expect(d1.swayPx).toBe(0);
    expect(d1.rotateDeg).toBe(0);
    expect(d1.blurLevel).toBe(0);

    parts.leftHand = false;
    const d2 = getQteDifficulty(parts);
    expect(d2.jitterPx).toBe(4);
    expect(d2.swayPx).toBe(7);
    expect(d2.rotateDeg).toBe(0);
    expect(d2.blurLevel).toBe(0);

    parts.rightFoot = false;
    const d3 = getQteDifficulty(parts);
    expect(d3.jitterPx).toBe(8);
    expect(d3.swayPx).toBe(15);
    expect(d3.rotateDeg).toBe(0);
    expect(d3.blurLevel).toBe(0);

    parts.leftFoot = false;
    const d4 = getQteDifficulty(parts);
    expect(d4.jitterPx).toBe(9);
    expect(d4.rotateDeg).toBe(9);
    expect(d4.blurLevel).toBe(0);

    // Restoring only leftFoot immediately clears rotation back to 0!
    parts.leftFoot = true;
    const dAfterRedeem = getQteDifficulty(parts);
    expect(dAfterRedeem.rotateDeg).toBe(0);
    expect(dAfterRedeem.jitterPx).toBe(8);
  });

  it('supports selective redemption scaled proportionally by startingChips and keeps netProfit exact', () => {
    for (const k of BODY_PART_SEQUENCE) {
      expect(BODY_PART_REDEEM_COSTS[k]).toBeGreaterThan(BODY_PART_CHIP_VALUES[k]);
      expect(getBodyPartChipValue(k, 500)).toBe(Math.round(BODY_PART_CHIP_VALUES[k] * 0.5));
      expect(getBodyPartChipValue(k, 2000)).toBe(BODY_PART_CHIP_VALUES[k] * 2);
      expect(getBodyPartRedeemCost(k, 5000)).toBe(BODY_PART_REDEEM_COSTS[k] * 5);
    }

    const st = createRoomState('REDM', 'p1', 'Tester', { startingChips: 2000 });
    sitDown(st, 'p1', 0);
    expect(st.config.smallBlind).toBe(20);
    expect(st.config.bigBlind).toBe(40);
    expect(st.seats[0]!.chips).toBe(2000);

    // Wash-cut rightHand, leftHand, rightFoot, leftFoot (2x scaled values)
    for (let i = 0; i < 4; i++) {
      expect(exchangeBodyPartForChips(st, 'p1').ok).toBe(true);
    }
    const chipsBeforeRedeem = st.seats[0]!.chips;
    expect(buildClientView(st, 'p1').selfPrivate?.redeemableParts.length).toBe(4);

    // Selectively redeem leftFoot (2x scaled cost)
    const scaledLeftFootCost = getBodyPartRedeemCost('leftFoot', 2000);
    const scaledRightFootCost = getBodyPartRedeemCost('rightFoot', 2000);
    const red = redeemBodyPart(st, 'p1', 'leftFoot');
    expect(red.ok).toBe(true);
    expect(st.seats[0]!.bodyParts.leftFoot).toBe(true);
    expect(st.seats[0]!.bodyParts.rightFoot).toBe(false);
    expect(st.seats[0]!.chips).toBe(chipsBeforeRedeem - scaledLeftFootCost);
    expect(buildClientView(st, 'p1').selfPrivate?.qteDifficulty.rotateDeg).toBe(0);

    // Block redeeming if chips <= cost
    st.seats[0]!.chips = scaledRightFootCost;
    expect(redeemBodyPart(st, 'p1', 'rightFoot').ok).toBe(false);
  });

  it('applies custom startingChips to players and bots and decreases subtle twitch as limbs are lost', () => {
    const st = createRoomState('CHIP', 'p1', 'Host', { startingChips: 5000 });
    sitDown(st, 'p1', 0);
    addBot(st, 'p1');
    expect(st.seats[0]!.chips).toBe(5000);
    expect(st.seats[1]!.chips).toBe(5000);

    const parts = createFullBodyParts();
    let prevAmp = Infinity;
    let prevDur = Infinity;
    for (let i = 0; i <= BODY_PART_SEQUENCE.length; i++) {
      const prof = getCheatTwitchProfile(parts);
      const slow = getIdleTwitchTierPreview(i, 'slow');
      const fast = getIdleTwitchTierPreview(i, 'fast');
      const cheatRate = prof.frequency / (prof.durationMs / 1000);
      const slowRate = slow.frequency / (slow.durationMs / 1000);
      const fastRate = fast.frequency / (fast.durationMs / 1000);
      const idleRand = getIdleTwitchProfile(parts);
      const idleRandRate = idleRand.frequency / (idleRand.durationMs / 1000);

      expect(prof.missingCount).toBe(i);
      expect(prof.amplitude).toBeLessThanOrEqual(0.03);
      expect(slow.amplitude).toBeLessThanOrEqual(0.035);
      expect(fast.amplitude).toBeLessThanOrEqual(0.035);
      expect(slow.amplitude).toBeGreaterThan(prof.amplitude);
      expect(fast.amplitude).toBeGreaterThan(prof.amplitude);
      expect(slowRate).toBeLessThan(cheatRate * 0.5);
      expect(fastRate).toBeGreaterThan(cheatRate * 2.0);
      expect(idleRandRate).not.toBeCloseTo(cheatRate, 2);
      expect(prof.amplitude).toBeLessThan(prevAmp);
      expect(prof.durationMs).toBeLessThan(prevDur);
      prevAmp = prof.amplitude;
      prevDur = prof.durationMs;
      if (i < BODY_PART_SEQUENCE.length) parts[BODY_PART_SEQUENCE[i]] = false;
    }

    const small = computeBribeZoneWidth(20, 20, 'right_hand');
    const large = computeBribeZoneWidth(400, 20, 'right_hand');
    expect(small).toBeLessThan(large);
  });
});

describe('pokerEngine lifecycle, dealing-only bribe, objection, and beheading', () => {
  it('supports 2-player heads-up, 10-player full table, and accurate side pots', () => {
    const st2 = createRoomState('HU01', 'p1', 'Alice');
    joinRoom(st2, 'p2', 'Bob');
    sitDown(st2, 'p1', 0);
    sitDown(st2, 'p2', 5);
    toggleReady(st2, 'p1', true);
    toggleReady(st2, 'p2', true);
    expect(startGame(st2, 'p1').ok).toBe(true);
    expect(st2.smallBlindSeatIndex).toBe(st2.dealerSeatIndex);

    const st10 = createRoomState('FULL', 'p0', 'P0');
    for (let i = 0; i < 10; i++) {
      if (i > 0) joinRoom(st10, `p${i}`, `P${i}`);
      sitDown(st10, `p${i}`, i);
      toggleReady(st10, `p${i}`, true);
    }
    expect(startGame(st10, 'p0').ok).toBe(true);
    assertDeckInvariant(
      st10.deck,
      st10.seats.filter(Boolean).map((s) => s!.holeCards),
      st10.communityCards
    );

    st2.seats[0]!.totalContribution = 100;
    st2.seats[5]!.totalContribution = 300;
    const pots = buildSidePots(st2.seats);
    expect(pots[0].amount).toBe(200);
  });

  it('queues rigged next community card via SPECIFY_DEAL and DEAL_FAVOR while keeping 52 unique cards', () => {
    const st = createRoomState('BRIB', 'p1', 'Alice');
    joinRoom(st, 'p2', 'Bob');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p2', true);
    startGame(st, 'p1', () => 0.3);

    // Bribe with SPECIFY_DEAL
    const bribe = startCheatBribe(st, 'p1', 100, 'SPECIFY_DEAL');
    expect(bribe.ok).toBe(true);
    const res = resolveCheatBribe(st, 'p1', bribe.data!.session.sessionId, true);
    expect(res.ok).toBe(true);
    expect(st.seats[0]!.bribeSpecifyPending).toBe(true);

    // Trying a card already held by opponent fails WITHOUT clearing pending
    const oppCard = st.seats[1]!.holeCards[0];
    const badPick = specifyBribeDeal(st, 'p1', oppCard.id);
    expect(badPick.ok).toBe(false);
    expect(st.seats[0]!.bribeSpecifyPending).toBe(true);

    // Valid deck card is queued and survives opponent swap shuffle
    const wanted = st.deck[st.deck.length - 1];
    expect(specifyBribeDeal(st, 'p1', wanted.id).ok).toBe(true);
    expect(st.seats[0]!.bribeSpecifyPending).toBe(false);
    assertDeckInvariant(
      st.deck,
      [st.seats[0]!.holeCards, st.seats[1]!.holeCards],
      st.communityCards,
      st.riggedCommunityQueue
    );

    const swap = startCheatSwap(st, 'p2', 0);
    resolveCheatSwap(st, 'p2', swap.data!.session.sessionId, true, 0);

    // Advance to flop -> wanted card MUST appear first!
    const turnPid = st.seats[st.currentTurnSeatIndex!]!.playerId;
    const otherPid = turnPid === 'p1' ? 'p2' : 'p1';
    handleBetAction(st, turnPid, 'CALL');
    handleBetAction(st, otherPid, 'CHECK');
    expect(st.street).toBe('FLOP');
    expect(st.communityCards[0].id).toBe(wanted.id);
    assertDeckInvariant(
      st.deck,
      [st.seats[0]!.holeCards, st.seats[1]!.holeCards],
      st.communityCards,
      st.riggedCommunityQueue
    );

    // On Flop, DEAL_FAVOR queues a rigged Turn card cleanly
    const b2 = startCheatBribe(st, 'p1', 100, 'DEAL_FAVOR');
    expect(b2.ok).toBe(true);
    expect(resolveCheatBribe(st, 'p1', b2.data!.session.sessionId, true).ok).toBe(true);
    expect(st.riggedCommunityQueue.length).toBe(1);
    const favoredCard = st.riggedCommunityQueue[0];
    const t1 = st.seats[st.currentTurnSeatIndex!]!.playerId;
    const t2 = t1 === 'p1' ? 'p2' : 'p1';
    handleBetAction(st, t1, 'CHECK');
    handleBetAction(st, t2, 'CHECK');
    expect(st.street).toBe('TURN');
    expect(st.communityCards[3].id).toBe(favoredCard.id);
  });

  it('beheads already-blind player on false accusation and ends game', () => {
    const st = createRoomState('HEAD', 'p1', 'Alice');
    joinRoom(st, 'p2', 'Bob');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p2', true);
    startGame(st, 'p1');

    // Make p1 blind (all 7 parts gone)
    st.seats[0]!.bodyParts = {
      rightHand: false,
      leftHand: false,
      rightFoot: false,
      leftFoot: false,
      nose: false,
      rightEye: false,
      leftEye: false,
    };
    const objRes = callObjection(st, 'p1', 1);
    expect(objRes.ok).toBe(true);
    expect(objRes.data?.beheaded).toBe(true);
    expect(st.seats[0]!.beheaded).toBe(true);
    expect(st.seats[0]!.dead).toBe(true);
    expect(st.street).toBe('GAME_OVER');
    expect(st.gameOverReason).toContain('砍头');
    expect(objRes.effects?.partLoss?.part).toBe('head');

    // Reset restores head and life
    expect(resetGame(st, 'p1').ok).toBe(true);
    expect(st.seats[0]!.beheaded).toBe(false);
    expect(st.seats[0]!.dead).toBe(false);
  });

  it('locks branded seat against switching or standing up while allowing room exit', () => {
    const st = createRoomState('LOCK', 'p1', 'Alice');
    expect(sitDown(st, 'p1', 4).ok).toBe(true);
    expect(st.seats[4]?.playerId).toBe('p1');

    // Cannot switch to another seat
    expect(sitDown(st, 'p1', 0).ok).toBe(false);
    expect(st.seats[4]?.playerId).toBe('p1');
    expect(st.seats[0]).toBeNull();

    // Cannot stand up
    expect(standUp(st, 'p1').ok).toBe(false);
    expect(st.seats[4]?.playerId).toBe('p1');

    // Leaving the room still vacates the seat cleanly
    expect(leaveRoom(st, 'p1').ok).toBe(true);
    expect(st.seats[4]).toBeNull();
  });

  it('automatically hands over host on leave, disconnect, and re-entry into an empty room', () => {
    const st = createRoomState('HOST', 'p1', 'Host');
    joinRoom(st, 'p2', 'P2');
    joinRoom(st, 'p3', 'P3');
    joinRoom(st, 'pDead', 'DeadGuy');

    // pDead sits at seat 0 but is dead; p2 sits at seat 2 alive; p3 stays unseated
    sitDown(st, 'p1', 4);
    sitDown(st, 'pDead', 0);
    st.seats[0]!.dead = true;
    sitDown(st, 'p2', 2);

    // Host leaves -> prefers alive seated lowest seatIndex (p2 over pDead & unseated p3)
    leaveRoom(st, 'p1');
    expect(st.hostPlayerId).toBe('p2');

    // New host disconnects -> next priority is connected seated (pDead before unseated p3)
    markPlayerDisconnected(st, 'p2');
    expect(st.hostPlayerId).toBe('pDead');

    // pDead leaves -> hands over to remaining connected unseated human (p3)
    leaveRoom(st, 'pDead');
    expect(st.hostPlayerId).toBe('p3');

    // Everyone leaves, then a brand-new player joins -> automatically becomes host
    leaveRoom(st, 'p3');
    leaveRoom(st, 'p2');
    expect(st.hostPlayerId).toBe('');
    joinRoom(st, 'p4', 'NewHost');
    expect(st.hostPlayerId).toBe('p4');
  });

  it('requires force flag to start game when players are not ready', () => {
    const st = createRoomState('FRCE', 'p1', 'Host');
    joinRoom(st, 'p2', 'Guest');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    toggleReady(st, 'p1', true);

    expect(startGame(st, 'p1').ok).toBe(false);
    expect(st.street).toBe('WAITING');

    expect(startGame(st, 'p1', Math.random, true).ok).toBe(true);
    expect(st.street).toBe('PREFLOP');
    expect(st.seats[1]?.ready).toBe(true);
  });

  it('cleans up streetBet and cheat sessions on settlement, rotates cleanly into next hand, and handles short-stack blind all-in', () => {
    const st = createRoomState('SETL', 'p1', 'Host');
    joinRoom(st, 'p2', 'Guest');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p2', true);
    expect(startGame(st, 'p1', () => 0.4).ok).toBe(true);
    const totalChips = st.seats[0]!.chips + st.seats[1]!.chips + st.pot;
    const prevDealer = st.dealerSeatIndex;

    // Open a swap session + cheat flag + peek info, then resolve via all-in showdown
    startCheatSwap(st, 'p1', 0);
    st.seats[1]!.peekInfo = { kind: 'COMMUNITY', description: 'test', card: st.deck[0] };
    st.seats[1]!.bribeSpecifyPending = true;
    const firstId = st.seats[st.currentTurnSeatIndex!]!.playerId;
    const secondId = firstId === 'p1' ? 'p2' : 'p1';
    handleBetAction(st, firstId, 'CALL');
    handleBetAction(st, secondId, 'CHECK');
    // Check through flop, turn, and river to reach SHOWDOWN with both surviving
    while (st.street !== 'SHOWDOWN' && st.street !== 'GAME_OVER') {
      const actor = st.seats[st.currentTurnSeatIndex!]!.playerId;
      handleBetAction(st, actor, 'CHECK');
    }

    expect(st.street).toBe('SHOWDOWN');
    expect(st.pot).toBe(0);
    expect(st.deadPotContribution).toBe(0);
    expect(st.currentBet).toBe(0);
    expect(st.currentTurnSeatIndex).toBeNull();
    expect(st.riggedCommunityQueue).toHaveLength(0);
    for (const s of [st.seats[0]!, st.seats[1]!]) {
      expect(s.streetBet).toBe(0);
      expect(s.actedThisStreet).toBe(false);
      expect(s.cheatedThisStreet).toBe(false);
      expect(s.activeSwapSession).toBeNull();
      expect(s.activeBribeSession).toBeNull();
      expect(s.bribeSpecifyPending).toBe(false);
      expect(s.peekInfo).toBeNull();
    }
    expect(st.seats[0]!.chips + st.seats[1]!.chips).toBe(totalChips);

    // If both survive, next hand resets communityCards & rotates dealer cleanly
    if (st.seats[0]!.chips > 0 && st.seats[1]!.chips > 0) {
      expect(startNextHand(st, 'p1', () => 0.5).ok).toBe(true);
      expect(st.communityCards).toHaveLength(0);
      expect(st.lastShowdown).toBeNull();
      expect(st.dealerSeatIndex).not.toBe(prevDealer);
      assertDeckInvariant(st.deck, [st.seats[0]!.holeCards, st.seats[1]!.holeCards], st.communityCards);
    }

    // Short-stack blind all-in auto-settles without hanging on an empty preflop turn
    const ss = createRoomState('SHRT', 'p1', 'Host');
    joinRoom(ss, 'p2', 'Short');
    sitDown(ss, 'p1', 0);
    sitDown(ss, 'p2', 1);
    ss.seats[0]!.chips = 1000;
    ss.seats[1]!.chips = ss.config.smallBlind;
    toggleReady(ss, 'p1', true);
    toggleReady(ss, 'p2', true);
    const shortTotal = 1000 + ss.config.smallBlind;
    expect(startGame(ss, 'p1', () => 0.2).ok).toBe(true);
    expect(['SHOWDOWN', 'GAME_OVER']).toContain(ss.street);
    expect(ss.pot).toBe(0);
    expect(ss.seats[0]!.chips + ss.seats[1]!.chips).toBe(shortTotal);
  });

  it('allows host to kick players/AI and preserves dead-money chips in the pot', () => {
    const st = createRoomState('KICK', 'p1', 'Host');
    joinRoom(st, 'p2', 'P2');
    joinRoom(st, 'p3', 'P3');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    sitDown(st, 'p3', 2);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p2', true);
    toggleReady(st, 'p3', true);
    startGame(st, 'p1', () => 0.3);

    // Non-host and self-kick rejected
    expect(kickPlayer(st, 'p2', 0).ok).toBe(false);
    expect(kickPlayer(st, 'p1', 0).ok).toBe(false);

    // Kick p2 after p2 has contributed blinds/chips
    const totalBefore = st.seats[0]!.chips + st.seats[1]!.chips + st.seats[2]!.chips + st.pot;
    const p2Lost = st.seats[1]!.totalContribution;
    const p2ChipsLeft = st.seats[1]!.chips;
    expect(kickPlayer(st, 'p1', 1).ok).toBe(true);
    expect(st.seats[1]).toBeNull();
    expect(st.deadPotContribution).toBe(p2Lost);

    // Finish hand and verify chip conservation (remaining players receive dead money)
    for (let step = 0; step < 30 && st.street !== 'SHOWDOWN' && st.street !== 'GAME_OVER'; step++) {
      const actorSeat = st.seats[st.currentTurnSeatIndex!]!;
      const needCall = st.currentBet > actorSeat.streetBet;
      handleBetAction(st, actorSeat.playerId, needCall ? 'CALL' : 'CHECK');
    }
    expect(st.street).toBe('SHOWDOWN');
    expect(st.deadPotContribution).toBe(0);
    expect(st.seats[0]!.chips + st.seats[2]!.chips).toBe(totalBefore - p2ChipsLeft);
  });

  it('keeps showdown visible on all-in bust so player can wash-cut limbs to continue, ending only when parts are exhausted', () => {
    const st = createRoomState('BUST', 'p1', 'Host', { startingChips: 1000 });
    joinRoom(st, 'p2', 'Guest');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p2', true);
    expect(startGame(st, 'p1', () => 0.35).ok).toBe(true);

    const firstId = st.seats[st.currentTurnSeatIndex!]!.playerId;
    const secondId = firstId === 'p1' ? 'p2' : 'p1';
    handleBetAction(st, firstId, 'ALL_IN');
    handleBetAction(st, secondId, 'CALL');

    // Loser has 0 chips but still has all 7 body parts -> MUST stay in SHOWDOWN, NOT GAME_OVER
    expect(st.street).toBe('SHOWDOWN');
    expect(st.lastShowdown).not.toBeNull();
    expect(Object.keys(st.lastShowdown!.revealedHands)).toHaveLength(2);
    const loser = st.seats.find((s) => s && s.chips === 0)!;
    expect(loser).toBeTruthy();
    expect(loser.dead).toBe(false);

    // Cannot start next hand until loser wash-cuts a body part
    expect(startNextHand(st, 'p1').ok).toBe(false);
    expect(exchangeBodyPartForChips(st, loser.playerId).ok).toBe(true);
    expect(loser.chips).toBe(getBodyPartChipValue('rightHand', 1000));
    expect(startNextHand(st, 'p1', () => 0.6).ok).toBe(true);
    expect(st.street).toBe('PREFLOP');

    // Exhaust all remaining body parts on loser, go all-in again -> if busted with 0 parts, GAME_OVER
    for (const k of BODY_PART_SEQUENCE) {
      st.seats[loser.seatIndex]!.bodyParts[k] = false;
    }
    const f2 = st.seats[st.currentTurnSeatIndex!]!.playerId;
    const s2 = f2 === 'p1' ? 'p2' : 'p1';
    st.seats[loser.seatIndex]!.chips = 200;
    handleBetAction(st, f2, 'ALL_IN');
    handleBetAction(st, s2, 'CALL');
    if (st.seats[loser.seatIndex]!.chips === 0) {
      expect(st.seats[loser.seatIndex]!.dead).toBe(true);
      expect(st.street).toBe('GAME_OVER');
    } else {
      expect(st.street).toBe('SHOWDOWN');
    }
  });

  it('allows unlimited swap cheating within the same street while preserving 52 unique cards', () => {
    const st = createRoomState('SWAP', 'p1', 'Host');
    joinRoom(st, 'p2', 'Guest');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p2', true);
    expect(startGame(st, 'p1', () => 0.25).ok).toBe(true);

    // Swap slot 0, then slot 1, then slot 0 again — all within PREFLOP!
    for (const slot of [0, 1, 0] as Array<0 | 1>) {
      const start = startCheatSwap(st, 'p1', slot, () => 0.42);
      expect(start.ok).toBe(true);
      const res = resolveCheatSwap(st, 'p1', start.data!.session.sessionId, true, 0, () => 0.42);
      expect(res.ok).toBe(true);
      expect(res.data?.swapped).toBe(true);
      assertDeckInvariant(
        st.deck,
        [st.seats[0]!.holeCards, st.seats[1]!.holeCards],
        st.communityCards,
        st.riggedCommunityQueue
      );
    }

    expect(st.street).toBe('PREFLOP');
    expect(st.seats[0]!.unpunishedCheatCount).toBe(3);
  });

  it('auto-checks or auto-folds on turn timeout depending on toCall', () => {
    const st = createRoomState('TOUT', 'p1', 'Host', { turnTimeoutSeconds: 30 });
    joinRoom(st, 'p2', 'Guest');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p2', true);
    expect(startGame(st, 'p1', () => 0.3).ok).toBe(true);

    // Preflop SB faces toCall > 0 -> timeout auto-FOLDS and hands pot to BB
    const sbSeat = st.seats[st.currentTurnSeatIndex!]!;
    expect(st.currentBet - sbSeat.streetBet).toBeGreaterThan(0);
    expect(handleTurnTimeout(st, sbSeat.playerId, false).ok).toBe(true);
    expect(sbSeat.folded).toBe(true);
    expect(sbSeat.lastActionLabel).toBe('超时弃牌');
    expect(st.street).toBe('SHOWDOWN');

    // Start hand #2, CALL -> BB faces toCall === 0 -> timeout auto-CHECKS to FLOP
    expect(startNextHand(st, 'p1', () => 0.4).ok).toBe(true);
    const first = st.seats[st.currentTurnSeatIndex!]!;
    expect(handleBetAction(st, first.playerId, 'CALL').ok).toBe(true);
    const bbSeat = st.seats[st.currentTurnSeatIndex!]!;
    expect(st.currentBet - bbSeat.streetBet).toBe(0);
    expect(handleTurnTimeout(st, bbSeat.playerId, false).ok).toBe(true);
    expect(bbSeat.folded).toBe(false);
    expect(st.street).toBe('FLOP');
  });

  it('treats mid-hand exit as fold, keeps dead pot money, continues with >=2, awards pot to lone survivor without GAME_OVER', () => {
    // 3-player untimed room
    const st = createRoomState('EXIT', 'p1', 'P1');
    joinRoom(st, 'p2', 'P2');
    joinRoom(st, 'p3', 'P3');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    sitDown(st, 'p3', 2);
    expect(startGame(st, 'p1', () => 0.5, true).ok).toBe(true);
    const potBeforeExit = st.pot;
    const p1ChipsBefore = st.seats[0]!.chips;
    const p2Seat = st.seats[1]!;
    const p2Contrib = p2Seat.totalContribution;

    // p2 leaves mid-hand -> treated as fold, chips stay in pot, p1 & p3 keep playing
    expect(leaveRoom(st, 'p2').ok).toBe(true);
    expect(st.seats[1]).toBeNull();
    expect(st.pot).toBe(potBeforeExit);
    expect(st.deadPotContribution).toBe(p2Contrib);
    expect(st.street).toBe('PREFLOP');

    // Now p3 also leaves mid-hand -> only p1 remains non-folded, wins full pot, NOT GAME_OVER
    expect(leaveRoom(st, 'p3').ok).toBe(true);
    expect(st.seats[2]).toBeNull();
    expect(st.street).toBe('SHOWDOWN');
    expect(st.lastShowdown?.reason).toBe('LAST_STANDING');
    expect(st.lastShowdown?.winners).toHaveLength(1);
    expect(st.lastShowdown?.winners[0].seatIndex).toBe(0);
    expect(st.lastShowdown?.winners[0].amount).toBe(potBeforeExit);
    expect(st.seats[0]!.chips).toBe(p1ChipsBefore + potBeforeExit);
    expect(st.pot).toBe(0);
  });

  it('scales AI cheat-detection probability strictly low < medium < high', () => {
    expect(getAiCatchProbability('low', 1)).toBeLessThan(getAiCatchProbability('medium', 1));
    expect(getAiCatchProbability('medium', 1)).toBeLessThan(getAiCatchProbability('high', 1));
    expect(getAiCatchProbability('high', 3)).toBeGreaterThan(getAiCatchProbability('high', 1));

    const st = createRoomState('AICL', 'p1', 'Host', { aiCatchLevel: 'low' });
    sitDown(st, 'p1', 0);
    addBot(st, 'p1');
    toggleReady(st, 'p1', true);
    startGame(st, 'p1');
    st.seats[0]!.unpunishedCheatCount = 1;

    // rng=0.25 fails low (~0.06) and medium (~0.16), succeeds high (~0.34)!
    expect(maybeBotCheatOrObject(st, 1, () => 0.25)).toBeNull();
    adminUpdateConfig(st, { aiCatchLevel: 'medium' });
    expect(maybeBotCheatOrObject(st, 1, () => 0.25)).toBeNull();
    adminUpdateConfig(st, { aiCatchLevel: 'high' });
    expect(maybeBotCheatOrObject(st, 1, () => 0.25)?.targetSeatIndex).toBe(0);
  });

  it('applies 50% partial carryover with configurable hard cap to prevent snowballing', () => {
    const st = createRoomState('CRRY', 'p1', 'Host', {
      startingChips: 1000,
      maxCarryoverRatio: 0.5,
    });
    expect(getMaxCarryoverChips(st.config)).toBe(500);
    // Attempting to sit with +1200 bonus is strictly capped at +500
    expect(sitDown(st, 'p1', 0, 1200).ok).toBe(true);
    expect(st.seats[0]!.carryoverChips).toBe(500);
    expect(st.seats[0]!.chips).toBe(1500);

    // Massive +3000 profit still caps banked carryover at 50% of base startingChips (500)
    st.seats[0]!.chips = 4500;
    expect(computeCarryoverBank(st.seats[0]!, 0.5)).toBe(500);
    // On resetGame with 100% cap and +200 new win starting from 0 carryover: 50% of 200 = +100
    expect(updateConfig(st, 'p1', { maxCarryoverRatio: 1 }).ok).toBe(true);
    st.seats[0]!.carryoverChips = 0;
    st.seats[0]!.initialChips = 1000;
    st.seats[0]!.chips = 1200;
    expect(resetGame(st, 'p1').ok).toBe(true);
    expect(st.seats[0]!.carryoverChips).toBe(100);
    expect(st.seats[0]!.chips).toBe(1100);
    expect(buildClientView(st, 'p1').seats[0]!.netProfit).toBe(0);
  });

  it('stabilizes QTE on cocktails (1 min), applies deceptive non-stabilized spirits (3 min), and auto-gifts losing players', () => {
    const parts = createFullBodyParts();
    parts.rightHand = false;
    parts.leftHand = false;
    parts.rightFoot = false;
    parts.leftFoot = false;

    const normalDiff = getQteDifficulty(parts, false);
    const stabDiff = getQteDifficulty(parts, true);
    expect(stabDiff.jitterPx).toBeLessThan(normalDiff.jitterPx);
    expect(stabDiff.swayPx).toBeLessThan(normalDiff.swayPx);
    expect(stabDiff.rotateDeg).toBeLessThan(normalDiff.rotateDeg);
    expect(stabDiff.speedMultiplier).toBeLessThan(normalDiff.speedMultiplier);

    const normalZone = computeBribeZoneWidth(100, 20, 'mouth', false);
    const stabZone = computeBribeZoneWidth(100, 20, 'mouth', true);
    expect(stabZone).toBeGreaterThan(normalZone);

    const st = createRoomState('BAR1', 'p1', 'Winner', { startingChips: 1000 });
    joinRoom(st, 'p2', 'Loser');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);

    // Order cocktail -> deducts 120 chips & emits waiterDelivery
    const orderRes = orderCocktail(st, 'p1', 'martini');
    expect(orderRes.ok).toBe(true);
    expect(orderRes.effects?.waiterDelivery?.drinkName).toBe('马提尼');
    expect(st.seats[0]!.chips).toBe(880);
    // Cannot drink before waiter arrives
    expect(drinkTableDrink(st, 'p1').ok).toBe(false);
    // Simulate arrival
    st.seats[0]!.tableDrink!.readyAt = Date.now() - 10;
    expect(drinkTableDrink(st, 'p1').ok).toBe(true);
    expect(st.seats[0]!.drunkEffect?.stabilizeCheat).toBe(true);
    expect(st.seats[0]!.drunkEffect!.endsAt - st.seats[0]!.drunkEffect!.startedAt).toBe(COCKTAIL_DURATION_MS);

    // Free spirit has deceptive luck hint and 3-min non-stabilized dizziness
    const spiritRes = serveFreeSpirit(st, 'p2', 'vodka');
    expect(spiritRes.ok).toBe(true);
    expect(st.seats[1]!.tableDrink?.effectHint).toBe('可能会为这场牌局加一点好运');
    st.seats[1]!.tableDrink!.readyAt = Date.now() - 10;
    expect(drinkTableDrink(st, 'p2').ok).toBe(true);
    expect(st.seats[1]!.drunkEffect?.stabilizeCheat).toBe(false);
    expect(st.seats[1]!.drunkEffect!.endsAt - st.seats[1]!.drunkEffect!.startedAt).toBe(SPIRIT_DURATION_MS);

    // Losing an individual hand mid-game must NOT grant a free spirit (only losing session exit does)
    st.seats[1]!.drunkEffect = null;
    st.seats[1]!.tableDrink = null;
    expect(startGame(st, 'p1', () => 0.3, true).ok).toBe(true);
    const folder = st.seats[st.currentTurnSeatIndex!]!;
    expect(handleBetAction(st, folder.playerId, 'FOLD').ok).toBe(true);
    expect(st.street).toBe('SHOWDOWN');
    expect(folder.tableDrink).toBeNull();
  });

  it('supports all 5 prop interactions (chips vs free inventory) and persists stickman body/hat colors', () => {
    const st = createRoomState('PROP', 'p1', 'Alice', { startingChips: 1000 });
    joinRoom(st, 'p2', 'Bob');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);

    // Free from inventory does not deduct chips
    const freeRes = useTableProp(st, 'p1', 1, 'flower', true);
    expect(freeRes.ok).toBe(true);
    expect(freeRes.effects?.propThrow?.itemId).toBe('flower');
    expect(freeRes.effects?.propThrow?.usedChips).toBe(false);
    expect(st.seats[0]!.chips).toBe(1000);

    // Direct chip usage works for coffee, coffee_splash, egg, slipper
    expect(useTableProp(st, 'p1', 1, 'coffee', false).ok).toBe(true); // -80
    expect(useTableProp(st, 'p1', 1, 'coffee_splash', false).ok).toBe(true); // -80
    expect(useTableProp(st, 'p1', 1, 'egg', false).ok).toBe(true); // -60
    expect(useTableProp(st, 'p1', 1, 'slipper', false).ok).toBe(true); // -120
    expect(st.seats[0]!.chips).toBe(1000 - 80 - 80 - 60 - 120);

    // Appearance rejects invalid hex and updates valid colors, preserved across resetGame
    expect(updatePlayerAppearance(st, 'p1', { bodyColor: 'not-a-color' }).ok).toBe(false);
    const appRes = updatePlayerAppearance(st, 'p1', { bodyColor: '#7dd3fc', hatColor: '#ec4899' });
    expect(appRes.ok).toBe(true);
    expect(st.seats[0]!.bodyColor).toBe('#7dd3fc');
    expect(st.seats[0]!.hatColor).toBe('#ec4899');

    expect(resetGame(st, 'p1').ok).toBe(true);
    const view = buildClientView(st, 'p1');
    expect(view.seats[0]!.bodyColor).toBe('#7dd3fc');
    expect(view.seats[0]!.hatColor).toBe('#ec4899');
  });

  it('scales table prop & cocktail chip prices by startingChips and normalizes walletCoins to 1000-chip baseline', () => {
    expect(scaleTableChipPrice(60, 500)).toBe(30);
    expect(scaleTableChipPrice(80, 500)).toBe(40);
    expect(scaleTableChipPrice(120, 5000)).toBe(600);
    expect(scaleTableChipPrice(160, 10000)).toBe(1600);

    expect(computeNormalizedWalletCoins(500, 500)).toBe(1000);
    expect(computeNormalizedWalletCoins(10000, 10000)).toBe(1000);
    expect(computeNormalizedWalletCoins(0, 1000)).toBe(0);
    expect(computeNormalizedWalletCoins(-200, 1000)).toBe(0);

    // 500-chip room: coffee=40, mojito=50
    const lowRoom = createRoomState('LOW5', 'p1', 'A', { startingChips: 500 });
    joinRoom(lowRoom, 'p2', 'B');
    sitDown(lowRoom, 'p1', 0);
    sitDown(lowRoom, 'p2', 1);
    expect(useTableProp(lowRoom, 'p1', 1, 'coffee', false).ok).toBe(true);
    expect(orderCocktail(lowRoom, 'p1', 'mojito').ok).toBe(true);
    expect(lowRoom.seats[0]!.chips).toBe(500 - 40 - 50);

    // 5000-chip room: slipper=600, martini=600
    const highRoom = createRoomState('HI5K', 'p1', 'A', { startingChips: 5000 });
    joinRoom(highRoom, 'p2', 'B');
    sitDown(highRoom, 'p1', 0);
    sitDown(highRoom, 'p2', 1);
    expect(useTableProp(highRoom, 'p1', 1, 'slipper', false).ok).toBe(true);
    expect(orderCocktail(highRoom, 'p1', 'martini').ok).toBe(true);
    expect(highRoom.seats[0]!.chips).toBe(5000 - 600 - 600);
  });

  it('stacks drunk duration across consecutive drinks without resetting startedAt or snapping intensity', () => {
    const st = createRoomState('STAK', 'p1', 'Drinker', { startingChips: 2000 });
    sitDown(st, 'p1', 0);

    // First drink: cocktail (+1 min)
    expect(orderCocktail(st, 'p1', 'martini').ok).toBe(true);
    st.seats[0]!.tableDrink!.readyAt = Date.now() - 10;
    expect(drinkTableDrink(st, 'p1').ok).toBe(true);
    const first = { ...st.seats[0]!.drunkEffect! };
    expect(first.stabilizeCheat).toBe(true);
    expect(first.endsAt - first.startedAt).toBe(COCKTAIL_DURATION_MS);

    // Mid-effect intensity stays steady when endsAt is extended by a second cocktail
    const checkAt = first.startedAt + 20_000;
    const beforeIntensity = computeDrunkIntensity(first, checkAt);

    expect(orderCocktail(st, 'p1', 'mojito').ok).toBe(true);
    st.seats[0]!.tableDrink!.readyAt = Date.now() - 10;
    expect(drinkTableDrink(st, 'p1').ok).toBe(true);
    const second = st.seats[0]!.drunkEffect!;
    expect(second.startedAt).toBe(first.startedAt);
    expect(second.endsAt).toBe(first.endsAt + COCKTAIL_DURATION_MS);
    expect(second.stabilizeCheat).toBe(true);
    expect(computeDrunkIntensity(second, checkAt)).toBeCloseTo(beforeIntensity, 6);

    // Drinking a cocktail on top of a spirit keeps spirit peak intensity & startedAt, stacks +1 min, enables stabilization
    expect(serveFreeSpirit(st, 'p1', 'vodka').ok).toBe(true);
    st.seats[0]!.tableDrink!.readyAt = Date.now() - 10;
    expect(drinkTableDrink(st, 'p1').ok).toBe(true);
    const third = st.seats[0]!.drunkEffect!;
    expect(third.startedAt).toBe(first.startedAt);
    expect(third.endsAt).toBe(second.endsAt + SPIRIT_DURATION_MS);
    expect(third.category).toBe('spirit');
    expect(third.stabilizeCheat).toBe(true);
  });

  it('skips offline players for dealer/blinds and keeps subsequent hands flowing without stalling', () => {
    const st = createRoomState('OFFL', 'p1', 'Host', { startingChips: 1000 });
    joinRoom(st, 'p2', 'OfflineGuy');
    joinRoom(st, 'p3', 'OnlineFriend');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    sitDown(st, 'p3', 2);
    toggleReady(st, 'p1', true);
    toggleReady(st, 'p3', true);
    // p2 is NOT ready and disconnects before start
    markPlayerDisconnected(st, 'p2');

    // startGame succeeds without forcing because offline p2 is skipped
    expect(startGame(st, 'p1', () => 0.4).ok).toBe(true);
    expect(st.dealerSeatIndex).not.toBe(1);
    expect(st.smallBlindSeatIndex).not.toBe(1);
    expect(st.bigBlindSeatIndex).not.toBe(1);
    expect(st.seats[1]!.chips).toBe(1000);
    expect(st.seats[1]!.holeCards).toHaveLength(0);
    expect(st.seats[1]!.folded).toBe(true);
    expect(st.seats[1]!.lastActionLabel).toBe('离线观望');

    // Finish hand #1 between p1 & p3, then start hand #2 -> p2 still sits out cleanly
    const actor = st.seats[st.currentTurnSeatIndex!]!;
    expect(handleBetAction(st, actor.playerId, 'FOLD').ok).toBe(true);
    expect(st.street).toBe('SHOWDOWN');

    expect(startNextHand(st, 'p1', () => 0.5).ok).toBe(true);
    expect(st.handNumber).toBe(2);
    expect(st.dealerSeatIndex).not.toBe(1);
    expect(st.smallBlindSeatIndex).not.toBe(1);
    expect(st.bigBlindSeatIndex).not.toBe(1);
    expect(st.seats[1]!.chips).toBe(1000);

    // Reconnecting p2 restores online flag immediately for hand #3
    joinRoom(st, 'p2', 'OfflineGuy');
    expect(st.seats[1]!.connected).toBe(true);
  });

  it('allows unlimited dealer bribes per street and keeps specify-deal pending when picking an opponent-held card', () => {
    const st = createRoomState('BRB2', 'p1', 'Host', { startingChips: 1000 });
    joinRoom(st, 'p2', 'Opp');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    expect(startGame(st, 'p1', () => 0.35, true).ok).toBe(true);

    // First bribe in PREFLOP (SPECIFY_DEAL)
    const b1 = startCheatBribe(st, 'p1', 100, 'SPECIFY_DEAL');
    expect(b1.ok).toBe(true);
    const r1 = resolveCheatBribe(st, 'p1', b1.data!.session.sessionId, true);
    expect(r1.ok).toBe(true);
    expect(st.seats[0]!.bribeSpecifyPending).toBe(true);

    // Picking a card currently held by opponent fails and KEEPS bribeSpecifyPending true
    const oppCard = st.seats[1]!.holeCards[0];
    expect(specifyBribeDeal(st, 'p1', oppCard.id).ok).toBe(false);
    expect(st.seats[0]!.bribeSpecifyPending).toBe(true);

    // Retrying with a card in deck succeeds and clears bribeSpecifyPending
    const deckCard = st.deck[0];
    expect(specifyBribeDeal(st, 'p1', deckCard.id).ok).toBe(true);
    expect(st.seats[0]!.bribeSpecifyPending).toBe(false);

    // Second bribe in the VERY SAME street (PREFLOP) is allowed!
    const b2 = startCheatBribe(st, 'p1', 100, 'PEEK');
    expect(b2.ok).toBe(true);
    expect(resolveCheatBribe(st, 'p1', b2.data!.session.sessionId, true).ok).toBe(true);
    expect(st.seats[0]!.unpunishedCheatCount).toBe(2);
    expect(st.street).toBe('PREFLOP');
  });

  it('supports Boss Key instant away, non-stalling continuation, and limb-aware return style (crawl/squat/roll)', () => {
    const parts = createFullBodyParts();
    expect(getBossReturnStyle(parts)).toBe('crawl');
    parts.rightHand = false;
    expect(getBossReturnStyle(parts)).toBe('crawl');
    parts.leftHand = false;
    expect(getBossReturnStyle(parts)).toBe('squat');
    parts.rightFoot = false;
    expect(getBossReturnStyle(parts)).toBe('squat');
    parts.leftFoot = false;
    expect(getBossReturnStyle(parts)).toBe('roll');

    // Case A1: 3-player blind-only hand — SB triggers Boss Key before anyone voluntarily acts
    const st = createRoomState('BOSS', 'p1', 'Worker', { startingChips: 1000 });
    joinRoom(st, 'p2', 'PeerA');
    joinRoom(st, 'p3', 'PeerB');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    sitDown(st, 'p3', 2);
    expect(startGame(st, 'p1', () => 0.4, true).ok).toBe(true);
    const initialSbSeat = st.smallBlindSeatIndex;
    const initialSbId = st.seats[initialSbSeat]!.playerId;
    const awayA1 = setBossAway(st, initialSbId, true, () => 0.55);
    expect(awayA1.ok).toBe(true);
    expect(awayA1.effects?.bossAway?.seatIndex).toBe(initialSbSeat);
    expect(st.street).toBe('PREFLOP');
    expect(st.handNumber).toBe(1);
    expect(st.pot).toBe(30);
    expect(st.seats[initialSbSeat]!.bossAway).toBe(true);
    expect(st.seats[initialSbSeat]!.folded).toBe(true);
    expect(st.seats[initialSbSeat]!.chips).toBe(1000);
    expect(st.seats[initialSbSeat]!.holeCards).toHaveLength(0);
    expect(st.smallBlindSeatIndex).not.toBe(initialSbSeat);
    expect(st.bigBlindSeatIndex).not.toBe(initialSbSeat);
    expect(st.dealerSeatIndex).not.toBe(initialSbSeat);
    expect(st.seats[0]!.chips + st.seats[1]!.chips + st.seats[2]!.chips + st.pot).toBe(3000);
    assertDeckInvariant(
      st.deck,
      st.seats.filter((s): s is NonNullable<typeof s> => s !== null && s.holeCards.length > 0).map((s) => s.holeCards),
      st.communityCards,
      st.riggedCommunityQueue
    );

    // Case A1 (< 2 playable -> WAITING): 2-player blind-only hand
    const st2 = createRoomState('BOS2', 'a', 'A', { startingChips: 1000 });
    joinRoom(st2, 'b', 'B');
    sitDown(st2, 'a', 0);
    sitDown(st2, 'b', 1);
    expect(startGame(st2, 'a', () => 0.3, true).ok).toBe(true);
    const bbId2 = st2.seats[st2.bigBlindSeatIndex]!.playerId;
    expect(setBossAway(st2, bbId2, true).ok).toBe(true);
    expect(st2.street).toBe('WAITING');
    expect(st2.pot).toBe(0);
    expect(st2.seats[0]!.chips).toBe(1000);
    expect(st2.seats[1]!.chips).toBe(1000);

    // Case A2: Unacted BB after another player voluntarily acted -> only BB's blind refunded & folded
    const st3 = createRoomState('BOS3', 'p1', 'P1', { startingChips: 1000 });
    joinRoom(st3, 'p2', 'P2');
    joinRoom(st3, 'p3', 'P3');
    sitDown(st3, 'p1', 0);
    sitDown(st3, 'p2', 1);
    sitDown(st3, 'p3', 2);
    expect(startGame(st3, 'p1', () => 0.4, true).ok).toBe(true);
    const utgId3 = st3.seats[st3.currentTurnSeatIndex!]!.playerId;
    expect(handleBetAction(st3, utgId3, 'CALL').ok).toBe(true);
    const bbIdx3 = st3.bigBlindSeatIndex;
    const bbId3 = st3.seats[bbIdx3]!.playerId;
    const potBeforeA2 = st3.pot;
    expect(setBossAway(st3, bbId3, true).ok).toBe(true);
    expect(st3.seats[bbIdx3]!.folded).toBe(true);
    expect(st3.seats[bbIdx3]!.chips).toBe(1000);
    expect(st3.seats[bbIdx3]!.totalContribution).toBe(0);
    expect(st3.pot).toBe(potBeforeA2 - 20);
    expect(st3.seats[0]!.chips + st3.seats[1]!.chips + st3.seats[2]!.chips + st3.pot).toBe(3000);
    expect(st3.street).toBe('PREFLOP');

    // Case B: Voluntarily acted -> chips stay in pot, autopilot auto-checks (toCall=0) and auto-folds on raise (toCall>0)
    const st4 = createRoomState('BOS4', 'p1', 'P1', { startingChips: 1000 });
    joinRoom(st4, 'p2', 'P2');
    joinRoom(st4, 'p3', 'P3');
    sitDown(st4, 'p1', 0);
    sitDown(st4, 'p2', 1);
    sitDown(st4, 'p3', 2);
    expect(startGame(st4, 'p1', () => 0.4, true).ok).toBe(true);
    // Reach FLOP: UTG calls, SB calls, BB checks
    expect(handleBetAction(st4, st4.seats[st4.currentTurnSeatIndex!]!.playerId, 'CALL').ok).toBe(true);
    expect(handleBetAction(st4, st4.seats[st4.currentTurnSeatIndex!]!.playerId, 'CALL').ok).toBe(true);
    expect(handleBetAction(st4, st4.seats[st4.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(st4.street).toBe('FLOP');
    expect(st4.pot).toBe(60);

    const awayIdx4 = st4.currentTurnSeatIndex!;
    const awaySeat4 = st4.seats[awayIdx4]!;
    const chipsBeforeB = awaySeat4.chips;
    expect(chipsBeforeB).toBe(980);
    // Trigger Boss Key on turn with toCall=0 -> stays in pot, auto-CHECKS immediately
    expect(setBossAway(st4, awaySeat4.playerId, true).ok).toBe(true);
    expect(awaySeat4.chips).toBe(980);
    expect(awaySeat4.folded).toBe(false);
    expect(awaySeat4.lastActionLabel).toBe('老板暂离·过牌');
    expect(st4.pot).toBe(60);
    expect(st4.currentTurnSeatIndex).not.toBe(awayIdx4);

    // Next two players check -> advances to TURN, where Boss-Away player auto-CHECKS again
    expect(handleBetAction(st4, st4.seats[st4.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(handleBetAction(st4, st4.seats[st4.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(st4.street).toBe('TURN');
    expect(awaySeat4.folded).toBe(false);
    expect(awaySeat4.lastActionLabel).toBe('老板暂离·过牌');
    expect(st4.currentTurnSeatIndex).not.toBe(awayIdx4);

    // Next player raises to 60 and third calls 60 -> Boss-Away player faces raise and auto-FOLDS
    expect(handleBetAction(st4, st4.seats[st4.currentTurnSeatIndex!]!.playerId, 'RAISE', 60).ok).toBe(true);
    expect(handleBetAction(st4, st4.seats[st4.currentTurnSeatIndex!]!.playerId, 'CALL').ok).toBe(true);
    expect(awaySeat4.folded).toBe(true);
    expect(awaySeat4.chips).toBe(980);
    expect(awaySeat4.lastActionLabel).toBe('老板暂离·弃牌');
    expect(st4.seats[0]!.chips + st4.seats[1]!.chips + st4.seats[2]!.chips + st4.pot).toBe(3000);

    // Remove both hands -> return style should be 'squat'
    awaySeat4.bodyParts.rightHand = false;
    awaySeat4.bodyParts.leftHand = false;
    const retRes = setBossAway(st4, awaySeat4.playerId, false);
    expect(retRes.ok).toBe(true);
    expect(retRes.effects?.bossReturn?.returnStyle).toBe('squat');
    expect(awaySeat4.bossAway).toBe(false);
    expect(awaySeat4.seatIndex).toBe(awayIdx4);
  });

  it('supports seat parking in untimed rooms and rejects timed rooms or active-turn parking', () => {
    // Rejects timed room
    const timed = createRoomState('TIME', 'p1', 'Host', { turnTimeoutSeconds: 30 });
    sitDown(timed, 'p1', 0);
    expect(setSeatParked(timed, 'p1', true).ok).toBe(false);

    // Untimed room allows parking while waiting for another player, rejects on own turn
    const st = createRoomState('PARK', 'p1', 'Alice', { startingChips: 1000, turnTimeoutSeconds: 0 });
    joinRoom(st, 'p2', 'Bob');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    expect(startGame(st, 'p1', () => 0.4, true).ok).toBe(true);

    const activeIdx = st.currentTurnSeatIndex!;
    const waitingIdx = activeIdx === 0 ? 1 : 0;
    const activePlayer = st.seats[activeIdx]!;
    const waitingPlayer = st.seats[waitingIdx]!;
    const holeBefore = waitingPlayer.holeCards.map((c) => c.id);
    const chipsBefore = waitingPlayer.chips;

    // Cannot park on own turn
    expect(setSeatParked(st, activePlayer.playerId, true).ok).toBe(false);
    // Waiting player can park while preserving exact seat, chips, and hole cards
    expect(setSeatParked(st, waitingPlayer.playerId, true).ok).toBe(true);
    expect(waitingPlayer.parked).toBe(true);
    expect(buildClientView(st, activePlayer.playerId).seats[waitingIdx]!.parked).toBe(true);
    expect(waitingPlayer.chips).toBe(chipsBefore);
    expect(waitingPlayer.holeCards.map((c) => c.id)).toEqual(holeBefore);

    // Returning clears parked flag
    expect(setSeatParked(st, waitingPlayer.playerId, false).ok).toBe(true);
    expect(waitingPlayer.parked).toBe(false);
  });

  it('resolves concurrent dealer bribes in favor of the highest bidder and secretly refunds others before next street', () => {
    const st = createRoomState('BRBX', 'p1', 'P1', { startingChips: 1000, smallBlind: 10, bigBlind: 20 });
    joinRoom(st, 'p2', 'P2');
    joinRoom(st, 'p3', 'P3');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    sitDown(st, 'p3', 2);
    expect(startGame(st, 'p1', () => 0.35, true).ok).toBe(true);

    const cardA = st.deck[st.deck.length - 1];
    const cardB = st.deck[st.deck.length - 2];
    const p1Before = st.seats[0]!.chips;
    const p2Before = st.seats[1]!.chips;
    const p3Before = st.seats[2]!.chips;

    // P1 bribes 100 (SPECIFY_DEAL -> cardA)
    const b1 = startCheatBribe(st, 'p1', 100, 'SPECIFY_DEAL');
    expect(b1.ok).toBe(true);
    expect(resolveCheatBribe(st, 'p1', b1.data!.session.sessionId, true).ok).toBe(true);
    expect(specifyBribeDeal(st, 'p1', cardA.id).ok).toBe(true);
    expect(st.riggedCommunityQueue[0].id).toBe(cardA.id);

    // P2 outbids with 300 (SPECIFY_DEAL -> cardB)
    const b2 = startCheatBribe(st, 'p2', 300, 'SPECIFY_DEAL');
    expect(b2.ok).toBe(true);
    expect(resolveCheatBribe(st, 'p2', b2.data!.session.sessionId, true).ok).toBe(true);
    expect(specifyBribeDeal(st, 'p2', cardB.id).ok).toBe(true);
    expect(st.riggedCommunityQueue[0].id).toBe(cardB.id);

    // P3 bribes 200 (DEAL_FAVOR) — still lower than P2's 300!
    const b3 = startCheatBribe(st, 'p3', 200, 'DEAL_FAVOR');
    expect(b3.ok).toBe(true);
    expect(resolveCheatBribe(st, 'p3', b3.data!.session.sessionId, true).ok).toBe(true);
    expect(st.riggedCommunityQueue[0].id).toBe(cardB.id);

    // 52-card invariant must hold during competing bribes
    assertDeckInvariant(
      st.deck,
      [st.seats[0]!.holeCards, st.seats[1]!.holeCards, st.seats[2]!.holeCards],
      st.communityCards,
      st.riggedCommunityQueue
    );

    // Public logs must NEVER reveal bribes or refunds
    expect(st.logs.some((l) => l.text.includes('贿赂') || l.text.includes('退回'))).toBe(false);

    // Advance PREFLOP -> FLOP
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CALL').ok).toBe(true);
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CALL').ok).toBe(true);
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(st.street).toBe('FLOP');

    // P2's cardB appears first on flop; P1 & P3 got secretly refunded!
    expect(st.communityCards[0].id).toBe(cardB.id);
    expect(st.seats[0]!.chips).toBe(p1Before - 20); // 100 bribe refunded (only 20 preflop call spent if BTN)
    expect(st.seats[1]!.chips).toBe(p2Before - 300 - 10); // 300 bribe kept + 10 SB call
    expect(st.seats[2]!.chips).toBe(p3Before); // 200 bribe refunded + BB already posted

    const v1 = buildClientView(st, 'p1');
    const v2 = buildClientView(st, 'p2');
    const v3 = buildClientView(st, 'p3');
    expect(v1.selfPrivate?.bribeRefundNotice?.amount).toBe(100);
    expect(v3.selfPrivate?.bribeRefundNotice?.amount).toBe(200);
    expect(v2.selfPrivate?.bribeRefundNotice).toBeNull();
    // Still zero public log leak
    expect(st.logs.some((l) => l.text.includes('贿赂') || l.text.includes('退回'))).toBe(false);
    // Reset notice cleanly & check TURN -> RIVER competing bribes (4 cards on board must NOT block!)
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(st.street).toBe('TURN');
    expect(st.communityCards).toHaveLength(4);

    const riverCard1 = st.deck[st.deck.length - 1];
    const riverCard2 = st.deck[st.deck.length - 2];
    const p1TurnBefore = st.seats[0]!.chips;
    const p2TurnBefore = st.seats[1]!.chips;

    const tb1 = startCheatBribe(st, 'p1', 80, 'SPECIFY_DEAL');
    expect(tb1.ok).toBe(true);
    expect(resolveCheatBribe(st, 'p1', tb1.data!.session.sessionId, true).ok).toBe(true);
    expect(specifyBribeDeal(st, 'p1', riverCard1.id).ok).toBe(true);

    const tb2 = startCheatBribe(st, 'p2', 160, 'SPECIFY_DEAL');
    expect(tb2.ok).toBe(true);
    expect(resolveCheatBribe(st, 'p2', tb2.data!.session.sessionId, true).ok).toBe(true);
    expect(specifyBribeDeal(st, 'p2', riverCard2.id).ok).toBe(true);

    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(st.street).toBe('RIVER');
    expect(st.communityCards[4].id).toBe(riverCard2.id);
    expect(st.seats[0]!.chips).toBe(p1TurnBefore);
    expect(st.seats[1]!.chips).toBe(p2TurnBefore - 160);
    expect(buildClientView(st, 'p1').selfPrivate?.bribeRefundNotice?.amount).toBe(80);
  });

  it('allows cheat accusations throughout the entire hand including showdown, then clears them on next hand', () => {
    const st = createRoomState('EXPR', 'p1', 'Cheater', { startingChips: 1000 });
    joinRoom(st, 'p2', 'Accuser');
    sitDown(st, 'p1', 0);
    sitDown(st, 'p2', 1);
    expect(startGame(st, 'p1', () => 0.3, true).ok).toBe(true);

    // P1 cheats in Hand #1 PREFLOP -> stays accusable on FLOP and in SHOWDOWN
    const swap = startCheatSwap(st, 'p1', 0, () => 0.3);
    expect(swap.ok).toBe(true);
    expect(resolveCheatSwap(st, 'p1', swap.data!.session.sessionId, true, 0, () => 0.3).ok).toBe(true);
    expect(st.seats[0]!.unpunishedCheatCount).toBe(1);

    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CALL').ok).toBe(true);
    expect(handleBetAction(st, st.seats[st.currentTurnSeatIndex!]!.playerId, 'CHECK').ok).toBe(true);
    expect(st.street).toBe('FLOP');
    expect(st.seats[0]!.unpunishedCheatCount).toBe(1);

    while (st.street !== 'SHOWDOWN' && st.street !== 'GAME_OVER') {
      const pid = st.seats[st.currentTurnSeatIndex!]!.playerId;
      handleBetAction(st, pid, 'CHECK');
    }
    expect(st.street).toBe('SHOWDOWN');
    expect(st.seats[0]!.unpunishedCheatCount).toBe(1);
    const catchRes = callObjection(st, 'p2', 0);
    expect(catchRes.ok).toBe(true);
    expect(catchRes.data?.caught).toBe(true);

    // Fresh room: P1 cheats in Hand #1, Hand #1 finishes unaccused -> cleared once Hand #2 starts!
    const st2 = createRoomState('EXP2', 'p1', 'Cheater', { startingChips: 1000 });
    joinRoom(st2, 'p2', 'Accuser');
    sitDown(st2, 'p1', 0);
    sitDown(st2, 'p2', 1);
    expect(startGame(st2, 'p1', () => 0.35, true).ok).toBe(true);
    const s2 = startCheatSwap(st2, 'p1', 0, () => 0.35);
    expect(resolveCheatSwap(st2, 'p1', s2.data!.session.sessionId, true, 0, () => 0.35).ok).toBe(true);
    while (st2.street !== 'SHOWDOWN' && st2.street !== 'GAME_OVER') {
      const pid = st2.seats[st2.currentTurnSeatIndex!]!.playerId;
      handleBetAction(st2, pid, 'CALL');
    }
    expect(startNextHand(st2, 'p1', () => 0.4).ok).toBe(true);
    expect(st2.handNumber).toBe(2);
    expect(st2.seats[0]!.unpunishedCheatCount).toBe(0);
    const staleObj = callObjection(st2, 'p2', 0);
    expect(staleObj.ok).toBe(true);
    expect(staleObj.data?.caught).toBe(false);
  });

  it('defines 10 distinct AI poker personas, assigns randomly without duplicates, and rotates between hands', () => {
    expect(BOT_PERSONAS).toHaveLength(10);
    const names = new Set(BOT_PERSONAS.map((p) => p.name));
    expect(names.size).toBe(10);

    // Tight ambush bot (小林) folds marginal hand facing raise while loose gambler (小王) calls/raises
    const testSt = createRoomState('STYL', 'p1', 'Human', { startingChips: 1000, smallBlind: 10, bigBlind: 20 });
    sitDown(testSt, 'p1', 0);
    addBotAsAdmin(testSt, 1);
    testSt.street = 'PREFLOP';
    testSt.pot = 100;
    testSt.currentBet = 80;
    testSt.minRaise = 60;
    testSt.seats[1]!.streetBet = 0;
    testSt.seats[1]!.holeCards = [
      { suit: 'S', rank: 9, id: 'S9' },
      { suit: 'H', rank: 6, id: 'H6' },
    ];
    testSt.seats[1]!.botStyleId = 'xiao_lin';
    testSt.seats[1]!.name = '小林';
    const linMove = decideBotAction(testSt, 1, () => 0.5);
    expect(linMove.action).toBe('FOLD');

    testSt.seats[1]!.botStyleId = 'xiao_wang';
    testSt.seats[1]!.name = '小王';
    const wangMove = decideBotAction(testSt, 1, () => 0.5);
    expect(['CALL', 'RAISE', 'ALL_IN']).toContain(wangMove.action);

    // Verify all 10 personas produce valid actions
    for (const p of BOT_PERSONAS) {
      testSt.seats[1]!.botStyleId = p.id;
      testSt.seats[1]!.name = p.name;
      const move = decideBotAction(testSt, 1, () => 0.5);
      expect(['FOLD', 'CHECK', 'CALL', 'RAISE', 'ALL_IN']).toContain(move.action);
    }

    // Adding 10 bots assigns all 10 unique names without duplicates
    const fullSt = createRoomState('RND1', 'p1', 'Host');
    for (let i = 0; i < 10; i++) {
      expect(addBotAsAdmin(fullSt, i, () => (i * 0.13) % 1).ok).toBe(true);
    }
    const assigned = new Set(fullSt.seats.filter(Boolean).map((s) => s!.name));
    expect(assigned.size).toBe(10);

    // ClientSeatView MUST NOT expose botStyleId
    const clientView = buildClientView(fullSt, 'p1');
    expect((clientView.seats[0] as unknown as Record<string, unknown>).botStyleId).toBeUndefined();

    // Periodic rotation changes bot name/style on WAITING & on beginNewHand when interval elapsed
    const rotSt = createRoomState('ROT1', 'p1', 'Host', { persistent: true, botRotateMinutes: 10 });
    sitDown(rotSt, 'p1', 0);
    expect(addBotAsAdmin(rotSt, 1, () => 0.2).ok).toBe(true);
    const name1 = rotSt.seats[1]!.name;
    expect(rotateBots(rotSt, () => 0.5).ok).toBe(true);
    const name2 = rotSt.seats[1]!.name;
    expect(name2).not.toBe(name1);

    // Force elapsed >= botRotateMinutes and verify startGame auto-rotates before dealing
    rotSt.lastBotRotateAt = Date.now() - 11 * 60_000;
    expect(startGame(rotSt, 'p1', () => 0.7, true).ok).toBe(true);
    expect(rotSt.seats[1]!.name).not.toBe(name2);
  });
});

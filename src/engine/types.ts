export type Suit = 'S' | 'H' | 'D' | 'C';
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  suit: Suit;
  rank: Rank;
  id: string;
}

export type BodyPartKey =
  | 'rightHand'
  | 'leftHand'
  | 'rightFoot'
  | 'leftFoot'
  | 'nose'
  | 'rightEye'
  | 'leftEye';

export type BodyParts = Record<BodyPartKey, boolean>;

export type HoldPose =
  | 'right_hand'
  | 'left_hand'
  | 'right_foot'
  | 'left_foot'
  | 'mouth';

export type VisionState = 'normal' | 'left_only' | 'right_only' | 'blind';

export type Street = 'WAITING' | 'PREFLOP' | 'FLOP' | 'TURN' | 'RIVER' | 'SHOWDOWN' | 'GAME_OVER';

export type BetActionType = 'FOLD' | 'CHECK' | 'CALL' | 'RAISE' | 'ALL_IN';

export type BribeRewardType = 'SPECIFY_DEAL' | 'DEAL_FAVOR' | 'PEEK';

export type AiCatchLevel = 'low' | 'medium' | 'high';

export type BossKeyMode = 'report' | 'copywriting' | 'spc_case';
export type BossReturnStyle = 'crawl' | 'squat' | 'roll';

export interface BossAwayEvent {
  eventId: string;
  seatIndex: number;
  playerName: string;
  bodyColor: string;
  hatColor: string;
  timestamp: number;
}

export interface BossReturnEvent {
  eventId: string;
  seatIndex: number;
  playerName: string;
  bodyColor: string;
  hatColor: string;
  returnStyle: BossReturnStyle;
  timestamp: number;
}

export interface ParkedRoomSummary {
  roomCode: string;
  roomName: string;
  seatIndex: number;
  street: Street;
  handNumber: number;
  pot: number;
  chips: number;
  isMyTurn: boolean;
  toCall: number;
  currentActorName: string | null;
}

export type ShopItemId = 'flower' | 'coffee' | 'egg' | 'slipper';
export type PropItemId = 'flower' | 'coffee' | 'coffee_splash' | 'egg' | 'slipper';
export type DrinkCategory = 'spirit' | 'cocktail';
export type PlayerInventory = Record<ShopItemId, number>;

export interface TableDrink {
  drinkId: string;
  name: string;
  category: DrinkCategory;
  colorHex: string;
  effectHint: string;
  orderedAt: number;
  readyAt: number;
}

export interface DrunkEffect {
  drinkId: string;
  drinkName: string;
  category: DrinkCategory;
  startedAt: number;
  endsAt: number;
  stabilizeCheat: boolean;
}

export interface PropThrowEvent {
  eventId: string;
  fromSeat: number;
  fromName: string;
  toSeat: number;
  toName: string;
  itemId: PropItemId;
  itemName: string;
  emoji: string;
  friendly: boolean;
  usedChips: boolean;
  timestamp: number;
}

export interface WaiterDeliveryEvent {
  eventId: string;
  targetSeat: number;
  targetName: string;
  drinkId: string;
  drinkName: string;
  category: DrinkCategory;
  colorHex: string;
  orderedAt: number;
  readyAt: number;
}

export interface SackKidnapEvent {
  eventId: string;
  seatIndex: number;
  playerName: string;
  netProfit: number;
  timestamp: number;
}

export interface HandEvaluation {
  /** 9=皇家同花顺, 8=同花顺, 7=四条, 6=葫芦, 5=同花, 4=顺子, 3=三条, 2=两对, 1=一对, 0=高牌 */
  category: number;
  score: number;
  bestFive: Card[];
  label: string;
}

export interface QteDifficulty {
  missingCount: number;
  speedMultiplier: number;
  /** Fraction of each card slot width that counts as a hit (0.18..0.52) */
  sweetSpotRatio: number;
  jitterPx: number;
  swayPx: number;
  rotateDeg: number;
  blurLevel: number;
  blindFlicker: boolean;
}

export interface SwapQteSession {
  sessionId: string;
  slotIndex: 0 | 1;
  candidates: Card[];
  difficulty: QteDifficulty;
  createdAt: number;
}

export interface BribeQteSession {
  sessionId: string;
  amount: number;
  rewardType: BribeRewardType;
  /** Normalized width of green success zone (0..1) */
  zoneWidth: number;
  /** Normalized center position of green zone (0..1) */
  zoneCenter: number;
  difficulty: QteDifficulty;
  createdAt: number;
}

export interface BribeOffer {
  offerId: string;
  cards: Card[];
}

export interface StreetBribeBid {
  seatIndex: number;
  playerId: string;
  amount: number;
  rewardType: 'SPECIFY_DEAL' | 'DEAL_FAVOR';
  desiredCardId: string | null;
  firstSucceededAt: number;
}

export interface BribeRefundNotice {
  id: string;
  amount: number;
  message: string;
  timestamp: number;
}

export interface PeekInfo {
  kind: 'COMMUNITY' | 'OPPONENT';
  card: Card;
  description: string;
}

export interface RoomConfig {
  roomName: string;
  startingChips: number;
  smallBlind: number;
  bigBlind: number;
  allowCheating: boolean;
  allowBotCheating: boolean;
  /** 0 = unlimited; otherwise 5..720 minutes */
  durationMinutes: number;
  /** Auto-start game in WAITING room once >= 2 eligible players are seated */
  autoDeal: boolean;
  /** 0 = unlimited; otherwise 5..300 seconds per player turn */
  turnTimeoutSeconds: number;
  /** Server-hosted permanent room: never auto-closes or disappears when empty */
  persistent: boolean;
  /** AI bot cheat detection sensitivity */
  aiCatchLevel: AiCatchLevel;
  /** Max fraction of base startingChips that can be carried into a game (0..1) */
  maxCarryoverRatio: number;
  /** Paused by server owner: config preserved on disk, hidden & closed to new joins */
  paused?: boolean;
}

export interface SeatPlayer {
  seatIndex: number; // 0..9 (displayed as #1..#10)
  playerId: string;
  name: string;
  isBot: boolean;
  connected: boolean;
  ready: boolean;
  chips: number;
  baseStartingChips: number;
  carryoverChips: number;
  initialChips: number;
  exchangedChips: number;
  dead: boolean;
  beheaded: boolean;
  bodyParts: BodyParts;
  holeCards: Card[];
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  totalContribution: number;
  actedThisStreet: boolean;
  voluntarilyActedThisHand: boolean;
  unpunishedCheatCount: number;
  cheatedThisStreet: boolean;
  falseObjectedThisHand: boolean;
  peekInfo: PeekInfo | null;
  bribeOffer: BribeOffer | null;
  bribeSpecifyPending: boolean;
  pendingSpecifyAmount: number;
  bribeRefundNotice: BribeRefundNotice | null;
  activeSwapSession: SwapQteSession | null;
  activeBribeSession: BribeQteSession | null;
  lastActionLabel: string;
  handsParticipated: number;
  tableDrink: TableDrink | null;
  drunkEffect: DrunkEffect | null;
  bodyColor: string;
  hatColor: string;
  bossAway: boolean;
  parked: boolean;
  lastFidgetAt: number;
}

export interface LobbyMember {
  playerId: string;
  name: string;
  connected: boolean;
  seatIndex: number | null;
}

export interface PotSlice {
  amount: number;
  eligibleSeats: number[];
}

export interface ShowdownWinner {
  seatIndex: number;
  name: string;
  amount: number;
  handLabel: string;
  bestFive: Card[];
}

export interface ShowdownSummary {
  winners: ShowdownWinner[];
  pots: PotSlice[];
  reason: 'SHOWDOWN' | 'LAST_STANDING';
  revealedHands: Record<number, { holeCards: Card[]; handLabel: string }>;
}

export interface ObjectionResultEvent {
  eventId: string;
  accuserSeat: number;
  accuserName: string;
  targetSeat: number;
  targetName: string;
  caught: boolean;
  lostPart: BodyPartKey | null;
  newHoldPose: HoldPose | null;
  newVisionState: VisionState | null;
  isBlind: boolean;
  beheaded: boolean;
  bountyAmount: number;
  timestamp: number;
}

export interface TwitchEvent {
  seatIndex: number;
  kind: 'SWAP' | 'BRIBE';
  durationMs: number;
  amplitude: number;
  frequency: number;
  missingCount: number;
  timestamp: number;
}

export interface IdleTwitchEvent {
  seatIndex: number;
  variant: 'slow' | 'fast';
  durationMs: number;
  amplitude: number;
  frequency: number;
  missingCount: number;
  manual: boolean;
  timestamp: number;
}

export interface DealerNodEvent {
  eventId: string;
  seatIndex: number;
  timestamp: number;
}

export interface ActionLogEntry {
  id: number;
  text: string;
  timestamp: number;
}

export interface RoomState {
  roomCode: string;
  roomName: string;
  hostPlayerId: string;
  config: RoomConfig;
  street: Street;
  handNumber: number;
  dealerSeatIndex: number;
  smallBlindSeatIndex: number;
  bigBlindSeatIndex: number;
  currentTurnSeatIndex: number | null;
  currentBet: number;
  minRaise: number;
  pot: number;
  deadPotContribution: number;
  communityCards: Card[];
  riggedCommunityQueue: Card[];
  riggedCardOwnerSeat: number | null;
  streetBribes: StreetBribeBid[];
  deck: Card[];
  seats: Array<SeatPlayer | null>;
  members: Record<string, LobbyMember>;
  lastShowdown: ShowdownSummary | null;
  lastObjection: ObjectionResultEvent | null;
  gameOverReason: string | null;
  logs: ActionLogEntry[];
  nextLogId: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number | null;
  autoDealAt: number | null;
  turnDeadlineAt: number | null;
  turnSeq: number;
}

export interface ClientSeatView {
  seatIndex: number;
  playerId: string;
  name: string;
  isBot: boolean;
  connected: boolean;
  ready: boolean;
  chips: number;
  baseStartingChips: number;
  carryoverChips: number;
  initialChips: number;
  exchangedChips: number;
  netProfit: number;
  dead: boolean;
  beheaded: boolean;
  bodyParts: BodyParts;
  holdPose: HoldPose;
  visionState: VisionState;
  holeCardCount: number;
  /** Only populated for the viewer themselves, or non-folded players during SHOWDOWN */
  holeCards: Card[] | null;
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  totalContribution: number;
  lastActionLabel: string;
  falseObjectedThisHand: boolean;
  isSelf: boolean;
  isDealer: boolean;
  isSmallBlind: boolean;
  isBigBlind: boolean;
  isTurn: boolean;
  handsParticipated: number;
  tableDrink: TableDrink | null;
  drunkEffect: DrunkEffect | null;
  bodyColor: string;
  hatColor: string;
  bossAway: boolean;
  parked: boolean;
}

export interface NextExchangePartInfo {
  part: BodyPartKey;
  label: string;
  chips: number;
  willCauseBlind: boolean;
}

export interface RedeemablePartInfo {
  part: BodyPartKey;
  label: string;
  cost: number;
  effectText: string;
}

export interface ClientSelfPrivate {
  seatIndex: number;
  activeSwapSession: SwapQteSession | null;
  activeBribeSession: BribeQteSession | null;
  bribeOffer: BribeOffer | null;
  bribeSpecifyPending: boolean;
  bribeRefundNotice: BribeRefundNotice | null;
  peekInfo: PeekInfo | null;
  cheatedThisStreet: boolean;
  unpunishedCheatCount: number;
  falseObjectedThisHand: boolean;
  qteDifficulty: QteDifficulty;
  nextExchangePart: NextExchangePartInfo | null;
  redeemableParts: RedeemablePartInfo[];
}

export interface ClientRoomView {
  roomCode: string;
  roomName: string;
  hostPlayerId: string;
  selfPlayerId: string;
  isHost: boolean;
  config: RoomConfig;
  street: Street;
  handNumber: number;
  dealerSeatIndex: number;
  smallBlindSeatIndex: number;
  bigBlindSeatIndex: number;
  currentTurnSeatIndex: number | null;
  currentBet: number;
  minRaise: number;
  pot: number;
  communityCards: Card[];
  seats: Array<ClientSeatView | null>;
  members: LobbyMember[];
  selfPrivate: ClientSelfPrivate | null;
  lastShowdown: ShowdownSummary | null;
  lastObjection: ObjectionResultEvent | null;
  gameOverReason: string | null;
  logs: ActionLogEntry[];
  updatedAt: number;
  expiresAt: number | null;
  autoDealAt: number | null;
  turnDeadlineAt: number | null;
}

export interface PartLossEvent {
  seatIndex: number;
  part: BodyPartKey | 'head';
  timestamp: number;
}

export interface EngineSideEffects {
  twitch?: TwitchEvent;
  idleTwitch?: IdleTwitchEvent;
  objection?: ObjectionResultEvent;
  dealerNod?: DealerNodEvent;
  partLoss?: PartLossEvent;
  propThrow?: PropThrowEvent;
  waiterDelivery?: WaiterDeliveryEvent;
  bossAway?: BossAwayEvent;
  bossReturn?: BossReturnEvent;
}

export interface EngineResult<T = void> {
  ok: boolean;
  error?: string;
  data?: T;
  effects?: EngineSideEffects;
}

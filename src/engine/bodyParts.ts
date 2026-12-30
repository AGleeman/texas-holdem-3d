import type {
  BodyPartKey,
  BodyParts,
  BossReturnStyle,
  HoldPose,
  QteDifficulty,
  RedeemablePartInfo,
  VisionState,
} from './types.js';

export const BODY_PART_SEQUENCE: readonly BodyPartKey[] = [
  'rightHand',
  'leftHand',
  'rightFoot',
  'leftFoot',
  'nose',
  'rightEye',
  'leftEye',
];

export const BODY_PART_LABELS: Record<BodyPartKey, string> = {
  rightHand: '右手',
  leftHand: '左手',
  rightFoot: '右脚',
  leftFoot: '左脚',
  nose: '鼻子',
  rightEye: '右眼',
  leftEye: '左眼',
};

export const BASE_STARTING_CHIPS = 1000;

export const BODY_PART_CHIP_VALUES: Record<BodyPartKey, number> = {
  rightHand: 300,
  leftHand: 400,
  rightFoot: 500,
  leftFoot: 600,
  nose: 800,
  rightEye: 1200,
  leftEye: 2000,
};

export const BODY_PART_REDEEM_COSTS: Record<BodyPartKey, number> = {
  rightHand: 400,
  leftHand: 500,
  rightFoot: 650,
  leftFoot: 750,
  nose: 1000,
  rightEye: 1500,
  leftEye: 2500,
};

export function getBodyPartChipValue(
  part: BodyPartKey,
  startingChips: number = BASE_STARTING_CHIPS
): number {
  const scale = Math.max(100, startingChips) / BASE_STARTING_CHIPS;
  return Math.max(1, Math.round(BODY_PART_CHIP_VALUES[part] * scale));
}

export function getBodyPartRedeemCost(
  part: BodyPartKey,
  startingChips: number = BASE_STARTING_CHIPS
): number {
  const scale = Math.max(100, startingChips) / BASE_STARTING_CHIPS;
  const chipVal = getBodyPartChipValue(part, startingChips);
  return Math.max(chipVal + 1, Math.round(BODY_PART_REDEEM_COSTS[part] * scale));
}

export const BODY_PART_EFFECT_LABELS: Record<BodyPartKey, string> = {
  rightHand: '消除微小抖动 · 恢复右手持牌',
  leftHand: '减轻抖动并消除轻度晃动',
  rightFoot: '大幅减轻抖动与中度晃动',
  leftFoot: '消除画面旋转干扰',
  nose: '减轻额外晃动与旋转',
  rightEye: '恢复右侧视野',
  leftEye: '恢复左侧视野 / 退出纯黑字幕模式',
};

export interface BodyPartQteContribution {
  jitterPx: number;
  swayPx: number;
  rotateDeg: number;
  speedDelta: number;
  sweetSpotDelta: number;
}

/**
 * Per-part QTE effect map (cards are ALWAYS kept crystal clear: blurLevel = 0):
 * - Missing rightHand only -> tiny jitter (1.5px, no sway, no rotate)
 * - Missing both hands -> moderate jitter (4px) + light sway (7px), no rotate
 * - Missing 1 foot (+ both hands) -> heavy jitter (8px) + moderate sway (15px), no rotate
 * - Missing both feet (+ both hands) -> jitter (9px) + sway (16px) + rotation (9deg)
 */
export const BODY_PART_QTE_EFFECTS: Record<BodyPartKey, BodyPartQteContribution> = {
  rightHand: { jitterPx: 1.5, swayPx: 0, rotateDeg: 0, speedDelta: 0.14, sweetSpotDelta: 0.04 },
  leftHand: { jitterPx: 2.5, swayPx: 7, rotateDeg: 0, speedDelta: 0.16, sweetSpotDelta: 0.05 },
  rightFoot: { jitterPx: 4, swayPx: 8, rotateDeg: 0, speedDelta: 0.2, sweetSpotDelta: 0.05 },
  leftFoot: { jitterPx: 1, swayPx: 1, rotateDeg: 9, speedDelta: 0.18, sweetSpotDelta: 0.04 },
  nose: { jitterPx: 1.5, swayPx: 4, rotateDeg: 4, speedDelta: 0.14, sweetSpotDelta: 0.03 },
  rightEye: { jitterPx: 0, swayPx: 0, rotateDeg: 0, speedDelta: 0.14, sweetSpotDelta: 0.03 },
  leftEye: { jitterPx: 0, swayPx: 0, rotateDeg: 0, speedDelta: 0.14, sweetSpotDelta: 0.03 },
};

export const HOLD_POSE_LABELS: Record<HoldPose, string> = {
  right_hand: '右手持牌',
  left_hand: '左手持牌',
  right_foot: '右脚夹牌（翘凳仰视荷官）',
  left_foot: '左脚夹牌（翘凳仰视荷官）',
  mouth: '牙齿叼牌（看不见荷官）',
};

export const VISION_STATE_LABELS: Record<VisionState, string> = {
  normal: '双眼正常',
  left_only: '右眼失明（右侧变黑）',
  right_only: '左眼失明（左侧变黑）',
  blind: '双目失明',
};

export function createFullBodyParts(): BodyParts {
  return {
    rightHand: true,
    leftHand: true,
    rightFoot: true,
    leftFoot: true,
    nose: true,
    rightEye: true,
    leftEye: true,
  };
}

export function countMissingParts(parts: BodyParts): number {
  let missing = 0;
  for (const key of BODY_PART_SEQUENCE) {
    if (!parts[key]) missing++;
  }
  return missing;
}

export function getMissingPartKeys(parts: BodyParts): BodyPartKey[] {
  return BODY_PART_SEQUENCE.filter((key) => !parts[key]);
}

export function getNextBodyPart(parts: BodyParts): BodyPartKey | null {
  for (const key of BODY_PART_SEQUENCE) {
    if (parts[key]) return key;
  }
  return null;
}

export function getNextRedeemPart(parts: BodyParts): BodyPartKey | null {
  for (let i = BODY_PART_SEQUENCE.length - 1; i >= 0; i--) {
    const key = BODY_PART_SEQUENCE[i];
    if (!parts[key]) return key;
  }
  return null;
}

export function getRedeemableParts(
  parts: BodyParts,
  startingChips: number = BASE_STARTING_CHIPS
): RedeemablePartInfo[] {
  const out: RedeemablePartInfo[] = [];
  for (const key of BODY_PART_SEQUENCE) {
    if (!parts[key]) {
      out.push({
        part: key,
        label: BODY_PART_LABELS[key],
        cost: getBodyPartRedeemCost(key, startingChips),
        effectText: BODY_PART_EFFECT_LABELS[key],
      });
    }
  }
  return out;
}

/**
 * Deterministic sequential body part loss:
 * rightHand -> leftHand -> rightFoot -> leftFoot -> nose -> rightEye -> leftEye.
 */
export function loseNextBodyPart(parts: BodyParts): {
  nextParts: BodyParts;
  lostPart: BodyPartKey | null;
  isBlind: boolean;
} {
  const nextParts: BodyParts = { ...parts };
  const lostPart = getNextBodyPart(nextParts);
  if (lostPart) {
    nextParts[lostPart] = false;
  }
  const isBlind = !nextParts.rightEye && !nextParts.leftEye;
  return { nextParts, lostPart, isBlind };
}

export function getHoldPose(parts: BodyParts): HoldPose {
  if (parts.rightHand) return 'right_hand';
  if (parts.leftHand) return 'left_hand';
  if (parts.rightFoot) return 'right_foot';
  if (parts.leftFoot) return 'left_foot';
  return 'mouth';
}

export function getBossReturnStyle(parts: BodyParts): BossReturnStyle {
  if (parts.rightHand || parts.leftHand) return 'crawl';
  if (parts.rightFoot || parts.leftFoot) return 'squat';
  return 'roll';
}

export function getVisionState(parts: BodyParts): VisionState {
  if (parts.leftEye && parts.rightEye) return 'normal';
  if (parts.leftEye) return 'left_only';
  if (parts.rightEye) return 'right_only';
  return 'blind';
}

/**
 * Part-driven QTE difficulty: sums exact contribution of each missing body part.
 * blurLevel is always 0 and blindFlicker is always false so cards stay crisp and readable.
 */
export function getQteDifficulty(parts: BodyParts, stabilizeCheat = false): QteDifficulty {
  let missingCount = 0;
  let jitterPx = 0;
  let swayPx = 0;
  let rotateDeg = 0;
  let speedDelta = 0;
  let sweetSpotDelta = 0;

  for (const key of BODY_PART_SEQUENCE) {
    if (!parts[key]) {
      const fx = BODY_PART_QTE_EFFECTS[key];
      missingCount++;
      jitterPx += fx.jitterPx;
      swayPx += fx.swayPx;
      rotateDeg += fx.rotateDeg;
      speedDelta += fx.speedDelta;
      sweetSpotDelta += fx.sweetSpotDelta;
    }
  }

  let speedMultiplier = Number((1 + speedDelta).toFixed(2));
  let sweetSpotRatio = Number(Math.max(0.18, 0.48 - sweetSpotDelta).toFixed(2));
  let finalJitter = jitterPx;
  let finalSway = swayPx;
  let finalRotate = rotateDeg;

  if (stabilizeCheat) {
    finalJitter *= 0.25;
    finalSway *= 0.25;
    finalRotate *= 0.2;
    speedMultiplier = Math.max(0.85, Number((speedMultiplier * 0.78).toFixed(2)));
    sweetSpotRatio = Number(Math.min(0.6, sweetSpotRatio + 0.08).toFixed(2));
  }

  return {
    missingCount,
    speedMultiplier,
    sweetSpotRatio,
    jitterPx: Number(finalJitter.toFixed(1)),
    swayPx: Number(finalSway.toFixed(1)),
    rotateDeg: Number(finalRotate.toFixed(1)),
    blurLevel: 0,
    blindFlicker: false,
  };
}

/**
 * Bribe green target zone width scales monotonically with bribe amount relative to big blind.
 */
export function computeBribeZoneWidth(
  bribeAmount: number,
  bigBlind: number,
  holdPose: HoldPose,
  stabilizeCheat = false
): number {
  const safeBb = Math.max(1, bigBlind);
  const ratio = Math.max(0, bribeAmount) / (safeBb * 20);
  const normalized = Math.min(1, Math.pow(ratio, 0.72));
  let width = 0.05 + normalized * 0.49;
  if (holdPose === 'mouth') {
    width *= 0.65;
  }
  if (stabilizeCheat) {
    width *= 1.35;
    return Number(Math.max(0.05, Math.min(0.62, width)).toFixed(4));
  }
  return Number(Math.max(0.035, Math.min(0.54, width)).toFixed(4));
}

export interface CheatTwitchProfile {
  amplitude: number;
  durationMs: number;
  frequency: number;
  missingCount: number;
}

const TWITCH_TIERS: readonly Omit<CheatTwitchProfile, 'missingCount'>[] = [
  { amplitude: 0.016, durationMs: 420, frequency: 9.5 }, // 0 missing: gentle half-beat sway
  { amplitude: 0.014, durationMs: 395, frequency: 9.0 }, // 1 missing
  { amplitude: 0.012, durationMs: 370, frequency: 8.5 }, // 2 missing
  { amplitude: 0.01, durationMs: 345, frequency: 8.0 },  // 3 missing
  { amplitude: 0.0085, durationMs: 320, frequency: 7.5 },// 4 missing
  { amplitude: 0.007, durationMs: 300, frequency: 7.0 }, // 5 missing
  { amplitude: 0.0055, durationMs: 280, frequency: 6.5 },// 6 missing
  { amplitude: 0.004, durationMs: 260, frequency: 6.0 }, // 7 missing: barely perceptible
];

/**
 * Tiered cheat micro-twitch profile: ultra-subtle overall,
 * and fewer remaining limbs produce an even smaller, shorter twitch.
 */
export function getCheatTwitchProfile(parts: BodyParts): CheatTwitchProfile {
  const missingCount = Math.min(7, countMissingParts(parts));
  return getTwitchTierPreview(missingCount);
}

export function getTwitchTierPreview(missingCount: number): CheatTwitchProfile {
  const clamped = Math.max(0, Math.min(7, Math.floor(missingCount)));
  const tier = TWITCH_TIERS[clamped];
  return {
    missingCount: clamped,
    amplitude: tier.amplitude,
    durationMs: tier.durationMs,
    frequency: tier.frequency,
  };
}

export type IdleTwitchVariant = 'slow' | 'fast';

/**
 * Normal ambient twitch profile: intentionally slightly slower or slightly faster
 * than the cheating micro-twitch cadence at the same limb-loss tier.
 */
export function getIdleTwitchTierPreview(
  missingCount: number,
  variant: IdleTwitchVariant
): CheatTwitchProfile {
  const cheat = getTwitchTierPreview(missingCount);
  if (variant === 'slow') {
    return {
      missingCount: cheat.missingCount,
      amplitude: Number((cheat.amplitude * 1.8).toFixed(4)),
      durationMs: Math.round(cheat.durationMs * 2.4),
      frequency: Number((cheat.frequency * 0.65).toFixed(2)),
    };
  }
  return {
    missingCount: cheat.missingCount,
    amplitude: Number((cheat.amplitude * 1.55).toFixed(4)),
    durationMs: Math.round(cheat.durationMs * 0.95),
    frequency: Number((cheat.frequency * 2.75).toFixed(2)),
  };
}

export function getIdleTwitchProfile(
  parts: BodyParts,
  variant?: IdleTwitchVariant
): CheatTwitchProfile {
  const missingCount = Math.min(7, countMissingParts(parts));
  const picked: IdleTwitchVariant = variant ?? (Math.random() < 0.5 ? 'slow' : 'fast');
  return getIdleTwitchTierPreview(missingCount, picked);
}

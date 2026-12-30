import * as THREE from 'three';
import type {
  BodyPartKey,
  BossAwayEvent,
  BossReturnEvent,
  BossReturnStyle,
  ClientRoomView,
  ClientSeatView,
  HoldPose,
  PropItemId,
  PropThrowEvent,
  SackKidnapEvent,
  WaiterDeliveryEvent,
} from '../engine/types.js';
import {
  BODY_PART_LABELS,
  getIdleTwitchProfile,
  getMissingPartKeys,
} from '../engine/bodyParts.js';
import { computeDrunkIntensity } from '../engine/items.js';
import { StickmanRig } from './StickmanModel.js';
import { buildMemeRoomWalls } from './MemePosters.js';
import {
  createNameplateTexture,
  disposeCardTextures,
  getCardBackTexture,
  getCardFaceTexture,
} from './CardTexture.js';

const TABLE_RX = 3.6;
const TABLE_RZ = 2.05;
const SEAT_RX = 4.35;
const SEAT_RZ = 2.75;
const TABLE_TOP_Y = 0.88;

const POT_CENTER = new THREE.Vector3(0, TABLE_TOP_Y + 0.05, 0.62);
const DEALER_HAND_POS = new THREE.Vector3(-0.12, TABLE_TOP_Y + 0.28, -TABLE_RZ + 0.16);
const CHIP_COLOR_HEX = [0xef4444, 0x3b82f6, 0xf59e0b, 0x10b981, 0xa855f7];

interface FlyingCard {
  pivot: THREE.Group;
  faceMat: THREE.MeshStandardMaterial | null;
  start: THREE.Vector3;
  end: THREE.Vector3;
  endRotX: number;
  endRotY: number;
  flipToFace: boolean;
  arcHeight: number;
  elapsed: number;
  delay: number;
  duration: number;
  onArrive?: () => void;
}

interface FlyingChip {
  mesh: THREE.Mesh;
  start: THREE.Vector3;
  end: THREE.Vector3;
  arcHeight: number;
  elapsed: number;
  delay: number;
  duration: number;
  spinSpeed: number;
  onArrive?: () => void;
}

interface FlyingProp {
  mesh: THREE.Group;
  start: THREE.Vector3;
  end: THREE.Vector3;
  arcHeight: number;
  elapsed: number;
  duration: number;
  spin: THREE.Vector3;
  itemId: PropItemId;
  toSeat: number;
  event: PropThrowEvent;
}

interface ParticleBurst {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  gravity: number;
  elapsed: number;
  maxLife: number;
  rotVel: THREE.Vector3;
}

interface WaiterDeliveryAnim {
  targetSeat: number;
  startPos: THREE.Vector3;
  seatStandPos: THREE.Vector3;
  endPos: THREE.Vector3;
  elapsed: number;
  duration: number;
  delivered: boolean;
  colorHex: string;
}

interface SackKidnapAnim {
  event: SackKidnapEvent;
  group: THREE.Group;
  goons: Array<{
    mesh: THREE.Group;
    startPos: THREE.Vector3;
    targetPos: THREE.Vector3;
    exitPos: THREE.Vector3;
    isClubber: boolean;
  }>;
  sack: THREE.Group;
  car: THREE.Group;
  carWheels: THREE.Mesh[];
  workers: Array<{
    mesh: THREE.Group;
    hammerPivot: THREE.Group;
    startPos: THREE.Vector3;
    workAngle: number;
    workRadius: number;
  }>;
  targetSeatPos: THREE.Vector3;
  elapsed: number;
  phase: 'rush' | 'crash' | 'repair' | 'exit';
  bonked1: boolean;
  bonked2: boolean;
  impacted: boolean;
  tableShovePos: THREE.Vector3;
  tableShoveRot: THREE.Euler;
  repairDustCooldown: number;
}

interface BossAwayAnim {
  seatIndex: number;
  group: THREE.Group;
  gentleman: THREE.Group;
  gentRightArm: THREE.Group;
  victim: THREE.Group;
  ropeRing: THREE.Mesh;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  exitPos: THREE.Vector3;
  elapsed: number;
  punched: boolean;
  dustCooldown: number;
}

interface BossReturnAnim {
  seatIndex: number;
  style: BossReturnStyle;
  group: THREE.Group;
  actor: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  facingAngle: number;
  elapsed: number;
  dustCooldown: number;
}

function makeGentlemanActor(): { group: THREE.Group; rightArmPivot: THREE.Group } {
  const group = new THREE.Group();
  const tuxMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.48 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const tieMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, roughness: 0.25, metalness: 0.8 });

  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.038, 0.62, 8), tuxMat);
  legL.position.set(-0.08, 0.31, 0);
  const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.038, 0.62, 8), tuxMat);
  legR.position.set(0.08, 0.31, 0);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.11, 0.66, 10), tuxMat);
  torso.position.y = 0.92;
  const shirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.14), shirtMat);
  shirt.position.set(0, 1.05, 0.055);
  const tie = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 0.025), tieMat);
  tie.position.set(0, 1.03, 0.135);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 12, 12), shirtMat);
  head.position.y = 1.44;
  // Golden monocle on right eye
  const monocle = new THREE.Mesh(new THREE.TorusGeometry(0.046, 0.008, 6, 14), goldMat);
  monocle.position.set(-0.072, 1.46, 0.18);
  // Tall black gentleman top hat
  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.025, 16), tuxMat);
  hatBrim.position.y = 1.59;
  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.18, 0.32, 16), tuxMat);
  hatCrown.position.y = 1.76;
  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.182, 0.045, 16), tieMat);
  hatBand.position.y = 1.635;

  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.48, 8), tuxMat);
  leftArm.position.set(0.17, 0.96, 0.12);
  leftArm.rotation.x = -0.35;
  const leftGlove = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), shirtMat);
  leftGlove.position.set(0.17, 0.78, 0.25);

  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(-0.16, 1.15, 0);
  const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.5, 8), tuxMat);
  rightArm.position.set(0, -0.22, 0.1);
  rightArm.rotation.x = -0.5;
  const rightGlove = new THREE.Mesh(new THREE.SphereGeometry(0.072, 8, 8), shirtMat);
  rightGlove.position.set(0, -0.36, 0.28);
  rightArmPivot.add(rightArm, rightGlove);

  group.add(legL, legR, torso, shirt, tie, head, monocle, hatBrim, hatCrown, hatBand, leftArm, leftGlove, rightArmPivot);
  return { group, rightArmPivot };
}

function makeCustomReturnStickman(
  bodyColor: string,
  hatColor: string,
  hasHands: boolean,
  hasFeet: boolean
): {
  group: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
} {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor || '#f8fafc', roughness: 0.48 });
  const hatMat = new THREE.MeshStandardMaterial({ color: hatColor || '#2563eb', roughness: 0.5 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45 });

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.068, 0.66, 8), bodyMat);
  torso.position.y = 0.72;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), bodyMat);
  head.position.y = 1.24;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.26, 0.025, 14), hatMat);
  brim.position.y = 1.38;
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.16, 12), hatMat);
  crown.position.y = 1.46;
  const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.182, 0.184, 0.032, 12), bandMat);
  ribbon.position.y = 1.41;

  const leftArm = new THREE.Group();
  leftArm.position.set(0.11, 0.98, 0);
  const rightArm = new THREE.Group();
  rightArm.position.set(-0.11, 0.98, 0);
  if (hasHands) {
    const la = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.48, 6), bodyMat);
    la.position.y = -0.22;
    leftArm.add(la);
    const ra = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.48, 6), bodyMat);
    ra.position.y = -0.22;
    rightArm.add(ra);
  } else {
    const stubMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.75 });
    leftArm.add(new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), stubMat));
    rightArm.add(new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), stubMat));
  }

  const leftLeg = new THREE.Group();
  leftLeg.position.set(0.08, 0.42, 0);
  const rightLeg = new THREE.Group();
  rightLeg.position.set(-0.08, 0.42, 0);
  if (hasFeet) {
    const ll = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.44, 6), bodyMat);
    ll.position.y = -0.22;
    leftLeg.add(ll);
    const rl = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.44, 6), bodyMat);
    rl.position.y = -0.22;
    rightLeg.add(rl);
  } else {
    const stubMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.75 });
    leftLeg.add(new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), stubMat));
    rightLeg.add(new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), stubMat));
  }

  group.add(torso, head, brim, crown, ribbon, leftArm, rightArm, leftLeg, rightLeg);
  return { group, leftArm, rightArm, leftLeg, rightLeg };
}

function makeMiniActor(bodyColor: number, isWorker = false): {
  group: THREE.Group;
  rightArmPivot: THREE.Group;
} {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.55 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.1, 0.62, 8), bodyMat);
  torso.position.y = 0.84;
  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.56, 6), bodyMat);
  legL.position.set(-0.07, 0.28, 0);
  const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.56, 6), bodyMat);
  legR.position.set(0.07, 0.28, 0);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), skinMat);
  head.position.y = 1.34;
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(-0.14, 1.08, 0);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.03, 0.44, 6), bodyMat);
  arm.position.set(0, -0.2, 0.12);
  arm.rotation.x = -0.6;
  rightArmPivot.add(arm);

  if (isWorker) {
    // Yellow construction hardhat + hammer
    const hatMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
    const hat = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), hatMat);
    hat.position.y = 1.38;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.025, 12), hatMat);
    brim.position.y = 1.38;
    group.add(hat, brim);
    const handle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.018, 0.018, 0.34, 6),
      new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.7 })
    );
    handle.position.set(0, -0.32, 0.26);
    handle.rotation.x = 0.6;
    const headHammer = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.08, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.7 })
    );
    headHammer.position.set(0, -0.22, 0.38);
    rightArmPivot.add(handle, headHammer);
  } else {
    // Dark goon sunglasses / cap
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.07, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3 })
    );
    visor.position.set(0, 1.36, 0.15);
    group.add(visor);
  }

  group.add(torso, legL, legR, head, rightArmPivot);
  return { group, rightArmPivot };
}

function makeBurlapSackMesh(): THREE.Group {
  const g = new THREE.Group();
  const sackMat = new THREE.MeshStandardMaterial({ color: 0xb4834e, roughness: 0.85 });
  const ropeMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), sackMat);
  body.scale.set(0.95, 1.25, 0.9);
  body.position.y = 0.48;
  const knot = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.28, 10), sackMat);
  knot.position.y = 1.04;
  knot.rotation.x = Math.PI;
  const rope = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.032, 6, 14), ropeMat);
  rope.rotation.x = Math.PI / 2;
  rope.position.y = 0.92;
  g.add(body, knot, rope);
  return g;
}

function makeCartoonGetawayCar(): { car: THREE.Group; wheels: THREE.Mesh[] } {
  const car = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.38, metalness: 0.15 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.4 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.15, metalness: 0.3 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
  const lightMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.72, 1.45), bodyMat);
  chassis.position.y = 0.68;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.56, 1.32), cabinMat);
  cabin.position.set(-0.2, 1.28, 0);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 1.2), glassMat);
  windshield.position.set(0.54, 1.26, 0);
  const hl1 = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), lightMat);
  hl1.position.set(1.3, 0.72, 0.46);
  const hl2 = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), lightMat);
  hl2.position.set(1.3, 0.72, -0.46);

  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
  wheelGeo.rotateX(Math.PI / 2);
  const wheels: THREE.Mesh[] = [];
  for (const [wx, wz] of [
    [-0.84, 0.74],
    [0.84, 0.74],
    [-0.84, -0.74],
    [0.84, -0.74],
  ]) {
    const w = new THREE.Mesh(wheelGeo, wheelMat);
    w.position.set(wx, 0.32, wz);
    car.add(w);
    wheels.push(w);
  }

  car.add(chassis, cabin, windshield, hl1, hl2);
  return { car, wheels };
}

function makeTableDrinkGlass(colorHex = '#fef08a', isCocktail = false): {
  group: THREE.Group;
  liquidMat: THREE.MeshStandardMaterial;
  stem: THREE.Mesh;
} {
  const group = new THREE.Group();
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.45,
    roughness: 0.15,
    metalness: 0.1,
  });
  const liquidMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    emissive: new THREE.Color(colorHex),
    emissiveIntensity: 0.25,
    roughness: 0.2,
    transparent: true,
    opacity: 0.9,
  });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.068, 0.018, 12), glassMat);
  base.position.y = 0.009;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.09, 8), glassMat);
  stem.position.y = 0.055;
  stem.visible = isCocktail;
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.048, 0.14, 12), glassMat);
  cup.position.y = isCocktail ? 0.14 : 0.088;
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.042, 0.09, 12), liquidMat);
  liquid.position.y = isCocktail ? 0.128 : 0.072;
  group.add(base, stem, cup, liquid);
  group.visible = false;
  return { group, liquidMat, stem };
}

function makePropMesh(itemId: PropItemId): THREE.Group {
  const g = new THREE.Group();
  if (itemId === 'flower') {
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.016, 0.018, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.7 })
    );
    stem.rotation.z = 0.25;
    const bloom = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.45 })
    );
    bloom.scale.set(1.1, 0.9, 1.1);
    bloom.position.set(-0.04, 0.16, 0);
    const leaf = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.02, 0.045),
      new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.65 })
    );
    leaf.position.set(0.05, 0.02, 0);
    leaf.rotation.z = 0.5;
    g.add(stem, bloom, leaf);
  } else if (itemId === 'coffee' || itemId === 'coffee_splash') {
    const porcelain = new THREE.MeshStandardMaterial({ color: 0xfefce8, roughness: 0.25 });
    const coffeeMat = new THREE.MeshStandardMaterial({ color: 0x3b1f0e, roughness: 0.2 });
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.056, 0.13, 12), porcelain);
    const top = new THREE.Mesh(new THREE.CircleGeometry(0.068, 12), coffeeMat);
    top.rotation.x = -Math.PI / 2;
    top.position.y = 0.066;
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.036, 0.01, 6, 10, Math.PI * 1.25),
      porcelain
    );
    handle.rotation.z = -Math.PI * 0.6;
    handle.position.set(0.07, 0, 0);
    g.add(cup, top, handle);
    if (itemId === 'coffee') {
      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.08, 0.016, 12), porcelain);
      saucer.position.y = -0.068;
      g.add(saucer);
    } else {
      g.rotation.x = 0.65;
    }
  } else if (itemId === 'egg') {
    const egg = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.45 })
    );
    egg.scale.set(0.86, 1.18, 0.86);
    g.add(egg);
  } else {
    // slipper
    const sole = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.035, 0.3),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.6 })
    );
    const strap = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.018, 6, 12, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 })
    );
    strap.position.set(0, 0.02, 0.03);
    g.add(sole, strap);
  }
  return g;
}

function makeWaiterModel(): { group: THREE.Group; trayDrinkMat: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 });
  const vestMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6 });
  const bowMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
  const trayMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.78 });
  const trayDrinkMat = new THREE.MeshStandardMaterial({
    color: 0x4ade80,
    emissive: 0x4ade80,
    emissiveIntensity: 0.35,
    roughness: 0.2,
  });

  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.78, 8), vestMat);
  legL.position.set(-0.08, 0.39, 0);
  const legR = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.78, 8), vestMat);
  legR.position.set(0.08, 0.39, 0);
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.095, 0.68, 10), vestMat);
  torso.position.y = 1.1;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.095, 0.14, 10), skinMat);
  collar.position.y = 1.38;
  const bowL = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.08, 6), bowMat);
  bowL.rotation.z = -Math.PI / 2;
  bowL.position.set(-0.04, 1.38, 0.09);
  const bowR = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.08, 6), bowMat);
  bowR.rotation.z = Math.PI / 2;
  bowR.position.set(0.04, 1.38, 0.09);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), skinMat);
  head.position.y = 1.66;
  const trayArm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.032, 0.48, 8), vestMat);
  trayArm.rotation.x = Math.PI / 2;
  trayArm.position.set(0.16, 1.18, 0.24);
  const tray = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.22, 0.025, 16), trayMat);
  tray.position.set(0.16, 1.22, 0.42);
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.048, 0.17, 12), trayDrinkMat);
  glass.position.set(0.16, 1.32, 0.42);
  group.add(legL, legR, torso, collar, bowL, bowR, head, trayArm, tray, glass);
  group.visible = false;
  return { group, trayDrinkMat };
}

interface SeatNode {
  index: number;
  position: THREE.Vector3;
  facingAngle: number;
  hitGroup: THREE.Group;
  cushionMesh: THREE.Mesh;
  ringMesh: THREE.Mesh;
  dealerDiscAnchor: THREE.Vector3;
  betAnchor: THREE.Vector3;
  seatRimAnchor: THREE.Vector3;
  betChipGroup: THREE.Group;
  betBadgeSprite: THREE.Sprite;
  actionBubbleSprite: THREE.Sprite;
  nameSprite: THREE.Sprite;
  showdownCardGroup: THREE.Group;
  showdownCardPivots: [THREE.Group, THREE.Group];
  showdownFaceMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial];
  showdownLabelSprite: THREE.Sprite;
  showdownFlipElapsed: number;
  showdownFlipDelay: number;
  showdownFlipActive: boolean;
  drinkGroup: THREE.Group;
  drinkLiquidMat: THREE.MeshStandardMaterial;
  drinkStem: THREE.Mesh;
  stickman: StickmanRig;
  lastPlateKey: string;
  lastStreetBet: number;
  lastBetBadgeKey: string;
  lastActionKey: string;
  bubbleRemaining: number;
  betBounceRemaining: number;
  idleTwitchCooldown: number;
}

export interface PokerSceneCallbacks {
  onSeatClick: (seatIndex: number) => void;
  onYawChange?: (yawDeg: number) => void;
}

export class PokerTableScene {
  private container: HTMLElement;
  private callbacks: PokerSceneCallbacks;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;

  private seatNodes: SeatNode[] = [];
  private tableGroup = new THREE.Group();
  private dealerStickman: StickmanRig;
  private memeWalls: { group: THREE.Group; dispose: () => void } | null = null;
  private communityMeshes: THREE.Mesh[] = [];
  private potChipGroup = new THREE.Group();
  private potBadgeSprite: THREE.Sprite;
  private dealerButtonMesh: THREE.Mesh;
  private chipGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.032, 18);
  private chipRingGeo = new THREE.TorusGeometry(0.088, 0.012, 6, 18);
  private chipMaterials: THREE.MeshStandardMaterial[] = [];
  private chipWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  private showdownCardGeo = new THREE.PlaneGeometry(0.4, 0.56);
  private showdownBackMat = new THREE.MeshStandardMaterial({
    map: getCardBackTexture(),
    roughness: 0.45,
  });
  private flyingChips: FlyingChip[] = [];
  private flyingCards: FlyingCard[] = [];
  private flyingProps: FlyingProp[] = [];
  private particles: ParticleBurst[] = [];
  private waiterModel: { group: THREE.Group; trayDrinkMat: THREE.MeshStandardMaterial };
  private waiterAnim: WaiterDeliveryAnim | null = null;
  private kidnapAnim: SackKidnapAnim | null = null;
  private bossAwayAnims: BossAwayAnim[] = [];
  private bossReturnAnims: BossReturnAnim[] = [];
  private returningSeatHideSet = new Set<number>();
  private shakeRemaining = 0;
  private smoothDrunkIntensity = 0;
  private baseFov = 58;
  private lastCommunityCount = 0;
  private pendingCommunityReveal = new Set<number>();

  // First-person held rig attached to camera
  private fpRig = new THREE.Group();
  private fpLimbGroup = new THREE.Group();
  private fpCard1: THREE.Mesh;
  private fpCard2: THREE.Mesh;
  private fpLastPose: HoldPose = 'right_hand';
  private fpLastColor = '#f8fafc';

  private raycaster = new THREE.Raycaster();
  private pointerDownPos: { x: number; y: number } | null = null;
  private isDragging = false;
  private hoveredSeat: number | null = null;

  private currentView: ClientRoomView | null = null;
  private selfSeatIndex: number | null = null;
  private isPortrait = false;
  private targetYaw = 0; // radians, left/right look when seated
  private smoothYaw = 0;
  private overviewOrbitYaw = 0;
  private heldKeys = new Set<string>();

  private rafId = 0;
  private clock = new THREE.Clock();
  private disposed = false;
  private lastPotRendered = -1;
  private lastSyncedHand = -1;
  private lastSyncedStreet = '';
  private hasInitialSync = false;
  private walkInProgress = 1;
  private walkInDuration = 1.4;
  private walkInStartPos = new THREE.Vector3(0, 2.25, 8.0);

  constructor(container: HTMLElement, callbacks: PokerSceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1613);
    this.scene.fog = new THREE.Fog(0x0b1613, 18, 34);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(58, w / h, 0.08, 45);

    const { renderer, shadowsEnabled } = this.createSafeRenderer();
    this.renderer = renderer;
    this.renderer.shadowMap.enabled = shadowsEnabled;
    if (shadowsEnabled) {
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLost, false);
    this.updateCameraAndRendererSize();
    container.appendChild(this.renderer.domElement);

    // Attach first-person rig to camera
    this.scene.add(this.camera);
    this.camera.add(this.fpRig);
    const fpCardGeo = new THREE.PlaneGeometry(0.145, 0.205);
    this.fpCard1 = new THREE.Mesh(
      fpCardGeo,
      new THREE.MeshBasicMaterial({ map: getCardBackTexture(), depthTest: false })
    );
    this.fpCard2 = new THREE.Mesh(
      fpCardGeo,
      new THREE.MeshBasicMaterial({ map: getCardBackTexture(), depthTest: false })
    );
    this.fpCard1.renderOrder = 20;
    this.fpCard2.renderOrder = 21;
    this.fpRig.add(this.fpLimbGroup, this.fpCard1, this.fpCard2);
    this.fpRig.visible = false;

    this.buildLights();
    this.buildRoomAndTable();

    // Dealer stickman at north apex
    this.dealerStickman = new StickmanRig(0, true);
    this.dealerStickman.root.position.set(0, 0, -TABLE_RZ - 0.62);
    this.dealerStickman.root.rotation.y = 0; // faces +Z toward table
    this.scene.add(this.dealerStickman.root);

    // Waiter stickman for delivering cocktails and complimentary spirits
    this.waiterModel = makeWaiterModel();
    this.scene.add(this.waiterModel.group);

    // Dealer button disc
    this.dealerButtonMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.14, 0.035, 20),
      new THREE.MeshStandardMaterial({ color: 0xfef9c3, roughness: 0.35 })
    );
    const dStripe = new THREE.Mesh(
      new THREE.TorusGeometry(0.115, 0.015, 6, 20),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.4 })
    );
    dStripe.rotation.x = Math.PI / 2;
    dStripe.position.y = 0.018;
    this.dealerButtonMesh.add(dStripe);
    this.dealerButtonMesh.visible = false;
    this.tableGroup.add(this.dealerButtonMesh);

    this.chipMaterials = CHIP_COLOR_HEX.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.08 })
    );

    this.buildSeats();
    this.buildCommunityCards();
    this.tableGroup.add(this.potChipGroup);

    const potBadgeTex = createNameplateTexture(
      [{ text: '底池 0', color: '#fef08a', font: 'bold 34px "Microsoft YaHei", sans-serif' }],
      'rgba(15, 23, 42, 0.88)',
      '#f59e0b'
    );
    this.potBadgeSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: potBadgeTex, transparent: true, depthTest: false })
    );
    this.potBadgeSprite.scale.set(0.95, 0.31, 1);
    this.potBadgeSprite.position.set(0, TABLE_TOP_Y + 0.44, 0.62);
    this.potBadgeSprite.renderOrder = 10;
    this.potBadgeSprite.visible = false;
    this.tableGroup.add(this.potBadgeSprite);

    this.bindEvents();
    this.animate();
  }

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight(0xfffbeb, 0x0f172a, 0.72);
    this.scene.add(hemi);

    const overhead = new THREE.SpotLight(0xfff3c4, 38, 18, Math.PI * 0.46, 0.52, 1.3);
    overhead.position.set(0, 6.2, 0.2);
    overhead.castShadow = true;
    overhead.shadow.mapSize.set(1024, 1024);
    this.scene.add(overhead);

    const fillL = new THREE.PointLight(0x7dd3fc, 5.5, 16);
    fillL.position.set(-6.5, 3.2, 3.5);
    this.scene.add(fillL);

    const fillR = new THREE.PointLight(0xfda4af, 4.0, 16);
    fillR.position.set(6.5, 3.0, 3.0);
    this.scene.add(fillR);
  }

  private buildRoomAndTable(): void {
    // Floor
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(14, 48),
      new THREE.MeshStandardMaterial({ color: 0x162220, roughness: 0.92 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // Subtle carpet ring
    const rug = new THREE.Mesh(
      new THREE.RingGeometry(4.9, 5.2, 48),
      new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.85, side: THREE.DoubleSide })
    );
    rug.rotation.x = -Math.PI / 2;
    rug.position.y = 0.006;
    this.scene.add(rug);

    // Hanging overhead shade
    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(1.1, 0.45, 24, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x14532d, side: THREE.DoubleSide, roughness: 0.6 })
    );
    shade.position.set(0, 4.35, 0);
    this.scene.add(shade);

    // Oval mahogany table base grouped so getaway car can shove it aside & workers rebuild it
    const feltGeo = new THREE.CylinderGeometry(1, 1, 0.14, 48);
    const felt = new THREE.Mesh(
      feltGeo,
      new THREE.MeshStandardMaterial({ color: 0x0f5132, roughness: 0.86, metalness: 0.04 })
    );
    felt.scale.set(TABLE_RX, 1, TABLE_RZ);
    felt.position.y = TABLE_TOP_Y - 0.07;
    felt.receiveShadow = true;
    this.tableGroup.add(felt);

    // Mahogany rail rim
    const railGeo = new THREE.TorusGeometry(1, 0.09, 14, 64);
    const rail = new THREE.Mesh(
      railGeo,
      new THREE.MeshStandardMaterial({ color: 0x4a2511, roughness: 0.42, metalness: 0.12 })
    );
    rail.rotation.x = Math.PI / 2;
    rail.scale.set(TABLE_RX, TABLE_RZ, 1.5);
    rail.position.y = TABLE_TOP_Y + 0.01;
    rail.castShadow = true;
    this.tableGroup.add(rail);

    // Inner gold pinstripe
    const line = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.014, 8, 64),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35, metalness: 0.55 })
    );
    line.rotation.x = Math.PI / 2;
    line.scale.set(TABLE_RX * 0.78, TABLE_RZ * 0.78, 1);
    line.position.y = TABLE_TOP_Y + 0.004;
    this.tableGroup.add(line);

    // Pedestal legs
    for (const px of [-1.6, 1.6]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.38, TABLE_TOP_Y - 0.08, 16),
        new THREE.MeshStandardMaterial({ color: 0x2d180c, roughness: 0.65 })
      );
      leg.position.set(px, (TABLE_TOP_Y - 0.08) / 2, 0);
      leg.castShadow = true;
      this.tableGroup.add(leg);
    }
    this.scene.add(this.tableGroup);

    // Lighthearted meme poster room walls
    this.memeWalls = buildMemeRoomWalls();
    this.scene.add(this.memeWalls.group);
  }

  private buildSeats(): void {
    // 10 seats along an arc around the south, west, and east sides (dealer occupies north at -PI/2)
    // Angles in XZ where cos=X, sin=Z; -PI/2 is North (-Z), +PI/2 is South (+Z)
    const startAngle = -Math.PI * 0.28; // North-East
    const endAngle = Math.PI * 1.28;    // North-West
    const count = 10;

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const angle = startAngle + t * (endAngle - startAngle);
      const x = Math.cos(angle) * SEAT_RX;
      const z = Math.sin(angle) * SEAT_RZ;
      const pos = new THREE.Vector3(x, 0, z);
      const facing = Math.atan2(-x, -z);

      const hitGroup = new THREE.Group();
      hitGroup.position.copy(pos);
      hitGroup.rotation.y = facing;
      hitGroup.userData.seatIndex = i;

      // Empty seat clickable marker cushion
      const cushion = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.4, 0.14, 18),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.65 })
      );
      cushion.position.y = 0.5;
      cushion.userData.seatIndex = i;
      hitGroup.add(cushion);

      // Glowing ground ring (shows turn or hover)
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(0.46, 0.58, 24),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35, side: THREE.DoubleSide })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.025;
      ring.userData.seatIndex = i;
      hitGroup.add(ring);

      // Stickman model (hidden when empty)
      const stickman = new StickmanRig(i, false);
      stickman.root.visible = false;
      hitGroup.add(stickman.root);

      // Floating nameplate sprite
      const tex = createNameplateTexture(
        [
          { text: `#${i + 1} 空位`, color: '#e2e8f0', font: 'bold 42px "Microsoft YaHei", sans-serif' },
          { text: '等待玩家', color: '#7dd3fc', font: 'bold 30px "Microsoft YaHei", sans-serif' },
        ],
        'rgba(15, 23, 42, 0.78)',
        '#38bdf8'
      );
      const spriteMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
      const nameSprite = new THREE.Sprite(spriteMat);
      nameSprite.scale.set(1.25, 0.43, 1);
      nameSprite.position.set(0, 1.88, 0);
      nameSprite.renderOrder = 8;
      nameSprite.userData.seatIndex = i;
      hitGroup.add(nameSprite);

      // Dealer button position offset slightly so it doesn't overlap the bet chip stack
      const btnAnchor = new THREE.Vector3(
        Math.cos(angle + 0.15) * (TABLE_RX * 0.68),
        TABLE_TOP_Y + 0.025,
        Math.sin(angle + 0.15) * (TABLE_RZ * 0.68)
      );

      // Per-seat table betting chip stack & launch rim
      const betAnchor = new THREE.Vector3(
        Math.cos(angle) * (TABLE_RX * 0.66),
        TABLE_TOP_Y + 0.016,
        Math.sin(angle) * (TABLE_RZ * 0.66)
      );
      const seatRimAnchor = new THREE.Vector3(
        Math.cos(angle) * (TABLE_RX * 0.96),
        TABLE_TOP_Y + 0.06,
        Math.sin(angle) * (TABLE_RZ * 0.96)
      );
      const betChipGroup = new THREE.Group();
      betChipGroup.position.copy(betAnchor);
      this.tableGroup.add(betChipGroup);

      const betBadgeTex = createNameplateTexture(
        [{ text: '下注 0', color: '#fef08a', font: 'bold 34px "Microsoft YaHei", sans-serif' }],
        'rgba(120, 53, 15, 0.92)',
        '#fbbf24'
      );
      const betBadgeSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: betBadgeTex, transparent: true, depthTest: false })
      );
      betBadgeSprite.scale.set(0.84, 0.28, 1);
      betBadgeSprite.position.set(betAnchor.x, TABLE_TOP_Y + 0.36, betAnchor.z);
      betBadgeSprite.renderOrder = 11;
      betBadgeSprite.visible = false;
      this.tableGroup.add(betBadgeSprite);

      const bubbleTex = createNameplateTexture(
        [{ text: '过牌', color: '#e0f2fe', font: 'bold 38px "Microsoft YaHei", sans-serif' }],
        'rgba(12, 74, 110, 0.94)',
        '#38bdf8'
      );
      const actionBubbleSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: bubbleTex, transparent: true, depthTest: false, opacity: 1 })
      );
      actionBubbleSprite.scale.set(1.18, 0.38, 1);
      actionBubbleSprite.position.set(
        (pos.x + betAnchor.x) * 0.5,
        TABLE_TOP_Y + 0.72,
        (pos.z + betAnchor.z) * 0.5
      );
      actionBubbleSprite.renderOrder = 12;
      actionBubbleSprite.visible = false;
      this.scene.add(actionBubbleSprite);

      // 3D showdown flip-reveal card pair directly in front of each player
      const showdownAnchor = new THREE.Vector3(
        Math.cos(angle) * (TABLE_RX * 0.72),
        TABLE_TOP_Y + 0.03,
        Math.sin(angle) * (TABLE_RZ * 0.72)
      );
      const showdownCardGroup = new THREE.Group();
      showdownCardGroup.position.copy(showdownAnchor);
      showdownCardGroup.rotation.y = Math.atan2(-showdownAnchor.x, -showdownAnchor.z);
      showdownCardGroup.visible = false;

      const showdownFaceMats: [THREE.MeshStandardMaterial, THREE.MeshStandardMaterial] = [
        new THREE.MeshStandardMaterial({ map: getCardBackTexture(), roughness: 0.38 }),
        new THREE.MeshStandardMaterial({ map: getCardBackTexture(), roughness: 0.38 }),
      ];
      const makeRevealPivot = (offsetX: number, faceMat: THREE.MeshStandardMaterial): THREE.Group => {
        const pivot = new THREE.Group();
        pivot.position.set(offsetX, 0.28, 0);
        pivot.rotation.x = -0.32;
        const front = new THREE.Mesh(this.showdownCardGeo, faceMat);
        front.position.z = 0.004;
        const back = new THREE.Mesh(this.showdownCardGeo, this.showdownBackMat);
        back.rotation.y = Math.PI;
        back.position.z = -0.004;
        pivot.add(front, back);
        return pivot;
      };
      const p0 = makeRevealPivot(-0.22, showdownFaceMats[0]);
      const p1 = makeRevealPivot(0.22, showdownFaceMats[1]);
      showdownCardGroup.add(p0, p1);
      this.tableGroup.add(showdownCardGroup);

      const sdLabelTex = createNameplateTexture(
        [{ text: '摊牌', color: '#fef08a', font: 'bold 34px "Microsoft YaHei", sans-serif' }],
        'rgba(15, 23, 42, 0.92)',
        '#38bdf8'
      );
      const showdownLabelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: sdLabelTex, transparent: true, depthTest: false })
      );
      showdownLabelSprite.scale.set(1.24, 0.34, 1);
      showdownLabelSprite.position.set(showdownAnchor.x, TABLE_TOP_Y + 0.72, showdownAnchor.z);
      showdownLabelSprite.renderOrder = 13;
      showdownLabelSprite.visible = false;
      this.tableGroup.add(showdownLabelSprite);

      // Per-seat drink glass resting beside the player on the table rim
      const drinkAnchor = new THREE.Vector3(
        Math.cos(angle - 0.14) * (TABLE_RX * 0.87),
        TABLE_TOP_Y + 0.02,
        Math.sin(angle - 0.14) * (TABLE_RZ * 0.87)
      );
      const drinkObj = makeTableDrinkGlass();
      drinkObj.group.position.copy(drinkAnchor);
      this.tableGroup.add(drinkObj.group);

      this.scene.add(hitGroup);
      this.seatNodes.push({
        index: i,
        position: pos,
        facingAngle: facing,
        hitGroup,
        cushionMesh: cushion,
        ringMesh: ring,
        dealerDiscAnchor: btnAnchor,
        betAnchor,
        seatRimAnchor,
        betChipGroup,
        betBadgeSprite,
        actionBubbleSprite,
        nameSprite,
        showdownCardGroup,
        showdownCardPivots: [p0, p1],
        showdownFaceMats,
        showdownLabelSprite,
        showdownFlipElapsed: 0,
        showdownFlipDelay: 0,
        showdownFlipActive: false,
        drinkGroup: drinkObj.group,
        drinkLiquidMat: drinkObj.liquidMat,
        drinkStem: drinkObj.stem,
        stickman,
        lastPlateKey: '',
        lastStreetBet: 0,
        lastBetBadgeKey: '',
        lastActionKey: '',
        bubbleRemaining: 0,
        betBounceRemaining: 0,
        idleTwitchCooldown: 0.6 + Math.random() * 2.0,
      });
    }
  }

  private buildCommunityCards(): void {
    const geo = new THREE.PlaneGeometry(0.52, 0.74);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({
        map: getCardBackTexture(),
        roughness: 0.45,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set((i - 2) * 0.62, TABLE_TOP_Y + 0.014, -0.05);
      mesh.visible = false;
      this.tableGroup.add(mesh);
      this.communityMeshes.push(mesh);
    }
  }

  private makeChipMesh(colorIdx: number): THREE.Mesh {
    const mat = this.chipMaterials[Math.abs(colorIdx) % this.chipMaterials.length];
    const chip = new THREE.Mesh(this.chipGeo, mat);
    chip.castShadow = true;
    const ring = new THREE.Mesh(this.chipRingGeo, this.chipWhiteMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.017;
    chip.add(ring);
    return chip;
  }

  private spawnDealtCard(
    start: THREE.Vector3,
    end: THREE.Vector3,
    opts: {
      faceTex?: THREE.Texture | null;
      endRotX: number;
      endRotY: number;
      flipToFace: boolean;
      arcHeight: number;
      delay: number;
      duration: number;
      scale?: number;
      onArrive?: () => void;
    }
  ): void {
    const pivot = new THREE.Group();
    const s = opts.scale ?? 1;
    pivot.scale.setScalar(s);
    let faceMat: THREE.MeshStandardMaterial | null = null;
    if (opts.faceTex) {
      faceMat = new THREE.MeshStandardMaterial({ map: opts.faceTex, roughness: 0.38 });
      const front = new THREE.Mesh(this.showdownCardGeo, faceMat);
      front.position.z = 0.004;
      const back = new THREE.Mesh(this.showdownCardGeo, this.showdownBackMat);
      back.rotation.y = Math.PI;
      back.position.z = -0.004;
      pivot.add(front, back);
    } else {
      const back = new THREE.Mesh(this.showdownCardGeo, this.showdownBackMat);
      back.material = this.showdownBackMat;
      pivot.add(back);
    }
    pivot.position.copy(start);
    pivot.rotation.set(-Math.PI / 2, opts.flipToFace ? Math.PI : 0, 0);
    pivot.visible = false;
    this.scene.add(pivot);
    this.flyingCards.push({
      pivot,
      faceMat,
      start: start.clone(),
      end: end.clone(),
      endRotX: opts.endRotX,
      endRotY: opts.endRotY,
      flipToFace: opts.flipToFace,
      arcHeight: opts.arcHeight,
      elapsed: 0,
      delay: opts.delay,
      duration: opts.duration,
      onArrive: opts.onArrive,
    });
  }

  private clearFlyingCards(): void {
    for (const fc of this.flyingCards) {
      this.scene.remove(fc.pivot);
      if (fc.faceMat) fc.faceMat.dispose();
    }
    this.flyingCards = [];
  }

  private spawnChipFlight(
    start: THREE.Vector3,
    end: THREE.Vector3,
    count: number,
    arcHeight: number,
    duration: number,
    onArrive?: () => void
  ): void {
    const safeCount = Math.max(1, Math.min(8, count));
    for (let i = 0; i < safeCount; i++) {
      const mesh = this.makeChipMesh(i);
      const jitterX = (Math.random() - 0.5) * 0.09;
      const jitterZ = (Math.random() - 0.5) * 0.09;
      const s = start.clone();
      const e = end.clone();
      s.x += jitterX * 0.5;
      s.z += jitterZ * 0.5;
      e.x += jitterX;
      e.z += jitterZ;
      e.y += i * 0.018;
      mesh.position.copy(s);
      mesh.visible = false;
      this.scene.add(mesh);
      this.flyingChips.push({
        mesh,
        start: s,
        end: e,
        arcHeight,
        elapsed: 0,
        delay: i * 0.055,
        duration,
        spinSpeed: 8 + Math.random() * 5,
        onArrive: i === safeCount - 1 ? onArrive : undefined,
      });
    }
  }

  private updateSeatBetStack(node: SeatNode, amount: number, isAllIn: boolean): void {
    while (node.betChipGroup.children.length > 0) {
      node.betChipGroup.children.pop();
    }
    if (amount <= 0) {
      node.betBadgeSprite.visible = false;
      node.lastBetBadgeKey = '';
      return;
    }

    const bb = Math.max(1, this.currentView?.config.bigBlind ?? 20);
    const chipCount = Math.min(12, Math.max(1, Math.ceil(amount / bb)));
    for (let i = 0; i < chipCount; i++) {
      const stack = Math.floor(i / 6);
      const layer = i % 6;
      const chip = this.makeChipMesh(i + stack);
      chip.position.set(stack === 0 ? 0 : 0.24, layer * 0.034, stack === 0 ? 0 : -0.06);
      node.betChipGroup.add(chip);
    }

    const label = isAllIn ? `全下 ${amount}` : `下注 ${amount}`;
    const key = `${label}|${isAllIn}`;
    if (node.lastBetBadgeKey !== key) {
      node.lastBetBadgeKey = key;
      const old = node.betBadgeSprite.material.map;
      node.betBadgeSprite.material.map = createNameplateTexture(
        [{ text: label, color: isAllIn ? '#fee2e2' : '#fef08a', font: 'bold 34px "Microsoft YaHei", sans-serif' }],
        isAllIn ? 'rgba(153, 27, 27, 0.94)' : 'rgba(120, 53, 15, 0.92)',
        isAllIn ? '#f87171' : '#fbbf24'
      );
      node.betBadgeSprite.material.needsUpdate = true;
      old?.dispose();
    }
    node.betBadgeSprite.position.set(
      node.betAnchor.x,
      TABLE_TOP_Y + 0.24 + Math.min(6, chipCount) * 0.034,
      node.betAnchor.z
    );
    node.betBadgeSprite.visible = true;
  }

  private showActionBubble(node: SeatNode, text: string, bg: string, border: string, fg: string): void {
    const old = node.actionBubbleSprite.material.map;
    node.actionBubbleSprite.material.map = createNameplateTexture(
      [{ text, color: fg, font: 'bold 36px "Microsoft YaHei", sans-serif' }],
      bg,
      border
    );
    node.actionBubbleSprite.material.needsUpdate = true;
    old?.dispose();
    node.actionBubbleSprite.position.set(
      (node.position.x + node.betAnchor.x) * 0.5,
      TABLE_TOP_Y + 0.72,
      (node.position.z + node.betAnchor.z) * 0.5
    );
    node.actionBubbleSprite.material.opacity = 1;
    node.actionBubbleSprite.visible = true;
    node.bubbleRemaining = 2.0;
  }

  private getBubbleStyle(label: string): { bg: string; border: string; fg: string } {
    if (label.includes('全下')) {
      return { bg: 'rgba(153, 27, 27, 0.95)', border: '#fbbf24', fg: '#fef08a' };
    }
    if (label.includes('加注')) {
      return { bg: 'rgba(154, 52, 18, 0.95)', border: '#fb923c', fg: '#ffedd5' };
    }
    if (label.includes('跟注') || label.includes('盲')) {
      return { bg: 'rgba(6, 95, 70, 0.94)', border: '#34d399', fg: '#d1fae5' };
    }
    if (label.includes('过牌')) {
      return { bg: 'rgba(12, 74, 110, 0.94)', border: '#38bdf8', fg: '#e0f2fe' };
    }
    if (label.includes('弃牌')) {
      return { bg: 'rgba(51, 65, 85, 0.92)', border: '#94a3b8', fg: '#fca5a5' };
    }
    return { bg: 'rgba(30, 41, 59, 0.92)', border: '#fbbf24', fg: '#fef3c7' };
  }

  private updatePotChips(pot: number): void {
    if (pot === this.lastPotRendered) return;
    this.lastPotRendered = pot;

    while (this.potChipGroup.children.length > 0) {
      this.potChipGroup.children.pop();
    }

    if (pot <= 0) {
      this.potBadgeSprite.visible = false;
      return;
    }
    const chipCount = Math.min(28, Math.max(2, Math.ceil(pot / 60)));
    for (let i = 0; i < chipCount; i++) {
      const stackIdx = i % 4;
      const layer = Math.floor(i / 4);
      const chip = this.makeChipMesh(stackIdx + layer);
      chip.position.set((stackIdx - 1.5) * 0.25, TABLE_TOP_Y + 0.018 + layer * 0.034, 0.62);
      this.potChipGroup.add(chip);
    }

    const old = this.potBadgeSprite.material.map;
    this.potBadgeSprite.material.map = createNameplateTexture(
      [{ text: `底池 ${pot}`, color: '#fef08a', font: 'bold 34px "Microsoft YaHei", sans-serif' }],
      'rgba(15, 23, 42, 0.9)',
      '#f59e0b'
    );
    this.potBadgeSprite.material.needsUpdate = true;
    old?.dispose();
    this.potBadgeSprite.position.set(0, TABLE_TOP_Y + 0.28 + Math.min(7, Math.ceil(chipCount / 4)) * 0.034, 0.62);
    this.potBadgeSprite.visible = true;
  }

  private rebuildFpLimb(pose: HoldPose, bodyColor = '#f8fafc'): void {
    while (this.fpLimbGroup.children.length > 0) {
      const c = this.fpLimbGroup.children.pop()!;
      if (c instanceof THREE.Mesh) {
        c.geometry.dispose();
        if (c.material instanceof THREE.Material) c.material.dispose();
      }
    }

    const skinMat = new THREE.MeshBasicMaterial({ color: bodyColor, depthTest: false });
    const shoeMat = new THREE.MeshBasicMaterial({ color: 0x2563eb, depthTest: false });

    if (pose === 'right_hand' || pose === 'left_hand') {
      const sign = pose === 'right_hand' ? 1 : -1;
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.028, 0.34, 10), skinMat);
      arm.position.set(sign * 0.24, -0.25, -0.44);
      arm.rotation.set(0.3, 0, sign * 0.55);
      arm.renderOrder = 19;
      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 10), skinMat);
      palm.position.set(sign * 0.17, -0.155, -0.46);
      palm.renderOrder = 19;
      this.fpLimbGroup.add(arm, palm);

      this.fpCard1.position.set(sign * 0.12 - 0.04, -0.115, -0.47);
      this.fpCard1.rotation.set(-0.08, -sign * 0.12, 0.1);
      this.fpCard2.position.set(sign * 0.12 + 0.045, -0.115, -0.455);
      this.fpCard2.rotation.set(-0.08, -sign * 0.12, -0.1);
    } else if (pose === 'right_foot' || pose === 'left_foot') {
      const sign = pose === 'right_foot' ? 1 : -1;
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 0.42, 10), skinMat);
      shin.position.set(sign * 0.16, -0.29, -0.5);
      shin.rotation.set(-0.45, 0, sign * 0.22);
      shin.renderOrder = 19;
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.055, 0.14), shoeMat);
      shoe.position.set(sign * 0.12, -0.16, -0.52);
      shoe.rotation.set(0.4, 0, sign * 0.1);
      shoe.renderOrder = 19;
      this.fpLimbGroup.add(shin, shoe);

      this.fpCard1.position.set(sign * 0.06 - 0.042, -0.09, -0.51);
      this.fpCard1.rotation.set(-0.12, 0, 0.12);
      this.fpCard2.position.set(sign * 0.06 + 0.042, -0.09, -0.495);
      this.fpCard2.rotation.set(-0.12, 0, -0.12);
    } else {
      // mouth pose: teeth clamping cards directly in front of lower view!
      const toothMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false });
      for (let i = -2; i <= 2; i++) {
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.028, 0.018), toothMat);
        t.position.set(i * 0.028, -0.145, -0.35);
        t.renderOrder = 22;
        this.fpLimbGroup.add(t);
      }
      this.fpCard1.position.set(-0.045, -0.095, -0.38);
      this.fpCard1.rotation.set(0.28, 0.04, 0.11);
      this.fpCard2.position.set(0.045, -0.095, -0.37);
      this.fpCard2.rotation.set(0.28, -0.04, -0.11);
    }
  }

  public syncState(view: ClientRoomView): void {
    const prevHand = this.lastSyncedHand;
    const prevStreet = this.lastSyncedStreet;
    const handChanged = view.handNumber !== prevHand;
    const streetAdvanced =
      this.hasInitialSync &&
      !handChanged &&
      prevStreet !== '' &&
      prevStreet !== view.street &&
      prevStreet !== 'WAITING' &&
      prevStreet !== 'SHOWDOWN' &&
      prevStreet !== 'GAME_OVER';
    const enteringShowdown =
      this.hasInitialSync &&
      view.street === 'SHOWDOWN' &&
      prevStreet !== 'SHOWDOWN' &&
      Boolean(view.lastShowdown?.winners?.length);

    if (streetAdvanced) {
      for (const node of this.seatNodes) {
        if (node.lastStreetBet > 0) {
          this.spawnChipFlight(node.betAnchor, POT_CENTER, 3, 0.08, 0.46);
        }
      }
    }

    this.currentView = view;
    const selfSeat = view.seats.find((s) => s?.isSelf) ?? null;
    const prevSelfSeat = this.selfSeatIndex;
    this.selfSeatIndex = selfSeat ? selfSeat.seatIndex : null;
    if (prevSelfSeat !== this.selfSeatIndex) {
      this.targetYaw = 0;
      this.smoothYaw = 0;
    }

    // Dealer dealing animations: hole cards on new hand + community cards flipping into center
    if (handChanged || view.street === 'WAITING') {
      this.clearFlyingCards();
      this.pendingCommunityReveal.clear();
      this.lastCommunityCount = 0;
    }

    const dealtNewHoleCards =
      this.hasInitialSync &&
      handChanged &&
      view.street !== 'WAITING' &&
      view.street !== 'GAME_OVER';
    if (dealtNewHoleCards) {
      const dealtSeats = this.seatNodes.filter((n) => {
        const s = view.seats[n.index];
        return Boolean(s && !s.dead && s.holeCardCount > 0);
      });
      if (dealtSeats.length > 0) {
        this.dealerStickman.triggerDealMotion(Math.min(8, dealtSeats.length * 2));
        let dealIdx = 0;
        for (let round = 0; round < 2; round++) {
          for (const n of dealtSeats) {
            const seat = view.seats[n.index]!;
            const dest = n.seatRimAnchor.clone();
            dest.y = TABLE_TOP_Y + 0.04;
            this.spawnDealtCard(DEALER_HAND_POS, dest, {
              endRotX: -Math.PI / 2,
              endRotY: seat.isSelf ? 0 : n.facingAngle,
              flipToFace: false,
              arcHeight: 0.16,
              delay: dealIdx * 0.065,
              duration: 0.32,
              scale: 0.65,
            });
            dealIdx++;
          }
        }
      }
    }

    const newCommunityCount =
      this.hasInitialSync && view.communityCards.length > this.lastCommunityCount
        ? view.communityCards.length - this.lastCommunityCount
        : 0;
    if (newCommunityCount > 0) {
      this.dealerStickman.triggerDealMotion(newCommunityCount);
      const baseDelay = dealtNewHoleCards ? 0.35 : 0;
      for (let i = this.lastCommunityCount; i < view.communityCards.length; i++) {
        const card = view.communityCards[i];
        const mesh = this.communityMeshes[i];
        if (!card || !mesh) continue;
        const offset = i - this.lastCommunityCount;
        this.pendingCommunityReveal.add(i);
        mesh.visible = false;
        this.spawnDealtCard(DEALER_HAND_POS, mesh.position.clone().setY(TABLE_TOP_Y + 0.03), {
          faceTex: getCardFaceTexture(card),
          endRotX: -Math.PI / 2,
          endRotY: 0,
          flipToFace: true,
          arcHeight: 0.18,
          delay: baseDelay + offset * 0.14,
          duration: 0.36,
          scale: 1.25,
          onArrive: () => {
            this.pendingCommunityReveal.delete(i);
            const curCard = this.currentView?.communityCards[i];
            if (curCard && mesh) {
              const mat = mesh.material as THREE.MeshStandardMaterial;
              mat.map = getCardFaceTexture(curCard);
              mat.needsUpdate = true;
              mesh.visible = true;
            }
          },
        });
      }
    }
    this.lastCommunityCount = view.communityCards.length;

    // Update community cards (hide ones still flying in from the dealer)
    for (let i = 0; i < 5; i++) {
      const card = view.communityCards[i];
      const mesh = this.communityMeshes[i];
      if (card) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        mat.map = getCardFaceTexture(card);
        mat.needsUpdate = true;
        mesh.visible = !this.pendingCommunityReveal.has(i);
      } else {
        mesh.visible = false;
      }
    }

    this.updatePotChips(view.pot);

    if (enteringShowdown && view.lastShowdown) {
      for (const w of view.lastShowdown.winners) {
        const winNode = this.seatNodes[w.seatIndex];
        if (winNode) {
          this.spawnChipFlight(POT_CENTER, winNode.seatRimAnchor, 5, 0.22, 0.62);
        }
      }
    }

    // 3D showdown flip-reveal cards & winner/hand label
    if (view.street === 'SHOWDOWN' && view.lastShowdown) {
      const revealed = view.lastShowdown.revealedHands;
      const winnerMap = new Map(view.lastShowdown.winners.map((w) => [w.seatIndex, w]));
      let revealOrder = 0;
      for (const node of this.seatNodes) {
        const hand = revealed[node.index];
        const seat = view.seats[node.index];
        if (!hand || !seat || hand.holeCards.length === 0) {
          node.showdownCardGroup.visible = false;
          node.showdownLabelSprite.visible = false;
          node.showdownFlipActive = false;
          continue;
        }
        const shouldStartFlip = enteringShowdown || !node.showdownCardGroup.visible;
        for (let c = 0; c < 2; c++) {
          const card = hand.holeCards[c];
          if (card) {
            node.showdownFaceMats[c].map = getCardFaceTexture(card);
            node.showdownFaceMats[c].needsUpdate = true;
            node.showdownCardPivots[c].visible = true;
          } else {
            node.showdownCardPivots[c].visible = false;
          }
        }
        node.showdownCardGroup.visible = true;
        if (shouldStartFlip) {
          const baseFlipDelay = newCommunityCount > 0 ? newCommunityCount * 0.14 + 0.42 : 0.1;
          node.showdownFlipActive = true;
          node.showdownFlipDelay = baseFlipDelay + revealOrder * 0.16;
          node.showdownFlipElapsed = 0;
          node.showdownCardPivots[0].rotation.y = Math.PI;
          node.showdownCardPivots[1].rotation.y = Math.PI;
          node.showdownCardPivots[0].position.y = 0.28;
          node.showdownCardPivots[1].position.y = 0.28;
        }
        const w = winnerMap.get(node.index);
        const labelText = w ? `赢 +${w.amount} · ${hand.handLabel}` : `#${node.index + 1} · ${hand.handLabel}`;
        const old = node.showdownLabelSprite.material.map;
        node.showdownLabelSprite.material.map = createNameplateTexture(
          [{ text: labelText, color: w ? '#fef08a' : '#e0f2fe', font: 'bold 34px "Microsoft YaHei", sans-serif' }],
          w ? 'rgba(153, 27, 27, 0.94)' : 'rgba(15, 23, 42, 0.92)',
          w ? '#fbbf24' : '#38bdf8'
        );
        node.showdownLabelSprite.material.needsUpdate = true;
        old?.dispose();
        node.showdownLabelSprite.visible = true;
        revealOrder++;
      }
    } else {
      for (const node of this.seatNodes) {
        node.showdownCardGroup.visible = false;
        node.showdownLabelSprite.visible = false;
        node.showdownFlipActive = false;
      }
    }

    // Update dealer button disc
    if (view.dealerSeatIndex >= 0 && view.dealerSeatIndex < this.seatNodes.length) {
      this.dealerButtonMesh.visible = true;
      this.dealerButtonMesh.position.copy(this.seatNodes[view.dealerSeatIndex].dealerDiscAnchor);
    } else {
      this.dealerButtonMesh.visible = false;
    }

    // Update each seat
    for (let i = 0; i < this.seatNodes.length; i++) {
      const node = this.seatNodes[i];
      const seat = view.seats[i];
      this.updateSeatNode(node, seat, view.street === 'WAITING');
    }

    this.lastSyncedHand = view.handNumber;
    this.lastSyncedStreet = view.street;
    this.hasInitialSync = true;

    // Update first-person hole cards & limb (hidden when blind, dead, or already flipped onto table at showdown)
    const selfRevealedAtShowdown = Boolean(
      selfSeat &&
        view.street === 'SHOWDOWN' &&
        view.lastShowdown?.revealedHands[selfSeat.seatIndex]
    );
    if (
      selfSeat &&
      selfSeat.holeCards &&
      selfSeat.holeCards.length > 0 &&
      !selfSeat.folded &&
      !selfSeat.dead &&
      !selfRevealedAtShowdown &&
      selfSeat.visionState !== 'blind'
    ) {
      this.fpRig.visible = true;
      this.applyFpRigTransform(selfSeat.visionState);
      const selfBodyColor = selfSeat.bodyColor || '#f8fafc';
      if (
        this.fpLastPose !== selfSeat.holdPose ||
        this.fpLastColor !== selfBodyColor ||
        this.fpLimbGroup.children.length === 0
      ) {
        this.fpLastPose = selfSeat.holdPose;
        this.fpLastColor = selfBodyColor;
        this.rebuildFpLimb(selfSeat.holdPose, selfBodyColor);
      }
      const m1 = this.fpCard1.material as THREE.MeshBasicMaterial;
      const m2 = this.fpCard2.material as THREE.MeshBasicMaterial;
      m1.map = getCardFaceTexture(selfSeat.holeCards[0]);
      m1.needsUpdate = true;
      if (selfSeat.holeCards[1]) {
        this.fpCard2.visible = true;
        m2.map = getCardFaceTexture(selfSeat.holeCards[1]);
        m2.needsUpdate = true;
      } else {
        this.fpCard2.visible = false;
      }
    } else {
      this.fpRig.visible = false;
    }
  }

  private updateSeatNode(node: SeatNode, seat: ClientSeatView | null, isWaiting: boolean): void {
    const isHover = this.hoveredSeat === node.index;
    const isSelf = seat?.isSelf ?? false;

    if (!seat) {
      const lockedSeated = this.selfSeatIndex !== null;
      const showHover = !lockedSeated && isHover;
      node.cushionMesh.visible = true;
      node.stickman.root.visible = false;
      node.nameSprite.visible = true;
      node.lastStreetBet = 0;
      node.lastActionKey = '';
      node.drinkGroup.visible = false;
      this.updateSeatBetStack(node, 0, false);
      (node.ringMesh.material as THREE.MeshBasicMaterial).color.setHex(
        lockedSeated ? 0x475569 : showHover ? 0xfbbf24 : 0x38bdf8
      );
      (node.ringMesh.material as THREE.MeshBasicMaterial).opacity = lockedSeated
        ? 0.16
        : showHover
        ? 0.85
        : 0.32;

      const key = `empty-${lockedSeated}-${showHover}`;
      if (node.lastPlateKey !== key) {
        node.lastPlateKey = key;
        const old = node.nameSprite.material.map;
        node.nameSprite.material.map = createNameplateTexture(
          [
            {
              text: `#${node.index + 1} 空位`,
              color: showHover ? '#fde68a' : lockedSeated ? '#94a3b8' : '#e2e8f0',
              font: 'bold 42px "Microsoft YaHei", sans-serif',
            },
            {
              text: lockedSeated ? '等待玩家' : '等待玩家',
              color: showHover ? '#fef08a' : lockedSeated ? '#64748b' : '#7dd3fc',
              font: 'bold 30px "Microsoft YaHei", sans-serif',
            },
          ],
          showHover ? 'rgba(30, 58, 138, 0.92)' : 'rgba(15, 23, 42, 0.78)',
          showHover ? '#fbbf24' : lockedSeated ? '#475569' : '#38bdf8'
        );
        node.nameSprite.material.needsUpdate = true;
        old?.dispose();
      }
      return;
    }

    // Occupied seat
    node.cushionMesh.visible = false;
    // Hide own 3rd-person stickman mesh, boss-away seats, and seats currently mid-return animation
    const hideStickman = isSelf || Boolean(seat.bossAway) || this.returningSeatHideSet.has(seat.seatIndex);
    node.stickman.root.visible = !hideStickman;
    node.nameSprite.visible = !isSelf;

    // Trigger 3D betting chip toss, push pose, and callout bubble when state advances
    const handNum = this.currentView?.handNumber ?? 0;
    const isSameHand = this.hasInitialSync && handNum === this.lastSyncedHand;
    const actionKey = `${handNum}|${seat.lastActionLabel}|${seat.streetBet}|${seat.folded}|${seat.allIn}`;
    if (this.hasInitialSync && seat.streetBet > (isSameHand ? node.lastStreetBet : 0) && this.currentView?.street !== 'WAITING') {
      const delta = seat.streetBet - (isSameHand ? node.lastStreetBet : 0);
      const bb = Math.max(1, this.currentView?.config.bigBlind ?? 20);
      const count = seat.allIn ? 6 : Math.min(6, Math.max(2, Math.ceil(delta / bb)));
      if (!isSelf) node.stickman.triggerBetPush(0.42);
      this.spawnChipFlight(node.seatRimAnchor, node.betAnchor, count, 0.28, 0.38, () => {
        node.betBounceRemaining = 0.24;
      });
      if (!isSelf) {
        const bubbleText = seat.lastActionLabel
          ? seat.lastActionLabel
          : seat.allIn
          ? `全下 ${seat.streetBet}`
          : `下注 ${seat.streetBet}`;
        const style = this.getBubbleStyle(bubbleText);
        this.showActionBubble(node, bubbleText, style.bg, style.border, style.fg);
      }
    } else if (
      this.hasInitialSync &&
      isSameHand &&
      !isSelf &&
      seat.lastActionLabel &&
      actionKey !== node.lastActionKey &&
      this.currentView?.street !== 'WAITING' &&
      this.currentView?.street !== 'GAME_OVER'
    ) {
      const style = this.getBubbleStyle(seat.lastActionLabel);
      this.showActionBubble(node, seat.lastActionLabel, style.bg, style.border, style.fg);
    }
    node.lastStreetBet = seat.streetBet;
    node.lastActionKey = actionKey;
    this.updateSeatBetStack(node, this.currentView?.street === 'WAITING' ? 0 : seat.streetBet, seat.allIn);

    // Show arrived drink glass beside the player's seat
    const hasArrivedDrink = Boolean(seat.tableDrink && Date.now() >= seat.tableDrink.readyAt);
    node.drinkGroup.visible = hasArrivedDrink && !seat.dead;
    if (hasArrivedDrink && seat.tableDrink) {
      node.drinkLiquidMat.color.set(seat.tableDrink.colorHex);
      node.drinkLiquidMat.emissive.set(seat.tableDrink.colorHex);
      node.drinkStem.visible = seat.tableDrink.category === 'cocktail';
    }

    const revealedOnTable = Boolean(
      this.currentView?.street === 'SHOWDOWN' &&
        this.currentView.lastShowdown?.revealedHands[seat.seatIndex]
    );
    node.stickman.applyAppearance(seat.bodyColor, seat.hatColor);
    node.stickman.applyState(
      seat.bodyParts,
      seat.holdPose,
      revealedOnTable ? 0 : seat.holeCardCount,
      seat.holeCards,
      seat.folded,
      seat.isTurn,
      seat.dead,
      seat.beheaded
    );

    const ringMat = node.ringMesh.material as THREE.MeshBasicMaterial;
    if (seat.dead) {
      ringMat.color.setHex(0x991b1b);
      ringMat.opacity = 0.35;
    } else if (seat.isTurn) {
      ringMat.color.setHex(0xfbbf24);
      ringMat.opacity = 0.95;
    } else if (seat.folded) {
      ringMat.color.setHex(0x64748b);
      ringMat.opacity = 0.18;
    } else if (seat.isSelf) {
      ringMat.color.setHex(0x34d399);
      ringMat.opacity = 0.55;
    } else {
      ringMat.color.setHex(0x22c55e);
      ringMat.opacity = 0.25;
    }

    const statusTag = seat.beheaded
      ? '已砍头'
      : seat.dead
      ? '已阵亡'
      : seat.bossAway
      ? '老板来了(暂离)'
      : seat.parked
      ? seat.isTurn
        ? '串桌·已催促回来'
        : '留座串桌中'
      : !seat.isBot && !seat.connected
      ? '已离线'
      : isWaiting
      ? seat.ready
        ? '已准备'
        : '未准备'
      : seat.isTurn
      ? '思考中...'
      : seat.folded
      ? '已弃牌'
      : seat.allIn
      ? '全下!'
      : seat.lastActionLabel || (seat.isDealer ? '庄家' : '');

    const missingKeys = getMissingPartKeys(seat.bodyParts);
    const partsLine = seat.beheaded
      ? '已砍头'
      : missingKeys.length > 0
      ? `缺：${missingKeys.map((k) => BODY_PART_LABELS[k]).join(' ')}`
      : '部位完好 (7/7)';

    const isHost = seat.playerId === this.currentView?.hostPlayerId;
    const key = `${seat.name}|${seat.chips}|${statusTag}|${partsLine}|${seat.isTurn}|${seat.isDealer}|${isHost}|${seat.folded}|${seat.dead}|${seat.beheaded}`;
    if (node.lastPlateKey !== key) {
      node.lastPlateKey = key;
      const old = node.nameSprite.material.map;
      const borderColor = seat.dead ? '#ef4444' : seat.isTurn ? '#fbbf24' : seat.folded ? '#64748b' : '#22c55e';
      const titleColor = seat.dead ? '#fca5a5' : seat.folded ? '#94a3b8' : '#f8fafc';
      node.nameSprite.material.map = createNameplateTexture(
        [
          {
            text: `#${node.index + 1} ${seat.name}${isHost ? ' [房主]' : ''}${seat.isDealer ? ' [庄]' : ''}`,
            color: titleColor,
            font: 'bold 36px "Microsoft YaHei", sans-serif',
          },
          {
            text: `筹码 ${seat.chips}${statusTag ? ` · ${statusTag}` : ''}`,
            color: seat.isTurn ? '#fde047' : '#86efac',
            font: 'bold 26px "Microsoft YaHei", sans-serif',
          },
          {
            text: partsLine,
            color: seat.beheaded || missingKeys.length > 0 ? '#fca5a5' : '#94a3b8',
            font: 'bold 24px "Microsoft YaHei", sans-serif',
          },
        ],
        'rgba(15, 23, 42, 0.88)',
        borderColor
      );
      node.nameSprite.material.needsUpdate = true;
      old?.dispose();
    }
  }

  private lastServerIdleTwitchAt = 0;

  public triggerTwitch(seatIndex: number, durationMs = 420, amplitude = 0.016, frequency = 9.5): void {
    const node = this.seatNodes[seatIndex];
    if (!node) return;
    node.stickman.triggerMicroTwitch(durationMs, amplitude, frequency, 'cheat');
  }

  public triggerIdleTwitch(
    seatIndex: number,
    durationMs = 800,
    amplitude = 0.028,
    frequency = 6.2
  ): void {
    this.lastServerIdleTwitchAt = Date.now();
    const node = this.seatNodes[seatIndex];
    if (!node || !node.stickman.root.visible) return;
    node.stickman.triggerMicroTwitch(durationMs, amplitude, frequency, 'idle');
    node.idleTwitchCooldown = 3.2 + Math.random() * 2.8;
  }

  public triggerPopOff(seatIndex: number, partKey: BodyPartKey | 'head'): void {
    const node = this.seatNodes[seatIndex];
    if (!node) return;
    node.stickman.playPopOffAnimation(partKey);
  }

  public triggerDealerNod(): void {
    this.dealerStickman.triggerNod();
  }

  private spawnPropParticles(itemId: PropItemId, center: THREE.Vector3): void {
    const count = itemId === 'flower' ? 14 : itemId === 'coffee' ? 10 : itemId === 'slipper' ? 10 : 16;
    for (let i = 0; i < count; i++) {
      let geo: THREE.BufferGeometry;
      let color = 0xf43f5e;
      let gravity = 3.2;
      let speed = 1.6;
      let upBias = 1.2;
      let maxLife = 1.1;

      if (itemId === 'flower') {
        geo = new THREE.PlaneGeometry(0.085, 0.065);
        color = i % 3 === 0 ? 0xfda4af : 0xe11d48;
        gravity = 0.85;
        speed = 1.35;
        upBias = 1.1;
        maxLife = 1.5;
      } else if (itemId === 'coffee') {
        geo = new THREE.SphereGeometry(0.048, 8, 6);
        color = 0xf8fafc;
        gravity = -0.7;
        speed = 0.45;
        upBias = 0.65;
        maxLife = 1.2;
      } else if (itemId === 'coffee_splash') {
        geo = new THREE.SphereGeometry(0.042, 7, 6);
        color = i % 2 === 0 ? 0x3b1f0e : 0x6b3b1e;
        gravity = 4.6;
        speed = 1.9;
        upBias = 0.8;
        maxLife = 0.95;
      } else if (itemId === 'egg') {
        geo = new THREE.SphereGeometry(0.046, 7, 6);
        color = i % 2 === 0 ? 0xf59e0b : 0xfefce8;
        gravity = 4.2;
        speed = 1.75;
        upBias = 0.9;
        maxLife = 1.0;
      } else {
        geo = new THREE.OctahedronGeometry(0.055, 0);
        color = i % 2 === 0 ? 0xfacc15 : 0xfef08a;
        gravity = 1.2;
        speed = 1.85;
        upBias = 1.4;
        maxLife = 0.85;
      }

      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: itemId === 'coffee' ? 0.55 : 0.95,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(center);
      this.scene.add(mesh);
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const spd = speed * (0.55 + Math.random() * 0.7);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, upBias * (0.6 + Math.random() * 0.7), Math.sin(angle) * spd),
        gravity,
        elapsed: 0,
        maxLife,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8
        ),
      });
    }
  }

  public triggerPropThrow(event: PropThrowEvent): void {
    const toNode = this.seatNodes[event.toSeat];
    if (!toNode) return;
    const fromNode = this.seatNodes[event.fromSeat];

    const start =
      event.fromSeat === this.selfSeatIndex
        ? this.camera.position.clone().add(new THREE.Vector3(0, -0.25, 0))
        : fromNode
        ? fromNode.position.clone().add(new THREE.Vector3(0, 1.32, 0))
        : new THREE.Vector3(0, 2.2, 5.2);

    const endY = event.itemId === 'slipper' ? 1.54 : event.itemId === 'egg' ? 1.34 : 1.18;
    const end = toNode.position.clone().add(new THREE.Vector3(0, endY, 0));

    const mesh = makePropMesh(event.itemId);
    mesh.position.copy(start);
    this.scene.add(mesh);

    this.flyingProps.push({
      mesh,
      start,
      end,
      arcHeight: event.itemId === 'coffee' ? 0.55 : 0.95,
      elapsed: 0,
      duration: event.itemId === 'coffee' ? 0.78 : 0.66,
      spin:
        event.itemId === 'slipper'
          ? new THREE.Vector3(10, 4, 8)
          : event.itemId === 'flower'
          ? new THREE.Vector3(1.2, 3.8, 1.0)
          : event.itemId === 'coffee'
          ? new THREE.Vector3(0, 1.5, 0)
          : new THREE.Vector3(4.5, 5.0, 3.0),
      itemId: event.itemId,
      toSeat: event.toSeat,
      event,
    });
  }

  public triggerWaiterDelivery(event: WaiterDeliveryEvent): void {
    const node = this.seatNodes[event.targetSeat];
    if (!node) return;
    const dirX = node.position.x;
    const dirZ = node.position.z;
    const len = Math.max(0.01, Math.hypot(dirX, dirZ));
    const standPos = new THREE.Vector3(
      node.position.x + (dirX / len) * 1.1,
      0,
      node.position.z + (dirZ / len) * 1.1
    );
    const startPos = new THREE.Vector3(standPos.x > 0 ? 7.8 : -7.8, 0, -5.8);
    this.waiterModel.trayDrinkMat.color.set(event.colorHex);
    this.waiterModel.trayDrinkMat.emissive.set(event.colorHex);
    this.waiterModel.group.position.copy(startPos);
    this.waiterModel.group.visible = true;
    this.waiterAnim = {
      targetSeat: event.targetSeat,
      startPos,
      seatStandPos: standPos,
      endPos: startPos.clone(),
      elapsed: 0,
      duration: Math.max(1.8, (event.readyAt - event.orderedAt) / 1000 + 1.1),
      delivered: false,
      colorHex: event.colorHex,
    };
  }

  private disposeKidnapAnim(): void {
    if (!this.kidnapAnim) return;
    this.scene.remove(this.kidnapAnim.group);
    this.kidnapAnim.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
    this.kidnapAnim = null;
    this.tableGroup.position.set(0, 0, 0);
    this.tableGroup.rotation.set(0, 0, 0);
  }

  public triggerSackKidnap(event: SackKidnapEvent): void {
    this.disposeKidnapAnim();
    const targetNode = this.seatNodes[event.seatIndex];
    const targetPos = targetNode ? targetNode.position.clone() : new THREE.Vector3(0, 0, 2.8);
    const group = new THREE.Group();

    const goons: SackKidnapAnim['goons'] = [];
    for (let i = 0; i < 4; i++) {
      const ang = (Math.PI * 2 * i) / 4 + 0.35;
      const actor = makeMiniActor(0x1e293b, false);
      const startPos = new THREE.Vector3(
        targetPos.x + Math.cos(ang) * 7.2,
        0,
        targetPos.z + Math.sin(ang) * 6.2
      );
      const standPos = new THREE.Vector3(
        targetPos.x + Math.cos(ang) * 0.95,
        0,
        targetPos.z + Math.sin(ang) * 0.95
      );
      const exitPos = new THREE.Vector3(12.5, 0, standPos.z);
      if (i === 0) {
        const club = new THREE.Mesh(
          new THREE.CylinderGeometry(0.05, 0.032, 0.62, 8),
          new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.75 })
        );
        club.position.set(0, -0.35, 0.34);
        club.rotation.x = 0.75;
        actor.rightArmPivot.add(club);
      }
      actor.group.position.copy(startPos);
      group.add(actor.group);
      goons.push({
        mesh: actor.group,
        startPos,
        targetPos: standPos,
        exitPos,
        isClubber: i === 0,
      });
    }

    const sack = makeBurlapSackMesh();
    sack.position.set(targetPos.x, 3.2, targetPos.z);
    sack.visible = false;
    group.add(sack);

    const { car, wheels } = makeCartoonGetawayCar();
    car.position.set(-12, 0, 1.35);
    car.visible = false;
    group.add(car);

    const workers: SackKidnapAnim['workers'] = [];
    for (let i = 0; i < 5; i++) {
      const ang = (Math.PI * 2 * i) / 5;
      const actor = makeMiniActor(0xf97316, true);
      const startPos = new THREE.Vector3(Math.cos(ang) * 10.5, 0, Math.sin(ang) * 8.2);
      actor.group.position.copy(startPos);
      actor.group.visible = false;
      group.add(actor.group);
      workers.push({
        mesh: actor.group,
        hammerPivot: actor.rightArmPivot,
        startPos,
        workAngle: ang,
        workRadius: i % 2 === 0 ? 3.8 : 4.2,
      });
    }

    this.scene.add(group);
    if (targetNode) {
      this.showActionBubble(targetNode, `💥 大汉冲入套麻袋打晕 #${event.seatIndex + 1}！`, 'rgba(153, 27, 27, 0.94)', '#facc15', '#fef08a');
    }
    this.kidnapAnim = {
      event,
      group,
      goons,
      sack,
      car,
      carWheels: wheels,
      workers,
      targetSeatPos: targetPos,
      elapsed: 0,
      phase: 'rush',
      bonked1: false,
      bonked2: false,
      impacted: false,
      tableShovePos: new THREE.Vector3(1.45, 0.14, -0.78),
      tableShoveRot: new THREE.Euler(-0.08, 0.24, -0.14),
      repairDustCooldown: 0,
    };
  }

  private disposeTempGroup(group: THREE.Group): void {
    this.scene.remove(group);
    group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }

  public triggerBossAway(event: BossAwayEvent): void {
    const node = this.seatNodes[event.seatIndex];
    if (!node) return;
    const targetPos = node.position.clone();
    const len = Math.max(0.01, Math.hypot(targetPos.x, targetPos.z));
    const outX = targetPos.x / len;
    const outZ = targetPos.z / len;
    const startPos = new THREE.Vector3(targetPos.x + outX * 5.8, 0, targetPos.z + outZ * 5.8);
    const standPos = new THREE.Vector3(targetPos.x + outX * 0.9, 0, targetPos.z + outZ * 0.9);
    const exitPos = startPos.clone();

    const group = new THREE.Group();
    const gent = makeGentlemanActor();
    gent.group.position.copy(startPos);
    group.add(gent.group);

    const vic = makeCustomReturnStickman(event.bodyColor, event.hatColor, true, true);
    vic.group.position.copy(targetPos);
    vic.group.rotation.y = node.facingAngle;
    group.add(vic.group);

    const ropeRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.18, 0.025, 6, 14),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.78 })
    );
    ropeRing.position.set(0, 0.76, 0.14);
    ropeRing.rotation.x = Math.PI / 2;
    ropeRing.visible = false;
    vic.group.add(ropeRing);

    this.scene.add(group);
    this.showActionBubble(
      node,
      '🎩 绅士一拳放倒捆手拖走！',
      'rgba(30, 41, 59, 0.95)',
      '#fbbf24',
      '#fef08a'
    );
    this.bossAwayAnims.push({
      seatIndex: event.seatIndex,
      group,
      gentleman: gent.group,
      gentRightArm: gent.rightArmPivot,
      victim: vic.group,
      ropeRing,
      startPos,
      targetPos: standPos,
      exitPos,
      elapsed: 0,
      punched: false,
      dustCooldown: 0,
    });
  }

  public triggerBossReturn(event: BossReturnEvent): void {
    const node = this.seatNodes[event.seatIndex];
    if (!node) return;
    this.returningSeatHideSet.add(event.seatIndex);
    node.stickman.root.visible = false;

    const endPos = node.position.clone();
    const len = Math.max(0.01, Math.hypot(endPos.x, endPos.z));
    const startPos = new THREE.Vector3(
      endPos.x + (endPos.x / len) * 6.0,
      0,
      endPos.z + (endPos.z / len) * 6.0
    );

    const hasHands = event.returnStyle === 'crawl';
    const hasFeet = event.returnStyle !== 'roll';
    const built = makeCustomReturnStickman(event.bodyColor, event.hatColor, hasHands, hasFeet);
    const group = new THREE.Group();
    built.group.position.copy(startPos);
    group.add(built.group);
    this.scene.add(group);

    const bubble =
      event.returnStyle === 'crawl'
        ? '🐾 手脚并用爬回原位！'
        : event.returnStyle === 'squat'
        ? '🦵 没手下蹲蹦回原位！'
        : '🌀 没手没脚滚回原位！';
    this.showActionBubble(node, bubble, 'rgba(6, 95, 70, 0.94)', '#34d399', '#fef08a');

    this.bossReturnAnims.push({
      seatIndex: event.seatIndex,
      style: event.returnStyle,
      group,
      actor: built.group,
      leftArm: built.leftArm,
      rightArm: built.rightArm,
      leftLeg: built.leftLeg,
      rightLeg: built.rightLeg,
      startPos,
      endPos,
      facingAngle: node.facingAngle,
      elapsed: 0,
      dustCooldown: 0,
    });
  }

  public resetCameraYaw(): void {
    this.targetYaw = 0;
  }

  public playSeatWalkIn(durationSec = 1.4): void {
    if (this.selfSeatIndex !== null) {
      const seatNode = this.seatNodes[this.selfSeatIndex];
      const baseDirX = -Math.sin(seatNode.facingAngle);
      const baseDirZ = -Math.cos(seatNode.facingAngle);
      this.walkInStartPos.set(
        seatNode.position.x - baseDirX * 3.8,
        2.15,
        seatNode.position.z - baseDirZ * 3.8
      );
    } else {
      this.walkInStartPos.set(0, 2.25, 8.0);
    }
    this.targetYaw = 0;
    this.smoothYaw = 0;
    this.walkInDuration = Math.max(0.35, durationSec);
    this.walkInProgress = 0;
  }

  public skipSeatWalkIn(): void {
    this.walkInProgress = 1;
  }

  public nudgeCameraYaw(deltaRad: number): void {
    if (this.selfSeatIndex !== null) {
      const limits = this.getYawLimits();
      this.targetYaw = Math.max(limits.min, Math.min(limits.max, this.targetYaw + deltaRad));
    } else {
      this.overviewOrbitYaw += deltaRad;
    }
  }

  private getYawLimits(): { min: number; max: number } {
    const selfSeat = this.selfSeatIndex !== null ? this.currentView?.seats[this.selfSeatIndex] : null;
    if (!selfSeat) return { min: -Math.PI, max: Math.PI };
    // Full left/right turning so losing the right eye allows turning right to inspect cards in the left half
    return { min: -1.35, max: 1.35 };
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.isDragging = false;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.pointerDownPos) {
      const dx = e.clientX - this.pointerDownPos.x;
      const dy = e.clientY - this.pointerDownPos.y;
      const dragThreshold = e.pointerType === 'touch' ? 10 : 6;
      if (Math.hypot(dx, dy) > dragThreshold) {
        this.isDragging = true;
      }
      if (this.isDragging) {
        const sens = e.pointerType === 'touch' ? 0.0085 : 0.0055;
        if (this.selfSeatIndex !== null) {
          const limits = this.getYawLimits();
          this.targetYaw = Math.max(limits.min, Math.min(limits.max, this.targetYaw + dx * sens));
        } else {
          this.overviewOrbitYaw += dx * (sens + 0.0005);
        }
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
        return;
      }
    }

    if (this.selfSeatIndex !== null) {
      if (this.hoveredSeat !== null) {
        this.hoveredSeat = null;
        this.renderer.domElement.style.cursor = 'grab';
      }
      return;
    }

    // Hover raycast for empty seats
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.seatNodes.map((n) => n.hitGroup),
      true
    );
    let nextHover: number | null = null;
    for (const hit of hits) {
      const idx = hit.object.userData?.seatIndex;
      if (typeof idx === 'number' && (!this.currentView || !this.currentView.seats[idx])) {
        nextHover = idx;
        break;
      }
    }
    if (nextHover !== this.hoveredSeat) {
      this.hoveredSeat = nextHover;
      this.renderer.domElement.style.cursor = nextHover !== null ? 'pointer' : 'grab';
      if (this.currentView) {
        for (const n of this.seatNodes) {
          this.updateSeatNode(n, this.currentView.seats[n.index], this.currentView.street === 'WAITING');
        }
      }
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    const wasClick = this.pointerDownPos !== null && !this.isDragging;
    this.pointerDownPos = null;
    this.isDragging = false;
    if (!wasClick) return;
    if (this.selfSeatIndex !== null) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(
      this.seatNodes.map((n) => n.hitGroup),
      true
    );
    for (const hit of hits) {
      const idx = hit.object.userData?.seatIndex;
      if (typeof idx === 'number') {
        if (!this.currentView?.seats[idx]) {
          this.callbacks.onSeatClick(idx);
        }
        break;
      }
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    this.heldKeys.add(e.key.toLowerCase());
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.key.toLowerCase());
  };

  private createSafeRenderer(): { renderer: THREE.WebGLRenderer; shadowsEnabled: boolean } {
    try {
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'default',
        failIfMajorPerformanceCaveat: false,
      });
      return { renderer, shadowsEnabled: true };
    } catch {
      const renderer = new THREE.WebGLRenderer({
        antialias: false,
        powerPreference: 'low-power',
        failIfMajorPerformanceCaveat: false,
        precision: 'mediump',
      });
      return { renderer, shadowsEnabled: false };
    }
  }

  private applyFpRigTransform(visionState: ClientSeatView['visionState']): void {
    const baseX = visionState === 'left_only' ? -0.06 : visionState === 'right_only' ? 0.06 : 0;
    if (this.isPortrait) {
      this.fpRig.position.set(baseX * 0.38, 0.04, -0.14);
    } else {
      this.fpRig.position.set(baseX, 0, 0);
    }
  }

  private updateCameraAndRendererSize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const aspect = w / h;
    this.isPortrait = aspect < 0.85;
    const maxDim = Math.max(w, h);
    const safeDpr = Math.max(0.75, Math.min(Math.min(window.devicePixelRatio || 1, 2), 3600 / maxDim));
    this.renderer.setPixelRatio(safeDpr);
    this.renderer.setSize(w, h);

    let fov = 58;
    if (aspect > 1.95) {
      fov = Math.max(48, Math.min(58, 58 - (aspect - 1.95) * 14));
    } else if (aspect < 0.85) {
      fov = Math.min(82, 58 + (0.85 - aspect) * 62);
    }
    this.baseFov = fov;
    this.camera.fov = fov;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();

    const selfSeat = this.selfSeatIndex !== null ? this.currentView?.seats[this.selfSeatIndex] : null;
    this.applyFpRigTransform(selfSeat?.visionState ?? 'normal');
  }

  private onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private onResize = (): void => {
    if (this.disposed) return;
    this.updateCameraAndRendererSize();
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.cursor = 'grab';
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
  }

  private animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;

    // Keyboard look left/right
    if (this.selfSeatIndex !== null) {
      const limits = this.getYawLimits();
      if (this.heldKeys.has('a') || this.heldKeys.has('arrowleft')) {
        this.targetYaw = Math.min(limits.max, this.targetYaw + dt * 1.9);
      }
      if (this.heldKeys.has('d') || this.heldKeys.has('arrowright')) {
        this.targetYaw = Math.max(limits.min, this.targetYaw - dt * 1.9);
      }
      this.smoothYaw = THREE.MathUtils.lerp(this.smoothYaw, this.targetYaw, dt * 10);
      this.callbacks.onYawChange?.(Math.round((this.smoothYaw * 180) / Math.PI));

      const seatNode = this.seatNodes[this.selfSeatIndex];
      const selfSeat = this.currentView?.seats[this.selfSeatIndex];
      const pose: HoldPose = selfSeat?.holdPose ?? 'right_hand';

      const baseDirX = -Math.sin(seatNode.facingAngle);
      const baseDirZ = -Math.cos(seatNode.facingAngle);

      const camPos = seatNode.position.clone();
      let targetPitch = -0.14;
      let camRoll = 0;

      if (pose === 'right_foot' || pose === 'left_foot') {
        // 翘凳子仰视荷官视角: slightly pulled back & tilted back with gentle sway
        const sway = Math.sin(elapsed * 1.6) * 0.028;
        camPos.x -= baseDirX * 0.34;
        camPos.z -= baseDirZ * 0.34;
        camPos.y = 1.38 + Math.sin(elapsed * 1.6) * 0.03;
        targetPitch = 0.06 + sway; // tilted upward toward dealer
        camRoll = sway * 0.6;
      } else if (pose === 'mouth') {
        // 牙齿叼牌视角（看不见荷官）: leaning forward & pitched sharply downward so dealer is out of frame!
        camPos.x += baseDirX * 0.28;
        camPos.z += baseDirZ * 0.28;
        camPos.y = 1.44;
        targetPitch = -0.58; // steep downward look at tabletop only
      } else {
        camPos.y = 1.56;
        targetPitch = -0.15;
      }

      if (this.walkInProgress < 1) {
        this.walkInProgress = Math.min(1, this.walkInProgress + dt / this.walkInDuration);
        const ease = 1 - Math.pow(1 - this.walkInProgress, 3);
        const bob = Math.sin(this.walkInProgress * Math.PI * 5) * 0.045 * (1 - ease);
        this.camera.position.lerpVectors(this.walkInStartPos, camPos, ease);
        this.camera.position.y += bob;
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = seatNode.facingAngle + Math.PI;
        this.camera.rotation.x = THREE.MathUtils.lerp(-0.08, targetPitch, ease);
        this.camera.rotation.z = 0;
      } else {
        // Gradual drunk dizziness with fixed-window curve & lerped intensity (stacks seamlessly)
        const targetIntensity = computeDrunkIntensity(selfSeat?.drunkEffect, Date.now());
        this.smoothDrunkIntensity = THREE.MathUtils.lerp(
          this.smoothDrunkIntensity,
          targetIntensity,
          Math.min(1, dt * 2.5)
        );
        if (targetIntensity === 0 && this.smoothDrunkIntensity < 0.002) {
          this.smoothDrunkIntensity = 0;
        }
        const intensity = this.smoothDrunkIntensity;
        const drunkRoll =
          intensity > 0
            ? Math.sin(elapsed * 1.45) * 0.085 * intensity + Math.sin(elapsed * 2.7) * 0.025 * intensity
            : 0;
        const drunkPitch = intensity > 0 ? Math.sin(elapsed * 1.12) * 0.048 * intensity : 0;
        const drunkYaw = intensity > 0 ? Math.cos(elapsed * 0.92) * 0.055 * intensity : 0;
        const drunkFovDelta = intensity > 0 ? Math.sin(elapsed * 1.8) * 2.2 * intensity : 0;

        const desiredFov = Math.min(85, this.baseFov + drunkFovDelta);
        if (Math.abs(this.camera.fov - desiredFov) > 0.04) {
          this.camera.fov = desiredFov;
          this.camera.updateProjectionMatrix();
        }

        this.camera.position.lerp(camPos, dt * 8);

        const totalYaw = seatNode.facingAngle + Math.PI + this.smoothYaw + drunkYaw;
        let shakeX = 0;
        let shakeZ = 0;
        if (this.shakeRemaining > 0) {
          this.shakeRemaining = Math.max(0, this.shakeRemaining - dt);
          const s = (this.shakeRemaining / 0.4) * 0.032;
          shakeX = Math.sin(elapsed * 42) * s;
          shakeZ = Math.cos(elapsed * 37) * s;
        }
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = totalYaw;
        this.camera.rotation.x = THREE.MathUtils.lerp(this.camera.rotation.x, targetPitch + drunkPitch, dt * 8) + shakeX;
        this.camera.rotation.z = THREE.MathUtils.lerp(this.camera.rotation.z, camRoll + drunkRoll, dt * 8) + shakeZ;
      }
    } else {
      // Elevated overview camera so player can inspect table and click any seat
      const radius = 8.4;
      const ox = Math.sin(this.overviewOrbitYaw) * radius;
      const oz = Math.cos(this.overviewOrbitYaw) * radius;
      this.camera.position.lerp(new THREE.Vector3(ox, 5.2, oz), dt * 5);
      this.camera.lookAt(0, 0.75, 0);
    }

    this.dealerStickman.update(dt, elapsed);
    const isHandActive =
      !!this.currentView &&
      this.currentView.street !== 'WAITING' &&
      this.currentView.street !== 'GAME_OVER';
    for (const node of this.seatNodes) {
      if (node.stickman.root.visible) {
        const seat = this.currentView?.seats[node.index] ?? null;
        const serverSyncedRecently = Date.now() - this.lastServerIdleTwitchAt <= 5000;
        if (!serverSyncedRecently && isHandActive && seat && !seat.isSelf && !seat.dead && !seat.folded && seat.holeCardCount > 0) {
          node.idleTwitchCooldown -= dt;
          if (node.idleTwitchCooldown <= 0) {
            const variant = Math.random() < 0.5 ? 'slow' : 'fast';
            const prof = getIdleTwitchProfile(seat.bodyParts, variant);
            node.stickman.triggerMicroTwitch(prof.durationMs, prof.amplitude, prof.frequency, 'idle');
            node.idleTwitchCooldown = 1.6 + Math.random() * 2.4;
          }
        } else if (!serverSyncedRecently) {
          if (node.idleTwitchCooldown > 2.2) {
            node.idleTwitchCooldown = 0.5 + Math.random() * 1.6;
          }
        }
        node.stickman.update(dt, elapsed);
      }

      // Per-seat bet chip landing bounce
      if (node.betBounceRemaining > 0) {
        node.betBounceRemaining = Math.max(0, node.betBounceRemaining - dt);
        const p = 1 - node.betBounceRemaining / 0.24;
        const bounce = 1 + Math.sin(p * Math.PI) * 0.22;
        node.betChipGroup.scale.set(bounce, 1 + Math.sin(p * Math.PI) * 0.35, bounce);
      } else {
        node.betChipGroup.scale.set(1, 1, 1);
      }

      // Floating action callout bubble rise & fade
      if (node.bubbleRemaining > 0) {
        node.bubbleRemaining = Math.max(0, node.bubbleRemaining - dt);
        const elapsedBubble = 2.0 - node.bubbleRemaining;
        const baseY = TABLE_TOP_Y + 0.72;
        node.actionBubbleSprite.position.y = baseY + Math.min(0.28, elapsedBubble * 0.22);
        const popScale = elapsedBubble < 0.16 ? 0.65 + (elapsedBubble / 0.16) * 0.45 : 1.0;
        node.actionBubbleSprite.scale.set(1.18 * popScale, 0.38 * popScale, 1);
        node.actionBubbleSprite.material.opacity =
          node.bubbleRemaining < 0.45 ? node.bubbleRemaining / 0.45 : 1;
        if (node.bubbleRemaining === 0) {
          node.actionBubbleSprite.visible = false;
        }
      }

      // 3D showdown 180-degree card flip reveal
      if (node.showdownFlipActive) {
        if (node.showdownFlipDelay > 0) {
          node.showdownFlipDelay -= dt;
        } else {
          node.showdownFlipElapsed += dt;
          const dur = 0.46;
          const t = Math.min(1, node.showdownFlipElapsed / dur);
          const ease = 1 - Math.pow(1 - t, 3);
          const lift = Math.sin(t * Math.PI) * 0.22;
          const bounce = t > 0.72 ? Math.sin(((t - 0.72) / 0.28) * Math.PI) * 0.045 : 0;
          for (let c = 0; c < 2; c++) {
            const p = node.showdownCardPivots[c];
            p.rotation.y = Math.PI * (1 - ease);
            p.position.y = 0.28 + lift + bounce;
          }
          if (t >= 1) {
            node.showdownFlipActive = false;
          }
        }
      }
    }

    // Update flying chip arcs
    for (let i = this.flyingChips.length - 1; i >= 0; i--) {
      const fc = this.flyingChips[i];
      if (fc.delay > 0) {
        fc.delay -= dt;
        continue;
      }
      fc.elapsed += dt;
      const t = Math.min(1, fc.elapsed / fc.duration);
      const ease = 1 - Math.pow(1 - t, 2.2);
      fc.mesh.visible = true;
      fc.mesh.position.lerpVectors(fc.start, fc.end, ease);
      fc.mesh.position.y += Math.sin(t * Math.PI) * fc.arcHeight;
      fc.mesh.rotation.y += fc.spinSpeed * dt;
      fc.mesh.rotation.z = Math.sin(t * Math.PI * 2) * 0.22 * (1 - t);
      if (t >= 1) {
        this.scene.remove(fc.mesh);
        if (fc.onArrive) fc.onArrive();
        this.flyingChips.splice(i, 1);
      }
    }

    // Update dealer dealt flying cards
    for (let i = this.flyingCards.length - 1; i >= 0; i--) {
      const card = this.flyingCards[i];
      if (card.delay > 0) {
        card.delay -= dt;
        continue;
      }
      card.elapsed += dt;
      const t = Math.min(1, card.elapsed / card.duration);
      const ease = 1 - Math.pow(1 - t, 2.5);
      card.pivot.visible = true;
      card.pivot.position.lerpVectors(card.start, card.end, ease);
      card.pivot.position.y += Math.sin(t * Math.PI) * card.arcHeight;
      card.pivot.rotation.x = THREE.MathUtils.lerp(-Math.PI / 2, card.endRotX, ease);
      card.pivot.rotation.y = card.flipToFace
        ? Math.PI * (1 - ease)
        : THREE.MathUtils.lerp(0, card.endRotY, ease);
      card.pivot.rotation.z = Math.sin(t * Math.PI) * 0.2;
      if (t >= 1) {
        this.scene.remove(card.pivot);
        if (card.faceMat) card.faceMat.dispose();
        if (card.onArrive) card.onArrive();
        this.flyingCards.splice(i, 1);
      }
    }

    // Update flying interactive props
    for (let i = this.flyingProps.length - 1; i >= 0; i--) {
      const fp = this.flyingProps[i];
      fp.elapsed += dt;
      const t = Math.min(1, fp.elapsed / fp.duration);
      fp.mesh.position.lerpVectors(fp.start, fp.end, t);
      fp.mesh.position.y += Math.sin(t * Math.PI) * fp.arcHeight;
      fp.mesh.rotation.x += fp.spin.x * dt;
      fp.mesh.rotation.y += fp.spin.y * dt;
      fp.mesh.rotation.z += fp.spin.z * dt;
      if (t >= 1) {
        this.scene.remove(fp.mesh);
        fp.mesh.traverse((o) => {
          if (o instanceof THREE.Mesh) {
            o.geometry.dispose();
            if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
            else o.material.dispose();
          }
        });
        const targetNode = this.seatNodes[fp.toSeat];
        if (targetNode) {
          this.spawnPropParticles(fp.itemId, fp.end);
          targetNode.stickman.triggerPropReaction(fp.itemId);
          const bubbleText =
            fp.itemId === 'flower'
              ? '🌹 收到鲜花超开心'
              : fp.itemId === 'coffee'
              ? '☕ 英式优雅品咖啡'
              : fp.itemId === 'coffee_splash'
              ? '💦 咖啡泼了一身！'
              : fp.itemId === 'egg'
              ? '🥚 蛋液糊满身上！'
              : '🩴 哎呦挠头…';
          const bg = fp.event.friendly ? 'rgba(6, 95, 70, 0.94)' : 'rgba(127, 29, 29, 0.94)';
          const border = fp.event.friendly ? '#34d399' : '#f87171';
          this.showActionBubble(targetNode, bubbleText, bg, border, '#fef9c3');
        }
        this.flyingProps.splice(i, 1);
      }
    }

    // Update arrival particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.elapsed += dt;
      if (pt.elapsed >= pt.maxLife) {
        this.scene.remove(pt.mesh);
        pt.mesh.geometry.dispose();
        if (pt.mesh.material instanceof THREE.Material) pt.mesh.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      pt.vel.y -= pt.gravity * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.rotation.x += pt.rotVel.x * dt;
      pt.mesh.rotation.y += pt.rotVel.y * dt;
      pt.mesh.rotation.z += pt.rotVel.z * dt;
      const lifeRatio = 1 - pt.elapsed / pt.maxLife;
      if (pt.mesh.material instanceof THREE.MeshBasicMaterial) {
        pt.mesh.material.opacity = Math.max(0, lifeRatio);
      }
      pt.mesh.scale.setScalar(Math.max(0.15, lifeRatio));
    }

    // Update 3D waiter delivery walk-in / place drink / walk-out
    if (this.waiterAnim) {
      const wa = this.waiterAnim;
      wa.elapsed += dt;
      const total = wa.duration;
      const t = Math.min(1, wa.elapsed / total);
      const bob = Math.abs(Math.sin(wa.elapsed * 9)) * 0.055;
      if (t < 0.45) {
        const p = t / 0.45;
        const ease = 1 - Math.pow(1 - p, 2);
        this.waiterModel.group.position.lerpVectors(wa.startPos, wa.seatStandPos, ease);
        this.waiterModel.group.position.y = bob;
        this.waiterModel.group.rotation.y = Math.atan2(
          wa.seatStandPos.x - wa.startPos.x,
          wa.seatStandPos.z - wa.startPos.z
        );
      } else if (t < 0.65) {
        const node = this.seatNodes[wa.targetSeat];
        this.waiterModel.group.position.copy(wa.seatStandPos);
        if (node) {
          this.waiterModel.group.rotation.y = Math.atan2(
            node.position.x - wa.seatStandPos.x,
            node.position.z - wa.seatStandPos.z
          );
          if (!wa.delivered) {
            wa.delivered = true;
            node.drinkGroup.visible = true;
            node.drinkLiquidMat.color.set(wa.colorHex);
            node.drinkLiquidMat.emissive.set(wa.colorHex);
            this.showActionBubble(node, '🎩 酒水已送达桌边', 'rgba(30, 58, 138, 0.94)', '#38bdf8', '#fef08a');
          }
        }
        const bow = Math.sin(((t - 0.45) / 0.2) * Math.PI) * 0.22;
        this.waiterModel.group.rotation.x = bow;
      } else {
        this.waiterModel.group.rotation.x = 0;
        const p = (t - 0.65) / 0.35;
        this.waiterModel.group.position.lerpVectors(wa.seatStandPos, wa.endPos, p);
        this.waiterModel.group.position.y = bob;
        this.waiterModel.group.rotation.y = Math.atan2(
          wa.endPos.x - wa.seatStandPos.x,
          wa.endPos.z - wa.seatStandPos.z
        );
      }
      if (t >= 1) {
        this.waiterModel.group.visible = false;
        this.waiterModel.group.rotation.x = 0;
        this.waiterAnim = null;
      }
    }

    // Update 4-phase losing-exit sack kidnap + car crash + rapid construction repair
    if (this.kidnapAnim) {
      const ka = this.kidnapAnim;
      ka.elapsed += dt;
      const t = ka.elapsed;

      if (t < 1.7) {
        // Phase 1: 4 goons sprint in, drop burlap sack, bonk dizzy with star bursts
        const rushP = Math.min(1, t / 0.65);
        for (const g of ka.goons) {
          g.mesh.position.lerpVectors(g.startPos, g.targetPos, 1 - Math.pow(1 - rushP, 2));
          g.mesh.position.y = rushP < 1 ? Math.abs(Math.sin(t * 16)) * 0.08 : 0;
          g.mesh.rotation.y = Math.atan2(
            ka.targetSeatPos.x - g.mesh.position.x,
            ka.targetSeatPos.z - g.mesh.position.z
          );
          if (g.isClubber && t > 0.65) {
            const swing = Math.sin((t - 0.65) * 16) * 1.1;
            g.mesh.rotation.x = Math.max(0, swing * 0.25);
          }
        }
        if (t >= 0.6) {
          ka.sack.visible = true;
          const dropP = Math.min(1, (t - 0.6) / 0.22);
          ka.sack.position.set(
            ka.targetSeatPos.x,
            THREE.MathUtils.lerp(3.2, 0.02, dropP),
            ka.targetSeatPos.z
          );
          ka.sack.rotation.z = Math.sin(t * 18) * 0.14;
        }
        if (t >= 0.85 && !ka.bonked1) {
          ka.bonked1 = true;
          this.spawnPropParticles('slipper', new THREE.Vector3(ka.targetSeatPos.x, 1.35, ka.targetSeatPos.z));
        }
        if (t >= 1.25 && !ka.bonked2) {
          ka.bonked2 = true;
          this.spawnPropParticles('slipper', new THREE.Vector3(ka.targetSeatPos.x, 1.35, ka.targetSeatPos.z));
        }
      } else if (t < 3.4) {
        // Phase 2: Getaway car crashes through, shoves table aside, picks up sack & flees
        const p = (t - 1.7) / 1.7;
        ka.car.visible = true;
        const carX = THREE.MathUtils.lerp(-12, 12.5, p);
        ka.car.position.set(carX, 0, 1.35);
        for (const w of ka.carWheels) {
          w.rotation.z -= dt * 22;
        }
        if (carX >= -2.2 && !ka.impacted) {
          ka.impacted = true;
          this.shakeRemaining = 0.4;
          this.spawnPropParticles('coffee', new THREE.Vector3(0.4, 1.0, 0.2));
          this.spawnPropParticles('slipper', new THREE.Vector3(0.4, 1.1, 0.2));
        }
        if (ka.impacted) {
          this.tableGroup.position.lerp(ka.tableShovePos, Math.min(1, dt * 8.5));
          this.tableGroup.rotation.x = THREE.MathUtils.lerp(this.tableGroup.rotation.x, ka.tableShoveRot.x, dt * 8.5);
          this.tableGroup.rotation.y = THREE.MathUtils.lerp(this.tableGroup.rotation.y, ka.tableShoveRot.y, dt * 8.5);
          this.tableGroup.rotation.z = THREE.MathUtils.lerp(this.tableGroup.rotation.z, ka.tableShoveRot.z, dt * 8.5);
        }
        if (carX >= ka.targetSeatPos.x - 0.8) {
          ka.sack.position.set(carX - 0.2, 1.56 + Math.abs(Math.sin(t * 20)) * 0.08, 1.35);
          ka.sack.rotation.z = Math.sin(t * 14) * 0.18;
        }
        for (const g of ka.goons) {
          g.mesh.position.lerp(g.exitPos, dt * 3.8);
          g.mesh.position.y = Math.abs(Math.sin(t * 20)) * 0.09;
          g.mesh.rotation.y = Math.PI / 2;
        }
      } else if (t < 5.2) {
        // Phase 3: 5 yellow-helmet construction workers rush in & rapidly restore the casino!
        ka.car.visible = false;
        ka.sack.visible = false;
        for (const g of ka.goons) g.mesh.visible = false;

        const rp = (t - 3.4) / 1.8;
        for (let i = 0; i < ka.workers.length; i++) {
          const wk = ka.workers[i];
          wk.mesh.visible = true;
          const workPos = new THREE.Vector3(
            Math.cos(wk.workAngle + t * 1.4) * wk.workRadius,
            0,
            Math.sin(wk.workAngle + t * 1.4) * (wk.workRadius * 0.65)
          );
          if (rp < 0.22) {
            wk.mesh.position.lerpVectors(wk.startPos, workPos, rp / 0.22);
          } else {
            wk.mesh.position.lerp(workPos, dt * 12);
          }
          wk.mesh.rotation.y = Math.atan2(-wk.mesh.position.x, -wk.mesh.position.z);
          wk.hammerPivot.rotation.x = Math.sin(t * 30 + i) * 1.15;
          wk.mesh.position.y = Math.abs(Math.sin(t * 24 + i)) * 0.09;
        }

        const snap = Math.min(1, Math.max(0, (t - 3.6) / 1.25));
        const easeBack = 1 - Math.pow(1 - snap, 3);
        this.tableGroup.position.lerpVectors(ka.tableShovePos, new THREE.Vector3(0, 0, 0), easeBack);
        this.tableGroup.rotation.set(
          THREE.MathUtils.lerp(ka.tableShoveRot.x, 0, easeBack),
          THREE.MathUtils.lerp(ka.tableShoveRot.y, 0, easeBack),
          THREE.MathUtils.lerp(ka.tableShoveRot.z, 0, easeBack)
        );

        ka.repairDustCooldown -= dt;
        if (ka.repairDustCooldown <= 0 && snap < 0.95) {
          ka.repairDustCooldown = 0.22;
          this.spawnPropParticles('coffee', new THREE.Vector3((Math.random() - 0.5) * 3.5, 0.95, (Math.random() - 0.5) * 2.0));
        }
      } else if (t < 5.65) {
        // Phase 4: Workers dash back out, table locked squarely back at origin
        this.tableGroup.position.set(0, 0, 0);
        this.tableGroup.rotation.set(0, 0, 0);
        const ep = (t - 5.2) / 0.45;
        for (const wk of ka.workers) {
          wk.mesh.position.lerp(wk.startPos, Math.min(1, ep * 1.4));
          wk.mesh.position.y = Math.abs(Math.sin(t * 26)) * 0.1;
        }
      } else {
        this.disposeKidnapAnim();
      }
    }

    // Update Boss Key gentleman punch-bind-drag animations
    for (let i = this.bossAwayAnims.length - 1; i >= 0; i--) {
      const ba = this.bossAwayAnims[i];
      ba.elapsed += dt;
      const t = ba.elapsed;
      if (t < 0.65) {
        const p = t / 0.65;
        ba.gentleman.position.lerpVectors(ba.startPos, ba.targetPos, 1 - Math.pow(1 - p, 2));
        ba.gentleman.position.y = Math.abs(Math.sin(t * 14)) * 0.06;
        ba.gentleman.rotation.y = Math.atan2(
          ba.victim.position.x - ba.gentleman.position.x,
          ba.victim.position.z - ba.gentleman.position.z
        );
      } else if (t < 1.25) {
        const p = (t - 0.65) / 0.6;
        ba.gentRightArm.rotation.x = -Math.sin(p * Math.PI) * 1.65;
        if (p > 0.35 && !ba.punched) {
          ba.punched = true;
          this.spawnPropParticles(
            'slipper',
            new THREE.Vector3(ba.victim.position.x, 1.35, ba.victim.position.z)
          );
        }
        if (ba.punched) {
          ba.victim.rotation.z = Math.sin(p * Math.PI * 3) * 0.25;
          ba.victim.rotation.x = -Math.min(0.95, (p - 0.35) * 1.5);
        }
      } else if (t < 1.85) {
        ba.gentRightArm.rotation.x = 0;
        ba.ropeRing.visible = true;
        ba.victim.rotation.x = -1.35;
        ba.victim.position.y = 0.2;
      } else if (t < 3.2) {
        const p = (t - 1.85) / 1.35;
        ba.gentleman.position.lerpVectors(ba.targetPos, ba.exitPos, p);
        ba.gentleman.position.y = Math.abs(Math.sin(t * 14)) * 0.05;
        ba.gentleman.rotation.y = Math.atan2(
          ba.exitPos.x - ba.targetPos.x,
          ba.exitPos.z - ba.targetPos.z
        );
        const dragPos = ba.gentleman.position
          .clone()
          .lerp(ba.targetPos, 0.18);
        ba.victim.position.set(dragPos.x, 0.18, dragPos.z);
        ba.victim.rotation.y = ba.gentleman.rotation.y;
        ba.dustCooldown -= dt;
        if (ba.dustCooldown <= 0) {
          ba.dustCooldown = 0.22;
          this.spawnPropParticles('coffee', new THREE.Vector3(ba.victim.position.x, 0.22, ba.victim.position.z));
        }
      } else {
        this.disposeTempGroup(ba.group);
        this.bossAwayAnims.splice(i, 1);
      }
    }

    // Update Boss Key limb-aware return animations (crawl / squat / roll)
    for (let i = this.bossReturnAnims.length - 1; i >= 0; i--) {
      const br = this.bossReturnAnims[i];
      br.elapsed += dt;
      const dur = 2.4;
      const p = Math.min(1, br.elapsed / dur);
      const ease = 1 - Math.pow(1 - p, 2);
      const heading = Math.atan2(br.endPos.x - br.startPos.x, br.endPos.z - br.startPos.z);

      br.actor.position.lerpVectors(br.startPos, br.endPos, ease);
      br.actor.rotation.set(0, heading, 0);

      if (p < 0.88) {
        if (br.style === 'crawl') {
          br.actor.rotation.x = 1.15;
          br.actor.position.y = -0.25 + Math.abs(Math.sin(br.elapsed * 14)) * 0.06;
          br.leftArm.rotation.x = -1.1 + Math.sin(br.elapsed * 18) * 0.85;
          br.rightArm.rotation.x = -1.1 - Math.sin(br.elapsed * 18) * 0.85;
          br.leftLeg.rotation.x = -0.3 - Math.sin(br.elapsed * 18) * 0.65;
          br.rightLeg.rotation.x = -0.3 + Math.sin(br.elapsed * 18) * 0.65;
        } else if (br.style === 'squat') {
          br.actor.rotation.x = 0.28;
          br.actor.position.y = -0.18 + Math.abs(Math.sin(br.elapsed * 11)) * 0.24;
          br.actor.rotation.z = Math.sin(br.elapsed * 11) * 0.14;
          br.leftLeg.rotation.x = -0.75 + Math.sin(br.elapsed * 11) * 0.3;
          br.rightLeg.rotation.x = -0.75 + Math.sin(br.elapsed * 11) * 0.3;
        } else {
          // Limbless roll like a tumbling log straight back to the seat!
          br.actor.position.y = 0.26 + Math.abs(Math.sin(br.elapsed * 12)) * 0.08;
          br.actor.rotation.z = Math.PI / 2;
          br.actor.rotation.x = br.elapsed * 13;
        }
        br.dustCooldown -= dt;
        if (br.dustCooldown <= 0) {
          br.dustCooldown = 0.26;
          this.spawnPropParticles('coffee', new THREE.Vector3(br.actor.position.x, 0.2, br.actor.position.z));
        }
      } else {
        // Quick hop upright onto the chair
        const hopP = (p - 0.88) / 0.12;
        br.actor.position.y = Math.sin(hopP * Math.PI) * 0.35;
        br.actor.rotation.set(0, br.facingAngle, 0);
      }

      if (p >= 1) {
        this.returningSeatHideSet.delete(br.seatIndex);
        const node = this.seatNodes[br.seatIndex];
        const seat = this.currentView?.seats[br.seatIndex];
        if (node && seat && !seat.isSelf && !seat.bossAway) {
          node.stickman.root.visible = true;
        }
        this.disposeTempGroup(br.group);
        this.bossReturnAnims.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    dom.removeEventListener('webglcontextlost', this.onContextLost, false);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);

    for (const fc of this.flyingChips) {
      this.scene.remove(fc.mesh);
    }
    this.flyingChips = [];
    for (const fp of this.flyingProps) {
      this.scene.remove(fp.mesh);
      fp.mesh.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
    }
    this.flyingProps = [];
    this.disposeKidnapAnim();
    for (const ba of this.bossAwayAnims) this.disposeTempGroup(ba.group);
    this.bossAwayAnims = [];
    for (const br of this.bossReturnAnims) this.disposeTempGroup(br.group);
    this.bossReturnAnims = [];
    this.returningSeatHideSet.clear();
    for (const pt of this.particles) {
      this.scene.remove(pt.mesh);
      pt.mesh.geometry.dispose();
      if (pt.mesh.material instanceof THREE.Material) pt.mesh.material.dispose();
    }
    this.particles = [];
    this.waiterModel.group.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
    this.clearFlyingCards();
    this.dealerStickman.dispose();
    this.memeWalls?.dispose();
    for (const n of this.seatNodes) {
      n.stickman.dispose();
      n.drinkGroup.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      n.nameSprite.material.map?.dispose();
      n.nameSprite.material.dispose();
      n.betBadgeSprite.material.map?.dispose();
      n.betBadgeSprite.material.dispose();
      n.actionBubbleSprite.material.map?.dispose();
      n.actionBubbleSprite.material.dispose();
      n.showdownFaceMats[0].dispose();
      n.showdownFaceMats[1].dispose();
      n.showdownLabelSprite.material.map?.dispose();
      n.showdownLabelSprite.material.dispose();
    }
    this.potBadgeSprite.material.map?.dispose();
    this.potBadgeSprite.material.dispose();
    this.chipGeo.dispose();
    this.chipRingGeo.dispose();
    this.chipMaterials.forEach((m) => m.dispose());
    this.chipWhiteMat.dispose();
    this.showdownCardGeo.dispose();
    this.showdownBackMat.dispose();
    disposeCardTextures();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}

import * as THREE from 'three';
import type { BodyPartKey, BodyParts, Card, HoldPose } from '../engine/types.js';
import { getCardBackTexture, getCardFaceTexture } from './CardTexture.js';

interface FlyingPiece {
  mesh: THREE.Object3D;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

const SEAT_COLORS = [
  0x2563eb, 0x059669, 0xd97706, 0x7c3aed, 0xdb2777,
  0x0891b2, 0x65a30d, 0xea580c, 0x4f46e5, 0x0d9488,
];

function makeCapsuleLimb(radius: number, length: number, mat: THREE.Material): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radius, radius * 0.92, length, 10);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

function makeBandAidPatch(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.7 });
  const bar1 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.02), mat);
  bar1.rotation.z = Math.PI / 4;
  const bar2 = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.035, 0.02), mat);
  bar2.rotation.z = -Math.PI / 4;
  g.add(bar1, bar2);
  return g;
}

function makeStubCap(): THREE.Group {
  const g = new THREE.Group();
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.75 })
  );
  const band = new THREE.Mesh(
    new THREE.TorusGeometry(0.068, 0.018, 6, 14),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6 })
  );
  band.rotation.x = Math.PI / 2;
  g.add(cap, band);
  return g;
}

function makeMiniCardPair(): THREE.Group {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(0.22, 0.31);
  const backMat = new THREE.MeshStandardMaterial({ map: getCardBackTexture(), roughness: 0.45, side: THREE.DoubleSide });
  const c1 = new THREE.Mesh(geo, backMat.clone());
  c1.position.set(-0.06, 0, 0);
  c1.rotation.z = 0.14;
  const c2 = new THREE.Mesh(geo, backMat.clone());
  c2.position.set(0.06, 0, 0.012);
  c2.rotation.z = -0.14;
  group.add(c1, c2);
  return group;
}

export class StickmanRig {
  public readonly root = new THREE.Group();
  public readonly chairGroup = new THREE.Group();
  public readonly bodyPivot = new THREE.Group();
  public readonly headGroup = new THREE.Group();
  public readonly torsoMesh: THREE.Mesh;

  public readonly rightArmPivot = new THREE.Group();
  public readonly leftArmPivot = new THREE.Group();
  public readonly rightHandGroup = new THREE.Group();
  public readonly leftHandGroup = new THREE.Group();
  public readonly rightArmStub = makeStubCap();
  public readonly leftArmStub = makeStubCap();

  public readonly rightLegPivot = new THREE.Group();
  public readonly leftLegPivot = new THREE.Group();
  public readonly rightFootGroup = new THREE.Group();
  public readonly leftFootGroup = new THREE.Group();
  public readonly rightLegStub = makeStubCap();
  public readonly leftLegStub = makeStubCap();

  public readonly rightEyeMesh: THREE.Mesh;
  public readonly leftEyeMesh: THREE.Mesh;
  public readonly rightEyePatch = makeBandAidPatch();
  public readonly leftEyePatch = makeBandAidPatch();
  public readonly noseMesh: THREE.Mesh;
  public readonly mouthMesh: THREE.Mesh;

  public readonly heldCardsGroup = makeMiniCardPair();
  private heldCardMeshes: THREE.Mesh[];
  private baseCardsPos = new THREE.Vector3(-0.22, 0.34, 0.44);
  private baseCardsRot = new THREE.Euler(-0.2, 0.25, 0);

  private twitchRemaining = 0;
  private twitchDuration = 0.42;
  private twitchAmp = 0.032;
  private twitchFreq = 68;
  private twitchSource: 'none' | 'idle' | 'cheat' = 'none';
  private postCheatGrace = 0;
  private baseRightLegX = 0;
  private baseLeftLegX = 0;
  private baseBodyX = 0;
  private betPushRemaining = 0;
  private betPushDuration = 0.42;
  private dealRemaining = 0;
  private dealDuration = 0.6;
  private dealFlicks = 3;
  private nodRemaining = 0;
  private flyingPieces: FlyingPiece[] = [];
  private baseAccentMat: THREE.MeshStandardMaterial;
  private currentPose: HoldPose = 'right_hand';
  private hasNose = true;
  private hasRightEye = true;
  private hasLeftEye = true;
  private folded = false;
  private dead = false;
  private isTurn = false;
  private phaseOffset: number;

  constructor(seatIndex: number, isDealer = false) {
    this.phaseOffset = seatIndex * 1.17;
    const stickMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45, metalness: 0.08 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 });
    const accentColor = isDealer ? 0x15803d : SEAT_COLORS[seatIndex % SEAT_COLORS.length];
    this.baseAccentMat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.5 });

    // Wooden stool / chair
    const chairMat = new THREE.MeshStandardMaterial({ color: isDealer ? 0x3b2f2f : 0x5c3a21, roughness: 0.8 });
    const seatDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.3, 0.07, 16), chairMat);
    seatDisc.position.y = 0.5;
    seatDisc.castShadow = true;
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.62, 0.06), chairMat);
    backrest.position.set(0, 0.84, -0.26);
    backrest.castShadow = true;
    this.chairGroup.add(seatDisc, backrest);
    for (const [lx, lz] of [
      [-0.22, -0.2],
      [0.22, -0.2],
      [-0.22, 0.2],
      [0.22, 0.2],
    ]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.5, 8), chairMat);
      leg.position.set(lx, 0.25, lz);
      this.chairGroup.add(leg);
    }
    this.root.add(this.chairGroup);

    // Body pivot anchored at hip on stool
    this.bodyPivot.position.set(0, 0.54, 0.02);
    this.chairGroup.add(this.bodyPivot);

    // Torso
    this.torsoMesh = makeCapsuleLimb(0.068, 0.68, stickMat);
    this.torsoMesh.position.y = 0.34;
    this.bodyPivot.add(this.torsoMesh);

    // Seat scarf / bow tie accent
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.028, 8, 16), this.baseAccentMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.63;
    this.bodyPivot.add(collar);

    // Head
    this.headGroup.position.set(0, 0.88, 0);
    const headSphere = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 16), stickMat);
    headSphere.castShadow = true;
    this.headGroup.add(headSphere);

    // Eyes (facing +Z in local stickman space)
    const eyeGeo = new THREE.SphereGeometry(0.032, 10, 10);
    this.leftEyeMesh = new THREE.Mesh(eyeGeo, darkMat);
    this.leftEyeMesh.position.set(0.075, 0.045, 0.19);
    this.rightEyeMesh = new THREE.Mesh(eyeGeo, darkMat);
    this.rightEyeMesh.position.set(-0.075, 0.045, 0.19);
    this.headGroup.add(this.leftEyeMesh, this.rightEyeMesh);

    this.leftEyePatch.position.copy(this.leftEyeMesh.position);
    this.leftEyePatch.position.z += 0.015;
    this.leftEyePatch.visible = false;
    this.rightEyePatch.position.copy(this.rightEyeMesh.position);
    this.rightEyePatch.position.z += 0.015;
    this.rightEyePatch.visible = false;
    this.headGroup.add(this.leftEyePatch, this.rightEyePatch);

    // Nose
    this.noseMesh = new THREE.Mesh(
      new THREE.ConeGeometry(0.028, 0.085, 8),
      new THREE.MeshStandardMaterial({ color: 0xfb923c, roughness: 0.6 })
    );
    this.noseMesh.rotation.x = Math.PI / 2;
    this.noseMesh.position.set(0, -0.005, 0.22);
    this.headGroup.add(this.noseMesh);

    // Mouth
    this.mouthMesh = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.024, 0.028), darkMat);
    this.mouthMesh.position.set(0, -0.082, 0.19);
    this.headGroup.add(this.mouthMesh);

    // Dealer green visor + red bow tie
    if (isDealer) {
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.222, 0.222, 0.06, 20), this.baseAccentMat);
      band.position.set(0, 0.12, 0);
      const brim = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.26, 0.018, 20, 1, false, -Math.PI * 0.42, Math.PI * 0.84),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, transparent: true, opacity: 0.72, roughness: 0.25 })
      );
      brim.rotation.y = Math.PI / 2;
      brim.position.set(0, 0.11, 0.15);
      brim.rotation.x = 0.22;
      this.headGroup.add(band, brim);

      const bowMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 });
      const bowL = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.09, 6), bowMat);
      bowL.rotation.z = -Math.PI / 2;
      bowL.position.set(-0.045, 0.63, 0.11);
      const bowR = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.09, 6), bowMat);
      bowR.rotation.z = Math.PI / 2;
      bowR.position.set(0.045, 0.63, 0.11);
      this.bodyPivot.add(bowL, bowR);
    }

    this.bodyPivot.add(this.headGroup);

    // Arms (local -X is character's right side when facing +Z)
    this.rightArmPivot.position.set(-0.11, 0.6, 0);
    const rArm = makeCapsuleLimb(0.04, 0.52, stickMat);
    rArm.position.set(-0.06, -0.18, 0.16);
    rArm.rotation.set(0.95, 0, -0.18);
    const rPalm = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), stickMat);
    rPalm.position.set(-0.1, -0.32, 0.38);
    this.rightHandGroup.add(rArm, rPalm);
    this.rightArmStub.position.set(-0.04, -0.02, 0.04);
    this.rightArmStub.visible = false;
    this.rightArmPivot.add(this.rightHandGroup, this.rightArmStub);
    this.bodyPivot.add(this.rightArmPivot);

    this.leftArmPivot.position.set(0.11, 0.6, 0);
    const lArm = makeCapsuleLimb(0.04, 0.52, stickMat);
    lArm.position.set(0.06, -0.18, 0.16);
    lArm.rotation.set(0.95, 0, 0.18);
    const lPalm = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 10), stickMat);
    lPalm.position.set(0.1, -0.32, 0.38);
    this.leftHandGroup.add(lArm, lPalm);
    if (isDealer) {
      const deckSideMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.6 });
      const deckTopMat = new THREE.MeshStandardMaterial({ map: getCardBackTexture(), roughness: 0.45 });
      const deckMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.06, 0.19),
        [deckSideMat, deckSideMat, deckTopMat, deckTopMat, deckSideMat, deckSideMat]
      );
      deckMesh.position.set(0.11, -0.3, 0.42);
      deckMesh.rotation.set(0.1, 0.15, 0);
      deckMesh.castShadow = true;
      this.leftHandGroup.add(deckMesh);
    }
    this.leftArmStub.position.set(0.04, -0.02, 0.04);
    this.leftArmStub.visible = false;
    this.leftArmPivot.add(this.leftHandGroup, this.leftArmStub);
    this.bodyPivot.add(this.leftArmPivot);

    // Legs (right = -X, left = +X)
    this.rightLegPivot.position.set(-0.09, 0.02, 0.02);
    const rThigh = makeCapsuleLimb(0.046, 0.48, stickMat);
    rThigh.rotation.x = Math.PI / 2;
    rThigh.position.set(-0.02, 0, 0.22);
    const rShin = makeCapsuleLimb(0.042, 0.44, stickMat);
    rShin.position.set(-0.02, -0.22, 0.42);
    const rShoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.2), this.baseAccentMat);
    rShoe.position.set(-0.02, -0.46, 0.47);
    this.rightFootGroup.add(rThigh, rShin, rShoe);
    this.rightLegStub.position.set(0, -0.02, 0.05);
    this.rightLegStub.visible = false;
    this.rightLegPivot.add(this.rightFootGroup, this.rightLegStub);
    this.bodyPivot.add(this.rightLegPivot);

    this.leftLegPivot.position.set(0.09, 0.02, 0.02);
    const lThigh = makeCapsuleLimb(0.046, 0.48, stickMat);
    lThigh.rotation.x = Math.PI / 2;
    lThigh.position.set(0.02, 0, 0.22);
    const lShin = makeCapsuleLimb(0.042, 0.44, stickMat);
    lShin.position.set(0.02, -0.22, 0.42);
    const lShoe = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.2), this.baseAccentMat);
    lShoe.position.set(0.02, -0.46, 0.47);
    this.leftFootGroup.add(lThigh, lShin, lShoe);
    this.leftLegStub.position.set(0, -0.02, 0.05);
    this.leftLegStub.visible = false;
    this.leftLegPivot.add(this.leftFootGroup, this.leftLegStub);
    this.bodyPivot.add(this.leftLegPivot);

    // Held cards container
    this.heldCardMeshes = this.heldCardsGroup.children as THREE.Mesh[];
    this.bodyPivot.add(this.heldCardsGroup);
    if (isDealer) this.heldCardsGroup.visible = false;
  }

  public applyState(
    parts: BodyParts,
    pose: HoldPose,
    holeCardCount: number,
    revealedCards: Card[] | null,
    folded: boolean,
    isTurn: boolean,
    dead = false,
    beheaded = false
  ): void {
    this.currentPose = pose;
    this.hasNose = parts.nose;
    this.hasRightEye = parts.rightEye;
    this.hasLeftEye = parts.leftEye;
    this.folded = folded;
    this.isTurn = isTurn;
    this.dead = dead;
    this.headGroup.visible = !beheaded;

    this.rightHandGroup.visible = parts.rightHand;
    this.rightArmStub.visible = !parts.rightHand;
    this.leftHandGroup.visible = parts.leftHand;
    this.leftArmStub.visible = !parts.leftHand;

    this.rightFootGroup.visible = parts.rightFoot;
    this.rightLegStub.visible = !parts.rightFoot;
    this.leftFootGroup.visible = parts.leftFoot;
    this.leftLegStub.visible = !parts.leftFoot;

    this.rightEyeMesh.visible = !dead && parts.rightEye;
    this.rightEyePatch.visible = dead || !parts.rightEye;
    this.leftEyeMesh.visible = !dead && parts.leftEye;
    this.leftEyePatch.visible = dead || !parts.leftEye;
    this.noseMesh.visible = parts.nose;

    // Position held cards based on hold pose
    const showCards = holeCardCount > 0 && !folded && !dead;
    this.heldCardsGroup.visible = showCards;
    if (showCards) {
      this.heldCardMeshes.forEach((mesh, idx) => {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const card = revealedCards?.[idx];
        mat.map = card ? getCardFaceTexture(card) : getCardBackTexture();
        mat.needsUpdate = true;
      });
    }

    if (pose === 'right_hand') {
      this.baseCardsPos.set(-0.22, 0.34, 0.44);
      this.baseCardsRot.set(-0.2, 0.25, 0);
    } else if (pose === 'left_hand') {
      this.baseCardsPos.set(0.22, 0.34, 0.44);
      this.baseCardsRot.set(-0.2, -0.25, 0);
    } else if (pose === 'right_foot') {
      // Raised clearly above table rim so other players see the player using their right foot
      this.baseCardsPos.set(-0.14, 0.36, 0.54);
      this.baseCardsRot.set(-0.28, 0.15, 0);
    } else if (pose === 'left_foot') {
      this.baseCardsPos.set(0.14, 0.36, 0.54);
      this.baseCardsRot.set(-0.28, -0.15, 0);
    } else {
      // mouth
      this.baseCardsPos.set(0, 0.72, 0.38);
      this.baseCardsRot.set(0.35, 0, 0);
    }
    this.heldCardsGroup.position.copy(this.baseCardsPos);
    this.heldCardsGroup.rotation.copy(this.baseCardsRot);
  }

  public triggerMicroTwitch(
    durationMs = 420,
    amplitude = 0.016,
    frequency = 9.5,
    source: 'cheat' | 'idle' = 'cheat',
    force = false
  ): void {
    if (!force && source === 'idle' && (this.dead || this.twitchRemaining > 0 || this.postCheatGrace > 0)) {
      return;
    }
    this.twitchDuration = Math.max(0.15, durationMs / 1000);
    this.twitchRemaining = this.twitchDuration;
    this.twitchAmp = amplitude;
    this.twitchFreq = frequency;
    this.twitchSource = source;
    if (source === 'cheat') {
      this.postCheatGrace = 1.8;
    } else if (force) {
      this.postCheatGrace = 0;
    }
  }

  public isTwitching(): boolean {
    return this.twitchRemaining > 0;
  }

  public triggerNod(): void {
    this.nodRemaining = 0.75;
  }

  public triggerBetPush(durationSec = 0.42): void {
    if (this.dead) return;
    this.betPushDuration = Math.max(0.2, durationSec);
    this.betPushRemaining = this.betPushDuration;
  }

  public triggerDealMotion(cardCount = 3): void {
    if (this.dead) return;
    this.dealFlicks = Math.max(1, Math.min(8, cardCount));
    this.dealDuration = Math.min(1.5, this.dealFlicks * 0.16);
    this.dealRemaining = this.dealDuration;
  }

  public playPopOffAnimation(partKey: BodyPartKey | 'head'): void {
    const startPos = new THREE.Vector3(0, 1.1, 0);
    if (partKey === 'head') startPos.set(0, 1.42, 0);
    else if (partKey === 'rightHand') startPos.set(-0.24, 0.9, 0.3);
    else if (partKey === 'leftHand') startPos.set(0.24, 0.9, 0.3);
    else if (partKey === 'rightFoot') startPos.set(-0.16, 0.35, 0.42);
    else if (partKey === 'leftFoot') startPos.set(0.16, 0.35, 0.42);
    else if (partKey === 'nose') startPos.set(0, 1.42, 0.24);
    else if (partKey === 'rightEye') startPos.set(-0.08, 1.45, 0.22);
    else if (partKey === 'leftEye') startPos.set(0.08, 1.45, 0.22);

    // Minimal clean detachment animation
    const pieceMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
    const pieceGeo =
      partKey === 'head'
        ? new THREE.SphereGeometry(0.21, 14, 12)
        : partKey === 'nose'
        ? new THREE.ConeGeometry(0.032, 0.09, 8)
        : partKey.includes('Eye')
        ? new THREE.SphereGeometry(0.055, 10, 10)
        : new THREE.CylinderGeometry(0.045, 0.045, 0.34, 8);
    const piece = new THREE.Mesh(pieceGeo, pieceMat);
    piece.position.copy(startPos);
    this.root.add(piece);
    this.flyingPieces.push({
      mesh: piece,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.8, 2.8, (Math.random() - 0.5) * 1.4),
      rotVel: new THREE.Vector3(6, 4, 7),
      life: 0,
      maxLife: 1.2,
    });
  }

  public update(dt: number, elapsed: number): void {
    // Dead slump posture
    if (this.dead) {
      this.chairGroup.rotation.x = THREE.MathUtils.lerp(this.chairGroup.rotation.x, -0.1, dt * 5);
      this.chairGroup.rotation.z = THREE.MathUtils.lerp(this.chairGroup.rotation.z, 0, dt * 6);
      this.baseBodyX = THREE.MathUtils.lerp(this.baseBodyX, -1.1, dt * 4);
      this.bodyPivot.rotation.x = this.baseBodyX;
      this.bodyPivot.rotation.z = THREE.MathUtils.lerp(this.bodyPivot.rotation.z, 0.22, dt * 4);
      this.bodyPivot.position.x = 0;
      this.headGroup.rotation.z = 0.18;
      this.headGroup.rotation.x = 0.25;
      this.baseRightLegX = THREE.MathUtils.lerp(this.baseRightLegX, 0, dt * 5);
      this.baseLeftLegX = THREE.MathUtils.lerp(this.baseLeftLegX, 0, dt * 5);
      this.rightLegPivot.rotation.x = this.baseRightLegX;
      this.leftLegPivot.rotation.x = this.baseLeftLegX;
      this.twitchSource = 'none';
      this.twitchRemaining = 0;
      this.postCheatGrace = 0;
      this.betPushRemaining = 0;
    } else {
      // Base breathing & posture
      const breathe = Math.sin(elapsed * 2.1 + this.phaseOffset) * 0.02;

      if (this.currentPose === 'right_foot' || this.currentPose === 'left_foot') {
        // Lean chair backward slightly like tipping a stool to see dealer
        const rock = Math.sin(elapsed * 1.6 + this.phaseOffset) * 0.035;
        this.chairGroup.rotation.x = THREE.MathUtils.lerp(this.chairGroup.rotation.x, -0.34 + rock, dt * 6);
        this.baseBodyX = THREE.MathUtils.lerp(this.baseBodyX, 0.08, dt * 6);
        // Raise active leg clearly above the tabletop edge so others see foot-held cards
        this.baseRightLegX = THREE.MathUtils.lerp(
          this.baseRightLegX,
          this.currentPose === 'right_foot' ? -1.22 : 0,
          dt * 7
        );
        this.baseLeftLegX = THREE.MathUtils.lerp(
          this.baseLeftLegX,
          this.currentPose === 'left_foot' ? -1.22 : 0,
          dt * 7
        );
      } else if (this.currentPose === 'mouth') {
        this.chairGroup.rotation.x = THREE.MathUtils.lerp(this.chairGroup.rotation.x, 0.04, dt * 6);
        this.baseBodyX = THREE.MathUtils.lerp(this.baseBodyX, 0.28, dt * 6);
        this.baseRightLegX = THREE.MathUtils.lerp(this.baseRightLegX, 0, dt * 7);
        this.baseLeftLegX = THREE.MathUtils.lerp(this.baseLeftLegX, 0, dt * 7);
      } else {
        this.chairGroup.rotation.x = THREE.MathUtils.lerp(this.chairGroup.rotation.x, 0, dt * 6);
        this.baseBodyX = THREE.MathUtils.lerp(
          this.baseBodyX,
          this.folded ? -0.06 : 0.04 + breathe,
          dt * 6
        );
        this.baseRightLegX = THREE.MathUtils.lerp(this.baseRightLegX, 0, dt * 7);
        this.baseLeftLegX = THREE.MathUtils.lerp(this.baseLeftLegX, 0, dt * 7);
      }

      // Subtle turn emphasis
      this.headGroup.position.y = 0.88 + (this.isTurn ? Math.sin(elapsed * 5) * 0.015 : breathe * 0.5);

      // Keep torso/head/chair steady; localize cheating twitch ONLY to the active card-holding part
      this.bodyPivot.rotation.x = this.baseBodyX;
      this.bodyPivot.rotation.z = 0;
      this.bodyPivot.position.x = 0;
      this.headGroup.rotation.z = 0;
      this.headGroup.rotation.y = 0;
      this.chairGroup.rotation.z = 0;

      // Reset localized limb/face offsets to rest
      this.rightArmPivot.rotation.set(0, 0, 0);
      this.leftArmPivot.rotation.set(0, 0, 0);
      this.rightLegPivot.rotation.x = this.baseRightLegX;
      this.leftLegPivot.rotation.x = this.baseLeftLegX;
      this.rightLegPivot.rotation.z = 0;
      this.leftLegPivot.rotation.z = 0;
      this.leftEyeMesh.position.set(0.075, 0.045, 0.19);
      this.rightEyeMesh.position.set(-0.075, 0.045, 0.19);
      this.leftEyeMesh.scale.set(1, 1, 1);
      this.rightEyeMesh.scale.set(1, 1, 1);
      this.leftEyePatch.position.set(0.075, 0.045, 0.205);
      this.rightEyePatch.position.set(-0.075, 0.045, 0.205);
      this.noseMesh.position.set(0, -0.005, 0.22);
      this.noseMesh.rotation.z = 0;
      this.noseMesh.scale.set(1, 1, 1);
      this.heldCardsGroup.position.copy(this.baseCardsPos);
      this.heldCardsGroup.rotation.copy(this.baseCardsRot);

      if (this.twitchRemaining > 0) {
        this.twitchRemaining = Math.max(0, this.twitchRemaining - dt);
        const progress = 1 - this.twitchRemaining / this.twitchDuration;
        const env = Math.sin(progress * Math.PI);
        const sway = Math.sin(progress * this.twitchFreq) * this.twitchAmp * env;

        if (this.currentPose === 'right_hand') {
          this.rightArmPivot.rotation.z = sway * 2.2;
          this.rightArmPivot.rotation.x = sway * 1.4;
          this.heldCardsGroup.position.x += sway * 0.45;
          this.heldCardsGroup.rotation.z += sway * 1.2;
        } else if (this.currentPose === 'left_hand') {
          this.leftArmPivot.rotation.z = -sway * 2.2;
          this.leftArmPivot.rotation.x = sway * 1.4;
          this.heldCardsGroup.position.x -= sway * 0.45;
          this.heldCardsGroup.rotation.z -= sway * 1.2;
        } else if (this.currentPose === 'right_foot') {
          this.rightLegPivot.rotation.z = sway * 5.2;
          this.rightLegPivot.rotation.x += sway * 4.8;
          this.heldCardsGroup.position.x += sway * 1.4;
          this.heldCardsGroup.rotation.z += sway * 3.0;
        } else if (this.currentPose === 'left_foot') {
          this.leftLegPivot.rotation.z = -sway * 5.2;
          this.leftLegPivot.rotation.x += sway * 4.8;
          this.heldCardsGroup.position.x -= sway * 1.4;
          this.heldCardsGroup.rotation.z -= sway * 3.0;
        } else if (this.hasNose) {
          // nose twitches independently; both eyes stay still
          this.noseMesh.position.x += sway * 4.2;
          this.noseMesh.position.y += Math.abs(sway) * 2.2;
          this.noseMesh.rotation.z = sway * 18;
          const nosePulse = 1 + Math.abs(sway) * 28;
          this.noseMesh.scale.set(nosePulse, nosePulse, nosePulse);
        } else if (this.hasRightEye) {
          // right eye twitches alone; left eye stays still
          this.rightEyeMesh.position.x -= sway * 3.8;
          this.rightEyeMesh.position.y += sway * 2.2;
          const squint = Math.max(0.18, 1 - Math.abs(sway) * 115);
          this.rightEyeMesh.scale.y = squint;
        } else if (this.hasLeftEye) {
          // left eye twitches alone; right eye patch stays still
          this.leftEyeMesh.position.x += sway * 3.8;
          this.leftEyeMesh.position.y += sway * 2.2;
          const squint = Math.max(0.18, 1 - Math.abs(sway) * 115);
          this.leftEyeMesh.scale.y = squint;
        } else {
          // totally blind fallback: only left eye patch twitches subtly
          this.leftEyePatch.position.x += sway * 2.2;
          this.leftEyePatch.position.y += sway * 1.2;
        }
      } else {
        this.twitchSource = 'none';
        this.postCheatGrace = Math.max(0, this.postCheatGrace - dt);
      }

      // Forward push motion when placing a bet / call / raise / all-in
      if (this.betPushRemaining > 0) {
        this.betPushRemaining = Math.max(0, this.betPushRemaining - dt);
        const push = Math.sin((1 - this.betPushRemaining / this.betPushDuration) * Math.PI);
        this.bodyPivot.rotation.x += push * 0.16;
        if (this.currentPose === 'right_hand') {
          this.rightArmPivot.rotation.x -= push * 0.55;
        } else if (this.currentPose === 'left_hand') {
          this.leftArmPivot.rotation.x -= push * 0.55;
        } else if (this.currentPose === 'right_foot') {
          this.rightLegPivot.rotation.x -= push * 0.35;
        } else if (this.currentPose === 'left_foot') {
          this.leftLegPivot.rotation.x -= push * 0.35;
        } else {
          this.bodyPivot.rotation.x += push * 0.12;
        }
      }

      // Dealer dealing motion: left hand holds deck steady, right hand sweeps & flicks cards
      if (this.dealRemaining > 0) {
        this.dealRemaining = Math.max(0, this.dealRemaining - dt);
        const overall = 1 - this.dealRemaining / this.dealDuration;
        const cycle = (overall * this.dealFlicks) % 1;
        const flick = Math.sin(cycle * Math.PI);
        this.bodyPivot.rotation.x += Math.sin(overall * Math.PI) * 0.09;
        this.leftArmPivot.rotation.x -= Math.sin(overall * Math.PI) * 0.2;
        this.rightArmPivot.rotation.x -= flick * 0.56;
        this.rightArmPivot.rotation.y = Math.sin(overall * Math.PI * 2) * 0.38;
        this.rightArmPivot.rotation.z = -flick * 0.22;
      } else {
        this.rightArmPivot.rotation.y = 0;
      }

      // Dealer subtle nod on successful bribe
      if (this.nodRemaining > 0) {
        this.nodRemaining = Math.max(0, this.nodRemaining - dt);
        this.headGroup.rotation.x = Math.sin(this.nodRemaining * Math.PI * 3.5) * 0.14;
      } else if (this.currentPose === 'mouth') {
        this.headGroup.rotation.x = 0.34;
      } else {
        this.headGroup.rotation.x = 0;
      }
    }

    // Update cartoon flying pop-off pieces
    for (let i = this.flyingPieces.length - 1; i >= 0; i--) {
      const fp = this.flyingPieces[i];
      fp.life += dt;
      if (fp.life >= fp.maxLife) {
        this.root.remove(fp.mesh);
        if (fp.mesh instanceof THREE.Mesh) {
          fp.mesh.geometry.dispose();
          if (fp.mesh.material instanceof THREE.Material) fp.mesh.material.dispose();
        }
        this.flyingPieces.splice(i, 1);
        continue;
      }
      fp.vel.y -= 6.8 * dt;
      fp.mesh.position.addScaledVector(fp.vel, dt);
      fp.mesh.rotation.x += fp.rotVel.x * dt;
      fp.mesh.rotation.y += fp.rotVel.y * dt;
      fp.mesh.rotation.z += fp.rotVel.z * dt;
      const s = 1 - fp.life / fp.maxLife;
      fp.mesh.scale.setScalar(Math.max(0.01, s));
    }
  }

  public dispose(): void {
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material.dispose();
      }
    });
  }
}

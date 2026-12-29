import * as THREE from 'three';
import type { BodyPartKey, ClientRoomView, ClientSeatView, HoldPose } from '../engine/types.js';
import {
  BODY_PART_LABELS,
  getIdleTwitchProfile,
  getMissingPartKeys,
} from '../engine/bodyParts.js';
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
  private lastCommunityCount = 0;
  private pendingCommunityReveal = new Set<number>();

  // First-person held rig attached to camera
  private fpRig = new THREE.Group();
  private fpLimbGroup = new THREE.Group();
  private fpCard1: THREE.Mesh;
  private fpCard2: THREE.Mesh;
  private fpLastPose: HoldPose = 'right_hand';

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
    this.scene.add(this.dealerButtonMesh);

    this.chipMaterials = CHIP_COLOR_HEX.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.32, metalness: 0.08 })
    );

    this.buildSeats();
    this.buildCommunityCards();
    this.scene.add(this.potChipGroup);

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
    this.scene.add(this.potBadgeSprite);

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

    // Oval mahogany table base
    const feltGeo = new THREE.CylinderGeometry(1, 1, 0.14, 48);
    const felt = new THREE.Mesh(
      feltGeo,
      new THREE.MeshStandardMaterial({ color: 0x0f5132, roughness: 0.86, metalness: 0.04 })
    );
    felt.scale.set(TABLE_RX, 1, TABLE_RZ);
    felt.position.y = TABLE_TOP_Y - 0.07;
    felt.receiveShadow = true;
    this.scene.add(felt);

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
    this.scene.add(rail);

    // Inner gold pinstripe
    const line = new THREE.Mesh(
      new THREE.TorusGeometry(1, 0.014, 8, 64),
      new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35, metalness: 0.55 })
    );
    line.rotation.x = Math.PI / 2;
    line.scale.set(TABLE_RX * 0.78, TABLE_RZ * 0.78, 1);
    line.position.y = TABLE_TOP_Y + 0.004;
    this.scene.add(line);

    // Pedestal legs
    for (const px of [-1.6, 1.6]) {
      const leg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.38, TABLE_TOP_Y - 0.08, 16),
        new THREE.MeshStandardMaterial({ color: 0x2d180c, roughness: 0.65 })
      );
      leg.position.set(px, (TABLE_TOP_Y - 0.08) / 2, 0);
      leg.castShadow = true;
      this.scene.add(leg);
    }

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
          { text: '点击坐下', color: '#7dd3fc', font: 'bold 30px "Microsoft YaHei", sans-serif' },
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
      this.scene.add(betChipGroup);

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
      this.scene.add(betBadgeSprite);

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
      this.scene.add(showdownCardGroup);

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
      this.scene.add(showdownLabelSprite);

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
        stickman,
        lastPlateKey: '',
        lastStreetBet: 0,
        lastBetBadgeKey: '',
        lastActionKey: '',
        bubbleRemaining: 0,
        betBounceRemaining: 0,
        idleTwitchCooldown: 4 + Math.random() * 8,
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
      this.scene.add(mesh);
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

  private rebuildFpLimb(pose: HoldPose): void {
    while (this.fpLimbGroup.children.length > 0) {
      const c = this.fpLimbGroup.children.pop()!;
      if (c instanceof THREE.Mesh) {
        c.geometry.dispose();
        if (c.material instanceof THREE.Material) c.material.dispose();
      }
    }

    const skinMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, depthTest: false });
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
      if (this.fpLastPose !== selfSeat.holdPose || this.fpLimbGroup.children.length === 0) {
        this.fpLastPose = selfSeat.holdPose;
        this.rebuildFpLimb(selfSeat.holdPose);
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
              text: lockedSeated ? '等待玩家' : '点击坐下',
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
    // Hide own 3rd-person stickman mesh so camera sits cleanly in first person
    node.stickman.root.visible = !isSelf;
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

    const revealedOnTable = Boolean(
      this.currentView?.street === 'SHOWDOWN' &&
        this.currentView.lastShowdown?.revealedHands[seat.seatIndex]
    );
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

  public triggerTwitch(seatIndex: number, durationMs = 420, amplitude = 0.016, frequency = 9.5): void {
    const node = this.seatNodes[seatIndex];
    if (!node) return;
    node.stickman.triggerMicroTwitch(durationMs, amplitude, frequency, 'cheat');
  }

  public triggerPopOff(seatIndex: number, partKey: BodyPartKey | 'head'): void {
    const node = this.seatNodes[seatIndex];
    if (!node) return;
    node.stickman.playPopOffAnimation(partKey);
  }

  public triggerDealerNod(): void {
    this.dealerStickman.triggerNod();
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
        this.camera.position.lerp(camPos, dt * 8);

        const totalYaw = seatNode.facingAngle + Math.PI + this.smoothYaw;
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.y = totalYaw;
        this.camera.rotation.x = THREE.MathUtils.lerp(this.camera.rotation.x, targetPitch, dt * 8);
        this.camera.rotation.z = THREE.MathUtils.lerp(this.camera.rotation.z, camRoll, dt * 8);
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
        if (isHandActive && seat && !seat.isSelf && !seat.dead && !seat.folded && seat.holeCardCount > 0) {
          node.idleTwitchCooldown -= dt;
          if (node.idleTwitchCooldown <= 0) {
            const variant = Math.random() < 0.5 ? 'slow' : 'fast';
            const prof = getIdleTwitchProfile(seat.bodyParts, variant);
            node.stickman.triggerMicroTwitch(prof.durationMs, prof.amplitude, prof.frequency, 'idle');
            node.idleTwitchCooldown = 6 + Math.random() * 11;
          }
        } else {
          node.idleTwitchCooldown = Math.max(node.idleTwitchCooldown, 3 + Math.random() * 5);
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
    this.clearFlyingCards();
    this.dealerStickman.dispose();
    this.memeWalls?.dispose();
    for (const n of this.seatNodes) {
      n.stickman.dispose();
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

import * as THREE from 'three';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawDiamond(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color = '#38bdf8'): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - r);
  ctx.lineTo(cx + r * 0.85, cy - r * 0.15);
  ctx.lineTo(cx, cy + r);
  ctx.lineTo(cx - r * 0.85, cy - r * 0.15);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#e0f2fe';
  ctx.stroke();
  ctx.restore();
}

function drawStickPerson(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale = 1,
  opts: { sunglasses?: boolean; sad?: boolean; armsUp?: boolean; color?: string } = {}
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = opts.color || '#f8fafc';
  ctx.fillStyle = opts.color || '#f8fafc';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';

  // Head
  ctx.beginPath();
  ctx.arc(0, -48, 18, 0, Math.PI * 2);
  ctx.fill();

  if (opts.sunglasses) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-15, -54, 13, 8);
    ctx.fillRect(2, -54, 13, 8);
    ctx.fillRect(-3, -52, 6, 3);
  } else {
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(-6, -50, 2.5, 0, Math.PI * 2);
    ctx.arc(6, -50, 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    if (opts.sad) {
      ctx.arc(0, -37, 6, Math.PI * 1.15, Math.PI * 1.85);
    } else {
      ctx.arc(0, -43, 6, Math.PI * 0.15, Math.PI * 0.85);
    }
    ctx.stroke();
    ctx.strokeStyle = opts.color || '#f8fafc';
    ctx.lineWidth = 6;
  }

  // Body
  ctx.beginPath();
  ctx.moveTo(0, -30);
  ctx.lineTo(0, 14);
  // Legs
  ctx.moveTo(0, 14);
  ctx.lineTo(-16, 44);
  ctx.moveTo(0, 14);
  ctx.lineTo(16, 44);
  // Arms
  if (opts.armsUp) {
    ctx.moveTo(0, -20);
    ctx.lineTo(-24, -40);
    ctx.moveTo(0, -20);
    ctx.lineTo(24, -40);
  } else if (opts.sad) {
    ctx.moveTo(0, -20);
    ctx.lineTo(-20, -2);
    ctx.moveTo(0, -20);
    ctx.lineTo(20, -4);
  } else {
    ctx.moveTo(0, -20);
    ctx.lineTo(-24, -6);
    ctx.moveTo(0, -20);
    ctx.lineTo(24, -6);
  }
  ctx.stroke();
  ctx.restore();
}

function makePosterCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 460;
  const ctx = canvas.getContext('2d')!;
  return { canvas, ctx };
}

/** 1. Famous Miner Quitting Before Diamonds Meme */
function createMinerMemeTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makePosterCanvas();
  ctx.fillStyle = '#3b2416';
  ctx.fillRect(0, 0, 640, 460);

  // Header bar
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, 640, 74);
  ctx.fillStyle = '#111827';
  ctx.font = '900 38px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('再挖一镐就翻盘！', 320, 50);

  // Upper tunnel (keep digging -> diamonds!)
  ctx.fillStyle = '#1f2937';
  roundRect(ctx, 26, 98, 390, 138, 16);
  ctx.fill();
  // Thin rock layer
  ctx.fillStyle = '#78350f';
  ctx.fillRect(416, 98, 32, 138);
  // Diamond chamber
  ctx.fillStyle = '#0c4a6e';
  roundRect(ctx, 448, 98, 166, 138, 16);
  ctx.fill();
  drawDiamond(ctx, 502, 152, 26, '#38bdf8');
  drawDiamond(ctx, 558, 178, 34, '#7dd3fc');
  drawDiamond(ctx, 520, 206, 20, '#bae6fd');

  drawStickPerson(ctx, 325, 184, 0.95, { armsUp: true });
  ctx.fillStyle = '#22c55e';
  ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('继续梭哈的你 ↗', 48, 140);
  // Pickaxe hitting rock
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(352, 148);
  ctx.lineTo(412, 140);
  ctx.stroke();

  // Lower tunnel (walking away RIGHT before diamonds!)
  ctx.fillStyle = '#1f2937';
  roundRect(ctx, 26, 260, 390, 138, 16);
  ctx.fill();
  ctx.fillStyle = '#78350f';
  ctx.fillRect(416, 260, 22, 138);
  ctx.fillStyle = '#0c4a6e';
  roundRect(ctx, 438, 260, 176, 138, 16);
  ctx.fill();
  drawDiamond(ctx, 495, 314, 30, '#38bdf8');
  drawDiamond(ctx, 555, 340, 36, '#7dd3fc');
  drawDiamond(ctx, 505, 366, 24, '#bae6fd');

  drawStickPerson(ctx, 210, 346, 0.95, { sad: true, color: '#cbd5e1' });
  ctx.fillStyle = '#f87171';
  ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
  ctx.fillText('← 刚弃牌离场的你', 48, 302);
  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 22px "Microsoft YaHei", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('99% 的人都在下一把全下前弃了牌（纯属娱乐）', 320, 436);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 2. 搏一搏，单车变摩托 Meme */
function createBikeToMotoTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makePosterCanvas();
  const grad = ctx.createLinearGradient(0, 0, 640, 460);
  grad.addColorStop(0, '#1e3a8a');
  grad.addColorStop(1, '#7c2d12');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 640, 460);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde047';
  ctx.font = '900 50px "Microsoft YaHei", sans-serif';
  ctx.fillText('搏一搏，单车变摩托！', 320, 74);

  // Left: Bicycle
  ctx.save();
  ctx.translate(125, 255);
  ctx.strokeStyle = '#93c5fd';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(-44, 24, 28, 0, Math.PI * 2);
  ctx.arc(44, 24, 28, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-44, 24);
  ctx.lineTo(-4, -18);
  ctx.lineTo(34, -18);
  ctx.lineTo(44, 24);
  ctx.moveTo(-4, -18);
  ctx.lineTo(4, 24);
  ctx.stroke();
  ctx.fillStyle = '#dbeafe';
  ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
  ctx.fillText('开局单车', 0, 88);
  ctx.restore();

  // Middle lightning arrow
  ctx.fillStyle = '#fbbf24';
  ctx.font = '900 42px "Microsoft YaHei", sans-serif';
  ctx.fillText('⚡ ALL IN ⚡', 320, 260);

  // Right: Red-gold Motorcycle
  ctx.save();
  ctx.translate(505, 255);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(-50, 24, 32, 0, Math.PI * 2);
  ctx.arc(52, 24, 32, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#ef4444';
  roundRect(ctx, -48, -28, 96, 36, 12);
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = '#fef08a';
  ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
  ctx.fillText('梦想摩托', 0, 88);
  ctx.restore();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 24px "Microsoft YaHei", sans-serif';
  ctx.fillText('（温馨附注：手滑也可能变步行）', 320, 415);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 3. 梭哈哥 Meme */
function createSohaBroTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makePosterCanvas();
  ctx.fillStyle = '#450a0a';
  ctx.fillRect(0, 0, 640, 460);

  // Comic speed lines
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
  ctx.lineWidth = 5;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(320 + Math.cos(a) * 110, 240 + Math.sin(a) * 110);
    ctx.lineTo(320 + Math.cos(a) * 420, 240 + Math.sin(a) * 420);
    ctx.stroke();
  }

  // Chip mountain
  const chipCols = ['#f59e0b', '#ef4444', '#3b82f6', '#10b981'];
  for (let stack = 0; stack < 5; stack++) {
    const h = 4 + (stack === 2 ? 4 : stack % 2 === 1 ? 2 : 0);
    for (let y = 0; y < h; y++) {
      ctx.fillStyle = chipCols[(stack + y) % chipCols.length];
      ctx.fillRect(190 + stack * 56, 360 - y * 14, 46, 10);
    }
  }

  drawStickPerson(ctx, 320, 245, 1.7, { sunglasses: true, armsUp: true });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde047';
  ctx.font = '900 54px "Microsoft YaHei", sans-serif';
  ctx.fillText('梭哈！是一种智慧！', 320, 74);

  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 28px "Microsoft YaHei", sans-serif';
  ctx.fillText('— 牌桌哲学家 · 梭哈哥 —', 320, 424);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 4. 27 杂色也是 AA Meme */
function create27BluffTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makePosterCanvas();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 640, 460);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '900 44px "Microsoft YaHei", sans-serif';
  ctx.fillText('只要我演得够像', 320, 66);
  ctx.fillStyle = '#fde047';
  ctx.font = '900 48px "Microsoft YaHei", sans-serif';
  ctx.fillText('27 杂色也是 AA！', 320, 126);

  // Two funny cards
  roundRect(ctx, 200, 166, 108, 152, 12);
  ctx.fillStyle = '#fffdf8';
  ctx.fill();
  ctx.fillStyle = '#1e293b';
  ctx.font = '900 44px Arial';
  ctx.fillText('2♣', 254, 256);

  roundRect(ctx, 332, 166, 108, 152, 12);
  ctx.fillStyle = '#fffdf8';
  ctx.fill();
  ctx.fillStyle = '#dc2626';
  ctx.font = '900 44px Arial';
  ctx.fillText('7♦', 386, 256);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 28px "Microsoft YaHei", sans-serif';
  ctx.fillText('别盯我，我真的没抖', 320, 386);
  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 20px "Microsoft YaHei", sans-serif';
  ctx.fillText('（微微发抖中...）', 320, 424);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 5. 水上 / 水下 运势海报 */
function createProfitMemeTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makePosterCanvas();
  ctx.fillStyle = '#064e3b';
  ctx.fillRect(0, 0, 320, 460);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(320, 0, 320, 460);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#4ade80';
  ctx.font = '900 42px "Microsoft YaHei", sans-serif';
  ctx.fillText('水上起飞', 160, 82);
  ctx.font = 'bold 90px Arial';
  ctx.fillText('↗', 160, 230);
  ctx.fillStyle = '#bbf7d0';
  ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
  ctx.fillText('今日宜梭哈', 160, 330);
  ctx.fillText('一把全回本', 160, 378);

  ctx.fillStyle = '#f87171';
  ctx.font = '900 42px "Microsoft YaHei", sans-serif';
  ctx.fillText('水下潜伏', 480, 82);
  ctx.font = 'bold 90px Arial';
  ctx.fillText('↘', 480, 230);
  ctx.fillStyle = '#fecaca';
  ctx.font = 'bold 26px "Microsoft YaHei", sans-serif';
  ctx.fillText('暂避锋芒', 480, 330);
  ctx.fillText('洗切翻盘？', 480, 378);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 6. 荷官眨眼 Meme */
function createDealerWinkTexture(): THREE.CanvasTexture {
  const { canvas, ctx } = makePosterCanvas();
  ctx.fillStyle = '#312e81';
  ctx.fillRect(0, 0, 640, 460);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde047';
  ctx.font = '900 46px "Microsoft YaHei", sans-serif';
  ctx.fillText('牌好不好，全看诚意', 320, 76);

  // Big green visor winking head
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.arc(320, 236, 78, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#15803d';
  roundRect(ctx, 230, 152, 180, 34, 16);
  ctx.fill();
  // One eye + one wink
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(288, 224, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(336, 224);
  ctx.lineTo(368, 218);
  ctx.stroke();
  // Smirk
  ctx.beginPath();
  ctx.arc(320, 250, 26, 0.2, Math.PI * 0.72);
  ctx.stroke();

  ctx.fillStyle = '#c4b5fd';
  ctx.font = 'bold 28px "Microsoft YaHei", sans-serif';
  ctx.fillText('「下一张，一定发你听牌」', 320, 396);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildMemeRoomWalls(): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const posters = [
    createMinerMemeTexture(),
    createBikeToMotoTexture(),
    createSohaBroTexture(),
    create27BluffTexture(),
    createProfitMemeTexture(),
    createDealerWinkTexture(),
  ];
  textures.push(...posters);

  // Cozy 10-sided lounge enclosure with wainscoting
  const sides = 10;
  const radius = 9.4;
  const wallHeight = 5.4;
  const sideWidth = 2 * radius * Math.tan(Math.PI / sides) + 0.12;

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x1e2c28, roughness: 0.92 });
  const wainscotMat = new THREE.MeshStandardMaterial({ color: 0x3b2314, roughness: 0.78 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.45, metalness: 0.35 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35, metalness: 0.55 });
  materials.push(wallMat, wainscotMat, trimMat, frameMat);

  const wallGeo = new THREE.PlaneGeometry(sideWidth, wallHeight);
  const wainscotGeo = new THREE.BoxGeometry(sideWidth, 1.35, 0.1);
  const trimGeo = new THREE.BoxGeometry(sideWidth, 0.09, 0.14);
  const frameGeo = new THREE.BoxGeometry(3.55, 2.55, 0.1);
  const posterGeo = new THREE.PlaneGeometry(3.32, 2.34);
  geometries.push(wallGeo, wainscotGeo, trimGeo, frameGeo, posterGeo);

  for (let i = 0; i < sides; i++) {
    // Angle -PI/2 is directly behind Dealer (north)
    const angle = -Math.PI / 2 + (i * Math.PI * 2) / sides;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const panel = new THREE.Group();
    panel.position.set(x, 0, z);
    panel.lookAt(0, 0, 0);

    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.y = wallHeight / 2;
    panel.add(wall);

    const wainscot = new THREE.Mesh(wainscotGeo, wainscotMat);
    wainscot.position.set(0, 0.67, 0.03);
    panel.add(wainscot);

    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.position.set(0, 1.35, 0.05);
    panel.add(trim);

    // Hang a gold-framed meme poster on each wall segment
    const tex = posters[i % posters.length];
    const pMat = new THREE.MeshBasicMaterial({ map: tex });
    materials.push(pMat);

    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.position.set(0, 2.85, 0.07);
    panel.add(frame);

    const posterMesh = new THREE.Mesh(posterGeo, pMat);
    posterMesh.position.set(0, 2.85, 0.13);
    panel.add(posterMesh);

    group.add(panel);
  }

  return {
    group,
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      textures.forEach((t) => t.dispose());
    },
  };
}

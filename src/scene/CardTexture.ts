import * as THREE from 'three';
import type { Card } from '../engine/types.js';
import { formatRank, formatSuit, isRedSuit } from '../engine/pokerEval.js';

const textureCache = new Map<string, THREE.CanvasTexture>();
let cardBackTexture: THREE.CanvasTexture | null = null;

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

export function getCardFaceTexture(card: Card): THREE.CanvasTexture {
  const existing = textureCache.get(card.id);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;

  // White card base with rounded corners
  ctx.fillStyle = '#0d1117';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  roundRect(ctx, 6, 6, 244, 348, 22);
  ctx.fillStyle = '#fffdf8';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#d4c9b0';
  ctx.stroke();

  const color = isRedSuit(card.suit) ? '#c92a2a' : '#1b1f24';
  const rankText = formatRank(card.rank);
  const suitText = formatSuit(card.suit);

  // Top-left corner index
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 58px "Segoe UI", Arial, sans-serif';
  ctx.fillText(rankText, 24, 20);
  ctx.font = 'bold 48px "Segoe UI Symbol", Arial, sans-serif';
  ctx.fillText(suitText, 28, 82);

  // Bottom-right inverted corner index
  ctx.save();
  ctx.translate(canvas.width, canvas.height);
  ctx.rotate(Math.PI);
  ctx.fillStyle = color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = 'bold 58px "Segoe UI", Arial, sans-serif';
  ctx.fillText(rankText, 24, 20);
  ctx.font = 'bold 48px "Segoe UI Symbol", Arial, sans-serif';
  ctx.fillText(suitText, 28, 82);
  ctx.restore();

  // Center emblem
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 124px "Segoe UI Symbol", Arial, sans-serif';
  ctx.fillText(suitText, canvas.width / 2, canvas.height / 2 + 4);

  // Subtle gold inner border for face cards
  if (card.rank >= 11) {
    roundRect(ctx, 64, 88, 128, 184, 12);
    ctx.strokeStyle = isRedSuit(card.suit) ? 'rgba(201,42,42,0.22)' : 'rgba(30,41,59,0.22)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(card.id, tex);
  return tex;
}

export function getCardBackTexture(): THREE.CanvasTexture {
  if (cardBackTexture) return cardBackTexture;

  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 360;
  const ctx = canvas.getContext('2d')!;

  roundRect(ctx, 4, 4, 248, 352, 22);
  ctx.fillStyle = '#fffdf8';
  ctx.fill();

  roundRect(ctx, 18, 18, 220, 324, 14);
  ctx.fillStyle = '#7f1d1d';
  ctx.fill();

  ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
  ctx.lineWidth = 2;
  for (let x = 28; x < 238; x += 22) {
    for (let y = 28; y < 342; y += 22) {
      ctx.beginPath();
      ctx.moveTo(x, y - 6);
      ctx.lineTo(x + 6, y);
      ctx.lineTo(x, y + 6);
      ctx.lineTo(x - 6, y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  roundRect(ctx, 34, 34, 188, 292, 10);
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#fde68a';
  ctx.font = 'bold 46px "Segoe UI Symbol", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('♠', canvas.width / 2, canvas.height / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cardBackTexture = tex;
  return tex;
}

export function createNameplateTexture(
  lines: { text: string; color: string; font: string }[],
  bg: string,
  border: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  roundRect(ctx, 8, 8, 496, 160, 26);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = border;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const count = lines.length;
  lines.forEach((line, idx) => {
    const y = count === 1 ? 88 : count === 2 ? (idx === 0 ? 64 : 114) : 44 + idx * 44;
    ctx.font = line.font;
    ctx.fillStyle = line.color;
    ctx.fillText(line.text, 256, y, 468);
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function disposeCardTextures(): void {
  for (const tex of textureCache.values()) tex.dispose();
  textureCache.clear();
  if (cardBackTexture) {
    cardBackTexture.dispose();
    cardBackTexture = null;
  }
}

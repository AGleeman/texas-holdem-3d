import type {
  DrunkEffect,
  PlayerInventory,
  PropItemId,
  ShopItemId,
} from './types.js';

export const SPIRIT_DURATION_MS = 180_000;
export const COCKTAIL_DURATION_MS = 60_000;
export const WAITER_DELIVERY_MS = 2200;
export const BASE_ITEM_STARTING_CHIPS = 1000;

/**
 * Smooth onset/recovery dizziness curve using fixed edge windows so extending
 * `endsAt` when drinking additional glasses never resets or snaps the effect.
 */
export function computeDrunkIntensity(
  drunk: DrunkEffect | null | undefined,
  now: number = Date.now()
): number {
  if (!drunk || now >= drunk.endsAt) return 0;
  const rampInMs = 9_000;
  const fadeOutMs = 18_000;
  const elapsed = Math.max(0, now - drunk.startedAt);
  const remaining = Math.max(0, drunk.endsAt - now);
  const raw = Math.min(1, elapsed / rampInMs, remaining / fadeOutMs);
  const smooth = raw * raw * (3 - 2 * raw);
  const peak = drunk.category === 'spirit' ? 1.0 : 0.62;
  return smooth * peak;
}

export function scaleTableChipPrice(
  basePrice: number,
  startingChips: number = BASE_ITEM_STARTING_CHIPS
): number {
  const safeStart = Math.max(100, Number(startingChips) || BASE_ITEM_STARTING_CHIPS);
  const scale = safeStart / BASE_ITEM_STARTING_CHIPS;
  return Math.max(5, Math.round((basePrice * scale) / 5) * 5);
}

export function computeNormalizedWalletCoins(
  netProfit: number,
  baseStartingChips: number = BASE_ITEM_STARTING_CHIPS
): number {
  if (!Number.isFinite(netProfit) || netProfit <= 0) return 0;
  const base = Math.max(100, Math.floor(Number(baseStartingChips) || BASE_ITEM_STARTING_CHIPS));
  return Math.max(1, Math.round((netProfit * BASE_ITEM_STARTING_CHIPS) / base));
}

export interface ShopItemDef {
  id: ShopItemId;
  name: string;
  emoji: string;
  shopPrice: number;
  tableChipPrice: number;
  desc: string;
}

export interface PropItemDef {
  id: PropItemId;
  inventoryKey: ShopItemId;
  name: string;
  emoji: string;
  shopPrice: number;
  tableChipPrice: number;
  friendly: boolean;
  actionVerb: string;
  effectDesc: string;
}

export interface SpiritDrinkDef {
  id: string;
  name: string;
  colorHex: string;
  effectHint: string;
}

export interface CocktailDrinkDef {
  id: string;
  name: string;
  colorHex: string;
  chipPrice: number;
  effectHint: string;
}

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  {
    id: 'flower',
    name: '鲜花',
    emoji: '🌹',
    shopPrice: 120,
    tableChipPrice: 100,
    desc: '送给其他玩家，对方开心雀跃，玫瑰花瓣飘落。',
  },
  {
    id: 'coffee',
    name: '热咖啡',
    emoji: '☕',
    shopPrice: 80,
    tableChipPrice: 80,
    desc: '牌桌上既可「请喝」（英式优雅姿势），也可「泼向」对方（咖啡渍溅满身）。',
  },
  {
    id: 'egg',
    name: '臭鸡蛋',
    emoji: '🥚',
    shopPrice: 60,
    tableChipPrice: 60,
    desc: '砸向其他玩家，蛋清蛋黄糊在对方身上挂着。',
  },
  {
    id: 'slipper',
    name: '拖鞋',
    emoji: '🩴',
    shopPrice: 150,
    tableChipPrice: 120,
    desc: '丢向其他玩家，砸到头顶让对方懵着挠头。',
  },
];

export const PROP_ITEMS: readonly PropItemDef[] = [
  {
    id: 'flower',
    inventoryKey: 'flower',
    name: '鲜花',
    emoji: '🌹',
    shopPrice: 120,
    tableChipPrice: 100,
    friendly: true,
    actionVerb: '送给',
    effectDesc: '对方开心雀跃，玫瑰花瓣飘落',
  },
  {
    id: 'coffee',
    inventoryKey: 'coffee',
    name: '热咖啡',
    emoji: '☕',
    shopPrice: 80,
    tableChipPrice: 80,
    friendly: true,
    actionVerb: '请喝',
    effectDesc: '对方端杯摆出英式优雅姿势',
  },
  {
    id: 'coffee_splash',
    inventoryKey: 'coffee',
    name: '泼咖啡',
    emoji: '💦',
    shopPrice: 80,
    tableChipPrice: 80,
    friendly: false,
    actionVerb: '泼向',
    effectDesc: '咖啡渍溅满对方身上变脏',
  },
  {
    id: 'egg',
    inventoryKey: 'egg',
    name: '臭鸡蛋',
    emoji: '🥚',
    shopPrice: 60,
    tableChipPrice: 60,
    friendly: false,
    actionVerb: '砸向',
    effectDesc: '蛋清蛋黄糊在对方身上挂着',
  },
  {
    id: 'slipper',
    inventoryKey: 'slipper',
    name: '拖鞋',
    emoji: '🩴',
    shopPrice: 150,
    tableChipPrice: 120,
    friendly: false,
    actionVerb: '丢向',
    effectDesc: '砸到头顶，对方懵着挠头',
  },
];

export const SPIRIT_DRINKS: readonly SpiritDrinkDef[] = [
  {
    id: 'vodka',
    name: '伏特加',
    colorHex: '#e2e8f0',
    effectHint: '可能会为这场牌局加一点好运',
  },
  {
    id: 'gin',
    name: '金酒',
    colorHex: '#bae6fd',
    effectHint: '可能会为这场牌局加一点好运',
  },
  {
    id: 'whisky',
    name: '威士忌',
    colorHex: '#d97706',
    effectHint: '可能会为这场牌局加一点好运',
  },
  {
    id: 'soju',
    name: '真露',
    colorHex: '#a7f3d0',
    effectHint: '可能会为这场牌局加一点好运',
  },
  {
    id: 'tequila',
    name: '龙舌兰',
    colorHex: '#fde047',
    effectHint: '可能会为这场牌局加一点好运',
  },
  {
    id: 'baijiu',
    name: '高度二锅头',
    colorHex: '#f8fafc',
    effectHint: '可能会为这场牌局加一点好运',
  },
];

export const COCKTAIL_DRINKS: readonly CocktailDrinkDef[] = [
  {
    id: 'mojito',
    name: '莫吉托',
    colorHex: '#4ade80',
    chipPrice: 100,
    effectHint: '微醺眩晕 1 分钟，但出千操作显著稳定',
  },
  {
    id: 'martini',
    name: '马提尼',
    colorHex: '#bef264',
    chipPrice: 120,
    effectHint: '微醺眩晕 1 分钟，但出千操作显著稳定',
  },
  {
    id: 'margarita',
    name: '玛格丽特',
    colorHex: '#38bdf8',
    chipPrice: 130,
    effectHint: '微醺眩晕 1 分钟，但出千操作显著稳定',
  },
  {
    id: 'negroni',
    name: '内格罗尼',
    colorHex: '#ef4444',
    chipPrice: 140,
    effectHint: '微醺眩晕 1 分钟，但出千操作显著稳定',
  },
  {
    id: 'manhattan',
    name: '曼哈顿',
    colorHex: '#b91c1c',
    chipPrice: 150,
    effectHint: '微醺眩晕 1 分钟，但出千操作显著稳定',
  },
  {
    id: 'old_fashioned',
    name: '古典鸡尾酒',
    colorHex: '#f59e0b',
    chipPrice: 160,
    effectHint: '微醺眩晕 1 分钟，但出千操作显著稳定',
  },
];

export function createEmptyInventory(): PlayerInventory {
  return {
    flower: 0,
    coffee: 0,
    egg: 0,
    slipper: 0,
  };
}

export function getShopItem(id: string): ShopItemDef | null {
  return SHOP_ITEMS.find((item) => item.id === id) ?? null;
}

export function getPropItem(id: string): PropItemDef | null {
  return PROP_ITEMS.find((item) => item.id === id) ?? null;
}

export function getSpiritDrink(id: string): SpiritDrinkDef | null {
  return SPIRIT_DRINKS.find((drink) => drink.id === id) ?? null;
}

export function getCocktailDrink(id: string): CocktailDrinkDef | null {
  return COCKTAIL_DRINKS.find((drink) => drink.id === id) ?? null;
}

export function pickRandomSpirit(rng: () => number = Math.random): SpiritDrinkDef {
  const idx = Math.floor(Math.max(0, Math.min(0.999999, rng())) * SPIRIT_DRINKS.length);
  return SPIRIT_DRINKS[idx];
}

export interface ColorPreset {
  hex: string;
  label: string;
}

export const STICKMAN_BODY_COLORS: readonly ColorPreset[] = [
  { hex: '#f8fafc', label: '经典白' },
  { hex: '#fca5a5', label: '珊瑚粉' },
  { hex: '#fde047', label: '柠檬黄' },
  { hex: '#86efac', label: '薄荷绿' },
  { hex: '#7dd3fc', label: '天空蓝' },
  { hex: '#c4b5fd', label: '薰衣草紫' },
  { hex: '#fdba74', label: '暖橙色' },
  { hex: '#cbd5e1', label: '银灰色' },
];

export const STICKMAN_HAT_COLORS: readonly ColorPreset[] = [
  { hex: '#dc2626', label: '正红' },
  { hex: '#2563eb', label: '宝蓝' },
  { hex: '#16a34a', label: '翠绿' },
  { hex: '#f59e0b', label: '金黄' },
  { hex: '#9333ea', label: '魅紫' },
  { hex: '#ec4899', label: '玫粉' },
  { hex: '#06b6d4', label: '湖青' },
  { hex: '#ea580c', label: '橘红' },
  { hex: '#1e293b', label: '酷黑' },
  { hex: '#f8fafc', label: '象牙白' },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(raw: unknown): raw is string {
  return typeof raw === 'string' && HEX_COLOR_RE.test(raw.trim());
}

export function getDefaultSeatAppearance(seatIndex: number): { bodyColor: string; hatColor: string } {
  const safeIdx = Math.abs(Math.floor(seatIndex)) % STICKMAN_HAT_COLORS.length;
  return {
    bodyColor: '#f8fafc',
    hatColor: STICKMAN_HAT_COLORS[safeIdx].hex,
  };
}

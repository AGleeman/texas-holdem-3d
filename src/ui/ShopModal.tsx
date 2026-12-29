import React, { useState } from 'react';
import { SHOP_ITEMS } from '../engine/items.js';
import type { PlayerInventory, ShopItemId } from '../engine/types.js';

export interface ShopStatsPayload {
  walletCoins?: number;
  inventory?: Partial<PlayerInventory>;
}

interface ShopModalProps {
  playerId: string;
  connected: boolean;
  walletCoins: number;
  inventory: PlayerInventory;
  onBought: (stats: ShopStatsPayload, itemName: string) => void;
  onClose: () => void;
}

export const ShopModal: React.FC<ShopModalProps> = ({
  playerId,
  connected,
  walletCoins,
  inventory,
  onBought,
  onClose,
}) => {
  const [buyingId, setBuyingId] = useState<ShopItemId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);

  const handleBuy = async (itemId: ShopItemId, itemName: string, qty = 1) => {
    setError(null);
    setOkMsg(null);
    if (!connected) {
      setError('当前未连接多人服务器，商店仅支持联机账号使用。');
      return;
    }
    setBuyingId(itemId);
    try {
      const res = await fetch('/api/shop/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ playerId, itemId, qty }),
      });
      const data = (await res.json()) as {
        ok: boolean;
        error?: string;
        stats?: ShopStatsPayload;
      };
      if (!res.ok || !data.ok) {
        setError(data.error || '购买失败，请稍后重试');
        return;
      }
      if (data.stats) {
        onBought(data.stats, itemName);
      }
      setOkMsg(`已购买「${itemName}」×${qty}，已放入背包！`);
    } catch {
      setError('购买请求失败，请检查网络连接');
    } finally {
      setBuyingId(null);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>赢家道具商店</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="shop-wallet-bar">
          <span>
            赢家币余额：<strong className="gold-text">{walletCoins}</strong>
          </span>
          <span className="sb-hint">每局盈利离场按 1000 筹码基准折算发放赢家币（各筹码局购买力一致）</span>
        </div>

        {!connected && (
          <div className="lobby-error" style={{ marginBottom: 10 }}>
            当前离线：商店购买需连接多人服务器；局内也可直接用筹码互动或点酒。
          </div>
        )}
        {error && <div className="lobby-error" style={{ marginBottom: 10 }}>{error}</div>}
        {okMsg && <div className="sync-feedback-ok" style={{ marginBottom: 10 }}>{okMsg}</div>}

        <div className="shop-grid">
          {SHOP_ITEMS.map((item) => {
            const owned = inventory[item.id] ?? 0;
            const canAfford = connected && walletCoins >= item.shopPrice;
            return (
              <div key={item.id} className="shop-card">
                <div className="shop-card-head">
                  <span className="shop-emoji">{item.emoji}</span>
                  <div>
                    <div className="shop-item-name">{item.name}</div>
                    <div className="shop-item-owned">背包：{owned} 件</div>
                  </div>
                </div>
                <p className="shop-item-desc">{item.desc}</p>
                <div className="shop-card-foot">
                  <span className="shop-price">
                    赢家币 <strong>{item.shopPrice}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    disabled={!canAfford || buyingId !== null}
                    onClick={() => void handleBuy(item.id, item.name, 1)}
                  >
                    {buyingId === item.id ? '购买中…' : '购买'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="modal-footer">
          <span className="sb-hint">提示：背包道具在牌桌「互动 / 点酒」中免费使用；也可直接花局内筹码购买使用</span>
          <button type="button" className="btn btn-primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
};

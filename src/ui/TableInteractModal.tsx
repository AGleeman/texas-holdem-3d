import React, { useMemo, useState } from 'react';
import {
  COCKTAIL_DRINKS,
  PROP_ITEMS,
  STICKMAN_BODY_COLORS,
  STICKMAN_HAT_COLORS,
  scaleTableChipPrice,
} from '../engine/items.js';
import type {
  ClientRoomView,
  ClientSeatView,
  PlayerInventory,
  PropItemId,
} from '../engine/types.js';

export type InteractModalTab = 'props' | 'bar' | 'appearance';

interface TableInteractModalProps {
  view: ClientRoomView;
  selfSeat: ClientSeatView;
  inventory: PlayerInventory;
  initialTab?: InteractModalTab;
  onUseProp: (targetSeatIndex: number, itemId: PropItemId, useChips: boolean) => void;
  onOrderCocktail: (drinkId: string) => void;
  onUpdateAppearance: (partial: { bodyColor?: string; hatColor?: string }) => void;
  onClose: () => void;
}

export const TableInteractModal: React.FC<TableInteractModalProps> = ({
  view,
  selfSeat,
  inventory,
  initialTab = 'props',
  onUseProp,
  onOrderCocktail,
  onUpdateAppearance,
  onClose,
}) => {
  const [tab, setTab] = useState<InteractModalTab>(initialTab);
  const otherSeats = useMemo(
    () => view.seats.filter((s): s is ClientSeatView => s !== null && !s.isSelf),
    [view.seats]
  );
  const [targetSeatIndex, setTargetSeatIndex] = useState<number | null>(
    otherSeats[0]?.seatIndex ?? null
  );

  const validTarget =
    otherSeats.find((s) => s.seatIndex === targetSeatIndex)?.seatIndex ??
    otherSeats[0]?.seatIndex ??
    null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>牌桌互动 &amp; 酒吧点酒</h2>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="shop-wallet-bar">
          <span>
            当前筹码：<strong className="gold-text">{selfSeat.chips}</strong>
          </span>
          <div className="history-tabs" style={{ margin: 0 }}>
            <button
              type="button"
              className={`btn btn-xs ${tab === 'props' ? 'btn-gold' : 'btn-ghost'}`}
              onClick={() => setTab('props')}
            >
              互动道具
            </button>
            <button
              type="button"
              className={`btn btn-xs ${tab === 'bar' ? 'btn-gold' : 'btn-ghost'}`}
              onClick={() => setTab('bar')}
            >
              酒吧点酒
            </button>
            <button
              type="button"
              className={`btn btn-xs ${tab === 'appearance' ? 'btn-gold' : 'btn-ghost'}`}
              onClick={() => setTab('appearance')}
            >
              换装 / 配色
            </button>
          </div>
        </div>

        {tab === 'appearance' ? (
          <div className="appearance-panel">
            <div className="appearance-preview">
              <svg viewBox="0 0 120 120" width="96" height="96" aria-hidden="true">
                {/* Hat */}
                <ellipse cx="60" cy="28" rx="28" ry="5" fill={selfSeat.hatColor} stroke="#0f172a" strokeWidth="1.5" />
                <rect x="44" y="10" width="32" height="19" rx="5" fill={selfSeat.hatColor} stroke="#0f172a" strokeWidth="1.5" />
                <rect x="44" y="23" width="32" height="4" fill="#0f172a" />
                {/* Head */}
                <circle cx="60" cy="44" r="16" fill={selfSeat.bodyColor} stroke="#0f172a" strokeWidth="2" />
                <circle cx="54" cy="42" r="2.2" fill="#0f172a" />
                <circle cx="66" cy="42" r="2.2" fill="#0f172a" />
                <path d="M54 51 Q60 55 66 51" stroke="#0f172a" strokeWidth="2" fill="none" strokeLinecap="round" />
                {/* Body & limbs */}
                <line x1="60" y1="60" x2="60" y2="94" stroke={selfSeat.bodyColor} strokeWidth="8" strokeLinecap="round" />
                <line x1="60" y1="68" x2="36" y2="82" stroke={selfSeat.bodyColor} strokeWidth="6" strokeLinecap="round" />
                <line x1="60" y1="68" x2="84" y2="82" stroke={selfSeat.bodyColor} strokeWidth="6" strokeLinecap="round" />
                <line x1="60" y1="94" x2="44" y2="112" stroke={selfSeat.bodyColor} strokeWidth="6" strokeLinecap="round" />
                <line x1="60" y1="94" x2="76" y2="112" stroke={selfSeat.bodyColor} strokeWidth="6" strokeLinecap="round" />
              </svg>
              <div className="appearance-preview-info">
                <strong>#{selfSeat.seatIndex + 1} {selfSeat.name}</strong>
                <span>所有玩家实时可见你的火柴人颜色与帽子颜色</span>
              </div>
            </div>

            <div className="appearance-group">
              <div className="interact-target-label">火柴人身体颜色：</div>
              <div className="color-swatch-grid">
                {STICKMAN_BODY_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.label}
                    aria-label={`火柴人颜色 ${c.label}`}
                    className={`color-swatch-btn ${selfSeat.bodyColor.toLowerCase() === c.hex.toLowerCase() ? 'is-selected' : ''}`}
                    style={{ backgroundColor: c.hex }}
                    onClick={() => onUpdateAppearance({ bodyColor: c.hex })}
                  />
                ))}
                <label className="color-custom-wrap" title="自定义身体颜色">
                  <input
                    type="color"
                    value={selfSeat.bodyColor}
                    onChange={(e) => onUpdateAppearance({ bodyColor: e.target.value })}
                  />
                </label>
              </div>
            </div>

            <div className="appearance-group">
              <div className="interact-target-label">帽子颜色：</div>
              <div className="color-swatch-grid">
                {STICKMAN_HAT_COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    title={c.label}
                    aria-label={`帽子颜色 ${c.label}`}
                    className={`color-swatch-btn ${selfSeat.hatColor.toLowerCase() === c.hex.toLowerCase() ? 'is-selected' : ''}`}
                    style={{ backgroundColor: c.hex }}
                    onClick={() => onUpdateAppearance({ hatColor: c.hex })}
                  />
                ))}
                <label className="color-custom-wrap" title="自定义帽子颜色">
                  <input
                    type="color"
                    value={selfSeat.hatColor}
                    onChange={(e) => onUpdateAppearance({ hatColor: e.target.value })}
                  />
                </label>
              </div>
            </div>
          </div>
        ) : tab === 'props' ? (
          <>
            {otherSeats.length === 0 ? (
              <div className="history-empty">当前没有其他入座玩家，先添加 AI 或等待好友入座吧。</div>
            ) : (
              <>
                <div className="interact-target-label">选择互动对象：</div>
                <div className="interact-targets">
                  {otherSeats.map((s) => (
                    <button
                      key={s.seatIndex}
                      type="button"
                      className={`btn btn-xs ${validTarget === s.seatIndex ? 'btn-gold' : 'btn-ghost'}`}
                      onClick={() => setTargetSeatIndex(s.seatIndex)}
                    >
                      #{s.seatIndex + 1} {s.name}
                    </button>
                  ))}
                </div>

                <div className="interact-grid">
                  {PROP_ITEMS.map((item) => {
                    const owned = inventory[item.inventoryKey] ?? 0;
                    const useFree = owned > 0;
                    const chipPrice = scaleTableChipPrice(item.tableChipPrice, view.config.startingChips);
                    const canAffordChips = selfSeat.chips >= chipPrice;
                    const disabled = validTarget === null || (!useFree && !canAffordChips);
                    return (
                      <div
                        key={item.id}
                        className={`interact-card ${item.friendly ? 'is-friendly' : 'is-prank'}`}
                      >
                        <div className="interact-card-head">
                          <span className="shop-emoji">{item.emoji}</span>
                          <div>
                            <div className="shop-item-name">{item.name}</div>
                            <div className="shop-item-owned">
                              {useFree ? `背包有 ${owned} 件（免费）` : `筹码 ${chipPrice}`}
                            </div>
                          </div>
                        </div>
                        <p className="shop-item-desc">{item.effectDesc}</p>
                        <button
                          type="button"
                          className={`btn btn-sm ${item.friendly ? 'btn-primary' : 'btn-danger'}`}
                          disabled={disabled}
                          onClick={() => {
                            if (validTarget === null) return;
                            onUseProp(validTarget, item.id, !useFree);
                            onClose();
                          }}
                        >
                          {useFree
                            ? `免费${item.actionVerb}`
                            : `${item.actionVerb}（-${chipPrice} 筹码）`}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <p className="modal-desc" style={{ marginBottom: 10 }}>
              服务生会把鸡尾酒端到你桌边。饮下后会有 <strong>1 分钟轻微眩晕</strong>，但期间 <strong>出千 QTE 显著稳定</strong>！
            </p>
            <div className="cocktail-grid">
              {COCKTAIL_DRINKS.map((drink) => {
                const chipPrice = scaleTableChipPrice(drink.chipPrice, view.config.startingChips);
                const canAfford = selfSeat.chips >= chipPrice;
                return (
                  <div key={drink.id} className="cocktail-card">
                    <div className="interact-card-head">
                      <span
                        className="drink-swatch"
                        style={{ backgroundColor: drink.colorHex }}
                      />
                      <div>
                        <div className="shop-item-name">{drink.name}</div>
                        <div className="shop-item-owned">
                          {chipPrice} 筹码
                        </div>
                      </div>
                    </div>
                    <p className="shop-item-desc">{drink.effectHint}</p>
                    <button
                      type="button"
                      className="btn btn-gold btn-sm"
                      disabled={!canAfford}
                      onClick={() => {
                        onOrderCocktail(drink.id);
                        onClose();
                      }}
                    >
                      点一杯（-{chipPrice}）
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <div className="modal-footer">
          <span className="sb-hint">
            {tab === 'appearance'
              ? '点选颜色立即生效，便于牌桌区分每位玩家'
              : tab === 'props'
              ? '咖啡在牌桌上既可「请喝」也可「泼向」对方'
              : '同一时间桌边保留最新一杯酒水'}
          </span>
          <button type="button" className="btn btn-primary" onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
};

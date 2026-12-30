import React, { useEffect, useState } from 'react';
import type { AiCatchLevel, BetActionType, ClientRoomView, RoomConfig } from '../engine/types.js';
import { Card2D } from './Card2D.js';

interface ActionBarProps {
  view: ClientRoomView;
  webglFallback?: boolean;
  onLookLeft: () => void;
  onLookReset: () => void;
  onLookRight: () => void;
  onToggleReady: () => void;
  onStartGame: (force?: boolean) => void;
  onAddBot: () => void;
  onRemoveLastBot: () => void;
  onShuffleBots?: () => void;
  onUpdateConfig: (partial: Partial<RoomConfig>) => void;
  onRebuy: () => void;
  onExchangeBodyPart: () => void;
  onOpenRedeem: () => void;
  onBetAction: (action: BetActionType, raiseTo?: number) => void;
  onOpenSwapQte: () => void;
  onOpenBribeQte: () => void;
  onOpenObjection: () => void;
  onOpenInteract: () => void;
  onOpenAppearance: () => void;
  onDrinkTableDrink: () => void;
}

export const ActionBar: React.FC<ActionBarProps> = ({
  view,
  webglFallback = false,
  onLookLeft,
  onLookReset,
  onLookRight,
  onToggleReady,
  onStartGame,
  onAddBot,
  onRemoveLastBot,
  onShuffleBots,
  onUpdateConfig,
  onRebuy,
  onExchangeBodyPart,
  onOpenRedeem,
  onBetAction,
  onOpenSwapQte,
  onOpenBribeQte,
  onOpenObjection,
  onOpenInteract,
  onOpenAppearance,
  onDrinkTableDrink,
}) => {
  const selfSeat = view.seats.find((s) => s?.isSelf) ?? null;
  const seatedPlayers = view.seats.filter((s) => s !== null);
  const alivePlayers = seatedPlayers.filter((s) => !s?.dead);
  const botCount = seatedPlayers.filter((s) => s?.isBot).length;
  const canManageBots = view.isHost || Boolean(view.config.persistent);
  const eligibleSeated = seatedPlayers.filter((s) => s !== null && !s.dead && s.chips > 0);
  const unreadyHumans = eligibleSeated.filter((s) => s !== null && !s.isBot && !s.ready);
  const [showHostSettings, setShowHostSettings] = useState(false);
  const [showForceStartModal, setShowForceStartModal] = useState(false);
  const [dealNow, setDealNow] = useState(() => Date.now());
  const [turnNow, setTurnNow] = useState(() => Date.now());
  const [drinkNow, setDrinkNow] = useState(() => Date.now());

  useEffect(() => {
    if (!selfSeat?.tableDrink && !selfSeat?.drunkEffect) return;
    setDrinkNow(Date.now());
    const id = window.setInterval(() => setDrinkNow(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [selfSeat?.tableDrink, selfSeat?.drunkEffect]);

  useEffect(() => {
    if (view.autoDealAt === null) return;
    setDealNow(Date.now());
    const id = window.setInterval(() => setDealNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [view.autoDealAt]);

  useEffect(() => {
    if (view.turnDeadlineAt === null) return;
    setTurnNow(Date.now());
    const id = window.setInterval(() => setTurnNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [view.turnDeadlineAt]);

  const autoDealSec =
    view.autoDealAt !== null ? Math.max(1, Math.ceil((view.autoDealAt - dealNow) / 1000)) : null;
  const turnSecLeft =
    view.turnDeadlineAt !== null ? Math.max(0, Math.ceil((view.turnDeadlineAt - turnNow) / 1000)) : null;
  const turnTotalSec = Math.max(1, view.config.turnTimeoutSeconds || 30);
  const turnPct =
    view.turnDeadlineAt !== null
      ? Math.max(0, Math.min(100, ((view.turnDeadlineAt - turnNow) / (turnTotalSec * 1000)) * 100))
      : 0;
  const turnUrgencyClass =
    turnSecLeft === null ? '' : turnSecLeft <= 5 ? 'is-urgent' : turnSecLeft <= 10 ? 'is-warn' : '';

  const toCall = selfSeat ? Math.max(0, view.currentBet - selfSeat.streetBet) : 0;
  const minRaiseTo = view.currentBet + view.minRaise;
  const maxRaiseTo = selfSeat ? selfSeat.streetBet + selfSeat.chips : minRaiseTo;
  const legalMinRaise = Math.min(minRaiseTo, maxRaiseTo);
  const effectivePot = Math.max(view.config.bigBlind, view.pot + toCall);
  const potPresets = [
    { label: '30%', pct: 0.3 },
    { label: '50%', pct: 0.5 },
    { label: '70%', pct: 0.7 },
    { label: '满池', pct: 1.0 },
  ].map((item) => {
    const raw = view.currentBet + Math.round(effectivePot * item.pct);
    const val = Math.min(maxRaiseTo, Math.max(legalMinRaise, raw));
    return { ...item, val };
  });
  const [raiseVal, setRaiseVal] = useState(minRaiseTo);

  useEffect(() => {
    setRaiseVal(Math.min(maxRaiseTo, Math.max(minRaiseTo, view.currentBet + view.minRaise)));
  }, [view.currentBet, view.minRaise, maxRaiseTo, minRaiseTo]);

  const isWaiting = view.street === 'WAITING';
  const isShowdown = view.street === 'SHOWDOWN';
  const isGameOver = view.street === 'GAME_OVER';
  const isHandActive = !isWaiting && !isShowdown && !isGameOver;

  useEffect(() => {
    if (!isWaiting || unreadyHumans.length === 0) {
      setShowForceStartModal(false);
    }
  }, [isWaiting, unreadyHumans.length]);

  const handleStartClick = () => {
    if (eligibleSeated.length >= 2 && unreadyHumans.length > 0) {
      setShowForceStartModal(true);
      return;
    }
    onStartGame(false);
  };
  const isDead = Boolean(selfSeat?.dead);
  const isBlind = selfSeat?.visionState === 'blind';
  const isMyTurn = Boolean(selfSeat && !isDead && isHandActive && selfSeat.isTurn && !selfSeat.folded && !selfSeat.allIn);

  const nextEx = selfSeat && !isDead ? (view.selfPrivate?.nextExchangePart ?? null) : null;
  const redeemCount = selfSeat && !isDead ? (view.selfPrivate?.redeemableParts.length ?? 0) : 0;

  const hasActiveQte = Boolean(
    view.selfPrivate?.activeSwapSession || view.selfPrivate?.activeBribeSession
  );

  // Unlimited swap cheating: players can swap anytime during an active hand (no per-street limit)
  const canSwapCheat = Boolean(
    view.config.allowCheating &&
      selfSeat &&
      !isDead &&
      isHandActive &&
      !selfSeat.folded &&
      selfSeat.holeCards?.length === 2 &&
      !hasActiveQte
  );

  const canBribeCheat = Boolean(
    view.config.allowCheating &&
      selfSeat &&
      !isDead &&
      isHandActive &&
      !selfSeat.folded &&
      selfSeat.holeCards?.length === 2 &&
      !hasActiveQte
  );
  const hasSpecifyPending = Boolean(view.selfPrivate?.bribeSpecifyPending);

  const canObject = Boolean(
    selfSeat &&
      !isDead &&
      (isHandActive || isShowdown) &&
      alivePlayers.length >= 2
  );

  const handleExchangeClick = () => {
    if (!nextEx) return;
    if (nextEx.willCauseBlind) {
      const ok = window.confirm(
        `洗切「${nextEx.label}」(+${nextEx.chips} 筹码) 后将双目失明，之后所有牌只能看字幕出牌，确定吗？`
      );
      if (!ok) return;
    }
    onExchangeBodyPart();
  };

  if (isGameOver) return null;

  const activeDrink = selfSeat && !isDead ? selfSeat.tableDrink : null;
  const drinkReady = Boolean(activeDrink && drinkNow >= activeDrink.readyAt);
  const activeDrunk =
    selfSeat && !isDead && selfSeat.drunkEffect && drinkNow < selfSeat.drunkEffect.endsAt
      ? selfSeat.drunkEffect
      : null;
  const drunkSecLeft = activeDrunk
    ? Math.max(0, Math.ceil((activeDrunk.endsAt - drinkNow) / 1000))
    : 0;
  const drunkTimeLabel = `${Math.floor(drunkSecLeft / 60)}:${String(drunkSecLeft % 60).padStart(2, '0')}`;

  return (
    <div className="bottom-dock">
      {activeDrunk && (
        <div className={`drunk-pill ${activeDrunk.stabilizeCheat ? 'is-cocktail' : 'is-spirit'}`}>
          <span>
            🥴 {activeDrunk.category === 'cocktail' ? '微醺眩晕' : '烈酒眩晕'} · {activeDrunk.drinkName}（剩 {drunkTimeLabel}）
          </span>
          {activeDrunk.stabilizeCheat && (
            <span className="drunk-stab-badge">出千稳定</span>
          )}
        </div>
      )}

      {activeDrink && (
        <div className={`drink-banner ${activeDrink.category === 'cocktail' ? 'is-cocktail' : 'is-spirit'}`}>
          {!drinkReady ? (
            <span>
              🎩 服务生正端着「<strong>{activeDrink.name}</strong>」送往你的桌边…
            </span>
          ) : (
            <>
              <span
                className="drink-swatch"
                style={{ backgroundColor: activeDrink.colorHex }}
              />
              <span className="drink-banner-text">
                桌边：「<strong>{activeDrink.name}</strong>」· {activeDrink.effectHint}
              </span>
              <button
                type="button"
                className="btn btn-gold btn-xs"
                onClick={onDrinkTableDrink}
              >
                喝一口
              </button>
            </>
          )}
        </div>
      )}
      {isShowdown && view.lastShowdown && !isBlind && (
        <div className="showdown-banner">
          <div className="showdown-title">
            {view.lastShowdown.winners.map((w) => (
              <span key={w.seatIndex} className="winner-line">
                #{w.seatIndex + 1} <strong>{w.name}</strong> 赢得 <strong className="gold-text">{w.amount}</strong>（{w.handLabel}）
              </span>
            ))}
          </div>
          {Object.keys(view.lastShowdown.revealedHands).length > 0 && (
            <div className="showdown-hands">
              {Object.entries(view.lastShowdown.revealedHands).map(([seatIdx, data], idx) => {
                const numericIdx = Number(seatIdx);
                const seat = view.seats[numericIdx];
                if (!seat) return null;
                const winner = view.lastShowdown!.winners.find((w) => w.seatIndex === numericIdx);
                return (
                  <div
                    key={seatIdx}
                    className={`showdown-hand-chip ${winner ? 'is-winner' : ''}`}
                    style={{ animationDelay: `${idx * 110}ms` }}
                  >
                    <span className="showdown-player-name">
                      #{numericIdx + 1} {seat.name}
                      {winner && <span className="showdown-win-pill">赢 +{winner.amount}</span>}
                    </span>
                    <div className="mini-card-pair showdown-card-reveal">
                      {data.holeCards.map((c, cIdx) => (
                        <div
                          key={c.id}
                          className="showdown-flip-item"
                          style={{ animationDelay: `${idx * 110 + cIdx * 90}ms` }}
                        >
                          <Card2D card={c} size="md" />
                        </div>
                      ))}
                    </div>
                    <small className="showdown-hand-label">{data.handLabel}</small>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {view.selfPrivate?.peekInfo && isHandActive && !isBlind && (
        <div className="peek-toast">
          <Card2D card={view.selfPrivate.peekInfo.card} size="sm" />
          <span>{view.selfPrivate.peekInfo.description}</span>
        </div>
      )}

      {selfSeat && !isBlind && !webglFallback && (
        <div className="touch-look-bar">
          <button type="button" className="touch-look-btn" onClick={onLookLeft}>
            ◀ 左看
          </button>
          <button type="button" className="touch-look-btn" onClick={onLookReset}>
            回正
          </button>
          <button type="button" className="touch-look-btn" onClick={onLookRight}>
            右看 ▶
          </button>
        </div>
      )}

      {isHandActive && selfSeat && !isBlind && !isDead && (
        <div className="mobile-hand-strip">
          <div className="mobile-hand-cards">
            {selfSeat.folded ? (
              <span className="hint-text">已弃牌</span>
            ) : selfSeat.holeCards && selfSeat.holeCards.length > 0 ? (
              selfSeat.holeCards.map((c) => <Card2D key={c.id} card={c} size="md" />)
            ) : (
              <span className="hint-text">待发牌</span>
            )}
          </div>
          <div className="mobile-hand-meta">
            <span className="chips-pill">筹码 <strong className="gold-text">{selfSeat.chips}</strong></span>
            <span className={`mobile-turn-badge ${isMyTurn ? 'is-my-turn' : ''}`}>
              {isMyTurn
                ? turnSecLeft !== null
                  ? `轮到你 · ${turnSecLeft}s`
                  : '轮到你行动'
                : selfSeat.folded
                ? '本手已弃牌'
                : selfSeat.allIn
                ? '已全下'
                : turnSecLeft !== null
                ? `等待 #${(view.currentTurnSeatIndex ?? 0) + 1} · ${turnSecLeft}s`
                : `等待 #${(view.currentTurnSeatIndex ?? 0) + 1} 号`}
            </span>
          </div>
        </div>
      )}

      <div className="action-bar">
        {isHandActive && isMyTurn && turnSecLeft !== null && (
          <div className="turn-progress-track" aria-hidden="true">
            <div
              className={`turn-progress-fill ${turnUrgencyClass}`}
              style={{ width: `${turnPct}%` }}
            />
          </div>
        )}
        {isWaiting ? (
          <div className="dock-row">
            {view.handNumber > 0 &&
              view.lastShowdown &&
              view.lastShowdown.reason === 'LAST_STANDING' &&
              seatedPlayers.length < 2 &&
              view.lastShowdown.winners[0] && (
                <span className="interrupted-pill">
                  上局已中断：#{view.lastShowdown.winners[0].seatIndex + 1}{' '}
                  {view.lastShowdown.winners[0].name} 赢得底池{' '}
                  {view.lastShowdown.winners[0].amount} · 等待玩家入座
                </span>
              )}
            {autoDealSec !== null && (
              <span className="autodeal-pill">
                人齐！荷官 {autoDealSec} 秒后自动发牌…
              </span>
            )}
            {!selfSeat ? (
              <span className="hint-text">正在分配座位并入座…（若满员请等待空位）</span>
            ) : (
              <>
                <span className="brand-seat-pill">座位 #{selfSeat.seatIndex + 1}</span>
                <span className="chips-pill">筹码 <strong className="gold-text">{selfSeat.chips}</strong></span>
                {!isDead && (
                  <button
                    className={`btn ${selfSeat.ready ? 'btn-secondary' : 'btn-primary'}`}
                    onClick={onToggleReady}
                  >
                    {selfSeat.ready ? '取消准备' : '准备'}
                  </button>
                )}
                {!isDead && (
                  <>
                    <button className="btn btn-secondary btn-sm" onClick={onOpenAppearance}>
                      换装
                    </button>
                    <button className="btn btn-interact btn-sm" onClick={onOpenInteract}>
                      互动 / 点酒
                    </button>
                  </>
                )}
                {nextEx && (
                  <button
                    className={`btn btn-sm ${nextEx.willCauseBlind ? 'btn-danger' : 'btn-exchange'}`}
                    onClick={handleExchangeClick}
                  >
                    洗切{nextEx.label}换 +{nextEx.chips}
                  </button>
                )}
                {redeemCount > 0 && (
                  <button className="btn btn-redeem btn-sm" onClick={onOpenRedeem}>
                    赎回部位 ({redeemCount})
                  </button>
                )}
              </>
            )}

            {canManageBots && !view.isHost && (
              <>
                <button className="btn btn-add-ai btn-sm" onClick={onAddBot} disabled={seatedPlayers.length >= 10}>
                  + 添加 AI
                </button>
                {botCount > 0 && (
                  <>
                    {onShuffleBots && (
                      <button className="btn btn-secondary btn-sm" onClick={onShuffleBots}>
                        换 AI
                      </button>
                    )}
                    <button className="btn btn-ghost btn-sm" onClick={onRemoveLastBot}>
                      - 移除 AI
                    </button>
                  </>
                )}
              </>
            )}

            {view.isHost && (
              <div className="host-controls">
                <label className="waiting-chips-select" title="开局前可随时调整所有玩家初始筹码">
                  初始筹码
                  <select
                    value={String(view.config.startingChips)}
                    onChange={(e) => onUpdateConfig({ startingChips: Number(e.target.value) })}
                  >
                    {[500, 1000, 2000, 5000, 10000].map((v) => (
                      <option key={v} value={String(v)}>{v}</option>
                    ))}
                    {![500, 1000, 2000, 5000, 10000].includes(view.config.startingChips) && (
                      <option value={String(view.config.startingChips)}>
                        {view.config.startingChips}
                      </option>
                    )}
                  </select>
                </label>
                <button className="btn btn-add-ai btn-sm" onClick={onAddBot} disabled={seatedPlayers.length >= 10}>
                  + 添加 AI
                </button>
                {botCount > 0 && (
                  <>
                    {onShuffleBots && (
                      <button className="btn btn-secondary btn-sm" onClick={onShuffleBots}>
                        换 AI
                      </button>
                    )}
                    <button className="btn btn-ghost btn-sm" onClick={onRemoveLastBot}>
                      - 移除 AI
                    </button>
                  </>
                )}
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => setShowHostSettings((v) => !v)}
                >
                  设置
                </button>
                <button className="btn btn-gold" onClick={handleStartClick}>
                  开始对局 ({seatedPlayers.length}人)
                </button>
              </div>
            )}
          </div>
        ) : isShowdown ? (
          <div className="dock-row">
            {selfSeat && isDead && <span className="dead-badge">已无部位可换 · 阵亡</span>}
            {selfSeat && !isDead && selfSeat.chips === 0 && nextEx && (
              <span className="bust-cut-hint">筹码归零！请洗切部位换本金</span>
            )}
            {nextEx && (
              <button
                className={`btn btn-sm ${
                  selfSeat && selfSeat.chips === 0
                    ? 'btn-danger'
                    : nextEx.willCauseBlind
                    ? 'btn-danger'
                    : 'btn-exchange'
                }`}
                onClick={handleExchangeClick}
              >
                洗切{nextEx.label}换 +{nextEx.chips}
              </button>
            )}
            {redeemCount > 0 && (
              <button className="btn btn-redeem btn-sm" onClick={onOpenRedeem}>
                赎回部位 ({redeemCount})
              </button>
            )}
            {selfSeat && !isDead && (
              <button className="btn btn-interact btn-sm" onClick={onOpenInteract}>
                互动 / 点酒
              </button>
            )}
            {canManageBots && (
              <>
                <button className="btn btn-add-ai btn-sm" onClick={onAddBot} disabled={seatedPlayers.length >= 10}>
                  + 添加 AI
                </button>
                {botCount > 0 && (
                  <>
                    {onShuffleBots && (
                      <button className="btn btn-secondary btn-sm" onClick={onShuffleBots}>
                        换 AI
                      </button>
                    )}
                    <button className="btn btn-ghost btn-sm" onClick={onRemoveLastBot}>
                      - 移除 AI
                    </button>
                  </>
                )}
              </>
            )}
            {canObject && (
              <button className="btn btn-danger" onClick={onOpenObjection}>
                异议！指认出千
              </button>
            )}
            {autoDealSec !== null ? (
              <span className="autodeal-pill">
                荷官 {autoDealSec} 秒后自动发下一手…
              </span>
            ) : (
              <span className="hint-text">等待玩家洗切部位或新玩家入座后自动发牌…</span>
            )}
          </div>
        ) : (
          <div className="dock-row dock-active">
            <div className="dock-left-group">
              {selfSeat && (
                <>
                  <div className="chips-pill">筹码 <strong className="gold-text">{selfSeat.chips}</strong></div>
                  {!isBlind && !isDead && selfSeat.holeCards && selfSeat.holeCards.length > 0 && !selfSeat.folded && (
                    <div className="self-cards-2d">
                      {selfSeat.holeCards.map((c) => <Card2D key={c.id} card={c} size="sm" />)}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="dock-center-group">
              {isMyTurn ? (
                <>
                  {turnSecLeft !== null && (
                    <span className={`turn-timer-pill ${turnUrgencyClass}`}>
                      出牌 {turnSecLeft}s
                    </span>
                  )}
                  <button className="btn btn-ghost" onClick={() => onBetAction('FOLD')}>
                    弃牌
                  </button>
                  {toCall === 0 ? (
                    <button className="btn btn-secondary" onClick={() => onBetAction('CHECK')}>
                      过牌
                    </button>
                  ) : (
                    <button className="btn btn-secondary" onClick={() => onBetAction('CALL')}>
                      跟注 {Math.min(toCall, selfSeat!.chips)}
                    </button>
                  )}

                  {maxRaiseTo > view.currentBet && (
                    <div className="raise-widget">
                      <div className="pot-preset-row">
                        {potPresets.map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            className={`pot-preset-btn ${raiseVal === preset.val ? 'is-selected' : ''}`}
                            title={`底池 ${preset.label} → ${preset.val}`}
                            onClick={() => setRaiseVal(preset.val)}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      <input
                        type="range"
                        min={legalMinRaise}
                        max={maxRaiseTo}
                        step={Math.max(1, view.config.smallBlind)}
                        value={raiseVal}
                        onChange={(e) => setRaiseVal(Number(e.target.value))}
                      />
                      <button
                        className="btn btn-primary"
                        onClick={() => onBetAction('RAISE', raiseVal)}
                      >
                        {view.currentBet === 0 ? '下注' : '加注'} {raiseVal}
                      </button>
                    </div>
                  )}

                  <button
                    className="btn btn-gold btn-sm"
                    onClick={() => onBetAction('ALL_IN')}
                  >
                    全下
                  </button>
                </>
              ) : selfSeat ? (
                <span className="hint-text">
                  {isDead
                    ? '你已阵亡 · 观战中'
                    : selfSeat.folded
                    ? '已弃牌，可拖动观察'
                    : selfSeat.allIn
                    ? '已全下，等待摊牌'
                    : `等待 #${(view.currentTurnSeatIndex ?? 0) + 1} 号行动${turnSecLeft !== null ? `（${turnSecLeft}s）` : ''}`}
                </span>
              ) : (
                <span className="hint-text">观战中</span>
              )}
            </div>

            <div className="dock-right-group">
              {nextEx && (
                <button
                  className={`btn btn-sm ${nextEx.willCauseBlind ? 'btn-danger' : 'btn-exchange'}`}
                  onClick={handleExchangeClick}
                >
                  洗切{nextEx.label}换 +{nextEx.chips}
                </button>
              )}
              {redeemCount > 0 && (
                <button className="btn btn-redeem btn-sm" onClick={onOpenRedeem}>
                  赎回 ({redeemCount})
                </button>
              )}
              {view.config.allowCheating && selfSeat && !isDead && !selfSeat.folded && (
                <>
                  <button
                    className="btn btn-cheat btn-sm"
                    disabled={!canSwapCheat}
                    onClick={onOpenSwapQte}
                  >
                    暗中换牌
                  </button>
                  <button
                    className="btn btn-cheat btn-sm"
                    disabled={
                      !hasSpecifyPending &&
                      (!canBribeCheat || selfSeat.chips < Math.min(view.config.bigBlind, Math.max(1, selfSeat.chips)))
                    }
                    onClick={onOpenBribeQte}
                  >
                    {hasSpecifyPending ? '指定发牌' : '贿赂荷官'}
                  </button>
                </>
              )}
              {selfSeat && !isDead && (
                <>
                  <button className="btn btn-interact btn-sm" onClick={onOpenInteract}>
                    互动 / 点酒
                  </button>
                  <button
                    className="btn btn-danger"
                    disabled={!canObject}
                    onClick={onOpenObjection}
                  >
                    异议！
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        {showHostSettings && view.isHost && isWaiting && (
          <div className="host-settings-popover">
            <label>
              初始筹码
              <input
                type="number"
                min={100}
                max={100000}
                step={100}
                value={view.config.startingChips}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 100) {
                    onUpdateConfig({ startingChips: n });
                  }
                }}
              />
            </label>
            <label>
              小盲 / 大盲
              <div className="inline-inputs">
                <input
                  type="number"
                  min={1}
                  defaultValue={view.config.smallBlind}
                  onBlur={(e) => onUpdateConfig({ smallBlind: Number(e.target.value) })}
                />
                <span>/</span>
                <input
                  type="number"
                  min={2}
                  defaultValue={view.config.bigBlind}
                  onBlur={(e) => onUpdateConfig({ bigBlind: Number(e.target.value) })}
                />
              </div>
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={view.config.allowCheating}
                onChange={(e) => onUpdateConfig({ allowCheating: e.target.checked })}
              />
              允许玩家出千 (QTE)
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={view.config.autoDeal}
                onChange={(e) => onUpdateConfig({ autoDeal: e.target.checked })}
              />
              人齐荷官自动发牌
            </label>
            <label>
              出牌限时
              <select
                value={String(view.config.turnTimeoutSeconds)}
                onChange={(e) => onUpdateConfig({ turnTimeoutSeconds: Number(e.target.value) })}
              >
                <option value="0">不限时</option>
                {[15, 20, 30, 45, 60, 90].map((v) => (
                  <option key={v} value={String(v)}>{v} 秒</option>
                ))}
              </select>
            </label>
            <label>
              AI 抓出千等级
              <select
                value={view.config.aiCatchLevel || 'medium'}
                onChange={(e) =>
                  onUpdateConfig({ aiCatchLevel: e.target.value as AiCatchLevel })
                }
              >
                <option value="low">低等级</option>
                <option value="medium">中等级</option>
                <option value="high">高等级</option>
              </select>
            </label>
            <label>
              带入赢余上限
              <select
                value={String(view.config.maxCarryoverRatio ?? 0.5)}
                onChange={(e) =>
                  onUpdateConfig({ maxCarryoverRatio: Number(e.target.value) })
                }
              >
                <option value="0">禁止带入</option>
                <option value="0.25">最多 25%</option>
                <option value="0.5">最多 50%</option>
                <option value="1">最多 100%</option>
              </select>
            </label>
          </div>
        )}
      </div>

      {showForceStartModal && (
        <div className="modal-backdrop" onClick={() => setShowForceStartModal(false)}>
          <div className="modal-card modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>强行开启对局？</h2>
              <button className="modal-close" onClick={() => setShowForceStartModal(false)}>×</button>
            </div>
            <p className="modal-desc">
              以下玩家尚未点击「准备」：
              <br />
              <strong>
                {unreadyHumans.map((p) => `#${p!.seatIndex + 1} ${p!.name}`).join('、')}
              </strong>
              <br />
              确认后将把上述玩家自动置为就绪并立刻开局。
            </p>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setShowForceStartModal(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn btn-gold"
                onClick={() => {
                  setShowForceStartModal(false);
                  onStartGame(true);
                }}
              >
                确认强行开启
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

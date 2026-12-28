import React from 'react';
import type { Card } from '../engine/types.js';
import { formatRank, formatSuit, isRedSuit } from '../engine/pokerEval.js';

interface Card2DProps {
  card: Card;
  size?: 'sm' | 'md' | 'lg';
  selected?: boolean;
  onClick?: () => void;
  className?: string;
}

export const Card2D: React.FC<Card2DProps> = ({
  card,
  size = 'md',
  selected = false,
  onClick,
  className = '',
}) => {
  const red = isRedSuit(card.suit);
  return (
    <div
      className={`card2d card2d-${size} ${red ? 'card2d-red' : 'card2d-black'} ${selected ? 'card2d-selected' : ''} ${onClick ? 'card2d-clickable' : ''} ${className}`}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
    >
      <div className="card2d-corner">
        <span className="card2d-rank">{formatRank(card.rank)}</span>
        <span className="card2d-suit-sm">{formatSuit(card.suit)}</span>
      </div>
      <div className="card2d-center">{formatSuit(card.suit)}</div>
    </div>
  );
};

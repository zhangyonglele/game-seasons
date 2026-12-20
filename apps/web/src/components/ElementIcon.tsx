import type { CardEffectTiming, ElementType } from '@seasons/game-data';
import { memo } from 'react';
import { ELEMENT_LABELS } from '../data/cardTexts';

interface ElementIconProps {
  element: ElementType;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}

const SIZE_MAP = {
  xs: 'w-4 h-4 text-[10px]',
  sm: 'w-5 h-5 text-[11px]',
  md: 'w-6 h-6 text-xs',
  lg: 'w-8 h-8 text-sm',
};

export const ElementIcon = memo(function ElementIcon({
  element,
  size = 'md',
  showLabel = false,
}: ElementIconProps) {
  const meta = ELEMENT_LABELS[element];
  return (
    <span
      className={`inline-flex items-center justify-center rounded-full border font-bold select-none ${meta.bg} ${meta.border} ${meta.color} ${showLabel ? 'px-2 py-0.5 gap-1 text-xs' : SIZE_MAP[size]}`}
      title={`${meta.zh}能量`}
    >
      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true">
        {element === 'water' && (
          <path d="M12 2.5C12 2.5 5.5 10.2 5.5 14.8C5.5 18.5 8.4 21.5 12 21.5C15.6 21.5 18.5 18.5 18.5 14.8C18.5 10.2 12 2.5 12 2.5Z" />
        )}
        {element === 'earth' && (
          <path d="M6.2 7.8L10.6 5.4L14.6 8L11.2 10.2ZM5.2 9.1L10.6 11.5L9.5 18.2L3.8 18.2L3.2 13.6ZM12 11.7L15.4 9.5L16.2 13.5L14.2 18.2L10.9 18.2ZM17.2 14.5L19.7 13.3L21 15.9L20.1 18.2L15.8 18.2Z" />
        )}
        {element === 'fire' && (
          <path d="M12.7 2.4C12.7 2.4 16.5 6.1 16.5 10.2C16.5 11.4 16 12.5 15.2 13.3C15.6 12.1 15.3 10.7 14.5 9.8C14.5 9.8 14.2 12.3 12.4 13.7C11.4 14.5 11.2 16 12 17C10.5 16.4 9.7 14.8 10.2 13.2C8.3 14.5 7.5 16.8 8.3 18.8C9.2 20.8 11.3 21.8 13.5 21.5C16.8 21.1 19 18 19 14.4C19 9.5 15.5 5 12.7 2.4Z" />
        )}
        {element === 'air' && (
          <path d="M4 9H15.5C17.2 9 18.5 7.7 18.5 6C18.5 4.3 17.2 3 15.5 3C14 3 12.8 4 12.5 5.4H14.6C14.8 5 15.1 4.8 15.5 4.8C16.2 4.8 16.7 5.3 16.7 6C16.7 6.7 16.2 7.2 15.5 7.2H4V9ZM4 13H18C19.7 13 21 14.3 21 16C21 17.7 19.7 19 18 19C16.5 19 15.3 18 15 16.6H17.1C17.3 17 17.6 17.2 18 17.2C18.7 17.2 19.2 16.7 19.2 16C19.2 15.3 18.7 14.8 18 14.8H4V13ZM4 17H11.5C12.9 17 14 18.1 14 19.5C14 20.9 12.9 22 11.5 22C10.3 22 9.3 21.2 9.1 20.1H11C11.1 20.3 11.3 20.4 11.5 20.4C12 20.4 12.4 20 12.4 19.5C12.4 19 12 18.6 11.5 18.6H4V17Z" />
        )}
      </svg>
      {showLabel && <span>{meta.zh}</span>}
    </span>
  );
});

export const CrystalBadge = memo(function CrystalBadge({
  value,
  size = 'sm',
}: {
  value: number;
  size?: 'xs' | 'sm' | 'md';
}) {
  const cls =
    size === 'xs'
      ? 'text-[10px] px-1.5 py-0.5'
      : size === 'sm'
        ? 'text-xs px-2 py-0.5'
        : 'text-sm px-2.5 py-1';
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full bg-gradient-to-b from-fuchsia-500/28 to-purple-950/55 border border-fuchsia-300/50 text-fuchsia-100 font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] ${cls}`}
      title="水晶"
    >
      <svg viewBox="0 0 24 24" className="w-3 h-3 fill-fuchsia-300 shrink-0" aria-hidden="true">
        <path d="M12 2L4 9.5L12 22L20 9.5L12 2ZM12 5.3L16.8 9.7L12 17.7L7.2 9.7L12 5.3Z" />
      </svg>
      <span>{value}</span>
    </span>
  );
});

export const TimingBadge = memo(function TimingBadge({ timing }: { timing: CardEffectTiming }) {
  const map: Record<CardEffectTiming, { symbol: string; label: string; cls: string }> = {
    SUMMON: { symbol: '⚡', label: '入场', cls: 'bg-yellow-500/20 text-yellow-200 border-yellow-400/40' },
    ACTIVATE: { symbol: '⚙', label: '激活', cls: 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40' },
    ONGOING: { symbol: '∞', label: '常时', cls: 'bg-indigo-500/20 text-indigo-200 border-indigo-400/40' },
    END_GAME: { symbol: '⌛', label: '终局', cls: 'bg-pink-500/20 text-pink-200 border-pink-400/40' },
    PRELUDE: { symbol: '✦', label: '序章', cls: 'bg-amber-500/20 text-amber-200 border-amber-400/40' },
    NONE: { symbol: '◆', label: '纯分', cls: 'bg-slate-600/30 text-slate-300 border-slate-500/40' },
  };
  const info = map[timing];
  return (
    <span
      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium border ${info.cls}`}
      title={info.label}
    >
      <span>{info.symbol}</span>
      <span>{info.label}</span>
    </span>
  );
});

export const PipsView = memo(function PipsView({ pips }: { pips: 1 | 2 | 3 }) {
  return (
    <span className="inline-flex items-center gap-0.5" title={`时间推进 ${pips} 格`}>
      {Array.from({ length: pips }, (_, i) => (
        <span key={i} className="w-1.5 h-1.5 rounded-full bg-slate-950 ring-1 ring-white/70" />
      ))}
    </span>
  );
});

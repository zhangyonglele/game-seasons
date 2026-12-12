import type { Season } from '@seasons/game-data';
import { memo } from 'react';

interface CardBackViewProps {
  season?: Season;
  /** 'deck' 用于侧边卡兜内竖立牌背，'full' 用于飞行中与标准 PowerCard 同尺寸翻面，'mini' 用于暗置弃牌袋 */
  variant?: 'deck' | 'full' | 'mini';
  /** 高亮可抽状态光晕 */
  glowing?: boolean;
  className?: string;
}

const SEASON_CREST_ACCENT: Record<
  Season,
  {
    coreGlow: string;
    ringStroke: string;
    shimmer: string;
  }
> = {
  winter: {
    coreGlow: 'rgba(56, 189, 248, 0.34)',
    ringStroke: '#7dd3fc',
    shimmer: 'from-sky-400/20 via-indigo-300/10 to-amber-300/20',
  },
  spring: {
    coreGlow: 'rgba(52, 211, 153, 0.34)',
    ringStroke: '#6ee7b7',
    shimmer: 'from-emerald-400/20 via-teal-300/10 to-amber-300/20',
  },
  summer: {
    coreGlow: 'rgba(251, 191, 36, 0.36)',
    ringStroke: '#fcd34d',
    shimmer: 'from-amber-400/25 via-yellow-200/10 to-orange-400/20',
  },
  autumn: {
    coreGlow: 'rgba(251, 113, 133, 0.34)',
    ringStroke: '#fda4af',
    shimmer: 'from-rose-400/20 via-amber-300/10 to-purple-400/20',
  },
};

/**
 * 《四季物语》奥术力量卡统一卡背组件：
 * 深暮蓝紫魔典羊皮质感 + 鎏金双边框 + 中央四季元素星盘纹章。
 */
export const CardBackView = memo(function CardBackView({
  season = 'winter',
  variant = 'full',
  glowing = false,
  className = '',
}: CardBackViewProps) {
  const accent = SEASON_CREST_ACCENT[season];

  const sizeClass =
    variant === 'full'
      ? 'w-[156px] h-[182px] rounded-xl p-1.5'
      : variant === 'deck'
        ? 'w-[84px] h-[126px] rounded-lg p-1'
        : 'w-[58px] h-[82px] rounded-md p-0.5';

  return (
    <div
      className={`relative overflow-hidden select-none border-2 border-amber-300/70 bg-gradient-to-b from-indigo-950 via-slate-900 to-violet-950 shadow-xl ${sizeClass} ${
        glowing ? 'ring-2 ring-amber-300/80 shadow-amber-400/35' : ''
      } ${className}`}
      style={{
        backgroundImage: `radial-gradient(circle at 50% 44%, ${accent.coreGlow} 0%, rgba(30, 27, 75, 0.92) 48%, rgba(15, 23, 42, 0.98) 100%)`,
      }}
    >
      {/* 内层鎏金细框 */}
      <div className="relative w-full h-full rounded-[7px] border border-amber-400/45 flex flex-col items-center justify-center overflow-hidden">
        {/* 微妙斜向光泽 */}
        <div
          className={`pointer-events-none absolute inset-0 bg-gradient-to-tr ${accent.shimmer} opacity-70`}
        />

        {/* 四角星芒装饰 */}
        {variant !== 'mini' && (
          <>
            <span className="absolute top-1 left-1.5 text-[7px] text-amber-300/75 leading-none">✦</span>
            <span className="absolute top-1 right-1.5 text-[7px] text-amber-300/75 leading-none">✦</span>
            <span className="absolute bottom-1 left-1.5 text-[7px] text-amber-300/75 leading-none">✦</span>
            <span className="absolute bottom-1 right-1.5 text-[7px] text-amber-300/75 leading-none">✦</span>
          </>
        )}

        {/* 中央四季星盘纹章 SVG */}
        <svg
          viewBox="0 0 100 120"
          className={variant === 'mini' ? 'w-9 h-11 opacity-90' : variant === 'deck' ? 'w-14 h-20' : 'w-24 h-28'}
          fill="none"
          aria-hidden="true"
        >
          {/* 外圈星轨 */}
          <circle cx="50" cy="60" r="34" stroke="rgba(251,191,36,0.45)" strokeWidth="1.2" strokeDasharray="3 3" />
          <circle cx="50" cy="60" r="26" stroke={accent.ringStroke} strokeOpacity="0.55" strokeWidth="1.2" />

          {/* 八芒罗盘 */}
          <path
            d="M50 18 L55 52 L84 60 L55 68 L50 102 L45 68 L16 60 L45 52 Z"
            fill="rgba(251, 191, 36, 0.16)"
            stroke="rgba(253, 224, 71, 0.78)"
            strokeWidth="1.2"
          />
          <path
            d="M27 37 L50 53 L73 37 L57 60 L73 83 L50 67 L27 83 L43 60 Z"
            fill="rgba(167, 139, 250, 0.15)"
            stroke="rgba(251, 191, 36, 0.45)"
            strokeWidth="0.9"
          />

          {/* 四季宝石节点（冬蓝、春绿、夏金、秋绯） */}
          <circle cx="50" cy="26" r="3.4" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="0.8" />
          <circle cx="76" cy="60" r="3.4" fill="#34d399" stroke="#d1fae5" strokeWidth="0.8" />
          <circle cx="50" cy="94" r="3.4" fill="#fbbf24" stroke="#fef3c7" strokeWidth="0.8" />
          <circle cx="24" cy="60" r="3.4" fill="#fb7185" stroke="#ffe4e6" strokeWidth="0.8" />

          {/* 中央宝石核心 */}
          <polygon
            points="50,49 59,60 50,71 41,60"
            fill="rgba(253, 224, 71, 0.82)"
            stroke="#fffbeb"
            strokeWidth="1"
          />
        </svg>

        {variant === 'full' && (
          <div className="absolute bottom-2 inset-x-0 text-center text-[8px] font-bold tracking-[0.26em] text-amber-200/75 uppercase">
            SEASONS
          </div>
        )}
      </div>
    </div>
  );
});

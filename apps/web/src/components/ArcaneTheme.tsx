import type { Season } from '@seasons/game-data';
import { memo } from 'react';

export interface SeasonChromeTheme {
  /** 顶栏/主框架金属微光描边色 */
  trimColor: string;
  /** 战场四角雕花线色 */
  filigreeColor: string;
  /** 顶栏底边渐变线 */
  headerLine: string;
  /** 棋盘标签底色与边框 */
  plaqueBg: string;
  /** 季节徽章高亮色 */
  accentText: string;
  /** 顺位轨/边缘微光 */
  railTint: string;
}

export const SEASON_CHROME_THEMES: Record<Season, SeasonChromeTheme> = {
  winter: {
    trimColor: 'rgba(125, 211, 252, 0.34)',
    filigreeColor: 'rgba(125, 211, 252, 0.42)',
    headerLine:
      'linear-gradient(90deg, rgba(14,165,233,0.08) 0%, rgba(125,211,252,0.55) 35%, rgba(251,191,36,0.45) 50%, rgba(125,211,252,0.55) 65%, rgba(14,165,233,0.08) 100%)',
    plaqueBg: 'from-slate-950/88 via-sky-950/65 to-slate-950/88 border-sky-300/35',
    accentText: 'text-sky-200',
    railTint: 'from-sky-950/45 via-slate-950/55 to-slate-950/70',
  },
  spring: {
    trimColor: 'rgba(110, 231, 183, 0.34)',
    filigreeColor: 'rgba(110, 231, 183, 0.42)',
    headerLine:
      'linear-gradient(90deg, rgba(16,185,129,0.08) 0%, rgba(110,231,183,0.55) 35%, rgba(251,191,36,0.45) 50%, rgba(110,231,183,0.55) 65%, rgba(16,185,129,0.08) 100%)',
    plaqueBg: 'from-slate-950/88 via-emerald-950/65 to-slate-950/88 border-emerald-300/35',
    accentText: 'text-emerald-200',
    railTint: 'from-emerald-950/45 via-slate-950/55 to-slate-950/70',
  },
  summer: {
    trimColor: 'rgba(252, 211, 77, 0.36)',
    filigreeColor: 'rgba(252, 211, 77, 0.44)',
    headerLine:
      'linear-gradient(90deg, rgba(245,158,11,0.08) 0%, rgba(252,211,77,0.58) 35%, rgba(251,146,60,0.5) 50%, rgba(252,211,77,0.58) 65%, rgba(245,158,11,0.08) 100%)',
    plaqueBg: 'from-slate-950/88 via-amber-950/65 to-slate-950/88 border-amber-300/35',
    accentText: 'text-amber-200',
    railTint: 'from-amber-950/40 via-slate-950/55 to-slate-950/70',
  },
  autumn: {
    trimColor: 'rgba(253, 164, 175, 0.35)',
    filigreeColor: 'rgba(253, 164, 175, 0.44)',
    headerLine:
      'linear-gradient(90deg, rgba(244,63,94,0.08) 0%, rgba(253,164,175,0.55) 35%, rgba(251,191,36,0.45) 50%, rgba(253,164,175,0.55) 65%, rgba(244,63,94,0.08) 100%)',
    plaqueBg: 'from-slate-950/88 via-rose-950/65 to-slate-950/88 border-rose-300/35',
    accentText: 'text-rose-200',
    railTint: 'from-rose-950/40 via-slate-950/55 to-slate-950/70',
  },
};

export interface PlayerBoardTheme {
  /** 法师牌板主背景渐变 */
  surfaceBg: string;
  /** 常规边框 */
  borderCls: string;
  /** 顶部纹章色带 */
  crestBand: string;
  /** 角落雕花色 */
  filigreeColor: string;
  /** 徽章主色 */
  medallionBg: string;
  /** 徽章光晕 */
  medallionRing: string;
  /** 家族称号（中文） */
  houseZh: string;
}

export const PLAYER_BOARD_THEMES: Record<string, PlayerBoardTheme> = {
  blue: {
    surfaceBg:
      'linear-gradient(160deg, rgba(14, 34, 62, 0.94) 0%, rgba(12, 20, 38, 0.96) 52%, rgba(7, 12, 25, 0.98) 100%)',
    borderCls: 'border-sky-400/35',
    crestBand: 'from-sky-400/80 via-cyan-200/75 to-indigo-400/70',
    filigreeColor: 'rgba(125, 211, 252, 0.42)',
    medallionBg: 'from-sky-300 via-sky-500 to-blue-700',
    medallionRing: 'ring-sky-300/60 shadow-[0_0_8px_rgba(56,189,248,0.55)]',
    houseZh: '苍穹秘社',
  },
  green: {
    surfaceBg:
      'linear-gradient(160deg, rgba(11, 44, 35, 0.94) 0%, rgba(10, 24, 24, 0.96) 52%, rgba(6, 14, 18, 0.98) 100%)',
    borderCls: 'border-emerald-400/35',
    crestBand: 'from-emerald-400/80 via-teal-200/75 to-green-500/70',
    filigreeColor: 'rgba(110, 231, 183, 0.42)',
    medallionBg: 'from-emerald-300 via-emerald-500 to-teal-700',
    medallionRing: 'ring-emerald-300/60 shadow-[0_0_8px_rgba(52,211,153,0.55)]',
    houseZh: '翠林秘社',
  },
  yellow: {
    surfaceBg:
      'linear-gradient(160deg, rgba(52, 34, 12, 0.94) 0%, rgba(28, 20, 14, 0.96) 52%, rgba(14, 11, 12, 0.98) 100%)',
    borderCls: 'border-amber-400/40',
    crestBand: 'from-amber-400/85 via-yellow-200/80 to-orange-400/70',
    filigreeColor: 'rgba(252, 211, 77, 0.46)',
    medallionBg: 'from-yellow-200 via-amber-400 to-orange-600',
    medallionRing: 'ring-amber-200/65 shadow-[0_0_8px_rgba(251,191,36,0.55)]',
    houseZh: '曜金秘社',
  },
  red: {
    surfaceBg:
      'linear-gradient(160deg, rgba(56, 16, 28, 0.94) 0%, rgba(28, 14, 24, 0.96) 52%, rgba(14, 9, 18, 0.98) 100%)',
    borderCls: 'border-rose-400/38',
    crestBand: 'from-rose-400/85 via-pink-200/75 to-red-500/70',
    filigreeColor: 'rgba(253, 164, 175, 0.44)',
    medallionBg: 'from-rose-300 via-rose-500 to-red-700',
    medallionRing: 'ring-rose-300/60 shadow-[0_0_8px_rgba(251,113,133,0.55)]',
    houseZh: '绯焰秘社',
  },
};

export function getPlayerBoardTheme(color: string): PlayerBoardTheme {
  return PLAYER_BOARD_THEMES[color] ?? PLAYER_BOARD_THEMES.blue!;
}

/** 迷你四角奥术雕花框（用于个人游戏卡、对手卡、力量卡牌） */
export const ArcaneCornerFiligree = memo(function ArcaneCornerFiligree({
  color = 'rgba(251, 191, 36, 0.38)',
  size = 14,
  inset = 4,
}: {
  color?: string;
  size?: number;
  inset?: number;
}) {
  const cornerSvg = (
    <svg
      width={size}
      height={size}
      viewBox="0 0 18 18"
      fill="none"
      aria-hidden="true"
      className="block"
    >
      <path
        d="M1 12V3.5C1 2.12 2.12 1 3.5 1H12"
        stroke={color}
        strokeWidth="1.25"
        strokeLinecap="round"
      />
      <path d="M4.2 7.5V4.2H7.5" stroke={color} strokeWidth="0.9" strokeLinecap="round" opacity="0.7" />
      <circle cx="4.2" cy="4.2" r="1.05" fill={color} opacity="0.85" />
    </svg>
  );

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]" aria-hidden="true">
      <span className="absolute" style={{ top: inset, left: inset }}>
        {cornerSvg}
      </span>
      <span className="absolute -scale-x-100" style={{ top: inset, right: inset }}>
        {cornerSvg}
      </span>
      <span className="absolute -scale-y-100" style={{ bottom: inset, left: inset }}>
        {cornerSvg}
      </span>
      <span className="absolute -scale-x-100 -scale-y-100" style={{ bottom: inset, right: inset }}>
        {cornerSvg}
      </span>
    </div>
  );
});

/** 中央战场棋盘四角黄铜秘纹边框（随四季切换色调） */
export const BattlefieldCornerFrame = memo(function BattlefieldCornerFrame({
  season,
}: {
  season: Season;
}) {
  const theme = SEASON_CHROME_THEMES[season];
  const corner = (
    <svg width="34" height="34" viewBox="0 0 36 36" fill="none" aria-hidden="true">
      <path
        d="M2 26V7C2 4.24 4.24 2 7 2H26"
        stroke={theme.filigreeColor}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M6.5 19V9C6.5 7.62 7.62 6.5 9 6.5H19"
        stroke="rgba(251, 191, 36, 0.35)"
        strokeWidth="0.9"
        strokeLinecap="round"
      />
      <path
        d="M11 6.5L6.5 11"
        stroke={theme.filigreeColor}
        strokeWidth="0.9"
        strokeLinecap="round"
      />
      <polygon points="6.5,4.2 8.8,6.5 6.5,8.8 4.2,6.5" fill="rgba(251, 191, 36, 0.55)" />
    </svg>
  );

  return (
    <div className="pointer-events-none absolute inset-0 z-[1] overflow-hidden" aria-hidden="true">
      {/* 内嵌微光边框 */}
      <div
        className="absolute inset-2 rounded-2xl border transition-colors duration-700"
        style={{
          borderColor: theme.trimColor,
          boxShadow: 'inset 0 0 0 1px rgba(251, 191, 36, 0.08)',
        }}
      />
      <span className="absolute top-2.5 left-2.5 transition-opacity duration-700">{corner}</span>
      <span className="absolute top-2.5 right-2.5 -scale-x-100 transition-opacity duration-700">
        {corner}
      </span>
      <span className="absolute bottom-2.5 left-2.5 -scale-y-100 transition-opacity duration-700">
        {corner}
      </span>
      <span className="absolute bottom-2.5 right-2.5 -scale-x-100 -scale-y-100 transition-opacity duration-700">
        {corner}
      </span>
    </div>
  );
});

/** 玩家秘社金属徽章（替代纯色圆点） */
export const SorcererMedallion = memo(function SorcererMedallion({
  color,
  size = 'sm',
}: {
  color: string;
  size?: 'xs' | 'sm' | 'md';
}) {
  const theme = getPlayerBoardTheme(color);
  const dim =
    size === 'xs'
      ? 'w-2.5 h-2.5'
      : size === 'sm'
        ? 'w-3.5 h-3.5'
        : 'w-4 h-4';
  return (
    <span
      title={theme.houseZh}
      className={`relative inline-flex items-center justify-center rounded-full bg-gradient-to-br shrink-0 ring-1 ${dim} ${theme.medallionBg} ${theme.medallionRing}`}
    >
      <span className="w-[38%] h-[38%] rotate-45 bg-white/85 rounded-[1px]" aria-hidden="true" />
    </span>
  );
});

/** 四季微型纹章符号（用于顶栏年轮轨分季标记） */
export const SeasonGlyphIcon = memo(function SeasonGlyphIcon({
  season,
  className = 'w-3 h-3',
}: {
  season: Season;
  className?: string;
}) {
  if (season === 'winter') {
    return (
      <svg viewBox="0 0 16 16" className={`${className} text-sky-300 shrink-0`} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
        <path d="M8 1.5V14.5M1.5 8H14.5M3.4 3.4L12.6 12.6M12.6 3.4L3.4 12.6" />
        <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (season === 'spring') {
    return (
      <svg viewBox="0 0 16 16" className={`${className} text-emerald-300 shrink-0`} fill="currentColor" aria-hidden="true">
        <path d="M13.5 2.5C8.5 2.5 4.2 5.2 3.2 10.6C3 11.7 3.8 12.7 4.9 12.6C10.3 12 13.5 7.7 13.5 2.5Z" opacity="0.9" />
        <path d="M2.5 13.5L8.2 7.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (season === 'summer') {
    return (
      <svg viewBox="0 0 16 16" className={`${className} text-amber-300 shrink-0`} fill="currentColor" aria-hidden="true">
        <circle cx="8" cy="8" r="3.1" />
        <path d="M8 1.2V3.2M8 12.8V14.8M1.2 8H3.2M12.8 8H14.8M3.2 3.2L4.6 4.6M11.4 11.4L12.8 12.8M12.8 3.2L11.4 4.6M4.6 11.4L3.2 12.8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className={`${className} text-rose-300 shrink-0`} fill="currentColor" aria-hidden="true">
      <path d="M8 1.6L9.7 5.2L13.3 4.3L11.4 7.7L14 9.5L10.3 10.3L10.8 12.5L8.6 11.4V14.4H7.4V11.4L5.2 12.5L5.7 10.3L2 9.5L4.6 7.7L2.7 4.3L6.3 5.2L8 1.6Z" />
    </svg>
  );
});

/** 雕花渐变分隔线（用于卡牌标题下、面板分区） */
export const ArcaneDivider = memo(function ArcaneDivider({
  tone = 'gold',
  className = '',
}: {
  tone?: 'gold' | 'violet' | 'orange';
  className?: string;
}) {
  const grad =
    tone === 'violet'
      ? 'from-transparent via-violet-400/55 to-transparent'
      : tone === 'orange'
        ? 'from-transparent via-amber-400/55 to-transparent'
        : 'from-transparent via-amber-300/45 to-transparent';
  const gem =
    tone === 'violet'
      ? 'bg-violet-300/80'
      : tone === 'orange'
        ? 'bg-amber-300/80'
        : 'bg-amber-300/75';
  return (
    <div className={`flex items-center gap-1.5 ${className}`} aria-hidden="true">
      <span className={`h-px flex-1 bg-gradient-to-r ${grad}`} />
      <span className={`w-1 h-1 rotate-45 ${gem}`} />
      <span className={`h-px flex-1 bg-gradient-to-l ${grad}`} />
    </div>
  );
});

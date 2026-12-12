import {
  ELEMENTS_ORDER,
  getSeasonTransmutationChart,
  type Season,
} from '@seasons/game-data';
import { BookOpen, History, Sparkles } from 'lucide-react';
import { memo, useEffect, useMemo, useRef } from 'react';
import { SEASON_LABELS } from '../data/cardTexts';
import { playSeasonTransitionSound } from '../utils/vfxSound';
import { ElementIcon } from './ElementIcon';

export interface SeasonTransitionVfxItem {
  id: string;
  fromSeason: Season;
  toSeason: Season;
  fromYear: 1 | 2 | 3;
  toYear: 1 | 2 | 3;
  fromMonth?: number;
  toMonth?: number;
  steps?: number;
  source?: string;
  yearChanged: boolean;
  unlockedLibraryYear: 2 | 3 | null;
}

interface SeasonTransitionVfxLayerProps {
  transition: SeasonTransitionVfxItem | null;
  soundEnabled: boolean;
  onComplete: (id: string) => void;
}

interface SeasonVisualSpec {
  title: string;
  subtitle: string;
  en: string;
  primary: string;
  secondary: string;
  glowRgba: string;
  edgeRgba: string;
  veilGradient: string;
  cardBorder: string;
  cardBg: string;
  titleGradient: string;
  pillClass: string;
  wheelFill: string;
  wheelStroke: string;
}

const SEASON_VISUALS: Record<Season, SeasonVisualSpec> = {
  winter: {
    title: '冬霜降临',
    subtitle: '冰晶凝结 · 霜雪覆原',
    en: 'WINTER',
    primary: '#38bdf8',
    secondary: '#e0f2fe',
    glowRgba: 'rgba(56, 189, 248, 0.55)',
    edgeRgba: 'rgba(56, 189, 248, 0.24)',
    veilGradient:
      'radial-gradient(ellipse 75% 58% at 50% 24%, rgba(56, 189, 248, 0.28) 0%, rgba(14, 116, 144, 0.14) 48%, rgba(2, 6, 23, 0) 80%)',
    cardBorder: 'border-sky-300/75',
    cardBg: 'from-slate-950/96 via-sky-950/94 to-slate-950/96',
    titleGradient: 'from-sky-100 via-cyan-200 to-sky-300',
    pillClass: 'bg-sky-500/20 border-sky-300/50 text-sky-100',
    wheelFill: '#0ea5e9',
    wheelStroke: '#7dd3fc',
  },
  spring: {
    title: '春息苏醒',
    subtitle: '万象萌芽 · 碧风拂林',
    en: 'SPRING',
    primary: '#34d399',
    secondary: '#d1fae5',
    glowRgba: 'rgba(52, 211, 153, 0.52)',
    edgeRgba: 'rgba(52, 211, 153, 0.22)',
    veilGradient:
      'radial-gradient(ellipse 75% 58% at 50% 24%, rgba(52, 211, 153, 0.28) 0%, rgba(16, 185, 129, 0.13) 48%, rgba(2, 6, 23, 0) 80%)',
    cardBorder: 'border-emerald-300/75',
    cardBg: 'from-slate-950/96 via-emerald-950/94 to-slate-950/96',
    titleGradient: 'from-emerald-100 via-teal-200 to-emerald-300',
    pillClass: 'bg-emerald-500/20 border-emerald-300/50 text-emerald-100',
    wheelFill: '#10b981',
    wheelStroke: '#6ee7b7',
  },
  summer: {
    title: '盛夏炽辉',
    subtitle: '烈阳曜金 · 魔力沸涌',
    en: 'SUMMER',
    primary: '#fbbf24',
    secondary: '#fef3c7',
    glowRgba: 'rgba(251, 191, 36, 0.56)',
    edgeRgba: 'rgba(251, 191, 36, 0.24)',
    veilGradient:
      'radial-gradient(ellipse 75% 58% at 50% 24%, rgba(251, 191, 36, 0.3) 0%, rgba(234, 88, 12, 0.13) 48%, rgba(2, 6, 23, 0) 80%)',
    cardBorder: 'border-amber-300/75',
    cardBg: 'from-slate-950/96 via-amber-950/94 to-slate-950/96',
    titleGradient: 'from-amber-100 via-yellow-200 to-orange-300',
    pillClass: 'bg-amber-500/20 border-amber-300/55 text-amber-100',
    wheelFill: '#f59e0b',
    wheelStroke: '#fde68a',
  },
  autumn: {
    title: '秋枫流暮',
    subtitle: '红叶漫林 · 岁末收成',
    en: 'AUTUMN',
    primary: '#fb7185',
    secondary: '#ffe4e6',
    glowRgba: 'rgba(251, 113, 133, 0.55)',
    edgeRgba: 'rgba(244, 63, 94, 0.24)',
    veilGradient:
      'radial-gradient(ellipse 75% 58% at 50% 24%, rgba(251, 113, 133, 0.28) 0%, rgba(190, 18, 60, 0.14) 48%, rgba(2, 6, 23, 0) 80%)',
    cardBorder: 'border-rose-300/75',
    cardBg: 'from-slate-950/96 via-rose-950/94 to-slate-950/96',
    titleGradient: 'from-rose-100 via-orange-200 to-rose-300',
    pillClass: 'bg-rose-500/20 border-rose-300/50 text-rose-100',
    wheelFill: '#f43f5e',
    wheelStroke: '#fda4af',
  },
};

const SEASON_WHEEL_INDEX: Record<Season, number> = {
  winter: 0,
  spring: 1,
  summer: 2,
  autumn: 3,
};

/**
 * 计算四季罗盘从上一季转到目标季的起止旋转角度（使目标季准确停在 12 点钟指针处）。
 * 正向推进顺时针转动，时光之靴回溯则逆时针倒转。
 */
export function computeSeasonDialAngles(
  fromSeason: Season,
  toSeason: Season,
  isBackward: boolean,
): { fromDeg: number; toDeg: number } {
  const fromIdx = SEASON_WHEEL_INDEX[fromSeason];
  const toIdx = SEASON_WHEEL_INDEX[toSeason];
  const toDeg = toIdx * 90;

  if (fromIdx === toIdx) {
    return {
      fromDeg: isBackward ? toDeg + 360 : toDeg - 360,
      toDeg,
    };
  }

  let deltaSteps = (toIdx - fromIdx + 4) % 4;
  if (isBackward) {
    deltaSteps = deltaSteps - 4; // 转为负值（逆时针）
  }
  return {
    fromDeg: toDeg - deltaSteps * 90,
    toDeg,
  };
}

interface ParticleSpec {
  id: number;
  startX: number; // vw %
  startY: number; // vh %
  dx: number; // px
  dy: number; // px
  size: number; // px
  delayMs: number;
  durationMs: number;
  spinFrom: number;
  spinTo: number;
  variant: 0 | 1 | 2;
  opacity: number;
}

const PARTICLE_COUNT = 26;

/** 生成确定性、分布自然错落的四季氛围粒子轨迹 */
function buildParticles(season: Season, seedNonce: number): ParticleSpec[] {
  const list: ParticleSpec[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const h1 = ((i * 37 + seedNonce * 13 + 17) % 97) / 97;
    const h2 = ((i * 53 + seedNonce * 29 + 31) % 89) / 89;
    const h3 = ((i * 71 + seedNonce * 19 + 43) % 83) / 83;
    const variant = (i % 3) as 0 | 1 | 2;

    if (season === 'winter') {
      // 冬雪：自上而下轻盈斜飘，附带冰晶旋转
      list.push({
        id: i,
        startX: 4 + h1 * 92,
        startY: -8 + h2 * 38,
        dx: (h3 - 0.35) * 160,
        dy: 260 + h2 * 300,
        size: variant === 0 ? 18 : variant === 1 ? 13 : 9,
        delayMs: Math.round(h3 * 1050),
        durationMs: Math.round(2150 + h1 * 800),
        spinFrom: Math.round(h2 * 120),
        spinTo: Math.round(h2 * 120 + (i % 2 === 0 ? 160 : -160)),
        variant,
        opacity: 0.65 + h3 * 0.32,
      });
    } else if (season === 'spring') {
      // 春息：花瓣与新芽随微风自左下向右上拂掠
      list.push({
        id: i,
        startX: -4 + h1 * 88,
        startY: 22 + h2 * 76,
        dx: 140 + h3 * 240,
        dy: -(120 + h2 * 220),
        size: variant === 0 ? 17 : variant === 1 ? 13 : 10,
        delayMs: Math.round(h3 * 1000),
        durationMs: Math.round(2050 + h1 * 780),
        spinFrom: Math.round(-40 + h2 * 80),
        spinTo: Math.round(140 + h2 * 180),
        variant,
        opacity: 0.65 + h3 * 0.3,
      });
    } else if (season === 'summer') {
      // 盛夏：金色暖光尘与流萤缓缓升腾闪烁
      list.push({
        id: i,
        startX: 6 + h1 * 88,
        startY: 26 + h2 * 72,
        dx: (h3 - 0.5) * 110,
        dy: -(150 + h2 * 240),
        size: variant === 0 ? 16 : variant === 1 ? 11 : 7,
        delayMs: Math.round(h3 * 1000),
        durationMs: Math.round(1980 + h1 * 780),
        spinFrom: 0,
        spinTo: Math.round((i % 2 === 0 ? 1 : -1) * 90),
        variant,
        opacity: 0.7 + h3 * 0.28,
      });
    } else {
      // 秋枫：红叶与金枫斜掠翻飞飘落
      list.push({
        id: i,
        startX: 8 + h1 * 94,
        startY: -8 + h2 * 44,
        dx: -(130 + h3 * 220),
        dy: 220 + h2 * 280,
        size: variant === 0 ? 20 : variant === 1 ? 15 : 11,
        delayMs: Math.round(h3 * 1000),
        durationMs: Math.round(2100 + h1 * 800),
        spinFrom: Math.round(-60 + h2 * 120),
        spinTo: Math.round(180 + h3 * 220),
        variant,
        opacity: 0.68 + h3 * 0.3,
      });
    }
  }
  return list;
}

/** 季节粒子独立矢量图标 */
function SeasonParticleGlyph({
  season,
  variant,
  size,
}: {
  season: Season;
  variant: 0 | 1 | 2;
  size: number;
}) {
  if (season === 'winter') {
    if (variant === 2) {
      return (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <polygon points="8,1 14,8 8,15 2,8" fill="#e0f2fe" fillOpacity="0.9" />
        </svg>
      );
    }
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <g stroke={variant === 0 ? '#bae6fd' : '#7dd3fc'} strokeWidth="1.8" strokeLinecap="round">
          <line x1="12" y1="2" x2="12" y2="22" />
          <line x1="3.34" y1="7" x2="20.66" y2="17" />
          <line x1="20.66" y1="7" x2="3.34" y2="17" />
          <path d="M9.5 4.5L12 7L14.5 4.5" />
          <path d="M9.5 19.5L12 17L14.5 19.5" />
        </g>
        <circle cx="12" cy="12" r="2" fill="#f0f9ff" />
      </svg>
    );
  }

  if (season === 'spring') {
    const fill = variant === 0 ? '#6ee7b7' : variant === 1 ? '#fbcfe8' : '#a7f3d0';
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 3C16.5 6 19 10.5 17.5 16C15.5 20 11 21.5 8 19.5C5.5 17.8 5 13 7.5 8.5C9 5.8 10.5 4.2 12 3Z"
          fill={fill}
          fillOpacity="0.92"
        />
        <path
          d="M12 4.5C11.5 10 10.8 14.5 9.2 18.8"
          stroke="#ffffff"
          strokeOpacity="0.45"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (season === 'summer') {
    if (variant === 0) {
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path
            d="M12 1.5L14.2 9.8L22.5 12L14.2 14.2L12 22.5L9.8 14.2L1.5 12L9.8 9.8L12 1.5Z"
            fill="#fef08a"
          />
        </svg>
      );
    }
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <circle
          cx="8"
          cy="8"
          r={variant === 1 ? 5.5 : 4.2}
          fill={variant === 1 ? '#fbbf24' : '#fdba74'}
          fillOpacity="0.92"
        />
        <circle cx="8" cy="8" r="2.2" fill="#fffbeb" />
      </svg>
    );
  }

  // Autumn maple leaf
  const fill = variant === 0 ? '#fb7185' : variant === 1 ? '#fb923c' : '#fda4af';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 2L14.2 7.2L19.5 6.4L16.8 10.8L21 13.5L15.6 15L16.3 19.2L12 16.8L7.7 19.2L8.4 15L3 13.5L7.2 10.8L4.5 6.4L9.8 7.2L12 2Z"
        fill={fill}
        fillOpacity="0.92"
      />
      <path d="M12 16.5V22" stroke="#fed7aa" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

/** 迷你四季徽章（嵌在旋转罗盘各象限内） */
function MiniSeasonIcon({ season, x, y, active }: { season: Season; x: number; y: number; active: boolean }) {
  const stroke = active ? '#ffffff' : 'rgba(226,232,240,0.68)';
  const scale = active ? 1.08 : 0.92;
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {season === 'winter' && (
        <g stroke={stroke} strokeWidth="1.4" strokeLinecap="round">
          <line x1="0" y1="-5" x2="0" y2="5" />
          <line x1="-4.3" y1="-2.5" x2="4.3" y2="2.5" />
          <line x1="4.3" y1="-2.5" x2="-4.3" y2="2.5" />
        </g>
      )}
      {season === 'spring' && (
        <path
          d="M0 -5 C3.5 -2.5 4.2 1.8 2 4.5 C0 5.6 -3.2 4.2 -3.2 1.2 C-3.2 -1.8 -1.8 -3.8 0 -5 Z"
          fill={stroke}
        />
      )}
      {season === 'summer' && (
        <g>
          <circle cx="0" cy="0" r="2.7" fill={stroke} />
          <g stroke={stroke} strokeWidth="1.2" strokeLinecap="round">
            <line x1="0" y1="-5.4" x2="0" y2="-4.1" />
            <line x1="0" y1="4.1" x2="0" y2="5.4" />
            <line x1="-5.4" y1="0" x2="-4.1" y2="0" />
            <line x1="4.1" y1="0" x2="5.4" y2="0" />
          </g>
        </g>
      )}
      {season === 'autumn' && (
        <path
          d="M0 -5.2 L1.6 -1.5 L5.2 -2 L2.8 0.8 L4.6 3.5 L0 2 L-4.6 3.5 L-2.8 0.8 L-5.2 -2 L-1.6 -1.5 Z"
          fill={stroke}
        />
      )}
    </g>
  );
}

/** 旋转四季年轮罗盘（与桌游实体四季转盘呼应：目标季节旋转停靠 12 点钟星芒位） */
function SeasonDialWheel({
  fromSeason,
  toSeason,
  isBackward,
  year,
}: {
  fromSeason: Season;
  toSeason: Season;
  isBackward: boolean;
  year: 1 | 2 | 3;
}) {
  const { fromDeg, toDeg } = computeSeasonDialAngles(fromSeason, toSeason, isBackward);
  const toSpec = SEASON_VISUALS[toSeason];

  // 四象限按逆时针排布：冬(12点)、春(9点)、夏(6点)、秋(3点)，
  // 因此顺时针每转 +90° 恰好依次将 冬 -> 春 -> 夏 -> 秋 转到 12 点钟指针处！
  const quadrants: { season: Season; path: string; iconX: number; iconY: number }[] = [
    {
      season: 'winter',
      path: 'M 40 40 L 17.4 17.4 A 32 32 0 0 1 62.6 17.4 Z',
      iconX: 40,
      iconY: 19,
    },
    {
      season: 'spring',
      path: 'M 40 40 L 17.4 62.6 A 32 32 0 0 1 17.4 17.4 Z',
      iconX: 19,
      iconY: 40,
    },
    {
      season: 'summer',
      path: 'M 40 40 L 62.6 62.6 A 32 32 0 0 1 17.4 62.6 Z',
      iconX: 40,
      iconY: 61,
    },
    {
      season: 'autumn',
      path: 'M 40 40 L 62.6 17.4 A 32 32 0 0 1 62.6 62.6 Z',
      iconX: 61,
      iconY: 40,
    },
  ];

  const romanYear = year === 1 ? 'I' : year === 2 ? 'II' : 'III';

  return (
    <div className="relative w-[74px] h-[74px] shrink-0 flex items-center justify-center">
      {/* 12 点钟金色星芒指针 */}
      <svg
        width="16"
        height="12"
        viewBox="0 0 16 12"
        className="absolute -top-1.5 left-1/2 -translate-x-1/2 z-20 drop-shadow-[0_0_8px_rgba(253,224,71,0.95)]"
        aria-hidden="true"
      >
        <polygon points="8,11 1.5,1 14.5,1" fill="#fde047" stroke="#fef9c3" strokeWidth="1" />
      </svg>

      <svg
        width="74"
        height="74"
        viewBox="0 0 80 80"
        className="overflow-visible"
        aria-hidden="true"
      >
        {/* 外环微光 */}
        <circle
          cx="40"
          cy="40"
          r="35.5"
          fill="rgba(2, 6, 23, 0.85)"
          stroke={toSpec.wheelStroke}
          strokeOpacity="0.65"
          strokeWidth="1.5"
        />

        {/* 可旋转四季内轮 */}
        <g
          className="season-dial-spin"
          style={
            {
              transformOrigin: '40px 40px',
              '--dial-from-deg': `${fromDeg}deg`,
              '--dial-to-deg': `${toDeg}deg`,
            } as React.CSSProperties
          }
        >
          {quadrants.map((q) => {
            const spec = SEASON_VISUALS[q.season];
            const isTarget = q.season === toSeason;
            return (
              <g key={q.season}>
                <path
                  d={q.path}
                  fill={spec.wheelFill}
                  fillOpacity={isTarget ? 0.62 : 0.2}
                  stroke="rgba(15, 23, 42, 0.85)"
                  strokeWidth="1.2"
                />
                <MiniSeasonIcon season={q.season} x={q.iconX} y={q.iconY} active={isTarget} />
              </g>
            );
          })}
          {/* 装饰刻度点 */}
          <circle cx="40" cy="40" r="32" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="0.9" />
        </g>

        {/* 中央年份核心徽章（固定不旋转） */}
        <circle
          cx="40"
          cy="40"
          r="11.5"
          fill="#0f172a"
          stroke={toSpec.wheelStroke}
          strokeWidth="1.4"
        />
        <text
          x="40"
          y="44"
          textAnchor="middle"
          fontSize="11"
          fontWeight="800"
          fill="#fef3c7"
          fontFamily="ui-serif, Georgia, serif"
        >
          {romanYear}
        </text>
      </svg>
    </div>
  );
}

export const SeasonTransitionVfxLayer = memo(function SeasonTransitionVfxLayer({
  transition,
  soundEnabled,
  onComplete,
}: SeasonTransitionVfxLayerProps) {
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const isBackward = Boolean(transition && typeof transition.steps === 'number' && transition.steps < 0);
  const isTemporalBoots = Boolean(transition?.source?.startsWith('CARD_07_'));
  const totalDurationMs = transition?.yearChanged ? 4600 : 3800;

  useEffect(() => {
    if (!transition) return;

    playSeasonTransitionSound(soundEnabled, transition.toSeason, {
      yearChanged: transition.yearChanged,
      isBackward: typeof transition.steps === 'number' && transition.steps < 0,
    });

    const timer = window.setTimeout(() => {
      onCompleteRef.current(transition.id);
    }, totalDurationMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [transition, soundEnabled, totalDurationMs]);

  const particles = useMemo(() => {
    if (!transition) return [];
    const nonce = transition.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return buildParticles(transition.toSeason, nonce);
  }, [transition]);

  if (!transition) return null;

  const spec = SEASON_VISUALS[transition.toSeason];
  const fromMeta = SEASON_LABELS[transition.fromSeason];
  const toMeta = SEASON_LABELS[transition.toSeason];
  const newChart = getSeasonTransmutationChart(transition.toSeason);
  const isSeasonUnchangedYearOnly = transition.fromSeason === transition.toSeason && transition.yearChanged;

  return (
    <div
      key={transition.id}
      aria-live="polite"
      aria-atomic="true"
      className="fixed inset-0 pointer-events-none z-[64] overflow-hidden select-none"
      style={
        {
          contain: 'layout style',
          '--season-duration': `${totalDurationMs}ms`,
          '--season-glow': spec.glowRgba,
          '--season-edge': spec.edgeRgba,
        } as React.CSSProperties
      }
    >
      {/* 1. 全屏季节氛围光幕扫过 */}
      <div
        className="season-veil-sweep absolute inset-0"
        style={{ background: spec.veilGradient }}
        aria-hidden="true"
      />

      {/* 2. 四周边缘季节微光镶边 */}
      <div
        className="season-edge-glow absolute inset-0"
        style={{
          boxShadow: `inset 0 0 90px 18px ${spec.edgeRgba}`,
        }}
        aria-hidden="true"
      />

      {/* 3. 四季飘落/流转氛围粒子群（用径向柔光底座替代 26 个并发 GPU drop-shadow 滤镜） */}
      <div className="season-particles-stage absolute inset-0" aria-hidden="true">
        {particles.map((p) => (
          <div
            key={p.id}
            className="season-particle absolute flex items-center justify-center rounded-full"
            style={
              {
                left: `${p.startX}vw`,
                top: `${p.startY}vh`,
                padding: 4,
                background: `radial-gradient(circle, ${spec.glowRgba} 0%, transparent 72%)`,
                animationDelay: `${p.delayMs}ms`,
                animationDuration: `${p.durationMs}ms`,
                '--p-dx': `${p.dx}px`,
                '--p-dy': `${p.dy}px`,
                '--p-rot-from': `${p.spinFrom}deg`,
                '--p-rot-to': `${p.spinTo}deg`,
                '--p-opacity': p.opacity,
              } as React.CSSProperties
            }
          >
            <SeasonParticleGlyph season={transition.toSeason} variant={p.variant} size={p.size} />
          </div>
        ))}
      </div>

      {/* 4. 上中位悬浮四季轮转徽章横幅（通透不遮挡下方交互，清晰传达换季/跨年/新汇率） */}
      <div className="absolute top-[13%] left-1/2 -translate-x-1/2 flex flex-col items-center max-w-[92vw]">
        {/* 徽章后方扩散法阵波纹 */}
        <div
          className="season-shockwave-ring absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-48 h-48 rounded-full border-2"
          style={{ borderColor: spec.primary }}
          aria-hidden="true"
        />

        <div
          className={`season-crest-banner relative flex items-center gap-4 px-5 py-3.5 rounded-3xl border bg-gradient-to-br backdrop-blur-md shadow-[0_20px_56px_rgba(0,0,0,0.68)] ${spec.cardBorder} ${spec.cardBg}`}
          style={{
            boxShadow: `0 20px 56px rgba(0, 0, 0, 0.7), 0 0 38px ${spec.glowRgba}`,
          }}
        >
          {/* 左侧：旋转四季年轮罗盘 */}
          <SeasonDialWheel
            fromSeason={transition.fromSeason}
            toSeason={transition.toSeason}
            isBackward={isBackward}
            year={transition.toYear}
          />

          {/* 右侧：换季标题 + 跨年/时光之靴徽标 + 当季新晶化汇率速览 */}
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {!isSeasonUnchangedYearOnly && (
                <span
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-extrabold ${spec.pillClass}`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>
                    {fromMeta.zh}季 {isBackward ? '↺' : '▸'} {toMeta.zh}季
                  </span>
                </span>
              )}

              {transition.yearChanged && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-400/25 border border-amber-300/75 text-amber-100 text-[11px] font-extrabold shadow-[0_0_14px_rgba(251,191,36,0.4)]">
                  第 {transition.toYear} 年启幕
                </span>
              )}

              {isTemporalBoots && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-violet-500/25 border border-violet-300/60 text-violet-100 text-[10px] font-bold">
                  <History className="w-3 h-3" />
                  {isBackward ? '时光之靴 · 回溯' : '时光之靴 · 跃迁'}
                </span>
              )}
            </div>

            <div className="flex items-baseline gap-2.5">
              <h2
                className={`text-xl sm:text-2xl font-black tracking-wide bg-gradient-to-r bg-clip-text text-transparent ${spec.titleGradient}`}
              >
                {transition.yearChanged && transition.unlockedLibraryYear
                  ? `第 ${transition.toYear} 年 · ${spec.title}`
                  : spec.title}
              </h2>
              <span className="text-[11px] font-bold tracking-[0.22em] text-slate-300/75 hidden sm:inline">
                {spec.en}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-200">
              <span className="text-slate-300/80 hidden sm:inline">{spec.subtitle}</span>
              <span className="text-slate-600 hidden sm:inline">|</span>
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg bg-slate-950/65 border border-white/10">
                <span className="text-[10px] text-slate-400 font-semibold">新汇率</span>
                {ELEMENTS_ORDER.map((el) => {
                  const rate = newChart[el];
                  return (
                    <span
                      key={el}
                      className={`inline-flex items-center gap-0.5 px-1 rounded ${
                        rate === 3
                          ? 'bg-amber-400/20 text-amber-200 font-extrabold'
                          : rate === 2
                            ? 'text-fuchsia-200 font-bold'
                            : 'text-slate-400 font-semibold'
                      }`}
                    >
                      <ElementIcon element={el} size="xs" />
                      <span>{rate}</span>
                    </span>
                  );
                })}
              </div>
            </div>

            {transition.unlockedLibraryYear && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500/20 border border-amber-300/60 text-amber-100 text-[11px] font-bold">
                <BookOpen className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span>
                  藏书 {transition.unlockedLibraryYear === 2 ? 'II' : 'III'} 已自动解锁并加入各位魔法师手牌！
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

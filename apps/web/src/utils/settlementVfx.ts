import type { FinalPlayerScore } from '@seasons/engine';

export type SettlementCategoryKey =
  | 'crystals'
  | 'cardPrestige'
  | 'endGameBonus'
  | 'specialAbilityBonus'
  | 'destinyBonus'
  | 'handPenalty'
  | 'bonusPenalty';

export interface SettlementCategoryMeta {
  key: SettlementCategoryKey;
  labelZh: string;
  shortLabelZh: string;
  symbol: string;
  /** 正向得分还是负向罚分（cardPrestige / specialAbilityBonus 可随单人数值正负变色） */
  isPenaltyCategory: boolean;
  /** 粒子主色 */
  color: string;
  /** 粒子光晕色 */
  glowColor: string;
  /** 芯片背景样式 */
  chipClass: string;
  /** 表格列高亮色 */
  accentTextClass: string;
}

export const SETTLEMENT_CATEGORY_ORDER: readonly SettlementCategoryKey[] = [
  'crystals',
  'cardPrestige',
  'endGameBonus',
  'specialAbilityBonus',
  'destinyBonus',
  'handPenalty',
  'bonusPenalty',
];

export const SETTLEMENT_CATEGORY_META: Record<SettlementCategoryKey, SettlementCategoryMeta> = {
  crystals: {
    key: 'crystals',
    labelZh: '持有水晶',
    shortLabelZh: '水晶',
    symbol: '◆',
    isPenaltyCategory: false,
    color: '#e879f9',
    glowColor: 'rgba(232, 121, 249, 0.72)',
    chipClass: 'bg-fuchsia-500/20 border-fuchsia-400/55 text-fuchsia-200',
    accentTextClass: 'text-fuchsia-300',
  },
  cardPrestige: {
    key: 'cardPrestige',
    labelZh: '场上牌声望',
    shortLabelZh: '牌分',
    symbol: '★',
    isPenaltyCategory: false,
    color: '#38bdf8',
    glowColor: 'rgba(56, 189, 248, 0.72)',
    chipClass: 'bg-sky-500/20 border-sky-400/55 text-sky-200',
    accentTextClass: 'text-sky-300',
  },
  endGameBonus: {
    key: 'endGameBonus',
    labelZh: '终局牌加分',
    shortLabelZh: '终局',
    symbol: '⌛',
    isPenaltyCategory: false,
    color: '#34d399',
    glowColor: 'rgba(52, 211, 153, 0.72)',
    chipClass: 'bg-emerald-500/20 border-emerald-400/55 text-emerald-200',
    accentTextClass: 'text-emerald-300',
  },
  specialAbilityBonus: {
    key: 'specialAbilityBonus',
    labelZh: '能力标记',
    shortLabelZh: '标记',
    symbol: '✦',
    isPenaltyCategory: false,
    color: '#a78bfa',
    glowColor: 'rgba(167, 139, 250, 0.72)',
    chipClass: 'bg-violet-500/20 border-violet-400/55 text-violet-200',
    accentTextClass: 'text-violet-300',
  },
  destinyBonus: {
    key: 'destinyBonus',
    labelZh: '命运点奖励',
    shortLabelZh: '命运',
    symbol: '☀',
    isPenaltyCategory: false,
    color: '#fbbf24',
    glowColor: 'rgba(251, 191, 36, 0.78)',
    chipClass: 'bg-amber-500/20 border-amber-400/60 text-amber-200',
    accentTextClass: 'text-amber-300',
  },
  handPenalty: {
    key: 'handPenalty',
    labelZh: '手牌残留扣分',
    shortLabelZh: '手牌',
    symbol: '−',
    isPenaltyCategory: true,
    color: '#fb7185',
    glowColor: 'rgba(244, 63, 94, 0.72)',
    chipClass: 'bg-rose-500/20 border-rose-400/55 text-rose-200',
    accentTextClass: 'text-rose-300',
  },
  bonusPenalty: {
    key: 'bonusPenalty',
    labelZh: '奖励行动扣分',
    shortLabelZh: '奖励',
    symbol: '−',
    isPenaltyCategory: true,
    color: '#f43f5e',
    glowColor: 'rgba(225, 29, 72, 0.72)',
    chipClass: 'bg-rose-500/20 border-rose-400/55 text-rose-200',
    accentTextClass: 'text-rose-300',
  },
};

export interface SettlementWaveContribution {
  playerId: string;
  /** 对总分的实际有符号贡献（扣分项为负数） */
  delta: number;
  /** 本波次发射的发光粒子数量（按绝对值缩放，2..6 枚） */
  orbCount: number;
}

export interface SettlementWavePlan {
  category: SettlementCategoryKey;
  waveIndex: number;
  /** 本波次内数值非 0 的玩家贡献清单 */
  contributions: SettlementWaveContribution[];
  /** 起飞时间戳（相对仪式开始 ms） */
  startMs: number;
  /** 首批粒子抵达记分板触发滚分时间戳（ms） */
  impactMs: number;
  /** 本波次结束时间戳（ms） */
  endMs: number;
}

export interface SettlementCeremonyPlan {
  waves: SettlementWavePlan[];
  /** 大法师加冕仪式触发时刻（ms） */
  coronationMs: number;
  /** 全部动效自然收束时刻（ms） */
  completeMs: number;
  /** 所有玩家最终分数的最大正值（用于进度条归一化比例） */
  maxScoreScale: number;
}

/** 提取某玩家在指定结算维度上对最终声望的有符号增量 */
export function getScoreCategoryDelta(
  score: FinalPlayerScore,
  category: SettlementCategoryKey,
): number {
  switch (category) {
    case 'crystals':
      return score.crystals;
    case 'cardPrestige':
      return score.cardPrestige;
    case 'endGameBonus':
      return score.endGameBonus;
    case 'specialAbilityBonus':
      return score.specialAbilityBonus ?? 0;
    case 'destinyBonus':
      return score.destinyBonus ?? 0;
    case 'handPenalty':
      return -(score.handPenalty ?? 0);
    case 'bonusPenalty':
      return -(score.bonusPenalty ?? 0);
  }
}

/** 按分值幅度计算飞行粒子数量（小分 2 枚、大分最多 6 枚，既华丽又不凌乱） */
export function computeSettlementOrbCount(delta: number): number {
  const abs = Math.abs(delta);
  if (abs <= 0) return 0;
  if (abs <= 6) return 2;
  if (abs <= 16) return 3;
  if (abs <= 32) return 4;
  if (abs <= 55) return 5;
  return 6;
}

const INTRO_DELAY_MS = 320;
const WAVE_DURATION_MS = 780;
const WAVE_FLIGHT_IMPACT_OFFSET_MS = 460;
const WAVE_GAP_MS = 110;
const CORONATION_PAUSE_MS = 220;
const CORONATION_CELEBRATION_MS = 2200;

/**
 * 构建整场终局结算飞分仪式的时间轴编排：
 * - 自动跳过全员为 0 的空维度，杜绝冷场；
 * - 即使全员 0 分也能顺畅进入大法师加冕。
 */
export function buildSettlementCeremonyPlan(
  scores: readonly FinalPlayerScore[],
  showDestinyColumn: boolean,
): SettlementCeremonyPlan {
  const waves: SettlementWavePlan[] = [];
  let cursorMs = INTRO_DELAY_MS;

  for (const category of SETTLEMENT_CATEGORY_ORDER) {
    if (category === 'destinyBonus' && !showDestinyColumn) continue;

    const contributions: SettlementWaveContribution[] = [];
    for (const sc of scores) {
      const delta = getScoreCategoryDelta(sc, category);
      if (delta !== 0) {
        contributions.push({
          playerId: sc.playerId,
          delta,
          orbCount: computeSettlementOrbCount(delta),
        });
      }
    }

    if (contributions.length === 0) continue;

    const startMs = cursorMs;
    const impactMs = startMs + WAVE_FLIGHT_IMPACT_OFFSET_MS;
    const endMs = startMs + WAVE_DURATION_MS;
    waves.push({
      category,
      waveIndex: waves.length,
      contributions,
      startMs,
      impactMs,
      endMs,
    });
    cursorMs = endMs + WAVE_GAP_MS;
  }

  const coronationMs =
    waves.length > 0 ? waves[waves.length - 1]!.endMs + CORONATION_PAUSE_MS : INTRO_DELAY_MS + 180;
  const completeMs = coronationMs + CORONATION_CELEBRATION_MS;

  // 计算过程峰值与终局最大值，防止中途（扣分前）进度条溢出 100%
  let peak = 20;
  for (const sc of scores) {
    peak = Math.max(peak, sc.totalPrestige);
    let running = 0;
    for (const cat of SETTLEMENT_CATEGORY_ORDER) {
      if (cat === 'destinyBonus' && !showDestinyColumn) continue;
      running += getScoreCategoryDelta(sc, cat);
      peak = Math.max(peak, running);
    }
  }

  return {
    waves,
    coronationMs,
    completeMs,
    maxScoreScale: peak,
  };
}

/** 计算某个时间点（已揭晓的维度集合）下每位玩家的累计显示声望 */
export function computeRunningTotalsAtCategories(
  scores: readonly FinalPlayerScore[],
  revealedCategories: ReadonlySet<SettlementCategoryKey>,
  isFinalRevealed: boolean,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const sc of scores) {
    if (isFinalRevealed) {
      result[sc.playerId] = sc.totalPrestige;
      continue;
    }
    let sum = 0;
    for (const cat of revealedCategories) {
      sum += getScoreCategoryDelta(sc, cat);
    }
    result[sc.playerId] = sum;
  }
  return result;
}

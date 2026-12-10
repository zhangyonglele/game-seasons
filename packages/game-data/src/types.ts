export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export type ElementType = 'water' | 'earth' | 'fire' | 'air';
export type PlayerColor = 'blue' | 'green' | 'yellow' | 'red';
export type CardCategory = 'ITEM' | 'FAMILIAR';
export type CardEffectTiming = 'SUMMON' | 'ONGOING' | 'ACTIVATE' | 'END_GAME' | 'NONE';
export type CardTier = 'BASIC' | 'ADVANCED';
export type PlayerCount = 2 | 3 | 4;

export type BonusActionType =
  | 'EXCHANGE_ENERGY'
  | 'ENHANCED_TRANSMUTATION'
  | 'INCREASE_SUMMONING_GAUGE'
  | 'ENHANCED_DRAW';

export interface DieFace {
  /** 底部时间黑点 (1, 2, 3) */
  pips: 1 | 2 | 3;
  /** 产出的元素列表 */
  energies: readonly ElementType[];
  /** 直接产出的水晶数 */
  crystals: number;
  /** 召唤星号数量 (0 或 1) */
  summonGauge: 0 | 1;
  /** 是否有抽牌图标 */
  drawCard: boolean;
  /** 是否有外圈晶化光环 */
  canTransmute: boolean;
}

export interface SeasonDieTemplate {
  /** 如 'winter_1' .. 'autumn_5' */
  id: string;
  season: Season;
  faces: readonly [DieFace, DieFace, DieFace, DieFace, DieFace, DieFace];
}

export interface SeasonDie extends SeasonDieTemplate {
  /** 当前朝上的面索引 (0..5) */
  currentFaceIndex: number;
}

export interface ResourceCost {
  energies?: Partial<Record<ElementType, number>>;
  crystals?: number;
}

export interface CardCost {
  /** 固定费用（2/3/4 人相同） */
  fixed?: ResourceCost;
  /** 随玩家人数变化的动态费用（#11, #33, #39, #41, #49） */
  byPlayerCount?: Record<PlayerCount, ResourceCost>;
  /** 是否为动态自选元素费用（专用于 #31 元素护符：官方规则为 1–4 种不同元素各最多 1 枚，且不可用刚得的水能量反付本牌） */
  isDynamicElementChoice?: boolean;
  /** 2012 初印原版费用（当 config.useBgaBalanceErrata === false 时生效，如 #05 伊什塔的天平） */
  legacy2012Cost?: ResourceCost;
}

export interface CardFlags {
  /** 卡牌承载独立能量容器，不计入 player.reserve（#04 水之护符, #35 贪婪坩埚） */
  hasIndependentEnergyContainer?: boolean;
  /** 激活时必须先献祭自身（#23-#26 四大药水） */
  sacrificesSelfOnActivate?: boolean;
  /** 存在 BGA/二刷平衡性勘误开关（#05 伊什塔的天平, #31 元素护符, #43 神仆雕像） */
  hasBalanceErrata?: boolean;
  /** 储备上限扩容至 10 但多张不可叠加（#18 附魔魔典） */
  setsReserveCapacityTo10NonStacking?: boolean;
}

export interface CardDefinition {
  id: number;
  nameZh: string;
  nameEn: string;
  category: CardCategory;
  timings: readonly CardEffectTiming[];
  /** 2012 初印原版触发时机（当 config.useBgaBalanceErrata === false 时生效，如 #43 神仆雕像初印无 SUMMON） */
  legacy2012Timings?: readonly CardEffectTiming[];
  prestigePoints: number;
  cost: CardCost;
  tier: CardTier;
  copies: 2;
  flags?: CardFlags;
}

export type Season = 'winter' | 'spring' | 'summer' | 'autumn';
export type ElementType = 'water' | 'earth' | 'fire' | 'air';
export type PlayerColor = 'blue' | 'green' | 'yellow' | 'red';
export type CardCategory = 'ITEM' | 'FAMILIAR';
export type CardEffectTiming = 'SUMMON' | 'ONGOING' | 'ACTIVATE' | 'END_GAME' | 'PRELUDE' | 'NONE';
export type CardTier = 'BASIC' | 'ADVANCED' | 'EXPANSION';
export type ExpansionSet = 'BASE_BASIC' | 'BASE_ADVANCED' | 'ENCHANTED_KINGDOM' | 'PATH_OF_DESTINY';
export type PlayerCount = 2 | 3 | 4;

export type BonusActionType =
  | 'EXCHANGE_ENERGY'
  | 'ENHANCED_TRANSMUTATION'
  | 'INCREASE_SUMMONING_GAUGE'
  | 'ENHANCED_DRAW'
  | 'OLAF_DRAW_CARD';

export type EnchantmentId =
  | 'EK_01_ELEMENTAL_CONSTRUCTION'
  | 'EK_02_EXTENDED_EXPERIENCE'
  | 'EK_03_NATURAL_SELECTION'
  | 'EK_04_ENTANGLING_ROOTS'
  | 'EK_05_NATURE_SPIRIT'
  | 'EK_06_ARGOS_EMBRACE'
  | 'EK_07_IOS_BOUNTY'
  | 'EK_08_OLAFS_KNOWLEDGE'
  | 'EK_09_DROUGHT'
  | 'EK_10_VISION_OF_DESTINY'
  | 'POD_01_DIVINE_DESTINY'
  | 'POD_02_ARUS_CUNNING_SCHEMES'
  | 'POD_03_IOS_MASTERY'
  | 'POD_04_SEASONS_TURN'
  | 'POD_05_INTO_THE_VOID'
  | 'POD_06_FORCE_OF_DESTINY'
  | 'POD_07_FERTILE_GRAVE'
  | 'POD_08_TAILWIND'
  | 'POD_09_NATURAL_BALANCE'
  | 'POD_10_CROSSED_PATHS';

export type SpecialAbilityTokenId =
  | 'SAT_01'
  | 'SAT_02'
  | 'SAT_03'
  | 'SAT_04'
  | 'SAT_05'
  | 'SAT_06'
  | 'SAT_07'
  | 'SAT_08'
  | 'SAT_09'
  | 'SAT_10'
  | 'SAT_11'
  | 'SAT_12'
  | 'SAT_13'
  | 'SAT_14'
  | 'SAT_15'
  | 'SAT_16'
  | 'SAT_17'
  | 'SAT_18';

export interface EnchantmentDefinition {
  id: EnchantmentId;
  expansionSet: 'ENCHANTED_KINGDOM' | 'PATH_OF_DESTINY';
  numberInSet: number;
  nameZh: string;
  nameEn: string;
  affectsPhase: 'PRELUDE' | 'TOURNAMENT';
  enablesDieOfDestiny?: boolean;
  summaryZh: string;
}

export interface SpecialAbilityTokenDefinition {
  id: SpecialAbilityTokenId;
  tokenNumber: number;
  expansionSet: 'ENCHANTED_KINGDOM' | 'PATH_OF_DESTINY';
  prestigeModifier: number | 'HAND_CARD_PLUS_3';
  isPermanentPassive?: boolean;
  requiresDieOfDestiny?: boolean;
  usableInYear3?: boolean;
  summaryZh: string;
}

export interface DestinyDieFace {
  faceIndex: 0 | 1 | 2 | 3 | 4 | 5;
  destinyPoints: number;
  anyEnergies?: number;
  summonGauge?: number;
  crystals?: number;
}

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
  /** 随玩家人数变化的动态费用（#11, #33, #39, #41, #49, #70, #72, #82） */
  byPlayerCount?: Record<PlayerCount, ResourceCost>;
  /** 是否为动态自选元素费用（专用于 #31 元素护符：官方规则为 1–4 种不同元素各最多 1 枚，且不可用刚得的水能量反付本牌） */
  isDynamicElementChoice?: boolean;
  /** 2012 初印原版费用（当 config.useBgaBalanceErrata === false 时生效，如 #05 伊什塔的天平） */
  legacy2012Cost?: ResourceCost;
  /** 正局不可召唤（专用于 #73 命运捉弄 与 #999 复制体） */
  unplayableInTournament?: boolean;
}

export interface CardFlags {
  /** 卡牌承载独立能量容器，不计入 player.reserve（#04 水之护符, #35 贪婪坩埚, #51 阿戈斯之心, #53 仙灵巨石, #62 远古宝石, #77 永恒圣杯） */
  hasIndependentEnergyContainer?: boolean;
  /** 激活时必须先献祭自身（#23-#26 四大药水, #61 复活药剂, #67 阿戈斯之鹰, #72 熔岩之核, #74 远古药剂） */
  sacrificesSelfOnActivate?: boolean;
  /** 存在 BGA/二刷平衡性勘误开关（#05 伊什塔的天平, #31 元素护符, #43 神仆雕像） */
  hasBalanceErrata?: boolean;
  /** 储备上限扩容至 10 但多张不可叠加（#18 附魔魔典） */
  setsReserveCapacityTo10NonStacking?: boolean;
  /** 禁止通过其他卡牌效果免费入场（#56 梅索迪的魔灯） */
  cannotEnterPlayViaOtherCards?: boolean;
  /** 在场时使持有者储备区上限 -1（#56 梅索迪的魔灯, #57 艾奥里斯雕像） */
  reducesReserveCapacityBy1?: boolean;
  /** 替代弃牌/献祭护盾（#63 齐拉之盾） */
  isReplacementShield?: boolean;
  /** 仅序章生效、正局移出游戏（#73 命运捉弄） */
  isPreludeOnly?: boolean;
  /** 禁止持有者通过任何方式获得水晶（#88 伊奥的爪牙） */
  blocksCrystalGain?: boolean;
  /** 虚拟派生复制体（#999 艾奥里斯复制体） */
  isReplicaTokenCard?: boolean;
}

export interface CardDefinition {
  id: number;
  expansionSet?: ExpansionSet;
  expansionCardNumber?: string;
  nameZh: string;
  nameEn: string;
  aliasesEn?: readonly string[];
  category: CardCategory;
  timings: readonly CardEffectTiming[];
  /** 2012 初印原版触发时机（当 config.useBgaBalanceErrata === false 时生效，如 #43 神仆雕像初印无 SUMMON） */
  legacy2012Timings?: readonly CardEffectTiming[];
  prestigePoints: number;
  cost: CardCost;
  tier: CardTier;
  copies: number;
  flags?: CardFlags;
}

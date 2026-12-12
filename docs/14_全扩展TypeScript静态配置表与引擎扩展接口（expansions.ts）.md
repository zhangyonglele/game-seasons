##### 《四季物语》（Seasons）全扩展 TypeScript 静态配置表与引擎扩展接口 (packages/game-data/expansions.ts)
**说明** ：本文件与 `09_基础版50张卡牌完整TypeScript静态配置表（cards.ts）`、`05_网页版复刻技术规格书` 及 `10_项目整体实现路线图` **100% 类型对齐并向后兼容**。完整收录：
1. 扩展增量 TypeScript 类型定义（`ExpansionSet`、`EnchantmentId`、`SpecialAbilityTokenId`、`ExpansionInterruptType`、`ExpansionGameConfig`）；
2. **扩展 1《魔法王国》20 张力量牌**（#51–#70）；
3. **扩展 2《命运之路》21 张力量牌**（#71–#91）+ **复制体虚拟牌**（#999）；
4. **独立官方 Promo 4 张力量牌**（#92–#95）；
5. **全部 20 张全局结界牌静态配置**（`EK_01`–`EK_10`, `POD_01`–`POD_10`）；
6. **全部 18 枚个人特殊能力标记静态配置**（`SAT_01`–`SAT_18`）；
7. **命运骰 6 面精确静态表**（`DIE_OF_DESTINY_FACES`）与全卡池配置。

```ts
import type { ElementType, CardCategory, ResourceCost } from './cards';

export type ExpansionSet =
  | 'BASE_BASIC'
  | 'BASE_ADVANCED'
  | 'ENCHANTED_KINGDOM'
  | 'PATH_OF_DESTINY'
  | 'PROMO';

export type ExtendedCardEffectTiming =
  | 'SUMMON'
  | 'ONGOING'
  | 'ACTIVATE'
  | 'END_GAME'
  | 'PRELUDE'   // #73 命运捉弄：仅序章结束分堆前触发
  | 'REACTION'  // #92 逃脱者速墙：对手单抽时跨回合反应触发
  | 'NONE';

export type DynamicCostFormula = 'SUMMONING_GAUGE_CRYSTALS'; // #92 速墙：X 水晶 = 当前召唤等级

export interface ExtendedCardCost {
  fixed?: ResourceCost;
  byPlayerCount?: Record<2 | 3 | 4, ResourceCost>;
  isDynamicElementChoice?: boolean;
  dynamicFormula?: DynamicCostFormula;
  legacy2012Cost?: ResourceCost;
  /** 不可召唤（专用于 #73 命运捉弄） */
  unplayableInTournament?: boolean;
}

export interface ExtendedCardFlags {
  hasIndependentEnergyContainer?: boolean;
  sacrificesSelfOnActivate?: boolean;
  hasBalanceErrata?: boolean;
  setsReserveCapacityTo10NonStacking?: boolean;
  /** 禁止通过其他牌效果免费入场（#56 梅索迪的魔灯） */
  cannotEnterPlayViaOtherCards?: boolean;
  /** 储备上限 -1（#56 梅索迪的魔灯, #57 艾奥里斯雕像） */
  reducesReserveCapacityBy1?: boolean;
  /** 替代弃牌/献祭护盾（#63 齐拉之盾） */
  isReplacementShield?: boolean;
  /** 仅序章生效、正局移出游戏（#73 命运捉弄） */
  isPreludeOnly?: boolean;
  /** 禁止持有者通过任何方式获得水晶（#88 伊奥的爪牙） */
  blocksCrystalGain?: boolean;
  /** 实体社交趣味卡，受房间 promoMode 控制（#95 阿戈斯的极客） */
  isSocialFunCard?: boolean;
  /** 虚拟派生复制体（#999 Replica） */
  isReplicaTokenCard?: boolean;
}

export interface ExpansionCardDefinition {
  id: number;
  expansionCardNumber?: string; // 如 '1/20' .. '21/20'
  expansionSet: ExpansionSet;
  nameZh: string;
  nameEn: string;
  aliasesEn?: string[];
  category: CardCategory;
  timings: ExtendedCardEffectTiming[];
  prestigePoints: number;
  cost: ExtendedCardCost;
  copies: number;
  flags?: ExtendedCardFlags;
}

/** 扩展新增的 14 种确定性中断（并入 core/state.ts 的 InterruptType 联合类型） */
export type ExpansionInterruptType =
  // Enchanted Kingdom (6)
  | 'CHOOSE_SPECIAL_ABILITY_TOKEN'         // 序章后从 3 枚能力标记中选 1 枚
  | 'CONFIRM_SHIELD_OF_ZIRA'               // #63 齐拉之盾：询问是否替代弃牌/献祭
  | 'CHOOSE_STEADFAST_DIE_OPTION'          // #64 坚定之骰：放弃季节骰三选一
  | 'CHOOSE_RAVEN_TARGET'                  // #68 篡位者渡鸦：选择对手魔器并付其费用
  | 'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY'    // #55 卷轴 / #58 捕手：保留或弃置重翻
  | 'REORDER_TOP_DECK_CARDS'               // #66 望远镜 / Token 12：重排牌库顶 3 张
  // Path of Destiny (6)
  | 'CHOOSE_ROLL_DESTINY_DIE'              // 回合前置：是否放弃季节骰改掷命运骰
  | 'RESOLVE_TWIST_OF_FATE'                // #73 命运捉弄：序章后抽 2 留 1 弃 1
  | 'RESOLVE_URMIAN_TRAP'                  // #85 乌尔姆牢笼：弃新召牌或献祭旧牌
  | 'ARRANGE_SEPULCHRAL_THREE'             // #79 古墓护符：分置弃牌顶 3 张至手/顶/底
  | 'CHOOSE_ANCIENTS_POTION_TWO_MODES'     // #74 远古药剂：4 选 2 并指定先后顺序
  | 'DECLARE_IGRAMUL_CARD_NAME'            // #91 放逐者伊格拉穆尔：宣告全局卡名
  // Promo (2)
  | 'INTERCEPT_SPEEDWALL_DRAW'             // #92 逃脱者速墙：跨回合拦截对手单抽
  | 'CHOOSE_CRYSTAL_TITAN_TARGET';         // #94 水晶泰坦：指定献祭对手场上 1 牌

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
  | 'SAT_01' | 'SAT_02' | 'SAT_03' | 'SAT_04' | 'SAT_05' | 'SAT_06'
  | 'SAT_07' | 'SAT_08' | 'SAT_09' | 'SAT_10' | 'SAT_11' | 'SAT_12'
  | 'SAT_13' | 'SAT_14' | 'SAT_15' | 'SAT_16' | 'SAT_17' | 'SAT_18';

export interface EnchantmentDefinition {
  id: EnchantmentId;
  expansionSet: 'ENCHANTED_KINGDOM' | 'PATH_OF_DESTINY';
  numberInSet: number;
  nameZh: string;
  nameEn: string;
  affectsPhase: 'PRELUDE' | 'TOURNAMENT';
  enablesDieOfDestiny?: boolean;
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

export const EXPANSION_CARD_DEFINITIONS: readonly ExpansionCardDefinition[] = [
  // ==================== 51–70 扩展 1：魔法王国 (ENCHANTED_KINGDOM) ====================
  {
    id: 51,
    expansionCardNumber: '1/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '阿戈斯之心',
    nameEn: 'Heart of Argos',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 7,
    cost: { fixed: { energies: { earth: 2 } } },
    copies: 2,
    flags: { hasIndependentEnergyContainer: true },
  },
  {
    id: 52,
    expansionCardNumber: '2/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '丰饶号角',
    nameEn: 'Horn of Plenty',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 4,
    cost: { fixed: { energies: { water: 1, earth: 1 } } },
    copies: 2,
  },
  {
    id: 53,
    expansionCardNumber: '3/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '仙灵巨石',
    nameEn: 'Fairy Monolith',
    category: 'ITEM',
    timings: ['ONGOING', 'ACTIVATE'],
    prestigePoints: 6,
    cost: { fixed: { energies: { earth: 2 } } },
    copies: 2,
    flags: { hasIndependentEnergyContainer: true },
  },
  {
    id: 54,
    expansionCardNumber: '4/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '赛琳娜的法典',
    nameEn: "Selenia's Codex",
    category: 'ITEM',
    timings: ['SUMMON'],
    prestigePoints: 6,
    cost: { fixed: { energies: { water: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 55,
    expansionCardNumber: '5/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '伊什塔的卷轴',
    nameEn: 'Scroll of Ishtar',
    category: 'ITEM',
    timings: ['SUMMON'],
    prestigePoints: 7,
    cost: { fixed: { energies: { fire: 2 } } },
    copies: 2,
  },
  {
    id: 56,
    expansionCardNumber: '6/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '梅索迪的魔灯',
    nameEn: "Mesodae's Lantern",
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 24,
    cost: { fixed: { energies: { water: 3, air: 3 } } },
    copies: 2,
    flags: {
      cannotEnterPlayViaOtherCards: true,
      reducesReserveCapacityBy1: true,
    },
  },
  {
    id: 57,
    expansionCardNumber: '7/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '艾奥里斯雕像',
    nameEn: 'Statue of Eolis',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 6,
    cost: { fixed: { energies: { water: 1, earth: 1, fire: 1 } } },
    copies: 2,
    flags: { reducesReserveCapacityBy1: true },
  },
  {
    id: 58,
    expansionCardNumber: '8/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '神仆捕捉器',
    nameEn: 'Familiar Catcher',
    category: 'ITEM',
    timings: ['SUMMON'],
    prestigePoints: 7,
    cost: { fixed: { energies: { fire: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 59,
    expansionCardNumber: '9/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '伊奥的晶化器',
    nameEn: "Io's Transmuter",
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 6,
    cost: { fixed: { energies: { water: 1, earth: 1 } } },
    copies: 2,
  },
  {
    id: 60,
    expansionCardNumber: '10/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '再生王座',
    nameEn: 'Throne of Renewal',
    category: 'ITEM',
    timings: ['SUMMON'],
    prestigePoints: 10,
    cost: { fixed: { energies: { water: 1, fire: 2 } } },
    copies: 2,
  },
  {
    id: 61,
    expansionCardNumber: '11/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '复活药剂',
    nameEn: 'Potion of Resurrection',
    category: 'ITEM',
    timings: ['ACTIVATE'],
    prestigePoints: 0,
    cost: { fixed: { energies: { earth: 1, fire: 1 } } },
    copies: 2,
    flags: { sacrificesSelfOnActivate: true },
  },
  {
    id: 62,
    expansionCardNumber: '12/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '远古宝石',
    nameEn: 'Jewel of the Ancients',
    category: 'ITEM',
    timings: ['ACTIVATE', 'END_GAME'],
    prestigePoints: 10,
    cost: { fixed: { energies: { fire: 2 } } },
    copies: 2,
    flags: { hasIndependentEnergyContainer: true },
  },
  {
    id: 63,
    expansionCardNumber: '13/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '齐拉之盾',
    nameEn: 'Shield of Zira',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 5,
    cost: { fixed: { energies: { air: 1 } } },
    copies: 2,
    flags: { isReplacementShield: true },
  },
  {
    id: 64,
    expansionCardNumber: '14/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '坚定之骰',
    nameEn: 'Steadfast Die',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 10,
    cost: { fixed: { energies: { earth: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 65,
    expansionCardNumber: '15/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '时光护符',
    nameEn: 'Amulet of Time',
    category: 'ITEM',
    timings: ['SUMMON'],
    prestigePoints: 9,
    cost: { fixed: { energies: { water: 2 } } },
    copies: 2,
  },
  {
    id: 66,
    expansionCardNumber: '16/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '奥术望远镜',
    nameEn: 'Arcane Telescope',
    category: 'ITEM',
    timings: ['ACTIVATE'],
    prestigePoints: 8,
    cost: { fixed: {} },
    copies: 2,
  },
  {
    id: 67,
    expansionCardNumber: '17/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '阿戈斯之鹰',
    nameEn: 'Argos Hawk',
    category: 'FAMILIAR',
    timings: ['SUMMON', 'ACTIVATE'],
    prestigePoints: 4,
    cost: { fixed: { energies: { earth: 1, air: 1 } } },
    copies: 2,
    flags: { sacrificesSelfOnActivate: true },
  },
  {
    id: 68,
    expansionCardNumber: '18/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '篡位者渡鸦',
    nameEn: 'Raven the Usurper',
    category: 'FAMILIAR',
    timings: ['SUMMON', 'ONGOING'],
    prestigePoints: 2,
    cost: { fixed: { energies: { fire: 1 } } },
    copies: 2,
  },
  {
    id: 69,
    expansionCardNumber: '19/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '阿戈斯守卫',
    nameEn: 'Warden of Argos',
    category: 'FAMILIAR',
    timings: ['SUMMON'],
    prestigePoints: 6,
    cost: { fixed: { energies: { air: 1 } } },
    copies: 2,
  },
  {
    id: 70,
    expansionCardNumber: '20/20',
    expansionSet: 'ENCHANTED_KINGDOM',
    nameZh: '鼠辈夜影',
    nameEn: 'Ratty Nightshade',
    category: 'FAMILIAR',
    timings: ['SUMMON'],
    prestigePoints: 8,
    cost: {
      byPlayerCount: {
        2: { crystals: 2 },
        3: { crystals: 4 },
        4: { crystals: 6 },
      },
    },
    copies: 2,
  },

  // ==================== 71–91 扩展 2：命运之路 (PATH_OF_DESTINY) ====================
  {
    id: 71,
    expansionCardNumber: '1/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '龙魂',
    nameEn: 'Dragonsoul',
    category: 'ITEM',
    timings: ['ACTIVATE'],
    prestigePoints: 8,
    cost: { fixed: {} },
    copies: 2,
  },
  {
    id: 72,
    expansionCardNumber: '2/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '熔岩之核',
    nameEn: 'Magma Core',
    category: 'ITEM',
    timings: ['ONGOING', 'ACTIVATE'],
    prestigePoints: 0,
    cost: {
      byPlayerCount: {
        2: { energies: { fire: 1 } },
        3: { energies: { fire: 2 } },
        4: { energies: { fire: 3 } },
      },
    },
    copies: 2,
    flags: { sacrificesSelfOnActivate: true },
  },
  {
    id: 73,
    expansionCardNumber: '3/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '命运捉弄',
    nameEn: 'Twist of Fate',
    category: 'ITEM',
    timings: ['PRELUDE'],
    prestigePoints: 0,
    cost: { unplayableInTournament: true },
    copies: 2,
    flags: { isPreludeOnly: true },
  },
  {
    id: 74,
    expansionCardNumber: '4/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '远古药剂',
    nameEn: 'Potion of the Ancients',
    category: 'ITEM',
    timings: ['ACTIVATE'],
    prestigePoints: 0,
    cost: { fixed: { energies: { water: 1, earth: 1, fire: 1, air: 1 } } },
    copies: 2,
    flags: { sacrificesSelfOnActivate: true },
  },
  {
    id: 75,
    expansionCardNumber: '5/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '艾希尔之泉',
    nameEn: "Ethiel's Fountain",
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 7,
    cost: { fixed: { energies: { earth: 2 } } },
    copies: 2,
  },
  {
    id: 76,
    expansionCardNumber: '6/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '科洛夫日晷',
    nameEn: 'Dial of Colof',
    category: 'ITEM',
    timings: ['SUMMON', 'ONGOING'],
    prestigePoints: 12,
    cost: { fixed: { energies: { water: 1, earth: 1, fire: 1 } } },
    copies: 2,
  },
  {
    id: 77,
    expansionCardNumber: '7/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '永恒圣杯',
    nameEn: 'Chalice of Eternity',
    category: 'ITEM',
    timings: ['ONGOING', 'ACTIVATE'],
    prestigePoints: 10,
    cost: { fixed: { energies: { water: 1, earth: 1, fire: 1, air: 1 } } },
    copies: 2,
    flags: { hasIndependentEnergyContainer: true },
  },
  {
    id: 78,
    expansionCardNumber: '8/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '冬神权杖',
    nameEn: 'Staff of Winter',
    category: 'ITEM',
    timings: ['ONGOING', 'ACTIVATE'],
    prestigePoints: 6,
    cost: { fixed: { energies: { water: 2 } } },
    copies: 2,
  },
  {
    id: 79,
    expansionCardNumber: '9/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '古墓护符',
    nameEn: 'Sepulchral Amulet',
    category: 'ITEM',
    timings: ['SUMMON'],
    prestigePoints: 8,
    cost: { fixed: { energies: { fire: 2 } } },
    copies: 2,
  },
  {
    id: 80,
    expansionCardNumber: '10/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '艾奥里斯复制器',
    nameEn: "Eolis's Replicator",
    category: 'ITEM',
    timings: ['ACTIVATE'],
    prestigePoints: 7,
    cost: { fixed: { energies: { water: 1 } } },
    copies: 2,
  },
  {
    id: 81,
    expansionCardNumber: '11/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '埃斯托里亚竖琴',
    nameEn: 'Estorian Harp',
    category: 'ITEM',
    timings: ['ACTIVATE'],
    prestigePoints: 8,
    cost: { fixed: { energies: { air: 1 } } },
    copies: 2,
  },
  {
    id: 82,
    expansionCardNumber: '12/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '时计指环',
    nameEn: 'Chrono-Ring',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 12,
    cost: {
      byPlayerCount: {
        2: { energies: { water: 1, earth: 1 }, crystals: 2 },
        3: { energies: { water: 1, earth: 1 }, crystals: 1 },
        4: { energies: { water: 1, earth: 1 } },
      },
    },
    copies: 2,
  },
  {
    id: 83,
    expansionCardNumber: '13/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '阿鲁斯的拟态',
    nameEn: "Arus's Mimicry",
    category: 'ITEM',
    timings: ['SUMMON'],
    prestigePoints: 10,
    cost: { fixed: { energies: { water: 1, earth: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 84,
    expansionCardNumber: '14/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '食肉藤蔓',
    nameEn: 'Carnivora Strombosea',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 12,
    cost: { fixed: { energies: { earth: 1, fire: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 85,
    expansionCardNumber: '15/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '乌尔姆心灵牢笼',
    nameEn: 'Urmian Psychic Cage',
    category: 'ITEM',
    timings: ['ONGOING'],
    prestigePoints: 10,
    cost: { fixed: { crystals: 2 } },
    copies: 2,
  },
  {
    id: 86,
    expansionCardNumber: '16/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '拉格菲尔德之仆',
    nameEn: 'Servant of Ragfield',
    category: 'FAMILIAR',
    timings: ['SUMMON'],
    prestigePoints: 10,
    cost: { fixed: { energies: { fire: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 87,
    expansionCardNumber: '17/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '阿戈斯缠绕草',
    nameEn: 'Argosian Tangleweed',
    category: 'FAMILIAR',
    timings: ['SUMMON', 'ONGOING'],
    prestigePoints: 14,
    cost: { fixed: { energies: { earth: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 88,
    expansionCardNumber: '18/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '伊奥的爪牙',
    nameEn: "Io's Minion",
    category: 'FAMILIAR',
    timings: ['SUMMON', 'ACTIVATE', 'ONGOING'],
    prestigePoints: -5,
    cost: { fixed: { energies: { air: 1 } } },
    copies: 2,
    flags: { blocksCrystalGain: true },
  },
  {
    id: 89,
    expansionCardNumber: '19/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '先知奥图斯',
    nameEn: 'Otus the Oracle',
    category: 'FAMILIAR',
    timings: ['SUMMON', 'ONGOING'],
    prestigePoints: 10,
    cost: { fixed: { energies: { water: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 90,
    expansionCardNumber: '20/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '狡诈夜影',
    nameEn: 'Crafty Nightshade',
    aliasesEn: ['Malicious Nightshade'],
    category: 'FAMILIAR',
    timings: ['SUMMON'],
    prestigePoints: 4,
    cost: { fixed: { energies: { fire: 1 } } },
    copies: 2,
  },
  {
    id: 91,
    expansionCardNumber: '21/20',
    expansionSet: 'PATH_OF_DESTINY',
    nameZh: '放逐者伊格拉穆尔',
    nameEn: 'Igramul the Banisher',
    category: 'FAMILIAR',
    timings: ['SUMMON'],
    prestigePoints: 7,
    cost: { fixed: { crystals: 3 } },
    copies: 2,
  },

  // ==================== 92–95 独立官方 Promo (PROMO) ====================
  {
    id: 92,
    expansionSet: 'PROMO',
    nameZh: '逃脱者速墙',
    nameEn: 'Speedwall the Escaped',
    category: 'FAMILIAR',
    timings: ['REACTION'],
    prestigePoints: 7,
    cost: { dynamicFormula: 'SUMMONING_GAUGE_CRYSTALS' },
    copies: 2,
  },
  {
    id: 93,
    expansionSet: 'PROMO',
    nameZh: '拉格菲尔德之球',
    nameEn: 'Orb of Ragfield',
    category: 'ITEM',
    timings: ['SUMMON', 'ONGOING'],
    prestigePoints: -5,
    cost: { fixed: { energies: { water: 1, earth: 1, fire: 1, air: 1 } } },
    copies: 2,
  },
  {
    id: 94,
    expansionSet: 'PROMO',
    nameZh: '水晶泰坦',
    nameEn: 'Crystal Titan',
    category: 'FAMILIAR',
    timings: ['ONGOING', 'ACTIVATE'],
    prestigePoints: 9,
    cost: {
      byPlayerCount: {
        2: { energies: { fire: 1 } },
        3: { energies: { fire: 1 }, crystals: 3 },
        4: { energies: { fire: 1 }, crystals: 8 },
      },
    },
    copies: 2,
    flags: { sacrificesSelfOnActivate: true },
  },
  {
    id: 95,
    expansionSet: 'PROMO',
    nameZh: '阿戈斯的极客',
    nameEn: "Geek d'Argos",
    category: 'FAMILIAR',
    timings: ['ONGOING'],
    prestigePoints: 8,
    cost: { fixed: {} },
    copies: 2,
    flags: { isSocialFunCard: true },
  },
] as const;

/** 虚拟复制体力量牌定义（专用于 #80 艾奥里斯复制器，全局限量 10 张，不入抽牌堆） */
export const REPLICA_CARD_DEFINITION: ExpansionCardDefinition = {
  id: 999,
  expansionSet: 'PATH_OF_DESTINY',
  nameZh: '艾奥里斯复制体',
  nameEn: 'Replica',
  category: 'ITEM',
  timings: ['NONE'],
  prestigePoints: 7,
  cost: { unplayableInTournament: true },
  copies: 10,
  flags: { isReplicaTokenCard: true },
};

export const ENCHANTMENT_DEFINITIONS: readonly EnchantmentDefinition[] = [
  // Enchanted Kingdom (1–10)
  { id: 'EK_01_ELEMENTAL_CONSTRUCTION', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 1, nameZh: '元素构筑', nameEn: 'Elemental Construction', affectsPhase: 'PRELUDE' },
  { id: 'EK_02_EXTENDED_EXPERIENCE', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 2, nameZh: '进阶体验', nameEn: 'Extended Experience', affectsPhase: 'PRELUDE' },
  { id: 'EK_03_NATURAL_SELECTION', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 3, nameZh: '自然选择', nameEn: 'Natural Selection', affectsPhase: 'PRELUDE' },
  { id: 'EK_04_ENTANGLING_ROOTS', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 4, nameZh: '纠缠之根', nameEn: 'Entangling Roots', affectsPhase: 'TOURNAMENT' },
  { id: 'EK_05_NATURE_SPIRIT', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 5, nameZh: '自然之灵', nameEn: 'Nature Spirit', affectsPhase: 'TOURNAMENT' },
  { id: 'EK_06_ARGOS_EMBRACE', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 6, nameZh: '阿戈斯之拥', nameEn: "Argos' Embrace", affectsPhase: 'TOURNAMENT' },
  { id: 'EK_07_IOS_BOUNTY', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 7, nameZh: '伊奥的恩赐', nameEn: "Io's Bounty", affectsPhase: 'TOURNAMENT' },
  { id: 'EK_08_OLAFS_KNOWLEDGE', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 8, nameZh: '奥拉夫的知识', nameEn: "Olaf's Knowledge", affectsPhase: 'TOURNAMENT' },
  { id: 'EK_09_DROUGHT', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 9, nameZh: '干旱', nameEn: 'Drought', affectsPhase: 'TOURNAMENT' },
  { id: 'EK_10_VISION_OF_DESTINY', expansionSet: 'ENCHANTED_KINGDOM', numberInSet: 10, nameZh: '命运视野', nameEn: 'Vision of Destiny', affectsPhase: 'TOURNAMENT' },

  // Path of Destiny (1–10)
  { id: 'POD_01_DIVINE_DESTINY', expansionSet: 'PATH_OF_DESTINY', numberInSet: 1, nameZh: '神圣命运', nameEn: 'Divine Destiny', affectsPhase: 'TOURNAMENT', enablesDieOfDestiny: true },
  { id: 'POD_02_ARUS_CUNNING_SCHEMES', expansionSet: 'PATH_OF_DESTINY', numberInSet: 2, nameZh: '阿鲁斯的诡计', nameEn: "Arus's Cunning Schemes", affectsPhase: 'TOURNAMENT' },
  { id: 'POD_03_IOS_MASTERY', expansionSet: 'PATH_OF_DESTINY', numberInSet: 3, nameZh: '伊奥的精通', nameEn: "Io's Mastery", affectsPhase: 'TOURNAMENT' },
  { id: 'POD_04_SEASONS_TURN', expansionSet: 'PATH_OF_DESTINY', numberInSet: 4, nameZh: '四季轮转', nameEn: "Seasons' Turn", affectsPhase: 'TOURNAMENT' },
  { id: 'POD_05_INTO_THE_VOID', expansionSet: 'PATH_OF_DESTINY', numberInSet: 5, nameZh: '坠入虚空', nameEn: 'Into the Void', affectsPhase: 'TOURNAMENT' },
  { id: 'POD_06_FORCE_OF_DESTINY', expansionSet: 'PATH_OF_DESTINY', numberInSet: 6, nameZh: '命运之力', nameEn: 'Force of Destiny', affectsPhase: 'TOURNAMENT', enablesDieOfDestiny: true },
  { id: 'POD_07_FERTILE_GRAVE', expansionSet: 'PATH_OF_DESTINY', numberInSet: 7, nameZh: '肥沃坟墓', nameEn: 'Fertile Grave', affectsPhase: 'TOURNAMENT' },
  { id: 'POD_08_TAILWIND', expansionSet: 'PATH_OF_DESTINY', numberInSet: 8, nameZh: '顺风', nameEn: 'Tailwind', affectsPhase: 'TOURNAMENT' },
  { id: 'POD_09_NATURAL_BALANCE', expansionSet: 'PATH_OF_DESTINY', numberInSet: 9, nameZh: '自然平衡', nameEn: 'Natural Balance', affectsPhase: 'TOURNAMENT' },
  { id: 'POD_10_CROSSED_PATHS', expansionSet: 'PATH_OF_DESTINY', numberInSet: 10, nameZh: '交叉之路', nameEn: 'Crossed Paths', affectsPhase: 'PRELUDE' },
] as const;

export const SPECIAL_ABILITY_TOKENS: readonly SpecialAbilityTokenDefinition[] = [
  // Enchanted Kingdom (1–12)
  { id: 'SAT_01', tokenNumber: 1, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: -5, summaryZh: '抽 1 牌，选择加入手牌或弃置' },
  { id: 'SAT_02', tokenNumber: 2, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 6, summaryZh: '弃置 1 手牌或献祭 1 场上牌' },
  { id: 'SAT_03', tokenNumber: 3, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: -5, summaryZh: '获得 2 枚任意能量入储备' },
  { id: 'SAT_04', tokenNumber: 4, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 10, summaryZh: '召唤等级 -1（不得低于当前场上牌数）' },
  { id: 'SAT_05', tokenNumber: 5, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 'HAND_CARD_PLUS_3', isPermanentPassive: true, summaryZh: '常时：终局每张残留手牌改为 +3 声望（替代 -5）' },
  { id: 'SAT_06', tokenNumber: 6, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 0, summaryZh: '本回合可晶化，且每枚额外 +1 水晶' },
  { id: 'SAT_07', tokenNumber: 7, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: -6, summaryZh: '立即获得 12 水晶' },
  { id: 'SAT_08', tokenNumber: 8, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 18, summaryZh: '弃置 4 枚水能量（含水之护符）' },
  { id: 'SAT_09', tokenNumber: 9, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: -5, summaryZh: '召唤等级 +2' },
  { id: 'SAT_10', tokenNumber: 10, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 3, summaryZh: '季节指示物前进或后退 2 格' },
  { id: 'SAT_11', tokenNumber: 11, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 9, summaryZh: '偷看所有其他玩家的手牌' },
  { id: 'SAT_12', tokenNumber: 12, expansionSet: 'ENCHANTED_KINGDOM', prestigeModifier: 0, summaryZh: '检视并任意重排牌库顶 3 张牌' },

  // Path of Destiny (13–18)
  { id: 'SAT_13', tokenNumber: 13, expansionSet: 'PATH_OF_DESTINY', prestigeModifier: -5, summaryZh: '检视并将弃牌堆顶 1 张牌加入手牌' },
  { id: 'SAT_14', tokenNumber: 14, expansionSet: 'PATH_OF_DESTINY', prestigeModifier: 3, summaryZh: '奖励轨后退 1 格' },
  { id: 'SAT_15', tokenNumber: 15, expansionSet: 'PATH_OF_DESTINY', prestigeModifier: 10, summaryZh: '弃置 5 枚火能量并抽 1 牌' },
  { id: 'SAT_16', tokenNumber: 16, expansionSet: 'PATH_OF_DESTINY', prestigeModifier: 5, requiresDieOfDestiny: true, summaryZh: '投掷命运骰并与季节骰效果叠加执行' },
  { id: 'SAT_17', tokenNumber: 17, expansionSet: 'PATH_OF_DESTINY', prestigeModifier: 9, summaryZh: '结算前重掷己方季节骰并执行新结果' },
  { id: 'SAT_18', tokenNumber: 18, expansionSet: 'PATH_OF_DESTINY', prestigeModifier: 9, usableInYear3: false, summaryZh: '从藏书 II/III 提前取 1 张牌入手（第 3 年禁）' },
] as const;

export const DIE_OF_DESTINY_FACES: readonly DestinyDieFace[] = [
  { faceIndex: 0, anyEnergies: 1, destinyPoints: 2 },
  { faceIndex: 1, anyEnergies: 2, destinyPoints: 1 },
  { faceIndex: 2, summonGauge: 1, destinyPoints: 1 },
  { faceIndex: 3, crystals: 3, destinyPoints: 2 },
  { faceIndex: 4, crystals: 1, destinyPoints: 2 },
  { faceIndex: 5, destinyPoints: 3 },
] as const;
```

import { z } from 'zod';

export const PlayerCountSchema = z.union([z.literal(2), z.literal(3), z.literal(4)]);
export type PlayerCountConfig = z.infer<typeof PlayerCountSchema>;

export const GameDifficultySchema = z.enum(['APPRENTICE', 'MAGICIAN', 'ARCHMAGE']);
export type GameDifficulty = z.infer<typeof GameDifficultySchema>;

export const TimerPresetSchema = z.enum(['UNLIMITED', 'CASUAL', 'COMPETITIVE']);
export type TimerPreset = z.infer<typeof TimerPresetSchema>;

export const ExpansionIdSchema = z.enum(['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY']);
export type ExpansionId = z.infer<typeof ExpansionIdSchema>;

export const EnchantmentModeSchema = z.enum(['NONE', 'RANDOM', 'SPECIFIED']);
export type EnchantmentMode = z.infer<typeof EnchantmentModeSchema>;

export const EnchantmentIdSchema = z.enum([
  'EK_01_ELEMENTAL_CONSTRUCTION',
  'EK_02_EXTENDED_EXPERIENCE',
  'EK_03_NATURAL_SELECTION',
  'EK_04_ENTANGLING_ROOTS',
  'EK_05_NATURE_SPIRIT',
  'EK_06_ARGOS_EMBRACE',
  'EK_07_IOS_BOUNTY',
  'EK_08_OLAFS_KNOWLEDGE',
  'EK_09_DROUGHT',
  'EK_10_VISION_OF_DESTINY',
  'POD_01_DIVINE_DESTINY',
  'POD_02_ARUS_CUNNING_SCHEMES',
  'POD_03_IOS_MASTERY',
  'POD_04_SEASONS_TURN',
  'POD_05_INTO_THE_VOID',
  'POD_06_FORCE_OF_DESTINY',
  'POD_07_FERTILE_GRAVE',
  'POD_08_TAILWIND',
  'POD_09_NATURAL_BALANCE',
  'POD_10_CROSSED_PATHS',
]);
export type ProtocolEnchantmentId = z.infer<typeof EnchantmentIdSchema>;

export const SpecialAbilityTokenIdSchema = z.enum([
  'SAT_01',
  'SAT_02',
  'SAT_03',
  'SAT_04',
  'SAT_05',
  'SAT_06',
  'SAT_07',
  'SAT_08',
  'SAT_09',
  'SAT_10',
  'SAT_11',
  'SAT_12',
  'SAT_13',
  'SAT_14',
  'SAT_15',
  'SAT_16',
  'SAT_17',
  'SAT_18',
]);
export type ProtocolSpecialAbilityTokenId = z.infer<typeof SpecialAbilityTokenIdSchema>;

export const GameConfigSchema = z.object({
  playerCount: PlayerCountSchema,
  difficulty: GameDifficultySchema.default('APPRENTICE'),
  useBgaBalanceErrata: z.boolean().default(true),
  finiteEnergyPool: z.boolean().default(true),
  /** 是否在每轮开始时停留在 ROUND_ROLL_DICE 阶段，等待起始玩家主动执行 ROLL_SEASON_DICE 掷骰 */
  manualDiceRoll: z.boolean().default(false),
  /** 是否允许联机对局中发起协商式悔棋（每人每局最多 1 次，需其他在线真人玩家同意；默认关闭） */
  allowUndo: z.boolean().default(false),
  allowPublicDiscardView: z.boolean().default(false),
  allowSpectators: z.boolean().default(true),
  timerPreset: TimerPresetSchema.default('UNLIMITED'),
  expansions: z.array(ExpansionIdSchema).default([]),
  /** 扩展 1 全局结界模式（仅当 expansions 含 ENCHANTED_KINGDOM 时生效） */
  enchantmentMode: EnchantmentModeSchema.default('RANDOM'),
  /** 当 enchantmentMode === 'SPECIFIED' 时生效的指定结界 ID */
  specifiedEnchantmentId: EnchantmentIdSchema.optional(),
  /** 扩展 1 个人特殊能力标记开关（仅当 expansions 含 ENCHANTED_KINGDOM 时生效） */
  enableSpecialAbilityTokens: z.boolean().default(true),
  seed: z.number().int().optional(),
});

export type GameConfig = z.infer<typeof GameConfigSchema>;
export type GameConfigInput = z.input<typeof GameConfigSchema>;

export function createDefaultGameConfig(overrides: GameConfigInput): GameConfig {
  return GameConfigSchema.parse(overrides);
}

import { z } from 'zod';

export const PlayerCountSchema = z.union([z.literal(2), z.literal(3), z.literal(4)]);
export type PlayerCountConfig = z.infer<typeof PlayerCountSchema>;

export const GameDifficultySchema = z.enum(['APPRENTICE', 'MAGICIAN', 'ARCHMAGE']);
export type GameDifficulty = z.infer<typeof GameDifficultySchema>;

export const TimerPresetSchema = z.enum(['UNLIMITED', 'CASUAL', 'COMPETITIVE']);
export type TimerPreset = z.infer<typeof TimerPresetSchema>;

export const ExpansionIdSchema = z.enum(['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY']);
export type ExpansionId = z.infer<typeof ExpansionIdSchema>;

export const GameConfigSchema = z.object({
  playerCount: PlayerCountSchema,
  difficulty: GameDifficultySchema.default('APPRENTICE'),
  useBgaBalanceErrata: z.boolean().default(true),
  finiteEnergyPool: z.boolean().default(true),
  /** 是否在每轮开始时停留在 ROUND_ROLL_DICE 阶段，等待起始玩家主动执行 ROLL_SEASON_DICE 掷骰 */
  manualDiceRoll: z.boolean().default(false),
  allowPublicDiscardView: z.boolean().default(false),
  allowSpectators: z.boolean().default(true),
  timerPreset: TimerPresetSchema.default('UNLIMITED'),
  expansions: z.array(ExpansionIdSchema).default([]),
  seed: z.number().int().optional(),
});

export type GameConfig = z.infer<typeof GameConfigSchema>;
export type GameConfigInput = z.input<typeof GameConfigSchema>;

export function createDefaultGameConfig(overrides: GameConfigInput): GameConfig {
  return GameConfigSchema.parse(overrides);
}

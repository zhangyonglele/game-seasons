import { z } from 'zod';
import { SpecialAbilityTokenIdSchema } from './config';

export const ElementTypeSchema = z.enum(['water', 'earth', 'fire', 'air']);
export const SeasonSchema = z.enum(['winter', 'spring', 'summer', 'autumn']);
export const PlayerColorSchema = z.enum(['blue', 'green', 'yellow', 'red']);

export const BonusActionTypeSchema = z.enum([
  'EXCHANGE_ENERGY',
  'ENHANCED_TRANSMUTATION',
  'INCREASE_SUMMONING_GAUGE',
  'ENHANCED_DRAW',
  'OLAF_DRAW_CARD',
]);

export const InterruptTypeSchema = z.enum([
  'CONFIRM_DIE_OF_MALICE_BEFORE_DIE',
  'DISCARD_EXCESS_ENERGY',
  'CHOOSE_GAIN_ENERGY',
  'CHOOSE_CARDS_FROM_REVEAL',
  'DISTRIBUTE_CARDS',
  'OPPONENT_SACRIFICE_CARD',
  'PLAYER_BOUNCE_ITEM',
  'CHOOSE_SACRIFICE_CARDS',
  'CHOOSE_CARD_MODE_OR_OPTION',
  'CHOOSE_DYNAMIC_COST',
  'CHOOSE_TEMPORAL_SHIFT',
  'CHOOSE_OPPONENT_TARGET',
  'RESOLVE_SIMULTANEOUS_TRIGGERS',
  // ---- Expansion 1: Enchanted Kingdom ----
  'CONFIRM_SHIELD_OF_ZIRA',
  'CHOOSE_STEADFAST_DIE_OPTION',
  'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY',
  'REORDER_TOP_DECK_CARDS',
  'CHOOSE_RAVEN_TARGET',
  'CHOOSE_MULTI_DISCARD_FOR_REDRAW',
  'CHOOSE_DISCARD_HAND_CARD',
  'CHOOSE_STEAL_ENERGY',
  // ---- Expansion 2: Path of Destiny ----
  'CHOOSE_ROLL_DESTINY_DIE',
  'RESOLVE_TWIST_OF_FATE',
  'RESOLVE_URMIAN_TRAP',
  'ARRANGE_SEPULCHRAL_THREE',
  'CHOOSE_ANCIENTS_POTION_TWO_MODES',
  'DECLARE_IGRAMUL_CARD_NAME',
]);
export type InterruptType = z.infer<typeof InterruptTypeSchema>;

/**
 * 标记能量来源：个人储备区 或 独立容器卡牌（如 #04 水之护符）
 */
export const EnergySourceSlotSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('RESERVE'),
    element: ElementTypeSchema,
  }),
  z.object({
    source: z.literal('CARD'),
    cardInstanceId: z.string().min(1),
    element: ElementTypeSchema,
  }),
]);
export type EnergySourceSlot = z.infer<typeof EnergySourceSlotSchema>;

export const SummonPaymentPlanSchema = z.object({
  /** 支付能量来源（默认未传时引擎自动按储备区扣减；涉及水之护符或指定减费时由调用方显式指定） */
  energySources: z.array(EnergySourceSlotSchema).optional(),
  /** 动态自选元素费用（专用于 #31 元素护符） */
  chosenElements: z.array(ElementTypeSchema).optional(),
  /** 使用 #20 财富之手减费时，指定减免哪些元素 */
  reducedElements: z.array(ElementTypeSchema).optional(),
  /** EK_05 自然之灵附加的 1 枚任意元素费用槽位（未传时由引擎自动分配） */
  anyEnergySlots: z.array(EnergySourceSlotSchema).optional(),
});
export type SummonPaymentPlan = z.infer<typeof SummonPaymentPlanSchema>;

const BaseCommandFields = {
  playerId: z.string().min(1),
};

export const PlayerCommandSchema = z.discriminatedUnion('type', [
  z.object({
    ...BaseCommandFields,
    type: z.literal('DRAFT_PICK_CARD'),
    cardInstanceId: z.string().min(1),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('DRAFT_CANCEL_LOCK'),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('ELEMENTAL_CONSTRUCTION_SUBMIT'),
    selectedCardInstanceIds: z.array(z.string().min(1)).length(9),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('SPLIT_LIBRARIES'),
    year1: z.array(z.string().min(1)).min(3).max(4),
    year2: z.array(z.string().min(1)).min(3).max(4),
    year3: z.array(z.string().min(1)).min(3).max(4),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('PICK_SPECIAL_ABILITY_TOKEN'),
    tokenId: SpecialAbilityTokenIdSchema,
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('CANCEL_TOKEN_PICK_LOCK'),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('ROLL_SEASON_DICE'),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('PICK_DIE'),
    dieId: z.string().min(1),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('USE_DIE_STAR'),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('USE_DIE_DRAW'),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('TRANSMUTE_ENERGY'),
    items: z.array(EnergySourceSlotSchema).min(1),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('SUMMON_CARD'),
    cardInstanceId: z.string().min(1),
    fromZone: z.enum(['HAND', 'OTUS', 'DISCARD']).optional(),
    payment: SummonPaymentPlanSchema.optional(),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('ACTIVATE_CARD'),
    cardInstanceId: z.string().min(1),
    payload: z.record(z.unknown()).optional(),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('USE_BONUS_ACTION'),
    bonusType: BonusActionTypeSchema,
    /** 仅 EXCHANGE_ENERGY 时必填：2 枚弃置来源与 2 枚换入目标元素 */
    exchangeOut: z.tuple([EnergySourceSlotSchema, EnergySourceSlotSchema]).optional(),
    exchangeIn: z.tuple([ElementTypeSchema, ElementTypeSchema]).optional(),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('USE_SPECIAL_ABILITY_TOKEN'),
    payload: z.record(z.unknown()).optional(),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('USE_ENCHANTMENT_ACTION'),
    action: z.literal('VISION_DISCARD_TOP'),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('END_TURN'),
  }),
  z.object({
    ...BaseCommandFields,
    type: z.literal('RESOLVE_INTERRUPT'),
    interruptId: z.string().min(1),
    choice: z.record(z.unknown()),
  }),
]);

export type PlayerCommand = z.infer<typeof PlayerCommandSchema>;

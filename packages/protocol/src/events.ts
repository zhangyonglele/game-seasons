import { z } from 'zod';
import {
  BonusActionTypeSchema,
  ElementTypeSchema,
  InterruptTypeSchema,
  SeasonSchema,
} from './commands';
import { EnchantmentIdSchema, SpecialAbilityTokenIdSchema } from './config';

export const GamePhaseSchema = z.enum([
  'SETUP',
  'PRELUDE_DRAFT',
  'PRELUDE_TWIST_OF_FATE',
  'PRELUDE_SPLIT',
  'PRELUDE_TOKEN_PICK',
  'ROUND_ROLL_DICE',
  'ROUND_PICK_DICE',
  'PLAYER_TURN',
  'ROUND_END',
  'GAME_OVER',
]);
export type GamePhase = z.infer<typeof GamePhaseSchema>;

export const DomainEventSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('GAME_STARTED'),
    playerIds: z.array(z.string()),
    seed: z.number().int(),
  }),
  z.object({
    type: z.literal('PHASE_CHANGED'),
    from: GamePhaseSchema,
    to: GamePhaseSchema,
  }),
  z.object({
    type: z.literal('DRAFT_ROUND_COMPLETED'),
    draftRound: z.number().int().min(0).max(12),
  }),
  z.object({
    type: z.literal('LIBRARIES_SPLIT'),
    playerId: z.string(),
  }),
  z.object({
    type: z.literal('DICE_ROLLED'),
    season: SeasonSchema,
    results: z.array(
      z.object({
        dieId: z.string(),
        faceIndex: z.number().int().min(0).max(5),
      }),
    ),
  }),
  z.object({
    type: z.literal('DIE_PICKED'),
    playerId: z.string(),
    dieId: z.string(),
  }),
  z.object({
    type: z.literal('DIE_REROLLED'),
    playerId: z.string(),
    dieId: z.string(),
    fromFaceIndex: z.number().int().min(0).max(5),
    toFaceIndex: z.number().int().min(0).max(5),
    sourceCardInstanceId: z.string().optional(),
  }),
  z.object({
    type: z.literal('ENERGY_GAINED'),
    playerId: z.string(),
    energies: z.array(ElementTypeSchema),
    target: z.enum(['RESERVE', 'CARD_CONTAINER']),
    targetCardInstanceId: z.string().optional(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('ENERGY_LOST'),
    playerId: z.string(),
    energies: z.array(ElementTypeSchema),
    from: z.enum(['RESERVE', 'CARD_CONTAINER']),
    sourceCardInstanceId: z.string().optional(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('ENERGY_TRANSMUTED'),
    playerId: z.string(),
    energies: z.array(ElementTypeSchema),
    crystalsGained: z.number().int().nonnegative(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('CRYSTALS_CHANGED'),
    playerId: z.string(),
    delta: z.number().int(),
    newTotal: z.number().int().nonnegative(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('SUMMONING_GAUGE_CHANGED'),
    playerId: z.string(),
    delta: z.number().int(),
    newGauge: z.number().int().min(0).max(15),
    source: z.string(),
  }),
  z.object({
    type: z.literal('BONUS_ACTION_USED'),
    playerId: z.string(),
    bonusType: BonusActionTypeSchema,
    bonusesUsed: z.number().int().min(1).max(3),
  }),
  z.object({
    type: z.literal('CARD_DRAWN'),
    playerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int().optional(),
    kept: z.boolean(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('CARD_DISCARDED'),
    playerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int().optional(),
    faceUp: z.boolean(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('CARD_SUMMONED'),
    playerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int(),
    source: z.enum(['HAND', 'FREE_EFFECT']),
  }),
  z.object({
    type: z.literal('CARD_ACTIVATED'),
    playerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int(),
  }),
  z.object({
    type: z.literal('CARD_SACRIFICED'),
    playerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('CARD_BOUNCED'),
    playerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('CARD_TRANSFERRED'),
    fromPlayerId: z.string(),
    toPlayerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int(),
  }),
  z.object({
    type: z.literal('INTERRUPT_PUSHED'),
    interruptId: z.string(),
    interruptType: InterruptTypeSchema,
    targetPlayerId: z.string(),
  }),
  z.object({
    type: z.literal('INTERRUPT_RESOLVED'),
    interruptId: z.string(),
    interruptType: InterruptTypeSchema,
    targetPlayerId: z.string(),
  }),
  z.object({
    type: z.literal('SEASON_TRACK_MOVED'),
    fromYear: z.number().int().min(1).max(3),
    fromMonth: z.number().int().min(1).max(12),
    toYear: z.number().int().min(1).max(3),
    toMonth: z.number().int().min(1).max(12),
    steps: z.number().int(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('SEASON_CHANGED'),
    fromSeason: SeasonSchema,
    toSeason: SeasonSchema,
  }),
  z.object({
    type: z.literal('YEAR_CHANGED'),
    fromYear: z.number().int().min(1).max(3),
    toYear: z.number().int().min(1).max(3),
  }),
  z.object({
    type: z.literal('CARDS_UNTAPPED'),
    round: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('FIRST_PLAYER_ROTATED'),
    newFirstPlayerId: z.string(),
  }),
  z.object({
    type: z.literal('ENCHANTMENT_REVEALED'),
    enchantmentId: EnchantmentIdSchema,
  }),
  z.object({
    type: z.literal('SPECIAL_ABILITY_TOKENS_REVEALED'),
    selections: z.record(SpecialAbilityTokenIdSchema),
  }),
  z.object({
    type: z.literal('SPECIAL_ABILITY_TOKEN_USED'),
    playerId: z.string(),
    tokenId: SpecialAbilityTokenIdSchema,
  }),
  z.object({
    type: z.literal('CARD_REVEALED_FROM_DECK'),
    playerId: z.string(),
    cards: z.array(
      z.object({
        cardInstanceId: z.string(),
        cardId: z.number().int(),
      }),
    ),
    source: z.string(),
  }),
  z.object({
    type: z.literal('PRIVATE_PEEK_CARDS'),
    viewerId: z.string(),
    source: z.string(),
    cardCount: z.number().int().nonnegative(),
    cards: z
      .array(
        z.object({
          cardInstanceId: z.string(),
          cardId: z.number().int(),
          ownerId: z.string().optional(),
        }),
      )
      .optional(),
  }),
  z.object({
    type: z.literal('SHIELD_OF_ZIRA_REPLACED'),
    playerId: z.string(),
    shieldInstanceId: z.string(),
    savedCardInstanceId: z.string(),
    savedKind: z.enum(['HAND', 'IN_PLAY']),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('RAVEN_MIMIC_BOUND'),
    playerId: z.string(),
    ravenInstanceId: z.string(),
    targetOwnerId: z.string(),
    targetInstanceId: z.string(),
    targetCardId: z.number().int(),
  }),
  z.object({
    type: z.literal('RAVEN_MIMIC_CLEARED'),
    playerId: z.string(),
    ravenInstanceId: z.string(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('RESERVE_PENALTY_CHANGED'),
    playerId: z.string(),
    permanentReservePenalty: z.number().int().nonnegative(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('DESTINY_DIE_ROLLED'),
    playerId: z.string(),
    faceIndex: z.number().int().min(0).max(5),
    destinyPointsGained: z.number().int().nonnegative(),
    newDestinyPoints: z.number().int().nonnegative(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('CARD_STRAIGHTENED'),
    playerId: z.string(),
    cardInstanceId: z.string(),
    cardId: z.number().int(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('CRYSTAL_GAIN_BLOCKED'),
    playerId: z.string(),
    blockedAmount: z.number().int().positive(),
    source: z.string(),
  }),
  z.object({
    type: z.literal('DEADBOLT_PLACED'),
    sourcePlayerId: z.string(),
    sourceCardInstanceId: z.string(),
    targetPlayerId: z.string(),
    targetCardInstanceId: z.string(),
    targetCardId: z.number().int(),
  }),
  z.object({
    type: z.literal('DEADBOLT_CLEARED'),
    sourceCardInstanceId: z.string(),
    targetCardInstanceId: z.string(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('URMIAN_TRAP_TRIGGERED'),
    cageOwnerId: z.string(),
    cageCardInstanceId: z.string(),
    victimPlayerId: z.string(),
    incomingCardInstanceId: z.string(),
    incomingCardId: z.number().int(),
    action: z.enum(['DISCARD_INCOMING', 'SACRIFICE_IN_PLAY']),
  }),
  z.object({
    type: z.literal('HAND_REVEALED'),
    sourcePlayerId: z.string(),
    declaredCardId: z.number().int(),
    revealedHands: z.array(
      z.object({
        playerId: z.string(),
        cards: z.array(
          z.object({
            cardInstanceId: z.string(),
            cardId: z.number().int(),
          }),
        ),
      }),
    ),
  }),
  z.object({
    type: z.literal('CARD_REMOVED_FROM_GAME'),
    playerId: z.string().nullable(),
    cardInstanceId: z.string(),
    cardId: z.number().int(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('OTUS_ZONE_UPDATED'),
    sourceInstanceId: z.string(),
    cards: z.array(
      z.object({
        cardInstanceId: z.string(),
        cardId: z.number().int(),
      }),
    ),
  }),
  z.object({
    type: z.literal('GAME_ENDED'),
    winnerIds: z.array(z.string()),
    scores: z.array(
      z.object({
        playerId: z.string(),
        totalPrestige: z.number().int(),
        crystals: z.number().int(),
        cardPrestige: z.number().int(),
        endGameBonus: z.number().int(),
        specialAbilityBonus: z.number().int().optional(),
        destinyPoints: z.number().int().nonnegative().optional(),
        destinyBonus: z.number().int().nonnegative().optional(),
        handPenalty: z.number().int(),
        bonusPenalty: z.number().int(),
        cardsInPlayCount: z.number().int(),
      }),
    ),
  }),
]);

export type DomainEvent = z.infer<typeof DomainEventSchema>;

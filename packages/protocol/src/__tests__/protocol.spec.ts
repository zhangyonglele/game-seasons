import { describe, expect, it } from 'vitest';
import {
  ClientMessageSchema,
  DomainEventSchema,
  InterruptTypeSchema,
  PlayerCommandSchema,
  ServerMessageSchema,
  createDefaultGameConfig,
} from '../index';

describe('packages/protocol Zod schemas', () => {
  it('fills sensible defaults for GameConfig', () => {
    const cfg = createDefaultGameConfig({ playerCount: 2 });
    expect(cfg).toEqual({
      playerCount: 2,
      difficulty: 'APPRENTICE',
      useBgaBalanceErrata: true,
      finiteEnergyPool: true,
      manualDiceRoll: false,
      allowUndo: false,
      allowPublicDiscardView: false,
      allowSpectators: true,
      timerPreset: 'UNLIMITED',
      expansions: [],
      enchantmentMode: 'RANDOM',
      enableSpecialAbilityTokens: true,
    });
  });

  it('defines all 27 InterruptTypes (13 base + 8 Enchanted Kingdom + 6 Path of Destiny)', () => {
    expect(InterruptTypeSchema.options).toHaveLength(27);
  });

  it('validates Expansion 2 commands and events', () => {
    expect(
      PlayerCommandSchema.safeParse({
        playerId: 'p1',
        type: 'SUMMON_CARD',
        cardInstanceId: 'card_71_1',
        fromZone: 'OTUS',
      }).success,
    ).toBe(true);

    expect(
      PlayerCommandSchema.safeParse({
        playerId: 'p1',
        type: 'PICK_SPECIAL_ABILITY_TOKEN',
        tokenId: 'SAT_18',
      }).success,
    ).toBe(true);

    expect(
      DomainEventSchema.safeParse({
        type: 'DESTINY_DIE_ROLLED',
        playerId: 'p1',
        faceIndex: 5,
        destinyPointsGained: 3,
        newDestinyPoints: 3,
        source: 'DESTINY_DIE_REPLACE',
      }).success,
    ).toBe(true);

    expect(
      DomainEventSchema.safeParse({
        type: 'ENCHANTMENT_REVEALED',
        enchantmentId: 'POD_01_DIVINE_DESTINY',
      }).success,
    ).toBe(true);
  });

  it('validates Expansion 1 commands and events', () => {
    expect(
      PlayerCommandSchema.safeParse({
        playerId: 'p1',
        type: 'PICK_SPECIAL_ABILITY_TOKEN',
        tokenId: 'SAT_05',
      }).success,
    ).toBe(true);

    expect(
      PlayerCommandSchema.safeParse({
        playerId: 'p1',
        type: 'SPLIT_LIBRARIES',
        year1: ['c1', 'c2', 'c3', 'c4'],
        year2: ['c5', 'c6', 'c7', 'c8'],
        year3: ['c9', 'c10', 'c11', 'c12'],
      }).success,
    ).toBe(true);

    expect(
      PlayerCommandSchema.safeParse({
        playerId: 'p1',
        type: 'USE_ENCHANTMENT_ACTION',
        action: 'VISION_DISCARD_TOP',
      }).success,
    ).toBe(true);

    expect(
      DomainEventSchema.safeParse({
        type: 'ENCHANTMENT_REVEALED',
        enchantmentId: 'EK_10_VISION_OF_DESTINY',
      }).success,
    ).toBe(true);
  });

  it('validates PlayerCommand variants and rejects malformed payloads', () => {
    const validSummon = PlayerCommandSchema.safeParse({
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: 'card_1_a',
      payment: {
        energySources: [
          { source: 'RESERVE', element: 'air' },
          { source: 'CARD', cardInstanceId: 'card_4_a', element: 'air' },
        ],
      },
    });
    expect(validSummon.success).toBe(true);

    const validRoll = PlayerCommandSchema.safeParse({
      playerId: 'p1',
      type: 'ROLL_SEASON_DICE',
    });
    expect(validRoll.success).toBe(true);

    const invalidExchange = PlayerCommandSchema.safeParse({
      playerId: 'p1',
      type: 'USE_BONUS_ACTION',
      bonusType: 'EXCHANGE_ENERGY',
      exchangeIn: ['water'], // must be tuple of 2
    });
    expect(invalidExchange.success).toBe(false);
  });

  it('validates DomainEvent and ClientMessage envelopes', () => {
    const ev = DomainEventSchema.safeParse({
      type: 'CRYSTALS_CHANGED',
      playerId: 'p1',
      delta: 9,
      newTotal: 9,
      source: 'CARD_3',
    });
    expect(ev.success).toBe(true);

    const msg = ClientMessageSchema.safeParse({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: 1,
        expectedVersion: 0,
        command: {
          playerId: 'p1',
          type: 'PICK_DIE',
          dieId: 'winter_1',
        },
      },
    });
    expect(msg.success).toBe(true);

    const pingWithRtt = ClientMessageSchema.safeParse({
      type: 'PING',
      payload: { ts: 1700000000000, rttMs: 42 },
    });
    expect(pingWithRtt.success).toBe(true);

    const latenciesBroadcast = ServerMessageSchema.safeParse({
      type: 'PLAYER_LATENCIES',
      payload: { latencies: { usr_a: 35, usr_b: 128 } },
    });
    expect(latenciesBroadcast.success).toBe(true);

    const undoRespond = ClientMessageSchema.safeParse({
      type: 'GAME_UNDO_RESPOND',
      payload: { requestId: 'undo_1', decision: 'APPROVE' },
    });
    expect(undoRespond.success).toBe(true);

    const undoStateMsg = ServerMessageSchema.safeParse({
      type: 'GAME_UNDO_STATE',
      payload: {
        undoState: {
          enabled: true,
          maxPerPlayer: 1,
          remainingByPlayer: { usr_a: 1, usr_b: 1 },
          canRequest: false,
          cannotRequestReason: '正在等待悔棋确认',
          pendingRequest: {
            requestId: 'undo_1',
            requesterId: 'usr_a',
            requesterName: 'Alice',
            actionSummary: '选择季节骰',
            stateVersion: 4,
            createdAt: 1000,
            expiresAt: 31000,
            approverIds: ['usr_b'],
            votes: { usr_b: 'PENDING' },
          },
        },
        outcome: 'PENDING',
        notice: 'Alice 请求悔棋',
      },
    });
    expect(undoStateMsg.success).toBe(true);
  });
});

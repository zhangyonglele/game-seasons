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
      allowPublicDiscardView: false,
      allowSpectators: true,
      timerPreset: 'UNLIMITED',
      expansions: [],
    });
  });

  it('defines all 13 canonical InterruptTypes from spec 05', () => {
    expect(InterruptTypeSchema.options).toHaveLength(13);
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
  });
});

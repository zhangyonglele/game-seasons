import type { StructuredLogEntry } from '../../adapters/GameClientAdapter';
import { describe, expect, it } from 'vitest';
import { computeCrystalShardCount, extractNewVfxEvents } from '../gameVfxEvents';

function makeLog(id: number, event: StructuredLogEntry['event']): StructuredLogEntry {
  return {
    id,
    year: 1,
    month: 1,
    season: 'winter',
    round: 1,
    event,
  };
}

describe('gameVfxEvents', () => {
  it('detects undo/restart when log cursor rolls back', () => {
    const logs = [
      makeLog(1, {
        type: 'ENERGY_TRANSMUTED',
        playerId: 'p1',
        energies: ['fire'],
        crystalsGained: 3,
        source: 'REGULAR',
      }),
    ];
    const res = extractNewVfxEvents(logs, 5);
    expect(res.reset).toBe(true);
    expect(res.nextLastLogId).toBe(1);
    expect(res.transmutations).toHaveLength(0);
    expect(res.summons).toHaveLength(0);
  });

  it('extracts transmutation events for both regular and card sources', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(1, {
        type: 'ENERGY_TRANSMUTED',
        playerId: 'p1',
        energies: ['water', 'fire'],
        crystalsGained: 5,
        source: 'REGULAR',
      }),
      makeLog(2, {
        type: 'ENERGY_TRANSMUTED',
        playerId: 'p2',
        energies: ['air', 'air', 'air'],
        crystalsGained: 9,
        source: 'BALANCE_OF_ISHTAR',
      }),
    ];

    const res = extractNewVfxEvents(logs, 0);
    expect(res.reset).toBe(false);
    expect(res.nextLastLogId).toBe(2);
    expect(res.transmutations).toEqual([
      {
        logId: 1,
        playerId: 'p1',
        energies: ['water', 'fire'],
        crystalsGained: 5,
        source: 'REGULAR',
      },
      {
        logId: 2,
        playerId: 'p2',
        energies: ['air', 'air', 'air'],
        crystalsGained: 9,
        source: 'BALANCE_OF_ISHTAR',
      },
    ]);
  });

  it('pairs preceding summon payment energy and crystals with HAND summons but not FREE_EFFECT', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(10, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: -3,
        newTotal: 7,
        source: 'SUMMON_COST_CARD_12',
      }),
      makeLog(11, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['water', 'earth'],
        from: 'RESERVE',
        reason: 'SUMMON_COST_CARD_12',
      }),
      makeLog(12, {
        type: 'CARD_SUMMONED',
        playerId: 'p1',
        cardInstanceId: 'c-12',
        cardId: 12,
        source: 'HAND',
      }),
      makeLog(13, {
        type: 'CARD_SUMMONED',
        playerId: 'p1',
        cardInstanceId: 'c-09',
        cardId: 9,
        source: 'FREE_EFFECT',
      }),
    ];

    const res = extractNewVfxEvents(logs, 9);
    expect(res.summons).toHaveLength(2);
    expect(res.summons[0]).toEqual({
      logId: 12,
      playerId: 'p1',
      cardInstanceId: 'c-12',
      cardId: 12,
      source: 'HAND',
      paidEnergies: ['water', 'earth'],
      paidCrystals: 3,
    });
    expect(res.summons[1]).toEqual({
      logId: 13,
      playerId: 'p1',
      cardInstanceId: 'c-09',
      cardId: 9,
      source: 'FREE_EFFECT',
      paidEnergies: [],
      paidCrystals: 0,
    });
  });

  it('maps crystal gains into balanced visual shard counts', () => {
    expect(computeCrystalShardCount(0)).toBe(0);
    expect(computeCrystalShardCount(1)).toBe(1);
    expect(computeCrystalShardCount(4)).toBe(4);
    expect(computeCrystalShardCount(6)).toBe(6);
    expect(computeCrystalShardCount(10)).toBe(8);
    expect(computeCrystalShardCount(28)).toBe(12);
  });
});

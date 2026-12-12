import type { StructuredLogEntry } from '../../adapters/GameClientAdapter';
import { describe, expect, it } from 'vitest';
import { computeSeasonDialAngles } from '../../components/SeasonTransitionVfxLayer';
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
    expect(res.diceResources).toHaveLength(0);
    expect(res.diePicks).toHaveLength(0);
    expect(res.seasonTrackMoves).toHaveLength(0);
    expect(res.seasonTransitions).toHaveLength(0);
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

  it('extracts and merges mandatory season die crystals + energies into a single burst event', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(20, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: 3,
        newTotal: 8,
        source: 'SEASON_DIE_winter_3',
      }),
      makeLog(21, {
        type: 'ENERGY_GAINED',
        playerId: 'p1',
        energies: ['water', 'air'],
        target: 'RESERVE',
        source: 'SEASON_DIE_winter_3',
      }),
      // 非季节骰来源不应混入
      makeLog(22, {
        type: 'ENERGY_GAINED',
        playerId: 'p1',
        energies: ['fire'],
        target: 'RESERVE',
        source: 'CARD_01',
      }),
      makeLog(23, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: 2,
        newTotal: 10,
        source: 'CARD_15_c1',
      }),
    ];

    const res = extractNewVfxEvents(logs, 19);
    expect(res.diceResources).toEqual([
      {
        logId: 21,
        playerId: 'p1',
        dieId: 'winter_3',
        kind: 'MANDATORY',
        energies: ['water', 'air'],
        crystals: 3,
        summonGauge: 0,
      },
    ]);
  });

  it('extracts season die summoning star gains separately from mandatory die gains', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(30, {
        type: 'ENERGY_GAINED',
        playerId: 'p2',
        energies: ['earth'],
        target: 'RESERVE',
        source: 'SEASON_DIE_spring_1',
      }),
      makeLog(31, {
        type: 'SUMMONING_GAUGE_CHANGED',
        playerId: 'p2',
        delta: 1,
        newGauge: 3,
        source: 'SEASON_DIE_STAR_spring_1',
      }),
      // 奖励行动提升召唤等级不属于骰子资源
      makeLog(32, {
        type: 'SUMMONING_GAUGE_CHANGED',
        playerId: 'p2',
        delta: 1,
        newGauge: 4,
        source: 'BONUS_ACTION_GAUGE',
      }),
    ];

    const res = extractNewVfxEvents(logs, 29);
    expect(res.diceResources).toEqual([
      {
        logId: 30,
        playerId: 'p2',
        dieId: 'spring_1',
        kind: 'MANDATORY',
        energies: ['earth'],
        crystals: 0,
        summonGauge: 0,
      },
      {
        logId: 31,
        playerId: 'p2',
        dieId: 'spring_1',
        kind: 'STAR',
        energies: [],
        crystals: 0,
        summonGauge: 1,
      },
    ]);
  });

  it('extracts DIE_PICKED events for die-pick flight animations', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(40, {
        type: 'DIE_PICKED',
        playerId: 'p1',
        dieId: 'winter_2',
      }),
      makeLog(41, {
        type: 'DIE_PICKED',
        playerId: 'p2',
        dieId: 'winter_5',
      }),
    ];

    const res = extractNewVfxEvents(logs, 39);
    expect(res.diePicks).toEqual([
      { logId: 40, playerId: 'p1', dieId: 'winter_2' },
      { logId: 41, playerId: 'p2', dieId: 'winter_5' },
    ]);
  });

  it('extracts SEASON_TRACK_MOVED paired with SEASON_CHANGED and merges YEAR_CHANGED', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(50, {
        type: 'SEASON_TRACK_MOVED',
        fromYear: 1,
        fromMonth: 11,
        toYear: 2,
        toMonth: 2,
        steps: 3,
        source: 'TIME_DIE_autumn_4',
      }),
      makeLog(51, {
        type: 'SEASON_CHANGED',
        fromSeason: 'autumn',
        toSeason: 'winter',
      }),
      makeLog(52, {
        type: 'YEAR_CHANGED',
        fromYear: 1,
        toYear: 2,
      }),
    ];

    const res = extractNewVfxEvents(logs, 49);
    expect(res.seasonTrackMoves).toHaveLength(1);
    expect(res.seasonTransitions).toEqual([
      {
        logId: 52,
        fromSeason: 'autumn',
        toSeason: 'winter',
        fromYear: 1,
        toYear: 2,
        fromMonth: 11,
        toMonth: 2,
        steps: 3,
        source: 'TIME_DIE_autumn_4',
        yearChanged: true,
        unlockedLibraryYear: 2,
      },
    ]);
  });

  it('extracts backward Boots of Time season shift without marking year unlock', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(60, {
        type: 'SEASON_TRACK_MOVED',
        fromYear: 2,
        fromMonth: 1,
        toYear: 1,
        toMonth: 11,
        steps: -2,
        source: 'CARD_07_c7',
      }),
      makeLog(61, {
        type: 'SEASON_CHANGED',
        fromSeason: 'winter',
        toSeason: 'autumn',
      }),
    ];

    const res = extractNewVfxEvents(logs, 59);
    expect(res.seasonTransitions).toEqual([
      {
        logId: 61,
        fromSeason: 'winter',
        toSeason: 'autumn',
        fromYear: 2,
        toYear: 1,
        fromMonth: 1,
        toMonth: 11,
        steps: -2,
        source: 'CARD_07_c7',
        yearChanged: false,
        unlockedLibraryYear: null,
      },
    ]);
  });

  it('emits standalone YEAR_CHANGED transition when an interrupt splits SEASON_CHANGED and YEAR_CHANGED', () => {
    const logs: StructuredLogEntry[] = [
      {
        id: 70,
        year: 3,
        month: 1,
        season: 'winter',
        round: 8,
        event: {
          type: 'YEAR_CHANGED',
          fromYear: 2,
          toYear: 3,
        },
      },
    ];

    const res = extractNewVfxEvents(logs, 69);
    expect(res.seasonTransitions).toEqual([
      {
        logId: 70,
        fromSeason: 'autumn',
        toSeason: 'winter',
        fromYear: 2,
        toYear: 3,
        yearChanged: true,
        unlockedLibraryYear: 3,
      },
    ]);
  });

  it('computes clockwise forward and counter-clockwise backward season dial angles', () => {
    expect(computeSeasonDialAngles('winter', 'spring', false)).toEqual({
      fromDeg: 0,
      toDeg: 90,
    });
    expect(computeSeasonDialAngles('autumn', 'winter', false)).toEqual({
      fromDeg: -90,
      toDeg: 0,
    });
    expect(computeSeasonDialAngles('spring', 'winter', true)).toEqual({
      fromDeg: 90,
      toDeg: 0,
    });
    expect(computeSeasonDialAngles('winter', 'autumn', true)).toEqual({
      fromDeg: 360,
      toDeg: 270,
    });
  });
});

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
    expect(res.energyConversions).toHaveLength(0);
    expect(res.energyRemovals).toHaveLength(0);
    expect(res.crystalFlows).toHaveLength(0);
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

  it('extracts bonus action energy exchange (including mixed reserve + water amulet slots)', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(80, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['fire'],
        from: 'RESERVE',
        reason: 'BONUS_EXCHANGE_ENERGY',
      }),
      makeLog(81, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['earth'],
        from: 'CARD_CONTAINER',
        sourceCardInstanceId: 'card_04_1',
        reason: 'BONUS_EXCHANGE_ENERGY',
      }),
      makeLog(82, {
        type: 'ENERGY_GAINED',
        playerId: 'p1',
        energies: ['water', 'air'],
        target: 'RESERVE',
        source: 'BONUS_EXCHANGE_ENERGY',
      }),
    ];

    const res = extractNewVfxEvents(logs, 79);
    expect(res.energyRemovals).toHaveLength(0);
    expect(res.energyConversions).toEqual([
      {
        logId: 82,
        playerId: 'p1',
        kind: 'EXCHANGE',
        fromEnergies: ['fire', 'earth'],
        toEnergies: ['water', 'air'],
        fromCardInstanceIds: [undefined, 'card_04_1'],
        targetCardInstanceId: undefined,
        sourceCardId: undefined,
        sourceCardInstanceId: undefined,
        sourceLabel: '元素转换',
        source: 'BONUS_EXCHANGE_ENERGY',
      },
    ]);
  });

  it('extracts Mirror of the Seasons (#47), Air Elemental (#40), and Glutton Cauldron (#35) conversions', () => {
    const logs: StructuredLogEntry[] = [
      // #47 四季之镜：付 2 水晶将 2 火转为 2 水
      makeLog(90, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: -2,
        newTotal: 8,
        source: 'CARD_47_card_47_1',
      }),
      makeLog(91, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['fire', 'fire'],
        from: 'RESERVE',
        reason: 'CARD_47_card_47_1',
      }),
      makeLog(92, {
        type: 'ENERGY_GAINED',
        playerId: 'p1',
        energies: ['water', 'water'],
        target: 'RESERVE',
        source: 'CARD_47_card_47_1',
      }),
      // #40 风元素：将对手 p2、p3 的非风能量转为风
      makeLog(93, {
        type: 'ENERGY_LOST',
        playerId: 'p2',
        energies: ['water', 'earth'],
        from: 'RESERVE',
        reason: 'CARD_40_card_40_1',
      }),
      makeLog(94, {
        type: 'ENERGY_GAINED',
        playerId: 'p2',
        energies: ['air', 'air'],
        target: 'RESERVE',
        source: 'CARD_40_card_40_1',
      }),
      // #35 贪婪坩埚装填
      makeLog(95, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['earth'],
        from: 'RESERVE',
        reason: 'CARD_35_LOAD_card_35_1',
      }),
      makeLog(96, {
        type: 'ENERGY_GAINED',
        playerId: 'p1',
        energies: ['earth'],
        target: 'CARD_CONTAINER',
        targetCardInstanceId: 'card_35_1',
        source: 'CARD_35_LOAD_card_35_1',
      }),
    ];

    const res = extractNewVfxEvents(logs, 89);
    expect(res.energyConversions).toHaveLength(3);
    expect(res.energyConversions[0]?.kind).toBe('MIRROR');
    expect(res.energyConversions[0]?.sourceCardId).toBe(47);
    expect(res.energyConversions[1]?.kind).toBe('AIR_ELEMENTAL');
    expect(res.energyConversions[1]?.playerId).toBe('p2');
    expect(res.energyConversions[1]?.toEnergies).toEqual(['air', 'air']);
    expect(res.energyConversions[2]?.kind).toBe('CONTAINER_LOAD');
    expect(res.energyConversions[2]?.targetCardInstanceId).toBe('card_35_1');
    expect(res.crystalFlows).toEqual([
      {
        kind: 'LOSS',
        logId: 90,
        playerId: 'p1',
        amount: 2,
        lossKind: 'PAYMENT',
        source: 'CARD_47_card_47_1',
        sourceCardId: 47,
        sourceCardInstanceId: 'card_47_1',
        sourceLabel: '四季之镜',
      },
    ]);
  });

  it('extracts energy removals for overflow, card costs, curse wipes, and ignores transmute/summon', () => {
    const logs: StructuredLogEntry[] = [
      // 晶化与常规召唤能量消耗不应进入 energyRemovals
      makeLog(100, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['fire'],
        from: 'RESERVE',
        reason: 'TRANSMUTE',
      }),
      makeLog(101, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['water'],
        from: 'RESERVE',
        reason: 'SUMMON_COST_CARD_01',
      }),
      // 溢出弃置
      makeLog(102, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['air', 'earth'],
        from: 'RESERVE',
        reason: 'OVERFLOW_DISCARD',
      }),
      // #34 水晶球消耗 4 能量（2 储备 + 2 水之护符合并）
      makeLog(103, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['fire', 'water'],
        from: 'RESERVE',
        reason: 'CARD_34_SUMMON_card_34_1',
      }),
      makeLog(104, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['earth', 'air'],
        from: 'CARD_CONTAINER',
        sourceCardInstanceId: 'card_04_1',
        reason: 'CARD_34_SUMMON_card_34_1',
      }),
      // #24 梦境药水清库
      makeLog(105, {
        type: 'ENERGY_LOST',
        playerId: 'p2',
        energies: ['water', 'water', 'fire'],
        from: 'RESERVE',
        reason: 'CARD_24_card_24_1',
      }),
    ];

    const res = extractNewVfxEvents(logs, 99);
    expect(res.energyRemovals).toHaveLength(3);
    expect(res.energyRemovals[0]).toMatchObject({
      playerId: 'p1',
      kind: 'OVERFLOW',
      energies: ['air', 'earth'],
      sourceLabel: '储备溢出弃置',
    });
    expect(res.energyRemovals[1]).toMatchObject({
      playerId: 'p1',
      kind: 'CARD_COST',
      energies: ['fire', 'water', 'earth', 'air'],
      fromCardInstanceIds: [undefined, undefined, 'card_04_1', 'card_04_1'],
      sourceCardId: 34,
    });
    expect(res.energyRemovals[2]).toMatchObject({
      playerId: 'p2',
      kind: 'CURSE_WIPE',
      energies: ['water', 'water', 'fire'],
      sourceCardId: 24,
    });
  });

  it('extracts crystal steals (#33 Leech, #11 Figrim, #41 Fairy), attacks (#16 Kairn), and curses (#50)', () => {
    const logs: StructuredLogEntry[] = [
      // #33 奥术水蛭税费
      makeLog(110, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: -1,
        newTotal: 9,
        source: 'SUMMON_TAX_CARD_03',
      }),
      makeLog(111, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p2',
        delta: 1,
        newTotal: 11,
        source: 'ARCANO_LEECH_TAX_card_33_1',
      }),
      // #11 贪婪的菲格里姆从 2 名对手各偷 1 水晶
      makeLog(112, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p2',
        delta: -1,
        newTotal: 10,
        source: 'CARD_11_card_11_1',
      }),
      makeLog(113, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p3',
        delta: -1,
        newTotal: 5,
        source: 'CARD_11_card_11_1',
      }),
      makeLog(114, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: 2,
        newTotal: 11,
        source: 'CARD_11_card_11_1',
      }),
      // #16 毁灭者凯恩弃 1 能量并扣对手 4 水晶
      makeLog(115, {
        type: 'ENERGY_LOST',
        playerId: 'p1',
        energies: ['fire'],
        from: 'RESERVE',
        reason: 'CARD_16_card_16_1',
      }),
      makeLog(116, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p2',
        delta: -4,
        newTotal: 6,
        source: 'CARD_16_card_16_1',
      }),
      // #50 诅咒之魂轮末扣 3 水晶
      makeLog(117, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p3',
        delta: -3,
        newTotal: 2,
        source: 'CARD_50_ROUND_END_card_50_1',
      }),
      // #41 窃贼仙灵（对手 0 水晶时持有者仍 +1 -> 转为 GAIN）
      makeLog(118, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: 1,
        newTotal: 12,
        source: 'CARD_41_card_41_1',
      }),
    ];

    const res = extractNewVfxEvents(logs, 109);
    expect(res.energyRemovals).toHaveLength(1);
    expect(res.energyRemovals[0]?.sourceCardId).toBe(16);

    expect(res.crystalFlows).toEqual([
      {
        kind: 'STEAL',
        logId: 111,
        victims: [{ playerId: 'p1', amount: 1 }],
        targetPlayerId: 'p2',
        gainAmount: 1,
        source: 'ARCANO_LEECH_TAX_card_33_1',
        sourceCardId: 33,
        sourceCardInstanceId: 'card_33_1',
        sourceLabel: '奥术水蛭税费',
      },
      {
        kind: 'STEAL',
        logId: 114,
        victims: [
          { playerId: 'p2', amount: 1 },
          { playerId: 'p3', amount: 1 },
        ],
        targetPlayerId: 'p1',
        gainAmount: 2,
        source: 'CARD_11_card_11_1',
        sourceCardId: 11,
        sourceCardInstanceId: 'card_11_1',
        sourceLabel: '贪婪的菲格里姆',
      },
      {
        kind: 'LOSS',
        logId: 116,
        playerId: 'p2',
        amount: 4,
        lossKind: 'ATTACK',
        source: 'CARD_16_card_16_1',
        sourceCardId: 16,
        sourceCardInstanceId: 'card_16_1',
        sourceLabel: '毁灭者凯恩',
      },
      {
        kind: 'LOSS',
        logId: 117,
        playerId: 'p3',
        amount: 3,
        lossKind: 'CURSE',
        source: 'CARD_50_ROUND_END_card_50_1',
        sourceCardId: 50,
        sourceCardInstanceId: 'card_50_1',
        sourceLabel: '奥尼斯的诅咒之魂·轮末',
      },
      {
        kind: 'GAIN',
        logId: 118,
        playerId: 'p1',
        amount: 1,
        source: 'CARD_41_card_41_1',
        sourceCardId: 41,
        sourceCardInstanceId: 'card_41_1',
        sourceLabel: '窃贼仙灵',
      },
    ]);
  });

  it('extracts Die of Destiny roll resources (destiny points + POD_06 Force of Destiny + face crystals/gauge) without leaking crystalFlows', () => {
    const logs: StructuredLogEntry[] = [
      // 玩家 1 掷出命运之骰面 #3（+3 水晶 +2 命运点）并叠加结界 POD_06 命运之力（+3 水晶）
      makeLog(130, {
        type: 'DESTINY_DIE_ROLLED',
        playerId: 'p1',
        faceIndex: 3,
        destinyPointsGained: 2,
        newDestinyPoints: 2,
        source: 'REPLACE_SEASON_DIE',
      }),
      makeLog(131, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: 3,
        newTotal: 3,
        source: 'POD_06_FORCE_OF_DESTINY',
      }),
      makeLog(132, {
        type: 'CRYSTALS_CHANGED',
        playerId: 'p1',
        delta: 3,
        newTotal: 6,
        source: 'DESTINY_DIE_REPLACE_SEASON_DIE',
      }),
      // 玩家 2 掷出命运之骰面 #2（+1 召唤等级 +1 命运点，SAT_16 叠加）
      makeLog(133, {
        type: 'DESTINY_DIE_ROLLED',
        playerId: 'p2',
        faceIndex: 2,
        destinyPointsGained: 1,
        newDestinyPoints: 1,
        source: 'SAT_16_STACK_WITH_SEASON_DIE',
      }),
      makeLog(134, {
        type: 'SUMMONING_GAUGE_CHANGED',
        playerId: 'p2',
        delta: 1,
        newGauge: 2,
        source: 'DESTINY_DIE_SAT_16_STACK_WITH_SEASON_DIE',
      }),
    ];

    const res = extractNewVfxEvents(logs, 129);
    expect(res.crystalFlows).toHaveLength(0);
    expect(res.diceResources).toEqual([
      {
        logId: 132,
        playerId: 'p1',
        dieId: 'DESTINY_3',
        kind: 'DESTINY',
        energies: [],
        crystals: 6,
        summonGauge: 0,
        destinyPoints: 2,
        afterDestinyRoll: true,
      },
      {
        logId: 134,
        playerId: 'p2',
        dieId: 'DESTINY_2',
        kind: 'DESTINY',
        energies: [],
        crystals: 0,
        summonGauge: 1,
        destinyPoints: 1,
        afterDestinyRoll: true,
      },
    ]);
  });

  it('extracts Die of Destiny chosen energies (CHOOSE_GAIN_ENERGY) as DESTINY dice resource VFX', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(140, {
        type: 'ENERGY_GAINED',
        playerId: 'p1',
        energies: ['fire', 'water'],
        target: 'RESERVE',
        source: 'DESTINY_DIE_REPLACE_SEASON_DIE',
      }),
      makeLog(141, {
        type: 'ENERGY_GAINED',
        playerId: 'p2',
        energies: ['air'],
        target: 'RESERVE',
        source: 'DESTINY_DIE_SAT_16_STACK_WITH_SEASON_DIE',
      }),
    ];

    const res = extractNewVfxEvents(logs, 139);
    expect(res.diceResources).toEqual([
      {
        logId: 140,
        playerId: 'p1',
        dieId: 'DESTINY_DIE',
        kind: 'DESTINY',
        energies: ['fire', 'water'],
        crystals: 0,
        summonGauge: 0,
        destinyPoints: 0,
      },
      {
        logId: 141,
        playerId: 'p2',
        dieId: 'DESTINY_DIE',
        kind: 'DESTINY',
        energies: ['air'],
        crystals: 0,
        summonGauge: 0,
        destinyPoints: 0,
      },
    ]);
  });
});

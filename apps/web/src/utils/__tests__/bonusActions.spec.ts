import { describe, expect, it } from 'vitest';
import type { StructuredLogEntry } from '../../adapters/GameClientAdapter';
import {
  buildBonusActivationFeedback,
  countTurnBonusUsage,
  getBonusActionPenaltyPreview,
  hasRegularTransmutedThisRound,
} from '../bonusActions';

function makeLog(
  id: number,
  round: number,
  event: StructuredLogEntry['event'],
): StructuredLogEntry {
  return {
    id,
    year: 1,
    month: 1,
    season: 'winter',
    round,
    event,
  };
}

describe('bonusActions helpers', () => {
  it('computes penalty progression across all 3 bonus slots and clamps at limit', () => {
    expect(getBonusActionPenaltyPreview(0)).toEqual({
      usedCount: 0,
      nextUsed: 1,
      remainingAfter: 2,
      currentPenalty: 0,
      nextPenalty: 5,
      deltaPenalty: 5,
      isLimitReached: false,
    });

    expect(getBonusActionPenaltyPreview(1)).toEqual({
      usedCount: 1,
      nextUsed: 2,
      remainingAfter: 1,
      currentPenalty: 5,
      nextPenalty: 12,
      deltaPenalty: 7,
      isLimitReached: false,
    });

    expect(getBonusActionPenaltyPreview(2)).toEqual({
      usedCount: 2,
      nextUsed: 3,
      remainingAfter: 0,
      currentPenalty: 12,
      nextPenalty: 20,
      deltaPenalty: 8,
      isLimitReached: false,
    });

    expect(getBonusActionPenaltyPreview(3)).toEqual({
      usedCount: 3,
      nextUsed: 3,
      remainingAfter: 0,
      currentPenalty: 20,
      nextPenalty: 20,
      deltaPenalty: 0,
      isLimitReached: true,
    });
  });

  it('counts bonus action activations scoped to current round and player', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(1, 1, {
        type: 'BONUS_ACTION_USED',
        playerId: 'p1',
        bonusType: 'ENHANCED_TRANSMUTATION',
        bonusesUsed: 1,
      }),
      makeLog(2, 2, {
        type: 'BONUS_ACTION_USED',
        playerId: 'p1',
        bonusType: 'INCREASE_SUMMONING_GAUGE',
        bonusesUsed: 2,
      }),
      makeLog(3, 2, {
        type: 'BONUS_ACTION_USED',
        playerId: 'p1',
        bonusType: 'INCREASE_SUMMONING_GAUGE',
        bonusesUsed: 3,
      }),
      makeLog(4, 2, {
        type: 'BONUS_ACTION_USED',
        playerId: 'p2',
        bonusType: 'EXCHANGE_ENERGY',
        bonusesUsed: 1,
      }),
    ];

    expect(countTurnBonusUsage(logs, 2, 'p1')).toEqual({
      EXCHANGE_ENERGY: 0,
      ENHANCED_TRANSMUTATION: 0,
      INCREASE_SUMMONING_GAUGE: 2,
      ENHANCED_DRAW: 0,
      OLAF_DRAW_CARD: 0,
    });

    expect(countTurnBonusUsage(logs, 1, 'p1')).toEqual({
      EXCHANGE_ENERGY: 0,
      ENHANCED_TRANSMUTATION: 1,
      INCREASE_SUMMONING_GAUGE: 0,
      ENHANCED_DRAW: 0,
      OLAF_DRAW_CARD: 0,
    });
  });

  it('detects whether player has already performed regular transmutation this round', () => {
    const logs: StructuredLogEntry[] = [
      makeLog(1, 2, {
        type: 'ENERGY_TRANSMUTED',
        playerId: 'p1',
        energies: ['water'],
        crystalsGained: 3,
        source: 'CARD_EFFECT',
      }),
      makeLog(2, 3, {
        type: 'ENERGY_TRANSMUTED',
        playerId: 'p1',
        energies: ['fire'],
        crystalsGained: 4,
        source: 'REGULAR',
      }),
    ];

    expect(hasRegularTransmutedThisRound(logs, 2, 'p1')).toBe(false);
    expect(hasRegularTransmutedThisRound(logs, 3, 'p1')).toBe(true);
    expect(hasRegularTransmutedThisRound(logs, 3, 'p2')).toBe(false);
  });

  it('builds tailored activation feedback messages for each bonus type', () => {
    const mockPlayer = {
      bonusesUsed: 2,
      summoningGauge: 4,
      inPlay: [{ instanceId: 'c1' }] as never[],
      turnFlags: {
        transmuteBonusFromAction: 2,
      },
    };

    const transmuteFb = buildBonusActivationFeedback('ENHANCED_TRANSMUTATION', mockPlayer);
    expect(transmuteFb.title).toContain('+2');
    expect(transmuteFb.detail).toContain('2/3');
    expect(transmuteFb.accent).toBe('fuchsia');

    const gaugeFb = buildBonusActivationFeedback('INCREASE_SUMMONING_GAUGE', mockPlayer);
    expect(gaugeFb.title).toContain('4');
    expect(gaugeFb.detail).toContain('1/4');
    expect(gaugeFb.accent).toBe('amber');

    const exchangeFb = buildBonusActivationFeedback('EXCHANGE_ENERGY', mockPlayer);
    expect(exchangeFb.title).toContain('元素转换');
    expect(exchangeFb.accent).toBe('emerald');

    const drawFb = buildBonusActivationFeedback('ENHANCED_DRAW', mockPlayer);
    expect(drawFb.title).toContain('强化抽牌');
    expect(drawFb.accent).toBe('violet');
  });
});

import type { FinalPlayerScore } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import {
  buildSettlementCeremonyPlan,
  computeRunningTotalsAtCategories,
  computeSettlementOrbCount,
  getScoreCategoryDelta,
  type SettlementCategoryKey,
} from '../settlementVfx';

function makeScore(overrides: Partial<FinalPlayerScore> = {}): FinalPlayerScore {
  const base: FinalPlayerScore = {
    playerId: 'p1',
    crystals: 30,
    cardPrestige: 40,
    endGameBonus: 12,
    specialAbilityBonus: 0,
    destinyPoints: 0,
    destinyBonus: 0,
    handPenalty: 5,
    bonusPenalty: 12,
    cardsInPlayCount: 8,
    totalPrestige: 0,
    ...overrides,
  };
  base.totalPrestige =
    overrides.totalPrestige ??
    base.crystals +
      base.cardPrestige +
      base.endGameBonus +
      base.specialAbilityBonus +
      base.destinyBonus -
      base.handPenalty -
      base.bonusPenalty;
  return base;
}

describe('settlementVfx choreography', () => {
  it('skips zero-value categories and orders active waves monotonically', () => {
    const p1 = makeScore({
      playerId: 'p1',
      crystals: 42,
      cardPrestige: 55,
      endGameBonus: 0,
      specialAbilityBonus: 0,
      destinyBonus: 0,
      handPenalty: 0,
      bonusPenalty: 5,
    });
    const p2 = makeScore({
      playerId: 'p2',
      crystals: 36,
      cardPrestige: 48,
      endGameBonus: 0,
      specialAbilityBonus: 0,
      destinyBonus: 0,
      handPenalty: 0,
      bonusPenalty: 0,
    });

    const plan = buildSettlementCeremonyPlan([p1, p2], false);
    expect(plan.waves.map((w) => w.category)).toEqual(['crystals', 'cardPrestige', 'bonusPenalty']);
    expect(plan.waves[2]!.contributions).toHaveLength(1);
    expect(plan.waves[2]!.contributions[0]!.delta).toBe(-5);

    for (let i = 1; i < plan.waves.length; i++) {
      expect(plan.waves[i]!.startMs).toBeGreaterThan(plan.waves[i - 1]!.endMs);
    }
    expect(plan.coronationMs).toBeGreaterThan(plan.waves[plan.waves.length - 1]!.endMs);
    expect(plan.completeMs).toBeGreaterThan(plan.coronationMs);
  });

  it('includes destinyBonus wave only when showDestinyColumn is true and non-zero', () => {
    const p1 = makeScore({ playerId: 'p1', destinyPoints: 4, destinyBonus: 20 });
    const withoutDestiny = buildSettlementCeremonyPlan([p1], false);
    const withDestiny = buildSettlementCeremonyPlan([p1], true);

    expect(withoutDestiny.waves.some((w) => w.category === 'destinyBonus')).toBe(false);
    expect(withDestiny.waves.some((w) => w.category === 'destinyBonus')).toBe(true);
  });

  it('computes signed deltas and progressive running totals accurately including negative scores', () => {
    const p1 = makeScore({
      playerId: 'p1',
      crystals: 20,
      cardPrestige: -10,
      endGameBonus: 15,
      specialAbilityBonus: -7,
      handPenalty: 10,
      bonusPenalty: 5,
    });

    expect(getScoreCategoryDelta(p1, 'cardPrestige')).toBe(-10);
    expect(getScoreCategoryDelta(p1, 'handPenalty')).toBe(-10);
    expect(getScoreCategoryDelta(p1, 'bonusPenalty')).toBe(-5);

    const revealed = new Set<SettlementCategoryKey>(['crystals', 'cardPrestige']);
    expect(computeRunningTotalsAtCategories([p1], revealed, false)).toEqual({ p1: 10 });

    revealed.add('endGameBonus');
    revealed.add('specialAbilityBonus');
    revealed.add('handPenalty');
    revealed.add('bonusPenalty');
    expect(computeRunningTotalsAtCategories([p1], revealed, false)).toEqual({ p1: 3 });
    expect(computeRunningTotalsAtCategories([p1], new Set(), true)).toEqual({
      p1: p1.totalPrestige,
    });
  });

  it('scales orb counts smoothly between 2 and 6 and handles all-zero matches', () => {
    expect(computeSettlementOrbCount(0)).toBe(0);
    expect(computeSettlementOrbCount(3)).toBe(2);
    expect(computeSettlementOrbCount(-12)).toBe(3);
    expect(computeSettlementOrbCount(40)).toBe(5);
    expect(computeSettlementOrbCount(120)).toBe(6);

    const zeroPlayer = makeScore({
      playerId: 'p1',
      crystals: 0,
      cardPrestige: 0,
      endGameBonus: 0,
      specialAbilityBonus: 0,
      destinyBonus: 0,
      handPenalty: 0,
      bonusPenalty: 0,
      totalPrestige: 0,
    });
    const plan = buildSettlementCeremonyPlan([zeroPlayer], false);
    expect(plan.waves).toHaveLength(0);
    expect(plan.coronationMs).toBeGreaterThan(0);
    expect(plan.maxScoreScale).toBeGreaterThanOrEqual(20);
  });
});

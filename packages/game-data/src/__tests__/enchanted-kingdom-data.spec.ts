import { describe, expect, it } from 'vitest';
import {
  ALL_CARD_DEFINITIONS,
  CARD_DEFINITIONS,
  EK_CARD_DEFINITIONS,
  EK_ENCHANTMENT_DEFINITIONS,
  EK_FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
  EK_SPECIAL_ABILITY_TOKENS,
  FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
  getBaseResourceCost,
  getCardDefinition,
  getEnchantmentDefinition,
  getEnergyStockpilePerElement,
  getSpecialAbilityTokenDefinition,
} from '../index';

describe('Expansion 1: Enchanted Kingdom static data', () => {
  it('defines 20 unique cards (#51-#70) with 2 copies each (40 cards total) while preserving base 50', () => {
    expect(CARD_DEFINITIONS).toHaveLength(50);
    expect(EK_CARD_DEFINITIONS).toHaveLength(20);
    expect(ALL_CARD_DEFINITIONS).toHaveLength(70);

    const ids = EK_CARD_DEFINITIONS.map((c) => c.id);
    expect(new Set(ids).size).toBe(20);
    expect(Math.min(...ids)).toBe(51);
    expect(Math.max(...ids)).toBe(70);

    const totalCopies = EK_CARD_DEFINITIONS.reduce((sum, c) => sum + c.copies, 0);
    expect(totalCopies).toBe(40);

    for (let id = 51; id <= 70; id++) {
      const def = getCardDefinition(id);
      expect(def.id).toBe(id);
      expect(def.expansionSet).toBe('ENCHANTED_KINGDOM');
    }
  });

  it('verifies critical EK card costs, prestige points, and flags', () => {
    const lantern = getCardDefinition(56);
    expect(lantern.prestigePoints).toBe(24);
    expect(lantern.flags?.cannotEnterPlayViaOtherCards).toBe(true);
    expect(lantern.flags?.reducesReserveCapacityBy1).toBe(true);
    expect(getBaseResourceCost(lantern, 2, true)).toEqual({ energies: { water: 3, air: 3 } });

    const shield = getCardDefinition(63);
    expect(shield.flags?.isReplacementShield).toBe(true);
    expect(shield.prestigePoints).toBe(5);

    const ratty = getCardDefinition(70);
    expect(getBaseResourceCost(ratty, 2, true)).toEqual({ crystals: 2 });
    expect(getBaseResourceCost(ratty, 3, true)).toEqual({ crystals: 4 });
    expect(getBaseResourceCost(ratty, 4, true)).toEqual({ crystals: 6 });
  });

  it('defines all 10 Enchantments (EK_01..EK_10) and 12 Special Ability Tokens (SAT_01..SAT_12)', () => {
    expect(EK_ENCHANTMENT_DEFINITIONS).toHaveLength(10);
    expect(EK_ENCHANTMENT_DEFINITIONS.filter((e) => e.affectsPhase === 'PRELUDE')).toHaveLength(3);
    expect(EK_ENCHANTMENT_DEFINITIONS.filter((e) => e.affectsPhase === 'TOURNAMENT')).toHaveLength(
      7,
    );
    expect(getEnchantmentDefinition('EK_05_NATURE_SPIRIT').nameZh).toBe('自然之灵');

    expect(EK_SPECIAL_ABILITY_TOKENS).toHaveLength(12);
    const sat5 = getSpecialAbilityTokenDefinition('SAT_05');
    expect(sat5.isPermanentPassive).toBe(true);
    expect(sat5.prestigeModifier).toBe('HAND_CARD_PLUS_3');
    expect(getSpecialAbilityTokenDefinition('SAT_08').prestigeModifier).toBe(18);
  });

  it('computes dynamic energy stockpile limit (16 base / 20 with Enchanted Kingdom)', () => {
    expect(getEnergyStockpilePerElement([])).toBe(FINITE_ENERGY_STOCKPILE_PER_ELEMENT);
    expect(getEnergyStockpilePerElement(['ENCHANTED_KINGDOM'])).toBe(
      EK_FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
    );
    expect(EK_FINITE_ENERGY_STOCKPILE_PER_ELEMENT).toBe(20);
  });
});

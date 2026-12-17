import { describe, expect, it } from 'vitest';
import {
  ALL_CARD_DEFINITIONS,
  ALL_ENCHANTMENT_DEFINITIONS,
  ALL_SPECIAL_ABILITY_TOKENS,
  DESTINY_POINTS_FIRST_BONUS,
  DESTINY_POINTS_TIED_FIRST_BONUS,
  DIE_OF_DESTINY_FACES,
  POD_CARD_DEFINITIONS,
  POD_ENCHANTMENT_DEFINITIONS,
  POD_SPECIAL_ABILITY_TOKENS,
  REPLICA_CARD_DEFINITION,
  REPLICA_CARD_ID,
  REPLICA_STOCKPILE_INITIAL,
  getBaseResourceCost,
  getCardDefinition,
  getEnchantmentDefinition,
  getSpecialAbilityTokenDefinition,
} from '../index';

describe('Expansion 2: Path of Destiny static data', () => {
  it('defines 21 unique cards (#71-#91) with 2 copies each (42 cards total) and Replica (#999)', () => {
    expect(POD_CARD_DEFINITIONS).toHaveLength(21);
    expect(ALL_CARD_DEFINITIONS).toHaveLength(91);

    const ids = POD_CARD_DEFINITIONS.map((c) => c.id);
    expect(new Set(ids).size).toBe(21);
    expect(Math.min(...ids)).toBe(71);
    expect(Math.max(...ids)).toBe(91);

    const totalCopies = POD_CARD_DEFINITIONS.reduce((sum, c) => sum + c.copies, 0);
    expect(totalCopies).toBe(42);

    for (let id = 71; id <= 91; id++) {
      const def = getCardDefinition(id);
      expect(def.id).toBe(id);
      expect(def.expansionSet).toBe('PATH_OF_DESTINY');
    }

    expect(REPLICA_CARD_ID).toBe(999);
    expect(REPLICA_STOCKPILE_INITIAL).toBe(10);
    expect(getCardDefinition(999)).toBe(REPLICA_CARD_DEFINITION);
    expect(REPLICA_CARD_DEFINITION.prestigePoints).toBe(7);
    expect(REPLICA_CARD_DEFINITION.flags?.isReplicaTokenCard).toBe(true);
    expect(REPLICA_CARD_DEFINITION.cost.unplayableInTournament).toBe(true);
  });

  it('verifies critical POD card costs, flags, and aliases', () => {
    const magma = getCardDefinition(72);
    expect(getBaseResourceCost(magma, 2, true)).toEqual({ energies: { fire: 1 } });
    expect(getBaseResourceCost(magma, 3, true)).toEqual({ energies: { fire: 2 } });
    expect(getBaseResourceCost(magma, 4, true)).toEqual({ energies: { fire: 3 } });
    expect(magma.flags?.sacrificesSelfOnActivate).toBe(true);

    const twist = getCardDefinition(73);
    expect(twist.flags?.isPreludeOnly).toBe(true);
    expect(twist.cost.unplayableInTournament).toBe(true);
    expect(twist.timings).toEqual(['PRELUDE']);

    const chrono = getCardDefinition(82);
    expect(getBaseResourceCost(chrono, 2, true)).toEqual({
      energies: { water: 1, earth: 1 },
      crystals: 2,
    });
    expect(getBaseResourceCost(chrono, 3, true)).toEqual({
      energies: { water: 1, earth: 1 },
      crystals: 1,
    });
    expect(getBaseResourceCost(chrono, 4, true)).toEqual({
      energies: { water: 1, earth: 1 },
    });

    const minion = getCardDefinition(88);
    expect(minion.prestigePoints).toBe(-5);
    expect(minion.flags?.blocksCrystalGain).toBe(true);

    const nightshade = getCardDefinition(90);
    expect(nightshade.nameEn).toBe('Crafty Nightshade');
    expect(nightshade.aliasesEn).toContain('Malicious Nightshade');

    const igramul = getCardDefinition(91);
    expect(igramul.prestigePoints).toBe(7);
    expect(getBaseResourceCost(igramul, 2, true)).toEqual({ crystals: 3 });
  });

  it('defines 10 POD enchantments, 6 POD ability tokens, and 6 Die of Destiny faces', () => {
    expect(POD_ENCHANTMENT_DEFINITIONS).toHaveLength(10);
    expect(ALL_ENCHANTMENT_DEFINITIONS).toHaveLength(20);
    expect(POD_ENCHANTMENT_DEFINITIONS.filter((e) => e.enablesDieOfDestiny)).toHaveLength(2);
    expect(getEnchantmentDefinition('POD_01_DIVINE_DESTINY').enablesDieOfDestiny).toBe(true);
    expect(getEnchantmentDefinition('POD_06_FORCE_OF_DESTINY').enablesDieOfDestiny).toBe(true);
    expect(getEnchantmentDefinition('POD_10_CROSSED_PATHS').affectsPhase).toBe('PRELUDE');

    expect(POD_SPECIAL_ABILITY_TOKENS).toHaveLength(6);
    expect(ALL_SPECIAL_ABILITY_TOKENS).toHaveLength(18);
    expect(getSpecialAbilityTokenDefinition('SAT_16').requiresDieOfDestiny).toBe(true);
    expect(getSpecialAbilityTokenDefinition('SAT_18').usableInYear3).toBe(false);

    expect(DIE_OF_DESTINY_FACES).toHaveLength(6);
    expect(DIE_OF_DESTINY_FACES[0]).toEqual({ faceIndex: 0, anyEnergies: 1, destinyPoints: 2 });
    expect(DIE_OF_DESTINY_FACES[1]).toEqual({ faceIndex: 1, anyEnergies: 2, destinyPoints: 1 });
    expect(DIE_OF_DESTINY_FACES[2]).toEqual({ faceIndex: 2, summonGauge: 1, destinyPoints: 1 });
    expect(DIE_OF_DESTINY_FACES[3]).toEqual({ faceIndex: 3, crystals: 3, destinyPoints: 2 });
    expect(DIE_OF_DESTINY_FACES[4]).toEqual({ faceIndex: 4, crystals: 1, destinyPoints: 2 });
    expect(DIE_OF_DESTINY_FACES[5]).toEqual({ faceIndex: 5, destinyPoints: 3 });

    expect(DESTINY_POINTS_FIRST_BONUS).toBe(20);
    expect(DESTINY_POINTS_TIED_FIRST_BONUS).toBe(10);
  });
});

import { describe, expect, it } from 'vitest';
import {
  ALL_SEASON_DICE,
  APPRENTICE_PRESET_DECKS,
  ADVANCED_CARD_IDS,
  BASIC_CARD_IDS,
  BONUS_ACTION_PENALTIES,
  CARD_BY_ID,
  CARD_DEFINITIONS,
  DEFAULT_RESERVE_CAPACITY,
  DICE_PER_SEASON_TOTAL,
  ELEMENTS_ORDER,
  FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
  GRIMOIRE_MAX_RESERVE_CAPACITY,
  MAX_SUMMONING_GAUGE,
  SEASON_DICE_POOL,
  SEASONS_ORDER,
  getBaseResourceCost,
  getBonusActionPenalty,
  getCardDefinition,
  getDefaultPresetSplit,
  getEffectiveCardTimings,
  getRareElementForSeason,
  getSeasonFromMonth,
  getTransmutationRate,
} from '../index';

describe('packages/game-data static invariants', () => {
  describe('cards (01–50)', () => {
    it('contains exactly 50 unique cards numbered 1..50 with 2 copies each (100 total)', () => {
      expect(CARD_DEFINITIONS).toHaveLength(50);

      const ids = CARD_DEFINITIONS.map((c) => c.id);
      expect(new Set(ids).size).toBe(50);
      expect(ids).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));

      const totalCopies = CARD_DEFINITIONS.reduce((sum, c) => sum + c.copies, 0);
      expect(totalCopies).toBe(100);

      for (const card of CARD_DEFINITIONS) {
        expect(card.copies).toBe(2);
        expect(CARD_BY_ID[card.id]).toBe(card);
        expect(getCardDefinition(card.id)).toBe(card);
      }
    });

    it('partitions tiers cleanly into 01–30 BASIC and 31–50 ADVANCED', () => {
      expect(BASIC_CARD_IDS).toHaveLength(30);
      expect(ADVANCED_CARD_IDS).toHaveLength(20);
      expect(BASIC_CARD_IDS[0]).toBe(1);
      expect(BASIC_CARD_IDS[29]).toBe(30);
      expect(ADVANCED_CARD_IDS[0]).toBe(31);
      expect(ADVANCED_CARD_IDS[19]).toBe(50);
    });

    it('encodes verified errata and special flags accurately', () => {
      // #05 Balance of Ishtar: 2 crystals (BGA) vs 6 crystals (2012 legacy)
      const ishtar = getCardDefinition(5);
      expect(getBaseResourceCost(ishtar, 2, true)).toEqual({ crystals: 2 });
      expect(getBaseResourceCost(ishtar, 2, false)).toEqual({ crystals: 6 });

      // #18 Bespelled Grimoire: cap 10 non-stacking
      expect(getCardDefinition(18).flags?.setsReserveCapacityTo10NonStacking).toBe(true);

      // #04 Amulet of Water & #35 Glutton Cauldron: independent containers
      expect(getCardDefinition(4).flags?.hasIndependentEnergyContainer).toBe(true);
      expect(getCardDefinition(35).flags?.hasIndependentEnergyContainer).toBe(true);

      // #43 Idol of the Familiar: SUMMON+ACTIVATE (BGA) vs ACTIVATE only (2012 legacy)
      const idol = getCardDefinition(43);
      expect(getEffectiveCardTimings(idol, true)).toEqual(['SUMMON', 'ACTIVATE']);
      expect(getEffectiveCardTimings(idol, false)).toEqual(['ACTIVATE']);

      // Negative prestige cards (#42 = -10, #50 = -5)
      expect(getCardDefinition(42).prestigePoints).toBe(-10);
      expect(getCardDefinition(50).prestigePoints).toBe(-5);
    });
  });

  describe('apprentice preset decks', () => {
    it('provides 4 preset decks of 9 cards each, all from 01–30 BASIC pool', () => {
      expect(APPRENTICE_PRESET_DECKS).toHaveLength(4);

      const globalCardCount = new Map<number, number>();
      for (let i = 0; i < APPRENTICE_PRESET_DECKS.length; i++) {
        const deck = APPRENTICE_PRESET_DECKS[i]!;
        expect(deck).toHaveLength(9);
        // No duplicate card inside the same preset deck
        expect(new Set(deck).size).toBe(9);

        for (const cardId of deck) {
          const card = getCardDefinition(cardId);
          expect(card.tier).toBe('BASIC');
          expect(cardId).toBeGreaterThanOrEqual(1);
          expect(cardId).toBeLessThanOrEqual(30);
          globalCardCount.set(cardId, (globalCardCount.get(cardId) ?? 0) + 1);
        }

        const split = getDefaultPresetSplit(i);
        expect([...split.year1, ...split.year2, ...split.year3]).toEqual([...deck]);
      }

      // Across all 4 presets simultaneously (4-player game), no card exceeds 2 copies
      for (const [, count] of globalCardCount) {
        expect(count).toBeLessThanOrEqual(2);
      }
    });
  });

  describe('constants and transmutation chart', () => {
    it('maps months 1..12 to the 4 seasons correctly', () => {
      expect(getSeasonFromMonth(1)).toBe('winter');
      expect(getSeasonFromMonth(3)).toBe('winter');
      expect(getSeasonFromMonth(4)).toBe('spring');
      expect(getSeasonFromMonth(6)).toBe('spring');
      expect(getSeasonFromMonth(7)).toBe('summer');
      expect(getSeasonFromMonth(9)).toBe('summer');
      expect(getSeasonFromMonth(10)).toBe('autumn');
      expect(getSeasonFromMonth(12)).toBe('autumn');
    });

    it('matches the official transmutation chart for all 4 seasons', () => {
      // Winter: water/air=1, fire=2, earth=3
      expect(getTransmutationRate('winter', 'water')).toBe(1);
      expect(getTransmutationRate('winter', 'air')).toBe(1);
      expect(getTransmutationRate('winter', 'fire')).toBe(2);
      expect(getTransmutationRate('winter', 'earth')).toBe(3);

      // Spring: earth/water=1, air=2, fire=3
      expect(getTransmutationRate('spring', 'earth')).toBe(1);
      expect(getTransmutationRate('spring', 'water')).toBe(1);
      expect(getTransmutationRate('spring', 'air')).toBe(2);
      expect(getTransmutationRate('spring', 'fire')).toBe(3);

      // Summer: fire/earth=1, water=2, air=3
      expect(getTransmutationRate('summer', 'fire')).toBe(1);
      expect(getTransmutationRate('summer', 'earth')).toBe(1);
      expect(getTransmutationRate('summer', 'water')).toBe(2);
      expect(getTransmutationRate('summer', 'air')).toBe(3);

      // Autumn: air/fire=1, earth=2, water=3
      expect(getTransmutationRate('autumn', 'air')).toBe(1);
      expect(getTransmutationRate('autumn', 'fire')).toBe(1);
      expect(getTransmutationRate('autumn', 'earth')).toBe(2);
      expect(getTransmutationRate('autumn', 'water')).toBe(3);
    });

    it('enforces track bounds and bonus penalties', () => {
      expect(DEFAULT_RESERVE_CAPACITY).toBe(7);
      expect(GRIMOIRE_MAX_RESERVE_CAPACITY).toBe(10);
      expect(MAX_SUMMONING_GAUGE).toBe(15);
      expect(FINITE_ENERGY_STOCKPILE_PER_ELEMENT).toBe(16);
      expect(BONUS_ACTION_PENALTIES).toEqual([0, 5, 12, 20]);
      expect(getBonusActionPenalty(0)).toBe(0);
      expect(getBonusActionPenalty(1)).toBe(5);
      expect(getBonusActionPenalty(2)).toBe(12);
      expect(getBonusActionPenalty(3)).toBe(20);
    });
  });

  describe('20 season dice invariants', () => {
    it('has 20 dice total (5 per season), each with 6 faces and unique IDs', () => {
      expect(ALL_SEASON_DICE).toHaveLength(20);
      expect(new Set(ALL_SEASON_DICE.map((d) => d.id)).size).toBe(20);

      for (const season of SEASONS_ORDER) {
        expect(SEASON_DICE_POOL[season]).toHaveLength(DICE_PER_SEASON_TOTAL);
      }
    });

    it('strictly preserves 2×1 pip, 2×2 pips, 2×3 pips on EVERY die', () => {
      for (const die of ALL_SEASON_DICE) {
        expect(die.faces).toHaveLength(6);
        const pipCounts = { 1: 0, 2: 0, 3: 0 };
        for (const face of die.faces) {
          pipCounts[face.pips] += 1;
        }
        expect(pipCounts).toEqual({ 1: 2, 2: 2, 3: 2 });
      }
    });

    it('never includes the season rare element on any face of that season', () => {
      for (const season of SEASONS_ORDER) {
        const rare = getRareElementForSeason(season);
        for (const die of SEASON_DICE_POOL[season]) {
          expect(die.season).toBe(season);
          for (const face of die.faces) {
            expect(face.energies).not.toContain(rare);
            for (const el of face.energies) {
              expect(ELEMENTS_ORDER).toContain(el);
            }
          }
        }
      }
    });

    it('matches calibrated BGA statistical benchmarks across all 4 seasons (stars ~43%, avg energy ~1.43)', () => {
      for (const season of SEASONS_ORDER) {
        const faces = SEASON_DICE_POOL[season].flatMap((d) => d.faces);
        expect(faces).toHaveLength(30);

        const starFaces = faces.filter((f) => f.summonGauge > 0).length;
        const drawFaces = faces.filter((f) => f.drawCard).length;
        const transmuteFaces = faces.filter((f) => f.canTransmute).length;
        const totalEnergies = faces.reduce((sum, f) => sum + f.energies.length, 0);

        expect(starFaces).toBeGreaterThanOrEqual(12);
        expect(starFaces).toBeLessThanOrEqual(15);
        expect(drawFaces).toBeGreaterThanOrEqual(3);
        expect(transmuteFaces).toBeGreaterThanOrEqual(8);
        expect(totalEnergies / faces.length).toBeGreaterThanOrEqual(1.35);
        expect(totalEnergies / faces.length).toBeLessThanOrEqual(1.5);
      }
    });
  });
});

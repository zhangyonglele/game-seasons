import type { ElementType, PlayerColor, PlayerCount, Season } from './types';

export const SEASONS_ORDER: readonly Season[] = ['winter', 'spring', 'summer', 'autumn'] as const;

export const ELEMENTS_ORDER: readonly ElementType[] = ['water', 'earth', 'fire', 'air'] as const;

export const PLAYER_COLORS: readonly PlayerColor[] = ['blue', 'green', 'yellow', 'red'] as const;

/** 奖励行动累计使用 0/1/2/3 次对应的终局总扣分 */
export const BONUS_ACTION_PENALTIES = [0, 5, 12, 20] as const;

export const DEFAULT_RESERVE_CAPACITY = 7;
export const GRIMOIRE_MAX_RESERVE_CAPACITY = 10;

export const MIN_SUMMONING_GAUGE = 0;
export const MAX_SUMMONING_GAUGE = 15;

export const MAX_BONUSES_PER_GAME = 3;

export const FINITE_ENERGY_STOCKPILE_PER_ELEMENT = 16;
export const EK_EXTRA_ENERGY_STOCKPILE_PER_ELEMENT = 4;
export const EK_FINITE_ENERGY_STOCKPILE_PER_ELEMENT =
  FINITE_ENERGY_STOCKPILE_PER_ELEMENT + EK_EXTRA_ENERGY_STOCKPILE_PER_ELEMENT;

export const HAND_PENALTY_PER_CARD = 5;
export const SAT_05_HAND_BONUS_PER_CARD = 3;

export const REPLICA_CARD_ID = 999;
export const REPLICA_STOCKPILE_INITIAL = 10;
export const DESTINY_POINTS_FIRST_BONUS = 20;
export const DESTINY_POINTS_TIED_FIRST_BONUS = 10;

export function getEnergyStockpilePerElement(expansions?: readonly string[]): number {
  return expansions?.includes('ENCHANTED_KINGDOM')
    ? EK_FINITE_ENERGY_STOCKPILE_PER_ELEMENT
    : FINITE_ENERGY_STOCKPILE_PER_ELEMENT;
}

export const MONTHS_PER_SEASON = 3;
export const MONTHS_PER_YEAR = 12;
export const TOTAL_YEARS = 3;

export const DICE_PER_SEASON_TOTAL = 5;

export function getDiceCountForPlayerCount(playerCount: PlayerCount): number {
  return playerCount + 1;
}

/**
 * 1..3 => winter, 4..6 => spring, 7..9 => summer, 10..12 => autumn
 */
export function getSeasonFromMonth(month: number): Season {
  if (!Number.isInteger(month) || month < 1 || month > MONTHS_PER_YEAR) {
    throw new RangeError(`Invalid month: ${month}. Expected integer 1..12.`);
  }
  const index = Math.floor((month - 1) / MONTHS_PER_SEASON);
  return SEASONS_ORDER[index]!;
}

/**
 * 当季稀有元素（骰面绝不出现，晶化价值 3 水晶）：elements[(s + 1) % 4]
 */
export function getRareElementForSeason(season: Season): ElementType {
  const s = SEASONS_ORDER.indexOf(season);
  return ELEMENTS_ORDER[(s + 1) % 4]!;
}

/**
 * 按官方主游戏板同心圆顺时针轮转规律返回当季晶化汇率：
 * - 主常见 elements[s] & 副常见 elements[(s + 3) % 4] => 1 水晶
 * - 次常见 elements[(s + 2) % 4] => 2 水晶
 * - 稀有 elements[(s + 1) % 4] => 3 水晶
 */
export function getTransmutationRate(season: Season, element: ElementType): 1 | 2 | 3 {
  const s = SEASONS_ORDER.indexOf(season);
  const e = ELEMENTS_ORDER.indexOf(element);
  const diff = (e - s + 4) % 4;
  if (diff === 0 || diff === 3) return 1;
  if (diff === 2) return 2;
  return 3;
}

export function getSeasonTransmutationChart(season: Season): Readonly<Record<ElementType, 1 | 2 | 3>> {
  return {
    water: getTransmutationRate(season, 'water'),
    earth: getTransmutationRate(season, 'earth'),
    fire: getTransmutationRate(season, 'fire'),
    air: getTransmutationRate(season, 'air'),
  };
}

export function getBonusActionPenalty(bonusesUsed: number): number {
  if (!Number.isInteger(bonusesUsed) || bonusesUsed < 0 || bonusesUsed > MAX_BONUSES_PER_GAME) {
    throw new RangeError(`Invalid bonusesUsed: ${bonusesUsed}. Expected integer 0..3.`);
  }
  return BONUS_ACTION_PENALTIES[bonusesUsed]!;
}

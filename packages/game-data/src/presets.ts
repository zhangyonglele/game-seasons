/**
 * 官方 4 套学徒新手预设牌组（每套 9 张，均取自 01–30 学徒牌）
 * 用于 Phase 1 跳过序章轮抽直接进入锦标赛联调与新手教学。
 */
export const APPRENTICE_PRESET_DECKS: readonly (readonly number[])[] = [
  [1, 2, 7, 17, 18, 20, 26, 29, 30],
  [3, 5, 9, 14, 15, 21, 23, 25, 28],
  [4, 6, 7, 9, 12, 16, 22, 24, 30],
  [1, 2, 3, 11, 13, 15, 18, 25, 27],
] as const;

export interface PresetLibrarySplit {
  year1: readonly [number, number, number];
  year2: readonly [number, number, number];
  year3: readonly [number, number, number];
}

/**
 * 默认将 9 张预设牌按 3 + 3 + 3 拆分为第 1/2/3 年藏书。
 */
export function getDefaultPresetSplit(presetIndex: number): PresetLibrarySplit {
  const deck = APPRENTICE_PRESET_DECKS[presetIndex];
  if (!deck) {
    throw new RangeError(`Invalid presetIndex: ${presetIndex}. Expected 0..3.`);
  }
  return {
    year1: [deck[0]!, deck[1]!, deck[2]!],
    year2: [deck[3]!, deck[4]!, deck[5]!],
    year3: [deck[6]!, deck[7]!, deck[8]!],
  };
}

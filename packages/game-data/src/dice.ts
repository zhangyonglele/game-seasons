import { ELEMENTS_ORDER, SEASONS_ORDER } from './constants';
import type { DieFace, ElementType, Season, SeasonDieTemplate } from './types';

/**
 * 过渡版 20 颗季节骰子配置（严格满足文档 01 全部校验不变量）：
 * 1. 每季 5 颗、每颗 6 面，严格满足 2×1点 + 2×2点 + 2×3点。
 * 2. 任何季节骰绝不含当季稀有元素 D（冬无土、春无火、夏无风、秋无水）。
 * 3. 召唤星号占比 13/30 (43.3%)，单面平均产出能量 43/30 (1.43)，贴合 BGA 实战统计口径。
 *
 * 注：M4 Task 4.5 对照实体骰/BGA 截图核录 100% 原版 30 面后原地替换本文件即可，上游零改动。
 */
export const DICE_DATA_SOURCE = 'transitional_calibrated_v1' as const;

function buildSeasonDice(season: Season): readonly SeasonDieTemplate[] {
  const s = SEASONS_ORDER.indexOf(season);
  const A: ElementType = ELEMENTS_ORDER[s]!; // 主常见元素 (1 水晶)
  const B: ElementType = ELEMENTS_ORDER[(s + 3) % 4]!; // 副常见元素 (1 水晶)
  const C: ElementType = ELEMENTS_ORDER[(s + 2) % 4]!; // 次常见元素 (2 水晶)

  const dieFacesList: readonly (readonly [DieFace, DieFace, DieFace, DieFace, DieFace, DieFace])[] =
    [
      // Die #1
      [
        { pips: 1, energies: [A, A], crystals: 0, summonGauge: 0, drawCard: false, canTransmute: true },
        { pips: 1, energies: [A], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: true },
        { pips: 2, energies: [B, B], crystals: 1, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 2, energies: [], crystals: 0, summonGauge: 0, drawCard: true, canTransmute: false },
        { pips: 3, energies: [A, B], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: false },
        { pips: 3, energies: [C], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: false },
      ],
      // Die #2
      [
        { pips: 1, energies: [B, B], crystals: 0, summonGauge: 0, drawCard: false, canTransmute: true },
        { pips: 1, energies: [A, B], crystals: 2, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 2, energies: [A], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: true },
        { pips: 2, energies: [C, C], crystals: 0, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 3, energies: [], crystals: 6, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 3, energies: [A, A], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: false },
      ],
      // Die #3
      [
        { pips: 1, energies: [A, B], crystals: 3, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 1, energies: [], crystals: 0, summonGauge: 0, drawCard: true, canTransmute: false },
        { pips: 2, energies: [A, A], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: false },
        { pips: 2, energies: [B], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: true },
        { pips: 3, energies: [B, B], crystals: 0, summonGauge: 0, drawCard: false, canTransmute: true },
        { pips: 3, energies: [C], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: true },
      ],
      // Die #4
      [
        { pips: 1, energies: [A, A], crystals: 1, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 1, energies: [C], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: true },
        { pips: 2, energies: [], crystals: 6, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 2, energies: [A, B], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: false },
        { pips: 3, energies: [B, B], crystals: 2, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 3, energies: [], crystals: 0, summonGauge: 0, drawCard: true, canTransmute: false },
      ],
      // Die #5
      [
        { pips: 1, energies: [B], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: true },
        { pips: 1, energies: [C, C], crystals: 0, summonGauge: 0, drawCard: false, canTransmute: true },
        { pips: 2, energies: [A, A], crystals: 3, summonGauge: 0, drawCard: false, canTransmute: false },
        { pips: 2, energies: [B, B], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: false },
        { pips: 3, energies: [A, B], crystals: 0, summonGauge: 0, drawCard: false, canTransmute: true },
        { pips: 3, energies: [A, B], crystals: 0, summonGauge: 1, drawCard: false, canTransmute: false },
      ],
    ];

  return dieFacesList.map((faces, idx) => ({
    id: `${season}_${idx + 1}`,
    season,
    faces,
  }));
}

export const SEASON_DICE_POOL: Readonly<Record<Season, readonly SeasonDieTemplate[]>> = {
  winter: buildSeasonDice('winter'),
  spring: buildSeasonDice('spring'),
  summer: buildSeasonDice('summer'),
  autumn: buildSeasonDice('autumn'),
};

export const ALL_SEASON_DICE: readonly SeasonDieTemplate[] = [
  ...SEASON_DICE_POOL.winter,
  ...SEASON_DICE_POOL.spring,
  ...SEASON_DICE_POOL.summer,
  ...SEASON_DICE_POOL.autumn,
];

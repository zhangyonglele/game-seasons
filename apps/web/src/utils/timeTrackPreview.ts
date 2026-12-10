import {
  MONTHS_PER_SEASON,
  MONTHS_PER_YEAR,
  TOTAL_YEARS,
  getRareElementForSeason,
  getSeasonFromMonth,
  getSeasonTransmutationChart,
  type ElementType,
  type Season,
} from '@seasons/game-data';

export interface TimeDieAdvancePreviewData {
  fromYear: 1 | 2 | 3;
  fromMonth: number;
  fromSeason: Season;
  steps: number;
  /** 若第 3 年已通过 #07 时光之靴越过 12 格，则轮末直接终局并跳过时间骰推进 */
  skippedByBootGameEnd: boolean;
  /** 推进落点年份（第 3 年越过 12 格终局时仍显示 3，但 triggersGameEnd 为 true） */
  toYear: 1 | 2 | 3;
  toMonth: number;
  toSeason: Season;
  /** 按前进顺序经过的每一格（长度等于 steps，最后一项即为 toMonth；被时光之靴跳过时为空） */
  traversedMonths: readonly number[];
  crossedSeasonBoundary: boolean;
  crossedYearBoundary: boolean;
  /** 若跨入第 2 年或第 3 年，解锁对应藏书年份；否则 null */
  unlocksLibraryYear: 2 | 3 | null;
  /** 若在第 3 年越过第 12 格（或已触发时光之靴延迟终局），则本轮末终局 */
  triggersGameEnd: boolean;
  /** 若本轮后仍留在同一季节，距离下次换季还差几格；已跨季或终局时为 0 */
  monthsLeftInSeasonAfterMove: number;
  /** 落点季节的稀有 3 水晶元素 */
  toSeasonRareElement: ElementType;
  /** 落点季节完整晶化汇率表 */
  toSeasonChart: Readonly<Record<ElementType, 1 | 2 | 3>>;
}

/**
 * 纯函数：根据当前棋盘年/月与时间骰点数，严格镜像引擎 moveSeasonTrack + advanceRoundEndPipeline 的计算逻辑，
 * 生成本轮末时间骰推进轨迹与跨季/跨年/终局预警数据。
 */
export function computeTimeDieAdvancePreview(params: {
  year: 1 | 2 | 3;
  month: number;
  pips: number;
  pendingGameEndAfterRound?: boolean;
}): TimeDieAdvancePreviewData {
  const { year: fromYear, month: fromMonth, pips, pendingGameEndAfterRound = false } = params;
  const fromSeason = getSeasonFromMonth(fromMonth);

  if (pendingGameEndAfterRound) {
    return {
      fromYear,
      fromMonth,
      fromSeason,
      steps: 0,
      skippedByBootGameEnd: true,
      toYear: fromYear,
      toMonth: fromMonth,
      toSeason: fromSeason,
      traversedMonths: [],
      crossedSeasonBoundary: false,
      crossedYearBoundary: false,
      unlocksLibraryYear: null,
      triggersGameEnd: true,
      monthsLeftInSeasonAfterMove: 0,
      toSeasonRareElement: getRareElementForSeason(fromSeason),
      toSeasonChart: getSeasonTransmutationChart(fromSeason),
    };
  }

  const steps = Math.max(0, Math.floor(pips));
  const fromAbsolute = (fromYear - 1) * MONTHS_PER_YEAR + (fromMonth - 1);
  const toAbsolute = fromAbsolute + steps;

  const crossedYearBoundary =
    steps > 0 && Math.floor(toAbsolute / MONTHS_PER_YEAR) > Math.floor(fromAbsolute / MONTHS_PER_YEAR);

  const toMonth = (toAbsolute % MONTHS_PER_YEAR) + 1;
  const rawToYear = Math.floor(toAbsolute / MONTHS_PER_YEAR) + 1;
  const triggersGameEnd = crossedYearBoundary && fromYear >= TOTAL_YEARS;
  const toYear = Math.min(TOTAL_YEARS, Math.max(1, rawToYear)) as 1 | 2 | 3;
  const toSeason = getSeasonFromMonth(toMonth);
  const crossedSeasonBoundary = toSeason !== fromSeason;

  const unlocksLibraryYear: 2 | 3 | null =
    crossedYearBoundary && !triggersGameEnd && (toYear === 2 || toYear === 3) ? toYear : null;

  const traversedMonths: number[] = [];
  for (let i = 1; i <= steps; i++) {
    traversedMonths.push(((fromAbsolute + i) % MONTHS_PER_YEAR) + 1);
  }

  const seasonEndMonth = Math.ceil(toMonth / MONTHS_PER_SEASON) * MONTHS_PER_SEASON;
  const monthsLeftInSeasonAfterMove = triggersGameEnd ? 0 : seasonEndMonth - toMonth + 1;

  return {
    fromYear,
    fromMonth,
    fromSeason,
    steps,
    skippedByBootGameEnd: false,
    toYear,
    toMonth,
    toSeason,
    traversedMonths,
    crossedSeasonBoundary,
    crossedYearBoundary,
    unlocksLibraryYear,
    triggersGameEnd,
    monthsLeftInSeasonAfterMove,
    toSeasonRareElement: getRareElementForSeason(toSeason),
    toSeasonChart: getSeasonTransmutationChart(toSeason),
  };
}

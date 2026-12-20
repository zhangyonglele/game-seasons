import { MONTHS_PER_YEAR, TOTAL_YEARS } from '@seasons/game-data';
import type { GameState } from '@seasons/engine';
import type { TimeDieAdvancePreviewData } from './timeTrackPreview';

export type EndgameWarningTier =
  | 'NONE'
  /** 下一轮可能触发终局（本轮结束后落于第 3 年第 10–11 格，或当前处于第 3 年第 10–11 格待选骰） */
  | 'NEXT_ROUND_POSSIBLE'
  /** 下一轮必然触发终局（本轮结束后将落于第 3 年第 12 格，下轮任意时间骰都会越过 12 格） */
  | 'NEXT_ROUND_CERTAIN'
  /** 本轮即为最后一轮（本轮末时间骰越过 12 格 / 时光之靴已触发延迟终局 / 第 3 年第 12 格或全部剩余骰均越界） */
  | 'FINAL_ROUND_CERTAIN';

export interface EndgameWarningState {
  tier: EndgameWarningTier;
  /** 用于去重触发单次居中浮层与提示音的稳定键（仅在升级或跨轮时变化） */
  triggerKey: string | null;
  /** 短徽章文案 */
  badgeLabel: string;
  /** 常驻预警条主标题 */
  headline: string;
  /** 战术建议与剩余格数说明 */
  detail: string;
  /** 居中仪式浮层主标题 */
  calloutHeadline: string;
  /** 居中仪式浮层副标题 */
  calloutSubtitle: string;
  /** 距第 3 年第 12 格剩余格数（0 表示本轮即越界或已落于第 12 格） */
  monthsRemainingAfterThisRound: number | null;
}

const NONE_WARNING: EndgameWarningState = {
  tier: 'NONE',
  triggerKey: null,
  badgeLabel: '',
  headline: '',
  detail: '',
  calloutHeadline: '',
  calloutSubtitle: '',
  monthsRemainingAfterThisRound: null,
};

function buildHandReminder(viewerHandCount: number): string {
  if (viewerHandCount <= 0) {
    return '请把握机会晶化多余能量并最大化声望。';
  }
  return `当前手牌 ${viewerHandCount} 张（终局残留每张 -5 分，共 -${viewerHandCount * 5} 分），请提前规划召唤与晶化。`;
}

/**
 * 纯函数：根据当前棋盘年/月、阶段、时间骰预览与待选骰池，判定是否进入
 * 「下一回合/下一轮即将终局」或「本轮即最后一轮」预警状态。
 */
export function computeEndgameWarningState(params: {
  state: GameState;
  timeDiePreview: TimeDieAdvancePreviewData | null;
  viewerHandCount: number;
}): EndgameWarningState {
  const { state, timeDiePreview, viewerHandCount } = params;

  if (
    state.phase === 'GAME_OVER' ||
    state.phase === 'PRELUDE_DRAFT' ||
    state.phase === 'PRELUDE_SPLIT' ||
    state.phase === 'PRELUDE_TOKEN_PICK' ||
    state.phase === 'PRELUDE_TWIST_OF_FATE'
  ) {
    return NONE_WARNING;
  }

  const { year, month, round, pendingGameEndAfterRound, currentRoundDice } = state.board;
  const handTip = buildHandReminder(viewerHandCount);

  // 1. 本轮已经确定终局（时光之靴延迟终局，或已锁定时间骰越过第 3 年第 12 格）
  if (pendingGameEndAfterRound || timeDiePreview?.triggersGameEnd) {
    const reasonText = pendingGameEndAfterRound
      ? '时光之靴已越过第 3 年第 12 格，本轮结束后直接结算终局。'
      : `本轮时间骰将推进 +${timeDiePreview!.steps} 格越过第 12 格，本轮结束即刻结算终局。`;
    return {
      tier: 'FINAL_ROUND_CERTAIN',
      triggerKey: `FINAL_ROUND_CERTAIN:r${round}`,
      badgeLabel: '最终回合',
      headline: '终局警告：本轮结束后游戏即将结束！',
      detail: `${reasonText}${handTip}`,
      calloutHeadline: '最终回合 · 本轮结束后终局',
      calloutSubtitle: `${reasonText}${handTip}`,
      monthsRemainingAfterThisRound: 0,
    };
  }

  // 非第 3 年暂不触发终局预警
  if (year < TOTAL_YEARS) {
    return NONE_WARNING;
  }

  // 2. 处于个人行动 / 轮末阶段（时间骰已锁定，且本轮未直接终局）→ 预判下一轮是否终局
  if (timeDiePreview) {
    const toMonth = timeDiePreview.toMonth;
    const monthsLeft = Math.max(0, MONTHS_PER_YEAR - toMonth);

    // 本轮末落于第 3 年第 12 格 → 下一轮任意时间骰（1~3 点）必越过 12 格 → 下一轮 100% 终局
    if (toMonth === MONTHS_PER_YEAR) {
      return {
        tier: 'NEXT_ROUND_CERTAIN',
        triggerKey: `NEXT_ROUND_CERTAIN:r${round}`,
        badgeLabel: '下轮终局',
        headline: '终局倒计时：下一轮将是最后一轮！',
        detail: `本轮时间骰（+${timeDiePreview.steps} 格）将推进至第 3 年第 12 格，下一轮结束后游戏必然结算（除非时光之靴回溯）。${handTip}`,
        calloutHeadline: '终局倒计时 · 下一轮即为最终轮',
        calloutSubtitle: `本轮末将落于第 3 年第 12 格，下一轮结束后游戏将正式结算！`,
        monthsRemainingAfterThisRound: 0,
      };
    }

    // 本轮末落于第 3 年第 10 或 11 格 → 下一轮时间骰点数 ≥ 3 或 ≥ 2 即会终局
    if (toMonth >= MONTHS_PER_YEAR - 2) {
      const minPipsToEnd = MONTHS_PER_YEAR - toMonth + 1;
      return {
        tier: 'NEXT_ROUND_POSSIBLE',
        triggerKey: `NEXT_ROUND_POSSIBLE:r${round}:m${toMonth}`,
        badgeLabel: `距终局 ${monthsLeft} 格`,
        headline: `终局临近：下一轮随时可能结束游戏（落点第 ${toMonth} 格）`,
        detail: `本轮末时间轴将推进至第 3 年第 ${toMonth} 格，下轮时间骰若 ≥ ${minPipsToEnd} 点将直接终局。${handTip}`,
        calloutHeadline: '终局临近 · 下一轮可能结束游戏',
        calloutSubtitle: `本轮末将推进至第 3 年第 ${toMonth} 格，下轮时间骰 ≥ ${minPipsToEnd} 点即刻终局！`,
        monthsRemainingAfterThisRound: monthsLeft,
      };
    }

    return NONE_WARNING;
  }

  // 3. 处于掷骰 / 选骰阶段（本轮时间骰尚未封存）
  // 若已处于第 3 年第 12 格，任意季节骰至少 1 点 → 本轮必为最后一轮
  if (month >= MONTHS_PER_YEAR) {
    return {
      tier: 'FINAL_ROUND_CERTAIN',
      triggerKey: `FINAL_ROUND_CERTAIN:r${round}`,
      badgeLabel: '最终回合',
      headline: '终局警告：已至第 3 年第 12 格，本轮即为最后一轮！',
      detail: `本轮时间骰推进后必然越过第 12 格触发终局（除非时光之靴回溯）。${handTip}`,
      calloutHeadline: '最终回合 · 本轮结束后终局',
      calloutSubtitle: `当前已达第 3 年第 12 格，选骰与本回合将是你的最后决胜机会！`,
      monthsRemainingAfterThisRound: 0,
    };
  }

  // 选骰阶段若所有尚未被选走的骰子点数均会让 month + pips > 12 → 本轮也已锁定必终局
  if (state.phase === 'ROUND_PICK_DICE') {
    const pickedDieIds = new Set(
      state.players.map((p) => p.selectedDieId).filter((id): id is string => id !== null),
    );
    const unpickedDice = currentRoundDice.filter((d) => !pickedDieIds.has(d.id));
    if (unpickedDice.length > 0) {
      const allUnpickedTriggerEnd = unpickedDice.every(
        (d) => month + (d.faces[d.currentFaceIndex]?.pips ?? 1) > MONTHS_PER_YEAR,
      );
      if (allUnpickedTriggerEnd) {
        return {
          tier: 'FINAL_ROUND_CERTAIN',
          triggerKey: `FINAL_ROUND_CERTAIN:r${round}`,
          badgeLabel: '最终回合',
          headline: '终局警告：本轮剩余骰面均会越过第 12 格，本轮即为最后一轮！',
          detail: `无论保留哪颗时间骰，本轮结束后都将越过第 3 年第 12 格进入结算。${handTip}`,
          calloutHeadline: '最终回合 · 本轮结束后终局',
          calloutSubtitle: '剩余未选骰点数均会越过第 12 格，本轮即为最终决胜轮！',
          monthsRemainingAfterThisRound: 0,
        };
      }
    }
  }

  // 掷骰 / 选骰阶段处于第 3 年第 10 或 11 格 → 提醒本轮或下轮即将终局
  if (month >= MONTHS_PER_YEAR - 2) {
    const minPipsToEnd = MONTHS_PER_YEAR - month + 1;
    const monthsLeft = MONTHS_PER_YEAR - month;
    return {
      tier: 'NEXT_ROUND_POSSIBLE',
      triggerKey: `NEXT_ROUND_POSSIBLE:dice:r${round}:m${month}`,
      badgeLabel: `终局预警`,
      headline: `终局临近：当前第 3 年第 ${month} 格，本轮或下轮即将结束游戏！`,
      detail: `若本轮留作时间骰的点数 ≥ ${minPipsToEnd} 点，本轮结束即刻终局（选骰时可留意右下角时间点数）。${handTip}`,
      calloutHeadline: '终局临近 · 决胜时刻将至',
      calloutSubtitle: `第 3 年第 ${month} 格：若本轮时间骰 ≥ ${minPipsToEnd} 点将直接终局！`,
      monthsRemainingAfterThisRound: monthsLeft,
    };
  }

  return NONE_WARNING;
}

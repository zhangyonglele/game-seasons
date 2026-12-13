import type { GameState } from '@seasons/engine';

export type ActionTurnPromptMode =
  | 'MY_TURN'
  | 'MY_TURN_INTERRUPT'
  | 'MY_INTERRUPT'
  | 'WAITING_TURN'
  | 'WAITING_INTERRUPT'
  | 'ROUND_END'
  | 'INACTIVE';

export interface ActionTurnPromptInput {
  phase: GameState['phase'];
  year: number;
  round: number;
  seasonLabel: string;
  players: readonly { id: string; name: string }[];
  firstPlayerIndex: number;
  activePlayerIndex: number;
  playersActedThisPhase: number;
  viewerPlayerId: string;
  topInterrupt: { id: string; targetPlayerId: string; title?: string } | null;
  isBotTurn: boolean;
  isSpectator: boolean;
  showPoolDrawRitual: boolean;
  isTimeDieSealBeat: boolean;
  isOnlineMatch: boolean;
}

export interface ActionTurnPromptState {
  mode: ActionTurnPromptMode;
  /** 是否正需要当前视角玩家操作（自由回合、己方回合中断或跨回合强制中断；排除 Bot 与观战态） */
  isMyAction: boolean;
  /** 是否正处于当前视角玩家的自由行动回合（无中断阻塞） */
  isMyFreeTurn: boolean;
  /** 是否为他人回合或轮末触发、需要当前视角玩家立即响应的强制中断 */
  isMyCrossTurnInterrupt: boolean;
  /** 是否为本轮最后一位行动者（结束回合后将推进本轮时间骰） */
  isLastActorInRound: boolean;
  /** 等待他人行动时，当前视角玩家是否已完成本轮行动 */
  isViewerDoneThisRound: boolean;
  /** 等待他人行动时，排在当前视角玩家之前的待行动人数（含正在行动者；已完成/观战/非等待态为 0） */
  playersAheadCount: number;
  /** 下一位就将轮到当前视角玩家行动（提前预警） */
  isViewerUpNext: boolean;
  /** 当前视角玩家在本轮顺时针顺位（1..n；观战或未找到为 null） */
  viewerRank: number | null;
  /** 本局玩家总人数 */
  totalPlayers: number;
  /** 是否需要弹出居中无遮挡大号入场浮层（仅 MY_TURN；中断态已有弹窗不重叠遮挡） */
  shouldShowCallout: boolean;
  /** 是否需要触发边缘辉光与奥术唤醒音效（MY_TURN 或 MY_INTERRUPT） */
  shouldPlayAlert: boolean;
  /** 唯一提醒步骤键（同一回合内自发中断复用同一 key，避免返回自由回合时重复弹窗/播音） */
  stepKey: string | null;
  /** 主标题行动提示文案 */
  actionHeadline: string;
  /** 辅助说明文案 */
  subtitle: string;
  /** 简洁状态标签（用于联机浏览器标签页标题与紧凑徽章） */
  shortActionLabel: string;
  /** 当前季节与轮次徽标 */
  roundTag: string;
  /** 当前行动回合归属玩家昵称 */
  activePlayerName: string;
  /** 当前栈顶中断目标玩家昵称 */
  interruptTargetName: string | null;
}

/**
 * 计算个人行动阶段（PLAYER_TURN）与轮末结算（ROUND_END）期间的多人行动提示状态，
 * 用于驱动战场顶部醒目状态横幅、居中无遮挡入场浮层、边缘金辉、唤醒音效、底部控制台高亮及联机标签页标题。
 */
export function computeActionTurnPromptState(
  input: ActionTurnPromptInput,
): ActionTurnPromptState {
  const totalPlayers = input.players.length;
  const safeFirstIdx =
    totalPlayers > 0 ? ((input.firstPlayerIndex % totalPlayers) + totalPlayers) % totalPlayers : 0;
  const safeActiveIdx =
    totalPlayers > 0 ? ((input.activePlayerIndex % totalPlayers) + totalPlayers) % totalPlayers : 0;

  const activePlayer = input.players[safeActiveIdx];
  const activePlayerName = activePlayer?.name ?? '';
  const roundTag = `${input.seasonLabel}季 · 第 ${input.year} 年 · 第 ${input.round} 轮`;

  const viewerIdx = input.isSpectator
    ? -1
    : input.players.findIndex((p) => p.id === input.viewerPlayerId);
  const viewerOrder =
    viewerIdx >= 0 && totalPlayers > 0
      ? (viewerIdx - safeFirstIdx + totalPlayers) % totalPlayers
      : -1;
  const viewerRank = viewerOrder >= 0 ? viewerOrder + 1 : null;

  const interruptTarget = input.topInterrupt
    ? input.players.find((p) => p.id === input.topInterrupt!.targetPlayerId) ?? null
    : null;
  const interruptTargetName = interruptTarget?.name ?? null;

  const isActionPhase =
    !input.showPoolDrawRitual &&
    !input.isTimeDieSealBeat &&
    (input.phase === 'PLAYER_TURN' || input.phase === 'ROUND_END');

  if (!isActionPhase) {
    return {
      mode: 'INACTIVE',
      isMyAction: false,
      isMyFreeTurn: false,
      isMyCrossTurnInterrupt: false,
      isLastActorInRound: false,
      isViewerDoneThisRound: false,
      playersAheadCount: 0,
      isViewerUpNext: false,
      viewerRank,
      totalPlayers,
      shouldShowCallout: false,
      shouldPlayAlert: false,
      stepKey: null,
      actionHeadline: '',
      subtitle: '',
      shortActionLabel: '',
      roundTag,
      activePlayerName,
      interruptTargetName,
    };
  }

  const isViewerActivePlayer =
    !input.isSpectator && !input.isBotTurn && activePlayer?.id === input.viewerPlayerId;

  // 1. 存在强制中断栈任务：优先按中断目标区分「己方回合自发中断 / 跨回合需你响应 / 等待他人响应」
  if (input.topInterrupt) {
    const isViewerInterruptTarget =
      !input.isSpectator && !input.isBotTurn && input.topInterrupt.targetPlayerId === input.viewerPlayerId;

    if (isViewerInterruptTarget) {
      const isOwnTurnInterrupt =
        input.phase === 'PLAYER_TURN' && activePlayer?.id === input.viewerPlayerId;

      if (isOwnTurnInterrupt) {
        const isLastActorInRound =
          totalPlayers > 1 && input.playersActedThisPhase >= totalPlayers - 1;
        return {
          mode: 'MY_TURN_INTERRUPT',
          isMyAction: true,
          isMyFreeTurn: false,
          isMyCrossTurnInterrupt: false,
          isLastActorInRound,
          isViewerDoneThisRound: false,
          playersAheadCount: 0,
          isViewerUpNext: false,
          viewerRank,
          totalPlayers,
          shouldShowCallout: false,
          shouldPlayAlert: false,
          // 与 MY_TURN 共用同一 stepKey：自发中断结算完成后回到自己回合，不重复触发入场大浮层与铃声
          stepKey: `${input.viewerPlayerId}:${input.year}:${input.round}:MY_TURN`,
          actionHeadline: '轮到你行动中 · 请先完成当前决策',
          subtitle: input.topInterrupt.title
            ? `正在处理【${input.topInterrupt.title}】，完成后将继续你的行动回合`
            : '请先在弹窗中完成当前卡牌效果结算，完成后将继续你的行动回合',
          shortActionLabel: '请完成决策',
          roundTag,
          activePlayerName,
          interruptTargetName,
        };
      }

      const sourcePrefix =
        input.phase === 'ROUND_END'
          ? '轮末结算触发了需要你处理的卡牌效果'
          : `${activePlayerName} 的回合触发了需要你响应的效果`;
      return {
        mode: 'MY_INTERRUPT',
        isMyAction: true,
        isMyFreeTurn: false,
        isMyCrossTurnInterrupt: true,
        isLastActorInRound: false,
        isViewerDoneThisRound: false,
        playersAheadCount: 0,
        isViewerUpNext: false,
        viewerRank,
        totalPlayers,
        shouldShowCallout: false,
        shouldPlayAlert: true,
        stepKey: `${input.viewerPlayerId}:INTERRUPT:${input.topInterrupt.id}`,
        actionHeadline: '需要你响应卡牌效果！',
        subtitle: input.isOnlineMatch
          ? `${sourcePrefix}，请尽快在弹窗中完成响应（你的棋钟计费中）`
          : `${sourcePrefix}，请先在弹窗中完成响应`,
        shortActionLabel: '需你响应！',
        roundTag,
        activePlayerName,
        interruptTargetName,
      };
    }

    const targetLabel = interruptTargetName ?? '对手';
    const isWaitingDuringMyTurn =
      !input.isSpectator &&
      input.phase === 'PLAYER_TURN' &&
      activePlayer?.id === input.viewerPlayerId;

    return {
      mode: 'WAITING_INTERRUPT',
      isMyAction: false,
      isMyFreeTurn: false,
      isMyCrossTurnInterrupt: false,
      isLastActorInRound: false,
      isViewerDoneThisRound: false,
      playersAheadCount: 0,
      isViewerUpNext: false,
      viewerRank,
      totalPlayers,
      shouldShowCallout: false,
      shouldPlayAlert: false,
      stepKey: null,
      actionHeadline: `等待 ${targetLabel} 响应强制中断…`,
      subtitle: input.isSpectator
        ? `观战模式 · ${targetLabel} 正在处理卡牌结算中断`
        : isWaitingDuringMyTurn
          ? `${targetLabel} 响应完成后将自动回到你的行动回合${input.isOnlineMatch ? '（对方棋钟计费中）' : ''}`
          : `${targetLabel} 正在处理卡牌结算中断${input.isOnlineMatch ? '（对方棋钟计费中）' : ''}`,
      shortActionLabel: '等待响应',
      roundTag,
      activePlayerName,
      interruptTargetName,
    };
  }

  // 2. 轮末结算阶段（无待处理中断）
  if (input.phase === 'ROUND_END') {
    return {
      mode: 'ROUND_END',
      isMyAction: false,
      isMyFreeTurn: false,
      isMyCrossTurnInterrupt: false,
      isLastActorInRound: false,
      isViewerDoneThisRound: !input.isSpectator,
      playersAheadCount: 0,
      isViewerUpNext: false,
      viewerRank,
      totalPlayers,
      shouldShowCallout: false,
      shouldPlayAlert: false,
      stepKey: null,
      actionHeadline: '本轮行动结束 · 正在结算轮末效果…',
      subtitle: '正在结算轮末触发卡牌并推进本轮时间骰',
      shortActionLabel: '轮末结算',
      roundTag,
      activePlayerName,
      interruptTargetName: null,
    };
  }

  // 3. PLAYER_TURN 自由行动阶段
  if (isViewerActivePlayer) {
    const isLastActorInRound = totalPlayers > 1 && input.playersActedThisPhase >= totalPlayers - 1;
    return {
      mode: 'MY_TURN',
      isMyAction: true,
      isMyFreeTurn: true,
      isMyCrossTurnInterrupt: false,
      isLastActorInRound,
      isViewerDoneThisRound: false,
      playersAheadCount: 0,
      isViewerUpNext: false,
      viewerRank,
      totalPlayers,
      shouldShowCallout: true,
      shouldPlayAlert: true,
      stepKey: `${input.viewerPlayerId}:${input.year}:${input.round}:MY_TURN`,
      actionHeadline: '轮到你行动了！',
      subtitle: isLastActorInRound
        ? '你是本轮最后一位行动者：可使用骰面、召唤/激活卡牌或晶化，结束回合后将推进本轮时间骰'
        : '可使用本轮季节骰效果、召唤手牌、激活场上卡牌或晶化能量，完成后点击右下角「结束本回合」',
      shortActionLabel: isLastActorInRound ? '末位行动！' : '该你行动',
      roundTag,
      activePlayerName,
      interruptTargetName: null,
    };
  }

  // 4. PLAYER_TURN 等待他人行动
  const isViewerDoneThisRound =
    !input.isSpectator && viewerOrder >= 0 && viewerOrder < input.playersActedThisPhase;

  let playersAheadCount = 0;
  if (!input.isSpectator && !isViewerDoneThisRound && viewerOrder >= 0 && totalPlayers > 0) {
    const activeOrder = (safeActiveIdx - safeFirstIdx + totalPlayers) % totalPlayers;
    if (viewerOrder > activeOrder) {
      playersAheadCount = viewerOrder - activeOrder;
    }
  }

  const isViewerUpNext = !isViewerDoneThisRound && playersAheadCount === 1;

  const actionHeadline = input.isSpectator
    ? `观战中 · ${activePlayerName} 正在行动`
    : isViewerDoneThisRound
      ? '你已完成本轮行动 · 等待其余玩家'
      : `等待 ${activePlayerName} 行动中…`;

  const subtitle = input.isSpectator
    ? `观战模式 · 本轮第 ${input.playersActedThisPhase + 1}/${totalPlayers} 位玩家正在执行个人回合`
    : isViewerDoneThisRound
      ? `${activePlayerName} 正在执行个人回合，全员结束后将结算轮末并推进时间骰`
      : isViewerUpNext
        ? `下一位就轮到你行动！可先检视手牌、储备能量与场上卡牌提前规划`
        : playersAheadCount > 1
          ? `前方还有 ${playersAheadCount} 位玩家行动，可先观察对手出牌并规划本回合路线`
          : `${activePlayerName} 正在执行个人回合`;

  return {
    mode: 'WAITING_TURN',
    isMyAction: false,
    isMyFreeTurn: false,
    isMyCrossTurnInterrupt: false,
    isLastActorInRound: false,
    isViewerDoneThisRound,
    playersAheadCount,
    isViewerUpNext,
    viewerRank,
    totalPlayers,
    shouldShowCallout: false,
    shouldPlayAlert: false,
    stepKey: null,
    actionHeadline,
    subtitle,
    shortActionLabel: isViewerDoneThisRound
      ? '已行动待结算'
      : isViewerUpNext
        ? '即将轮到你'
        : '等待行动',
    roundTag,
    activePlayerName,
    interruptTargetName: null,
  };
}

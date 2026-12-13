import type { GameState } from '@seasons/engine';

export type DiceTurnPromptMode =
  | 'MY_ROLL'
  | 'MY_PICK'
  | 'WAITING_ROLL'
  | 'WAITING_PICK'
  | 'SEAL_BEAT'
  | 'INACTIVE';

export interface DiceTurnPromptInput {
  phase: GameState['phase'];
  year: number;
  round: number;
  seasonLabel: string;
  players: readonly { id: string; name: string; selectedDieId: string | null }[];
  firstPlayerIndex: number;
  activePlayerIndex: number;
  viewerPlayerId: string;
  totalDiceCount: number;
  unpickedDiceCount: number;
  isBotTurn: boolean;
  isSpectator: boolean;
  showPoolDrawRitual: boolean;
  isTimeDieSealBeat: boolean;
}

export interface DiceTurnPromptState {
  mode: DiceTurnPromptMode;
  /** 是否正轮到当前视角玩家执行掷骰或选骰操作（排除 Bot 回合与观战态） */
  isMyAction: boolean;
  /** 是否正轮到当前视角玩家选骰 */
  isMyPick: boolean;
  /** 是否正轮到当前视角玩家掷骰 */
  isMyRoll: boolean;
  /** 是否为本轮最后一位选骰者（场上仅剩 2 颗未选骰，选定将决定时间骰） */
  isLastPick: boolean;
  /** 选骰阶段当前视角玩家是否已选好本轮骰子 */
  isViewerAlreadyPicked: boolean;
  /** 等待选骰时，排在当前视角玩家之前的待选人数（含正在选骰者；已选/观战/非等待态为 0） */
  playersAheadCount: number;
  /** 选骰阶段下一位就将轮到当前视角玩家（提前预警） */
  isViewerUpNext: boolean;
  /** 当前需要提醒的步骤唯一键（仅 isMyAction 为 true 时非空，用于驱动单次大号入场提示与音效） */
  stepKey: string | null;
  /** 主标题行动提示文案 */
  actionHeadline: string;
  /** 辅助说明文案 */
  subtitle: string;
  /** 简洁状态标签（用于浏览器标签页标题与紧凑徽章） */
  shortActionLabel: string;
  /** 当前季节与轮次徽标 */
  roundTag: string;
  /** 正在行动的玩家昵称 */
  activePlayerName: string;
  /** 起始玩家昵称 */
  firstPlayerName: string;
}

/**
 * 计算掷骰与选骰阶段当前视角玩家的醒目行动提示状态，
 * 用于驱动顶部大号状态横幅、居中入场浮层、丝绒池高亮、音效与联机标签页标题提醒。
 */
export function computeDiceTurnPromptState(input: DiceTurnPromptInput): DiceTurnPromptState {
  const playerCount = input.players.length;
  const safeFirstIdx =
    playerCount > 0 ? ((input.firstPlayerIndex % playerCount) + playerCount) % playerCount : 0;
  const safeActiveIdx =
    playerCount > 0 ? ((input.activePlayerIndex % playerCount) + playerCount) % playerCount : 0;

  const firstPlayer = input.players[safeFirstIdx];
  const activePlayer = input.players[safeActiveIdx];
  const firstPlayerName = firstPlayer?.name ?? '';
  const activePlayerName = activePlayer?.name ?? '';
  const viewerPlayer = input.players.find((p) => p.id === input.viewerPlayerId);

  const roundTag = `${input.seasonLabel}季 · 第 ${input.year} 年 · 第 ${input.round} 轮`;

  if (input.showPoolDrawRitual) {
    return {
      mode: 'INACTIVE',
      isMyAction: false,
      isMyPick: false,
      isMyRoll: false,
      isLastPick: false,
      isViewerAlreadyPicked: false,
      playersAheadCount: 0,
      isViewerUpNext: false,
      stepKey: null,
      actionHeadline: '抽取本局四季骰池',
      subtitle: '正在进行开局四季骰池抽取仪式',
      shortActionLabel: '抽骰仪式',
      roundTag,
      activePlayerName,
      firstPlayerName,
    };
  }

  if (input.isTimeDieSealBeat) {
    return {
      mode: 'SEAL_BEAT',
      isMyAction: false,
      isMyPick: false,
      isMyRoll: false,
      isLastPick: false,
      isViewerAlreadyPicked: !input.isSpectator && Boolean(viewerPlayer?.selectedDieId),
      playersAheadCount: 0,
      isViewerUpNext: false,
      stepKey: null,
      actionHeadline: '选骰完成 · 本轮时间骰已封存',
      subtitle: '请查看本轮时间骰推进预览，稍后进入个人行动回合',
      shortActionLabel: '时间骰封存',
      roundTag,
      activePlayerName,
      firstPlayerName,
    };
  }

  const isViewerActiveActor =
    !input.isSpectator && !input.isBotTurn && activePlayer?.id === input.viewerPlayerId;

  if (input.phase === 'ROUND_ROLL_DICE') {
    if (isViewerActiveActor) {
      return {
        mode: 'MY_ROLL',
        isMyAction: true,
        isMyPick: false,
        isMyRoll: true,
        isLastPick: false,
        isViewerAlreadyPicked: false,
        playersAheadCount: 0,
        isViewerUpNext: false,
        stepKey: `${input.viewerPlayerId}:${input.year}:${input.round}:MY_ROLL`,
        actionHeadline: '轮到你掷出季节骰了！',
        subtitle: `你是本轮起始玩家，请点击或长按下方丝绒池掷出 ${input.totalDiceCount} 颗${input.seasonLabel}季骰`,
        shortActionLabel: '该你掷骰',
        roundTag,
        activePlayerName,
        firstPlayerName,
      };
    }

    return {
      mode: 'WAITING_ROLL',
      isMyAction: false,
      isMyPick: false,
      isMyRoll: false,
      isLastPick: false,
      isViewerAlreadyPicked: false,
      playersAheadCount: 0,
      isViewerUpNext: false,
      stepKey: null,
      actionHeadline: `等待 ${firstPlayerName} 掷出${input.seasonLabel}季骰…`,
      subtitle: input.isSpectator
        ? `观战模式 · 正在等待起始玩家 ${firstPlayerName} 掷骰`
        : `待 ${firstPlayerName} 掷出季节骰后，将按顺位依次从池中选骰`,
      shortActionLabel: '等待掷骰',
      roundTag,
      activePlayerName,
      firstPlayerName,
    };
  }

  if (input.phase === 'ROUND_PICK_DICE') {
    if (isViewerActiveActor) {
      const isLastPick = input.unpickedDiceCount === 2;
      return {
        mode: 'MY_PICK',
        isMyAction: true,
        isMyPick: true,
        isMyRoll: false,
        isLastPick,
        isViewerAlreadyPicked: false,
        playersAheadCount: 0,
        isViewerUpNext: false,
        stepKey: `${input.viewerPlayerId}:${input.year}:${input.round}:MY_PICK`,
        actionHeadline: '轮到你选骰了！',
        subtitle: isLastPick
          ? '末位选骰：场上仅剩 2 颗可选，选定 1 颗后另一颗将封存为本轮时间骰（悬停可预览推进）'
          : `请点击下方任意高亮的 3D 季节骰收入掌心（当前剩余 ${input.unpickedDiceCount} 颗可选）`,
        shortActionLabel: isLastPick ? '末位选骰！' : '该你选骰',
        roundTag,
        activePlayerName,
        firstPlayerName,
      };
    }

    const isViewerAlreadyPicked = !input.isSpectator && Boolean(viewerPlayer?.selectedDieId);
    let playersAheadCount = 0;

    if (!input.isSpectator && !isViewerAlreadyPicked && playerCount > 0) {
      const viewerIdx = input.players.findIndex((p) => p.id === input.viewerPlayerId);
      if (viewerIdx >= 0) {
        const activeOrder = (safeActiveIdx - safeFirstIdx + playerCount) % playerCount;
        const viewerOrder = (viewerIdx - safeFirstIdx + playerCount) % playerCount;
        if (viewerOrder > activeOrder) {
          playersAheadCount = viewerOrder - activeOrder;
        }
      }
    }

    const isViewerUpNext = !isViewerAlreadyPicked && playersAheadCount === 1;

    const actionHeadline = isViewerAlreadyPicked
      ? '你已完成选骰 · 等待其余玩家'
      : `等待 ${activePlayerName} 从池中选骰…`;

    const subtitle = input.isSpectator
      ? `观战模式 · ${activePlayerName} 正在从池中挑选季节骰（剩 ${input.unpickedDiceCount} 颗）`
      : isViewerAlreadyPicked
        ? `${activePlayerName} 正在选骰（池中剩 ${input.unpickedDiceCount} 颗），全员选完后进入行动回合`
        : isViewerUpNext
          ? `下一位就轮到你选骰！可先悬停或拖动 3D 骰子提前规划（池中剩 ${input.unpickedDiceCount} 颗）`
          : playersAheadCount > 1
            ? `前方还有 ${playersAheadCount} 位玩家选骰（池中剩 ${input.unpickedDiceCount} 颗），可先观察骰面提前规划`
            : `池中剩余 ${input.unpickedDiceCount} 颗季节骰待选取`;

    return {
      mode: 'WAITING_PICK',
      isMyAction: false,
      isMyPick: false,
      isMyRoll: false,
      isLastPick: false,
      isViewerAlreadyPicked,
      playersAheadCount,
      isViewerUpNext,
      stepKey: null,
      actionHeadline,
      subtitle,
      shortActionLabel: isViewerAlreadyPicked ? '已选待开局' : isViewerUpNext ? '即将轮到你' : '等待选骰',
      roundTag,
      activePlayerName,
      firstPlayerName,
    };
  }

  return {
    mode: 'INACTIVE',
    isMyAction: false,
    isMyPick: false,
    isMyRoll: false,
    isLastPick: false,
    isViewerAlreadyPicked: false,
    playersAheadCount: 0,
    isViewerUpNext: false,
    stepKey: null,
    actionHeadline: '',
    subtitle: '',
    shortActionLabel: '',
    roundTag,
    activePlayerName,
    firstPlayerName,
  };
}

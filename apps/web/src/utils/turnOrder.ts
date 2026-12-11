import type { GameState, PlayerState } from '@seasons/engine';
import type { GamePhase } from '@seasons/protocol';

export type TurnOrderStatus = 'done' | 'active' | 'upcoming';

export interface PlayerTurnOrderEntry {
  player: PlayerState;
  /** 玩家在 state.players 中的固定座位索引（0..n-1） */
  seatIndex: number;
  /** 本轮顺时针执行位次（1..n） */
  rank: number;
  /** 相对起始玩家的顺时针偏移（0..n-1） */
  offset: number;
  /** 是否为本轮起始玩家（#1） */
  isFirstPlayer: boolean;
  /** 是否将在下一轮轮转为起始玩家（多人局中的 #2） */
  isNextRoundFirstPlayer: boolean;
  /** 当前阶段下的回合进度 */
  status: TurnOrderStatus;
  /** 当前阶段下的简短中文状态文案 */
  statusLabel: string;
  /** 是否为当前栈顶强制中断的响应目标玩家 */
  isInterruptTarget: boolean;
}

export interface ComputeTurnOrderOptions {
  /** 是否正处于开局四季骰池抽取仪式 */
  showPoolDrawRitual?: boolean;
  /** 是否正处于选骰完成后的时间骰封存观察节拍 */
  isTimeDieSealBeat?: boolean;
}

/**
 * 纯函数：根据 GameState 计算本轮所有玩家的顺时针执行位次（#1..#n）与实时行动状态。
 * 严格遵循引擎 firstPlayerIndex + offset (mod n) 顺时针顺序与 playersActedThisPhase 进度。
 */
export function computeRoundTurnOrder(
  state: GameState,
  options: ComputeTurnOrderOptions = {},
): PlayerTurnOrderEntry[] {
  const { showPoolDrawRitual = false, isTimeDieSealBeat = false } = options;
  const n = state.players.length;
  if (n === 0) return [];

  const firstIdx = ((state.firstPlayerIndex % n) + n) % n;
  const topInterrupt =
    state.interruptStack.length > 0
      ? state.interruptStack[state.interruptStack.length - 1]!
      : null;

  const entries: PlayerTurnOrderEntry[] = [];

  for (let offset = 0; offset < n; offset++) {
    const seatIndex = (firstIdx + offset) % n;
    const player = state.players[seatIndex]!;
    const rank = offset + 1;
    const isFirstPlayer = offset === 0;
    const isNextRoundFirstPlayer = n > 1 && offset === 1;
    const isInterruptTarget = topInterrupt !== null && topInterrupt.targetPlayerId === player.id;

    let status: TurnOrderStatus = 'upcoming';
    let statusLabel = '待行动';

    if (state.phase === 'GAME_OVER') {
      status = 'done';
      statusLabel = '终局';
    } else if (showPoolDrawRitual) {
      status = 'upcoming';
      statusLabel = isFirstPlayer ? '首轮先手' : '待开局';
    } else if (state.phase === 'PRELUDE_DRAFT' || state.phase === 'PRELUDE_SPLIT') {
      status = 'upcoming';
      statusLabel = isFirstPlayer ? '首轮先手' : `第 ${rank} 位`;
    } else if (state.phase === 'ROUND_ROLL_DICE') {
      if (isFirstPlayer) {
        status = 'active';
        statusLabel = '待掷骰';
      } else {
        status = 'upcoming';
        statusLabel = '待选';
      }
    } else if (state.phase === 'ROUND_PICK_DICE') {
      if (offset < state.playersActedThisPhase) {
        status = 'done';
        statusLabel = '已选骰';
      } else if (offset === state.playersActedThisPhase) {
        status = 'active';
        statusLabel = '选骰中';
      } else {
        status = 'upcoming';
        statusLabel = '待选';
      }
    } else if (state.phase === 'PLAYER_TURN') {
      if (isTimeDieSealBeat) {
        status = 'upcoming';
        statusLabel = isFirstPlayer ? '即将先手' : '待行动';
      } else if (offset < state.playersActedThisPhase) {
        status = 'done';
        statusLabel = '已行动';
      } else if (offset === state.playersActedThisPhase) {
        status = 'active';
        statusLabel = isInterruptTarget ? '响应中' : '行动中';
      } else {
        status = 'upcoming';
        statusLabel = '待行动';
      }
    } else if (state.phase === 'ROUND_END') {
      status = 'done';
      statusLabel = isInterruptTarget ? '轮末响应' : '已行动';
    }

    entries.push({
      player,
      seatIndex,
      rank,
      offset,
      isFirstPlayer,
      isNextRoundFirstPlayer,
      status,
      statusLabel,
      isInterruptTarget,
    });
  }

  return entries;
}

/**
 * 构建 playerId -> PlayerTurnOrderEntry 快速索引表，供对手席与己方面板原地读取位次角标。
 */
export function buildTurnOrderLookup(
  entries: readonly PlayerTurnOrderEntry[],
): Record<string, PlayerTurnOrderEntry> {
  const lookup: Record<string, PlayerTurnOrderEntry> = {};
  for (const entry of entries) {
    lookup[entry.player.id] = entry;
  }
  return lookup;
}

/**
 * 生成玩家位次角标与顺位条统一的悬停说明文案。
 */
export function getTurnOrderTooltip(
  entry: PlayerTurnOrderEntry,
  totalPlayers: number,
  phase?: GamePhase,
): string {
  const isPrelude = phase === 'PRELUDE_DRAFT' || phase === 'PRELUDE_SPLIT';
  const parts: string[] = [];

  if (isPrelude) {
    parts.push(`第 1 轮第 ${entry.rank}/${totalPlayers} 位执行`);
    if (entry.isFirstPlayer) {
      parts.push('首轮起始玩家（优先掷骰与选骰）');
    }
  } else {
    parts.push(`本轮第 ${entry.rank}/${totalPlayers} 位执行`);
    if (entry.isFirstPlayer) {
      parts.push('起始玩家（优先掷骰、选骰与轮末结算）');
    } else if (entry.isNextRoundFirstPlayer) {
      parts.push('下轮将轮转为起始玩家');
    }
    parts.push(`当前：${entry.statusLabel}`);
  }

  if (entry.isInterruptTarget) {
    parts.push('正在响应强制中断');
  }

  return parts.join(' · ');
}

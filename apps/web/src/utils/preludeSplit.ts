import type { CardInstance, PlayerState } from '@seasons/engine';

export type YearBucket = 0 | 1 | 2 | 3; // 0 = 未分配

/**
 * 为当前玩家的待分堆牌池生成稳定签名。
 * 联机模式下，其他玩家锁定藏书会触发全量 ProjectedGameState 推送与重新物化，
 * 导致 draftedCards 数组引用变化但内容不变；基于稳定签名触发重置可避免误清空已分配状态。
 */
export function buildDraftedCardsSignature(draftedCards: readonly CardInstance[]): string {
  return draftedCards.map((c) => c.instanceId).join('|');
}

export function createInitialSplitAssignments(
  cardInstanceIds: readonly string[],
): Record<string, YearBucket> {
  const next: Record<string, YearBucket> = {};
  for (const id of cardInstanceIds) {
    next[id] = 0;
  }
  return next;
}

export interface GetSplitColumnCardsOptions {
  mySubmitted: boolean;
  year: 1 | 2 | 3;
  draftedCards: readonly CardInstance[];
  assignments: Readonly<Record<string, YearBucket>>;
  viewerPlayer: Pick<PlayerState, 'hand' | 'libraryYear2' | 'libraryYear3'>;
}

/**
 * 获取三年藏书看板某一列（第 1/2/3 年）应展示的卡牌：
 * - 未锁定时：读取本地 assignments 分堆结果；
 * - 已锁定时：引擎已将 9 张牌移入 hand / libraryYear2 / libraryYear3 并清空 draftedCards，
 *   因此直接展示权威状态中的已锁定藏书，避免等待其他玩家期间看板被清空。
 */
export function getSplitColumnCards({
  mySubmitted,
  year,
  draftedCards,
  assignments,
  viewerPlayer,
}: GetSplitColumnCardsOptions): CardInstance[] {
  if (mySubmitted) {
    const lockedCards =
      year === 1
        ? viewerPlayer.hand
        : year === 2
          ? viewerPlayer.libraryYear2
          : viewerPlayer.libraryYear3;
    return lockedCards.filter((c) => c.cardId > 0);
  }
  return draftedCards.filter((c) => assignments[c.instanceId] === year);
}

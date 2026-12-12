import type { CardInstance } from '@seasons/engine';
import type { YearBucket } from './preludeSplit';

export interface DraftRoundSnapshot {
  viewerPlayerId: string;
  draftRound: number;
  pack: readonly CardInstance[];
  draftedIds: readonly string[];
  lockedCardId: string | null;
}

export interface DraftTransitionPlan {
  /** 本轮刚被收入已选牌库的卡牌（通常 1 张，第 8->9 轮进入分堆时可能包含自动收入的第 9 张） */
  newlyDraftedCards: CardInstance[];
  /** 上一轮未选、顺时针传给下家的剩余卡牌 */
  passedOutCards: CardInstance[];
  /** 新一轮需要发牌翻面入场的卡牌 */
  dealInCards: CardInstance[];
  /** 发牌来源：首轮/切换视角从牌堆发出，后续轮次从左侧上家顺时针接包 */
  dealOrigin: 'DECK' | 'LEFT_PASS';
  /** 是否属于同一玩家顺时针换包（触发传包提示横幅） */
  isClockwisePass: boolean;
}

/**
 * 对比前后两个轮抽快照，规划需要播放的收牌飞行、顺时针传包与新包发牌动画。
 * 纯函数设计，便于单元测试与严格处理热座切视角、联机同步与首轮发牌边界。
 */
export function planDraftTransition(
  prev: DraftRoundSnapshot | null,
  next: DraftRoundSnapshot,
): DraftTransitionPlan {
  // 首次挂载进入轮抽，或本地热座切换到另一位真人玩家视角：直接播放牌堆发牌翻面入场
  if (!prev || prev.viewerPlayerId !== next.viewerPlayerId) {
    return {
      newlyDraftedCards: [],
      passedOutCards: [],
      dealInCards: [...next.pack],
      dealOrigin: 'DECK',
      isClockwisePass: false,
    };
  }

  // 同一玩家、轮次未推进（例如仅自身锁定/取消锁定，或其他玩家更新锁定状态）
  if (prev.draftRound === next.draftRound) {
    return {
      newlyDraftedCards: [],
      passedOutCards: [],
      dealInCards: [],
      dealOrigin: 'DECK',
      isClockwisePass: false,
    };
  }

  const prevDraftedSet = new Set(prev.draftedIds);
  const nextDraftedSet = new Set(next.draftedIds);
  const newlyDraftedIdSet = new Set(
    next.draftedIds.filter((id) => !prevDraftedSet.has(id)),
  );

  // 从上一轮牌包中找出真正被收入已选区的卡（若锁定信息丢失，也能通过 draftedIds 差集准确识别）
  const newlyDraftedCards = prev.pack.filter((c) => newlyDraftedIdSet.has(c.instanceId));
  // 若有 prev.lockedCardId 且已进入 nextDraftedSet，确保它排在首位
  if (prev.lockedCardId && nextDraftedSet.has(prev.lockedCardId)) {
    newlyDraftedCards.sort((a, b) =>
      a.instanceId === prev.lockedCardId ? -1 : b.instanceId === prev.lockedCardId ? 1 : 0,
    );
  }

  const pickedIdSet = new Set(newlyDraftedCards.map((c) => c.instanceId));
  const passedOutCards = prev.pack.filter((c) => !pickedIdSet.has(c.instanceId));
  const isClockwisePass = next.draftRound > prev.draftRound && prev.pack.length > 0;

  return {
    newlyDraftedCards,
    passedOutCards,
    dealInCards: [...next.pack],
    dealOrigin: isClockwisePass ? 'LEFT_PASS' : 'DECK',
    isClockwisePass,
  };
}

export interface SplitCardMove {
  card: CardInstance;
  fromBucket: YearBucket;
  toBucket: YearBucket;
}

/**
 * 对比分堆前后的 assignments，找出所有发生移动的卡牌清单。
 */
export function diffSplitAssignments(
  cards: readonly CardInstance[],
  prevAssignments: Readonly<Record<string, YearBucket>>,
  nextAssignments: Readonly<Record<string, YearBucket>>,
): SplitCardMove[] {
  const moves: SplitCardMove[] = [];
  for (const card of cards) {
    const fromBucket = prevAssignments[card.instanceId] ?? 0;
    const toBucket = nextAssignments[card.instanceId] ?? 0;
    if (fromBucket !== toBucket) {
      moves.push({ card, fromBucket, toBucket });
    }
  }
  return moves;
}

export type BucketTheme = 'amber' | 'sky' | 'violet' | 'slate';

export function getBucketTheme(bucket: YearBucket): BucketTheme {
  switch (bucket) {
    case 1:
      return 'amber';
    case 2:
      return 'sky';
    case 3:
      return 'violet';
    case 0:
      return 'slate';
  }
}

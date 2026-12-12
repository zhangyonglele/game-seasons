import type { CardInstance } from '@seasons/engine';
import { getCardDefinition } from '@seasons/game-data';

export type DraftZone = 'pack' | 'pool';

export interface DraftSelectionState {
  /** 当前选中的待确认卡牌 ID（可来自点选，也可来自拖入已选牌库暂放） */
  selectedCardId: string | null;
  /** 当前选中卡牌是否已被暂放进下方的「已选牌库」 */
  stagedInPool: boolean;
}

export interface DraftDropResolution {
  nextState: DraftSelectionState;
  /** 被拖入「已选牌库」暂放的卡牌 ID */
  movedToPoolCardId: string | null;
  /** 被放回或替换回「当前轮抽包」的卡牌 ID */
  returnedToPackCardId: string | null;
  /** 本次拖放是否引起状态变化 */
  changed: boolean;
}

export interface DraftPackClickResolution {
  nextState: DraftSelectionState;
  /** 若此前有其他牌暂放在已选牌库中，点击新牌时会将其放回当前轮抽包 */
  returnedToPackCardId: string | null;
}

export interface DraftPoolStats {
  items: number;
  familiars: number;
  totalPrestige: number;
  stagedDelta: {
    items: number;
    familiars: number;
    prestige: number;
  } | null;
}

/**
 * 计算轮抽阶段拖拽松手后的状态迁移：
 * - 从当前轮抽包拖入已选牌库：暂放该牌（若已有另一张暂选牌则自动将其换回轮抽包）；
 * - 从已选牌库拖回当前轮抽包：取消暂放与选中，将该牌放回轮抽包；
 * - 拖回原区或无效区域：保持原状态不变。
 */
export function resolveDraftDrop(
  prev: DraftSelectionState,
  draggedCardId: string,
  sourceZone: DraftZone,
  targetZone: DraftZone | null,
): DraftDropResolution {
  if (!targetZone || sourceZone === targetZone) {
    return {
      nextState: prev,
      movedToPoolCardId: null,
      returnedToPackCardId: null,
      changed: false,
    };
  }

  if (sourceZone === 'pack' && targetZone === 'pool') {
    const replacedCardId =
      prev.stagedInPool && prev.selectedCardId && prev.selectedCardId !== draggedCardId
        ? prev.selectedCardId
        : null;
    return {
      nextState: {
        selectedCardId: draggedCardId,
        stagedInPool: true,
      },
      movedToPoolCardId: draggedCardId,
      returnedToPackCardId: replacedCardId,
      changed: true,
    };
  }

  if (sourceZone === 'pool' && targetZone === 'pack') {
    if (!prev.stagedInPool || prev.selectedCardId !== draggedCardId) {
      return {
        nextState: prev,
        movedToPoolCardId: null,
        returnedToPackCardId: null,
        changed: false,
      };
    }
    return {
      nextState: {
        selectedCardId: null,
        stagedInPool: false,
      },
      movedToPoolCardId: null,
      returnedToPackCardId: draggedCardId,
      changed: true,
    };
  }

  return {
    nextState: prev,
    movedToPoolCardId: null,
    returnedToPackCardId: null,
    changed: false,
  };
}

/**
 * 在当前轮抽包内直接点击某张牌时：
 * 若已有暂放于已选牌库的牌，则将其放回轮抽包，并切换为包内点击选中状态。
 */
export function resolveDraftPackClick(
  prev: DraftSelectionState,
  clickedCardId: string,
): DraftPackClickResolution {
  const returnedToPackCardId =
    prev.stagedInPool && prev.selectedCardId && prev.selectedCardId !== clickedCardId
      ? prev.selectedCardId
      : null;

  return {
    nextState: {
      selectedCardId: clickedCardId,
      stagedInPool: false,
    },
    returnedToPackCardId,
  };
}

/**
 * 计算已选牌库的魔器/神仆数量与总声望，并在存在暂选牌时输出实时预览增量。
 */
export function computeDraftPoolStats(
  draftedCards: readonly CardInstance[],
  stagedCard: CardInstance | null,
): DraftPoolStats {
  let items = 0;
  let familiars = 0;
  let totalPrestige = 0;
  for (const c of draftedCards) {
    const def = getCardDefinition(c.cardId);
    if (def.category === 'ITEM') items += 1;
    else familiars += 1;
    totalPrestige += def.prestigePoints;
  }

  if (!stagedCard) {
    return { items, familiars, totalPrestige, stagedDelta: null };
  }

  const stagedDef = getCardDefinition(stagedCard.cardId);
  return {
    items,
    familiars,
    totalPrestige,
    stagedDelta: {
      items: stagedDef.category === 'ITEM' ? 1 : 0,
      familiars: stagedDef.category === 'FAMILIAR' ? 1 : 0,
      prestige: stagedDef.prestigePoints,
    },
  };
}

import type { CardInstance } from '@seasons/engine';
import { getCardDefinition } from '@seasons/game-data';

export type DraftZone = 'pack' | 'pool';

export interface DraftDropTarget {
  zone: DraftZone;
  canDrop: boolean;
  isFull: boolean;
  swapTargetCardId: string | null;
}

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

export interface MultiSelectDropResolution {
  nextSelectedIds: string[];
  /** 被放入「已选牌库」的卡牌 ID */
  movedToPoolCardId: string | null;
  /** 被放回或替换回「待选卡池」的卡牌 ID */
  returnedToPackCardId: string | null;
  /** 本次交互是否引起状态变化 */
  changed: boolean;
}

/**
 * 通用多选卡池（如《元素构筑》18 选 9）拖拽落点计算：
 * - 待选卡池 -> 已选牌库（未满 maxCount）：直接收入已选牌库；
 * - 待选卡池 -> 已选牌库（已满 maxCount 且悬停在某张已选卡上）：原地与该卡互换；
 * - 已选牌库 -> 待选卡池：移回待选卡池；
 * - 其余情况（同区、有效区域外或已满未命中交换目标）：保持不变。
 */
export function resolveMultiSelectDrop(
  prevSelectedIds: readonly string[],
  draggedCardId: string,
  sourceZone: DraftZone,
  targetZone: DraftZone | null,
  maxCount: number,
  swapTargetCardId?: string | null,
): MultiSelectDropResolution {
  if (!targetZone || sourceZone === targetZone) {
    return {
      nextSelectedIds: [...prevSelectedIds],
      movedToPoolCardId: null,
      returnedToPackCardId: null,
      changed: false,
    };
  }

  if (sourceZone === 'pack' && targetZone === 'pool') {
    if (prevSelectedIds.includes(draggedCardId)) {
      return {
        nextSelectedIds: [...prevSelectedIds],
        movedToPoolCardId: null,
        returnedToPackCardId: null,
        changed: false,
      };
    }

    if (prevSelectedIds.length < maxCount) {
      return {
        nextSelectedIds: [...prevSelectedIds, draggedCardId],
        movedToPoolCardId: draggedCardId,
        returnedToPackCardId: null,
        changed: true,
      };
    }

    if (swapTargetCardId && swapTargetCardId !== draggedCardId) {
      const swapIdx = prevSelectedIds.indexOf(swapTargetCardId);
      if (swapIdx >= 0) {
        const nextSelectedIds = [...prevSelectedIds];
        nextSelectedIds[swapIdx] = draggedCardId;
        return {
          nextSelectedIds,
          movedToPoolCardId: draggedCardId,
          returnedToPackCardId: swapTargetCardId,
          changed: true,
        };
      }
    }

    return {
      nextSelectedIds: [...prevSelectedIds],
      movedToPoolCardId: null,
      returnedToPackCardId: null,
      changed: false,
    };
  }

  if (sourceZone === 'pool' && targetZone === 'pack') {
    if (!prevSelectedIds.includes(draggedCardId)) {
      return {
        nextSelectedIds: [...prevSelectedIds],
        movedToPoolCardId: null,
        returnedToPackCardId: null,
        changed: false,
      };
    }
    return {
      nextSelectedIds: prevSelectedIds.filter((id) => id !== draggedCardId),
      movedToPoolCardId: null,
      returnedToPackCardId: draggedCardId,
      changed: true,
    };
  }

  return {
    nextSelectedIds: [...prevSelectedIds],
    movedToPoolCardId: null,
    returnedToPackCardId: null,
    changed: false,
  };
}

/**
 * 通用多选卡池点击交互：
 * - 点击待选卡池中的卡牌（未满 maxCount）：移入已选牌库；
 * - 点击已选牌库中的卡牌：放回待选卡池。
 */
export function resolveMultiSelectClick(
  prevSelectedIds: readonly string[],
  clickedCardId: string,
  sourceZone: DraftZone,
  maxCount: number,
): MultiSelectDropResolution {
  if (sourceZone === 'pack') {
    if (prevSelectedIds.includes(clickedCardId) || prevSelectedIds.length >= maxCount) {
      return {
        nextSelectedIds: [...prevSelectedIds],
        movedToPoolCardId: null,
        returnedToPackCardId: null,
        changed: false,
      };
    }
    return {
      nextSelectedIds: [...prevSelectedIds, clickedCardId],
      movedToPoolCardId: clickedCardId,
      returnedToPackCardId: null,
      changed: true,
    };
  }

  if (!prevSelectedIds.includes(clickedCardId)) {
    return {
      nextSelectedIds: [...prevSelectedIds],
      movedToPoolCardId: null,
      returnedToPackCardId: null,
      changed: false,
    };
  }
  return {
    nextSelectedIds: prevSelectedIds.filter((id) => id !== clickedCardId),
    movedToPoolCardId: null,
    returnedToPackCardId: clickedCardId,
    changed: true,
  };
}

/**
 * 保留玩家已选卡牌，并从待选卡池按顺序自动补齐至目标张数（maxCount）。
 */
export function computeMultiSelectQuickFill(
  prevSelectedIds: readonly string[],
  packCardIds: readonly string[],
  maxCount: number,
): { nextSelectedIds: string[]; addedCardIds: string[] } {
  const validPackSet = new Set(packCardIds);
  const kept: string[] = [];
  const keptSet = new Set<string>();
  for (const id of prevSelectedIds) {
    if (validPackSet.has(id) && !keptSet.has(id) && kept.length < maxCount) {
      kept.push(id);
      keptSet.add(id);
    }
  }

  const addedCardIds: string[] = [];
  for (const id of packCardIds) {
    if (kept.length >= maxCount) break;
    if (!keptSet.has(id)) {
      kept.push(id);
      keptSet.add(id);
      addedCardIds.push(id);
    }
  }

  return { nextSelectedIds: kept, addedCardIds };
}

export interface DraftTurnPromptInput {
  players: readonly { id: string; name: string }[];
  viewerPlayerId: string;
  isMultiSelectMode: boolean;
  isDiscardStep: boolean;
  naturalSelectionStage?: 'INITIAL_DISCARD_1' | 'DRAFT_10' | 'FINAL_DISCARD_1';
  draftRound: number;
  totalDraftChoices: number;
  pendingDraftPicks: Readonly<Record<string, string | null>>;
  pendingMultiSelectPicks?: Readonly<Record<string, string[] | null>>;
  isInputBlocked: boolean;
}

export interface DraftTurnPromptState {
  /** 是否正轮到当前视角玩家挑选卡牌（未锁定且非 Bot/观战阻塞态） */
  isMyTurnToPick: boolean;
  /** 当前视角玩家是否已锁定本轮选择 */
  isMyLocked: boolean;
  /** 除自己之外已锁定的玩家人数 */
  lockedOtherCount: number;
  /** 除自己之外的总人数 */
  otherPlayersCount: number;
  /** 全场已锁定玩家总人数 */
  lockedTotalCount: number;
  /** 除自己之外尚未锁定的玩家昵称列表 */
  waitingOtherNames: string[];
  /** 其他所有玩家均已锁定（仅剩当前玩家未锁） */
  everyoneElseLocked: boolean;
  /** 轮到当前玩家且其他所有玩家均已锁定，需要强提示 */
  isUrgentMyTurn: boolean;
  /** 当前选牌步骤唯一键（用于精准检测新轮次/子阶段切换并触发大号入场提示） */
  stepKey: string;
  /** 主标题行动提示文案 */
  actionHeadline: string;
  /** 简洁状态徽章文案 */
  shortActionLabel: string;
  /** 当前轮次/步骤标签 */
  roundTag: string;
}

/**
 * 计算序章轮抽阶段当前玩家的行动提醒状态，用于驱动醒目选牌提示横幅、入场浮层与等待对比态。
 */
export function computeDraftTurnPromptState(input: DraftTurnPromptInput): DraftTurnPromptState {
  const isPlayerLocked = (playerId: string): boolean =>
    input.isMultiSelectMode
      ? Boolean(input.pendingMultiSelectPicks?.[playerId])
      : (input.pendingDraftPicks[playerId] ?? null) !== null;

  const isMyLocked = isPlayerLocked(input.viewerPlayerId);
  let lockedOtherCount = 0;
  let otherPlayersCount = 0;
  const waitingOtherNames: string[] = [];

  for (const player of input.players) {
    if (player.id === input.viewerPlayerId) continue;
    otherPlayersCount += 1;
    if (isPlayerLocked(player.id)) {
      lockedOtherCount += 1;
    } else {
      waitingOtherNames.push(player.name);
    }
  }

  const lockedTotalCount = lockedOtherCount + (isMyLocked ? 1 : 0);
  const everyoneElseLocked = otherPlayersCount > 0 && waitingOtherNames.length === 0;
  const isMyTurnToPick = !input.isInputBlocked && !isMyLocked;
  const isUrgentMyTurn = isMyTurnToPick && everyoneElseLocked;

  const stepKey = [
    input.viewerPlayerId,
    input.isMultiSelectMode ? 'MULTI' : 'SINGLE',
    input.naturalSelectionStage ?? 'STANDARD',
    String(input.draftRound),
  ].join(':');

  const actionHeadline = input.isDiscardStep
    ? '轮到你弃牌了！'
    : input.isMultiSelectMode
      ? '轮到你构筑选牌了！'
      : '轮到你选牌了！';

  const shortActionLabel = input.isDiscardStep
    ? '该你弃牌'
    : input.isMultiSelectMode
      ? '该你选 9 张'
      : '该你选牌';

  const roundTag = input.isMultiSelectMode
    ? '元素构筑 · 18 选 9'
    : input.isDiscardStep
      ? input.naturalSelectionStage === 'INITIAL_DISCARD_1'
        ? '首轮弃牌 (11 → 10)'
        : '终轮弃牌 (10 → 9)'
      : `第 ${input.draftRound} / ${input.totalDraftChoices} 轮`;

  return {
    isMyTurnToPick,
    isMyLocked,
    lockedOtherCount,
    otherPlayersCount,
    lockedTotalCount,
    waitingOtherNames,
    everyoneElseLocked,
    isUrgentMyTurn,
    stepKey,
    actionHeadline,
    shortActionLabel,
    roundTag,
  };
}

import {
  DEFAULT_RESERVE_CAPACITY,
  ELEMENTS_ORDER,
  GRIMOIRE_MAX_RESERVE_CAPACITY,
  MAX_BONUSES_PER_GAME,
  MAX_SUMMONING_GAUGE,
  MIN_SUMMONING_GAUGE,
  getCardDefinition,
  getTransmutationRate,
  type BonusActionType,
  type ElementType,
} from '@seasons/game-data';
import type { EnergySourceSlot } from '@seasons/protocol';
import type { ActionContext, EngineErrorCode, RuleContext, TransmuteSource } from './context';
import { shuffleInPlace } from './prng';
import {
  getEffectiveCardId,
  getEnergyStockpileLimit,
  getPlayerById,
  hasActiveCrystalGainBlock,
  hasActiveStaffOfWinterInWinter,
  isCardSilenced,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type GameState,
  type PlayerState,
} from './state';

/**
 * 计算玩家当前个人储备区上限：
 * - 默认 7
 * - 场上存在至少 1 张未沉默的 #18 附魔魔典（含渡鸦拟态）时提升至 10（多张不可叠加至 13，严格封顶 10）
 * - 叠加未沉默卡牌 modifyReserveCapacityOffset 偏移（如 #56 梅索迪的魔灯 -1、#57 艾奥里斯雕像 -1）
 * - 扣减永久储备惩罚（EK_09 干旱）
 */
export function getReserveCapacity(ctx: RuleContext, player: PlayerState): number {
  const hasGrimoire = player.inPlay.some(
    (c) =>
      !isCardSilenced(ctx.state, c) &&
      getCardDefinition(getEffectiveCardId(c)).flags?.setsReserveCapacityTo10NonStacking === true,
  );
  const baseCap = hasGrimoire ? GRIMOIRE_MAX_RESERVE_CAPACITY : DEFAULT_RESERVE_CAPACITY;
  const extensionOffsets = player.inPlay.reduce((sum, card) => {
    if (isCardSilenced(ctx.state, card)) return sum;
    const offset = ctx.getCardScript(getEffectiveCardId(card)).modifyReserveCapacityOffset?.(ctx, card) ?? 0;
    return sum + offset;
  }, 0);
  const permanentPenalty = player.permanentReservePenalty ?? 0;
  return Math.max(0, baseCap + extensionOffsets - permanentPenalty);
}

/**
 * 查询公共能量池中指定元素的当前可用库存。
 */
export function getAvailableEnergyInPool(state: RuleContext['state'], element: ElementType): number {
  if (!state.config.finiteEnergyPool) {
    return Number.POSITIVE_INFINITY;
  }
  return state.energyStockpile[element];
}

export function getTotalAvailableEnergiesInPool(state: RuleContext['state']): number {
  if (!state.config.finiteEnergyPool) {
    return Number.POSITIVE_INFINITY;
  }
  return ELEMENTS_ORDER.reduce((sum, el) => sum + state.energyStockpile[el], 0);
}

/**
 * 从公共池获取指定元素列表放入储备区或独立容器卡牌。
 * 在有限能量池模式下会自动跳过库存为 0 的元素并严格扣减 stockpile。
 * 注意：放入 RESERVE 后由调用方在合适节点触发 checkAndPushReserveOverflow（或设置 checkOverflow=true）。
 */
export function gainEnergies(
  ctx: ActionContext,
  playerId: string,
  requestedEnergies: readonly ElementType[],
  target: 'RESERVE' | 'CARD_CONTAINER',
  source: string,
  options?: { targetCardInstanceId?: string; checkOverflow?: boolean },
): ElementType[] {
  const player = getPlayerById(ctx.state, playerId);
  const actuallyGained: ElementType[] = [];

  for (const el of requestedEnergies) {
    if (ctx.state.config.finiteEnergyPool) {
      if (ctx.state.energyStockpile[el] <= 0) {
        continue;
      }
      ctx.state.energyStockpile[el] -= 1;
    }
    actuallyGained.push(el);
  }

  if (actuallyGained.length === 0) {
    return [];
  }

  if (target === 'RESERVE') {
    player.reserve.push(...actuallyGained);
  } else {
    const cardId = options?.targetCardInstanceId;
    const card = player.inPlay.find((c) => c.instanceId === cardId);
    if (!card) {
      throw new Error(`Target container card not found in play: ${cardId}`);
    }
    card.storedEnergies.push(...actuallyGained);
  }

  ctx.events.push({
    type: 'ENERGY_GAINED',
    playerId,
    energies: actuallyGained,
    target,
    targetCardInstanceId: options?.targetCardInstanceId,
    source,
  });

  if (target === 'RESERVE' && options?.checkOverflow !== false) {
    checkAndPushReserveOverflow(ctx, playerId);
  }

  return actuallyGained;
}

/**
 * 检查玩家是否满足消费指定 EnergySourceSlot 列表的条件。
 * 规则约束：独立容器中仅 #04 水之护符允许作为消费来源（#35 贪婪坩埚能量不可随意挪用）。
 */
export function canSpendEnergySlots(
  player: PlayerState,
  slots: readonly EnergySourceSlot[],
  state?: GameState,
): { ok: true } | { ok: false; message: string } {
  const reserveCounts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
  for (const el of player.reserve) {
    reserveCounts[el] += 1;
  }

  const cardCounts = new Map<string, Record<ElementType, number>>();
  for (const card of player.inPlay) {
    // 只有 #04 水之护符（及未被锁死的拟态 #04 的渡鸦）支持直接将容器内能量用于支付/晶化/转换
    if (isSpendableEnergyContainerCard(card, state)) {
      const counts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
      for (const el of card.storedEnergies) {
        counts[el] += 1;
      }
      cardCounts.set(card.instanceId, counts);
    }
  }

  for (const slot of slots) {
    if (slot.source === 'RESERVE') {
      if (reserveCounts[slot.element] <= 0) {
        return { ok: false, message: `Insufficient ${slot.element} in reserve` };
      }
      reserveCounts[slot.element] -= 1;
    } else {
      const counts = cardCounts.get(slot.cardInstanceId);
      if (!counts) {
        return {
          ok: false,
          message: `Card ${slot.cardInstanceId} is not an accessible energy container`,
        };
      }
      if (counts[slot.element] <= 0) {
        return {
          ok: false,
          message: `Insufficient ${slot.element} stored on card ${slot.cardInstanceId}`,
        };
      }
      counts[slot.element] -= 1;
    }
  }

  return { ok: true };
}

/**
 * 从玩家储备区或 #04 水之护符移除指定能量并返还公共池。
 */
export function spendEnergySlotsToPool(
  ctx: ActionContext,
  playerId: string,
  slots: readonly EnergySourceSlot[],
  reason: string,
): void {
  const player = getPlayerById(ctx.state, playerId);
  const reserveRemoved: ElementType[] = [];
  const cardRemovedMap = new Map<string, ElementType[]>();

  for (const slot of slots) {
    if (slot.source === 'RESERVE') {
      const idx = player.reserve.indexOf(slot.element);
      if (idx === -1) {
        throw new Error(`Reserve missing ${slot.element} during spend`);
      }
      player.reserve.splice(idx, 1);
      reserveRemoved.push(slot.element);
    } else {
      const card = player.inPlay.find((c) => c.instanceId === slot.cardInstanceId);
      if (!card) {
        throw new Error(`Card ${slot.cardInstanceId} not found in play during spend`);
      }
      const idx = card.storedEnergies.indexOf(slot.element);
      if (idx === -1) {
        throw new Error(`Card ${slot.cardInstanceId} missing ${slot.element} during spend`);
      }
      card.storedEnergies.splice(idx, 1);
      const list = cardRemovedMap.get(card.instanceId) ?? [];
      list.push(slot.element);
      cardRemovedMap.set(card.instanceId, list);
    }

    if (ctx.state.config.finiteEnergyPool) {
      const limit = getEnergyStockpileLimit(ctx.state.config);
      ctx.state.energyStockpile[slot.element] = Math.min(
        limit,
        ctx.state.energyStockpile[slot.element] + 1,
      );
    }
  }

  if (reserveRemoved.length > 0) {
    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId,
      energies: reserveRemoved,
      from: 'RESERVE',
      reason,
    });
  }

  for (const [cardInstanceId, energies] of cardRemovedMap) {
    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId,
      energies,
      from: 'CARD_CONTAINER',
      sourceCardInstanceId: cardInstanceId,
      reason,
    });
  }
}

/**
 * 若玩家个人储备区超过上限，压入 DISCARD_EXCESS_ENERGY 中断任务（避免重复压栈）。
 */
export function checkAndPushReserveOverflow(ctx: ActionContext, playerId: string): boolean {
  const player = getPlayerById(ctx.state, playerId);
  const capacity = getReserveCapacity(ctx, player);
  const excess = player.reserve.length - capacity;
  if (excess <= 0) {
    return false;
  }

  // 若栈顶已经是该玩家的溢出弃置任务，则更新 excessCount 避免重复压栈
  const top = ctx.state.interruptStack[ctx.state.interruptStack.length - 1];
  if (top && top.type === 'DISCARD_EXCESS_ENERGY' && top.targetPlayerId === playerId) {
    top.payload.excessCount = excess;
    return true;
  }

  ctx.pushInterrupt({
    type: 'DISCARD_EXCESS_ENERGY',
    targetPlayerId: playerId,
    payload: { excessCount: excess, capacity },
    onResolveEffectId: 'CORE_DISCARD_EXCESS_ENERGY',
  });
  return true;
}

/**
 * 修改玩家水晶（最低钳制为 0，不可为负），返回实际变化量。
 * 扩展 2 #88 伊奥的爪牙：若 delta > 0 且持有未沉默的 #88，则阻断水晶获得并派发 CRYSTAL_GAIN_BLOCKED。
 */
export function changeCrystals(
  ctx: ActionContext,
  playerId: string,
  delta: number,
  source: string,
): number {
  if (delta > 0 && hasActiveCrystalGainBlock(ctx.state, playerId)) {
    ctx.events.push({
      type: 'CRYSTAL_GAIN_BLOCKED',
      playerId,
      blockedAmount: delta,
      source,
    });
    return 0;
  }

  const player = getPlayerById(ctx.state, playerId);
  const prev = player.crystals;
  const next = Math.max(0, prev + delta);
  const actualDelta = next - prev;
  player.crystals = next;

  if (actualDelta !== 0 || delta !== 0) {
    ctx.events.push({
      type: 'CRYSTALS_CHANGED',
      playerId,
      delta: actualDelta,
      newTotal: next,
      source,
    });
  }

  return actualDelta;
}

/**
 * 修改玩家召唤等级（严格限制在 0..15），返回实际变化量。
 */
export function changeSummoningGauge(
  ctx: ActionContext,
  playerId: string,
  delta: number,
  source: string,
): number {
  const player = getPlayerById(ctx.state, playerId);
  const prev = player.summoningGauge;
  const next = Math.max(MIN_SUMMONING_GAUGE, Math.min(MAX_SUMMONING_GAUGE, prev + delta));
  const actualDelta = next - prev;
  player.summoningGauge = next;

  if (actualDelta !== 0) {
    ctx.events.push({
      type: 'SUMMONING_GAUGE_CHANGED',
      playerId,
      delta: actualDelta,
      newGauge: next,
      source,
    });
  }

  return actualDelta;
}

/**
 * 确保抽牌堆顶部至少有 minCount 张牌（若不足则将弃牌堆洗混后拼在抽牌堆**底部**，绝不打乱现有顶牌）。
 */
export function ensureDrawPileHasAtLeast(ctx: ActionContext, minCount: number): void {
  if (ctx.state.drawPile.length >= minCount || ctx.state.discardPile.length === 0) {
    return;
  }
  const reshuffled = ctx.state.discardPile.map((c) => {
    const nextMeta = c.metadata ? { ...c.metadata } : undefined;
    if (nextMeta) {
      delete nextMeta.discardedFaceUp;
      delete nextMeta.ioTriggeredThisRound;
      delete nextMeta.mimickedCardId;
      delete nextMeta.mimickedInstanceId;
    }
    return {
      ...c,
      ownerId: null,
      isTapped: false,
      storedEnergies: [],
      metadata: nextMeta && Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
    };
  });
  ctx.state.discardPile = [];
  shuffleInPlace(ctx.state, reshuffled);
  // 现有 drawPile 位于末尾（牌库顶），新洗好的弃牌放到头部（牌库底）
  ctx.state.drawPile = [...reshuffled, ...ctx.state.drawPile];
  ctx.markUndoUnsafe();
}

/**
 * EK_10 命运视野维护：确保抽牌堆不足 2 张且弃牌堆非空时立即补洗到底部，维持顶 2 张公开可见。
 */
export function syncVisionOfDestinyDeck(ctx: ActionContext): void {
  if (ctx.state.board.activeEnchantmentId !== 'EK_10_VISION_OF_DESTINY') return;
  if (ctx.state.drawPile.length < 2 && ctx.state.discardPile.length > 0) {
    ensureDrawPileHasAtLeast(ctx, 2);
  }
}

/**
 * 从抽牌堆顶抽 1 张牌；若抽牌堆空则将暗置弃牌堆洗混重建抽牌堆。
 * 兜底守卫：正局遇到 #73 命运捉弄时自动移出游戏并重抽。
 */
export function drawCardFromDeck(ctx: ActionContext): CardInstance | null {
  while (true) {
    if (ctx.state.drawPile.length === 0) {
      if (ctx.state.discardPile.length === 0) {
        return null;
      }
      ensureDrawPileHasAtLeast(ctx, 1);
    }
    ctx.markUndoUnsafe();
    const card = ctx.state.drawPile.pop() ?? null;
    if (!card) return null;
    if (getCardDefinition(card.cardId).flags?.isPreludeOnly) {
      ctx.events.push({
        type: 'CARD_REMOVED_FROM_GAME',
        playerId: null,
        cardInstanceId: card.instanceId,
        cardId: card.cardId,
        reason: 'TWIST_OF_FATE_TOURNAMENT_GUARD',
      });
      continue;
    }
    syncVisionOfDestinyDeck(ctx);
    return card;
  }
}

/**
 * 统一将卡牌加入玩家手牌的原子入口（集中处理 EK_06 阿戈斯之拥）：
 * - 除序章初始化与跨年解锁藏书（skipArgosEmbrace: true）外，每加入 1 张手牌均触发 EK_06。
 * - 若玩家水晶 >= 5，立即扣 5 水晶；否则压入强制二选一（弃 1 手牌或献祭 1 场上牌）。
 */
export function addCardToHand(
  ctx: ActionContext,
  playerId: string,
  card: CardInstance,
  source: string,
  options?: {
    skipArgosEmbrace?: boolean;
    emitDrawEvent?: boolean;
    kept?: boolean;
  },
): void {
  const player = getPlayerById(ctx.state, playerId);
  card.ownerId = playerId;
  card.isTapped = false;
  player.hand.push(card);

  if (options?.emitDrawEvent) {
    ctx.events.push({
      type: 'CARD_DRAWN',
      playerId,
      cardInstanceId: card.instanceId,
      cardId: card.cardId,
      kept: options.kept ?? true,
      source,
    });
  }

  if (
    !options?.skipArgosEmbrace &&
    ctx.state.board.activeEnchantmentId === 'EK_06_ARGOS_EMBRACE'
  ) {
    if (player.crystals >= 5) {
      changeCrystals(ctx, playerId, -5, 'EK_06_ARGOS_EMBRACE');
    } else {
      ctx.pushInterrupt({
        type: 'CHOOSE_DISCARD_HAND_CARD',
        targetPlayerId: playerId,
        payload: {
          reason: 'EK_06_ARGOS_EMBRACE',
          allowSacrificeInPlay: true,
        },
        onResolveEffectId: 'CORE_CHOOSE_DISCARD_HAND_CARD',
      });
    }
  }
}

/**
 * 将卡牌置入暗置弃牌堆，重置其场上状态。
 */
export function moveCardToDiscard(
  ctx: ActionContext,
  card: CardInstance,
  playerId: string,
  faceUp: boolean,
  reason: string,
): void {
  // 若卡牌上残留独立容器能量（如水之护符、贪婪坩埚、仙灵巨石等被献祭/离场），返还公共池
  if (card.storedEnergies.length > 0) {
    const returning = [...card.storedEnergies];
    card.storedEnergies = [];
    if (ctx.state.config.finiteEnergyPool) {
      const limit = getEnergyStockpileLimit(ctx.state.config);
      for (const el of returning) {
        ctx.state.energyStockpile[el] = Math.min(limit, ctx.state.energyStockpile[el] + 1);
      }
    }
    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId,
      energies: returning,
      from: 'CARD_CONTAINER',
      sourceCardInstanceId: card.instanceId,
      reason: `CONTAINER_CLEARED_${reason}`,
    });
  }

  // 扩展 2 #999 复制体铁律：永不进入弃牌堆，离场或被弃置时直接移出游戏
  if (getCardDefinition(card.cardId).flags?.isReplicaTokenCard) {
    card.ownerId = null;
    card.isTapped = false;
    ctx.events.push({
      type: 'CARD_REMOVED_FROM_GAME',
      playerId,
      cardInstanceId: card.instanceId,
      cardId: card.cardId,
      reason,
    });
    return;
  }

  card.ownerId = null;
  card.isTapped = false;
  card.metadata = { ...(card.metadata ?? {}), discardedFaceUp: faceUp };
  ctx.state.discardPile.push(card);

  ctx.events.push({
    type: 'CARD_DISCARDED',
    playerId,
    cardInstanceId: card.instanceId,
    cardId: faceUp ? card.cardId : undefined,
    faceUp,
    reason,
  });
}

/**
 * 计算单枚能量槽位在当前季节与全局结界/#78 冬神权杖下的基础晶化汇率（不含钱袋/强化晶化/伊奥恩赐加成）：
 * - POD_09 自然平衡：四季全部元素基础汇率恒定为 2 水晶/枚；
 * - #78 冬神权杖：冬季且槽位来自个人储备区时，取原元素汇率与冬季土元素汇率的较大值（常态 3，自然平衡下 2）。
 */
export function getEffectiveBaseTransmutationRate(
  state: GameState,
  player: PlayerState,
  slot: EnergySourceSlot,
): number {
  const chartRate = (el: ElementType): number =>
    state.board.activeEnchantmentId === 'POD_09_NATURAL_BALANCE'
      ? 2
      : getTransmutationRate(state.board.season, el);
  const ownRate = chartRate(slot.element);
  if (slot.source === 'RESERVE' && hasActiveStaffOfWinterInWinter(state, player)) {
    return Math.max(ownRate, chartRate('earth'));
  }
  return ownRate;
}

/**
 * 扩展 2 POD_03 伊奥的精通：单次晶化操作净获得 >= 15 水晶时，检视牌库顶 1 张牌并选入手或弃置。
 */
export function checkIosMasteryTrigger(
  ctx: ActionContext,
  playerId: string,
  crystalsGained: number,
): void {
  if (ctx.state.board.activeEnchantmentId !== 'POD_03_IOS_MASTERY') return;
  if (crystalsGained < 15) return;
  const drawn = drawCardFromDeck(ctx);
  if (!drawn) return;
  ctx.pushInterrupt({
    type: 'CHOOSE_CARDS_FROM_REVEAL',
    targetPlayerId: playerId,
    payload: {
      reason: 'POD_03_IOS_MASTERY',
      revealedCards: [drawn],
      minSelect: 0,
      maxSelect: 1,
      actionOnSelect: 'ADD_TO_HAND',
      discardRestFaceDown: true,
    },
    onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
  });
}

/**
 * 计算指定晶化来源下，某张卡牌给每枚能量带来的额外水晶加成（如 #08 伊奥的钱袋）。
 */
export function getCardTransmuteYieldBonus(
  ctx: RuleContext,
  player: PlayerState,
  reason: TransmuteSource,
): number {
  return player.inPlay.reduce((sum, card) => {
    if (isCardSilenced(ctx.state, card)) return sum;
    const bonus = ctx.getCardScript(getEffectiveCardId(card)).modifyTransmuteYield?.(ctx, card, reason) ?? 0;
    return sum + bonus;
  }, 0);
}

/**
 * 实时判定玩家当前回合是否满足借由 #59 伊奥的晶化器（含渡鸦拟态 #59）获得晶化权限：
 * 1. 场上当前存在未沉默且生效 ID 为 59 的卡牌；
 * 2. 未触发 #64 坚定之骰或命运骰跳过季节骰；
 * 3. 所选季节骰当前骰面产出水晶（crystals > 0）。
 */
export function canUseIoTransmuterNow(state: GameState, player: PlayerState): boolean {
  if (player.turnFlags.steadfastDieUsed || player.turnFlags.destinyDieUsed) return false;
  if (!player.inPlay.some((c) => getEffectiveCardId(c) === 59 && !isCardSilenced(state, c))) {
    return false;
  }
  const die = state.board.currentRoundDice.find((d) => d.id === player.selectedDieId);
  if (!die) return false;
  return die.faces[die.currentFaceIndex]!.crystals > 0;
}

/**
 * 实时判定玩家当前是否拥有常规晶化权限（常规来源或 #59 伊奥的晶化器）。
 */
export function canPlayerTransmuteNow(state: GameState, player: PlayerState): boolean {
  return player.turnFlags.canTransmuteThisTurn || canUseIoTransmuterNow(state, player);
}

/**
 * 执行常规晶化（允许分多次穿插调用，不清除 canTransmuteThisTurn 标记）。
 */
export function executeRegularTransmutation(
  ctx: ActionContext,
  playerId: string,
  items: readonly EnergySourceSlot[],
): { ok: true } | { ok: false; errorCode: EngineErrorCode; message: string } {
  const player = getPlayerById(ctx.state, playerId);
  const ioActiveNow = canUseIoTransmuterNow(ctx.state, player);
  const canTransmute = player.turnFlags.canTransmuteThisTurn || ioActiveNow;
  if (!canTransmute) {
    return {
      ok: false,
      errorCode: 'CANNOT_TRANSMUTE',
      message: 'Player does not have transmutation permission this turn',
    };
  }
  if (items.length === 0) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_RESOURCES',
      message: 'Must select at least 1 energy to transmute',
    };
  }

  const spendCheck = canSpendEnergySlots(player, items, ctx.state);
  if (!spendCheck.ok) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_RESOURCES',
      message: spendCheck.message,
    };
  }

  const cardBonus = getCardTransmuteYieldBonus(ctx, player, 'REGULAR');
  const actionBonus = player.turnFlags.transmuteBonusFromAction;
  const enchantmentBonus =
    ctx.state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0;
  let totalCrystals = 0;

  for (const item of items) {
    const baseRate = getEffectiveBaseTransmutationRate(ctx.state, player, item);
    totalCrystals += baseRate + actionBonus + cardBonus + enchantmentBonus;
  }

  spendEnergySlotsToPool(ctx, playerId, items, 'TRANSMUTE');

  // #59 伊奥的晶化器：仅当本回合无其他常规晶化源、且借由伊奥的晶化器执行晶化时记账（轮末每张 +2 水晶）
  if (!player.turnFlags.hasNonIoTransmuteSource && ioActiveNow) {
    player.turnFlags.canTransmuteViaIoTransmuter = true;
    player.turnFlags.transmutedViaIoTransmuterThisTurn = true;
    for (const card of player.inPlay) {
      if (getEffectiveCardId(card) === 59 && !isCardSilenced(ctx.state, card)) {
        card.metadata = { ...(card.metadata ?? {}), ioTriggeredThisRound: true };
      }
    }
  }

  ctx.events.push({
    type: 'ENERGY_TRANSMUTED',
    playerId,
    energies: items.map((i) => i.element),
    crystalsGained: totalCrystals,
    source: 'REGULAR',
  });

  const actualCrystals = changeCrystals(ctx, playerId, totalCrystals, 'TRANSMUTE');
  checkIosMasteryTrigger(ctx, playerId, actualCrystals);
  return { ok: true };
}

/**
 * 执行 4 项个人面板奖励行动（每局最多 3 次，可重复选择，终局扣 0/5/12/20）。
 */
export function executeBonusAction(
  ctx: ActionContext,
  playerId: string,
  bonusType: BonusActionType,
  options?: {
    exchangeOut?: readonly [EnergySourceSlot, EnergySourceSlot];
    exchangeIn?: readonly [ElementType, ElementType];
  },
): { ok: true } | { ok: false; errorCode: EngineErrorCode; message: string } {
  const player = getPlayerById(ctx.state, playerId);
  if (player.bonusesUsed >= MAX_BONUSES_PER_GAME) {
    return {
      ok: false,
      errorCode: 'BONUS_LIMIT_REACHED',
      message: 'Player has already used all 3 bonus actions this game',
    };
  }

  switch (bonusType) {
    case 'EXCHANGE_ENERGY': {
      const exchangeOut = options?.exchangeOut;
      const exchangeIn = options?.exchangeIn;
      if (!exchangeOut || !exchangeIn) {
        return {
          ok: false,
          errorCode: 'INVALID_COMMAND_SCHEMA',
          message: 'EXCHANGE_ENERGY requires exchangeOut (2 slots) and exchangeIn (2 elements)',
        };
      }
      const spendCheck = canSpendEnergySlots(player, exchangeOut, ctx.state);
      if (!spendCheck.ok) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: spendCheck.message,
        };
      }

      // 校验有限能量池库存（考虑先归还 exchangeOut 之后的库存，同时禁止换取完全相同的 2 枚无意义操作时仍保证池子不透支）
      if (ctx.state.config.finiteEnergyPool) {
        const limit = getEnergyStockpileLimit(ctx.state.config);
        const projectedPool = { ...ctx.state.energyStockpile };
        for (const outSlot of exchangeOut) {
          projectedPool[outSlot.element] = Math.min(limit, projectedPool[outSlot.element] + 1);
        }
        const needed: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
        for (const el of exchangeIn) {
          needed[el] += 1;
        }
        for (const el of ELEMENTS_ORDER) {
          if (needed[el] > projectedPool[el]) {
            return {
              ok: false,
              errorCode: 'ENERGY_POOL_EXHAUSTED',
              message: `Energy pool does not have enough ${el} for exchange`,
            };
          }
        }
      }

      player.bonusesUsed += 1;
      ctx.events.push({
        type: 'BONUS_ACTION_USED',
        playerId,
        bonusType,
        bonusesUsed: player.bonusesUsed,
      });

      spendEnergySlotsToPool(ctx, playerId, exchangeOut, 'BONUS_EXCHANGE_ENERGY');
      // 规则铁律：通过元素转换获得的新能量只能进入个人储备区（不可放回水之护符）并触发溢出检查
      gainEnergies(ctx, playerId, exchangeIn, 'RESERVE', 'BONUS_EXCHANGE_ENERGY', {
        checkOverflow: true,
      });
      return { ok: true };
    }

    case 'ENHANCED_TRANSMUTATION': {
      player.bonusesUsed += 1;
      player.turnFlags.canTransmuteThisTurn = true;
      player.turnFlags.nonDieTransmuteGranted = true;
      player.turnFlags.hasNonIoTransmuteSource = true;
      player.turnFlags.transmuteBonusFromAction += 1;
      ctx.events.push({
        type: 'BONUS_ACTION_USED',
        playerId,
        bonusType,
        bonusesUsed: player.bonusesUsed,
      });
      return { ok: true };
    }

    case 'INCREASE_SUMMONING_GAUGE': {
      player.bonusesUsed += 1;
      ctx.events.push({
        type: 'BONUS_ACTION_USED',
        playerId,
        bonusType,
        bonusesUsed: player.bonusesUsed,
      });
      changeSummoningGauge(ctx, playerId, 1, 'BONUS_INCREASE_SUMMONING_GAUGE');
      return { ok: true };
    }

    case 'ENHANCED_DRAW': {
      if (player.turnFlags.steadfastDieUsed || player.turnFlags.destinyDieUsed) {
        return {
          ok: false,
          errorCode: 'DIE_ACTION_NOT_AVAILABLE',
          message: 'Season die actions are disabled because season die was skipped this turn',
        };
      }
      const die = ctx.state.board.currentRoundDice.find((d) => d.id === player.selectedDieId);
      const face = die?.faces[die.currentFaceIndex];
      if (!face || !face.drawCard) {
        return {
          ok: false,
          errorCode: 'DIE_ACTION_NOT_AVAILABLE',
          message: 'ENHANCED_DRAW requires a selected die face with a draw card icon',
        };
      }
      if (player.turnFlags.dieDrawUsed) {
        return {
          ok: false,
          errorCode: 'DIE_ACTION_ALREADY_USED',
          message: 'Die draw action has already been used this turn',
        };
      }

      player.bonusesUsed += 1;
      player.turnFlags.dieDrawUsed = true;
      ctx.events.push({
        type: 'BONUS_ACTION_USED',
        playerId,
        bonusType,
        bonusesUsed: player.bonusesUsed,
      });

      const revealed: CardInstance[] = [];
      for (let i = 0; i < 2; i++) {
        const drawn = drawCardFromDeck(ctx);
        if (drawn) {
          revealed.push(drawn);
        }
      }

      if (revealed.length > 0) {
        ctx.pushInterrupt({
          type: 'CHOOSE_CARDS_FROM_REVEAL',
          targetPlayerId: playerId,
          payload: {
            reason: 'ENHANCED_DRAW',
            revealedCards: revealed,
            minSelect: 1,
            maxSelect: 1,
            actionOnSelect: 'ADD_TO_HAND',
            discardRestFaceDown: true,
          },
          onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
        });
      }

      return { ok: true };
    }

    case 'OLAF_DRAW_CARD': {
      if (ctx.state.board.activeEnchantmentId !== 'EK_08_OLAFS_KNOWLEDGE') {
        return {
          ok: false,
          errorCode: 'CARD_CONDITION_NOT_MET',
          message: "OLAF_DRAW_CARD is only available under Olaf's Knowledge enchantment",
        };
      }
      if (ctx.state.drawPile.length === 0 && ctx.state.discardPile.length === 0) {
        return {
          ok: false,
          errorCode: 'CARD_CONDITION_NOT_MET',
          message: 'No cards left in draw or discard pile',
        };
      }

      player.bonusesUsed += 1;
      ctx.events.push({
        type: 'BONUS_ACTION_USED',
        playerId,
        bonusType,
        bonusesUsed: player.bonusesUsed,
      });

      const drawn = drawCardFromDeck(ctx);
      if (drawn) {
        ctx.pushInterrupt({
          type: 'CHOOSE_CARDS_FROM_REVEAL',
          targetPlayerId: playerId,
          payload: {
            reason: 'EK_08_OLAF_DRAW',
            revealedCards: [drawn],
            minSelect: 0,
            maxSelect: 1,
            actionOnSelect: 'ADD_TO_HAND',
            discardRestFaceDown: true,
          },
          onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
        });
      }
      return { ok: true };
    }
  }
}

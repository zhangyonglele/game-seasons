import {
  DEFAULT_RESERVE_CAPACITY,
  ELEMENTS_ORDER,
  FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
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
import { getPlayerById, type CardInstance, type PlayerState } from './state';

/**
 * 计算玩家当前个人储备区上限：
 * - 默认 7
 * - 场上存在至少 1 张 #18 附魔魔典时提升至 10（多张不可叠加至 13，严格封顶 10）
 * - 预留未来扩展卡的 modifyReserveCapacityOffset 钩子
 */
export function getReserveCapacity(ctx: RuleContext, player: PlayerState): number {
  const hasGrimoire = player.inPlay.some(
    (c) => getCardDefinition(c.cardId).flags?.setsReserveCapacityTo10NonStacking === true,
  );
  const baseCap = hasGrimoire ? GRIMOIRE_MAX_RESERVE_CAPACITY : DEFAULT_RESERVE_CAPACITY;
  const extensionOffsets = player.inPlay.reduce((sum, card) => {
    const offset = ctx.getCardScript(card.cardId).modifyReserveCapacityOffset?.(ctx, card) ?? 0;
    return sum + offset;
  }, 0);
  return Math.max(0, baseCap + extensionOffsets);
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
): { ok: true } | { ok: false; message: string } {
  const reserveCounts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
  for (const el of player.reserve) {
    reserveCounts[el] += 1;
  }

  const cardCounts = new Map<string, Record<ElementType, number>>();
  for (const card of player.inPlay) {
    // 只有 #04 水之护符支持直接将容器内能量用于支付/晶化/转换
    if (card.cardId === 4) {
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
      ctx.state.energyStockpile[slot.element] = Math.min(
        FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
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
 */
export function changeCrystals(
  ctx: ActionContext,
  playerId: string,
  delta: number,
  source: string,
): number {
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
 * 从抽牌堆顶抽 1 张牌；若抽牌堆空则将暗置弃牌堆洗混重建抽牌堆。
 */
export function drawCardFromDeck(ctx: ActionContext): CardInstance | null {
  if (ctx.state.drawPile.length === 0) {
    if (ctx.state.discardPile.length === 0) {
      return null;
    }
    ctx.state.drawPile = ctx.state.discardPile.map((c) => {
      const nextMeta = c.metadata ? { ...c.metadata } : undefined;
      if (nextMeta) delete nextMeta.discardedFaceUp;
      return {
        ...c,
        ownerId: null,
        isTapped: false,
        storedEnergies: [],
        metadata: nextMeta && Object.keys(nextMeta).length > 0 ? nextMeta : undefined,
      };
    });
    ctx.state.discardPile = [];
    shuffleInPlace(ctx.state, ctx.state.drawPile);
  }
  ctx.markUndoUnsafe();
  return ctx.state.drawPile.pop() ?? null;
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
  // 若卡牌上残留独立容器能量（如水之护符或贪婪坩埚被献祭/离场），返还公共池
  if (card.storedEnergies.length > 0) {
    const returning = [...card.storedEnergies];
    card.storedEnergies = [];
    if (ctx.state.config.finiteEnergyPool) {
      for (const el of returning) {
        ctx.state.energyStockpile[el] = Math.min(
          FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
          ctx.state.energyStockpile[el] + 1,
        );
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
 * 计算指定晶化来源下，某张卡牌给每枚能量带来的额外水晶加成（如 #08 伊奥的钱袋）。
 */
export function getCardTransmuteYieldBonus(
  ctx: RuleContext,
  player: PlayerState,
  reason: TransmuteSource,
): number {
  return player.inPlay.reduce((sum, card) => {
    const bonus = ctx.getCardScript(card.cardId).modifyTransmuteYield?.(ctx, card, reason) ?? 0;
    return sum + bonus;
  }, 0);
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
  if (!player.turnFlags.canTransmuteThisTurn) {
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

  const spendCheck = canSpendEnergySlots(player, items);
  if (!spendCheck.ok) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_RESOURCES',
      message: spendCheck.message,
    };
  }

  const cardBonus = getCardTransmuteYieldBonus(ctx, player, 'REGULAR');
  const actionBonus = player.turnFlags.transmuteBonusFromAction;
  let totalCrystals = 0;

  for (const item of items) {
    const baseRate = getTransmutationRate(ctx.state.board.season, item.element);
    totalCrystals += baseRate + actionBonus + cardBonus;
  }

  spendEnergySlotsToPool(ctx, playerId, items, 'TRANSMUTE');

  ctx.events.push({
    type: 'ENERGY_TRANSMUTED',
    playerId,
    energies: items.map((i) => i.element),
    crystalsGained: totalCrystals,
    source: 'REGULAR',
  });

  changeCrystals(ctx, playerId, totalCrystals, 'TRANSMUTE');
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
      const spendCheck = canSpendEnergySlots(player, exchangeOut);
      if (!spendCheck.ok) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: spendCheck.message,
        };
      }

      // 校验有限能量池库存（考虑先归还 exchangeOut 之后的库存，同时禁止换取完全相同的 2 枚无意义操作时仍保证池子不透支）
      if (ctx.state.config.finiteEnergyPool) {
        const projectedPool = { ...ctx.state.energyStockpile };
        for (const outSlot of exchangeOut) {
          projectedPool[outSlot.element] = Math.min(
            FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
            projectedPool[outSlot.element] + 1,
          );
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
  }
}

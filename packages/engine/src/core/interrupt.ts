import { ELEMENTS_ORDER, type ElementType } from '@seasons/game-data';
import { ElementTypeSchema } from '@seasons/protocol';
import type { ActionContext, EngineErrorCode, InterruptHandlerRegistry } from './context';
import { defaultInterruptRegistry } from './context';
import { executeSingleCardEventListener } from './eventBus';
import { nextRandomInt } from './prng';
import {
  changeCrystals,
  gainEnergies,
  getAvailableEnergyInPool,
  getReserveCapacity,
  getTotalAvailableEnergiesInPool,
  moveCardToDiscard,
  spendEnergySlotsToPool,
} from './resources';
import {
  getPlayerById,
  type CardInstance,
  type InterruptTask,
  type TriggerEventType,
} from './state';

function parseElementArray(raw: unknown): ElementType[] | null {
  if (!Array.isArray(raw)) return null;
  const parsed: ElementType[] = [];
  for (const item of raw) {
    const res = ElementTypeSchema.safeParse(item);
    if (!res.success) return null;
    parsed.push(res.data);
  }
  return parsed;
}

/**
 * 结算选定季节骰的强制最先结算项（获得能量 + 获得水晶 + 设置本回合晶化光环）。
 * 在回合开始且完成恶意之骰前置检查后立即执行。
 */
export function resolveMandatoryDieResources(ctx: ActionContext, playerId: string): void {
  const player = getPlayerById(ctx.state, playerId);
  if (player.turnFlags.mandatoryDieResolved) {
    return;
  }

  const die = ctx.state.board.currentRoundDice.find((d) => d.id === player.selectedDieId);
  if (!die) {
    player.turnFlags.mandatoryDieResolved = true;
    return;
  }

  const face = die.faces[die.currentFaceIndex]!;
  player.turnFlags.mandatoryDieResolved = true;
  if (face.canTransmute) {
    player.turnFlags.canTransmuteThisTurn = true;
  }

  if (face.crystals > 0) {
    changeCrystals(ctx, playerId, face.crystals, `SEASON_DIE_${die.id}`);
  }

  if (face.energies.length > 0) {
    gainEnergies(ctx, playerId, face.energies, 'RESERVE', `SEASON_DIE_${die.id}`, {
      checkOverflow: true,
    });
  }
}

/**
 * 注册引擎内置的 5 类核心中断处理器。
 */
export function registerBuiltinInterruptHandlers(
  registry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  // 1. 储备区能量溢出强制弃置
  registry.register('CORE_DISCARD_EXCESS_ENERGY', (ctx, task, choice) => {
    const elements = parseElementArray(choice.elements);
    if (!elements) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'DISCARD_EXCESS_ENERGY requires choice.elements: ElementType[]',
      };
    }

    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const capacity = getReserveCapacity(ctx, player);
    const expectedExcess = Math.max(0, player.reserve.length - capacity);

    if (elements.length !== expectedExcess) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Must discard exactly ${expectedExcess} energies from reserve, got ${elements.length}`,
      };
    }

    // 校验玩家储备区确实持有这些元素
    const reserveCounts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
    for (const el of player.reserve) reserveCounts[el] += 1;
    for (const el of elements) {
      if (reserveCounts[el] <= 0) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Player reserve does not contain enough ${el} to discard`,
        };
      }
      reserveCounts[el] -= 1;
    }

    if (elements.length > 0) {
      spendEnergySlotsToPool(
        ctx,
        task.targetPlayerId,
        elements.map((element) => ({ source: 'RESERVE' as const, element })),
        'OVERFLOW_DISCARD',
      );
    }

    return { ok: true };
  });

  // 2. 自选获取 N 枚能量（可指定进入储备区或独立容器，支持有限能量池耗尽兜底）
  registry.register('CORE_CHOOSE_GAIN_ENERGY', (ctx, task, choice) => {
    const elements = parseElementArray(choice.elements);
    if (!elements) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'CHOOSE_GAIN_ENERGY requires choice.elements: ElementType[]',
      };
    }

    const requestedCount = Number(task.payload.count ?? 0);
    const target = (task.payload.target as 'RESERVE' | 'CARD_CONTAINER' | undefined) ?? 'RESERVE';
    const targetCardInstanceId = task.payload.targetCardInstanceId as string | undefined;
    const source = (task.payload.source as string | undefined) ?? 'CHOOSE_GAIN_ENERGY';

    const poolTotal = getTotalAvailableEnergiesInPool(ctx.state);
    const requiredCount = Math.min(requestedCount, poolTotal);

    if (elements.length !== requiredCount) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Must choose exactly ${requiredCount} energies, got ${elements.length}`,
      };
    }

    // 校验公共能量池库存充足
    if (ctx.state.config.finiteEnergyPool) {
      const requestedByEl: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
      for (const el of elements) requestedByEl[el] += 1;
      for (const el of ELEMENTS_ORDER) {
        if (requestedByEl[el] > getAvailableEnergyInPool(ctx.state, el)) {
          return {
            ok: false,
            errorCode: 'ENERGY_POOL_EXHAUSTED',
            message: `Not enough ${el} remaining in energy pool`,
          };
        }
      }
    }

    if (elements.length > 0) {
      gainEnergies(ctx, task.targetPlayerId, elements, target, source, {
        targetCardInstanceId,
        checkOverflow: target === 'RESERVE',
      });
    }

    return { ok: true };
  });

  // 3. 亮出卡牌中选牌决策（骰面抽牌保留或弃置 / 强化抽牌 2 选 1 / 火之护符 4 选 1 等）
  registry.register('CORE_CHOOSE_CARDS_FROM_REVEAL', (ctx, task, choice) => {
    const rawSelected = choice.selectedInstanceIds;
    if (!Array.isArray(rawSelected) || !rawSelected.every((x) => typeof x === 'string')) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'CHOOSE_CARDS_FROM_REVEAL requires choice.selectedInstanceIds: string[]',
      };
    }

    const revealedCards = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const minSelect = Number(task.payload.minSelect ?? 0);
    const maxSelect = Number(task.payload.maxSelect ?? 1);
    const reason = (task.payload.reason as string | undefined) ?? 'REVEAL_CHOICE';
    const discardRestFaceDown = task.payload.discardRestFaceDown !== false;

    const selectedSet = new Set(rawSelected);
    if (selectedSet.size !== rawSelected.length) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Duplicate card instance IDs in selectedInstanceIds',
      };
    }

    const effectiveMin = Math.min(minSelect, revealedCards.length);
    const effectiveMax = Math.min(maxSelect, revealedCards.length);
    if (rawSelected.length < effectiveMin || rawSelected.length > effectiveMax) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Must select between ${effectiveMin} and ${effectiveMax} cards, got ${rawSelected.length}`,
      };
    }

    const revealedById = new Map(revealedCards.map((c) => [c.instanceId, c]));
    for (const id of rawSelected) {
      if (!revealedById.has(id)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${id} is not among the revealed cards`,
        };
      }
    }

    const player = getPlayerById(ctx.state, task.targetPlayerId);
    for (const card of revealedCards) {
      if (selectedSet.has(card.instanceId)) {
        card.ownerId = player.id;
        player.hand.push(card);
        ctx.events.push({
          type: 'CARD_DRAWN',
          playerId: player.id,
          cardInstanceId: card.instanceId,
          cardId: card.cardId,
          kept: true,
          source: reason,
        });
      } else {
        moveCardToDiscard(ctx, card, player.id, !discardRestFaceDown, reason);
      }
    }

    return { ok: true };
  });

  // 4. 同一玩家多张常时牌同时触发时自选结算顺序
  registry.register('CORE_RESOLVE_SIMULTANEOUS_TRIGGERS', (ctx, task, choice) => {
    const chosenId = choice.cardInstanceId;
    if (typeof chosenId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'RESOLVE_SIMULTANEOUS_TRIGGERS requires choice.cardInstanceId: string',
      };
    }

    const remainingIds = (task.payload.remainingCardInstanceIds as string[] | undefined) ?? [];
    if (!remainingIds.includes(chosenId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${chosenId} is not in remaining simultaneous triggers`,
      };
    }

    const eventType = task.payload.eventType as TriggerEventType;
    const eventPayload = (task.payload.eventPayload as Record<string, unknown> | undefined) ?? {};
    const rest = remainingIds.filter((id) => id !== chosenId);

    // 先把剩余未结算的同批牌放回队列头部，再执行玩家选中的这一张（若它压入新中断，剩余牌将在新中断后续跑）
    if (rest.length > 0) {
      ctx.state.pendingTriggers.unshift({
        eventType,
        playerId: task.targetPlayerId,
        cardInstanceIds: rest,
        eventPayload,
      });
    }

    executeSingleCardEventListener(ctx, task.targetPlayerId, chosenId, eventType, eventPayload);
    return { ok: true };
  });

  // 5. 回合开始前询问是否激活场上未横置的 #15 恶意之骰重掷季节骰
  registry.register('CORE_CONFIRM_DIE_OF_MALICE', (ctx, task, choice) => {
    const activateCardInstanceId = choice.activateCardInstanceId;
    const player = getPlayerById(ctx.state, task.targetPlayerId);

    if (activateCardInstanceId === null || activateCardInstanceId === undefined) {
      player.turnFlags.dieOfMaliceChecked = true;
      resolveMandatoryDieResources(ctx, player.id);
      return { ok: true };
    }

    if (typeof activateCardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE expects activateCardInstanceId: string | null',
      };
    }

    const maliceCard = player.inPlay.find(
      (c) => c.instanceId === activateCardInstanceId && c.cardId === 15 && !c.isTapped,
    );
    if (!maliceCard) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Untapped Die of Malice ${activateCardInstanceId} not found in play`,
      };
    }

    const die = ctx.state.board.currentRoundDice.find((d) => d.id === player.selectedDieId);
    if (!die) {
      return {
        ok: false,
        errorCode: 'DIE_NOT_AVAILABLE',
        message: 'Player has no selected die to reroll',
      };
    }

    // 横置恶意之骰、重掷季节骰、+2 水晶并广播 CARD_ACTIVATED
    maliceCard.isTapped = true;
    ctx.markUndoUnsafe();
    const fromFaceIndex = die.currentFaceIndex;
    const toFaceIndex = nextRandomInt(ctx.state, 6);
    die.currentFaceIndex = toFaceIndex;

    ctx.events.push({
      type: 'CARD_ACTIVATED',
      playerId: player.id,
      cardInstanceId: maliceCard.instanceId,
      cardId: maliceCard.cardId,
    });
    ctx.events.push({
      type: 'DIE_REROLLED',
      playerId: player.id,
      dieId: die.id,
      fromFaceIndex,
      toFaceIndex,
      sourceCardInstanceId: maliceCard.instanceId,
    });
    changeCrystals(ctx, player.id, 2, `CARD_15_${maliceCard.instanceId}`);

    ctx.enqueueEvent(
      'CARD_ACTIVATED',
      {
        playerId: player.id,
        cardInstanceId: maliceCard.instanceId,
        cardId: maliceCard.cardId,
      },
      ctx.state.activePlayerIndex,
    );

    // 若场上仍有第二张未横置的恶意之骰，继续在结算新骰面资源前询问是否二次重掷
    const moreUntappedMalice = player.inPlay.filter((c) => c.cardId === 15 && !c.isTapped);
    if (moreUntappedMalice.length > 0) {
      ctx.pushInterrupt({
        type: 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE',
        targetPlayerId: player.id,
        payload: {
          availableCardInstanceIds: moreUntappedMalice.map((c) => c.instanceId),
        },
        onResolveEffectId: 'CORE_CONFIRM_DIE_OF_MALICE',
      });
    } else {
      player.turnFlags.dieOfMaliceChecked = true;
      resolveMandatoryDieResources(ctx, player.id);
    }

    return { ok: true };
  });
}

// 模块加载时自动注册全部内置中断处理器
registerBuiltinInterruptHandlers(defaultInterruptRegistry);

/**
 * 执行栈顶中断任务的校验、弹栈与恢复路由。
 */
export function resolveTopInterruptTask(
  ctx: ActionContext,
  playerId: string,
  interruptId: string,
  choice: Record<string, unknown>,
  registry: InterruptHandlerRegistry = defaultInterruptRegistry,
): { ok: true } | { ok: false; errorCode: EngineErrorCode; message: string } {
  const stack = ctx.state.interruptStack;
  if (stack.length === 0) {
    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT',
      message: 'No pending interrupt on stack',
    };
  }

  const top: InterruptTask = stack[stack.length - 1]!;
  if (top.targetPlayerId !== playerId) {
    return {
      ok: false,
      errorCode: 'NOT_YOUR_TURN',
      message: `Interrupt ${top.id} must be resolved by player ${top.targetPlayerId}`,
    };
  }
  if (top.id !== interruptId) {
    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT',
      message: `Expected top interruptId ${top.id}, got ${interruptId}`,
    };
  }

  const handler = registry.get(top.onResolveEffectId);
  if (!handler) {
    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT',
      message: `No interrupt handler registered for effectId: ${top.onResolveEffectId}`,
    };
  }

  // 先弹栈，再执行处理器（这样处理器中压入的新中断会自动位于栈顶，且若校验失败由外层 Immer 回滚）
  stack.pop();
  const result = handler(ctx, top, choice);
  if (!result.ok) {
    return result;
  }

  ctx.events.push({
    type: 'INTERRUPT_RESOLVED',
    interruptId: top.id,
    interruptType: top.type,
    targetPlayerId: top.targetPlayerId,
  });

  return { ok: true };
}

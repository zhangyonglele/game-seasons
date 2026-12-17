import {
  DIE_OF_DESTINY_FACES,
  ELEMENTS_ORDER,
  getCardDefinition,
  type ElementType,
} from '@seasons/game-data';
import { ElementTypeSchema } from '@seasons/protocol';
import type { ActionContext, EngineErrorCode, InterruptHandlerRegistry } from './context';
import { defaultInterruptRegistry } from './context';
import { executeSingleCardEventListener } from './eventBus';
import { nextRandomInt } from './prng';
import {
  addCardToHand,
  changeCrystals,
  changeSummoningGauge,
  gainEnergies,
  getAvailableEnergyInPool,
  getReserveCapacity,
  getTotalAvailableEnergiesInPool,
  moveCardToDiscard,
  spendEnergySlotsToPool,
} from './resources';
import { requestCardRemovalWithShieldCheck } from './shieldOfZira';
import {
  getEffectiveCardId,
  getPlayerById,
  isCardSilenced,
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
    player.turnFlags.hasNonIoTransmuteSource = true;
  }

  // #59 伊奥的晶化器：若所选季节骰本身产出水晶（且未被坚定之骰/命运骰跳过），本回合开放晶化权限
  if (
    face.crystals > 0 &&
    player.inPlay.some((c) => getEffectiveCardId(c) === 59 && !isCardSilenced(ctx.state, c))
  ) {
    player.turnFlags.canTransmuteViaIoTransmuter = true;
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
 * 扩展 2 命运骰子（Die of Destiny）投掷与结算：
 * - 掷出 6 面之一，累加 destinyPoints，记录 board.lastDestinyDieRoll 并派发 DESTINY_DIE_ROLLED；
 * - 若全局结界为 POD_06 命运之力，立即额外 +3 水晶；
 * - 执行骰面效果（任意能量 / 召唤等级 +1 / 水晶）。
 */
export function rollAndApplyDestinyDie(
  ctx: ActionContext,
  playerId: string,
  source: string,
): void {
  const player = getPlayerById(ctx.state, playerId);
  ctx.markUndoUnsafe();

  const faceIndex = nextRandomInt(ctx.state, 6) as 0 | 1 | 2 | 3 | 4 | 5;
  const face = DIE_OF_DESTINY_FACES[faceIndex]!;

  player.destinyPoints += face.destinyPoints;
  ctx.state.board.lastDestinyDieRoll = { playerId, faceIndex };

  ctx.events.push({
    type: 'DESTINY_DIE_ROLLED',
    playerId,
    faceIndex,
    destinyPointsGained: face.destinyPoints,
    newDestinyPoints: player.destinyPoints,
    source,
  });

  if (ctx.state.board.activeEnchantmentId === 'POD_06_FORCE_OF_DESTINY') {
    changeCrystals(ctx, playerId, 3, 'POD_06_FORCE_OF_DESTINY');
  }

  if (face.crystals && face.crystals > 0) {
    changeCrystals(ctx, playerId, face.crystals, `DESTINY_DIE_${source}`);
  }
  if (face.summonGauge && face.summonGauge > 0) {
    changeSummoningGauge(ctx, playerId, face.summonGauge, `DESTINY_DIE_${source}`);
  }
  if (face.anyEnergies && face.anyEnergies > 0) {
    ctx.pushInterrupt({
      type: 'CHOOSE_GAIN_ENERGY',
      targetPlayerId: playerId,
      payload: {
        count: face.anyEnergies,
        target: 'RESERVE',
        source: `DESTINY_DIE_${source}`,
      },
      onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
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
    const restDestination = task.payload.restDestination as 'DISCARD_TOP' | 'DISCARD_BOTTOM' | undefined;
    const unselectedToBottom: CardInstance[] = [];

    for (const card of revealedCards) {
      if (selectedSet.has(card.instanceId)) {
        addCardToHand(ctx, player.id, card, reason, {
          emitDrawEvent: true,
          kept: true,
        });
      } else if (restDestination === 'DISCARD_BOTTOM') {
        unselectedToBottom.push(card);
      } else {
        moveCardToDiscard(ctx, card, player.id, !discardRestFaceDown, reason);
      }
    }

    if (unselectedToBottom.length > 0) {
      // 保留原有相对顺序放回弃牌堆底部（#61 复活药剂）
      for (const card of unselectedToBottom) {
        card.ownerId = null;
        card.isTapped = false;
      }
      ctx.state.discardPile.unshift(...unselectedToBottom);
    }

    // 若携带 postResolveSacrificeCardId（如 #61 复活药剂：先结算药水，再经齐拉之盾检查献祭自身）
    const postSacrificeId = task.payload.postResolveSacrificeCardId as string | undefined;
    if (postSacrificeId) {
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: player.id,
        kind: 'SACRIFICE',
        cardInstanceId: postSacrificeId,
        reason: `ACTIVATE_${reason}`,
      });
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
      (c) =>
        c.instanceId === activateCardInstanceId &&
        getEffectiveCardId(c) === 15 &&
        !c.isTapped &&
        !isCardSilenced(ctx.state, c),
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
    const moreUntappedMalice = player.inPlay.filter(
      (c) => getEffectiveCardId(c) === 15 && !c.isTapped && !isCardSilenced(ctx.state, c),
    );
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

  // 6. 回合前置窗口：#64 坚定之骰（及与 #15 恶意之骰共存时的联合决策）
  registry.register('CORE_CHOOSE_STEADFAST_DIE_OPTION', (ctx, task, choice) => {
    const mode = choice.mode;
    const player = getPlayerById(ctx.state, task.targetPlayerId);

    if (mode === 'KEEP_DIE') {
      player.turnFlags.dieOfMaliceChecked = true;
      resolveMandatoryDieResources(ctx, player.id);
      return { ok: true };
    }

    if (mode === 'REROLL_MALICE') {
      const maliceId = choice.maliceCardInstanceId;
      if (typeof maliceId !== 'string') {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'REROLL_MALICE requires choice.maliceCardInstanceId: string',
        };
      }
      const maliceCard = player.inPlay.find(
        (c) =>
          c.instanceId === maliceId &&
          getEffectiveCardId(c) === 15 &&
          !c.isTapped &&
          !isCardSilenced(ctx.state, c),
      );
      if (!maliceCard) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Untapped Die of Malice ${maliceId} not found in play`,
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

      // 重掷完成后继续展示坚定之骰联合窗（允许看新骰面后再决定是否放弃骰子或二次重掷）
      const remainingMaliceIds = player.inPlay
        .filter((c) => getEffectiveCardId(c) === 15 && !c.isTapped && !isCardSilenced(ctx.state, c))
        .map((c) => c.instanceId);
      ctx.pushInterrupt({
        type: 'CHOOSE_STEADFAST_DIE_OPTION',
        targetPlayerId: player.id,
        payload: {
          availableMaliceIds: remainingMaliceIds,
          hasSteadfastDie: true,
        },
        onResolveEffectId: 'CORE_CHOOSE_STEADFAST_DIE_OPTION',
      });
      return { ok: true };
    }

    if (
      mode === 'STEADFAST_GAUGE' ||
      mode === 'STEADFAST_ENERGY' ||
      mode === 'STEADFAST_TRANSMUTE'
    ) {
      // 完全忽略所选季节骰的所有符号与行动
      player.turnFlags.dieOfMaliceChecked = true;
      player.turnFlags.mandatoryDieResolved = true;
      player.turnFlags.steadfastDieUsed = true;

      if (mode === 'STEADFAST_GAUGE') {
        changeSummoningGauge(ctx, player.id, 1, 'CARD_64_STEADFAST_DIE');
      } else if (mode === 'STEADFAST_ENERGY') {
        ctx.pushInterrupt({
          type: 'CHOOSE_GAIN_ENERGY',
          targetPlayerId: player.id,
          payload: {
            count: 1,
            target: 'RESERVE',
            source: 'CARD_64_STEADFAST_DIE',
          },
          onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
        });
      } else {
        player.turnFlags.canTransmuteThisTurn = true;
        player.turnFlags.hasNonIoTransmuteSource = true;
      }
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: `Invalid Steadfast Die mode: ${String(mode)}`,
    };
  });

  // 7. 通用弃 1 张手牌（或可选献祭 1 张场上牌）处理器（服务 EK_06 / SAT_02 / #69 / #60 等）
  registry.register('CORE_CHOOSE_DISCARD_HAND_CARD', (ctx, task, choice) => {
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const allowSacrificeInPlay = Boolean(task.payload.allowSacrificeInPlay);
    const reason = (task.payload.reason as string | undefined) ?? 'DISCARD_HAND_CARD';
    const continuationId = task.payload.continuationId as string | undefined;
    const continuationPayload =
      (task.payload.continuationPayload as Record<string, unknown> | undefined) ?? {};

    const kind =
      choice.kind === 'IN_PLAY' || choice.kind === 'HAND'
        ? choice.kind
        : 'HAND';
    const cardInstanceId = choice.cardInstanceId;
    if (typeof cardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'CHOOSE_DISCARD_HAND_CARD requires choice.cardInstanceId: string',
      };
    }

    if (kind === 'IN_PLAY') {
      if (!allowSacrificeInPlay) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Sacrificing an in-play card is not allowed for this interrupt',
        };
      }
      if (!player.inPlay.some((c) => c.instanceId === cardInstanceId)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${cardInstanceId} is not in player's play area`,
        };
      }
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: player.id,
        kind: 'SACRIFICE',
        cardInstanceId,
        reason,
        continuationId,
        continuationPayload,
      });
      return { ok: true };
    }

    const filterCategory = task.payload.filterCategory as 'ITEM' | 'FAMILIAR' | undefined;
    const handCard = player.hand.find((c) => c.instanceId === cardInstanceId);
    if (!handCard) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${cardInstanceId} is not in player's hand`,
      };
    }
    if (filterCategory && getCardDefinition(handCard.cardId).category !== filterCategory) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${cardInstanceId} must be of category ${filterCategory}`,
      };
    }

    requestCardRemovalWithShieldCheck(ctx, {
      playerId: player.id,
      kind: 'DISCARD_HAND',
      cardInstanceId,
      reason,
      faceUp: Boolean(task.payload.faceUp),
      continuationId,
      continuationPayload,
    });
    return { ok: true };
  });

  // 8. 扩展 2 统一回合前置骰子窗口（命运骰 / SAT_17 重掷 / #15 恶意之骰 / #64 坚定之骰）
  registry.register('CORE_CHOOSE_ROLL_DESTINY_DIE', (ctx, task, choice) => {
    const mode = choice.mode;
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const canRollDestinyDie = Boolean(task.payload.canRollDestinyDie);
    const hasSteadfastDie = Boolean(task.payload.hasSteadfastDie);
    const canUseSat17Reroll = Boolean(task.payload.canUseSat17Reroll);

    if (mode === 'KEEP_DIE') {
      player.turnFlags.dieOfMaliceChecked = true;
      resolveMandatoryDieResources(ctx, player.id);
      return { ok: true };
    }

    if (mode === 'ROLL_DESTINY_DIE') {
      if (!canRollDestinyDie) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Die of Destiny is not enabled for this match',
        };
      }
      player.turnFlags.dieOfMaliceChecked = true;
      player.turnFlags.mandatoryDieResolved = true;
      player.turnFlags.destinyDieUsed = true;
      rollAndApplyDestinyDie(ctx, player.id, 'REPLACE_SEASON_DIE');
      return { ok: true };
    }

    if (mode === 'REROLL_SAT_17') {
      if (
        !canUseSat17Reroll ||
        player.specialAbilityTokenId !== 'SAT_17' ||
        player.specialAbilityTokenUsed
      ) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'SAT_17 reroll token is not available',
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

      player.specialAbilityTokenUsed = true;
      ctx.events.push({
        type: 'SPECIAL_ABILITY_TOKEN_USED',
        playerId: player.id,
        tokenId: 'SAT_17',
      });
      ctx.markUndoUnsafe();
      const fromFaceIndex = die.currentFaceIndex;
      const toFaceIndex = nextRandomInt(ctx.state, 6);
      die.currentFaceIndex = toFaceIndex;
      ctx.events.push({
        type: 'DIE_REROLLED',
        playerId: player.id,
        dieId: die.id,
        fromFaceIndex,
        toFaceIndex,
      });

      // 官方规则：使用 SAT_17 重掷后必须执行新骰面结果
      player.turnFlags.dieOfMaliceChecked = true;
      resolveMandatoryDieResources(ctx, player.id);
      return { ok: true };
    }

    if (mode === 'REROLL_MALICE') {
      const maliceId = choice.maliceCardInstanceId;
      if (typeof maliceId !== 'string') {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'REROLL_MALICE requires choice.maliceCardInstanceId: string',
        };
      }
      const maliceCard = player.inPlay.find(
        (c) =>
          c.instanceId === maliceId &&
          getEffectiveCardId(c) === 15 &&
          !c.isTapped &&
          !isCardSilenced(ctx.state, c),
      );
      if (!maliceCard) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Untapped Die of Malice ${maliceId} not found in play`,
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

      const remainingMaliceIds = player.inPlay
        .filter((c) => getEffectiveCardId(c) === 15 && !c.isTapped && !isCardSilenced(ctx.state, c))
        .map((c) => c.instanceId);
      ctx.pushInterrupt({
        type: 'CHOOSE_ROLL_DESTINY_DIE',
        targetPlayerId: player.id,
        payload: {
          availableMaliceIds: remainingMaliceIds,
          hasSteadfastDie,
          canRollDestinyDie,
          canUseSat17Reroll:
            player.specialAbilityTokenId === 'SAT_17' && !player.specialAbilityTokenUsed,
          forceOfDestinyBonus: ctx.state.board.activeEnchantmentId === 'POD_06_FORCE_OF_DESTINY',
        },
        onResolveEffectId: 'CORE_CHOOSE_ROLL_DESTINY_DIE',
      });
      return { ok: true };
    }

    if (
      hasSteadfastDie &&
      (mode === 'STEADFAST_GAUGE' ||
        mode === 'STEADFAST_ENERGY' ||
        mode === 'STEADFAST_TRANSMUTE')
    ) {
      player.turnFlags.dieOfMaliceChecked = true;
      player.turnFlags.mandatoryDieResolved = true;
      player.turnFlags.steadfastDieUsed = true;

      if (mode === 'STEADFAST_GAUGE') {
        changeSummoningGauge(ctx, player.id, 1, 'CARD_64_STEADFAST_DIE');
      } else if (mode === 'STEADFAST_ENERGY') {
        ctx.pushInterrupt({
          type: 'CHOOSE_GAIN_ENERGY',
          targetPlayerId: player.id,
          payload: {
            count: 1,
            target: 'RESERVE',
            source: 'CARD_64_STEADFAST_DIE',
          },
          onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
        });
      } else {
        player.turnFlags.canTransmuteThisTurn = true;
        player.turnFlags.hasNonIoTransmuteSource = true;
      }
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: `Invalid pre-die resolution mode: ${String(mode)}`,
    };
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

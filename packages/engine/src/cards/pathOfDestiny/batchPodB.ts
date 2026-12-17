import {
  ELEMENTS_ORDER,
  REPLICA_CARD_ID,
  getCardDefinition,
  type ElementType,
} from '@seasons/game-data';
import { ElementTypeSchema, EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import { summonCardByFreeEffect } from '../../core/cardActions';
import type {
  ActionContext,
  CardScriptRegistry,
  InterruptHandlerRegistry,
} from '../../core/context';
import {
  prependContinuations,
  registerEngineContinuation,
} from '../../core/continuations';
import {
  addCardToHand,
  canSpendEnergySlots,
  changeCrystals,
  changeSummoningGauge,
  checkIosMasteryTrigger,
  drawCardFromDeck,
  getCardTransmuteYieldBonus,
  moveCardToDiscard,
  spendEnergySlotsToPool,
} from '../../core/resources';
import {
  registerShieldContinuation,
  requestCardRemovalWithShieldCheck,
} from '../../core/shieldOfZira';
import {
  allocateDeterministicId,
  getEffectiveCardId,
  getEnergyStockpileLimit,
  getPlayerById,
  hasActiveStaffOfWinterInWinter,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type GameState,
  type PlayerState,
} from '../../core/state';
import { enterPlayWithUrmianTrapCheck } from '../../core/urmianTrap';

export type AncientsPotionMode =
  | 'TRANSMUTE_RESERVE'
  | 'DRAW_2_KEEP_1'
  | 'GAIN_GAUGE_2'
  | 'GAIN_4_ENERGY';

const VALID_ANCIENTS_POTION_MODES: readonly AncientsPotionMode[] = [
  'TRANSMUTE_RESERVE',
  'DRAW_2_KEEP_1',
  'GAIN_GAUGE_2',
  'GAIN_4_ENERGY',
];

function executeAncientsPotionStep(
  ctx: ActionContext,
  playerId: string,
  cardInstanceId: string,
  mode: AncientsPotionMode,
): void {
  const owner = getPlayerById(ctx.state, playerId);
  switch (mode) {
    case 'TRANSMUTE_RESERVE': {
      if (owner.reserve.length === 0) return;
      const slots: EnergySourceSlot[] = owner.reserve.map((element) => ({
        source: 'RESERVE',
        element,
      }));
      const purseBonus = getCardTransmuteYieldBonus(ctx, owner, 'POTION_OF_LIFE');
      const actionBonus = owner.turnFlags.transmuteBonusFromAction;
      const enchantmentBonus =
        ctx.state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0;
      const totalCrystals =
        slots.length * (4 + purseBonus + actionBonus + enchantmentBonus);

      spendEnergySlotsToPool(ctx, owner.id, slots, `CARD_74_TRANSMUTE_${cardInstanceId}`);
      ctx.events.push({
        type: 'ENERGY_TRANSMUTED',
        playerId: owner.id,
        energies: slots.map((s) => s.element),
        crystalsGained: totalCrystals,
        source: 'POTION_OF_LIFE',
      });
      const actualCrystals = changeCrystals(
        ctx,
        owner.id,
        totalCrystals,
        `CARD_74_TRANSMUTE_${cardInstanceId}`,
      );
      checkIosMasteryTrigger(ctx, owner.id, actualCrystals);
      return;
    }

    case 'DRAW_2_KEEP_1': {
      const revealed: CardInstance[] = [];
      for (let i = 0; i < 2; i++) {
        const c = drawCardFromDeck(ctx);
        if (c) revealed.push(c);
      }
      if (revealed.length === 0) return;
      ctx.pushInterrupt({
        type: 'CHOOSE_CARDS_FROM_REVEAL',
        targetPlayerId: owner.id,
        sourceCardInstanceId: cardInstanceId,
        payload: {
          reason: 'CARD_74_POTION_OF_ANCIENTS',
          revealedCards: revealed,
          minSelect: 1,
          maxSelect: 1,
          actionOnSelect: 'ADD_TO_HAND',
          discardRestFaceDown: true,
        },
        onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
      });
      return;
    }

    case 'GAIN_GAUGE_2': {
      changeSummoningGauge(ctx, owner.id, 2, `CARD_74_GAUGE_${cardInstanceId}`);
      return;
    }

    case 'GAIN_4_ENERGY': {
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: owner.id,
        sourceCardInstanceId: cardInstanceId,
        payload: {
          count: 4,
          target: 'RESERVE',
          source: `CARD_74_ENERGY_${cardInstanceId}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
      return;
    }
  }
}

function getSpendableSlotsForElement(
  player: PlayerState,
  el: ElementType,
  state?: GameState,
): EnergySourceSlot[] {
  const winterEarthWildcard =
    el === 'earth' && Boolean(state && hasActiveStaffOfWinterInWinter(state, player));
  const slots: EnergySourceSlot[] = [];
  for (const e of player.reserve) {
    if (e === el || winterEarthWildcard) slots.push({ source: 'RESERVE', element: e });
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card, state)) {
      for (const e of card.storedEnergies) {
        if (e === el) slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element: el });
      }
    }
  }
  return slots;
}

function getDistinctWaterSources(player: PlayerState, state: GameState): EnergySourceSlot[] {
  const slots: EnergySourceSlot[] = [];
  if (player.reserve.includes('water')) {
    slots.push({ source: 'RESERVE', element: 'water' });
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card, state) && card.storedEnergies.includes('water')) {
      slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element: 'water' });
    }
  }
  return slots;
}

function executeReplicatorWithSlot(
  ctx: ActionContext,
  ownerId: string,
  replicatorInstanceId: string,
  waterSlot: EnergySourceSlot,
): boolean {
  const owner = getPlayerById(ctx.state, ownerId);
  if (
    waterSlot.element !== 'water' ||
    !canSpendEnergySlots(owner, [waterSlot], ctx.state).ok ||
    owner.inPlay.length >= owner.summoningGauge ||
    ctx.state.board.replicaStockpileRemaining <= 0
  ) {
    return false;
  }

  spendEnergySlotsToPool(ctx, owner.id, [waterSlot], `CARD_80_${replicatorInstanceId}`);
  ctx.state.board.replicaStockpileRemaining -= 1;

  const replica: CardInstance = {
    instanceId: allocateDeterministicId(ctx.state, 'replica'),
    cardId: REPLICA_CARD_ID,
    ownerId: owner.id,
    isTapped: false,
    storedEnergies: [],
  };

  enterPlayWithUrmianTrapCheck(ctx, owner.id, replica, {
    source: 'REPLICA',
    reason: `CARD_80_${replicatorInstanceId}`,
  });
  return true;
}

/**
 * Batch POD-B（6 张 + #999 复制体）：药剂多步续体、独立容器、冬神权杖、弃牌堆操控、复制体与竖琴
 * #74 远古药剂、#77 永恒圣杯、#78 冬神权杖、#79 古墓护符、#80 艾奥里斯复制器、#81 埃斯托里亚竖琴、#999 复制体
 */
export function registerBatchPodBCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #74 远古药剂：4 选 2 并指定先后顺序，全部结算完后再经齐拉之盾检查献祭自身
  registerEngineContinuation('CARD_74_SECOND_STEP', (ctx, payload) => {
    executeAncientsPotionStep(
      ctx,
      payload.playerId as string,
      payload.cardInstanceId as string,
      payload.mode as AncientsPotionMode,
    );
  });

  registerEngineContinuation('CARD_74_SACRIFICE_SELF', (ctx, payload) => {
    requestCardRemovalWithShieldCheck(ctx, {
      playerId: payload.playerId as string,
      kind: 'SACRIFICE',
      cardInstanceId: payload.cardInstanceId as string,
      reason: 'ACTIVATE_CARD_74',
    });
  });

  registry.register(74, {
    onActivate: (ctx, self) => {
      ctx.pushInterrupt({
        type: 'CHOOSE_ANCIENTS_POTION_TWO_MODES',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 74,
          availableModes: [...VALID_ANCIENTS_POTION_MODES],
        },
        onResolveEffectId: 'CARD_74_POTION_OF_ANCIENTS',
      });
    },
  });

  interrupts.register('CARD_74_POTION_OF_ANCIENTS', (ctx, task, choice) => {
    const firstMode = choice.firstMode as AncientsPotionMode;
    const secondMode = choice.secondMode as AncientsPotionMode;
    if (
      !VALID_ANCIENTS_POTION_MODES.includes(firstMode) ||
      !VALID_ANCIENTS_POTION_MODES.includes(secondMode) ||
      firstMode === secondMode
    ) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Potion of the Ancients requires two distinct valid modes (firstMode, secondMode)',
      };
    }

    const playerId = task.targetPlayerId;
    const cardInstanceId = task.sourceCardInstanceId ?? 'card_74';

    // 排入续体队列：第 1 项及所有派生中断（如能量溢出弃置）完全结算后 -> 执行第 2 项 -> 最后经齐拉之盾献祭自身
    prependContinuations(ctx, [
      { id: 'CARD_74_SECOND_STEP', payload: { playerId, cardInstanceId, mode: secondMode } },
      { id: 'CARD_74_SACRIFICE_SELF', payload: { playerId, cardInstanceId } },
    ]);

    executeAncientsPotionStep(ctx, playerId, cardInstanceId, firstMode);
    return { ok: true };
  });

  // #77 永恒圣杯：轮末可选将 1 枚储备能量存至本牌冻结容器；激活弃本牌 4 枚能量，看牌库顶 4 张免费召唤 1 张（排除 #56），余弃
  registry.register(77, {
    shouldTriggerEvent: {
      ROUND_END: (ctx, self) => getPlayerById(ctx.state, self.ownerId!).reserve.length > 0,
    },
    onEvent: {
      ROUND_END: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.reserve.length === 0) return;
        ctx.pushInterrupt({
          type: 'CHOOSE_CARD_MODE_OR_OPTION',
          targetPlayerId: owner.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 77,
            availableReserve: [...owner.reserve],
          },
          onResolveEffectId: 'CARD_77_CHALICE_STORE',
        });
      },
    },
    canActivate: (ctx, _player, self) =>
      self.storedEnergies.length >= 4 &&
      ctx.state.drawPile.length + ctx.state.discardPile.length >= 1,
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const removed = self.storedEnergies.splice(0, 4);
      if (ctx.state.config.finiteEnergyPool) {
        const limit = getEnergyStockpileLimit(ctx.state.config);
        for (const el of removed) {
          ctx.state.energyStockpile[el] = Math.min(limit, ctx.state.energyStockpile[el] + 1);
        }
      }
      ctx.events.push({
        type: 'ENERGY_LOST',
        playerId: owner.id,
        energies: removed,
        from: 'CARD_CONTAINER',
        sourceCardInstanceId: self.instanceId,
        reason: `CARD_77_ACTIVATE_${self.instanceId}`,
      });

      const revealed: CardInstance[] = [];
      for (let i = 0; i < 4; i++) {
        const c = drawCardFromDeck(ctx);
        if (c) revealed.push(c);
      }
      if (revealed.length === 0) return;

      const summonable = revealed.filter(
        (c) => !getCardDefinition(c.cardId).flags?.cannotEnterPlayViaOtherCards,
      );
      if (owner.inPlay.length >= owner.summoningGauge || summonable.length === 0) {
        for (const card of revealed) {
          moveCardToDiscard(ctx, card, owner.id, false, 'CARD_77_GAUGE_FULL');
        }
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARDS_FROM_REVEAL',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          reason: 'CARD_77_CHALICE_OF_ETERNITY',
          revealedCards: revealed,
          minSelect: 1,
          maxSelect: 1,
          actionOnSelect: 'FREE_SUMMON',
          discardRestFaceDown: true,
        },
        onResolveEffectId: 'CARD_77_CHALICE_FREE_SUMMON',
      });
    },
  });

  interrupts.register('CARD_77_CHALICE_STORE', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const chalice = owner.inPlay.find(
      (c) => c.instanceId === task.sourceCardInstanceId && getEffectiveCardId(c) === 77,
    );
    if (!chalice) return { ok: true };

    if (choice.element === null || choice.element === undefined) {
      return { ok: true };
    }
    const parsed = ElementTypeSchema.safeParse(choice.element);
    if (!parsed.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Chalice of Eternity store requires choice.element: ElementType | null',
      };
    }
    const idx = owner.reserve.indexOf(parsed.data);
    if (idx === -1) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: `Reserve does not contain ${parsed.data} energy`,
      };
    }
    owner.reserve.splice(idx, 1);
    chalice.storedEnergies.push(parsed.data);
    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId: owner.id,
      energies: [parsed.data],
      from: 'RESERVE',
      reason: `CARD_77_STORE_${chalice.instanceId}`,
    });
    ctx.events.push({
      type: 'ENERGY_GAINED',
      playerId: owner.id,
      energies: [parsed.data],
      target: 'CARD_CONTAINER',
      targetCardInstanceId: chalice.instanceId,
      source: `CARD_77_STORE_${chalice.instanceId}`,
    });
    return { ok: true };
  });

  interrupts.register('CARD_77_CHALICE_FREE_SUMMON', (ctx, task, choice) => {
    const rawSelected = choice.selectedInstanceIds;
    if (!Array.isArray(rawSelected) || rawSelected.length !== 1 || typeof rawSelected[0] !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Chalice of Eternity requires selecting exactly 1 card to summon',
      };
    }
    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const chosenId = rawSelected[0];
    const chosenCard = revealed.find((c) => c.instanceId === chosenId);
    if (!chosenCard) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${chosenId} is not among Chalice of Eternity revealed cards`,
      };
    }
    if (getCardDefinition(chosenCard.cardId).flags?.cannotEnterPlayViaOtherCards) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card #${chosenCard.cardId} cannot enter play via another card's effect`,
      };
    }

    for (const card of revealed) {
      if (card.instanceId !== chosenId) {
        moveCardToDiscard(ctx, card, task.targetPlayerId, false, 'CARD_77_CHALICE_OF_ETERNITY');
      }
    }
    summonCardByFreeEffect(ctx, task.targetPlayerId, chosenCard, 'CARD_77_CHALICE_OF_ETERNITY');
    return { ok: true };
  });

  // #78 冬神权杖：冬季常时由 cost.ts / resources.ts 处理；激活弃置手牌 1 张魔器（ITEM）获得 3 任意能量
  registerShieldContinuation('CARD_78_AFTER_DISCARD_ITEM', (ctx, payload) => {
    ctx.pushInterrupt({
      type: 'CHOOSE_GAIN_ENERGY',
      targetPlayerId: payload.ownerId as string,
      sourceCardInstanceId: payload.cardInstanceId as string,
      payload: {
        count: 3,
        target: 'RESERVE',
        source: `CARD_78_${payload.cardInstanceId as string}`,
      },
      onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
    });
  });

  registry.register(78, {
    canActivate: (_ctx, player) =>
      player.hand.some((c) => getCardDefinition(c.cardId).category === 'ITEM'),
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      ctx.pushInterrupt({
        type: 'CHOOSE_DISCARD_HAND_CARD',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          reason: 'CARD_78_STAFF_OF_WINTER',
          allowSacrificeInPlay: false,
          filterCategory: 'ITEM',
          faceUp: true,
          continuationId: 'CARD_78_AFTER_DISCARD_ITEM',
          continuationPayload: {
            ownerId: owner.id,
            cardInstanceId: self.instanceId,
          },
        },
        onResolveEffectId: 'CORE_CHOOSE_DISCARD_HAND_CARD',
      });
    },
  });

  // #79 古墓护符：看弃牌堆顶最多 3 张，按优先级 1 入手、2 放牌库顶、3 放牌库底
  registry.register(79, {
    onSummon: (ctx, self) => {
      const ownerId = self.ownerId!;
      const count = Math.min(3, ctx.state.discardPile.length);
      if (count === 0) return;

      const topCards: CardInstance[] = [];
      for (let i = 0; i < count; i++) {
        const card = ctx.state.discardPile.pop();
        if (card) topCards.push(card);
      }

      ctx.markUndoUnsafe();
      if (topCards.length === 1) {
        addCardToHand(ctx, ownerId, topCards[0]!, `CARD_79_${self.instanceId}`, {
          emitDrawEvent: true,
          kept: true,
        });
        return;
      }

      ctx.pushInterrupt({
        type: 'ARRANGE_SEPULCHRAL_THREE',
        targetPlayerId: ownerId,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 79,
          revealedCards: topCards,
        },
        onResolveEffectId: 'CARD_79_SEPULCHRAL_AMULET',
      });
    },
  });

  interrupts.register('CARD_79_SEPULCHRAL_AMULET', (ctx, task, choice) => {
    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const byId = new Map(revealed.map((c) => [c.instanceId, c]));
    const toHandId = choice.toHandId;
    const toTopDeckId = choice.toTopDeckId;
    const toBottomDeckId = choice.toBottomDeckId;

    if (typeof toHandId !== 'string' || !byId.has(toHandId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Sepulchral Amulet requires valid choice.toHandId',
      };
    }
    if (typeof toTopDeckId !== 'string' || !byId.has(toTopDeckId) || toTopDeckId === toHandId) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Sepulchral Amulet requires valid distinct choice.toTopDeckId',
      };
    }

    if (revealed.length === 3) {
      if (
        typeof toBottomDeckId !== 'string' ||
        !byId.has(toBottomDeckId) ||
        toBottomDeckId === toHandId ||
        toBottomDeckId === toTopDeckId
      ) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Sepulchral Amulet with 3 cards requires distinct choice.toBottomDeckId',
        };
      }
      const bottomCard = byId.get(toBottomDeckId)!;
      bottomCard.ownerId = null;
      bottomCard.isTapped = false;
      ctx.state.drawPile.unshift(bottomCard);
    }

    const topCard = byId.get(toTopDeckId)!;
    topCard.ownerId = null;
    topCard.isTapped = false;
    ctx.state.drawPile.push(topCard);

    const handCard = byId.get(toHandId)!;
    addCardToHand(ctx, task.targetPlayerId, handCard, `CARD_79_${task.sourceCardInstanceId ?? 'SEPULCHRAL'}`, {
      emitDrawEvent: true,
      kept: true,
    });
    return { ok: true };
  });

  // #80 艾奥里斯复制器：弃 1 水，从全球 10 张限量池置入 1 张 7 分复制体（受召唤等级与 #85 陷阱拦截）
  registry.register(80, {
    canActivate: (ctx, player) => {
      if (ctx.state.board.replicaStockpileRemaining <= 0) return false;
      if (player.inPlay.length >= player.summoningGauge) return false;
      return getDistinctWaterSources(player, ctx.state).length >= 1;
    },
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const parsedSlot = EnergySourceSlotSchema.safeParse(payload?.energySource);
      if (
        parsedSlot.success &&
        parsedSlot.data.element === 'water' &&
        canSpendEnergySlots(owner, [parsedSlot.data], ctx.state).ok
      ) {
        executeReplicatorWithSlot(ctx, owner.id, self.instanceId, parsedSlot.data);
        return;
      }

      const sources = getDistinctWaterSources(owner, ctx.state);
      if (sources.length === 0) return;
      if (sources.length === 1) {
        executeReplicatorWithSlot(ctx, owner.id, self.instanceId, sources[0]!);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 80,
          availableSlots: sources,
        },
        onResolveEffectId: 'CARD_80_REPLICATOR_WATER',
      });
    },
  });

  interrupts.register('CARD_80_REPLICATOR_WATER', (ctx, task, choice) => {
    const parsed = EnergySourceSlotSchema.safeParse(choice.energySource);
    if (!parsed.success || parsed.data.element !== 'water') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: "Eolis's Replicator requires a valid water EnergySourceSlot",
      };
    }
    const ok = executeReplicatorWithSlot(
      ctx,
      task.targetPlayerId,
      task.sourceCardInstanceId ?? 'card_80',
      parsed.data,
    );
    if (!ok) {
      return {
        ok: false,
        errorCode: 'CARD_CONDITION_NOT_MET',
        message: 'Cannot activate Eolis Replicator with selected water slot',
      };
    }
    return { ok: true };
  });

  // #999 艾奥里斯复制体：纯 7 分无效果魔器
  registry.register(REPLICA_CARD_ID, {
    canSummon: () => false,
  });

  // #81 埃斯托里亚竖琴：弃 2 同色能量（兼容 #78 冬季万能土），召唤等级 +1（满 15 仍可激活）且 +3 水晶
  registry.register(81, {
    canActivate: (ctx, player) =>
      ELEMENTS_ORDER.some((el) => getSpendableSlotsForElement(player, el, ctx.state).length >= 2),
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const eligibleElements = ELEMENTS_ORDER.filter(
        (el) => getSpendableSlotsForElement(owner, el, ctx.state).length >= 2,
      );
      if (eligibleElements.length === 0) return;

      const parsedEl = ElementTypeSchema.safeParse(payload?.element);
      if (parsedEl.success && eligibleElements.includes(parsedEl.data)) {
        const slots = getSpendableSlotsForElement(owner, parsedEl.data, ctx.state).slice(0, 2);
        spendEnergySlotsToPool(ctx, owner.id, slots, `CARD_81_${self.instanceId}`);
        changeSummoningGauge(ctx, owner.id, 1, `CARD_81_${self.instanceId}`);
        changeCrystals(ctx, owner.id, 3, `CARD_81_${self.instanceId}`);
        return;
      }

      if (
        eligibleElements.length === 1 &&
        !hasActiveStaffOfWinterInWinter(ctx.state, owner) &&
        !owner.inPlay.some((c) => isSpendableEnergyContainerCard(c, ctx.state) && c.storedEnergies.length > 0)
      ) {
        const slots = getSpendableSlotsForElement(owner, eligibleElements[0]!, ctx.state).slice(0, 2);
        spendEnergySlotsToPool(ctx, owner.id, slots, `CARD_81_${self.instanceId}`);
        changeSummoningGauge(ctx, owner.id, 1, `CARD_81_${self.instanceId}`);
        changeCrystals(ctx, owner.id, 3, `CARD_81_${self.instanceId}`);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 81,
          eligibleElements,
        },
        onResolveEffectId: 'CARD_81_ESTORIAN_HARP',
      });
    },
  });

  interrupts.register('CARD_81_ESTORIAN_HARP', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const parsedEl = ElementTypeSchema.safeParse(choice.element);
    if (!parsedEl.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Estorian Harp requires choice.element: ElementType',
      };
    }
    const el = parsedEl.data;
    const winterEarthWildcard =
      el === 'earth' && hasActiveStaffOfWinterInWinter(ctx.state, owner);

    let slots: EnergySourceSlot[];
    if (Array.isArray(choice.energySources) && choice.energySources.length === 2) {
      slots = [];
      for (const raw of choice.energySources) {
        const p = EnergySourceSlotSchema.safeParse(raw);
        if (
          !p.success ||
          (p.data.element !== el && !(winterEarthWildcard && p.data.source === 'RESERVE'))
        ) {
          return {
            ok: false,
            errorCode: 'INVALID_INTERRUPT_CHOICE',
            message: `Estorian Harp requires 2 valid ${el} slots`,
          };
        }
        slots.push(p.data);
      }
      const check = canSpendEnergySlots(owner, slots, ctx.state);
      if (!check.ok) {
        return { ok: false, errorCode: 'INSUFFICIENT_RESOURCES', message: check.message };
      }
    } else {
      const avail = getSpendableSlotsForElement(owner, el, ctx.state);
      if (avail.length < 2) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: `Need 2 ${el} energies for Estorian Harp`,
        };
      }
      slots = avail.slice(0, 2);
    }

    const sourceId = task.sourceCardInstanceId ?? 'card_81';
    spendEnergySlotsToPool(ctx, owner.id, slots, `CARD_81_${sourceId}`);
    changeSummoningGauge(ctx, owner.id, 1, `CARD_81_${sourceId}`);
    changeCrystals(ctx, owner.id, 3, `CARD_81_${sourceId}`);
    return { ok: true };
  });
}

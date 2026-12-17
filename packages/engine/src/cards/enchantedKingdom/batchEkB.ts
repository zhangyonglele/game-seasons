import { ELEMENTS_ORDER, type ElementType } from '@seasons/game-data';
import { ElementTypeSchema, EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import type { CardScriptRegistry, InterruptHandlerRegistry } from '../../core/context';
import {
  addCardToHand,
  canSpendEnergySlots,
  changeCrystals,
  checkAndPushReserveOverflow,
  drawCardFromDeck,
  spendEnergySlotsToPool,
} from '../../core/resources';
import {
  registerShieldContinuation,
  requestBatchCardRemovalWithShieldCheck,
} from '../../core/shieldOfZira';
import {
  getEffectiveCardId,
  getEnergyStockpileLimit,
  getPlayerById,
  hasActiveStaffOfWinterInWinter,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type GameState,
  type PlayerState,
} from '../../core/state';
import { pushReorderTopThreeDeckInterrupt } from '../../expansions/specialAbilityTokens';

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

function getSpendableCountsByElement(
  player: PlayerState,
  state?: GameState,
): Record<ElementType, number> {
  const counts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
  for (const el of ELEMENTS_ORDER) {
    counts[el] = getSpendableSlotsForElement(player, el, state).length;
  }
  return counts;
}

/**
 * Batch EK-B（6 张）：独立容器、重排牌库、手牌重抽与弃牌堆操作
 * #53 仙灵巨石、#60 再生王座、#61 复活药剂、#62 远古宝石、#65 时光护符、#66 奥术望远镜
 */
export function registerBatchEkBCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #53 仙灵巨石：轮末可选将 1 枚储备能量移至本牌冻结容器；激活从本牌取回 >=1 枚回储备并校验溢出
  registry.register(53, {
    onEvent: {
      ROUND_END: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.reserve.length === 0) return;
        ctx.pushInterrupt({
          type: 'CHOOSE_CARD_MODE_OR_OPTION',
          targetPlayerId: owner.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 53,
            mode: 'STORE',
          },
          onResolveEffectId: 'CARD_53_FAIRY_MONOLITH_STORE',
        });
      },
    },
    canActivate: (_ctx, _player, card) => card.storedEnergies.length >= 1,
    onActivate: (ctx, self) => {
      if (self.storedEnergies.length === 0) return;
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 53,
          mode: 'RETRIEVE',
          storedEnergies: [...self.storedEnergies],
        },
        onResolveEffectId: 'CARD_53_FAIRY_MONOLITH_RETRIEVE',
      });
    },
  });

  interrupts.register('CARD_53_FAIRY_MONOLITH_STORE', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const monolith = owner.inPlay.find(
      (c) => c.instanceId === task.sourceCardInstanceId && getEffectiveCardId(c) === 53,
    );
    if (!monolith) return { ok: true };

    if (choice.element === null || choice.element === undefined) {
      return { ok: true };
    }
    const parsed = ElementTypeSchema.safeParse(choice.element);
    if (!parsed.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Fairy Monolith store requires choice.element: ElementType | null',
      };
    }

    const rIdx = owner.reserve.indexOf(parsed.data);
    if (rIdx === -1) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: `Reserve does not contain ${parsed.data} energy to store on Fairy Monolith`,
      };
    }

    owner.reserve.splice(rIdx, 1);
    monolith.storedEnergies.push(parsed.data);

    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId: owner.id,
      energies: [parsed.data],
      from: 'RESERVE',
      reason: `CARD_53_STORE_${monolith.instanceId}`,
    });
    ctx.events.push({
      type: 'ENERGY_GAINED',
      playerId: owner.id,
      energies: [parsed.data],
      target: 'CARD_CONTAINER',
      targetCardInstanceId: monolith.instanceId,
      source: `CARD_53_STORE_${monolith.instanceId}`,
    });
    return { ok: true };
  });

  interrupts.register('CARD_53_FAIRY_MONOLITH_RETRIEVE', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const monolith = owner.inPlay.find(
      (c) => c.instanceId === task.sourceCardInstanceId && getEffectiveCardId(c) === 53,
    );
    if (!monolith) return { ok: true };

    const raw = choice.elements;
    if (!Array.isArray(raw) || raw.length === 0) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Fairy Monolith retrieve requires at least 1 element in choice.elements',
      };
    }
    const elements: ElementType[] = [];
    for (const item of raw) {
      const parsed = ElementTypeSchema.safeParse(item);
      if (!parsed.success) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Invalid element in Fairy Monolith retrieve choice',
        };
      }
      elements.push(parsed.data);
    }

    const poolCopy = [...monolith.storedEnergies];
    for (const el of elements) {
      const idx = poolCopy.indexOf(el);
      if (idx === -1) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: `Fairy Monolith does not contain enough ${el} energy to retrieve`,
        };
      }
      poolCopy.splice(idx, 1);
    }

    monolith.storedEnergies = poolCopy;
    owner.reserve.push(...elements);

    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId: owner.id,
      energies: elements,
      from: 'CARD_CONTAINER',
      sourceCardInstanceId: monolith.instanceId,
      reason: `CARD_53_RETRIEVE_${monolith.instanceId}`,
    });
    ctx.events.push({
      type: 'ENERGY_GAINED',
      playerId: owner.id,
      energies: elements,
      target: 'RESERVE',
      source: `CARD_53_RETRIEVE_${monolith.instanceId}`,
    });
    checkAndPushReserveOverflow(ctx, owner.id);
    return { ok: true };
  });

  // #60 再生王座：入场弃 1 手牌 -> 抽 1 牌并将奖励轨后退 1 格（无手牌则全不触发；齐拉之盾替代后依然生效）
  registerShieldContinuation('CARD_60_THRONE_AFTER_DISCARD', (ctx, payload) => {
    const ownerId = payload.ownerId as string;
    const sourceId = (payload.sourceId as string | undefined) ?? 'THRONE';
    const owner = getPlayerById(ctx.state, ownerId);
    const drawn = drawCardFromDeck(ctx);
    if (drawn) {
      addCardToHand(ctx, ownerId, drawn, `CARD_60_${sourceId}`, {
        emitDrawEvent: true,
        kept: true,
      });
    }
    owner.bonusesUsed = Math.max(0, owner.bonusesUsed - 1);
  });

  registry.register(60, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      if (owner.hand.length === 0) return;

      ctx.pushInterrupt({
        type: 'CHOOSE_DISCARD_HAND_CARD',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          reason: `CARD_60_${self.instanceId}`,
          allowSacrificeInPlay: false,
          continuationId: 'CARD_60_THRONE_AFTER_DISCARD',
          continuationPayload: {
            ownerId: owner.id,
            sourceId: self.instanceId,
          },
        },
        onResolveEffectId: 'CORE_CHOOSE_DISCARD_HAND_CARD',
      });
    },
  });

  // #61 复活药剂：激活看原弃牌堆顶最多 5 张选 1 入手，余置弃牌堆底，随后经齐拉之盾献祭自身
  registry.register(61, {
    canActivate: (ctx) => ctx.state.discardPile.length >= 1,
    onActivate: (ctx, self) => {
      const count = Math.min(5, ctx.state.discardPile.length);
      if (count === 0) return;

      // 在献祭自身入弃牌堆前先切出原弃牌堆顶最多 5 张（数组末尾为栈顶）
      const topFive: CardInstance[] = [];
      for (let i = 0; i < count; i++) {
        const card = ctx.state.discardPile.pop();
        if (card) topFive.push(card);
      }

      ctx.markUndoUnsafe();
      ctx.pushInterrupt({
        type: 'CHOOSE_CARDS_FROM_REVEAL',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          reason: 'CARD_61_POTION_OF_RESURRECTION',
          revealedCards: topFive,
          minSelect: 1,
          maxSelect: 1,
          actionOnSelect: 'ADD_TO_HAND',
          restDestination: 'DISCARD_BOTTOM',
          postResolveSacrificeCardId: self.instanceId,
        },
        onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
      });
    },
  });

  // #62 远古宝石：激活弃 3 同色能量（1 枚锁存本牌、2 枚回公共池）；终局 >=3 枚 +35 水晶，否则 -10 水晶（下限 0）
  registry.register(62, {
    canActivate: (ctx, player) => {
      const counts = getSpendableCountsByElement(player, ctx.state);
      return ELEMENTS_ORDER.some((el) => counts[el] >= 3);
    },
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const counts = getSpendableCountsByElement(owner, ctx.state);
      const eligibleElements = ELEMENTS_ORDER.filter((el) => counts[el] >= 3);
      if (eligibleElements.length === 0) return;

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 62,
          eligibleElements,
        },
        onResolveEffectId: 'CARD_62_JEWEL_OF_ANCIENTS',
      });
    },
    onEvent: {
      GAME_END_SCORING: (ctx, self) => {
        if (self.storedEnergies.length >= 3) {
          ctx.addEndGameBonus(self.ownerId!, 35, `CARD_62_${self.instanceId}`);
        } else {
          changeCrystals(ctx, self.ownerId!, -10, `CARD_62_${self.instanceId}`);
        }
      },
    },
  });

  interrupts.register('CARD_62_JEWEL_OF_ANCIENTS', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const jewel = owner.inPlay.find(
      (c) => c.instanceId === task.sourceCardInstanceId && getEffectiveCardId(c) === 62,
    );
    if (!jewel) return { ok: true };

    const parsedEl = ElementTypeSchema.safeParse(choice.element);
    if (!parsedEl.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Jewel of the Ancients requires choice.element: ElementType',
      };
    }
    const el = parsedEl.data;
    const winterEarthWildcard =
      el === 'earth' && hasActiveStaffOfWinterInWinter(ctx.state, owner);

    let slots: EnergySourceSlot[];
    if (Array.isArray(choice.energySources) && choice.energySources.length === 3) {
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
            message: `Jewel of the Ancients requires 3 ${el} energy sources`,
          };
        }
        slots.push(p.data);
      }
      const check = canSpendEnergySlots(owner, slots, ctx.state);
      if (!check.ok) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: check.message,
        };
      }
    } else {
      const avail = getSpendableSlotsForElement(owner, el, ctx.state);
      if (avail.length < 3) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: `Need 3 ${el} energies for Jewel of the Ancients`,
        };
      }
      slots = avail.slice(0, 3);
    }

    // 2 枚返还公共池，1 枚直接转入远古宝石冻结容器（先通过 spendEnergySlotsToPool 扣除 3 枚，再从池中取出 1 枚同色锁入本牌，保证有限池严格守恒）
    spendEnergySlotsToPool(ctx, owner.id, slots, `CARD_62_${jewel.instanceId}`);
    const storedEl = slots[0]!.element;
    if (ctx.state.config.finiteEnergyPool) {
      ctx.state.energyStockpile[storedEl] = Math.max(0, ctx.state.energyStockpile[storedEl] - 1);
    }
    jewel.storedEnergies.push(storedEl);
    ctx.events.push({
      type: 'ENERGY_GAINED',
      playerId: owner.id,
      energies: [storedEl],
      target: 'CARD_CONTAINER',
      targetCardInstanceId: jewel.instanceId,
      source: `CARD_62_${jewel.instanceId}`,
    });
    // 防止 stockpile 异常越界
    if (ctx.state.config.finiteEnergyPool) {
      const limit = getEnergyStockpileLimit(ctx.state.config);
      ctx.state.energyStockpile[storedEl] = Math.min(limit, ctx.state.energyStockpile[storedEl]);
    }
    return { ok: true };
  });

  // #65 时光护符：入场先得 2 任意能量，再弃置 X 张手牌（X >= 0）并抽 X 张牌
  registerShieldContinuation('CARD_65_REDRAW_AFTER_DISCARD', (ctx, payload) => {
    const ownerId = payload.ownerId as string;
    const drawCount = Number(payload.drawCount ?? 0);
    const sourceId = (payload.sourceId as string | undefined) ?? 'AMULET_TIME';
    for (let i = 0; i < drawCount; i++) {
      const drawn = drawCardFromDeck(ctx);
      if (drawn) {
        addCardToHand(ctx, ownerId, drawn, `CARD_65_${sourceId}`, {
          emitDrawEvent: true,
          kept: true,
        });
      }
    }
  });

  registry.register(65, {
    onSummon: (ctx, self) => {
      const ownerId = self.ownerId!;
      // LIFO：先压栈底的弃牌重抽，再压栈顶的获 2 任意能量
      ctx.pushInterrupt({
        type: 'CHOOSE_MULTI_DISCARD_FOR_REDRAW',
        targetPlayerId: ownerId,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 65,
          minCount: 0,
        },
        onResolveEffectId: 'CARD_65_AMULET_OF_TIME_REDRAW',
      });
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: ownerId,
        sourceCardInstanceId: self.instanceId,
        payload: {
          count: 2,
          target: 'RESERVE',
          source: `CARD_65_${self.instanceId}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
    },
  });

  interrupts.register('CARD_65_AMULET_OF_TIME_REDRAW', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const rawIds = choice.cardInstanceIds;
    if (
      !Array.isArray(rawIds) ||
      !rawIds.every((id) => typeof id === 'string') ||
      new Set(rawIds).size !== rawIds.length
    ) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Amulet of Time requires choice.cardInstanceIds: string[] (distinct)',
      };
    }

    for (const id of rawIds) {
      if (!owner.hand.some((c) => c.instanceId === id)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${id} is not in ${owner.id}'s hand`,
        };
      }
    }

    if (rawIds.length === 0) return { ok: true };

    requestBatchCardRemovalWithShieldCheck(ctx, {
      playerId: owner.id,
      kind: 'DISCARD_HAND',
      cardInstanceIds: [...rawIds],
      reason: `CARD_65_${task.sourceCardInstanceId ?? 'AMULET_TIME'}`,
      onAllCompleteId: 'CARD_65_REDRAW_AFTER_DISCARD',
      onAllCompletePayload: {
        ownerId: owner.id,
        drawCount: rawIds.length,
        sourceId: task.sourceCardInstanceId,
      },
    });
    return { ok: true };
  });

  // #66 奥术望远镜：付 2 水晶看牌库顶 3 张并按任意顺序放回牌库顶
  registry.register(66, {
    canActivate: (ctx, player) =>
      player.crystals >= 2 && ctx.state.drawPile.length + ctx.state.discardPile.length >= 1,
    onActivate: (ctx, self) => {
      changeCrystals(ctx, self.ownerId!, -2, `CARD_66_${self.instanceId}`);
      pushReorderTopThreeDeckInterrupt(
        ctx,
        self.ownerId!,
        `CARD_66_${self.instanceId}`,
        self.instanceId,
      );
    },
  });
}

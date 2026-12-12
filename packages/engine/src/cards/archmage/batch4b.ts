import { ELEMENTS_ORDER, getCardDefinition, type ElementType } from '@seasons/game-data';
import { ElementTypeSchema, EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import { summonCardByFreeEffect } from '../../core/cardActions';
import type {
  ActionContext,
  CardScriptRegistry,
  InterruptHandlerRegistry,
} from '../../core/context';
import {
  addCardToHand,
  canSpendEnergySlots,
  changeCrystals,
  changeSummoningGauge,
  checkAndPushReserveOverflow,
  drawCardFromDeck,
  gainEnergies,
  getAvailableEnergyInPool,
  moveCardToDiscard,
  spendEnergySlotsToPool,
} from '../../core/resources';
import {
  registerShieldContinuation,
  requestCardRemovalWithShieldCheck,
} from '../../core/shieldOfZira';
import {
  getEffectiveCardId,
  getPlayerById,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type PlayerState,
} from '../../core/state';

function getAllSpendableSlots(player: PlayerState): EnergySourceSlot[] {
  const slots: EnergySourceSlot[] = [];
  for (const el of player.reserve) {
    slots.push({ source: 'RESERVE', element: el });
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card)) {
      for (const el of card.storedEnergies) {
        slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element: el });
      }
    }
  }
  return slots;
}

function loadGluttonCauldron(
  ctx: ActionContext,
  ownerId: string,
  cauldronInstanceId: string,
  element: ElementType,
): boolean {
  const owner = getPlayerById(ctx.state, ownerId);
  const cauldron = owner.inPlay.find(
    (c) => c.instanceId === cauldronInstanceId && getEffectiveCardId(c) === 35,
  );
  if (!cauldron) return false;

  const rIdx = owner.reserve.indexOf(element);
  if (rIdx === -1) return false;

  // 将 1 枚能量从个人储备区直接转移至贪婪坩埚独立容器（公共池总量不变）
  owner.reserve.splice(rIdx, 1);
  cauldron.storedEnergies.push(element);

  ctx.events.push({
    type: 'ENERGY_LOST',
    playerId: owner.id,
    energies: [element],
    from: 'RESERVE',
    reason: `CARD_35_LOAD_${cauldron.instanceId}`,
  });
  ctx.events.push({
    type: 'ENERGY_GAINED',
    playerId: owner.id,
    energies: [element],
    target: 'CARD_CONTAINER',
    targetCardInstanceId: cauldron.instanceId,
    source: `CARD_35_LOAD_${cauldron.instanceId}`,
  });

  // 满 7 枚立即自动引爆：献祭坩埚 -> 全部 7 枚返还储备区 -> +15 水晶（不受钱袋加成）-> 强检溢出
  if (cauldron.storedEnergies.length >= 7) {
    const returning = [...cauldron.storedEnergies];
    cauldron.storedEnergies = [];
    owner.reserve.push(...returning);

    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId: owner.id,
      energies: returning,
      from: 'CARD_CONTAINER',
      sourceCardInstanceId: cauldron.instanceId,
      reason: `CARD_35_BURST_${cauldron.instanceId}`,
    });
    ctx.events.push({
      type: 'ENERGY_GAINED',
      playerId: owner.id,
      energies: returning,
      target: 'RESERVE',
      source: `CARD_35_BURST_${cauldron.instanceId}`,
    });

    requestCardRemovalWithShieldCheck(ctx, {
      playerId: owner.id,
      kind: 'SACRIFICE',
      cardInstanceId: cauldron.instanceId,
      reason: 'CARD_35_GLUTTON_CAULDRON_BURST',
    });
    changeCrystals(ctx, owner.id, 15, `CARD_35_BURST_${cauldron.instanceId}`);
    checkAndPushReserveOverflow(ctx, owner.id);
  }

  return true;
}

function resolveVampiricCrownDraw(
  ctx: ActionContext,
  ownerId: string,
  sourceCardInstanceId: string,
): void {
  const drawn = drawCardFromDeck(ctx);
  if (!drawn) return;

  const owner = getPlayerById(ctx.state, ownerId);
  addCardToHand(ctx, owner.id, drawn, `CARD_36_VAMPIRIC_CROWN_PUBLIC_${sourceCardInstanceId}`, {
    emitDrawEvent: true,
    kept: true,
  });

  const gainCount = Math.max(0, getCardDefinition(drawn.cardId).prestigePoints);
  if (gainCount > 0) {
    ctx.pushInterrupt({
      type: 'CHOOSE_GAIN_ENERGY',
      targetPlayerId: owner.id,
      sourceCardInstanceId,
      payload: {
        count: gainCount,
        target: 'RESERVE',
        source: `CARD_36_${sourceCardInstanceId}`,
      },
      onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
    });
  }
}

/**
 * Batch 4B（6 张）：复杂自选费、容器爆裂与互斥分支牌
 * #31 元素护符、#34 水晶球、#35 贪婪坩埚、#36 吸血王冠、#42 阿鲁斯的诅咒圣典、#47 四季之镜
 */
export function registerBatch4BCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #31 元素护符：动态自选 1–4 种不同元素支付（免费召唤视为全 4 种）；
  // 水=+2任意能量 / 土=+5水晶 / 火=抽1牌必留 / 风=BGA+1召唤等级（2012初印弃1手牌）
  registry.register(31, {
    canSummon: (_ctx, player) => getAllSpendableSlots(player).length >= 1,
    onSummon: (ctx, self, summonPayload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const isFree = summonPayload?.freeEffect === true;
      const chosenElements: ElementType[] = isFree
        ? [...ELEMENTS_ORDER]
        : Array.isArray(summonPayload?.chosenElements)
          ? (summonPayload.chosenElements as ElementType[])
          : [];

      const elementSet = new Set(chosenElements);

      // 1. 土：立即获得 5 水晶
      if (elementSet.has('earth')) {
        changeCrystals(ctx, owner.id, 5, `CARD_31_EARTH_${self.instanceId}`);
      }

      // 2. 火：抽 1 张牌（必留入手）
      if (elementSet.has('fire')) {
        const drawn = drawCardFromDeck(ctx);
        if (drawn) {
          addCardToHand(ctx, owner.id, drawn, `CARD_31_FIRE_${self.instanceId}`, {
            emitDrawEvent: true,
            kept: true,
          });
        }
      }

      // 3. 风：现行/BGA 版召唤等级 +1；2012 初印版弃置 1 张手牌
      if (elementSet.has('air')) {
        if (ctx.config.useBgaBalanceErrata) {
          changeSummoningGauge(ctx, owner.id, 1, `CARD_31_AIR_${self.instanceId}`);
        } else if (owner.hand.length > 0) {
          ctx.pushInterrupt({
            type: 'CHOOSE_CARD_MODE_OR_OPTION',
            targetPlayerId: owner.id,
            sourceCardInstanceId: self.instanceId,
            payload: {
              cardId: 31,
              handCardIds: owner.hand.map((c) => c.instanceId),
            },
            onResolveEffectId: 'CARD_31_AIR_LEGACY_DISCARD',
          });
        }
      }

      // 4. 水：获得 2 枚任意能量放入储备（在火抽牌之后压栈，玩家先看抽到的牌再选能量，且绝不可能反付本次费用）
      if (elementSet.has('water')) {
        ctx.pushInterrupt({
          type: 'CHOOSE_GAIN_ENERGY',
          targetPlayerId: owner.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            count: 2,
            target: 'RESERVE',
            source: `CARD_31_WATER_${self.instanceId}`,
          },
          onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
        });
      }
    },
  });

  interrupts.register('CARD_31_AIR_LEGACY_DISCARD', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    if (owner.hand.length === 0) return { ok: true };
    const cardInstanceId = choice.cardInstanceId;
    if (typeof cardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Elemental Amulet (2012 legacy air) requires choice.cardInstanceId',
      };
    }
    if (!owner.hand.some((c) => c.instanceId === cardInstanceId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${cardInstanceId} is not in ${owner.id}'s hand`,
      };
    }
    requestCardRemovalWithShieldCheck(ctx, {
      playerId: owner.id,
      kind: 'DISCARD_HAND',
      cardInstanceId,
      faceUp: true,
      reason: `CARD_31_AIR_LEGACY_${task.sourceCardInstanceId ?? '31'}`,
    });
    return { ok: true };
  });

  // #34 水晶球：激活二选一（立即锁定分支，看完不可反悔）
  // 分支 A：看牌库顶 1 张，选择放回牌库顶 或 弃 4 能量（不受财富之手减费）免费召唤
  // 分支 B：付 3 水晶盲弃牌库顶 1 张进入暗置弃牌堆
  registry.register(34, {
    canActivate: (ctx) => ctx.state.drawPile.length + ctx.state.discardPile.length > 0,
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 34,
          canBlindDiscard: owner.crystals >= 3,
        },
        onResolveEffectId: 'CARD_34_CRYSTAL_ORB_BRANCH',
      });
    },
  });

  interrupts.register('CARD_34_CRYSTAL_ORB_BRANCH', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const branch = choice.branch;

    if (branch === 'BLIND_DISCARD') {
      if (owner.crystals < 3) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: 'Crystal Orb blind discard requires 3 crystals',
        };
      }
      changeCrystals(ctx, owner.id, -3, `CARD_34_BLIND_${task.sourceCardInstanceId ?? 'ORB'}`);
      const topCard = drawCardFromDeck(ctx);
      if (topCard) {
        moveCardToDiscard(
          ctx,
          topCard,
          owner.id,
          false,
          `CARD_34_BLIND_DISCARD_${task.sourceCardInstanceId ?? 'ORB'}`,
        );
      }
      return { ok: true };
    }

    if (branch === 'PEEK') {
      const topCard = drawCardFromDeck(ctx);
      if (!topCard) return { ok: true };

      const spendableSlots = getAllSpendableSlots(owner);
      const canFreeSummon =
        !getCardDefinition(topCard.cardId).flags?.cannotEnterPlayViaOtherCards &&
        owner.inPlay.length < owner.summoningGauge &&
        spendableSlots.length >= 4;

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: task.sourceCardInstanceId,
        payload: {
          cardId: 34,
          revealedCards: [topCard],
          canFreeSummon,
        },
        onResolveEffectId: 'CARD_34_CRYSTAL_ORB_PEEK_DECISION',
      });
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Crystal Orb requires choice.branch to be PEEK or BLIND_DISCARD',
    };
  });

  interrupts.register('CARD_34_CRYSTAL_ORB_PEEK_DECISION', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const topCard = revealed[0];
    if (!topCard) return { ok: true };

    const action = choice.action;
    if (action === 'PUT_BACK') {
      topCard.ownerId = null;
      ctx.state.drawPile.push(topCard);
      return { ok: true };
    }

    if (action === 'SUMMON') {
      if (getCardDefinition(topCard.cardId).flags?.cannotEnterPlayViaOtherCards) {
        return {
          ok: false,
          errorCode: 'CARD_CONDITION_NOT_MET',
          message: `Card #${topCard.cardId} cannot enter play via another card's effect`,
        };
      }
      if (owner.inPlay.length >= owner.summoningGauge) {
        return {
          ok: false,
          errorCode: 'SUMMONING_GAUGE_FULL',
          message: 'Summoning gauge is full; cannot summon card via Crystal Orb',
        };
      }

      let slotsToSpend: EnergySourceSlot[];
      if (choice.energySources !== undefined) {
        if (!Array.isArray(choice.energySources) || choice.energySources.length !== 4) {
          return {
            ok: false,
            errorCode: 'INVALID_INTERRUPT_CHOICE',
            message: 'Crystal Orb summon requires exactly 4 energySources (Hand of Fortune does not apply)',
          };
        }
        slotsToSpend = [];
        for (const raw of choice.energySources) {
          const parsed = EnergySourceSlotSchema.safeParse(raw);
          if (!parsed.success) {
            return {
              ok: false,
              errorCode: 'INVALID_INTERRUPT_CHOICE',
              message: 'Invalid EnergySourceSlot in Crystal Orb payment',
            };
          }
          slotsToSpend.push(parsed.data);
        }
        const check = canSpendEnergySlots(owner, slotsToSpend);
        if (!check.ok) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_RESOURCES',
            message: check.message,
          };
        }
      } else {
        const allSlots = getAllSpendableSlots(owner);
        if (allSlots.length < 4) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_RESOURCES',
            message: 'Crystal Orb summon requires 4 spendable energies',
          };
        }
        slotsToSpend = allSlots.slice(0, 4);
      }

      spendEnergySlotsToPool(
        ctx,
        owner.id,
        slotsToSpend,
        `CARD_34_SUMMON_${task.sourceCardInstanceId ?? 'ORB'}`,
      );
      summonCardByFreeEffect(ctx, owner.id, topCard, 'CARD_34_CRYSTAL_ORB');
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Crystal Orb peek decision requires choice.action to be PUT_BACK or SUMMON',
    };
  });

  // #35 贪婪坩埚：激活将储备区 1 枚能量移至本牌独立容器；满 7 枚时立刻献祭返还储备 +15 水晶并强检溢出
  registry.register(35, {
    canActivate: (_ctx, player) => player.reserve.length >= 1,
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const distinctElements = ELEMENTS_ORDER.filter((el) => owner.reserve.includes(el));
      if (distinctElements.length === 0) return;

      const parsedEl = ElementTypeSchema.safeParse(payload?.element);
      if (parsedEl.success && distinctElements.includes(parsedEl.data)) {
        loadGluttonCauldron(ctx, owner.id, self.instanceId, parsedEl.data);
        return;
      }

      if (distinctElements.length === 1) {
        loadGluttonCauldron(ctx, owner.id, self.instanceId, distinctElements[0]!);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 35,
          cauldronInstanceId: self.instanceId,
          availableElements: distinctElements,
        },
        onResolveEffectId: 'CARD_35_GLUTTON_CAULDRON_LOAD',
      });
    },
  });

  interrupts.register('CARD_35_GLUTTON_CAULDRON_LOAD', (ctx, task, choice) => {
    const parsedEl = ElementTypeSchema.safeParse(choice.element);
    if (!parsedEl.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Glutton Cauldron requires choice.element',
      };
    }
    const cauldronId =
      (task.payload.cauldronInstanceId as string | undefined) ?? task.sourceCardInstanceId ?? '';
    const ok = loadGluttonCauldron(ctx, task.targetPlayerId, cauldronId, parsedEl.data);
    if (!ok) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Cannot move ${parsedEl.data} from reserve into Glutton Cauldron`,
      };
    }
    return { ok: true };
  });

  // #36 吸血王冠：入场抽 1 张（必留）或弃 1 张手牌并公开展示，获得等于其声望分（<=0 得 0）的任意能量
  registry.register(36, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const canDraw = ctx.state.drawPile.length + ctx.state.discardPile.length > 0;
      const canDiscard = owner.hand.length > 0;

      if (!canDraw && !canDiscard) return;

      // 官方裁定：空手牌时强制选择抽牌
      if (!canDiscard && canDraw) {
        resolveVampiricCrownDraw(ctx, owner.id, self.instanceId);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 36,
          canDraw,
          handCardIds: owner.hand.map((c) => c.instanceId),
        },
        onResolveEffectId: 'CARD_36_VAMPIRIC_CROWN',
      });
    },
  });

  registerShieldContinuation('CARD_36_AFTER_DISCARD', (c, p) => {
    const count = Number(p.gainCount ?? 0);
    if (count > 0) {
      c.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: p.ownerId as string,
        sourceCardInstanceId: p.sourceId as string,
        payload: {
          count,
          target: 'RESERVE',
          source: `CARD_36_${p.sourceId as string}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
    }
  });

  interrupts.register('CARD_36_VAMPIRIC_CROWN', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const sourceId = task.sourceCardInstanceId ?? 'CROWN';
    const mode = choice.mode;

    if (mode === 'DRAW') {
      if (ctx.state.drawPile.length + ctx.state.discardPile.length === 0) {
        return {
          ok: false,
          errorCode: 'CARD_CONDITION_NOT_MET',
          message: 'No cards left in deck or discard to draw for Vampiric Crown',
        };
      }
      resolveVampiricCrownDraw(ctx, owner.id, sourceId);
      return { ok: true };
    }

    if (mode === 'DISCARD') {
      const cardInstanceId = choice.cardInstanceId;
      if (typeof cardInstanceId !== 'string') {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Vampiric Crown DISCARD requires choice.cardInstanceId',
        };
      }
      const card = owner.hand.find((c) => c.instanceId === cardInstanceId);
      if (!card) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${cardInstanceId} is not in ${owner.id}'s hand`,
        };
      }
      const gainCount = Math.max(0, getCardDefinition(card.cardId).prestigePoints);
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: owner.id,
        kind: 'DISCARD_HAND',
        cardInstanceId: card.instanceId,
        faceUp: true,
        reason: `CARD_36_VAMPIRIC_CROWN_PUBLIC_${sourceId}`,
        continuationId: 'CARD_36_AFTER_DISCARD',
        continuationPayload: {
          ownerId: owner.id,
          sourceId,
          gainCount,
        },
      });
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Vampiric Crown requires choice.mode to be DRAW or DISCARD',
    };
  });

  // #42 阿鲁斯的诅咒圣典：入场 +2 任意能量、+10 水晶、+1 召唤等级；
  // 仅当被 SACRIFICE（献祭）离场时弃光储备区全部能量（含魔典，不含水护符/坩埚）；BOUNCE 不清空
  registry.register(42, {
    onSummon: (ctx, self) => {
      const ownerId = self.ownerId!;
      changeCrystals(ctx, ownerId, 10, `CARD_42_${self.instanceId}`);
      changeSummoningGauge(ctx, ownerId, 1, `CARD_42_${self.instanceId}`);
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: ownerId,
        sourceCardInstanceId: self.instanceId,
        payload: {
          count: 2,
          target: 'RESERVE',
          source: `CARD_42_${self.instanceId}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
    },
    onLeavePlay: (ctx, self, reason) => {
      if (reason !== 'SACRIFICE' || !self.ownerId) return;
      const owner = getPlayerById(ctx.state, self.ownerId);
      if (owner.reserve.length > 0) {
        const slots: EnergySourceSlot[] = owner.reserve.map((element) => ({
          source: 'RESERVE',
          element,
        }));
        spendEnergySlotsToPool(ctx, owner.id, slots, `CARD_42_SACRIFICE_${self.instanceId}`);
      }
    },
  });

  // #47 四季之镜：激活付 X 水晶（X>=1），将储备区 X 枚相同元素替换为 X 枚另一种相同元素（校验有限公共池库存）
  registry.register(47, {
    canActivate: (ctx, player) => {
      if (player.crystals < 1 || player.reserve.length === 0) return false;
      for (const fromEl of ELEMENTS_ORDER) {
        if (!player.reserve.includes(fromEl)) continue;
        for (const toEl of ELEMENTS_ORDER) {
          if (toEl !== fromEl && getAvailableEnergyInPool(ctx.state, toEl) >= 1) {
            return true;
          }
        }
      }
      return false;
    },
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 47,
          maxCrystals: owner.crystals,
        },
        onResolveEffectId: 'CARD_47_MIRROR_OF_SEASONS',
      });
    },
  });

  interrupts.register('CARD_47_MIRROR_OF_SEASONS', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const parsedFrom = ElementTypeSchema.safeParse(choice.fromElement);
    const parsedTo = ElementTypeSchema.safeParse(choice.toElement);
    const count = choice.count;

    if (
      !parsedFrom.success ||
      !parsedTo.success ||
      parsedFrom.data === parsedTo.data ||
      typeof count !== 'number' ||
      !Number.isInteger(count) ||
      count < 1
    ) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Mirror of the Seasons requires distinct fromElement/toElement and integer count >= 1',
      };
    }

    const fromEl = parsedFrom.data;
    const toEl = parsedTo.data;

    if (owner.crystals < count) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: `Need ${count} crystals for Mirror of the Seasons, have ${owner.crystals}`,
      };
    }

    const heldFrom = owner.reserve.filter((e) => e === fromEl).length;
    if (heldFrom < count) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: `Reserve only has ${heldFrom} ${fromEl}, cannot replace ${count}`,
      };
    }

    if (getAvailableEnergyInPool(ctx.state, toEl) < count) {
      return {
        ok: false,
        errorCode: 'ENERGY_POOL_EXHAUSTED',
        message: `Energy pool does not have ${count} ${toEl} available`,
      };
    }

    const sourceTag = `CARD_47_${task.sourceCardInstanceId ?? 'MIRROR'}`;
    changeCrystals(ctx, owner.id, -count, sourceTag);
    spendEnergySlotsToPool(
      ctx,
      owner.id,
      Array.from({ length: count }, () => ({ source: 'RESERVE' as const, element: fromEl })),
      sourceTag,
    );
    gainEnergies(
      ctx,
      owner.id,
      Array.from({ length: count }, () => toEl),
      'RESERVE',
      sourceTag,
      { checkOverflow: true },
    );
    return { ok: true };
  });
}

import { ELEMENTS_ORDER, type ElementType } from '@seasons/game-data';
import { ElementTypeSchema, EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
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
  checkIosMasteryTrigger,
  drawCardFromDeck,
  getCardTransmuteYieldBonus,
  spendEnergySlotsToPool,
} from '../../core/resources';
import { requestCardRemovalWithShieldCheck } from '../../core/shieldOfZira';
import {
  getPlayerById,
  hasActiveStaffOfWinterInWinter,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type GameState,
  type PlayerState,
} from '../../core/state';

function getSpendableSlotsByElement(
  player: PlayerState,
  element: ElementType,
  state?: GameState,
): EnergySourceSlot[] {
  const winterEarthWildcard =
    element === 'earth' && Boolean(state && hasActiveStaffOfWinterInWinter(state, player));
  const slots: EnergySourceSlot[] = [];
  for (const el of player.reserve) {
    if (el === element || winterEarthWildcard) slots.push({ source: 'RESERVE', element: el });
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card, state)) {
      for (const el of card.storedEnergies) {
        if (el === element) {
          slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element });
        }
      }
    }
  }
  return slots;
}

function getAllSpendableSlots(player: PlayerState, state?: GameState): EnergySourceSlot[] {
  const slots: EnergySourceSlot[] = [];
  for (const el of player.reserve) {
    slots.push({ source: 'RESERVE', element: el });
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card, state)) {
      for (const el of card.storedEnergies) {
        slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element: el });
      }
    }
  }
  return slots;
}

function resolveIshtarWithElement(
  ctx: ActionContext,
  playerId: string,
  cardInstanceId: string,
  element: ElementType,
  explicitSlots?: EnergySourceSlot[],
): boolean {
  const player = getPlayerById(ctx.state, playerId);
  const requiredCount = ctx.config.useBgaBalanceErrata ? 3 : 4;
  const winterEarthWildcard =
    element === 'earth' && hasActiveStaffOfWinterInWinter(ctx.state, player);
  const slotsToSpend =
    explicitSlots ?? getSpendableSlotsByElement(player, element, ctx.state).slice(0, requiredCount);

  const slotMatches = (s: EnergySourceSlot): boolean =>
    s.element === element || (winterEarthWildcard && s.source === 'RESERVE');

  if (
    slotsToSpend.length !== requiredCount ||
    !slotsToSpend.every(slotMatches) ||
    !canSpendEnergySlots(player, slotsToSpend, ctx.state).ok
  ) {
    return false;
  }

  spendEnergySlotsToPool(ctx, playerId, slotsToSpend, `CARD_05_${cardInstanceId}`);
  const purseBonus = getCardTransmuteYieldBonus(ctx, player, 'BALANCE_OF_ISHTAR');
  const actionBonus = player.turnFlags.transmuteBonusFromAction;
  const enchantmentBonus = ctx.state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0;
  const baseYieldPerEnergy = 3; // 3*3=9 (BGA) 或 4*3=12 (2012)
  const totalCrystals =
    requiredCount * (baseYieldPerEnergy + purseBonus + actionBonus + enchantmentBonus);

  ctx.events.push({
    type: 'ENERGY_TRANSMUTED',
    playerId,
    energies: slotsToSpend.map((s) => s.element),
    crystalsGained: totalCrystals,
    source: 'BALANCE_OF_ISHTAR',
  });
  const actualCrystals = changeCrystals(ctx, playerId, totalCrystals, `CARD_05_${cardInstanceId}`);
  checkIosMasteryTrigger(ctx, playerId, actualCrystals);
  return true;
}

function resolveKairnWithSlot(
  ctx: ActionContext,
  playerId: string,
  cardInstanceId: string,
  slot: EnergySourceSlot,
): boolean {
  const player = getPlayerById(ctx.state, playerId);
  if (!canSpendEnergySlots(player, [slot]).ok) {
    return false;
  }

  spendEnergySlotsToPool(ctx, playerId, [slot], `CARD_16_${cardInstanceId}`);
  for (const other of ctx.state.players) {
    if (other.id === playerId) continue;
    changeCrystals(ctx, other.id, -4, `CARD_16_${cardInstanceId}`);
  }
  return true;
}

/**
 * Batch 2B（13 张）：标准常时、抽牌、减费与单人激活
 * #02 火之护符、#05 伊什塔的天平、#06 春神权杖、#13 惊奇魔箱、#14 乞丐号角、
 * #16 毁灭者凯恩、#18 附魔魔典、#20 财富之手、#23 力量药水、#25 知识药水、
 * #26 生命药水、#27 时光沙漏、#30 杨格的遗忘花瓶
 */
export function registerBatch2BCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #02 火之护符：抽 4 张，选 1 张入手，其余 3 张暗置弃置
  registry.register(2, {
    onSummon: (ctx, self) => {
      const revealed: CardInstance[] = [];
      for (let i = 0; i < 4; i++) {
        const card = drawCardFromDeck(ctx);
        if (card) revealed.push(card);
      }
      if (revealed.length === 0) return;

      ctx.pushInterrupt({
        type: 'CHOOSE_CARDS_FROM_REVEAL',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          reason: 'CARD_02_AMULET_OF_FIRE',
          revealedCards: revealed,
          minSelect: 1,
          maxSelect: 1,
          actionOnSelect: 'ADD_TO_HAND',
          discardRestFaceDown: true,
        },
        onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
      });
    },
  });

  // #05 伊什塔的天平：BGA 版弃 3 同色晶化得 9 水晶（2012 版弃 4 同色得 12 水晶）
  registry.register(5, {
    canActivate: (ctx, player) => {
      const requiredCount = ctx.config.useBgaBalanceErrata ? 3 : 4;
      return ELEMENTS_ORDER.some(
        (el) => getSpendableSlotsByElement(player, el, ctx.state).length >= requiredCount,
      );
    },
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const requiredCount = ctx.config.useBgaBalanceErrata ? 3 : 4;
      const eligibleElements = ELEMENTS_ORDER.filter(
        (el) => getSpendableSlotsByElement(owner, el, ctx.state).length >= requiredCount,
      );

      // 若显式传入 element，直接结算
      const parsedEl = ElementTypeSchema.safeParse(payload?.element);
      if (parsedEl.success && eligibleElements.includes(parsedEl.data)) {
        const rawSlots = Array.isArray(payload?.energySources)
          ? (payload.energySources as EnergySourceSlot[])
          : undefined;
        resolveIshtarWithElement(ctx, owner.id, self.instanceId, parsedEl.data, rawSlots);
        return;
      }

      // 若只有 1 种满足条件的同色元素且无水之护符歧义，可直接结算；否则压入模式选择中断
      if (
        eligibleElements.length === 1 &&
        !owner.inPlay.some((c) => isSpendableEnergyContainerCard(c) && c.storedEnergies.length > 0)
      ) {
        resolveIshtarWithElement(ctx, owner.id, self.instanceId, eligibleElements[0]!);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 5,
          requiredCount,
          eligibleElements,
        },
        onResolveEffectId: 'CARD_05_ISHTAR_CHOOSE_ELEMENT',
      });
    },
  });

  interrupts.register('CARD_05_ISHTAR_CHOOSE_ELEMENT', (ctx, task, choice) => {
    const parsedEl = ElementTypeSchema.safeParse(choice.element);
    if (!parsedEl.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Balance of Ishtar requires choice.element',
      };
    }
    let explicitSlots: EnergySourceSlot[] | undefined;
    if (choice.energySources !== undefined) {
      if (!Array.isArray(choice.energySources)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'energySources must be an array',
        };
      }
      explicitSlots = [];
      for (const raw of choice.energySources) {
        const res = EnergySourceSlotSchema.safeParse(raw);
        if (!res.success) {
          return {
            ok: false,
            errorCode: 'INVALID_INTERRUPT_CHOICE',
            message: 'Invalid EnergySourceSlot in energySources',
          };
        }
        explicitSlots.push(res.data);
      }
    }

    const ok = resolveIshtarWithElement(
      ctx,
      task.targetPlayerId,
      task.sourceCardInstanceId ?? 'card_05',
      parsedEl.data,
      explicitSlots,
    );
    if (!ok) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Cannot spend required ${parsedEl.data} energies for Balance of Ishtar`,
      };
    }
    return { ok: true };
  });

  // #06 春神权杖：每当自己从手牌常规召唤一张牌，获得 3 水晶（不触发自身与免费召唤）
  registry.register(6, {
    shouldTriggerEvent: {
      CARD_SUMMONED: (_ctx, self, ev) =>
        ev.playerId === self.ownerId &&
        ev.source === 'HAND' &&
        ev.cardInstanceId !== self.instanceId,
    },
    onEvent: {
      CARD_SUMMONED: (ctx, self, ev) => {
        if (
          ev.playerId === self.ownerId &&
          ev.source === 'HAND' &&
          ev.cardInstanceId !== self.instanceId
        ) {
          changeCrystals(ctx, self.ownerId, 3, `CARD_06_${self.instanceId}`);
        }
      },
    },
  });

  // #13 惊奇魔箱：轮次结束时，若个人储备区 >= 4 能量（不含独立容器），获得 3 水晶
  registry.register(13, {
    onEvent: {
      ROUND_END: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.reserve.length >= 4) {
          changeCrystals(ctx, owner.id, 3, `CARD_13_${self.instanceId}`);
        }
      },
    },
  });

  // #14 乞丐号角：轮次结束时，若个人储备区 <= 1 能量（不含独立容器），获 1 任意能量
  registry.register(14, {
    onEvent: {
      ROUND_END: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.reserve.length <= 1) {
          ctx.pushInterrupt({
            type: 'CHOOSE_GAIN_ENERGY',
            targetPlayerId: owner.id,
            sourceCardInstanceId: self.instanceId,
            payload: { count: 1, target: 'RESERVE', source: `CARD_14_${self.instanceId}` },
            onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
          });
        }
      },
    },
  });

  // #16 毁灭者凯恩：激活弃置 1 枚任意能量（可用储备区或水之护符），令每位对手失去 4 水晶
  registry.register(16, {
    canActivate: (_ctx, player) => getAllSpendableSlots(player).length >= 1,
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const parsedSlot = EnergySourceSlotSchema.safeParse(payload?.energySource);
      if (parsedSlot.success && canSpendEnergySlots(owner, [parsedSlot.data]).ok) {
        resolveKairnWithSlot(ctx, owner.id, self.instanceId, parsedSlot.data);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 16,
          availableSlots: getAllSpendableSlots(owner),
        },
        onResolveEffectId: 'CARD_16_KAIRN_CHOOSE_ENERGY',
      });
    },
  });

  interrupts.register('CARD_16_KAIRN_CHOOSE_ENERGY', (ctx, task, choice) => {
    const parsedSlot = EnergySourceSlotSchema.safeParse(choice.energySource);
    if (!parsedSlot.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Kairn requires choice.energySource: EnergySourceSlot',
      };
    }
    const ok = resolveKairnWithSlot(
      ctx,
      task.targetPlayerId,
      task.sourceCardInstanceId ?? 'card_16',
      parsedSlot.data,
    );
    if (!ok) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Selected energy source is not available to discard for Kairn',
      };
    }
    return { ok: true };
  });

  // #18 附魔魔典：入场获 2 任意能量；常时将储备区上限扩至 10（多张不可叠加，核心已由 getReserveCapacity 处理）
  registry.register(18, {
    onSummon: (ctx, self) => {
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: { count: 2, target: 'RESERVE', source: `CARD_18_${self.instanceId}` },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
    },
  });

  // #20 财富之手：常时召唤卡牌能量费用 -1（最低钳制 1 能量，不减水晶）
  registry.register(20, {
    modifySummonCost: (_ctx, _self, _summoner, _target, cost) => ({
      ...cost,
      energyReductionCount: cost.energyReductionCount + 1,
    }),
  });

  // #23 力量药水：激活先结算效果（抽 1 张牌必留 + 召唤等级 +2），再经齐拉之盾检查献祭自身
  registry.register(23, {
    onActivate: (ctx, self) => {
      const ownerId = self.ownerId!;
      const drawn = drawCardFromDeck(ctx);
      if (drawn) {
        addCardToHand(ctx, ownerId, drawn, `CARD_23_${self.instanceId}`, {
          emitDrawEvent: true,
          kept: true,
        });
      }
      changeSummoningGauge(ctx, ownerId, 2, `CARD_23_${self.instanceId}`);
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: ownerId,
        kind: 'SACRIFICE',
        cardInstanceId: self.instanceId,
        reason: 'ACTIVATE_CARD_23',
      });
    },
  });

  // #25 知识药水：激活先自选 5 枚任意能量加入储备区，再经齐拉之盾检查献祭自身（LIFO：先压盾确认在栈底，再压选能量在栈顶）
  registry.register(25, {
    onActivate: (ctx, self) => {
      const ownerId = self.ownerId!;
      // 若无齐拉之盾则直接献祭；有齐拉之盾时遵循黄金裁定：先结算药水（栈顶选能量），再询问是否献祭盾替代药水
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: ownerId,
        kind: 'SACRIFICE',
        cardInstanceId: self.instanceId,
        reason: 'ACTIVATE_CARD_25',
      });
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: ownerId,
        sourceCardInstanceId: self.instanceId,
        payload: { count: 5, target: 'RESERVE', source: `CARD_25_${self.instanceId}` },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
    },
  });

  // #26 生命药水：激活将储备区所有能量一次性按每枚 4 水晶（钱袋+1=5）晶化，再经齐拉之盾检查献祭自身；
  // 严格禁止将 turnFlags.canTransmuteThisTurn 置为 true！
  registry.register(26, {
    onActivate: (ctx, self) => {
      const ownerId = self.ownerId!;
      const owner = getPlayerById(ctx.state, ownerId);
      if (owner.reserve.length > 0) {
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

        spendEnergySlotsToPool(ctx, ownerId, slots, `CARD_26_${self.instanceId}`);
        ctx.events.push({
          type: 'ENERGY_TRANSMUTED',
          playerId: ownerId,
          energies: slots.map((s) => s.element),
          crystalsGained: totalCrystals,
          source: 'POTION_OF_LIFE',
        });
        const actualCrystals = changeCrystals(
          ctx,
          ownerId,
          totalCrystals,
          `CARD_26_${self.instanceId}`,
        );
        checkIosMasteryTrigger(ctx, ownerId, actualCrystals);
      }
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: ownerId,
        kind: 'SACRIFICE',
        cardInstanceId: self.instanceId,
        reason: 'ACTIVATE_CARD_26',
      });
    },
  });

  // #27 时光沙漏：每次换季时获得 1 枚任意能量
  registry.register(27, {
    onEvent: {
      SEASON_CHANGED: (ctx, self) => {
        ctx.pushInterrupt({
          type: 'CHOOSE_GAIN_ENERGY',
          targetPlayerId: self.ownerId!,
          sourceCardInstanceId: self.instanceId,
          payload: { count: 1, target: 'RESERVE', source: `CARD_27_${self.instanceId}` },
          onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
        });
      },
    },
  });

  // #30 杨格的遗忘花瓶：每当自己从手牌常规召唤一张牌，获得 1 枚任意能量（不触发自身与免费召唤）
  registry.register(30, {
    shouldTriggerEvent: {
      CARD_SUMMONED: (_ctx, self, ev) =>
        ev.playerId === self.ownerId &&
        ev.source === 'HAND' &&
        ev.cardInstanceId !== self.instanceId,
    },
    onEvent: {
      CARD_SUMMONED: (ctx, self, ev) => {
        if (
          ev.playerId === self.ownerId &&
          ev.source === 'HAND' &&
          ev.cardInstanceId !== self.instanceId
        ) {
          ctx.pushInterrupt({
            type: 'CHOOSE_GAIN_ENERGY',
            targetPlayerId: self.ownerId,
            sourceCardInstanceId: self.instanceId,
            payload: { count: 1, target: 'RESERVE', source: `CARD_30_${self.instanceId}` },
            onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
          });
        }
      },
    },
  });
}

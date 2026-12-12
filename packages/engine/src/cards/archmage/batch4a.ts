import { getCardDefinition } from '@seasons/game-data';
import { EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import type { CardScriptRegistry, InterruptHandlerRegistry } from '../../core/context';
import {
  canSpendEnergySlots,
  changeCrystals,
  spendEnergySlotsToPool,
} from '../../core/resources';
import {
  registerShieldContinuation,
  requestBatchCardRemovalWithShieldCheck,
  requestCardRemovalWithShieldCheck,
} from '../../core/shieldOfZira';
import {
  getPlayerById,
  isSpendableEnergyContainerCard,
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

/**
 * Batch 4A（7 张）：常时、终局与单人激活大法师牌
 * #32 光明之树、#37 龙之头骨、#43 神仆雕像、#44 死灵短剑、
 * #45 西迪特魔灯、#46 乌尔姆的封印宝箱、#48 拉格诺的吊坠
 */
export function registerBatch4ACards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #32 光明之树：激活二选一 —— 付 3 水晶获 1 任意能量；或弃 1 能量获本回合晶化权限
  registry.register(32, {
    canActivate: (_ctx, player) => player.crystals >= 3 || getAllSpendableSlots(player).length >= 1,
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 32,
          canGainEnergy: owner.crystals >= 3,
          availableSlots: getAllSpendableSlots(owner),
        },
        onResolveEffectId: 'CARD_32_TREE_OF_LIGHT',
      });
    },
  });

  interrupts.register('CARD_32_TREE_OF_LIGHT', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const mode = choice.mode;

    if (mode === 'GAIN_ENERGY') {
      if (owner.crystals < 3) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: 'Tree of Light requires 3 crystals to gain 1 energy',
        };
      }
      changeCrystals(ctx, owner.id, -3, `CARD_32_${task.sourceCardInstanceId ?? 'TREE'}`);
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: owner.id,
        sourceCardInstanceId: task.sourceCardInstanceId,
        payload: {
          count: 1,
          target: 'RESERVE',
          source: `CARD_32_${task.sourceCardInstanceId ?? 'TREE'}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
      return { ok: true };
    }

    if (mode === 'ENABLE_TRANSMUTE') {
      const parsedSlot = EnergySourceSlotSchema.safeParse(choice.energySource);
      if (!parsedSlot.success) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Tree of Light ENABLE_TRANSMUTE requires choice.energySource',
        };
      }
      const check = canSpendEnergySlots(owner, [parsedSlot.data]);
      if (!check.ok) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: check.message,
        };
      }
      spendEnergySlotsToPool(
        ctx,
        owner.id,
        [parsedSlot.data],
        `CARD_32_${task.sourceCardInstanceId ?? 'TREE'}`,
      );
      owner.turnFlags.canTransmuteThisTurn = true;
      owner.turnFlags.nonDieTransmuteGranted = true;
      owner.turnFlags.hasNonIoTransmuteSource = true;
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Tree of Light requires choice.mode to be GAIN_ENERGY or ENABLE_TRANSMUTE',
    };
  });

  // #37 龙之头骨：激活献祭己方场上 3 张牌，获得 15 水晶（非晶化，不受伊奥的钱袋加成）
  registry.register(37, {
    canActivate: (_ctx, player) => player.inPlay.length >= 3,
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      ctx.pushInterrupt({
        type: 'CHOOSE_SACRIFICE_CARDS',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 37,
          count: 3,
          candidateCardInstanceIds: owner.inPlay.map((c) => c.instanceId),
        },
        onResolveEffectId: 'CARD_37_DRAGON_SKULL',
      });
    },
  });

  registerShieldContinuation('CARD_37_SKULL_REWARD', (c, p) => {
    changeCrystals(c, p.ownerId as string, 15, p.source as string);
  });

  interrupts.register('CARD_37_DRAGON_SKULL', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const rawIds = choice.cardInstanceIds;
    if (
      !Array.isArray(rawIds) ||
      rawIds.length !== 3 ||
      !rawIds.every((id) => typeof id === 'string') ||
      new Set(rawIds).size !== 3
    ) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Dragon Skull requires exactly 3 distinct cardInstanceIds in play',
      };
    }

    for (const cid of rawIds) {
      if (!owner.inPlay.some((c) => c.instanceId === cid)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${cid} is not in ${owner.id}'s play area`,
        };
      }
    }

    requestBatchCardRemovalWithShieldCheck(ctx, {
      playerId: owner.id,
      kind: 'SACRIFICE',
      cardInstanceIds: rawIds,
      reason: `CARD_37_${task.sourceCardInstanceId ?? 'SKULL'}`,
      onAllCompleteId: 'CARD_37_SKULL_REWARD',
      onAllCompletePayload: {
        ownerId: owner.id,
        source: `CARD_37_${task.sourceCardInstanceId ?? 'SKULL'}`,
      },
    });
    return { ok: true };
  });

  // #43 神仆雕像：BGA/重印版入场 +10 水晶（2012初印无）；激活按己方场上神仆数每张 +1 水晶（0神仆仍可合法激活）
  registry.register(43, {
    onSummon: (ctx, self) => {
      if (ctx.config.useBgaBalanceErrata) {
        changeCrystals(ctx, self.ownerId!, 10, `CARD_43_SUMMON_${self.instanceId}`);
      }
    },
    canActivate: () => true,
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const familiarCount = owner.inPlay.filter(
        (c) => getCardDefinition(c.cardId).category === 'FAMILIAR',
      ).length;
      if (familiarCount > 0) {
        changeCrystals(ctx, owner.id, familiarCount, `CARD_43_ACTIVATE_${self.instanceId}`);
      }
    },
  });

  // #44 死灵短剑：激活弃置手牌 1 张神仆或献祭场上 1 张神仆，获得 4 枚任意能量
  registry.register(44, {
    canActivate: (_ctx, player) =>
      player.hand.some((c) => getCardDefinition(c.cardId).category === 'FAMILIAR') ||
      player.inPlay.some((c) => getCardDefinition(c.cardId).category === 'FAMILIAR'),
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const handFamiliarIds = owner.hand
        .filter((c) => getCardDefinition(c.cardId).category === 'FAMILIAR')
        .map((c) => c.instanceId);
      const inPlayFamiliarIds = owner.inPlay
        .filter((c) => getCardDefinition(c.cardId).category === 'FAMILIAR')
        .map((c) => c.instanceId);

      ctx.pushInterrupt({
        type: 'CHOOSE_SACRIFICE_CARDS',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 44,
          count: 1,
          handFamiliarIds,
          inPlayFamiliarIds,
        },
        onResolveEffectId: 'CARD_44_NECROTIC_KRISS',
      });
    },
  });

  registerShieldContinuation('CARD_44_KRISS_GAIN_ENERGY', (c, p) => {
    c.pushInterrupt({
      type: 'CHOOSE_GAIN_ENERGY',
      targetPlayerId: p.ownerId as string,
      sourceCardInstanceId: p.sourceCardInstanceId as string | undefined,
      payload: {
        count: 4,
        target: 'RESERVE',
        source: `CARD_44_${(p.sourceCardInstanceId as string | undefined) ?? 'KRISS'}`,
      },
      onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
    });
  });

  interrupts.register('CARD_44_NECROTIC_KRISS', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const zone = choice.zone;
    const cardInstanceId = choice.cardInstanceId;

    if ((zone !== 'HAND' && zone !== 'IN_PLAY') || typeof cardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Necrotic Kriss requires choice.zone ("HAND" | "IN_PLAY") and cardInstanceId',
      };
    }

    if (zone === 'HAND') {
      const card = owner.hand.find((c) => c.instanceId === cardInstanceId);
      if (!card) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${cardInstanceId} is not in ${owner.id}'s hand`,
        };
      }
      if (getCardDefinition(card.cardId).category !== 'FAMILIAR') {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Necrotic Kriss can only discard a FAMILIAR card',
        };
      }
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: owner.id,
        kind: 'DISCARD_HAND',
        cardInstanceId: card.instanceId,
        faceUp: true,
        reason: `CARD_44_${task.sourceCardInstanceId ?? 'KRISS'}`,
        continuationId: 'CARD_44_KRISS_GAIN_ENERGY',
        continuationPayload: {
          ownerId: owner.id,
          sourceCardInstanceId: task.sourceCardInstanceId,
        },
      });
    } else {
      const card = owner.inPlay.find((c) => c.instanceId === cardInstanceId);
      if (!card) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${cardInstanceId} is not in ${owner.id}'s play area`,
        };
      }
      if (getCardDefinition(card.cardId).category !== 'FAMILIAR') {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Necrotic Kriss can only sacrifice a FAMILIAR card',
        };
      }
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: owner.id,
        kind: 'SACRIFICE',
        cardInstanceId: card.instanceId,
        reason: `CARD_44_${task.sourceCardInstanceId ?? 'KRISS'}`,
        continuationId: 'CARD_44_KRISS_GAIN_ENERGY',
        continuationPayload: {
          ownerId: owner.id,
          sourceCardInstanceId: task.sourceCardInstanceId,
        },
      });
    }
    return { ok: true };
  });

  // #45 西迪特魔灯：终局时个人储备区每残留 1 枚能量额外 +3 水晶（含魔典，不含水护符/坩埚）
  registry.register(45, {
    onEvent: {
      GAME_END_SCORING: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        const bonus = owner.reserve.length * 3;
        if (bonus > 0) {
          ctx.addEndGameBonus(owner.id, bonus, `CARD_45_${self.instanceId}`);
        }
      },
    },
  });

  // #46 乌尔姆的封印宝箱：终局时若己方场上没有任何神仆（手牌神仆不影响；诅咒之魂会破坏），获得 +20 水晶
  registry.register(46, {
    onEvent: {
      GAME_END_SCORING: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        const hasFamiliarInPlay = owner.inPlay.some(
          (c) => getCardDefinition(c.cardId).category === 'FAMILIAR',
        );
        if (!hasFamiliarInPlay) {
          ctx.addEndGameBonus(owner.id, 20, `CARD_46_${self.instanceId}`);
        }
      },
    },
  });

  // #48 拉格诺的吊坠：入场时己方场上每有 1 张其他魔器（不含自身，第二张计入第一张），获得 1 枚任意能量
  registry.register(48, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const otherItemCount = owner.inPlay.filter(
        (c) => c.instanceId !== self.instanceId && getCardDefinition(c.cardId).category === 'ITEM',
      ).length;
      if (otherItemCount > 0) {
        ctx.pushInterrupt({
          type: 'CHOOSE_GAIN_ENERGY',
          targetPlayerId: owner.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            count: otherItemCount,
            target: 'RESERVE',
            source: `CARD_48_${self.instanceId}`,
          },
          onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
        });
      }
    },
  });
}

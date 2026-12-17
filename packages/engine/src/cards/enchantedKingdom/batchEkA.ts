import { EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import type { CardScriptRegistry, InterruptHandlerRegistry } from '../../core/context';
import {
  canSpendEnergySlots,
  changeCrystals,
  changeSummoningGauge,
  checkAndPushReserveOverflow,
  ensureDrawPileHasAtLeast,
  gainEnergies,
  spendEnergySlotsToPool,
} from '../../core/resources';
import { requestCardRemovalWithShieldCheck } from '../../core/shieldOfZira';
import {
  allocateDeterministicId,
  getClockwisePlayerOrder,
  getPlayerById,
  hasActiveStaffOfWinterInWinter,
  isSpendableEnergyContainerCard,
  type PlayerState,
} from '../../core/state';

function getSpendableSlotsForHorn(player: PlayerState): EnergySourceSlot[] {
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
 * Batch EK-A（6 张）：储备容量修正、标准事件监听与基础激活
 * #51 阿戈斯之心、#52 丰饶号角、#56 梅索迪的魔灯、#57 艾奥里斯雕像、#59 伊奥的晶化器、#67 阿戈斯之鹰
 */
export function registerBatchEkACards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #51 阿戈斯之心：每回合限 1 次在激活己方力量牌时暂存 1 土于本牌；轮末移入个人储备区并校验溢出
  registry.register(51, {
    shouldTriggerEvent: {
      CARD_ACTIVATED: (ctx, self, ev) => {
        if (ev.playerId !== self.ownerId) return false;
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.turnFlags.heartOfArgosTriggeredIds.includes(self.instanceId)) return false;
        return self.storedEnergies.length < 1;
      },
      ROUND_END: (_ctx, self) => self.storedEnergies.length > 0,
    },
    onEvent: {
      CARD_ACTIVATED: (ctx, self, ev) => {
        if (ev.playerId !== self.ownerId) return;
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.turnFlags.heartOfArgosTriggeredIds.includes(self.instanceId)) return;
        if (self.storedEnergies.length >= 1) return;

        owner.turnFlags.heartOfArgosTriggeredIds.push(self.instanceId);
        gainEnergies(ctx, owner.id, ['earth'], 'CARD_CONTAINER', `CARD_51_${self.instanceId}`, {
          targetCardInstanceId: self.instanceId,
          checkOverflow: false,
        });
      },
      ROUND_END: (ctx, self) => {
        if (self.storedEnergies.length === 0) return;
        const owner = getPlayerById(ctx.state, self.ownerId!);
        const moving = [...self.storedEnergies];
        self.storedEnergies = [];
        owner.reserve.push(...moving);

        ctx.events.push({
          type: 'ENERGY_LOST',
          playerId: owner.id,
          energies: moving,
          from: 'CARD_CONTAINER',
          sourceCardInstanceId: self.instanceId,
          reason: `CARD_51_RELEASE_${self.instanceId}`,
        });
        ctx.events.push({
          type: 'ENERGY_GAINED',
          playerId: owner.id,
          energies: moving,
          target: 'RESERVE',
          source: `CARD_51_RELEASE_${self.instanceId}`,
        });
        checkAndPushReserveOverflow(ctx, owner.id);
      },
    },
  });

  // #52 丰饶号角：轮末若有可用能量则强制弃 1 枚；若弃置土能量则 +5 水晶
  // 注意：shouldTriggerEvent 保持为 true，以便与 #51 阿戈斯之心 同处 ROUND_END 时由玩家决定先后顺序
  registry.register(52, {
    onEvent: {
      ROUND_END: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        const spendable = getSpendableSlotsForHorn(owner);
        if (spendable.length === 0) return;

        // 若所有可用能量源完全同色且同来源（例如仅储备区全是土），直接自动弃置减少繁琐点击
        const first = spendable[0]!;
        const allIdentical = spendable.every(
          (s) =>
            s.source === first.source &&
            s.element === first.element &&
            (s.source === 'RESERVE' ||
              (first.source === 'CARD' && s.cardInstanceId === first.cardInstanceId)),
        );
        if (allIdentical) {
          spendEnergySlotsToPool(ctx, owner.id, [first], `CARD_52_${self.instanceId}`);
          if (
            first.element === 'earth' ||
            (first.source === 'RESERVE' && hasActiveStaffOfWinterInWinter(ctx.state, owner))
          ) {
            changeCrystals(ctx, owner.id, 5, `CARD_52_${self.instanceId}`);
          }
          return;
        }

        ctx.pushInterrupt({
          type: 'CHOOSE_CARD_MODE_OR_OPTION',
          targetPlayerId: owner.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 52,
          },
          onResolveEffectId: 'CARD_52_HORN_OF_PLENTY',
        });
      },
    },
  });

  interrupts.register('CARD_52_HORN_OF_PLENTY', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const parsed = EnergySourceSlotSchema.safeParse(choice.slot);
    if (!parsed.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Horn of Plenty requires choice.slot: EnergySourceSlot',
      };
    }
    const check = canSpendEnergySlots(owner, [parsed.data]);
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
      [parsed.data],
      `CARD_52_${task.sourceCardInstanceId ?? 'HORN'}`,
    );
    if (
      parsed.data.element === 'earth' ||
      (parsed.data.source === 'RESERVE' && hasActiveStaffOfWinterInWinter(ctx.state, owner))
    ) {
      changeCrystals(ctx, owner.id, 5, `CARD_52_${task.sourceCardInstanceId ?? 'HORN'}`);
    }
    return { ok: true };
  });

  // #56 梅索迪的魔灯：不可免费入场（flags 控制）、储备上限 -1、轮末 +3 水晶
  registry.register(56, {
    modifyReserveCapacityOffset: () => -1,
    onEvent: {
      ROUND_END: (ctx, self) => {
        changeCrystals(ctx, self.ownerId!, 3, `CARD_56_${self.instanceId}`);
      },
    },
  });

  // #57 艾奥里斯雕像：储备上限 -1；每次换季二选一：得 1 任意能量 或 +2 水晶并私密看牌库顶 1 张
  registry.register(57, {
    modifyReserveCapacityOffset: () => -1,
    onEvent: {
      SEASON_CHANGED: (ctx, self) => {
        ctx.pushInterrupt({
          type: 'CHOOSE_CARD_MODE_OR_OPTION',
          targetPlayerId: self.ownerId!,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 57,
          },
          onResolveEffectId: 'CARD_57_STATUE_OF_EOLIS',
        });
      },
    },
  });

  interrupts.register('CARD_57_STATUE_OF_EOLIS', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const mode = choice.mode;
    const sourceId = task.sourceCardInstanceId ?? 'EOLIS';

    if (mode === 'GAIN_ENERGY') {
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: owner.id,
        sourceCardInstanceId: task.sourceCardInstanceId,
        payload: {
          count: 1,
          target: 'RESERVE',
          source: `CARD_57_${sourceId}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
      return { ok: true };
    }

    if (mode === 'CRYSTALS_AND_PEEK') {
      changeCrystals(ctx, owner.id, 2, `CARD_57_${sourceId}`);
      ensureDrawPileHasAtLeast(ctx, 1);
      const topCard = ctx.state.drawPile[ctx.state.drawPile.length - 1];
      if (topCard) {
        ctx.markUndoUnsafe();
        const peekId = allocateDeterministicId(ctx.state, 'PEEK_57');
        const peekSource = `CARD_57_${sourceId}_${peekId}`;
        const entry = { cardInstanceId: topCard.instanceId, cardId: topCard.cardId };
        owner.privatePeek = {
          source: peekSource,
          title: '艾奥里斯雕像：检视牌库顶 1 张牌',
          cards: [entry],
        };
        ctx.events.push({
          type: 'PRIVATE_PEEK_CARDS',
          viewerId: owner.id,
          source: peekSource,
          cardCount: 1,
          cards: [entry],
        });
      }
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Statue of Eolis requires choice.mode to be GAIN_ENERGY or CRYSTALS_AND_PEEK',
    };
  });

  // #59 伊奥的晶化器：若本回合借由本牌执行过晶化，轮末 +2 水晶并清零标记（每张每轮限 1 次）
  registry.register(59, {
    shouldTriggerEvent: {
      ROUND_END: (_ctx, self) => self.metadata?.ioTriggeredThisRound === true,
    },
    onEvent: {
      ROUND_END: (ctx, self) => {
        if (self.metadata?.ioTriggeredThisRound === true) {
          delete self.metadata.ioTriggeredThisRound;
          changeCrystals(ctx, self.ownerId!, 2, `CARD_59_${self.instanceId}`);
        }
      },
    },
  });

  // #67 阿戈斯之鹰：入场 +10 水晶、召唤等级 +1；激活：每位对手召唤等级 -1 且 +6 水晶，再经齐拉之盾献祭自身
  registry.register(67, {
    onSummon: (ctx, self) => {
      changeCrystals(ctx, self.ownerId!, 10, `CARD_67_SUMMON_${self.instanceId}`);
      changeSummoningGauge(ctx, self.ownerId!, 1, `CARD_67_SUMMON_${self.instanceId}`);
    },
    onActivate: (ctx, self) => {
      const ownerId = self.ownerId!;
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === ownerId);
      const opponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== ownerId,
      );
      for (const opp of opponents) {
        changeSummoningGauge(ctx, opp.id, -1, `CARD_67_ACTIVATE_${self.instanceId}`);
        changeCrystals(ctx, opp.id, 6, `CARD_67_ACTIVATE_${self.instanceId}`);
      }
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: ownerId,
        kind: 'SACRIFICE',
        cardInstanceId: self.instanceId,
        reason: 'ACTIVATE_CARD_67',
      });
    },
  });
}

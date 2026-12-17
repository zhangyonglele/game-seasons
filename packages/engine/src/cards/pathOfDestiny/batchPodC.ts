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
  changeCrystals,
  changeSummoningGauge,
  drawCardFromDeck,
  ensureDrawPileHasAtLeast,
  moveCardToDiscard,
} from '../../core/resources';
import { registerShieldContinuation } from '../../core/shieldOfZira';
import {
  getClockwisePlayerOrder,
  getPlayerById,
  type CardInstance,
} from '../../core/state';

function triggerNextServantOfRagfieldPlayer(
  ctx: ActionContext,
  queue: string[],
  sourceCardInstanceId: string,
): void {
  if (queue.length === 0) return;
  const [nextPlayerId, ...rest] = queue;
  if (!nextPlayerId) return;

  const drawn = drawCardFromDeck(ctx);
  if (!drawn) return;

  if (rest.length > 0) {
    prependContinuations(ctx, [
      {
        id: 'CARD_86_SERVANT_NEXT',
        payload: { queue: rest, sourceCardInstanceId },
      },
    ]);
  }

  ctx.pushInterrupt({
    type: 'CHOOSE_CARD_MODE_OR_OPTION',
    targetPlayerId: nextPlayerId,
    sourceCardInstanceId,
    payload: {
      cardId: 86,
      revealedCards: [drawn],
    },
    onResolveEffectId: 'CARD_86_SERVANT_DECISION',
  });
}

/**
 * Batch POD-C（5 张）：拟态献祭、牌库顶检视、陷阱牢笼、全员抽牌与公共召唤区
 * #83 阿鲁斯的拟态、#84 食肉藤蔓、#85 乌尔姆心灵牢笼、#86 拉格菲尔德之仆、#89 先知奥图斯
 */
export function registerBatchPodCCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #83 阿鲁斯的拟态：入场必须弃 1 手牌或献祭 1 场上牌（含自身），然后 +12 水晶（支持齐拉之盾）
  registerShieldContinuation('CARD_83_GAIN_12_CRYSTALS', (ctx, payload) => {
    const ownerId = payload.ownerId as string;
    const sourceId = (payload.sourceId as string | undefined) ?? 'card_83';
    changeCrystals(ctx, ownerId, 12, `CARD_83_${sourceId}`);
  });

  registry.register(83, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      if (owner.hand.length + owner.inPlay.length === 0) return;

      ctx.pushInterrupt({
        type: 'CHOOSE_DISCARD_HAND_CARD',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          reason: `CARD_83_${self.instanceId}`,
          allowSacrificeInPlay: true,
          continuationId: 'CARD_83_GAIN_12_CRYSTALS',
          continuationPayload: {
            ownerId: owner.id,
            sourceId: self.instanceId,
          },
        },
        onResolveEffectId: 'CORE_CHOOSE_DISCARD_HAND_CARD',
      });
    },
  });

  // #84 食肉藤蔓：轮末若储备 0 能量（不含独立容器），看牌库顶 1 张：放回顶，或入手且召唤等级 -1（已满不可降）
  registry.register(84, {
    shouldTriggerEvent: {
      ROUND_END: (ctx, self) => getPlayerById(ctx.state, self.ownerId!).reserve.length === 0,
    },
    onEvent: {
      ROUND_END: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.reserve.length > 0) return;
        ensureDrawPileHasAtLeast(ctx, 1);
        const topCard = drawCardFromDeck(ctx);
        if (!topCard) return;

        const canDrawToHand = owner.summoningGauge - 1 >= owner.inPlay.length;
        ctx.pushInterrupt({
          type: 'CHOOSE_CARD_MODE_OR_OPTION',
          targetPlayerId: owner.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 84,
            revealedCards: [topCard],
            canDrawToHand,
          },
          onResolveEffectId: 'CARD_84_CARNIVORA',
        });
      },
    },
  });

  interrupts.register('CARD_84_CARNIVORA', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const topCard = revealed[0];
    if (!topCard) return { ok: true };

    const action = choice.action;
    if (action === 'PUT_BACK') {
      topCard.ownerId = null;
      topCard.isTapped = false;
      ctx.state.drawPile.push(topCard);
      return { ok: true };
    }

    if (action === 'TAKE_TO_HAND') {
      if (owner.summoningGauge - 1 < owner.inPlay.length) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Cannot reduce summoning gauge below current in-play card count',
        };
      }
      changeSummoningGauge(ctx, owner.id, -1, `CARD_84_${task.sourceCardInstanceId ?? 'CARNIVORA'}`);
      addCardToHand(ctx, owner.id, topCard, `CARD_84_${task.sourceCardInstanceId ?? 'CARNIVORA'}`, {
        emitDrawEvent: true,
        kept: true,
      });
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Carnivora Strombosea requires choice.action to be PUT_BACK or TAKE_TO_HAND',
    };
  });

  // #85 乌尔姆心灵牢笼：入场携带 1 枚陷阱标记（拦截逻辑由 core/urmianTrap.ts 全局处理）
  registry.register(85, {
    onSummon: (_ctx, self) => {
      self.metadata = {
        ...(self.metadata ?? {}),
        hasTrapToken: true,
      };
    },
    onLeavePlay: (_ctx, self) => {
      if (self.metadata) {
        delete self.metadata.hasTrapToken;
      }
    },
  });

  // #86 拉格菲尔德之仆：从召唤者起顺时针所有水晶 >= 10 的玩家抽 1 牌，选入手或弃置并召唤等级 +1
  registerEngineContinuation('CARD_86_SERVANT_NEXT', (ctx, payload) => {
    const queue = (payload.queue as string[] | undefined) ?? [];
    const sourceId = (payload.sourceCardInstanceId as string | undefined) ?? 'card_86';
    triggerNextServantOfRagfieldPlayer(ctx, queue, sourceId);
  });

  registry.register(86, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const clockwiseEligible = getClockwisePlayerOrder(ctx.state, ownerIdx)
        .filter((p) => p.crystals >= 10)
        .map((p) => p.id);
      if (clockwiseEligible.length === 0) return;

      triggerNextServantOfRagfieldPlayer(ctx, clockwiseEligible, self.instanceId);
    },
  });

  interrupts.register('CARD_86_SERVANT_DECISION', (ctx, task, choice) => {
    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const card = revealed[0];
    if (!card) return { ok: true };

    const action = choice.action;
    const sourceId = task.sourceCardInstanceId ?? 'SERVANT';
    if (action === 'KEEP') {
      addCardToHand(ctx, task.targetPlayerId, card, `CARD_86_${sourceId}`, {
        emitDrawEvent: true,
        kept: true,
      });
      return { ok: true };
    }
    if (action === 'DISCARD_FOR_GAUGE') {
      moveCardToDiscard(ctx, card, task.targetPlayerId, false, `CARD_86_${sourceId}`);
      changeSummoningGauge(ctx, task.targetPlayerId, 1, `CARD_86_${sourceId}`);
      return { ok: true };
    }
    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Servant of Ragfield requires choice.action to be KEEP or DISCARD_FOR_GAUGE',
    };
  });

  // #89 先知奥图斯：入场抽玩家数张牌正面置于公共召唤区；离场将残余牌移入弃牌堆
  registry.register(89, {
    onSummon: (ctx, self) => {
      const drawn: CardInstance[] = [];
      for (let i = 0; i < ctx.state.players.length; i++) {
        const card = drawCardFromDeck(ctx);
        if (card) {
          card.ownerId = null;
          card.isTapped = false;
          drawn.push(card);
        }
      }
      if (drawn.length === 0) return;

      ctx.state.board.otusZone.push({
        sourceInstanceId: self.instanceId,
        ownerId: self.ownerId!,
        cards: drawn,
      });
      ctx.events.push({
        type: 'OTUS_ZONE_UPDATED',
        sourceInstanceId: self.instanceId,
        cards: drawn.map((c) => ({ cardInstanceId: c.instanceId, cardId: c.cardId })),
      });
    },
    onLeavePlay: (ctx, self) => {
      const idx = ctx.state.board.otusZone.findIndex(
        (e) => e.sourceInstanceId === self.instanceId,
      );
      if (idx === -1) return;
      const [entry] = ctx.state.board.otusZone.splice(idx, 1);
      if (entry) {
        for (const card of entry.cards) {
          moveCardToDiscard(ctx, card, entry.ownerId, true, `CARD_89_LEFT_PLAY_${self.instanceId}`);
        }
        ctx.events.push({
          type: 'OTUS_ZONE_UPDATED',
          sourceInstanceId: self.instanceId,
          cards: [],
        });
      }
    },
  });
}

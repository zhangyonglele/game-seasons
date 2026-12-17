import { getCardDefinition } from '@seasons/game-data';
import { SummonPaymentPlanSchema, type SummonPaymentPlan } from '@seasons/protocol';
import type {
  CardScriptRegistry,
  InterruptHandlerRegistry,
  RuleContext,
} from '../../core/context';
import {
  computeSummonCost,
  executeSummonPayment,
  resolveSummonPayment,
} from '../../core/cost';
import { drainPendingTriggers } from '../../core/eventBus';
import { checkAndPushReserveOverflow } from '../../core/resources';
import {
  getClockwisePlayerOrder,
  getPlayerById,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type PlayerState,
} from '../../core/state';

function canAffordMimicTarget(
  ctx: RuleContext,
  summoner: PlayerState,
  targetCard: CardInstance,
): boolean {
  const computed = computeSummonCost(ctx, summoner, targetCard, 'HAND', undefined, {
    skipNatureSpirit: true,
    skipOpponentTaxes: true,
  });
  if (computed.isDynamicElementChoice) {
    const spendableCount =
      summoner.reserve.length +
      summoner.inPlay
        .filter((c) => isSpendableEnergyContainerCard(c, ctx.state))
        .reduce((sum, c) => sum + c.storedEnergies.length, 0);
    return spendableCount >= 1;
  }
  return resolveSummonPayment(summoner, computed, undefined, ctx.state).ok;
}

/**
 * 枚举 #68 篡位者渡鸦 当前可拟态的对手魔器候选列表（供引擎、UI 与 RandomBot 复用）。
 */
export function getEligibleRavenTargets(
  ctx: RuleContext,
  summoner: PlayerState,
): Array<{ ownerId: string; card: CardInstance }> {
  const summonerIdx = ctx.state.players.findIndex((p) => p.id === summoner.id);
  const opponents = getClockwisePlayerOrder(ctx.state, summonerIdx).filter(
    (p) => p.id !== summoner.id,
  );
  const results: Array<{ ownerId: string; card: CardInstance }> = [];
  for (const opp of opponents) {
    for (const card of opp.inPlay) {
      const def = getCardDefinition(card.cardId);
      if (def.category !== 'ITEM' || def.flags?.isReplicaTokenCard) continue;
      if (!canAffordMimicTarget(ctx, summoner, card)) continue;
      results.push({ ownerId: opp.id, card });
    }
  }
  return results;
}

/**
 * Batch EK-D（3 张）：三大架构核心牌
 * #63 齐拉之盾、#64 坚定之骰、#68 篡位者渡鸦
 */
export function registerBatchEkDCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #63 齐拉之盾：常时替代护盾（核心逻辑由 core/shieldOfZira.ts 全局接管）
  registry.register(63, {});

  // #64 坚定之骰：常时回合前置跳过季节骰（核心逻辑由 reducer.ts + CORE_CHOOSE_STEADFAST_DIE_OPTION 接管）
  registry.register(64, {});

  // #68 篡位者渡鸦：入场选择对手 1 魔器并额外支付其召唤费，永久获得其效果（不含声望分、保留神仆类别），原卡离场自毁
  registry.register(68, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const targets = getEligibleRavenTargets(ctx, owner);
      if (targets.length === 0) {
        // 无合法可付魔器目标时允许仅付 1 火入场成为白板 2 分神仆
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_RAVEN_TARGET',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 68,
          candidates: targets.map((t) => ({
            ownerId: t.ownerId,
            cardInstanceId: t.card.instanceId,
            cardId: t.card.cardId,
          })),
        },
        onResolveEffectId: 'CARD_68_RAVEN_USURPER',
      });
    },
  });

  interrupts.register('CARD_68_RAVEN_USURPER', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const raven = owner.inPlay.find((c) => c.instanceId === task.sourceCardInstanceId);
    if (!raven) return { ok: true };

    const targetCardInstanceId = choice.targetCardInstanceId;
    if (typeof targetCardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Raven the Usurper requires choice.targetCardInstanceId: string',
      };
    }

    let targetOwnerId: string | null = null;
    let targetCard: CardInstance | null = null;
    for (const p of ctx.state.players) {
      if (p.id === owner.id) continue;
      const found = p.inPlay.find((c) => c.instanceId === targetCardInstanceId);
      if (found) {
        targetOwnerId = p.id;
        targetCard = found;
        break;
      }
    }

    if (
      !targetCard ||
      !targetOwnerId ||
      getCardDefinition(targetCard.cardId).category !== 'ITEM' ||
      getCardDefinition(targetCard.cardId).flags?.isReplicaTokenCard
    ) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Target ${targetCardInstanceId} is not a valid opponent magic item in play`,
      };
    }

    let payment: SummonPaymentPlan | undefined;
    if (choice.payment !== undefined) {
      const parsed = SummonPaymentPlanSchema.safeParse(choice.payment);
      if (!parsed.success) {
        return {
          ok: false,
          errorCode: 'INVALID_PAYMENT',
          message: 'Invalid payment plan for Raven the Usurper',
        };
      }
      payment = parsed.data;
    }

    const computed = computeSummonCost(
      ctx,
      owner,
      targetCard,
      'HAND',
      payment?.chosenElements,
      { skipNatureSpirit: true, skipOpponentTaxes: true },
    );

    if (computed.isDynamicElementChoice) {
      const chosen = payment?.chosenElements ?? [];
      if (chosen.length < 1 || chosen.length > 4 || new Set(chosen).size !== chosen.length) {
        return {
          ok: false,
          errorCode: 'INVALID_PAYMENT',
          message: 'Mimicking Elemental Amulet requires 1 to 4 distinct chosenElements',
        };
      }
    }

    const paymentRes = resolveSummonPayment(owner, computed, payment, ctx.state);
    if (!paymentRes.ok) {
      return {
        ok: false,
        errorCode: paymentRes.errorCode,
        message: paymentRes.message,
      };
    }

    executeSummonPayment(ctx, owner.id, computed, paymentRes.energySlots, targetCard.cardId);

    raven.metadata = {
      ...(raven.metadata ?? {}),
      mimickedInstanceId: targetCard.instanceId,
      mimickedCardId: targetCard.cardId,
    };

    ctx.events.push({
      type: 'RAVEN_MIMIC_BOUND',
      playerId: owner.id,
      ravenInstanceId: raven.instanceId,
      targetOwnerId,
      targetInstanceId: targetCard.instanceId,
      targetCardId: targetCard.cardId,
    });

    // 立即触发被拟态魔器的入场效果（如奥拉夫雕像 +20 水晶、水之护符选 4 能量等）
    ctx.getCardScript(targetCard.cardId).onSummon?.(
      ctx,
      raven,
      payment as Record<string, unknown> | undefined,
    );
    checkAndPushReserveOverflow(ctx, owner.id);
    drainPendingTriggers(ctx);
    return { ok: true };
  });
}

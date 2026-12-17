import { getCardDefinition } from '@seasons/game-data';
import type { ActionContext } from './context';
import { drainPendingTriggers } from './eventBus';
import {
  addCardToHand,
  checkAndPushReserveOverflow,
  moveCardToDiscard,
} from './resources';
import {
  registerShieldContinuation,
  requestCardRemovalWithShieldCheck,
} from './shieldOfZira';
import {
  getEffectiveCardId,
  getEnergyStockpileLimit,
  getPlayerById,
  type CardInstance,
} from './state';
import { enterPlayWithUrmianTrapCheck } from './urmianTrap';

interface DependentRavenEntry {
  ownerId: string;
  ravenInstanceId: string;
}

function processDependentRavensQueue(
  ctx: ActionContext,
  queue: DependentRavenEntry[],
): void {
  if (queue.length === 0) return;
  const [first, ...rest] = queue;
  if (!first) return;
  registerCardActionsShieldContinuations();
  requestCardRemovalWithShieldCheck(ctx, {
    playerId: first.ownerId,
    kind: 'SACRIFICE',
    cardInstanceId: first.ravenInstanceId,
    reason: 'RAVEN_TARGET_LEFT_PLAY',
    continuationId: 'CORE_RAVEN_SELF_DESTRUCT_AFTER',
    continuationPayload: {
      ownerId: first.ownerId,
      ravenInstanceId: first.ravenInstanceId,
      remainingRavens: rest,
    },
  });
}

/**
 * 当场上任意卡牌离场（献祭/回手/转移控制权）时，串行触发绑定该卡牌的 #68 篡位者渡鸦自毁检查。
 * 串行队列确保同玩家拥有多只绑定渡鸦与 1 张齐拉之盾时，每次询问均基于实时场上齐拉之盾。
 * 若渡鸦持有者使用 #63 齐拉之盾替代自毁，渡鸦保留在场但失去拟态标记，蜕变为白板 2 分神仆。
 */
export function notifyCardLeftPlay(ctx: ActionContext, departedCardInstanceId: string): void {
  const dependentRavens: DependentRavenEntry[] = [];
  for (const player of ctx.state.players) {
    for (const card of player.inPlay) {
      if (
        card.cardId === 68 &&
        card.metadata?.mimickedInstanceId === departedCardInstanceId
      ) {
        dependentRavens.push({ ownerId: player.id, ravenInstanceId: card.instanceId });
      }
      // #87 阿戈斯缠绕草：若被锁死的目标神仆离场，清理锁死指向
      if (
        card.cardId === 87 &&
        card.metadata?.deadboltedTargetInstanceId === departedCardInstanceId
      ) {
        delete card.metadata.deadboltedTargetInstanceId;
        delete card.metadata.deadboltedTargetOwnerId;
        ctx.events.push({
          type: 'DEADBOLT_CLEARED',
          sourceCardInstanceId: card.instanceId,
          targetCardInstanceId: departedCardInstanceId,
          reason: 'TARGET_LEFT_PLAY',
        });
      }
    }
  }

  processDependentRavensQueue(ctx, dependentRavens);
}

let ravenContinuationRegistered = false;

/**
 * 在引擎启动注册阶段预先注册卡牌通用齐拉之盾续体，避免进程重启恢复快照时丢失续体。
 */
export function registerCardActionsShieldContinuations(): void {
  if (ravenContinuationRegistered) return;
  ravenContinuationRegistered = true;
  registerShieldContinuation('CORE_RAVEN_SELF_DESTRUCT_AFTER', (ctx, payload, result) => {
    const ownerId = payload.ownerId as string;
    const ravenInstanceId = payload.ravenInstanceId as string;
    const remainingRavens = (payload.remainingRavens as DependentRavenEntry[] | undefined) ?? [];

    if (result.replacedByShield) {
      const owner = getPlayerById(ctx.state, ownerId);
      const raven = owner.inPlay.find((c) => c.instanceId === ravenInstanceId);
      if (raven) {
        // 若渡鸦曾拟态独立容器魔器，清空其存储能量并返还公共池
        if (raven.storedEnergies.length > 0) {
          const returning = [...raven.storedEnergies];
          raven.storedEnergies = [];
          if (ctx.state.config.finiteEnergyPool) {
            const limit = getEnergyStockpileLimit(ctx.state.config);
            for (const el of returning) {
              ctx.state.energyStockpile[el] = Math.min(limit, ctx.state.energyStockpile[el] + 1);
            }
          }
          ctx.events.push({
            type: 'ENERGY_LOST',
            playerId: ownerId,
            energies: returning,
            from: 'CARD_CONTAINER',
            sourceCardInstanceId: raven.instanceId,
            reason: 'RAVEN_MIMIC_CLEARED',
          });
        }

        if (raven.metadata) {
          delete raven.metadata.mimickedInstanceId;
          delete raven.metadata.mimickedCardId;
          delete raven.metadata.ioTriggeredThisRound;
        }

        ctx.events.push({
          type: 'RAVEN_MIMIC_CLEARED',
          playerId: ownerId,
          ravenInstanceId: raven.instanceId,
          reason: 'TARGET_LEFT_PLAY_SAVED_BY_SHIELD',
        });

        // 若渡鸦此前拟态 #18 附魔魔典，失去拟态后立即校验储备上限溢出
        checkAndPushReserveOverflow(ctx, ownerId);
      }
    }

    if (remainingRavens.length > 0) {
      processDependentRavensQueue(ctx, remainingRavens);
    }
  });
}

/**
 * 献祭玩家场上的指定卡牌：
 * 1. 从 inPlay 移除
 * 2. 触发 onLeavePlay('SACRIFICE')
 * 3. 送入弃牌堆（自动清空并返还独立容器能量至公共池）
 * 4. 派发 CARD_SACRIFICED 并检查储备区上限与依赖该牌的 #68 篡位者渡鸦
 */
export function sacrificeCardInPlay(
  ctx: ActionContext,
  playerId: string,
  cardInstanceId: string,
  reason: string,
): CardInstance | null {
  const player = getPlayerById(ctx.state, playerId);
  const idx = player.inPlay.findIndex((c) => c.instanceId === cardInstanceId);
  if (idx === -1) return null;

  const [card] = player.inPlay.splice(idx, 1);
  if (!card) return null;

  ctx.getCardScript(getEffectiveCardId(card)).onLeavePlay?.(ctx, card, 'SACRIFICE');

  ctx.events.push({
    type: 'CARD_SACRIFICED',
    playerId,
    cardInstanceId: card.instanceId,
    cardId: card.cardId,
    reason,
  });

  // 清除渡鸦拟态、当轮转换器、陷阱与锁死元数据，避免重新抽到/复活时残留
  if (card.metadata) {
    delete card.metadata.mimickedInstanceId;
    delete card.metadata.mimickedCardId;
    delete card.metadata.ioTriggeredThisRound;
    delete card.metadata.hasTrapToken;
    delete card.metadata.deadboltedTargetInstanceId;
    delete card.metadata.deadboltedTargetOwnerId;
  }

  moveCardToDiscard(ctx, card, playerId, true, reason);
  checkAndPushReserveOverflow(ctx, playerId);
  notifyCardLeftPlay(ctx, card.instanceId);
  return card;
}

/**
 * 将玩家场上的指定卡牌弹回手牌（如 #17 长颈阿姆苏格、#54 赛琳娜的法典）：
 * 1. 从 inPlay 移除
 * 2. 触发 onLeavePlay('BOUNCE')
 * 3. 清空并返还该牌上的独立容器能量
 * 4. 重置横置状态并经 addCardToHand 放回手牌（自动触发 EK_06 阿戈斯之拥）
 * 5. 检查储备区上限与依赖该牌的 #68 篡位者渡鸦
 */
export function bounceCardToHand(
  ctx: ActionContext,
  playerId: string,
  cardInstanceId: string,
  source: string,
): CardInstance | null {
  const player = getPlayerById(ctx.state, playerId);
  const idx = player.inPlay.findIndex((c) => c.instanceId === cardInstanceId);
  if (idx === -1) return null;

  const [card] = player.inPlay.splice(idx, 1);
  if (!card) return null;

  ctx.getCardScript(getEffectiveCardId(card)).onLeavePlay?.(ctx, card, 'BOUNCE');

  if (card.storedEnergies.length > 0) {
    const returning = [...card.storedEnergies];
    card.storedEnergies = [];
    if (ctx.state.config.finiteEnergyPool) {
      const limit = getEnergyStockpileLimit(ctx.state.config);
      for (const el of returning) {
        ctx.state.energyStockpile[el] = Math.min(limit, ctx.state.energyStockpile[el] + 1);
      }
    }
    ctx.events.push({
      type: 'ENERGY_LOST',
      playerId,
      energies: returning,
      from: 'CARD_CONTAINER',
      sourceCardInstanceId: card.instanceId,
      reason: `BOUNCE_CLEAR_${source}`,
    });
  }

  if (card.metadata) {
    delete card.metadata.mimickedInstanceId;
    delete card.metadata.mimickedCardId;
    delete card.metadata.ioTriggeredThisRound;
    delete card.metadata.hasTrapToken;
    delete card.metadata.deadboltedTargetInstanceId;
    delete card.metadata.deadboltedTargetOwnerId;
  }

  // 扩展 2 #999 复制体铁律：永不可回手、永不进弃牌堆，被弹回时直接移出游戏
  if (getCardDefinition(card.cardId).flags?.isReplicaTokenCard) {
    card.ownerId = null;
    card.isTapped = false;
    ctx.events.push({
      type: 'CARD_REMOVED_FROM_GAME',
      playerId,
      cardInstanceId: card.instanceId,
      cardId: card.cardId,
      reason: `REPLICA_BOUNCED_${source}`,
    });
    checkAndPushReserveOverflow(ctx, playerId);
    notifyCardLeftPlay(ctx, card.instanceId);
    return card;
  }

  ctx.events.push({
    type: 'CARD_BOUNCED',
    playerId,
    cardInstanceId: card.instanceId,
    cardId: card.cardId,
    source,
  });

  addCardToHand(ctx, playerId, card, source);
  checkAndPushReserveOverflow(ctx, playerId);
  notifyCardLeftPlay(ctx, card.instanceId);
  return card;
}

/**
 * 通过卡牌效果免费召唤入场（source = 'FREE_EFFECT'，如 #09 圣杯 / #24 梦境药水 / #34 水晶球 / #77 永恒圣杯）：
 * - 拦截 #56 梅索迪的魔灯（flags.cannotEnterPlayViaOtherCards === true）
 * - 仍须满足 inPlay.length < summoningGauge（否则暗置弃置）
 * - 经过 #85 乌尔姆心灵牢笼陷阱拦截检查
 * - 跳过基础费用与对手奥术水蛭税
 * - 不触发 #06 春神权杖、#30 杨格的遗忘花瓶、#72 熔岩之核
 * - 正常触发目标卡自身的 onSummon（支持 #09 套娃拉出 #09）
 */
export function summonCardByFreeEffect(
  ctx: ActionContext,
  playerId: string,
  card: CardInstance,
  reason: string,
): boolean {
  const def = getCardDefinition(card.cardId);
  if (def.flags?.cannotEnterPlayViaOtherCards) {
    moveCardToDiscard(ctx, card, playerId, false, `${reason}_CANNOT_FREE_SUMMON`);
    return false;
  }

  const player = getPlayerById(ctx.state, playerId);
  if (player.inPlay.length >= player.summoningGauge) {
    moveCardToDiscard(ctx, card, playerId, false, `${reason}_GAUGE_FULL`);
    return false;
  }

  return enterPlayWithUrmianTrapCheck(ctx, playerId, card, {
    source: 'FREE_EFFECT',
    summonPayload: { freeEffect: true },
    reason,
  });
}

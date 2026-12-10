import { FINITE_ENERGY_STOCKPILE_PER_ELEMENT } from '@seasons/game-data';
import type { ActionContext } from './context';
import { drainPendingTriggers } from './eventBus';
import { checkAndPushReserveOverflow, moveCardToDiscard } from './resources';
import { getPlayerById, type CardInstance } from './state';

/**
 * 献祭玩家场上的指定卡牌：
 * 1. 从 inPlay 移除
 * 2. 触发 onLeavePlay('SACRIFICE')
 * 3. 送入弃牌堆（自动清空并返还独立容器能量至公共池）
 * 4. 派发 CARD_SACRIFICED 并检查储备区上限（如附魔魔典离场导致上限降回 7）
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

  ctx.getCardScript(card.cardId).onLeavePlay?.(ctx, card, 'SACRIFICE');

  ctx.events.push({
    type: 'CARD_SACRIFICED',
    playerId,
    cardInstanceId: card.instanceId,
    cardId: card.cardId,
    reason,
  });

  moveCardToDiscard(ctx, card, playerId, true, reason);
  checkAndPushReserveOverflow(ctx, playerId);
  return card;
}

/**
 * 将玩家场上的指定卡牌弹回手牌（如 #17 长颈阿姆苏格）：
 * 1. 从 inPlay 移除
 * 2. 触发 onLeavePlay('BOUNCE')
 * 3. 清空并返还该牌上的独立容器能量（#04 水之护符 / #35 贪婪坩埚）
 * 4. 重置横置状态并放回手牌
 * 5. 检查储备区上限（若弹回 #18 附魔魔典导致上限从 10 降回 7，立刻触发溢出弃置）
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

  ctx.getCardScript(card.cardId).onLeavePlay?.(ctx, card, 'BOUNCE');

  if (card.storedEnergies.length > 0) {
    const returning = [...card.storedEnergies];
    card.storedEnergies = [];
    if (ctx.state.config.finiteEnergyPool) {
      for (const el of returning) {
        ctx.state.energyStockpile[el] = Math.min(
          FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
          ctx.state.energyStockpile[el] + 1,
        );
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

  card.isTapped = false;
  card.ownerId = playerId;
  player.hand.push(card);

  ctx.events.push({
    type: 'CARD_BOUNCED',
    playerId,
    cardInstanceId: card.instanceId,
    cardId: card.cardId,
    source,
  });

  checkAndPushReserveOverflow(ctx, playerId);
  return card;
}

/**
 * 通过卡牌效果免费召唤入场（source = 'FREE_EFFECT'，如 #09 圣杯 / #24 梦境药水 / #34 水晶球）：
 * - 仍须满足 inPlay.length < summoningGauge（否则暗置弃置）
 * - 跳过基础费用与对手奥术水蛭税
 * - 不触发 #06 春神权杖、#30 杨格的遗忘花瓶
 * - 正常触发目标卡自身的 onSummon（支持 #09 套娃拉出 #09）
 */
export function summonCardByFreeEffect(
  ctx: ActionContext,
  playerId: string,
  card: CardInstance,
  reason: string,
): boolean {
  const player = getPlayerById(ctx.state, playerId);
  if (player.inPlay.length >= player.summoningGauge) {
    moveCardToDiscard(ctx, card, playerId, false, `${reason}_GAUGE_FULL`);
    return false;
  }

  card.ownerId = playerId;
  card.isTapped = false;
  player.inPlay.push(card);

  ctx.events.push({
    type: 'CARD_SUMMONED',
    playerId,
    cardInstanceId: card.instanceId,
    cardId: card.cardId,
    source: 'FREE_EFFECT',
  });

  const playerIdx = ctx.state.players.findIndex((p) => p.id === playerId);
  ctx.enqueueEvent(
    'CARD_SUMMONED',
    {
      playerId,
      cardInstanceId: card.instanceId,
      cardId: card.cardId,
      source: 'FREE_EFFECT',
    },
    playerIdx,
  );

  ctx.getCardScript(card.cardId).onSummon?.(ctx, card, { freeEffect: true });
  drainPendingTriggers(ctx);
  return true;
}

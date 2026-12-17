import type { ActionContext, InterruptHandlerRegistry } from './context';
import { defaultInterruptRegistry } from './context';
import { drainPendingTriggers } from './eventBus';
import {
  changeCrystals,
  checkAndPushReserveOverflow,
  moveCardToDiscard,
} from './resources';
import {
  getAvailableShieldsOfZira,
  registerShieldContinuation,
  requestCardRemovalWithShieldCheck,
} from './shieldOfZira';
import {
  getClockwisePlayerOrder,
  getEffectiveCardId,
  getPlayerById,
  isCardSilenced,
  type CardInstance,
  type GameState,
} from './state';
import { sacrificeCardInPlay } from './cardActions';

export interface UrmianSummonContext {
  source: 'HAND' | 'FREE_EFFECT' | 'REPLICA';
  summonPayload?: Record<string, unknown>;
  reason?: string;
}

/**
 * 查找全场第一个带有陷阱标记且未被沉默的 #85 乌尔姆心灵牢笼（从召唤者起顺时针扫描）。
 */
export function findActiveUrmianTrap(
  state: GameState,
  summonerId: string,
): { ownerId: string; cage: CardInstance } | null {
  const startIdx = Math.max(
    0,
    state.players.findIndex((p) => p.id === summonerId),
  );
  const clockwise = getClockwisePlayerOrder(state, startIdx);
  for (const player of clockwise) {
    for (const card of player.inPlay) {
      if (card.metadata?.hasTrapToken === true && !isCardSilenced(state, card)) {
        return { ownerId: player.id, cage: card };
      }
    }
  }
  return null;
}

/**
 * 最终将卡牌置入战场并触发 CARD_SUMMONED 与 onSummon。
 */
export function finalizeCardEnterPlay(
  ctx: ActionContext,
  summonerId: string,
  card: CardInstance,
  summonContext: UrmianSummonContext,
): boolean {
  const summoner = getPlayerById(ctx.state, summonerId);
  if (summoner.inPlay.length >= summoner.summoningGauge) {
    moveCardToDiscard(
      ctx,
      card,
      summonerId,
      false,
      `${summonContext.reason ?? 'SUMMON'}_GAUGE_FULL`,
    );
    return false;
  }

  card.ownerId = summonerId;
  card.isTapped = false;
  summoner.inPlay.push(card);

  const eventSource = summonContext.source === 'HAND' ? 'HAND' : 'FREE_EFFECT';
  ctx.events.push({
    type: 'CARD_SUMMONED',
    playerId: summonerId,
    cardInstanceId: card.instanceId,
    cardId: card.cardId,
    source: eventSource,
  });

  const summonerIdx = ctx.state.players.findIndex((p) => p.id === summonerId);
  ctx.enqueueEvent(
    'CARD_SUMMONED',
    {
      playerId: summonerId,
      cardInstanceId: card.instanceId,
      cardId: card.cardId,
      source: eventSource,
    },
    summonerIdx,
  );

  if (summonContext.source !== 'REPLICA') {
    ctx.getCardScript(card.cardId).onSummon?.(ctx, card, summonContext.summonPayload);
  }
  checkAndPushReserveOverflow(ctx, summonerId);
  drainPendingTriggers(ctx);
  return true;
}

/**
 * 全局入场前陷阱拦截入口（#85 乌尔姆心灵牢笼）：
 * - 若全场无活跃陷阱标记，直接同步置入战场（零开销直通）；
 * - 若存在陷阱标记，暂停并压入 RESOLVE_URMIAN_TRAP，由召唤者二选一：
 *   A. 放弃本次召唤并弃置该牌（已付费用不退，可由齐拉之盾替代）；
 *   B. 献祭己方场上另 1 张牌（可由齐拉之盾替代），随后继续本次召唤。
 */
export function enterPlayWithUrmianTrapCheck(
  ctx: ActionContext,
  summonerId: string,
  card: CardInstance,
  summonContext: UrmianSummonContext,
): boolean {
  registerUrmianTrapHandlers();
  const found = findActiveUrmianTrap(ctx.state, summonerId);
  if (!found) {
    return finalizeCardEnterPlay(ctx, summonerId, card, summonContext);
  }

  const summoner = getPlayerById(ctx.state, summonerId);
  ctx.pushInterrupt({
    type: 'RESOLVE_URMIAN_TRAP',
    targetPlayerId: summonerId,
    sourceCardInstanceId: found.cage.instanceId,
    payload: {
      cageCardInstanceId: found.cage.instanceId,
      cageOwnerId: found.ownerId,
      incomingCard: card,
      summonContext,
      canSacrificeOther: summoner.inPlay.length > 0,
      inPlayCardIds: summoner.inPlay.map((c) => c.instanceId),
    },
    onResolveEffectId: 'CORE_RESOLVE_URMIAN_TRAP',
  });
  return true;
}

let urmianHandlersRegistered = false;

export function registerUrmianTrapHandlers(
  registry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  if (urmianHandlersRegistered) return;
  urmianHandlersRegistered = true;

  registerShieldContinuation('CORE_URMIAN_TRAP_CONTINUE_SUMMON', (ctx, payload) => {
    const summonerId = payload.summonerId as string;
    const incomingCard = payload.incomingCard as CardInstance;
    const summonContext = payload.summonContext as UrmianSummonContext;
    enterPlayWithUrmianTrapCheck(ctx, summonerId, incomingCard, summonContext);
  });

  // 选项 A 若被 #63 齐拉之盾替代：献祭盾 + 10 水晶，原拟召唤牌继续入场
  registry.register('CORE_URMIAN_TRAP_SHIELD_INCOMING', (ctx, task, choice) => {
    const useShieldInstanceId = choice.useShieldInstanceId;
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const incomingCard = task.payload.incomingCard as CardInstance;
    const summonContext = task.payload.summonContext as UrmianSummonContext;

    if (useShieldInstanceId === null || useShieldInstanceId === undefined) {
      moveCardToDiscard(ctx, incomingCard, player.id, true, 'CARD_85_URMIAN_TRAP');
      return { ok: true };
    }

    if (typeof useShieldInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'CONFIRM_SHIELD_OF_ZIRA expects choice.useShieldInstanceId: string | null',
      };
    }

    const availableIds = (task.payload.availableShieldIds as string[] | undefined) ?? [];
    if (!availableIds.includes(useShieldInstanceId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Shield of Zira ${useShieldInstanceId} is not available`,
      };
    }

    const shieldCard = player.inPlay.find(
      (c) =>
        c.instanceId === useShieldInstanceId &&
        getEffectiveCardId(c) === 63 &&
        !isCardSilenced(ctx.state, c),
    );
    if (!shieldCard) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Shield of Zira ${useShieldInstanceId} is no longer active in play`,
      };
    }

    sacrificeCardInPlay(ctx, player.id, shieldCard.instanceId, 'SHIELD_OF_ZIRA_FOR_CARD_85_URMIAN_TRAP');
    changeCrystals(ctx, player.id, 10, `CARD_63_${shieldCard.instanceId}`);
    ctx.events.push({
      type: 'SHIELD_OF_ZIRA_REPLACED',
      playerId: player.id,
      shieldInstanceId: shieldCard.instanceId,
      savedCardInstanceId: incomingCard.instanceId,
      savedKind: 'HAND',
      reason: 'CARD_85_URMIAN_TRAP',
    });

    enterPlayWithUrmianTrapCheck(ctx, player.id, incomingCard, summonContext);
    return { ok: true };
  });

  registry.register('CORE_RESOLVE_URMIAN_TRAP', (ctx, task, choice) => {
    const summoner = getPlayerById(ctx.state, task.targetPlayerId);
    const cageOwnerId = task.payload.cageOwnerId as string;
    const cageCardInstanceId = task.payload.cageCardInstanceId as string;
    const incomingCard = task.payload.incomingCard as CardInstance;
    const summonContext = task.payload.summonContext as UrmianSummonContext;
    const action = choice.action;

    if (action !== 'DISCARD_INCOMING' && action !== 'SACRIFICE_IN_PLAY') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'RESOLVE_URMIAN_TRAP requires choice.action to be DISCARD_INCOMING or SACRIFICE_IN_PLAY',
      };
    }

    // 校验选项 B 合法性后再移除陷阱标记
    let sacrificeCardInstanceId: string | undefined;
    if (action === 'SACRIFICE_IN_PLAY') {
      if (summoner.inPlay.length === 0) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'No card in play to sacrifice for Urmian Psychic Cage',
        };
      }
      if (
        typeof choice.sacrificeCardInstanceId !== 'string' ||
        !summoner.inPlay.some((c) => c.instanceId === choice.sacrificeCardInstanceId)
      ) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'SACRIFICE_IN_PLAY requires a valid sacrificeCardInstanceId in play',
        };
      }
      sacrificeCardInstanceId = choice.sacrificeCardInstanceId;
    }

    // 立即移除陷阱标记（无论选 A 还是选 B）
    const cageOwner = ctx.state.players.find((p) => p.id === cageOwnerId);
    const cageCard = cageOwner?.inPlay.find((c) => c.instanceId === cageCardInstanceId);
    if (cageCard?.metadata) {
      cageCard.metadata.hasTrapToken = false;
    }

    ctx.events.push({
      type: 'URMIAN_TRAP_TRIGGERED',
      cageOwnerId,
      cageCardInstanceId,
      victimPlayerId: summoner.id,
      incomingCardInstanceId: incomingCard.instanceId,
      incomingCardId: incomingCard.cardId,
      action,
    });

    if (action === 'DISCARD_INCOMING') {
      const shields = getAvailableShieldsOfZira(summoner, undefined, ctx.state);
      if (shields.length > 0) {
        ctx.pushInterrupt({
          type: 'CONFIRM_SHIELD_OF_ZIRA',
          targetPlayerId: summoner.id,
          payload: {
            kind: 'DISCARD_HAND',
            cardInstanceId: incomingCard.instanceId,
            cardId: incomingCard.cardId,
            reason: 'CARD_85_URMIAN_TRAP',
            faceUp: true,
            availableShieldIds: shields.map((s) => s.instanceId),
            incomingCard,
            summonContext,
          },
          onResolveEffectId: 'CORE_URMIAN_TRAP_SHIELD_INCOMING',
        });
      } else {
        moveCardToDiscard(ctx, incomingCard, summoner.id, true, 'CARD_85_URMIAN_TRAP');
      }
      return { ok: true };
    }

    // action === 'SACRIFICE_IN_PLAY'
    requestCardRemovalWithShieldCheck(ctx, {
      playerId: summoner.id,
      kind: 'SACRIFICE',
      cardInstanceId: sacrificeCardInstanceId!,
      reason: 'CARD_85_URMIAN_TRAP',
      continuationId: 'CORE_URMIAN_TRAP_CONTINUE_SUMMON',
      continuationPayload: {
        summonerId: summoner.id,
        incomingCard,
        summonContext,
      },
    });
    return { ok: true };
  });
}

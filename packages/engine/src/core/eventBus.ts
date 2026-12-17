import type {
  ActionContext,
  CardActivatedEventPayload,
  CardSummonedEventPayload,
  SeasonChangedEventPayload,
} from './context';
import {
  getClockwisePlayerOrder,
  getEffectiveCardId,
  getPlayerById,
  isCardSilenced,
  type CardInstance,
  type PendingTriggerEntry,
  type TriggerEventType,
} from './state';

/**
 * 判断某张场上常时牌是否匹配指定事件（具备对应监听器，未被锁死沉默，非自身入场，且通过可选前置过滤）。
 */
function matchesEventListener(
  ctx: ActionContext,
  card: CardInstance,
  eventType: TriggerEventType,
  eventPayload: Record<string, unknown>,
): boolean {
  if (isCardSilenced(ctx.state, card)) return false;
  const script = ctx.getCardScript(getEffectiveCardId(card));
  if (!script.onEvent?.[eventType]) return false;

  // 防止刚召唤入场的常时牌触发自身入场事件（如 #06 春神权杖、#30 杨格的遗忘花瓶）
  if (
    eventType === 'CARD_SUMMONED' &&
    eventPayload.cardInstanceId === card.instanceId
  ) {
    return false;
  }

  const predicate = script.shouldTriggerEvent;
  if (!predicate) return true;

  switch (eventType) {
    case 'CARD_SUMMONED':
      return (
        predicate.CARD_SUMMONED?.(
          ctx,
          card,
          eventPayload as unknown as CardSummonedEventPayload,
        ) ?? true
      );
    case 'CARD_ACTIVATED':
      return (
        predicate.CARD_ACTIVATED?.(
          ctx,
          card,
          eventPayload as unknown as CardActivatedEventPayload,
        ) ?? true
      );
    case 'ROUND_END':
      return predicate.ROUND_END?.(ctx, card) ?? true;
    case 'SEASON_CHANGED':
      return (
        predicate.SEASON_CHANGED?.(
          ctx,
          card,
          eventPayload as unknown as SeasonChangedEventPayload,
        ) ?? true
      );
    case 'GAME_END_SCORING':
      return predicate.GAME_END_SCORING?.(ctx, card) ?? true;
  }
}

/**
 * 收集某事件在所有玩家场上的常时监听牌（按顺时针顺序排入 pendingTriggers 队列）。
 */
export function enqueueEventListeners(
  ctx: ActionContext,
  eventType: TriggerEventType,
  eventPayload: Record<string, unknown>,
  startPlayerIndex?: number,
): void {
  const startIdx = startPlayerIndex ?? ctx.state.firstPlayerIndex;
  const clockwisePlayers = getClockwisePlayerOrder(ctx.state, startIdx);

  const entries: PendingTriggerEntry[] = [];
  for (const player of clockwisePlayers) {
    const listeningCardIds: string[] = [];
    for (const card of player.inPlay) {
      if (!matchesEventListener(ctx, card, eventType, eventPayload)) continue;
      listeningCardIds.push(card.instanceId);
    }

    if (listeningCardIds.length > 0) {
      entries.push({
        eventType,
        playerId: player.id,
        cardInstanceIds: listeningCardIds,
        eventPayload,
      });
    }
  }

  if (entries.length > 0) {
    // 嵌套事件应先于外层剩余队列执行，因此插在队列头部保持 LIFO 嵌套 + 内部顺时针
    ctx.state.pendingTriggers.unshift(...entries);
  }
}

/**
 * 执行单张卡牌对指定事件的监听器。
 */
export function executeSingleCardEventListener(
  ctx: ActionContext,
  playerId: string,
  cardInstanceId: string,
  eventType: TriggerEventType,
  eventPayload: Record<string, unknown>,
): void {
  const player = getPlayerById(ctx.state, playerId);
  const card: CardInstance | undefined = player.inPlay.find(
    (c) => c.instanceId === cardInstanceId,
  );
  // 若该牌在前面结算过程中已离场（被献祭/弹回）或被锁死沉默，跳过
  if (!card || isCardSilenced(ctx.state, card)) return;

  const script = ctx.getCardScript(getEffectiveCardId(card));
  switch (eventType) {
    case 'CARD_SUMMONED':
      script.onEvent?.CARD_SUMMONED?.(
        ctx,
        card,
        eventPayload as unknown as CardSummonedEventPayload,
      );
      break;
    case 'CARD_ACTIVATED':
      script.onEvent?.CARD_ACTIVATED?.(
        ctx,
        card,
        eventPayload as unknown as CardActivatedEventPayload,
      );
      break;
    case 'ROUND_END':
      script.onEvent?.ROUND_END?.(ctx, card);
      break;
    case 'SEASON_CHANGED':
      script.onEvent?.SEASON_CHANGED?.(
        ctx,
        card,
        eventPayload as unknown as SeasonChangedEventPayload,
      );
      break;
    case 'GAME_END_SCORING':
      script.onEvent?.GAME_END_SCORING?.(ctx, card);
      break;
  }
}

/**
 * 持续推进 pendingTriggers 队列，直到队列为空或有任意触发压入中断栈。
 * 当同一玩家对同一事件有 >= 2 张仍在场的常时牌同时触发时，自动压入 RESOLVE_SIMULTANEOUS_TRIGGERS 中断，
 * 由该玩家自行决定结算顺序。
 */
export function drainPendingTriggers(ctx: ActionContext): void {
  while (ctx.state.interruptStack.length === 0 && ctx.state.pendingTriggers.length > 0) {
    const entry = ctx.state.pendingTriggers.shift()!;
    const player = getPlayerById(ctx.state, entry.playerId);

    // 过滤仍在场上的卡牌
    const stillInPlayCards = entry.cardInstanceIds
      .map((id) => player.inPlay.find((c) => c.instanceId === id))
      .filter((c): c is CardInstance => c !== undefined);
    if (stillInPlayCards.length === 0) {
      continue;
    }

    const stillInPlayIds = stillInPlayCards.map((c) => c.instanceId);
    const allSameCardId = stillInPlayCards.every(
      (c) => getEffectiveCardId(c) === getEffectiveCardId(stillInPlayCards[0]!),
    );

    // 同一玩家若只有 1 张监听牌、全为同名卡（结算顺序无差异），或处于无需人工排序的 GAME_END_SCORING，直接依次结算
    if (stillInPlayIds.length === 1 || allSameCardId || entry.eventType === 'GAME_END_SCORING') {
      for (const cid of stillInPlayIds) {
        executeSingleCardEventListener(ctx, entry.playerId, cid, entry.eventType, entry.eventPayload);
        if (ctx.state.interruptStack.length > 0) {
          // 若当前牌触发了中断，将剩余牌放回队头等待中断结束后继续
          const remainingIdx = stillInPlayIds.indexOf(cid) + 1;
          const remaining = stillInPlayIds.slice(remainingIdx);
          if (remaining.length > 0) {
            ctx.state.pendingTriggers.unshift({
              ...entry,
              cardInstanceIds: remaining,
            });
          }
          return;
        }
      }
      continue;
    }

    // 同一玩家有 2+ 张同时触发的常时牌：压入 RESOLVE_SIMULTANEOUS_TRIGGERS 让玩家自选下一张结算
    ctx.pushInterrupt({
      type: 'RESOLVE_SIMULTANEOUS_TRIGGERS',
      targetPlayerId: entry.playerId,
      payload: {
        eventType: entry.eventType,
        remainingCardInstanceIds: stillInPlayIds,
        eventPayload: entry.eventPayload,
      },
      onResolveEffectId: 'CORE_RESOLVE_SIMULTANEOUS_TRIGGERS',
    });
    return;
  }
}

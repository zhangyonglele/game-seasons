import type { ActionContext, InterruptHandlerRegistry } from './context';
import { defaultInterruptRegistry } from './context';
import { changeCrystals, moveCardToDiscard } from './resources';
import {
  getEffectiveCardId,
  getPlayerById,
  isCardSilenced,
  type CardInstance,
  type GameState,
  type PlayerState,
} from './state';
import { sacrificeCardInPlay } from './cardActions';

export type ShieldRemovalKind = 'SACRIFICE' | 'DISCARD_HAND';

export interface ShieldRemovalContinuationResult {
  replacedByShield: boolean;
  shieldInstanceId?: string;
}

export type ShieldContinuationHandler = (
  ctx: ActionContext,
  payload: Record<string, unknown>,
  result: ShieldRemovalContinuationResult,
) => void;

const shieldContinuations = new Map<string, ShieldContinuationHandler>();

export function registerShieldContinuation(
  id: string,
  handler: ShieldContinuationHandler,
): void {
  shieldContinuations.set(id, handler);
}

/**
 * 查找玩家场上所有可用于替代弃牌/献祭的 #63 齐拉之盾（含渡鸦拟态 #63）。
 * 严禁使用即将被献祭的同一张齐拉之盾（或同批次待献祭的齐拉之盾）替代自己或同批目标。
 */
export function getAvailableShieldsOfZira(
  player: PlayerState,
  excludeCardInstanceIds?: string | Iterable<string>,
  state?: GameState,
): CardInstance[] {
  const excluded = new Set<string>();
  if (typeof excludeCardInstanceIds === 'string') {
    excluded.add(excludeCardInstanceIds);
  } else if (excludeCardInstanceIds) {
    for (const id of excludeCardInstanceIds) excluded.add(id);
  }
  return player.inPlay.filter(
    (c) =>
      getEffectiveCardId(c) === 63 &&
      !excluded.has(c.instanceId) &&
      (!state || !isCardSilenced(state, c)),
  );
}

export interface ShieldRemovalRequest {
  playerId: string;
  kind: ShieldRemovalKind;
  cardInstanceId: string;
  reason: string;
  /** 仅 DISCARD_HAND 时控制弃牌是否明置（默认 false） */
  faceUp?: boolean;
  /** 跳过齐拉之盾询问（用于齐拉之盾自身替代献祭，防无限套娃） */
  bypassShield?: boolean;
  /** 额外排除不可用于本次替代的齐拉之盾实例 ID（例如同批次待献祭的其他牌） */
  excludeShieldInstanceIds?: string[];
  /** 可选续体 ID（移除完成或被盾替代后继续执行） */
  continuationId?: string;
  /** 透传给续体的可序列化数据 */
  continuationPayload?: Record<string, unknown>;
}

function executeDirectRemoval(
  ctx: ActionContext,
  playerId: string,
  kind: ShieldRemovalKind,
  cardInstanceId: string,
  reason: string,
  faceUp: boolean,
): void {
  if (kind === 'SACRIFICE') {
    sacrificeCardInPlay(ctx, playerId, cardInstanceId, reason);
    return;
  }
  const player = getPlayerById(ctx.state, playerId);
  const idx = player.hand.findIndex((c) => c.instanceId === cardInstanceId);
  if (idx === -1) return;
  const [card] = player.hand.splice(idx, 1);
  if (card) {
    moveCardToDiscard(ctx, card, playerId, faceUp, reason);
  }
}

function invokeContinuation(
  ctx: ActionContext,
  continuationId: string | undefined,
  continuationPayload: Record<string, unknown> | undefined,
  result: ShieldRemovalContinuationResult,
): void {
  if (!continuationId) return;
  const handler = shieldContinuations.get(continuationId);
  if (handler) {
    handler(ctx, continuationPayload ?? {}, result);
  }
}

/**
 * 统一弃手牌/献祭场上牌替代检查入口（#63 齐拉之盾架构级钩子）：
 * - 当玩家场上无可用齐拉之盾（包括所有基础版对局）时：零开销同步直通，不压栈、不改变事件时序。
 * - 当玩家场上有可用齐拉之盾时：压入 CONFIRM_SHIELD_OF_ZIRA 中断，待选择后执行原移除或献祭盾+10水晶，并恢复续体。
 */
export function requestCardRemovalWithShieldCheck(
  ctx: ActionContext,
  req: ShieldRemovalRequest,
): 'RESOLVED' | 'PENDING' {
  const player = getPlayerById(ctx.state, req.playerId);
  const targetCard =
    req.kind === 'SACRIFICE'
      ? player.inPlay.find((c) => c.instanceId === req.cardInstanceId)
      : player.hand.find((c) => c.instanceId === req.cardInstanceId);

  if (!targetCard) {
    invokeContinuation(ctx, req.continuationId, req.continuationPayload, {
      replacedByShield: false,
    });
    return 'RESOLVED';
  }

  const excludedShields = new Set<string>(req.excludeShieldInstanceIds ?? []);
  if (req.kind === 'SACRIFICE') {
    excludedShields.add(req.cardInstanceId);
  }
  const shields = req.bypassShield
    ? []
    : getAvailableShieldsOfZira(player, excludedShields, ctx.state);

  if (shields.length === 0) {
    executeDirectRemoval(
      ctx,
      req.playerId,
      req.kind,
      req.cardInstanceId,
      req.reason,
      req.faceUp ?? false,
    );
    invokeContinuation(ctx, req.continuationId, req.continuationPayload, {
      replacedByShield: false,
    });
    return 'RESOLVED';
  }

  ctx.pushInterrupt({
    type: 'CONFIRM_SHIELD_OF_ZIRA',
    targetPlayerId: req.playerId,
    payload: {
      kind: req.kind,
      cardInstanceId: req.cardInstanceId,
      cardId: targetCard.cardId,
      reason: req.reason,
      faceUp: req.faceUp ?? false,
      availableShieldIds: shields.map((s) => s.instanceId),
      continuationId: req.continuationId,
      continuationPayload: req.continuationPayload ?? {},
    },
    onResolveEffectId: 'CORE_CONFIRM_SHIELD_OF_ZIRA',
  });
  return 'PENDING';
}

/**
 * 批量弃手牌或批量献祭的串行齐拉之盾队列（服务 #37 龙之头骨、#65 时光护符等）。
 */
export function requestBatchCardRemovalWithShieldCheck(
  ctx: ActionContext,
  params: {
    playerId: string;
    kind: ShieldRemovalKind;
    cardInstanceIds: string[];
    reason: string;
    faceUp?: boolean;
    onAllCompleteId?: string;
    onAllCompletePayload?: Record<string, unknown>;
  },
): 'RESOLVED' | 'PENDING' {
  if (params.cardInstanceIds.length === 0) {
    invokeContinuation(ctx, params.onAllCompleteId, params.onAllCompletePayload, {
      replacedByShield: false,
    });
    return 'RESOLVED';
  }

  const [first, ...rest] = params.cardInstanceIds;
  return requestCardRemovalWithShieldCheck(ctx, {
    playerId: params.playerId,
    kind: params.kind,
    cardInstanceId: first!,
    reason: params.reason,
    faceUp: params.faceUp,
    excludeShieldInstanceIds: params.kind === 'SACRIFICE' ? params.cardInstanceIds : undefined,
    continuationId: 'CORE_BATCH_REMOVAL_NEXT',
    continuationPayload: {
      playerId: params.playerId,
      kind: params.kind,
      remainingCardInstanceIds: rest,
      reason: params.reason,
      faceUp: params.faceUp ?? false,
      onAllCompleteId: params.onAllCompleteId,
      onAllCompletePayload: params.onAllCompletePayload ?? {},
    },
  });
}

registerShieldContinuation('CORE_BATCH_REMOVAL_NEXT', (ctx, payload) => {
  const remaining = (payload.remainingCardInstanceIds as string[] | undefined) ?? [];
  const onAllCompleteId = payload.onAllCompleteId as string | undefined;
  const onAllCompletePayload = (payload.onAllCompletePayload as Record<string, unknown> | undefined) ?? {};
  if (remaining.length === 0) {
    invokeContinuation(ctx, onAllCompleteId, onAllCompletePayload, {
      replacedByShield: false,
    });
    return;
  }
  requestBatchCardRemovalWithShieldCheck(ctx, {
    playerId: payload.playerId as string,
    kind: payload.kind as ShieldRemovalKind,
    cardInstanceIds: remaining,
    reason: payload.reason as string,
    faceUp: Boolean(payload.faceUp),
    onAllCompleteId,
    onAllCompletePayload,
  });
});

export function registerShieldOfZiraInterruptHandler(
  registry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  registry.register('CORE_CONFIRM_SHIELD_OF_ZIRA', (ctx, task, choice) => {
    const useShieldInstanceId = choice.useShieldInstanceId;
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const kind = task.payload.kind as ShieldRemovalKind;
    const cardInstanceId = task.payload.cardInstanceId as string;
    const reason = (task.payload.reason as string | undefined) ?? 'SHIELD_REMOVAL';
    const faceUp = Boolean(task.payload.faceUp);
    const continuationId = task.payload.continuationId as string | undefined;
    const continuationPayload = (task.payload.continuationPayload as Record<string, unknown> | undefined) ?? {};

    if (useShieldInstanceId === null || useShieldInstanceId === undefined) {
      executeDirectRemoval(ctx, player.id, kind, cardInstanceId, reason, faceUp);
      invokeContinuation(ctx, continuationId, continuationPayload, {
        replacedByShield: false,
      });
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
        message: `Shield of Zira ${useShieldInstanceId} is not available for replacement`,
      };
    }

    const shieldCard = player.inPlay.find(
      (c) => c.instanceId === useShieldInstanceId && getEffectiveCardId(c) === 63,
    );
    if (!shieldCard) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Shield of Zira ${useShieldInstanceId} is no longer in play`,
      };
    }

    // 献祭齐拉之盾（不再触发二次盾替代）并立即获得 10 水晶
    sacrificeCardInPlay(ctx, player.id, shieldCard.instanceId, `SHIELD_OF_ZIRA_FOR_${reason}`);
    changeCrystals(ctx, player.id, 10, `CARD_63_${shieldCard.instanceId}`);
    ctx.events.push({
      type: 'SHIELD_OF_ZIRA_REPLACED',
      playerId: player.id,
      shieldInstanceId: shieldCard.instanceId,
      savedCardInstanceId: cardInstanceId,
      savedKind: kind === 'SACRIFICE' ? 'IN_PLAY' : 'HAND',
      reason,
    });

    invokeContinuation(ctx, continuationId, continuationPayload, {
      replacedByShield: true,
      shieldInstanceId: shieldCard.instanceId,
    });
    return { ok: true };
  });
}

registerShieldOfZiraInterruptHandler(defaultInterruptRegistry);

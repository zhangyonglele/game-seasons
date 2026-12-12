import type { ActionContext, EngineErrorCode, InterruptHandlerRegistry } from '../core/context';
import { defaultInterruptRegistry } from '../core/context';
import {
  changeCrystals,
  checkAndPushReserveOverflow,
  moveCardToDiscard,
  syncVisionOfDestinyDeck,
} from '../core/resources';
import { requestCardRemovalWithShieldCheck } from '../core/shieldOfZira';
import { getPlayerById } from '../core/state';

/**
 * EK_09 干旱：每年首次从冬/春向前跨入夏季（steps > 0 && fromMonth <= 6 && toMonth >= 7）时检查。
 * 若存在严格独占水晶第一名的玩家（平局豁免且本年不再触发），令其二选一：
 * 献祭场上 1 张牌，或永久储备上限 -1（无场上牌则强制 -1）。
 */
export function checkAndTriggerDroughtEnchantment(
  ctx: ActionContext,
  fromMonth: number,
  toMonth: number,
  steps = 1,
): void {
  if (ctx.state.board.activeEnchantmentId !== 'EK_09_DROUGHT') return;
  if (steps <= 0) return;
  if (ctx.state.board.pendingGameEndAfterRound) return;
  if (!(fromMonth <= 6 && toMonth >= 7)) return;

  const year = ctx.state.board.year;
  if (ctx.state.board.droughtTriggeredYears.includes(year)) return;

  // 无论是否平局，每年首次跨入夏季即消耗本年的干旱判定
  ctx.state.board.droughtTriggeredYears.push(year);

  let maxCrystals = -1;
  for (const p of ctx.state.players) {
    if (p.crystals > maxCrystals) maxCrystals = p.crystals;
  }
  const leaders = ctx.state.players.filter((p) => p.crystals === maxCrystals);
  // 严格独占水晶第一才触发；平局直接豁免且本年不再触发
  if (leaders.length !== 1) return;

  const leader = leaders[0]!;

  if (leader.inPlay.length === 0) {
    leader.permanentReservePenalty += 1;
    ctx.events.push({
      type: 'RESERVE_PENALTY_CHANGED',
      playerId: leader.id,
      permanentReservePenalty: leader.permanentReservePenalty,
      reason: 'EK_09_DROUGHT',
    });
    checkAndPushReserveOverflow(ctx, leader.id);
    return;
  }

  ctx.pushInterrupt({
    type: 'CHOOSE_CARD_MODE_OR_OPTION',
    targetPlayerId: leader.id,
    payload: {
      enchantmentId: 'EK_09_DROUGHT',
      inPlayCardIds: leader.inPlay.map((c) => c.instanceId),
    },
    onResolveEffectId: 'EK_09_DROUGHT_DECISION',
  });
}

/**
 * EK_10 命运视野：每回合结算季节骰后限 1 次，付 5 水晶弃置抽牌堆顶明置牌。
 */
export function executeVisionDiscardTop(
  ctx: ActionContext,
  playerId: string,
): { ok: true } | { ok: false; errorCode: EngineErrorCode; message: string } {
  if (ctx.state.board.activeEnchantmentId !== 'EK_10_VISION_OF_DESTINY') {
    return {
      ok: false,
      errorCode: 'CARD_CONDITION_NOT_MET',
      message: 'Vision of Destiny enchantment is not active',
    };
  }
  const player = getPlayerById(ctx.state, playerId);
  if (!player.turnFlags.mandatoryDieResolved) {
    return {
      ok: false,
      errorCode: 'CARD_CONDITION_NOT_MET',
      message: 'Must resolve season die before using Vision of Destiny action',
    };
  }
  if (player.turnFlags.visionDiscardUsedThisTurn) {
    return {
      ok: false,
      errorCode: 'CARD_CONDITION_NOT_MET',
      message: 'Vision of Destiny discard action already used this turn',
    };
  }
  if (player.crystals < 5) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_RESOURCES',
      message: `Vision of Destiny requires 5 crystals, have ${player.crystals}`,
    };
  }
  if (ctx.state.drawPile.length === 0) {
    syncVisionOfDestinyDeck(ctx);
  }
  if (ctx.state.drawPile.length === 0) {
    return {
      ok: false,
      errorCode: 'CARD_CONDITION_NOT_MET',
      message: 'No visible top card left in draw pile to discard',
    };
  }

  player.turnFlags.visionDiscardUsedThisTurn = true;
  changeCrystals(ctx, playerId, -5, 'EK_10_VISION_DISCARD_TOP');
  const topCard = ctx.state.drawPile.pop()!;
  moveCardToDiscard(ctx, topCard, playerId, true, 'EK_10_VISION_DISCARD_TOP');
  syncVisionOfDestinyDeck(ctx);
  ctx.markUndoUnsafe();
  return { ok: true };
}

export function registerEnchantmentInterruptHandlers(
  registry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  registry.register('EK_09_DROUGHT_DECISION', (ctx, task, choice) => {
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const mode = choice.mode;

    if (mode === 'REDUCE_RESERVE') {
      player.permanentReservePenalty += 1;
      ctx.events.push({
        type: 'RESERVE_PENALTY_CHANGED',
        playerId: player.id,
        permanentReservePenalty: player.permanentReservePenalty,
        reason: 'EK_09_DROUGHT',
      });
      checkAndPushReserveOverflow(ctx, player.id);
      return { ok: true };
    }

    if (mode === 'SACRIFICE_CARD') {
      const cardInstanceId = choice.cardInstanceId;
      if (typeof cardInstanceId !== 'string') {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Drought SACRIFICE_CARD requires choice.cardInstanceId: string',
        };
      }
      if (!player.inPlay.some((c) => c.instanceId === cardInstanceId)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${cardInstanceId} is not in ${player.id}'s play area`,
        };
      }
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: player.id,
        kind: 'SACRIFICE',
        cardInstanceId,
        reason: 'EK_09_DROUGHT',
      });
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Drought requires choice.mode to be REDUCE_RESERVE or SACRIFICE_CARD',
    };
  });
}

registerEnchantmentInterruptHandlers(defaultInterruptRegistry);

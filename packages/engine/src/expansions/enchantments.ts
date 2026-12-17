import { ELEMENTS_ORDER } from '@seasons/game-data';
import type { ActionContext, EngineErrorCode, InterruptHandlerRegistry } from '../core/context';
import { defaultInterruptRegistry } from '../core/context';
import { nextRandomInt } from '../core/prng';
import {
  changeCrystals,
  checkAndPushReserveOverflow,
  moveCardToDiscard,
  spendEnergySlotsToPool,
  syncVisionOfDestinyDeck,
} from '../core/resources';
import { requestCardRemovalWithShieldCheck } from '../core/shieldOfZira';
import {
  getClockwisePlayerOrder,
  getEffectiveCardId,
  getPlayerById,
  isCardSilenced,
  type CardInstance,
} from '../core/state';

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

/**
 * 扩展 2 轮末结界统一结算（POD_04 四季轮转 / POD_08 顺风）：
 * 在常规轮末牌结算完毕后、推进时间骰之前执行。
 */
export function executeRoundEndEnchantments(ctx: ActionContext): void {
  const activeId = ctx.state.board.activeEnchantmentId;
  const clockwise = getClockwisePlayerOrder(ctx.state, ctx.state.firstPlayerIndex);

  if (activeId === 'POD_04_SEASONS_TURN') {
    for (const player of clockwise) {
      const hasAllFour = ELEMENTS_ORDER.every((el) => player.reserve.includes(el));
      if (hasAllFour) {
        changeCrystals(ctx, player.id, 4, 'POD_04_SEASONS_TURN');
      }
    }
    return;
  }

  if (activeId === 'POD_08_TAILWIND') {
    const eligible = clockwise.filter((p) => p.reserve.includes('air'));
    for (let i = eligible.length - 1; i >= 0; i--) {
      const player = eligible[i]!;
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: player.id,
        payload: {
          enchantmentId: 'POD_08_TAILWIND',
        },
        onResolveEffectId: 'POD_08_TAILWIND_DECISION',
      });
    }
  }
}

/**
 * 扩展 2 POD_02 阿鲁斯的诡计：每次换年（含第 3 年终局）全体同步选 1 张手牌传给左手边玩家。
 * 0 张手牌豁免，仍接收右家传来的手牌。
 */
export function triggerArusCunningSchemes(ctx: ActionContext, reason: string): void {
  if (ctx.state.board.activeEnchantmentId !== 'POD_02_ARUS_CUNNING_SCHEMES') return;
  const clockwise = getClockwisePlayerOrder(ctx.state, ctx.state.firstPlayerIndex);
  const eligibleIds = clockwise.filter((p) => p.hand.length > 0).map((p) => p.id);
  if (eligibleIds.length === 0) return;

  const [firstId, ...restIds] = eligibleIds;
  ctx.pushInterrupt({
    type: 'CHOOSE_CARD_MODE_OR_OPTION',
    targetPlayerId: firstId!,
    payload: {
      enchantmentId: 'POD_02_ARUS_CUNNING_SCHEMES',
      reason,
      remainingPlayerIds: restIds,
      pendingSelections: {},
    },
    onResolveEffectId: 'POD_02_ARUS_PASS_CARD',
  });
}

/**
 * 扩展 2 POD_05 坠入虚空：常规换年时（不含时光之靴额外换年），未达水晶门槛者须献祭 1 张场上牌。
 * 第 1→2 年 15 水晶；第 2→3 年 30 水晶；第 3 年终局 50 水晶。
 */
export function triggerIntoTheVoid(ctx: ActionContext, yearTransition: 1 | 2 | 3): void {
  if (ctx.state.board.activeEnchantmentId !== 'POD_05_INTO_THE_VOID') return;
  if (ctx.state.board.voidTriggeredYears.includes(yearTransition)) return;
  ctx.state.board.voidTriggeredYears.push(yearTransition);

  const threshold = yearTransition === 1 ? 15 : yearTransition === 2 ? 30 : 50;
  const clockwise = getClockwisePlayerOrder(ctx.state, ctx.state.firstPlayerIndex);
  const victims = clockwise.filter((p) => p.crystals < threshold && p.inPlay.length > 0);

  for (let i = victims.length - 1; i >= 0; i--) {
    const victim = victims[i]!;
    ctx.pushInterrupt({
      type: 'OPPONENT_SACRIFICE_CARD',
      targetPlayerId: victim.id,
      payload: {
        enchantmentId: 'POD_05_INTO_THE_VOID',
        threshold,
        yearTransition,
      },
      onResolveEffectId: 'POD_05_INTO_THE_VOID_SACRIFICE',
    });
  }
}

/**
 * 扩展 2 #76 科洛夫日晷：轮末推进时间骰前，若场上牌数多于任意一名对手，可重掷未被选中的时间骰。
 */
export function triggerDialOfColofReroll(ctx: ActionContext): void {
  if (!ctx.state.board.unpickedDieId) return;
  const clockwise = getClockwisePlayerOrder(ctx.state, ctx.state.firstPlayerIndex);
  const eligibleCopies: Array<{ playerId: string; cardInstanceId: string }> = [];

  for (const player of clockwise) {
    const hasMoreThanAnyOpp = ctx.state.players.some(
      (opp) => opp.id !== player.id && player.inPlay.length > opp.inPlay.length,
    );
    if (!hasMoreThanAnyOpp) continue;
    for (const card of player.inPlay) {
      if (getEffectiveCardId(card) === 76 && !isCardSilenced(ctx.state, card)) {
        eligibleCopies.push({ playerId: player.id, cardInstanceId: card.instanceId });
      }
    }
  }

  for (let i = eligibleCopies.length - 1; i >= 0; i--) {
    const entry = eligibleCopies[i]!;
    ctx.pushInterrupt({
      type: 'CHOOSE_CARD_MODE_OR_OPTION',
      targetPlayerId: entry.playerId,
      sourceCardInstanceId: entry.cardInstanceId,
      payload: {
        cardId: 76,
        unpickedDieId: ctx.state.board.unpickedDieId,
      },
      onResolveEffectId: 'CARD_76_COLOF_REROLL',
    });
  }
}

/**
 * 扩展 2 #82 时计指环：季节指示物单次/单轮净向前推进 >= 3 格时，每位持有未沉默 #82 的玩家二选一：+4 水晶 或 +1 任意能量。
 */
export function triggerChronoRingForAllPlayers(ctx: ActionContext): void {
  const clockwise = getClockwisePlayerOrder(ctx.state, ctx.state.firstPlayerIndex);
  const triggers: Array<{ playerId: string; cardInstanceId: string }> = [];
  for (const player of clockwise) {
    for (const card of player.inPlay) {
      if (getEffectiveCardId(card) === 82 && !isCardSilenced(ctx.state, card)) {
        triggers.push({ playerId: player.id, cardInstanceId: card.instanceId });
      }
    }
  }

  for (let i = triggers.length - 1; i >= 0; i--) {
    const entry = triggers[i]!;
    ctx.pushInterrupt({
      type: 'CHOOSE_CARD_MODE_OR_OPTION',
      targetPlayerId: entry.playerId,
      sourceCardInstanceId: entry.cardInstanceId,
      payload: {
        cardId: 82,
      },
      onResolveEffectId: 'CARD_82_CHRONO_RING',
    });
  }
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

  // POD_02 阿鲁斯的诡计：全体同步选 1 手牌传左家
  registry.register('POD_02_ARUS_PASS_CARD', (ctx, task, choice) => {
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const cardInstanceId = choice.cardInstanceId;
    if (typeof cardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: "Arus's Cunning Schemes requires choice.cardInstanceId: string",
      };
    }
    if (!player.hand.some((c) => c.instanceId === cardInstanceId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${cardInstanceId} is not in ${player.id}'s hand`,
      };
    }

    const pendingSelections: Record<string, string> = {
      ...((task.payload.pendingSelections as Record<string, string> | undefined) ?? {}),
      [player.id]: cardInstanceId,
    };
    const remaining = (task.payload.remainingPlayerIds as string[] | undefined) ?? [];
    const reason = (task.payload.reason as string | undefined) ?? 'YEAR_CHANGE';

    if (remaining.length > 0) {
      const [nextId, ...rest] = remaining;
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: nextId!,
        payload: {
          enchantmentId: 'POD_02_ARUS_CUNNING_SCHEMES',
          reason,
          remainingPlayerIds: rest,
          pendingSelections,
        },
        onResolveEffectId: 'POD_02_ARUS_PASS_CARD',
      });
      return { ok: true };
    }

    // 全体均已选定：同步取出并传递给左手边玩家 (i + 1) % n
    const toDeliver: Array<{ toPlayerId: string; card: CardInstance }> = [];
    const n = ctx.state.players.length;
    for (let i = 0; i < n; i++) {
      const fromPlayer = ctx.state.players[i]!;
      const chosenId = pendingSelections[fromPlayer.id];
      if (!chosenId) continue;
      const idx = fromPlayer.hand.findIndex((c) => c.instanceId === chosenId);
      if (idx === -1) continue;
      const [card] = fromPlayer.hand.splice(idx, 1);
      if (card) {
        const toPlayer = ctx.state.players[(i + 1) % n]!;
        toDeliver.push({ toPlayerId: toPlayer.id, card });
      }
    }

    for (const item of toDeliver) {
      const recipient = getPlayerById(ctx.state, item.toPlayerId);
      item.card.ownerId = recipient.id;
      item.card.isTapped = false;
      recipient.hand.push(item.card);
      ctx.events.push({
        type: 'CARD_DRAWN',
        playerId: recipient.id,
        cardInstanceId: item.card.instanceId,
        cardId: item.card.cardId,
        kept: true,
        source: `POD_02_ARUS_PASS_${reason}`,
      });
    }
    ctx.markUndoUnsafe();
    return { ok: true };
  });

  // POD_05 坠入虚空：未达水晶门槛者献祭 1 张场上牌
  registry.register('POD_05_INTO_THE_VOID_SACRIFICE', (ctx, task, choice) => {
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    if (player.inPlay.length === 0) return { ok: true };

    const cardInstanceId = choice.cardInstanceId;
    if (typeof cardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Into the Void requires choice.cardInstanceId: string',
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
      reason: 'POD_05_INTO_THE_VOID',
    });
    return { ok: true };
  });

  // POD_08 顺风：轮末可选弃 1 风能量 +4 水晶
  registry.register('POD_08_TAILWIND_DECISION', (ctx, task, choice) => {
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const discardAir = choice.discardAir;
    if (typeof discardAir !== 'boolean') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Tailwind requires choice.discardAir: boolean',
      };
    }
    if (!discardAir) return { ok: true };

    if (!player.reserve.includes('air')) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: 'Player does not have air energy in reserve for Tailwind',
      };
    }
    spendEnergySlotsToPool(
      ctx,
      player.id,
      [{ source: 'RESERVE', element: 'air' }],
      'POD_08_TAILWIND',
    );
    changeCrystals(ctx, player.id, 4, 'POD_08_TAILWIND');
    return { ok: true };
  });

  // #76 科洛夫日晷：轮末询问是否重掷未选中的时间骰
  registry.register('CARD_76_COLOF_REROLL', (ctx, task, choice) => {
    const reroll = choice.reroll;
    if (typeof reroll !== 'boolean') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Dial of Colof requires choice.reroll: boolean',
      };
    }
    if (!reroll) return { ok: true };

    const unpickedDie = ctx.state.board.currentRoundDice.find(
      (d) => d.id === ctx.state.board.unpickedDieId,
    );
    if (!unpickedDie) return { ok: true };

    ctx.markUndoUnsafe();
    const fromFaceIndex = unpickedDie.currentFaceIndex;
    const toFaceIndex = nextRandomInt(ctx.state, 6);
    unpickedDie.currentFaceIndex = toFaceIndex;
    ctx.events.push({
      type: 'DIE_REROLLED',
      playerId: task.targetPlayerId,
      dieId: unpickedDie.id,
      fromFaceIndex,
      toFaceIndex,
      sourceCardInstanceId: task.sourceCardInstanceId,
    });
    return { ok: true };
  });

  // #82 时计指环：+4 水晶 或 +1 任意能量
  registry.register('CARD_82_CHRONO_RING', (ctx, task, choice) => {
    const mode = choice.mode;
    const sourceId = task.sourceCardInstanceId ?? 'CHRONO_RING';
    if (mode === 'CRYSTALS_4') {
      changeCrystals(ctx, task.targetPlayerId, 4, `CARD_82_${sourceId}`);
      return { ok: true };
    }
    if (mode === 'ENERGY_1') {
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: task.targetPlayerId,
        sourceCardInstanceId: task.sourceCardInstanceId,
        payload: {
          count: 1,
          target: 'RESERVE',
          source: `CARD_82_${sourceId}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
      return { ok: true };
    }
    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Chrono-Ring requires choice.mode to be CRYSTALS_4 or ENERGY_1',
    };
  });
}

registerEnchantmentInterruptHandlers(defaultInterruptRegistry);

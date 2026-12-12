import {
  MONTHS_PER_YEAR,
  TOTAL_YEARS,
  getSpecialAbilityTokenDefinition,
} from '@seasons/game-data';
import { EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import type { ActionContext, EngineErrorCode, InterruptHandlerRegistry } from '../core/context';
import { defaultInterruptRegistry } from '../core/context';
import { drainPendingTriggers } from '../core/eventBus';
import { moveSeasonTrack } from '../core/reducer';
import {
  canSpendEnergySlots,
  changeCrystals,
  changeSummoningGauge,
  drawCardFromDeck,
  ensureDrawPileHasAtLeast,
  spendEnergySlotsToPool,
} from '../core/resources';
import {
  getPlayerById,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type GameState,
  type PlayerState,
} from '../core/state';
import { checkAndTriggerDroughtEnchantment } from './enchantments';

function getSpendableWaterSlots(player: PlayerState): EnergySourceSlot[] {
  const slots: EnergySourceSlot[] = [];
  for (const el of player.reserve) {
    if (el === 'water') {
      slots.push({ source: 'RESERVE', element: 'water' });
    }
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card)) {
      for (const el of card.storedEnergies) {
        if (el === 'water') {
          slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element: 'water' });
        }
      }
    }
  }
  return slots;
}

/**
 * 校验指定玩家当前是否可以使用其个人特殊能力标记（供引擎、UI 与 RandomBot 共用）。
 */
export function getSpecialAbilityTokenUsability(
  state: GameState,
  playerId: string,
): { canUse: true } | { canUse: false; reason: string } {
  if (state.phase !== 'PLAYER_TURN' || state.interruptStack.length > 0) {
    return { canUse: false, reason: '仅可在己方自由行动阶段且无待处理中断时发动' };
  }
  const active = state.players[state.activePlayerIndex];
  if (!active || active.id !== playerId) {
    return { canUse: false, reason: '非当前回合玩家' };
  }
  if (!active.turnFlags.mandatoryDieResolved) {
    return { canUse: false, reason: '须先结算完季节骰强制动作后方可发动' };
  }
  const tokenId = active.specialAbilityTokenId;
  if (!tokenId) {
    return { canUse: false, reason: '未持有个人特殊能力标记' };
  }
  if (active.specialAbilityTokenUsed) {
    return { canUse: false, reason: '本局已使用过个人特殊能力标记' };
  }
  const def = getSpecialAbilityTokenDefinition(tokenId);
  if (def.isPermanentPassive) {
    return { canUse: false, reason: '该标记为永久常时效果，无需主动发动' };
  }

  switch (tokenId) {
    case 'SAT_01':
    case 'SAT_12':
      if (state.drawPile.length + state.discardPile.length === 0) {
        return { canUse: false, reason: '抽牌堆与弃牌堆均已为空' };
      }
      return { canUse: true };

    case 'SAT_02':
      if (active.hand.length + active.inPlay.length === 0) {
        return { canUse: false, reason: '手牌与场上均无可弃置或献祭的卡牌' };
      }
      return { canUse: true };

    case 'SAT_04':
      if (active.summoningGauge - 1 < active.inPlay.length) {
        return {
          canUse: false,
          reason: `召唤等级降低后不可低于当前场上卡牌数 (${active.inPlay.length}/${active.summoningGauge})`,
        };
      }
      return { canUse: true };

    case 'SAT_08': {
      const waterSlots = getSpendableWaterSlots(active);
      if (waterSlots.length < 4) {
        return { canUse: false, reason: `需要至少 4 枚可用水能量（当前 ${waterSlots.length} 枚）` };
      }
      return { canUse: true };
    }

    case 'SAT_10': {
      const absMonth = (state.board.year - 1) * MONTHS_PER_YEAR + (state.board.month - 1);
      const valid = [-2, 2].filter((d) => absMonth + d >= 0);
      if (valid.length === 0) {
        return { canUse: false, reason: '当前季节轨道无法移动 2 格' };
      }
      return { canUse: true };
    }

    default:
      return { canUse: true };
  }
}

/**
 * 公共辅助：切出牌库顶最多 3 张牌并压入 REORDER_TOP_DECK_CARDS（供 #66 奥术望远镜与 SAT_12 复用）。
 */
export function pushReorderTopThreeDeckInterrupt(
  ctx: ActionContext,
  playerId: string,
  source: string,
  sourceCardInstanceId?: string,
): void {
  ensureDrawPileHasAtLeast(ctx, 3);
  const count = Math.min(3, ctx.state.drawPile.length);
  if (count === 0) return;

  // 取出牌库顶最多 3 张（索引 0 = 原最顶牌，1 = 次顶牌，2 = 第三张）
  const topCards: CardInstance[] = [];
  for (let i = 0; i < count; i++) {
    const c = ctx.state.drawPile.pop();
    if (c) topCards.push(c);
  }

  ctx.markUndoUnsafe();
  ctx.pushInterrupt({
    type: 'REORDER_TOP_DECK_CARDS',
    targetPlayerId: playerId,
    sourceCardInstanceId,
    payload: {
      source,
      revealedCards: topCards,
    },
    onResolveEffectId: 'CORE_REORDER_TOP_DECK_CARDS',
  });
}

/**
 * 执行个人特殊能力标记动作（SAT_01..SAT_12）。
 */
export function executeSpecialAbilityToken(
  ctx: ActionContext,
  playerId: string,
  payload?: Record<string, unknown>,
): { ok: true } | { ok: false; errorCode: EngineErrorCode; message: string } {
  const check = getSpecialAbilityTokenUsability(ctx.state, playerId);
  if (!check.canUse) {
    return {
      ok: false,
      errorCode: 'CARD_CONDITION_NOT_MET',
      message: check.reason,
    };
  }

  const player = getPlayerById(ctx.state, playerId);
  const tokenId = player.specialAbilityTokenId!;

  // 先标记翻面并派发事件
  player.specialAbilityTokenUsed = true;
  ctx.events.push({
    type: 'SPECIAL_ABILITY_TOKEN_USED',
    playerId,
    tokenId,
  });

  switch (tokenId) {
    case 'SAT_01': {
      const drawn = drawCardFromDeck(ctx);
      if (drawn) {
        ctx.pushInterrupt({
          type: 'CHOOSE_CARDS_FROM_REVEAL',
          targetPlayerId: playerId,
          payload: {
            reason: 'SAT_01_DRAW',
            revealedCards: [drawn],
            minSelect: 0,
            maxSelect: 1,
            actionOnSelect: 'ADD_TO_HAND',
            discardRestFaceDown: true,
          },
          onResolveEffectId: 'CORE_CHOOSE_CARDS_FROM_REVEAL',
        });
      }
      return { ok: true };
    }

    case 'SAT_02': {
      ctx.pushInterrupt({
        type: 'CHOOSE_DISCARD_HAND_CARD',
        targetPlayerId: playerId,
        payload: {
          reason: 'SAT_02_DISCARD_OR_SACRIFICE',
          allowSacrificeInPlay: true,
        },
        onResolveEffectId: 'CORE_CHOOSE_DISCARD_HAND_CARD',
      });
      return { ok: true };
    }

    case 'SAT_03': {
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: playerId,
        payload: {
          count: 2,
          target: 'RESERVE',
          source: 'SAT_03_GAIN_ENERGY',
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
      return { ok: true };
    }

    case 'SAT_04': {
      changeSummoningGauge(ctx, playerId, -1, 'SAT_04_REDUCE_GAUGE');
      return { ok: true };
    }

    case 'SAT_06': {
      player.turnFlags.canTransmuteThisTurn = true;
      player.turnFlags.nonDieTransmuteGranted = true;
      player.turnFlags.hasNonIoTransmuteSource = true;
      player.turnFlags.transmuteBonusFromAction += 1;
      return { ok: true };
    }

    case 'SAT_07': {
      changeCrystals(ctx, playerId, 12, 'SAT_07_GAIN_CRYSTALS');
      return { ok: true };
    }

    case 'SAT_08': {
      const allWater = getSpendableWaterSlots(player);
      const rawSlots = payload?.energySources;
      let chosenSlots: EnergySourceSlot[];
      if (Array.isArray(rawSlots) && rawSlots.length === 4) {
        chosenSlots = [];
        for (const item of rawSlots) {
          const parsed = EnergySourceSlotSchema.safeParse(item);
          if (!parsed.success || parsed.data.element !== 'water') {
            return {
              ok: false,
              errorCode: 'INVALID_PAYMENT',
              message: 'SAT_08 requires 4 valid water EnergySourceSlots',
            };
          }
          chosenSlots.push(parsed.data);
        }
        const checkSpend = canSpendEnergySlots(player, chosenSlots);
        if (!checkSpend.ok) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_RESOURCES',
            message: checkSpend.message,
          };
        }
      } else {
        // 默认优先从储备区扣除，不足再从水之护符扣除
        chosenSlots = allWater.slice(0, 4);
      }
      spendEnergySlotsToPool(ctx, playerId, chosenSlots, 'SAT_08_DISCARD_4_WATER');
      return { ok: true };
    }

    case 'SAT_09': {
      changeSummoningGauge(ctx, playerId, 2, 'SAT_09_GAIN_GAUGE');
      return { ok: true };
    }

    case 'SAT_10': {
      const absMonth = (ctx.state.board.year - 1) * MONTHS_PER_YEAR + (ctx.state.board.month - 1);
      const validDeltas = [-2, 2].filter((d) => absMonth + d >= 0);
      ctx.pushInterrupt({
        type: 'CHOOSE_TEMPORAL_SHIFT',
        targetPlayerId: playerId,
        payload: {
          validDeltas,
          currentYear: ctx.state.board.year,
          currentMonth: ctx.state.board.month,
          source: 'SAT_10_SHIFT_SEASON',
        },
        onResolveEffectId: 'SAT_10_TEMPORAL_SHIFT',
      });
      return { ok: true };
    }

    case 'SAT_11': {
      ctx.markUndoUnsafe();
      const peekCards: Array<{ cardInstanceId: string; cardId: number; ownerId: string }> = [];
      for (const other of ctx.state.players) {
        if (other.id === playerId) continue;
        for (const c of other.hand) {
          peekCards.push({
            cardInstanceId: c.instanceId,
            cardId: c.cardId,
            ownerId: other.id,
          });
        }
      }
      player.privatePeek = {
        source: 'SAT_11_PEEK_OPPONENT_HANDS',
        title: '私密检视：所有对手当前手牌',
        cards: peekCards,
      };
      ctx.events.push({
        type: 'PRIVATE_PEEK_CARDS',
        viewerId: playerId,
        source: 'SAT_11_PEEK_OPPONENT_HANDS',
        cardCount: peekCards.length,
        cards: peekCards,
      });
      return { ok: true };
    }

    case 'SAT_12': {
      pushReorderTopThreeDeckInterrupt(ctx, playerId, 'SAT_12_REORDER_TOP_DECK');
      return { ok: true };
    }

    default:
      return {
        ok: false,
        errorCode: 'CARD_CONDITION_NOT_MET',
        message: `Token ${tokenId} cannot be activated`,
      };
  }
}

export function registerSpecialAbilityInterruptHandlers(
  registry: InterruptHandlerRegistry = defaultInterruptRegistry,
): void {
  // 通用牌库顶 3 张重排处理器（#66 奥术望远镜 & SAT_12 共用）
  registry.register('CORE_REORDER_TOP_DECK_CARDS', (ctx, task, choice) => {
    const rawOrder = choice.orderedInstanceIds;
    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];

    if (
      !Array.isArray(rawOrder) ||
      rawOrder.length !== revealed.length ||
      !rawOrder.every((id) => typeof id === 'string') ||
      new Set(rawOrder).size !== revealed.length
    ) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `REORDER_TOP_DECK_CARDS requires a permutation of all ${revealed.length} cardInstanceIds`,
      };
    }

    const byId = new Map(revealed.map((c) => [c.instanceId, c]));
    const orderedTopFirst: CardInstance[] = [];
    for (const id of rawOrder) {
      const card = byId.get(id);
      if (!card) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${id} is not among peeked top-deck cards`,
        };
      }
      card.ownerId = null;
      orderedTopFirst.push(card);
    }

    // orderedTopFirst[0] 应成为最顶牌（数组末尾），因此逆序 push 回 drawPile
    for (let i = orderedTopFirst.length - 1; i >= 0; i--) {
      ctx.state.drawPile.push(orderedTopFirst[i]!);
    }

    return { ok: true };
  });

  // SAT_10 季节指示物前进或后退 2 格（与 #07 时光之靴遵循完全相同的换季/跨年/延迟终局与 EK_09 干旱规则）
  registry.register('SAT_10_TEMPORAL_SHIFT', (ctx, task, choice) => {
    const delta = choice.delta;
    const validDeltas = (task.payload.validDeltas as number[] | undefined) ?? [];
    if (typeof delta !== 'number' || !validDeltas.includes(delta)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `SAT_10 delta must be one of [${validDeltas.join(', ')}], got ${String(delta)}`,
      };
    }

    const fromMonth = ctx.state.board.month;
    const move = moveSeasonTrack(ctx, delta, 'SAT_10_SHIFT_SEASON');
    const toMonth = ctx.state.board.month;

    if (move.crossedSeasonBoundary) {
      ctx.state.board.season = move.newSeason;
      ctx.events.push({
        type: 'SEASON_CHANGED',
        fromSeason: move.previousSeason,
        toSeason: move.newSeason,
      });
      ctx.enqueueEvent(
        'SEASON_CHANGED',
        { fromSeason: move.previousSeason, toSeason: move.newSeason },
        ctx.state.firstPlayerIndex,
      );
      checkAndTriggerDroughtEnchantment(ctx, fromMonth, toMonth, delta);
    }

    if (delta > 0 && move.crossedForwardYearBoundary) {
      if (ctx.state.board.year >= TOTAL_YEARS) {
        ctx.state.board.pendingGameEndAfterRound = true;
      } else {
        const fromYear = ctx.state.board.year;
        const toYear = (fromYear + 1) as 2 | 3;
        ctx.state.board.year = toYear;
        for (const p of ctx.state.players) {
          const unlocking = toYear === 2 ? p.libraryYear2 : p.libraryYear3;
          if (unlocking.length > 0) {
            p.hand.push(...unlocking);
            if (toYear === 2) p.libraryYear2 = [];
            else p.libraryYear3 = [];
          }
        }
        ctx.events.push({ type: 'YEAR_CHANGED', fromYear, toYear });
      }
    }

    drainPendingTriggers(ctx);
    return { ok: true };
  });
}

registerSpecialAbilityInterruptHandlers(defaultInterruptRegistry);

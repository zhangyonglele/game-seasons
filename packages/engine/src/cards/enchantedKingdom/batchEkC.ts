import {
  getBaseResourceCost,
  getCardDefinition,
  type ElementType,
} from '@seasons/game-data';
import { ElementTypeSchema } from '@seasons/protocol';
import { bounceCardToHand } from '../../core/cardActions';
import type {
  ActionContext,
  CardScriptRegistry,
  InterruptHandlerRegistry,
} from '../../core/context';
import { doesItemHaveEnergySummonCost } from '../../core/cost';
import {
  addCardToHand,
  checkAndPushReserveOverflow,
  drawCardFromDeck,
  moveCardToDiscard,
  spendEnergySlotsToPool,
  syncVisionOfDestinyDeck,
} from '../../core/resources';
import {
  getClockwisePlayerOrder,
  getPlayerById,
  type CardInstance,
} from '../../core/state';

function cardCostIncludesFixedElement(
  ctx: ActionContext,
  card: CardInstance,
  targetElement: ElementType,
): boolean {
  const def = getCardDefinition(card.cardId);
  if (def.category !== 'ITEM') return false;
  // 按官方/BGA 裁定，#31 元素护符为动态自选元素费用，不匹配特定固定元素
  if (def.cost.isDynamicElementChoice) return false;
  const base = getBaseResourceCost(
    def,
    ctx.state.config.playerCount,
    ctx.state.config.useBgaBalanceErrata,
  );
  return (base.energies?.[targetElement] ?? 0) >= 1;
}

/**
 * 共享牌库公开检索执行器（供 #55 伊什塔的卷轴 与 #58 神仆捕捉器 共用）。
 * 逐张从抽牌堆顶公开翻牌直至命中谓词或翻完剩余全部牌库+弃牌堆（避免将本次翻出牌重洗死循环）。
 */
function runDeckSearch(
  ctx: ActionContext,
  playerId: string,
  sourceCardInstanceId: string | undefined,
  cardId: 55 | 58,
  attempt: 1 | 2,
  targetElement?: ElementType,
): void {
  const trail: CardInstance[] = [];
  let matched: CardInstance | null = null;
  const sourceTag = `CARD_${cardId}_${sourceCardInstanceId ?? 'SEARCH'}`;

  // 最多遍历当前 drawPile + discardPile 总数，确保绝不死循环
  const maxSteps = ctx.state.drawPile.length + ctx.state.discardPile.length;
  for (let i = 0; i < maxSteps; i++) {
    const card = drawCardFromDeck(ctx);
    if (!card) break;

    const isMatch =
      cardId === 55
        ? cardCostIncludesFixedElement(ctx, card, targetElement!)
        : getCardDefinition(card.cardId).category === 'FAMILIAR';

    if (isMatch) {
      matched = card;
      break;
    }
    trail.push(card);
  }

  const allRevealed = matched ? [...trail, matched] : trail;
  if (allRevealed.length > 0) {
    ctx.events.push({
      type: 'CARD_REVEALED_FROM_DECK',
      playerId,
      cards: allRevealed.map((c) => ({ cardInstanceId: c.instanceId, cardId: c.cardId })),
      source: sourceTag,
    });
  }

  // 全牌库无匹配：全部翻出牌公开入弃牌堆并结束
  if (!matched) {
    for (const c of trail) {
      moveCardToDiscard(ctx, c, playerId, true, `${sourceTag}_NO_MATCH`);
    }
    syncVisionOfDestinyDeck(ctx);
    return;
  }

  // 第 2 次重翻命中：强制保留入手，其余公开入弃牌堆
  if (attempt === 2) {
    for (const c of trail) {
      moveCardToDiscard(ctx, c, playerId, true, `${sourceTag}_MISS`);
    }
    syncVisionOfDestinyDeck(ctx);
    addCardToHand(ctx, playerId, matched, sourceTag, {
      emitDrawEvent: true,
      kept: true,
    });
    return;
  }

  // 第 1 次命中：询问保留入手或弃置并重翻（仅限 1 次重翻）
  ctx.pushInterrupt({
    type: 'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY',
    targetPlayerId: playerId,
    sourceCardInstanceId,
    payload: {
      cardId,
      attempt: 1,
      targetElement,
      allowElementChange: cardId === 55,
      matchedCard: matched,
      revealedTrail: trail,
    },
    onResolveEffectId: 'CORE_DECK_SEARCH_KEEP_OR_RETRY',
  });
}

/**
 * Batch EK-C（5 张）：牌库检索、魔器回手与群体/跨玩家交互
 * #54 赛琳娜的法典、#55 伊什塔的卷轴、#58 神仆捕捉器、#69 阿戈斯守卫、#70 鼠辈夜影
 */
export function registerBatchEkCCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #54 赛琳娜的法典：将己方场上 1 张召唤费含 >=1 能量且非本牌（及非同名法典）的魔器收回手牌
  registry.register(54, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const eligibleItems = owner.inPlay.filter(
        (c) =>
          c.instanceId !== self.instanceId &&
          c.cardId !== 54 &&
          getCardDefinition(c.cardId).category === 'ITEM' &&
          doesItemHaveEnergySummonCost(ctx, c),
      );
      if (eligibleItems.length === 0) return;

      ctx.pushInterrupt({
        type: 'PLAYER_BOUNCE_ITEM',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 54,
          eligibleItemInstanceIds: eligibleItems.map((c) => c.instanceId),
        },
        onResolveEffectId: 'CARD_54_SELENIAS_CODEX',
      });
    },
  });

  interrupts.register('CARD_54_SELENIAS_CODEX', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const cardInstanceId = choice.cardInstanceId;
    const eligibleIds = (task.payload.eligibleItemInstanceIds as string[] | undefined) ?? [];

    if (typeof cardInstanceId !== 'string' || !eligibleIds.includes(cardInstanceId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: "Selenia's Codex requires an eligible magic item cardInstanceId",
      };
    }

    const card = owner.inPlay.find((c) => c.instanceId === cardInstanceId);
    if (!card) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Item ${cardInstanceId} is no longer in play`,
      };
    }

    bounceCardToHand(ctx, owner.id, card.instanceId, `CARD_54_${task.sourceCardInstanceId ?? 'CODEX'}`);
    return { ok: true };
  });

  // #55 伊什塔的卷轴：宣告 1 种元素，翻牌库直至含该元素费用的魔器；留或弃并限重翻 1 次（可换元素）
  registry.register(55, {
    onSummon: (ctx, self) => {
      if (ctx.state.drawPile.length + ctx.state.discardPile.length === 0) return;
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 55,
        },
        onResolveEffectId: 'CARD_55_SCROLL_CHOOSE_ELEMENT',
      });
    },
  });

  interrupts.register('CARD_55_SCROLL_CHOOSE_ELEMENT', (ctx, task, choice) => {
    const parsed = ElementTypeSchema.safeParse(choice.element);
    if (!parsed.success) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Scroll of Ishtar requires choice.element: ElementType',
      };
    }
    runDeckSearch(
      ctx,
      task.targetPlayerId,
      task.sourceCardInstanceId,
      55,
      1,
      parsed.data,
    );
    return { ok: true };
  });

  // #58 神仆捕捉器：翻牌库直至出现 1 张神仆；留或弃并限重翻 1 次
  registry.register(58, {
    onSummon: (ctx, self) => {
      if (ctx.state.drawPile.length + ctx.state.discardPile.length === 0) return;
      runDeckSearch(ctx, self.ownerId!, self.instanceId, 58, 1);
    },
  });

  // 共享 #55 / #58 第 1 次命中决策处理器
  interrupts.register('CORE_DECK_SEARCH_KEEP_OR_RETRY', (ctx, task, choice) => {
    const action = choice.action;
    const cardId = task.payload.cardId as 55 | 58;
    const matched = task.payload.matchedCard as CardInstance;
    const trail = (task.payload.revealedTrail as CardInstance[] | undefined) ?? [];
    const sourceTag = `CARD_${cardId}_${task.sourceCardInstanceId ?? 'SEARCH'}`;

    if (action === 'KEEP') {
      for (const c of trail) {
        moveCardToDiscard(ctx, c, task.targetPlayerId, true, `${sourceTag}_MISS`);
      }
      syncVisionOfDestinyDeck(ctx);
      addCardToHand(ctx, task.targetPlayerId, matched, sourceTag, {
        emitDrawEvent: true,
        kept: true,
      });
      return { ok: true };
    }

    if (action === 'RETRY') {
      let nextElement: ElementType | undefined;
      if (cardId === 55) {
        const parsed = ElementTypeSchema.safeParse(choice.nextElement ?? task.payload.targetElement);
        if (!parsed.success) {
          return {
            ok: false,
            errorCode: 'INVALID_INTERRUPT_CHOICE',
            message: 'Scroll of Ishtar retry requires valid choice.nextElement: ElementType',
          };
        }
        nextElement = parsed.data;
      }

      for (const c of trail) {
        moveCardToDiscard(ctx, c, task.targetPlayerId, true, `${sourceTag}_RETRY_DISCARD`);
      }
      moveCardToDiscard(ctx, matched, task.targetPlayerId, true, `${sourceTag}_RETRY_DISCARD`);

      runDeckSearch(
        ctx,
        task.targetPlayerId,
        task.sourceCardInstanceId,
        cardId,
        2,
        nextElement,
      );
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Deck search resolution requires choice.action to be KEEP or RETRY',
    };
  });

  // #69 阿戈斯守卫：入场二选一（全员含自己）：弃 4 储备能量 或 弃 1 手牌
  registry.register(69, {
    onSummon: (ctx, self) => {
      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 69,
        },
        onResolveEffectId: 'CARD_69_WARDEN_MODE',
      });
    },
  });

  interrupts.register('CARD_69_WARDEN_MODE', (ctx, task, choice) => {
    const mode = choice.mode;
    const summonerIdx = ctx.state.players.findIndex((p) => p.id === task.targetPlayerId);
    const clockwisePlayers = getClockwisePlayerOrder(ctx.state, summonerIdx);
    const sourceTag = `CARD_69_${task.sourceCardInstanceId ?? 'WARDEN'}`;

    if (mode === 'DISCARD_4_ENERGY') {
      // 储备 <= 4 枚的玩家直接全弃；> 4 枚的玩家逆序压栈实现顺时针自选弃 4 枚
      const playersNeedingChoice: string[] = [];
      for (const p of clockwisePlayers) {
        if (p.reserve.length === 0) continue;
        if (p.reserve.length <= 4) {
          spendEnergySlotsToPool(
            ctx,
            p.id,
            p.reserve.map((element) => ({ source: 'RESERVE' as const, element })),
            sourceTag,
          );
        } else {
          playersNeedingChoice.push(p.id);
        }
      }
      for (let i = playersNeedingChoice.length - 1; i >= 0; i--) {
        ctx.pushInterrupt({
          type: 'CHOOSE_CARD_MODE_OR_OPTION',
          targetPlayerId: playersNeedingChoice[i]!,
          sourceCardInstanceId: task.sourceCardInstanceId,
          payload: {
            cardId: 69,
            discardCount: 4,
          },
          onResolveEffectId: 'CARD_69_WARDEN_DISCARD_ENERGIES',
        });
      }
      return { ok: true };
    }

    if (mode === 'DISCARD_1_HAND') {
      // 逆序压栈，使从召唤者起顺时针依次弃 1 手牌（均可触发各自的齐拉之盾）
      const withHand = clockwisePlayers.filter((p) => p.hand.length > 0);
      for (let i = withHand.length - 1; i >= 0; i--) {
        ctx.pushInterrupt({
          type: 'CHOOSE_DISCARD_HAND_CARD',
          targetPlayerId: withHand[i]!.id,
          sourceCardInstanceId: task.sourceCardInstanceId,
          payload: {
            reason: sourceTag,
            allowSacrificeInPlay: false,
          },
          onResolveEffectId: 'CORE_CHOOSE_DISCARD_HAND_CARD',
        });
      }
      return { ok: true };
    }

    return {
      ok: false,
      errorCode: 'INVALID_INTERRUPT_CHOICE',
      message: 'Warden of Argos requires choice.mode to be DISCARD_4_ENERGY or DISCARD_1_HAND',
    };
  });

  interrupts.register('CARD_69_WARDEN_DISCARD_ENERGIES', (ctx, task, choice) => {
    const player = getPlayerById(ctx.state, task.targetPlayerId);
    const required = Math.min(Number(task.payload.discardCount ?? 4), player.reserve.length);
    const raw = choice.elements;
    if (!Array.isArray(raw) || raw.length !== required) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Warden of Argos requires discarding exactly ${required} reserve energies`,
      };
    }

    const elements: ElementType[] = [];
    const counts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
    for (const el of player.reserve) counts[el] += 1;
    for (const item of raw) {
      const p = ElementTypeSchema.safeParse(item);
      if (!p.success || counts[p.data] <= 0) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Invalid or unavailable reserve energy selected for Warden of Argos',
        };
      }
      counts[p.data] -= 1;
      elements.push(p.data);
    }

    spendEnergySlotsToPool(
      ctx,
      player.id,
      elements.map((element) => ({ source: 'RESERVE' as const, element })),
      `CARD_69_${task.sourceCardInstanceId ?? 'WARDEN'}`,
    );
    return { ok: true };
  });

  // #70 鼠辈夜影：顺时针从每位对手储备区亲自挑选偷取最多 2 枚能量入己方储备，全部偷完后统一检查溢出
  registry.register(70, {
    onSummon: (ctx, self) => {
      const ownerId = self.ownerId!;
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === ownerId);
      const opponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== ownerId && p.reserve.length > 0,
      );
      if (opponents.length === 0) return;

      // 逆序压栈，使顺时针第一位对手位于栈顶；最后一个对手标记 checkOverflowAfter: true
      for (let i = opponents.length - 1; i >= 0; i--) {
        const opp = opponents[i]!;
        ctx.pushInterrupt({
          type: 'CHOOSE_STEAL_ENERGY',
          targetPlayerId: ownerId,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 70,
            victimPlayerId: opp.id,
            maxSteal: Math.min(2, opp.reserve.length),
            checkOverflowAfter: i === opponents.length - 1,
          },
          onResolveEffectId: 'CARD_70_RATTY_NIGHTSHADE',
        });
      }
    },
  });

  interrupts.register('CARD_70_RATTY_NIGHTSHADE', (ctx, task, choice) => {
    const summoner = getPlayerById(ctx.state, task.targetPlayerId);
    const victimId = task.payload.victimPlayerId as string;
    const victim = getPlayerById(ctx.state, victimId);
    const required = Math.min(Number(task.payload.maxSteal ?? 2), victim.reserve.length);
    const raw = choice.elements;

    if (!Array.isArray(raw) || raw.length !== required) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Ratty Nightshade requires stealing exactly ${required} energies from ${victimId}`,
      };
    }

    const chosen: ElementType[] = [];
    const reserveCopy = [...victim.reserve];
    for (const item of raw) {
      const p = ElementTypeSchema.safeParse(item);
      if (!p.success) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: 'Invalid element in Ratty Nightshade steal choice',
        };
      }
      const idx = reserveCopy.indexOf(p.data);
      if (idx === -1) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: `Opponent ${victimId} does not have enough ${p.data} in reserve`,
        };
      }
      reserveCopy.splice(idx, 1);
      chosen.push(p.data);
    }

    victim.reserve = reserveCopy;
    summoner.reserve.push(...chosen);

    const sourceTag = `CARD_70_${task.sourceCardInstanceId ?? 'RATTY'}`;
    if (chosen.length > 0) {
      ctx.events.push({
        type: 'ENERGY_LOST',
        playerId: victim.id,
        energies: chosen,
        from: 'RESERVE',
        reason: sourceTag,
      });
      ctx.events.push({
        type: 'ENERGY_GAINED',
        playerId: summoner.id,
        energies: chosen,
        target: 'RESERVE',
        source: sourceTag,
      });
    }

    if (task.payload.checkOverflowAfter) {
      checkAndPushReserveOverflow(ctx, summoner.id);
    }
    return { ok: true };
  });
}

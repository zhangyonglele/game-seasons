import {
  CARD_DEFINITIONS,
  EK_CARD_DEFINITIONS,
  ELEMENTS_ORDER,
  POD_CARD_DEFINITIONS,
  getBaseResourceCost,
  getCardDefinition,
  type ElementType,
} from '@seasons/game-data';
import { EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import { notifyCardLeftPlay } from '../../core/cardActions';
import type {
  ActionContext,
  CardScriptRegistry,
  InterruptHandlerRegistry,
} from '../../core/context';
import {
  prependContinuations,
  registerEngineContinuation,
} from '../../core/continuations';
import {
  addCardToHand,
  canSpendEnergySlots,
  changeSummoningGauge,
  checkAndPushReserveOverflow,
  drawCardFromDeck,
  gainEnergies,
  spendEnergySlotsToPool,
} from '../../core/resources';
import {
  registerShieldContinuation,
  requestCardRemovalWithShieldCheck,
} from '../../core/shieldOfZira';
import {
  getClockwisePlayerOrder,
  getPlayerById,
  isEnchantedKingdomEnabled,
  isPathOfDestinyEnabled,
  isSpendableEnergyContainerCard,
  type GameState,
  type PlayerState,
} from '../../core/state';

function getSpendableAirSources(player: PlayerState, state: GameState): EnergySourceSlot[] {
  const slots: EnergySourceSlot[] = [];
  if (player.reserve.includes('air')) {
    slots.push({ source: 'RESERVE', element: 'air' });
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card, state) && card.storedEnergies.includes('air')) {
      slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element: 'air' });
    }
  }
  return slots;
}

function transferIosMinion(
  ctx: ActionContext,
  ownerId: string,
  minionInstanceId: string,
  airSlot: EnergySourceSlot,
): boolean {
  const owner = getPlayerById(ctx.state, ownerId);
  if (airSlot.element !== 'air' || !canSpendEnergySlots(owner, [airSlot], ctx.state).ok) {
    return false;
  }

  const cardIdx = owner.inPlay.findIndex((c) => c.instanceId === minionInstanceId && c.cardId === 88);
  if (cardIdx === -1) return false;

  spendEnergySlotsToPool(ctx, owner.id, [airSlot], `CARD_88_TRANSFER_${minionInstanceId}`);

  const ownerIdx = ctx.state.players.findIndex((p) => p.id === owner.id);
  const nextPlayer = ctx.state.players[(ownerIdx + 1) % ctx.state.players.length]!;
  const [minion] = owner.inPlay.splice(cardIdx, 1);

  // 官方裁定：重置竖直并移交左手边下家（无视下家召唤等级，不触发初次入场效果）
  minion!.ownerId = nextPlayer.id;
  minion!.isTapped = false;
  nextPlayer.inPlay.push(minion!);

  ctx.events.push({
    type: 'CARD_TRANSFERRED',
    fromPlayerId: owner.id,
    toPlayerId: nextPlayer.id,
    cardInstanceId: minion!.instanceId,
    cardId: 88,
  });

  notifyCardLeftPlay(ctx, minion!.instanceId);
  return true;
}

export function getDeclarableIgramulCardIds(state: GameState): number[] {
  const baseCards = CARD_DEFINITIONS.filter((def) =>
    state.config.difficulty === 'ARCHMAGE' ? true : def.tier === 'BASIC',
  );
  const pool = [
    ...baseCards,
    ...(isEnchantedKingdomEnabled(state.config) ? EK_CARD_DEFINITIONS : []),
    ...(isPathOfDestinyEnabled(state.config) ? POD_CARD_DEFINITIONS : []),
  ];
  return pool
    .filter((def) => !def.flags?.isPreludeOnly && !def.flags?.isReplicaTokenCard)
    .map((def) => def.id);
}

interface IgramulDiscardEntry {
  playerId: string;
  cardInstanceId: string;
}

function processIgramulDiscardQueue(
  ctx: ActionContext,
  queue: IgramulDiscardEntry[],
  summonerId: string,
  sourceCardInstanceId: string,
  declaredCardId: number,
  actualDiscardedCount: number,
): void {
  if (queue.length === 0) {
    if (actualDiscardedCount >= 1) {
      const def = getCardDefinition(declaredCardId);
      if (!def.cost.isDynamicElementChoice) {
        const base = getBaseResourceCost(
          def,
          ctx.state.config.playerCount,
          ctx.state.config.useBgaBalanceErrata,
        );
        const rewardEnergies: ElementType[] = [];
        if (base.energies) {
          for (const el of ELEMENTS_ORDER) {
            const count = base.energies[el] ?? 0;
            for (let i = 0; i < count; i++) rewardEnergies.push(el);
          }
        }
        if (rewardEnergies.length > 0) {
          gainEnergies(
            ctx,
            summonerId,
            rewardEnergies,
            'RESERVE',
            `CARD_91_${sourceCardInstanceId}`,
            { checkOverflow: true },
          );
        }
      }
    }
    return;
  }

  const [first, ...rest] = queue;
  if (!first) return;
  requestCardRemovalWithShieldCheck(ctx, {
    playerId: first.playerId,
    kind: 'DISCARD_HAND',
    cardInstanceId: first.cardInstanceId,
    reason: 'CARD_91_IGRAMUL_BANISHER',
    faceUp: true,
    continuationId: 'CARD_91_IGRAMUL_DISCARD_NEXT',
    continuationPayload: {
      remainingQueue: rest,
      summonerId,
      sourceCardInstanceId,
      declaredCardId,
      actualDiscardedCount,
    },
  });
}

/**
 * Batch POD-D（4 张）：高交互神仆（锁死沉默、水晶封锁传递、手牌移交、宣告放逐）
 * #87 阿戈斯缠绕草、#88 伊奥的爪牙、#90 狡诈夜影、#91 放逐者伊格拉穆尔
 */
export function registerBatchPodDCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #87 阿戈斯缠绕草：入场放置锁死标记于对手 1 神仆使其全部常时与激活效果失效；本牌离场解锁
  registry.register(87, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const opponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== self.ownerId,
      );
      const targets: Array<{ ownerId: string; cardInstanceId: string; cardId: number }> = [];
      for (const opp of opponents) {
        for (const card of opp.inPlay) {
          if (getCardDefinition(card.cardId).category === 'FAMILIAR') {
            targets.push({
              ownerId: opp.id,
              cardInstanceId: card.instanceId,
              cardId: card.cardId,
            });
          }
        }
      }
      if (targets.length === 0) return;

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 87,
          candidates: targets,
        },
        onResolveEffectId: 'CARD_87_TANGLEWEED_TARGET',
      });
    },
    onLeavePlay: (ctx, self) => {
      const targetId = self.metadata?.deadboltedTargetInstanceId as string | undefined;
      const targetOwnerId = self.metadata?.deadboltedTargetOwnerId as string | undefined;
      if (self.metadata) {
        delete self.metadata.deadboltedTargetInstanceId;
        delete self.metadata.deadboltedTargetOwnerId;
      }
      if (targetId) {
        ctx.events.push({
          type: 'DEADBOLT_CLEARED',
          sourceCardInstanceId: self.instanceId,
          targetCardInstanceId: targetId,
          reason: 'TANGLEWEED_LEFT_PLAY',
        });
        if (targetOwnerId) {
          checkAndPushReserveOverflow(ctx, targetOwnerId);
        }
      }
    },
  });

  interrupts.register('CARD_87_TANGLEWEED_TARGET', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const tangleweed = owner.inPlay.find((c) => c.instanceId === task.sourceCardInstanceId);
    if (!tangleweed) return { ok: true };

    const targetId = choice.targetCardInstanceId;
    if (typeof targetId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Argosian Tangleweed requires choice.targetCardInstanceId: string',
      };
    }

    let targetOwnerId: string | null = null;
    let targetCardId: number | null = null;
    for (const p of ctx.state.players) {
      if (p.id === owner.id) continue;
      const found = p.inPlay.find((c) => c.instanceId === targetId);
      if (found && getCardDefinition(found.cardId).category === 'FAMILIAR') {
        targetOwnerId = p.id;
        targetCardId = found.cardId;
        break;
      }
    }

    if (!targetOwnerId || targetCardId === null) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Target ${targetId} is not an opponent familiar in play`,
      };
    }

    tangleweed.metadata = {
      ...(tangleweed.metadata ?? {}),
      deadboltedTargetInstanceId: targetId,
      deadboltedTargetOwnerId: targetOwnerId,
    };
    ctx.events.push({
      type: 'DEADBOLT_PLACED',
      sourcePlayerId: owner.id,
      sourceCardInstanceId: tangleweed.instanceId,
      targetPlayerId: targetOwnerId,
      targetCardInstanceId: targetId,
      targetCardId,
    });

    // 若锁死的是拟态了 #18 附魔魔典的渡鸦，立刻检查目标玩家储备区溢出
    checkAndPushReserveOverflow(ctx, targetOwnerId);
    return { ok: true };
  });

  // #88 伊奥的爪牙：
  // - 初次入场：+1 风能量、召唤等级 +1（传递时不触发）
  // - 常时：禁止获得水晶（由 core/resources.ts changeCrystals 统一拦截）
  // - 激活：弃 1 风能量，重置并传给左手边下家（无视召唤等级）
  registry.register(88, {
    onSummon: (ctx, self) => {
      const ownerId = self.ownerId!;
      gainEnergies(ctx, ownerId, ['air'], 'RESERVE', `CARD_88_SUMMON_${self.instanceId}`, {
        checkOverflow: true,
      });
      changeSummoningGauge(ctx, ownerId, 1, `CARD_88_SUMMON_${self.instanceId}`);
    },
    canActivate: (ctx, player) => getSpendableAirSources(player, ctx.state).length >= 1,
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const parsedSlot = EnergySourceSlotSchema.safeParse(payload?.energySource);
      if (
        parsedSlot.success &&
        parsedSlot.data.element === 'air' &&
        canSpendEnergySlots(owner, [parsedSlot.data], ctx.state).ok
      ) {
        transferIosMinion(ctx, owner.id, self.instanceId, parsedSlot.data);
        return;
      }

      const airSlots = getSpendableAirSources(owner, ctx.state);
      if (airSlots.length === 0) return;
      if (airSlots.length === 1) {
        transferIosMinion(ctx, owner.id, self.instanceId, airSlots[0]!);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 88,
          minionInstanceId: self.instanceId,
          availableSlots: airSlots,
        },
        onResolveEffectId: 'CARD_88_IOS_MINION_AIR',
      });
    },
  });

  interrupts.register('CARD_88_IOS_MINION_AIR', (ctx, task, choice) => {
    const parsedSlot = EnergySourceSlotSchema.safeParse(choice.energySource);
    if (!parsedSlot.success || parsedSlot.data.element !== 'air') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: "Io's Minion requires an air EnergySourceSlot",
      };
    }
    const minionId =
      (task.payload.minionInstanceId as string | undefined) ?? task.sourceCardInstanceId ?? '';
    const ok = transferIosMinion(ctx, task.targetPlayerId, minionId, parsedSlot.data);
    if (!ok) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: "Selected air energy source is not available to transfer Io's Minion",
      };
    }
    return { ok: true };
  });

  // #90 狡诈夜影：暗抽 2 张入手，随后选 1 张手牌交给场上卡牌数最少的对手（多人并列自选其一）
  registerEngineContinuation('CARD_90_NIGHTSHADE_GIVE_STEP', (ctx, payload) => {
    const ownerId = payload.ownerId as string;
    const sourceId = (payload.sourceCardInstanceId as string | undefined) ?? 'card_90';
    const owner = getPlayerById(ctx.state, ownerId);
    if (owner.hand.length === 0) return;

    const ownerIdx = ctx.state.players.findIndex((p) => p.id === owner.id);
    const opponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
      (p) => p.id !== owner.id,
    );
    if (opponents.length === 0) return;

    const minInPlay = Math.min(...opponents.map((o) => o.inPlay.length));
    const eligibleRecipients = opponents
      .filter((o) => o.inPlay.length === minInPlay)
      .map((o) => o.id);

    ctx.pushInterrupt({
      type: 'CHOOSE_CARD_MODE_OR_OPTION',
      targetPlayerId: owner.id,
      sourceCardInstanceId: sourceId,
      payload: {
        cardId: 90,
        eligibleRecipientIds: eligibleRecipients,
      },
      onResolveEffectId: 'CARD_90_NIGHTSHADE_GIVE',
    });
  });

  registry.register(90, {
    onSummon: (ctx, self) => {
      const ownerId = self.ownerId!;
      prependContinuations(ctx, [
        {
          id: 'CARD_90_NIGHTSHADE_GIVE_STEP',
          payload: { ownerId, sourceCardInstanceId: self.instanceId },
        },
      ]);
      for (let i = 0; i < 2; i++) {
        const drawn = drawCardFromDeck(ctx);
        if (drawn) {
          addCardToHand(ctx, ownerId, drawn, `CARD_90_${self.instanceId}`, {
            emitDrawEvent: true,
            kept: true,
          });
        }
      }
    },
  });

  interrupts.register('CARD_90_NIGHTSHADE_GIVE', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    if (owner.hand.length === 0) return { ok: true };

    const cardInstanceId = choice.cardInstanceId;
    const targetPlayerId = choice.targetPlayerId;
    const eligibleRecipientIds =
      (task.payload.eligibleRecipientIds as string[] | undefined) ?? [];

    if (typeof cardInstanceId !== 'string' || typeof targetPlayerId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Crafty Nightshade requires choice.cardInstanceId and choice.targetPlayerId',
      };
    }
    if (!eligibleRecipientIds.includes(targetPlayerId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Target ${targetPlayerId} is not among opponents with the fewest cards in play`,
      };
    }

    const idx = owner.hand.findIndex((c) => c.instanceId === cardInstanceId);
    if (idx === -1) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${cardInstanceId} is not in ${owner.id}'s hand`,
      };
    }

    const [givenCard] = owner.hand.splice(idx, 1);
    if (givenCard) {
      addCardToHand(
        ctx,
        targetPlayerId,
        givenCard,
        `CARD_90_GIFT_${task.sourceCardInstanceId ?? 'NIGHTSHADE'}`,
        { emitDrawEvent: true, kept: true },
      );
    }
    return { ok: true };
  });

  // #91 放逐者伊格拉穆尔：宣告本局卡池中 1 个卡名 -> 所有对手公开展示手牌并弃置全部同名牌 ->
  // 若合计至少实际弃置 1 张，召唤者领取 1 次该卡召唤费中含有的全部能量标记
  registerShieldContinuation('CARD_91_IGRAMUL_DISCARD_NEXT', (ctx, payload, result) => {
    const remaining = (payload.remainingQueue as IgramulDiscardEntry[] | undefined) ?? [];
    const summonerId = payload.summonerId as string;
    const sourceCardInstanceId = payload.sourceCardInstanceId as string;
    const declaredCardId = Number(payload.declaredCardId);
    const prevCount = Number(payload.actualDiscardedCount ?? 0);
    const nextCount = result.replacedByShield ? prevCount : prevCount + 1;

    processIgramulDiscardQueue(
      ctx,
      remaining,
      summonerId,
      sourceCardInstanceId,
      declaredCardId,
      nextCount,
    );
  });

  registry.register(91, {
    onSummon: (ctx, self) => {
      const declarableCardIds = getDeclarableIgramulCardIds(ctx.state);
      ctx.pushInterrupt({
        type: 'DECLARE_IGRAMUL_CARD_NAME',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 91,
          declarableCardIds,
        },
        onResolveEffectId: 'CARD_91_IGRAMUL_DECLARE',
      });
    },
  });

  interrupts.register('CARD_91_IGRAMUL_DECLARE', (ctx, task, choice) => {
    const declaredCardId = choice.declaredCardId;
    const declarableIds = (task.payload.declarableCardIds as number[] | undefined) ?? [];
    if (typeof declaredCardId !== 'number' || !declarableIds.includes(declaredCardId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Invalid declaredCardId for Igramul: ${String(declaredCardId)}`,
      };
    }

    ctx.markUndoUnsafe();
    const summonerId = task.targetPlayerId;
    const sourceCardInstanceId = task.sourceCardInstanceId ?? 'card_91';
    const summonerIdx = ctx.state.players.findIndex((p) => p.id === summonerId);
    const opponents = getClockwisePlayerOrder(ctx.state, summonerIdx).filter(
      (p) => p.id !== summonerId,
    );

    // 所有对手公开展示当前全部手牌
    ctx.events.push({
      type: 'HAND_REVEALED',
      sourcePlayerId: summonerId,
      declaredCardId,
      revealedHands: opponents.map((opp) => ({
        playerId: opp.id,
        cards: opp.hand.map((c) => ({ cardInstanceId: c.instanceId, cardId: c.cardId })),
      })),
    });

    const matches: IgramulDiscardEntry[] = [];
    for (const opp of opponents) {
      for (const c of opp.hand) {
        if (c.cardId === declaredCardId) {
          matches.push({ playerId: opp.id, cardInstanceId: c.instanceId });
        }
      }
    }

    processIgramulDiscardQueue(ctx, matches, summonerId, sourceCardInstanceId, declaredCardId, 0);
    return { ok: true };
  });
}

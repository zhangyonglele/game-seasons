import { MONTHS_PER_YEAR, TOTAL_YEARS, getCardDefinition } from '@seasons/game-data';
import type { EnergySourceSlot } from '@seasons/protocol';
import { summonCardByFreeEffect } from '../../core/cardActions';
import type {
  CardScriptRegistry,
  InterruptHandlerRegistry,
} from '../../core/context';
import { drainPendingTriggers } from '../../core/eventBus';
import { resolveMandatoryDieResources } from '../../core/interrupt';
import { nextRandomInt } from '../../core/prng';
import { moveSeasonTrack } from '../../core/reducer';
import {
  changeCrystals,
  drawCardFromDeck,
  moveCardToDiscard,
  spendEnergySlotsToPool,
} from '../../core/resources';
import {
  registerShieldContinuation,
  requestCardRemovalWithShieldCheck,
} from '../../core/shieldOfZira';
import { getPlayerById, type CardInstance } from '../../core/state';
import {
  checkAndTriggerDroughtEnchantment,
  triggerArusCunningSchemes,
  triggerChronoRingForAllPlayers,
} from '../../expansions/enchantments';

/**
 * Batch 2C（5 张）：独立容器、免费召唤、重掷拦截与时间操纵
 * #04 水之护符、#07 时光之靴、#09 圣杯、#15 恶意之骰、#24 梦境药水
 */
export function registerBatch2CCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #04 水之护符：入场获任意 4 能量置于本牌独立容器（不计入 reserve，不触发溢出）
  registry.register(4, {
    onSummon: (ctx, self) => {
      ctx.pushInterrupt({
        type: 'CHOOSE_GAIN_ENERGY',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          count: 4,
          target: 'CARD_CONTAINER',
          targetCardInstanceId: self.instanceId,
          source: `CARD_04_${self.instanceId}`,
        },
        onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
      });
    },
  });

  // #07 时光之靴：入场选择前进或后退 1–3 格（第 1 年第 1 格禁止越界倒退）
  registry.register(7, {
    onSummon: (ctx, self) => {
      const absMonth = (ctx.state.board.year - 1) * MONTHS_PER_YEAR + (ctx.state.board.month - 1);
      const validDeltas = [-3, -2, -1, 1, 2, 3].filter((d) => absMonth + d >= 0);

      ctx.pushInterrupt({
        type: 'CHOOSE_TEMPORAL_SHIFT',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          validDeltas,
          currentYear: ctx.state.board.year,
          currentMonth: ctx.state.board.month,
        },
        onResolveEffectId: 'CARD_07_TEMPORAL_SHIFT',
      });
    },
  });

  interrupts.register('CARD_07_TEMPORAL_SHIFT', (ctx, task, choice) => {
    const delta = choice.delta;
    const validDeltas = (task.payload.validDeltas as number[] | undefined) ?? [];
    if (typeof delta !== 'number' || !validDeltas.includes(delta)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Temporal Boots delta must be one of [${validDeltas.join(', ')}], got ${String(delta)}`,
      };
    }

    const fromMonth = ctx.state.board.month;
    const move = moveSeasonTrack(
      ctx,
      delta,
      `CARD_07_${task.sourceCardInstanceId ?? 'TEMPORAL_BOOTS'}`,
    );
    const toMonth = ctx.state.board.month;

    // 0. #82 时计指环：单次推进 >= 3 格立即触发；否则累计至本轮净推进格数
    if (delta >= 3) {
      triggerChronoRingForAllPlayers(ctx);
    } else {
      ctx.state.board.roundPendingForwardSteps += delta;
    }

    // 1. 无论前进或倒退，只要跨越季节边界立刻更新季节并触发换季事件与 EK_09 干旱检查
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

    // 2. 向前跨过 12->1：第 1/2 年立刻跨年并解锁藏书（若未领过）；第 3 年设置延迟终局标记
    if (delta > 0 && move.crossedForwardYearBoundary) {
      if (ctx.state.board.year >= TOTAL_YEARS) {
        ctx.state.board.pendingGameEndAfterRound = true;
      } else {
        const fromYear = ctx.state.board.year;
        const toYear = (fromYear + 1) as 2 | 3;
        ctx.state.board.year = toYear;
        for (const player of ctx.state.players) {
          const unlocking = toYear === 2 ? player.libraryYear2 : player.libraryYear3;
          if (unlocking.length > 0) {
            player.hand.push(...unlocking);
            if (toYear === 2) {
              player.libraryYear2 = [];
            } else {
              player.libraryYear3 = [];
            }
          }
        }
        ctx.events.push({ type: 'YEAR_CHANGED', fromYear, toYear });
        triggerArusCunningSchemes(ctx, `YEAR_${fromYear}_TO_${toYear}_CARD_07`);
      }
    }

    drainPendingTriggers(ctx);
    return { ok: true };
  });

  // #09 圣杯：抽 4 张，免费召唤其中 1 张（需满足召唤等级），其余 3 张暗置弃置
  registry.register(9, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const revealed: CardInstance[] = [];
      for (let i = 0; i < 4; i++) {
        const card = drawCardFromDeck(ctx);
        if (card) revealed.push(card);
      }
      if (revealed.length === 0) return;

      // 召唤位已满或 4 张全部为不可免费入场牌（如 #56 梅索迪的魔灯）：无法免费召唤，全部暗置弃置
      const summonableCards = revealed.filter(
        (c) => !getCardDefinition(c.cardId).flags?.cannotEnterPlayViaOtherCards,
      );
      if (owner.inPlay.length >= owner.summoningGauge || summonableCards.length === 0) {
        for (const card of revealed) {
          moveCardToDiscard(ctx, card, owner.id, false, 'CARD_09_GAUGE_FULL');
        }
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARDS_FROM_REVEAL',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          reason: 'CARD_09_DIVINE_CHALICE',
          revealedCards: revealed,
          minSelect: 1,
          maxSelect: 1,
          actionOnSelect: 'FREE_SUMMON',
          discardRestFaceDown: true,
        },
        onResolveEffectId: 'CARD_09_DIVINE_CHALICE',
      });
    },
  });

  interrupts.register('CARD_09_DIVINE_CHALICE', (ctx, task, choice) => {
    const rawSelected = choice.selectedInstanceIds;
    if (!Array.isArray(rawSelected) || rawSelected.length !== 1 || typeof rawSelected[0] !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Divine Chalice requires selecting exactly 1 card instanceId',
      };
    }

    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const chosenId = rawSelected[0];
    const chosenCard = revealed.find((c) => c.instanceId === chosenId);
    if (!chosenCard) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${chosenId} is not among Divine Chalice revealed cards`,
      };
    }
    if (getCardDefinition(chosenCard.cardId).flags?.cannotEnterPlayViaOtherCards) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card #${chosenCard.cardId} cannot enter play via another card's effect`,
      };
    }

    // 其余 3 张暗置弃置
    for (const card of revealed) {
      if (card.instanceId !== chosenId) {
        moveCardToDiscard(ctx, card, task.targetPlayerId, false, 'CARD_09_DIVINE_CHALICE');
      }
    }

    // 免费召唤选中卡（豁免春神/水蛭/花瓶，正常触发自身 onSummon，支持套娃拉出第 2 张圣杯）
    summonCardByFreeEffect(ctx, task.targetPlayerId, chosenCard, 'CARD_09_DIVINE_CHALICE');
    return { ok: true };
  });

  // #15 恶意之骰：
  // 1. 回合开始前由 startActivePlayerTurn + CORE_CONFIRM_DIE_OF_MALICE 拦截；
  // 2. 若在自由行动阶段现召现掷，仅当原骰面没有任何能量/水晶且未结算任何骰面行动时才允许激活！
  registry.register(15, {
    canActivate: (ctx, player) => {
      const die = ctx.state.board.currentRoundDice.find((d) => d.id === player.selectedDieId);
      if (!die) return false;
      const face = die.faces[die.currentFaceIndex]!;
      // 若原骰面已有能量或水晶，或已发动坚定之骰/命运骰，则严禁再重掷
      if (player.turnFlags.steadfastDieUsed || player.turnFlags.destinyDieUsed) return false;
      if (face.energies.length > 0 || face.crystals > 0) return false;
      if (player.turnFlags.dieStarUsed || player.turnFlags.dieDrawUsed) return false;
      return true;
    },
    onActivate: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const die = ctx.state.board.currentRoundDice.find((d) => d.id === owner.selectedDieId);
      if (!die) return;

      ctx.markUndoUnsafe();
      const fromFaceIndex = die.currentFaceIndex;
      const toFaceIndex = nextRandomInt(ctx.state, 6);
      die.currentFaceIndex = toFaceIndex;

      ctx.events.push({
        type: 'DIE_REROLLED',
        playerId: owner.id,
        dieId: die.id,
        fromFaceIndex,
        toFaceIndex,
        sourceCardInstanceId: self.instanceId,
      });

      changeCrystals(ctx, owner.id, 2, `CARD_15_${self.instanceId}`);

      // 重新按新骰面结算强制资源与晶化光环（保留非季节骰来源已授予的晶化权限）
      const preserveNonDieTransmute = Boolean(owner.turnFlags.nonDieTransmuteGranted);
      owner.turnFlags.mandatoryDieResolved = false;
      owner.turnFlags.canTransmuteThisTurn = preserveNonDieTransmute;
      owner.turnFlags.hasNonIoTransmuteSource = preserveNonDieTransmute;
      owner.turnFlags.canTransmuteViaIoTransmuter = false;
      resolveMandatoryDieResources(ctx, owner.id);
    },
  });

  // #24 梦境药水：献祭本牌（或经齐拉之盾替代献祭齐拉之盾，均腾出 1 格位！）并弃光 reserve 全部能量，免费召唤手牌 1 张合法牌
  registerShieldContinuation('CARD_24_AFTER_SACRIFICE', (ctx, payload) => {
    const ownerId = payload.ownerId as string;
    const sourceInstanceId = payload.sourceInstanceId as string;
    const directId = payload.directId as string | undefined;
    const owner = getPlayerById(ctx.state, ownerId);

    // 弃光个人储备区全部能量（严格不影响 #04 水之护符）
    if (owner.reserve.length > 0) {
      const reserveSlots: EnergySourceSlot[] = owner.reserve.map((element) => ({
        source: 'RESERVE',
        element,
      }));
      spendEnergySlotsToPool(ctx, ownerId, reserveSlots, `CARD_24_${sourceInstanceId}`);
    }

    const eligibleHand = owner.hand.filter(
      (c) => !getCardDefinition(c.cardId).flags?.cannotEnterPlayViaOtherCards,
    );
    if (eligibleHand.length === 0) return;

    if (directId) {
      const idx = owner.hand.findIndex(
        (c) =>
          c.instanceId === directId &&
          !getCardDefinition(c.cardId).flags?.cannotEnterPlayViaOtherCards,
      );
      if (idx !== -1) {
        const [chosen] = owner.hand.splice(idx, 1);
        summonCardByFreeEffect(ctx, ownerId, chosen!, 'CARD_24_POTION_OF_DREAMS');
        return;
      }
    }

    ctx.pushInterrupt({
      type: 'CHOOSE_CARD_MODE_OR_OPTION',
      targetPlayerId: ownerId,
      sourceCardInstanceId: sourceInstanceId,
      payload: {
        cardId: 24,
        candidateHandCardIds: eligibleHand.map((c) => c.instanceId),
      },
      onResolveEffectId: 'CARD_24_POTION_OF_DREAMS_SUMMON',
    });
  });

  registry.register(24, {
    canActivate: (_ctx, player) => {
      // 献祭自身（或替代献祭齐拉之盾）后会腾出 1 个召唤位，且手牌须含至少 1 张可免费入场的牌
      const hasEligibleHand = player.hand.some(
        (c) => !getCardDefinition(c.cardId).flags?.cannotEnterPlayViaOtherCards,
      );
      return hasEligibleHand && player.inPlay.length - 1 < player.summoningGauge;
    },
    onActivate: (ctx, self, payload) => {
      const ownerId = self.ownerId!;
      const directId =
        typeof payload?.targetCardInstanceId === 'string'
          ? payload.targetCardInstanceId
          : undefined;

      requestCardRemovalWithShieldCheck(ctx, {
        playerId: ownerId,
        kind: 'SACRIFICE',
        cardInstanceId: self.instanceId,
        reason: 'ACTIVATE_CARD_24',
        continuationId: 'CARD_24_AFTER_SACRIFICE',
        continuationPayload: {
          ownerId,
          sourceInstanceId: self.instanceId,
          directId,
        },
      });
    },
  });

  interrupts.register('CARD_24_POTION_OF_DREAMS_SUMMON', (ctx, task, choice) => {
    const targetId = choice.cardInstanceId;
    if (typeof targetId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Potion of Dreams requires choice.cardInstanceId: string',
      };
    }

    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const idx = owner.hand.findIndex((c) => c.instanceId === targetId);
    if (idx === -1) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${targetId} is not in player hand`,
      };
    }
    if (getCardDefinition(owner.hand[idx]!.cardId).flags?.cannotEnterPlayViaOtherCards) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card #${owner.hand[idx]!.cardId} cannot enter play via another card's effect`,
      };
    }

    const [chosen] = owner.hand.splice(idx, 1);
    summonCardByFreeEffect(ctx, owner.id, chosen!, 'CARD_24_POTION_OF_DREAMS');
    return { ok: true };
  });
}

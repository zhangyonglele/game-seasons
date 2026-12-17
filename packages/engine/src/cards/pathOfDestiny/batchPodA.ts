import type { CardScriptRegistry, InterruptHandlerRegistry } from '../../core/context';
import {
  changeCrystals,
  changeSummoningGauge,
  checkAndPushReserveOverflow,
  gainEnergies,
} from '../../core/resources';
import {
  registerShieldContinuation,
  requestCardRemovalWithShieldCheck,
} from '../../core/shieldOfZira';
import { getEffectiveCardId, getPlayerById } from '../../core/state';

/**
 * Batch POD-A（6 张）：重置、动态费用、序章专属与轮末/时间监听牌
 * #71 龙魂、#72 熔岩之核、#73 命运捉弄、#75 艾希尔之泉、#76 科洛夫日晷、#82 时计指环
 */
export function registerBatchPodACards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #71 龙魂：付 1 水晶，重置己方 1 张非《龙魂》（且非拟态龙魂的渡鸦）的已横置牌
  registry.register(71, {
    canActivate: (_ctx, player, self) => {
      if (player.crystals < 1) return false;
      return player.inPlay.some(
        (c) =>
          c.isTapped &&
          c.instanceId !== self.instanceId &&
          c.cardId !== 71 &&
          getEffectiveCardId(c) !== 71,
      );
    },
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      changeCrystals(ctx, owner.id, -1, `CARD_71_${self.instanceId}`);

      const eligible = owner.inPlay.filter(
        (c) =>
          c.isTapped &&
          c.instanceId !== self.instanceId &&
          c.cardId !== 71 &&
          getEffectiveCardId(c) !== 71,
      );
      if (eligible.length === 0) return;

      const directTargetId =
        typeof payload?.targetCardInstanceId === 'string'
          ? payload.targetCardInstanceId
          : undefined;
      const chosenDirect = directTargetId
        ? eligible.find((c) => c.instanceId === directTargetId)
        : eligible.length === 1
          ? eligible[0]
          : undefined;

      if (chosenDirect) {
        chosenDirect.isTapped = false;
        ctx.events.push({
          type: 'CARD_STRAIGHTENED',
          playerId: owner.id,
          cardInstanceId: chosenDirect.instanceId,
          cardId: chosenDirect.cardId,
          source: `CARD_71_${self.instanceId}`,
        });
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 71,
          eligibleCardInstanceIds: eligible.map((c) => c.instanceId),
        },
        onResolveEffectId: 'CARD_71_DRAGONSOUL_STRAIGHTEN',
      });
    },
  });

  interrupts.register('CARD_71_DRAGONSOUL_STRAIGHTEN', (ctx, task, choice) => {
    const owner = getPlayerById(ctx.state, task.targetPlayerId);
    const targetId = choice.cardInstanceId;
    if (typeof targetId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Dragonsoul requires choice.cardInstanceId: string',
      };
    }
    const target = owner.inPlay.find(
      (c) =>
        c.instanceId === targetId &&
        c.isTapped &&
        c.instanceId !== task.sourceCardInstanceId &&
        c.cardId !== 71 &&
        getEffectiveCardId(c) !== 71,
    );
    if (!target) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${targetId} is not an eligible tapped non-Dragonsoul card in play`,
      };
    }
    target.isTapped = false;
    ctx.events.push({
      type: 'CARD_STRAIGHTENED',
      playerId: owner.id,
      cardInstanceId: target.instanceId,
      cardId: target.cardId,
      source: `CARD_71_${task.sourceCardInstanceId ?? 'DRAGONSOUL'}`,
    });
    return { ok: true };
  });

  // #72 熔岩之核：
  // - 常时：对手常规召唤牌时得 1 火（溢出立即向持有者压入跨玩家溢出弃置中断）
  // - 激活：获得 3 火并献祭自身（支持 #63 齐拉之盾替代）
  registerShieldContinuation('CARD_72_AFTER_SACRIFICE', (ctx, payload) => {
    const ownerId = payload.ownerId as string;
    checkAndPushReserveOverflow(ctx, ownerId);
  });

  registry.register(72, {
    shouldTriggerEvent: {
      CARD_SUMMONED: (_ctx, self, ev) =>
        ev.source === 'HAND' && ev.playerId !== self.ownerId,
    },
    onEvent: {
      CARD_SUMMONED: (ctx, self, ev) => {
        if (ev.source !== 'HAND' || ev.playerId === self.ownerId) return;
        gainEnergies(ctx, self.ownerId!, ['fire'], 'RESERVE', `CARD_72_${self.instanceId}`, {
          checkOverflow: true,
        });
      },
    },
    onActivate: (ctx, self) => {
      const ownerId = self.ownerId!;
      gainEnergies(
        ctx,
        ownerId,
        ['fire', 'fire', 'fire'],
        'RESERVE',
        `CARD_72_ACTIVATE_${self.instanceId}`,
        { checkOverflow: false },
      );
      requestCardRemovalWithShieldCheck(ctx, {
        playerId: ownerId,
        kind: 'SACRIFICE',
        cardInstanceId: self.instanceId,
        reason: 'ACTIVATE_CARD_72',
        continuationId: 'CARD_72_AFTER_SACRIFICE',
        continuationPayload: { ownerId },
      });
    },
  });

  // #73 命运捉弄：序章专属牌（由 PRELUDE_TWIST_OF_FATE 状态机接管，正局不可召唤）
  registry.register(73, {
    canSummon: () => false,
  });

  // #75 艾希尔之泉：轮末若无手牌，获得 3 水晶（严格在推进时间轴及跨年领藏书前判定）
  registry.register(75, {
    shouldTriggerEvent: {
      ROUND_END: (ctx, self) => getPlayerById(ctx.state, self.ownerId!).hand.length === 0,
    },
    onEvent: {
      ROUND_END: (ctx, self) => {
        const owner = getPlayerById(ctx.state, self.ownerId!);
        if (owner.hand.length === 0) {
          changeCrystals(ctx, owner.id, 3, `CARD_75_${self.instanceId}`);
        }
      },
    },
  });

  // #76 科洛夫日晷：入场召唤等级 +2；轮末重掷时间骰由 reducer.ts 的 COLOF_REROLL_TIME_DIE 阶段统一调度
  registry.register(76, {
    onSummon: (ctx, self) => {
      changeSummoningGauge(ctx, self.ownerId!, 2, `CARD_76_${self.instanceId}`);
    },
  });

  // #82 时计指环：常时监听季节指示物单次/单轮净推进 >= 3 格（由 reducer.ts / batch2c.ts 触发 CARD_82_CHRONO_RING）
  registry.register(82, {});
}

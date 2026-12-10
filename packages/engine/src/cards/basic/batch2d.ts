import { getCardDefinition } from '@seasons/game-data';
import { bounceCardToHand, sacrificeCardInPlay } from '../../core/cardActions';
import type {
  CardScriptRegistry,
  InterruptHandlerRegistry,
} from '../../core/context';
import { changeCrystals, drawCardFromDeck, gainEnergies } from '../../core/resources';
import {
  getClockwisePlayerOrder,
  getPlayerById,
  type CardInstance,
} from '../../core/state';

/**
 * Batch 2D（5 张）：跨玩家中断与对手交互神仆
 * #10 虔诚的西拉斯、#11 贪婪的菲格里姆、#12 先知娜莉亚、#17 长颈阿姆苏格、#21 灰脸路易斯
 */
export function registerBatch2DCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #10 虔诚的西拉斯：每位场上有牌的对手按顺时针依次献祭 1 张场上牌（LIFO 逆序压栈）
  registry.register(10, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const clockwiseOpponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== self.ownerId && p.inPlay.length > 0,
      );

      // 逆序压栈 -> 顺时针第一位对手位于栈顶最先响应
      for (let i = clockwiseOpponents.length - 1; i >= 0; i--) {
        const opp = clockwiseOpponents[i]!;
        ctx.pushInterrupt({
          type: 'OPPONENT_SACRIFICE_CARD',
          targetPlayerId: opp.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 10,
            sourcePlayerId: self.ownerId,
          },
          onResolveEffectId: 'CARD_10_SYLLAS_SACRIFICE',
        });
      }
    },
  });

  interrupts.register('CARD_10_SYLLAS_SACRIFICE', (ctx, task, choice) => {
    const targetPlayer = getPlayerById(ctx.state, task.targetPlayerId);
    // 防御：若轮到该对手时其场上已无牌（被前面连带效果清空），直接通过
    if (targetPlayer.inPlay.length === 0) {
      return { ok: true };
    }

    const cardInstanceId = choice.cardInstanceId;
    if (typeof cardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Syllas requires choice.cardInstanceId: string',
      };
    }

    const exists = targetPlayer.inPlay.some((c) => c.instanceId === cardInstanceId);
    if (!exists) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${cardInstanceId} is not in ${targetPlayer.id}'s play area`,
      };
    }

    sacrificeCardInPlay(ctx, targetPlayer.id, cardInstanceId, 'CARD_10_SYLLAS');
    return { ok: true };
  });

  // #11 贪婪的菲格里姆：每次换季时每位对手交给你 1 水晶（对手 0 水晶则偷取 0）
  registry.register(11, {
    onEvent: {
      SEASON_CHANGED: (ctx, self) => {
        const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
        const clockwiseOpponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
          (p) => p.id !== self.ownerId,
        );

        let totalStolen = 0;
        for (const opp of clockwiseOpponents) {
          const stolen = Math.min(1, opp.crystals);
          if (stolen > 0) {
            changeCrystals(ctx, opp.id, -stolen, `CARD_11_${self.instanceId}`);
            totalStolen += stolen;
          }
        }

        if (totalStolen > 0) {
          changeCrystals(ctx, self.ownerId!, totalStolen, `CARD_11_${self.instanceId}`);
        }
      },
    },
  });

  // #12 先知娜莉亚：抽等于玩家数的牌，自留 1 张，其余每人分 1 张（定向秘密分配）
  registry.register(12, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const clockwiseIds = getClockwisePlayerOrder(ctx.state, ownerIdx).map((p) => p.id);
      const revealed: CardInstance[] = [];
      for (let i = 0; i < clockwiseIds.length; i++) {
        const card = drawCardFromDeck(ctx);
        if (card) revealed.push(card);
      }
      if (revealed.length === 0) return;

      ctx.pushInterrupt({
        type: 'DISTRIBUTE_CARDS',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 12,
          revealedCards: revealed,
          recipientPlayerIds: clockwiseIds.slice(0, revealed.length),
        },
        onResolveEffectId: 'CARD_12_NARIA_DISTRIBUTE',
      });
    },
  });

  interrupts.register('CARD_12_NARIA_DISTRIBUTE', (ctx, task, choice) => {
    const assignments = choice.assignments;
    if (!assignments || typeof assignments !== 'object' || Array.isArray(assignments)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Naria requires choice.assignments: Record<playerId, cardInstanceId>',
      };
    }

    const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
    const recipientIds = (task.payload.recipientPlayerIds as string[] | undefined) ?? [];
    const assignmentRecord = assignments as Record<string, unknown>;

    const assignedCardIds = new Set<string>();
    const revealedById = new Map(revealed.map((c) => [c.instanceId, c]));

    for (const pid of recipientIds) {
      const cid = assignmentRecord[pid];
      if (typeof cid !== 'string' || !revealedById.has(cid)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Invalid or missing card assignment for player ${pid}`,
        };
      }
      if (assignedCardIds.has(cid)) {
        return {
          ok: false,
          errorCode: 'INVALID_INTERRUPT_CHOICE',
          message: `Card ${cid} assigned to multiple players`,
        };
      }
      assignedCardIds.add(cid);
    }

    for (const pid of recipientIds) {
      const cid = assignmentRecord[pid] as string;
      const card = revealedById.get(cid)!;
      const player = getPlayerById(ctx.state, pid);
      card.ownerId = pid;
      player.hand.push(card);
      ctx.events.push({
        type: 'CARD_DRAWN',
        playerId: pid,
        cardInstanceId: card.instanceId,
        cardId: card.cardId,
        kept: true,
        source: `CARD_12_${task.sourceCardInstanceId ?? 'NARIA'}`,
      });
    }

    return { ok: true };
  });

  // #17 长颈阿姆苏格：包括召唤者在内，所有场上有至少 1 张魔器（ITEM）的玩家顺时针依次收回 1 张魔器到手牌
  registry.register(17, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const clockwiseWithItem = getClockwisePlayerOrder(ctx.state, ownerIdx).filter((p) =>
        p.inPlay.some((c) => getCardDefinition(c.cardId).category === 'ITEM'),
      );

      // 逆序压栈 -> 从召唤者起顺时针依次响应
      for (let i = clockwiseWithItem.length - 1; i >= 0; i--) {
        const player = clockwiseWithItem[i]!;
        ctx.pushInterrupt({
          type: 'PLAYER_BOUNCE_ITEM',
          targetPlayerId: player.id,
          sourceCardInstanceId: self.instanceId,
          payload: {
            cardId: 17,
            sourcePlayerId: self.ownerId,
          },
          onResolveEffectId: 'CARD_17_AMSUG_BOUNCE',
        });
      }
    },
  });

  interrupts.register('CARD_17_AMSUG_BOUNCE', (ctx, task, choice) => {
    const targetPlayer = getPlayerById(ctx.state, task.targetPlayerId);
    const itemsInPlay = targetPlayer.inPlay.filter(
      (c) => getCardDefinition(c.cardId).category === 'ITEM',
    );
    if (itemsInPlay.length === 0) {
      return { ok: true };
    }

    const cardInstanceId = choice.cardInstanceId;
    if (typeof cardInstanceId !== 'string') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Amsug Longneck requires choice.cardInstanceId: string',
      };
    }

    const chosen = itemsInPlay.find((c) => c.instanceId === cardInstanceId);
    if (!chosen) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Card ${cardInstanceId} is not an ITEM in ${targetPlayer.id}'s play area`,
      };
    }

    // bounceCardToHand 自动处理 #04 容器清空与 #18 附魔魔典降容溢出检查
    bounceCardToHand(ctx, targetPlayer.id, chosen.instanceId, 'CARD_17_AMSUG');
    return { ok: true };
  });

  // #21 灰脸路易斯：选择 1 名对手，复制其个人储备区全部能量（含魔典，不含水护符/坩埚）
  registry.register(21, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const opponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== self.ownerId,
      );
      if (opponents.length === 0) return;

      ctx.pushInterrupt({
        type: 'CHOOSE_OPPONENT_TARGET',
        targetPlayerId: self.ownerId!,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 21,
          candidatePlayerIds: opponents.map((p) => p.id),
        },
        onResolveEffectId: 'CARD_21_LEWIS_COPY',
      });
    },
  });

  interrupts.register('CARD_21_LEWIS_COPY', (ctx, task, choice) => {
    const targetOpponentId = choice.targetPlayerId;
    const candidates = (task.payload.candidatePlayerIds as string[] | undefined) ?? [];
    if (typeof targetOpponentId !== 'string' || !candidates.includes(targetOpponentId)) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: `Lewis Greyface requires choice.targetPlayerId in [${candidates.join(', ')}]`,
      };
    }

    const opponent = getPlayerById(ctx.state, targetOpponentId);
    if (opponent.reserve.length > 0) {
      // 仅复制 opponent.reserve（严格不包含对手 #04 水之护符 / #35 贪婪坩埚上的能量），并检查己方上限溢出
      gainEnergies(
        ctx,
        task.targetPlayerId,
        [...opponent.reserve],
        'RESERVE',
        `CARD_21_${task.sourceCardInstanceId ?? 'LEWIS'}`,
        { checkOverflow: true },
      );
    }

    return { ok: true };
  });
}

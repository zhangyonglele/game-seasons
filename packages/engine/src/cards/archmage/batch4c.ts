import type { ElementType } from '@seasons/game-data';
import { EnergySourceSlotSchema, type EnergySourceSlot } from '@seasons/protocol';
import { notifyCardLeftPlay } from '../../core/cardActions';
import type {
  ActionContext,
  CardScriptRegistry,
  InterruptHandlerRegistry,
} from '../../core/context';
import {
  addCardToHand,
  canSpendEnergySlots,
  changeCrystals,
  changeSummoningGauge,
  drawCardFromDeck,
  gainEnergies,
  getAvailableEnergyInPool,
  spendEnergySlotsToPool,
} from '../../core/resources';
import { requestCardRemovalWithShieldCheck } from '../../core/shieldOfZira';
import {
  getClockwisePlayerOrder,
  getPlayerById,
  isSpendableEnergyContainerCard,
  type PlayerState,
} from '../../core/state';

function getSpendableWaterSlots(player: PlayerState): EnergySourceSlot[] {
  const slots: EnergySourceSlot[] = [];
  if (player.reserve.includes('water')) {
    slots.push({ source: 'RESERVE', element: 'water' });
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card) && card.storedEnergies.includes('water')) {
      slots.push({ source: 'CARD', cardInstanceId: card.instanceId, element: 'water' });
    }
  }
  return slots;
}

function transferDamnedSoul(
  ctx: ActionContext,
  ownerId: string,
  soulInstanceId: string,
  waterSlot: EnergySourceSlot,
): boolean {
  const owner = getPlayerById(ctx.state, ownerId);
  if (waterSlot.element !== 'water' || !canSpendEnergySlots(owner, [waterSlot]).ok) {
    return false;
  }

  const cardIdx = owner.inPlay.findIndex((c) => c.instanceId === soulInstanceId && c.cardId === 50);
  if (cardIdx === -1) return false;

  spendEnergySlotsToPool(ctx, owner.id, [waterSlot], `CARD_50_TRANSFER_${soulInstanceId}`);

  const ownerIdx = ctx.state.players.findIndex((p) => p.id === owner.id);
  const nextPlayer = ctx.state.players[(ownerIdx + 1) % ctx.state.players.length]!;
  const [soul] = owner.inPlay.splice(cardIdx, 1);

  // 官方裁定：无视下家召唤等级直接移入其场上，且立刻重置竖直（同一轮下家可继续传走）
  soul!.ownerId = nextPlayer.id;
  soul!.isTapped = false;
  nextPlayer.inPlay.push(soul!);

  ctx.events.push({
    type: 'CARD_TRANSFERRED',
    fromPlayerId: owner.id,
    toPlayerId: nextPlayer.id,
    cardInstanceId: soul!.instanceId,
    cardId: 50,
  });

  notifyCardLeftPlay(ctx, soul!.instanceId);
  return true;
}

/**
 * Batch 4C（7 张）：高交互神仆、税费阻断与所有权转移牌
 * #33 奥术水蛭、#38 阿戈斯恶魔、#39 深邃凝视提图斯、#40 风元素、
 * #41 窃贼仙灵、#49 夜影西德、#50 奥尼斯的诅咒之魂
 */
export function registerBatch4CCards(
  registry: CardScriptRegistry,
  interrupts: InterruptHandlerRegistry,
): void {
  // #33 奥术水蛭：对手从手牌常规召唤任何卡牌（含 0 费牌）前，须先交给你 1 水晶（免费召唤豁免；付不起则不可召）
  registry.register(33, {
    getOpponentSummonTax: (_ctx, _self, _summoner, _target, source) =>
      source === 'HAND' ? 1 : 0,
  });

  // #38 阿戈斯恶魔：按顺时针序，每位对手召唤等级 -1（超上限不献祭）并强制抽 1 张牌（必留）
  registry.register(38, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const opponentsClockwise = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== self.ownerId,
      );

      for (const opp of opponentsClockwise) {
        changeSummoningGauge(ctx, opp.id, -1, `CARD_38_${self.instanceId}`);
        const drawn = drawCardFromDeck(ctx);
        if (drawn) {
          addCardToHand(ctx, opp.id, drawn, `CARD_38_${self.instanceId}`, {
            emitDrawEvent: true,
            kept: true,
          });
        }
      }
    },
  });

  // #39 深邃凝视提图斯：轮末按顺时针向每位对手收 1 水晶；若任一对手 0 水晶付不起，先收完能付的对手再献祭本牌
  registry.register(39, {
    onEvent: {
      ROUND_END: (ctx, self) => {
        const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
        const opponentsClockwise = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
          (p) => p.id !== self.ownerId,
        );

        let anyOpponentBroke = false;
        let totalStolen = 0;

        for (const opp of opponentsClockwise) {
          if (opp.crystals >= 1) {
            changeCrystals(ctx, opp.id, -1, `CARD_39_${self.instanceId}`);
            totalStolen += 1;
          } else {
            anyOpponentBroke = true;
          }
        }

        if (totalStolen > 0) {
          changeCrystals(ctx, self.ownerId!, totalStolen, `CARD_39_${self.instanceId}`);
        }

        if (anyOpponentBroke) {
          requestCardRemovalWithShieldCheck(ctx, {
            playerId: self.ownerId!,
            kind: 'SACRIFICE',
            cardInstanceId: self.instanceId,
            reason: 'CARD_39_TITUS_BROKE',
          });
        }
      },
    },
  });

  // #40 风元素：按顺时针将所有对手个人储备区（含魔典，不含水护符/坩埚）中的全部非风能量转为风能量（有限风池耗尽保护）
  registry.register(40, {
    onSummon: (ctx, self) => {
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === self.ownerId);
      const opponentsClockwise = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== self.ownerId,
      );

      for (const opp of opponentsClockwise) {
        const nonAirElements: ElementType[] = opp.reserve.filter((el) => el !== 'air');
        if (nonAirElements.length === 0) continue;

        const availAir = getAvailableEnergyInPool(ctx.state, 'air');
        const convertCount = Math.min(nonAirElements.length, availAir);
        if (convertCount <= 0) continue;

        const toConvert = nonAirElements.slice(0, convertCount);
        const removeSlots: EnergySourceSlot[] = toConvert.map((element) => ({
          source: 'RESERVE',
          element,
        }));

        spendEnergySlotsToPool(ctx, opp.id, removeSlots, `CARD_40_${self.instanceId}`);
        gainEnergies(
          ctx,
          opp.id,
          Array.from({ length: convertCount }, () => 'air' as const),
          'RESERVE',
          `CARD_40_${self.instanceId}`,
          { checkOverflow: false },
        );
      }
    },
  });

  // #41 窃贼仙灵：每当对手激活卡牌，偷取其 1 水晶并额外 +1 水晶（对手 0 水晶仍可激活且仙灵持有者仍 +1）
  registry.register(41, {
    shouldTriggerEvent: {
      CARD_ACTIVATED: (_ctx, self, ev) => ev.playerId !== self.ownerId,
    },
    onEvent: {
      CARD_ACTIVATED: (ctx, self, ev) => {
        if (ev.playerId === self.ownerId) return;
        const actor = getPlayerById(ctx.state, ev.playerId);
        const stolen = Math.min(1, actor.crystals);
        if (stolen > 0) {
          changeCrystals(ctx, actor.id, -stolen, `CARD_41_${self.instanceId}`);
        }
        changeCrystals(ctx, self.ownerId!, stolen + 1, `CARD_41_${self.instanceId}`);
      },
    },
  });

  // #49 夜影西德：入场若严格独占全场水晶第一（交完水蛭税后再判），从每位对手偷取最多 5 水晶
  registry.register(49, {
    onSummon: (ctx, self) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const ownerIdx = ctx.state.players.findIndex((p) => p.id === owner.id);
      const opponents = getClockwisePlayerOrder(ctx.state, ownerIdx).filter(
        (p) => p.id !== owner.id,
      );

      const isStrictlyHighest = opponents.every((opp) => owner.crystals > opp.crystals);
      if (!isStrictlyHighest) return;

      let totalStolen = 0;
      for (const opp of opponents) {
        const stolen = Math.min(5, opp.crystals);
        if (stolen > 0) {
          changeCrystals(ctx, opp.id, -stolen, `CARD_49_${self.instanceId}`);
          totalStolen += stolen;
        }
      }

      if (totalStolen > 0) {
        changeCrystals(ctx, owner.id, totalStolen, `CARD_49_${self.instanceId}`);
      }
    },
  });

  // #50 奥尼斯的诅咒之魂：
  // - 仅初次召唤入场时：+10 水晶 & +1 水能量
  // - 激活：弃 1 水能量（储备区或水之护符）移交给左手边下家（无视下家召唤等级，并重置为竖直可继续传递）
  // - 轮末常时：当前持有者 -3 水晶（最低 0）
  registry.register(50, {
    onSummon: (ctx, self) => {
      const ownerId = self.ownerId!;
      changeCrystals(ctx, ownerId, 10, `CARD_50_SUMMON_${self.instanceId}`);
      gainEnergies(ctx, ownerId, ['water'], 'RESERVE', `CARD_50_SUMMON_${self.instanceId}`, {
        checkOverflow: true,
      });
    },
    canActivate: (_ctx, player) => getSpendableWaterSlots(player).length >= 1,
    onActivate: (ctx, self, payload) => {
      const owner = getPlayerById(ctx.state, self.ownerId!);
      const parsedSlot = EnergySourceSlotSchema.safeParse(payload?.energySource);
      if (
        parsedSlot.success &&
        parsedSlot.data.element === 'water' &&
        canSpendEnergySlots(owner, [parsedSlot.data]).ok
      ) {
        transferDamnedSoul(ctx, owner.id, self.instanceId, parsedSlot.data);
        return;
      }

      const waterSlots = getSpendableWaterSlots(owner);
      if (waterSlots.length === 0) return;

      if (waterSlots.length === 1) {
        transferDamnedSoul(ctx, owner.id, self.instanceId, waterSlots[0]!);
        return;
      }

      ctx.pushInterrupt({
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: owner.id,
        sourceCardInstanceId: self.instanceId,
        payload: {
          cardId: 50,
          soulInstanceId: self.instanceId,
          availableSlots: waterSlots,
        },
        onResolveEffectId: 'CARD_50_ONYS_CHOOSE_WATER',
      });
    },
    onEvent: {
      ROUND_END: (ctx, self) => {
        changeCrystals(ctx, self.ownerId!, -3, `CARD_50_ROUND_END_${self.instanceId}`);
      },
    },
  });

  interrupts.register('CARD_50_ONYS_CHOOSE_WATER', (ctx, task, choice) => {
    const parsedSlot = EnergySourceSlotSchema.safeParse(choice.energySource);
    if (!parsedSlot.success || parsedSlot.data.element !== 'water') {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Damned Soul of Onys requires a water EnergySourceSlot',
      };
    }
    const soulId =
      (task.payload.soulInstanceId as string | undefined) ?? task.sourceCardInstanceId ?? '';
    const ok = transferDamnedSoul(ctx, task.targetPlayerId, soulId, parsedSlot.data);
    if (!ok) {
      return {
        ok: false,
        errorCode: 'INVALID_INTERRUPT_CHOICE',
        message: 'Selected water energy source is not available to transfer Damned Soul of Onys',
      };
    }
    return { ok: true };
  });
}

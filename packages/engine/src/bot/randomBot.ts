import {
  ELEMENTS_ORDER,
  MAX_BONUSES_PER_GAME,
  getCardDefinition,
  getEffectiveCardTimings,
  type ElementType,
} from '@seasons/game-data';
import type { EnergySourceSlot, PlayerCommand } from '@seasons/protocol';
import { computeSummonCost, resolveSummonPayment } from '../core/cost';
import {
  createRuleContext,
  defaultCardRegistry,
  type CardScriptRegistry,
} from '../core/context';
import { nextRandomInt, type RngHolder } from '../core/prng';
import {
  canPlayerTransmuteNow,
  getAvailableEnergyInPool,
  getReserveCapacity,
  getTotalAvailableEnergiesInPool,
} from '../core/resources';
import {
  getEffectiveCardId,
  getPlayerById,
  isCardSilenced,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type GameState,
} from '../core/state';
import { getSpecialAbilityTokenUsability } from '../expansions/specialAbilityTokens';

/**
 * 返回当前状态必须提交指令的玩家 ID（优先中断栈顶目标玩家）。
 */
export function getExpectedActorId(state: GameState): string | null {
  if (state.phase === 'GAME_OVER') return null;
  if (state.interruptStack.length > 0) {
    return state.interruptStack[state.interruptStack.length - 1]!.targetPlayerId;
  }
  if (state.phase === 'PRELUDE_DRAFT' && state.prelude) {
    if (state.prelude.mode === 'EK_01_SELECT_9_OF_18' && state.prelude.pendingMultiSelectPicks) {
      for (const p of state.players) {
        if (state.prelude.pendingMultiSelectPicks[p.id] === null) {
          return p.id;
        }
      }
      return null;
    }
    for (const p of state.players) {
      if (state.prelude.pendingDraftPicks[p.id] === null) {
        return p.id;
      }
    }
    return null;
  }
  if (state.phase === 'PRELUDE_SPLIT' && state.prelude) {
    for (const p of state.players) {
      if (!state.prelude.splitSubmitted[p.id]) {
        return p.id;
      }
    }
    return null;
  }
  if (state.phase === 'PRELUDE_TOKEN_PICK' && state.prelude) {
    for (const p of state.players) {
      if (!state.prelude.pendingTokenPicks?.[p.id]) {
        return p.id;
      }
    }
    return null;
  }
  if (
    state.phase === 'ROUND_ROLL_DICE' ||
    state.phase === 'ROUND_PICK_DICE' ||
    state.phase === 'PLAYER_TURN'
  ) {
    return state.players[state.activePlayerIndex]?.id ?? null;
  }
  return null;
}

/**
 * 判断手牌 / 先知奥图斯公共区 / 肥沃坟墓弃牌堆中的某张牌当前是否合法可召唤，供 UI 发光高亮与不可用原因提示复用。
 */
export function getCardSummonability(
  state: GameState,
  playerId: string,
  cardInstanceId: string,
  registry: CardScriptRegistry = defaultCardRegistry,
  fromZone: 'HAND' | 'OTUS' | 'DISCARD' = 'HAND',
): { canSummon: true } | { canSummon: false; reason: string } {
  if (state.phase !== 'PLAYER_TURN' || state.interruptStack.length > 0) {
    return { canSummon: false, reason: '当前不在自由行动阶段' };
  }
  const active = state.players[state.activePlayerIndex];
  if (!active || active.id !== playerId) {
    return { canSummon: false, reason: '非当前回合玩家' };
  }
  if (
    state.board.activeEnchantmentId === 'EK_04_ENTANGLING_ROOTS' &&
    active.turnFlags.handSummonsThisTurn >= 1
  ) {
    return { canSummon: false, reason: '结界【纠缠之根】：每回合仅可常规召唤 1 张牌' };
  }

  let card: CardInstance | undefined;
  if (fromZone === 'HAND') {
    card = active.hand.find((c) => c.instanceId === cardInstanceId);
    if (!card) {
      return { canSummon: false, reason: '手牌中不存在该卡牌' };
    }
  } else if (fromZone === 'OTUS') {
    if (active.turnFlags.summonedFromOtusThisTurn) {
      return { canSummon: false, reason: '本回合已从先知奥图斯公共区召唤过 1 张牌' };
    }
    for (const entry of state.board.otusZone) {
      const owner = state.players.find((p) => p.id === entry.ownerId);
      const sourceCard = owner?.inPlay.find((c) => c.instanceId === entry.sourceInstanceId);
      if (!sourceCard || isCardSilenced(state, sourceCard)) continue;
      const found = entry.cards.find((c) => c.instanceId === cardInstanceId);
      if (found) {
        card = found;
        break;
      }
    }
    if (!card) {
      return { canSummon: false, reason: '该卡牌不在有效的先知奥图斯公共区中' };
    }
  } else {
    if (state.board.activeEnchantmentId !== 'POD_07_FERTILE_GRAVE') {
      return { canSummon: false, reason: '本局未启用肥沃坟墓结界' };
    }
    if (active.usedFertileGrave) {
      return { canSummon: false, reason: '本局已使用过肥沃坟墓召唤' };
    }
    if (!active.turnFlags.mandatoryDieResolved) {
      return { canSummon: false, reason: '须先结算完季节骰强制动作' };
    }
    card = state.discardPile.find((c) => c.instanceId === cardInstanceId);
    if (!card) {
      return { canSummon: false, reason: '弃牌堆中不存在该卡牌' };
    }
  }

  if (card.cardId <= 0) {
    return { canSummon: false, reason: '暗置隐藏卡牌' };
  }
  if (getCardDefinition(card.cardId).cost.unplayableInTournament) {
    return { canSummon: false, reason: '该卡牌在锦标赛正局中不可召唤' };
  }
  if (active.inPlay.length >= active.summoningGauge) {
    return {
      canSummon: false,
      reason: `召唤等级不足 (${active.inPlay.length}/${active.summoningGauge})`,
    };
  }
  const ctx = createRuleContext(state, registry);
  const script = ctx.getCardScript(card.cardId);
  if (script.canSummon && !script.canSummon(ctx, active, card)) {
    return { canSummon: false, reason: '未满足该卡牌召唤前置条件' };
  }
  const computed = computeSummonCost(ctx, active, card, 'HAND');
  if (computed.isDynamicElementChoice) {
    const totalTaxCrystals = computed.opponentTaxes.reduce((sum, t) => sum + t.crystals, 0);
    if (active.crystals < totalTaxCrystals) {
      return {
        canSummon: false,
        reason: `Need ${totalTaxCrystals} crystals for summon tax, have ${active.crystals}`,
      };
    }
    const spendableCount =
      active.reserve.length +
      active.inPlay
        .filter((c) => isSpendableEnergyContainerCard(c, state))
        .reduce((sum, c) => sum + c.storedEnergies.length, 0);
    const minRequired =
      state.board.activeEnchantmentId === 'EK_05_NATURE_SPIRIT' &&
      !active.inPlay.some((c) => getEffectiveCardId(c) === 20 && !isCardSilenced(state, c))
        ? 2
        : 1;
    if (spendableCount < minRequired) {
      return {
        canSummon: false,
        reason: `至少需要 ${minRequired} 枚可用能量以召唤元素护符`,
      };
    }
    return { canSummon: true };
  }
  const payment = resolveSummonPayment(active, computed, undefined, state);
  if (!payment.ok) {
    return { canSummon: false, reason: payment.message };
  }
  return { canSummon: true };
}

/**
 * 判断场上某张牌当前是否合法可激活，供 UI 高亮与 Tooltip 复用。
 */
export function getCardActivatability(
  state: GameState,
  playerId: string,
  cardInstanceId: string,
  registry: CardScriptRegistry = defaultCardRegistry,
): { canActivate: true } | { canActivate: false; reason: string } {
  if (state.phase !== 'PLAYER_TURN' || state.interruptStack.length > 0) {
    return { canActivate: false, reason: '当前不在自由行动阶段' };
  }
  const active = state.players[state.activePlayerIndex];
  if (!active || active.id !== playerId) {
    return { canActivate: false, reason: '非当前回合玩家' };
  }
  const card = active.inPlay.find((c) => c.instanceId === cardInstanceId);
  if (!card) {
    return { canActivate: false, reason: '场上不存在该卡牌' };
  }
  if (isCardSilenced(state, card)) {
    return { canActivate: false, reason: '已被阿戈斯缠绕草锁死，效果失效' };
  }
  if (card.isTapped) {
    return { canActivate: false, reason: '本轮已横置激活' };
  }
  const effectiveId = getEffectiveCardId(card);
  const def = getCardDefinition(effectiveId);
  const timings = getEffectiveCardTimings(def, state.config.useBgaBalanceErrata);
  if (!timings.includes('ACTIVATE')) {
    return { canActivate: false, reason: '该卡牌无主动激活效果' };
  }
  const ctx = createRuleContext(state, registry);
  const script = ctx.getCardScript(effectiveId);
  if (script.canActivate && !script.canActivate(ctx, active, card)) {
    return { canActivate: false, reason: '未满足激活前置条件' };
  }
  return { canActivate: true };
}

function buildAvailableEnergyChoices(state: GameState, count: number): ElementType[] {
  const poolTotal = getTotalAvailableEnergiesInPool(state);
  const targetCount = Math.min(count, poolTotal);
  const picked: ElementType[] = [];
  const remainingPool: Record<ElementType, number> = {
    water: getAvailableEnergyInPool(state, 'water'),
    earth: getAvailableEnergyInPool(state, 'earth'),
    fire: getAvailableEnergyInPool(state, 'fire'),
    air: getAvailableEnergyInPool(state, 'air'),
  };

  for (let i = 0; i < targetCount; i++) {
    const avail = ELEMENTS_ORDER.filter((el) => remainingPool[el] > 0);
    if (avail.length === 0) break;
    const el = avail[i % avail.length]!;
    picked.push(el);
    if (state.config.finiteEnergyPool) {
      remainingPool[el] -= 1;
    }
  }
  return picked;
}

/**
 * 枚举指定玩家在当前状态下的全部合法动作（供 RandomBot、Fuzz 压测与未来 AI 复用）。
 */
export function getLegalCommands(
  state: GameState,
  playerId: string,
  registry: CardScriptRegistry = defaultCardRegistry,
): PlayerCommand[] {
  if (getExpectedActorId(state) !== playerId) {
    return [];
  }

  // 1. 中断栈响应枚举
  if (state.interruptStack.length > 0) {
    const top = state.interruptStack[state.interruptStack.length - 1]!;
    const player = getPlayerById(state, playerId);
    const cmds: PlayerCommand[] = [];

    switch (top.type) {
      case 'DISCARD_EXCESS_ENERGY': {
        const cap = getReserveCapacity(createRuleContext(state, registry), player);
        const excess = Math.max(0, player.reserve.length - cap);
        // 提供前截断与后截断两种合法弃置组合供 Fuzz 多样化采样
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { elements: player.reserve.slice(0, excess) },
        });
        if (player.reserve.length > excess && excess > 0) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { elements: player.reserve.slice(player.reserve.length - excess) },
          });
        }
        return cmds;
      }

      case 'CHOOSE_GAIN_ENERGY': {
        const count = Number(top.payload.count ?? 0);
        const poolTotal = getTotalAvailableEnergiesInPool(state);
        const requiredCount = Math.min(count, poolTotal);
        if (requiredCount === 0) {
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { elements: [] },
            },
          ];
        }
        // 生成同色候选 + 混色候选
        for (const el of ELEMENTS_ORDER) {
          if (getAvailableEnergyInPool(state, el) >= requiredCount) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { elements: Array.from({ length: requiredCount }, () => el) },
            });
          }
        }
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { elements: buildAvailableEnergyChoices(state, requiredCount) },
        });
        return cmds;
      }

      case 'CHOOSE_CARDS_FROM_REVEAL': {
        const revealed = (top.payload.revealedCards as CardInstance[] | undefined) ?? [];
        const isFreeSummon = top.payload.actionOnSelect === 'FREE_SUMMON';
        const eligible = isFreeSummon
          ? revealed.filter((c) => !getCardDefinition(c.cardId).flags?.cannotEnterPlayViaOtherCards)
          : revealed;
        const minSelect = Math.min(Number(top.payload.minSelect ?? 0), eligible.length);
        if (minSelect === 0) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { selectedInstanceIds: [] },
          });
        }
        for (const card of eligible) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { selectedInstanceIds: [card.instanceId] },
          });
        }
        return cmds;
      }

      case 'RESOLVE_SIMULTANEOUS_TRIGGERS': {
        const remaining = (top.payload.remainingCardInstanceIds as string[] | undefined) ?? [];
        return remaining.map((cardInstanceId) => ({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { cardInstanceId },
        }));
      }

      case 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE': {
        const ids = (top.payload.availableCardInstanceIds as string[] | undefined) ?? [];
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { activateCardInstanceId: null },
        });
        for (const id of ids) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { activateCardInstanceId: id },
          });
        }
        return cmds;
      }

      case 'CHOOSE_TEMPORAL_SHIFT': {
        const deltas = (top.payload.validDeltas as number[] | undefined) ?? [];
        return deltas.map((delta) => ({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { delta },
        }));
      }

      case 'OPPONENT_SACRIFICE_CARD': {
        if (player.inPlay.length === 0) {
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: {},
            },
          ];
        }
        return player.inPlay.map((card) => ({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { cardInstanceId: card.instanceId },
        }));
      }

      case 'PLAYER_BOUNCE_ITEM': {
        const explicitIds = top.payload.eligibleItemInstanceIds as string[] | undefined;
        const items = explicitIds
          ? player.inPlay.filter((c) => explicitIds.includes(c.instanceId))
          : player.inPlay.filter((c) => getCardDefinition(c.cardId).category === 'ITEM');
        if (items.length === 0) {
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: {},
            },
          ];
        }
        return items.map((card) => ({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { cardInstanceId: card.instanceId },
        }));
      }

      case 'DISTRIBUTE_CARDS': {
        const revealed = (top.payload.revealedCards as CardInstance[] | undefined) ?? [];
        const recipients = (top.payload.recipientPlayerIds as string[] | undefined) ?? [];
        const assignments: Record<string, string> = {};
        for (let i = 0; i < recipients.length; i++) {
          assignments[recipients[i]!] = revealed[i]!.instanceId;
        }
        return [
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { assignments },
          },
        ];
      }

      case 'CHOOSE_OPPONENT_TARGET': {
        const candidates = (top.payload.candidatePlayerIds as string[] | undefined) ?? [];
        return candidates.map((targetPlayerId) => ({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { targetPlayerId },
        }));
      }

      case 'CHOOSE_SACRIFICE_CARDS': {
        if (top.onResolveEffectId === 'CARD_37_DRAGON_SKULL') {
          if (player.inPlay.length < 3) return [];
          const first3 = player.inPlay.slice(0, 3).map((c) => c.instanceId);
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { cardInstanceIds: first3 },
          });
          if (player.inPlay.length > 3) {
            const last3 = player.inPlay.slice(player.inPlay.length - 3).map((c) => c.instanceId);
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { cardInstanceIds: last3 },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_44_NECROTIC_KRISS') {
          const handIds = (top.payload.handFamiliarIds as string[] | undefined) ?? [];
          const inPlayIds = (top.payload.inPlayFamiliarIds as string[] | undefined) ?? [];
          for (const cardInstanceId of handIds) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { zone: 'HAND', cardInstanceId },
            });
          }
          for (const cardInstanceId of inPlayIds) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { zone: 'IN_PLAY', cardInstanceId },
            });
          }
          return cmds;
        }
        return [];
      }

      case 'CHOOSE_CARD_MODE_OR_OPTION': {
        if (top.onResolveEffectId === 'CARD_05_ISHTAR_CHOOSE_ELEMENT') {
          const eligible = (top.payload.eligibleElements as ElementType[] | undefined) ?? [];
          return eligible.map((element) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { element },
          }));
        }
        if (top.onResolveEffectId === 'CARD_16_KAIRN_CHOOSE_ENERGY') {
          const slots = (top.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
          return slots.map((energySource) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { energySource },
          }));
        }
        if (top.onResolveEffectId === 'CARD_24_POTION_OF_DREAMS_SUMMON') {
          const ids = (top.payload.candidateHandCardIds as string[] | undefined) ?? [];
          return ids.map((cardInstanceId) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { cardInstanceId },
          }));
        }
        if (top.onResolveEffectId === 'CARD_31_AIR_LEGACY_DISCARD') {
          if (player.hand.length === 0) {
            return [
              {
                playerId,
                type: 'RESOLVE_INTERRUPT',
                interruptId: top.id,
                choice: {},
              },
            ];
          }
          return player.hand.map((card) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { cardInstanceId: card.instanceId },
          }));
        }
        if (top.onResolveEffectId === 'CARD_32_TREE_OF_LIGHT') {
          if (player.crystals >= 3) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'GAIN_ENERGY' },
            });
          }
          const slots = (top.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
          for (const energySource of slots) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'ENABLE_TRANSMUTE', energySource },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_BRANCH') {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { branch: 'PEEK' },
          });
          if (player.crystals >= 3) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { branch: 'BLIND_DISCARD' },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_PEEK_DECISION') {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { action: 'PUT_BACK' },
          });
          if (top.payload.canFreeSummon) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { action: 'SUMMON' },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_35_GLUTTON_CAULDRON_LOAD') {
          const available = (top.payload.availableElements as ElementType[] | undefined) ?? [];
          return available.map((element) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { element },
          }));
        }
        if (top.onResolveEffectId === 'CARD_36_VAMPIRIC_CROWN') {
          if (top.payload.canDraw) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'DRAW' },
            });
          }
          for (const card of player.hand) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'DISCARD', cardInstanceId: card.instanceId },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_47_MIRROR_OF_SEASONS') {
          for (const fromElement of ELEMENTS_ORDER) {
            const held = player.reserve.filter((e) => e === fromElement).length;
            const maxX = Math.min(player.crystals, held);
            if (maxX < 1) continue;
            for (const toElement of ELEMENTS_ORDER) {
              if (toElement === fromElement) continue;
              const poolAvail = getAvailableEnergyInPool(state, toElement);
              const capX = Math.min(maxX, poolAvail);
              if (capX >= 1) {
                cmds.push({
                  playerId,
                  type: 'RESOLVE_INTERRUPT',
                  interruptId: top.id,
                  choice: { fromElement, toElement, count: 1 },
                });
                if (capX >= 2) {
                  cmds.push({
                    playerId,
                    type: 'RESOLVE_INTERRUPT',
                    interruptId: top.id,
                    choice: { fromElement, toElement, count: capX },
                  });
                }
              }
            }
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_50_ONYS_CHOOSE_WATER') {
          const slots = (top.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
          return slots.map((energySource) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { energySource },
          }));
        }
        // ---- Expansion 1 CHOOSE_CARD_MODE_OR_OPTION handlers ----
        if (top.onResolveEffectId === 'EK_09_DROUGHT_DECISION') {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'REDUCE_RESERVE' },
          });
          for (const c of player.inPlay) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'SACRIFICE_CARD', cardInstanceId: c.instanceId },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_52_HORN_OF_PLENTY') {
          const seenReserve = new Set<ElementType>();
          for (const el of player.reserve) {
            if (!seenReserve.has(el)) {
              seenReserve.add(el);
              cmds.push({
                playerId,
                type: 'RESOLVE_INTERRUPT',
                interruptId: top.id,
                choice: { slot: { source: 'RESERVE', element: el } },
              });
            }
          }
          for (const card of player.inPlay) {
            if (isSpendableEnergyContainerCard(card) && card.storedEnergies.length > 0) {
              cmds.push({
                playerId,
                type: 'RESOLVE_INTERRUPT',
                interruptId: top.id,
                choice: {
                  slot: {
                    source: 'CARD',
                    cardInstanceId: card.instanceId,
                    element: card.storedEnergies[0]!,
                  },
                },
              });
            }
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_53_FAIRY_MONOLITH_STORE') {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { element: null },
          });
          for (const el of new Set(player.reserve)) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { element: el },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_53_FAIRY_MONOLITH_RETRIEVE') {
          const stored = (top.payload.storedEnergies as ElementType[] | undefined) ?? [];
          if (stored.length > 0) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { elements: [stored[0]!] },
            });
            if (stored.length > 1) {
              cmds.push({
                playerId,
                type: 'RESOLVE_INTERRUPT',
                interruptId: top.id,
                choice: { elements: [...stored] },
              });
            }
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_55_SCROLL_CHOOSE_ELEMENT') {
          return ELEMENTS_ORDER.map((element) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { element },
          }));
        }
        if (top.onResolveEffectId === 'CARD_57_STATUE_OF_EOLIS') {
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'GAIN_ENERGY' },
            },
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'CRYSTALS_AND_PEEK' },
            },
          ];
        }
        if (top.onResolveEffectId === 'CARD_62_JEWEL_OF_ANCIENTS') {
          const eligible = (top.payload.eligibleElements as ElementType[] | undefined) ?? [];
          return eligible.map((element) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { element },
          }));
        }
        if (top.onResolveEffectId === 'CARD_69_WARDEN_MODE') {
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'DISCARD_4_ENERGY' },
            },
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { mode: 'DISCARD_1_HAND' },
            },
          ];
        }
        if (top.onResolveEffectId === 'CARD_69_WARDEN_DISCARD_ENERGIES') {
          const req = Math.min(Number(top.payload.discardCount ?? 4), player.reserve.length);
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { elements: player.reserve.slice(0, req) },
            },
          ];
        }
        // ---- Expansion 2 CHOOSE_CARD_MODE_OR_OPTION handlers ----
        if (top.onResolveEffectId === 'POD_02_ARUS_PASS_CARD') {
          return player.hand.map((c) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { cardInstanceId: c.instanceId },
          }));
        }
        if (top.onResolveEffectId === 'POD_08_TAILWIND_DECISION') {
          return [
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { discardAir: true } },
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { discardAir: false } },
          ];
        }
        if (top.onResolveEffectId === 'CARD_71_DRAGONSOUL_STRAIGHTEN') {
          const ids = (top.payload.eligibleCardInstanceIds as string[] | undefined) ?? [];
          return ids.map((cardInstanceId) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { cardInstanceId },
          }));
        }
        if (top.onResolveEffectId === 'CARD_76_COLOF_REROLL') {
          return [
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { reroll: true } },
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { reroll: false } },
          ];
        }
        if (top.onResolveEffectId === 'CARD_77_CHALICE_STORE') {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { element: null },
          });
          for (const el of new Set(player.reserve)) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { element: el },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_80_REPLICATOR_WATER') {
          const slots = (top.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
          return slots.map((energySource) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { energySource },
          }));
        }
        if (top.onResolveEffectId === 'CARD_81_ESTORIAN_HARP') {
          const eligible = (top.payload.eligibleElements as ElementType[] | undefined) ?? [];
          return eligible.map((element) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { element },
          }));
        }
        if (top.onResolveEffectId === 'CARD_82_CHRONO_RING') {
          return [
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { mode: 'CRYSTALS_4' } },
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { mode: 'ENERGY_1' } },
          ];
        }
        if (top.onResolveEffectId === 'CARD_84_CARNIVORA') {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { action: 'PUT_BACK' },
          });
          if (top.payload.canDrawToHand) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { action: 'TAKE_TO_HAND' },
            });
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'CARD_86_SERVANT_DECISION') {
          return [
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { action: 'KEEP' } },
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { action: 'DISCARD_FOR_GAUGE' },
            },
          ];
        }
        if (top.onResolveEffectId === 'CARD_87_TANGLEWEED_TARGET') {
          const candidates =
            (top.payload.candidates as Array<{ cardInstanceId: string }> | undefined) ?? [];
          return candidates.map((c) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { targetCardInstanceId: c.cardInstanceId },
          }));
        }
        if (top.onResolveEffectId === 'CARD_88_IOS_MINION_AIR') {
          const slots = (top.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
          return slots.map((energySource) => ({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { energySource },
          }));
        }
        if (top.onResolveEffectId === 'CARD_90_NIGHTSHADE_GIVE') {
          const recipients = (top.payload.eligibleRecipientIds as string[] | undefined) ?? [];
          for (const targetPlayerId of recipients) {
            for (const c of player.hand) {
              cmds.push({
                playerId,
                type: 'RESOLVE_INTERRUPT',
                interruptId: top.id,
                choice: { cardInstanceId: c.instanceId, targetPlayerId },
              });
            }
          }
          return cmds;
        }
        if (top.onResolveEffectId === 'SAT_18_EARLY_LIBRARY_PICK') {
          for (const c of player.libraryYear2) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { sourceLibrary: 2, cardInstanceId: c.instanceId },
            });
          }
          for (const c of player.libraryYear3) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { sourceLibrary: 3, cardInstanceId: c.instanceId },
            });
          }
          return cmds;
        }
        return [];
      }

      case 'CONFIRM_SHIELD_OF_ZIRA': {
        const shieldIds = (top.payload.availableShieldIds as string[] | undefined) ?? [];
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { useShieldInstanceId: null },
        });
        for (const id of shieldIds) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { useShieldInstanceId: id },
          });
        }
        return cmds;
      }

      case 'CHOOSE_STEADFAST_DIE_OPTION': {
        const maliceIds = (top.payload.availableMaliceIds as string[] | undefined) ?? [];
        cmds.push(
          { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { mode: 'KEEP_DIE' } },
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'STEADFAST_GAUGE' },
          },
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'STEADFAST_ENERGY' },
          },
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'STEADFAST_TRANSMUTE' },
          },
        );
        for (const id of maliceIds) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'REROLL_MALICE', maliceCardInstanceId: id },
          });
        }
        return cmds;
      }

      case 'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY': {
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { action: 'KEEP' },
        });
        if (top.payload.allowElementChange) {
          for (const el of ELEMENTS_ORDER) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { action: 'RETRY', nextElement: el },
            });
          }
        } else {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { action: 'RETRY' },
          });
        }
        return cmds;
      }

      case 'REORDER_TOP_DECK_CARDS': {
        const revealed = (top.payload.revealedCards as CardInstance[] | undefined) ?? [];
        const ids = revealed.map((c) => c.instanceId);
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { orderedInstanceIds: ids },
        });
        if (ids.length > 1) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { orderedInstanceIds: [...ids].reverse() },
          });
        }
        return cmds;
      }

      case 'CHOOSE_RAVEN_TARGET': {
        const candidates =
          (top.payload.candidates as
            | Array<{ ownerId: string; cardInstanceId: string; cardId: number }>
            | undefined) ?? [];
        const ruleCtx = createRuleContext(state, registry);
        for (const cand of candidates) {
          const opp = getPlayerById(state, cand.ownerId);
          const targetCard = opp.inPlay.find((c) => c.instanceId === cand.cardInstanceId);
          if (!targetCard) continue;
          const def = getCardDefinition(targetCard.cardId);
          if (def.cost.isDynamicElementChoice) {
            const ownedEl = ELEMENTS_ORDER.find(
              (el) =>
                player.reserve.includes(el) ||
                player.inPlay.some(
                  (c) => isSpendableEnergyContainerCard(c) && c.storedEnergies.includes(el),
                ),
            );
            if (ownedEl) {
              cmds.push({
                playerId,
                type: 'RESOLVE_INTERRUPT',
                interruptId: top.id,
                choice: {
                  targetCardInstanceId: cand.cardInstanceId,
                  payment: { chosenElements: [ownedEl] },
                },
              });
            }
          } else {
            const computed = computeSummonCost(ruleCtx, player, targetCard, 'HAND', undefined, {
              skipNatureSpirit: true,
              skipOpponentTaxes: true,
            });
            if (resolveSummonPayment(player, computed, undefined, state).ok) {
              cmds.push({
                playerId,
                type: 'RESOLVE_INTERRUPT',
                interruptId: top.id,
                choice: { targetCardInstanceId: cand.cardInstanceId },
              });
            }
          }
        }
        return cmds;
      }

      case 'CHOOSE_MULTI_DISCARD_FOR_REDRAW': {
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { cardInstanceIds: [] },
        });
        if (player.hand.length >= 1) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { cardInstanceIds: [player.hand[0]!.instanceId] },
          });
        }
        if (player.hand.length >= 2) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { cardInstanceIds: player.hand.slice(0, 2).map((c) => c.instanceId) },
          });
        }
        return cmds;
      }

      case 'CHOOSE_DISCARD_HAND_CARD': {
        const filterCategory = top.payload.filterCategory as 'ITEM' | 'FAMILIAR' | undefined;
        for (const c of player.hand) {
          if (filterCategory && getCardDefinition(c.cardId).category !== filterCategory) continue;
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { kind: 'HAND', cardInstanceId: c.instanceId },
          });
        }
        if (top.payload.allowSacrificeInPlay) {
          for (const c of player.inPlay) {
            cmds.push({
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { kind: 'IN_PLAY', cardInstanceId: c.instanceId },
            });
          }
        }
        return cmds;
      }

      case 'CHOOSE_STEAL_ENERGY': {
        const victimId = top.payload.victimPlayerId as string;
        const victim = getPlayerById(state, victimId);
        const req = Math.min(Number(top.payload.maxSteal ?? 2), victim.reserve.length);
        return [
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { elements: victim.reserve.slice(0, req) },
          },
        ];
      }

      // ---- Expansion 2 Interrupts ----
      case 'CHOOSE_ROLL_DESTINY_DIE': {
        const maliceIds = (top.payload.availableMaliceIds as string[] | undefined) ?? [];
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { mode: 'KEEP_DIE' },
        });
        if (top.payload.canRollDestinyDie) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'ROLL_DESTINY_DIE' },
          });
        }
        if (top.payload.canUseSat17Reroll) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'REROLL_SAT_17' },
          });
        }
        if (top.payload.hasSteadfastDie) {
          cmds.push(
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { mode: 'STEADFAST_GAUGE' } },
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { mode: 'STEADFAST_ENERGY' } },
            { playerId, type: 'RESOLVE_INTERRUPT', interruptId: top.id, choice: { mode: 'STEADFAST_TRANSMUTE' } },
          );
        }
        for (const id of maliceIds) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { mode: 'REROLL_MALICE', maliceCardInstanceId: id },
          });
        }
        return cmds;
      }

      case 'RESOLVE_TWIST_OF_FATE': {
        const revealed = (top.payload.revealedCards as CardInstance[] | undefined) ?? [];
        return revealed.map((c) => ({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { keepCardInstanceId: c.instanceId },
        }));
      }

      case 'RESOLVE_URMIAN_TRAP': {
        cmds.push({
          playerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { action: 'DISCARD_INCOMING' },
        });
        for (const c of player.inPlay) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { action: 'SACRIFICE_IN_PLAY', sacrificeCardInstanceId: c.instanceId },
          });
        }
        return cmds;
      }

      case 'ARRANGE_SEPULCHRAL_THREE': {
        const revealed = (top.payload.revealedCards as CardInstance[] | undefined) ?? [];
        if (revealed.length === 2) {
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { toHandId: revealed[0]!.instanceId, toTopDeckId: revealed[1]!.instanceId },
            },
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: { toHandId: revealed[1]!.instanceId, toTopDeckId: revealed[0]!.instanceId },
            },
          ];
        }
        if (revealed.length >= 3) {
          return [
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: {
                toHandId: revealed[0]!.instanceId,
                toTopDeckId: revealed[1]!.instanceId,
                toBottomDeckId: revealed[2]!.instanceId,
              },
            },
            {
              playerId,
              type: 'RESOLVE_INTERRUPT',
              interruptId: top.id,
              choice: {
                toHandId: revealed[2]!.instanceId,
                toTopDeckId: revealed[0]!.instanceId,
                toBottomDeckId: revealed[1]!.instanceId,
              },
            },
          ];
        }
        return [];
      }

      case 'CHOOSE_ANCIENTS_POTION_TWO_MODES': {
        return [
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { firstMode: 'GAIN_4_ENERGY', secondMode: 'TRANSMUTE_RESERVE' },
          },
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { firstMode: 'GAIN_GAUGE_2', secondMode: 'DRAW_2_KEEP_1' },
          },
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { firstMode: 'DRAW_2_KEEP_1', secondMode: 'GAIN_4_ENERGY' },
          },
          {
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { firstMode: 'TRANSMUTE_RESERVE', secondMode: 'GAIN_GAUGE_2' },
          },
        ];
      }

      case 'DECLARE_IGRAMUL_CARD_NAME': {
        const declarableIds = (top.payload.declarableCardIds as number[] | undefined) ?? [];
        // 采样最多 8 个卡名供随机选择，避免爆炸式命令数组同时覆盖全卡池
        const sampleStep = Math.max(1, Math.floor(declarableIds.length / 8));
        for (let i = 0; i < declarableIds.length; i += sampleStep) {
          cmds.push({
            playerId,
            type: 'RESOLVE_INTERRUPT',
            interruptId: top.id,
            choice: { declaredCardId: declarableIds[i]! },
          });
        }
        return cmds;
      }

      default:
        return [];
    }
  }

  // 1.2 序章轮抽/构筑阶段
  if (state.phase === 'PRELUDE_DRAFT' && state.prelude) {
    if (state.prelude.mode === 'EK_01_SELECT_9_OF_18') {
      const pack = state.prelude.draftPacks[playerId] ?? [];
      if (pack.length < 9) return [];
      return [
        {
          playerId,
          type: 'ELEMENTAL_CONSTRUCTION_SUBMIT',
          selectedCardInstanceIds: pack.slice(0, 9).map((c) => c.instanceId),
        },
        {
          playerId,
          type: 'ELEMENTAL_CONSTRUCTION_SUBMIT',
          selectedCardInstanceIds: pack.slice(pack.length - 9).map((c) => c.instanceId),
        },
      ];
    }
    const isFinalDiscard =
      state.prelude.mode === 'EK_03_NATURAL_SELECTION' &&
      state.prelude.naturalSelectionStage === 'FINAL_DISCARD_1';
    const pool = isFinalDiscard
      ? (state.prelude.draftedCards[playerId] ?? [])
      : (state.prelude.draftPacks[playerId] ?? []);
    return pool.map((c) => ({
      playerId,
      type: 'DRAFT_PICK_CARD' as const,
      cardInstanceId: c.instanceId,
    }));
  }

  // 1.3 序章藏书分堆阶段（兼容 3+3+3 与 EK_02 的 4+4+4）
  if (state.phase === 'PRELUDE_SPLIT' && state.prelude) {
    const splitSize = state.prelude.splitSize;
    const drafted = state.prelude.draftedCards[playerId] ?? [];
    if (drafted.length !== splitSize * 3) return [];
    const ids = drafted.map((c) => c.instanceId);
    const cmds: PlayerCommand[] = [
      {
        playerId,
        type: 'SPLIT_LIBRARIES',
        year1: ids.slice(0, splitSize),
        year2: ids.slice(splitSize, splitSize * 2),
        year3: ids.slice(splitSize * 2, splitSize * 3),
      },
      {
        playerId,
        type: 'SPLIT_LIBRARIES',
        year1: ids.filter((_, idx) => idx % 3 === 0),
        year2: ids.filter((_, idx) => idx % 3 === 1),
        year3: ids.filter((_, idx) => idx % 3 === 2),
      },
    ];
    return cmds;
  }

  // 1.4 扩展 1 个人特殊能力标记秘密 3 选 1 阶段
  if (state.phase === 'PRELUDE_TOKEN_PICK' && state.prelude) {
    const player = getPlayerById(state, playerId);
    return player.specialAbilityCandidates.map((tokenId) => ({
      playerId,
      type: 'PICK_SPECIAL_ABILITY_TOKEN' as const,
      tokenId,
    }));
  }

  // 1.5 掷骰阶段
  if (state.phase === 'ROUND_ROLL_DICE') {
    return [{ playerId, type: 'ROLL_SEASON_DICE' }];
  }

  // 2. 选骰阶段
  if (state.phase === 'ROUND_PICK_DICE') {
    const taken = new Set(state.players.map((p) => p.selectedDieId).filter(Boolean));
    return state.board.currentRoundDice
      .filter((d) => !taken.has(d.id))
      .map((d) => ({ playerId, type: 'PICK_DIE', dieId: d.id }));
  }

  // 3. 个人回合自由行动阶段
  if (state.phase === 'PLAYER_TURN') {
    const player = getPlayerById(state, playerId);
    const cmds: PlayerCommand[] = [];
    const die = state.board.currentRoundDice.find((d) => d.id === player.selectedDieId);
    const face = die?.faces[die.currentFaceIndex];

    if (
      face &&
      face.summonGauge > 0 &&
      !player.turnFlags.dieStarUsed &&
      !player.turnFlags.steadfastDieUsed &&
      !player.turnFlags.destinyDieUsed
    ) {
      cmds.push({ playerId, type: 'USE_DIE_STAR' });
    }
    if (
      face &&
      face.drawCard &&
      !player.turnFlags.dieDrawUsed &&
      !player.turnFlags.steadfastDieUsed &&
      !player.turnFlags.destinyDieUsed
    ) {
      cmds.push({ playerId, type: 'USE_DIE_DRAW' });
    }

    if (canPlayerTransmuteNow(state, player)) {
      const seenReserve = new Set<ElementType>();
      for (const el of player.reserve) {
        if (!seenReserve.has(el)) {
          seenReserve.add(el);
          cmds.push({
            playerId,
            type: 'TRANSMUTE_ENERGY',
            items: [{ source: 'RESERVE', element: el }],
          });
        }
      }
      for (const card of player.inPlay) {
        if (isSpendableEnergyContainerCard(card, state) && card.storedEnergies.length > 0) {
          cmds.push({
            playerId,
            type: 'TRANSMUTE_ENERGY',
            items: [
              {
                source: 'CARD',
                cardInstanceId: card.instanceId,
                element: card.storedEnergies[0]!,
              },
            ],
          });
        }
      }
    }

    const ruleCtx = createRuleContext(state, registry);
    const pushSummonCommandForCard = (
      card: CardInstance,
      fromZone: 'HAND' | 'OTUS' | 'DISCARD',
    ): void => {
      if (!getCardSummonability(state, playerId, card.instanceId, registry, fromZone).canSummon) {
        return;
      }
      const def = getCardDefinition(card.cardId);
      const zonePart = fromZone === 'HAND' ? {} : { fromZone };
      if (def.cost.isDynamicElementChoice) {
        const ownedDistinct = ELEMENTS_ORDER.filter(
          (el) =>
            player.reserve.includes(el) ||
            player.inPlay.some(
              (c) => isSpendableEnergyContainerCard(c, state) && c.storedEnergies.includes(el),
            ),
        );
        const candidates: ElementType[][] = [];
        if (ownedDistinct.length >= 1) {
          candidates.push([ownedDistinct[0]!]);
          if (ownedDistinct.length >= 2) {
            candidates.push([...ownedDistinct]);
          }
          const unowned = ELEMENTS_ORDER.filter((el) => !ownedDistinct.includes(el));
          if (
            unowned.length > 0 &&
            player.inPlay.some((c) => getEffectiveCardId(c) === 20 && !isCardSilenced(state, c))
          ) {
            candidates.push([...ownedDistinct, unowned[0]!]);
          }
        }
        for (const chosenElements of candidates) {
          const computed = computeSummonCost(ruleCtx, player, card, 'HAND', chosenElements);
          if (resolveSummonPayment(player, computed, undefined, state).ok) {
            cmds.push({
              playerId,
              type: 'SUMMON_CARD',
              cardInstanceId: card.instanceId,
              ...zonePart,
              payment: { chosenElements },
            });
          }
        }
      } else {
        cmds.push({
          playerId,
          type: 'SUMMON_CARD',
          cardInstanceId: card.instanceId,
          ...zonePart,
        });
      }
    };

    for (const card of player.hand) {
      pushSummonCommandForCard(card, 'HAND');
    }
    if (!player.turnFlags.summonedFromOtusThisTurn && state.board.otusZone.length > 0) {
      for (const entry of state.board.otusZone) {
        for (const card of entry.cards) {
          pushSummonCommandForCard(card, 'OTUS');
        }
      }
    }
    if (
      state.board.activeEnchantmentId === 'POD_07_FERTILE_GRAVE' &&
      !player.usedFertileGrave &&
      state.discardPile.length > 0
    ) {
      // 最多抽样检查弃牌堆顶 6 张以保持 RandomBot 性能
      for (let i = state.discardPile.length - 1; i >= Math.max(0, state.discardPile.length - 6); i--) {
        pushSummonCommandForCard(state.discardPile[i]!, 'DISCARD');
      }
    }

    for (const card of player.inPlay) {
      if (getCardActivatability(state, playerId, card.instanceId, registry).canActivate) {
        cmds.push({ playerId, type: 'ACTIVATE_CARD', cardInstanceId: card.instanceId });
      }
    }

    if (getSpecialAbilityTokenUsability(state, playerId).canUse) {
      cmds.push({ playerId, type: 'USE_SPECIAL_ABILITY_TOKEN' });
    }

    if (
      state.board.activeEnchantmentId === 'EK_10_VISION_OF_DESTINY' &&
      player.turnFlags.mandatoryDieResolved &&
      !player.turnFlags.visionDiscardUsedThisTurn &&
      player.crystals >= 5 &&
      state.drawPile.length > 0
    ) {
      cmds.push({
        playerId,
        type: 'USE_ENCHANTMENT_ACTION',
        action: 'VISION_DISCARD_TOP',
      });
    }

    if (player.bonusesUsed < MAX_BONUSES_PER_GAME) {
      cmds.push({ playerId, type: 'USE_BONUS_ACTION', bonusType: 'INCREASE_SUMMONING_GAUGE' });
      cmds.push({ playerId, type: 'USE_BONUS_ACTION', bonusType: 'ENHANCED_TRANSMUTATION' });
      if (
        face &&
        face.drawCard &&
        !player.turnFlags.dieDrawUsed &&
        !player.turnFlags.steadfastDieUsed &&
        !player.turnFlags.destinyDieUsed
      ) {
        cmds.push({ playerId, type: 'USE_BONUS_ACTION', bonusType: 'ENHANCED_DRAW' });
      }
      if (
        state.board.activeEnchantmentId === 'EK_08_OLAFS_KNOWLEDGE' &&
        state.drawPile.length + state.discardPile.length > 0
      ) {
        cmds.push({ playerId, type: 'USE_BONUS_ACTION', bonusType: 'OLAF_DRAW_CARD' });
      }
      if (player.reserve.length >= 2) {
        const outSlots: [EnergySourceSlot, EnergySourceSlot] = [
          { source: 'RESERVE', element: player.reserve[0]! },
          { source: 'RESERVE', element: player.reserve[1]! },
        ];
        const targetPool = buildAvailableEnergyChoices(state, 2);
        if (targetPool.length === 2) {
          cmds.push({
            playerId,
            type: 'USE_BONUS_ACTION',
            bonusType: 'EXCHANGE_ENERGY',
            exchangeOut: outSlots,
            exchangeIn: [targetPool[0]!, targetPool[1]!],
          });
        }
      }
    }

    cmds.push({ playerId, type: 'END_TURN' });
    return cmds;
  }

  return [];
}

/**
 * 为 RandomBot 选择一条合法动作（略微优先召唤/激活卡牌以提升 Fuzz 覆盖深度）。
 */
export function pickRandomBotCommand(
  state: GameState,
  rng: RngHolder,
  registry: CardScriptRegistry = defaultCardRegistry,
): PlayerCommand {
  const actorId = getExpectedActorId(state);
  if (!actorId) {
    throw new Error(`No expected actor in phase ${state.phase}`);
  }
  const legal = getLegalCommands(state, actorId, registry);
  if (legal.length === 0) {
    throw new Error(
      `Deadlock detected: 0 legal commands for ${actorId} in phase ${state.phase} (interrupts: ${state.interruptStack.map((t) => t.type).join(',')})`,
    );
  }

  // 在自由行动阶段以较高概率优先打牌/激活/升星，避免随机过早 END_TURN 导致牌组覆盖不足
  if (state.interruptStack.length === 0 && state.phase === 'PLAYER_TURN' && legal.length > 1) {
    const interesting = legal.filter(
      (c) => c.type === 'SUMMON_CARD' || c.type === 'ACTIVATE_CARD' || c.type === 'USE_DIE_STAR',
    );
    if (interesting.length > 0 && nextRandomInt(rng, 10) < 7) {
      return interesting[nextRandomInt(rng, interesting.length)]!;
    }
    // 防止无限循环：仅在必要时选其他动作
    const nonEnd = legal.filter((c) => c.type !== 'END_TURN');
    if (nonEnd.length > 0 && nextRandomInt(rng, 10) < 4) {
      return nonEnd[nextRandomInt(rng, nonEnd.length)]!;
    }
  }

  return legal[nextRandomInt(rng, legal.length)]!;
}

import {
  ELEMENTS_ORDER,
  getBaseResourceCost,
  getCardDefinition,
  type ElementType,
} from '@seasons/game-data';
import type { EnergySourceSlot, SummonPaymentPlan } from '@seasons/protocol';
import type {
  ActionContext,
  ComputedCost,
  EngineErrorCode,
  OpponentTaxItem,
  RuleContext,
  SummonSource,
} from './context';
import { canSpendEnergySlots, changeCrystals, spendEnergySlotsToPool } from './resources';
import { getClockwisePlayerOrder, type CardInstance, type PlayerState } from './state';

function countTotalEnergies(energies: Partial<Record<ElementType, number>>): number {
  let total = 0;
  for (const el of ELEMENTS_ORDER) {
    total += energies[el] ?? 0;
  }
  return total;
}

/**
 * 四段式召唤费用计算管道（CostCalculator）：
 * 1. 基础 / 人数 / 勘误费用（或 #31 动态自选元素）
 * 2. FREE_EFFECT 豁免（圣杯 / 水晶球 / 梦境药水跳过基础费与水蛭税）
 * 3. 己方减费修饰器（#20 财富之手等，原始能量费 >= 1 时最低钳制 1 能量，不减水晶）
 * 4. 对手前置税费（#33 奥术水蛭等，入场前优先向对手支付）
 */
export function computeSummonCost(
  ctx: RuleContext,
  summoner: PlayerState,
  targetCard: CardInstance,
  source: SummonSource,
  chosenElements?: readonly ElementType[],
): ComputedCost {
  const def = getCardDefinition(targetCard.cardId);

  // Stage 2: FREE_EFFECT 豁免全部基础费与对手水蛭税
  if (source === 'FREE_EFFECT') {
    return {
      energies: {},
      energyReductionCount: 0,
      originalEnergyTotal: 0,
      crystals: 0,
      opponentTaxes: [],
      isDynamicElementChoice: Boolean(def.cost.isDynamicElementChoice),
    };
  }

  // Stage 1: 基础 / 人数 / 勘误费用
  const baseEnergies: Partial<Record<ElementType, number>> = {};
  let baseCrystals = 0;

  if (def.cost.isDynamicElementChoice) {
    if (chosenElements) {
      for (const el of chosenElements) {
        baseEnergies[el] = (baseEnergies[el] ?? 0) + 1;
      }
    }
  } else {
    const base = getBaseResourceCost(
      def,
      ctx.state.config.playerCount,
      ctx.state.config.useBgaBalanceErrata,
    );
    if (base.energies) {
      for (const el of ELEMENTS_ORDER) {
        const amt = base.energies[el];
        if (amt && amt > 0) {
          baseEnergies[el] = amt;
        }
      }
    }
    baseCrystals = base.crystals ?? 0;
  }

  const originalEnergyTotal = countTotalEnergies(baseEnergies);

  let computed: ComputedCost = {
    energies: baseEnergies,
    energyReductionCount: 0,
    originalEnergyTotal,
    crystals: baseCrystals,
    opponentTaxes: [],
    isDynamicElementChoice: Boolean(def.cost.isDynamicElementChoice),
  };

  // Stage 3: 收集己方 modifySummonCost 修饰器（如多张 #20 财富之手）
  for (const inPlayCard of summoner.inPlay) {
    const mod = ctx.getCardScript(inPlayCard.cardId).modifySummonCost;
    if (mod) {
      computed = mod(ctx, inPlayCard, summoner, targetCard, computed);
    }
  }

  // 严格钳制：若原始能量费 >= 1，最多可减免 originalEnergyTotal - 1 枚（最低必留 1 枚能量）
  if (computed.originalEnergyTotal <= 1) {
    computed.energyReductionCount = 0;
  } else {
    computed.energyReductionCount = Math.min(
      computed.energyReductionCount,
      computed.originalEnergyTotal - 1,
    );
  }

  // Stage 4: 按顺时针收集对手场上的前置召唤税（如 #33 奥术水蛭）
  const summonerIdx = ctx.state.players.findIndex((p) => p.id === summoner.id);
  const clockwise = getClockwisePlayerOrder(ctx.state, summonerIdx);
  const opponentTaxes: OpponentTaxItem[] = [];

  for (const other of clockwise) {
    if (other.id === summoner.id) continue;
    for (const card of other.inPlay) {
      const taxFn = ctx.getCardScript(card.cardId).getOpponentSummonTax;
      if (taxFn) {
        const taxCrystals = taxFn(ctx, card, summoner, targetCard, source);
        if (taxCrystals > 0) {
          opponentTaxes.push({
            ownerId: other.id,
            cardInstanceId: card.instanceId,
            crystals: taxCrystals,
          });
        }
      }
    }
  }

  computed.opponentTaxes = opponentTaxes;
  return computed;
}

/**
 * 统计玩家所有可用于支付的能量（个人储备区 + 场上 #04 水之护符独立容器）。
 */
function getPlayerSpendableEnergyPool(player: PlayerState): Record<ElementType, number> {
  const counts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
  for (const el of player.reserve) {
    counts[el] += 1;
  }
  for (const card of player.inPlay) {
    if (card.cardId === 4) {
      for (const el of card.storedEnergies) {
        counts[el] += 1;
      }
    }
  }
  return counts;
}

/**
 * 校验并解析最终要扣除的 EnergySourceSlot 列表与水晶总额。
 * 支持自动选槽（未显式传 energySources 时优先从储备区扣，不足再从 #04 水之护符扣）
 * 以及减费校验（若存在 energyReductionCount，自动或按 reducedElements 抵扣）。
 */
export function resolveSummonPayment(
  player: PlayerState,
  computed: ComputedCost,
  payment?: SummonPaymentPlan,
):
  | { ok: true; energySlots: EnergySourceSlot[]; totalCrystalsRequired: number }
  | { ok: false; errorCode: EngineErrorCode; message: string } {
  // 1. 校验水晶总额（自身基础水晶 + 所有对手前置税费）
  const totalTaxCrystals = computed.opponentTaxes.reduce((sum, t) => sum + t.crystals, 0);
  const totalCrystalsRequired = computed.crystals + totalTaxCrystals;

  if (player.crystals < totalCrystalsRequired) {
    return {
      ok: false,
      errorCode: 'INSUFFICIENT_RESOURCES',
      message: `Need ${totalCrystalsRequired} crystals (base ${computed.crystals} + tax ${totalTaxCrystals}), have ${player.crystals}`,
    };
  }

  // 2. 应用能量减费（reducedElements）得到实际需要支付的各元素数量
  const required: Record<ElementType, number> = {
    water: computed.energies.water ?? 0,
    earth: computed.energies.earth ?? 0,
    fire: computed.energies.fire ?? 0,
    air: computed.energies.air ?? 0,
  };

  const maxReduction = computed.energyReductionCount;
  if (payment?.reducedElements && payment.reducedElements.length > 0) {
    if (payment.reducedElements.length > maxReduction) {
      return {
        ok: false,
        errorCode: 'INVALID_PAYMENT',
        message: `Requested ${payment.reducedElements.length} energy reductions, max allowed is ${maxReduction}`,
      };
    }
    for (const el of payment.reducedElements) {
      if (required[el] <= 0) {
        return {
          ok: false,
          errorCode: 'INVALID_PAYMENT',
          message: `Cannot reduce element ${el} which is not part of the card cost`,
        };
      }
      required[el] -= 1;
    }
  } else if (maxReduction > 0) {
    // 自动减费策略：优先减免玩家当前短缺的元素，其次减免任意非零需求元素
    const available = getPlayerSpendableEnergyPool(player);
    let remainingReduction = maxReduction;

    // 第一轮：优先减免玩家缺口元素
    for (const el of ELEMENTS_ORDER) {
      while (remainingReduction > 0 && required[el] > available[el]) {
        required[el] -= 1;
        remainingReduction -= 1;
      }
    }
    // 第二轮：仍有剩余减费额度时，从剩余需求中依次减免（不会超过 maxReduction，且已保证 >= 1）
    for (const el of ELEMENTS_ORDER) {
      while (remainingReduction > 0 && required[el] > 0) {
        required[el] -= 1;
        remainingReduction -= 1;
      }
    }
  }

  // 3. 若调用方显式提供 energySources，校验其精确匹配 required 且玩家拥有这些槽位
  if (payment?.energySources) {
    const providedCounts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
    for (const slot of payment.energySources) {
      providedCounts[slot.element] += 1;
    }
    for (const el of ELEMENTS_ORDER) {
      if (providedCounts[el] !== required[el]) {
        return {
          ok: false,
          errorCode: 'INVALID_PAYMENT',
          message: `Payment mismatch for ${el}: expected ${required[el]}, provided ${providedCounts[el]}`,
        };
      }
    }
    const spendCheck = canSpendEnergySlots(player, payment.energySources);
    if (!spendCheck.ok) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: spendCheck.message,
      };
    }
    return {
      ok: true,
      energySlots: [...payment.energySources],
      totalCrystalsRequired,
    };
  }

  // 4. 自动分配槽位：优先从储备区扣除，不足再从 #04 水之护符扣除
  const autoSlots: EnergySourceSlot[] = [];
  const reserveCopy = [...player.reserve];
  const waterAmulets = player.inPlay
    .filter((c) => c.cardId === 4)
    .map((c) => ({ instanceId: c.instanceId, pool: [...c.storedEnergies] }));

  for (const el of ELEMENTS_ORDER) {
    let need = required[el];
    while (need > 0) {
      const rIdx = reserveCopy.indexOf(el);
      if (rIdx !== -1) {
        reserveCopy.splice(rIdx, 1);
        autoSlots.push({ source: 'RESERVE', element: el });
        need -= 1;
        continue;
      }
      let takenFromCard = false;
      for (const amulet of waterAmulets) {
        const cIdx = amulet.pool.indexOf(el);
        if (cIdx !== -1) {
          amulet.pool.splice(cIdx, 1);
          autoSlots.push({ source: 'CARD', cardInstanceId: amulet.instanceId, element: el });
          need -= 1;
          takenFromCard = true;
          break;
        }
      }
      if (!takenFromCard) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: `Insufficient ${el} energy to summon card`,
        };
      }
    }
  }

  return {
    ok: true,
    energySlots: autoSlots,
    totalCrystalsRequired,
  };
}

/**
 * 扣除召唤税费与基础费用：
 * 严格遵循“先向对手支付前置税费（如奥术水蛭），再扣除自身基础水晶与能量”的时序，
 * 确保如 #49 夜影西德 在入场判定前水晶数已扣除水蛭税且对手已入账。
 */
export function executeSummonPayment(
  ctx: ActionContext,
  summonerId: string,
  computed: ComputedCost,
  energySlots: readonly EnergySourceSlot[],
  cardId: number,
): void {
  // 1. 先向对手支付前置税费
  for (const tax of computed.opponentTaxes) {
    changeCrystals(ctx, summonerId, -tax.crystals, `SUMMON_TAX_CARD_${cardId}`);
    changeCrystals(ctx, tax.ownerId, tax.crystals, `ARCANO_LEECH_TAX_${tax.cardInstanceId}`);
  }

  // 2. 扣除自身基础水晶费
  if (computed.crystals > 0) {
    changeCrystals(ctx, summonerId, -computed.crystals, `SUMMON_COST_CARD_${cardId}`);
  }

  // 3. 扣除能量费并返还公共池
  if (energySlots.length > 0) {
    spendEnergySlotsToPool(ctx, summonerId, energySlots, `SUMMON_COST_CARD_${cardId}`);
  }
}

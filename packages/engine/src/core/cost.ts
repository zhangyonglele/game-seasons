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
import {
  getClockwisePlayerOrder,
  getEffectiveCardId,
  isSpendableEnergyContainerCard,
  type CardInstance,
  type PlayerState,
} from './state';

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
  options?: {
    skipNatureSpirit?: boolean;
    skipOpponentTaxes?: boolean;
  },
): ComputedCost {
  const def = getCardDefinition(targetCard.cardId);

  // Stage 2: FREE_EFFECT 豁免全部基础费与对手水蛭税
  if (source === 'FREE_EFFECT') {
    return {
      energies: {},
      anyEnergyCost: 0,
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

  // EK_05 自然之灵：常规手牌召唤额外叠加 1 枚任意元素能量
  const anyEnergyCost =
    !options?.skipNatureSpirit &&
    ctx.state.board.activeEnchantmentId === 'EK_05_NATURE_SPIRIT'
      ? 1
      : 0;

  const originalEnergyTotal = countTotalEnergies(baseEnergies) + anyEnergyCost;

  let computed: ComputedCost = {
    energies: baseEnergies,
    anyEnergyCost,
    energyReductionCount: 0,
    originalEnergyTotal,
    crystals: baseCrystals,
    opponentTaxes: [],
    isDynamicElementChoice: Boolean(def.cost.isDynamicElementChoice),
  };

  // Stage 3: 收集己方 modifySummonCost 修饰器（如多张 #20 财富之手，含渡鸦拟态）
  for (const inPlayCard of summoner.inPlay) {
    const mod = ctx.getCardScript(getEffectiveCardId(inPlayCard)).modifySummonCost;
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

  // Stage 4: 按顺时针收集对手场上的前置召唤税（如 #33 奥术水蛭，含渡鸦拟态）
  const opponentTaxes: OpponentTaxItem[] = [];
  if (!options?.skipOpponentTaxes) {
    const summonerIdx = ctx.state.players.findIndex((p) => p.id === summoner.id);
    const clockwise = getClockwisePlayerOrder(ctx.state, summonerIdx);

    for (const other of clockwise) {
      if (other.id === summoner.id) continue;
      for (const card of other.inPlay) {
        const taxFn = ctx.getCardScript(getEffectiveCardId(card)).getOpponentSummonTax;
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
  }

  computed.opponentTaxes = opponentTaxes;
  return computed;
}

/**
 * 判断某张魔器的实际召唤费用是否包含 >= 1 枚能量（专用于 #54 赛琳娜的法典）。
 * 当 EK_05 自然之灵生效时，所有魔器召唤费均额外含 1 枚任意能量，故全部合法！
 */
export function doesItemHaveEnergySummonCost(
  ctx: RuleContext,
  card: CardInstance,
): boolean {
  if (ctx.state.board.activeEnchantmentId === 'EK_05_NATURE_SPIRIT') {
    return true;
  }
  const def = getCardDefinition(card.cardId);
  if (def.cost.isDynamicElementChoice) {
    return true;
  }
  const base = getBaseResourceCost(
    def,
    ctx.state.config.playerCount,
    ctx.state.config.useBgaBalanceErrata,
  );
  return countTotalEnergies(base.energies ?? {}) >= 1;
}

/**
 * 统计玩家所有可用于支付的能量（个人储备区 + 场上 #04 水之护符独立容器，含渡鸦拟态）。
 */
function getPlayerSpendableEnergyPool(player: PlayerState): Record<ElementType, number> {
  const counts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
  for (const el of player.reserve) {
    counts[el] += 1;
  }
  for (const card of player.inPlay) {
    if (isSpendableEnergyContainerCard(card)) {
      for (const el of card.storedEnergies) {
        counts[el] += 1;
      }
    }
  }
  return counts;
}

/**
 * 校验并解析最终要扣除的 EnergySourceSlot 列表与水晶总额。
 * 支持自动选槽、#20 财富之手减费以及 EK_05 自然之灵附加任意能量槽位。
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

  // 2. 应用能量减费（reducedElements）得到实际需要支付的各固定元素与任意元素数量
  const required: Record<ElementType, number> = {
    water: computed.energies.water ?? 0,
    earth: computed.energies.earth ?? 0,
    fire: computed.energies.fire ?? 0,
    air: computed.energies.air ?? 0,
  };
  let remainingAny = computed.anyEnergyCost;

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
    const leftoverReduction = maxReduction - payment.reducedElements.length;
    if (leftoverReduction > 0 && remainingAny > 0) {
      const reducedAny = Math.min(leftoverReduction, remainingAny);
      remainingAny -= reducedAny;
    }
  } else if (maxReduction > 0) {
    // 自动减费策略：优先减免玩家当前短缺的固定元素 -> 再减免任意元素费用 -> 再减免剩余固定元素
    const available = getPlayerSpendableEnergyPool(player);
    let remainingReduction = maxReduction;

    // 第一轮：优先减免玩家缺口的固定元素
    for (const el of ELEMENTS_ORDER) {
      while (remainingReduction > 0 && required[el] > available[el]) {
        required[el] -= 1;
        remainingReduction -= 1;
      }
    }
    // 第二轮：减免 EK_05 自然之灵附加的任意元素费用
    while (remainingReduction > 0 && remainingAny > 0) {
      remainingAny -= 1;
      remainingReduction -= 1;
    }
    // 第三轮：仍有剩余减费额度时，从剩余固定需求中依次减免
    for (const el of ELEMENTS_ORDER) {
      while (remainingReduction > 0 && required[el] > 0) {
        required[el] -= 1;
        remainingReduction -= 1;
      }
    }
  }

  // 3. 若调用方显式提供 energySources（以及可选 anyEnergySlots），校验精确匹配且玩家拥有这些槽位
  if (payment?.energySources) {
    const providedFixed = payment.energySources;
    const providedAny = payment.anyEnergySlots ?? [];
    const totalFixedRequired = countTotalEnergies(required);

    // 兼容调用方把任意能量直接混入 energySources 的写法，或单独放在 anyEnergySlots
    if (providedAny.length > 0) {
      if (providedAny.length !== remainingAny) {
        return {
          ok: false,
          errorCode: 'INVALID_PAYMENT',
          message: `Expected ${remainingAny} any-energy slots, provided ${providedAny.length}`,
        };
      }
      const providedCounts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
      for (const slot of providedFixed) {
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
      const combined = [...providedFixed, ...providedAny];
      const spendCheck = canSpendEnergySlots(player, combined);
      if (!spendCheck.ok) {
        return {
          ok: false,
          errorCode: 'INSUFFICIENT_RESOURCES',
          message: spendCheck.message,
        };
      }
      return {
        ok: true,
        energySlots: combined,
        totalCrystalsRequired,
      };
    }

    if (providedFixed.length !== totalFixedRequired + remainingAny) {
      return {
        ok: false,
        errorCode: 'INVALID_PAYMENT',
        message: `Expected ${totalFixedRequired + remainingAny} energy slots, provided ${providedFixed.length}`,
      };
    }
    const providedCounts: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
    for (const slot of providedFixed) {
      providedCounts[slot.element] += 1;
    }
    for (const el of ELEMENTS_ORDER) {
      if (providedCounts[el] < required[el]) {
        return {
          ok: false,
          errorCode: 'INVALID_PAYMENT',
          message: `Payment mismatch for ${el}: expected at least ${required[el]}, provided ${providedCounts[el]}`,
        };
      }
    }
    const spendCheck = canSpendEnergySlots(player, providedFixed);
    if (!spendCheck.ok) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: spendCheck.message,
      };
    }
    return {
      ok: true,
      energySlots: [...providedFixed],
      totalCrystalsRequired,
    };
  }

  // 4. 自动分配槽位：优先从储备区扣除，不足再从 #04 水之护符扣除
  const autoSlots: EnergySourceSlot[] = [];
  const reserveCopy = [...player.reserve];
  const waterAmulets = player.inPlay
    .filter((c) => isSpendableEnergyContainerCard(c))
    .map((c) => ({ instanceId: c.instanceId, pool: [...c.storedEnergies] }));

  // 若调用方显式指定了 anyEnergySlots（但未指定 energySources），先扣掉这些槽位
  if (payment?.anyEnergySlots && payment.anyEnergySlots.length > 0) {
    if (payment.anyEnergySlots.length !== remainingAny) {
      return {
        ok: false,
        errorCode: 'INVALID_PAYMENT',
        message: `Expected ${remainingAny} any-energy slots, provided ${payment.anyEnergySlots.length}`,
      };
    }
    for (const slot of payment.anyEnergySlots) {
      if (slot.source === 'RESERVE') {
        const idx = reserveCopy.indexOf(slot.element);
        if (idx === -1) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_RESOURCES',
            message: `Insufficient ${slot.element} in reserve for any-energy payment`,
          };
        }
        reserveCopy.splice(idx, 1);
      } else {
        const amulet = waterAmulets.find((a) => a.instanceId === slot.cardInstanceId);
        const idx = amulet ? amulet.pool.indexOf(slot.element) : -1;
        if (!amulet || idx === -1) {
          return {
            ok: false,
            errorCode: 'INSUFFICIENT_RESOURCES',
            message: `Insufficient ${slot.element} on card ${slot.cardInstanceId} for any-energy payment`,
          };
        }
        amulet.pool.splice(idx, 1);
      }
      autoSlots.push(slot);
    }
    remainingAny = 0;
  }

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

  // 为剩余的任意元素费用自动选槽（优先从储备区，其次从水之护符）
  while (remainingAny > 0) {
    if (reserveCopy.length > 0) {
      const el = reserveCopy.shift()!;
      autoSlots.push({ source: 'RESERVE', element: el });
      remainingAny -= 1;
      continue;
    }
    let takenFromCard = false;
    for (const amulet of waterAmulets) {
      if (amulet.pool.length > 0) {
        const el = amulet.pool.shift()!;
        autoSlots.push({ source: 'CARD', cardInstanceId: amulet.instanceId, element: el });
        remainingAny -= 1;
        takenFromCard = true;
        break;
      }
    }
    if (!takenFromCard) {
      return {
        ok: false,
        errorCode: 'INSUFFICIENT_RESOURCES',
        message: 'Insufficient any energy to satisfy Nature Spirit cost',
      };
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

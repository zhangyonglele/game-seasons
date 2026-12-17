import {
  isSpendableEnergyContainerCard,
  resolveSummonPayment,
  type ComputedCost,
  type PlayerState,
} from '@seasons/engine';
import { ELEMENTS_ORDER, type ElementType } from '@seasons/game-data';
import type { EnergySourceSlot, SummonPaymentPlan } from '@seasons/protocol';

export interface SummonDiscountOption {
  /** 唯一稳定键值，例如 "water" / "water,fire" / "any" / "water+any" */
  key: string;
  /** 传给 SummonPaymentPlan.reducedElements 的固定元素列表（按 ELEMENTS_ORDER 排序） */
  reducedElements: ElementType[];
  /** 抵扣 EK_05 自然之灵附加任意能量的次数（0 或 1） */
  reducedAnyCount: number;
  /** 减费后仍需实付的固定元素数量 */
  remainingFixed: Record<ElementType, number>;
  /** 减费后仍需实付的任意能量数量 */
  remainingAnyCount: number;
  /** 减费后实付总能量数 */
  totalEnergyToPay: number;
  /** 本次召唤应付总水晶（基础水晶 + 对手奥术水蛭税） */
  totalCrystalsRequired: number;
}

export function getSpendableEnergyCounts(player: PlayerState): Record<ElementType, number> {
  const counts: Record<ElementType, number> = {
    water: 0,
    earth: 0,
    fire: 0,
    air: 0,
  };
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
 * 扣除固定元素需求后，列举玩家剩余可用于支付「任意元素费用（如自然之灵）」的合法来源槽位。
 * 优先保留储备区与水之护符中尚未被固定费用占用的槽位。
 */
export function getRemainingSpendableSlotsForAny(
  player: PlayerState,
  remainingFixed: Readonly<Record<ElementType, number>>,
): EnergySourceSlot[] {
  const reserveCopy = [...player.reserve];
  const waterAmulets = player.inPlay
    .filter((c) => isSpendableEnergyContainerCard(c))
    .map((c) => ({ instanceId: c.instanceId, pool: [...c.storedEnergies] }));

  for (const el of ELEMENTS_ORDER) {
    let need = remainingFixed[el] ?? 0;
    while (need > 0) {
      const rIdx = reserveCopy.indexOf(el);
      if (rIdx !== -1) {
        reserveCopy.splice(rIdx, 1);
        need -= 1;
        continue;
      }
      let taken = false;
      for (const amulet of waterAmulets) {
        const cIdx = amulet.pool.indexOf(el);
        if (cIdx !== -1) {
          amulet.pool.splice(cIdx, 1);
          need -= 1;
          taken = true;
          break;
        }
      }
      if (!taken) break;
    }
  }

  const slots: EnergySourceSlot[] = [];
  for (const el of reserveCopy) {
    slots.push({ source: 'RESERVE', element: el });
  }
  for (const amulet of waterAmulets) {
    for (const el of amulet.pool) {
      slots.push({ source: 'CARD', cardInstanceId: amulet.instanceId, element: el });
    }
  }
  return slots;
}

export function buildSummonPaymentFromDiscountOption(
  option: SummonDiscountOption,
  extra?: {
    chosenElements?: ElementType[];
    anyEnergySlots?: EnergySourceSlot[];
  },
): SummonPaymentPlan | undefined {
  const plan: SummonPaymentPlan = {};
  if (extra?.chosenElements && extra.chosenElements.length > 0) {
    plan.chosenElements = [...extra.chosenElements];
  }
  if (option.reducedElements.length > 0) {
    plan.reducedElements = [...option.reducedElements];
  }
  if (extra?.anyEnergySlots && extra.anyEnergySlots.length > 0) {
    plan.anyEnergySlots = [...extra.anyEnergySlots];
  }
  if (
    !plan.chosenElements &&
    !plan.reducedElements &&
    !plan.anyEnergySlots
  ) {
    return undefined;
  }
  return plan;
}

/**
 * 枚举玩家在《财富之手》等减费修饰器生效时，全部「不同且当前资源足以支付」的减费组合。
 * - 若不存在减费（energyReductionCount <= 0），返回空数组。
 * - 每一项组合均满足用满 energyReductionCount 次减免，且通过引擎真实校验。
 */
export function enumerateAffordableDiscountPlans(
  player: PlayerState,
  computed: ComputedCost,
  chosenElements?: ElementType[],
): SummonDiscountOption[] {
  const maxReduction = computed.energyReductionCount;
  if (maxReduction <= 0) return [];

  const totalTaxCrystals = computed.opponentTaxes.reduce((sum, t) => sum + t.crystals, 0);
  const totalCrystalsRequired = computed.crystals + totalTaxCrystals;
  if (player.crystals < totalCrystalsRequired) return [];

  const baseFixed: Record<ElementType, number> = {
    water: computed.energies.water ?? 0,
    earth: computed.energies.earth ?? 0,
    fire: computed.energies.fire ?? 0,
    air: computed.energies.air ?? 0,
  };
  const available = getSpendableEnergyCounts(player);
  const totalAvailable =
    available.water + available.earth + available.fire + available.air;

  const results: SummonDiscountOption[] = [];
  const fixedCounts: Record<ElementType, number> = {
    water: 0,
    earth: 0,
    fire: 0,
    air: 0,
  };

  const dfs = (elIdx: number, remainingToPick: number, reducedAnyCount: number) => {
    if (remainingToPick === 0) {
      const remainingFixed: Record<ElementType, number> = {
        water: baseFixed.water - fixedCounts.water,
        earth: baseFixed.earth - fixedCounts.earth,
        fire: baseFixed.fire - fixedCounts.fire,
        air: baseFixed.air - fixedCounts.air,
      };
      const remainingAnyCount = computed.anyEnergyCost - reducedAnyCount;

      // 校验固定元素余额 + 总能量余额
      let sumRemainingFixed = 0;
      for (const el of ELEMENTS_ORDER) {
        if (available[el] < remainingFixed[el]) return;
        sumRemainingFixed += remainingFixed[el];
      }
      if (totalAvailable - sumRemainingFixed < remainingAnyCount) return;

      const reducedElements: ElementType[] = [];
      for (const el of ELEMENTS_ORDER) {
        for (let k = 0; k < fixedCounts[el]; k++) {
          reducedElements.push(el);
        }
      }

      const keyParts: string[] = [];
      if (reducedElements.length > 0) keyParts.push(reducedElements.join(','));
      if (reducedAnyCount > 0) keyParts.push(`any:${reducedAnyCount}`);

      const option: SummonDiscountOption = {
        key: keyParts.join('+') || 'none',
        reducedElements,
        reducedAnyCount,
        remainingFixed,
        remainingAnyCount,
        totalEnergyToPay: sumRemainingFixed + remainingAnyCount,
        totalCrystalsRequired,
      };

      // 与引擎 resolveSummonPayment 做双重一致性核验
      const verifyPlan = buildSummonPaymentFromDiscountOption(option, { chosenElements });
      if (!resolveSummonPayment(player, computed, verifyPlan).ok) return;

      results.push(option);
      return;
    }

    if (elIdx >= ELEMENTS_ORDER.length) return;
    const el = ELEMENTS_ORDER[elIdx]!;
    const maxForEl = Math.min(baseFixed[el], remainingToPick);
    for (let take = maxForEl; take >= 0; take--) {
      fixedCounts[el] = take;
      dfs(elIdx + 1, remainingToPick - take, reducedAnyCount);
    }
    fixedCounts[el] = 0;
  };

  // 先枚举优先抵扣固定元素的方案，再枚举抵扣自然之灵任意能量的方案
  const maxAnyReduce = Math.min(computed.anyEnergyCost, maxReduction);
  for (let reducedAny = 0; reducedAny <= maxAnyReduce; reducedAny++) {
    dfs(0, maxReduction - reducedAny, reducedAny);
  }

  return results;
}

/**
 * 判断本次召唤是否需要弹出《财富之手》减费选择弹窗：
 * 仅当存在 >= 2 种合法且资源足以支付的减费方案时返回 true，
 * 单元素费用或只有唯一合法减费路径时保持一键秒召唤。
 */
export function needsManualDiscountChoice(
  player: PlayerState,
  computed: ComputedCost,
  chosenElements?: ElementType[],
): boolean {
  return enumerateAffordableDiscountPlans(player, computed, chosenElements).length > 1;
}

/**
 * 将固定元素计数表展开为按 ELEMENTS_ORDER 排列的元素数组（供 UI 图标列表展示）
 */
export function expandElementCounts(
  counts: Readonly<Record<ElementType, number>>,
): ElementType[] {
  const list: ElementType[] = [];
  for (const el of ELEMENTS_ORDER) {
    const n = counts[el] ?? 0;
    for (let i = 0; i < n; i++) {
      list.push(el);
    }
  }
  return list;
}

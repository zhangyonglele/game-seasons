import {
  computeSummonCost,
  createInitialGameState,
  createRuleContext,
  dispatch,
  type CardInstance,
  type GameState,
} from '@seasons/engine';
import type { ElementType } from '@seasons/game-data';
import { describe, expect, it } from 'vitest';
import {
  buildSummonPaymentFromDiscountOption,
  enumerateAffordableDiscountPlans,
  getRemainingSpendableSlotsForAny,
  needsManualDiscountChoice,
} from '../summonDiscount';

function makeCard(cardId: number, instanceId: string, ownerId: string): CardInstance {
  return {
    instanceId,
    cardId,
    ownerId,
    isTapped: false,
    storedEnergies: [],
  };
}

function createTurnState(options: {
  reserve: ElementType[];
  inPlayCardIds?: number[];
  handCardIds: number[];
  activeEnchantmentId?: GameState['board']['activeEnchantmentId'];
}): GameState {
  const { state: base } = createInitialGameState({
    config: {
      playerCount: 2,
      difficulty: 'ARCHMAGE',
      useBgaBalanceErrata: true,
      finiteEnergyPool: false,
      seed: 2026,
    },
    players: [
      { id: 'p1', name: 'P1' },
      { id: 'p2', name: 'P2' },
    ],
    initialFirstPlayerIndex: 0,
  });
  const state: GameState = {
    ...base,
    phase: 'PLAYER_TURN',
    activePlayerIndex: 0,
    interruptStack: [],
    board: {
      ...base.board,
      activeEnchantmentId: options.activeEnchantmentId ?? null,
    },
    players: base.players.map((p, idx) =>
      idx === 0
        ? {
            ...p,
            summoningGauge: 10,
            crystals: 20,
            reserve: [...options.reserve],
            inPlay: (options.inPlayCardIds ?? []).map((id, i) =>
              makeCard(id, `inplay_${id}_${i}`, p.id),
            ),
            hand: options.handCardIds.map((id, i) => makeCard(id, `hand_${id}_${i}`, p.id)),
          }
        : p,
    ),
  };
  return state;
}

describe('summonDiscount (#20 财富之手自选减费规划)', () => {
  it('无财富之手时不产生减费方案也不弹窗', () => {
    const state = createTurnState({
      reserve: ['water', 'fire'],
      inPlayCardIds: [],
      handCardIds: [13], // #13 惊奇魔箱: 1水 + 1火
    });
    const p1 = state.players[0]!;
    const card = p1.hand[0]!;
    const computed = computeSummonCost(createRuleContext(state), p1, card, 'HAND');
    expect(enumerateAffordableDiscountPlans(p1, computed)).toEqual([]);
    expect(needsManualDiscountChoice(p1, computed)).toBe(false);
  });

  it('单元素 2 费卡在 1 张财富之手下只有唯一减费方案，不弹窗', () => {
    const state = createTurnState({
      reserve: ['air', 'air'],
      inPlayCardIds: [20],
      handCardIds: [1], // #01 风之护符: 2风
    });
    const p1 = state.players[0]!;
    const card = p1.hand[0]!;
    const computed = computeSummonCost(createRuleContext(state), p1, card, 'HAND');
    const plans = enumerateAffordableDiscountPlans(p1, computed);
    expect(plans).toHaveLength(1);
    expect(plans[0]!.reducedElements).toEqual(['air']);
    expect(needsManualDiscountChoice(p1, computed)).toBe(false);
  });

  it('多元素卡仅缺 1 种元素时只有 1 种合法方案，保持一键召唤不弹窗', () => {
    const state = createTurnState({
      reserve: ['water'], // 有水无火 -> 只能减免火
      inPlayCardIds: [20],
      handCardIds: [13], // #13 惊奇魔箱: 1水 + 1火
    });
    const p1 = state.players[0]!;
    const card = p1.hand[0]!;
    const computed = computeSummonCost(createRuleContext(state), p1, card, 'HAND');
    const plans = enumerateAffordableDiscountPlans(p1, computed);
    expect(plans).toHaveLength(1);
    expect(plans[0]!.reducedElements).toEqual(['fire']);
    expect(needsManualDiscountChoice(p1, computed)).toBe(false);
  });

  it('多元素卡且玩家储备充足时枚举全部合法减费方案，并允许玩家自由选择减免火保留火或减免水保留水', () => {
    const state = createTurnState({
      reserve: ['water', 'fire'],
      inPlayCardIds: [20],
      handCardIds: [13], // #13 惊奇魔箱: 1水 + 1火
    });
    const p1 = state.players[0]!;
    const card = p1.hand[0]!;
    const computed = computeSummonCost(createRuleContext(state), p1, card, 'HAND');

    expect(needsManualDiscountChoice(p1, computed)).toBe(true);
    const plans = enumerateAffordableDiscountPlans(p1, computed);
    expect(plans.map((p) => p.reducedElements)).toEqual([['water'], ['fire']]);

    // 选方案 2：减免「火」（保留火，实付水）
    const waiveFire = plans.find((p) => p.reducedElements[0] === 'fire')!;
    const res = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: card.instanceId,
      payment: buildSummonPaymentFromDiscountOption(waiveFire),
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.players[0]!.reserve).toEqual(['fire']);
    }

    // 选方案 1：减免「水」（保留水，实付火）
    const waiveWater = plans.find((p) => p.reducedElements[0] === 'water')!;
    const res2 = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: card.instanceId,
      payment: buildSummonPaymentFromDiscountOption(waiveWater),
    });
    expect(res2.ok).toBe(true);
    if (res2.ok) {
      expect(res2.state.players[0]!.reserve).toEqual(['water']);
    }
  });

  it('2 张财富之手对 4 元素圣杯 (#09) 枚举全部合法 2 元素减费组合并正确扣费', () => {
    const state = createTurnState({
      reserve: ['water', 'earth', 'fire', 'air'],
      inPlayCardIds: [20, 20],
      handCardIds: [9], // #09 圣杯: 1水 + 1土 + 1火 + 1风
    });
    const p1 = state.players[0]!;
    const card = p1.hand[0]!;
    const computed = computeSummonCost(createRuleContext(state), p1, card, 'HAND');
    const plans = enumerateAffordableDiscountPlans(p1, computed);
    // C(4, 2) = 6 种合法减费组合
    expect(plans).toHaveLength(6);

    const waiveFireAir = plans.find(
      (p) => p.reducedElements.join(',') === 'fire,air',
    )!;
    expect(waiveFireAir).toBeDefined();

    const res = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: card.instanceId,
      payment: buildSummonPaymentFromDiscountOption(waiveFireAir),
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.state.players[0]!.reserve).toEqual(['fire', 'air']);
    }
  });

  it('#31 元素护符搭配财富之手：自选水+火且两者皆有，支持指定减免火而实付水', () => {
    const state = createTurnState({
      reserve: ['water', 'fire'],
      inPlayCardIds: [20],
      handCardIds: [31], // #31 元素护符
    });
    const p1 = state.players[0]!;
    const card = p1.hand[0]!;
    const chosenElements: ElementType[] = ['water', 'fire'];
    const computed = computeSummonCost(
      createRuleContext(state),
      p1,
      card,
      'HAND',
      chosenElements,
    );
    const plans = enumerateAffordableDiscountPlans(p1, computed, chosenElements);
    expect(plans.map((p) => p.reducedElements)).toEqual([['water'], ['fire']]);

    const waiveFire = plans.find((p) => p.reducedElements[0] === 'fire')!;
    const res = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: card.instanceId,
      payment: buildSummonPaymentFromDiscountOption(waiveFire, { chosenElements }),
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      // 保留了火，实付了水（此时会触发水效果中断，储备中应剩余火）
      expect(res.state.players[0]!.reserve).toEqual(['fire']);
    }
  });

  it('EK_05 自然之灵 + 财富之手：可自由选择减免固定元素（用他色付任意）或减免自然之灵任意费用', () => {
    const state = createTurnState({
      reserve: ['water', 'fire'],
      inPlayCardIds: [20],
      handCardIds: [20], // #20 财富之手本身费用：1水 + 1火? 不，直接用 1 费卡或 2 费卡测试：用 #13(1水+1火)+1任意
      activeEnchantmentId: 'EK_05_NATURE_SPIRIT',
    });
    // 换成 1水 + 1火 + 1风 储备，手牌 #13(1水+1火) + 自然之灵 1任意，1 张财富之手
    state.players[0]!.reserve = ['water', 'fire', 'air'];
    state.players[0]!.hand = [makeCard(13, 'hand_13_0', 'p1')];

    const p1 = state.players[0]!;
    const card = p1.hand[0]!;
    const computed = computeSummonCost(createRuleContext(state), p1, card, 'HAND');
    const plans = enumerateAffordableDiscountPlans(p1, computed);
    // 3 种合法方案：减水(付火+任意)、减火(付水+任意)、减任意(付水+火)
    expect(plans).toHaveLength(3);

    // 方案 A：减免任意能量 -> 实付水+火，保留风
    const waiveAny = plans.find((p) => p.reducedAnyCount === 1)!;
    expect(waiveAny.reducedElements).toEqual([]);
    const resA = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: card.instanceId,
      payment: buildSummonPaymentFromDiscountOption(waiveAny),
    });
    expect(resA.ok).toBe(true);
    if (resA.ok) {
      expect(resA.state.players[0]!.reserve).toEqual(['air']);
    }

    // 方案 B：减免水 + 指定用风支付自然之灵任意费 -> 实付火+风，保留水
    const waiveWater = plans.find((p) => p.reducedElements[0] === 'water')!;
    const anyCandidates = getRemainingSpendableSlotsForAny(p1, waiveWater.remainingFixed);
    const airSlot = anyCandidates.find((s) => s.element === 'air')!;
    const resB = dispatch(state, {
      playerId: 'p1',
      type: 'SUMMON_CARD',
      cardInstanceId: card.instanceId,
      payment: buildSummonPaymentFromDiscountOption(waiveWater, {
        anyEnergySlots: [airSlot],
      }),
    });
    expect(resB.ok).toBe(true);
    if (resB.ok) {
      expect(resB.state.players[0]!.reserve).toEqual(['water']);
    }
  });
});

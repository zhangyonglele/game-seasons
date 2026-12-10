import {
  ELEMENTS_ORDER,
  FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
  getTransmutationRate,
  type ElementType,
  type PlayerCount,
} from '@seasons/game-data';
import type { PlayerCommand } from '@seasons/protocol';
import { describe, expect, it } from 'vitest';
import {
  CardScriptRegistry,
  computeSummonCost,
  createInitialGameState,
  createRuleContext,
  dispatch,
  getReserveCapacity,
  replayCommands,
  type GameState,
} from '../index';

function cloneState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function assertGlobalInvariants(state: GameState, expectedTotalCards: number): void {
  // 1. 卡牌总数守恒
  let totalCards = state.drawPile.length + state.discardPile.length;
  for (const p of state.players) {
    totalCards += p.hand.length + p.libraryYear2.length + p.libraryYear3.length + p.inPlay.length;
  }
  for (const task of state.interruptStack) {
    if (Array.isArray(task.payload.revealedCards)) {
      totalCards += task.payload.revealedCards.length;
    }
  }
  expect(totalCards).toBe(expectedTotalCards);

  // 2. 水晶非负 + 无中断时储备不溢出
  for (const p of state.players) {
    expect(p.crystals).toBeGreaterThanOrEqual(0);
    expect(p.summoningGauge).toBeGreaterThanOrEqual(0);
    expect(p.summoningGauge).toBeLessThanOrEqual(15);
    expect(p.bonusesUsed).toBeGreaterThanOrEqual(0);
    expect(p.bonusesUsed).toBeLessThanOrEqual(3);
    if (state.interruptStack.length === 0) {
      expect(p.reserve.length).toBeLessThanOrEqual(
        getReserveCapacity(createRuleContext(state), p),
      );
    }
  }

  // 3. 有限公共能量池严格守恒（每色恒等于 16）
  if (state.config.finiteEnergyPool) {
    const counts: Record<ElementType, number> = { ...state.energyStockpile };
    for (const p of state.players) {
      for (const el of p.reserve) counts[el] += 1;
      for (const card of p.inPlay) {
        for (const el of card.storedEnergies) counts[el] += 1;
      }
    }
    for (const el of ELEMENTS_ORDER) {
      expect(counts[el]).toBe(FINITE_ENERGY_STOCKPILE_PER_ELEMENT);
    }
  }
}

/**
 * 驱动白板完整 3 年对局的轻量测试策略（不打牌，纯选骰、星号、抽牌、晶化、奖励与处理溢出）。
 */
function playVanillaGameToCompletion(
  playerCount: PlayerCount,
  seed: number,
): { initialState: GameState; finalState: GameState; commands: PlayerCommand[] } {
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
  }));
  const { state: initialState } = createInitialGameState({
    config: { playerCount, difficulty: 'APPRENTICE', seed, finiteEnergyPool: true },
    players,
  });

  let state = initialState;
  const commands: PlayerCommand[] = [];
  let steps = 0;

  while (state.phase !== 'GAME_OVER') {
    steps += 1;
    if (steps > 2000) {
      throw new Error(`Vanilla game deadlocked at round ${state.board.round}, phase ${state.phase}`);
    }

    let cmd: PlayerCommand;

    if (state.interruptStack.length > 0) {
      const top = state.interruptStack[state.interruptStack.length - 1]!;
      const targetPlayer = state.players.find((p) => p.id === top.targetPlayerId)!;

      if (top.type === 'DISCARD_EXCESS_ENERGY') {
        const cap = getReserveCapacity(createRuleContext(state), targetPlayer);
        const excess = targetPlayer.reserve.length - cap;
        cmd = {
          playerId: top.targetPlayerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { elements: targetPlayer.reserve.slice(0, excess) },
        };
      } else if (top.type === 'CHOOSE_CARDS_FROM_REVEAL') {
        const revealed = top.payload.revealedCards as Array<{ instanceId: string }>;
        const minSelect = Number(top.payload.minSelect ?? 0);
        cmd = {
          playerId: top.targetPlayerId,
          type: 'RESOLVE_INTERRUPT',
          interruptId: top.id,
          choice: { selectedInstanceIds: minSelect > 0 ? [revealed[0]!.instanceId] : [] },
        };
      } else {
        throw new Error(`Unexpected interrupt type in vanilla game: ${top.type}`);
      }
    } else if (state.phase === 'ROUND_PICK_DICE') {
      const active = state.players[state.activePlayerIndex]!;
      const takenIds = new Set(state.players.map((p) => p.selectedDieId).filter(Boolean));
      const availableDie = state.board.currentRoundDice.find((d) => !takenIds.has(d.id))!;
      cmd = {
        playerId: active.id,
        type: 'PICK_DIE',
        dieId: availableDie.id,
      };
    } else if (state.phase === 'PLAYER_TURN') {
      const active = state.players[state.activePlayerIndex]!;
      const die = state.board.currentRoundDice.find((d) => d.id === active.selectedDieId)!;
      const face = die.faces[die.currentFaceIndex]!;

      if (face.summonGauge > 0 && !active.turnFlags.dieStarUsed) {
        cmd = { playerId: active.id, type: 'USE_DIE_STAR' };
      } else if (face.drawCard && !active.turnFlags.dieDrawUsed) {
        // 有抽牌图标时顺便覆盖一次强化抽牌奖励
        if (active.bonusesUsed === 0) {
          cmd = { playerId: active.id, type: 'USE_BONUS_ACTION', bonusType: 'ENHANCED_DRAW' };
        } else {
          cmd = { playerId: active.id, type: 'USE_DIE_DRAW' };
        }
      } else if (active.turnFlags.canTransmuteThisTurn && active.reserve.length > 0) {
        cmd = {
          playerId: active.id,
          type: 'TRANSMUTE_ENERGY',
          items: [{ source: 'RESERVE', element: active.reserve[0]! }],
        };
      } else {
        cmd = { playerId: active.id, type: 'END_TURN' };
      }
    } else {
      throw new Error(`Unexpected phase: ${state.phase}`);
    }

    const res = dispatch(state, cmd);
    expect(res.ok, res.ok ? '' : `[${res.errorCode}] ${res.message}`).toBe(true);
    if (!res.ok) throw new Error(res.message);

    commands.push(cmd);
    state = res.state;
    assertGlobalInvariants(state, 60);
  }

  return { initialState, finalState: state, commands };
}

describe('M1 Core Rule Engine', () => {
  it('completes full 3-year vanilla games for 2, 3, and 4 players with strict invariants', () => {
    for (const playerCount of [2, 3, 4] as const) {
      const { finalState } = playVanillaGameToCompletion(playerCount, 1000 + playerCount);

      expect(finalState.phase).toBe('GAME_OVER');
      expect(finalState.board.year).toBe(3);
      expect(finalState.finalScores).toHaveLength(playerCount);
      expect(finalState.winnerIds!.length).toBeGreaterThanOrEqual(1);

      // 所有玩家的藏书 II 和藏书 III 均已在第 2/3 年解锁入手
      for (const p of finalState.players) {
        expect(p.libraryYear2).toHaveLength(0);
        expect(p.libraryYear3).toHaveLength(0);
      }
    }
  });

  it('replays a full 3-player game deterministically to the exact bit-identical GameState', () => {
    const { initialState, finalState, commands } = playVanillaGameToCompletion(3, 424242);
    expect(commands.length).toBeGreaterThan(30);

    const replay1 = replayCommands(initialState, commands);
    const replay2 = replayCommands(initialState, commands);

    expect(replay1.state).toEqual(finalState);
    expect(replay2.state).toEqual(finalState);
    expect(replay1.state.rngState).toBe(finalState.rngState);
    expect(replay1.state.version).toBe(commands.length);
  });

  it('enforces reserve overflow interrupt gatekeeper and non-stacking Grimoire cap = 10', () => {
    const { state: init } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 7 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    // 手动设置 p1 已有 6 枚储备能量，且本轮骰子产 2 枚能量 -> 进入回合触发溢出 (8 > 7)
    const testState: GameState = cloneState(init);
    testState.players[0]!.reserve = ['water', 'water', 'water', 'fire', 'fire', 'air'];
    testState.energyStockpile.water -= 3;
    testState.energyStockpile.fire -= 2;
    testState.energyStockpile.air -= 1;

    // 找一颗产 2 枚能量的骰子给 p1
    const twoEnergyDie = testState.board.currentRoundDice.find(
      (d) => d.faces[d.currentFaceIndex]!.energies.length >= 2,
    );
    // 确保第 1 颗骰子朝上的面有 2 枚能量
    const die1 = testState.board.currentRoundDice[0]!;
    if (!twoEnergyDie) {
      const twoFaceIdx = die1.faces.findIndex((f) => f.energies.length === 2);
      die1.currentFaceIndex = twoFaceIdx;
    }
    const chosenDie1 = twoEnergyDie ?? die1;
    const chosenDie2 = testState.board.currentRoundDice.find((d) => d.id !== chosenDie1.id)!;

    let res = dispatch(testState, { playerId: 'p1', type: 'PICK_DIE', dieId: chosenDie1.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    res = dispatch(res.state, { playerId: 'p2', type: 'PICK_DIE', dieId: chosenDie2.id });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const overflowState = res.state;
    expect(overflowState.phase).toBe('PLAYER_TURN');
    expect(overflowState.interruptStack).toHaveLength(1);
    const top = overflowState.interruptStack[0]!;
    expect(top.type).toBe('DISCARD_EXCESS_ENERGY');
    expect(top.targetPlayerId).toBe('p1');
    expect(top.payload.excessCount).toBe(1);

    // 栈非空时拒绝常规指令
    const blocked = dispatch(overflowState, { playerId: 'p1', type: 'END_TURN' });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.errorCode).toBe('INTERRUPT_PENDING');

    // 非栈顶目标玩家提交中断被拒绝
    const wrongPlayer = dispatch(overflowState, {
      playerId: 'p2',
      type: 'RESOLVE_INTERRUPT',
      interruptId: top.id,
      choice: { elements: ['water'] },
    });
    expect(wrongPlayer.ok).toBe(false);
    if (!wrongPlayer.ok) expect(wrongPlayer.errorCode).toBe('NOT_YOUR_TURN');

    // 正确丢弃 1 枚能量 -> 弹栈并恢复常规回合
    const resolved = dispatch(overflowState, {
      playerId: 'p1',
      type: 'RESOLVE_INTERRUPT',
      interruptId: top.id,
      choice: { elements: ['water'] },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.state.interruptStack).toHaveLength(0);
    expect(resolved.state.players[0]!.reserve).toHaveLength(7);

    // 验证 #18 附魔魔典上限为 10，且 2 张附魔魔典仍严格封顶 10（绝不叠到 13）
    const grimState = cloneState(resolved.state);
    grimState.players[0]!.inPlay.push({
      instanceId: 'card_18_1',
      cardId: 18,
      ownerId: 'p1',
      isTapped: false,
      storedEnergies: [],
    });
    expect(getReserveCapacity(createRuleContext(grimState), grimState.players[0]!)).toBe(10);

    grimState.players[0]!.inPlay.push({
      instanceId: 'card_18_2',
      cardId: 18,
      ownerId: 'p1',
      isTapped: false,
      storedEnergies: [],
    });
    expect(getReserveCapacity(createRuleContext(grimState), grimState.players[0]!)).toBe(10);
  });

  it('supports multi-step transmutation within a single turn and all 4 bonus actions', () => {
    const { state: init } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 11 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    const s = cloneState(init);
    // 让 p1 的骰子没有晶化光环也没有抽牌图标
    const d0 = s.board.currentRoundDice[0]!;
    const noTransmuteNoDrawIdx = d0.faces.findIndex((f) => !f.canTransmute && !f.drawCard);
    d0.currentFaceIndex = noTransmuteNoDrawIdx;

    let cur = dispatch(s, { playerId: 'p1', type: 'PICK_DIE', dieId: d0.id });
    expect(cur.ok).toBe(true);
    if (!cur.ok) return;
    cur = dispatch(cur.state, {
      playerId: 'p2',
      type: 'PICK_DIE',
      dieId: s.board.currentRoundDice[1]!.id,
    });
    expect(cur.ok).toBe(true);
    if (!cur.ok) return;

    // 没有抽牌图标时使用强化抽牌必须被拒绝
    const badDraw = dispatch(cur.state, {
      playerId: 'p1',
      type: 'USE_BONUS_ACTION',
      bonusType: 'ENHANCED_DRAW',
    });
    expect(badDraw.ok).toBe(false);
    if (!badDraw.ok) expect(badDraw.errorCode).toBe('DIE_ACTION_NOT_AVAILABLE');

    // 使用 1 次强化晶化奖励 -> 获得晶化权限且每枚 +1
    const baseCrystals = cur.state.players[0]!.crystals;
    const enhanced = dispatch(cur.state, {
      playerId: 'p1',
      type: 'USE_BONUS_ACTION',
      bonusType: 'ENHANCED_TRANSMUTATION',
    });
    expect(enhanced.ok).toBe(true);
    if (!enhanced.ok) return;
    expect(enhanced.state.players[0]!.bonusesUsed).toBe(1);
    expect(enhanced.state.players[0]!.turnFlags.canTransmuteThisTurn).toBe(true);

    // 连续分 2 次晶化，验证晶化权限持续整个回合
    const firstEl = enhanced.state.players[0]!.reserve[0]!;
    const secondEl = enhanced.state.players[0]!.reserve[1]!;
    const rate1 = getTransmutationRate('winter', firstEl) + 1;
    const rate2 = getTransmutationRate('winter', secondEl) + 1;

    const t1 = dispatch(enhanced.state, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [{ source: 'RESERVE', element: firstEl }],
    });
    expect(t1.ok).toBe(true);
    if (!t1.ok) return;
    expect(t1.state.players[0]!.crystals).toBe(baseCrystals + rate1);
    expect(t1.state.players[0]!.turnFlags.canTransmuteThisTurn).toBe(true);

    const t2 = dispatch(t1.state, {
      playerId: 'p1',
      type: 'TRANSMUTE_ENERGY',
      items: [{ source: 'RESERVE', element: secondEl }],
    });
    expect(t2.ok).toBe(true);
    if (!t2.ok) return;
    expect(t2.state.players[0]!.crystals).toBe(baseCrystals + rate1 + rate2);

    // 再用 2 次提升召唤等级 -> 用完 3 次上限，第 4 次被拒
    const b2 = dispatch(t2.state, {
      playerId: 'p1',
      type: 'USE_BONUS_ACTION',
      bonusType: 'INCREASE_SUMMONING_GAUGE',
    });
    expect(b2.ok).toBe(true);
    if (!b2.ok) return;
    const b3 = dispatch(b2.state, {
      playerId: 'p1',
      type: 'USE_BONUS_ACTION',
      bonusType: 'INCREASE_SUMMONING_GAUGE',
    });
    expect(b3.ok).toBe(true);
    if (!b3.ok) return;
    expect(b3.state.players[0]!.bonusesUsed).toBe(3);

    const b4 = dispatch(b3.state, {
      playerId: 'p1',
      type: 'USE_BONUS_ACTION',
      bonusType: 'INCREASE_SUMMONING_GAUGE',
    });
    expect(b4.ok).toBe(false);
    if (!b4.ok) expect(b4.errorCode).toBe('BONUS_LIMIT_REACHED');
  });

  it('resolves Year 3 final season change (including interrupts) STRICTLY BEFORE game end scoring', () => {
    const registry = new CardScriptRegistry();
    // 模拟 #27 时光沙漏：换季时压入 CHOOSE_GAIN_ENERGY(1)
    registry.register(27, {
      onEvent: {
        SEASON_CHANGED: (ctx, self) => {
          ctx.pushInterrupt({
            type: 'CHOOSE_GAIN_ENERGY',
            targetPlayerId: self.ownerId!,
            sourceCardInstanceId: self.instanceId,
            payload: { count: 1, target: 'RESERVE', source: 'CARD_27' },
            onResolveEffectId: 'CORE_CHOOSE_GAIN_ENERGY',
          });
        },
      },
    });
    // 模拟 #45 西迪特魔灯：终局时储备区每枚能量 +3 水晶
    registry.register(45, {
      onEvent: {
        GAME_END_SCORING: (ctx, self) => {
          const owner = ctx.state.players.find((p) => p.id === self.ownerId)!;
          ctx.addEndGameBonus(owner.id, owner.reserve.length * 3, 'CARD_45');
        },
      },
    });

    const { state: init } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 99 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    const s = cloneState(init);
    s.board.year = 3;
    s.board.month = 12;
    s.board.season = 'autumn';
    s.phase = 'PLAYER_TURN';
    s.activePlayerIndex = 1;
    s.playersActedThisPhase = 1; // p2 结束回合后立刻进 ROUND_END
    s.board.unpickedDieId = s.board.currentRoundDice[2]!.id;
    s.players[0]!.reserve = [];
    s.players[0]!.inPlay = [
      { instanceId: 'card_27_1', cardId: 27, ownerId: 'p1', isTapped: false, storedEnergies: [] },
      { instanceId: 'card_45_1', cardId: 45, ownerId: 'p1', isTapped: false, storedEnergies: [] },
    ];

    // p2 结束回合 -> 推过第 12 格 -> 必须先触发跨季中断（沙漏选最后 1 能量），尚未进入 GAME_OVER！
    const afterEndTurn = dispatch(s, { playerId: 'p2', type: 'END_TURN' }, { cardRegistry: registry });
    expect(afterEndTurn.ok).toBe(true);
    if (!afterEndTurn.ok) return;

    expect(afterEndTurn.state.phase).toBe('ROUND_END');
    expect(afterEndTurn.state.interruptStack).toHaveLength(1);
    expect(afterEndTurn.state.interruptStack[0]!.type).toBe('CHOOSE_GAIN_ENERGY');

    // p1 选完最后 1 枚水能量 -> 自动恢复 ROUND_END -> 触发 GAME_OVER 且魔灯把这最后 1 枚能量计入 +3 分！
    const afterChoose = dispatch(
      afterEndTurn.state,
      {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: afterEndTurn.state.interruptStack[0]!.id,
        choice: { elements: ['water'] },
      },
      { cardRegistry: registry },
    );
    expect(afterChoose.ok).toBe(true);
    if (!afterChoose.ok) return;

    expect(afterChoose.state.phase).toBe('GAME_OVER');
    expect(afterChoose.state.players[0]!.reserve).toEqual(['water']);
    const p1Score = afterChoose.state.finalScores!.find((sc) => sc.playerId === 'p1')!;
    expect(p1Score.endGameBonus).toBe(3);
  });

  it('skips time die advance when pendingGameEndAfterRound (Temporal Boots) is set', () => {
    let seasonChangedCount = 0;
    const registry = new CardScriptRegistry();
    registry.register(27, {
      onEvent: {
        SEASON_CHANGED: () => {
          seasonChangedCount += 1;
        },
      },
    });

    const { state: init } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 55 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    const s = cloneState(init);
    s.board.year = 3;
    s.board.month = 1;
    s.board.season = 'winter';
    s.board.pendingGameEndAfterRound = true;
    s.phase = 'PLAYER_TURN';
    s.activePlayerIndex = 1;
    s.playersActedThisPhase = 1;
    s.players[0]!.inPlay = [
      { instanceId: 'card_27_1', cardId: 27, ownerId: 'p1', isTapped: false, storedEnergies: [] },
    ];

    const res = dispatch(s, { playerId: 'p2', type: 'END_TURN' }, { cardRegistry: registry });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.state.phase).toBe('GAME_OVER');
    expect(res.state.board.month).toBe(1); // 未再次推进时间骰
    expect(seasonChangedCount).toBe(0); // 未二次触发换季
  });

  it('pushes RESOLVE_SIMULTANEOUS_TRIGGERS when a player has 2+ ongoing cards on same event', () => {
    const order: string[] = [];
    const registry = new CardScriptRegistry();
    registry.register(13, {
      onEvent: {
        ROUND_END: (_ctx, self) => {
          order.push(self.instanceId);
        },
      },
    });
    registry.register(14, {
      onEvent: {
        ROUND_END: (_ctx, self) => {
          order.push(self.instanceId);
        },
      },
    });

    const { state: init } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 77 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    const s = cloneState(init);
    s.phase = 'PLAYER_TURN';
    s.activePlayerIndex = 1;
    s.playersActedThisPhase = 1;
    s.board.unpickedDieId = s.board.currentRoundDice[2]!.id;
    s.players[0]!.inPlay = [
      { instanceId: 'card_13_1', cardId: 13, ownerId: 'p1', isTapped: false, storedEnergies: [] },
      { instanceId: 'card_14_1', cardId: 14, ownerId: 'p1', isTapped: false, storedEnergies: [] },
    ];

    const res1 = dispatch(s, { playerId: 'p2', type: 'END_TURN' }, { cardRegistry: registry });
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;

    expect(res1.state.interruptStack).toHaveLength(1);
    const task = res1.state.interruptStack[0]!;
    expect(task.type).toBe('RESOLVE_SIMULTANEOUS_TRIGGERS');
    expect(task.targetPlayerId).toBe('p1');

    // 玩家选择先结算 card_14_1，再自动结算剩余的 card_13_1
    const res2 = dispatch(
      res1.state,
      {
        playerId: 'p1',
        type: 'RESOLVE_INTERRUPT',
        interruptId: task.id,
        choice: { cardInstanceId: 'card_14_1' },
      },
      { cardRegistry: registry },
    );
    expect(res2.ok).toBe(true);
    if (!res2.ok) return;

    expect(order).toEqual(['card_14_1', 'card_13_1']);
    expect(res2.state.phase).toBe('ROUND_PICK_DICE');
    expect(res2.state.board.round).toBe(2);
  });

  it('applies CostCalculator 4-stage pipeline: reduction clamp >= 1 and pre-summon opponent tax', () => {
    const registry = new CardScriptRegistry();
    // 模拟 #20 财富之手（减 1 能量）
    registry.register(20, {
      modifySummonCost: (_ctx, _self, _summoner, _target, cost) => ({
        ...cost,
        energyReductionCount: cost.energyReductionCount + 1,
      }),
    });
    // 模拟 #33 奥术水蛭（对手手牌常规召唤前收 1 水晶税）
    registry.register(33, {
      getOpponentSummonTax: (_ctx, _self, _summoner, _target, source) =>
        source === 'HAND' ? 1 : 0,
    });

    let crystalsSeenInOnSummon = -1;
    let opponentCrystalsSeenInOnSummon = -1;
    registry.register(7, {
      onSummon: (ctx, self) => {
        crystalsSeenInOnSummon = ctx.state.players.find((p) => p.id === self.ownerId)!.crystals;
        opponentCrystalsSeenInOnSummon = ctx.state.players.find((p) => p.id === 'p2')!.crystals;
      },
    });

    const { state: init } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 88 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    const s = cloneState(init);
    s.phase = 'PLAYER_TURN';
    s.activePlayerIndex = 0;
    s.players[0]!.summoningGauge = 5;
    s.players[0]!.crystals = 0;
    s.players[0]!.inPlay = [
      { instanceId: 'card_20_1', cardId: 20, ownerId: 'p1', isTapped: false, storedEnergies: [] },
      { instanceId: 'card_20_2', cardId: 20, ownerId: 'p1', isTapped: false, storedEnergies: [] },
    ];
    s.players[1]!.inPlay = [
      { instanceId: 'card_33_1', cardId: 33, ownerId: 'p2', isTapped: false, storedEnergies: [] },
    ];

    const ruleCtx = createRuleContext(s, registry);

    // 1. 2 张财富之手对 2 费卡 (#01 风之护符) 最多减 1，最低钳制 1 能量
    const amuletAir = {
      instanceId: 'card_01_1',
      cardId: 1,
      ownerId: 'p1',
      isTapped: false,
      storedEnergies: [],
    };
    const costHand = computeSummonCost(ruleCtx, s.players[0]!, amuletAir, 'HAND');
    expect(costHand.energyReductionCount).toBe(1);
    expect(costHand.opponentTaxes).toHaveLength(1);
    expect(costHand.opponentTaxes[0]!.crystals).toBe(1);

    // 2. FREE_EFFECT 豁免基础费用与水蛭税
    const costFree = computeSummonCost(ruleCtx, s.players[0]!, amuletAir, 'FREE_EFFECT');
    expect(costFree.originalEnergyTotal).toBe(0);
    expect(costFree.opponentTaxes).toHaveLength(0);

    // 3. 0 水晶时连 0 费卡 (#07 时光之靴) 也被奥术水蛭阻断
    const boots = {
      instanceId: 'card_07_1',
      cardId: 7,
      ownerId: 'p1',
      isTapped: false,
      storedEnergies: [],
    };
    s.players[0]!.hand = [boots];
    const blocked = dispatch(
      s,
      { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'card_07_1' },
      { cardRegistry: registry },
    );
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.errorCode).toBe('INSUFFICIENT_RESOURCES');

    // 4. 拥有 5 水晶时先交 1 水晶税给对手，再执行 onSummon（onSummon 看到己方 4、对手 1）
    const sRich = cloneState(s);
    sRich.players[0]!.crystals = 5;
    sRich.players[1]!.crystals = 0;
    const okSummon = dispatch(
      sRich,
      { playerId: 'p1', type: 'SUMMON_CARD', cardInstanceId: 'card_07_1' },
      { cardRegistry: registry },
    );
    expect(okSummon.ok).toBe(true);
    expect(crystalsSeenInOnSummon).toBe(4);
    expect(opponentCrystalsSeenInOnSummon).toBe(1);
  });

  it('breaks ties by cards in play count, and shares victory when both are equal', () => {
    const { state: init } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 123 },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    // Case A: 总声望相同 (均为 20)，p1 场上 2 张牌，p2 场上 1 张牌 -> p1 胜
    const s1 = cloneState(init);
    s1.board.year = 3;
    s1.board.pendingGameEndAfterRound = true;
    s1.phase = 'PLAYER_TURN';
    s1.activePlayerIndex = 1;
    s1.playersActedThisPhase = 1;

    s1.players[0]!.hand = [];
    s1.players[0]!.crystals = 8;
    s1.players[0]!.inPlay = [
      { instanceId: 'c1', cardId: 1, ownerId: 'p1', isTapped: false, storedEnergies: [] }, // 6 pts
      { instanceId: 'c2', cardId: 3, ownerId: 'p1', isTapped: false, storedEnergies: [] }, // 6 pts => 8+12=20
    ];

    s1.players[1]!.hand = [];
    s1.players[1]!.crystals = 14;
    s1.players[1]!.inPlay = [
      { instanceId: 'c3', cardId: 1, ownerId: 'p2', isTapped: false, storedEnergies: [] }, // 6 pts => 14+6=20
    ];

    const res1 = dispatch(s1, { playerId: 'p2', type: 'END_TURN' });
    expect(res1.ok).toBe(true);
    if (!res1.ok) return;
    expect(res1.state.winnerIds).toEqual(['p1']);

    // Case B: 总声望相同且场上牌数相同 -> 共享胜利
    const s2 = cloneState(s1);
    s2.players[1]!.crystals = 8;
    s2.players[1]!.inPlay.push({
      instanceId: 'c4',
      cardId: 3,
      ownerId: 'p2',
      isTapped: false,
      storedEnergies: [],
    });

    const res2 = dispatch(s2, { playerId: 'p2', type: 'END_TURN' });
    expect(res2.ok).toBe(true);
    if (!res2.ok) return;
    expect(res2.state.winnerIds).toEqual(['p1', 'p2']);
  });

  it('supports manualDiceRoll phase with identical PRNG outcomes and rotates roll duty next round', () => {
    const { state: autoInit } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 42, manualDiceRoll: false },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    const { state: manualInit } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'APPRENTICE', seed: 42, manualDiceRoll: true },
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      initialFirstPlayerIndex: 0,
    });

    expect(manualInit.phase).toBe('ROUND_ROLL_DICE');
    expect(manualInit.board.currentRoundDice).toHaveLength(0);

    // 非起始玩家无权掷骰
    const wrongPlayer = dispatch(manualInit, { playerId: 'p2', type: 'ROLL_SEASON_DICE' });
    expect(wrongPlayer.ok).toBe(false);

    // 未掷骰前不可直接选骰
    const earlyPick = dispatch(manualInit, {
      playerId: 'p1',
      type: 'PICK_DIE',
      dieId: manualInit.board.seasonDicePool.winter[0]!.id,
    });
    expect(earlyPick.ok).toBe(false);

    // 起始玩家 p1 执行掷骰 -> 结果与自动掷骰同种子完全一致，且不可撤销
    const rollRes = dispatch(manualInit, { playerId: 'p1', type: 'ROLL_SEASON_DICE' });
    expect(rollRes.ok).toBe(true);
    if (!rollRes.ok) return;
    expect(rollRes.undoSafe).toBe(false);
    expect(rollRes.state.phase).toBe('ROUND_PICK_DICE');
    expect(rollRes.state.board.currentRoundDice).toEqual(autoInit.board.currentRoundDice);
    expect(rollRes.events.some((e) => e.type === 'DICE_ROLLED')).toBe(true);

    // 打完第 1 轮，第 2 轮应再次停在 ROUND_ROLL_DICE 且轮到新起始玩家 p2 掷骰
    let s = rollRes.state;
    const d0 = s.board.currentRoundDice[0]!.id;
    const d1 = s.board.currentRoundDice[1]!.id;
    s = (dispatch(s, { playerId: 'p1', type: 'PICK_DIE', dieId: d0 }) as { ok: true; state: GameState }).state;
    s = (dispatch(s, { playerId: 'p2', type: 'PICK_DIE', dieId: d1 }) as { ok: true; state: GameState }).state;
    s = (dispatch(s, { playerId: 'p1', type: 'END_TURN' }) as { ok: true; state: GameState }).state;
    s = (dispatch(s, { playerId: 'p2', type: 'END_TURN' }) as { ok: true; state: GameState }).state;

    expect(s.board.round).toBe(2);
    expect(s.phase).toBe('ROUND_ROLL_DICE');
    expect(s.players[s.activePlayerIndex]?.id).toBe('p2');
    expect(s.board.currentRoundDice).toHaveLength(0);
  });
});

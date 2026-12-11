import { createInitialGameState, type GameState } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import {
  buildTurnOrderLookup,
  computeRoundTurnOrder,
  getTurnOrderTooltip,
} from '../turnOrder';

function makeFourPlayerState(initialFirstPlayerIndex = 2): GameState {
  const { state } = createInitialGameState({
    config: {
      playerCount: 4,
      difficulty: 'APPRENTICE',
      manualDiceRoll: true,
      seed: 42,
    },
    players: [
      { id: 'p1', name: '甲' },
      { id: 'p2', name: '乙' },
      { id: 'p3', name: '丙' },
      { id: 'p4', name: '丁' },
    ],
    initialFirstPlayerIndex,
  });
  return state;
}

describe('computeRoundTurnOrder', () => {
  it('orders players clockwise from firstPlayerIndex and marks first/next-first flags', () => {
    const state = makeFourPlayerState(2); // p3 is first player
    const entries = computeRoundTurnOrder(state);

    expect(entries.map((e) => e.player.id)).toEqual(['p3', 'p4', 'p1', 'p2']);
    expect(entries.map((e) => e.rank)).toEqual([1, 2, 3, 4]);
    expect(entries.map((e) => e.seatIndex)).toEqual([2, 3, 0, 1]);
    expect(entries[0]?.isFirstPlayer).toBe(true);
    expect(entries[0]?.isNextRoundFirstPlayer).toBe(false);
    expect(entries[1]?.isFirstPlayer).toBe(false);
    expect(entries[1]?.isNextRoundFirstPlayer).toBe(true);
    expect(entries[2]?.isNextRoundFirstPlayer).toBe(false);
  });

  it('tracks ROUND_ROLL_DICE and showPoolDrawRitual statuses accurately', () => {
    const state = makeFourPlayerState(1); // p2 rolls
    expect(state.phase).toBe('ROUND_ROLL_DICE');

    const ritualEntries = computeRoundTurnOrder(state, { showPoolDrawRitual: true });
    expect(ritualEntries.map((e) => e.status)).toEqual([
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
    expect(ritualEntries[0]?.statusLabel).toBe('首轮先手');

    const rollEntries = computeRoundTurnOrder(state);
    expect(rollEntries.map((e) => [e.player.id, e.status, e.statusLabel])).toEqual([
      ['p2', 'active', '待掷骰'],
      ['p3', 'upcoming', '待选'],
      ['p4', 'upcoming', '待选'],
      ['p1', 'upcoming', '待选'],
    ]);
  });

  it('tracks ROUND_PICK_DICE progress via playersActedThisPhase', () => {
    const state = makeFourPlayerState(2);
    state.phase = 'ROUND_PICK_DICE';
    state.playersActedThisPhase = 2; // p3, p4 picked; p1 picking; p2 waiting
    state.activePlayerIndex = 0;

    const entries = computeRoundTurnOrder(state);
    expect(entries.map((e) => [e.player.id, e.status, e.statusLabel])).toEqual([
      ['p3', 'done', '已选骰'],
      ['p4', 'done', '已选骰'],
      ['p1', 'active', '选骰中'],
      ['p2', 'upcoming', '待选'],
    ]);
  });

  it('tracks PLAYER_TURN progress, time-die seal beat, and out-of-turn interrupts', () => {
    const state = makeFourPlayerState(3); // p4 -> p1 -> p2 -> p3
    state.phase = 'PLAYER_TURN';
    state.playersActedThisPhase = 0;
    state.activePlayerIndex = 3;

    const sealEntries = computeRoundTurnOrder(state, { isTimeDieSealBeat: true });
    expect(sealEntries.map((e) => [e.player.id, e.status, e.statusLabel])).toEqual([
      ['p4', 'upcoming', '即将先手'],
      ['p1', 'upcoming', '待行动'],
      ['p2', 'upcoming', '待行动'],
      ['p3', 'upcoming', '待行动'],
    ]);

    // p4 finished, p1 is active, and p3 must respond to an interrupt
    state.playersActedThisPhase = 1;
    state.activePlayerIndex = 0;
    state.interruptStack = [
      {
        id: 'int_1',
        type: 'DISCARD_EXCESS_ENERGY',
        targetPlayerId: 'p3',
        payload: {},
        onResolveEffectId: 'TEST',
      },
    ];

    const turnEntries = computeRoundTurnOrder(state);
    expect(turnEntries.map((e) => [e.player.id, e.status, e.isInterruptTarget])).toEqual([
      ['p4', 'done', false],
      ['p1', 'active', false],
      ['p2', 'upcoming', false],
      ['p3', 'upcoming', true],
    ]);

    const lookup = buildTurnOrderLookup(turnEntries);
    expect(lookup['p3']?.rank).toBe(4);
    expect(getTurnOrderTooltip(lookup['p4']!, 4, 'PLAYER_TURN')).toContain('起始玩家');
    expect(getTurnOrderTooltip(lookup['p1']!, 4, 'PLAYER_TURN')).toContain('下轮将轮转为起始玩家');
    expect(getTurnOrderTooltip(lookup['p3']!, 4, 'PLAYER_TURN')).toContain('正在响应强制中断');
  });

  it('handles ROUND_END interrupts and GAME_OVER cleanly', () => {
    const state = makeFourPlayerState(0);
    state.phase = 'ROUND_END';
    state.interruptStack = [
      {
        id: 'int_2',
        type: 'CHOOSE_CARD_MODE_OR_OPTION',
        targetPlayerId: 'p2',
        payload: {},
        onResolveEffectId: 'TEST',
      },
    ];

    const roundEndEntries = computeRoundTurnOrder(state);
    expect(roundEndEntries.map((e) => [e.player.id, e.status, e.statusLabel])).toEqual([
      ['p1', 'done', '已行动'],
      ['p2', 'done', '轮末响应'],
      ['p3', 'done', '已行动'],
      ['p4', 'done', '已行动'],
    ]);

    state.phase = 'GAME_OVER';
    state.interruptStack = [];
    const gameOverEntries = computeRoundTurnOrder(state);
    expect(gameOverEntries.every((e) => e.status === 'done' && e.statusLabel === '终局')).toBe(true);
  });
});

import {
  ELEMENTS_ORDER,
  FINITE_ENERGY_STOCKPILE_PER_ELEMENT,
  getSeasonFromMonth,
  type ElementType,
  type PlayerCount,
} from '@seasons/game-data';
import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  createRuleContext,
  dispatch,
  getReserveCapacity,
  pickRandomBotCommand,
  type GameState,
} from '../index';

function assertGameInvariants(state: GameState, expectedTotalCards: number): void {
  // 0. 季节与月份严格同步
  expect(state.board.season).toBe(getSeasonFromMonth(state.board.month));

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

  // 2. 玩家数值边界与无中断时储备上限守恒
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

describe('M2 RandomBot Fuzz Testing (100 Apprentice Games)', () => {
  it('completes 100 full 2/3/4-player apprentice games with 0 crashes, 0 deadlocks, and all invariants intact', () => {
    const playerCounts: PlayerCount[] = [2, 3, 4];
    const summonedCardIds = new Set<number>();

    for (let gameIdx = 0; gameIdx < 100; gameIdx++) {
      const playerCount = playerCounts[gameIdx % playerCounts.length]!;
      const players = Array.from({ length: playerCount }, (_, idx) => ({
        id: `p${idx + 1}`,
        name: `Bot ${idx + 1}`,
      }));

      const { state: initialState } = createInitialGameState({
        config: {
          playerCount,
          difficulty: 'APPRENTICE',
          seed: 50000 + gameIdx * 37,
          finiteEnergyPool: true,
          useBgaBalanceErrata: gameIdx % 2 === 0,
        },
        players,
      });

      let state = initialState;
      const botRng = { rngState: 90000 + gameIdx * 101 };
      let steps = 0;

      while (state.phase !== 'GAME_OVER') {
        steps += 1;
        if (steps > 3500) {
          throw new Error(
            `Fuzz game #${gameIdx} (${playerCount}P) exceeded 3500 steps at Y${state.board.year}M${state.board.month} round ${state.board.round}`,
          );
        }

        const cmd = pickRandomBotCommand(state, botRng);
        const res = dispatch(state, cmd);
        if (!res.ok) {
          throw new Error(
            `Fuzz game #${gameIdx} step ${steps} failed on ${cmd.type}: [${res.errorCode}] ${res.message}`,
          );
        }

        for (const ev of res.events) {
          if (ev.type === 'CARD_SUMMONED') {
            summonedCardIds.add(ev.cardId);
          }
        }

        state = res.state;
        assertGameInvariants(state, 60);
      }

      expect(state.finalScores).toHaveLength(playerCount);
      expect(state.winnerIds!.length).toBeGreaterThanOrEqual(1);
    }

    // 确认 Fuzz 压测期间确实覆盖了大量学徒卡的真实召唤与联动（至少覆盖 25+ 种不同卡牌）
    expect(summonedCardIds.size).toBeGreaterThanOrEqual(25);
  }, 30_000);
});

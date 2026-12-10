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

function assertFullBaseGameInvariants(state: GameState, expectedTotalCards: number): void {
  // 0. 季节与月份严格同步
  expect(state.board.season).toBe(getSeasonFromMonth(state.board.month));

  // 1. 全卡池卡牌总数守恒（含序章轮抽包、已轮抽区、手牌、藏书、战场、牌库、弃牌堆及中断亮牌）
  let totalCards = state.drawPile.length + state.discardPile.length;
  for (const p of state.players) {
    totalCards += p.hand.length + p.libraryYear2.length + p.libraryYear3.length + p.inPlay.length;
  }
  if (state.prelude) {
    for (const pack of Object.values(state.prelude.draftPacks)) {
      totalCards += pack.length;
    }
    for (const drafted of Object.values(state.prelude.draftedCards)) {
      totalCards += drafted.length;
    }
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

const rawFuzzGames = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env?.FUZZ_GAMES;
const FUZZ_GAME_COUNT = Number(rawFuzzGames ?? 40);

describe(`M4 Full Base Game Fuzz Testing (${FUZZ_GAME_COUNT} Archmage & Magician Games)`, () => {
  it(
    `completes ${FUZZ_GAME_COUNT} full 2/3/4-player games (prelude draft + split + 3 years) with 0 crashes, 0 deadlocks, and all invariants intact`,
    () => {
      const playerCounts: PlayerCount[] = [2, 3, 4];
      const summonedCardIds = new Set<number>();

      for (let gameIdx = 0; gameIdx < FUZZ_GAME_COUNT; gameIdx++) {
        const playerCount = playerCounts[gameIdx % playerCounts.length]!;
        // 90% ARCHMAGE (01–50, 100 cards), 10% MAGICIAN (01–30, 60 cards)
        const difficulty = gameIdx % 10 === 9 ? 'MAGICIAN' : 'ARCHMAGE';
        const expectedCards = difficulty === 'ARCHMAGE' ? 100 : 60;

        const players = Array.from({ length: playerCount }, (_, idx) => ({
          id: `p${idx + 1}`,
          name: `Bot ${idx + 1}`,
        }));

        const { state: initialState } = createInitialGameState({
          config: {
            playerCount,
            difficulty,
            seed: 80000 + gameIdx * 53,
            finiteEnergyPool: gameIdx % 5 !== 0,
            useBgaBalanceErrata: gameIdx % 3 !== 0,
            manualDiceRoll: gameIdx % 4 === 0,
          },
          players,
        });

        let state = initialState;
        const botRng = { rngState: 120000 + gameIdx * 131 };
        let steps = 0;

        while (state.phase !== 'GAME_OVER') {
          steps += 1;
          if (steps > 4500) {
            throw new Error(
              `Archmage fuzz game #${gameIdx} (${playerCount}P ${difficulty}) exceeded 4500 steps at phase=${state.phase} Y${state.board.year}M${state.board.month} round=${state.board.round}`,
            );
          }

          const cmd = pickRandomBotCommand(state, botRng);
          const res = dispatch(state, cmd);
          if (!res.ok) {
            throw new Error(
              `Archmage fuzz game #${gameIdx} step ${steps} failed on ${cmd.type}: [${res.errorCode}] ${res.message}`,
            );
          }

          for (const ev of res.events) {
            if (ev.type === 'CARD_SUMMONED') {
              summonedCardIds.add(ev.cardId);
            }
          }

          state = res.state;
          assertFullBaseGameInvariants(state, expectedCards);
        }

        expect(state.finalScores).toHaveLength(playerCount);
        expect(state.winnerIds!.length).toBeGreaterThanOrEqual(1);
      }

      // 40 局默认回归至少覆盖 45+ 张卡；500 局全量压测覆盖全部 50 张基础版力量卡牌！
      const minExpectedUniqueCards = FUZZ_GAME_COUNT >= 500 ? 50 : 45;
      expect(summonedCardIds.size).toBeGreaterThanOrEqual(minExpectedUniqueCards);
    },
    120_000,
  );
});

import { describe, expect, it } from 'vitest';
import {
  EK_ENCHANTMENT_DEFINITIONS,
  ELEMENTS_ORDER,
  type EnchantmentId,
  type PlayerCount,
} from '@seasons/game-data';
import {
  createInitialGameState,
  createRuleContext,
  dispatch,
  getEnergyStockpileLimit,
  getReserveCapacity,
  pickRandomBotCommand,
  projectStateForViewer,
  replayCommands,
  type CardInstance,
  type GameState,
} from '../index';
import type { PlayerCommand } from '@seasons/protocol';

const envFuzz = (
  globalThis as unknown as { process?: { env?: Record<string, string | undefined> } }
).process?.env?.FUZZ_GAMES;
const DEFAULT_FUZZ_GAMES = Number(envFuzz ?? 40);

function countCardsInInterrupts(state: GameState): number {
  let total = 0;
  for (const task of state.interruptStack) {
    if (Array.isArray(task.payload.revealedCards)) {
      total += (task.payload.revealedCards as CardInstance[]).length;
    }
    if (Array.isArray(task.payload.revealedTrail)) {
      total += (task.payload.revealedTrail as CardInstance[]).length;
    }
    if (task.payload.matchedCard && typeof task.payload.matchedCard === 'object') {
      total += 1;
    }
  }
  return total;
}

function assertInvariants(state: GameState, expectedTotalCards: number): void {
  // 1. Card conservation
  let cards = state.drawPile.length + state.discardPile.length + countCardsInInterrupts(state);
  for (const p of state.players) {
    cards += p.hand.length + p.libraryYear2.length + p.libraryYear3.length + p.inPlay.length;
  }
  if (state.prelude) {
    for (const pack of Object.values(state.prelude.draftPacks)) cards += pack.length;
    for (const drafted of Object.values(state.prelude.draftedCards)) cards += drafted.length;
  }
  expect(cards).toBe(expectedTotalCards);

  // 2. Finite energy pool conservation (20 per element when EK enabled)
  if (state.config.finiteEnergyPool) {
    const limit = getEnergyStockpileLimit(state.config);
    for (const el of ELEMENTS_ORDER) {
      let totalEl = state.energyStockpile[el];
      for (const p of state.players) {
        for (const r of p.reserve) if (r === el) totalEl += 1;
        for (const c of p.inPlay) {
          for (const s of c.storedEnergies) if (s === el) totalEl += 1;
        }
      }
      expect(totalEl).toBe(limit);
    }
  }

  // 3. Bounds & overflow
  const ruleCtx = createRuleContext(state);
  for (const p of state.players) {
    expect(p.crystals).toBeGreaterThanOrEqual(0);
    expect(p.summoningGauge).toBeGreaterThanOrEqual(0);
    expect(p.summoningGauge).toBeLessThanOrEqual(15);
    expect(p.bonusesUsed).toBeGreaterThanOrEqual(0);
    expect(p.bonusesUsed).toBeLessThanOrEqual(3);
    if (state.interruptStack.length === 0 && state.phase === 'PLAYER_TURN') {
      expect(p.reserve.length).toBeLessThanOrEqual(getReserveCapacity(ruleCtx, p));
    }
  }
}

describe(`E1-M5 Enchanted Kingdom Fuzz Testing (${DEFAULT_FUZZ_GAMES} Games)`, () => {
  it(
    `completes ${DEFAULT_FUZZ_GAMES} full 2/3/4-player Enchanted Kingdom games across all 10 enchantments & 12 tokens with 0 crashes, 0 deadlocks, and strict invariants`,
    () => {
      const playerCounts: PlayerCount[] = [2, 3, 4];
      const allEnchantments: Array<EnchantmentId | null> = [
        ...EK_ENCHANTMENT_DEFINITIONS.map((e) => e.id),
        null,
      ];

      for (let g = 0; g < DEFAULT_FUZZ_GAMES; g++) {
        const playerCount = playerCounts[g % playerCounts.length]!;
        const difficulty = g % 3 === 0 ? 'MAGICIAN' : 'ARCHMAGE';
        const expectedTotalCards = difficulty === 'ARCHMAGE' ? 140 : 100;
        const ench = allEnchantments[g % allEnchantments.length]!;
        const enableTokens = g % 5 !== 4;
        const seed = 7000 + g * 17;

        const players = Array.from({ length: playerCount }, (_, idx) => ({
          id: `p${idx + 1}`,
          name: `Bot ${idx + 1}`,
        }));

        const { state: initialState } = createInitialGameState({
          config: {
            playerCount,
            difficulty,
            expansions: ['ENCHANTED_KINGDOM'],
            enchantmentMode: ench ? 'SPECIFIED' : 'NONE',
            specifiedEnchantmentId: ench ?? undefined,
            enableSpecialAbilityTokens: enableTokens,
            finiteEnergyPool: true,
            useBgaBalanceErrata: g % 2 === 0,
            seed,
          },
          players,
        });

        let state = initialState;
        const botRng = { rngState: seed ^ 0x5f3759df };
        const commandLog: PlayerCommand[] = [];
        let steps = 0;
        const maxSteps = 2500;

        while (state.phase !== 'GAME_OVER' && steps < maxSteps) {
          assertInvariants(state, expectedTotalCards);

          // Sample Fog-of-War projection checks
          if (steps % 40 === 0) {
            const p1View = projectStateForViewer(state, 'p1');
            expect(p1View.players[1]!.hand).toBeNull();
            expect(p1View.players[1]!.specialAbilityCandidates).toBeNull();
            expect(p1View.players[1]!.privatePeek).toBeNull();
            const specView = projectStateForViewer(state, null);
            expect(specView.players[0]!.hand).toBeNull();
          }

          const cmd = pickRandomBotCommand(state, botRng);
          const res = dispatch(state, cmd);
          if (!res.ok) {
            throw new Error(
              `Game #${g} (seed=${seed}, ench=${String(ench)}, step=${steps}) failed on ${cmd.type}: [${res.errorCode}] ${res.message}`,
            );
          }
          commandLog.push(cmd);
          state = res.state;
          steps += 1;
        }

        expect(state.phase).toBe('GAME_OVER');
        expect(state.finalScores).toHaveLength(playerCount);
        expect(state.winnerIds!.length).toBeGreaterThanOrEqual(1);
        assertInvariants(state, expectedTotalCards);

        // Verify deterministic replay on sampled games
        if (g < 3) {
          const replayed = replayCommands(initialState, commandLog);
          expect(replayed.state).toEqual(state);
        }
      }
    },
    120_000,
  );
});

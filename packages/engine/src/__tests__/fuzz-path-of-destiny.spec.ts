import { describe, expect, it } from 'vitest';
import {
  ELEMENTS_ORDER,
  POD_ENCHANTMENT_DEFINITIONS,
  REPLICA_CARD_ID,
  REPLICA_STOCKPILE_INITIAL,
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

function countCardsInInterrupts(state: GameState): { regular: number; replicas: number } {
  let regular = 0;
  let replicas = 0;
  const countCard = (c: CardInstance) => {
    if (c.cardId === REPLICA_CARD_ID) replicas += 1;
    else regular += 1;
  };
  for (const task of state.interruptStack) {
    if (Array.isArray(task.payload.revealedCards)) {
      for (const c of task.payload.revealedCards as CardInstance[]) countCard(c);
    }
    if (Array.isArray(task.payload.revealedTrail)) {
      for (const c of task.payload.revealedTrail as CardInstance[]) countCard(c);
    }
    if (task.payload.matchedCard && typeof task.payload.matchedCard === 'object') {
      countCard(task.payload.matchedCard as CardInstance);
    }
    if (task.payload.incomingCard && typeof task.payload.incomingCard === 'object') {
      countCard(task.payload.incomingCard as CardInstance);
    }
    const contPayload = task.payload.continuationPayload as Record<string, unknown> | undefined;
    if (contPayload?.incomingCard && typeof contPayload.incomingCard === 'object') {
      countCard(contPayload.incomingCard as CardInstance);
    }
  }
  return { regular, replicas };
}

function assertInvariants(
  state: GameState,
  expectedRegularCards: number,
  removedRegularCount: number,
  removedReplicaCount: number,
): void {
  // 1. Card conservation (accounting for #73 Twist of Fate removed from game & #999 Replicas)
  let regularCards = state.drawPile.length + state.discardPile.length;
  let replicaCards = 0;
  const intCounts = countCardsInInterrupts(state);
  regularCards += intCounts.regular;
  replicaCards += intCounts.replicas;

  for (const entry of state.board.otusZone) {
    for (const c of entry.cards) {
      if (c.cardId === REPLICA_CARD_ID) replicaCards += 1;
      else regularCards += 1;
    }
  }
  for (const p of state.players) {
    regularCards += p.hand.length + p.libraryYear2.length + p.libraryYear3.length;
    for (const c of p.inPlay) {
      if (c.cardId === REPLICA_CARD_ID) replicaCards += 1;
      else regularCards += 1;
    }
  }
  if (state.prelude) {
    for (const pack of Object.values(state.prelude.draftPacks)) regularCards += pack.length;
    for (const drafted of Object.values(state.prelude.draftedCards)) regularCards += drafted.length;
  }

  expect(regularCards + removedRegularCount).toBe(expectedRegularCards);
  expect(replicaCards + removedReplicaCount + state.board.replicaStockpileRemaining).toBe(
    REPLICA_STOCKPILE_INITIAL,
  );
  // Replicas must NEVER enter discardPile or any player's hand
  expect(state.discardPile.some((c) => c.cardId === REPLICA_CARD_ID)).toBe(false);
  for (const p of state.players) {
    expect(p.hand.some((c) => c.cardId === REPLICA_CARD_ID)).toBe(false);
  }

  // 2. Finite energy pool conservation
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
    expect(p.destinyPoints).toBeGreaterThanOrEqual(0);
    expect(p.summoningGauge).toBeGreaterThanOrEqual(0);
    expect(p.summoningGauge).toBeLessThanOrEqual(15);
    expect(p.bonusesUsed).toBeGreaterThanOrEqual(0);
    expect(p.bonusesUsed).toBeLessThanOrEqual(3);
    if (
      state.interruptStack.length === 0 &&
      state.pendingContinuations.length === 0 &&
      state.phase === 'PLAYER_TURN'
    ) {
      expect(p.reserve.length).toBeLessThanOrEqual(getReserveCapacity(ruleCtx, p));
    }
  }
}

describe(`E2-M5 Path of Destiny Fuzz Testing (${DEFAULT_FUZZ_GAMES} Games)`, () => {
  it(
    `completes ${DEFAULT_FUZZ_GAMES} full 2/3/4-player Path of Destiny (& combined EK+POD) games across all 10 POD enchantments & 6 POD tokens with 0 crashes, 0 deadlocks, and strict invariants`,
    () => {
      const playerCounts: PlayerCount[] = [2, 3, 4];
      const allPodEnchantments: Array<EnchantmentId | null> = [
        ...POD_ENCHANTMENT_DEFINITIONS.map((e) => e.id),
        null,
      ];

      for (let g = 0; g < DEFAULT_FUZZ_GAMES; g++) {
        const playerCount = playerCounts[g % playerCounts.length]!;
        const difficulty = g % 3 === 0 ? 'MAGICIAN' : 'ARCHMAGE';
        const includeEk = g % 2 === 0;
        const expansions = includeEk
          ? (['ENCHANTED_KINGDOM', 'PATH_OF_DESTINY'] as const)
          : (['PATH_OF_DESTINY'] as const);
        const baseCount = difficulty === 'ARCHMAGE' ? 100 : 60;
        const expectedRegularCards = baseCount + (includeEk ? 40 : 0) + 42;
        const ench = allPodEnchantments[g % allPodEnchantments.length]!;
        const enableTokens = g % 5 !== 4;
        const seed = 9000 + g * 23;

        const players = Array.from({ length: playerCount }, (_, idx) => ({
          id: `p${idx + 1}`,
          name: `Bot ${idx + 1}`,
        }));

        const { state: initialState } = createInitialGameState({
          config: {
            playerCount,
            difficulty,
            expansions: [...expansions],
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
        let removedRegularCount = 0;
        let removedReplicaCount = 0;
        const maxSteps = 3000;

        while (state.phase !== 'GAME_OVER' && steps < maxSteps) {
          assertInvariants(state, expectedRegularCards, removedRegularCount, removedReplicaCount);

          // Sample Fog-of-War projection checks
          if (steps % 40 === 0) {
            const p1View = projectStateForViewer(state, 'p1');
            expect(p1View.players[1]!.hand).toBeNull();
            expect(p1View.players[1]!.specialAbilityCandidates).toBeNull();
            expect(p1View.players[1]!.privatePeek).toBeNull();
            const specView = projectStateForViewer(state, null);
            expect(specView.players[0]!.hand).toBeNull();
            expect(specView.fertileGraveDiscardCards).toBeUndefined();
          }

          const cmd = pickRandomBotCommand(state, botRng);
          const res = dispatch(state, cmd);
          if (!res.ok) {
            throw new Error(
              `POD Fuzz Game #${g} (seed=${seed}, ench=${String(ench)}, ek=${includeEk}, step=${steps}) failed on ${cmd.type}: [${res.errorCode}] ${res.message}`,
            );
          }
          for (const ev of res.events) {
            if (ev.type === 'CARD_REMOVED_FROM_GAME') {
              if (ev.cardId === REPLICA_CARD_ID) removedReplicaCount += 1;
              else removedRegularCount += 1;
            }
          }
          commandLog.push(cmd);
          state = res.state;
          steps += 1;
        }

        expect(state.phase).toBe('GAME_OVER');
        expect(state.finalScores).toHaveLength(playerCount);
        expect(state.winnerIds!.length).toBeGreaterThanOrEqual(1);
        assertInvariants(state, expectedRegularCards, removedRegularCount, removedReplicaCount);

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

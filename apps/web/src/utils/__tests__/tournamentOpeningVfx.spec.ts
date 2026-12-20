import { createInitialGameState, dispatch, type GameState } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import {
  buildOpeningParticles,
  buildTournamentOpeningPayload,
  isPreludePhaseName,
  shouldTriggerTournamentOpening,
} from '../tournamentOpeningVfx';

function completePreludeToTournament(options?: {
  manualDiceRoll?: boolean;
  withEkTokens?: boolean;
}): { prevPhase: GameState['phase']; state: GameState } {
  const manualDiceRoll = options?.manualDiceRoll ?? true;
  const withEkTokens = options?.withEkTokens ?? false;

  let state = createInitialGameState({
    config: {
      playerCount: 2,
      difficulty: 'MAGICIAN',
      manualDiceRoll,
      expansions: withEkTokens ? ['ENCHANTED_KINGDOM'] : [],
      enchantmentMode: withEkTokens ? 'SPECIFIED' : 'NONE',
      specifiedEnchantmentId: withEkTokens ? 'EK_05_NATURE_SPIRIT' : undefined,
      enableSpecialAbilityTokens: withEkTokens,
      seed: 202604,
    },
    players: [
      { id: 'p1', name: 'Alice' },
      { id: 'p2', name: 'Bob' },
    ],
  }).state;

  // Complete draft
  while (state.phase === 'PRELUDE_DRAFT' && state.prelude) {
    for (const p of state.players) {
      const prelude = state.prelude;
      if (!prelude || prelude.pendingDraftPicks[p.id] !== null) continue;
      const pickId = prelude.draftPacks[p.id]![0]!.instanceId;
      const res = dispatch(state, {
        playerId: p.id,
        type: 'DRAFT_PICK_CARD',
        cardInstanceId: pickId,
      });
      if (!res.ok) throw new Error(res.message);
      state = res.state;
      if (state.phase !== 'PRELUDE_DRAFT') break;
    }
  }

  let prevPhase: GameState['phase'] = state.phase;

  // Complete split
  if (state.phase === 'PRELUDE_SPLIT' && state.prelude) {
    const splitSize = state.prelude.splitSize;
    for (const p of state.players) {
      prevPhase = state.phase;
      const ids = state.prelude!.draftedCards[p.id]!.map((c) => c.instanceId);
      const res = dispatch(state, {
        playerId: p.id,
        type: 'SPLIT_LIBRARIES',
        year1: ids.slice(0, splitSize),
        year2: ids.slice(splitSize, splitSize * 2),
        year3: ids.slice(splitSize * 2, splitSize * 3),
      });
      if (!res.ok) throw new Error(res.message);
      state = res.state;
    }
  }

  // Complete special ability token pick if enabled
  if (state.phase === 'PRELUDE_TOKEN_PICK' && state.prelude) {
    for (const p of state.players) {
      prevPhase = state.phase;
      const tokenId = p.specialAbilityCandidates[0]!;
      const res = dispatch(state, {
        playerId: p.id,
        type: 'PICK_SPECIAL_ABILITY_TOKEN',
        tokenId,
      });
      if (!res.ok) throw new Error(res.message);
      state = res.state;
    }
  }

  return { prevPhase, state };
}

describe('tournamentOpeningVfx', () => {
  it('classifies all prelude phases accurately', () => {
    expect(isPreludePhaseName('PRELUDE_DRAFT')).toBe(true);
    expect(isPreludePhaseName('PRELUDE_TWIST_OF_FATE')).toBe(true);
    expect(isPreludePhaseName('PRELUDE_SPLIT')).toBe(true);
    expect(isPreludePhaseName('PRELUDE_TOKEN_PICK')).toBe(true);

    expect(isPreludePhaseName('ROUND_ROLL_DICE')).toBe(false);
    expect(isPreludePhaseName('ROUND_PICK_DICE')).toBe(false);
    expect(isPreludePhaseName('PLAYER_TURN')).toBe(false);
    expect(isPreludePhaseName('ROUND_END')).toBe(false);
    expect(isPreludePhaseName('GAME_OVER')).toBe(false);
  });

  it('triggers opening transition only when crossing from prelude into Year 1 Round 1', () => {
    const round1Board = { year: 1 as const, round: 1 };

    expect(
      shouldTriggerTournamentOpening('PRELUDE_SPLIT', {
        phase: 'ROUND_ROLL_DICE',
        board: round1Board as GameState['board'],
      }),
    ).toBe(true);

    expect(
      shouldTriggerTournamentOpening('PRELUDE_SPLIT', {
        phase: 'ROUND_PICK_DICE',
        board: round1Board as GameState['board'],
      }),
    ).toBe(true);

    expect(
      shouldTriggerTournamentOpening('PRELUDE_TOKEN_PICK', {
        phase: 'ROUND_ROLL_DICE',
        board: round1Board as GameState['board'],
      }),
    ).toBe(true);

    // Staying inside prelude must not trigger
    expect(
      shouldTriggerTournamentOpening('PRELUDE_DRAFT', {
        phase: 'PRELUDE_SPLIT',
        board: round1Board as GameState['board'],
      }),
    ).toBe(false);
    expect(
      shouldTriggerTournamentOpening('PRELUDE_SPLIT', {
        phase: 'PRELUDE_TOKEN_PICK',
        board: round1Board as GameState['board'],
      }),
    ).toBe(false);

    // Mid-tournament transitions and reloads must not trigger
    expect(
      shouldTriggerTournamentOpening('ROUND_ROLL_DICE', {
        phase: 'ROUND_PICK_DICE',
        board: round1Board as GameState['board'],
      }),
    ).toBe(false);
    expect(
      shouldTriggerTournamentOpening('PRELUDE_SPLIT', {
        phase: 'ROUND_ROLL_DICE',
        board: { year: 1 as const, round: 2 } as GameState['board'],
      }),
    ).toBe(false);
    expect(
      shouldTriggerTournamentOpening('PRELUDE_SPLIT', {
        phase: 'GAME_OVER',
        board: round1Board as GameState['board'],
      }),
    ).toBe(false);
  });

  it('builds complete payload from real PRELUDE_SPLIT -> ROUND_ROLL_DICE transition', () => {
    const { prevPhase, state } = completePreludeToTournament({ manualDiceRoll: true });
    expect(prevPhase).toBe('PRELUDE_SPLIT');
    expect(state.phase).toBe('ROUND_ROLL_DICE');
    expect(shouldTriggerTournamentOpening(prevPhase, state)).toBe(true);

    const payload = buildTournamentOpeningPayload({
      id: 'opening-1',
      prevPhase,
      state,
      viewerPlayerId: 'p1',
      hasPoolDrawRitual: true,
    });

    expect(payload.year).toBe(1);
    expect(payload.season).toBe('winter');
    expect(payload.handCards).toHaveLength(3);
    expect(payload.year2Count).toBe(3);
    expect(payload.year3Count).toBe(3);
    expect(payload.fromTokenPick).toBe(false);
    expect(payload.revealedTokenSummaryZh).toBeNull();
    expect(payload.hasPoolDrawRitual).toBe(true);
    expect(payload.firstPlayerName).toBe(state.players[state.firstPlayerIndex]!.name);
  });

  it('includes enchantment and revealed special ability token when coming from PRELUDE_TOKEN_PICK', () => {
    const { prevPhase, state } = completePreludeToTournament({
      manualDiceRoll: false,
      withEkTokens: true,
    });
    expect(prevPhase).toBe('PRELUDE_TOKEN_PICK');
    expect(state.phase).toBe('ROUND_PICK_DICE');
    expect(shouldTriggerTournamentOpening(prevPhase, state)).toBe(true);

    const payload = buildTournamentOpeningPayload({
      id: 'opening-ek-1',
      prevPhase,
      state,
      viewerPlayerId: 'p1',
      hasPoolDrawRitual: false,
    });

    expect(payload.fromTokenPick).toBe(true);
    expect(payload.enchantmentNameZh).toBeTruthy();
    expect(payload.revealedTokenSummaryZh).toContain('能力标记 #');
    expect(payload.handCards.length).toBeGreaterThanOrEqual(3);
  });

  it('generates deterministic stardust particles', () => {
    const a = buildOpeningParticles(42, 20);
    const b = buildOpeningParticles(42, 20);
    expect(a).toEqual(b);
    expect(a).toHaveLength(20);
    expect(a.every((p) => p.durationMs >= 1350 && p.opacity > 0.5 && p.opacity <= 1)).toBe(true);
  });
});

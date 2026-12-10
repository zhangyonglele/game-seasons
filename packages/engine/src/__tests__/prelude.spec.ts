import { describe, expect, it } from 'vitest';
import {
  createInitialGameState,
  dispatch,
  getExpectedActorId,
  getLegalCommands,
  replayCommands,
  type GameState,
} from '../index';
import type { PlayerCommand } from '@seasons/protocol';

function countAllCards(state: GameState): number {
  let total = state.drawPile.length + state.discardPile.length;
  for (const p of state.players) {
    total += p.hand.length + p.libraryYear2.length + p.libraryYear3.length + p.inPlay.length;
  }
  if (state.prelude) {
    for (const pack of Object.values(state.prelude.draftPacks)) {
      total += pack.length;
    }
    for (const drafted of Object.values(state.prelude.draftedCards)) {
      total += drafted.length;
    }
  }
  return total;
}

describe('Task 4.1: Prelude Draft (9-pick-9) & 3+3+3 Library Split', () => {
  it('initializes MAGICIAN (60 cards) and ARCHMAGE (100 cards) in PRELUDE_DRAFT with 9-card packs per player', () => {
    const magician = createInitialGameState({
      config: { playerCount: 3, difficulty: 'MAGICIAN', seed: 101 },
      players: [
        { id: 'p1', name: 'P1' },
        { id: 'p2', name: 'P2' },
        { id: 'p3', name: 'P3' },
      ],
    }).state;

    expect(magician.phase).toBe('PRELUDE_DRAFT');
    expect(magician.prelude?.draftRound).toBe(1);
    expect(magician.prelude?.draftPacks.p1).toHaveLength(9);
    expect(magician.prelude?.draftPacks.p2).toHaveLength(9);
    expect(magician.prelude?.draftPacks.p3).toHaveLength(9);
    expect(magician.drawPile).toHaveLength(60 - 27);
    expect(countAllCards(magician)).toBe(60);

    const archmage = createInitialGameState({
      config: { playerCount: 4, difficulty: 'ARCHMAGE', seed: 202 },
      players: [
        { id: 'p1', name: 'P1' },
        { id: 'p2', name: 'P2' },
        { id: 'p3', name: 'P3' },
        { id: 'p4', name: 'P4' },
      ],
    }).state;

    expect(archmage.phase).toBe('PRELUDE_DRAFT');
    expect(archmage.drawPile).toHaveLength(100 - 36);
    expect(countAllCards(archmage)).toBe(100);
  });

  it('supports concurrent/out-of-order picks, DRAFT_CANCEL_LOCK, and exact clockwise pack passing', () => {
    const { state: initial } = createInitialGameState({
      config: { playerCount: 3, difficulty: 'ARCHMAGE', seed: 303 },
      players: [
        { id: 'p1', name: 'P1' },
        { id: 'p2', name: 'P2' },
        { id: 'p3', name: 'P3' },
      ],
    });

    const p1PackIds = initial.prelude!.draftPacks.p1!.map((c) => c.instanceId);
    const p2PackIds = initial.prelude!.draftPacks.p2!.map((c) => c.instanceId);
    const p3PackIds = initial.prelude!.draftPacks.p3!.map((c) => c.instanceId);

    // P2 picks first (concurrent out-of-order submission)
    let res = dispatch(initial, {
      playerId: 'p2',
      type: 'DRAFT_PICK_CARD',
      cardInstanceId: p2PackIds[0]!,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.prelude!.pendingDraftPicks.p2).toBe(p2PackIds[0]);
    expect(res.state.prelude!.draftRound).toBe(1);

    // P2 cancels lock and chooses a different card
    res = dispatch(res.state, { playerId: 'p2', type: 'DRAFT_CANCEL_LOCK' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.state.prelude!.pendingDraftPicks.p2).toBeNull();

    // Reject foreign card pick
    const badPick = dispatch(res.state, {
      playerId: 'p1',
      type: 'DRAFT_PICK_CARD',
      cardInstanceId: p2PackIds[0]!,
    });
    expect(badPick.ok).toBe(false);

    // All 3 players lock their picks for round 1
    res = dispatch(res.state, {
      playerId: 'p2',
      type: 'DRAFT_PICK_CARD',
      cardInstanceId: p2PackIds[1]!,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    res = dispatch(res.state, {
      playerId: 'p3',
      type: 'DRAFT_PICK_CARD',
      cardInstanceId: p3PackIds[0]!,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    res = dispatch(res.state, {
      playerId: 'p1',
      type: 'DRAFT_PICK_CARD',
      cardInstanceId: p1PackIds[0]!,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const afterR1 = res.state;
    expect(afterR1.prelude!.draftRound).toBe(2);
    expect(afterR1.prelude!.draftedCards.p1!.map((c) => c.instanceId)).toEqual([p1PackIds[0]]);
    expect(afterR1.prelude!.draftedCards.p2!.map((c) => c.instanceId)).toEqual([p2PackIds[1]]);
    expect(afterR1.prelude!.draftedCards.p3!.map((c) => c.instanceId)).toEqual([p3PackIds[0]]);

    // Clockwise rotation: p1's remaining -> p2, p2's remaining -> p3, p3's remaining -> p1
    expect(afterR1.prelude!.draftPacks.p2!.map((c) => c.instanceId)).toEqual(p1PackIds.slice(1));
    expect(afterR1.prelude!.draftPacks.p3!.map((c) => c.instanceId)).toEqual(
      p2PackIds.filter((id) => id !== p2PackIds[1]),
    );
    expect(afterR1.prelude!.draftPacks.p1!.map((c) => c.instanceId)).toEqual(p3PackIds.slice(1));
    expect(countAllCards(afterR1)).toBe(100);
  });

  it('auto-keeps the 9th card after round 8, enforces strict 3+3+3 split, and enters round 1 deterministically', () => {
    const { state: initial } = createInitialGameState({
      config: { playerCount: 2, difficulty: 'ARCHMAGE', seed: 404, manualDiceRoll: true },
      players: [
        { id: 'p1', name: 'P1' },
        { id: 'p2', name: 'P2' },
      ],
      initialFirstPlayerIndex: 0,
    });

    let state = initial;
    const commandLog: PlayerCommand[] = [];

    // 8 draft rounds (auto-keeps 9th card on round 8 completion)
    for (let round = 1; round <= 8; round++) {
      expect(state.phase).toBe('PRELUDE_DRAFT');
      expect(state.prelude!.draftRound).toBe(round);

      for (const pid of ['p1', 'p2']) {
        expect(getExpectedActorId(state)).toBe(pid);
        const legal = getLegalCommands(state, pid);
        expect(legal).toHaveLength(10 - round);
        const cmd = legal[0]!;
        commandLog.push(cmd);
        const res = dispatch(state, cmd);
        expect(res.ok).toBe(true);
        if (!res.ok) throw new Error(res.message);
        state = res.state;
      }
    }

    // Should now be in PRELUDE_SPLIT with 9 drafted cards each
    expect(state.phase).toBe('PRELUDE_SPLIT');
    expect(state.prelude!.draftedCards.p1).toHaveLength(9);
    expect(state.prelude!.draftedCards.p2).toHaveLength(9);
    expect(countAllCards(state)).toBe(100);

    // Reject duplicate card in split
    const p1Ids = state.prelude!.draftedCards.p1!.map((c) => c.instanceId);
    const badSplit = dispatch(state, {
      playerId: 'p1',
      type: 'SPLIT_LIBRARIES',
      year1: [p1Ids[0]!, p1Ids[0]!, p1Ids[2]!],
      year2: [p1Ids[3]!, p1Ids[4]!, p1Ids[5]!],
      year3: [p1Ids[6]!, p1Ids[7]!, p1Ids[8]!],
    });
    expect(badSplit.ok).toBe(false);

    // Submit valid splits for both players
    for (const pid of ['p1', 'p2']) {
      const ids = state.prelude!.draftedCards[pid]!.map((c) => c.instanceId);
      const splitCmd: PlayerCommand = {
        playerId: pid,
        type: 'SPLIT_LIBRARIES',
        year1: [ids[0]!, ids[1]!, ids[2]!],
        year2: [ids[3]!, ids[4]!, ids[5]!],
        year3: [ids[6]!, ids[7]!, ids[8]!],
      };
      commandLog.push(splitCmd);
      const res = dispatch(state, splitCmd);
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error(res.message);
      state = res.state;
    }

    // Prelude finished -> enters ROUND_ROLL_DICE (since manualDiceRoll = true)
    expect(state.phase).toBe('ROUND_ROLL_DICE');
    expect(state.prelude).toBeNull();
    expect(state.players[0]!.hand).toHaveLength(3);
    expect(state.players[0]!.libraryYear2).toHaveLength(3);
    expect(state.players[0]!.libraryYear3).toHaveLength(3);
    expect(state.players[1]!.hand).toHaveLength(3);
    expect(state.players[1]!.libraryYear2).toHaveLength(3);
    expect(state.players[1]!.libraryYear3).toHaveLength(3);
    expect(countAllCards(state)).toBe(100);

    // Deterministic replay check
    const replayed = replayCommands(initial, commandLog);
    expect(replayed.state).toEqual(state);
  });
});

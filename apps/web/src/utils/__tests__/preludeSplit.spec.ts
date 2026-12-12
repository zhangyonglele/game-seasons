import {
  createInitialGameState,
  dispatch,
  materializeProjectedStateForUI,
  projectStateForViewer,
  type GameState,
} from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import {
  buildDraftedCardsSignature,
  computeSplitDropAssignments,
  createInitialSplitAssignments,
  getSplitColumnCards,
  type YearBucket,
} from '../preludeSplit';

function advanceToPreludeSplit(playerCount: 2 | 3 = 3): GameState {
  const players = Array.from({ length: playerCount }, (_, idx) => ({
    id: `p${idx + 1}`,
    name: `Player ${idx + 1}`,
  }));
  let state = createInitialGameState({
    config: { playerCount, difficulty: 'MAGICIAN', seed: 2026 },
    players,
  }).state;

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

  if (state.phase !== 'PRELUDE_SPLIT') {
    throw new Error(`Expected PRELUDE_SPLIT, got ${state.phase}`);
  }
  return state;
}

describe('preludeSplit multiplayer state helpers', () => {
  it('keeps drafted card signature stable for other players when one player locks 3-year libraries', () => {
    const authBefore = advanceToPreludeSplit(3);

    const p2ViewBefore = materializeProjectedStateForUI(projectStateForViewer(authBefore, 'p2'));
    const p2DraftedBefore = p2ViewBefore.prelude!.draftedCards.p2!;
    const p2SigBefore = buildDraftedCardsSignature(p2DraftedBefore);

    // P1 submits 3+3+3 library split
    const p1Ids = authBefore.prelude!.draftedCards.p1!.map((c) => c.instanceId);
    const afterP1LockRes = dispatch(authBefore, {
      playerId: 'p1',
      type: 'SPLIT_LIBRARIES',
      year1: [p1Ids[0]!, p1Ids[1]!, p1Ids[2]!],
      year2: [p1Ids[3]!, p1Ids[4]!, p1Ids[5]!],
      year3: [p1Ids[6]!, p1Ids[7]!, p1Ids[8]!],
    });
    expect(afterP1LockRes.ok).toBe(true);
    if (!afterP1LockRes.ok) return;

    const p2ViewAfter = materializeProjectedStateForUI(
      projectStateForViewer(afterP1LockRes.state, 'p2'),
    );
    const p2DraftedAfter = p2ViewAfter.prelude!.draftedCards.p2!;

    // Projected UI state creates a new array reference, but the signature must remain identical
    expect(p2DraftedAfter).not.toBe(p2DraftedBefore);
    expect(buildDraftedCardsSignature(p2DraftedAfter)).toBe(p2SigBefore);
    expect(p2ViewAfter.prelude!.splitSubmitted.p1).toBe(true);
    expect(p2ViewAfter.prelude!.splitSubmitted.p2).toBe(false);
  });

  it('shows locked 3+3+3 cards from viewerPlayer hand/libraryYear2/libraryYear3 after submission and across subsequent locks', () => {
    const authInitial = advanceToPreludeSplit(3);
    const p1Ids = authInitial.prelude!.draftedCards.p1!.map((c) => c.instanceId);
    const y1 = [p1Ids[0]!, p1Ids[3]!, p1Ids[6]!] as const;
    const y2 = [p1Ids[1]!, p1Ids[4]!, p1Ids[7]!] as const;
    const y3 = [p1Ids[2]!, p1Ids[5]!, p1Ids[8]!] as const;

    const afterP1 = dispatch(authInitial, {
      playerId: 'p1',
      type: 'SPLIT_LIBRARIES',
      year1: [y1[0], y1[1], y1[2]],
      year2: [y2[0], y2[1], y2[2]],
      year3: [y3[0], y3[1], y3[2]],
    });
    expect(afterP1.ok).toBe(true);
    if (!afterP1.ok) return;

    // Immediately after P1 locks (waiting for P2 & P3)
    const p1ViewAfterSelfLock = materializeProjectedStateForUI(
      projectStateForViewer(afterP1.state, 'p1'),
    );
    const p1PlayerAfterSelf = p1ViewAfterSelfLock.players.find((p) => p.id === 'p1')!;
    const p1DraftedAfterSelf = p1ViewAfterSelfLock.prelude!.draftedCards.p1!;
    expect(p1DraftedAfterSelf).toHaveLength(0);

    const emptyAssignments: Record<string, YearBucket> = {};
    expect(
      getSplitColumnCards({
        mySubmitted: true,
        year: 1,
        draftedCards: p1DraftedAfterSelf,
        assignments: emptyAssignments,
        viewerPlayer: p1PlayerAfterSelf,
      }).map((c) => c.instanceId),
    ).toEqual([...y1]);
    expect(
      getSplitColumnCards({
        mySubmitted: true,
        year: 2,
        draftedCards: p1DraftedAfterSelf,
        assignments: emptyAssignments,
        viewerPlayer: p1PlayerAfterSelf,
      }).map((c) => c.instanceId),
    ).toEqual([...y2]);
    expect(
      getSplitColumnCards({
        mySubmitted: true,
        year: 3,
        draftedCards: p1DraftedAfterSelf,
        assignments: emptyAssignments,
        viewerPlayer: p1PlayerAfterSelf,
      }).map((c) => c.instanceId),
    ).toEqual([...y3]);

    // After P2 also locks (still waiting for P3), P1's locked columns stay intact
    const p2Ids = afterP1.state.prelude!.draftedCards.p2!.map((c) => c.instanceId);
    const afterP2 = dispatch(afterP1.state, {
      playerId: 'p2',
      type: 'SPLIT_LIBRARIES',
      year1: [p2Ids[0]!, p2Ids[1]!, p2Ids[2]!],
      year2: [p2Ids[3]!, p2Ids[4]!, p2Ids[5]!],
      year3: [p2Ids[6]!, p2Ids[7]!, p2Ids[8]!],
    });
    expect(afterP2.ok).toBe(true);
    if (!afterP2.ok) return;

    const p1ViewAfterP2Lock = materializeProjectedStateForUI(
      projectStateForViewer(afterP2.state, 'p1'),
    );
    const p1PlayerAfterP2 = p1ViewAfterP2Lock.players.find((p) => p.id === 'p1')!;
    expect(
      getSplitColumnCards({
        mySubmitted: true,
        year: 1,
        draftedCards: [],
        assignments: emptyAssignments,
        viewerPlayer: p1PlayerAfterP2,
      }).map((c) => c.instanceId),
    ).toEqual([...y1]);
    expect(
      getSplitColumnCards({
        mySubmitted: true,
        year: 2,
        draftedCards: [],
        assignments: emptyAssignments,
        viewerPlayer: p1PlayerAfterP2,
      }).map((c) => c.instanceId),
    ).toEqual([...y2]);
    expect(
      getSplitColumnCards({
        mySubmitted: true,
        year: 3,
        draftedCards: [],
        assignments: emptyAssignments,
        viewerPlayer: p1PlayerAfterP2,
      }).map((c) => c.instanceId),
    ).toEqual([...y3]);
  });

  it('filters out hidden placeholder cards for spectators and initializes unassigned buckets cleanly', () => {
    const authInitial = advanceToPreludeSplit(2);
    const p1Ids = authInitial.prelude!.draftedCards.p1!.map((c) => c.instanceId);
    const initialAssignments = createInitialSplitAssignments(p1Ids);
    expect(Object.keys(initialAssignments)).toHaveLength(9);
    expect(Object.values(initialAssignments).every((v) => v === 0)).toBe(true);

    const afterP1 = dispatch(authInitial, {
      playerId: 'p1',
      type: 'SPLIT_LIBRARIES',
      year1: [p1Ids[0]!, p1Ids[1]!, p1Ids[2]!],
      year2: [p1Ids[3]!, p1Ids[4]!, p1Ids[5]!],
      year3: [p1Ids[6]!, p1Ids[7]!, p1Ids[8]!],
    });
    expect(afterP1.ok).toBe(true);
    if (!afterP1.ok) return;

    const spectatorView = materializeProjectedStateForUI(
      projectStateForViewer(afterP1.state, null),
    );
    const p1ForSpectator = spectatorView.players.find((p) => p.id === 'p1')!;
    expect(
      getSplitColumnCards({
        mySubmitted: true,
        year: 1,
        draftedCards: [],
        assignments: {},
        viewerPlayer: p1ForSpectator,
      }),
    ).toEqual([]);
  });

  it('supports drag-drop assignment, return to pool, full-bucket guard, and direct card swap', () => {
    const base: Record<string, YearBucket> = {
      c1: 1,
      c2: 1,
      c3: 1,
      c4: 2,
      c5: 0,
    };

    // Move unassigned card into non-full Year 2
    const moved = computeSplitDropAssignments(base, 'c5', 2);
    expect(moved.c5).toBe(2);
    expect(moved.c4).toBe(2);

    // Move Year 1 card back to pool (0)
    const returned = computeSplitDropAssignments(base, 'c2', 0);
    expect(returned.c2).toBe(0);

    // Dropping into full Year 1 without a swap target is a no-op
    const blocked = computeSplitDropAssignments(base, 'c5', 1);
    expect(blocked).toBe(base);

    // Dropping onto a specific card in full Year 1 swaps their buckets
    const swappedFromPool = computeSplitDropAssignments(base, 'c5', 1, 'c2');
    expect(swappedFromPool.c5).toBe(1);
    expect(swappedFromPool.c2).toBe(0);

    // Swapping directly between Year 2 and full Year 1
    const swappedCrossYear = computeSplitDropAssignments(base, 'c4', 1, 'c1');
    expect(swappedCrossYear.c4).toBe(1);
    expect(swappedCrossYear.c1).toBe(2);
  });
});

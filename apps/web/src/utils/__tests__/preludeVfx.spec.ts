import type { CardInstance } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import type { YearBucket } from '../preludeSplit';
import {
  diffSplitAssignments,
  getBucketTheme,
  planDraftTransition,
  type DraftRoundSnapshot,
} from '../preludeVfx';

function makeCard(id: string, cardId: number): CardInstance {
  return {
    instanceId: id,
    cardId,
    ownerId: 'p1',
    isTapped: false,
    storedEnergies: [],
  };
}

describe('preludeVfx', () => {
  it('plans DECK deal-in on initial PRELUDE_DRAFT mount', () => {
    const pack = [makeCard('c1', 1), makeCard('c2', 2), makeCard('c3', 3)];
    const next: DraftRoundSnapshot = {
      viewerPlayerId: 'p1',
      draftRound: 1,
      pack,
      draftedIds: [],
      lockedCardId: null,
    };

    const plan = planDraftTransition(null, next);
    expect(plan.dealOrigin).toBe('DECK');
    expect(plan.isClockwisePass).toBe(false);
    expect(plan.newlyDraftedCards).toHaveLength(0);
    expect(plan.passedOutCards).toHaveLength(0);
    expect(plan.dealInCards.map((c) => c.instanceId)).toEqual(['c1', 'c2', 'c3']);
  });

  it('produces no flights when only lock state changes within the same draftRound', () => {
    const pack = [makeCard('c1', 1), makeCard('c2', 2)];
    const prev: DraftRoundSnapshot = {
      viewerPlayerId: 'p1',
      draftRound: 1,
      pack,
      draftedIds: [],
      lockedCardId: null,
    };
    const next: DraftRoundSnapshot = {
      viewerPlayerId: 'p1',
      draftRound: 1,
      pack,
      draftedIds: [],
      lockedCardId: 'c1',
    };

    const plan = planDraftTransition(prev, next);
    expect(plan.dealInCards).toHaveLength(0);
    expect(plan.newlyDraftedCards).toHaveLength(0);
    expect(plan.passedOutCards).toHaveLength(0);
    expect(plan.isClockwisePass).toBe(false);
  });

  it('plans pick-to-drafted, clockwise pass-out, and left-pass deal-in on draftRound advance', () => {
    const prevPack = [makeCard('c1', 1), makeCard('c2', 2), makeCard('c3', 3)];
    const nextPack = [makeCard('c4', 4), makeCard('c5', 5)];
    const prev: DraftRoundSnapshot = {
      viewerPlayerId: 'p1',
      draftRound: 1,
      pack: prevPack,
      draftedIds: [],
      lockedCardId: 'c2',
    };
    const next: DraftRoundSnapshot = {
      viewerPlayerId: 'p1',
      draftRound: 2,
      pack: nextPack,
      draftedIds: ['c2'],
      lockedCardId: null,
    };

    const plan = planDraftTransition(prev, next);
    expect(plan.isClockwisePass).toBe(true);
    expect(plan.dealOrigin).toBe('LEFT_PASS');
    expect(plan.newlyDraftedCards.map((c) => c.instanceId)).toEqual(['c2']);
    expect(plan.passedOutCards.map((c) => c.instanceId)).toEqual(['c1', 'c3']);
    expect(plan.dealInCards.map((c) => c.instanceId)).toEqual(['c4', 'c5']);
  });

  it('switches cleanly to DECK deal-in when hotseat viewer changes', () => {
    const prev: DraftRoundSnapshot = {
      viewerPlayerId: 'p1',
      draftRound: 1,
      pack: [makeCard('c1', 1), makeCard('c2', 2)],
      draftedIds: [],
      lockedCardId: 'c1',
    };
    const next: DraftRoundSnapshot = {
      viewerPlayerId: 'p2',
      draftRound: 1,
      pack: [makeCard('c3', 3), makeCard('c4', 4)],
      draftedIds: [],
      lockedCardId: null,
    };

    const plan = planDraftTransition(prev, next);
    expect(plan.dealOrigin).toBe('DECK');
    expect(plan.isClockwisePass).toBe(false);
    expect(plan.newlyDraftedCards).toHaveLength(0);
    expect(plan.passedOutCards).toHaveLength(0);
    expect(plan.dealInCards.map((c) => c.instanceId)).toEqual(['c3', 'c4']);
  });

  it('diffs split assignments accurately for single move and bulk auto-fill/reset', () => {
    const cards = [makeCard('c1', 1), makeCard('c2', 2), makeCard('c3', 3)];
    const prev: Record<string, YearBucket> = { c1: 0, c2: 1, c3: 0 };
    const next: Record<string, YearBucket> = { c1: 2, c2: 1, c3: 3 };

    const moves = diffSplitAssignments(cards, prev, next);
    expect(moves.map((m) => [m.card.instanceId, m.fromBucket, m.toBucket])).toEqual([
      ['c1', 0, 2],
      ['c3', 0, 3],
    ]);
    expect(getBucketTheme(0)).toBe('slate');
    expect(getBucketTheme(1)).toBe('amber');
    expect(getBucketTheme(2)).toBe('sky');
    expect(getBucketTheme(3)).toBe('violet');
  });
});

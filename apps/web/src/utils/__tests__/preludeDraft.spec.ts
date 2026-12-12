import type { CardInstance } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import {
  computeDraftPoolStats,
  resolveDraftDrop,
  resolveDraftPackClick,
  type DraftSelectionState,
} from '../preludeDraft';

function makeCard(instanceId: string, cardId: number): CardInstance {
  return {
    instanceId,
    cardId,
    ownerId: 'p1',
    isTapped: false,
    storedEnergies: [],
  };
}

describe('preludeDraft drag-to-pool helpers', () => {
  it('stages a card in the drafted pool when dragged from pack to pool', () => {
    const initial: DraftSelectionState = { selectedCardId: null, stagedInPool: false };
    const res = resolveDraftDrop(initial, 'c1', 'pack', 'pool');

    expect(res.changed).toBe(true);
    expect(res.nextState).toEqual({ selectedCardId: 'c1', stagedInPool: true });
    expect(res.movedToPoolCardId).toBe('c1');
    expect(res.returnedToPackCardId).toBeNull();
  });

  it('replaces an already-staged card and returns the previous one to the pack', () => {
    const staged: DraftSelectionState = { selectedCardId: 'c1', stagedInPool: true };
    const res = resolveDraftDrop(staged, 'c2', 'pack', 'pool');

    expect(res.changed).toBe(true);
    expect(res.nextState).toEqual({ selectedCardId: 'c2', stagedInPool: true });
    expect(res.movedToPoolCardId).toBe('c2');
    expect(res.returnedToPackCardId).toBe('c1');
  });

  it('promotes a click-selected card into the pool without reporting a replaced return', () => {
    const clicked: DraftSelectionState = { selectedCardId: 'c1', stagedInPool: false };
    const res = resolveDraftDrop(clicked, 'c1', 'pack', 'pool');

    expect(res.changed).toBe(true);
    expect(res.nextState).toEqual({ selectedCardId: 'c1', stagedInPool: true });
    expect(res.movedToPoolCardId).toBe('c1');
    expect(res.returnedToPackCardId).toBeNull();
  });

  it('returns the staged card back to pack and clears selection when dragged from pool to pack', () => {
    const staged: DraftSelectionState = { selectedCardId: 'c1', stagedInPool: true };
    const res = resolveDraftDrop(staged, 'c1', 'pool', 'pack');

    expect(res.changed).toBe(true);
    expect(res.nextState).toEqual({ selectedCardId: null, stagedInPool: false });
    expect(res.movedToPoolCardId).toBeNull();
    expect(res.returnedToPackCardId).toBe('c1');
  });

  it('treats drops on same zone or outside drop zones as no-op', () => {
    const staged: DraftSelectionState = { selectedCardId: 'c1', stagedInPool: true };
    expect(resolveDraftDrop(staged, 'c2', 'pack', 'pack').changed).toBe(false);
    expect(resolveDraftDrop(staged, 'c2', 'pack', null).changed).toBe(false);
    expect(resolveDraftDrop(staged, 'c1', 'pool', 'pool').changed).toBe(false);
    expect(resolveDraftDrop(staged, 'c1', 'pool', null).changed).toBe(false);
  });

  it('returns a staged card to the pack when clicking another card in the pack', () => {
    const staged: DraftSelectionState = { selectedCardId: 'c1', stagedInPool: true };
    const res = resolveDraftPackClick(staged, 'c3');

    expect(res.nextState).toEqual({ selectedCardId: 'c3', stagedInPool: false });
    expect(res.returnedToPackCardId).toBe('c1');
  });

  it('computes pool composition stats with staged card preview delta', () => {
    // #09 圣杯: ITEM, prestige 10; #33 奥术水蛭: FAMILIAR, prestige 8
    const drafted = [makeCard('c1', 9)];
    const staged = makeCard('c2', 33);

    const baseOnly = computeDraftPoolStats(drafted, null);
    expect(baseOnly).toEqual({
      items: 1,
      familiars: 0,
      totalPrestige: 10,
      stagedDelta: null,
    });

    const withStaged = computeDraftPoolStats(drafted, staged);
    expect(withStaged).toEqual({
      items: 1,
      familiars: 0,
      totalPrestige: 10,
      stagedDelta: {
        items: 0,
        familiars: 1,
        prestige: 8,
      },
    });
  });
});

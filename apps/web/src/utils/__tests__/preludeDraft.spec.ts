import type { CardInstance } from '@seasons/engine';
import { describe, expect, it } from 'vitest';
import {
  computeDraftPoolStats,
  computeMultiSelectQuickFill,
  resolveDraftDrop,
  resolveDraftPackClick,
  resolveMultiSelectClick,
  resolveMultiSelectDrop,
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

describe('preludeDraft generic multi-select drag-to-pool helpers', () => {
  it('adds dragged card from pack to pool while below maxCount', () => {
    const res = resolveMultiSelectDrop(['c1', 'c2'], 'c3', 'pack', 'pool', 9);
    expect(res).toEqual({
      nextSelectedIds: ['c1', 'c2', 'c3'],
      movedToPoolCardId: 'c3',
      returnedToPackCardId: null,
      changed: true,
    });
  });

  it('blocks drop into full pool without a swap target', () => {
    const full = ['c1', 'c2', 'c3'];
    const res = resolveMultiSelectDrop(full, 'c4', 'pack', 'pool', 3, null);
    expect(res.changed).toBe(false);
    expect(res.nextSelectedIds).toEqual(full);
    expect(res.movedToPoolCardId).toBeNull();
    expect(res.returnedToPackCardId).toBeNull();
  });

  it('swaps in-place when dragging from pack onto a card in a full pool', () => {
    const full = ['c1', 'c2', 'c3'];
    const res = resolveMultiSelectDrop(full, 'c4', 'pack', 'pool', 3, 'c2');
    expect(res).toEqual({
      nextSelectedIds: ['c1', 'c4', 'c3'],
      movedToPoolCardId: 'c4',
      returnedToPackCardId: 'c2',
      changed: true,
    });
  });

  it('returns a selected card back to pack when dragged from pool to pack', () => {
    const res = resolveMultiSelectDrop(['c1', 'c2', 'c3'], 'c2', 'pool', 'pack', 9);
    expect(res).toEqual({
      nextSelectedIds: ['c1', 'c3'],
      movedToPoolCardId: null,
      returnedToPackCardId: 'c2',
      changed: true,
    });
  });

  it('treats same-zone or null drops as no-op in multi-select mode', () => {
    const curr = ['c1', 'c2'];
    expect(resolveMultiSelectDrop(curr, 'c3', 'pack', 'pack', 9).changed).toBe(false);
    expect(resolveMultiSelectDrop(curr, 'c3', 'pack', null, 9).changed).toBe(false);
    expect(resolveMultiSelectDrop(curr, 'c1', 'pool', 'pool', 9).changed).toBe(false);
    expect(resolveMultiSelectDrop(curr, 'c1', 'pool', null, 9).changed).toBe(false);
  });

  it('supports click-to-add from pack (up to maxCount) and click-to-return from pool', () => {
    const add1 = resolveMultiSelectClick(['c1'], 'c2', 'pack', 2);
    expect(add1).toEqual({
      nextSelectedIds: ['c1', 'c2'],
      movedToPoolCardId: 'c2',
      returnedToPackCardId: null,
      changed: true,
    });

    const addWhenFull = resolveMultiSelectClick(['c1', 'c2'], 'c3', 'pack', 2);
    expect(addWhenFull.changed).toBe(false);
    expect(addWhenFull.nextSelectedIds).toEqual(['c1', 'c2']);

    const remove = resolveMultiSelectClick(['c1', 'c2'], 'c1', 'pool', 2);
    expect(remove).toEqual({
      nextSelectedIds: ['c2'],
      movedToPoolCardId: null,
      returnedToPackCardId: 'c1',
      changed: true,
    });
  });

  it('quick-fills remaining slots while preserving already selected valid cards', () => {
    const packIds = ['c1', 'c2', 'c3', 'c4', 'c5'];
    const fromEmpty = computeMultiSelectQuickFill([], packIds, 3);
    expect(fromEmpty).toEqual({
      nextSelectedIds: ['c1', 'c2', 'c3'],
      addedCardIds: ['c1', 'c2', 'c3'],
    });

    const partial = computeMultiSelectQuickFill(['c4', 'stale', 'c2'], packIds, 4);
    expect(partial).toEqual({
      nextSelectedIds: ['c4', 'c2', 'c1', 'c3'],
      addedCardIds: ['c1', 'c3'],
    });

    const alreadyFull = computeMultiSelectQuickFill(['c1', 'c2', 'c3'], packIds, 3);
    expect(alreadyFull).toEqual({
      nextSelectedIds: ['c1', 'c2', 'c3'],
      addedCardIds: [],
    });
  });
});

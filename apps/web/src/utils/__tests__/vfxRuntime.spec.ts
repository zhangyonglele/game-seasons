import { describe, expect, it, vi } from 'vitest';
import {
  createAnchorTracker,
  getVfxLayoutGeneration,
  hideNodeOnce,
  invalidateVfxLayoutCache,
  showNodeTransform,
} from '../vfxRuntime';

describe('vfxRuntime', () => {
  it('increments layout generation when invalidated', () => {
    const before = getVfxLayoutGeneration();
    invalidateVfxLayoutCache();
    expect(getVfxLayoutGeneration()).toBe(before + 1);
  });

  it('deduplicates repeated hideNodeOnce writes and resets on showNodeTransform', () => {
    let opacitySets = 0;
    let transformSets = 0;
    const styleObj = {
      _opacity: '',
      _transform: '',
      get opacity() {
        return this._opacity;
      },
      set opacity(v: string) {
        opacitySets += 1;
        this._opacity = v;
      },
      get transform() {
        return this._transform;
      },
      set transform(v: string) {
        transformSets += 1;
        this._transform = v;
      },
    };
    const fakeNode = { style: styleObj } as unknown as HTMLElement;
    const hiddenMap = new WeakMap<HTMLElement, boolean>();

    hideNodeOnce(fakeNode, hiddenMap);
    hideNodeOnce(fakeNode, hiddenMap);
    hideNodeOnce(fakeNode, hiddenMap);
    expect(opacitySets).toBe(1);
    expect(styleObj._opacity).toBe('0');

    showNodeTransform(fakeNode, 'translate3d(10px, 20px, 0)', 0.85, hiddenMap);
    expect(transformSets).toBe(1);
    expect(opacitySets).toBe(2);
    expect(styleObj._opacity).toBe('0.850');

    // Opacity <= 0.001 transitions back to hidden and deduplicates further hides
    showNodeTransform(fakeNode, 'translate3d(10px, 20px, 0)', 0, hiddenMap);
    hideNodeOnce(fakeNode, hiddenMap);
    expect(opacitySets).toBe(3);
  });

  it('caches DOM anchor rects across reads until layout generation invalidates', () => {
    const getBoundingClientRect = vi.fn(() => ({
      left: 100,
      top: 200,
      width: 40,
      height: 20,
    }));
    const fakeEl = {
      isConnected: true,
      getBoundingClientRect,
    } as unknown as HTMLElement;
    const querySelector = vi.fn(() => fakeEl);

    vi.stubGlobal('document', { querySelector });
    try {
      const tracker = createAnchorTracker();
      const c1 = tracker.getCenter('[data-crystal-anchor="p1"]');
      const c2 = tracker.getCenter('[data-crystal-anchor="p1"]');
      const c3 = tracker.getCenter('[data-crystal-anchor="p1"]');

      expect(c1).toEqual({ x: 120, y: 210 });
      expect(c2).toEqual({ x: 120, y: 210 });
      expect(c3).toEqual({ x: 120, y: 210 });
      expect(querySelector).toHaveBeenCalledTimes(1);
      expect(getBoundingClientRect).toHaveBeenCalledTimes(1);

      // Scroll / resize invalidation re-reads rect directly from connected element without re-querying DOM
      invalidateVfxLayoutCache();
      tracker.getCenter('[data-crystal-anchor="p1"]');
      expect(querySelector).toHaveBeenCalledTimes(1);
      expect(getBoundingClientRect).toHaveBeenCalledTimes(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

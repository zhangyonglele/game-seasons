/**
 * 特效运行时性能优化基建（零视觉变化）：
 * 1. 单一共享 requestAnimationFrame 调度器（合并并发特效帧循环，统一读取时间戳）；
 * 2. 基于 layoutGeneration 的锚点矩形缓存器（仅在首次测量或 scroll/resize 脏标记后读取 DOM，
 *    将 60fps 稳态期间的 querySelector / getBoundingClientRect 降至 0 次，彻底消除强制同步重排）；
 * 3. 节点隐藏态去重写入工具（避免已隐藏的粒子/光环每帧重复写入 style.opacity = '0'）。
 */

export interface VfxPoint2D {
  x: number;
  y: number;
}

export interface VfxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type VfxFrameCallback = (now: number) => void;

const frameSubscribers = new Set<VfxFrameCallback>();
let sharedRafId = 0;

let layoutGeneration = 1;
let layoutListenersAttached = false;

function bumpLayoutGeneration(): void {
  layoutGeneration += 1;
}

function ensureLayoutListeners(): void {
  if (layoutListenersAttached || typeof window === 'undefined') return;
  layoutListenersAttached = true;
  window.addEventListener('resize', bumpLayoutGeneration, { passive: true });
  window.addEventListener('scroll', bumpLayoutGeneration, { capture: true, passive: true });
}

/** 供外部或测试在已知布局变化时手动失效锚点缓存 */
export function invalidateVfxLayoutCache(): void {
  bumpLayoutGeneration();
}

export function getVfxLayoutGeneration(): number {
  return layoutGeneration;
}

function runSharedFrame(now: number): void {
  sharedRafId = 0;
  if (frameSubscribers.size === 0) return;

  // 快照遍历，确保回调内安全退订或新增订阅
  const snapshot = Array.from(frameSubscribers);
  for (let i = 0; i < snapshot.length; i++) {
    const cb = snapshot[i]!;
    if (frameSubscribers.has(cb)) {
      cb(now);
    }
  }

  if (frameSubscribers.size > 0 && sharedRafId === 0) {
    sharedRafId = window.requestAnimationFrame(runSharedFrame);
  }
}

/**
 * 订阅全局共享 RAF 帧循环；返回退订函数。
 * 多个特效并发运行时共用同一条 RAF，避免每帧分散调度与读写交错。
 */
export function subscribeVfxFrame(callback: VfxFrameCallback): () => void {
  ensureLayoutListeners();
  frameSubscribers.add(callback);
  if (sharedRafId === 0 && typeof window !== 'undefined') {
    sharedRafId = window.requestAnimationFrame(runSharedFrame);
  }
  return () => {
    frameSubscribers.delete(callback);
    if (frameSubscribers.size === 0 && sharedRafId !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(sharedRafId);
      sharedRafId = 0;
    }
  };
}

interface CachedSelectorEntry {
  el: HTMLElement | null;
  rect: VfxRect | null;
  gen: number;
  lastMissTs: number;
}

interface CachedElementEntry {
  el: HTMLElement;
  rect: VfxRect | null;
  gen: number;
}

export interface VfxAnchorTracker {
  /** 获取选择器对应元素的屏幕矩形（稳态 0 次 DOM 查询与重排） */
  getRect: (selector: string) => VfxRect | null;
  /** 获取选择器对应元素的中心点坐标 */
  getCenter: (selector: string) => VfxPoint2D | null;
  /** 获取已持有 DOM 引用元素的屏幕矩形（如 ref.current） */
  getElementRect: (el: HTMLElement | null | undefined, cacheKey: string) => VfxRect | null;
  /** 清空本 tracker 内部缓存 */
  clear: () => void;
}

function readDomRect(el: HTMLElement): VfxRect | null {
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/**
 * 创建单次特效生命周期内的锚点坐标缓存器。
 * - 命中且未发生 scroll/resize 时直接 O(1) 返回缓存值；
 * - 未找到目标（例如刚入场尚未提交的卡牌节点）时按 48ms 节流重试，避免每帧空扫 DOM。
 */
export function createAnchorTracker(): VfxAnchorTracker {
  ensureLayoutListeners();
  const selectorCache = new Map<string, CachedSelectorEntry>();
  const elementCache = new Map<string, CachedElementEntry>();

  const getRect = (selector: string): VfxRect | null => {
    if (typeof document === 'undefined') return null;

    const existing = selectorCache.get(selector);
    if (existing) {
      if (existing.rect && existing.gen === layoutGeneration && existing.el?.isConnected) {
        return existing.rect;
      }
      // 尚未挂载的目标节点在短时间内做节流，避免每帧全树 querySelector
      if (!existing.rect && existing.gen === layoutGeneration) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - existing.lastMissTs < 48) {
          return null;
        }
      }
      // 若仅发生 scroll/resize 且原节点仍挂载，直接复用节点跳过 querySelector
      if (existing.el?.isConnected) {
        const rect = readDomRect(existing.el);
        existing.rect = rect;
        existing.gen = layoutGeneration;
        if (!rect) {
          existing.lastMissTs = typeof performance !== 'undefined' ? performance.now() : Date.now();
        }
        return rect;
      }
    }

    const el = document.querySelector<HTMLElement>(selector);
    const rect = el ? readDomRect(el) : null;
    selectorCache.set(selector, {
      el,
      rect,
      gen: layoutGeneration,
      lastMissTs: rect ? 0 : typeof performance !== 'undefined' ? performance.now() : Date.now(),
    });
    return rect;
  };

  const getCenter = (selector: string): VfxPoint2D | null => {
    const r = getRect(selector);
    if (!r) return null;
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };

  const getElementRect = (
    el: HTMLElement | null | undefined,
    cacheKey: string,
  ): VfxRect | null => {
    if (!el || !el.isConnected) return null;
    const existing = elementCache.get(cacheKey);
    if (existing && existing.el === el && existing.gen === layoutGeneration) {
      return existing.rect;
    }
    const rect = readDomRect(el);
    elementCache.set(cacheKey, { el, rect, gen: layoutGeneration });
    return rect;
  };

  return {
    getRect,
    getCenter,
    getElementRect,
    clear: () => {
      selectorCache.clear();
      elementCache.clear();
    },
  };
}

/**
 * 隐藏态去重写入：仅当节点此前非隐藏态时才写入 opacity = '0'，避免每帧无效 DOM 赋值。
 */
export function hideNodeOnce(
  node: HTMLElement | null | undefined,
  hiddenState: WeakMap<HTMLElement, boolean>,
): void {
  if (!node) return;
  if (hiddenState.get(node) === true) return;
  node.style.opacity = '0';
  hiddenState.set(node, true);
}

/**
 * 写入节点变换与透明度，并自动维护隐藏态去重标记。
 */
export function showNodeTransform(
  node: HTMLElement | null | undefined,
  transform: string,
  opacity: number,
  hiddenState: WeakMap<HTMLElement, boolean>,
): void {
  if (!node) return;
  if (opacity <= 0.001) {
    hideNodeOnce(node, hiddenState);
    return;
  }
  node.style.transform = transform;
  node.style.opacity = opacity.toFixed(3);
  hiddenState.set(node, false);
}

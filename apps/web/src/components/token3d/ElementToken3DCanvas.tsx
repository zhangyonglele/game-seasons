import type { ElementType } from '@seasons/game-data';
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { ElementIcon } from '../ElementIcon';
import {
  elementToken3DManager,
  type TokenSide,
  type TokenStageHandle,
} from './tokenRenderer';
import {
  playTokenFlickSound,
  playTokenFlipSound,
  playTokenTapSound,
} from './tokenSound';

export interface ElementToken3DCanvasHandle {
  flickSpin: () => void;
  coinFlip: () => void;
  resetView: (showBack?: boolean) => void;
}

interface ElementToken3DCanvasProps {
  element: ElementType;
  cssSize: number;
  autoSpin: boolean;
  soundEnabled: boolean;
  onSideChange?: (side: TokenSide) => void;
  onTurnComplete?: () => void;
  onTap?: () => void;
}

const DRAG_THRESHOLD_PX = 5;

export const ElementToken3DCanvas = forwardRef<
  ElementToken3DCanvasHandle,
  ElementToken3DCanvasProps
>(function ElementToken3DCanvas(
  {
    element,
    cssSize,
    autoSpin,
    soundEnabled,
    onSideChange,
    onTurnComplete,
    onTap,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<TokenStageHandle | null>(null);
  const [webglReady, setWebglReady] = useState(true);

  const elementRef = useRef(element);
  elementRef.current = element;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onSideChangeRef = useRef(onSideChange);
  onSideChangeRef.current = onSideChange;
  const onTurnCompleteRef = useRef(onTurnComplete);
  onTurnCompleteRef.current = onTurnComplete;
  const onTapRef = useRef(onTap);
  onTapRef.current = onTap;

  const rectCacheRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
    null,
  );

  const pointerRef = useRef({
    active: false,
    pointerId: -1,
    lastX: 0,
    lastY: 0,
    moved: 0,
    hasDragged: false,
    peakStep: 0,
  });

  useEffect(() => {
    const invalidateRect = () => {
      rectCacheRef.current = null;
    };
    window.addEventListener('resize', invalidateRect, { passive: true });
    return () => window.removeEventListener('resize', invalidateRect);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      flickSpin: () => {
        stageRef.current?.triggerFlickSpin();
        playTokenFlickSound(soundEnabledRef.current, elementRef.current);
      },
      coinFlip: () => {
        stageRef.current?.triggerCoinFlip();
        playTokenFlipSound(soundEnabledRef.current, elementRef.current);
      },
      resetView: (showBack = false) => {
        stageRef.current?.resetView(showBack);
      },
    }),
    [],
  );

  // 挂载时借用共享 WebGL 舞台，卸载时立即归还并停帧
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const handle = elementToken3DManager.attach(host, elementRef.current, cssSize, {
      onSideChange: (side) => onSideChangeRef.current?.(side),
      onTurnComplete: () => onTurnCompleteRef.current?.(),
    });

    if (!handle) {
      setWebglReady(false);
      return;
    }

    setWebglReady(true);
    stageRef.current = handle;
    handle.setAutoSpin(autoSpin);

    return () => {
      handle.dispose();
      stageRef.current = null;
    };
    // 仅挂载/卸载时执行；element / size / autoSpin 通过下方轻量同步 effect 更新
  }, []);

  useEffect(() => {
    stageRef.current?.setElement(element);
  }, [element]);

  useEffect(() => {
    rectCacheRef.current = null;
    stageRef.current?.setSize(cssSize);
  }, [cssSize]);

  useEffect(() => {
    stageRef.current?.setAutoSpin(autoSpin);
  }, [autoSpin]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const p = pointerRef.current;
    p.active = true;
    p.pointerId = e.pointerId;
    p.lastX = e.clientX;
    p.lastY = e.clientY;
    p.moved = 0;
    p.hasDragged = false;
    p.peakStep = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage) return;

    const p = pointerRef.current;
    if (p.active) {
      const dx = e.clientX - p.lastX;
      const dy = e.clientY - p.lastY;
      p.lastX = e.clientX;
      p.lastY = e.clientY;
      const step = Math.hypot(dx, dy);
      p.moved += step;
      if (step > p.peakStep) p.peakStep = step;

      if (!p.hasDragged && p.moved > DRAG_THRESHOLD_PX) {
        p.hasDragged = true;
        stage.setDragging(true);
      }
      if (p.hasDragged) {
        stage.rotateByPointerDelta(dx, dy);
      }
      return;
    }

    // 未拖拽时轻微视差倾斜（仅读取缓存矩形，0 DOM 布局查询、0 React state）
    const rect = rectCacheRef.current;
    if (rect && rect.width > 0 && rect.height > 0) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      stage.setHoverOffset(nx, ny);
    }
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    rectCacheRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const p = pointerRef.current;
    if (!p.active) return;

    const wasDragged = p.hasDragged;
    const wasFastFlick = p.peakStep > 16;
    p.active = false;
    p.hasDragged = false;

    if (e.currentTarget.hasPointerCapture(p.pointerId)) {
      e.currentTarget.releasePointerCapture(p.pointerId);
    }

    if (wasDragged) {
      stageRef.current?.setDragging(false);
      if (!cancelled && wasFastFlick) {
        playTokenFlickSound(soundEnabledRef.current, elementRef.current);
      }
    } else if (!cancelled) {
      stageRef.current?.triggerTapImpulse();
      playTokenTapSound(soundEnabledRef.current, elementRef.current);
      onTapRef.current?.();
    }
  };

  const handlePointerLeave = () => {
    if (!pointerRef.current.active) {
      stageRef.current?.setHoverOffset(0, 0);
    }
  };

  if (!webglReady) {
    return (
      <div
        style={{ width: cssSize, height: cssSize }}
        className="flex flex-col items-center justify-center gap-3 rounded-2xl bg-slate-900/70 border border-white/10"
      >
        <div className="scale-[2.6]">
          <ElementIcon element={element} size="lg" />
        </div>
        <span className="text-[11px] text-slate-400">当前设备不支持 WebGL 3D 预览</span>
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      style={{ width: cssSize, height: cssSize, touchAction: 'none' }}
      onPointerEnter={handlePointerEnter}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onPointerLeave={handlePointerLeave}
      className="relative select-none cursor-grab active:cursor-grabbing"
      title="按住拖动 360° 盘转 · 轻点弹跳"
    />
  );
});

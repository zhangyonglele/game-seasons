import type { SeasonDie } from '@seasons/game-data';
import { useEffect, useRef, useState } from 'react';
import { type DieIdleSpinMode, type DieRenderHandle, dice3DManager } from './dieRenderer';

interface Dice3DCanvasProps {
  die?: SeasonDie;
  /** 若传入 destinyFaceIndex（0..5）且未传 die，则渲染扩展 2 3D 命运之骰模型 */
  destinyFaceIndex?: number;
  cssSize: number;
  draggable?: boolean;
  springBack?: boolean;
  withHeroTilt?: boolean;
  idleSpinMode?: DieIdleSpinMode;
  rollKey?: string | number;
  rollOnMount?: boolean;
  staggerIndex?: number;
  focusFaceIndex?: number;
  focusNonce?: number;
  onClick?: () => void;
  onDragStateChange?: (dragging: boolean) => void;
  onFrontFaceChange?: (faceIndex: number) => void;
  className?: string;
}

const DRAG_THRESHOLD_PX = 5;

export function Dice3DCanvas({
  die,
  destinyFaceIndex,
  cssSize,
  draggable = true,
  springBack = true,
  withHeroTilt = true,
  idleSpinMode = 'none',
  rollKey,
  rollOnMount = false,
  staggerIndex = 0,
  focusFaceIndex,
  focusNonce,
  onClick,
  onDragStateChange,
  onFrontFaceChange,
  className = '',
}: Dice3DCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const handleRef = useRef<DieRenderHandle | null>(null);
  const [webglReady, setWebglReady] = useState(true);

  const onFrontFaceChangeRef = useRef(onFrontFaceChange);
  onFrontFaceChangeRef.current = onFrontFaceChange;

  const isDestiny = !die && destinyFaceIndex !== undefined;
  const effectiveDieId = isDestiny ? 'destiny_die' : (die?.id ?? 'unknown');
  const effectiveFaceIndex = isDestiny
    ? Math.max(0, Math.min(5, destinyFaceIndex ?? 0))
    : (die?.currentFaceIndex ?? 0);

  const prevDieIdRef = useRef(effectiveDieId);
  const prevFaceIndexRef = useRef(effectiveFaceIndex);
  const prevRollKeyRef = useRef(rollKey);
  const rectCacheRef = useRef<{ left: number; top: number; width: number; height: number } | null>(
    null,
  );

  useEffect(() => {
    const invalidate = () => {
      rectCacheRef.current = null;
    };
    window.addEventListener('resize', invalidate, { passive: true });
    return () => window.removeEventListener('resize', invalidate);
  }, []);

  // 拖拽状态追踪（区分轻点选骰与拖动旋转）
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    movedDistance: number;
    hasDragged: boolean;
  }>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    movedDistance: 0,
    hasDragged: false,
  });

  // 初始化注册到共享 3D WebGL 渲染器
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(cssSize * dpr);

    const handle = dice3DManager.register({
      canvas,
      die,
      destinyFaceIndex: isDestiny ? effectiveFaceIndex : undefined,
      pixelWidth: px,
      pixelHeight: px,
      springBack,
      withHeroTilt,
      onFrontFaceChange: (faceIdx) => onFrontFaceChangeRef.current?.(faceIdx),
    });

    if (!handle) {
      setWebglReady(false);
      return;
    }

    setWebglReady(true);
    handleRef.current = handle;
    handle.setIdleSpinMode(idleSpinMode);

    if (rollOnMount) {
      handle.triggerRoll(effectiveFaceIndex, withHeroTilt, staggerIndex * 90);
    }

    return () => {
      handle.dispose();
      handleRef.current = null;
    };
    // 仅在挂载或核心渲染模式变化时重新注册
  }, [springBack, withHeroTilt]);

  // 同步待掷悬浮 / 摇骰蓄力动画模式
  useEffect(() => {
    handleRef.current?.setIdleSpinMode(idleSpinMode);
  }, [idleSpinMode]);

  // 同步尺寸变化
  useEffect(() => {
    rectCacheRef.current = null;
    const handle = handleRef.current;
    if (!handle) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const px = Math.round(cssSize * dpr);
    handle.setSize(px, px);
  }, [cssSize]);

  // 同步骰子贴图、重掷翻滚、或新轮开骰翻滚
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) return;

    const dieChanged = prevDieIdRef.current !== effectiveDieId;
    const faceChanged = prevFaceIndexRef.current !== effectiveFaceIndex;
    const rollKeyChanged = rollKey !== undefined && prevRollKeyRef.current !== rollKey;

    prevDieIdRef.current = effectiveDieId;
    prevFaceIndexRef.current = effectiveFaceIndex;
    prevRollKeyRef.current = rollKey;

    if (isDestiny) {
      handle.updateDestinyFace(effectiveFaceIndex, withHeroTilt, false);
    } else if (die) {
      handle.updateDie(die, withHeroTilt, false);
    }

    if (rollKeyChanged || (!dieChanged && faceChanged)) {
      handle.triggerRoll(
        effectiveFaceIndex,
        withHeroTilt,
        rollKeyChanged ? staggerIndex * 90 : 0,
      );
    }
  }, [die, destinyFaceIndex, isDestiny, effectiveDieId, effectiveFaceIndex, rollKey, staggerIndex, withHeroTilt]);

  // 检视弹窗：点击指定面按钮时平滑旋转到该面
  useEffect(() => {
    if (focusFaceIndex === undefined || focusNonce === undefined || focusNonce === 0) return;
    handleRef.current?.snapToFace(focusFaceIndex, false);
  }, [focusFaceIndex, focusNonce]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const ps = pointerStateRef.current;
    ps.active = true;
    ps.pointerId = e.pointerId;
    ps.startX = e.clientX;
    ps.startY = e.clientY;
    ps.lastX = e.clientX;
    ps.lastY = e.clientY;
    ps.movedDistance = 0;
    ps.hasDragged = false;

    if (draggable) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const handle = handleRef.current;
    if (!handle) return;

    const ps = pointerStateRef.current;
    if (ps.active && draggable) {
      const dx = e.clientX - ps.lastX;
      const dy = e.clientY - ps.lastY;
      ps.lastX = e.clientX;
      ps.lastY = e.clientY;
      ps.movedDistance += Math.hypot(dx, dy);

      if (!ps.hasDragged && ps.movedDistance > DRAG_THRESHOLD_PX) {
        ps.hasDragged = true;
        handle.setDragging(true);
        onDragStateChange?.(true);
      }

      if (ps.hasDragged) {
        handle.rotateByPointerDelta(dx, dy);
      }
      return;
    }

    // 未拖拽时提供轻微 3D 视差跟随（读取缓存矩形，避免 pointermove 频繁 DOM 布局查询）
    const rect = rectCacheRef.current;
    if (rect && rect.width > 0 && rect.height > 0) {
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      handle.setHoverOffset(nx, ny);
    }
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    rectCacheRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
  };

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>, cancelled: boolean) => {
    const ps = pointerStateRef.current;
    if (!ps.active) return;

    const wasDragged = ps.hasDragged;
    ps.active = false;
    ps.hasDragged = false;

    if (draggable && e.currentTarget.hasPointerCapture(ps.pointerId)) {
      e.currentTarget.releasePointerCapture(ps.pointerId);
    }

    if (wasDragged) {
      handleRef.current?.setDragging(false);
      onDragStateChange?.(false);
    } else if (!cancelled) {
      onClick?.();
    }
  };

  const handlePointerLeave = () => {
    if (!pointerStateRef.current.active) {
      handleRef.current?.setHoverOffset(0, 0);
    }
  };

  if (!webglReady) {
    return null;
  }

  return (
    <canvas
      ref={canvasRef}
      style={{ width: cssSize, height: cssSize, touchAction: draggable ? 'none' : 'auto' }}
      onPointerEnter={handlePointerEnter}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onPointerLeave={handlePointerLeave}
      className={`block select-none ${draggable ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'} ${className}`}
    />
  );
}

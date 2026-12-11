import { Eye, PanelRightClose, PanelRightOpen, X } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

import { useGameStore } from '../store/gameStore';

export type PeekableModalAccent = 'amber' | 'sky' | 'emerald';

export interface PeekableModalHelpers {
  /** 标准“观察战局”收起按钮，可直接放在弹窗顶栏右侧 */
  peekButton: ReactNode;
  /** 绑定在弹窗顶栏容器上，支持按住顶栏向右滑动收起到侧边 */
  dragHeaderProps: {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
    className: string;
    title: string;
  };
  /** 立即收起弹窗以观察战局 */
  minimize: () => void;
}

export interface PeekableModalProps {
  /** 是否处于侧边收起（观察战局）状态 */
  minimized: boolean;
  /** 切换收起 / 展开状态回调 */
  onMinimizedChange: (minimized: boolean) => void;
  /** 侧边收纳条标题 */
  dockTitle: string;
  /** 侧边收纳条顶部状态徽标（默认“观察战局中”） */
  dockBadge?: string;
  /** 侧边收纳条副标题 / 进度摘要 */
  dockSubtitle?: string;
  /** 视觉强调色主题 */
  accent?: PeekableModalAccent;
  /** 当多个可收起窗口同时存在时的竖向堆叠序号（0 为最底层） */
  dockStackIndex?: number;
  /** 可选关闭回调；提供后在侧边收纳条右侧显示快捷关闭按钮 */
  onClose?: () => void;
  /** 是否启用快捷键 V 切换收起 / 展开 */
  enableShortcut?: boolean;
  /** 全屏遮罩容器样式类（含 z-index、背景色、内边距等） */
  backdropClassName?: string;
  /** 弹窗主体卡片样式类 */
  panelClassName: string;
  /** 点击遮罩空白区域是否自动收起观察战局（默认 true） */
  minimizeOnBackdropClick?: boolean;
  /** 弹窗下方轻提示文字 */
  peekHintText?: string;
  /** 渲染弹窗内部内容，接收收起按钮与拖拽顶栏辅助属性 */
  children: (helpers: PeekableModalHelpers) => ReactNode;
}

const ACCENT_STYLES: Record<
  PeekableModalAccent,
  {
    peekBtn: string;
    dock: string;
    iconBox: string;
    dot: string;
    badge: string;
    dragPill: string;
  }
> = {
  amber: {
    peekBtn:
      'bg-amber-500/15 border-amber-400/45 text-amber-200 hover:bg-amber-500/25 hover:border-amber-300/80',
    dock: 'border-amber-400/80 bg-slate-900/95',
    iconBox: 'bg-amber-500/20 border-amber-400/50 text-amber-300',
    dot: 'bg-amber-400',
    badge: 'text-amber-300',
    dragPill: 'bg-amber-500/20 border-amber-400/60 text-amber-100',
  },
  sky: {
    peekBtn:
      'bg-sky-500/15 border-sky-400/45 text-sky-200 hover:bg-sky-500/25 hover:border-sky-300/80',
    dock: 'border-sky-400/80 bg-slate-900/95',
    iconBox: 'bg-sky-500/20 border-sky-400/50 text-sky-300',
    dot: 'bg-sky-400',
    badge: 'text-sky-300',
    dragPill: 'bg-sky-500/20 border-sky-400/60 text-sky-100',
  },
  emerald: {
    peekBtn:
      'bg-emerald-500/15 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/25 hover:border-emerald-300/80',
    dock: 'border-emerald-400/80 bg-slate-900/95',
    iconBox: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300',
    dot: 'bg-emerald-400',
    badge: 'text-emerald-300',
    dragPill: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-100',
  },
};

const PANEL_SWIPE_HIDE_THRESHOLD = 92;
const DOCK_SWIPE_OPEN_THRESHOLD = 46;

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('button, a, input, select, textarea, [role="button"]'));
}

export function PeekableModal({
  minimized,
  onMinimizedChange,
  dockTitle,
  dockBadge,
  dockSubtitle,
  accent = 'amber',
  dockStackIndex = 0,
  onClose,
  enableShortcut = true,
  backdropClassName = 'z-40 bg-slate-950/75 backdrop-blur-sm',
  panelClassName,
  minimizeOnBackdropClick = true,
  peekHintText = '点击空白处、向右拖动顶栏或按 V 键可暂隐观察战局',
  children,
}: PeekableModalProps) {
  const styles = ACCENT_STYLES[accent];

  // 防止从弹窗内部拖选文字到空白遮罩松手时误触发收起
  const backdropPointerDownRef = useRef(false);

  // 顶栏向右拖拽滑动收起状态
  const [panelDragX, setPanelDragX] = useState(0);
  const [isDraggingPanel, setIsDraggingPanel] = useState(false);

  // 侧边收纳条向左拖拽展开状态
  const [dockDragX, setDockDragX] = useState(0);
  const [isDraggingDock, setIsDraggingDock] = useState(false);
  const dockSwipedRef = useRef(false);

  const minimize = useCallback(() => {
    onMinimizedChange(true);
  }, [onMinimizedChange]);

  const restore = useCallback(() => {
    onMinimizedChange(false);
  }, [onMinimizedChange]);

  // 快捷键 V 切换收起 / 展开
  useEffect(() => {
    if (!enableShortcut) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.key !== 'v' && e.key !== 'V') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }
      e.preventDefault();
      onMinimizedChange(!minimized);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableShortcut, minimized, onMinimizedChange]);

  // 收起/展开状态变化时清空残余拖拽偏移与悬停卡面详情，防止滑出时浮窗残留
  useEffect(() => {
    setPanelDragX(0);
    setIsDraggingPanel(false);
    setDockDragX(0);
    setIsDraggingDock(false);
    useGameStore.getState().setHoveredCard(null);
  }, [minimized]);

  const handleHeaderPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      if (minimized || e.button !== 0 || isInteractiveTarget(e.target)) return;

      const startX = e.clientX;
      const startY = e.clientY;
      let dragging = false;
      let latestDx = 0;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!dragging) {
          if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
          // 仅当明显水平向右拖拽时进入滑动收起态，避免影响垂直滚动
          if (dx > 8 && Math.abs(dx) > Math.abs(dy) * 1.15) {
            dragging = true;
            setIsDraggingPanel(true);
          } else {
            cleanup();
            return;
          }
        }
        latestDx = Math.max(0, Math.min(360, dx));
        setPanelDragX(latestDx);
      };

      const onUp = () => {
        cleanup();
        if (dragging) {
          if (latestDx >= PANEL_SWIPE_HIDE_THRESHOLD) {
            onMinimizedChange(true);
          }
          setPanelDragX(0);
          setIsDraggingPanel(false);
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [minimized, onMinimizedChange],
  );

  const handleDockPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      if (!minimized || e.button !== 0) return;

      const startX = e.clientX;
      let dragging = false;
      let latestDx = 0;
      dockSwipedRef.current = false;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        if (!dragging) {
          if (dx < -8) {
            dragging = true;
            setIsDraggingDock(true);
          } else {
            return;
          }
        }
        latestDx = Math.min(0, Math.max(-140, dx));
        setDockDragX(latestDx);
      };

      const onUp = () => {
        cleanup();
        if (dragging) {
          dockSwipedRef.current = true;
          if (Math.abs(latestDx) >= DOCK_SWIPE_OPEN_THRESHOLD) {
            onMinimizedChange(false);
          }
          setDockDragX(0);
          setIsDraggingDock(false);
        }
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [minimized, onMinimizedChange],
  );

  const handleDockClick = useCallback(() => {
    if (dockSwipedRef.current) {
      dockSwipedRef.current = false;
      return;
    }
    restore();
  }, [restore]);

  const peekButton = (
    <button
      type="button"
      onClick={minimize}
      title="暂时隐藏至右侧边栏以观察战局（快捷键 V，点击遮罩空白处或向右拖顶栏也可收起）"
      className={`group inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs font-bold transition-all cursor-pointer shrink-0 ${styles.peekBtn}`}
    >
      <Eye className="w-3.5 h-3.5 shrink-0" />
      <span>观察战局</span>
      <PanelRightClose className="w-3.5 h-3.5 shrink-0 opacity-80 transition-transform duration-200 group-hover:translate-x-0.5" />
    </button>
  );

  const dragHeaderProps = {
    onPointerDown: handleHeaderPointerDown,
    className: 'cursor-grab active:cursor-grabbing select-none',
    title: '按住顶栏向右滑动可暂隐至侧边观察战局',
  };

  // 向右拖动时实时淡出遮罩并提示松手收起
  const dragBackdropOpacity =
    !minimized && isDraggingPanel ? Math.max(0.18, 1 - panelDragX / 300) : undefined;

  return (
    <>
      {/* 1. 全屏悬浮模态层（收起时保持挂载以完整保留局部已选状态，但平滑滑出至右侧且完全不拦截交互） */}
      <div
        aria-hidden={minimized}
        style={dragBackdropOpacity !== undefined ? { opacity: dragBackdropOpacity } : undefined}
        onPointerDown={(e) => {
          backdropPointerDownRef.current = e.target === e.currentTarget;
        }}
        onClick={(e) => {
          if (
            minimizeOnBackdropClick &&
            !minimized &&
            backdropPointerDownRef.current &&
            e.target === e.currentTarget
          ) {
            minimize();
          }
          backdropPointerDownRef.current = false;
        }}
        className={`fixed inset-0 flex flex-col items-center justify-center p-4 ${backdropClassName} ${
          isDraggingPanel
            ? 'transition-none'
            : 'transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
        } ${
          minimized
            ? 'opacity-0 invisible pointer-events-none'
            : 'opacity-100 visible pointer-events-auto'
        }`}
      >
        {/* 向右滑动时的实时吸附反馈徽标（置于面板外层，避免被 overflow-y-auto 裁剪） */}
        {isDraggingPanel && panelDragX > 22 && (
          <div
            className={`pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-[60] px-3.5 py-1.5 rounded-full border text-xs font-bold whitespace-nowrap shadow-xl backdrop-blur-md ${styles.dragPill}`}
          >
            {panelDragX >= PANEL_SWIPE_HIDE_THRESHOLD
              ? '松手收起至侧边，观察战局 →'
              : '继续向右滑动以收起观察战局 →'}
          </div>
        )}

        <div
          style={
            !minimized && isDraggingPanel
              ? {
                  transform: `translateX(${panelDragX}px) scale(${Math.max(0.92, 1 - panelDragX / 1800)})`,
                }
              : undefined
          }
          className={`relative ${panelClassName} ${
            isDraggingPanel
              ? 'transition-none'
              : 'transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
          } ${
            minimized
              ? 'translate-x-[58vw] scale-90 opacity-0'
              : 'translate-x-0 scale-100 opacity-100'
          }`}
        >
          {children({ peekButton, dragHeaderProps, minimize })}
        </div>

        {/* 底部轻提示（不遮挡也不阻挡点击遮罩收起） */}
        {peekHintText && !minimized && (
          <div className="pointer-events-none select-none mt-2.5 px-3 py-1 rounded-full bg-slate-950/65 border border-slate-700/60 text-[11px] text-slate-300/90 shadow-md">
            {peekHintText}
          </div>
        )}
      </div>

      {/* 2. 右侧边缘收纳浮标（收起时从右侧平滑滑入，点击或向左拖出即可恢复原弹窗） */}
      <div
        role="region"
        aria-label={`已收起的窗口：${dockTitle}`}
        style={{
          bottom: `${276 + dockStackIndex * 76}px`,
          transform: minimized && isDraggingDock ? `translateX(${dockDragX}px)` : undefined,
        }}
        className={`fixed right-0 z-[44] flex items-stretch rounded-l-2xl border-y-2 border-l-2 backdrop-blur-xl shadow-[-10px_8px_32px_rgba(0,0,0,0.72)] select-none ${styles.dock} ${
          isDraggingDock
            ? 'transition-none'
            : 'transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
        } ${
          minimized
            ? 'translate-x-0 opacity-100 visible pointer-events-auto modal-dock-pulse'
            : 'translate-x-[115%] opacity-0 invisible pointer-events-none'
        }`}
      >
        <button
          type="button"
          onPointerDown={handleDockPointerDown}
          onClick={handleDockClick}
          title="点击或向左拖动，重新展开操作窗口（快捷键 V）"
          className="group flex items-center gap-2.5 pl-3 pr-3.5 py-2.5 text-left cursor-pointer focus:outline-none"
        >
          <div
            className={`flex items-center justify-center w-8 h-9 rounded-xl border shrink-0 ${styles.iconBox}`}
          >
            <PanelRightOpen className="w-4 h-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
          </div>

          <div className="min-w-0 max-w-[196px]">
            <div className="flex items-center gap-1.5">
              <span className={`w-1.5 h-1.5 rounded-full animate-pulse shrink-0 ${styles.dot}`} />
              <span
                className={`text-[10px] font-bold tracking-wider truncate ${styles.badge}`}
              >
                {dockBadge ?? '观察战局中'}
              </span>
            </div>
            <div className="text-xs font-extrabold text-white truncate mt-0.5">{dockTitle}</div>
            <div className="text-[10px] text-slate-300 truncate">
              {dockSubtitle ?? '点击展开继续操作'}
            </div>
          </div>
        </button>

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            title="直接关闭此窗口"
            aria-label="关闭窗口"
            className="px-2.5 border-l border-white/10 text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </>
  );
}

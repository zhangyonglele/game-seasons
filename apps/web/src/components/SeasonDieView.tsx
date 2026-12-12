import type { Season, SeasonDie } from '@seasons/game-data';
import { Maximize2 } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { CrystalBadge, ElementIcon, PipsView } from './ElementIcon';
import { DieInspectModal } from './DieInspectModal';
import { Dice3DCanvas } from './dice3d/Dice3DCanvas';
import { type DieIdleSpinMode, dice3DManager } from './dice3d/dieRenderer';
import { formatDieFaceCompact } from './dice3d/faceSummary';

export interface SeasonDieViewProps {
  die: SeasonDie;
  selectable?: boolean;
  takenByName?: string;
  isTimeDie?: boolean;
  size?: 'sm' | 'md' | 'lg';
  idleSpinMode?: DieIdleSpinMode;
  disableInspect?: boolean;
  rollKey?: string | number;
  rollOnMount?: boolean;
  staggerIndex?: number;
  hideHoverHint?: boolean;
  onClick?: () => void;
  onInspectOpenChange?: (open: boolean) => void;
}

const SIZE_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 68,
  md: 112,
  lg: 152,
};

const SEASON_AURA: Record<Season, string> = {
  winter: 'from-sky-400/35 to-blue-600/10',
  spring: 'from-emerald-400/35 to-green-600/10',
  summer: 'from-amber-300/35 to-yellow-600/10',
  autumn: 'from-rose-400/35 to-red-600/10',
};

const FALLBACK_STYLE: Record<Season, string> = {
  winter: 'from-sky-500/35 to-blue-900/70 border-sky-400/70',
  spring: 'from-emerald-500/35 to-green-900/70 border-emerald-400/70',
  summer: 'from-amber-400/35 to-yellow-900/70 border-amber-400/70',
  autumn: 'from-rose-500/35 to-red-900/70 border-rose-400/70',
};

export const SeasonDieView = memo(function SeasonDieView({
  die,
  selectable = false,
  takenByName,
  isTimeDie = false,
  size = 'md',
  idleSpinMode = 'none',
  disableInspect = false,
  rollKey,
  rollOnMount = false,
  staggerIndex = 0,
  hideHoverHint = false,
  onClick,
  onInspectOpenChange,
}: SeasonDieViewProps) {
  const [inspectOpen, setInspectOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [frontFaceIndex, setFrontFaceIndex] = useState<number>(die.currentFaceIndex);
  const wasInspectOpenRef = useRef(false);
  const onInspectOpenChangeRef = useRef(onInspectOpenChange);
  onInspectOpenChangeRef.current = onInspectOpenChange;

  useEffect(() => {
    if (inspectOpen !== wasInspectOpenRef.current) {
      wasInspectOpenRef.current = inspectOpen;
      onInspectOpenChangeRef.current?.(inspectOpen);
    }
  }, [inspectOpen]);

  useEffect(() => {
    return () => {
      if (wasInspectOpenRef.current) {
        wasInspectOpenRef.current = false;
        onInspectOpenChangeRef.current?.(false);
      }
    };
  }, []);

  useEffect(() => {
    setFrontFaceIndex(die.currentFaceIndex);
  }, [die.id, die.currentFaceIndex]);

  const cssSize = SIZE_PX[size];
  const isSmall = size === 'sm';
  const isSpinningIdle = idleSpinMode !== 'none';
  const canDirectDrag = !isSmall && !isSpinningIdle;
  const webglSupported = dice3DManager.isSupported();
  const activeFace = die.faces[die.currentFaceIndex]!;
  const previewFace = die.faces[frontFaceIndex] ?? activeFace;

  const handleCanvasClick = () => {
    if (selectable && onClick) {
      onClick();
      return;
    }
    if (onClick && disableInspect) {
      onClick();
      return;
    }
    if (!disableInspect) {
      setInspectOpen(true);
    }
  };

  if (!webglSupported) {
    // 极少数无 WebGL 环境（如纯 DOM 测试）的安全降级视图
    const sizeCls =
      size === 'sm' ? 'w-16 h-16 p-1.5' : size === 'lg' ? 'w-28 h-28 p-2.5' : 'w-24 h-24 p-2';
    return (
      <button
        type="button"
        disabled={!selectable}
        onClick={selectable ? onClick : undefined}
        className={`relative flex flex-col items-center justify-between rounded-2xl border-2 bg-gradient-to-br shadow-lg transition-all select-none ${
          FALLBACK_STYLE[die.season]
        } ${sizeCls} ${selectable ? 'cursor-pointer card-actionable-glow' : 'cursor-default'} ${
          takenByName ? 'opacity-45 grayscale-[30%]' : ''
        }`}
      >
        <div className="flex flex-wrap items-center justify-center gap-1 my-auto">
          {activeFace.energies.map((el, idx) => (
            <ElementIcon key={idx} element={el} size={size === 'sm' ? 'xs' : 'sm'} />
          ))}
          {activeFace.crystals > 0 && (
            <CrystalBadge value={activeFace.crystals} size={size === 'sm' ? 'xs' : 'sm'} />
          )}
          {activeFace.summonGauge > 0 && <span className="text-yellow-200 font-bold text-xs">★</span>}
          {activeFace.drawCard && <span className="text-violet-100 font-bold text-xs">🃏</span>}
        </div>
        <div className="w-full flex items-center justify-center bg-white/15 rounded-full py-0.5">
          <PipsView pips={activeFace.pips} />
        </div>
      </button>
    );
  }

  return (
    <>
      <div
        className={`group relative inline-flex flex-col items-center justify-center select-none transition-transform duration-200 ${
          selectable && !isDragging ? 'hover:scale-105' : ''
        } ${takenByName ? 'opacity-50 grayscale-[35%]' : ''}`}
        style={{ width: cssSize, height: cssSize }}
        title={
          isSmall
            ? '点击打开 3D 全景检视全部 6 面'
            : selectable
              ? '按住拖动可 360° 预览全部 6 面，轻点选择此骰'
              : '按住拖动可 360° 预览全部 6 面，点击打开放大检视'
        }
      >
        {/* 可选骰子金色魔法底座光环 */}
        {selectable && (
          <div
            className="pointer-events-none absolute inset-2 rounded-[28%] dice-actionable-aura"
            aria-hidden="true"
          />
        )}

        {/* 季节柔和环境光晕与桌面接地阴影 */}
        <div
          className={`pointer-events-none absolute inset-3 rounded-full bg-radial blur-xl opacity-75 transition-opacity ${
            SEASON_AURA[die.season]
          } ${isDragging ? 'opacity-100 scale-110' : ''}`}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute bottom-1.5 w-[68%] h-3 rounded-full bg-black/60 blur-md"
          aria-hidden="true"
        />

        {/* 3D WebGL 渲染画布 */}
        <Dice3DCanvas
          die={die}
          cssSize={cssSize}
          draggable={canDirectDrag}
          springBack
          withHeroTilt
          idleSpinMode={idleSpinMode}
          rollKey={rollKey}
          rollOnMount={rollOnMount}
          staggerIndex={staggerIndex}
          onClick={handleCanvasClick}
          onDragStateChange={setIsDragging}
          onFrontFaceChange={setFrontFaceIndex}
          className="relative z-10"
        />

        {/* 右上角时间骰角标 */}
        {isTimeDie && (
          <span className="pointer-events-none absolute -top-1 -right-1 z-20 px-1.5 py-0.5 rounded-md bg-rose-500/90 text-white font-bold text-[9px] shadow">
            时间
          </span>
        )}

        {/* 大/中号骰子右上角 3D 放大检视快捷钮（悬停显现，不干扰直接拖拽或点击选骰） */}
        {!isSmall && !isDragging && !disableInspect && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setInspectOpen(true);
            }}
            className="absolute top-1 right-1 z-20 p-1.5 rounded-xl bg-slate-950/75 hover:bg-slate-800 text-slate-200 hover:text-amber-200 border border-white/15 opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer shadow-lg"
            title="打开大号 3D 全景检视窗"
            aria-label={`放大 3D 检视骰子 ${die.id}`}
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        )}

        {/* 已被玩家选走蒙层徽章 */}
        {takenByName && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <span className="text-[11px] font-bold text-slate-100 px-2.5 py-0.5 rounded-full bg-slate-950/85 border border-slate-500/80 shadow-lg">
              {takenByName}
            </span>
          </div>
        )}

        {/* 拖拽旋转时的实时当前朝上面浮标（替代生硬的系统纯文本 tooltip） */}
        {isDragging && !isSmall && (
          <div className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap px-2.5 py-1 rounded-full bg-slate-950/92 border border-amber-300/50 text-[11px] text-slate-100 shadow-xl backdrop-blur-sm flex items-center gap-1.5">
            <span className="font-bold text-amber-300">
              面 {frontFaceIndex + 1}/6
              {frontFaceIndex === die.currentFaceIndex ? ' (当前)' : ''}
            </span>
            <span className="text-slate-300">{formatDieFaceCompact(previewFace)}</span>
            <span className="text-slate-400">({ '•'.repeat(previewFace.pips) })</span>
          </div>
        )}

        {/* 大号骰子底部精简晶化/拖拽提示徽标（非拖拽态，悬停淡入；若外层已有底栏提示可传 hideHoverHint 避免遮挡） */}
        {size === 'lg' && !hideHoverHint && !isDragging && !takenByName && !isSpinningIdle && (
          <div className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 z-20 whitespace-nowrap px-2 py-0.5 rounded-full bg-slate-950/80 border border-white/10 text-[10px] text-slate-300 opacity-0 group-hover:opacity-100 transition">
            {selectable ? '拖动旋转预览 · 轻点选骰' : '拖动旋转 360° 预览'}
          </div>
        )}
      </div>

      {inspectOpen && (
        <DieInspectModal
          die={die}
          isTimeDie={isTimeDie}
          takenByName={takenByName}
          onClose={() => setInspectOpen(false)}
        />
      )}
    </>
  );
});

import { DIE_OF_DESTINY_FACES } from '@seasons/game-data';
import { Maximize2 } from 'lucide-react';
import { memo, useEffect, useState } from 'react';
import { formatDestinyFace } from '../data/cardTexts';
import { DestinyDieInspectModal } from './DestinyDieInspectModal';
import { Dice3DCanvas } from './dice3d/Dice3DCanvas';
import { type DieIdleSpinMode, dice3DManager } from './dice3d/dieRenderer';

export interface DestinyDieViewProps {
  faceIndex: number;
  size?: 'sm' | 'md' | 'lg';
  idleSpinMode?: DieIdleSpinMode;
  disableInspect?: boolean;
  rollKey?: string | number;
  rollOnMount?: boolean;
  rolledByName?: string;
  forceOfDestinyBonus?: boolean;
  badgeText?: string;
  onClick?: () => void;
}

const SIZE_PX: Record<'sm' | 'md' | 'lg', number> = {
  sm: 68,
  md: 112,
  lg: 152,
};

export const DestinyDieView = memo(function DestinyDieView({
  faceIndex,
  size = 'md',
  idleSpinMode = 'none',
  disableInspect = false,
  rollKey,
  rollOnMount = false,
  rolledByName,
  forceOfDestinyBonus = false,
  badgeText,
  onClick,
}: DestinyDieViewProps) {
  const clampedFace = Math.max(0, Math.min(5, faceIndex));
  const [inspectOpen, setInspectOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [frontFaceIndex, setFrontFaceIndex] = useState<number>(clampedFace);

  useEffect(() => {
    setFrontFaceIndex(clampedFace);
  }, [clampedFace]);

  const cssSize = SIZE_PX[size];
  const isSmall = size === 'sm';
  const isSpinningIdle = idleSpinMode !== 'none';
  const canDirectDrag = !isSmall && !isSpinningIdle;
  const webglSupported = dice3DManager.isSupported();
  const activeFace = DIE_OF_DESTINY_FACES[clampedFace]!;
  const previewFace = DIE_OF_DESTINY_FACES[frontFaceIndex] ?? activeFace;
  const previewFmt = formatDestinyFace(previewFace);

  const handleCanvasClick = () => {
    if (onClick && disableInspect) {
      onClick();
      return;
    }
    if (onClick) {
      onClick();
      return;
    }
    if (!disableInspect) {
      setInspectOpen(true);
    }
  };

  if (!webglSupported) {
    const sizeCls =
      size === 'sm' ? 'w-16 h-16 p-1.5' : size === 'lg' ? 'w-28 h-28 p-2.5' : 'w-24 h-24 p-2';
    const fmt = formatDestinyFace(activeFace);
    return (
      <button
        type="button"
        onClick={handleCanvasClick}
        className={`relative flex flex-col items-center justify-between rounded-2xl border-2 border-amber-400/80 bg-gradient-to-br from-violet-800/90 via-indigo-950 to-slate-950 shadow-lg shadow-amber-500/20 select-none cursor-pointer ${sizeCls}`}
        title={fmt.descriptionZh}
      >
        <span className="text-[10px] font-extrabold text-amber-200 my-auto text-center leading-tight">
          {fmt.labelZh}
        </span>
        <span className="text-[9px] font-black text-amber-300">
          {'✦'.repeat(activeFace.destinyPoints)}
        </span>
      </button>
    );
  }

  return (
    <>
      <div
        className="group relative inline-flex flex-col items-center justify-center select-none transition-transform duration-200"
        style={{ width: cssSize, height: cssSize }}
        title={
          isSmall
            ? `命运之骰（${formatDestinyFace(activeFace).labelZh}）· 点击 3D 检视全部 6 面`
            : '命运之骰 · 按住拖动可 360° 预览全部 6 面，点击放大检视'
        }
      >
        {/* 星曜鎏金环境光晕与接地阴影 */}
        <div
          className={`pointer-events-none absolute inset-2.5 rounded-full bg-radial from-amber-300/40 via-violet-500/25 to-transparent blur-xl opacity-85 transition-opacity ${
            isDragging ? 'opacity-100 scale-110' : ''
          }`}
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute bottom-1.5 w-[68%] h-3 rounded-full bg-black/65 blur-md"
          aria-hidden="true"
        />

        {/* 3D WebGL 命运之骰画布 */}
        <Dice3DCanvas
          destinyFaceIndex={clampedFace}
          cssSize={cssSize}
          draggable={canDirectDrag}
          springBack
          withHeroTilt
          idleSpinMode={idleSpinMode}
          rollKey={rollKey}
          rollOnMount={rollOnMount}
          onClick={handleCanvasClick}
          onDragStateChange={setIsDragging}
          onFrontFaceChange={setFrontFaceIndex}
          className="relative z-10"
        />

        {/* 角标（例如「命运骰」） */}
        {badgeText && (
          <span className="pointer-events-none absolute -top-1 -right-1 z-20 px-1.5 py-0.5 rounded-md bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 font-black text-[9px] shadow">
            {badgeText}
          </span>
        )}

        {/* 中/大号右上角放大检视按钮 */}
        {!isSmall && !isDragging && !disableInspect && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setInspectOpen(true);
            }}
            className="absolute top-1 right-1 z-20 p-1.5 rounded-xl bg-slate-950/75 hover:bg-slate-800 text-amber-200 border border-amber-400/30 opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer shadow-lg"
            title="打开大号 3D 命运之骰全景检视"
            aria-label="放大 3D 检视命运之骰"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
        )}

        {/* 拖拽旋转实时朝上面浮标 */}
        {isDragging && !isSmall && (
          <div className="pointer-events-none absolute -bottom-8 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap px-2.5 py-1 rounded-full bg-slate-950/92 border border-amber-400/60 text-[11px] text-amber-100 shadow-xl backdrop-blur-sm flex items-center gap-1.5">
            <span className="font-bold text-amber-300">
              命运面 {frontFaceIndex + 1}/6
            </span>
            <span className="text-slate-200">{previewFmt.labelZh}</span>
          </div>
        )}
      </div>

      {inspectOpen && (
        <DestinyDieInspectModal
          faceIndex={clampedFace}
          rolledByName={rolledByName}
          forceOfDestinyBonus={forceOfDestinyBonus}
          onClose={() => setInspectOpen(false)}
        />
      )}
    </>
  );
});

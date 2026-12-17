import { DIE_OF_DESTINY_FACES } from '@seasons/game-data';
import { RotateCcw, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatDestinyFace } from '../data/cardTexts';
import { Dice3DCanvas } from './dice3d/Dice3DCanvas';

interface DestinyDieInspectModalProps {
  faceIndex: number;
  rolledByName?: string;
  forceOfDestinyBonus?: boolean;
  onClose: () => void;
}

export function DestinyDieInspectModal({
  faceIndex,
  rolledByName,
  forceOfDestinyBonus = false,
  onClose,
}: DestinyDieInspectModalProps) {
  const clampedFace = Math.max(0, Math.min(5, faceIndex));
  const [viewingFaceIndex, setViewingFaceIndex] = useState<number>(clampedFace);
  const [focusFaceIndex, setFocusFaceIndex] = useState<number>(clampedFace);
  const [focusNonce, setFocusNonce] = useState<number>(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const viewingFace = DIE_OF_DESTINY_FACES[viewingFaceIndex] ?? DIE_OF_DESTINY_FACES[0]!;
  const viewingFmt = formatDestinyFace(viewingFace);
  const isRolledFace = viewingFaceIndex === clampedFace;

  const jumpToFace = (idx: number) => {
    setFocusFaceIndex(idx);
    setViewingFaceIndex(idx);
    setFocusNonce((n) => n + 1);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="3D 检视命运之骰"
    >
      <div
        className="w-full max-w-2xl rounded-3xl border border-amber-400/50 bg-gradient-to-b from-violet-950/80 via-indigo-950/90 to-slate-950 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-amber-400/20 bg-slate-950/55">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-base font-extrabold text-amber-200">
              <Sparkles className="w-4 h-4 text-amber-300" />
              命运之骰 · 3D 全景检视
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-violet-500/25 text-violet-200 border border-violet-400/40">
              扩展 2 · 命运之路
            </span>
            {rolledByName && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                由 {rolledByName} 投掷
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
            aria-label="关闭命运之骰 3D 检视窗"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 主体：左 3D 舞台 + 右 6 面详析 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 items-center">
          <div className="relative flex flex-col items-center justify-center rounded-2xl bg-slate-950/65 border border-amber-400/20 py-4 px-3">
            <div
              className="pointer-events-none absolute inset-6 rounded-full bg-radial from-amber-400/20 via-violet-500/15 to-transparent blur-2xl"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute bottom-10 w-40 h-9 rounded-full bg-black/70 blur-xl"
              aria-hidden="true"
            />
            <Dice3DCanvas
              destinyFaceIndex={clampedFace}
              cssSize={248}
              draggable
              springBack={false}
              withHeroTilt
              focusFaceIndex={focusFaceIndex}
              focusNonce={focusNonce}
              onFrontFaceChange={setViewingFaceIndex}
              className="relative z-10"
            />
            <div className="mt-1 flex items-center gap-2 relative z-10">
              <span className="text-[11px] text-slate-400">按住鼠标 360° 自由拖动旋转</span>
              <button
                type="button"
                onClick={() => jumpToFace(clampedFace)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-amber-200 border border-amber-300/30 transition cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                回正当前面
              </button>
            </div>
          </div>

          <div className="space-y-3.5">
            <div className="rounded-2xl bg-slate-950/70 border border-amber-400/30 p-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-amber-300">
                  命运骰面 {viewingFaceIndex + 1} / 6
                  {isRolledFace ? '（当前朝上）' : ''}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/50 text-[11px] font-extrabold text-amber-200">
                  ✦ +{viewingFace.destinyPoints} 命运点
                </span>
              </div>
              <div className="text-sm font-extrabold text-white">{viewingFmt.labelZh}</div>
              <p className="text-xs text-slate-300 leading-relaxed">{viewingFmt.descriptionZh}</p>
              {forceOfDestinyBonus && (
                <div className="text-[11px] text-amber-200 bg-amber-500/15 border border-amber-400/35 rounded-lg px-2.5 py-1.5">
                  ✦ 结界【命运之力】生效：每次投掷命运之骰额外立即获得 +3 水晶！
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-400">点击快速旋转至指定骰面：</div>
              <div className="grid grid-cols-2 gap-1.5">
                {DIE_OF_DESTINY_FACES.map((face) => {
                  const fmt = formatDestinyFace(face);
                  const active = viewingFaceIndex === face.faceIndex;
                  return (
                    <button
                      key={face.faceIndex}
                      type="button"
                      onClick={() => jumpToFace(face.faceIndex)}
                      className={`px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                        active
                          ? 'bg-amber-500/20 border-amber-400 text-amber-100'
                          : 'bg-slate-900/75 border-slate-700/80 text-slate-300 hover:border-amber-400/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                        <span>面 {face.faceIndex + 1}</span>
                        {face.faceIndex === clampedFace && (
                          <span className="text-amber-300 font-bold">当前</span>
                        )}
                      </div>
                      <div className="text-[11px] font-bold text-white truncate mt-0.5">
                        {fmt.labelZh}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="text-[11px] text-slate-400 bg-slate-950/50 rounded-xl px-3 py-2 border border-slate-800 leading-relaxed">
              终局算分：全场拥有最多命运点的法师额外获得 <strong className="text-amber-200">+20 声望</strong>；多人并列第一每人 <strong className="text-amber-200">+10 声望</strong>（0 点不计分）。
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

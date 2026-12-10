import type { Season, SeasonDie } from '@seasons/game-data';
import { RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { SEASON_LABELS } from '../data/cardTexts';
import { CrystalBadge, ElementIcon, PipsView } from './ElementIcon';
import { Dice3DCanvas } from './dice3d/Dice3DCanvas';
import { formatDieFaceDetails } from './dice3d/faceSummary';

interface DieInspectModalProps {
  die: SeasonDie;
  isTimeDie?: boolean;
  takenByName?: string;
  onClose: () => void;
}

const SEASON_ACCENT: Record<Season, string> = {
  winter: 'from-sky-500/20 via-blue-950/60 to-slate-950 border-sky-400/50',
  spring: 'from-emerald-500/20 via-emerald-950/60 to-slate-950 border-emerald-400/50',
  summer: 'from-amber-400/20 via-amber-950/60 to-slate-950 border-amber-400/50',
  autumn: 'from-rose-500/20 via-rose-950/60 to-slate-950 border-rose-400/50',
};

export function DieInspectModal({
  die,
  isTimeDie = false,
  takenByName,
  onClose,
}: DieInspectModalProps) {
  const [viewingFaceIndex, setViewingFaceIndex] = useState<number>(die.currentFaceIndex);
  const [focusFaceIndex, setFocusFaceIndex] = useState<number>(die.currentFaceIndex);
  const [focusNonce, setFocusNonce] = useState<number>(0);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const seasonMeta = SEASON_LABELS[die.season];
  const viewingFace = die.faces[viewingFaceIndex] ?? die.faces[die.currentFaceIndex]!;
  const isRolledFace = viewingFaceIndex === die.currentFaceIndex;
  const detailLines = formatDieFaceDetails(viewingFace);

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
      aria-label={`3D 检视骰子 ${die.id}`}
    >
      <div
        className={`w-full max-w-2xl rounded-3xl border bg-gradient-to-b shadow-2xl overflow-hidden ${SEASON_ACCENT[die.season]}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-slate-950/45">
          <div className="flex items-center gap-2.5">
            <span className="text-base font-extrabold text-white">
              {seasonMeta.zh}季骰子 · 3D 全景检视
            </span>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-white/10 text-slate-200 border border-white/10">
              {die.id}
            </span>
            {isTimeDie && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/80 text-white">
                本轮时间骰
              </span>
            )}
            {takenByName && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-700/80 text-slate-200">
                已由 {takenByName} 选取
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
            aria-label="关闭 3D 检视窗"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 主体：左侧 3D 交互舞台 + 右侧当前朝上面详析 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 items-center">
          <div className="relative flex flex-col items-center justify-center rounded-2xl bg-slate-950/60 border border-white/10 py-4 px-3">
            {/* 桌面柔和聚光投影 */}
            <div
              className="pointer-events-none absolute bottom-10 w-40 h-9 rounded-full bg-black/65 blur-xl"
              aria-hidden="true"
            />
            <Dice3DCanvas
              die={die}
              cssSize={248}
              draggable
              springBack={false}
              withHeroTilt
              focusFaceIndex={focusFaceIndex}
              focusNonce={focusNonce}
              onFrontFaceChange={setViewingFaceIndex}
            />
            <div className="mt-1 flex items-center gap-2">
              <span className="text-[11px] text-slate-400">按住鼠标 360° 自由拖动旋转</span>
              <button
                type="button"
                onClick={() => jumpToFace(die.currentFaceIndex)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/20 text-amber-200 border border-amber-300/30 transition cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                回到当前面
              </button>
            </div>
          </div>

          {/* 右侧：正在查看的那一面详细规则 */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">
                  第 {viewingFaceIndex + 1} 面 / 共 6 面
                </span>
                {isRolledFace && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400/25 text-amber-200 border border-amber-300/50">
                    本轮掷出面
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1 bg-white/10 px-2 py-1 rounded-full">
                <span className="text-[10px] text-slate-300">时间</span>
                <PipsView pips={viewingFace.pips} />
              </div>
            </div>

            {/* 图标速览条 */}
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-900/75 border border-white/10 min-h-[54px]">
              {viewingFace.energies.map((el, i) => (
                <ElementIcon key={i} element={el} size="md" showLabel />
              ))}
              {viewingFace.crystals > 0 && <CrystalBadge value={viewingFace.crystals} size="md" />}
              {viewingFace.summonGauge > 0 && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-yellow-400/20 border border-yellow-300/50 text-yellow-200 font-bold text-xs">
                  ★ 召唤 +1
                </span>
              )}
              {viewingFace.drawCard && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-400/20 border border-violet-300/50 text-violet-100 font-bold text-xs">
                  🃏 抽 1 张牌
                </span>
              )}
              {viewingFace.canTransmute && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/50 text-amber-200 font-bold text-xs">
                  ◯ 晶化权限
                </span>
              )}
            </div>

            {/* 文字说明 */}
            <ul className="space-y-1.5 text-xs text-slate-200 bg-slate-950/55 rounded-xl p-3 border border-white/10">
              {detailLines.map((line, i) => (
                <li key={i} className="leading-relaxed">
                  • {line}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* 底部 6 面快捷切换栏 */}
        <div className="px-5 pb-5">
          <div className="text-[11px] text-slate-400 mb-2">点击下方任意一面可将 3D 骰子平滑转向对应面：</div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
            {die.faces.map((f, idx) => {
              const activeViewing = idx === viewingFaceIndex;
              const isCurrent = idx === die.currentFaceIndex;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => jumpToFace(idx)}
                  className={`relative flex flex-col items-center justify-between gap-1.5 p-2 rounded-xl border text-left transition cursor-pointer ${
                    activeViewing
                      ? 'bg-white/15 border-amber-300/80 shadow-md shadow-amber-500/10'
                      : 'bg-slate-900/65 border-white/10 hover:bg-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="w-full flex items-center justify-between text-[10px]">
                    <span className="font-bold text-slate-200">面 {idx + 1}</span>
                    {isCurrent && (
                      <span
                        className="w-2 h-2 rounded-full bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]"
                        title="本轮掷出面"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-0.5 min-h-[24px]">
                    {f.energies.map((el, ei) => (
                      <ElementIcon key={ei} element={el} size="xs" />
                    ))}
                    {f.crystals > 0 && <CrystalBadge value={f.crystals} size="xs" />}
                    {f.summonGauge > 0 && (
                      <span className="text-[11px] font-bold text-yellow-300">★</span>
                    )}
                    {f.drawCard && <span className="text-[11px]">🃏</span>}
                    {f.canTransmute && (
                      <span className="text-[10px] font-bold text-amber-300">◯</span>
                    )}
                  </div>
                  <PipsView pips={f.pips} />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

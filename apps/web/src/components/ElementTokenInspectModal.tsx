import {
  ELEMENTS_ORDER,
  SEASONS_ORDER,
  getTransmutationRate,
  type ElementType,
  type Season,
} from '@seasons/game-data';
import {
  FlipVertical2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ELEMENT_LABELS, SEASON_LABELS } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import { CrystalBadge, ElementIcon } from './ElementIcon';
import {
  ElementToken3DCanvas,
  type ElementToken3DCanvasHandle,
} from './token3d/ElementToken3DCanvas';
import type { TokenSide } from './token3d/tokenRenderer';
import { playTokenTapSound } from './token3d/tokenSound';
import { ELEMENT_TOKEN_THEMES } from './token3d/tokenTextures';

export interface ElementTokenLiveContext {
  currentSeason: Season;
  /** 玩家个人储备区各元素数量 */
  playerReserveCounts: Record<ElementType, number>;
  /** 有限公共池各元素剩余数量（无限池时传 undefined） */
  stockpileCounts?: Record<ElementType, number>;
  /** 有限公共池单元素上限（基础版 16 / 魔法王国 20） */
  stockpileMax?: number;
  /** 当前回合额外晶化加成（如强化晶化 / 伊奥的恩赐） */
  extraTransmuteBonus?: number;
}

export interface ElementTokenInspectModalProps {
  initialElement: ElementType;
  liveContext?: ElementTokenLiveContext;
  onClose: () => void;
}

const ELEMENT_MODAL_ACCENT: Record<ElementType, string> = {
  water: 'from-sky-500/20 via-sky-950/60 to-slate-950 border-sky-400/50',
  earth: 'from-amber-700/25 via-stone-950/70 to-slate-950 border-[#b57644]/60',
  fire: 'from-rose-500/22 via-rose-950/60 to-slate-950 border-rose-400/55',
  air: 'from-teal-300/20 via-teal-950/60 to-slate-950 border-teal-300/50',
};

const ELEMENT_BUTTON_ACTIVE: Record<ElementType, string> = {
  water: 'bg-sky-500/20 border-sky-400/80 text-sky-100',
  earth: 'bg-[#7c4620]/45 border-[#c98850]/85 text-amber-100',
  fire: 'bg-rose-500/22 border-rose-400/80 text-rose-100',
  air: 'bg-teal-400/20 border-teal-300/80 text-teal-50',
};

function getPatinaLabel(turns: number): string {
  if (turns >= 25) return '元素共鸣';
  if (turns >= 12) return '珠圆玉润';
  if (turns >= 5) return '隐泛包浆';
  if (turns >= 1) return '手感温润';
  return '可上手盘玩';
}

export function ElementTokenInspectModal({
  initialElement,
  liveContext,
  onClose,
}: ElementTokenInspectModalProps) {
  const soundEnabled = useGameStore((s) => s.diceSoundEnabled);
  const canvasRef = useRef<ElementToken3DCanvasHandle | null>(null);

  const [element, setElement] = useState<ElementType>(initialElement);
  const [facingSide, setFacingSide] = useState<TokenSide>('front');
  const [autoSpin, setAutoSpin] = useState(false);
  const [fidgetTurns, setFidgetTurns] = useState<Record<ElementType, number>>({
    water: 0,
    earth: 0,
    fire: 0,
    air: 0,
  });

  const handleSelectElement = useCallback(
    (next: ElementType) => {
      if (next === element) return;
      setElement(next);
      setFacingSide('front');
      playTokenTapSound(soundEnabled, next);
    },
    [element, soundEnabled],
  );

  // 键盘快捷键：Esc 关闭，1–4 或 ←/→ 切换元素，Space 抛翻
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === ' ' && document.activeElement?.tagName !== 'BUTTON') {
        e.preventDefault();
        canvasRef.current?.coinFlip();
        return;
      }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        const idx = ELEMENTS_ORDER.indexOf(element);
        const nextIdx =
          e.key === 'ArrowRight'
            ? (idx + 1) % ELEMENTS_ORDER.length
            : (idx - 1 + ELEMENTS_ORDER.length) % ELEMENTS_ORDER.length;
        handleSelectElement(ELEMENTS_ORDER[nextIdx]!);
        return;
      }
      const num = Number(e.key);
      if (num >= 1 && num <= 4) {
        const target = ELEMENTS_ORDER[num - 1];
        if (target) handleSelectElement(target);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [element, handleSelectElement, onClose]);

  const handleTurnComplete = useCallback(() => {
    setFidgetTurns((prev) => ({
      ...prev,
      [element]: prev[element] + 1,
    }));
  }, [element]);

  const theme = ELEMENT_TOKEN_THEMES[element];
  const elMeta = ELEMENT_LABELS[element];
  const currentTurns = fidgetTurns[element];
  const patinaLabel = getPatinaLabel(currentTurns);

  const currentSeasonRate = liveContext
    ? getTransmutationRate(liveContext.currentSeason, element)
    : null;
  const effectiveCurrentRate =
    currentSeasonRate !== null
      ? currentSeasonRate + (liveContext?.extraTransmuteBonus ?? 0)
      : null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`3D 盘玩 ${theme.zhName}`}
    >
      <div
        className={`w-full max-w-2xl rounded-3xl border bg-gradient-to-b shadow-2xl overflow-hidden ${ELEMENT_MODAL_ACCENT[element]}`}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 bg-slate-950/55">
          <div className="flex items-center gap-2.5 min-w-0">
            <ElementIcon element={element} size="md" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-base font-extrabold text-white">{theme.zhName}</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 text-slate-200 border border-white/10">
                  3D 实体鉴赏
                </span>
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {theme.craftTitle} · {theme.materialNote}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            aria-label="关闭元素标记物 3D 检视窗"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 主体：左侧 3D 盘玩舞台 + 右侧元素属性与晶化谱 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-5 items-center">
          {/* 左侧：3D 盘玩舞台 */}
          <div className="relative flex flex-col items-center justify-center rounded-2xl bg-slate-950/70 border border-white/10 pt-3 pb-3.5 px-3 overflow-hidden">
            {/* 柔和径向氛围底光（纯 CSS radial-gradient，零 filter: blur） */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: `radial-gradient(circle at 50% 44%, ${theme.glowCss} 0%, rgba(15, 23, 42, 0) 64%)`,
              }}
              aria-hidden="true"
            />

            {/* 顶部状态小条：正反面指示 + 盘玩包浆计数 */}
            <div className="relative z-10 w-full flex items-center justify-between gap-2 px-1 mb-0.5">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/8 text-slate-200 border border-white/10">
                {facingSide === 'front' ? '正面 · 立体浮雕' : '背面 · 四季星印'}
              </span>
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-400/12 text-amber-200 border border-amber-300/25"
                title="拖动或抛翻旋转累计圈数"
              >
                <Sparkles className="w-2.5 h-2.5" />
                {currentTurns > 0 ? `已盘 ${currentTurns} 圈 · ${patinaLabel}` : patinaLabel}
              </span>
            </div>

            {/* 3D 画布 + 底部柔和椭圆投影（纯径向渐变，0 高斯模糊） */}
            <div className="relative z-10 flex items-center justify-center">
              <div
                className="pointer-events-none absolute bottom-3 w-40 h-7 rounded-full"
                style={{
                  background:
                    'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.72) 0%, rgba(0, 0, 0, 0) 72%)',
                }}
                aria-hidden="true"
              />
              <ElementToken3DCanvas
                ref={canvasRef}
                element={element}
                cssSize={252}
                autoSpin={autoSpin}
                soundEnabled={soundEnabled}
                onSideChange={setFacingSide}
                onTurnComplete={handleTurnComplete}
              />
            </div>

            <div className="relative z-10 text-[11px] text-slate-400 mb-2">
              按住 360° 甩转盘玩 · 轻点弹跳 · 空格抛翻
            </div>

            {/* 快捷盘玩工具栏 */}
            <div className="relative z-10 flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => canvasRef.current?.flickSpin()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/18 text-white border border-white/15 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                拨转
              </button>
              <button
                type="button"
                onClick={() => canvasRef.current?.coinFlip()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/10 hover:bg-white/18 text-amber-200 border border-amber-300/30 transition-colors cursor-pointer"
              >
                <FlipVertical2 className="w-3 h-3" />
                抛翻
              </button>
              <button
                type="button"
                onClick={() => canvasRef.current?.resetView(facingSide === 'front')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-white/8 hover:bg-white/16 text-slate-200 border border-white/10 transition-colors cursor-pointer"
                title="翻转至另一面并回正角度"
              >
                <RotateCcw className="w-3 h-3" />
                看{facingSide === 'front' ? '背面' : '正面'}
              </button>
              <button
                type="button"
                onClick={() => setAutoSpin((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                  autoSpin
                    ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100'
                    : 'bg-white/8 hover:bg-white/16 text-slate-300 border-white/10'
                }`}
                title="关闭自动盘转时静止自动停帧，零后台耗电"
              >
                {autoSpin ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                {autoSpin ? '停转' : '缓转'}
              </button>
            </div>
          </div>

          {/* 右侧：元素工艺介绍 + 四季晶化表 + 对局实时库存 */}
          <div className="flex flex-col gap-3">
            {/* 风味简介 */}
            <div className="rounded-xl bg-slate-950/60 border border-white/10 p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className={`text-xs font-extrabold ${elMeta.color}`}>
                  {theme.enName}
                </span>
                {liveContext && effectiveCurrentRate !== null && (
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-slate-400">当季晶化</span>
                    <CrystalBadge value={effectiveCurrentRate} size="xs" />
                  </div>
                )}
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">{theme.lore}</p>
            </div>

            {/* 对局实时库存（仅对局内展示） */}
            {liveContext && (
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-slate-900/75 border border-white/10 px-3 py-2">
                  <div className="text-[10px] text-slate-400">你的储备持有</div>
                  <div className="mt-0.5 text-sm font-extrabold text-white">
                    {liveContext.playerReserveCounts[element]} 枚
                  </div>
                </div>
                <div className="rounded-xl bg-slate-900/75 border border-white/10 px-3 py-2">
                  <div className="text-[10px] text-slate-400">公共能量池</div>
                  <div className="mt-0.5 text-sm font-extrabold text-white">
                    {liveContext.stockpileCounts
                      ? `${liveContext.stockpileCounts[element]} / ${liveContext.stockpileMax ?? 16} 枚`
                      : '无限池'}
                  </div>
                </div>
              </div>
            )}

            {/* 四季晶化转化谱 */}
            <div className="rounded-xl bg-slate-950/60 border border-white/10 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-200">四季晶化转化价值</span>
                <span className="text-[10px] text-slate-400">稀有季骰面绝不出现</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {SEASONS_ORDER.map((season) => {
                  const sMeta = SEASON_LABELS[season];
                  const rate = getTransmutationRate(season, element);
                  const isCurrentSeason = liveContext?.currentSeason === season;
                  const rarityLabel = rate === 3 ? '稀有' : rate === 2 ? '次常见' : '常见';
                  return (
                    <div
                      key={season}
                      className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
                        isCurrentSeason
                          ? 'bg-amber-400/15 border-amber-300/65 text-white'
                          : rate === 3
                            ? 'bg-fuchsia-500/12 border-fuchsia-400/35 text-slate-100'
                            : 'bg-slate-900/70 border-white/8 text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold">{sMeta.zh}季</span>
                        <span className="text-[10px] text-slate-400">{rarityLabel}</span>
                      </div>
                      <span
                        className={`font-extrabold ${
                          rate === 3
                            ? 'text-amber-300'
                            : rate === 2
                              ? 'text-fuchsia-200'
                              : 'text-slate-400'
                        }`}
                      >
                        ×{rate}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* 底部四元素快捷切换栏 */}
        <div className="px-5 pb-5">
          <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
            <span>切换四种元素标记物（支持按键 1–4 或 ←/→）：</span>
            <span className="hidden sm:inline text-[10px] text-slate-500">
              静止自动停帧 · 零后台开销
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {ELEMENTS_ORDER.map((el, idx) => {
              const active = el === element;
              const t = ELEMENT_TOKEN_THEMES[el];
              const countInReserve = liveContext?.playerReserveCounts[el];
              return (
                <button
                  key={el}
                  type="button"
                  onClick={() => handleSelectElement(el)}
                  className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? ELEMENT_BUTTON_ACTIVE[el]
                      : 'bg-slate-900/65 border-white/10 text-slate-300 hover:bg-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ElementIcon element={el} size="sm" />
                    <div className="text-left min-w-0">
                      <div className="text-xs font-extrabold truncate">
                        {ELEMENT_LABELS[el].zh}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate hidden sm:block">
                        {t.craftTitle.split(' · ')[0]}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">
                    {countInReserve !== undefined ? `×${countInReserve}` : `${idx + 1}`}
                  </span>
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

export default ElementTokenInspectModal;

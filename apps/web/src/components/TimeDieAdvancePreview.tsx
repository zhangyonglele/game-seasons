import { ELEMENTS_ORDER, SEASONS_ORDER, type Season } from '@seasons/game-data';
import {
  ArrowRight,
  BookOpen,
  Clock,
  Flag,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { SEASON_LABELS } from '../data/cardTexts';
import { playTimeTrackTick } from '../utils/diceSound';
import { computeTimeDieAdvancePreview } from '../utils/timeTrackPreview';
import { ElementIcon, PipsView } from './ElementIcon';

export interface TimeDieAdvancePreviewProps {
  year: 1 | 2 | 3;
  month: number;
  pips: 1 | 2 | 3;
  pendingGameEndAfterRound?: boolean;
  firstPlayerName: string;
  firstPlayerColor: string;
  diceSoundEnabled: boolean;
  /** 外部交互导致的暂停（如悬停/拖拽时间骰、打开 3D 检视窗、热座隐私遮罩等） */
  externalPaused?: boolean;
  /** 自动进入个人回合前的总观察时长（毫秒），默认 5200ms */
  durationMs?: number;
  onProceed: () => void;
}

const SEASON_GROUP_STYLES: Record<
  Season,
  {
    wrapper: string;
    label: string;
    cellIdle: string;
    cellStart: string;
  }
> = {
  winter: {
    wrapper: 'border-sky-400/25 bg-sky-950/35',
    label: 'text-sky-300',
    cellIdle: 'bg-sky-500/15 border-sky-400/35 text-sky-200/80',
    cellStart: 'bg-sky-400/35 border-white text-white',
  },
  spring: {
    wrapper: 'border-emerald-400/25 bg-emerald-950/35',
    label: 'text-emerald-300',
    cellIdle: 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200/80',
    cellStart: 'bg-emerald-400/35 border-white text-white',
  },
  summer: {
    wrapper: 'border-amber-400/25 bg-amber-950/35',
    label: 'text-amber-300',
    cellIdle: 'bg-amber-500/15 border-amber-400/35 text-amber-200/80',
    cellStart: 'bg-amber-400/35 border-white text-white',
  },
  autumn: {
    wrapper: 'border-rose-400/25 bg-rose-950/35',
    label: 'text-rose-300',
    cellIdle: 'bg-rose-500/15 border-rose-400/35 text-rose-200/80',
    cellStart: 'bg-rose-400/35 border-white text-white',
  },
};

const PLAYER_DOT: Record<string, string> = {
  blue: 'bg-sky-400',
  green: 'bg-emerald-400',
  yellow: 'bg-amber-400',
  red: 'bg-rose-400',
};

export function TimeDieAdvancePreview({
  year,
  month,
  pips,
  pendingGameEndAfterRound = false,
  firstPlayerName,
  firstPlayerColor,
  diceSoundEnabled,
  externalPaused = false,
  durationMs = 5200,
  onProceed,
}: TimeDieAdvancePreviewProps) {
  const preview = useMemo(
    () =>
      computeTimeDieAdvancePreview({
        year,
        month,
        pips,
        pendingGameEndAfterRound,
      }),
    [year, month, pips, pendingGameEndAfterRound],
  );

  // 逐步步进动画状态（0 = 刚锁定起跑点，1..steps = 依次点亮每一格落点）
  const [animatedSteps, setAnimatedSteps] = useState(0);
  const [replayNonce, setReplayNonce] = useState(0);

  // 倒计时与暂停控制
  const [remainingMs, setRemainingMs] = useState(durationMs);
  const [userPaused, setUserPaused] = useState(false);
  const [hoverPaused, setHoverPaused] = useState(false);

  const proceededRef = useRef(false);
  const onProceedRef = useRef(onProceed);
  onProceedRef.current = onProceed;

  const isPaused = userPaused || hoverPaused || externalPaused;

  // 重置推进动画与倒计时
  useEffect(() => {
    proceededRef.current = false;
    setRemainingMs(durationMs);
    setUserPaused(false);
  }, [year, month, pips, durationMs]);

  // 逐步推演时间轨跳格动画（每步 420ms，附带轻微钟表滴答音效）
  useEffect(() => {
    setAnimatedSteps(0);
    if (preview.steps <= 0) return;

    const timers: number[] = [];
    for (let step = 1; step <= preview.steps; step++) {
      const t = window.setTimeout(() => {
        setAnimatedSteps(step);
        playTimeTrackTick(diceSoundEnabled, step - 1, step === preview.steps);
      }, 360 + (step - 1) * 440);
      timers.push(t);
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [preview.steps, year, month, pips, replayNonce, diceSoundEnabled]);

  // 平滑 rAF 倒计时（悬停/手动暂停/外部检视时完全冻结，绝不打断阅读）
  useEffect(() => {
    if (isPaused || proceededRef.current) return;

    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(100, Math.max(0, now - lastTime));
      lastTime = now;

      setRemainingMs((prev) => {
        const next = Math.max(0, prev - dt);
        if (next <= 0 && !proceededRef.current) {
          proceededRef.current = true;
          window.setTimeout(() => onProceedRef.current(), 0);
        }
        return next;
      });

      if (!proceededRef.current) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPaused]);

  // 支持按 Enter / Space 快捷进入个人回合（外部弹窗打开时不响应）
  useEffect(() => {
    if (externalPaused) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      e.preventDefault();
      if (!proceededRef.current) {
        proceededRef.current = true;
        onProceedRef.current();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [externalPaused]);

  const handleManualProceed = () => {
    if (proceededRef.current) return;
    proceededRef.current = true;
    onProceed();
  };

  const fromSeasonMeta = SEASON_LABELS[preview.fromSeason];
  const toSeasonMeta = SEASON_LABELS[preview.toSeason];
  const progressPct = Math.max(0, Math.min(100, (remainingMs / durationMs) * 100));
  const secondsLeft = Math.ceil(remainingMs / 1000);

  // 为 12 个月份建立步进序号映射（month -> 1-based step index）
  const traversedStepByMonth = useMemo(() => {
    const map = new Map<number, number>();
    preview.traversedMonths.forEach((m, idx) => {
      map.set(m, idx + 1);
    });
    return map;
  }, [preview.traversedMonths]);

  const routeSummary = (
    <div className="inline-flex flex-wrap items-center gap-1.5 font-bold text-slate-100">
      <span className={`px-1.5 py-0.5 rounded-md border text-[11px] ${fromSeasonMeta.badgeClass}`}>
        第 {preview.fromYear} 年 · {fromSeasonMeta.zh} {preview.fromMonth}
      </span>
      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 text-[11px]">
        {!preview.skippedByBootGameEnd && <PipsView pips={pips} />}
        <span>+{preview.steps} 格</span>
        <ArrowRight className="w-3 h-3" />
      </span>
      <span className={`px-1.5 py-0.5 rounded-md border text-[11px] ${toSeasonMeta.badgeClass}`}>
        {preview.triggersGameEnd
          ? `越过 12 格（终局）`
          : `第 ${preview.toYear} 年 · ${toSeasonMeta.zh} ${preview.toMonth}`}
      </span>
    </div>
  );

  return (
    <div
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      className="@container w-full h-full rounded-2xl border border-rose-400/45 bg-slate-950/88 backdrop-blur-md shadow-[0_14px_38px_rgba(0,0,0,0.6)] p-3 @[640px]:p-4 flex flex-col justify-between gap-2.5 @[640px]:gap-3 text-left"
    >
      {/* 顶栏：推进起点 -> 终点摘要 + 关键里程碑预警徽章 */}
      <div className="flex flex-col @[640px]:flex-row @[640px]:flex-wrap @[640px]:items-center @[640px]:justify-between gap-2">
        <div className="flex items-center justify-between @[640px]:justify-start gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/50 text-rose-200 font-extrabold">
            <Clock className="w-3.5 h-3.5 text-amber-300" />
            轮末时间推进预览
          </span>

          {/* 侧边窄面板模式：重播按钮放标题行右侧 */}
          <button
            type="button"
            onClick={() => setReplayNonce((n) => n + 1)}
            title="重播时间推进步进动画"
            className="@[640px]:hidden p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-amber-200 hover:border-amber-400/50 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>

          {/* 宽幅模式：路线摘要直接接在标题旁 */}
          <div className="hidden @[640px]:inline-flex">{routeSummary}</div>
        </div>

        {/* 侧边窄面板模式：独立路线摘要行 */}
        <div className="@[640px]:hidden">{routeSummary}</div>

        {/* 策略预警标签 + 宽幅模式重播按钮 */}
        <div className="flex items-center gap-1.5">
          {preview.triggersGameEnd ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/25 border border-rose-400 text-rose-100 text-[11px] font-extrabold animate-pulse">
              <Flag className="w-3 h-3" />
              本轮末触发终局计分！
            </span>
          ) : preview.unlocksLibraryYear ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/25 border border-amber-300/70 text-amber-100 text-[11px] font-extrabold">
              <BookOpen className="w-3 h-3 text-amber-300" />
              跨入第 {preview.unlocksLibraryYear} 年 · 解锁藏书{' '}
              {preview.unlocksLibraryYear === 2 ? 'II' : 'III'}
            </span>
          ) : preview.crossedSeasonBoundary ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/60 text-emerald-200 text-[11px] font-extrabold">
              <Sparkles className="w-3 h-3" />
              轮末换季：{fromSeasonMeta.zh} → {toSeasonMeta.zh}
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full bg-slate-800/90 border border-slate-700 text-slate-300 text-[11px]">
              季内推进 · 落点后距换季剩 {preview.monthsLeftInSeasonAfterMove} 格
            </span>
          )}

          <button
            type="button"
            onClick={() => setReplayNonce((n) => n + 1)}
            title="重播时间推进步进动画"
            className="hidden @[640px]:inline-flex p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-400 hover:text-amber-200 hover:border-amber-400/50 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* 中部：12 格四季时间轨可视化步进预览条（侧边面板 2×2 四季排布，宽幅面板 1×4 排布） */}
      <div className="grid grid-cols-2 @[640px]:grid-cols-4 gap-1.5 @[640px]:gap-2">
        {SEASONS_ORDER.map((seasonKey, sIdx) => {
          const sMeta = SEASON_LABELS[seasonKey];
          const sStyle = SEASON_GROUP_STYLES[seasonKey];
          const months = [sIdx * 3 + 1, sIdx * 3 + 2, sIdx * 3 + 3];
          const isLandingSeason = preview.toSeason === seasonKey && !preview.skippedByBootGameEnd;

          return (
            <div
              key={seasonKey}
              className={`rounded-xl border px-1.5 @[640px]:px-2 py-1.5 transition-all ${sStyle.wrapper} ${
                isLandingSeason && preview.crossedSeasonBoundary
                  ? 'ring-1 ring-amber-300/60'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between mb-1 px-0.5">
                <span className={`text-[10px] font-extrabold ${sStyle.label}`}>
                  {sMeta.zh}季
                </span>
                {seasonKey === 'autumn' && preview.crossedYearBoundary && (
                  <span className="text-[9px] font-extrabold text-amber-300">
                    {preview.triggersGameEnd ? '12 → 终局' : `12 ↪ 第${preview.toYear}年`}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1 @[640px]:gap-1.5">
                {months.map((m) => {
                  const isStart = m === preview.fromMonth;
                  const stepOrder = traversedStepByMonth.get(m);
                  const isTarget = !preview.skippedByBootGameEnd && m === preview.toMonth && preview.steps > 0;
                  const isReached = stepOrder !== undefined && animatedSteps >= stepOrder;
                  const isCurrentHead = stepOrder !== undefined && animatedSteps === stepOrder;
                  const isLanded = isTarget && animatedSteps >= preview.steps;

                  return (
                    <div
                      key={m}
                      className={`relative h-8 rounded-lg border flex flex-col items-center justify-center transition-all duration-300 ${
                        isLanded
                          ? 'bg-gradient-to-br from-amber-400/40 to-rose-500/45 border-amber-300 text-white font-extrabold time-target-pulse'
                          : isCurrentHead
                            ? 'bg-amber-400/35 border-amber-300 text-white font-extrabold time-track-hop'
                            : isReached
                              ? 'bg-rose-500/28 border-amber-300/70 text-amber-100 font-bold'
                              : isStart
                                ? `${sStyle.cellStart} ring-2 ring-white/90 font-extrabold`
                                : isTarget
                                  ? 'bg-amber-500/12 border-dashed border-amber-300/75 text-amber-200 font-bold'
                                  : sStyle.cellIdle
                      }`}
                    >
                      <span className="text-[11px] leading-none">{m}</span>
                      {isLanded ? (
                        <span className="text-[8px] leading-none text-amber-200 font-extrabold mt-0.5">
                          落点
                        </span>
                      ) : isStart ? (
                        <span className="text-[8px] leading-none text-white/90 font-bold mt-0.5">
                          当前
                        </span>
                      ) : isReached && stepOrder !== undefined ? (
                        <span className="text-[8px] leading-none text-amber-200/95 font-bold mt-0.5">
                          +{stepOrder}
                        </span>
                      ) : isTarget ? (
                        <span className="text-[8px] leading-none text-amber-300/80 mt-0.5">
                          目标
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {/* 若将换季：展示下季新晶化汇率速览，帮助玩家提前规划本轮晶化与留能量 */}
      {preview.crossedSeasonBoundary && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 px-2.5 @[640px]:px-3 py-1.5 rounded-xl bg-slate-900/90 border border-amber-400/30 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5 @[640px]:gap-2 text-slate-200">
            <span className="font-bold text-amber-200">
              <span className="hidden @[640px]:inline">
                轮末换季后（{toSeasonMeta.zh}季）汇率预告：
              </span>
              <span className="@[640px]:hidden">下季（{toSeasonMeta.zh}）汇率：</span>
            </span>
            {ELEMENTS_ORDER.map((el) => {
              const rate = preview.toSeasonChart[el];
              return (
                <span
                  key={el}
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md ${
                    rate === 3
                      ? 'bg-amber-500/20 border border-amber-400/50 text-amber-200 font-extrabold'
                      : 'text-slate-300'
                  }`}
                >
                  <ElementIcon element={el} size="xs" />
                  <span>{rate}</span>
                </span>
              );
            })}
          </div>
          {preview.triggersGameEnd && (
            <span className="text-[10px] text-rose-300 font-semibold">
              跨季效果将先于终局计分结算
            </span>
          )}
        </div>
      )}

      {/* 底栏：先手提示 + 暂停/继续观察 + 带倒计时进度条的立即行动按钮 */}
      <div className="flex flex-col @[640px]:flex-row @[640px]:items-center @[640px]:justify-between gap-2 pt-0.5">
        <div className="flex flex-wrap items-center justify-between @[640px]:justify-start gap-x-2 gap-y-0.5 text-[11px] text-slate-300 min-w-0">
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${PLAYER_DOT[firstPlayerColor] ?? 'bg-amber-300'}`}
            />
            <span className="truncate">
              接下来由 <strong className="text-white">{firstPlayerName}</strong> 率先行动
            </span>
          </span>
          <span className="text-slate-600 hidden @[640px]:inline">|</span>
          <span className="text-[10px] text-slate-400 shrink-0">
            {isPaused ? '已暂停自动跳转' : '悬停可暂停'}
            <span className="hidden @[640px]:inline">
              {isPaused ? '（移开鼠标或点击继续）' : '（或检视 3D 骰子）'}
            </span>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setUserPaused((v) => !v)}
            className={`shrink-0 inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
              userPaused
                ? 'bg-amber-500/20 border-amber-400/70 text-amber-200 hover:bg-amber-500/30'
                : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
            }`}
            title={userPaused ? '恢复自动倒计时' : '锁定停留，慢慢观察时间骰与推进路线'}
          >
            {userPaused ? (
              <>
                <Play className="w-3 h-3" />
                继续倒计时
              </>
            ) : (
              <>
                <Pause className="w-3 h-3" />
                暂停观察
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleManualProceed}
            className="flex-1 @[640px]:flex-none relative overflow-hidden px-4 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold text-xs cursor-pointer shadow-lg shadow-amber-500/25 transition-transform active:scale-95"
          >
            {/* 底部平滑倒计时进度条 */}
            <span
              className="pointer-events-none absolute inset-y-0 left-0 bg-amber-500/35 transition-[width] duration-75"
              style={{ width: `${progressPct}%` }}
              aria-hidden="true"
            />
            <span className="relative z-10 inline-flex items-center justify-center gap-1.5 w-full">
              <span>进入个人回合</span>
              {!isPaused && (
                <span className="font-mono text-[11px] opacity-80">({secondsLeft}s)</span>
              )}
              <span>→</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

import type { GameState } from '@seasons/engine';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Lightbulb,
  Minimize2,
  Maximize2,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useGameStore } from '../store/gameStore';
import {
  TUTORIAL_PLAYER_ID,
  TUTORIAL_STEPS,
  type TutorialTargetId,
} from '../tutorial/tutorialConfig';

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

/**
 * 追踪指定 data-tutorial-target 元素的屏幕坐标，用于渲染高亮聚光框与智能定位。
 */
export function useTutorialTargetRect(targetId: TutorialTargetId | null, depKey: string | number): RectBox | null {
  const [rect, setRect] = useState<RectBox | null>(null);

  useEffect(() => {
    if (!targetId) {
      setRect(null);
      return;
    }

    const measure = () => {
      const el = document.querySelector(`[data-tutorial-target="${targetId}"]`);
      if (!el) {
        setRect((prev) => (prev === null ? prev : null));
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setRect((prev) => (prev === null ? prev : null));
        return;
      }
      const nextTop = Math.round(r.top);
      const nextLeft = Math.round(r.left);
      const nextWidth = Math.round(r.width);
      const nextHeight = Math.round(r.height);
      setRect((prev) =>
        prev &&
        prev.top === nextTop &&
        prev.left === nextLeft &&
        prev.width === nextWidth &&
        prev.height === nextHeight
          ? prev
          : { top: nextTop, left: nextLeft, width: nextWidth, height: nextHeight },
      );
    };

    measure();
    const raf = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure, { passive: true });
    const interval = window.setInterval(measure, 500);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      window.clearInterval(interval);
    };
  }, [targetId, depKey]);

  return rect;
}

/**
 * 纯展示高亮环：当玩家悬停/点击「新手助手」建议项时，短暂框出桌面对应区域。
 */
export function CoachHighlightRing({
  targetId,
  depKey,
}: {
  targetId: TutorialTargetId | null;
  depKey: number;
}) {
  const rect = useTutorialTargetRect(targetId, depKey);
  if (!rect) return null;

  const pad = 6;
  return (
    <div
      className="fixed z-[25] pointer-events-none rounded-2xl border-2 border-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.65)] transition-[top,left,width,height] duration-200"
      style={{
        top: Math.max(4, rect.top - pad),
        left: Math.max(4, rect.left - pad),
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
      }}
    />
  );
}

interface Props {
  state: GameState;
  hasBlockingModal: boolean;
  hideForSealBeat?: boolean;
}

export function TutorialSpotlightOverlay({
  state,
  hasBlockingModal,
  hideForSealBeat = false,
}: Props) {
  const tutorialActive = useGameStore((s) => s.tutorialActive);
  const stepIndex = useGameStore((s) => s.tutorialStepIndex);
  const nextTutorialStep = useGameStore((s) => s.nextTutorialStep);
  const prevTutorialStep = useGameStore((s) => s.prevTutorialStep);
  const exitTutorial = useGameStore((s) => s.exitTutorial);
  const setShowRulebook = useGameStore((s) => s.setShowRulebook);

  const [collapsed, setCollapsed] = useState(false);

  const step = TUTORIAL_STEPS[stepIndex] ?? TUTORIAL_STEPS[TUTORIAL_STEPS.length - 1]!;
  const isWaitingRollInPickStep = step.id === 'pick-die' && state.phase === 'ROUND_ROLL_DICE';
  const isWaitingBotAfterPick =
    step.id === 'pick-die' &&
    Boolean(state.players.find((p) => p.id === TUTORIAL_PLAYER_ID)?.selectedDieId) &&
    state.phase === 'ROUND_PICK_DICE';

  const targetRect = useTutorialTargetRect(
    tutorialActive && !hasBlockingModal ? step.target : null,
    `${state.version}_${stepIndex}_${state.phase}`,
  );

  // 计算教学浮卡不遮挡目标区域的智能位置
  const cardStyle = useMemo<React.CSSProperties>(() => {
    if (typeof window === 'undefined') return {};
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardW = Math.min(410, vw - 32);

    if (!targetRect) {
      return {
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        width: cardW,
      };
    }

    // 针对中央选骰区：放在主舞台右上方或左上方，让中间 3 颗大骰子完全裸露可点
    if (step.target === 'dice-stage') {
      return {
        top: 68,
        right: 20,
        width: Math.min(370, vw - 32),
      };
    }

    // 目标在顶部状态栏：放在状态栏正下方
    if (targetRect.top + targetRect.height < vh * 0.25) {
      const idealLeft = targetRect.left + targetRect.width / 2 - cardW / 2;
      return {
        top: Math.min(vh - 340, targetRect.top + targetRect.height + 18),
        left: Math.max(16, Math.min(vw - cardW - 16, idealLeft)),
        width: cardW,
      };
    }

    // 目标在底部控制台：放在主舞台中上部，完全不压住手牌与按钮
    if (targetRect.top > vh * 0.45) {
      const idealLeft = targetRect.left + targetRect.width / 2 - cardW / 2;
      return {
        bottom: Math.max(24, vh - targetRect.top + 18),
        left: Math.max(16, Math.min(vw - cardW - 16, idealLeft)),
        width: cardW,
      };
    }

    // 其他情况：靠近右侧空白区
    return {
      top: 72,
      right: 20,
      width: cardW,
    };
  }, [targetRect, step.target]);

  if (!tutorialActive || state.phase === 'GAME_OVER' || hideForSealBeat) {
    return null;
  }

  // 当有强制中断弹窗（例如时光之靴选择推进格数、火之护符 4 选 1）或晶化弹窗时，退让为顶部小条不抢焦点
  if (hasBlockingModal) {
    return (
      <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[45] pointer-events-auto max-w-xl px-4 py-2 rounded-2xl bg-slate-900/95 border border-amber-400/60 shadow-2xl flex items-center gap-3">
        <GraduationCap className="w-4 h-4 text-amber-300 shrink-0" />
        <span className="text-xs text-amber-100 font-medium">
          <strong className="text-amber-300">教学提示：</strong>
          先在下方弹窗完成当前卡牌效果选择，完成后教学引导会自动继续！
        </span>
      </div>
    );
  }

  const pad = 8;
  const isLast = stepIndex === TUTORIAL_STEPS.length - 1;
  const progressPct = ((stepIndex + 1) / TUTORIAL_STEPS.length) * 100;

  return (
    <>
      {/* 柔和暗角聚焦遮罩（全程 pointer-events-none，绝不阻挡点击真实卡牌/骰子或悬停检视！） */}
      {targetRect ? (
        <div className="fixed inset-0 z-[18] pointer-events-none">
          {/* 四周暗角拼块，把高亮目标完整抠空 */}
          <div
            className="fixed left-0 right-0 top-0 bg-slate-950/55 transition-all duration-300"
            style={{ height: Math.max(0, targetRect.top - pad) }}
          />
          <div
            className="fixed left-0 right-0 bottom-0 bg-slate-950/55 transition-all duration-300"
            style={{ top: targetRect.top + targetRect.height + pad }}
          />
          <div
            className="fixed left-0 bg-slate-950/55 transition-all duration-300"
            style={{
              top: Math.max(0, targetRect.top - pad),
              height: targetRect.height + pad * 2,
              width: Math.max(0, targetRect.left - pad),
            }}
          />
          <div
            className="fixed right-0 bg-slate-950/55 transition-all duration-300"
            style={{
              top: Math.max(0, targetRect.top - pad),
              height: targetRect.height + pad * 2,
              left: targetRect.left + targetRect.width + pad,
            }}
          />
          {/* 金色聚光呼吸框 */}
          <div
            className="fixed rounded-2xl border-2 border-amber-400 shadow-[0_0_0_2px_rgba(251,191,36,0.35),0_0_28px_rgba(251,191,36,0.55)] transition-all duration-300"
            style={{
              top: Math.max(2, targetRect.top - pad),
              left: Math.max(2, targetRect.left - pad),
              width: targetRect.width + pad * 2,
              height: targetRect.height + pad * 2,
            }}
          />
        </div>
      ) : (
        <div className="fixed inset-0 z-[18] bg-slate-950/65 pointer-events-none" />
      )}

      {/* 教学引导浮卡 */}
      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="fixed bottom-4 right-4 z-[28] px-4 py-2.5 rounded-2xl bg-slate-900/95 border-2 border-amber-400 text-amber-200 shadow-2xl flex items-center gap-2 text-xs font-bold hover:bg-slate-800 cursor-pointer"
        >
          <GraduationCap className="w-4 h-4 text-amber-300" />
          展开新手教学（{stepIndex + 1}/{TUTORIAL_STEPS.length}）
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      ) : (
        <div
          style={cardStyle}
          className="fixed z-[28] pointer-events-auto rounded-2xl border-2 border-amber-400/70 bg-slate-900/98 shadow-2xl shadow-black/70 overflow-hidden"
        >
          {/* 顶部进度条 */}
          <div className="h-1 bg-slate-800">
            <div
              className="h-full bg-gradient-to-r from-amber-400 to-yellow-300 transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="p-4 space-y-3">
            {/* 标头 */}
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-1 min-w-0">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300">
                  <GraduationCap className="w-3.5 h-3.5" />
                  <span>{step.badge}</span>
                  <span className="text-amber-200/70">
                    ({stepIndex + 1}/{TUTORIAL_STEPS.length})
                  </span>
                </div>
                <h3 className="text-sm font-extrabold text-white leading-snug">{step.title}</h3>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  title="暂时收起引导窗"
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={exitTutorial}
                  title="退出教学并继续当前对局"
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* 讲解要点 */}
            <ul className="space-y-1.5 text-xs text-slate-200 leading-relaxed">
              {step.points.map((pt, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="mt-1 w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>

            {/* 实操任务条 */}
            {step.mode === 'action' && (
              <div className="rounded-xl px-3 py-2 bg-emerald-500/15 border border-emerald-400/45 text-emerald-200 text-xs font-semibold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-300 shrink-0" />
                <span>
                  {isWaitingRollInPickStep
                    ? '先点击或按住中央掷骰池，将本轮冬季季节骰掷入池中！'
                    : isWaitingBotAfterPick
                      ? '很好！教学导师 Bot 正在选它的骰子，马上轮到你行动…'
                      : step.actionPrompt}
                </span>
              </div>
            )}

            {/* 小贴士 */}
            {step.tip && (
              <div className="rounded-xl px-3 py-2 bg-slate-950/75 border border-slate-700/80 text-[11px] text-slate-300 flex items-start gap-2">
                <Lightbulb className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                <span>{step.tip}</span>
              </div>
            )}

            {/* 底部按钮区 */}
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-800">
              <div className="flex items-center gap-1.5">
                {stepIndex > 0 && (
                  <button
                    type="button"
                    onClick={prevTutorialStep}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    上一步
                  </button>
                )}
                {isLast && (
                  <button
                    type="button"
                    onClick={() => setShowRulebook(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/20 border border-sky-400/40 text-sky-200 hover:bg-sky-500/30 cursor-pointer"
                  >
                    打开规则手册
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {step.mode === 'action' ? (
                  <button
                    type="button"
                    onClick={nextTutorialStep}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 border border-slate-600 text-slate-300 hover:text-white hover:border-amber-400/60 cursor-pointer"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    跳过此步
                  </button>
                ) : isLast ? (
                  <button
                    type="button"
                    onClick={nextTutorialStep}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-400 to-yellow-400 text-slate-950 hover:brightness-110 shadow cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    开始自由对战
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={nextTutorialStep}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl text-xs font-extrabold bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer"
                  >
                    下一步
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

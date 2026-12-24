import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  resolveTransitionPlan,
  type AppScreen,
  type TransitionDirection,
  type TransitionPhase,
} from '../utils/screenTransition';

interface ScreenTransitionShellProps {
  targetScreen: AppScreen;
  canRenderScreen: (screen: AppScreen) => boolean;
  renderScreen: (screen: AppScreen) => ReactNode;
}

interface TransitionState {
  phase: TransitionPhase;
  direction: TransitionDirection;
  tone: AppScreen;
  exitMs: number;
  enterMs: number;
  instantSwap: boolean;
  exitFadeOnly: boolean;
  nonce: number;
}

const VEIL_THEMES: Record<
  AppScreen,
  {
    mist: string;
    ringStroke: string;
    ringAccent: string;
    shimmer: string;
  }
> = {
  lobby: {
    mist: 'radial-gradient(ellipse 72% 62% at 50% 45%, rgba(14, 165, 233, 0.16) 0%, rgba(15, 23, 42, 0.72) 52%, rgba(6, 9, 19, 0.92) 100%)',
    ringStroke: 'rgba(125, 211, 252, 0.34)',
    ringAccent: 'rgba(251, 191, 36, 0.28)',
    shimmer: 'linear-gradient(90deg, transparent 0%, rgba(56, 189, 248, 0.45) 50%, transparent 100%)',
  },
  game: {
    mist: 'radial-gradient(ellipse 74% 64% at 50% 45%, rgba(245, 158, 11, 0.17) 0%, rgba(30, 27, 75, 0.72) 52%, rgba(6, 9, 19, 0.94) 100%)',
    ringStroke: 'rgba(251, 191, 36, 0.36)',
    ringAccent: 'rgba(167, 139, 250, 0.28)',
    shimmer: 'linear-gradient(90deg, transparent 0%, rgba(251, 191, 36, 0.5) 50%, transparent 100%)',
  },
  home: {
    mist: 'radial-gradient(ellipse 70% 60% at 50% 46%, rgba(251, 191, 36, 0.11) 0%, rgba(15, 23, 42, 0.68) 54%, rgba(6, 9, 19, 0.88) 100%)',
    ringStroke: 'rgba(251, 191, 36, 0.26)',
    ringAccent: 'rgba(125, 211, 252, 0.22)',
    shimmer: 'linear-gradient(90deg, transparent 0%, rgba(253, 224, 71, 0.35) 50%, transparent 100%)',
  },
};

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function resetViewportScroll(): void {
  if (typeof window === 'undefined') return;
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  } catch {
    window.scrollTo(0, 0);
  }
}

export function ScreenTransitionShell({
  targetScreen,
  canRenderScreen,
  renderScreen,
}: ScreenTransitionShellProps) {
  const [displayedScreen, setDisplayedScreen] = useState<AppScreen>(targetScreen);
  const [transition, setTransition] = useState<TransitionState>({
    phase: 'idle',
    direction: 'forward',
    tone: targetScreen,
    exitMs: 0,
    enterMs: 0,
    instantSwap: false,
    exitFadeOnly: false,
    nonce: 0,
  });

  const displayedScreenRef = useRef<AppScreen>(displayedScreen);
  displayedScreenRef.current = displayedScreen;

  const canRenderScreenRef = useRef(canRenderScreen);
  canRenderScreenRef.current = canRenderScreen;

  useLayoutEffect(() => {
    const currentScreen = displayedScreenRef.current;

    if (targetScreen === currentScreen) {
      setTransition((prev) => (prev.phase === 'exiting' ? { ...prev, phase: 'idle' } : prev));
      return;
    }

    const plan = resolveTransitionPlan(currentScreen, targetScreen, {
      canHoldOutgoing: canRenderScreenRef.current(currentScreen),
      reducedMotion: prefersReducedMotion(),
    });

    if (plan.exitMs === 0 && plan.enterMs === 0) {
      resetViewportScroll();
      setDisplayedScreen(targetScreen);
      setTransition((prev) => ({
        ...prev,
        phase: 'idle',
        direction: plan.direction,
        tone: plan.tone,
        exitMs: 0,
        enterMs: 0,
        instantSwap: true,
      }));
      return;
    }

    let exitTimer: number | null = null;
    let enterTimer: number | null = null;

    if (plan.instantSwap) {
      resetViewportScroll();
      setDisplayedScreen(targetScreen);
      setTransition((prev) => ({
        phase: 'entering',
        direction: plan.direction,
        tone: plan.tone,
        exitMs: 0,
        enterMs: plan.enterMs,
        instantSwap: true,
        exitFadeOnly: false,
        nonce: prev.nonce + 1,
      }));
      enterTimer = window.setTimeout(() => {
        setTransition((prev) => ({ ...prev, phase: 'idle' }));
      }, plan.enterMs + 40);
    } else {
      const isScrolled = typeof window !== 'undefined' && window.scrollY > 2;
      setTransition((prev) => ({
        phase: 'exiting',
        direction: plan.direction,
        tone: plan.tone,
        exitMs: plan.exitMs,
        enterMs: plan.enterMs,
        instantSwap: false,
        exitFadeOnly: isScrolled,
        nonce: prev.nonce + 1,
      }));

      exitTimer = window.setTimeout(() => {
        resetViewportScroll();
        setDisplayedScreen(targetScreen);
        setTransition((prev) => ({ ...prev, phase: 'entering', exitFadeOnly: false }));

        enterTimer = window.setTimeout(() => {
          setTransition((prev) => ({ ...prev, phase: 'idle' }));
        }, plan.enterMs + 40);
      }, plan.exitMs);
    }

    return () => {
      if (exitTimer !== null) window.clearTimeout(exitTimer);
      if (enterTimer !== null) window.clearTimeout(enterTimer);
    };
  }, [targetScreen]);

  const effectiveScreen = canRenderScreen(displayedScreen) ? displayedScreen : targetScreen;
  const isAnimating = transition.phase !== 'idle';

  const stageClassName =
    transition.phase === 'exiting'
      ? transition.exitFadeOnly
        ? 'page-transition-exit-fade pointer-events-none select-none'
        : transition.direction === 'forward'
          ? 'page-transition-exit-forward pointer-events-none select-none'
          : 'page-transition-exit-backward pointer-events-none select-none'
      : transition.phase === 'entering'
        ? transition.direction === 'forward'
          ? 'page-transition-enter-forward'
          : 'page-transition-enter-backward'
        : '';

  const stageStyle: CSSProperties | undefined =
    transition.phase === 'exiting'
      ? ({ '--page-exit-ms': `${transition.exitMs}ms` } as CSSProperties)
      : transition.phase === 'entering'
        ? ({ '--page-enter-ms': `${transition.enterMs}ms` } as CSSProperties)
        : undefined;

  const veilTheme = VEIL_THEMES[transition.tone];
  const veilDurationMs = transition.instantSwap
    ? transition.enterMs
    : transition.exitMs + transition.enterMs;

  return (
    <>
      <div
        className={`h-full w-full ${stageClassName}`}
        style={stageStyle}
        data-screen={effectiveScreen}
        data-transition-phase={transition.phase}
      >
        {renderScreen(effectiveScreen)}
      </div>

      {/* 轻量四季星盘过渡帷幕：仅在切换页面瞬间挂载，静止状态零 DOM 与零 GPU 占用 */}
      {isAnimating && (
        <div
          key={transition.nonce}
          aria-hidden="true"
          className={`fixed inset-0 z-[90] pointer-events-none overflow-hidden ${
            transition.instantSwap ? 'page-veil-dissolve' : 'page-veil-full'
          }`}
          style={
            {
              contain: 'layout style paint',
              '--page-veil-ms': `${veilDurationMs}ms`,
              background: veilTheme.mist,
            } as CSSProperties
          }
        >
          {/* 柔和地平星芒细线 */}
          <div
            className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-px opacity-75"
            style={{ background: veilTheme.shimmer }}
          />

          {/* 极淡四季星盘几何环（呼应首页星盘纹样，轻盈旋转扩张） */}
          <div className="absolute inset-0 flex items-center justify-center">
            <svg
              viewBox="0 0 360 360"
              fill="none"
              className="page-veil-ring w-[340px] h-[340px] sm:w-[420px] sm:h-[420px]"
              style={{ '--page-veil-ms': `${veilDurationMs}ms` } as CSSProperties}
            >
              <circle
                cx="180"
                cy="180"
                r="156"
                stroke={veilTheme.ringStroke}
                strokeWidth="1"
                strokeDasharray="6 10"
              />
              <circle cx="180" cy="180" r="118" stroke={veilTheme.ringAccent} strokeWidth="1" />
              <polygon
                points="180,32 198,162 328,180 198,198 180,328 162,198 32,180 162,162"
                stroke={veilTheme.ringStroke}
                strokeWidth="0.9"
              />
            </svg>
          </div>
        </div>
      )}
    </>
  );
}

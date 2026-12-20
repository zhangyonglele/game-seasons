import { Flame, Hourglass } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { EndgameWarningState } from '../utils/endgameWarning';
import { playEndgameWarningChime } from '../utils/vfxSound';

interface EndgameWarningBannerProps {
  warning: EndgameWarningState;
  soundEnabled: boolean;
  /** 隐私遮罩、新手教学或时间骰封存预览期间暂缓弹出居中浮层，待切回桌面瞬间再播放 */
  suppressCallout?: boolean;
}

/**
 * 终局临近与最终回合双层预警组件：
 * 1. 战场顶部常驻紧凑预警条（区分「本轮即终局」绯金与「下轮即将终局」琥珀橙，静止零空转）；
 * 2. 首次触发或升级时弹出 3.2s 无遮挡居中仪式横幅并播放青铜钟鸣提示音。
 */
export const EndgameWarningBanner = memo(function EndgameWarningBanner({
  warning,
  soundEnabled,
  suppressCallout = false,
}: EndgameWarningBannerProps) {
  const [callout, setCallout] = useState<{
    key: string;
    headline: string;
    subtitle: string;
    isFinalRound: boolean;
  } | null>(null);

  const lastAnnouncedKeyRef = useRef<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (warning.tier === 'NONE' || !warning.triggerKey) {
      lastAnnouncedKeyRef.current = null;
      setCallout(null);
      return;
    }

    if (suppressCallout) return;
    if (lastAnnouncedKeyRef.current === warning.triggerKey) return;

    lastAnnouncedKeyRef.current = warning.triggerKey;
    const isFinalRound = warning.tier === 'FINAL_ROUND_CERTAIN';

    setCallout({
      key: warning.triggerKey,
      headline: warning.calloutHeadline,
      subtitle: warning.calloutSubtitle,
      isFinalRound,
    });
    playEndgameWarningChime(soundEnabled, isFinalRound);

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setCallout((curr) => (curr && curr.key === warning.triggerKey ? null : curr));
      timerRef.current = null;
    }, 3200);
  }, [
    soundEnabled,
    suppressCallout,
    warning.calloutHeadline,
    warning.calloutSubtitle,
    warning.tier,
    warning.triggerKey,
  ]);

  if (warning.tier === 'NONE') return null;

  const isFinal = warning.tier === 'FINAL_ROUND_CERTAIN';
  const isNextCertain = warning.tier === 'NEXT_ROUND_CERTAIN';

  const bannerTone = isFinal
    ? 'border-rose-400/80 bg-[linear-gradient(90deg,rgba(136,19,55,0.88)_0%,rgba(76,5,25,0.92)_50%,rgba(120,53,15,0.86)_100%)] text-rose-50 shadow-[0_4px_18px_rgba(244,63,94,0.22),inset_0_1px_0_rgba(253,164,175,0.24)]'
    : isNextCertain
      ? 'border-amber-400/75 bg-[linear-gradient(90deg,rgba(120,53,15,0.86)_0%,rgba(69,26,3,0.92)_50%,rgba(136,19,55,0.8)_100%)] text-amber-50 shadow-[0_4px_16px_rgba(245,158,11,0.2),inset_0_1px_0_rgba(253,230,138,0.22)]'
      : 'border-amber-300/55 bg-[linear-gradient(90deg,rgba(45,30,12,0.86)_0%,rgba(28,22,16,0.92)_50%,rgba(45,25,22,0.86)_100%)] text-amber-100 shadow-[0_4px_14px_rgba(2,6,23,0.45),inset_0_1px_0_rgba(253,230,138,0.16)]';

  const badgeTone = isFinal
    ? 'bg-rose-400/30 border-rose-200/75 text-rose-50'
    : isNextCertain
      ? 'bg-amber-400/30 border-amber-200/75 text-amber-50'
      : 'bg-amber-500/20 border-amber-300/55 text-amber-200';

  const calloutPortal =
    callout && typeof document !== 'undefined'
      ? createPortal(
          <div
            key={callout.key}
            aria-live="polite"
            className="pointer-events-none fixed inset-x-0 top-20 sm:top-24 z-[66] flex justify-center px-4"
          >
            <div
              className={`bonus-banner-enter max-w-xl rounded-2xl border-2 px-5 py-3 text-center shadow-[0_18px_46px_rgba(2,6,23,0.82)] ${
                callout.isFinalRound
                  ? 'border-rose-300/90 bg-[linear-gradient(135deg,rgba(110,16,44,0.96)_0%,rgba(24,10,20,0.97)_55%,rgba(104,42,12,0.95)_100%)]'
                  : 'border-amber-300/85 bg-[linear-gradient(135deg,rgba(98,44,12,0.96)_0%,rgba(22,16,14,0.97)_55%,rgba(92,20,38,0.94)_100%)]'
              }`}
            >
              <div className="inline-flex items-center gap-2 text-base sm:text-lg font-black tracking-wide text-amber-50">
                {callout.isFinalRound ? (
                  <Flame className="w-5 h-5 text-rose-300 shrink-0" />
                ) : (
                  <Hourglass className="w-4.5 h-4.5 text-amber-300 shrink-0" />
                )}
                <span>{callout.headline}</span>
              </div>
              <p className="mt-1 text-xs text-slate-200/95 leading-relaxed">{callout.subtitle}</p>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {calloutPortal}
      <div className="px-4 pt-2 shrink-0">
        <div
          role="status"
          aria-live="polite"
          data-endgame-warning={warning.tier}
          className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-1.5 rounded-xl border ${bannerTone}`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${badgeTone}`}
            >
              {isFinal ? (
                <Flame className="w-3 h-3 text-rose-200" />
              ) : (
                <Hourglass className="w-3 h-3 text-amber-200" />
              )}
              {warning.badgeLabel}
            </span>
            <span className="text-xs font-extrabold tracking-wide truncate">
              {warning.headline}
            </span>
          </div>
          <span className="text-[11px] opacity-90 truncate">{warning.detail}</span>
        </div>
      </div>
    </>
  );
});

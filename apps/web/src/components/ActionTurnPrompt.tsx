import {
  ArrowDown,
  BellRing,
  CheckCircle2,
  Clock,
  Eye,
  Maximize2,
  Sparkles,
} from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ActionTurnPromptState } from '../utils/actionTurnPrompt';
import { playActionYourTurnChime } from '../utils/vfxSound';

export interface ActionTurnPromptProps {
  prompt: ActionTurnPromptState;
  isOnlineMatch: boolean;
  isSpectator: boolean;
  soundEnabled: boolean;
  /** 热座隐私遮罩开启期间暂缓触发入场浮层与铃声，解锁后再提醒 */
  isPrivacyShieldOpen: boolean;
  /** 新手教学聚光灯激活时跳过居中大号浮层，避免与教学卡片视觉叠加 */
  suppressCallout?: boolean;
  /** 状态版本号：轮到本人行动后一旦执行任意操作，立即收起尚未淡出的居中浮层 */
  stateVersion: number;
  /** 当前中断弹窗是否已收起至右侧观察战局 */
  isInterruptMinimized?: boolean;
  onExpandInterrupt?: () => void;
  /** 本回合季节骰/晶化尚未使用的快捷提示开关 */
  canDieStar?: boolean;
  canDieDraw?: boolean;
  canTransmute?: boolean;
  /** 当季徽章配色类（来自 SEASON_LABELS[season].badgeClass） */
  seasonBadgeClass: string;
}

/**
 * 个人行动回合（PLAYER_TURN）与轮末结算（ROUND_END）多层醒目行动提示组件：
 * 1. 战场顶部常驻高对比状态横幅（轮到你行动 / 需你响应中断 vs 即将轮到 / 等待他人 / 已完成）；
 * 2. 轮到本人行动时通过 Portal 弹出全程 pointer-events-none 的居中大号浮层与屏幕边缘金辉；
 * 3. 程序化 Web Audio 唤醒提示音（常规三音、末位行动四音、跨回合中断急醒音）；
 * 4. 联机对局自动更新浏览器标签页标题，切屏时也能第一时间感知。
 */
export const ActionTurnPrompt = memo(function ActionTurnPrompt({
  prompt,
  isOnlineMatch,
  isSpectator,
  soundEnabled,
  isPrivacyShieldOpen,
  suppressCallout = false,
  stateVersion,
  isInterruptMinimized = false,
  onExpandInterrupt,
  canDieStar = false,
  canDieDraw = false,
  canTransmute = false,
  seasonBadgeClass,
}: ActionTurnPromptProps) {
  const [turnCallout, setTurnCallout] = useState<{
    key: number;
    headline: string;
    subtitle: string;
    roundTag: string;
    rankTag: string | null;
    variant: 'amber' | 'urgent';
  } | null>(null);
  const [edgeFlash, setEdgeFlash] = useState<{
    key: number;
    variant: 'amber' | 'urgent' | 'interrupt';
  } | null>(null);

  const alertSeqRef = useRef(0);
  const lastAnnouncedStepKeyRef = useRef<string | null>(null);
  const calloutStartVersionRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  // 轮到本人开始行动或收到跨回合强制中断时，触发居中大号入场提示 / 边缘辉光 / 唤醒音效
  useEffect(() => {
    if (
      prompt.mode === 'WAITING_TURN' ||
      prompt.mode === 'ROUND_END' ||
      prompt.mode === 'INACTIVE'
    ) {
      setTurnCallout(null);
      setEdgeFlash(null);
      calloutStartVersionRef.current = null;
      lastAnnouncedStepKeyRef.current = null;
      return;
    }

    if (!prompt.shouldPlayAlert || !prompt.stepKey) {
      // 例如进入本回合自发中断 MY_TURN_INTERRUPT 或等待他人中断 WAITING_INTERRUPT：
      // 收起可能仍在淡出的居中大浮层，但不重置 stepKey，避免回到自己回合时重复播音弹窗
      setTurnCallout(null);
      calloutStartVersionRef.current = null;
      return;
    }

    if (isPrivacyShieldOpen) return;

    if (lastAnnouncedStepKeyRef.current === prompt.stepKey) return;
    lastAnnouncedStepKeyRef.current = prompt.stepKey;

    const seq = ++alertSeqRef.current;

    const flashVariant: 'amber' | 'urgent' | 'interrupt' = prompt.isMyCrossTurnInterrupt
      ? 'interrupt'
      : prompt.isLastActorInRound
        ? 'urgent'
        : 'amber';

    setEdgeFlash({ key: seq, variant: flashVariant });
    scheduleTimer(() => {
      setEdgeFlash((curr) => (curr && curr.key === seq ? null : curr));
    }, 1450);

    if (prompt.shouldShowCallout && !suppressCallout) {
      calloutStartVersionRef.current = stateVersion;
      const rankTag =
        prompt.viewerRank !== null && prompt.totalPlayers > 1
          ? prompt.viewerRank === 1
            ? `本轮先手 · 第 1/${prompt.totalPlayers} 位`
            : prompt.isLastActorInRound
              ? `末位行动 · 第 ${prompt.viewerRank}/${prompt.totalPlayers} 位`
              : `第 ${prompt.viewerRank}/${prompt.totalPlayers} 位`
          : null;

      setTurnCallout({
        key: seq,
        headline: prompt.actionHeadline,
        subtitle: prompt.subtitle,
        roundTag: prompt.roundTag,
        rankTag,
        variant: prompt.isLastActorInRound ? 'urgent' : 'amber',
      });

      scheduleTimer(() => {
        setTurnCallout((curr) => (curr && curr.key === seq ? null : curr));
      }, 2650);
    }

    const soundVariant = prompt.isMyCrossTurnInterrupt
      ? 'interrupt'
      : prompt.isLastActorInRound
        ? 'last_turn'
        : 'turn';

    scheduleTimer(() => {
      playActionYourTurnChime(soundEnabled, soundVariant);
    }, 100);
  }, [
    prompt.mode,
    prompt.shouldPlayAlert,
    prompt.shouldShowCallout,
    prompt.stepKey,
    prompt.isMyCrossTurnInterrupt,
    prompt.isLastActorInRound,
    prompt.actionHeadline,
    prompt.subtitle,
    prompt.roundTag,
    prompt.viewerRank,
    prompt.totalPlayers,
    isPrivacyShieldOpen,
    suppressCallout,
    soundEnabled,
    stateVersion,
    scheduleTimer,
  ]);

  // 玩家在自己的行动回合开始操作后（状态版本递增），立即收起尚未淡出的大号居中浮层
  useEffect(() => {
    if (
      turnCallout &&
      calloutStartVersionRef.current !== null &&
      stateVersion !== calloutStartVersionRef.current
    ) {
      setTurnCallout(null);
      calloutStartVersionRef.current = null;
    }
  }, [stateVersion, turnCallout]);

  // 联机对局轮到本人行动或需本人响应中断时，同步更新浏览器标签页标题，切屏也能第一时间感知
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!isOnlineMatch || !prompt.isMyAction || !prompt.shortActionLabel) return;

    const baseTitle = document.title.replace(/^(?:✦|🔔)【[^】]+】/, '');
    const isUrgent = prompt.isMyCrossTurnInterrupt || prompt.isLastActorInRound;
    document.title = isUrgent
      ? `🔔【${prompt.shortActionLabel}】${baseTitle}`
      : `✦【${prompt.shortActionLabel}】${baseTitle}`;

    return () => {
      document.title = baseTitle;
    };
  }, [
    isOnlineMatch,
    prompt.isMyAction,
    prompt.isMyCrossTurnInterrupt,
    prompt.isLastActorInRound,
    prompt.shortActionLabel,
  ]);

  if (prompt.mode === 'INACTIVE') {
    return null;
  }

  const portalOverlay =
    (edgeFlash || turnCallout) && typeof document !== 'undefined'
      ? createPortal(
          <>
            {edgeFlash && (
              <div
                key={`action-edge-${edgeFlash.key}`}
                aria-hidden="true"
                className="draft-turn-edge-flash pointer-events-none fixed inset-0 z-[64]"
                style={{
                  background:
                    edgeFlash.variant === 'interrupt'
                      ? 'radial-gradient(ellipse 85% 75% at 50% 50%, rgba(2,6,23,0) 52%, rgba(251,146,60,0.32) 100%)'
                      : edgeFlash.variant === 'urgent'
                        ? 'radial-gradient(ellipse 85% 75% at 50% 50%, rgba(2,6,23,0) 54%, rgba(251,146,60,0.28) 100%)'
                        : 'radial-gradient(ellipse 85% 75% at 50% 50%, rgba(2,6,23,0) 56%, rgba(251,191,36,0.24) 100%)',
                }}
              />
            )}
            {turnCallout && (
              <div
                key={`action-callout-${turnCallout.key}`}
                aria-live="assertive"
                className="pointer-events-none fixed inset-x-0 top-20 sm:top-24 z-[65] flex justify-center px-4"
              >
                <div
                  className={`draft-turn-callout relative overflow-hidden min-w-[300px] sm:min-w-[430px] max-w-[92vw] rounded-3xl border-2 px-7 py-5 text-center ${
                    turnCallout.variant === 'urgent'
                      ? 'border-orange-300/95 bg-gradient-to-b from-slate-950/98 via-amber-950/96 to-slate-950/98 shadow-[0_0_58px_rgba(251,146,60,0.52),0_22px_48px_rgba(2,6,23,0.88)]'
                      : 'border-amber-300/95 bg-gradient-to-b from-slate-950/98 via-amber-950/95 to-slate-950/98 shadow-[0_0_54px_rgba(251,191,36,0.46),0_22px_48px_rgba(2,6,23,0.88)]'
                  }`}
                >
                  <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-400/20 border border-amber-300/55 text-amber-200 mb-2">
                    <BellRing className="w-3.5 h-3.5" />
                    <span>{turnCallout.roundTag}</span>
                    {turnCallout.rankTag && (
                      <>
                        <span className="opacity-60">·</span>
                        <span>{turnCallout.rankTag}</span>
                      </>
                    )}
                  </div>
                  <div className="text-2xl sm:text-3xl font-black tracking-wide bg-clip-text text-transparent bg-gradient-to-r from-amber-100 via-yellow-200 to-orange-300">
                    {turnCallout.headline}
                  </div>
                  <div className="mt-1.5 text-xs sm:text-sm font-semibold text-amber-100/90">
                    {turnCallout.subtitle}
                  </div>
                </div>
              </div>
            )}
          </>,
          document.body,
        )
      : null;

  const showActiveBanner =
    prompt.mode === 'MY_TURN' ||
    prompt.mode === 'MY_TURN_INTERRUPT' ||
    prompt.mode === 'MY_INTERRUPT';

  const isUrgentBanner = prompt.isMyCrossTurnInterrupt || prompt.isLastActorInRound;

  return (
    <>
      {portalOverlay}
      <div className="px-4 pt-3 shrink-0">
        {showActiveBanner ? (
          <div
            role="status"
            aria-live="polite"
            className={`relative rounded-2xl border-2 px-4 py-2 sm:px-4.5 sm:py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors duration-300 ${
              isUrgentBanner
                ? 'border-orange-300/95 bg-gradient-to-r from-amber-500/28 via-orange-500/22 to-rose-500/24 draft-turn-beacon'
                : 'border-amber-300/95 bg-gradient-to-r from-amber-500/24 via-yellow-500/14 to-orange-500/22 draft-turn-beacon'
            }`}
          >
            {/* 斜向星辉扫光（独立裁剪层，避免外层 overflow-hidden 截断零重绘外光环） */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]"
            >
              <div className="draft-turn-shimmer absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-amber-200/20 to-transparent" />
            </div>

            <div className="relative flex items-center gap-3 min-w-0">
              <div
                className={`relative shrink-0 w-9 h-9 rounded-xl border flex items-center justify-center shadow-lg ${
                  isUrgentBanner
                    ? 'bg-orange-400/25 border-orange-200/85 text-orange-100'
                    : 'bg-amber-400/25 border-amber-200/85 text-amber-100'
                }`}
              >
                {prompt.mode === 'MY_TURN_INTERRUPT' ? (
                  <Sparkles className="w-4.5 h-4.5" />
                ) : (
                  <BellRing className="w-4.5 h-4.5" />
                )}
                <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-90" />
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-amber-300 ring-2 ring-slate-950" />
                </span>
              </div>

              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base sm:text-xl font-black tracking-wide text-amber-50 drop-shadow-[0_1px_10px_rgba(251,191,36,0.5)]">
                    {prompt.actionHeadline}
                  </h2>

                  {prompt.isMyCrossTurnInterrupt ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-gradient-to-r from-orange-400 to-amber-300 text-slate-950 shadow-md animate-pulse">
                      <Sparkles className="w-3 h-3" />
                      强制响应
                    </span>
                  ) : prompt.isLastActorInRound ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-black bg-gradient-to-r from-orange-400 to-amber-300 text-slate-950 shadow-md animate-pulse">
                      <Clock className="w-3 h-3" />
                      末位行动 · 结束后推进时间骰
                    </span>
                  ) : prompt.viewerRank !== null && prompt.totalPlayers > 1 ? (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-slate-950/60 border border-amber-200/50 text-amber-100">
                      {prompt.viewerRank === 1
                        ? `本轮先手 (1/${prompt.totalPlayers})`
                        : `第 ${prompt.viewerRank}/${prompt.totalPlayers} 位`}
                    </span>
                  ) : null}

                  {prompt.mode === 'MY_TURN' && (canDieStar || canDieDraw || canTransmute) && (
                    <div className="hidden xl:inline-flex items-center gap-1">
                      {canDieStar && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-yellow-400/20 border border-yellow-300/60 text-yellow-100">
                          ★ 召唤+1 可用
                        </span>
                      )}
                      {canDieDraw && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-violet-400/25 border border-violet-300/60 text-violet-100">
                          🃏 骰面抽牌可用
                        </span>
                      )}
                      {canTransmute && (
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-fuchsia-400/25 border border-fuchsia-300/60 text-fuchsia-100">
                          ◯ 本回合可晶化
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-amber-100/90 font-medium leading-snug truncate sm:whitespace-normal">
                  {prompt.subtitle}
                </p>
              </div>
            </div>

            <div className="relative flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
              <span
                className={`hidden md:inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${seasonBadgeClass}`}
              >
                {prompt.roundTag}
              </span>
              {(prompt.mode === 'MY_INTERRUPT' || prompt.mode === 'MY_TURN_INTERRUPT') &&
              isInterruptMinimized &&
              onExpandInterrupt ? (
                <button
                  type="button"
                  onClick={onExpandInterrupt}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-300 text-slate-950 shadow-md shadow-amber-500/30 hover:brightness-110 cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  展开当前决策
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-black bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-300 text-slate-950 shadow-md shadow-amber-500/30">
                  {prompt.mode === 'MY_TURN' ? (
                    <>
                      <ArrowDown className="w-3.5 h-3.5 animate-bounce" />
                      在下方控制台行动
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      请完成弹窗响应
                    </>
                  )}
                </span>
              )}
            </div>
          </div>
        ) : (
          <div
            role="status"
            aria-live="polite"
            className={`rounded-2xl border px-4 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors duration-300 ${
              prompt.mode === 'WAITING_INTERRUPT'
                ? 'border-indigo-400/45 bg-indigo-950/45'
                : prompt.isViewerDoneThisRound
                  ? 'border-emerald-400/40 bg-emerald-950/30'
                  : 'border-slate-700/75 bg-slate-900/75'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`shrink-0 w-8 h-8 rounded-xl border flex items-center justify-center ${
                  prompt.mode === 'WAITING_INTERRUPT'
                    ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-200'
                    : prompt.isViewerDoneThisRound
                      ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                      : 'border-slate-600/80 bg-slate-800/80 text-slate-300'
                }`}
              >
                {prompt.mode === 'WAITING_INTERRUPT' ? (
                  <Sparkles className="w-4 h-4 animate-pulse" />
                ) : prompt.isViewerDoneThisRound ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <Clock className="w-4 h-4" />
                )}
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-100 tracking-tight truncate">
                    {prompt.actionHeadline}
                  </h2>
                  {prompt.isViewerUpNext && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/20 border border-sky-400/50 text-sky-200 animate-pulse">
                      下一位轮到你
                    </span>
                  )}
                  {isSpectator && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-950/70 border border-sky-400/40 text-sky-200">
                      <Eye className="w-3 h-3" />
                      观战中
                    </span>
                  )}
                </div>
                <p className="text-[11px] sm:text-xs text-slate-300/85 truncate">
                  {prompt.subtitle}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              <span
                className={`hidden md:inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${seasonBadgeClass}`}
              >
                {prompt.roundTag}
              </span>
              {!isSpectator && prompt.viewerRank !== null && prompt.totalPlayers > 1 && (
                <span className="px-2 py-0.5 rounded-full bg-slate-950/65 border border-slate-700/80 text-[11px] font-semibold text-slate-300">
                  你的顺位 #{prompt.viewerRank}/{prompt.totalPlayers}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
});

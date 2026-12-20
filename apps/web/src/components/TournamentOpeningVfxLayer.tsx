import type { CardInstance } from '@seasons/engine';
import type { PlayerCount, Season } from '@seasons/game-data';
import { BookOpen, Lock, Sparkles, Wand2 } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SEASON_LABELS } from '../data/cardTexts';
import {
  playCardDealFlutter,
  playCardFlipReveal,
  playCardHandLand,
} from '../utils/cardSound';
import {
  OPENING_CURTAIN_PHASE_MS,
  OPENING_HAND_DEAL_START_MS,
  OPENING_LIBRARY_SPARK_START_MS,
  OPENING_TOTAL_DURATION_MS,
  buildOpeningParticles,
  type TournamentOpeningPayload,
} from '../utils/tournamentOpeningVfx';
import { createAnchorTracker, subscribeVfxFrame } from '../utils/vfxRuntime';
import { playLibrarySealLand, playTournamentOpeningSound } from '../utils/vfxSound';
import { CardBackView } from './CardBackView';
import { PowerCard } from './PowerCard';

interface TournamentOpeningVfxLayerProps {
  opening: TournamentOpeningPayload | null;
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  soundEnabled: boolean;
  onCurtainOpen: (openingId: string) => void;
  onHandCardLand: (cardInstanceId: string) => void;
  onLibrarySealed: (year: 2 | 3) => void;
  onComplete: (openingId: string) => void;
}

const HAND_CARD_W = 156;
const HAND_CARD_H = 170;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function easeOutBack(t: number): number {
  const c1 = 1.12;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

function quadBezier(p0: number, p1: number, p2: number, t: number): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

interface OpeningHandCardFlightProps {
  card: CardInstance;
  index: number;
  total: number;
  season: Season;
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  delayMs: number;
  soundEnabled: boolean;
  onLand: (cardInstanceId: string) => void;
}

/** 初始手牌从中央启幕法阵扇形飞出、3D 翻面揭晓并精准落入底部手牌槽 */
const OpeningHandCardFlight = memo(function OpeningHandCardFlight({
  card,
  index,
  total,
  season,
  playerCount,
  useBgaBalanceErrata,
  delayMs,
  soundEnabled,
  onLand,
}: OpeningHandCardFlightProps) {
  const moveRef = useRef<HTMLDivElement | null>(null);
  const flipRef = useRef<HTMLDivElement | null>(null);
  const auraRef = useRef<HTMLDivElement | null>(null);
  const glintRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [done, setDone] = useState(false);

  const onLandRef = useRef(onLand);
  onLandRef.current = onLand;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const isHiddenSpectatorCard = card.cardId <= 0;

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let cancelled = false;
    let landed = false;
    let flipSoundPlayed = false;
    const tracker = createAnchorTracker();
    let lastEndCenter: { x: number; y: number } | null = null;

    const finish = () => {
      if (landed) return;
      landed = true;
      setDone(true);
      playCardHandLand(soundEnabledRef.current);
      onLandRef.current(card.instanceId);
    };

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;

      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const centeredIdx = index - (total - 1) / 2;
      const startCenter = {
        x: winW * 0.5 + centeredIdx * 42,
        y: winH * 0.44 + Math.abs(centeredIdx) * 10,
      };
      const selector = `[data-hand-card-id="${card.instanceId}"]`;

      const measureEndCenter = (): { x: number; y: number } => {
        const rect = tracker.getRect(selector);
        if (rect) {
          const pt = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          lastEndCenter = pt;
          return pt;
        }
        if (lastEndCenter) return lastEndCenter;
        return {
          x: winW * 0.52 + centeredIdx * 166,
          y: winH - 110,
        };
      };

      playCardDealFlutter(soundEnabledRef.current, index);
      setVisible(true);

      const duration = 580;
      const startTime = performance.now();

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const p = easeOutCubic(rawT);
        const endCenter = measureEndCenter();

        const ctrlX = lerp(startCenter.x, endCenter.x, 0.45) + centeredIdx * 54;
        const ctrlY = Math.min(startCenter.y, endCenter.y) - 68;
        const x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
        const y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);

        const scale =
          rawT < 0.35
            ? lerp(0.76, 1.03, easeOutCubic(rawT / 0.35))
            : lerp(1.03, 1.0, Math.min(1, easeOutBack((rawT - 0.35) / 0.65)));
        const rotZ = lerp(centeredIdx * 9, 0, p);

        let rotY = 180;
        let glintOpacity = 0;
        if (!isHiddenSpectatorCard) {
          const flipT = clamp01((rawT - 0.16) / 0.54);
          rotY = lerp(180, 0, easeInOutCubic(flipT));
          if (flipT >= 0.48 && !flipSoundPlayed) {
            flipSoundPlayed = true;
            if (index === 0 || index === total - 1) {
              playCardFlipReveal(soundEnabledRef.current, index);
            }
          }
          glintOpacity = Math.max(0, 1 - Math.abs(flipT - 0.5) * 4.2) * 0.9;
        }

        const auraOpacity = Math.sin(p * Math.PI) * 0.72;
        const opacity = rawT < 0.08 ? rawT / 0.08 : 1;

        if (moveRef.current) {
          moveRef.current.style.transform = `translate3d(${x - HAND_CARD_W / 2}px, ${y - HAND_CARD_H / 2}px, 0) scale(${scale}) rotate(${rotZ}deg)`;
          moveRef.current.style.opacity = String(opacity);
        }
        if (flipRef.current) {
          flipRef.current.style.transform = `rotateY(${rotY}deg)`;
        }
        if (auraRef.current) {
          auraRef.current.style.opacity = String(auraOpacity);
        }
        if (glintRef.current) {
          glintRef.current.style.opacity = String(glintOpacity);
        }

        if (rawT < 1) return;

        unsubscribeFrame?.();
        unsubscribeFrame = null;
        finish();
      };

      startRafId = window.requestAnimationFrame((t0) => {
        tick(t0);
        if (!cancelled && !landed) {
          unsubscribeFrame = subscribeVfxFrame(tick);
        }
      });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
    };
  }, [card.instanceId, index, total, delayMs, isHiddenSpectatorCard]);

  if (done) return null;

  return (
    <div
      ref={moveRef}
      className="fixed top-0 left-0 pointer-events-none will-change-transform"
      style={{
        width: HAND_CARD_W,
        height: HAND_CARD_H,
        perspective: 1100,
        opacity: visible ? 1 : 0,
        zIndex: 76 + index,
      }}
    >
      {/* 暖金飞行光晕 */}
      <div
        ref={auraRef}
        className="pointer-events-none absolute -inset-5 rounded-3xl"
        style={{
          opacity: 0,
          background:
            'radial-gradient(circle, rgba(251, 191, 36, 0.55) 0%, rgba(245, 158, 11, 0.18) 54%, transparent 76%)',
        }}
      />

      {/* 3D 双面翻牌载体 */}
      <div
        ref={flipRef}
        className="relative w-full h-full will-change-transform"
        style={{
          transformStyle: 'preserve-3d',
          transform: 'rotateY(180deg)',
        }}
      >
        {/* 正面 */}
        <div
          className="absolute inset-0 rounded-xl shadow-[0_18px_42px_rgba(0,0,0,0.75)]"
          style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
        >
          {!isHiddenSpectatorCard && (
            <PowerCard
              cardId={card.cardId}
              instance={card}
              playerCount={playerCount}
              useBgaBalanceErrata={useBgaBalanceErrata}
              variant="hand"
              disableHoverInspector
            />
          )}
        </div>

        {/* 背面 */}
        <div
          className="absolute inset-0 rounded-xl overflow-hidden shadow-[0_18px_42px_rgba(0,0,0,0.75)]"
          style={{
            transform: 'rotateY(180deg)',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
        >
          <CardBackView season={season} />
        </div>

        {/* 翻面瞬间星辉高光 */}
        <div
          ref={glintRef}
          className="pointer-events-none absolute inset-0 rounded-xl"
          style={{
            opacity: 0,
            background:
              'linear-gradient(120deg, transparent 15%, rgba(254, 243, 199, 0.82) 50%, transparent 85%)',
          }}
        />
      </div>
    </div>
  );
});

interface OpeningLibraryOrbFlightProps {
  year: 2 | 3;
  count: number;
  delayMs: number;
  soundEnabled: boolean;
  onLand: (year: 2 | 3) => void;
}

/** 藏书 II / III 封缄星徽从中央弧线落入底部对应藏书扣 */
const OpeningLibraryOrbFlight = memo(function OpeningLibraryOrbFlight({
  year,
  count,
  delayMs,
  soundEnabled,
  onLand,
}: OpeningLibraryOrbFlightProps) {
  const orbRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [done, setDone] = useState(false);

  const onLandRef = useRef(onLand);
  onLandRef.current = onLand;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    if (count <= 0) return;

    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let cancelled = false;
    let landed = false;
    const tracker = createAnchorTracker();
    let lastEndCenter: { x: number; y: number } | null = null;

    const finish = () => {
      if (landed) return;
      landed = true;
      setDone(true);
      playLibrarySealLand(soundEnabledRef.current, year);
      onLandRef.current(year);
    };

    const delayTimer = window.setTimeout(() => {
      if (cancelled) return;

      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const startCenter = {
        x: winW * 0.5 + (year === 2 ? 0 : 128),
        y: winH * 0.38,
      };
      const selector = `[data-library-btn="${year}"]`;

      const measureEndCenter = (): { x: number; y: number } => {
        const rect = tracker.getRect(selector);
        if (rect) {
          const pt = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
          lastEndCenter = pt;
          return pt;
        }
        if (lastEndCenter) return lastEndCenter;
        return {
          x: winW * (year === 2 ? 0.58 : 0.65),
          y: winH - 235,
        };
      };

      setVisible(true);
      const duration = 480;
      const startTime = performance.now();

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const p = easeOutCubic(rawT);
        const endCenter = measureEndCenter();

        const ctrlX = lerp(startCenter.x, endCenter.x, 0.52) + (year === 2 ? 52 : 98);
        const ctrlY = Math.min(startCenter.y, endCenter.y) - 46;
        const x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
        const y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);

        const scale = rawT < 0.72 ? lerp(0.95, 1.12, Math.sin((rawT / 0.72) * Math.PI)) : lerp(1.0, 0.42, (rawT - 0.72) / 0.28);
        const opacity = rawT < 0.1 ? rawT / 0.1 : rawT > 0.84 ? (1 - rawT) / 0.16 : 1;

        if (orbRef.current) {
          orbRef.current.style.transform = `translate3d(${x - 26}px, ${y - 16}px, 0) scale(${scale})`;
          orbRef.current.style.opacity = String(opacity);
        }

        if (rawT < 1) return;

        unsubscribeFrame?.();
        unsubscribeFrame = null;
        finish();
      };

      startRafId = window.requestAnimationFrame((t0) => {
        tick(t0);
        if (!cancelled && !landed) {
          unsubscribeFrame = subscribeVfxFrame(tick);
        }
      });
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
    };
  }, [year, count, delayMs]);

  if (count <= 0 || done) return null;

  const isYear2 = year === 2;
  return (
    <div
      ref={orbRef}
      className="fixed top-0 left-0 pointer-events-none will-change-transform z-[75]"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <div
        className={`relative flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-extrabold whitespace-nowrap shadow-xl ${
          isYear2
            ? 'bg-sky-950/95 border-sky-300/90 text-sky-100 shadow-[0_0_24px_rgba(56,189,248,0.75)]'
            : 'bg-violet-950/95 border-violet-300/90 text-violet-100 shadow-[0_0_24px_rgba(167,139,250,0.75)]'
        }`}
      >
        <Lock className="w-3 h-3" />
        <span>藏书 {isYear2 ? 'II' : 'III'}</span>
      </div>
    </div>
  );
});

/** 旋转奥术星盘底纹 SVG */
function ArcaneAstrolabeSvg() {
  return (
    <svg
      width="320"
      height="320"
      viewBox="0 0 320 320"
      fill="none"
      aria-hidden="true"
      className="opening-astrolabe-spin pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 opacity-40"
    >
      <circle cx="160" cy="160" r="148" stroke="rgba(251, 191, 36, 0.42)" strokeWidth="1.2" strokeDasharray="6 6" />
      <circle cx="160" cy="160" r="126" stroke="rgba(125, 211, 252, 0.32)" strokeWidth="1" />
      <circle cx="160" cy="160" r="96" stroke="rgba(251, 191, 36, 0.25)" strokeWidth="1" strokeDasharray="3 8" />
      {/* 四象限星芒刻度 */}
      {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
        <g key={deg} transform={`rotate(${deg} 160 160)`}>
          <line x1="160" y1="12" x2="160" y2="26" stroke="rgba(253, 224, 71, 0.6)" strokeWidth="1.5" />
          <polygon points="160,28 163.5,35 160,42 156.5,35" fill="rgba(253, 224, 71, 0.55)" />
        </g>
      ))}
      {/* 内八角星轨 */}
      <polygon
        points="160,46 192,128 274,160 192,192 160,274 128,192 46,160 128,128"
        stroke="rgba(251, 191, 36, 0.24)"
        strokeWidth="1"
        fill="none"
      />
    </svg>
  );
}

export const TournamentOpeningVfxLayer = memo(function TournamentOpeningVfxLayer({
  opening,
  playerCount,
  useBgaBalanceErrata,
  soundEnabled,
  onCurtainOpen,
  onHandCardLand,
  onLibrarySealed,
  onComplete,
}: TournamentOpeningVfxLayerProps) {
  const [curtainInteractive, setCurtainInteractive] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);

  const onCurtainOpenRef = useRef(onCurtainOpen);
  onCurtainOpenRef.current = onCurtainOpen;
  const onHandCardLandRef = useRef(onHandCardLand);
  onHandCardLandRef.current = onHandCardLand;
  const onLibrarySealedRef = useRef(onLibrarySealed);
  onLibrarySealedRef.current = onLibrarySealed;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const openingId = opening?.id ?? null;

  const handleSkip = useCallback(() => {
    if (!opening) return;
    setCurtainInteractive(false);
    for (const card of opening.handCards) {
      onHandCardLandRef.current(card.instanceId);
    }
    if (opening.year2Count > 0) onLibrarySealedRef.current(2);
    if (opening.year3Count > 0) onLibrarySealedRef.current(3);
    onCurtainOpenRef.current(opening.id);
    onCompleteRef.current(opening.id);
  }, [opening]);

  useEffect(() => {
    if (!opening) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReducedMotion(prefersReduced);

    if (prefersReduced) {
      setCurtainInteractive(false);
      for (const card of opening.handCards) {
        onHandCardLandRef.current(card.instanceId);
      }
      onCurtainOpenRef.current(opening.id);
      const timer = window.setTimeout(() => {
        onCompleteRef.current(opening.id);
      }, 680);
      return () => window.clearTimeout(timer);
    }

    setCurtainInteractive(true);
    playTournamentOpeningSound(soundEnabled);

    const curtainTimer = window.setTimeout(() => {
      setCurtainInteractive(false);
      onCurtainOpenRef.current(opening.id);
    }, OPENING_CURTAIN_PHASE_MS);

    const completeTimer = window.setTimeout(() => {
      for (const card of opening.handCards) {
        onHandCardLandRef.current(card.instanceId);
      }
      onCompleteRef.current(opening.id);
    }, OPENING_TOTAL_DURATION_MS);

    return () => {
      window.clearTimeout(curtainTimer);
      window.clearTimeout(completeTimer);
    };
  }, [opening, soundEnabled]);

  // 允许在帷幕阶段按 Space / Enter / Escape 秒跳，绝不拖泥带水
  useEffect(() => {
    if (!openingId || !curtainInteractive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        handleSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openingId, curtainInteractive, handleSkip]);

  const particles = useMemo(() => {
    if (!opening) return [];
    const nonce = opening.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    return buildOpeningParticles(nonce, 20);
  }, [opening]);

  if (!opening) return null;

  const seasonMeta = SEASON_LABELS[opening.season];
  const totalDurationMs = reducedMotion ? 680 : OPENING_TOTAL_DURATION_MS;

  return (
    <div
      key={opening.id}
      aria-live="polite"
      aria-atomic="true"
      onClick={curtainInteractive ? handleSkip : undefined}
      className={`fixed inset-0 z-[72] overflow-hidden select-none ${
        curtainInteractive ? 'pointer-events-auto cursor-pointer' : 'pointer-events-none'
      }`}
      style={
        {
          contain: 'layout style',
          '--opening-duration': `${totalDurationMs}ms`,
        } as React.CSSProperties
      }
    >
      {/* 1. 无缝衔接序章与战场的暗夜星辉帷幕（先柔和覆盖消除硬切，再从中央散开揭示桌面） */}
      <div
        aria-hidden="true"
        className="opening-veil-lifecycle absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 74% 62% at 50% 44%, rgba(30, 41, 82, 0.94) 0%, rgba(7, 11, 26, 0.96) 58%, rgba(2, 6, 23, 0.98) 100%)',
        }}
      />

      {/* 2. 四周金辉霜雾氛围边缘 */}
      <div
        aria-hidden="true"
        className="opening-edge-glow absolute inset-0"
        style={{
          boxShadow:
            'inset 0 0 110px 24px rgba(251, 191, 36, 0.2), inset 0 0 180px 36px rgba(56, 189, 248, 0.16)',
        }}
      />

      {/* 3. 星尘与霜晶绽放粒子群 */}
      {!reducedMotion && (
        <div className="opening-particles-stage absolute inset-0 pointer-events-none" aria-hidden="true">
          {particles.map((p) => {
            const glow =
              p.tone === 'gold'
                ? 'rgba(251, 191, 36, 0.65)'
                : p.tone === 'frost'
                  ? 'rgba(56, 189, 248, 0.6)'
                  : 'rgba(167, 139, 250, 0.58)';
            const core =
              p.tone === 'gold' ? '#fef08a' : p.tone === 'frost' ? '#e0f2fe' : '#ede9fe';
            return (
              <div
                key={p.id}
                className="opening-stardust absolute flex items-center justify-center rounded-full"
                style={
                  {
                    left: `${p.startX}vw`,
                    top: `${p.startY}vh`,
                    padding: 4,
                    background: `radial-gradient(circle, ${glow} 0%, transparent 72%)`,
                    animationDelay: `${p.delayMs}ms`,
                    animationDuration: `${p.durationMs}ms`,
                    '--o-dx': `${p.dx}px`,
                    '--o-dy': `${p.dy}px`,
                    '--o-rot-from': `${p.spinFrom}deg`,
                    '--o-rot-to': `${p.spinTo}deg`,
                    '--o-opacity': p.opacity,
                  } as React.CSSProperties
                }
              >
                <svg width={p.size} height={p.size} viewBox="0 0 16 16" fill="none">
                  <path
                    d="M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4L8 1Z"
                    fill={core}
                  />
                </svg>
              </div>
            );
          })}
        </div>
      )}

      {/* 4. 中央启幕法阵：三年藏书封缄印记 + 西迪特锦标赛启幕徽章 */}
      <div className="absolute inset-0 flex flex-col items-center justify-center px-4 pb-16 pointer-events-none">
        <div className="relative flex flex-col items-center max-w-[92vw]">
          {/* 扩散奥术波纹与旋转星盘 */}
          {!reducedMotion && (
            <>
              <div
                aria-hidden="true"
                className="opening-shockwave-ring absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-56 h-56 rounded-full border-2 border-amber-300/80"
              />
              <div
                aria-hidden="true"
                className="opening-shockwave-ring-secondary absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-56 h-56 rounded-full border border-sky-300/70"
              />
              <ArcaneAstrolabeSvg />
            </>
          )}

          {/* 主启幕徽章卡片 */}
          <div className="opening-crest-bloom relative flex flex-col items-center text-center px-7 sm:px-10 py-6 sm:py-7 rounded-[28px] border border-amber-300/65 bg-gradient-to-b from-slate-900/95 via-[#0f1730]/96 to-slate-950/96 backdrop-blur-md shadow-[0_24px_70px_rgba(0,0,0,0.78),0_0_52px_rgba(251,191,36,0.28)]">
            {/* 顶部信息徽标行 */}
            <div className="flex flex-wrap items-center justify-center gap-2 mb-3">
              <span
                className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${seasonMeta.badgeClass}`}
              >
                <Sparkles className="w-3 h-3" />
                第 {opening.year} 年 · {seasonMeta.zh}季启幕
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-300/55 text-amber-100 text-[11px] font-extrabold">
                <Wand2 className="w-3 h-3 text-amber-300" />
                首轮先手：{opening.firstPlayerName}
              </span>
              {opening.enchantmentNameZh && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-violet-500/20 border border-violet-300/55 text-violet-100 text-[11px] font-bold">
                  ✦ 附魔：{opening.enchantmentNameZh}
                </span>
              )}
            </div>

            {/* 主标题 */}
            <h2 className="text-2xl sm:text-4xl font-black tracking-[0.08em] bg-gradient-to-r from-amber-100 via-yellow-200 to-amber-300 bg-clip-text text-transparent drop-shadow-[0_2px_18px_rgba(251,191,36,0.35)]">
              西迪特锦标赛 · 启幕
            </h2>
            <p className="mt-1 text-[11px] font-bold tracking-[0.26em] text-sky-200/75 uppercase">
              TOURNAMENT BEGINS · YEAR I
            </p>

            {/* 三年藏书依次落印条 */}
            <div className="mt-4 grid grid-cols-3 gap-2.5 sm:gap-3 w-full max-w-md">
              {[
                {
                  year: 'I',
                  label: '第 1 年手牌',
                  count: opening.handCards.length,
                  status: '派发入手',
                  cls: 'border-amber-300/65 bg-amber-500/15 text-amber-100',
                  iconCls: 'text-amber-300',
                  delayMs: 110,
                },
                {
                  year: 'II',
                  label: '藏书 II',
                  count: opening.year2Count,
                  status: '封存待启',
                  cls: 'border-sky-300/60 bg-sky-500/15 text-sky-100',
                  iconCls: 'text-sky-300',
                  delayMs: 205,
                },
                {
                  year: 'III',
                  label: '藏书 III',
                  count: opening.year3Count,
                  status: '封存待启',
                  cls: 'border-violet-300/60 bg-violet-500/15 text-violet-100',
                  iconCls: 'text-violet-300',
                  delayMs: 300,
                },
              ].map((tome) => (
                <div
                  key={tome.year}
                  className={`opening-tome-seal flex flex-col items-center gap-0.5 px-2.5 py-2 rounded-2xl border shadow-md ${tome.cls}`}
                  style={{ animationDelay: `${tome.delayMs}ms` }}
                >
                  <div className="inline-flex items-center gap-1 text-[11px] font-extrabold whitespace-nowrap">
                    {tome.year === 'I' ? (
                      <BookOpen className={`w-3.5 h-3.5 ${tome.iconCls}`} />
                    ) : (
                      <Lock className={`w-3 h-3 ${tome.iconCls}`} />
                    )}
                    <span>{tome.label}</span>
                  </div>
                  <div className="text-[10px] font-semibold opacity-90 whitespace-nowrap">
                    {tome.count} 张 · {tome.status}
                  </div>
                </div>
              ))}
            </div>

            {/* 附注：刚揭示的个人能力标记（若有）或开局引导 */}
            <div className="mt-3.5 text-xs text-slate-300/90 max-w-md leading-relaxed">
              {opening.revealedTokenSummaryZh ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-violet-500/15 border border-violet-300/40 text-violet-100 font-semibold">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span className="truncate">{opening.revealedTokenSummaryZh}</span>
                </span>
              ) : (
                <span>
                  三年藏书已封缄就绪 · 初始手牌正派发至掌中
                  {opening.hasPoolDrawRitual ? ' · 即将开启四季骰池抽取' : ''}
                </span>
              )}
            </div>
          </div>

          {/* 帷幕阶段轻提示：随时点击跳过 */}
          {curtainInteractive && !reducedMotion && (
            <div className="mt-4 px-3 py-1 rounded-full bg-slate-950/75 border border-white/15 text-[11px] font-medium text-slate-300/85 tracking-wide">
              点击任意处或按空格跳过
            </div>
          )}
        </div>
      </div>

      {/* 5. 藏书 II / III 封缄星徽弧线落入底部藏书扣 */}
      {!reducedMotion && (
        <>
          <OpeningLibraryOrbFlight
            year={2}
            count={opening.year2Count}
            delayMs={OPENING_LIBRARY_SPARK_START_MS}
            soundEnabled={soundEnabled}
            onLand={onLibrarySealed}
          />
          <OpeningLibraryOrbFlight
            year={3}
            count={opening.year3Count}
            delayMs={OPENING_LIBRARY_SPARK_START_MS + 115}
            soundEnabled={soundEnabled}
            onLand={onLibrarySealed}
          />
        </>
      )}

      {/* 6. 第 1 年初始手牌扇形飞出、3D 翻面并落入底部手牌托盘 */}
      {!reducedMotion &&
        opening.handCards.map((card, idx) => (
          <OpeningHandCardFlight
            key={card.instanceId}
            card={card}
            index={idx}
            total={opening.handCards.length}
            season={opening.season}
            playerCount={playerCount}
            useBgaBalanceErrata={useBgaBalanceErrata}
            delayMs={OPENING_HAND_DEAL_START_MS + idx * 95}
            soundEnabled={soundEnabled}
            onLand={onHandCardLand}
          />
        ))}
    </div>
  );
});

import type { PlayerColor, Season, SeasonDie } from '@seasons/game-data';
import { useEffect, useMemo, useRef, useState } from 'react';
import { playDiePickLand } from '../utils/vfxSound';
import type { SimpleRect } from './CardDrawFlightLayer';
import { formatDieFaceCompact } from './dice3d/faceSummary';
import { SeasonDieView } from './SeasonDieView';
import type { Point2D } from './TransmuteVfxLayer';

export interface DiePickFlightItem {
  id: string;
  playerId: string;
  playerName: string;
  playerColor: PlayerColor;
  isOpponent: boolean;
  die: SeasonDie;
  /** 点击选骰前预捕获的丝绒盘内骰子坐标（缺省时自动按 data-tray-die-id 测量） */
  startRect?: SimpleRect;
  delayMs: number;
}

interface DiePickFlightLayerProps {
  flights: readonly DiePickFlightItem[];
  soundEnabled: boolean;
  onFlightLand: (flight: DiePickFlightItem) => void;
  onFlightComplete: (flight: DiePickFlightItem) => void;
}

const FLYING_DIE_BASE_PX = 112; // SeasonDieView size="md"
const CLAIM_SPARK_COUNT = 8;

const SEASON_VFX_PALETTE: Record<Season, { main: string; light: string; glow: string }> = {
  winter: { main: '#38bdf8', light: '#bae6fd', glow: 'rgba(56, 189, 248, 0.88)' },
  spring: { main: '#34d399', light: '#a7f3d0', glow: 'rgba(52, 211, 153, 0.88)' },
  summer: { main: '#fbbf24', light: '#fef08a', glow: 'rgba(251, 191, 36, 0.92)' },
  autumn: { main: '#fb7185', light: '#fecdd3', glow: 'rgba(251, 113, 133, 0.88)' },
};

const PLAYER_DOT_CLASS: Record<PlayerColor, string> = {
  blue: 'bg-sky-400',
  green: 'bg-emerald-400',
  yellow: 'bg-amber-400',
  red: 'bg-rose-400',
};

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

function quadBezier(p0: number, p1: number, p2: number, t: number): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

function queryRect(selector: string): SimpleRect | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function rectCenter(r: SimpleRect): Point2D {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

interface SingleDiePickFlightProps {
  flight: DiePickFlightItem;
  soundEnabled: boolean;
  onLand: (flight: DiePickFlightItem) => void;
  onComplete: (flight: DiePickFlightItem) => void;
}

function SingleDiePickFlight({
  flight,
  soundEnabled,
  onLand,
  onComplete,
}: SingleDiePickFlightProps) {
  const palette = SEASON_VFX_PALETTE[flight.die.season];
  const faceSummary = useMemo(
    () => formatDieFaceCompact(flight.die.faces[flight.die.currentFaceIndex]!),
    [flight.die],
  );

  const claimSparks = useMemo(
    () =>
      Array.from({ length: CLAIM_SPARK_COUNT }, (_, i) => ({
        angle: (i / CLAIM_SPARK_COUNT) * Math.PI * 2 + 0.15,
        dist: (flight.isOpponent ? 48 : 66) + (i % 2) * 18,
      })),
    [flight.isOpponent],
  );

  const dieNodeRef = useRef<HTMLDivElement | null>(null);
  const trail1Ref = useRef<HTMLDivElement | null>(null);
  const trail2Ref = useRef<HTMLDivElement | null>(null);
  const claimFlashRef = useRef<HTMLDivElement | null>(null);
  const claimRingRef = useRef<HTMLDivElement | null>(null);
  const landFlashRef = useRef<HTMLDivElement | null>(null);
  const landRingRef = useRef<HTMLDivElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);
  const sparkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [visible, setVisible] = useState(false);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onLandRef = useRef(onLand);
  onLandRef.current = onLand;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let rafId = 0;
    let delayTimer = 0;
    let cancelled = false;

    const startAnimation = () => {
      if (cancelled) return;

      const winW = window.innerWidth;
      const winH = window.innerHeight;

      const originRect: SimpleRect =
        flight.startRect ??
        queryRect(`[data-tray-die-id="${flight.die.id}"]`) ?? {
          left: winW * 0.5 - 76,
          top: winH * 0.42 - 76,
          width: 152,
          height: 152,
        };
      const origin = rectCenter(originRect);
      const startScale = Math.max(0.75, Math.min(1.42, originRect.width / FLYING_DIE_BASE_PX));

      const measureTarget = (): { center: Point2D; scale: number } => {
        const live = queryRect(`[data-player-die-anchor="${flight.playerId}"]`);
        if (live) {
          return {
            center: rectCenter(live),
            scale: Math.max(0.45, Math.min(0.8, live.width / FLYING_DIE_BASE_PX)),
          };
        }
        if (flight.isOpponent) {
          const opp = queryRect(`[data-opponent-id="${flight.playerId}"]`);
          return {
            center: opp
              ? { x: opp.left + opp.width - 44, y: opp.top + opp.height * 0.56 }
              : { x: 215, y: 185 },
            scale: 68 / FLYING_DIE_BASE_PX,
          };
        }
        return {
          center: { x: winW * 0.78, y: winH - 188 },
          scale: 68 / FLYING_DIE_BASE_PX,
        };
      };

      setVisible(true);

      const duration = flight.isOpponent ? 780 : 860;
      const landPointNorm = 0.82;
      const startTime = performance.now();
      let landed = false;

      const evalDieMotion = (
        targetCenter: Point2D,
        targetScale: number,
        moveT: number,
      ): { x: number; y: number; scale: number; rot: number } => {
        const liftX = origin.x + (flight.isOpponent ? -16 : 12);
        const liftY = origin.y - (flight.isOpponent ? 36 : 48);

        if (moveT < 0.24) {
          const p = easeOutCubic(moveT / 0.24);
          return {
            x: lerp(origin.x, liftX, p),
            y: lerp(origin.y, liftY, p),
            scale: lerp(startScale, startScale * 1.1, p),
            rot: lerp(0, flight.isOpponent ? -12 : 12, p),
          };
        }

        const p = easeInOutCubic((moveT - 0.24) / 0.76);
        const ctrlX =
          (liftX + targetCenter.x) * 0.5 + (flight.isOpponent ? -28 : 42);
        const ctrlY =
          Math.min(liftY, targetCenter.y) - (flight.isOpponent ? 76 : 92);
        return {
          x: quadBezier(liftX, ctrlX, targetCenter.x, p),
          y: quadBezier(liftY, ctrlY, targetCenter.y, p),
          scale: lerp(startScale * 1.1, targetScale, p),
          rot: lerp(flight.isOpponent ? -12 : 12, 0, p),
        };
      };

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const target = measureTarget();

        // ---------- 阶段 1 (0.00 -> 0.34)：丝绒盘原位拾取光爆 + 扩散波纹 + 迸射星屑 ----------
        if (claimFlashRef.current) {
          const fT = clamp01(rawT / 0.28);
          const alpha =
            rawT > 0.3 ? 0 : fT < 0.25 ? fT / 0.25 : 1 - (fT - 0.25) / 0.75;
          const scale = lerp(0.5, 1.75, easeOutCubic(fT));
          claimFlashRef.current.style.transform = `translate3d(${origin.x.toFixed(1)}px, ${origin.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
          claimFlashRef.current.style.opacity = (alpha * 0.85).toFixed(3);
        }

        if (claimRingRef.current) {
          const rT = clamp01(rawT / 0.36);
          const alpha = rawT > 0.38 ? 0 : (1 - rT) * 0.88;
          const scale = lerp(0.55, 1.9, easeOutCubic(rT));
          claimRingRef.current.style.transform = `translate3d(${origin.x.toFixed(1)}px, ${origin.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
          claimRingRef.current.style.opacity = alpha.toFixed(3);
        }

        claimSparks.forEach((sp, i) => {
          const node = sparkRefs.current[i];
          if (!node) return;
          const sT = clamp01(rawT / 0.36);
          if (rawT > 0.38) {
            node.style.opacity = '0';
            return;
          }
          const d = sp.dist * easeOutCubic(sT);
          const sx = origin.x + Math.cos(sp.angle) * d;
          const sy = origin.y + Math.sin(sp.angle) * d;
          const sScale = lerp(1.05, 0.2, sT);
          const sAlpha = sT < 0.2 ? sT / 0.2 : lerp(1, 0, (sT - 0.2) / 0.8);
          node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${sScale.toFixed(2)}) rotate(${(sT * 150).toFixed(0)}deg)`;
          node.style.opacity = sAlpha.toFixed(3);
        });

        // ---------- 阶段 2 (0.00 -> 0.82)：3D 季节骰凌空划弧飞向玩家骰槽 ----------
        const moveT = clamp01(rawT / landPointNorm);
        const pos = evalDieMotion(target.center, target.scale, moveT);

        if (rawT >= landPointNorm) {
          if (!landed) {
            landed = true;
            onLandRef.current(flight);
            playDiePickLand(soundEnabledRef.current, flight.isOpponent);
          }
          if (dieNodeRef.current) dieNodeRef.current.style.opacity = '0';
          if (trail1Ref.current) trail1Ref.current.style.opacity = '0';
          if (trail2Ref.current) trail2Ref.current.style.opacity = '0';
          if (captionRef.current) captionRef.current.style.opacity = '0';
        } else {
          if (dieNodeRef.current) {
            dieNodeRef.current.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pos.scale.toFixed(3)}) rotate(${pos.rot.toFixed(1)}deg)`;
            dieNodeRef.current.style.opacity = '1';
          }

          if (trail1Ref.current) {
            const p1 = evalDieMotion(target.center, target.scale, clamp01(moveT - 0.065));
            const a1 = moveT > 0.14 && moveT < 0.95 ? 0.45 : 0;
            trail1Ref.current.style.transform = `translate3d(${p1.x.toFixed(1)}px, ${p1.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(p1.scale * 0.72).toFixed(3)})`;
            trail1Ref.current.style.opacity = a1.toFixed(3);
          }

          if (trail2Ref.current) {
            const p2 = evalDieMotion(target.center, target.scale, clamp01(moveT - 0.13));
            const a2 = moveT > 0.22 && moveT < 0.92 ? 0.26 : 0;
            trail2Ref.current.style.transform = `translate3d(${p2.x.toFixed(1)}px, ${p2.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(p2.scale * 0.5).toFixed(3)})`;
            trail2Ref.current.style.opacity = a2.toFixed(3);
          }

          if (captionRef.current) {
            const capAlpha =
              moveT < 0.12
                ? moveT / 0.12
                : moveT > 0.72
                  ? lerp(1, 0, (moveT - 0.72) / 0.28)
                  : 1;
            const capX = Math.max(88, Math.min(winW - 88, pos.x));
            const capY = pos.y - (FLYING_DIE_BASE_PX * pos.scale) * 0.52 - 18;
            captionRef.current.style.transform = `translate3d(${capX.toFixed(1)}px, ${capY.toFixed(1)}px, 0) translate(-50%, -50%)`;
            captionRef.current.style.opacity = capAlpha.toFixed(3);
          }
        }

        // ---------- 阶段 3 (0.78 -> 1.00)：落槽定格光爆与锁定波纹 ----------
        if (rawT >= 0.78) {
          const lT = clamp01((rawT - 0.78) / 0.22);
          if (landFlashRef.current) {
            const fAlpha = lT < 0.3 ? lT / 0.3 : 1 - (lT - 0.3) / 0.7;
            const fScale = lerp(0.45, 1.55, easeOutCubic(lT));
            landFlashRef.current.style.transform = `translate3d(${target.center.x.toFixed(1)}px, ${target.center.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${fScale.toFixed(3)})`;
            landFlashRef.current.style.opacity = (fAlpha * 0.9).toFixed(3);
          }
          if (landRingRef.current) {
            const rAlpha = (1 - lT) * 0.92;
            const rScale = lerp(0.5, 1.85, easeOutCubic(lT));
            landRingRef.current.style.transform = `translate3d(${target.center.x.toFixed(1)}px, ${target.center.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            landRingRef.current.style.opacity = rAlpha.toFixed(3);
          }
        }

        if (rawT < 1) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          if (!landed) {
            landed = true;
            onLandRef.current(flight);
          }
          onCompleteRef.current(flight);
        }
      };

      rafId = window.requestAnimationFrame(tick);
    };

    if (flight.delayMs > 0) {
      delayTimer = window.setTimeout(() => {
        rafId = window.requestAnimationFrame(startAnimation);
      }, flight.delayMs);
    } else {
      rafId = window.requestAnimationFrame(startAnimation);
    }

    return () => {
      cancelled = true;
      if (delayTimer) window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(rafId);
    };
  }, [flight, claimSparks]);

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[67]"
      style={{ visibility: visible ? 'visible' : 'hidden' }}
    >
      {/* 丝绒盘拾取光爆与扩散环 */}
      <div
        ref={claimFlashRef}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: 116,
          height: 116,
          background: `radial-gradient(circle, rgba(255,255,255,0.92) 0%, ${palette.light}bb 34%, ${palette.main}44 64%, transparent 78%)`,
          filter: 'blur(4px)',
        }}
      />
      <div
        ref={claimRingRef}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: 108,
          height: 108,
          borderColor: palette.light,
          boxShadow: `0 0 22px ${palette.glow}`,
        }}
      />

      {/* 拾取星屑 */}
      {claimSparks.map((_, i) => (
        <div
          key={`csp-${i}`}
          ref={(el) => {
            sparkRefs.current[i] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
        >
          <div
            className="w-2 h-2 rotate-45 rounded-[2px]"
            style={{
              background: i % 2 === 0 ? '#fef08a' : palette.light,
              boxShadow: `0 0 8px ${palette.glow}`,
            }}
          />
        </div>
      ))}

      {/* 飞行流光拖尾 */}
      <div
        ref={trail2Ref}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: 56,
          height: 56,
          background: `radial-gradient(circle, ${palette.main}cc 0%, transparent 74%)`,
          filter: 'blur(6px)',
        }}
      />
      <div
        ref={trail1Ref}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: 72,
          height: 72,
          background: `radial-gradient(circle, ${palette.light}dd 0%, ${palette.main}55 55%, transparent 76%)`,
          filter: 'blur(5px)',
        }}
      />

      {/* 飞行中的真实 3D 季节骰 */}
      <div
        ref={dieNodeRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform"
        style={{
          filter: `drop-shadow(0 12px 24px rgba(0, 0, 0, 0.72)) drop-shadow(0 0 18px ${palette.glow})`,
        }}
      >
        <SeasonDieView die={flight.die} size="md" disableInspect hideHoverHint />
      </div>

      {/* 随行认领标签 */}
      <div
        ref={captionRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform"
      >
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/92 border border-amber-300/70 text-[11px] font-bold text-slate-100 shadow-2xl backdrop-blur-md whitespace-nowrap">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${PLAYER_DOT_CLASS[flight.playerColor] ?? 'bg-amber-300'}`}
          />
          <span className="text-amber-200">
            {flight.isOpponent ? `${flight.playerName} 选取` : '收入掌心'}
          </span>
          <span className="text-slate-500">·</span>
          <span>{faceSummary}</span>
        </div>
      </div>

      {/* 落槽定格光爆与冲击波环 */}
      <div
        ref={landFlashRef}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: 82,
          height: 82,
          background: `radial-gradient(circle, rgba(255,255,255,0.94) 0%, #fef08acc 34%, ${palette.main}55 64%, transparent 78%)`,
          filter: 'blur(3px)',
        }}
      />
      <div
        ref={landRingRef}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: 72,
          height: 72,
          borderColor: '#fef08a',
          boxShadow: `0 0 18px ${palette.glow}`,
        }}
      />
    </div>
  );
}

/**
 * 选骰飞入动效浮层（60fps GPU 合成）：
 * 丝绒掷骰盘拾取爆发 → 真实 3D 季节骰沿高抛弧线缩小飞入个人/对手骰槽 → 落槽定格光环与弹性入座。
 */
export function DiePickFlightLayer({
  flights,
  soundEnabled,
  onFlightLand,
  onFlightComplete,
}: DiePickFlightLayerProps) {
  if (flights.length === 0) return null;

  return (
    <>
      {flights.map((flight) => (
        <SingleDiePickFlight
          key={flight.id}
          flight={flight}
          soundEnabled={soundEnabled}
          onLand={onFlightLand}
          onComplete={onFlightComplete}
        />
      ))}
    </>
  );
}

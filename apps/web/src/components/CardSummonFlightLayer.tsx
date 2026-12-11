import type { CardInstance } from '@seasons/engine';
import type { ElementType, PlayerCount } from '@seasons/game-data';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { playCardSummonLand, playCardSummonLift } from '../utils/vfxSound';
import type { SimpleRect } from './CardDrawFlightLayer';
import { ElementIcon } from './ElementIcon';
import { PowerCard } from './PowerCard';
import type { Point2D } from './TransmuteVfxLayer';

export interface CardSummonFlightItem {
  id: string;
  playerId: string;
  playerName: string;
  isOpponent: boolean;
  cardId: number;
  cardInstanceId: string;
  instance?: CardInstance;
  category: 'ITEM' | 'FAMILIAR';
  source: 'HAND' | 'FREE_EFFECT';
  /** 预先捕获的起始屏幕矩形（手牌槽 / 浮出放大手牌 / 亮牌弹窗卡槽） */
  startRect?: SimpleRect;
  /** 本次召唤消耗的元素能量，用于播放能量注阵流光 */
  paidEnergies: ElementType[];
  /** 预先捕获的消耗能量所在储备槽坐标 */
  paidEnergySourcePoints?: Point2D[];
  /** 连续免费召唤（如圣杯套娃）时的错峰延迟 */
  delayMs: number;
}

interface CardSummonFlightLayerProps {
  flights: readonly CardSummonFlightItem[];
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  soundEnabled: boolean;
  onFlightComplete: (flight: CardSummonFlightItem) => void;
}

const CARD_W = 156;
const CARD_H = 182;
const SPARK_COUNT = 10;

const ELEMENT_GLOW: Record<ElementType, string> = {
  water: 'rgba(56, 189, 248, 0.9)',
  earth: 'rgba(52, 211, 153, 0.9)',
  fire: 'rgba(251, 146, 60, 0.92)',
  air: 'rgba(253, 224, 71, 0.9)',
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

function querySelectorRect(selector: string): SimpleRect | null {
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

interface SingleSummonFlightProps {
  flight: CardSummonFlightItem;
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  soundEnabled: boolean;
  onComplete: (flight: CardSummonFlightItem) => void;
}

function SingleSummonFlight({
  flight,
  playerCount,
  useBgaBalanceErrata,
  soundEnabled,
  onComplete,
}: SingleSummonFlightProps) {
  const isItem = flight.category === 'ITEM';
  const uid = useId();
  const circleGradId = `${uid}-circle-grad`;

  const sparks = useMemo(
    () =>
      Array.from({ length: SPARK_COUNT }, (_, i) => ({
        angle: (i / SPARK_COUNT) * Math.PI * 2 + (i % 2) * 0.14,
        dist: (flight.isOpponent ? 42 : 96) + (i % 3) * (flight.isOpponent ? 10 : 22),
      })),
    [flight.isOpponent],
  );

  const cardMoveRef = useRef<HTMLDivElement | null>(null);
  const cardTiltRef = useRef<HTMLDivElement | null>(null);
  const auraRef = useRef<HTMLDivElement | null>(null);
  const captionRef = useRef<HTMLDivElement | null>(null);
  const circleRef = useRef<HTMLDivElement | null>(null);
  const shockRingRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const energyRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sparkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [visible, setVisible] = useState(false);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let rafId = 0;
    let delayTimer = 0;
    let cancelled = false;
    let lastEndRect: SimpleRect | null = null;

    const startAnimation = () => {
      if (cancelled) return;

      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const targetSelector = `[data-inplay-card-id="${flight.cardInstanceId}"]`;

      // 确保己方新召唤战场卡可见
      if (!flight.isOpponent) {
        const targetEl = document.querySelector<HTMLElement>(targetSelector);
        targetEl?.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
      }

      // 起点矩形
      let startRect: SimpleRect;
      if (flight.isOpponent) {
        const oppRect = querySelectorRect(`[data-opponent-id="${flight.playerId}"]`);
        startRect = oppRect
          ? {
              left: oppRect.left + oppRect.width * 0.5 - CARD_W * 0.25,
              top: oppRect.top + oppRect.height * 0.35 - CARD_H * 0.25,
              width: CARD_W * 0.5,
              height: CARD_H * 0.5,
            }
          : { left: 90, top: 140, width: CARD_W * 0.5, height: CARD_H * 0.5 };
      } else if (flight.startRect) {
        startRect = flight.startRect;
      } else if (flight.source === 'FREE_EFFECT') {
        startRect = {
          left: winW * 0.5 - CARD_W / 2,
          top: winH * 0.34 - CARD_H / 2,
          width: CARD_W,
          height: CARD_H,
        };
      } else {
        startRect = {
          left: winW * 0.52 - CARD_W / 2,
          top: winH - 135 - CARD_H / 2,
          width: CARD_W,
          height: CARD_H,
        };
      }

      const startCenter = rectCenter(startRect);
      const startScale = clamp01(startRect.width / CARD_W) * 0.4 + 0.6;

      // 消耗能量的起点坐标
      const reserveRect = querySelectorRect(`[data-reserve-anchor="${flight.playerId}"]`);
      const reserveCenter: Point2D = reserveRect
        ? rectCenter(reserveRect)
        : { x: Math.min(260, winW * 0.18), y: winH - 135 };
      const energyStarts: Point2D[] = flight.paidEnergies.map((_, idx) => {
        const captured = flight.paidEnergySourcePoints?.[idx];
        if (captured) return captured;
        const spread = (idx - (flight.paidEnergies.length - 1) / 2) * 20;
        return { x: reserveCenter.x + spread, y: reserveCenter.y };
      });

      const oppPanelRect = flight.isOpponent
        ? querySelectorRect(`[data-opponent-id="${flight.playerId}"]`)
        : null;
      const oppShowcase: Point2D = oppPanelRect
        ? {
            x: Math.min(winW - 140, oppPanelRect.left + oppPanelRect.width + 114),
            y: Math.max(150, Math.min(winH - 230, oppPanelRect.top + 96)),
          }
        : { x: 380, y: 240 };

      const measureEndRect = (): SimpleRect => {
        const live = querySelectorRect(targetSelector);
        if (live) {
          lastEndRect = live;
          return live;
        }
        if (lastEndRect) return lastEndRect;
        if (flight.isOpponent && oppPanelRect) {
          return {
            left: oppPanelRect.left + 20,
            top: oppPanelRect.top + oppPanelRect.height - 76,
            width: 108,
            height: 74,
          };
        }
        const bf = querySelectorRect('[data-tutorial-target="battlefield"]');
        if (bf) {
          return {
            left: bf.left + bf.width * 0.35 - CARD_W / 2,
            top: bf.top + 88,
            width: CARD_W,
            height: CARD_H,
          };
        }
        return {
          left: winW * 0.46 - CARD_W / 2,
          top: winH * 0.38 - CARD_H / 2,
          width: CARD_W,
          height: CARD_H,
        };
      };

      playCardSummonLift(soundEnabledRef.current, isItem, flight.isOpponent);
      setVisible(true);

      const duration = flight.isOpponent ? 940 : 790;
      const startTime = performance.now();
      let landSoundPlayed = false;

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const endRect = measureEndRect();
        const endCenter = rectCenter(endRect);

        let x = startCenter.x;
        let y = startCenter.y;
        let scale = 1;
        let rotZ = 0;
        let rotX = 0;
        let cardOpacity = 1;
        let auraOpacity = 0;
        let captionOpacity = 0;
        let impactProgress = -1;

        if (!flight.isOpponent) {
          // ---------- 己方卡牌上场：腾空蓄力 → 弧线俯冲落阵 → 召唤法阵冲击 ----------
          const midLiftX = lerp(startCenter.x, endCenter.x, 0.38);
          const midLiftY = Math.min(startCenter.y, endCenter.y) - 96;

          if (rawT < 0.36) {
            const p = easeOutCubic(rawT / 0.36);
            x = lerp(startCenter.x, midLiftX, p);
            y = lerp(startCenter.y, midLiftY, p);
            scale = lerp(Math.max(0.95, startScale), 1.15, p);
            rotZ = lerp(0, -4.5, p);
            rotX = lerp(0, 15, p);
            auraOpacity = lerp(0.15, 0.92, p);
          } else if (rawT < 0.78) {
            const p = easeInOutCubic((rawT - 0.36) / 0.42);
            const ctrlX = (midLiftX + endCenter.x) * 0.5 + 24;
            const ctrlY = Math.min(midLiftY, endCenter.y) - 42;
            x = quadBezier(midLiftX, ctrlX, endCenter.x, p);
            y = quadBezier(midLiftY, ctrlY, endCenter.y, p);
            // 临近落地略微蓄势下砸
            scale = p < 0.78 ? lerp(1.15, 1.07, p / 0.78) : lerp(1.07, 0.95, (p - 0.78) / 0.22);
            rotZ = lerp(-4.5, 0, p);
            rotX = lerp(15, 0, p);
            auraOpacity = lerp(0.92, 1.0, p);
          } else {
            // 落地回弹定格 (0.78 -> 1.00)
            const p = (rawT - 0.78) / 0.22;
            x = endCenter.x;
            y = endCenter.y;
            scale = p < 0.45 ? lerp(0.95, 1.03, easeOutCubic(p / 0.45)) : lerp(1.03, 1.0, (p - 0.45) / 0.55);
            rotZ = 0;
            rotX = 0;
            auraOpacity = lerp(1.0, 0.15, p);
          }

          if (rawT >= 0.74 && !landSoundPlayed) {
            landSoundPlayed = true;
            playCardSummonLand(soundEnabledRef.current, isItem, false);
          }

          if (rawT >= 0.68) {
            impactProgress = clamp01((rawT - 0.68) / 0.32);
          }

          // 消耗元素能量注阵流光 (0.04 -> 0.72)
          flight.paidEnergies.forEach((_, idx) => {
            const node = energyRefs.current[idx];
            if (!node) return;
            const stagger = Math.min(0.1, idx * 0.035);
            const eT = clamp01((rawT - 0.03 - stagger) / 0.62);
            if (rawT < 0.03 + stagger || eT >= 1) {
              node.style.opacity = '0';
              return;
            }
            const p0 = energyStarts[idx]!;
            const p = easeInOutCubic(eT);
            const side = idx % 2 === 0 ? -1 : 1;
            const ctrlX = (p0.x + endCenter.x) * 0.5 + side * (55 + idx * 16);
            const ctrlY = Math.min(p0.y, endCenter.y) - 54;
            const ex = quadBezier(p0.x, ctrlX, endCenter.x, p);
            const ey = quadBezier(p0.y, ctrlY, endCenter.y, p);
            const eScale = eT < 0.7 ? lerp(0.85, 1.1, eT / 0.7) : lerp(1.1, 0.25, (eT - 0.7) / 0.3);
            const eOp = eT < 0.15 ? eT / 0.15 : eT > 0.8 ? lerp(1, 0, (eT - 0.8) / 0.2) : 1;
            node.style.transform = `translate3d(${ex.toFixed(1)}px, ${ey.toFixed(1)}px, 0) translate(-50%, -50%) scale(${eScale.toFixed(3)})`;
            node.style.opacity = eOp.toFixed(3);
          });
        } else {
          // ---------- 对手卡牌上场：从对手席划出高亮展示 → 优雅落入对手缩略战场 ----------
          if (rawT < 0.34) {
            const p = easeOutCubic(rawT / 0.34);
            const ctrlX = (startCenter.x + oppShowcase.x) * 0.5 + 18;
            const ctrlY = Math.min(startCenter.y, oppShowcase.y) - 48;
            x = quadBezier(startCenter.x, ctrlX, oppShowcase.x, p);
            y = quadBezier(startCenter.y, ctrlY, oppShowcase.y, p);
            scale = lerp(0.46, 0.96, p);
            rotZ = lerp(-8, 0, p);
            rotX = lerp(12, 0, p);
            auraOpacity = lerp(0.2, 0.88, p);
            captionOpacity = p > 0.45 ? (p - 0.45) / 0.55 : 0;
          } else if (rawT < 0.58) {
            const p = (rawT - 0.34) / 0.24;
            x = oppShowcase.x;
            y = oppShowcase.y - Math.sin(p * Math.PI) * 6;
            scale = 0.96 + Math.sin(p * Math.PI) * 0.04;
            auraOpacity = 0.88;
            captionOpacity = 1;
          } else {
            const p = easeInOutCubic((rawT - 0.58) / 0.42);
            const ctrlX = (oppShowcase.x + endCenter.x) * 0.5;
            const ctrlY = Math.min(oppShowcase.y, endCenter.y) - 36;
            x = quadBezier(oppShowcase.x, ctrlX, endCenter.x, p);
            y = quadBezier(oppShowcase.y, ctrlY, endCenter.y, p);
            scale = lerp(0.96, 0.46, p);
            rotZ = lerp(0, -4, p);
            auraOpacity = lerp(0.88, 0.25, p);
            captionOpacity = p < 0.25 ? 1 - p / 0.25 : 0;
            cardOpacity = p > 0.82 ? lerp(1, 0, (p - 0.82) / 0.18) : 1;
          }

          if (rawT >= 0.82 && !landSoundPlayed) {
            landSoundPlayed = true;
            playCardSummonLand(soundEnabledRef.current, isItem, true);
          }

          if (rawT >= 0.78) {
            impactProgress = clamp01((rawT - 0.78) / 0.22);
          }
        }

        // 更新卡牌主体变换
        if (cardMoveRef.current) {
          cardMoveRef.current.style.transform = `translate3d(${(x - CARD_W / 2).toFixed(1)}px, ${(
            y -
            CARD_H / 2
          ).toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotateZ(${rotZ.toFixed(2)}deg)`;
          cardMoveRef.current.style.opacity = cardOpacity.toFixed(3);
        }
        if (cardTiltRef.current) {
          cardTiltRef.current.style.transform = `rotateX(${rotX.toFixed(2)}deg)`;
        }
        if (auraRef.current) {
          auraRef.current.style.opacity = auraOpacity.toFixed(3);
        }
        if (captionRef.current) {
          captionRef.current.style.transform = `translate3d(${x.toFixed(1)}px, ${(y - CARD_H * 0.56 - 14).toFixed(1)}px, 0) translate(-50%, -100%)`;
          captionRef.current.style.opacity = captionOpacity.toFixed(3);
        }

        // 更新落阵法阵、冲击波与飞溅星屑
        if (impactProgress >= 0) {
          const ip = impactProgress;
          if (circleRef.current) {
            const cScale = lerp(0.45, 1.38, easeOutCubic(ip));
            const cOp = ip < 0.28 ? ip / 0.28 : lerp(1, 0, (ip - 0.28) / 0.72);
            circleRef.current.style.transform = `translate3d(${endCenter.x.toFixed(1)}px, ${endCenter.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${cScale.toFixed(3)}) rotate(${(ip * 75).toFixed(1)}deg)`;
            circleRef.current.style.opacity = (cOp * 0.92).toFixed(3);
          }
          if (shockRingRef.current) {
            const rScale = lerp(0.35, 1.85, easeOutCubic(ip));
            const rOp = (1 - ip) * 0.9;
            shockRingRef.current.style.transform = `translate3d(${endCenter.x.toFixed(1)}px, ${endCenter.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            shockRingRef.current.style.opacity = rOp.toFixed(3);
          }
          if (flashRef.current) {
            const fOp = ip < 0.25 ? (ip / 0.25) * 0.8 : lerp(0.8, 0, (ip - 0.25) / 0.75);
            const fScale = lerp(0.6, 1.55, easeOutCubic(ip));
            flashRef.current.style.transform = `translate3d(${endCenter.x.toFixed(1)}px, ${endCenter.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${fScale.toFixed(3)})`;
            flashRef.current.style.opacity = fOp.toFixed(3);
          }
          sparks.forEach((sp, i) => {
            const node = sparkRefs.current[i];
            if (!node) return;
            const d = sp.dist * easeOutCubic(ip);
            const sx = endCenter.x + Math.cos(sp.angle) * d;
            const sy = endCenter.y + Math.sin(sp.angle) * d;
            const sScale = lerp(1.15, 0.15, ip);
            const sOp = ip < 0.2 ? ip / 0.2 : lerp(1, 0, (ip - 0.2) / 0.8);
            node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${sScale.toFixed(2)}) rotate(${(ip * 160).toFixed(0)}deg)`;
            node.style.opacity = sOp.toFixed(3);
          });
        } else {
          if (circleRef.current) circleRef.current.style.opacity = '0';
          if (shockRingRef.current) shockRingRef.current.style.opacity = '0';
          if (flashRef.current) flashRef.current.style.opacity = '0';
        }

        if (rawT < 1) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          onCompleteRef.current(flight);
        }
      };

      rafId = window.requestAnimationFrame(tick);
    };

    if (flight.delayMs > 0) {
      delayTimer = window.setTimeout(startAnimation, flight.delayMs);
    } else {
      rafId = window.requestAnimationFrame(startAnimation);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(rafId);
    };
  }, [flight, isItem, sparks]);

  const accentStroke = isItem ? '#c084fc' : '#fb923c';
  const accentLight = isItem ? '#f5d0fe' : '#fde68a';
  const ringSize = flight.isOpponent ? 92 : 186;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[67]"
      style={{ visibility: visible ? 'visible' : 'hidden' }}
    >
      {/* 召唤落点：奥术召唤法阵（位于飞行卡牌下方） */}
      <div
        ref={circleRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform"
        style={{ width: ringSize, height: ringSize }}
      >
        <svg viewBox="0 0 180 180" className="w-full h-full overflow-visible" aria-hidden="true">
          <defs>
            <radialGradient id={circleGradId} cx="50%" cy="50%" r="50%">
              <stop
                offset="0%"
                stopColor={isItem ? 'rgba(168,85,247,0.42)' : 'rgba(251,146,60,0.44)'}
              />
              <stop
                offset="65%"
                stopColor={isItem ? 'rgba(139,92,246,0.14)' : 'rgba(245,158,11,0.14)'}
              />
              <stop offset="100%" stopColor="rgba(0,0,0,0)" />
            </radialGradient>
          </defs>
          <circle cx="90" cy="90" r="82" fill={`url(#${circleGradId})`} />
          <circle
            cx="90"
            cy="90"
            r="74"
            fill="none"
            stroke={accentStroke}
            strokeWidth="2"
            strokeDasharray="10 6"
            strokeOpacity="0.9"
          />
          <circle
            cx="90"
            cy="90"
            r="58"
            fill="none"
            stroke={accentLight}
            strokeWidth="1.2"
            strokeOpacity="0.7"
          />
          {/* 八方符文刻痕 */}
          {Array.from({ length: 8 }, (_, idx) => {
            const rad = (idx / 8) * Math.PI * 2;
            const x1 = 90 + Math.cos(rad) * 60;
            const y1 = 90 + Math.sin(rad) * 60;
            const x2 = 90 + Math.cos(rad) * 74;
            const y2 = 90 + Math.sin(rad) * 74;
            return (
              <line
                key={idx}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={accentLight}
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            );
          })}
        </svg>
      </div>

      {/* 落阵光闪与扩散波纹 */}
      <div
        ref={flashRef}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: flight.isOpponent ? 76 : 156,
          height: flight.isOpponent ? 76 : 156,
          background: isItem
            ? 'radial-gradient(circle, rgba(255,255,255,0.88) 0%, rgba(192,132,252,0.58) 38%, transparent 72%)'
            : 'radial-gradient(circle, rgba(255,255,255,0.88) 0%, rgba(251,191,36,0.6) 38%, transparent 72%)',
          filter: 'blur(6px)',
        }}
      />
      <div
        ref={shockRingRef}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: flight.isOpponent ? 76 : 148,
          height: flight.isOpponent ? 76 : 148,
          borderColor: accentLight,
          boxShadow: isItem
            ? '0 0 22px rgba(168, 85, 247, 0.75)'
            : '0 0 22px rgba(251, 146, 60, 0.78)',
        }}
      />

      {/* 消耗元素能量注阵微粒（仅己方支付能量召唤时出现） */}
      {!flight.isOpponent &&
        flight.paidEnergies.map((el, idx) => (
          <div
            key={`pay-${idx}`}
            ref={(node) => {
              energyRefs.current[idx] = node;
            }}
            className="fixed top-0 left-0 opacity-0 will-change-transform"
          >
            <div
              className="rounded-full p-0.5"
              style={{
                boxShadow: `0 0 14px 3px ${ELEMENT_GLOW[el]}`,
              }}
            >
              <ElementIcon element={el} size="sm" />
            </div>
          </div>
        ))}

      {/* 飞行中的真实力量卡牌 */}
      <div
        ref={cardMoveRef}
        className="fixed top-0 left-0 will-change-transform"
        style={{
          width: CARD_W,
          height: CARD_H,
          perspective: '1000px',
          transformOrigin: 'center center',
        }}
      >
        {/* 魔器（紫金）/ 神仆（炽金橙）卡周奥术光晕 */}
        <div
          ref={auraRef}
          className="pointer-events-none absolute -inset-3 rounded-2xl opacity-0"
          style={{
            background: isItem
              ? 'radial-gradient(circle, rgba(192,132,252,0.62) 0%, rgba(124,58,237,0.28) 52%, transparent 76%)'
              : 'radial-gradient(circle, rgba(251,191,36,0.65) 0%, rgba(249,115,22,0.32) 52%, transparent 76%)',
            filter: 'blur(9px)',
          }}
        />

        <div
          ref={cardTiltRef}
          className="relative w-full h-full will-change-transform rounded-xl shadow-[0_22px_48px_rgba(0,0,0,0.72)]"
          style={{ transformStyle: 'preserve-3d' }}
        >
          <PowerCard
            cardId={flight.cardId}
            instance={flight.instance}
            playerCount={playerCount}
            useBgaBalanceErrata={useBgaBalanceErrata}
            disableHoverInspector
          />
        </div>
      </div>

      {/* 落阵四溅星屑 */}
      {sparks.map((_, i) => (
        <div
          key={`sk-${i}`}
          ref={(node) => {
            sparkRefs.current[i] = node;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
        >
          <div
            className="w-2 h-2 rotate-45 rounded-[2px]"
            style={{
              background: i % 2 === 0 ? accentLight : accentStroke,
              boxShadow: `0 0 10px ${accentStroke}`,
            }}
          />
        </div>
      ))}

      {/* 对手召唤卡片的醒目提示条 */}
      {flight.isOpponent && (
        <div
          ref={captionRef}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
        >
          <div
            className={`px-3 py-1 rounded-full border text-[11px] font-extrabold shadow-xl backdrop-blur-md whitespace-nowrap ${
              isItem
                ? 'bg-violet-950/95 border-violet-400/80 text-violet-100'
                : 'bg-amber-950/95 border-amber-400/80 text-amber-100'
            }`}
          >
            {flight.playerName} 召唤{isItem ? '魔器' : '神仆'}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 全局卡牌上场（召唤入场）动画浮层（60fps GPU 合成）：
 * 支持己方手牌/免费特效召唤（含能量注阵与奥术法阵落点冲击）及对手召唤高亮展示。
 */
export function CardSummonFlightLayer({
  flights,
  playerCount,
  useBgaBalanceErrata,
  soundEnabled,
  onFlightComplete,
}: CardSummonFlightLayerProps) {
  if (flights.length === 0) return null;

  return (
    <>
      {flights.map((flight) => (
        <SingleSummonFlight
          key={flight.id}
          flight={flight}
          playerCount={playerCount}
          useBgaBalanceErrata={useBgaBalanceErrata}
          soundEnabled={soundEnabled}
          onComplete={onFlightComplete}
        />
      ))}
    </>
  );
}

import type { ElementType } from '@seasons/game-data';
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { computeCrystalShardCount } from '../utils/gameVfxEvents';
import { createAnchorTracker, subscribeVfxFrame } from '../utils/vfxRuntime';
import {
  playCrystalTick,
  playDestinyPointLand,
  playDiceResourceBurst,
  playEnergySlotLand,
  playSummonStarLand,
} from '../utils/vfxSound';
import { ElementIcon } from './ElementIcon';
import type { Point2D } from './TransmuteVfxLayer';

export interface DiceResourceVfxItem {
  id: string;
  playerId: string;
  isOpponent: boolean;
  dieId: string;
  kind: 'MANDATORY' | 'STAR' | 'DESTINY';
  energies: ElementType[];
  /** 与 energies 一一对应的目标储备槽索引（不匹配或溢出时为 null，降级飞向储备区中心） */
  targetReserveSlotIndices: (number | null)[];
  crystals: number;
  summonGauge: number;
  destinyPoints?: number;
  delayMs: number;
}

export interface ReservePulseInfo {
  playerId: string;
  energies: ElementType[];
  key: number;
  anchorPoint?: Point2D;
}

export interface GaugePulseInfo {
  playerId: string;
  delta: number;
  key: number;
  anchorPoint?: Point2D;
}

export interface DestinyPointPulseInfo {
  playerId: string;
  delta: number;
  key: number;
  anchorPoint?: Point2D;
}

interface DiceResourceVfxLayerProps {
  effects: readonly DiceResourceVfxItem[];
  reservePulses?: ReadonlyMap<string, ReservePulseInfo>;
  gaugePulses?: ReadonlyMap<string, GaugePulseInfo>;
  destinyPointPulses?: ReadonlyMap<string, DestinyPointPulseInfo>;
  soundEnabled: boolean;
  onEnergySlotLand: (
    effectId: string,
    playerId: string,
    slotIndex: number | null,
    element: ElementType,
    isFirstEnergyImpact: boolean,
    allEnergies: readonly ElementType[],
  ) => void;
  onCrystalImpact: (effectId: string, playerId: string, crystalsGained: number) => void;
  onGaugeImpact: (effectId: string, playerId: string, delta: number) => void;
  onDestinyPointImpact?: (effectId: string, playerId: string, delta: number) => void;
  onComplete: (effect: DiceResourceVfxItem) => void;
}

const ELEMENT_COLORS: Record<ElementType, { main: string; glow: string; light: string }> = {
  water: { main: '#38bdf8', glow: 'rgba(56, 189, 248, 0.92)', light: '#bae6fd' },
  earth: { main: '#b87642', glow: 'rgba(184, 118, 66, 0.92)', light: '#e8c39e' },
  fire: { main: '#fb923c', glow: 'rgba(251, 146, 60, 0.95)', light: '#fed7aa' },
  air: { main: '#b8f3eb', glow: 'rgba(184, 243, 235, 0.92)', light: '#f0fdfa' },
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

/** 多面体紫晶 SVG（复用父层共享渐变 ID） */
function DieCrystalSvg({ size, gradId }: { size: number; gradId: string }) {
  return (
    <svg
      width={size}
      height={size * 1.26}
      viewBox="0 0 28 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible"
    >
      <polygon
        points="14,1 25,13 14,35 3,13"
        fill={`url(#${gradId})`}
        stroke="#f5d0fe"
        strokeWidth="1.4"
      />
      <polygon points="14,1 14,17 3,13" fill="#ffffff" fillOpacity="0.4" />
      <polygon points="14,17 25,13 14,35" fill="#581c87" fillOpacity="0.42" />
      <line x1="14" y1="3" x2="14" y2="32" stroke="#ffffff" strokeOpacity="0.58" strokeWidth="0.9" />
    </svg>
  );
}

/** 炽金召唤星辰 SVG */
function SummonStarSvg({ size }: { size: number }) {
  const uid = useId();
  const gradId = `${uid}-star-grad`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="overflow-visible"
    >
      <defs>
        <radialGradient id={gradId} cx="45%" cy="40%" r="60%">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="48%" stopColor="#fde047" />
          <stop offset="100%" stopColor="#f59e0b" />
        </radialGradient>
      </defs>
      <path
        d="M16 2.2L19.9 10.6L29.1 11.7L22.3 18.1L24.1 27.2L16 22.7L7.9 27.2L9.7 18.1L2.9 11.7L12.1 10.6L16 2.2Z"
        fill={`url(#${gradId})`}
        stroke="#fef9c3"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="15.5" r="3" fill="#ffffff" fillOpacity="0.6" />
    </svg>
  );
}

/** 命运星辉四角星 SVG（命运之骰产出命运点） */
function DestinyOrbSvg({ size, gradId }: { size: number; gradId: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="overflow-visible"
    >
      <path
        d="M16 1.8L20.1 11.9L30.2 16L20.1 20.1L16 30.2L11.9 20.1L1.8 16L11.9 11.9L16 1.8Z"
        fill={`url(#${gradId})`}
        stroke="#fef3c7"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="3.4" fill="#ffffff" fillOpacity="0.82" />
    </svg>
  );
}

const BURST_SPARK_COUNT = 8;

interface SingleDiceResourceEffectProps {
  item: DiceResourceVfxItem;
  soundEnabled: boolean;
  onEnergySlotLand: DiceResourceVfxLayerProps['onEnergySlotLand'];
  onCrystalImpact: DiceResourceVfxLayerProps['onCrystalImpact'];
  onGaugeImpact: DiceResourceVfxLayerProps['onGaugeImpact'];
  onDestinyPointImpact?: DiceResourceVfxLayerProps['onDestinyPointImpact'];
  onComplete: (effect: DiceResourceVfxItem) => void;
}

function SingleDiceResourceEffect({
  item,
  soundEnabled,
  onEnergySlotLand,
  onCrystalImpact,
  onGaugeImpact,
  onDestinyPointImpact,
  onComplete,
}: SingleDiceResourceEffectProps) {
  const destinyPoints = item.destinyPoints ?? 0;
  const destinyOrbCount = Math.min(4, Math.max(0, destinyPoints));
  const shardCount = useMemo(
    () => (item.crystals > 0 ? Math.max(1, computeCrystalShardCount(item.crystals)) : 0),
    [item.crystals],
  );

  // 元素球从骰面绽放时的错落偏移与高抛弧线参数
  const energySpecs = useMemo(
    () =>
      item.energies.map((el, idx) => {
        const count = item.energies.length;
        const spreadNorm = count === 1 ? 0 : idx / (count - 1) - 0.5; // -0.5 .. 0.5
        return {
          element: el,
          blossomX: spreadNorm * (item.isOpponent ? 32 : 72),
          blossomY: (item.isOpponent ? -26 : -62) - (idx % 2) * (item.isOpponent ? 8 : 16),
          arcLift: (item.isOpponent ? 34 : 138) + idx * (item.isOpponent ? 14 : 36),
          staggerNorm: idx * 0.065,
        };
      }),
    [item.energies, item.isOpponent],
  );

  // 水晶碎片从骰面散射的弧线参数
  const shardSpecs = useMemo(
    () =>
      Array.from({ length: shardCount }, (_, idx) => {
        const frac = shardCount === 1 ? 0.5 : idx / (shardCount - 1);
        const angle = -Math.PI * 0.82 + frac * Math.PI * 0.64;
        const radius = (item.isOpponent ? 20 : 46) + (idx % 2) * (item.isOpponent ? 6 : 14);
        return {
          blossomX: Math.cos(angle) * radius,
          blossomY: Math.sin(angle) * radius - (item.isOpponent ? 12 : 28),
          arcLift: (item.isOpponent ? 42 : 168) + (idx % 3) * (item.isOpponent ? 10 : 24),
          arcBendX: (idx % 2 === 0 ? -1 : 1) * (item.isOpponent ? 14 : 36),
          spinSign: idx % 2 === 0 ? 1 : -1,
          staggerNorm: (item.energies.length > 0 ? 0.05 : 0) + idx * 0.032,
        };
      }),
    [shardCount, item.energies.length, item.isOpponent],
  );

  const destinySpecs = useMemo(
    () =>
      Array.from({ length: destinyOrbCount }, (_, idx) => {
        const spreadNorm = destinyOrbCount === 1 ? 0 : idx / (destinyOrbCount - 1) - 0.5;
        return {
          blossomX: spreadNorm * (item.isOpponent ? 26 : 58) + (item.isOpponent ? 8 : 16),
          blossomY: (item.isOpponent ? -24 : -54) - (idx % 2) * (item.isOpponent ? 8 : 14),
          arcLift: (item.isOpponent ? 44 : 152) + idx * (item.isOpponent ? 12 : 24),
          arcBendX: (idx % 2 === 0 ? 1 : -1) * (item.isOpponent ? 12 : 28),
          spinSign: idx % 2 === 0 ? 1 : -1,
          staggerNorm: idx * 0.055,
        };
      }),
    [destinyOrbCount, item.isOpponent],
  );

  const burstSparks = useMemo(
    () =>
      Array.from({ length: BURST_SPARK_COUNT }, (_, i) => ({
        angle: (i / BURST_SPARK_COUNT) * Math.PI * 2 + 0.2,
        dist: (item.isOpponent ? 28 : 58) + (i % 2) * (item.isOpponent ? 8 : 16),
      })),
    [item.isOpponent],
  );

  const burstFlashRef = useRef<HTMLDivElement | null>(null);
  const burstRingRef = useRef<HTMLDivElement | null>(null);
  const yieldPillRef = useRef<HTMLDivElement | null>(null);
  const sparkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const energyRefs = useRef<(HTMLDivElement | null)[]>([]);
  const energyTrail1Refs = useRef<(HTMLDivElement | null)[]>([]);
  const energyTrail2Refs = useRef<(HTMLDivElement | null)[]>([]);
  const shardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const destinyRefs = useRef<(HTMLDivElement | null)[]>([]);
  const starRef = useRef<HTMLDivElement | null>(null);
  const starTrail1Ref = useRef<HTMLDivElement | null>(null);
  const starTrail2Ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onEnergySlotLandRef = useRef(onEnergySlotLand);
  onEnergySlotLandRef.current = onEnergySlotLand;
  const onCrystalImpactRef = useRef(onCrystalImpact);
  onCrystalImpactRef.current = onCrystalImpact;
  const onGaugeImpactRef = useRef(onGaugeImpact);
  onGaugeImpactRef.current = onGaugeImpact;
  const onDestinyPointImpactRef = useRef(onDestinyPointImpact);
  onDestinyPointImpactRef.current = onDestinyPointImpact;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let delayTimer = 0;
    let cancelled = false;
    const tracker = createAnchorTracker();

    const startAnimation = () => {
      if (cancelled) return;

      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const destinyDieSelector = `[data-destiny-die-anchor="${item.playerId}"]`;
      const dieSelector = `[data-player-die-anchor="${item.playerId}"]`;
      const oppSelector = `[data-opponent-id="${item.playerId}"]`;
      const reserveSelector = `[data-reserve-anchor="${item.playerId}"]`;
      const crystalSelector = `[data-crystal-anchor="${item.playerId}"]`;
      const destinySelector = `[data-destiny-anchor="${item.playerId}"]`;
      const gaugeSelector = `[data-gauge-anchor="${item.playerId}"]`;

      const measureOrigin = (): Point2D => {
        if (item.kind === 'DESTINY') {
          const destinyDie = tracker.getCenter(destinyDieSelector);
          if (destinyDie) return destinyDie;
        }
        const live = tracker.getCenter(dieSelector);
        if (live) return live;
        if (item.isOpponent) {
          const opp = tracker.getCenter(oppSelector);
          return opp ? { x: opp.x + 65, y: opp.y } : { x: 215, y: 180 };
        }
        return { x: winW * 0.78, y: winH - 190 };
      };

      const measureReserveSlot = (slotIdx: number | null, fallbackIndex: number): Point2D => {
        if (slotIdx !== null) {
          const exact = tracker.getCenter(
            `[data-reserve-anchor="${item.playerId}"] [data-reserve-slot-index="${slotIdx}"]`,
          );
          if (exact) return exact;
        }
        const reserveCenter = tracker.getCenter(reserveSelector);
        if (reserveCenter) {
          return {
            x: reserveCenter.x + (fallbackIndex - (item.energies.length - 1) / 2) * 14,
            y: reserveCenter.y,
          };
        }
        return item.isOpponent
          ? { x: 96, y: 180 }
          : { x: Math.min(200, winW * 0.14), y: winH - 140 };
      };

      const measureCrystalTarget = (): Point2D => {
        const live = tracker.getCenter(crystalSelector);
        if (live) return live;
        return item.isOpponent
          ? { x: 220, y: 112 }
          : { x: Math.min(300, winW * 0.24), y: winH - 222 };
      };

      const measureGaugeTarget = (): Point2D => {
        const live = tracker.getCenter(gaugeSelector);
        if (live) return live;
        return item.isOpponent
          ? { x: 75, y: 140 }
          : { x: Math.min(200, winW * 0.14), y: winH - 92 };
      };

      const measureDestinyTarget = (): Point2D => {
        const live = tracker.getCenter(destinySelector);
        if (live) return live;
        const crystalFallback = tracker.getCenter(crystalSelector);
        if (crystalFallback) {
          return { x: crystalFallback.x - (item.isOpponent ? -34 : 58), y: crystalFallback.y };
        }
        return item.isOpponent
          ? { x: 256, y: 112 }
          : { x: Math.min(240, winW * 0.19), y: winH - 222 };
      };

      playDiceResourceBurst(soundEnabledRef.current, item.kind, item.isOpponent);
      setVisible(true);

      const duration =
        item.kind === 'STAR'
          ? item.isOpponent
            ? 820
            : 960
          : item.isOpponent
            ? 940
            : 1160;
      const startTime = performance.now();

      const energyLanded = new Array<boolean>(item.energies.length).fill(false);
      let firstEnergyNotified = false;
      const shardLanded = new Array<boolean>(shardCount).fill(false);
      let crystalImpactNotified = false;
      let crystalChimesPlayed = 0;
      const destinyLanded = new Array<boolean>(destinyOrbCount).fill(false);
      let destinyImpactNotified = false;
      let starLanded = false;

      const evalEnergyPos = (
        spec: (typeof energySpecs)[number],
        origin: Point2D,
        target: Point2D,
        localT: number,
      ): { x: number; y: number; scale: number } => {
        const blossomX = origin.x + spec.blossomX;
        const blossomY = origin.y + spec.blossomY;
        if (localT < 0.28) {
          const p = easeOutCubic(localT / 0.28);
          return {
            x: lerp(origin.x, blossomX, p),
            y: lerp(origin.y, blossomY, p),
            scale: lerp(0.32, 1.24, p),
          };
        }
        const p = easeInOutCubic((localT - 0.28) / 0.72);
        const ctrlX = (blossomX + target.x) * 0.5;
        const ctrlY = Math.min(blossomY, target.y) - spec.arcLift;
        return {
          x: quadBezier(blossomX, ctrlX, target.x, p),
          y: quadBezier(blossomY, ctrlY, target.y, p),
          scale: lerp(1.24, 0.78, p),
        };
      };

      const evalStarPos = (
        origin: Point2D,
        target: Point2D,
        localT: number,
      ): { x: number; y: number; scale: number; rot: number } => {
        const apexX = origin.x + (item.isOpponent ? -14 : -26);
        const apexY = origin.y - (item.isOpponent ? 32 : 70);
        if (localT < 0.28) {
          const p = easeOutCubic(localT / 0.28);
          return {
            x: lerp(origin.x, apexX, p),
            y: lerp(origin.y, apexY, p),
            scale: lerp(0.3, 1.32, p),
            rot: lerp(-45, 25, p),
          };
        }
        const p = easeInOutCubic((localT - 0.28) / 0.72);
        const ctrlX = (apexX + target.x) * 0.5;
        const ctrlY = Math.min(apexY, target.y) - (item.isOpponent ? 48 : 155);
        return {
          x: quadBezier(apexX, ctrlX, target.x, p),
          y: quadBezier(apexY, ctrlY, target.y, p),
          scale: lerp(1.32, 0.76, p),
          rot: lerp(25, 385, p),
        };
      };

      const notifyEnergyLand = (idx: number) => {
        if (energyLanded[idx]) return;
        energyLanded[idx] = true;
        const isFirst = !firstEnergyNotified;
        firstEnergyNotified = true;
        const el = item.energies[idx]!;
        const slotIdx = item.targetReserveSlotIndices[idx] ?? null;
        onEnergySlotLandRef.current(
          item.id,
          item.playerId,
          slotIdx,
          el,
          isFirst,
          item.energies,
        );
        playEnergySlotLand(soundEnabledRef.current, el, idx, item.isOpponent);
      };

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const origin = measureOrigin();

        // ---------- 阶段 1 (0.00 -> 0.34)：骰面觉醒光爆 + 冲击环 + 迸射星屑 + 收益浮标 ----------
        if (burstFlashRef.current) {
          const fT = clamp01(rawT / 0.3);
          const alpha =
            rawT > 0.32 ? 0 : fT < 0.28 ? fT / 0.28 : 1 - (fT - 0.28) / 0.72;
          const scale = lerp(0.4, 1.85, easeOutCubic(fT));
          burstFlashRef.current.style.transform = `translate3d(${origin.x.toFixed(1)}px, ${origin.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
          burstFlashRef.current.style.opacity = (alpha * 0.92).toFixed(3);
        }

        if (burstRingRef.current) {
          const rT = clamp01(rawT / 0.36);
          const alpha = rawT > 0.38 ? 0 : (1 - rT) * 0.9;
          const scale = lerp(0.32, 2.15, easeOutCubic(rT));
          burstRingRef.current.style.transform = `translate3d(${origin.x.toFixed(1)}px, ${origin.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
          burstRingRef.current.style.opacity = alpha.toFixed(3);
        }

        burstSparks.forEach((sp, i) => {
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
          const sScale = lerp(1.1, 0.2, sT);
          const sAlpha = sT < 0.22 ? sT / 0.22 : lerp(1, 0, (sT - 0.22) / 0.78);
          node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${sScale.toFixed(2)}) rotate(${(sT * 160).toFixed(0)}deg)`;
          node.style.opacity = sAlpha.toFixed(3);
        });

        // 骰子上方资源收益浮标（0.02 -> 0.86）
        if (yieldPillRef.current) {
          if (rawT < 0.02 || rawT > 0.88) {
            yieldPillRef.current.style.opacity = '0';
          } else {
            const bT = clamp01((rawT - 0.02) / 0.86);
            const yOffset = (item.isOpponent ? 28 : 48) + easeOutCubic(bT) * (item.isOpponent ? 20 : 34);
            const clampedX = Math.max(84, Math.min(winW - 96, origin.x));
            const bScale =
              bT < 0.16
                ? lerp(0.68, 1.08, easeOutCubic(bT / 0.16))
                : lerp(1.08, 0.98, (bT - 0.16) / 0.84);
            const bAlpha =
              bT < 0.14 ? bT / 0.14 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
            yieldPillRef.current.style.transform = `translate3d(${clampedX.toFixed(1)}px, ${(origin.y - yOffset).toFixed(1)}px, 0) translate(-50%, -50%) scale(${bScale.toFixed(3)})`;
            yieldPillRef.current.style.opacity = bAlpha.toFixed(3);
          }
        }

        // ---------- 阶段 2 & 3：元素球高抛弧线飞入各自储备槽 ----------
        energySpecs.forEach((spec, idx) => {
          const node = energyRefs.current[idx];
          const t1 = energyTrail1Refs.current[idx];
          const t2 = energyTrail2Refs.current[idx];
          if (!node) return;

          const startT = 0.06 + spec.staggerNorm;
          const endT = Math.min(0.96, startT + 0.74);

          if (rawT < startT) {
            node.style.opacity = '0';
            if (t1) t1.style.opacity = '0';
            if (t2) t2.style.opacity = '0';
            return;
          }

          const localT = clamp01((rawT - startT) / (endT - startT));
          if (localT >= 1) {
            node.style.opacity = '0';
            if (t1) t1.style.opacity = '0';
            if (t2) t2.style.opacity = '0';
            notifyEnergyLand(idx);
            return;
          }

          const target = measureReserveSlot(item.targetReserveSlotIndices[idx] ?? null, idx);
          const pos = evalEnergyPos(spec, origin, target, localT);
          const alpha =
            localT < 0.1 ? localT / 0.1 : localT > 0.9 ? lerp(1, 0, (localT - 0.9) / 0.1) : 1;

          node.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pos.scale.toFixed(3)})`;
          node.style.opacity = alpha.toFixed(3);

          // 柔和能量拖尾光点
          if (t1) {
            const p1 = evalEnergyPos(spec, origin, target, clamp01(localT - 0.055));
            const a1 = localT > 0.14 && localT < 0.94 ? alpha * 0.55 : 0;
            t1.style.transform = `translate3d(${p1.x.toFixed(1)}px, ${p1.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(p1.scale * 0.72).toFixed(3)})`;
            t1.style.opacity = a1.toFixed(3);
          }
          if (t2) {
            const p2 = evalEnergyPos(spec, origin, target, clamp01(localT - 0.11));
            const a2 = localT > 0.2 && localT < 0.92 ? alpha * 0.32 : 0;
            t2.style.transform = `translate3d(${p2.x.toFixed(1)}px, ${p2.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(p2.scale * 0.48).toFixed(3)})`;
            t2.style.opacity = a2.toFixed(3);
          }
        });

        // ---------- 紫晶碎片飞入水晶计数徽章 ----------
        if (shardCount > 0) {
          const crystalTarget = measureCrystalTarget();
          shardSpecs.forEach((spec, idx) => {
            const node = shardRefs.current[idx];
            if (!node) return;

            const startT = 0.08 + spec.staggerNorm;
            const endT = Math.min(0.98, startT + 0.68);
            if (rawT < startT) {
              node.style.opacity = '0';
              return;
            }

            const localT = clamp01((rawT - startT) / (endT - startT));
            if (localT >= 1) {
              node.style.opacity = '0';
              if (!shardLanded[idx]) {
                shardLanded[idx] = true;
                if (!crystalImpactNotified) {
                  crystalImpactNotified = true;
                  onCrystalImpactRef.current(item.id, item.playerId, item.crystals);
                }
                if (crystalChimesPlayed < 5) {
                  playCrystalTick(soundEnabledRef.current, crystalChimesPlayed, item.isOpponent);
                  crystalChimesPlayed += 1;
                }
              }
              return;
            }

            const blossomX = origin.x + spec.blossomX;
            const blossomY = origin.y + spec.blossomY;
            let x: number;
            let y: number;
            let scale: number;
            let rot: number;

            if (localT < 0.26) {
              const p = easeOutCubic(localT / 0.26);
              x = lerp(origin.x, blossomX, p);
              y = lerp(origin.y, blossomY, p);
              scale = lerp(0.32, 1.12, p);
              rot = lerp(0, 24 * spec.spinSign, p);
            } else {
              const p = easeInOutCubic((localT - 0.26) / 0.74);
              const ctrlX = (blossomX + crystalTarget.x) * 0.5 + spec.arcBendX;
              const ctrlY = Math.min(blossomY, crystalTarget.y) - spec.arcLift;
              x = quadBezier(blossomX, ctrlX, crystalTarget.x, p);
              y = quadBezier(blossomY, ctrlY, crystalTarget.y, p);
              scale = lerp(1.12, 0.62, p);
              rot = lerp(24 * spec.spinSign, 175 * spec.spinSign, p);
            }

            const alpha =
              localT < 0.1 ? localT / 0.1 : localT > 0.9 ? lerp(1, 0, (localT - 0.9) / 0.1) : 1;
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
            node.style.opacity = alpha.toFixed(3);
          });
        }

        // ---------- 命运星辉飞入命运点徽章 ----------
        if (destinyOrbCount > 0) {
          const destinyTarget = measureDestinyTarget();
          destinySpecs.forEach((spec, idx) => {
            const node = destinyRefs.current[idx];
            if (!node) return;

            const startT = 0.06 + spec.staggerNorm;
            const endT = Math.min(0.96, startT + 0.7);
            if (rawT < startT) {
              node.style.opacity = '0';
              return;
            }

            const localT = clamp01((rawT - startT) / (endT - startT));
            if (localT >= 1) {
              node.style.opacity = '0';
              if (!destinyLanded[idx]) {
                destinyLanded[idx] = true;
                if (!destinyImpactNotified) {
                  destinyImpactNotified = true;
                  onDestinyPointImpactRef.current?.(item.id, item.playerId, destinyPoints);
                }
                playDestinyPointLand(soundEnabledRef.current, idx, item.isOpponent);
              }
              return;
            }

            const blossomX = origin.x + spec.blossomX;
            const blossomY = origin.y + spec.blossomY;
            let x: number;
            let y: number;
            let scale: number;
            let rot: number;

            if (localT < 0.28) {
              const p = easeOutCubic(localT / 0.28);
              x = lerp(origin.x, blossomX, p);
              y = lerp(origin.y, blossomY, p);
              scale = lerp(0.32, 1.22, p);
              rot = lerp(-24 * spec.spinSign, 30 * spec.spinSign, p);
            } else {
              const p = easeInOutCubic((localT - 0.28) / 0.72);
              const ctrlX = (blossomX + destinyTarget.x) * 0.5 + spec.arcBendX;
              const ctrlY = Math.min(blossomY, destinyTarget.y) - spec.arcLift;
              x = quadBezier(blossomX, ctrlX, destinyTarget.x, p);
              y = quadBezier(blossomY, ctrlY, destinyTarget.y, p);
              scale = lerp(1.22, 0.68, p);
              rot = lerp(30 * spec.spinSign, 240 * spec.spinSign, p);
            }

            const alpha =
              localT < 0.12 ? localT / 0.12 : localT > 0.9 ? lerp(1, 0, (localT - 0.9) / 0.1) : 1;
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
            node.style.opacity = alpha.toFixed(3);
          });
        }

        // ---------- 召唤星辰飞入召唤等级条（USE_DIE_STAR / 命运之骰召唤等级面） ----------
        if (item.summonGauge > 0 && starRef.current) {
          const startT = 0.05;
          const endT = 0.92;
          const localT = clamp01((rawT - startT) / (endT - startT));
          if (rawT < startT) {
            starRef.current.style.opacity = '0';
            if (starTrail1Ref.current) starTrail1Ref.current.style.opacity = '0';
            if (starTrail2Ref.current) starTrail2Ref.current.style.opacity = '0';
          } else if (localT >= 1) {
            starRef.current.style.opacity = '0';
            if (starTrail1Ref.current) starTrail1Ref.current.style.opacity = '0';
            if (starTrail2Ref.current) starTrail2Ref.current.style.opacity = '0';
            if (!starLanded) {
              starLanded = true;
              onGaugeImpactRef.current(item.id, item.playerId, item.summonGauge);
              playSummonStarLand(soundEnabledRef.current, item.isOpponent);
            }
          } else {
            const target = measureGaugeTarget();
            const pos = evalStarPos(origin, target, localT);
            const alpha =
              localT < 0.12 ? localT / 0.12 : localT > 0.9 ? lerp(1, 0, (localT - 0.9) / 0.1) : 1;
            starRef.current.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${pos.scale.toFixed(3)}) rotate(${pos.rot.toFixed(1)}deg)`;
            starRef.current.style.opacity = alpha.toFixed(3);

            if (starTrail1Ref.current) {
              const p1 = evalStarPos(origin, target, clamp01(localT - 0.06));
              const a1 = localT > 0.14 && localT < 0.94 ? alpha * 0.52 : 0;
              starTrail1Ref.current.style.transform = `translate3d(${p1.x.toFixed(1)}px, ${p1.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(p1.scale * 0.65).toFixed(3)})`;
              starTrail1Ref.current.style.opacity = a1.toFixed(3);
            }
            if (starTrail2Ref.current) {
              const p2 = evalStarPos(origin, target, clamp01(localT - 0.12));
              const a2 = localT > 0.2 && localT < 0.92 ? alpha * 0.3 : 0;
              starTrail2Ref.current.style.transform = `translate3d(${p2.x.toFixed(1)}px, ${p2.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${(p2.scale * 0.42).toFixed(3)})`;
              starTrail2Ref.current.style.opacity = a2.toFixed(3);
            }
          }
        }

        if (rawT >= 1) {
          unsubscribeFrame?.();
          unsubscribeFrame = null;
          // 兜底确保所有回调均已触发
          for (let i = 0; i < item.energies.length; i++) {
            notifyEnergyLand(i);
          }
          if (item.crystals > 0 && !crystalImpactNotified) {
            crystalImpactNotified = true;
            onCrystalImpactRef.current(item.id, item.playerId, item.crystals);
          }
          if (destinyPoints > 0 && !destinyImpactNotified) {
            destinyImpactNotified = true;
            onDestinyPointImpactRef.current?.(item.id, item.playerId, destinyPoints);
          }
          if (item.summonGauge > 0 && !starLanded) {
            starLanded = true;
            onGaugeImpactRef.current(item.id, item.playerId, item.summonGauge);
          }
          onCompleteRef.current(item);
        }
      };

      unsubscribeFrame = subscribeVfxFrame(tick);
    };

    if (item.delayMs > 0) {
      delayTimer = window.setTimeout(() => {
        startRafId = window.requestAnimationFrame(startAnimation);
      }, item.delayMs);
    } else {
      startRafId = window.requestAnimationFrame(startAnimation);
    }

    return () => {
      cancelled = true;
      if (delayTimer) window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
      tracker.clear();
    };
  }, [item, shardCount, destinyPoints, destinyOrbCount, energySpecs, shardSpecs, destinySpecs, burstSparks]);

  const sharedUid = useId();
  const crystalGradId = `${sharedUid}-dc-grad`;
  const destinyGradId = `${sharedUid}-dd-grad`;
  const primaryTint =
    item.kind === 'STAR'
      ? { main: '#fbbf24', glow: 'rgba(251, 191, 36, 0.9)', light: '#fef08a' }
      : item.kind === 'DESTINY'
        ? item.energies.length > 0 && item.crystals === 0 && item.summonGauge === 0 && destinyPoints === 0
          ? ELEMENT_COLORS[item.energies[0]!]
          : { main: '#a855f7', glow: 'rgba(251, 191, 36, 0.92)', light: '#fde68a' }
        : item.energies.length > 0
          ? ELEMENT_COLORS[item.energies[0]!]
          : { main: '#e879f9', glow: 'rgba(232, 121, 249, 0.9)', light: '#f5d0fe' };

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[68]"
      style={{ visibility: visible ? 'visible' : 'hidden', contain: 'layout style' }}
    >
      {(shardCount > 0 || destinyOrbCount > 0) && (
        <svg width="0" height="0" className="absolute" aria-hidden="true">
          <defs>
            {shardCount > 0 && (
              <linearGradient id={crystalGradId} x1="4" y1="2" x2="24" y2="34" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#fef08a" />
                <stop offset="40%" stopColor="#e879f9" />
                <stop offset="100%" stopColor="#9333ea" />
              </linearGradient>
            )}
            {destinyOrbCount > 0 && (
              <radialGradient id={destinyGradId} cx="45%" cy="40%" r="60%">
                <stop offset="0%" stopColor="#fffbeb" />
                <stop offset="45%" stopColor="#fbbf24" />
                <stop offset="100%" stopColor="#9333ea" />
              </radialGradient>
            )}
          </defs>
        </svg>
      )}
      {/* 骰面觉醒光爆 */}
      <div
        ref={burstFlashRef}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: item.isOpponent ? 54 : 96,
          height: item.isOpponent ? 54 : 96,
          background: `radial-gradient(circle, rgba(255,255,255,0.95) 0%, ${primaryTint.light}cc 32%, ${primaryTint.main}55 62%, transparent 80%)`,
        }}
      />

      {/* 骰面扩散冲击波环 */}
      <div
        ref={burstRingRef}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: item.isOpponent ? 48 : 80,
          height: item.isOpponent ? 48 : 80,
          borderColor: primaryTint.light,
          boxShadow: `0 0 18px ${primaryTint.glow}`,
        }}
      />

      {/* 骰面迸射星屑 */}
      {burstSparks.map((_, i) => (
        <div
          key={`dsp-${i}`}
          ref={(el) => {
            sparkRefs.current[i] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
        >
          <div
            className="w-2 h-2 rotate-45 rounded-[2px]"
            style={{
              background: i % 2 === 0 ? primaryTint.light : primaryTint.main,
              boxShadow: `0 0 8px ${primaryTint.glow}`,
            }}
          />
        </div>
      ))}

      {/* 飞行元素能量球 + 柔和拖尾光点 */}
      {energySpecs.map((spec, idx) => {
        const colors = ELEMENT_COLORS[spec.element];
        const trailSize = item.isOpponent ? 10 : 14;
        return (
          <div key={`den-${idx}`}>
            <div
              ref={(el) => {
                energyTrail2Refs.current[idx] = el;
              }}
              className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
              style={{
                width: trailSize,
                height: trailSize,
                background: colors.main,
                boxShadow: `0 0 12px ${colors.glow}`,
              }}
            />
            <div
              ref={(el) => {
                energyTrail1Refs.current[idx] = el;
              }}
              className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
              style={{
                width: trailSize + 2,
                height: trailSize + 2,
                background: colors.light,
                boxShadow: `0 0 14px ${colors.glow}`,
              }}
            />
            <div
              ref={(el) => {
                energyRefs.current[idx] = el;
              }}
              className="fixed top-0 left-0 opacity-0 will-change-transform"
            >
              <div
                className="rounded-full p-0.5 border border-white/60"
                style={{
                  boxShadow: `0 0 18px 4px ${colors.glow}, inset 0 0 6px rgba(255,255,255,0.65)`,
                  background: `radial-gradient(circle, ${colors.main}55 0%, rgba(15,23,42,0.75) 75%)`,
                }}
              >
                <ElementIcon element={spec.element} size={item.isOpponent ? 'sm' : 'md'} />
              </div>
            </div>
          </div>
        );
      })}

      {/* 飞行紫晶碎片 */}
      {shardSpecs.map((_, idx) => (
        <div
          key={`dsh-${idx}`}
          ref={(el) => {
            shardRefs.current[idx] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
          style={{
            filter:
              'drop-shadow(0 0 10px rgba(253,224,71,0.75)) drop-shadow(0 0 14px rgba(232,121,249,0.9))',
          }}
        >
          <DieCrystalSvg size={item.isOpponent ? 14 : 20} gradId={crystalGradId} />
        </div>
      ))}

      {/* 飞行命运星辉（命运之骰命运点） */}
      {destinySpecs.map((_, idx) => (
        <div
          key={`ddo-${idx}`}
          ref={(el) => {
            destinyRefs.current[idx] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
          style={{
            filter:
              'drop-shadow(0 0 10px rgba(251,191,36,0.92)) drop-shadow(0 0 16px rgba(168,85,247,0.85))',
          }}
        >
          <DestinyOrbSvg size={item.isOpponent ? 18 : 26} gradId={destinyGradId} />
        </div>
      ))}

      {/* 飞行炽金召唤星辰（USE_DIE_STAR / 命运之骰召唤等级面） */}
      {item.summonGauge > 0 && (
        <>
          <div
            ref={starTrail2Ref}
            className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
            style={{
              width: item.isOpponent ? 10 : 16,
              height: item.isOpponent ? 10 : 16,
              background: '#f59e0b',
              boxShadow: '0 0 14px rgba(251, 191, 36, 0.9)',
            }}
          />
          <div
            ref={starTrail1Ref}
            className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
            style={{
              width: item.isOpponent ? 12 : 18,
              height: item.isOpponent ? 12 : 18,
              background: '#fef08a',
              boxShadow: '0 0 16px rgba(253, 224, 71, 0.95)',
            }}
          />
          <div
            ref={starRef}
            className="fixed top-0 left-0 opacity-0 will-change-transform"
            style={{
              filter:
                'drop-shadow(0 0 12px rgba(253, 224, 71, 0.95)) drop-shadow(0 0 22px rgba(245, 158, 11, 0.85))',
            }}
          >
            <SummonStarSvg size={item.isOpponent ? 22 : 34} />
          </div>
        </>
      )}

      {/* 骰子上方资源收益汇总浮标 */}
      <div
        ref={yieldPillRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform"
      >
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border shadow-2xl whitespace-nowrap ${
            item.isOpponent ? 'px-2 py-0.5 text-[10px]' : 'px-3 py-1 text-xs'
          } ${
            item.kind === 'STAR'
              ? 'bg-gradient-to-r from-amber-950/95 via-yellow-950/95 to-orange-950/95 border-amber-300/80 text-amber-100 shadow-amber-500/40'
              : item.kind === 'DESTINY'
                ? 'bg-gradient-to-r from-violet-950/95 via-indigo-950/95 to-amber-950/95 border-amber-300/80 text-amber-100 shadow-violet-500/40'
                : 'bg-slate-950/95 border-amber-300/70 text-slate-100 shadow-amber-500/30'
          }`}
        >
          <span className="font-bold text-amber-200/90">
            {item.kind === 'STAR'
              ? '骰面星辰'
              : item.kind === 'DESTINY'
                ? '命运骰获得'
                : '骰面获得'}
          </span>

          {item.energies.length > 0 && (
            <span className="inline-flex items-center gap-0.5">
              {item.energies.map((el, i) => (
                <ElementIcon key={i} element={el} size="xs" />
              ))}
            </span>
          )}

          {item.crystals > 0 && (
            <span className="inline-flex items-center gap-0.5 font-black text-fuchsia-200">
              <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-fuchsia-300" aria-hidden="true">
                <path d="M12 2L4 9.5L12 22L20 9.5L12 2ZM12 5.3L16.8 9.7L12 17.7L7.2 9.7L12 5.3Z" />
              </svg>
              +{item.crystals}
            </span>
          )}

          {item.summonGauge > 0 && (
            <span className="inline-flex items-center gap-0.5 font-black text-amber-200">
              ★ +{item.summonGauge}
            </span>
          )}

          {destinyPoints > 0 && (
            <span className="inline-flex items-center gap-0.5 font-black text-amber-200">
              ✦ +{destinyPoints}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * 季节骰资源获取动效浮层（60fps GPU 合成）：
 * 骰面觉醒光爆 → 元素球/紫晶碎片/召唤星辰沿高抛弧线飞向储备槽、水晶徽章与召唤等级条 → 落地入槽脉冲与 +N 浮字。
 */
export const DiceResourceVfxLayer = memo(function DiceResourceVfxLayer({
  effects,
  reservePulses,
  gaugePulses,
  destinyPointPulses,
  soundEnabled,
  onEnergySlotLand,
  onCrystalImpact,
  onGaugeImpact,
  onDestinyPointImpact,
  onComplete,
}: DiceResourceVfxLayerProps) {
  const reservePulseList = reservePulses
    ? Array.from(reservePulses.values()).filter((p) => p.anchorPoint)
    : [];
  const gaugePulseList = gaugePulses
    ? Array.from(gaugePulses.values()).filter((p) => p.anchorPoint)
    : [];
  const destinyPulseList = destinyPointPulses
    ? Array.from(destinyPointPulses.values()).filter((p) => p.anchorPoint)
    : [];

  if (
    effects.length === 0 &&
    reservePulseList.length === 0 &&
    gaugePulseList.length === 0 &&
    destinyPulseList.length === 0
  ) {
    return null;
  }

  return (
    <>
      {effects.map((item) => (
        <SingleDiceResourceEffect
          key={item.id}
          item={item}
          soundEnabled={soundEnabled}
          onEnergySlotLand={onEnergySlotLand}
          onCrystalImpact={onCrystalImpact}
          onGaugeImpact={onGaugeImpact}
          onDestinyPointImpact={onDestinyPointImpact}
          onComplete={onComplete}
        />
      ))}

      {/* 储备区能量入槽浮字 */}
      {reservePulseList.map((pulse) => (
        <div
          key={`rp-${pulse.key}`}
          className="fixed pointer-events-none z-[69]"
          style={{
            left: pulse.anchorPoint!.x,
            top: pulse.anchorPoint!.y - 8,
          }}
        >
          <span className="crystal-delta-float inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900/95 border border-sky-300/80 text-white text-xs font-black shadow-lg shadow-sky-500/40 whitespace-nowrap">
            <span className="text-emerald-300">+{pulse.energies.length}</span>
            <span className="inline-flex items-center gap-0.5">
              {pulse.energies.map((el, i) => (
                <ElementIcon key={i} element={el} size="xs" />
              ))}
            </span>
          </span>
        </div>
      ))}

      {/* 召唤等级条提升浮字 */}
      {gaugePulseList.map((pulse) => (
        <div
          key={`gp-${pulse.key}`}
          className="fixed pointer-events-none z-[69]"
          style={{
            left: pulse.anchorPoint!.x,
            top: pulse.anchorPoint!.y - 8,
          }}
        >
          <span className="crystal-delta-float inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-yellow-400 border border-yellow-100/90 text-slate-950 text-xs font-black shadow-lg shadow-amber-500/50 whitespace-nowrap">
            ★ +{pulse.delta}
          </span>
        </div>
      ))}

      {/* 命运点数提升浮字 */}
      {destinyPulseList.map((pulse) => (
        <div
          key={`dp-${pulse.key}`}
          className="fixed pointer-events-none z-[69]"
          style={{
            left: pulse.anchorPoint!.x,
            top: pulse.anchorPoint!.y - 8,
          }}
        >
          <span className="crystal-delta-float inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-full bg-gradient-to-r from-violet-600 via-fuchsia-500 to-amber-400 border border-amber-100/90 text-white text-xs font-black shadow-lg shadow-amber-500/50 whitespace-nowrap">
            ✦ +{pulse.delta} 命运
          </span>
        </div>
      ))}
    </>
  );
});

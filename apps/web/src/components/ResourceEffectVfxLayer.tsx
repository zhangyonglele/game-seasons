import type { ElementType } from '@seasons/game-data';
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  computeCrystalShardCount,
  type CrystalLossKind,
  type CrystalStealVictim,
  type EnergyConversionKind,
  type EnergyRemovalKind,
} from '../utils/gameVfxEvents';
import {
  createAnchorTracker,
  subscribeVfxFrame,
  type VfxAnchorTracker,
} from '../utils/vfxRuntime';
import {
  playCardCrystalBurstSound,
  playCrystalLossSound,
  playCrystalSiphonSound,
  playCrystalTick,
  playEnergyConvertSound,
  playEnergyRemoveSound,
  playEnergySlotLand,
} from '../utils/vfxSound';
import { ElementIcon } from './ElementIcon';
import type { Point2D } from './TransmuteVfxLayer';

export interface EnergyConversionVfxItem {
  id: string;
  playerId: string;
  isOpponent: boolean;
  kind: EnergyConversionKind;
  fromEnergies: ElementType[];
  toEnergies: ElementType[];
  fromCardInstanceIds: (string | undefined)[];
  targetCardInstanceId?: string;
  sourceCardInstanceId?: string;
  sourceLabel: string;
  /** 与 toEnergies 对齐的目标储备槽索引（容器装填时为空数组） */
  targetReserveSlotIndices: (number | null)[];
  /** 预先捕获的起始屏幕坐标（仅己方操作时可用） */
  sourcePoints?: Point2D[];
  delayMs: number;
}

export interface EnergyRemovalVfxItem {
  id: string;
  playerId: string;
  isOpponent: boolean;
  kind: EnergyRemovalKind;
  energies: ElementType[];
  fromCardInstanceIds: (string | undefined)[];
  sourceCardInstanceId?: string;
  sourceLabel: string;
  sourcePoints?: Point2D[];
  delayMs: number;
}

export type CrystalFlowVfxItem =
  | {
      id: string;
      kind: 'STEAL';
      victims: CrystalStealVictim[];
      targetPlayerId: string;
      viewerId: string;
      gainAmount: number;
      sourceCardInstanceId?: string;
      sourceLabel: string;
      delayMs: number;
    }
  | {
      id: string;
      kind: 'LOSS';
      playerId: string;
      isOpponent: boolean;
      amount: number;
      lossKind: CrystalLossKind;
      sourceCardInstanceId?: string;
      sourceLabel: string;
      delayMs: number;
    }
  | {
      id: string;
      kind: 'GAIN';
      playerId: string;
      isOpponent: boolean;
      amount: number;
      sourceCardInstanceId?: string;
      sourceLabel: string;
      delayMs: number;
    };

interface ResourceEffectVfxLayerProps {
  conversions: readonly EnergyConversionVfxItem[];
  removals: readonly EnergyRemovalVfxItem[];
  crystalFlows: readonly CrystalFlowVfxItem[];
  soundEnabled: boolean;
  onConversionSlotLand: (
    effectId: string,
    playerId: string,
    slotIndex: number | null,
    element: ElementType,
  ) => void;
  onConversionComplete: (effect: EnergyConversionVfxItem) => void;
  onReserveLossPulse: (playerId: string) => void;
  onRemovalComplete: (effectId: string) => void;
  onCrystalImpact: (effectId: string, playerId: string, delta: number, label?: string) => void;
  onCrystalFlowComplete: (effectId: string) => void;
}

const ELEMENT_GLOW: Record<ElementType, { main: string; glow: string }> = {
  water: { main: '#38bdf8', glow: 'rgba(56, 189, 248, 0.9)' },
  earth: { main: '#34d399', glow: 'rgba(52, 211, 153, 0.9)' },
  fire: { main: '#fb923c', glow: 'rgba(251, 146, 60, 0.94)' },
  air: { main: '#fde047', glow: 'rgba(253, 224, 71, 0.92)' },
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

function easeInCubic(t: number): number {
  return t * t * t;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function quadBezier(p0: number, p1: number, p2: number, t: number): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

function resolveCrystalCenter(
  tracker: VfxAnchorTracker,
  playerId: string,
  isOpponent: boolean,
): Point2D {
  const live = tracker.getCenter(`[data-crystal-anchor="${playerId}"]`);
  if (live) return live;
  if (isOpponent) {
    const opp = tracker.getCenter(`[data-opponent-id="${playerId}"]`);
    if (opp) return opp;
    return { x: 200, y: 120 };
  }
  return { x: 250, y: window.innerHeight - 210 };
}

function resolveReserveCenter(
  tracker: VfxAnchorTracker,
  playerId: string,
  isOpponent: boolean,
): Point2D {
  const live = tracker.getCenter(`[data-reserve-anchor="${playerId}"]`);
  if (live) return live;
  if (isOpponent) {
    const opp = tracker.getCenter(`[data-opponent-id="${playerId}"]`);
    if (opp) return opp;
    return { x: 160, y: 185 };
  }
  return { x: Math.min(260, window.innerWidth * 0.18), y: window.innerHeight - 135 };
}

function resolveCardOrFallbackCenter(
  tracker: VfxAnchorTracker,
  cardInstanceId: string | undefined,
  playerId: string,
  isOpponent: boolean,
): Point2D {
  if (cardInstanceId) {
    const cardCenter = tracker.getCenter(`[data-inplay-card-id="${cardInstanceId}"]`);
    if (cardCenter) return cardCenter;
  }
  if (isOpponent) {
    const opp = tracker.getRect(`[data-opponent-id="${playerId}"]`);
    if (opp) {
      return {
        x: Math.min(window.innerWidth - 90, opp.left + opp.width + 42),
        y: Math.max(96, Math.min(window.innerHeight - 120, opp.top + opp.height * 0.5)),
      };
    }
    return { x: 300, y: 200 };
  }
  return { x: window.innerWidth * 0.52, y: window.innerHeight * 0.56 };
}

/** 切面多面体水晶 SVG（复用共享渐变 ID，避免多碎片重复建 <defs>） */
function FlowCrystalSvg({
  tone,
  size,
  gradId,
}: {
  tone: 'gain' | 'loss' | 'steal';
  size: number;
  gradId: string;
}) {
  const palette =
    tone === 'loss'
      ? { stroke: '#fda4af', shadow: '#4c0519' }
      : tone === 'steal'
        ? { stroke: '#f9a8d4', shadow: '#4a044e' }
        : { stroke: '#f5d0fe', shadow: '#581c87' };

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
        stroke={palette.stroke}
        strokeWidth="1.4"
      />
      <polygon points="14,1 14,17 3,13" fill="#ffffff" fillOpacity="0.38" />
      <polygon points="14,17 25,13 14,35" fill={palette.shadow} fillOpacity="0.45" />
      <line x1="14" y1="3" x2="14" y2="32" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="0.9" />
    </svg>
  );
}

function SharedFlowCrystalDefs({
  gradId,
  tone,
}: {
  gradId: string;
  tone: 'gain' | 'loss' | 'steal';
}) {
  const stops =
    tone === 'loss'
      ? { top: '#fecdd3', mid: '#f43f5e', bottom: '#881337' }
      : tone === 'steal'
        ? { top: '#fbcfe8', mid: '#ec4899', bottom: '#7e22ce' }
        : { top: '#fef08a', mid: '#e879f9', bottom: '#9333ea' };
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <defs>
        <linearGradient id={gradId} x1="4" y1="2" x2="24" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={stops.top} />
          <stop offset="40%" stopColor={stops.mid} />
          <stop offset="100%" stopColor={stops.bottom} />
        </linearGradient>
      </defs>
    </svg>
  );
}

/* ============================================================================
 * 1. 能量转化 / 元素转换 / 容器装填与引爆动效
 * ============================================================================ */

const CONV_SPARK_COUNT = 8;

function SingleEnergyConversionEffect({
  item,
  soundEnabled,
  onSlotLand,
  onComplete,
}: {
  item: EnergyConversionVfxItem;
  soundEnabled: boolean;
  onSlotLand: ResourceEffectVfxLayerProps['onConversionSlotLand'];
  onComplete: (effect: EnergyConversionVfxItem) => void;
}) {
  const isContainerTransfer = item.kind === 'CONTAINER_LOAD' || item.kind === 'CONTAINER_BURST';

  const sparkSpecs = useMemo(
    () =>
      Array.from({ length: CONV_SPARK_COUNT }, (_, i) => ({
        angle: (i / CONV_SPARK_COUNT) * Math.PI * 2 + 0.15,
        dist: (item.isOpponent ? 30 : 58) + (i % 2) * (item.isOpponent ? 8 : 16),
      })),
    [item.isOpponent],
  );

  const fromRefs = useRef<(HTMLDivElement | null)[]>([]);
  const toRefs = useRef<(HTMLDivElement | null)[]>([]);
  const vortexRef = useRef<HTMLDivElement | null>(null);
  const flashRef = useRef<HTMLDivElement | null>(null);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const sparkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const onSlotLandRef = useRef(onSlotLand);
  onSlotLandRef.current = onSlotLand;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let delayTimer = 0;
    let cancelled = false;
    const tracker = createAnchorTracker();

    const begin = () => {
      if (cancelled) return;
      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const reserveCenter = resolveReserveCenter(tracker, item.playerId, item.isOpponent);

      // 解析每枚旧能量的起点坐标
      const fromPoints: Point2D[] = item.fromEnergies.map((_, idx) => {
        const captured = item.sourcePoints?.[idx];
        if (captured) return captured;
        const fromCardId = item.fromCardInstanceIds[idx];
        if (fromCardId) {
          const cardPt = tracker.getCenter(`[data-inplay-card-id="${fromCardId}"]`);
          if (cardPt) return cardPt;
        }
        if (item.kind === 'CONTAINER_BURST') {
          return resolveCardOrFallbackCenter(
            tracker,
            item.sourceCardInstanceId,
            item.playerId,
            item.isOpponent,
          );
        }
        const spread = (idx - (item.fromEnergies.length - 1) / 2) * (item.isOpponent ? 14 : 22);
        return { x: reserveCenter.x + spread, y: reserveCenter.y };
      });

      // 计算转化法阵 / 棱镜中心点
      let nexus: Point2D;
      if (item.kind === 'CONTAINER_LOAD') {
        nexus = resolveCardOrFallbackCenter(
          tracker,
          item.targetCardInstanceId,
          item.playerId,
          item.isOpponent,
        );
      } else if (item.kind === 'CONTAINER_BURST') {
        nexus = resolveCardOrFallbackCenter(
          tracker,
          item.sourceCardInstanceId,
          item.playerId,
          item.isOpponent,
        );
      } else if (item.isOpponent) {
        const oppRect = tracker.getRect(`[data-opponent-id="${item.playerId}"]`);
        nexus = oppRect
          ? {
              x: Math.min(winW - 96, oppRect.left + oppRect.width + 48),
              y: Math.max(96, Math.min(winH - 120, oppRect.top + oppRect.height * 0.56)),
            }
          : { x: 310, y: 210 };
      } else {
        nexus = {
          x: Math.max(winW * 0.24, Math.min(winW * 0.52, reserveCenter.x + 110)),
          y: Math.max(170, Math.min(winH * 0.62, reserveCenter.y - 135)),
        };
      }

      const measureTargetSlot = (idx: number): Point2D => {
        if (item.kind === 'CONTAINER_LOAD') {
          return resolveCardOrFallbackCenter(
            tracker,
            item.targetCardInstanceId,
            item.playerId,
            item.isOpponent,
          );
        }
        const slotIdx = item.targetReserveSlotIndices[idx] ?? null;
        if (slotIdx !== null) {
          const live = tracker.getCenter(
            `[data-reserve-anchor="${item.playerId}"] [data-reserve-slot-index="${slotIdx}"]`,
          );
          if (live) return live;
        }
        const liveReserve = resolveReserveCenter(tracker, item.playerId, item.isOpponent);
        const spread = (idx - (item.toEnergies.length - 1) / 2) * (item.isOpponent ? 14 : 22);
        return { x: liveReserve.x + spread, y: liveReserve.y };
      };

      playEnergyConvertSound(soundRef.current, item.kind, item.isOpponent);
      setVisible(true);

      const duration = isContainerTransfer
        ? item.isOpponent
          ? 760
          : 920
        : item.isOpponent
          ? 980
          : 1180;
      const startTime = performance.now();
      const landedFlags = new Array<boolean>(item.toEnergies.length).fill(false);

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);

        if (item.kind === 'CONTAINER_LOAD') {
          // 单向装填：从储备飞入坩埚卡牌 + 吸收光环
          item.fromEnergies.forEach((_, idx) => {
            const node = fromRefs.current[idx];
            if (!node) return;
            const p0 = fromPoints[idx]!;
            const target = measureTargetSlot(idx);
            const p = easeInOutCubic(clamp01(rawT / 0.78));
            const ctrlX = (p0.x + target.x) * 0.5;
            const ctrlY = Math.min(p0.y, target.y) - (item.isOpponent ? 36 : 82);
            const x = quadBezier(p0.x, ctrlX, target.x, p);
            const y = quadBezier(p0.y, ctrlY, target.y, p);
            const scale = rawT < 0.7 ? lerp(0.92, 1.15, p) : lerp(1.15, 0.3, (rawT - 0.7) / 0.3);
            const opacity = rawT > 0.8 ? lerp(1, 0, (rawT - 0.8) / 0.2) : Math.min(1, rawT * 8);
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
            node.style.opacity = opacity.toFixed(3);
          });

          if (ringRef.current) {
            const rT = clamp01((rawT - 0.62) / 0.36);
            const rAlpha = rawT < 0.62 ? 0 : (1 - rT) * 0.9;
            const rScale = lerp(0.3, 1.9, easeOutCubic(rT));
            ringRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            ringRef.current.style.opacity = rAlpha.toFixed(3);
          }

          if (badgeRef.current) {
            const bT = clamp01((rawT - 0.14) / 0.82);
            const by = nexus.y - 34 - easeOutCubic(bT) * 26;
            const bAlpha = bT < 0.18 ? bT / 0.18 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
            badgeRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${by.toFixed(1)}px, 0) translate(-50%, -50%)`;
            badgeRef.current.style.opacity = bAlpha.toFixed(3);
          }
        } else if (item.kind === 'CONTAINER_BURST') {
          // 坩埚引爆：冲击波 + 7 枚能量扇出飞回储备槽
          if (flashRef.current) {
            const fT = clamp01(rawT / 0.34);
            const fAlpha = rawT > 0.36 ? 0 : fT < 0.25 ? fT / 0.25 : 1 - (fT - 0.25) / 0.75;
            const fScale = lerp(0.4, 2.2, easeOutCubic(fT));
            flashRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${fScale.toFixed(3)})`;
            flashRef.current.style.opacity = (fAlpha * 0.92).toFixed(3);
          }

          if (ringRef.current) {
            const rT = clamp01(rawT / 0.44);
            const rAlpha = rawT > 0.46 ? 0 : (1 - rT) * 0.92;
            const rScale = lerp(0.3, 2.5, easeOutCubic(rT));
            ringRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            ringRef.current.style.opacity = rAlpha.toFixed(3);
          }

          item.toEnergies.forEach((el, idx) => {
            const node = toRefs.current[idx];
            if (!node) return;
            const stagger = idx * 0.032;
            const startT = 0.08 + stagger;
            const endT = Math.min(0.98, startT + 0.62);
            if (rawT < startT) {
              node.style.opacity = '0';
              return;
            }
            const localT = clamp01((rawT - startT) / (endT - startT));
            if (localT >= 1) {
              node.style.opacity = '0';
              if (!landedFlags[idx]) {
                landedFlags[idx] = true;
                onSlotLandRef.current(
                  item.id,
                  item.playerId,
                  item.targetReserveSlotIndices[idx] ?? null,
                  el,
                );
                if (idx < 4) {
                  playEnergySlotLand(soundRef.current, el, idx, item.isOpponent);
                }
              }
              return;
            }
            const target = measureTargetSlot(idx);
            const angle = -Math.PI * 0.9 + (idx / Math.max(1, item.toEnergies.length - 1)) * Math.PI * 1.8;
            const burstR = item.isOpponent ? 28 : 60;
            const midX = nexus.x + Math.cos(angle) * burstR;
            const midY = nexus.y + Math.sin(angle) * burstR * 0.72;
            let x: number;
            let y: number;
            if (localT < 0.28) {
              const p = easeOutCubic(localT / 0.28);
              x = lerp(nexus.x, midX, p);
              y = lerp(nexus.y, midY, p);
            } else {
              const p = easeInOutCubic((localT - 0.28) / 0.72);
              const ctrlX = (midX + target.x) * 0.5;
              const ctrlY = Math.min(midY, target.y) - (item.isOpponent ? 28 : 66);
              x = quadBezier(midX, ctrlX, target.x, p);
              y = quadBezier(midY, ctrlY, target.y, p);
            }
            const scale = localT < 0.28 ? lerp(0.45, 1.15, localT / 0.28) : lerp(1.15, 0.85, (localT - 0.28) / 0.72);
            const opacity = localT < 0.12 ? localT / 0.12 : localT > 0.88 ? lerp(1, 0, (localT - 0.88) / 0.12) : 1;
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
            node.style.opacity = opacity.toFixed(3);
          });

          if (badgeRef.current) {
            const bT = clamp01((rawT - 0.08) / 0.82);
            const by = nexus.y - 38 - easeOutCubic(bT) * 30;
            const bAlpha = bT < 0.16 ? bT / 0.16 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
            badgeRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${by.toFixed(1)}px, 0) translate(-50%, -50%)`;
            badgeRef.current.style.opacity = bAlpha.toFixed(3);
          }
        } else {
          // 经典三段式元素转化：旧元素螺旋汇聚 -> 棱镜/旋风转化爆闪 -> 新元素弧线落入储备槽
          item.fromEnergies.forEach((_, idx) => {
            const node = fromRefs.current[idx];
            if (!node) return;
            const stagger = Math.min(0.08, idx * 0.02);
            const localT = clamp01((rawT - stagger) / (0.4 - stagger * 0.5));
            if (rawT >= 0.43) {
              node.style.opacity = '0';
              return;
            }
            const p0 = fromPoints[idx]!;
            const p = easeInOutCubic(localT);
            const side = idx % 2 === 0 ? -1 : 1;
            const ctrlX = (p0.x + nexus.x) * 0.5 + side * (item.isOpponent ? 24 : 52);
            const ctrlY = Math.min(p0.y, nexus.y) - (item.isOpponent ? 24 : 46);
            let x = quadBezier(p0.x, ctrlX, nexus.x, p);
            let y = quadBezier(p0.y, ctrlY, nexus.y, p);
            const swirlAmp = Math.sin(localT * Math.PI) * (item.isOpponent ? 10 : 20);
            const swirlAngle = localT * Math.PI * 2.2 + idx * 1.4;
            x += Math.cos(swirlAngle) * swirlAmp;
            y += Math.sin(swirlAngle) * swirlAmp;
            const scale = localT < 0.7 ? lerp(0.9, 1.12, localT / 0.7) : lerp(1.12, 0.25, easeInCubic((localT - 0.7) / 0.3));
            const opacity = localT > 0.84 ? lerp(1, 0, (localT - 0.84) / 0.16) : Math.min(1, localT * 7);
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${(localT * 210 * side).toFixed(1)}deg)`;
            node.style.opacity = opacity.toFixed(3);
          });

          if (vortexRef.current) {
            let alpha = 0;
            let scale = 0.4;
            if (rawT < 0.4) {
              const p = easeOutCubic(clamp01((rawT - 0.05) / 0.35));
              alpha = p * 0.9;
              scale = lerp(0.35, 1.0, p);
            } else if (rawT < 0.58) {
              const p = (rawT - 0.4) / 0.18;
              alpha = lerp(0.95, 0.78, p);
              scale = lerp(1.0, 1.24, easeOutCubic(p));
            } else {
              const p = clamp01((rawT - 0.58) / 0.24);
              alpha = lerp(0.78, 0, p);
              scale = lerp(1.24, 1.45, p);
            }
            const rot = rawT * (item.kind === 'AIR_ELEMENTAL' ? 520 : 300);
            vortexRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
            vortexRef.current.style.opacity = alpha.toFixed(3);
          }

          if (flashRef.current) {
            const fT = clamp01((rawT - 0.36) / 0.24);
            const fAlpha = rawT < 0.36 || rawT > 0.62 ? 0 : fT < 0.25 ? fT / 0.25 : 1 - (fT - 0.25) / 0.75;
            const fScale = lerp(0.4, 1.85, easeOutCubic(fT));
            flashRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${fScale.toFixed(3)})`;
            flashRef.current.style.opacity = (fAlpha * 0.92).toFixed(3);
          }

          if (ringRef.current) {
            const rT = clamp01((rawT - 0.38) / 0.32);
            const rAlpha = rawT < 0.38 || rawT > 0.72 ? 0 : (1 - rT) * 0.88;
            const rScale = lerp(0.3, 2.15, easeOutCubic(rT));
            ringRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            ringRef.current.style.opacity = rAlpha.toFixed(3);
          }

          sparkSpecs.forEach((sp, i) => {
            const node = sparkRefs.current[i];
            if (!node) return;
            const sT = clamp01((rawT - 0.38) / 0.32);
            if (rawT < 0.38 || rawT > 0.7) {
              node.style.opacity = '0';
              return;
            }
            const d = sp.dist * easeOutCubic(sT);
            const sx = nexus.x + Math.cos(sp.angle) * d;
            const sy = nexus.y + Math.sin(sp.angle) * d;
            node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${lerp(1.1, 0.2, sT).toFixed(2)}) rotate(${(sT * 180).toFixed(0)}deg)`;
            node.style.opacity = (sT < 0.2 ? sT / 0.2 : lerp(1, 0, (sT - 0.2) / 0.8)).toFixed(3);
          });

          item.toEnergies.forEach((el, idx) => {
            const node = toRefs.current[idx];
            if (!node) return;
            const startT = 0.44 + Math.min(0.12, idx * 0.032);
            const endT = Math.min(0.98, startT + 0.42);
            if (rawT < startT) {
              node.style.opacity = '0';
              return;
            }
            const localT = clamp01((rawT - startT) / (endT - startT));
            if (localT >= 1) {
              node.style.opacity = '0';
              if (!landedFlags[idx]) {
                landedFlags[idx] = true;
                onSlotLandRef.current(
                  item.id,
                  item.playerId,
                  item.targetReserveSlotIndices[idx] ?? null,
                  el,
                );
                if (idx < 4) {
                  playEnergySlotLand(soundRef.current, el, idx, item.isOpponent);
                }
              }
              return;
            }
            const target = measureTargetSlot(idx);
            const spreadNorm = item.toEnergies.length === 1 ? 0 : idx / (item.toEnergies.length - 1) - 0.5;
            const fanX = nexus.x + spreadNorm * (item.isOpponent ? 32 : 62);
            const fanY = nexus.y - (item.isOpponent ? 12 : 24);
            let x: number;
            let y: number;
            if (localT < 0.24) {
              const p = easeOutCubic(localT / 0.24);
              x = lerp(nexus.x, fanX, p);
              y = lerp(nexus.y, fanY, p);
            } else {
              const p = easeInOutCubic((localT - 0.24) / 0.76);
              const ctrlX = (fanX + target.x) * 0.5 + (idx % 2 === 0 ? -1 : 1) * (item.isOpponent ? 14 : 32);
              const ctrlY = Math.min(fanY, target.y) - (item.isOpponent ? 20 : 48);
              x = quadBezier(fanX, ctrlX, target.x, p);
              y = quadBezier(fanY, ctrlY, target.y, p);
            }
            const scale = localT < 0.24 ? lerp(0.35, 1.15, localT / 0.24) : lerp(1.15, 0.82, (localT - 0.24) / 0.76);
            const opacity = localT < 0.12 ? localT / 0.12 : localT > 0.88 ? lerp(1, 0, (localT - 0.88) / 0.12) : 1;
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
            node.style.opacity = opacity.toFixed(3);
          });

          if (badgeRef.current) {
            if (rawT < 0.28 || rawT > 0.94) {
              badgeRef.current.style.opacity = '0';
            } else {
              const bT = clamp01((rawT - 0.28) / 0.66);
              const riseY = nexus.y - (item.isOpponent ? 28 : 48) - easeOutCubic(bT) * (item.isOpponent ? 22 : 34);
              const bAlpha = bT < 0.16 ? bT / 0.16 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
              badgeRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${riseY.toFixed(1)}px, 0) translate(-50%, -50%)`;
              badgeRef.current.style.opacity = bAlpha.toFixed(3);
            }
          }
        }

        if (rawT >= 1) {
          unsubscribeFrame?.();
          unsubscribeFrame = null;
          item.toEnergies.forEach((el, idx) => {
            if (!landedFlags[idx] && item.kind !== 'CONTAINER_LOAD') {
              landedFlags[idx] = true;
              onSlotLandRef.current(
                item.id,
                item.playerId,
                item.targetReserveSlotIndices[idx] ?? null,
                el,
              );
            }
          });
          onCompleteRef.current(item);
        }
      };

      unsubscribeFrame = subscribeVfxFrame(tick);
    };

    if (item.delayMs > 0) {
      delayTimer = window.setTimeout(begin, item.delayMs);
    } else {
      startRafId = window.requestAnimationFrame(begin);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
      tracker.clear();
    };
  }, [item, isContainerTransfer, sparkSpecs]);

  const accent =
    item.kind === 'AIR_ELEMENTAL'
      ? {
          ring: '#fde047',
          glow: 'rgba(253, 224, 71, 0.75)',
          pill: 'bg-amber-950/95 border-yellow-300/80 text-yellow-100 shadow-amber-500/35',
          flash: 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(253,224,71,0.82) 38%, rgba(250,204,21,0.35) 68%, transparent 78%)',
        }
      : item.kind === 'MIRROR'
        ? {
            ring: '#38bdf8',
            glow: 'rgba(56, 189, 248, 0.75)',
            pill: 'bg-sky-950/95 border-cyan-300/80 text-cyan-100 shadow-cyan-500/35',
            flash: 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(56,189,248,0.8) 38%, rgba(168,85,247,0.38) 68%, transparent 78%)',
          }
        : {
            ring: '#34d399',
            glow: 'rgba(52, 211, 153, 0.75)',
            pill: 'bg-emerald-950/95 border-emerald-300/80 text-emerald-100 shadow-emerald-500/35',
            flash: 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(52,211,153,0.8) 38%, rgba(251,191,36,0.35) 68%, transparent 78%)',
          };

  const vortexSize = item.isOpponent ? 68 : 112;
  const shownFrom = item.fromEnergies.slice(0, 4);
  const shownTo = item.toEnergies.slice(0, 4);

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[67]"
      style={{ visibility: visible ? 'visible' : 'hidden', contain: 'layout style' }}
    >
      {/* 转化法阵/旋风环 */}
      {!isContainerTransfer && (
        <div
          ref={vortexRef}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
          style={{ width: vortexSize, height: vortexSize }}
        >
          <svg viewBox="0 0 120 120" className="w-full h-full overflow-visible" aria-hidden="true">
            <circle
              cx="60"
              cy="60"
              r="46"
              fill="none"
              stroke={accent.ring}
              strokeWidth="2"
              strokeDasharray="10 6"
              strokeOpacity="0.9"
            />
            <circle
              cx="60"
              cy="60"
              r="32"
              fill="none"
              stroke="#ffffff"
              strokeWidth="1.2"
              strokeDasharray="4 6"
              strokeOpacity="0.7"
            />
            <polygon
              points="60,16 100,60 60,104 20,60"
              fill="none"
              stroke={accent.ring}
              strokeWidth="1.3"
              strokeOpacity="0.75"
            />
          </svg>
        </div>
      )}

      {/* 核心爆闪 */}
      <div
        ref={flashRef}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: item.isOpponent ? 54 : 92,
          height: item.isOpponent ? 54 : 92,
          background: accent.flash,
        }}
      />

      {/* 冲击波环 */}
      <div
        ref={ringRef}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: item.isOpponent ? 48 : 80,
          height: item.isOpponent ? 48 : 80,
          borderColor: accent.ring,
          boxShadow: `0 0 16px ${accent.glow}`,
        }}
      />

      {/* 星屑粒子 */}
      {!isContainerTransfer &&
        sparkSpecs.map((_, i) => (
          <div
            key={`csp-${i}`}
            ref={(el) => {
              sparkRefs.current[i] = el;
            }}
            className="fixed top-0 left-0 opacity-0 will-change-transform"
          >
            <div
              className="w-2 h-2 rotate-45 rounded-[2px]"
              style={{ background: accent.ring, boxShadow: `0 0 8px ${accent.glow}` }}
            />
          </div>
        ))}

      {/* 旧元素球 */}
      {item.kind !== 'CONTAINER_BURST' &&
        item.fromEnergies.map((el, idx) => (
          <div
            key={`from-${idx}`}
            ref={(node) => {
              fromRefs.current[idx] = node;
            }}
            className="fixed top-0 left-0 opacity-0 will-change-transform"
          >
            <div
              className="rounded-full p-0.5"
              style={{
                boxShadow: `0 0 14px 2px ${ELEMENT_GLOW[el].glow}`,
                background: `radial-gradient(circle, ${ELEMENT_GLOW[el].main}44 0%, transparent 72%)`,
              }}
            >
              <ElementIcon element={el} size={item.isOpponent ? 'xs' : 'sm'} />
            </div>
          </div>
        ))}

      {/* 新元素球 */}
      {item.kind !== 'CONTAINER_LOAD' &&
        item.toEnergies.map((el, idx) => (
          <div
            key={`to-${idx}`}
            ref={(node) => {
              toRefs.current[idx] = node;
            }}
            className="fixed top-0 left-0 opacity-0 will-change-transform"
          >
            <div
              className="rounded-full p-0.5"
              style={{
                boxShadow: `0 0 16px 3px ${ELEMENT_GLOW[el].glow}, inset 0 0 6px rgba(255,255,255,0.55)`,
                background: `radial-gradient(circle, ${ELEMENT_GLOW[el].main}55 0%, transparent 72%)`,
              }}
            >
              <ElementIcon element={el} size={item.isOpponent ? 'xs' : 'sm'} />
            </div>
          </div>
        ))}

      {/* 转化提示浮标 */}
      <div ref={badgeRef} className="fixed top-0 left-0 opacity-0 will-change-transform">
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-2xl whitespace-nowrap ${accent.pill}`}
        >
          <span className="text-[10px] font-extrabold">{item.sourceLabel}</span>
          {item.kind === 'CONTAINER_LOAD' ? (
            <span className="inline-flex items-center gap-0.5">
              <ElementIcon element={item.fromEnergies[0]!} size="xs" />
            </span>
          ) : item.kind === 'CONTAINER_BURST' ? (
            <span className="text-[11px] font-black text-amber-200">
              返还 {item.toEnergies.length} 能量
            </span>
          ) : (
            <span className="inline-flex items-center gap-1">
              <span className="inline-flex items-center gap-0.5 opacity-80">
                {shownFrom.map((el, i) => (
                  <ElementIcon key={`bf-${i}`} element={el} size="xs" />
                ))}
                {item.fromEnergies.length > 4 && (
                  <span className="text-[10px] font-bold">×{item.fromEnergies.length}</span>
                )}
              </span>
              <span className="text-[11px] font-black text-white">→</span>
              <span className="inline-flex items-center gap-0.5">
                {shownTo.map((el, i) => (
                  <ElementIcon key={`bt-${i}`} element={el} size="xs" />
                ))}
                {item.toEnergies.length > 4 && (
                  <span className="text-[10px] font-bold">×{item.toEnergies.length}</span>
                )}
              </span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. 能量移除 / 弃置 / 消耗动效
 * ============================================================================ */

const REM_SPARK_COUNT = 8;

function SingleEnergyRemovalEffect({
  item,
  soundEnabled,
  onReserveLossPulse,
  onComplete,
}: {
  item: EnergyRemovalVfxItem;
  soundEnabled: boolean;
  onReserveLossPulse: (playerId: string) => void;
  onComplete: (effectId: string) => void;
}) {
  const isCurseWipe = item.kind === 'CURSE_WIPE';
  const sparkSpecs = useMemo(
    () =>
      Array.from({ length: REM_SPARK_COUNT }, (_, i) => ({
        angle: (i / REM_SPARK_COUNT) * Math.PI * 2 + 0.3,
        dist: (item.isOpponent ? 24 : 48) + (i % 3) * (item.isOpponent ? 6 : 12),
      })),
    [item.isOpponent],
  );

  const orbRefs = useRef<(HTMLDivElement | null)[]>([]);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const sparkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const onReserveLossRef = useRef(onReserveLossPulse);
  onReserveLossRef.current = onReserveLossPulse;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let delayTimer = 0;
    let cancelled = false;
    const tracker = createAnchorTracker();

    const begin = () => {
      if (cancelled) return;
      const reserveCenter = resolveReserveCenter(tracker, item.playerId, item.isOpponent);

      const startPoints: Point2D[] = item.energies.map((_, idx) => {
        const captured = item.sourcePoints?.[idx];
        if (captured) return captured;
        const cardId = item.fromCardInstanceIds[idx];
        if (cardId) {
          const cardPt = tracker.getCenter(`[data-inplay-card-id="${cardId}"]`);
          if (cardPt) return cardPt;
        }
        const spread = (idx - (item.energies.length - 1) / 2) * (item.isOpponent ? 14 : 22);
        return { x: reserveCenter.x + spread, y: reserveCenter.y };
      });

      // 消散锚点：若为卡牌消耗且能找到源卡牌，则朝卡牌方向汇聚消散；否则在储备区上方消散
      let vanishCenter: Point2D;
      const sourceCardPt =
        item.kind === 'CARD_COST' && item.sourceCardInstanceId
          ? tracker.getCenter(`[data-inplay-card-id="${item.sourceCardInstanceId}"]`)
          : null;
      if (sourceCardPt) {
        vanishCenter = sourceCardPt;
      } else if (item.kind === 'CONTAINER_CLEAR' && item.sourceCardInstanceId) {
        vanishCenter = resolveCardOrFallbackCenter(
          tracker,
          item.sourceCardInstanceId,
          item.playerId,
          item.isOpponent,
        );
      } else {
        vanishCenter = {
          x: reserveCenter.x + (item.isOpponent ? 46 : 40),
          y: reserveCenter.y - (item.isOpponent ? 28 : 74),
        };
      }

      if (item.fromCardInstanceIds.some((id) => !id)) {
        onReserveLossRef.current(item.playerId);
      }
      playEnergyRemoveSound(soundRef.current, isCurseWipe, item.isOpponent);
      setVisible(true);

      const duration = item.isOpponent ? 880 : 1060;
      const startTime = performance.now();

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);

        // 阶段 1 & 2：能量球升离储备槽 -> 汇聚/散开并碎裂消散
        item.energies.forEach((_, idx) => {
          const node = orbRefs.current[idx];
          if (!node) return;
          const stagger = Math.min(0.14, idx * 0.025);
          const localT = clamp01((rawT - stagger) / (0.68 - stagger * 0.4));
          if (rawT < stagger || localT >= 1) {
            node.style.opacity = '0';
            return;
          }
          const p0 = startPoints[idx]!;
          const spreadAngle =
            ((idx - (item.energies.length - 1) / 2) / Math.max(1, item.energies.length)) * 1.4;
          const endX =
            sourceCardPt
              ? vanishCenter.x
              : vanishCenter.x + Math.sin(spreadAngle) * (item.isOpponent ? 28 : 64);
          const endY =
            sourceCardPt
              ? vanishCenter.y
              : vanishCenter.y - Math.cos(spreadAngle) * (item.isOpponent ? 14 : 34);
          const ctrlX = (p0.x + endX) * 0.5 + (idx % 2 === 0 ? -1 : 1) * (item.isOpponent ? 14 : 32);
          const ctrlY = Math.min(p0.y, endY) - (item.isOpponent ? 18 : 42);
          const p = easeOutCubic(localT);
          const x = quadBezier(p0.x, ctrlX, endX, p);
          const y = quadBezier(p0.y, ctrlY, endY, p);
          const scale =
            localT < 0.45
              ? lerp(0.95, 1.16, localT / 0.45)
              : lerp(1.16, 0.15, easeInCubic((localT - 0.45) / 0.55));
          const opacity =
            localT < 0.14 ? localT / 0.14 : localT > 0.52 ? lerp(1, 0, (localT - 0.52) / 0.48) : 1;
          const rot = localT * (idx % 2 === 0 ? -160 : 160);
          node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
          node.style.opacity = opacity.toFixed(3);
        });

        // 消散冲击环
        if (ringRef.current) {
          const rT = clamp01((rawT - 0.24) / 0.46);
          const rAlpha = rawT < 0.24 || rawT > 0.72 ? 0 : (1 - rT) * 0.85;
          const rScale = lerp(0.35, isCurseWipe ? 2.4 : 1.75, easeOutCubic(rT));
          ringRef.current.style.transform = `translate3d(${vanishCenter.x.toFixed(1)}px, ${vanishCenter.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
          ringRef.current.style.opacity = rAlpha.toFixed(3);
        }

        // 消散星屑
        sparkSpecs.forEach((sp, i) => {
          const node = sparkRefs.current[i];
          if (!node) return;
          const sT = clamp01((rawT - 0.26) / 0.44);
          if (rawT < 0.26 || rawT > 0.72) {
            node.style.opacity = '0';
            return;
          }
          const d = sp.dist * easeOutCubic(sT);
          const sx = vanishCenter.x + Math.cos(sp.angle) * d;
          const sy = vanishCenter.y + Math.sin(sp.angle) * d - sT * 18;
          node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${lerp(1.0, 0.15, sT).toFixed(2)}) rotate(${(sT * 140).toFixed(0)}deg)`;
          node.style.opacity = (sT < 0.2 ? sT / 0.2 : lerp(1, 0, (sT - 0.2) / 0.8)).toFixed(3);
        });

        // 能量移除浮标
        if (badgeRef.current) {
          const bT = clamp01((rawT - 0.08) / 0.88);
          const by = vanishCenter.y - (item.isOpponent ? 16 : 30) - easeOutCubic(bT) * (item.isOpponent ? 22 : 34);
          const bAlpha = bT < 0.16 ? bT / 0.16 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
          badgeRef.current.style.transform = `translate3d(${vanishCenter.x.toFixed(1)}px, ${by.toFixed(1)}px, 0) translate(-50%, -50%)`;
          badgeRef.current.style.opacity = bAlpha.toFixed(3);
        }

        if (rawT >= 1) {
          unsubscribeFrame?.();
          unsubscribeFrame = null;
          onCompleteRef.current(item.id);
        }
      };

      unsubscribeFrame = subscribeVfxFrame(tick);
    };

    if (item.delayMs > 0) {
      delayTimer = window.setTimeout(begin, item.delayMs);
    } else {
      startRafId = window.requestAnimationFrame(begin);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
      tracker.clear();
    };
  }, [item, isCurseWipe, sparkSpecs]);

  const theme =
    item.kind === 'CURSE_WIPE'
      ? {
          ring: 'rgba(244, 63, 94, 0.92)',
          spark: '#fb7185',
          pill: 'bg-rose-950/95 border-rose-400/80 text-rose-100 shadow-rose-500/40',
        }
      : item.kind === 'CARD_COST'
        ? {
            ring: 'rgba(251, 146, 60, 0.9)',
            spark: '#fdba74',
            pill: 'bg-amber-950/95 border-amber-400/75 text-amber-100 shadow-amber-500/35',
          }
        : {
            ring: 'rgba(148, 163, 184, 0.88)',
            spark: '#cbd5e1',
            pill: 'bg-slate-900/95 border-slate-400/70 text-slate-100 shadow-slate-500/30',
          };

  const shownEnergies = item.energies.slice(0, 4);

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[67]"
      style={{ visibility: visible ? 'visible' : 'hidden', contain: 'layout style' }}
    >
      <div
        ref={ringRef}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: item.isOpponent ? 44 : 72,
          height: item.isOpponent ? 44 : 72,
          borderColor: theme.ring,
          boxShadow: `0 0 16px ${theme.ring}`,
        }}
      />

      {sparkSpecs.map((_, i) => (
        <div
          key={`rsp-${i}`}
          ref={(el) => {
            sparkRefs.current[i] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
        >
          <div
            className="w-1.5 h-1.5 rotate-45 rounded-[1px]"
            style={{ background: theme.spark, boxShadow: `0 0 8px ${theme.ring}` }}
          />
        </div>
      ))}

      {item.energies.map((el, idx) => (
        <div
          key={`rem-${idx}`}
          ref={(node) => {
            orbRefs.current[idx] = node;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
        >
          <div
            className="rounded-full p-0.5"
            style={{
              boxShadow: `0 0 14px 2px ${ELEMENT_GLOW[el].glow}`,
              filter: isCurseWipe ? 'saturate(1.25) brightness(0.95)' : undefined,
            }}
          >
            <ElementIcon element={el} size={item.isOpponent ? 'xs' : 'sm'} />
          </div>
        </div>
      ))}

      <div ref={badgeRef} className="fixed top-0 left-0 opacity-0 will-change-transform">
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-2xl whitespace-nowrap ${theme.pill}`}
        >
          <span className="text-[10px] font-extrabold">{item.sourceLabel}</span>
          <span className="text-xs font-black text-rose-300">-{item.energies.length}</span>
          <span className="inline-flex items-center gap-0.5">
            {shownEnergies.map((el, i) => (
              <ElementIcon key={`re-${i}`} element={el} size="xs" />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 3. 水晶消耗 / 扣除 / 偷取汲取 / 卡牌直接增减动效
 * ============================================================================ */

function SingleCrystalStealEffect({
  item,
  soundEnabled,
  onCrystalImpact,
  onComplete,
}: {
  item: Extract<CrystalFlowVfxItem, { kind: 'STEAL' }>;
  soundEnabled: boolean;
  onCrystalImpact: ResourceEffectVfxLayerProps['onCrystalImpact'];
  onComplete: (effectId: string) => void;
}) {
  const streams = useMemo(() => {
    const list: {
      victimId: string;
      shardIndex: number;
      arcBend: number;
      stagger: number;
      spinSign: number;
    }[] = [];
    item.victims.forEach((v, vIdx) => {
      const count = Math.max(1, Math.min(5, computeCrystalShardCount(v.amount)));
      for (let s = 0; s < count; s++) {
        list.push({
          victimId: v.playerId,
          shardIndex: s,
          arcBend: (s % 2 === 0 ? -1 : 1) * (28 + (s % 3) * 18) + vIdx * 10,
          stagger: vIdx * 0.04 + s * 0.045,
          spinSign: s % 2 === 0 ? 1 : -1,
        });
      }
    });
    return list;
  }, [item.victims]);

  const shardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const victimRingRefs = useRef<(HTMLDivElement | null)[]>([]);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const onImpactRef = useRef(onCrystalImpact);
  onImpactRef.current = onCrystalImpact;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let delayTimer = 0;
    let cancelled = false;
    const tracker = createAnchorTracker();

    const begin = () => {
      if (cancelled) return;
      const receiverIsOpp = item.targetPlayerId !== item.viewerId;
      const anyInvolvesViewer =
        !receiverIsOpp || item.victims.some((v) => v.playerId === item.viewerId);

      // 立即在每个被扣除水晶的受害者徽章上触发受击抖动与 -N 浮字
      item.victims.forEach((v) => {
        onImpactRef.current(item.id, v.playerId, -v.amount, item.sourceLabel);
      });
      playCrystalSiphonSound(soundRef.current, !anyInvolvesViewer);
      setVisible(true);

      const duration = anyInvolvesViewer ? 1020 : 880;
      const startTime = performance.now();
      let receiverImpacted = false;
      const landedFlags = new Array<boolean>(streams.length).fill(false);
      let chimes = 0;

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const receiverPos = resolveCrystalCenter(tracker, item.targetPlayerId, receiverIsOpp);

        // 受害者水晶徽章碎裂环
        const victimPositions = item.victims.map((v) =>
          resolveCrystalCenter(tracker, v.playerId, v.playerId !== item.viewerId),
        );
        victimPositions.forEach((pos, idx) => {
          const ring = victimRingRefs.current[idx];
          if (!ring) return;
          const rT = clamp01(rawT / 0.36);
          const rAlpha = rawT > 0.38 ? 0 : (1 - rT) * 0.92;
          const rScale = lerp(0.35, 1.9, easeOutCubic(rT));
          ring.style.transform = `translate3d(${pos.x.toFixed(1)}px, ${pos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
          ring.style.opacity = rAlpha.toFixed(3);
        });

        // 窃取水晶碎片沿弧线从受害者飞向受益者
        streams.forEach((st, idx) => {
          const node = shardRefs.current[idx];
          if (!node) return;
          const startT = 0.06 + st.stagger;
          const endT = Math.min(0.96, startT + 0.56);
          if (rawT < startT) {
            node.style.opacity = '0';
            return;
          }
          const localT = clamp01((rawT - startT) / (endT - startT));
          if (localT >= 1) {
            node.style.opacity = '0';
            if (!landedFlags[idx]) {
              landedFlags[idx] = true;
              if (!receiverImpacted) {
                receiverImpacted = true;
                onImpactRef.current(item.id, item.targetPlayerId, item.gainAmount, item.sourceLabel);
              }
              if (chimes < 4) {
                playCrystalTick(soundRef.current, chimes, !anyInvolvesViewer);
                chimes += 1;
              }
            }
            return;
          }
          const p0 = resolveCrystalCenter(tracker, st.victimId, st.victimId !== item.viewerId);
          const p = easeInOutCubic(localT);
          const ctrlX = (p0.x + receiverPos.x) * 0.5 + st.arcBend;
          const ctrlY = Math.min(p0.y, receiverPos.y) - 64;
          const x = quadBezier(p0.x, ctrlX, receiverPos.x, p);
          const y = quadBezier(p0.y, ctrlY, receiverPos.y, p);
          const scale = localT < 0.25 ? lerp(0.45, 1.18, localT / 0.25) : lerp(1.18, 0.65, (localT - 0.25) / 0.75);
          const opacity = localT < 0.12 ? localT / 0.12 : localT > 0.88 ? lerp(1, 0, (localT - 0.88) / 0.12) : 1;
          const rot = localT * 210 * st.spinSign;
          node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
          node.style.opacity = opacity.toFixed(3);
        });

        // 汲取浮标
        if (badgeRef.current) {
          const cardPos = item.sourceCardInstanceId
            ? tracker.getCenter(`[data-inplay-card-id="${item.sourceCardInstanceId}"]`)
            : null;
          const firstVictimPos = victimPositions[0] ?? receiverPos;
          const anchor = cardPos ?? {
            x: (firstVictimPos.x + receiverPos.x) * 0.5,
            y: (firstVictimPos.y + receiverPos.y) * 0.5,
          };
          const bT = clamp01((rawT - 0.06) / 0.86);
          const by = anchor.y - 24 - easeOutCubic(bT) * 28;
          const bAlpha = bT < 0.16 ? bT / 0.16 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
          badgeRef.current.style.transform = `translate3d(${anchor.x.toFixed(1)}px, ${by.toFixed(1)}px, 0) translate(-50%, -50%)`;
          badgeRef.current.style.opacity = bAlpha.toFixed(3);
        }

        if (rawT >= 1) {
          unsubscribeFrame?.();
          unsubscribeFrame = null;
          if (!receiverImpacted) {
            receiverImpacted = true;
            onImpactRef.current(item.id, item.targetPlayerId, item.gainAmount, item.sourceLabel);
          }
          onCompleteRef.current(item.id);
        }
      };

      unsubscribeFrame = subscribeVfxFrame(tick);
    };

    if (item.delayMs > 0) {
      delayTimer = window.setTimeout(begin, item.delayMs);
    } else {
      startRafId = window.requestAnimationFrame(begin);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
      tracker.clear();
    };
  }, [item, streams]);

  const stealUid = useId();
  const stealGradId = `${stealUid}-st-grad`;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[68]"
      style={{ visibility: visible ? 'visible' : 'hidden', contain: 'layout style' }}
    >
      <SharedFlowCrystalDefs gradId={stealGradId} tone="steal" />
      {item.victims.map((v, idx) => (
        <div
          key={`vr-${v.playerId}-${idx}`}
          ref={(el) => {
            victimRingRefs.current[idx] = el;
          }}
          className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
          style={{
            width: 52,
            height: 52,
            borderColor: 'rgba(244, 63, 94, 0.92)',
            boxShadow: '0 0 18px rgba(244, 63, 94, 0.75)',
          }}
        />
      ))}

      {streams.map((_, idx) => (
        <div
          key={`ss-${idx}`}
          ref={(el) => {
            shardRefs.current[idx] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
          style={{
            filter:
              'drop-shadow(0 0 10px rgba(244, 63, 94, 0.92)) drop-shadow(0 0 16px rgba(192, 132, 252, 0.8))',
          }}
        >
          <FlowCrystalSvg tone="steal" size={18} gradId={stealGradId} />
        </div>
      ))}

      <div ref={badgeRef} className="fixed top-0 left-0 opacity-0 will-change-transform">
        <div className="inline-flex items-center gap-1.5 rounded-full border border-pink-300/80 bg-gradient-to-r from-rose-950/95 via-fuchsia-950/95 to-purple-950/95 px-2.5 py-1 shadow-2xl shadow-pink-500/35 whitespace-nowrap text-pink-100">
          <span className="text-[10px] font-extrabold">{item.sourceLabel}</span>
          <span className="text-xs font-black text-white">💎 +{item.gainAmount}</span>
        </div>
      </div>
    </div>
  );
}

function SingleCrystalLossOrGainEffect({
  item,
  soundEnabled,
  onCrystalImpact,
  onComplete,
}: {
  item: Extract<CrystalFlowVfxItem, { kind: 'LOSS' | 'GAIN' }>;
  soundEnabled: boolean;
  onCrystalImpact: ResourceEffectVfxLayerProps['onCrystalImpact'];
  onComplete: (effectId: string) => void;
}) {
  const isLoss = item.kind === 'LOSS';
  const shardCount = useMemo(
    () => Math.max(1, Math.min(8, computeCrystalShardCount(item.amount))),
    [item.amount],
  );

  const shardSpecs = useMemo(
    () =>
      Array.from({ length: shardCount }, (_, idx) => {
        const frac = shardCount === 1 ? 0.5 : idx / (shardCount - 1);
        const angle = -Math.PI * 0.9 + frac * Math.PI * 1.8;
        const radius = (item.isOpponent ? 32 : 58) + (idx % 3) * (item.isOpponent ? 8 : 14);
        return {
          dx: Math.cos(angle) * radius,
          dy: Math.sin(angle) * radius - (item.isOpponent ? 12 : 20),
          arcBend: (idx % 2 === 0 ? -1 : 1) * (item.isOpponent ? 18 : 36),
          stagger: idx * 0.036,
          spinSign: idx % 2 === 0 ? 1 : -1,
        };
      }),
    [shardCount, item.isOpponent],
  );

  const shardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const ringRef = useRef<HTMLDivElement | null>(null);
  const badgeRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;
  const onImpactRef = useRef(onCrystalImpact);
  onImpactRef.current = onCrystalImpact;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let delayTimer = 0;
    let cancelled = false;
    const tracker = createAnchorTracker();

    const begin = () => {
      if (cancelled) return;
      if (isLoss) {
        onImpactRef.current(item.id, item.playerId, -item.amount, item.sourceLabel);
        playCrystalLossSound(soundRef.current, item.lossKind, item.isOpponent);
      } else {
        playCardCrystalBurstSound(soundRef.current, item.isOpponent);
      }
      setVisible(true);

      const duration = item.isOpponent ? 860 : 1020;
      const startTime = performance.now();
      let gainImpacted = false;
      const landedFlags = new Array<boolean>(shardCount).fill(false);
      let chimes = 0;

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const badgePos = resolveCrystalCenter(tracker, item.playerId, item.isOpponent);
        const cardPos = item.sourceCardInstanceId
          ? tracker.getCenter(`[data-inplay-card-id="${item.sourceCardInstanceId}"]`)
          : null;

        if (isLoss) {
          // 冲击/碎裂环在水晶徽章处爆发
          if (ringRef.current) {
            const rT = clamp01(rawT / 0.42);
            const rAlpha = rawT > 0.44 ? 0 : (1 - rT) * 0.92;
            const rScale = lerp(0.35, item.lossKind === 'PAYMENT' ? 1.8 : 2.35, easeOutCubic(rT));
            ringRef.current.style.transform = `translate3d(${badgePos.x.toFixed(1)}px, ${badgePos.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            ringRef.current.style.opacity = rAlpha.toFixed(3);
          }

          // 水晶碎片飞离：支付消耗且卡牌在场时飞向目标卡牌；否则向外崩裂消散
          const flyToCard = item.lossKind === 'PAYMENT' && cardPos !== null;
          shardSpecs.forEach((spec, idx) => {
            const node = shardRefs.current[idx];
            if (!node) return;
            const startT = spec.stagger;
            const endT = Math.min(0.92, startT + 0.64);
            if (rawT < startT || rawT > endT) {
              node.style.opacity = '0';
              return;
            }
            const localT = clamp01((rawT - startT) / (endT - startT));
            let x: number;
            let y: number;
            if (flyToCard && cardPos) {
              const p = easeInOutCubic(localT);
              const ctrlX = (badgePos.x + cardPos.x) * 0.5 + spec.arcBend;
              const ctrlY = Math.min(badgePos.y, cardPos.y) - 56;
              x = quadBezier(badgePos.x, ctrlX, cardPos.x, p);
              y = quadBezier(badgePos.y, ctrlY, cardPos.y, p);
            } else {
              const p = easeOutCubic(localT);
              x = badgePos.x + spec.dx * p;
              y = badgePos.y + spec.dy * p + localT * localT * 26; // 轻微碎落重力感
            }
            const scale = lerp(1.05, 0.25, localT);
            const opacity = localT < 0.14 ? localT / 0.14 : lerp(1, 0, clamp01((localT - 0.42) / 0.58));
            const rot = localT * 240 * spec.spinSign;
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
            node.style.opacity = opacity.toFixed(3);
          });

          if (badgeRef.current) {
            const bT = clamp01((rawT - 0.04) / 0.88);
            const anchorX = badgePos.x + (item.isOpponent ? 48 : 0);
            const anchorY = badgePos.y - (item.isOpponent ? 26 : 42) - easeOutCubic(bT) * 28;
            const bAlpha = bT < 0.16 ? bT / 0.16 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
            badgeRef.current.style.transform = `translate3d(${anchorX.toFixed(1)}px, ${anchorY.toFixed(1)}px, 0) translate(-50%, -50%)`;
            badgeRef.current.style.opacity = bAlpha.toFixed(3);
          }
        } else {
          // 卡牌效果获得水晶：从卡牌爆发飞入玩家水晶徽章
          const origin =
            cardPos ??
            resolveCardOrFallbackCenter(
              tracker,
              item.sourceCardInstanceId,
              item.playerId,
              item.isOpponent,
            );

          if (ringRef.current) {
            const rT = clamp01(rawT / 0.36);
            const rAlpha = rawT > 0.38 ? 0 : (1 - rT) * 0.88;
            const rScale = lerp(0.3, 1.95, easeOutCubic(rT));
            ringRef.current.style.transform = `translate3d(${origin.x.toFixed(1)}px, ${origin.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            ringRef.current.style.opacity = rAlpha.toFixed(3);
          }

          shardSpecs.forEach((spec, idx) => {
            const node = shardRefs.current[idx];
            if (!node) return;
            const startT = 0.05 + spec.stagger;
            const endT = Math.min(0.96, startT + 0.56);
            if (rawT < startT) {
              node.style.opacity = '0';
              return;
            }
            const localT = clamp01((rawT - startT) / (endT - startT));
            if (localT >= 1) {
              node.style.opacity = '0';
              if (!landedFlags[idx]) {
                landedFlags[idx] = true;
                if (!gainImpacted) {
                  gainImpacted = true;
                  onImpactRef.current(item.id, item.playerId, item.amount, item.sourceLabel);
                }
                if (chimes < 4) {
                  playCrystalTick(soundRef.current, chimes, item.isOpponent);
                  chimes += 1;
                }
              }
              return;
            }
            const fanX = origin.x + spec.dx * 0.55;
            const fanY = origin.y + spec.dy * 0.55;
            let x: number;
            let y: number;
            if (localT < 0.24) {
              const p = easeOutCubic(localT / 0.24);
              x = lerp(origin.x, fanX, p);
              y = lerp(origin.y, fanY, p);
            } else {
              const p = easeInOutCubic((localT - 0.24) / 0.76);
              const ctrlX = (fanX + badgePos.x) * 0.5 + spec.arcBend;
              const ctrlY = Math.min(fanY, badgePos.y) - 52;
              x = quadBezier(fanX, ctrlX, badgePos.x, p);
              y = quadBezier(fanY, ctrlY, badgePos.y, p);
            }
            const scale = localT < 0.24 ? lerp(0.4, 1.12, localT / 0.24) : lerp(1.12, 0.62, (localT - 0.24) / 0.76);
            const opacity = localT < 0.12 ? localT / 0.12 : localT > 0.88 ? lerp(1, 0, (localT - 0.88) / 0.12) : 1;
            const rot = localT * 185 * spec.spinSign;
            node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
            node.style.opacity = opacity.toFixed(3);
          });

          if (badgeRef.current) {
            const bT = clamp01((rawT - 0.06) / 0.84);
            const by = origin.y - 30 - easeOutCubic(bT) * 28;
            const bAlpha = bT < 0.16 ? bT / 0.16 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
            badgeRef.current.style.transform = `translate3d(${origin.x.toFixed(1)}px, ${by.toFixed(1)}px, 0) translate(-50%, -50%)`;
            badgeRef.current.style.opacity = bAlpha.toFixed(3);
          }
        }

        if (rawT >= 1) {
          unsubscribeFrame?.();
          unsubscribeFrame = null;
          if (!isLoss && !gainImpacted) {
            gainImpacted = true;
            onImpactRef.current(item.id, item.playerId, item.amount, item.sourceLabel);
          }
          onCompleteRef.current(item.id);
        }
      };

      unsubscribeFrame = subscribeVfxFrame(tick);
    };

    if (item.delayMs > 0) {
      delayTimer = window.setTimeout(begin, item.delayMs);
    } else {
      startRafId = window.requestAnimationFrame(begin);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
      tracker.clear();
    };
  }, [item, isLoss, shardCount, shardSpecs]);

  const flowUid = useId();
  const flowGradId = `${flowUid}-lg-grad`;

  const pillClass = isLoss
    ? item.lossKind === 'CURSE'
      ? 'bg-gradient-to-r from-purple-950/95 to-rose-950/95 border-rose-400/80 text-rose-100 shadow-rose-500/40'
      : item.lossKind === 'ATTACK'
        ? 'bg-rose-950/95 border-rose-400/85 text-rose-100 shadow-rose-500/45'
        : 'bg-slate-950/95 border-rose-300/75 text-rose-100 shadow-rose-500/30'
    : 'bg-fuchsia-950/95 border-fuchsia-300/80 text-fuchsia-100 shadow-fuchsia-500/35';

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[68]"
      style={{ visibility: visible ? 'visible' : 'hidden', contain: 'layout style' }}
    >
      <SharedFlowCrystalDefs gradId={flowGradId} tone={isLoss ? 'loss' : 'gain'} />
      <div
        ref={ringRef}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: item.isOpponent ? 44 : 64,
          height: item.isOpponent ? 44 : 64,
          borderColor: isLoss ? 'rgba(244, 63, 94, 0.92)' : 'rgba(232, 121, 249, 0.92)',
          boxShadow: isLoss
            ? '0 0 18px rgba(244, 63, 94, 0.72)'
            : '0 0 18px rgba(232, 121, 249, 0.72)',
        }}
      />

      {shardSpecs.map((_, idx) => (
        <div
          key={`clg-${idx}`}
          ref={(el) => {
            shardRefs.current[idx] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
          style={{
            filter: isLoss
              ? 'drop-shadow(0 0 10px rgba(244, 63, 94, 0.92))'
              : 'drop-shadow(0 0 10px rgba(232, 121, 249, 0.92))',
          }}
        >
          <FlowCrystalSvg
            tone={isLoss ? 'loss' : 'gain'}
            size={item.isOpponent ? 14 : 18}
            gradId={flowGradId}
          />
        </div>
      ))}

      <div ref={badgeRef} className="fixed top-0 left-0 opacity-0 will-change-transform">
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 shadow-2xl whitespace-nowrap ${pillClass}`}
        >
          <span className="text-[10px] font-extrabold">{item.sourceLabel}</span>
          <span className={`text-xs font-black ${isLoss ? 'text-rose-200' : 'text-white'}`}>
            💎 {isLoss ? `-${item.amount}` : `+${item.amount}`}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * 全局资源特效浮层：覆盖能量转化（奖励转换/四季之镜/风元素/贪婪坩埚）、
 * 能量移除（溢出/卡牌消耗/清库/容器清空）与水晶消耗/扣除/偷取/卡牌直得。
 */
export const ResourceEffectVfxLayer = memo(function ResourceEffectVfxLayer({
  conversions,
  removals,
  crystalFlows,
  soundEnabled,
  onConversionSlotLand,
  onConversionComplete,
  onReserveLossPulse,
  onRemovalComplete,
  onCrystalImpact,
  onCrystalFlowComplete,
}: ResourceEffectVfxLayerProps) {
  if (conversions.length === 0 && removals.length === 0 && crystalFlows.length === 0) {
    return null;
  }

  return (
    <>
      {conversions.map((item) => (
        <SingleEnergyConversionEffect
          key={item.id}
          item={item}
          soundEnabled={soundEnabled}
          onSlotLand={onConversionSlotLand}
          onComplete={onConversionComplete}
        />
      ))}
      {removals.map((item) => (
        <SingleEnergyRemovalEffect
          key={item.id}
          item={item}
          soundEnabled={soundEnabled}
          onReserveLossPulse={onReserveLossPulse}
          onComplete={onRemovalComplete}
        />
      ))}
      {crystalFlows.map((item) =>
        item.kind === 'STEAL' ? (
          <SingleCrystalStealEffect
            key={item.id}
            item={item}
            soundEnabled={soundEnabled}
            onCrystalImpact={onCrystalImpact}
            onComplete={onCrystalFlowComplete}
          />
        ) : (
          <SingleCrystalLossOrGainEffect
            key={item.id}
            item={item}
            soundEnabled={soundEnabled}
            onCrystalImpact={onCrystalImpact}
            onComplete={onCrystalFlowComplete}
          />
        ),
      )}
    </>
  );
});

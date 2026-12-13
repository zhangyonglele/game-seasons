import type { ElementType } from '@seasons/game-data';
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { computeCrystalShardCount } from '../utils/gameVfxEvents';
import { createAnchorTracker, hideNodeOnce, subscribeVfxFrame } from '../utils/vfxRuntime';
import {
  playCrystalTick,
  playTransmuteCrystallize,
  playTransmuteGather,
} from '../utils/vfxSound';
import { ElementIcon } from './ElementIcon';

export interface Point2D {
  x: number;
  y: number;
}

export interface TransmuteVfxItem {
  id: string;
  playerId: string;
  isOpponent: boolean;
  energies: ElementType[];
  crystalsGained: number;
  source: string;
  /** 是否叠加了强化晶化或卡牌特效晶化 */
  isEnhanced: boolean;
  /** 预先捕获的每枚被晶化元素的起始屏幕坐标（缺省时自动按储备区锚点计算） */
  sourcePoints?: Point2D[];
}

interface TransmuteVfxLayerProps {
  effects: readonly TransmuteVfxItem[];
  crystalPulses?: ReadonlyMap<string, { playerId: string; delta: number; key: number; anchorPoint?: Point2D }>;
  soundEnabled: boolean;
  onCrystalImpact: (effectId: string, playerId: string, crystalsGained: number) => void;
  onComplete: (effectId: string) => void;
}

const ELEMENT_GLOW: Record<ElementType, { main: string; glow: string }> = {
  water: { main: '#38bdf8', glow: 'rgba(56, 189, 248, 0.85)' },
  earth: { main: '#b87642', glow: 'rgba(184, 118, 66, 0.85)' },
  fire: { main: '#fb923c', glow: 'rgba(251, 146, 60, 0.9)' },
  air: { main: '#b8f3eb', glow: 'rgba(184, 243, 235, 0.88)' },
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

/** 晶莹多面体紫晶 SVG（复用父层共享渐变 ID，避免 12 枚碎片重复建 <defs>） */
function FacetedCrystalSvg({
  enhanced,
  size,
  gradId,
  facetId,
}: {
  enhanced: boolean;
  size: number;
  gradId: string;
  facetId: string;
}) {
  return (
    <svg
      width={size}
      height={size * 1.28}
      viewBox="0 0 28 36"
      fill="none"
      aria-hidden="true"
      className="overflow-visible"
    >
      {/* 外轮廓 */}
      <polygon
        points="14,1 25,13 14,35 3,13"
        fill={`url(#${gradId})`}
        stroke={enhanced ? '#fde047' : '#f5d0fe'}
        strokeWidth="1.4"
      />
      {/* 左上高光面 */}
      <polygon points="14,1 14,17 3,13" fill="#ffffff" fillOpacity="0.38" />
      {/* 右上折射面 */}
      <polygon points="14,1 25,13 14,17" fill={`url(#${facetId})`} />
      {/* 下半深邃切面 */}
      <polygon points="14,17 25,13 14,35" fill="#581c87" fillOpacity="0.45" />
      {/* 内部高光棱 */}
      <line x1="14" y1="3" x2="14" y2="32" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="0.9" />
    </svg>
  );
}

const SPARKLE_COUNT = 10;

interface SingleTransmuteEffectProps {
  item: TransmuteVfxItem;
  soundEnabled: boolean;
  onCrystalImpact: (effectId: string, playerId: string, crystalsGained: number) => void;
  onComplete: (effectId: string) => void;
}

function SingleTransmuteEffect({
  item,
  soundEnabled,
  onCrystalImpact,
  onComplete,
}: SingleTransmuteEffectProps) {
  const shardCount = useMemo(
    () => Math.max(1, computeCrystalShardCount(item.crystalsGained)),
    [item.crystalsGained],
  );

  // 为每枚碎片预先生成稳定的扇出偏移与弧线角度
  const shardSpecs = useMemo(() => {
    return Array.from({ length: shardCount }, (_, idx) => {
      const frac = shardCount === 1 ? 0.5 : idx / (shardCount - 1);
      const fanAngle = -Math.PI * 0.85 + frac * Math.PI * 1.7;
      const fanRadius = (item.isOpponent ? 22 : 44) + (idx % 3) * (item.isOpponent ? 6 : 12);
      const arcBend = (idx % 2 === 0 ? -1 : 1) * (24 + (idx % 3) * 18);
      const spinSign = idx % 2 === 0 ? 1 : -1;
      return {
        fanX: Math.cos(fanAngle) * fanRadius,
        fanY: Math.sin(fanAngle) * fanRadius * 0.72,
        arcBend,
        spinSign,
        staggerNorm: idx * (item.isOpponent ? 0.022 : 0.026),
      };
    });
  }, [shardCount, item.isOpponent]);

  const sparkleAngles = useMemo(
    () =>
      Array.from({ length: SPARKLE_COUNT }, (_, i) => ({
        angle: (i / SPARKLE_COUNT) * Math.PI * 2 + (i % 2) * 0.18,
        dist: (item.isOpponent ? 36 : 74) + (i % 3) * (item.isOpponent ? 8 : 16),
      })),
    [item.isOpponent],
  );

  const energyRefs = useRef<(HTMLDivElement | null)[]>([]);
  const shardRefs = useRef<(HTMLDivElement | null)[]>([]);
  const sparkleRefs = useRef<(HTMLDivElement | null)[]>([]);
  const nexusCircleRef = useRef<HTMLDivElement | null>(null);
  const nexusFlashRef = useRef<HTMLDivElement | null>(null);
  const ring1Ref = useRef<HTMLDivElement | null>(null);
  const ring2Ref = useRef<HTMLDivElement | null>(null);
  const yieldBadgeRef = useRef<HTMLDivElement | null>(null);
  const masterCrystalRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onImpactRef = useRef(onCrystalImpact);
  onImpactRef.current = onCrystalImpact;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let cancelled = false;
    const tracker = createAnchorTracker();
    const hiddenMap = new WeakMap<HTMLElement, boolean>();

    const startAnimation = () => {
      if (cancelled) return;

      const winW = window.innerWidth;
      const winH = window.innerHeight;

      // 1. 解析起点坐标列表（每枚被晶化元素）
      const reserveRect = tracker.getRect(`[data-reserve-anchor="${item.playerId}"]`);
      const fallbackCenter: Point2D = reserveRect
        ? { x: reserveRect.left + reserveRect.width / 2, y: reserveRect.top + reserveRect.height / 2 }
        : item.isOpponent
          ? { x: 145, y: 180 }
          : { x: Math.min(260, winW * 0.18), y: winH - 135 };

      const startPoints: Point2D[] = item.energies.map((_, idx) => {
        const captured = item.sourcePoints?.[idx];
        if (captured) return captured;
        const spread = (idx - (item.energies.length - 1) / 2) * (item.isOpponent ? 14 : 24);
        return {
          x: fallbackCenter.x + spread,
          y: fallbackCenter.y + ((idx % 2) * 6 - 3),
        };
      });

      // 2. 计算炼金晶化阵（Nexus）中心点
      let nexus: Point2D;
      if (item.isOpponent) {
        const oppRect = tracker.getRect(`[data-opponent-id="${item.playerId}"]`);
        nexus = oppRect
          ? {
              x: Math.min(winW - 80, oppRect.left + oppRect.width + 44),
              y: Math.max(96, Math.min(winH - 120, oppRect.top + oppRect.height * 0.42)),
            }
          : { x: 310, y: 200 };
      } else {
        nexus = {
          x: Math.max(winW * 0.36, Math.min(winW * 0.56, fallbackCenter.x + 190)),
          y: Math.max(180, Math.min(winH * 0.56, fallbackCenter.y - 185)),
        };
      }

      const crystalSelector = `[data-crystal-anchor="${item.playerId}"]`;
      const measureCrystalTarget = (): Point2D => {
        const live = tracker.getCenter(crystalSelector);
        if (live) return live;
        return item.isOpponent ? { x: 220, y: 110 } : { x: 260, y: winH - 220 };
      };

      // 阶段 1 音效：元素汇聚
      playTransmuteGather(soundEnabledRef.current, item.energies.length, item.isOpponent);
      setVisible(true);

      const duration = item.isOpponent ? 1040 : 1280;
      const startTime = performance.now();
      let crystallizeSoundPlayed = false;
      let impactNotified = false;
      const shardLandedFlags = new Array<boolean>(shardCount).fill(false);
      let chimesPlayed = 0;

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const target = measureCrystalTarget();

        // ---------- 阶段 1 (0.00 -> 0.36)：元素球脱离储备槽，螺旋汇聚至炼金阵心 ----------
        item.energies.forEach((_, idx) => {
          const node = energyRefs.current[idx];
          if (!node) return;

          const stagger = Math.min(0.08, idx * 0.018);
          const localT = clamp01((rawT - stagger) / (0.35 - stagger * 0.5));

          if (rawT >= 0.39) {
            hideNodeOnce(node, hiddenMap);
            return;
          }

          const p0 = startPoints[idx]!;
          const p = easeInOutCubic(localT);
          // 弯曲控制点 + 末段螺旋收缩
          const sideSign = idx % 2 === 0 ? -1 : 1;
          const ctrlX = (p0.x + nexus.x) * 0.5 + sideSign * (item.isOpponent ? 26 : 64);
          const ctrlY = Math.min(p0.y, nexus.y) - (item.isOpponent ? 26 : 56);

          let x = quadBezier(p0.x, ctrlX, nexus.x, p);
          let y = quadBezier(p0.y, ctrlY, nexus.y, p);

          // 临近圆心时加入轻盈漩涡感
          const swirlAmp = Math.sin(localT * Math.PI) * (item.isOpponent ? 12 : 24);
          const swirlAngle = localT * Math.PI * 2.4 + (idx / Math.max(1, item.energies.length)) * Math.PI * 2;
          x += Math.cos(swirlAngle) * swirlAmp;
          y += Math.sin(swirlAngle) * swirlAmp;

          const scale =
            localT < 0.72
              ? lerp(0.95, 1.18, easeOutCubic(localT / 0.72))
              : lerp(1.18, 0.25, easeInCubic((localT - 0.72) / 0.28));
          const opacity = localT > 0.85 ? lerp(1, 0, (localT - 0.85) / 0.15) : Math.min(1, localT * 6);
          const rot = localT * 240 * sideSign;

          node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
          node.style.opacity = opacity.toFixed(3);
          hiddenMap.set(node, false);
        });

        // ---------- 炼金法阵光环 (0.06 -> 0.72) ----------
        if (nexusCircleRef.current) {
          if (rawT > 0.76) {
            hideNodeOnce(nexusCircleRef.current, hiddenMap);
          } else {
            let circleOpacity = 0;
            let circleScale = 0.4;
            if (rawT < 0.34) {
              const p = easeOutCubic(clamp01((rawT - 0.04) / 0.3));
              circleOpacity = p * 0.88;
              circleScale = lerp(0.35, 1.0, p);
            } else if (rawT < 0.52) {
              const p = (rawT - 0.34) / 0.18;
              circleOpacity = lerp(0.95, 0.78, p);
              circleScale = lerp(1.0, 1.24, easeOutCubic(p));
            } else {
              const p = clamp01((rawT - 0.52) / 0.22);
              circleOpacity = lerp(0.78, 0, p);
              circleScale = lerp(1.24, 1.48, p);
            }
            const rotDeg = rawT * 290;
            nexusCircleRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${circleScale.toFixed(3)}) rotate(${rotDeg.toFixed(1)}deg)`;
            nexusCircleRef.current.style.opacity = circleOpacity.toFixed(3);
            hiddenMap.set(nexusCircleRef.current, false);
          }
        }

        // ---------- 阶段 2 (0.34 -> 0.58)：晶化坍缩爆闪 + 冲击波 + 紫晶显形 + 收益浮标 ----------
        if (rawT >= 0.34 && !crystallizeSoundPlayed) {
          crystallizeSoundPlayed = true;
          playTransmuteCrystallize(soundEnabledRef.current, item.isEnhanced, item.isOpponent);
        }

        if (nexusFlashRef.current) {
          if (rawT < 0.32 || rawT > 0.56) {
            hideNodeOnce(nexusFlashRef.current, hiddenMap);
          } else {
            const flashT = clamp01((rawT - 0.32) / 0.22);
            const flashAlpha = flashT < 0.25 ? flashT / 0.25 : 1 - (flashT - 0.25) / 0.75;
            const flashScale = lerp(0.45, 1.85, easeOutCubic(flashT));
            nexusFlashRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${flashScale.toFixed(3)})`;
            nexusFlashRef.current.style.opacity = (flashAlpha * 0.95).toFixed(3);
            hiddenMap.set(nexusFlashRef.current, false);
          }
        }

        if (ring1Ref.current) {
          if (rawT < 0.34 || rawT > 0.65) {
            hideNodeOnce(ring1Ref.current, hiddenMap);
          } else {
            const rT = clamp01((rawT - 0.34) / 0.3);
            const rAlpha = (1 - rT) * 0.92;
            const rScale = lerp(0.28, 2.05, easeOutCubic(rT));
            ring1Ref.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            ring1Ref.current.style.opacity = rAlpha.toFixed(3);
            hiddenMap.set(ring1Ref.current, false);
          }
        }

        if (ring2Ref.current) {
          if (rawT < 0.39 || rawT > 0.72) {
            hideNodeOnce(ring2Ref.current, hiddenMap);
          } else {
            const rT = clamp01((rawT - 0.39) / 0.32);
            const rAlpha = (1 - rT) * 0.68;
            const rScale = lerp(0.25, 2.45, easeOutCubic(rT));
            ring2Ref.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${rScale.toFixed(3)})`;
            ring2Ref.current.style.opacity = rAlpha.toFixed(3);
            hiddenMap.set(ring2Ref.current, false);
          }
        }

        // 中央母晶短暂凝聚裂变 (0.33 -> 0.55)
        if (masterCrystalRef.current) {
          if (rawT < 0.33 || rawT > 0.56) {
            hideNodeOnce(masterCrystalRef.current, hiddenMap);
          } else {
            const mT = (rawT - 0.33) / 0.23;
            const mScale =
              mT < 0.45
                ? lerp(0.2, 1.32, easeOutCubic(mT / 0.45))
                : lerp(1.32, 0.55, easeInCubic((mT - 0.45) / 0.55));
            const mOpacity = mT < 0.35 ? mT / 0.35 : lerp(1, 0, (mT - 0.35) / 0.65);
            masterCrystalRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${nexus.y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${mScale.toFixed(3)})`;
            masterCrystalRef.current.style.opacity = mOpacity.toFixed(3);
            hiddenMap.set(masterCrystalRef.current, false);
          }
        }

        // 星屑粒子向四周迸散
        sparkleAngles.forEach((sp, i) => {
          const node = sparkleRefs.current[i];
          if (!node) return;
          if (rawT < 0.34 || rawT > 0.68) {
            hideNodeOnce(node, hiddenMap);
            return;
          }
          const sT = clamp01((rawT - 0.34) / 0.34);
          const d = sp.dist * easeOutCubic(sT);
          const sx = nexus.x + Math.cos(sp.angle) * d;
          const sy = nexus.y + Math.sin(sp.angle) * d;
          const sScale = lerp(1.15, 0.2, sT);
          const sOpacity = sT < 0.2 ? sT / 0.2 : lerp(1, 0, (sT - 0.2) / 0.8);
          node.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${sScale.toFixed(2)}) rotate(${(sT * 180).toFixed(0)}deg)`;
          node.style.opacity = sOpacity.toFixed(3);
          hiddenMap.set(node, false);
        });

        // 炼金晶化收益浮标 (+N 💎)
        if (yieldBadgeRef.current) {
          if (rawT < 0.35 || rawT > 0.88) {
            hideNodeOnce(yieldBadgeRef.current, hiddenMap);
          } else {
            const bT = clamp01((rawT - 0.35) / 0.53);
            const riseY = nexus.y - (item.isOpponent ? 18 : 34) - easeOutCubic(bT) * (item.isOpponent ? 24 : 38);
            const bScale = bT < 0.2 ? lerp(0.65, 1.12, easeOutCubic(bT / 0.2)) : lerp(1.12, 0.98, (bT - 0.2) / 0.8);
            const bOpacity =
              bT < 0.16 ? bT / 0.16 : bT > 0.72 ? lerp(1, 0, (bT - 0.72) / 0.28) : 1;
            yieldBadgeRef.current.style.transform = `translate3d(${nexus.x.toFixed(1)}px, ${riseY.toFixed(1)}px, 0) translate(-50%, -50%) scale(${bScale.toFixed(3)})`;
            yieldBadgeRef.current.style.opacity = bOpacity.toFixed(3);
            hiddenMap.set(yieldBadgeRef.current, false);
          }
        }

        // ---------- 阶段 3 (0.48 -> 1.00)：紫晶碎片裂变散射，沿弧线飞入玩家水晶计数徽章 ----------
        shardSpecs.forEach((spec, idx) => {
          const node = shardRefs.current[idx];
          if (!node) return;

          const startT = 0.46 + spec.staggerNorm;
          const endT = Math.min(0.99, startT + 0.4);
          if (rawT < startT) {
            hideNodeOnce(node, hiddenMap);
            return;
          }

          const localT = clamp01((rawT - startT) / (endT - startT));
          if (localT >= 1) {
            hideNodeOnce(node, hiddenMap);
            if (!shardLandedFlags[idx]) {
              shardLandedFlags[idx] = true;
              if (!impactNotified) {
                impactNotified = true;
                onImpactRef.current(item.id, item.playerId, item.crystalsGained);
              }
              if (chimesPlayed < 6) {
                playCrystalTick(soundEnabledRef.current, chimesPlayed, item.isOpponent);
                chimesPlayed += 1;
              }
            }
            return;
          }

          // 前 24% 从阵心向外扇形绽开，后 76% 加速弯弧精准射入水晶徽章
          let x: number;
          let y: number;
          let scale: number;
          let rot: number;

          const fanPointX = nexus.x + spec.fanX;
          const fanPointY = nexus.y + spec.fanY;

          if (localT < 0.24) {
            const p = easeOutCubic(localT / 0.24);
            x = lerp(nexus.x, fanPointX, p);
            y = lerp(nexus.y, fanPointY, p);
            scale = lerp(0.35, 1.05, p);
            rot = lerp(0, 22 * spec.spinSign, p);
          } else {
            const p = easeInOutCubic((localT - 0.24) / 0.76);
            const ctrlX = (fanPointX + target.x) * 0.5 + spec.arcBend;
            const ctrlY = Math.min(fanPointY, target.y) - (item.isOpponent ? 18 : 34);
            x = quadBezier(fanPointX, ctrlX, target.x, p);
            y = quadBezier(fanPointY, ctrlY, target.y, p);
            scale = lerp(1.05, 0.58, p);
            rot = lerp(22 * spec.spinSign, 165 * spec.spinSign, p);
          }

          const opacity = localT < 0.12 ? localT / 0.12 : localT > 0.88 ? lerp(1, 0, (localT - 0.88) / 0.12) : 1;
          node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
          node.style.opacity = opacity.toFixed(3);
          hiddenMap.set(node, false);
        });

        if (rawT >= 1) {
          unsubscribeFrame?.();
          unsubscribeFrame = null;
          if (!impactNotified) {
            impactNotified = true;
            onImpactRef.current(item.id, item.playerId, item.crystalsGained);
          }
          onCompleteRef.current(item.id);
        }
      };

      unsubscribeFrame = subscribeVfxFrame(tick);
    };

    startRafId = window.requestAnimationFrame(startAnimation);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
      tracker.clear();
    };
  }, [item, shardCount, shardSpecs, sparkleAngles]);

  const nexusUid = useId();
  const nexusBgId = `${nexusUid}-nexus-bg`;
  const crystalGradId = `${nexusUid}-c-grad`;
  const crystalFacetId = `${nexusUid}-c-facet`;
  const circleSize = item.isOpponent ? 76 : 132;
  const shardSvgSize = item.isOpponent ? 14 : 20;
  const sourceTag =
    item.source === 'BALANCE_OF_ISHTAR'
      ? '伊什塔尔天平'
      : item.source === 'POTION_OF_LIFE'
        ? '生命药水'
        : item.isEnhanced
          ? '强化晶化'
          : '能量晶化';

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[68]"
      style={{ visibility: visible ? 'visible' : 'hidden', contain: 'layout style' }}
    >
      {/* 共享水晶渐变定义（避免每枚碎片各自创建重复 <defs>） */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <linearGradient id={crystalGradId} x1="4" y1="2" x2="24" y2="34" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={item.isEnhanced ? '#fef08a' : '#fae8ff'} />
            <stop offset="38%" stopColor="#e879f9" />
            <stop offset="100%" stopColor="#9333ea" />
          </linearGradient>
          <linearGradient id={crystalFacetId} x1="14" y1="2" x2="24" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#d946ef" stopOpacity="0.25" />
          </linearGradient>
        </defs>
      </svg>
      {/* 炼金晶化星盘法阵 */}
      <div
        ref={nexusCircleRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform"
        style={{ width: circleSize, height: circleSize }}
      >
        <svg viewBox="0 0 120 120" className="w-full h-full overflow-visible" aria-hidden="true">
          <defs>
            <radialGradient id={nexusBgId} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(232,121,249,0.42)" />
              <stop offset="55%" stopColor="rgba(168,85,247,0.16)" />
              <stop offset="100%" stopColor="rgba(168,85,247,0)" />
            </radialGradient>
          </defs>
          <circle cx="60" cy="60" r="56" fill={`url(#${nexusBgId})`} />
          <circle
            cx="60"
            cy="60"
            r="48"
            fill="none"
            stroke={item.isEnhanced ? '#fde047' : '#e879f9'}
            strokeWidth="1.6"
            strokeDasharray="6 4"
            strokeOpacity="0.85"
          />
          <circle
            cx="60"
            cy="60"
            r="36"
            fill="none"
            stroke="#f5d0fe"
            strokeWidth="1"
            strokeOpacity="0.65"
          />
          {/* 六芒炼金阵星纹 */}
          <polygon
            points="60,14 99,82 21,82"
            fill="none"
            stroke={item.isEnhanced ? '#fde047' : '#f0abfc'}
            strokeWidth="1.2"
            strokeOpacity="0.7"
          />
          <polygon
            points="60,106 99,38 21,38"
            fill="none"
            stroke="#c084fc"
            strokeWidth="1.2"
            strokeOpacity="0.7"
          />
        </svg>
      </div>

      {/* 晶化坍缩核心白品红爆闪 */}
      <div
        ref={nexusFlashRef}
        className="fixed top-0 left-0 opacity-0 rounded-full will-change-transform"
        style={{
          width: item.isOpponent ? 62 : 108,
          height: item.isOpponent ? 62 : 108,
          background: item.isEnhanced
            ? 'radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(253,224,71,0.8) 32%, rgba(232,121,249,0.45) 62%, transparent 78%)'
            : 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(240,171,252,0.82) 34%, rgba(192,132,252,0.42) 64%, transparent 78%)',
        }}
      />

      {/* 双重扩散冲击波环 */}
      <div
        ref={ring1Ref}
        className="fixed top-0 left-0 opacity-0 rounded-full border-2 will-change-transform"
        style={{
          width: item.isOpponent ? 56 : 92,
          height: item.isOpponent ? 56 : 92,
          borderColor: item.isEnhanced ? 'rgba(253, 224, 71, 0.92)' : 'rgba(240, 171, 252, 0.92)',
          boxShadow: '0 0 18px rgba(232, 121, 249, 0.7)',
        }}
      />
      <div
        ref={ring2Ref}
        className="fixed top-0 left-0 opacity-0 rounded-full border will-change-transform"
        style={{
          width: item.isOpponent ? 56 : 92,
          height: item.isOpponent ? 56 : 92,
          borderColor: 'rgba(192, 132, 252, 0.75)',
        }}
      />

      {/* 母晶凝结态 */}
      <div
        ref={masterCrystalRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform"
        style={{
          filter: item.isEnhanced
            ? 'drop-shadow(0 0 16px rgba(253,224,71,0.95)) drop-shadow(0 0 26px rgba(232,121,249,0.85))'
            : 'drop-shadow(0 0 16px rgba(240,171,252,0.95))',
        }}
      >
        <FacetedCrystalSvg
          enhanced={item.isEnhanced}
          size={item.isOpponent ? 24 : 36}
          gradId={crystalGradId}
          facetId={crystalFacetId}
        />
      </div>

      {/* 迸射星屑 */}
      {sparkleAngles.map((_, i) => (
        <div
          key={`sp-${i}`}
          ref={(el) => {
            sparkleRefs.current[i] = el;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
        >
          <div
            className="w-2 h-2 rotate-45 rounded-[2px]"
            style={{
              background:
                i % 2 === 0
                  ? item.isEnhanced
                    ? '#fef08a'
                    : '#f5d0fe'
                  : '#e879f9',
              boxShadow: '0 0 8px rgba(240, 171, 252, 0.95)',
            }}
          />
        </div>
      ))}

      {/* 阶段 1 飞行元素球 */}
      {item.energies.map((el, idx) => {
        const colors = ELEMENT_GLOW[el];
        return (
          <div
            key={`el-${idx}`}
            ref={(node) => {
              energyRefs.current[idx] = node;
            }}
            className="fixed top-0 left-0 opacity-0 will-change-transform"
          >
            <div
              className="rounded-full p-0.5"
              style={{
                boxShadow: `0 0 16px 3px ${colors.glow}, inset 0 0 6px rgba(255,255,255,0.5)`,
                background: `radial-gradient(circle, ${colors.main}44 0%, transparent 72%)`,
              }}
            >
              <ElementIcon element={el} size={item.isOpponent ? 'sm' : 'md'} />
            </div>
          </div>
        );
      })}

      {/* 阶段 3 飞向水晶计数徽章的多面体紫晶碎片 */}
      {shardSpecs.map((_, idx) => (
        <div
          key={`sh-${idx}`}
          ref={(node) => {
            shardRefs.current[idx] = node;
          }}
          className="fixed top-0 left-0 opacity-0 will-change-transform"
          style={{
            filter: item.isEnhanced
              ? 'drop-shadow(0 0 10px rgba(253,224,71,0.9)) drop-shadow(0 0 14px rgba(232,121,249,0.85))'
              : 'drop-shadow(0 0 10px rgba(232,121,249,0.92))',
          }}
        >
          <FacetedCrystalSvg
            enhanced={item.isEnhanced}
            size={shardSvgSize}
            gradId={crystalGradId}
            facetId={crystalFacetId}
          />
        </div>
      ))}

      {/* 晶化收益悬浮徽章 */}
      <div
        ref={yieldBadgeRef}
        className="fixed top-0 left-0 opacity-0 will-change-transform"
      >
        <div
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 shadow-2xl whitespace-nowrap ${
            item.isEnhanced
              ? 'bg-gradient-to-r from-fuchsia-950/95 via-purple-950/95 to-amber-950/95 border-amber-300/80 text-amber-100 shadow-fuchsia-500/40'
              : 'bg-fuchsia-950/95 border-fuchsia-300/75 text-fuchsia-100 shadow-fuchsia-500/35'
          }`}
        >
          <span className="text-[10px] font-bold opacity-85">{sourceTag}</span>
          <span className="inline-flex items-center gap-0.5 text-sm font-black text-white">
            <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-fuchsia-300" aria-hidden="true">
              <path d="M12 2L4 9.5L12 22L20 9.5L12 2ZM12 5.3L16.8 9.7L12 17.7L7.2 9.7L12 5.3Z" />
            </svg>
            +{item.crystalsGained}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * 全局能量晶化动效浮层（60fps GPU 合成）：
 * 阶段 1 元素从储备区飞离汇聚 → 阶段 2 炼金阵心坍缩爆闪凝结为紫晶 → 阶段 3 水晶碎片沿弧线飞入水晶槽。
 */
export const TransmuteVfxLayer = memo(function TransmuteVfxLayer({
  effects,
  crystalPulses,
  soundEnabled,
  onCrystalImpact,
  onComplete,
}: TransmuteVfxLayerProps) {
  const pulseList = crystalPulses ? Array.from(crystalPulses.values()).filter((p) => p.anchorPoint) : [];
  if (effects.length === 0 && pulseList.length === 0) return null;

  return (
    <>
      {effects.map((item) => (
        <SingleTransmuteEffect
          key={item.id}
          item={item}
          soundEnabled={soundEnabled}
          onCrystalImpact={onCrystalImpact}
          onComplete={onComplete}
        />
      ))}
      {pulseList.map((pulse) => {
        const isLoss = pulse.delta < 0;
        return (
          <div
            key={`cp-${pulse.key}`}
            className="fixed pointer-events-none z-[69]"
            style={{
              left: pulse.anchorPoint!.x,
              top: pulse.anchorPoint!.y - 6,
            }}
          >
            <span
              className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full border text-white text-xs font-black shadow-lg whitespace-nowrap ${
                isLoss
                  ? 'crystal-loss-float bg-gradient-to-r from-rose-600 to-red-600 border-rose-200/85 shadow-rose-500/55'
                  : 'crystal-delta-float bg-gradient-to-r from-fuchsia-500 to-purple-500 border-fuchsia-200/80 shadow-fuchsia-500/50'
              }`}
            >
              {isLoss ? pulse.delta : `+${pulse.delta}`}
            </span>
          </div>
        );
      })}
    </>
  );
});

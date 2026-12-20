import type { CardInstance } from '@seasons/engine';
import { getCardDefinition, type PlayerCount, type Season } from '@seasons/game-data';
import { memo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  playCardDealFlutter,
  playCardFlipReveal,
  playCardHandLand,
  playCardPackPass,
} from '../utils/cardSound';
import type { BucketTheme } from '../utils/preludeVfx';
import { createAnchorTracker, subscribeVfxFrame } from '../utils/vfxRuntime';
import { CardBackView } from './CardBackView';
import type { SimpleRect } from './CardDrawFlightLayer';
import { PowerCard } from './PowerCard';

export type PreludeFlightKind =
  | 'PACK_DEAL_IN'
  | 'PICK_TO_DRAFTED'
  | 'PACK_PASS_OUT'
  | 'SPLIT_MOVE'
  | 'DRAFT_STAGE_MOVE';

export interface PreludeFlightItem {
  id: string;
  kind: PreludeFlightKind;
  cardId: number;
  instance: CardInstance;
  cardInstanceId: string;
  /** 动态查询落点 DOM 元素的 CSS 选择器 */
  targetSelector?: string;
  /** 兜底落点选择器（如已选牌库抽屉折叠时的标题按钮） */
  fallbackTargetSelector?: string;
  /** 捕获的起点屏幕矩形 */
  startRect?: SimpleRect;
  /** 发牌来源：首轮从牌堆发出，后续轮次从左侧顺时针接包 */
  dealOrigin?: 'DECK' | 'LEFT_PASS';
  /** 传包容器参考矩形（用于计算顺时针聚拢与右出轨迹） */
  packAreaRect?: SimpleRect;
  /** 分堆目标年份主题色 */
  theme?: BucketTheme;
  /** 错峰延迟（ms） */
  delayMs: number;
  /** 错峰序号（用于微调扇角与音效） */
  staggerIndex: number;
  /** 同批次总数 */
  batchSize: number;
  /** 静默音效（批量飞行时节流声音避免堆叠） */
  muteAudio?: boolean;
}

interface PreludeCardVfxLayerProps {
  flights: readonly PreludeFlightItem[];
  season: Season;
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  soundEnabled: boolean;
  onFlightComplete: (flight: PreludeFlightItem) => void;
}

const CARD_W = 156;
const CARD_H = 182;

const THEME_AURA: Record<BucketTheme, string> = {
  amber: 'radial-gradient(circle, rgba(251,191,36,0.62) 0%, rgba(245,158,11,0.28) 52%, transparent 76%)',
  sky: 'radial-gradient(circle, rgba(56,189,248,0.62) 0%, rgba(14,165,233,0.28) 52%, transparent 76%)',
  violet: 'radial-gradient(circle, rgba(167,139,250,0.64) 0%, rgba(124,58,237,0.3) 52%, transparent 76%)',
  slate: 'radial-gradient(circle, rgba(226,232,240,0.45) 0%, rgba(148,163,184,0.2) 52%, transparent 76%)',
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

function easeOutBack(t: number): number {
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

function quadBezier(p0: number, p1: number, p2: number, t: number): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

function rectCenter(r: SimpleRect): { x: number; y: number } {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function getDuration(kind: PreludeFlightKind): number {
  switch (kind) {
    case 'PACK_DEAL_IN':
      return 560;
    case 'PICK_TO_DRAFTED':
      return 620;
    case 'PACK_PASS_OUT':
      return 540;
    case 'SPLIT_MOVE':
      return 450;
    case 'DRAFT_STAGE_MOVE':
      return 360;
  }
}

interface SinglePreludeFlightProps {
  flight: PreludeFlightItem;
  season: Season;
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  soundEnabled: boolean;
  onComplete: (flight: PreludeFlightItem) => void;
}

const SinglePreludeFlight = memo(function SinglePreludeFlight({
  flight,
  season,
  playerCount,
  useBgaBalanceErrata,
  soundEnabled,
  onComplete,
}: SinglePreludeFlightProps) {
  const moveRef = useRef<HTMLDivElement | null>(null);
  const flipRef = useRef<HTMLDivElement | null>(null);
  const auraRef = useRef<HTMLDivElement | null>(null);
  const glintRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  const def = getCardDefinition(flight.cardId);
  const isItem = def.category === 'ITEM';

  useEffect(() => {
    let startRafId = 0;
    let unsubscribeFrame: (() => void) | null = null;
    let delayTimer = 0;
    let cancelled = false;
    let flipSoundPlayed = false;
    let lastEndRect: SimpleRect | null = null;
    const tracker = createAnchorTracker();

    const startAnimation = () => {
      if (cancelled) return;

      const measuredFrontCard = moveRef.current?.querySelector<HTMLElement>(
        '[data-flight-front-card] > *',
      );
      const boxW =
        measuredFrontCard && measuredFrontCard.offsetWidth > 0
          ? measuredFrontCard.offsetWidth
          : CARD_W;
      const boxH =
        measuredFrontCard && measuredFrontCard.offsetHeight > 0
          ? measuredFrontCard.offsetHeight
          : CARD_H;
      if (moveRef.current) {
        moveRef.current.style.width = `${boxW}px`;
        moveRef.current.style.height = `${boxH}px`;
      }

      const winW = window.innerWidth;
      const winH = window.innerHeight;
      const packArea = flight.packAreaRect ?? {
        left: winW * 0.1,
        top: winH * 0.22,
        width: winW * 0.8,
        height: 240,
      };
      const packCenter = rectCenter(packArea);
      const centeredIndex = flight.staggerIndex - (flight.batchSize - 1) / 2;

      const measureEndRect = (): SimpleRect => {
        const primary = flight.targetSelector ? tracker.getRect(flight.targetSelector) : null;
        if (primary) {
          lastEndRect = primary;
          return primary;
        }
        const fallback = flight.fallbackTargetSelector
          ? tracker.getRect(flight.fallbackTargetSelector)
          : null;
        if (fallback) {
          lastEndRect = fallback;
          return fallback;
        }
        if (lastEndRect) return lastEndRect;
        return {
          left: packCenter.x - boxW / 2,
          top: packCenter.y - boxH / 2,
          width: boxW,
          height: boxH,
        };
      };

      // 计算起点中心
      let startCenter: { x: number; y: number };
      if (flight.startRect) {
        startCenter = rectCenter(flight.startRect);
      } else if (flight.kind === 'PACK_DEAL_IN') {
        if (flight.dealOrigin === 'LEFT_PASS') {
          startCenter = {
            x: Math.max(-60, packArea.left - 80) + flight.staggerIndex * 4,
            y: packCenter.y - 18 + centeredIndex * 3,
          };
        } else {
          // 首轮从顶部中央牌堆扇形发出
          startCenter = {
            x: winW * 0.5 + centeredIndex * 5,
            y: Math.max(70, packArea.top - 78),
          };
        }
      } else {
        startCenter = packCenter;
      }

      // 起始音效（多张错峰时柔和节流）
      if (!flight.muteAudio) {
        if (flight.kind === 'PACK_DEAL_IN') {
          if (flight.staggerIndex % 2 === 0 || flight.batchSize <= 3) {
            playCardDealFlutter(soundEnabledRef.current, flight.staggerIndex);
          }
        } else if (flight.kind === 'PACK_PASS_OUT') {
          if (flight.staggerIndex === 0) {
            playCardPackPass(soundEnabledRef.current);
          }
        } else if (flight.kind === 'PICK_TO_DRAFTED') {
          playCardDealFlutter(soundEnabledRef.current, 2);
        } else if (flight.kind === 'SPLIT_MOVE') {
          if (flight.batchSize <= 2 || flight.staggerIndex % 2 === 0) {
            playCardDealFlutter(soundEnabledRef.current, flight.staggerIndex);
          }
        } else if (flight.kind === 'DRAFT_STAGE_MOVE') {
          playCardDealFlutter(soundEnabledRef.current, flight.staggerIndex);
        }
      }

      setVisible(true);

      const initialEndCenter = rectCenter(measureEndRect());
      const travelDist = Math.hypot(
        initialEndCenter.x - startCenter.x,
        initialEndCenter.y - startCenter.y,
      );
      const duration =
        flight.kind === 'SPLIT_MOVE'
          ? Math.round(Math.max(240, Math.min(460, 210 + travelDist * 0.42)))
          : flight.kind === 'DRAFT_STAGE_MOVE'
            ? Math.round(Math.max(210, Math.min(410, 190 + travelDist * 0.36)))
            : getDuration(flight.kind);
      const startTime = performance.now();

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = clamp01((now - startTime) / duration);
        const endRect = measureEndRect();
        const endCenter = rectCenter(endRect);

        let x = startCenter.x;
        let y = startCenter.y;
        let scale = 1;
        let rotZ = 0;
        let rotY = 0;
        let opacity = 1;
        let auraOpacity = 0;
        let glintOpacity = 0;

        if (flight.kind === 'PACK_DEAL_IN') {
          const p = easeOutCubic(rawT);
          const isLeftPass = flight.dealOrigin === 'LEFT_PASS';
          const ctrlX = (startCenter.x + endCenter.x) * 0.5 + (isLeftPass ? 20 : centeredIndex * 14);
          const ctrlY = Math.min(startCenter.y, endCenter.y) - (isLeftPass ? 56 : 44);
          x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
          y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);
          const startScale = isLeftPass ? 0.66 : 0.56;
          scale = lerp(startScale, 1.0, Math.min(1.04, easeOutBack(p)));
          const startRot = isLeftPass ? -14 + centeredIndex * 1.5 : centeredIndex * 3.8;
          rotZ = lerp(startRot, 0, p);

          // 3D 翻面揭晓：0.22 -> 0.78 从卡背 180° 翻到正面 0°
          const flipT = clamp01((rawT - 0.22) / 0.56);
          rotY = lerp(180, 0, easeInOutCubic(flipT));
          if (
            flipT >= 0.48 &&
            !flipSoundPlayed &&
            !flight.muteAudio &&
            (flight.staggerIndex === 0 ||
              flight.staggerIndex === Math.floor(flight.batchSize / 2) ||
              flight.staggerIndex === flight.batchSize - 1)
          ) {
            flipSoundPlayed = true;
            playCardFlipReveal(soundEnabledRef.current, flight.staggerIndex);
          }
          // 90° 翻面瞬间星辉流光
          glintOpacity = Math.max(0, 1 - Math.abs(flipT - 0.5) * 4.4) * 0.85;
          auraOpacity = Math.sin(p * Math.PI) * 0.55;
        } else if (flight.kind === 'PICK_TO_DRAFTED') {
          const targetScale = clamp01(endRect.width / boxW) * 0.92 + 0.08;
          const liftX = lerp(startCenter.x, endCenter.x, 0.22);
          const liftY = startCenter.y - 72;

          if (rawT < 0.3) {
            // 阶段 1：选定牌腾空亮光
            const p = easeOutCubic(rawT / 0.3);
            x = lerp(startCenter.x, liftX, p);
            y = lerp(startCenter.y, liftY, p);
            scale = lerp(1.0, 1.13, p);
            rotZ = lerp(0, -5, p);
            auraOpacity = lerp(0.25, 0.95, p);
            glintOpacity = Math.sin(p * Math.PI) * 0.65;
          } else {
            // 阶段 2：流畅弧线飞入已选牌库槽位
            const p = easeInOutCubic((rawT - 0.3) / 0.7);
            const ctrlX = (liftX + endCenter.x) * 0.5 + (endCenter.x >= liftX ? -36 : 36);
            const ctrlY = Math.min(liftY, endCenter.y) - 42;
            x = quadBezier(liftX, ctrlX, endCenter.x, p);
            y = quadBezier(liftY, ctrlY, endCenter.y, p);
            scale = lerp(1.13, Math.max(0.55, targetScale), p);
            rotZ = lerp(-5, 0, p);
            auraOpacity = lerp(0.95, 0.2, p);
          }
          rotY = 0;
        } else if (flight.kind === 'PACK_PASS_OUT') {
          // 阶段 1 (0 -> 0.44): 翻回卡背并顺时针向右侧收拢成扇形一叠
          const gatherX = Math.min(winW - 120, packArea.left + packArea.width * 0.78) + flight.staggerIndex * 3;
          const gatherY = packCenter.y - 16 - flight.staggerIndex * 2;
          const exitX = Math.min(winW + 160, packArea.left + packArea.width + 180);
          const exitY = packCenter.y - 54;

          if (rawT < 0.44) {
            const p = easeInOutCubic(rawT / 0.44);
            const ctrlX = (startCenter.x + gatherX) * 0.5;
            const ctrlY = Math.min(startCenter.y, gatherY) - 26;
            x = quadBezier(startCenter.x, ctrlX, gatherX, p);
            y = quadBezier(startCenter.y, ctrlY, gatherY, p);
            scale = lerp(1.0, 0.76, p);
            rotZ = lerp(0, 6 + centeredIndex * 1.4, p);
            rotY = lerp(0, 180, p);
            glintOpacity = Math.max(0, 1 - Math.abs(p - 0.5) * 4.5) * 0.45;
          } else {
            // 阶段 2 (0.44 -> 1.0): 叠牌顺时针滑出右侧传给下家
            const p = easeInOutCubic((rawT - 0.44) / 0.56);
            const ctrlX = (gatherX + exitX) * 0.5 + 30;
            const ctrlY = gatherY - 36;
            x = quadBezier(gatherX, ctrlX, exitX, p);
            y = quadBezier(gatherY, ctrlY, exitY, p);
            scale = lerp(0.76, 0.54, p);
            rotZ = lerp(6 + centeredIndex * 1.4, 18 + centeredIndex * 1.2, p);
            rotY = 180;
            opacity = rawT > 0.76 ? lerp(1, 0, (rawT - 0.76) / 0.24) : 1;
          }
        } else if (flight.kind === 'SPLIT_MOVE') {
          const p = easeOutCubic(rawT);
          const dx = endCenter.x - startCenter.x;
          const dy = endCenter.y - startCenter.y;
          const dist = Math.hypot(dx, dy);
          const arcLift = Math.min(68, Math.max(18, dist * 0.16)) + (flight.staggerIndex % 3) * 8;
          const bankRot = Math.max(-9, Math.min(9, dx * 0.018));
          const ctrlX = (startCenter.x + endCenter.x) * 0.5;
          const ctrlY = Math.min(startCenter.y, endCenter.y) - arcLift;
          x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
          y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);
          scale = 1 + Math.sin(p * Math.PI) * (dist < 140 ? 0.045 : 0.085);
          rotZ = Math.sin(p * Math.PI) * bankRot;
          rotY = 0;
          auraOpacity = Math.sin(p * Math.PI) * 0.85;
        } else if (flight.kind === 'DRAFT_STAGE_MOVE') {
          const p = easeOutCubic(rawT);
          const dx = endCenter.x - startCenter.x;
          const dy = endCenter.y - startCenter.y;
          const dist = Math.hypot(dx, dy);
          const arcLift = Math.min(58, Math.max(16, dist * 0.14));
          const bankRot = Math.max(-8, Math.min(8, dx * 0.016));
          const ctrlX = (startCenter.x + endCenter.x) * 0.5;
          const ctrlY = Math.min(startCenter.y, endCenter.y) - arcLift;
          x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
          y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);
          const startScale = flight.startRect
            ? Math.max(0.55, Math.min(1.06, flight.startRect.width / boxW))
            : 1;
          const endScale = Math.max(0.55, Math.min(1.04, endRect.width / boxW));
          scale = lerp(startScale, endScale, p) + Math.sin(p * Math.PI) * 0.055;
          rotZ = Math.sin(p * Math.PI) * bankRot;
          rotY = 0;
          auraOpacity = Math.sin(p * Math.PI) * 0.8;
        }

        if (moveRef.current) {
          moveRef.current.style.transform = `translate3d(${(x - boxW / 2).toFixed(1)}px, ${(
            y -
            boxH / 2
          ).toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotateZ(${rotZ.toFixed(2)}deg)`;
          moveRef.current.style.opacity = opacity.toFixed(3);
        }
        if (flipRef.current) {
          flipRef.current.style.transform = `rotateY(${rotY.toFixed(2)}deg)`;
        }
        if (auraRef.current) {
          auraRef.current.style.opacity = auraOpacity.toFixed(3);
        }
        if (glintRef.current) {
          glintRef.current.style.opacity = glintOpacity.toFixed(3);
        }

        if (rawT >= 1) {
          unsubscribeFrame?.();
          unsubscribeFrame = null;
          if (!flight.muteAudio) {
            if (flight.kind === 'PICK_TO_DRAFTED') {
              playCardHandLand(soundEnabledRef.current);
            } else if (
              flight.kind === 'SPLIT_MOVE' &&
              (flight.batchSize <= 2 || flight.staggerIndex === flight.batchSize - 1 || flight.staggerIndex % 3 === 0)
            ) {
              playCardHandLand(soundEnabledRef.current);
            } else if (flight.kind === 'DRAFT_STAGE_MOVE') {
              playCardHandLand(soundEnabledRef.current);
            }
          }
          onCompleteRef.current(flight);
        }
      };

      unsubscribeFrame = subscribeVfxFrame(tick);
    };

    if (flight.delayMs > 0) {
      delayTimer = window.setTimeout(startAnimation, flight.delayMs);
    } else {
      startRafId = window.requestAnimationFrame(startAnimation);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(startRafId);
      unsubscribeFrame?.();
      tracker.clear();
    };
  }, [flight]);

  const auraBg =
    (flight.kind === 'SPLIT_MOVE' || flight.kind === 'DRAFT_STAGE_MOVE') && flight.theme
      ? THEME_AURA[flight.theme]
      : isItem
        ? 'radial-gradient(circle, rgba(192,132,252,0.62) 0%, rgba(124,58,237,0.28) 52%, transparent 76%)'
        : 'radial-gradient(circle, rgba(251,191,36,0.65) 0%, rgba(249,115,22,0.32) 52%, transparent 76%)';

  const initialFlipDeg = flight.kind === 'PACK_DEAL_IN' ? 180 : 0;

  return (
    <div
      className="fixed inset-0 pointer-events-none z-[65]"
      style={{ visibility: visible ? 'visible' : 'hidden', contain: 'layout style' }}
    >
      <div
        ref={moveRef}
        className="fixed top-0 left-0 will-change-transform"
        style={{
          width: CARD_W,
          height: CARD_H,
          perspective: '1100px',
          transformOrigin: 'center center',
        }}
      >
        {/* 魔器/神仆或年份专属奥术光晕（纯径向渐变羽化，0 高斯模糊开销） */}
        <div
          ref={auraRef}
          className="pointer-events-none absolute -inset-4 rounded-2xl opacity-0"
          style={{
            background: auraBg,
          }}
        />

        {/* 3D 翻面容器 */}
        <div
          ref={flipRef}
          className="relative w-full h-full will-change-transform"
          style={{
            transformStyle: 'preserve-3d',
            transform: `rotateY(${initialFlipDeg}deg)`,
          }}
        >
          {/* 正面：真实力量卡牌 */}
          <div
            data-flight-front-card
            className="absolute inset-0 shadow-[0_18px_40px_rgba(0,0,0,0.65)] rounded-xl"
            style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
          >
            <PowerCard
              cardId={flight.cardId}
              instance={flight.instance}
              playerCount={playerCount}
              useBgaBalanceErrata={useBgaBalanceErrata}
              disableHoverInspector
            />
          </div>

          {/* 背面：四季星盘奥术卡背 */}
          <div
            className="absolute inset-0 rounded-xl shadow-[0_16px_36px_rgba(0,0,0,0.65)]"
            style={{
              backfaceVisibility: 'hidden',
              WebkitBackfaceVisibility: 'hidden',
              transform: 'rotateY(180deg)',
            }}
          >
            <CardBackView season={season} variant="full" glowing />
          </div>
        </div>

        {/* 翻面/起飞瞬间迸发的星辉流光（纯径向渐变羽化，0 高斯模糊开销） */}
        <div
          ref={glintRef}
          className="pointer-events-none absolute -inset-4 rounded-2xl opacity-0"
          style={{
            background:
              'radial-gradient(circle, rgba(253,224,71,0.58) 0%, rgba(167,139,250,0.34) 45%, transparent 72%)',
          }}
        />
      </div>
    </div>
  );
});

/**
 * 序章开局选卡与三年藏书分堆专属 60fps 卡牌动画浮层：
 * - 首轮发牌 / 顺时针接包 3D 翻面揭晓（PACK_DEAL_IN）
 * - 选定卡牌弧线飞入已选牌库（PICK_TO_DRAFTED）
 * - 剩余牌包翻背聚拢并顺时针传给下家（PACK_PASS_OUT）
 * - 三年藏书分堆 / 退回 / 一键均分弧线飞行（SPLIT_MOVE）
 */
export const PreludeCardVfxLayer = memo(function PreludeCardVfxLayer({
  flights,
  season,
  playerCount,
  useBgaBalanceErrata,
  soundEnabled,
  onFlightComplete,
}: PreludeCardVfxLayerProps) {
  if (flights.length === 0) return null;

  const content = (
    <>
      {flights.map((flight) => (
        <SinglePreludeFlight
          key={flight.id}
          flight={flight}
          season={season}
          playerCount={playerCount}
          useBgaBalanceErrata={useBgaBalanceErrata}
          soundEnabled={soundEnabled}
          onComplete={onFlightComplete}
        />
      ))}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
});

import type { CardInstance } from '@seasons/engine';
import type { PlayerCount, Season } from '@seasons/game-data';
import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  playCardDiscardSwoosh,
  playCardFlipReveal,
  playCardHandLand,
  playCardPouchPull,
} from '../utils/cardSound';
import { CardBackView } from './CardBackView';
import { PowerCard } from './PowerCard';

export type CardFlightKind =
  | 'POUCH_TO_HAND'
  | 'POUCH_TO_REVEAL'
  | 'REVEAL_TO_HAND'
  | 'REVEAL_TO_DISCARD'
  | 'POUCH_TO_OPPONENT'
  | 'LIBRARY_TO_HAND';

export interface SimpleRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CardFlightItem {
  id: string;
  kind: CardFlightKind;
  cardId?: number;
  instance?: CardInstance;
  cardInstanceId?: string;
  /** 动态查询落点元素的 CSS 选择器 */
  targetSelector?: string;
  /** 显式起点矩形（如亮牌弹窗关闭前捕获的卡牌位置或藏书按钮位置） */
  startRect?: SimpleRect;
  /** 多张连抽时的错峰延迟（ms） */
  delayMs: number;
  /** 错峰序号，用于微调音效音高与弧线高度 */
  staggerIndex: number;
  /** 是否从右侧竖装卡兜竖向抽出（启用袋口裁剪遮罩） */
  fromPouch: boolean;
}

interface CardDrawFlightLayerProps {
  flights: readonly CardFlightItem[];
  season: Season;
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  soundEnabled: boolean;
  pouchCardAnchorRef: RefObject<HTMLDivElement | null>;
  pouchLipAnchorRef: RefObject<HTMLDivElement | null>;
  discardAnchorRef: RefObject<HTMLDivElement | null>;
  onFlightComplete: (flight: CardFlightItem) => void;
}

const CARD_W = 156;
const CARD_H = 182;

function easeOutCubic(t: number): number {
  return 1 - (1 - t) ** 3;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

function easeOutBack(t: number): number {
  const c1 = 1.25;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

function quadBezier(p0: number, p1: number, p2: number, t: number): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function rectCenter(r: SimpleRect): { x: number; y: number } {
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

function querySelectorRect(selector?: string): SimpleRect | null {
  if (!selector || typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function getFlightDuration(kind: CardFlightKind): number {
  switch (kind) {
    case 'POUCH_TO_HAND':
      return 940;
    case 'POUCH_TO_REVEAL':
      return 740;
    case 'REVEAL_TO_HAND':
      return 560;
    case 'REVEAL_TO_DISCARD':
      return 500;
    case 'POUCH_TO_OPPONENT':
      return 700;
    case 'LIBRARY_TO_HAND':
      return 620;
  }
}

interface FlyingCardNodeProps {
  flight: CardFlightItem;
  season: Season;
  playerCount: PlayerCount;
  useBgaBalanceErrata: boolean;
  soundEnabled: boolean;
  pouchCardAnchorRef: RefObject<HTMLDivElement | null>;
  pouchLipAnchorRef: RefObject<HTMLDivElement | null>;
  discardAnchorRef: RefObject<HTMLDivElement | null>;
  onComplete: (flight: CardFlightItem) => void;
}

function FlyingCardNode({
  flight,
  season,
  playerCount,
  useBgaBalanceErrata,
  soundEnabled,
  pouchCardAnchorRef,
  pouchLipAnchorRef,
  discardAnchorRef,
  onComplete,
}: FlyingCardNodeProps) {
  const clipWrapperRef = useRef<HTMLDivElement | null>(null);
  const moveRef = useRef<HTMLDivElement | null>(null);
  const flipRef = useRef<HTMLDivElement | null>(null);
  const glintRef = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    let rafId = 0;
    let delayTimer = 0;
    let cancelled = false;
    let flipSoundPlayed = false;
    let lastEndCenter: { x: number; y: number } | null = null;

    const startAnimation = () => {
      if (cancelled) return;

      // 确保新入手牌滚动到可见区域，保证落点精确可见
      if (
        flight.targetSelector &&
        (flight.kind === 'POUCH_TO_HAND' ||
          flight.kind === 'REVEAL_TO_HAND' ||
          flight.kind === 'LIBRARY_TO_HAND')
      ) {
        const targetEl = document.querySelector<HTMLElement>(flight.targetSelector);
        targetEl?.scrollIntoView({ behavior: 'instant', inline: 'nearest', block: 'nearest' });
      }

      // 读取起点矩形
      const fallbackPouchRect: SimpleRect = {
        left: window.innerWidth - 115,
        top: window.innerHeight * 0.34,
        width: 84,
        height: 126,
      };
      const pouchRectRaw = pouchCardAnchorRef.current?.getBoundingClientRect();
      const pouchRect: SimpleRect =
        pouchRectRaw && pouchRectRaw.width > 0
          ? {
              left: pouchRectRaw.left,
              top: pouchRectRaw.top,
              width: pouchRectRaw.width,
              height: pouchRectRaw.height,
            }
          : fallbackPouchRect;

      const lipRectRaw = pouchLipAnchorRef.current?.getBoundingClientRect();
      // 袋口半月凹口裁剪线：前袋口上沿往下 ~18px 处，卡牌下缘高于此线即彻底脱离皮兜
      const lipCutY =
        lipRectRaw && lipRectRaw.height > 0 ? lipRectRaw.top + 18 : pouchRect.top + pouchRect.height * 0.56;

      const startRect: SimpleRect = flight.fromPouch
        ? pouchRect
        : flight.startRect ?? {
            left: window.innerWidth / 2 - CARD_W / 2,
            top: window.innerHeight / 2 - CARD_H / 2,
            width: CARD_W,
            height: CARD_H,
          };

      const startCenter = rectCenter(startRect);

      const measureEndCenter = (): { x: number; y: number } => {
        if (flight.kind === 'REVEAL_TO_DISCARD') {
          const disc = discardAnchorRef.current?.getBoundingClientRect();
          if (disc && disc.width > 0) {
            lastEndCenter = { x: disc.left + disc.width / 2, y: disc.top + disc.height / 2 };
            return lastEndCenter;
          }
          lastEndCenter = { x: window.innerWidth - 76, y: window.innerHeight * 0.62 };
          return lastEndCenter;
        }
        const liveTarget = querySelectorRect(flight.targetSelector);
        if (liveTarget) {
          lastEndCenter = rectCenter(liveTarget);
          return lastEndCenter;
        }
        if (lastEndCenter) return lastEndCenter;
        // 兜底落点：底部手牌中心
        return { x: window.innerWidth * 0.52, y: window.innerHeight - 115 };
      };

      // 起始音效
      if (flight.fromPouch) {
        playCardPouchPull(soundEnabledRef.current, flight.staggerIndex);
      } else if (flight.kind === 'REVEAL_TO_DISCARD') {
        playCardDiscardSwoosh(soundEnabledRef.current);
      } else if (flight.kind === 'LIBRARY_TO_HAND') {
        playCardPouchPull(soundEnabledRef.current, flight.staggerIndex);
      }

      setVisible(true);

      const duration = getFlightDuration(flight.kind);
      const startTime = performance.now();

      const tick = (now: number) => {
        if (cancelled) return;
        const rawT = Math.min(1, (now - startTime) / duration);
        const endCenter = measureEndCenter();

        let x = startCenter.x;
        let y = startCenter.y;
        let scale = 1;
        let rotZ = 0;
        let rotY = 0;
        let opacity = 1;
        let clipBottomPx = 0;
        let glintOpacity = 0;

        if (flight.kind === 'POUCH_TO_HAND') {
          // 阶段 1 (0 -> 0.27): 从皮质卡兜笔直竖向抽出，受袋口裁剪遮罩
          const pullHeight = 112;
          const apexX = startCenter.x;
          const apexY = startCenter.y - pullHeight;

          if (rawT < 0.27) {
            const p = easeOutCubic(rawT / 0.27);
            x = apexX;
            y = lerp(startCenter.y, apexY, p);
            scale = lerp(0.56, 0.74, p);
            rotZ = lerp(0, -4, p);
            rotY = 180;
            // 卡牌未完全脱离前袋口前启用裁剪，脱离瞬间自然放开
            if (rawT < 0.23) {
              clipBottomPx = Math.max(0, window.innerHeight - lipCutY);
            }
          } else if (rawT < 0.68) {
            // 阶段 2 (0.27 -> 0.68): 弧线滑向桌面中下方 + 3D 翻面揭晓
            const p = easeInOutCubic((rawT - 0.27) / 0.41);
            const showcaseX = lerp(apexX, endCenter.x, 0.62);
            const showcaseY = Math.min(apexY + 35, endCenter.y - 115);
            const ctrlX = (apexX + showcaseX) * 0.5 + 32;
            const ctrlY = Math.min(apexY, showcaseY) - 58;
            x = quadBezier(apexX, ctrlX, showcaseX, p);
            y = quadBezier(apexY, ctrlY, showcaseY, p);
            scale = lerp(0.74, 1.09, p);
            rotZ = Math.sin(p * Math.PI) * -5;

            // 翻面：0.28 -> 0.56 从 180° 翻到 0°
            const flipT = Math.min(1, Math.max(0, (rawT - 0.28) / 0.28));
            rotY = lerp(180, 0, easeInOutCubic(flipT));
            if (flipT >= 0.48 && !flipSoundPlayed) {
              flipSoundPlayed = true;
              playCardFlipReveal(soundEnabledRef.current, flight.staggerIndex);
            }
            // 90° 翻面瞬间触发星辉闪光
            glintOpacity = Math.max(0, 1 - Math.abs(flipT - 0.5) * 4.5) * 0.9;
          } else {
            // 阶段 3 (0.68 -> 1.00): 优雅落入手牌槽位
            const p = easeOutCubic((rawT - 0.68) / 0.32);
            const showcaseX = lerp(apexX, endCenter.x, 0.62);
            const showcaseY = Math.min(apexY + 35, endCenter.y - 115);
            const ctrlX = (showcaseX + endCenter.x) * 0.5;
            const ctrlY = showcaseY - 12;
            x = quadBezier(showcaseX, ctrlX, endCenter.x, p);
            y = quadBezier(showcaseY, ctrlY, endCenter.y, p);
            scale = lerp(1.09, 1.0, p);
            rotZ = lerp(2.5, 0, p);
            rotY = 0;
          }
        } else if (flight.kind === 'POUCH_TO_REVEAL') {
          const pullHeight = 104 + (flight.staggerIndex % 3) * 10;
          const apexX = startCenter.x;
          const apexY = startCenter.y - pullHeight;

          if (rawT < 0.28) {
            const p = easeOutCubic(rawT / 0.28);
            x = apexX;
            y = lerp(startCenter.y, apexY, p);
            scale = lerp(0.56, 0.74, p);
            rotZ = lerp(0, -5, p);
            rotY = 180;
            if (rawT < 0.23) {
              clipBottomPx = Math.max(0, window.innerHeight - lipCutY);
            }
          } else {
            const p = easeOutCubic((rawT - 0.28) / 0.72);
            const ctrlX = (apexX + endCenter.x) * 0.5 + 30;
            const ctrlY = Math.min(apexY, endCenter.y) - 70 - flight.staggerIndex * 10;
            x = quadBezier(apexX, ctrlX, endCenter.x, p);
            y = quadBezier(apexY, ctrlY, endCenter.y, p);
            scale = lerp(0.74, 1.0, Math.min(1.06, easeOutBack(p)));
            rotZ = lerp(-5, 0, p);

            const flipT = Math.min(1, Math.max(0, (rawT - 0.3) / 0.44));
            rotY = lerp(180, 0, easeInOutCubic(flipT));
            if (flipT >= 0.48 && !flipSoundPlayed) {
              flipSoundPlayed = true;
              playCardFlipReveal(soundEnabledRef.current, flight.staggerIndex);
            }
            glintOpacity = Math.max(0, 1 - Math.abs(flipT - 0.5) * 4.2) * 0.85;
          }
        } else if (flight.kind === 'REVEAL_TO_HAND') {
          const p = easeOutCubic(rawT);
          const ctrlX = (startCenter.x + endCenter.x) * 0.5;
          const ctrlY = Math.min(startCenter.y, endCenter.y) - 52;
          x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
          y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);
          scale = 1 + Math.sin(p * Math.PI) * 0.07;
          rotZ = Math.sin(p * Math.PI) * -4;
          rotY = 0;
        } else if (flight.kind === 'REVEAL_TO_DISCARD') {
          const p = easeInOutCubic(rawT);
          const ctrlX = (startCenter.x + endCenter.x) * 0.5 + 40;
          const ctrlY = Math.min(startCenter.y, endCenter.y) - 60;
          x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
          y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);
          scale = lerp(1.0, 0.42, p);
          rotZ = lerp(0, 10, p);
          const flipT = Math.min(1, Math.max(0, (rawT - 0.12) / 0.52));
          rotY = lerp(0, 180, easeInOutCubic(flipT));
          opacity = rawT > 0.86 ? lerp(1, 0, (rawT - 0.86) / 0.14) : 1;
        } else if (flight.kind === 'POUCH_TO_OPPONENT') {
          const pullHeight = 96;
          const apexX = startCenter.x;
          const apexY = startCenter.y - pullHeight;
          rotY = 180;

          if (rawT < 0.28) {
            const p = easeOutCubic(rawT / 0.28);
            x = apexX;
            y = lerp(startCenter.y, apexY, p);
            scale = lerp(0.56, 0.64, p);
            rotZ = lerp(0, -6, p);
            if (rawT < 0.23) {
              clipBottomPx = Math.max(0, window.innerHeight - lipCutY);
            }
          } else {
            const p = easeInOutCubic((rawT - 0.28) / 0.72);
            const ctrlX = (apexX + endCenter.x) * 0.5;
            const ctrlY = Math.min(apexY, endCenter.y) - 85;
            x = quadBezier(apexX, ctrlX, endCenter.x, p);
            y = quadBezier(apexY, ctrlY, endCenter.y, p);
            scale = lerp(0.64, 0.34, p);
            rotZ = lerp(-6, -16, p);
            opacity = rawT > 0.85 ? lerp(1, 0, (rawT - 0.85) / 0.15) : 1;
          }
        } else if (flight.kind === 'LIBRARY_TO_HAND') {
          const p = easeOutCubic(rawT);
          const ctrlX = (startCenter.x + endCenter.x) * 0.5;
          const ctrlY = Math.min(startCenter.y, endCenter.y) - 90 - flight.staggerIndex * 14;
          x = quadBezier(startCenter.x, ctrlX, endCenter.x, p);
          y = quadBezier(startCenter.y, ctrlY, endCenter.y, p);
          scale = lerp(0.4, 1.0, p);
          rotZ = Math.sin(p * Math.PI) * -5;
          const flipT = Math.min(1, Math.max(0, (rawT - 0.1) / 0.45));
          rotY = lerp(180, 0, easeInOutCubic(flipT));
          if (flipT >= 0.48 && !flipSoundPlayed) {
            flipSoundPlayed = true;
            playCardFlipReveal(soundEnabledRef.current, flight.staggerIndex);
          }
          glintOpacity = Math.max(0, 1 - Math.abs(flipT - 0.5) * 4.5) * 0.8;
        }

        if (clipWrapperRef.current) {
          clipWrapperRef.current.style.clipPath =
            clipBottomPx > 0 ? `inset(0px 0px ${clipBottomPx.toFixed(1)}px 0px)` : 'none';
        }
        if (moveRef.current) {
          moveRef.current.style.transform = `translate3d(${(x - CARD_W / 2).toFixed(1)}px, ${(
            y -
            CARD_H / 2
          ).toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotateZ(${rotZ.toFixed(2)}deg)`;
          moveRef.current.style.opacity = opacity.toFixed(3);
        }
        if (flipRef.current) {
          flipRef.current.style.transform = `rotateY(${rotY.toFixed(2)}deg)`;
        }
        if (glintRef.current) {
          glintRef.current.style.opacity = glintOpacity.toFixed(3);
        }

        if (rawT < 1) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          if (
            flight.kind === 'POUCH_TO_HAND' ||
            flight.kind === 'REVEAL_TO_HAND' ||
            flight.kind === 'LIBRARY_TO_HAND'
          ) {
            playCardHandLand(soundEnabledRef.current);
          }
          onCompleteRef.current(flight);
        }
      };

      rafId = window.requestAnimationFrame(tick);
    };

    if (flight.delayMs > 0) {
      delayTimer = window.setTimeout(startAnimation, flight.delayMs);
    } else {
      // 等一帧确保目标手牌/亮牌弹窗已完成布局挂载
      rafId = window.requestAnimationFrame(startAnimation);
    }

    return () => {
      cancelled = true;
      window.clearTimeout(delayTimer);
      window.cancelAnimationFrame(rafId);
    };
  }, [flight, pouchCardAnchorRef, pouchLipAnchorRef, discardAnchorRef]);

  const showFrontFace = flight.cardId !== undefined && flight.kind !== 'POUCH_TO_OPPONENT';

  return (
    <div
      ref={clipWrapperRef}
      className="fixed inset-0 pointer-events-none z-[65]"
      style={{ visibility: visible ? 'visible' : 'hidden' }}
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
        {/* 3D 翻面容器 */}
        <div
          ref={flipRef}
          className="relative w-full h-full will-change-transform"
          style={{
            transformStyle: 'preserve-3d',
            transform: flight.fromPouch || flight.kind === 'LIBRARY_TO_HAND' ? 'rotateY(180deg)' : 'rotateY(0deg)',
          }}
        >
          {/* 正面：真实力量卡牌 */}
          {showFrontFace && (
            <div
              className="absolute inset-0 shadow-[0_18px_40px_rgba(0,0,0,0.65)] rounded-xl"
              style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
            >
              <PowerCard
                cardId={flight.cardId!}
                instance={flight.instance}
                playerCount={playerCount}
                useBgaBalanceErrata={useBgaBalanceErrata}
              />
            </div>
          )}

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

        {/* 空中翻面瞬间迸发的奥术流光 */}
        <div
          ref={glintRef}
          className="pointer-events-none absolute -inset-3 rounded-2xl opacity-0"
          style={{
            background:
              'radial-gradient(circle, rgba(253,224,71,0.55) 0%, rgba(167,139,250,0.32) 45%, transparent 72%)',
            filter: 'blur(8px)',
          }}
        />
      </div>
    </div>
  );
}

/**
 * 全局卡牌抽离与飞行动画浮层（60fps GPU 合成，支持多张错峰连抽、袋口裁剪竖向抽离、3D 翻面与精准落槽）。
 */
export function CardDrawFlightLayer({
  flights,
  season,
  playerCount,
  useBgaBalanceErrata,
  soundEnabled,
  pouchCardAnchorRef,
  pouchLipAnchorRef,
  discardAnchorRef,
  onFlightComplete,
}: CardDrawFlightLayerProps) {
  if (flights.length === 0) return null;

  return (
    <>
      {flights.map((flight) => (
        <FlyingCardNode
          key={flight.id}
          flight={flight}
          season={season}
          playerCount={playerCount}
          useBgaBalanceErrata={useBgaBalanceErrata}
          soundEnabled={soundEnabled}
          pouchCardAnchorRef={pouchCardAnchorRef}
          pouchLipAnchorRef={pouchLipAnchorRef}
          discardAnchorRef={discardAnchorRef}
          onComplete={onFlightComplete}
        />
      ))}
    </>
  );
}

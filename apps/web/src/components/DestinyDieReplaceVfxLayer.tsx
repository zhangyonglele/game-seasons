import { DIE_OF_DESTINY_FACES, type SeasonDie } from '@seasons/game-data';
import { memo, useEffect, useMemo, useRef } from 'react';
import { formatDestinyFace } from '../data/cardTexts';
import { playDestinyDieRoll } from '../utils/diceSound';
import { createAnchorTracker, subscribeVfxFrame } from '../utils/vfxRuntime';
import { playDiePickLand } from '../utils/vfxSound';
import { DestinyDieView } from './DestinyDieView';
import { SeasonDieView } from './SeasonDieView';

export interface DestinyDieReplaceVfxItem {
  id: string;
  playerId: string;
  playerName: string;
  isOpponent: boolean;
  faceIndex: number;
  destinyPointsGained: number;
  /** REPLACE_SEASON_DIE 表示替换原季节骰；其他（如 SAT_16）表示叠加投掷 */
  isReplacement: boolean;
  forceOfDestinyBonus: boolean;
  /** 被替换的原季节骰快照（用于原骰位退场崩解动画） */
  replacedSeasonDie?: SeasonDie;
}

interface DestinyDieReplaceVfxLayerProps {
  items: readonly DestinyDieReplaceVfxItem[];
  soundEnabled: boolean;
  onLand: (item: DestinyDieReplaceVfxItem) => void;
  onComplete: (item: DestinyDieReplaceVfxItem) => void;
}

const HERO_DIE_PX = 152; // DestinyDieView size="lg"
const SLOT_DIE_PX = 68; // DestinyDieView size="sm"
const SPARK_COUNT = 12;
const DISSOLVE_SPARK_COUNT = 10;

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
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

function quadBezier(p0: number, p1: number, p2: number, t: number): number {
  const u = 1 - t;
  return u * u * p0 + 2 * u * t * p1 + t * t * p2;
}

function SingleDestinyDieReplaceVfx({
  item,
  soundEnabled,
  onLand,
  onComplete,
}: {
  item: DestinyDieReplaceVfxItem;
  soundEnabled: boolean;
  onLand: (item: DestinyDieReplaceVfxItem) => void;
  onComplete: (item: DestinyDieReplaceVfxItem) => void;
}) {
  const face = DIE_OF_DESTINY_FACES[item.faceIndex] ?? DIE_OF_DESTINY_FACES[0]!;
  const fmt = useMemo(() => formatDestinyFace(face), [face]);

  const burstSparks = useMemo(
    () =>
      Array.from({ length: SPARK_COUNT }, (_, i) => ({
        angle: (i / SPARK_COUNT) * Math.PI * 2 + 0.18,
        dist: 88 + (i % 3) * 26,
        size: i % 2 === 0 ? 7 : 5,
      })),
    [],
  );

  const dissolveSparks = useMemo(
    () =>
      Array.from({ length: DISSOLVE_SPARK_COUNT }, (_, i) => ({
        angle: (i / DISSOLVE_SPARK_COUNT) * Math.PI * 2,
        dist: 48 + (i % 2) * 20,
      })),
    [],
  );

  const oldDieRef = useRef<HTMLDivElement | null>(null);
  const oldVortexRef = useRef<HTMLDivElement | null>(null);
  const dissolveSparkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const portalRef = useRef<HTMLDivElement | null>(null);
  const destinyDieRef = useRef<HTMLDivElement | null>(null);
  const trailRef = useRef<HTMLDivElement | null>(null);
  const revealRingRef = useRef<HTMLDivElement | null>(null);
  const burstSparkRefs = useRef<(HTMLDivElement | null)[]>([]);
  const captionRef = useRef<HTMLDivElement | null>(null);
  const landRingRef = useRef<HTMLDivElement | null>(null);
  const landFlashRef = useRef<HTMLDivElement | null>(null);

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const onLandRef = useRef(onLand);
  onLandRef.current = onLand;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const tracker = createAnchorTracker();
    const anchorSelector = `[data-player-die-anchor="${item.playerId}"]`;
    const winW = window.innerWidth;
    const winH = window.innerHeight;
    const stageX = winW * 0.5;
    const stageY = winH * 0.44;

    const measureTarget = () => {
      const rect = tracker.getRect(anchorSelector);
      if (rect) {
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
          size: Math.max(56, Math.min(82, rect.width || SLOT_DIE_PX)),
        };
      }
      return {
        x: item.isOpponent ? winW * 0.14 : winW * 0.8,
        y: item.isOpponent ? winH * 0.25 : winH * 0.84,
        size: SLOT_DIE_PX,
      };
    };

    const initialTarget = measureTarget();
    playDestinyDieRoll(soundEnabledRef.current);

    const TOTAL_MS = 1820;
    const DISSOLVE_END = 440;
    const ROLL_START = 120;
    const REVEAL_IMPACT_MS = 760;
    const FLY_START = 1200;
    const FLY_END = 1660;

    let startAt = 0;
    let landed = false;
    let completed = false;

    const unsubscribe = subscribeVfxFrame((now) => {
      if (startAt === 0) startAt = now;
      const elapsed = now - startAt;
      const target = measureTarget();

      // 1) 原季节骰在玩家骰位原地旋转崩解（仅替换模式）
      if (item.isReplacement && item.replacedSeasonDie) {
        const dt = clamp01(elapsed / DISSOLVE_END);
        const oldEl = oldDieRef.current;
        if (oldEl) {
          if (dt < 1) {
            const scale = lerp(1, 0.12, easeInOutCubic(dt));
            const rot = dt * 210;
            const op = dt < 0.7 ? 1 : 1 - (dt - 0.7) / 0.3;
            oldEl.style.opacity = String(clamp01(op));
            oldEl.style.transform = `translate3d(${initialTarget.x - SLOT_DIE_PX / 2}px, ${
              initialTarget.y - SLOT_DIE_PX / 2 - Math.sin(dt * Math.PI) * 14
            }px, 0) scale(${scale.toFixed(3)}) rotate(${rot.toFixed(1)}deg)`;
          } else {
            oldEl.style.opacity = '0';
          }
        }

        const vortex = oldVortexRef.current;
        if (vortex) {
          if (dt < 1) {
            const vs = lerp(0.5, 2.2, easeOutCubic(dt));
            const vop = Math.sin(dt * Math.PI) * 0.9;
            vortex.style.opacity = String(clamp01(vop));
            vortex.style.transform = `translate3d(${initialTarget.x - 42}px, ${
              initialTarget.y - 42
            }px, 0) scale(${vs.toFixed(3)})`;
          } else {
            vortex.style.opacity = '0';
          }
        }

        dissolveSparks.forEach((sp, idx) => {
          const el = dissolveSparkRefs.current[idx];
          if (!el) return;
          if (dt > 0.15 && dt < 1) {
            const st = clamp01((dt - 0.15) / 0.85);
            const dist = easeOutCubic(st) * sp.dist;
            const x = initialTarget.x + Math.cos(sp.angle) * dist;
            const y = initialTarget.y + Math.sin(sp.angle) * dist;
            el.style.opacity = String(clamp01((1 - st) * 0.95));
            el.style.transform = `translate3d(${x - 3}px, ${y - 3}px, 0) scale(${(1 - st * 0.5).toFixed(2)})`;
          } else {
            el.style.opacity = '0';
          }
        });
      }

      // 2) 中央星门法阵光晕
      const portal = portalRef.current;
      if (portal) {
        let pOp = 0;
        let pScale = 0.6;
        if (elapsed < 340) {
          const t = easeOutCubic(clamp01(elapsed / 340));
          pOp = t * 0.92;
          pScale = lerp(0.45, 1.05, t);
        } else if (elapsed < FLY_START) {
          pOp = 0.92;
          pScale = 1.05 + Math.sin((elapsed - 340) * 0.008) * 0.04;
        } else {
          const t = clamp01((elapsed - FLY_START) / 360);
          pOp = (1 - t) * 0.92;
          pScale = lerp(1.05, 0.65, t);
        }
        portal.style.opacity = String(clamp01(pOp));
        portal.style.transform = `translate3d(${stageX - 120}px, ${stageY - 120}px, 0) scale(${pScale.toFixed(3)}) rotate(${(
          elapsed * 0.045
        ).toFixed(1)}deg)`;
      }

      // 3) 主角 3D 命运之骰：中央显现翻滚 → 弧线飞入目标玩家骰位
      const dieEl = destinyDieRef.current;
      const trailEl = trailRef.current;
      if (dieEl) {
        if (elapsed < ROLL_START) {
          dieEl.style.opacity = '0';
        } else if (elapsed < FLY_START) {
          const appearT = clamp01((elapsed - ROLL_START) / 260);
          const scale = lerp(0.38, 1.04, easeOutBack(appearT));
          const bobY = elapsed > REVEAL_IMPACT_MS ? Math.sin((elapsed - REVEAL_IMPACT_MS) * 0.012) * 3 : 0;
          dieEl.style.opacity = String(clamp01(appearT * 1.4));
          dieEl.style.transform = `translate3d(${stageX - HERO_DIE_PX / 2}px, ${
            stageY - HERO_DIE_PX / 2 + bobY
          }px, 0) scale(${scale.toFixed(3)})`;
          if (trailEl) trailEl.style.opacity = '0';
        } else if (elapsed <= FLY_END) {
          const ft = clamp01((elapsed - FLY_START) / (FLY_END - FLY_START));
          const ef = easeInOutCubic(ft);
          const ctrlX = (stageX + target.x) / 2;
          const ctrlY = Math.min(stageY, target.y) - 96;
          const x = quadBezier(stageX, ctrlX, target.x, ef);
          const y = quadBezier(stageY, ctrlY, target.y, ef);
          const endScale = target.size / HERO_DIE_PX;
          const scale = lerp(1.04, endScale, ef);
          const fadeOut = ft > 0.9 ? 1 - (ft - 0.9) / 0.1 : 1;
          dieEl.style.opacity = String(clamp01(fadeOut));
          dieEl.style.transform = `translate3d(${x - HERO_DIE_PX / 2}px, ${
            y - HERO_DIE_PX / 2
          }px, 0) scale(${scale.toFixed(3)})`;

          if (trailEl) {
            const trEf = easeInOutCubic(clamp01(ft - 0.08));
            const tx = quadBezier(stageX, ctrlX, target.x, trEf);
            const ty = quadBezier(stageY, ctrlY, target.y, trEf);
            trailEl.style.opacity = String(clamp01(Math.sin(ft * Math.PI) * 0.72));
            trailEl.style.transform = `translate3d(${tx - 44}px, ${ty - 44}px, 0) scale(${lerp(
              1.1,
              0.55,
              ft,
            ).toFixed(2)})`;
          }
        } else {
          dieEl.style.opacity = '0';
          if (trailEl) trailEl.style.opacity = '0';
        }
      }

      // 4) 骰面落定瞬间的金色星辉冲击波与粒子爆发
      const revealRing = revealRingRef.current;
      if (revealRing) {
        const rt = clamp01((elapsed - REVEAL_IMPACT_MS) / 480);
        if (elapsed >= REVEAL_IMPACT_MS && rt < 1) {
          revealRing.style.opacity = String(clamp01((1 - rt) * 0.95));
          revealRing.style.transform = `translate3d(${stageX - 88}px, ${stageY - 88}px, 0) scale(${lerp(
            0.55,
            2.15,
            easeOutCubic(rt),
          ).toFixed(3)})`;
        } else {
          revealRing.style.opacity = '0';
        }
      }

      burstSparks.forEach((sp, idx) => {
        const el = burstSparkRefs.current[idx];
        if (!el) return;
        const rt = clamp01((elapsed - REVEAL_IMPACT_MS) / 520);
        if (elapsed >= REVEAL_IMPACT_MS && rt < 1) {
          const dist = easeOutCubic(rt) * sp.dist;
          const x = stageX + Math.cos(sp.angle) * dist;
          const y = stageY + Math.sin(sp.angle) * dist;
          el.style.opacity = String(clamp01((1 - rt) * 0.95));
          el.style.transform = `translate3d(${x - sp.size / 2}px, ${
            y - sp.size / 2
          }px, 0) scale(${(1 - rt * 0.45).toFixed(2)})`;
        } else {
          el.style.opacity = '0';
        }
      });

      // 5) 揭晓文字铭牌
      const caption = captionRef.current;
      if (caption) {
        if (elapsed >= REVEAL_IMPACT_MS - 80 && elapsed < FLY_START + 220) {
          const inT = clamp01((elapsed - (REVEAL_IMPACT_MS - 80)) / 200);
          const outT =
            elapsed > FLY_START ? 1 - clamp01((elapsed - FLY_START) / 220) : 1;
          const op = Math.min(inT, outT);
          caption.style.opacity = String(clamp01(op));
          caption.style.transform = `translate3d(${stageX}px, ${
            stageY + 98 + (1 - easeOutCubic(inT)) * 12
          }px, 0) translateX(-50%)`;
        } else {
          caption.style.opacity = '0';
        }
      }

      // 6) 飞抵目标骰位瞬间：触发真实 3D 命运骰显现 + 落地光环
      if (!landed && elapsed >= FLY_END - 40) {
        landed = true;
        playDiePickLand(soundEnabledRef.current, item.isOpponent);
        onLandRef.current(item);
      }

      if (landed) {
        const lt = clamp01((elapsed - (FLY_END - 40)) / 360);
        const lRing = landRingRef.current;
        if (lRing) {
          lRing.style.opacity = String(clamp01((1 - lt) * 0.95));
          lRing.style.transform = `translate3d(${target.x - 42}px, ${
            target.y - 42
          }px, 0) scale(${lerp(0.65, 2.0, easeOutCubic(lt)).toFixed(3)})`;
        }
        const lFlash = landFlashRef.current;
        if (lFlash) {
          lFlash.style.opacity = String(clamp01((1 - lt) * 0.85));
          lFlash.style.transform = `translate3d(${target.x - 36}px, ${
            target.y - 36
          }px, 0) scale(${lerp(0.9, 1.45, easeOutCubic(lt)).toFixed(3)})`;
        }
      }

      if (!completed && elapsed >= TOTAL_MS) {
        completed = true;
        onCompleteRef.current(item);
      }
    });

    return () => {
      unsubscribe();
      if (!landed) {
        onLandRef.current(item);
      }
    };
  }, [item, burstSparks, dissolveSparks]);

  return (
    <div className="pointer-events-none fixed inset-0 z-[58] overflow-hidden">
      {/* 原季节骰在玩家槽位崩解退场 */}
      {item.isReplacement && item.replacedSeasonDie && (
        <>
          <div
            ref={oldVortexRef}
            style={{ opacity: 0 }}
            className="absolute top-0 left-0 w-[84px] h-[84px] rounded-full border-2 border-violet-300/80 shadow-[0_0_24px_rgba(167,139,250,0.85)]"
          />
          <div
            ref={oldDieRef}
            style={{ opacity: 0, width: SLOT_DIE_PX, height: SLOT_DIE_PX }}
            className="absolute top-0 left-0"
          >
            <SeasonDieView die={item.replacedSeasonDie} size="sm" disableInspect />
          </div>
          {dissolveSparks.map((_, idx) => (
            <div
              key={`ds_${idx}`}
              ref={(el) => {
                dissolveSparkRefs.current[idx] = el;
              }}
              style={{ opacity: 0 }}
              className="absolute top-0 left-0 w-1.5 h-1.5 rounded-full bg-violet-200 shadow-[0_0_8px_rgba(251,191,36,0.95)]"
            />
          ))}
        </>
      )}

      {/* 中央星曜命运法阵 */}
      <div
        ref={portalRef}
        style={{ opacity: 0 }}
        className="absolute top-0 left-0 w-[240px] h-[240px] rounded-full border border-amber-300/60 bg-[radial-gradient(circle,rgba(124,58,237,0.42)_0%,rgba(251,191,36,0.22)_46%,transparent_74%)] shadow-[0_0_60px_rgba(168,85,247,0.5)]"
      />

      {/* 飞行尾迹星辉 */}
      <div
        ref={trailRef}
        style={{ opacity: 0 }}
        className="absolute top-0 left-0 w-[88px] h-[88px] rounded-full bg-[radial-gradient(circle,rgba(251,191,36,0.75)_0%,rgba(168,85,247,0.35)_55%,transparent_75%)] blur-md"
      />

      {/* 落定星辉冲击波 */}
      <div
        ref={revealRingRef}
        style={{ opacity: 0 }}
        className="absolute top-0 left-0 w-[176px] h-[176px] rounded-full border-2 border-amber-300 shadow-[0_0_32px_rgba(251,191,36,0.85)]"
      />

      {/* 落定粒子爆发 */}
      {burstSparks.map((sp, idx) => (
        <div
          key={`bs_${idx}`}
          ref={(el) => {
            burstSparkRefs.current[idx] = el;
          }}
          style={{ opacity: 0, width: sp.size, height: sp.size }}
          className="absolute top-0 left-0 rounded-full bg-amber-200 shadow-[0_0_10px_rgba(251,191,36,0.95)]"
        />
      ))}

      {/* 主角 3D 命运之骰 */}
      <div
        ref={destinyDieRef}
        style={{ opacity: 0, width: HERO_DIE_PX, height: HERO_DIE_PX }}
        className="absolute top-0 left-0"
      >
        <DestinyDieView
          faceIndex={item.faceIndex}
          size="lg"
          rollOnMount
          disableInspect
        />
      </div>

      {/* 揭晓铭牌 */}
      <div
        ref={captionRef}
        style={{ opacity: 0 }}
        className="absolute top-0 left-0 whitespace-nowrap rounded-2xl border border-amber-300/75 bg-slate-950/92 px-4 py-2 text-center shadow-2xl shadow-amber-500/25 backdrop-blur-md"
      >
        <div className="text-xs font-black text-amber-200 flex items-center justify-center gap-1.5">
          <span>✦ {item.playerName} 命运之骰</span>
          <span className="px-1.5 py-0.2 rounded-full bg-violet-500/30 border border-violet-300/50 text-[10px] text-violet-100">
            {item.isReplacement ? '替换季节骰' : '与季节骰叠加'}
          </span>
        </div>
        <div className="text-sm font-extrabold text-white mt-0.5">
          {fmt.labelZh}
          {item.forceOfDestinyBonus && (
            <span className="ml-1.5 text-amber-300">+3 水晶（命运之力）</span>
          )}
        </div>
      </div>

      {/* 目标骰位落地光环与闪光 */}
      <div
        ref={landRingRef}
        style={{ opacity: 0 }}
        className="absolute top-0 left-0 w-[84px] h-[84px] rounded-full border-2 border-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.9)]"
      />
      <div
        ref={landFlashRef}
        style={{ opacity: 0 }}
        className="absolute top-0 left-0 w-[72px] h-[72px] rounded-full bg-[radial-gradient(circle,rgba(254,243,199,0.9)_0%,rgba(251,191,36,0.35)_55%,transparent_75%)] blur-sm"
      />
    </div>
  );
}

export const DestinyDieReplaceVfxLayer = memo(function DestinyDieReplaceVfxLayer({
  items,
  soundEnabled,
  onLand,
  onComplete,
}: DestinyDieReplaceVfxLayerProps) {
  if (items.length === 0) return null;
  return (
    <>
      {items.map((item) => (
        <SingleDestinyDieReplaceVfx
          key={item.id}
          item={item}
          soundEnabled={soundEnabled}
          onLand={onLand}
          onComplete={onComplete}
        />
      ))}
    </>
  );
});

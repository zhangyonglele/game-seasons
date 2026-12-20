import { memo, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  SETTLEMENT_CATEGORY_META,
  type SettlementCategoryKey,
  type SettlementCeremonyPlan,
} from '../utils/settlementVfx';
import { createAnchorTracker, subscribeVfxFrame, type VfxPoint2D } from '../utils/vfxRuntime';

export interface SettlementVfxLayerProps {
  plan: SettlementCeremonyPlan;
  viewerPlayerId: string;
  winnerIds: readonly string[];
  /** 重播版本号：每次递增重新从 t=0 播放完整飞分与加冕动效 */
  runId: number;
  /** 是否处于激活播放态（跳过或收起观察战局时立即停止渲染） */
  active: boolean;
  /** 当前动画开始时间戳（performance.now()），与 GameOverScreen 状态机共用同一时钟 */
  startTimeMs: number;
}

interface FlightOrb {
  waveIndex: number;
  category: SettlementCategoryKey;
  playerId: string;
  delta: number;
  isLead: boolean;
  startMs: number;
  durationMs: number;
  origin: VfxPoint2D;
  control: VfxPoint2D;
  target: VfxPoint2D;
  color: string;
  glowColor: string;
  size: number;
  spinSpeed: number;
  phaseOffset: number;
  isNegative: boolean;
}

interface ImpactBurst {
  triggerMs: number;
  x: number;
  y: number;
  color: string;
  glowColor: string;
  label: string;
  isNegative: boolean;
  sparks: Array<{
    angle: number;
    speed: number;
    size: number;
  }>;
}

interface CoronationConfetti {
  startMs: number;
  durationMs: number;
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  gravity: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
  rot0: number;
  rotSpeed: number;
  width: number;
  height: number;
  color: string;
  shape: 'ribbon' | 'star' | 'diamond';
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

/** 确定性伪随机（避免每次重绘抖动，同时让粒子散布自然灵动） */
function seededUnit(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

function quadBezier(p0: VfxPoint2D, p1: VfxPoint2D, p2: VfxPoint2D, t: number): VfxPoint2D {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

function resolveOriginAnchor(
  tracker: ReturnType<typeof createAnchorTracker>,
  playerId: string,
  viewerPlayerId: string,
  category: SettlementCategoryKey,
  playerIndex: number,
  vw: number,
  vh: number,
): VfxPoint2D {
  const isViewer = playerId === viewerPlayerId;
  const selectors: string[] = [];

  if (category === 'crystals') {
    selectors.push(`[data-crystal-anchor="${playerId}"]`);
  } else if (category === 'destinyBonus') {
    selectors.push(`[data-destiny-anchor="${playerId}"]`, `[data-crystal-anchor="${playerId}"]`);
  } else if (category === 'cardPrestige' || category === 'endGameBonus') {
    if (isViewer) {
      selectors.push('[data-tutorial-target="battlefield"]', '[data-tutorial-target="player-panel"]');
    } else {
      selectors.push(`[data-opponent-id="${playerId}"]`);
    }
  } else if (category === 'handPenalty') {
    if (isViewer) {
      selectors.push('[data-tutorial-target="hand-area"]', '[data-tutorial-target="player-panel"]');
    } else {
      selectors.push(`[data-opponent-id="${playerId}"]`);
    }
  } else if (category === 'bonusPenalty' || category === 'specialAbilityBonus') {
    if (isViewer) {
      selectors.push('[data-tutorial-target="bonus-actions"]', '[data-tutorial-target="player-panel"]');
    } else {
      selectors.push(`[data-opponent-id="${playerId}"]`);
    }
  }

  // 兜底查找对手卡或己方面板
  selectors.push(isViewer ? '[data-tutorial-target="player-panel"]' : `[data-opponent-id="${playerId}"]`);

  for (const sel of selectors) {
    const pt = tracker.getCenter(sel);
    if (pt) return pt;
  }

  // 最终屏幕边缘优雅兜底
  if (isViewer) {
    return { x: vw * 0.5, y: vh - 68 };
  }
  return { x: 96, y: Math.min(vh - 120, 150 + playerIndex * 165) };
}

function drawDiamond(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.25);
  ctx.lineTo(r * 0.9, 0);
  ctx.lineTo(0, r * 1.25);
  ctx.lineTo(-r * 0.9, 0);
  ctx.closePath();
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, r: number): void {
  const inner = r * 0.36;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = (i * Math.PI) / 4;
    const dist = i % 2 === 0 ? r * 1.25 : inner;
    const x = Math.cos(rad) * dist;
    const y = Math.sin(rad) * dist;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawShard(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.3);
  ctx.lineTo(r * 0.72, -r * 0.2);
  ctx.lineTo(0, r * 1.2);
  ctx.lineTo(-r * 0.72, -r * 0.2);
  ctx.closePath();
}

/**
 * 终局结算飞分与加冕仪式 60fps Canvas 特效浮层：
 * - 单一共享 RAF + 零 DOM 粒子重排，稳态帧耗极低；
 * - 粒子从棋盘真实位置（水晶/战场/手牌/奖励槽）沿贝塞尔弧线飞入记分板各法师卡；
 * - 全部维度入账后在冠军徽章与获胜法师席绽放金色冲击波与星辉礼花，播毕自动退订零空转。
 */
export const SettlementVfxLayer = memo(function SettlementVfxLayer({
  plan,
  viewerPlayerId,
  winnerIds,
  runId,
  active,
  startTimeMs,
}: SettlementVfxLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active || typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const tracker = createAnchorTracker();
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let vw = window.innerWidth;
    let vh = window.innerHeight;

    const syncCanvasSize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      vw = window.innerWidth;
      vh = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(vw * dpr));
      canvas.height = Math.max(1, Math.floor(vh * dpr));
      canvas.style.width = `${vw}px`;
      canvas.style.height = `${vh}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncCanvasSize();

    // 稍等 1 帧让弹窗内目标节点布局稳定后一次性采集所有起止坐标
    let builtScene = false;
    const orbs: FlightOrb[] = [];
    const bursts: ImpactBurst[] = [];
    const confetti: CoronationConfetti[] = [];
    let crownOrigin: VfxPoint2D = { x: vw * 0.5, y: vh * 0.2 };
    let winnerCenters: VfxPoint2D[] = [];

    const buildScene = () => {
      builtScene = true;
      orbs.length = 0;
      bursts.length = 0;
      confetti.length = 0;
      tracker.clear();

      const playerIndexMap = new Map<string, number>();
      let nextIdx = 0;

      for (const wave of plan.waves) {
        const meta = SETTLEMENT_CATEGORY_META[wave.category];

        wave.contributions.forEach((contrib, cIdx) => {
          if (!playerIndexMap.has(contrib.playerId)) {
            playerIndexMap.set(contrib.playerId, nextIdx++);
          }
          const pIdx = playerIndexMap.get(contrib.playerId)!;
          const isNegative = contrib.delta < 0;
          const orbColor = isNegative ? '#fb7185' : meta.color;
          const orbGlow = isNegative ? 'rgba(244, 63, 94, 0.78)' : meta.glowColor;

          const origin = resolveOriginAnchor(
            tracker,
            contrib.playerId,
            viewerPlayerId,
            wave.category,
            pIdx,
            vw,
            vh,
          );
          const target =
            tracker.getCenter(`[data-settlement-target="${contrib.playerId}"]`) ?? {
              x: vw * (0.32 + pIdx * 0.18),
              y: vh * 0.42,
            };

          const dx = target.x - origin.x;
          const dy = target.y - origin.y;
          const dist = Math.hypot(dx, dy) || 1;
          // 法向弧弯，让不同玩家的轨迹错开且呈现优雅上扬抛物感
          const perpX = -dy / dist;
          const perpY = dx / dist;
          const bendSign = dx >= 0 ? -1 : 1;

          for (let i = 0; i < contrib.orbCount; i++) {
            const seed = wave.waveIndex * 97 + cIdx * 31 + i * 13 + runId * 7;
            const spread = (seededUnit(seed) - 0.5) * 44;
            const bendMag = Math.min(180, Math.max(65, dist * 0.26)) + (i - contrib.orbCount / 2) * 18;
            const startJitterX = (seededUnit(seed + 1) - 0.5) * 26;
            const startJitterY = (seededUnit(seed + 2) - 0.5) * 22;

            const orbOrigin: VfxPoint2D = {
              x: origin.x + startJitterX,
              y: origin.y + startJitterY,
            };
            const midX = (orbOrigin.x + target.x) * 0.5;
            const midY = (orbOrigin.y + target.y) * 0.5;
            const control: VfxPoint2D = {
              x: midX + perpX * bendMag * bendSign * 0.45 + spread,
              y: midY + perpY * bendMag * bendSign * 0.35 - Math.min(120, Math.max(48, dist * 0.22)),
            };

            const stagger = i * 44 + cIdx * 32;
            const flightDur = 430 + seededUnit(seed + 3) * 90;

            orbs.push({
              waveIndex: wave.waveIndex,
              category: wave.category,
              playerId: contrib.playerId,
              delta: contrib.delta,
              isLead: i === 0,
              startMs: wave.startMs + stagger,
              durationMs: flightDur,
              origin: orbOrigin,
              control,
              target,
              color: orbColor,
              glowColor: orbGlow,
              size: i === 0 ? 9.5 : 6.2 + seededUnit(seed + 4) * 2.8,
              spinSpeed: (seededUnit(seed + 5) - 0.5) * 8,
              phaseOffset: seededUnit(seed + 6) * Math.PI * 2,
              isNegative,
            });
          }

          // 首批命中时的记分板爆闪环与星花
          const sparks = Array.from({ length: 10 }, (_, sIdx) => {
            const sSeed = wave.waveIndex * 53 + cIdx * 19 + sIdx * 7 + runId;
            return {
              angle: (sIdx / 10) * Math.PI * 2 + seededUnit(sSeed) * 0.45,
              speed: 44 + seededUnit(sSeed + 1) * 72,
              size: 2.2 + seededUnit(sSeed + 2) * 2.4,
            };
          });

          bursts.push({
            triggerMs: wave.impactMs + cIdx * 28,
            x: target.x,
            y: target.y,
            color: orbColor,
            glowColor: orbGlow,
            label: contrib.delta > 0 ? `+${contrib.delta}` : `${contrib.delta}`,
            isNegative,
            sparks,
          });
        });
      }

      crownOrigin = tracker.getCenter('[data-settlement-crown="true"]') ?? {
        x: vw * 0.5,
        y: vh * 0.22,
      };
      winnerCenters = winnerIds
        .map((id) => tracker.getCenter(`[data-settlement-target="${id}"]`))
        .filter((pt): pt is VfxPoint2D => pt !== null);

      // 加冕星辉礼花（围绕皇冠与获胜法师席绽放，约 64 枚，优雅收束无卡顿）
      const palette = ['#fde047', '#fbbf24', '#f59e0b', '#e879f9', '#38bdf8', '#fef3c7'];
      const shapes: Array<'ribbon' | 'star' | 'diamond'> = ['ribbon', 'star', 'diamond'];
      const origins = winnerCenters.length > 0 ? [crownOrigin, ...winnerCenters] : [crownOrigin];

      for (let i = 0; i < 64; i++) {
        const seed = i * 37 + runId * 101;
        const src = origins[i % origins.length]!;
        const angle = -Math.PI * 0.92 + seededUnit(seed) * Math.PI * 0.84;
        const speed = 155 + seededUnit(seed + 1) * 280;
        confetti.push({
          startMs: plan.coronationMs + seededUnit(seed + 2) * 180,
          durationMs: 1450 + seededUnit(seed + 3) * 650,
          x0: src.x + (seededUnit(seed + 4) - 0.5) * 44,
          y0: src.y + (seededUnit(seed + 5) - 0.5) * 20,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 65,
          gravity: 270 + seededUnit(seed + 6) * 140,
          swayAmp: 12 + seededUnit(seed + 7) * 24,
          swayFreq: 3.5 + seededUnit(seed + 8) * 3.5,
          phase: seededUnit(seed + 9) * Math.PI * 2,
          rot0: seededUnit(seed + 10) * Math.PI * 2,
          rotSpeed: (seededUnit(seed + 11) - 0.5) * 9,
          width: 5 + seededUnit(seed + 12) * 5.5,
          height: 3.5 + seededUnit(seed + 13) * 3.5,
          color: palette[i % palette.length]!,
          shape: shapes[i % shapes.length]!,
        });
      }
    };

    const handleResize = () => {
      syncCanvasSize();
      builtScene = false;
    };
    window.addEventListener('resize', handleResize, { passive: true });

    let unsubscribe: (() => void) | null = null;
    unsubscribe = subscribeVfxFrame((now) => {
      const elapsed = now - startTimeMs;
      if (elapsed < 0) return;

      if (!builtScene && elapsed >= 24) {
        buildScene();
      }

      ctx.clearRect(0, 0, vw, vh);
      if (!builtScene) return;

      if (elapsed > plan.completeMs + 120) {
        unsubscribe?.();
        unsubscribe = null;
        return;
      }

      // 1. 绘制飞行中的分数粒子与拖尾光弧
      for (let i = 0; i < orbs.length; i++) {
        const orb = orbs[i]!;
        const localT = (elapsed - orb.startMs) / orb.durationMs;
        if (localT < 0 || localT > 1.04) continue;
        const clampedT = Math.min(1, localT);
        const eased = easeInOutQuad(clampedT);
        const pos = quadBezier(orb.origin, orb.control, orb.target, eased);

        const fadeIn = Math.min(1, clampedT / 0.14);
        const fadeOut = clampedT > 0.88 ? Math.max(0, (1 - clampedT) / 0.12) : 1;
        const alpha = fadeIn * fadeOut;
        if (alpha <= 0.01) continue;

        // 绘制 4 段彗星拖尾
        ctx.save();
        for (let step = 4; step >= 1; step--) {
          const trailT = Math.max(0, eased - step * 0.048);
          const tp = quadBezier(orb.origin, orb.control, orb.target, trailT);
          const trailAlpha = alpha * (1 - step / 5) * 0.45;
          const trailRadius = orb.size * (1 - step * 0.16);
          ctx.beginPath();
          ctx.arc(tp.x, tp.y, Math.max(1.5, trailRadius), 0, Math.PI * 2);
          ctx.fillStyle = orb.color;
          ctx.globalAlpha = trailAlpha;
          ctx.fill();
        }
        ctx.restore();

        // 主体发光核心
        ctx.save();
        ctx.translate(pos.x, pos.y);
        const scale = (0.75 + Math.sin(clampedT * Math.PI) * 0.35) * (orb.isLead ? 1.1 : 0.92);
        ctx.scale(scale, scale);
        ctx.rotate(orb.phaseOffset + clampedT * orb.spinSpeed);
        ctx.globalAlpha = alpha;
        ctx.shadowColor = orb.glowColor;
        ctx.shadowBlur = orb.isLead ? 18 : 11;
        ctx.fillStyle = orb.color;

        if (orb.isNegative) {
          drawShard(ctx, orb.size);
        } else if (orb.category === 'crystals' || orb.category === 'endGameBonus') {
          drawDiamond(ctx, orb.size);
        } else {
          drawFourPointStar(ctx, orb.size);
        }
        ctx.fill();

        // 中心高光白芯
        ctx.shadowBlur = 0;
        ctx.fillStyle = '#ffffff';
        ctx.globalAlpha = alpha * 0.88;
        ctx.beginPath();
        ctx.arc(0, 0, Math.max(1.8, orb.size * 0.34), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 领航粒子的飞行分值胶囊标签（+42 / -12）
        if (orb.isLead && clampedT > 0.1 && clampedT < 0.94) {
          const text = orb.delta > 0 ? `+${orb.delta}` : `${orb.delta}`;
          ctx.save();
          ctx.globalAlpha = alpha * 0.96;
          ctx.font = '800 12px ui-monospace, SFMono-Regular, Menlo, monospace';
          const tw = ctx.measureText(text).width;
          const pw = tw + 14;
          const ph = 20;
          const px = pos.x - pw / 2;
          const py = pos.y - orb.size - ph - 6;

          ctx.fillStyle = orb.isNegative ? 'rgba(76, 5, 25, 0.92)' : 'rgba(15, 23, 42, 0.92)';
          ctx.strokeStyle = orb.color;
          ctx.lineWidth = 1.25;
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 10);
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = orb.isNegative ? '#fecdd3' : '#fef9c3';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, pos.x, py + ph / 2 + 0.5);
          ctx.restore();
        }
      }

      // 2. 绘制记分板命中冲击波、散射星花与漂浮增减分数字
      for (let i = 0; i < bursts.length; i++) {
        const b = bursts[i]!;
        const age = elapsed - b.triggerMs;
        if (age < 0 || age > 680) continue;

        const ringP = Math.min(1, age / 420);
        if (ringP < 1) {
          const easedRing = easeOutCubic(ringP);
          ctx.save();
          ctx.beginPath();
          ctx.arc(b.x, b.y, 12 + easedRing * 46, 0, Math.PI * 2);
          ctx.strokeStyle = b.color;
          ctx.lineWidth = 2.6 * (1 - easedRing);
          ctx.globalAlpha = (1 - easedRing) * 0.85;
          ctx.shadowColor = b.glowColor;
          ctx.shadowBlur = 12;
          ctx.stroke();
          ctx.restore();
        }

        const sparkP = Math.min(1, age / 460);
        if (sparkP < 1) {
          const easedSpark = easeOutCubic(sparkP);
          ctx.save();
          ctx.fillStyle = b.color;
          ctx.globalAlpha = (1 - sparkP) * 0.92;
          for (const sp of b.sparks) {
            const dist = sp.speed * easedSpark;
            const sx = b.x + Math.cos(sp.angle) * dist;
            const sy = b.y + Math.sin(sp.angle) * dist;
            ctx.beginPath();
            ctx.arc(sx, sy, sp.size * (1 - sparkP * 0.55), 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }

        // 上浮分值提示
        const floatP = age / 680;
        const floatY = b.y - 14 - easeOutCubic(floatP) * 34;
        const floatAlpha = floatP < 0.2 ? floatP / 0.2 : Math.max(0, 1 - (floatP - 0.35) / 0.65);
        ctx.save();
        ctx.globalAlpha = floatAlpha;
        ctx.font = '900 15px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.shadowColor = b.glowColor;
        ctx.shadowBlur = 10;
        ctx.fillStyle = b.isNegative ? '#fda4af' : '#fef08a';
        ctx.fillText(b.label, b.x, floatY);
        ctx.restore();
      }

      // 3. 大法师加冕仪式：皇冠与冠军席金色圣光波 + 庆典星辉礼花
      if (elapsed >= plan.coronationMs) {
        const crownAge = elapsed - plan.coronationMs;

        // 皇冠双层金色冲击光环
        if (crownAge < 900) {
          const p1 = easeOutCubic(Math.min(1, crownAge / 720));
          ctx.save();
          ctx.beginPath();
          ctx.arc(crownOrigin.x, crownOrigin.y, 18 + p1 * 150, 0, Math.PI * 2);
          ctx.strokeStyle = '#fde047';
          ctx.lineWidth = 3.2 * (1 - p1);
          ctx.globalAlpha = (1 - p1) * 0.82;
          ctx.shadowColor = 'rgba(251, 191, 36, 0.85)';
          ctx.shadowBlur = 18;
          ctx.stroke();

          if (crownAge > 110) {
            const p2 = easeOutCubic(Math.min(1, (crownAge - 110) / 760));
            ctx.beginPath();
            ctx.arc(crownOrigin.x, crownOrigin.y, 12 + p2 * 110, 0, Math.PI * 2);
            ctx.strokeStyle = '#e879f9';
            ctx.lineWidth = 2 * (1 - p2);
            ctx.globalAlpha = (1 - p2) * 0.58;
            ctx.stroke();
          }
          ctx.restore();
        }

        // 获胜法师席冲击环
        if (crownAge < 760) {
          const wp = easeOutCubic(Math.min(1, crownAge / 720));
          for (const wc of winnerCenters) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(wc.x, wc.y, 16 + wp * 96, 0, Math.PI * 2);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 2.6 * (1 - wp);
            ctx.globalAlpha = (1 - wp) * 0.78;
            ctx.shadowColor = 'rgba(251, 191, 36, 0.75)';
            ctx.shadowBlur = 14;
            ctx.stroke();
            ctx.restore();
          }
        }

        // 礼花星屑飘散
        for (let i = 0; i < confetti.length; i++) {
          const cf = confetti[i]!;
          const age = elapsed - cf.startMs;
          if (age < 0 || age > cf.durationMs) continue;
          const sec = age / 1000;
          const progress = age / cf.durationMs;

          const x = cf.x0 + cf.vx * sec + Math.sin(sec * cf.swayFreq + cf.phase) * cf.swayAmp;
          const y = cf.y0 + cf.vy * sec + 0.5 * cf.gravity * sec * sec;
          const alpha = progress < 0.12 ? progress / 0.12 : Math.max(0, 1 - (progress - 0.55) / 0.45);
          if (alpha <= 0.01) continue;

          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(cf.rot0 + sec * cf.rotSpeed);
          ctx.globalAlpha = alpha;
          ctx.fillStyle = cf.color;

          if (cf.shape === 'star') {
            drawFourPointStar(ctx, cf.width * 0.6);
            ctx.fill();
          } else if (cf.shape === 'diamond') {
            drawDiamond(ctx, cf.width * 0.55);
            ctx.fill();
          } else {
            // 翻转闪烁丝带
            const flip = Math.max(0.22, Math.abs(Math.cos(sec * 7 + cf.phase)));
            ctx.fillRect(-cf.width / 2, (-cf.height * flip) / 2, cf.width, cf.height * flip);
          }
          ctx.restore();
        }
      }
    });

    return () => {
      window.removeEventListener('resize', handleResize);
      unsubscribe?.();
      tracker.clear();
      ctx.clearRect(0, 0, vw, vh);
    };
  }, [active, plan, runId, startTimeMs, viewerPlayerId, winnerIds]);

  if (!active || typeof document === 'undefined') return null;

  return createPortal(
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[75]"
    />,
    document.body,
  );
});

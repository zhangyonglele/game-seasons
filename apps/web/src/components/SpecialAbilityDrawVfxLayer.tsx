import type { SpecialAbilityTokenDefinition } from '@seasons/game-data';
import { ArrowRight, Dices, Lock, Sparkles } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  TOKEN_DEAL_STAGGER_MS,
  TOKEN_DRAW_SETTLE_MS,
  TOKEN_FLIP_DURATION_MS,
  TOKEN_FLIP_STAGGER_MS,
  TOKEN_FLIP_START_MS,
  TOKEN_SEAL_MS,
  formatTokenPrestigeModifier,
  type SpecialAbilityDrawPayload,
} from '../utils/specialAbilityDrawVfx';
import {
  playEnchantmentSealSound,
  playTokenDrawSlide,
  playTokenFlipReveal,
} from '../utils/vfxSound';

interface SpecialAbilityDrawVfxLayerProps {
  payload: SpecialAbilityDrawPayload | null;
  soundEnabled: boolean;
  onComplete: (playerId: string) => void;
}

type TokenRitualStage = 'dealing' | 'flipping' | 'revealed' | 'sealing';

const ROMAN_SLOTS = ['I', 'II', 'III'] as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** 单枚个人能力标记卡（正背面同尺寸纯 GPU 3D 翻转，零宽度/高度重排） */
const TokenRevealCard = memo(function TokenRevealCard({
  token,
  index,
  dealt,
  flipped,
  reducedMotion,
}: {
  token: SpecialAbilityTokenDefinition;
  index: number;
  dealt: boolean;
  flipped: boolean;
  reducedMotion: boolean;
}) {
  const isPod = token.expansionSet === 'PATH_OF_DESTINY';
  const mod = formatTokenPrestigeModifier(token);
  const modPillClass =
    mod.tone === 'emerald'
      ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
      : mod.tone === 'sky'
        ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
        : mod.tone === 'rose'
          ? 'bg-rose-500/20 border-rose-400/50 text-rose-200'
          : 'bg-slate-700/60 border-slate-500/60 text-slate-200';

  const roman = ROMAN_SLOTS[index] ?? String(index + 1);

  return (
    <div
      className="relative w-full h-[252px] sm:h-[272px]"
      style={{
        perspective: '1100px',
        opacity: dealt || reducedMotion ? 1 : 0,
        transform:
          dealt || reducedMotion
            ? 'translate3d(0, 0, 0) scale(1)'
            : 'translate3d(0, 28px, 0) scale(0.9)',
        transition: reducedMotion
          ? 'none'
          : 'transform 320ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease-out',
      }}
    >
      <div
        className="relative w-full h-full"
        style={{
          transformStyle: 'preserve-3d',
          transform: flipped ? 'rotateY(0deg)' : 'rotateY(180deg)',
          transition: reducedMotion
            ? 'none'
            : `transform ${TOKEN_FLIP_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`,
          willChange: 'transform',
        }}
      >
        {/* 背面：秘纹八角能力印章背（暗抽状态） */}
        <div
          className="absolute inset-0 rounded-[22px] border border-amber-300/50 bg-gradient-to-b from-[#1d1734] via-[#111328] to-[#080b18] overflow-hidden flex flex-col items-center justify-center shadow-[0_16px_38px_rgba(0,0,0,0.72)]"
          style={{
            transform: 'rotateY(180deg)',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
        >
          <div className="pointer-events-none absolute inset-2.5 rounded-[16px] border border-amber-300/25" />
          <svg viewBox="0 0 112 112" fill="none" className="w-24 h-24 opacity-90">
            <polygon
              points="56,8 88,22 104,56 88,90 56,104 24,90 8,56 24,22"
              stroke="rgba(251, 191, 36, 0.55)"
              strokeWidth="1.3"
              fill="rgba(251, 191, 36, 0.08)"
            />
            <circle
              cx="56"
              cy="56"
              r="30"
              stroke="rgba(196, 181, 253, 0.52)"
              strokeWidth="1.2"
              strokeDasharray="4 4"
            />
            <polygon
              points="56,28 63,49 84,56 63,63 56,84 49,63 28,56 49,49"
              stroke="rgba(253, 224, 71, 0.72)"
              strokeWidth="1.1"
              fill="rgba(139, 92, 246, 0.14)"
            />
          </svg>
          <div className="mt-2 text-xs font-extrabold tracking-[0.28em] text-amber-200/80">
            秘印 {roman}
          </div>
          <div className="mt-0.5 text-[10px] font-semibold tracking-[0.22em] uppercase text-slate-400">
            SPECIAL ABILITY
          </div>
        </div>

        {/* 正面：翻开后的个人特殊能力卡面 */}
        <div
          className={`absolute inset-0 rounded-[22px] border-2 p-5 flex flex-col justify-between text-left overflow-hidden shadow-[0_20px_48px_rgba(0,0,0,0.75)] ${
            isPod
              ? 'border-rose-300/65 bg-gradient-to-b from-[#251226] via-[#131024] to-slate-950'
              : 'border-amber-300/65 bg-gradient-to-b from-[#1e1836] via-[#10142a] to-slate-950'
          } ${flipped && !reducedMotion ? 'token-card-revealed-halo' : ''}`}
          style={{
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden',
          }}
        >
          {/* 翻开瞬间的单次斜向金光扫过 */}
          {flipped && !reducedMotion && (
            <div
              aria-hidden="true"
              className="token-card-glint pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(115deg, transparent 22%, rgba(254, 243, 199, 0.5) 50%, transparent 78%)',
              }}
            />
          )}

          {/* 内框细饰线 */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-2 rounded-[16px] border ${
              isPod ? 'border-rose-300/18' : 'border-amber-300/18'
            }`}
          />

          <div className="relative z-10 space-y-3">
            {/* 顶行：编号徽章 + 扩展来源与类型 */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center justify-center w-8 h-8 rounded-xl border text-xs font-black ${
                    isPod
                      ? 'bg-rose-500/20 border-rose-300/55 text-rose-100'
                      : 'bg-amber-500/20 border-amber-300/55 text-amber-100'
                  }`}
                >
                  #{String(token.tokenNumber).padStart(2, '0')}
                </span>
                <span className="text-[11px] font-bold text-slate-400">
                  {isPod ? '命运之路' : '魔法王国'}
                </span>
              </div>

              <span
                className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                  token.isPermanentPassive
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                }`}
              >
                {token.isPermanentPassive ? '永久常时' : '全场限 1 次'}
              </span>
            </div>

            {/* 能力效果正文 */}
            <p className="text-sm sm:text-[15px] font-bold text-white leading-relaxed">
              {token.summaryZh}
            </p>

            {/* 额外规则标签（命运骰 / 第3年不可用） */}
            {(token.requiresDieOfDestiny || token.usableInYear3 === false) && (
              <div className="flex flex-wrap gap-1.5">
                {token.requiresDieOfDestiny && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-300/45 text-[10px] font-bold text-amber-200">
                    <Dices className="w-3 h-3" />
                    需启用命运之骰
                  </span>
                )}
                {token.usableInYear3 === false && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-800/90 border border-slate-600/70 text-[10px] font-bold text-slate-300">
                    <Lock className="w-3 h-3" />
                    第 3 年不可用
                  </span>
                )}
              </div>
            )}
          </div>

          {/* 底部终局声望修正栏 */}
          <div className="relative z-10 pt-3 border-t border-white/10 flex items-center justify-between gap-2">
            <span className={`px-2.5 py-1 rounded-lg border text-[11px] font-extrabold ${modPillClass}`}>
              {mod.label}
            </span>
            <span className="text-[10px] font-semibold text-slate-400">备选 {roman}</span>
          </div>
        </div>
      </div>
    </div>
  );
});

export const SpecialAbilityDrawVfxLayer = memo(function SpecialAbilityDrawVfxLayer({
  payload,
  soundEnabled,
  onComplete,
}: SpecialAbilityDrawVfxLayerProps) {
  const [stage, setStage] = useState<TokenRitualStage>('dealing');
  const [dealtCount, setDealtCount] = useState(0);
  const [flippedCount, setFlippedCount] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const timersRef = useRef<number[]>([]);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) {
      window.clearTimeout(id);
    }
    timersRef.current = [];
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  const payloadId = payload?.id ?? null;
  const payloadRef = useRef(payload);
  payloadRef.current = payload;

  const handleSealAndDismiss = useCallback(() => {
    const current = payloadRef.current;
    if (!current) return;
    clearAllTimers();
    if (prefersReducedMotion()) {
      onCompleteRef.current(current.playerId);
      return;
    }
    if (stage === 'sealing') return;
    playEnchantmentSealSound(soundEnabledRef.current);
    setStage('sealing');
    schedule(() => {
      onCompleteRef.current(current.playerId);
    }, TOKEN_SEAL_MS);
  }, [stage, clearAllTimers, schedule]);

  const handleAdvance = useCallback(() => {
    const current = payloadRef.current;
    if (!current) return;
    if (stage === 'dealing' || stage === 'flipping') {
      clearAllTimers();
      setDealtCount(current.tokens.length);
      setFlippedCount(current.tokens.length);
      playTokenFlipReveal(soundEnabledRef.current, current.tokens.length - 1);
      setStage('revealed');
      return;
    }
    if (stage === 'revealed') {
      handleSealAndDismiss();
    }
  }, [stage, clearAllTimers, handleSealAndDismiss]);

  useEffect(() => {
    clearAllTimers();
    const current = payloadRef.current;
    if (!payloadId || !current) return;

    const isReduced = prefersReducedMotion();
    setReducedMotion(isReduced);

    const total = current.tokens.length;
    if (isReduced) {
      setDealtCount(total);
      setFlippedCount(total);
      setStage('revealed');
      return;
    }

    setStage('dealing');
    setDealtCount(0);
    setFlippedCount(0);

    // 1. 依次暗抽出 3 枚备选个人能力标记
    for (let i = 0; i < total; i++) {
      schedule(() => {
        setDealtCount((prev) => Math.max(prev, i + 1));
        playTokenDrawSlide(soundEnabledRef.current, i);
      }, TOKEN_DRAW_SETTLE_MS + i * TOKEN_DEAL_STAGGER_MS);
    }

    // 2. 从左至右错峰 3D 翻开揭晓 3 枚个人能力
    schedule(() => {
      setStage('flipping');
    }, TOKEN_FLIP_START_MS);

    for (let i = 0; i < total; i++) {
      schedule(() => {
        setFlippedCount((prev) => Math.max(prev, i + 1));
        playTokenFlipReveal(soundEnabledRef.current, i);
      }, TOKEN_FLIP_START_MS + i * TOKEN_FLIP_STAGGER_MS);
    }

    // 3. 全部翻完后切入可确认状态
    const revealReadyMs =
      TOKEN_FLIP_START_MS + Math.max(0, total - 1) * TOKEN_FLIP_STAGGER_MS + TOKEN_FLIP_DURATION_MS;
    schedule(() => {
      setStage('revealed');
    }, revealReadyMs);

    return clearAllTimers;
  }, [payloadId, clearAllTimers, schedule]);

  useEffect(() => {
    if (!payload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        handleAdvance();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [payload, handleAdvance]);

  if (!payload) return null;

  const { tokens, poolCount, expansions, playerName, isHotseatSecret } = payload;
  const hasEk = expansions.includes('ENCHANTED_KINGDOM');
  const hasPod = expansions.includes('PATH_OF_DESTINY');
  const poolTitle =
    hasEk && hasPod
      ? `双扩展能力池 · 共 ${poolCount} 枚`
      : hasPod
        ? `扩展 2 命运之路 · ${poolCount} 枚能力池`
        : `扩展 1 魔法王国 · ${poolCount} 枚能力池`;

  const isSealing = stage === 'sealing';

  return (
    <div
      key={payload.id}
      role="dialog"
      aria-modal="true"
      aria-label="抽取个人特殊能力标记"
      onClick={handleAdvance}
      className={`fixed inset-0 z-[73] flex flex-col items-center justify-center p-4 sm:p-6 select-none overflow-hidden cursor-pointer ${
        isSealing ? 'enchantment-backdrop-out' : 'enchantment-backdrop-in'
      }`}
      style={{
        contain: 'layout style paint',
        background:
          'radial-gradient(ellipse 74% 64% at 50% 45%, rgba(45, 31, 76, 0.93) 0%, rgba(11, 14, 30, 0.96) 56%, rgba(4, 6, 16, 0.98) 100%)',
      }}
    >
      {/* 顶部仪式标题 */}
      <div
        className={`relative z-10 text-center max-w-2xl mb-6 sm:mb-7 transition-[transform,opacity] duration-250 ${
          isSealing ? 'opacity-0 -translate-y-4' : 'opacity-100 translate-y-0'
        }`}
      >
        <div className="inline-flex flex-wrap items-center justify-center gap-2 mb-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold tracking-wider bg-slate-950/75 border-amber-300/35 text-amber-200">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            {poolTitle}
          </span>
          {isHotseatSecret && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold bg-violet-500/20 border-violet-300/45 text-violet-100">
              <Lock className="w-3 h-3" />
              仅 {playerName} 秘密可见
            </span>
          )}
        </div>

        <h2 className="text-xl sm:text-2xl font-black tracking-[0.08em] text-white">
          {stage === 'dealing'
            ? '正在暗抽你的 3 枚备选个人能力…'
            : stage === 'flipping'
              ? '揭晓你的 3 枚个人特殊能力'
              : '已获得 3 枚备选个人特殊能力'}
        </h2>
        <p className="mt-1.5 text-xs sm:text-sm text-slate-300/85">
          序章分堆完成后，你将从中秘密 <strong className="text-amber-200">3 选 1</strong> 嵌入个人面板；现在即可结合能力方向构筑轮抽牌组。
        </p>
      </div>

      {/* 3 枚能力标记网格（固定尺寸容器，纯 GPU 3D 翻牌零重排） */}
      <div
        onClick={(e) => {
          if (stage === 'revealed') {
            e.stopPropagation();
          }
        }}
        className={`relative z-10 w-full max-w-4xl grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5 ${
          isSealing ? 'token-seal-exit' : ''
        }`}
      >
        {tokens.map((token, idx) => (
          <TokenRevealCard
            key={token.id}
            token={token}
            index={idx}
            dealt={dealtCount > idx}
            flipped={flippedCount > idx}
            reducedMotion={reducedMotion}
          />
        ))}
      </div>

      {/* 底部确认按钮与提示 */}
      <div
        className={`relative z-10 mt-6 sm:mt-7 flex flex-col items-center gap-2.5 transition-[transform,opacity] duration-250 ${
          isSealing ? 'opacity-0 translate-y-2' : 'opacity-100 translate-y-0'
        }`}
      >
        <div
          className={`transition-[transform,opacity] duration-250 ${
            stage === 'revealed'
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 translate-y-2 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleSealAndDismiss();
            }}
            className="min-w-[220px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl font-extrabold text-sm bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-400 text-slate-950 shadow-lg shadow-amber-950/50 transition-transform hover:brightness-110 active:scale-[0.98] cursor-pointer"
          >
            <span>收纳入怀 · 进入序章</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        <div className="px-3.5 py-1 rounded-full bg-slate-950/75 border border-white/10 text-[11px] font-medium text-slate-300/80">
          {stage === 'revealed'
            ? '点击按钮、空白处或按空格 / Enter 继续'
            : '点击任意处或按空格立即全部翻开'}
        </div>
      </div>
    </div>
  );
});

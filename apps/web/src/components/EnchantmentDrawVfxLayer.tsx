import { ArrowRight, Dices, Sparkles, Wand2 } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  ENCHANTMENT_BURST_CLEANUP_MS,
  ENCHANTMENT_DRAW_SETTLE_MS,
  ENCHANTMENT_FAN_CARDS,
  ENCHANTMENT_FLIP_MS,
  ENCHANTMENT_RANDOM_DRAW_MS,
  ENCHANTMENT_SEAL_MS,
  ENCHANTMENT_SPECIFIED_DRAW_MS,
  ENCHANTMENT_SWEEP_SEQUENCE,
  buildEnchantmentRevealParticles,
  type EnchantmentDrawPayload,
  type EnchantmentParticleSpec,
} from '../utils/enchantmentDrawVfx';
import {
  playEnchantmentRevealChime,
  playEnchantmentSealSound,
  playEnchantmentShuffleTick,
} from '../utils/vfxSound';

interface EnchantmentDrawVfxLayerProps {
  payload: EnchantmentDrawPayload | null;
  soundEnabled: boolean;
  onComplete: () => void;
}

type RitualStage = 'drawing' | 'revealing' | 'revealed' | 'sealing';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** 暗置结界牌背纹饰（纯静态底图 + 独立高亮覆盖层仅改 opacity，零 filter/重排） */
const EnchantmentCardBack = memo(function EnchantmentCardBack({
  isPod,
  highlighted,
}: {
  isPod: boolean;
  highlighted: boolean;
}) {
  return (
    <div
      className={`relative w-full h-full rounded-[22px] border overflow-hidden flex flex-col items-center justify-center shadow-[0_14px_32px_rgba(0,0,0,0.68)] ${
        isPod
          ? 'border-rose-300/55 bg-gradient-to-b from-[#2a1026] via-[#170c22] to-[#0a0815]'
          : 'border-violet-300/55 bg-gradient-to-b from-[#21133b] via-[#131029] to-[#080a19]'
      }`}
    >
      {/* 选中高亮光框（静态盒阴影 + 纯 opacity 切换，零 GPU 模糊重算） */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 rounded-[22px] border-2 border-amber-300/90 transition-opacity duration-150 ${
          highlighted ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle at 50% 42%, rgba(251, 191, 36, 0.22) 0%, transparent 72%)',
          boxShadow: 'inset 0 0 20px rgba(251, 191, 36, 0.26)',
        }}
      />

      {/* 内框暗纹 */}
      <div
        className={`pointer-events-none absolute inset-2.5 rounded-[16px] border ${
          isPod ? 'border-amber-300/30' : 'border-violet-300/30'
        }`}
      />

      {/* 中央结界星盘符文 SVG */}
      <svg viewBox="0 0 120 120" fill="none" className="relative w-20 h-20 opacity-90">
        <circle
          cx="60"
          cy="60"
          r="46"
          stroke={isPod ? 'rgba(251, 191, 36, 0.55)' : 'rgba(196, 181, 253, 0.55)'}
          strokeWidth="1.2"
          strokeDasharray="4 5"
        />
        <circle
          cx="60"
          cy="60"
          r="33"
          stroke={isPod ? 'rgba(251, 113, 133, 0.65)' : 'rgba(167, 139, 250, 0.65)'}
          strokeWidth="1.2"
        />
        <polygon
          points="60,14 69,51 106,60 69,69 60,106 51,69 14,60 51,51"
          stroke={isPod ? 'rgba(253, 224, 71, 0.72)' : 'rgba(221, 214, 254, 0.75)'}
          strokeWidth="1.2"
          fill={isPod ? 'rgba(244, 63, 94, 0.14)' : 'rgba(139, 92, 246, 0.16)'}
        />
        <circle
          cx="60"
          cy="60"
          r="7"
          fill={isPod ? 'rgba(251, 191, 36, 0.85)' : 'rgba(233, 213, 255, 0.9)'}
        />
      </svg>
      <div
        className={`relative mt-2.5 text-[10px] font-bold tracking-[0.32em] uppercase ${
          isPod ? 'text-amber-200/75' : 'text-violet-200/75'
        }`}
      >
        ENCHANTMENT
      </div>
    </div>
  );
});

/** 背景轻星盘（仅在揭示瞬间微旋落位，定格后 0fps 零空转） */
const EnchantmentAstrolabeBackdrop = memo(function EnchantmentAstrolabeBackdrop({
  isPod,
  revealed,
  reducedMotion,
}: {
  isPod: boolean;
  revealed: boolean;
  reducedMotion: boolean;
}) {
  if (reducedMotion) return null;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
    >
      <svg
        viewBox="0 0 420 420"
        fill="none"
        className="w-[380px] h-[380px] sm:w-[460px] sm:h-[460px] transition-[transform,opacity] duration-700 ease-out"
        style={{
          transform: revealed ? 'rotate(18deg) scale(1.04)' : 'rotate(0deg) scale(0.95)',
          opacity: revealed ? 0.28 : 0.2,
        }}
      >
        <circle
          cx="210"
          cy="210"
          r="192"
          stroke={isPod ? 'rgba(251, 113, 133, 0.45)' : 'rgba(167, 139, 250, 0.45)'}
          strokeWidth="1"
          strokeDasharray="6 10"
        />
        <circle cx="210" cy="210" r="154" stroke="rgba(251, 191, 36, 0.3)" strokeWidth="1" />
        <polygon
          points="210,24 234,186 396,210 234,234 210,396 186,234 24,210 186,186"
          stroke={isPod ? 'rgba(251, 191, 36, 0.32)' : 'rgba(196, 181, 253, 0.34)'}
          strokeWidth="0.9"
        />
      </svg>
    </div>
  );
});

/** 翻牌瞬间的单波纹 + 10 颗轻量星尘（播放结束即卸载，零残留图层） */
const EnchantmentBurstLayer = memo(function EnchantmentBurstLayer({
  isPod,
  particles,
}: {
  isPod: boolean;
  particles: readonly EnchantmentParticleSpec[];
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
      style={{ contain: 'layout style' }}
    >
      <div
        className={`enchantment-shockwave w-44 h-44 rounded-full border-2 ${
          isPod ? 'border-rose-300/80' : 'border-violet-300/85'
        }`}
      />

      {particles.map((p) => {
        const core =
          p.tone === 'gold'
            ? '#fef08a'
            : p.tone === 'primary'
              ? isPod
                ? '#fda4af'
                : '#ddd6fe'
              : '#f8fafc';
        return (
          <svg
            key={p.id}
            width={p.size}
            height={p.size}
            viewBox="0 0 16 16"
            fill="none"
            className="enchantment-particle absolute"
            style={
              {
                animationDelay: `${p.delayMs}ms`,
                animationDuration: `${p.durationMs}ms`,
                '--e-dx': `${p.dx}px`,
                '--e-dy': `${p.dy}px`,
                '--e-rot-from': `${p.spinFrom}deg`,
                '--e-rot-to': `${p.spinTo}deg`,
                '--e-opacity': p.opacity,
              } as CSSProperties
            }
          >
            <path d="M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4L8 1Z" fill={core} />
          </svg>
        );
      })}
    </div>
  );
});

export const EnchantmentDrawVfxLayer = memo(function EnchantmentDrawVfxLayer({
  payload,
  soundEnabled,
  onComplete,
}: EnchantmentDrawVfxLayerProps) {
  const [stage, setStage] = useState<RitualStage>('drawing');
  const [activeSlot, setActiveSlot] = useState<number>(2);
  const [burstActive, setBurstActive] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const timersRef = useRef<number[]>([]);
  const revealedSoundPlayedRef = useRef(false);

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

  const triggerRevealStage = useCallback(
    (expansionSet: 'ENCHANTED_KINGDOM' | 'PATH_OF_DESTINY', instant = false) => {
      if (!revealedSoundPlayedRef.current) {
        revealedSoundPlayedRef.current = true;
        playEnchantmentRevealChime(soundEnabledRef.current, expansionSet);
      }
      if (instant) {
        setBurstActive(false);
        setStage('revealed');
        return;
      }
      setStage('revealing');
      setBurstActive(true);
      schedule(() => {
        setStage('revealed');
      }, ENCHANTMENT_FLIP_MS);
      schedule(() => {
        setBurstActive(false);
      }, ENCHANTMENT_BURST_CLEANUP_MS);
    },
    [schedule],
  );

  const handleSealAndDismiss = useCallback(() => {
    if (!payload) return;
    clearAllTimers();
    setBurstActive(false);
    if (prefersReducedMotion()) {
      onCompleteRef.current();
      return;
    }
    if (stage === 'sealing') return;
    playEnchantmentSealSound(soundEnabledRef.current);
    setStage('sealing');
    schedule(() => {
      onCompleteRef.current();
    }, ENCHANTMENT_SEAL_MS);
  }, [payload, stage, clearAllTimers, schedule]);

  const handleBackdropOrKeyAdvance = useCallback(() => {
    if (!payload) return;
    if (stage === 'drawing') {
      clearAllTimers();
      setActiveSlot(2);
      triggerRevealStage(payload.enchantment.expansionSet, false);
      return;
    }
    if (stage === 'revealing') {
      clearAllTimers();
      setBurstActive(false);
      setStage('revealed');
      return;
    }
    if (stage === 'revealed') {
      handleSealAndDismiss();
    }
  }, [payload, stage, clearAllTimers, triggerRevealStage, handleSealAndDismiss]);

  const payloadId = payload?.id ?? null;
  const payloadRef = useRef(payload);
  payloadRef.current = payload;

  useEffect(() => {
    clearAllTimers();
    revealedSoundPlayedRef.current = false;
    setBurstActive(false);

    const currentPayload = payloadRef.current;
    if (!payloadId || !currentPayload) return;

    const isReduced = prefersReducedMotion();
    setReducedMotion(isReduced);

    if (isReduced) {
      setActiveSlot(2);
      setStage('revealed');
      return;
    }

    setStage('drawing');
    setActiveSlot(currentPayload.mode === 'RANDOM' ? ENCHANTMENT_SWEEP_SEQUENCE[0]! : 2);

    const drawDuration =
      currentPayload.mode === 'RANDOM' ? ENCHANTMENT_RANDOM_DRAW_MS : ENCHANTMENT_SPECIFIED_DRAW_MS;

    if (currentPayload.mode === 'RANDOM') {
      const stepCount = ENCHANTMENT_SWEEP_SEQUENCE.length;
      const sweepWindow = Math.max(240, drawDuration - ENCHANTMENT_DRAW_SETTLE_MS - 120);
      const stepInterval = Math.floor(sweepWindow / stepCount);
      ENCHANTMENT_SWEEP_SEQUENCE.forEach((slotIdx, step) => {
        schedule(() => {
          setActiveSlot(slotIdx);
          playEnchantmentShuffleTick(soundEnabledRef.current, step);
        }, ENCHANTMENT_DRAW_SETTLE_MS + step * stepInterval);
      });
    }

    schedule(() => {
      setActiveSlot(2);
      triggerRevealStage(currentPayload.enchantment.expansionSet, false);
    }, drawDuration);

    return clearAllTimers;
  }, [payloadId, clearAllTimers, schedule, triggerRevealStage]);

  useEffect(() => {
    if (!payload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter' || e.code === 'Escape') {
        e.preventDefault();
        handleBackdropOrKeyAdvance();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [payload, handleBackdropOrKeyAdvance]);

  const particles = useMemo(() => {
    if (!payload) return [];
    const seed = payload.enchantment.id
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), payload.enchantment.numberInSet * 17);
    return buildEnchantmentRevealParticles(seed, 10);
  }, [payload]);

  if (!payload) return null;

  const { enchantment, mode, poolCount, expansions, isPreludePhase } = payload;
  const isPod = enchantment.expansionSet === 'PATH_OF_DESTINY';
  const hasBothExpansions =
    expansions.includes('ENCHANTED_KINGDOM') && expansions.includes('PATH_OF_DESTINY');

  const expansionTitle = isPod ? '扩展 2 · 命运之路' : '扩展 1 · 魔法王国';
  const poolLabel = hasBothExpansions
    ? `双扩展混池 · ${poolCount} 张全局结界`
    : `${expansionTitle} · ${poolCount} 张结界池`;

  const isFaceUp = stage === 'revealing' || stage === 'revealed' || stage === 'sealing';
  const isSealing = stage === 'sealing';
  const showFanDeck = !reducedMotion && (stage === 'drawing' || stage === 'revealing');

  return (
    <div
      key={payload.id}
      role="dialog"
      aria-modal="true"
      aria-label={`全局结界：${enchantment.nameZh}`}
      onClick={handleBackdropOrKeyAdvance}
      className={`fixed inset-0 z-[74] flex flex-col items-center justify-center p-4 sm:p-6 select-none overflow-hidden cursor-pointer ${
        isSealing ? 'enchantment-backdrop-out' : 'enchantment-backdrop-in'
      }`}
      style={{
        contain: 'layout style paint',
        background: isPod
          ? 'radial-gradient(ellipse 72% 64% at 50% 45%, rgba(68, 17, 45, 0.94) 0%, rgba(12, 9, 24, 0.96) 56%, rgba(4, 6, 16, 0.98) 100%)'
          : 'radial-gradient(ellipse 72% 64% at 50% 45%, rgba(42, 24, 78, 0.94) 0%, rgba(10, 12, 28, 0.96) 56%, rgba(4, 6, 16, 0.98) 100%)',
      }}
    >
      {/* 背景轻星盘（仅翻开时单次微旋，定格后零 GPU 消耗） */}
      <EnchantmentAstrolabeBackdrop
        isPod={isPod}
        revealed={isFaceUp}
        reducedMotion={reducedMotion}
      />

      {/* 顶部仪式标题 */}
      <div
        className={`relative z-10 text-center mb-6 sm:mb-8 transition-[transform,opacity] duration-300 ${
          isSealing ? 'opacity-0 -translate-y-4' : 'opacity-100 translate-y-0'
        }`}
      >
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold tracking-wider bg-slate-950/75 border-white/15 text-slate-200 mb-2">
          <Sparkles className={`w-3.5 h-3.5 ${isPod ? 'text-rose-300' : 'text-violet-300'}`} />
          <span>{mode === 'RANDOM' ? poolLabel : `${expansionTitle} · 指定结界`}</span>
        </div>
        <h2 className="text-xl sm:text-2xl font-black tracking-[0.1em] text-white">
          {stage === 'drawing'
            ? mode === 'RANDOM'
              ? '正在抽取本局全局结界…'
              : '正在启封本局全局结界…'
            : '本局全局结界已降临'}
        </h2>
      </div>

      {/* 中央主舞台：固定尺寸扇形暗牌 → 边缘无缝 3D 翻转交接给固定宽度结界铭文卡（全程零宽度重排） */}
      <div
        className={`relative z-10 flex items-center justify-center w-full max-w-xl min-h-[340px] sm:min-h-[360px] ${
          isSealing ? 'enchantment-seal-exit' : ''
        }`}
      >
        {/* 翻牌瞬间的单层冲击波与 10 颗星辉粒子（播放完自动卸载） */}
        {burstActive && !reducedMotion && (
          <EnchantmentBurstLayer isPod={isPod} particles={particles} />
        )}

        {/* 1. 抽取阶段：固定尺寸暗牌组（随机模式 5 张扇形，指定模式中央 1 张；零 width/filter 动画） */}
        {showFanDeck && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            {ENCHANTMENT_FAN_CARDS.filter((slot) => mode === 'RANDOM' || slot.isCenter).map(
              (slot) => {
                const isHighlighted = stage === 'drawing' && activeSlot === slot.slotIndex;
                const isFlippingCenter = slot.isCenter && stage === 'revealing';
                const isDismissedSide = !slot.isCenter && stage === 'revealing';

                if (isFlippingCenter) {
                  return (
                    <div
                      key={slot.slotIndex}
                      className="enchantment-back-flip-out absolute w-[156px] h-[222px] sm:w-[172px] sm:h-[244px]"
                    >
                      <EnchantmentCardBack isPod={isPod} highlighted />
                    </div>
                  );
                }

                return (
                  <div
                    key={slot.slotIndex}
                    className="absolute w-[156px] h-[222px] sm:w-[172px] sm:h-[244px] transition-[transform,opacity] duration-200 ease-out"
                    style={{
                      zIndex: slot.isCenter ? 2 : 1,
                      transform: isDismissedSide
                        ? `translate3d(${slot.offsetX * 1.38}px, ${slot.offsetY + 22}px, 0) rotate(${slot.rotateDeg * 1.2}deg) scale(0.84)`
                        : `translate3d(${slot.offsetX}px, ${isHighlighted ? slot.offsetY - 14 : slot.offsetY}px, 0) rotate(${slot.rotateDeg}deg) scale(${isHighlighted ? 1.05 : slot.isCenter ? 0.98 : 0.93})`,
                      opacity: isDismissedSide ? 0 : isHighlighted ? 1 : slot.isCenter ? 0.92 : 0.62,
                    }}
                  >
                    <EnchantmentCardBack isPod={isPod} highlighted={isHighlighted} />
                  </div>
                );
              },
            )}
          </div>
        )}

        {/* 2. 翻开后的固定宽度结界铭文卡（纯 GPU perspective + rotateY + scale 合成，零文本重排） */}
        {isFaceUp && (
          <div
            onClick={(e) => {
              if (stage === 'revealed') {
                e.stopPropagation();
              }
            }}
            className={`relative w-[min(92vw,428px)] rounded-[26px] border-2 px-6 py-6 sm:px-7 sm:py-7 text-center overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.8)] ${
              isPod
                ? 'border-rose-300/70 bg-gradient-to-b from-[#231026] via-[#120d21] to-slate-950'
                : 'border-violet-300/70 bg-gradient-to-b from-[#1e1438] via-[#10132b] to-slate-950'
            } ${stage === 'revealing' && !reducedMotion ? 'enchantment-plaque-reveal' : ''}`}
          >
            {/* 翻开瞬间的星辉扫光 */}
            {stage === 'revealing' && !reducedMotion && (
              <div
                aria-hidden="true"
                className="enchantment-card-glint pointer-events-none absolute inset-0"
                style={{
                  background:
                    'linear-gradient(115deg, transparent 22%, rgba(254, 243, 199, 0.58) 50%, transparent 78%)',
                }}
              />
            )}

            {/* 内嵌奥术线框 */}
            <div
              aria-hidden="true"
              className={`pointer-events-none absolute inset-2.5 rounded-[18px] border ${
                isPod ? 'border-amber-300/20' : 'border-violet-300/22'
              }`}
            />

            <div className="relative z-10 flex flex-col items-center">
              {/* 扩展编号 + 生效阶段标签 */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 mb-3">
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-extrabold ${
                    isPod
                      ? 'bg-rose-500/20 border-rose-300/55 text-rose-100'
                      : 'bg-violet-500/20 border-violet-300/55 text-violet-100'
                  }`}
                >
                  <Wand2 className="w-3 h-3" />
                  {expansionTitle} #{String(enchantment.numberInSet).padStart(2, '0')}
                </span>

                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${
                    enchantment.affectsPhase === 'PRELUDE'
                      ? 'bg-sky-500/20 border-sky-300/50 text-sky-100'
                      : 'bg-amber-500/18 border-amber-300/50 text-amber-100'
                  }`}
                >
                  {enchantment.affectsPhase === 'PRELUDE' ? '作用于序章阶段' : '作用于锦标赛全局'}
                </span>

                {enchantment.enablesDieOfDestiny && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border bg-amber-400/20 border-amber-300/65 text-amber-100 text-[11px] font-extrabold">
                    <Dices className="w-3 h-3 text-amber-300" />
                    启用命运之骰
                  </span>
                )}
              </div>

              {/* 结界中文主名 + 英文副名 */}
              <h3
                className={`text-3xl sm:text-4xl font-black tracking-[0.08em] bg-clip-text text-transparent ${
                  isPod
                    ? 'bg-gradient-to-b from-white via-rose-100 to-amber-200'
                    : 'bg-gradient-to-b from-white via-violet-100 to-amber-200'
                }`}
              >
                {enchantment.nameZh}
              </h3>
              <div className="mt-1 text-[11px] font-semibold tracking-[0.26em] uppercase text-amber-200/70">
                {enchantment.nameEn}
              </div>

              <div
                className={`my-4 w-24 h-px bg-gradient-to-r from-transparent ${
                  isPod ? 'via-rose-300/70' : 'via-violet-300/70'
                } to-transparent`}
              />

              {/* 结界规则正文框 */}
              <div className="w-full rounded-2xl border border-white/10 bg-slate-950/65 px-4 py-3.5 text-sm text-slate-100/95 leading-relaxed">
                {enchantment.summaryZh}
              </div>

              {/* 行动按钮（揭示完毕后淡入显示） */}
              <div
                className={`mt-5 w-full flex flex-col items-center gap-2 transition-[transform,opacity] duration-250 ${
                  stage === 'revealed'
                    ? 'opacity-100 translate-y-0'
                    : 'opacity-0 translate-y-2 pointer-events-none'
                }`}
              >
                <button
                  type="button"
                  onClick={handleSealAndDismiss}
                  className={`w-full sm:w-auto min-w-[210px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl font-extrabold text-sm text-slate-950 shadow-lg transition-transform hover:brightness-110 active:scale-[0.98] cursor-pointer ${
                    isPod
                      ? 'bg-gradient-to-r from-amber-400 via-rose-300 to-amber-400 shadow-rose-950/50'
                      : 'bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-400 shadow-violet-950/50'
                  }`}
                >
                  <span>{isPreludePhase ? '铭记结界 · 进入序章' : '铭记结界 · 开启对局'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 底部轻交互提示 */}
      <div
        className={`relative z-10 mt-6 px-3.5 py-1 rounded-full bg-slate-950/75 border border-white/10 text-[11px] font-medium text-slate-300/80 transition-opacity duration-200 ${
          isSealing ? 'opacity-0' : 'opacity-100'
        }`}
      >
        {stage === 'revealed'
          ? '点击按钮、空白处或按空格 / Enter 继续'
          : '点击任意处或按空格直接揭晓结界'}
      </div>
    </div>
  );
});

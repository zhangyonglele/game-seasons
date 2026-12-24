import type { Season } from '@seasons/game-data';
import { Layers, Sparkles } from 'lucide-react';
import { memo, useEffect, useState, type RefObject } from 'react';
import { CardBackView } from './CardBackView';

export interface CardDeckPouchProps {
  season: Season;
  drawPileCount: number;
  discardPileCount: number;
  /** 本回合玩家可直接通过卡兜执行骰面抽牌 */
  canDieDraw: boolean;
  /** 本回合是否也可执行奖励行动「强化抽牌 (2选1)」 */
  canEnhancedDraw: boolean;
  /** 本回合骰面抽牌是否已使用 */
  dieDrawUsed: boolean;
  /** 当前是否有卡牌正在从卡兜抽出（触发袋口光效与微震） */
  isExtracting: boolean;
  /** 当前是否有卡牌正在飞入弃牌袋 */
  isReceivingDiscard: boolean;
  /** 亮牌抽卡弹窗开启时，将卡兜抬升至半透明遮罩之上，完整呈现卡牌从袋口抽出过程 */
  elevateAboveRevealBackdrop?: boolean;
  /** 卡兜内顶张牌锚点（用于飞行动画精确起点） */
  pouchCardAnchorRef: RefObject<HTMLDivElement | null>;
  /** 卡兜前袋口上沿锚点（用于竖向抽出时前袋口遮罩裁剪高度） */
  pouchLipAnchorRef: RefObject<HTMLDivElement | null>;
  /** 暗置弃牌袋锚点（用于弃牌飞行精确落点） */
  discardAnchorRef: RefObject<HTMLDivElement | null>;
  onDieDraw: () => void;
  onEnhancedDraw: () => void;
}

const POUCH_SEASON_STYLE: Record<
  Season,
  {
    leatherTop: string;
    leatherMid: string;
    leatherBottom: string;
    stitchColor: string;
    rimGlow: string;
    badgeBorder: string;
    badgeText: string;
    railGlow: string;
  }
> = {
  winter: {
    leatherTop: '#1e2f4d',
    leatherMid: '#132038',
    leatherBottom: '#0a1324',
    stitchColor: 'rgba(125, 211, 252, 0.55)',
    rimGlow: 'rgba(56, 189, 248, 0.45)',
    badgeBorder: 'border-sky-400/50',
    badgeText: 'text-sky-200',
    railGlow: 'from-sky-500/10 via-transparent to-indigo-500/10',
  },
  spring: {
    leatherTop: '#193d32',
    leatherMid: '#102922',
    leatherBottom: '#081813',
    stitchColor: 'rgba(110, 231, 183, 0.55)',
    rimGlow: 'rgba(52, 211, 153, 0.45)',
    badgeBorder: 'border-emerald-400/50',
    badgeText: 'text-emerald-200',
    railGlow: 'from-emerald-500/10 via-transparent to-teal-500/10',
  },
  summer: {
    leatherTop: '#4a2f16',
    leatherMid: '#311e0e',
    leatherBottom: '#1c1006',
    stitchColor: 'rgba(252, 211, 77, 0.6)',
    rimGlow: 'rgba(251, 191, 36, 0.5)',
    badgeBorder: 'border-amber-400/55',
    badgeText: 'text-amber-200',
    railGlow: 'from-amber-500/10 via-transparent to-orange-500/10',
  },
  autumn: {
    leatherTop: '#4a1d2a',
    leatherMid: '#30111b',
    leatherBottom: '#1a080e',
    stitchColor: 'rgba(253, 164, 175, 0.55)',
    rimGlow: 'rgba(251, 113, 133, 0.45)',
    badgeBorder: 'border-rose-400/50',
    badgeText: 'text-rose-200',
    railGlow: 'from-rose-500/10 via-transparent to-amber-500/10',
  },
};

/**
 * 桌面右侧「竖装奥术卡兜」：
 * - 卡牌竖立插放于皮质卡兜内，根据剩余牌库厚度呈现多层立体卡缘；
 * - 前袋口带经典半月形指槽凹口与鎏金缝线，抽出时卡牌从袋口竖向滑出；
 * - 骰面带 🃏 时顶张牌微微探出并亮起光环，可直接点击卡兜抽牌；
 * - 下方配有配套的暗置弃牌袋，承接亮牌弃置动画。
 */
export const CardDeckPouch = memo(function CardDeckPouch({
  season,
  drawPileCount,
  discardPileCount,
  canDieDraw,
  canEnhancedDraw,
  dieDrawUsed,
  isExtracting,
  isReceivingDiscard,
  elevateAboveRevealBackdrop = false,
  pouchCardAnchorRef,
  pouchLipAnchorRef,
  discardAnchorRef,
  onDieDraw,
  onEnhancedDraw,
}: CardDeckPouchProps) {
  const theme = POUCH_SEASON_STYLE[season];
  const [nudgeTip, setNudgeTip] = useState(false);
  const [wiggleKey, setWiggleKey] = useState(0);

  useEffect(() => {
    if (!nudgeTip) return;
    const t = window.setTimeout(() => setNudgeTip(false), 1800);
    return () => window.clearTimeout(t);
  }, [nudgeTip]);

  // 根据牌库剩余数量动态展示 0~7 层卡片立体叠层
  const stackLayers = drawPileCount === 0 ? 0 : Math.min(7, Math.max(1, Math.ceil(drawPileCount / 6)));
  const discardLayers =
    discardPileCount === 0 ? 0 : Math.min(4, Math.max(1, Math.ceil(discardPileCount / 6)));

  const handlePouchClick = () => {
    if (canDieDraw) {
      onDieDraw();
      return;
    }
    setWiggleKey((k) => k + 1);
    setNudgeTip(true);
  };

  return (
    <aside
      data-card-pouch="true"
      className={`relative w-[138px] xl:w-[152px] shrink-0 border-l border-slate-800/80 bg-slate-950/65 bg-gradient-to-b ${theme.railGlow} flex flex-col items-center justify-between py-3 px-2 select-none overflow-visible ${
        elevateAboveRevealBackdrop ? 'z-[45] shadow-[-8px_0_24px_rgba(0,0,0,0.5)]' : 'z-20'
      }`}
    >
      {/* 顶部标题徽标 */}
      <div className="w-full flex flex-col items-center gap-1">
        <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-[0.18em] text-amber-200/85">
          <Layers className="w-3 h-3 text-amber-300" />
          <span>奥术卡兜</span>
        </div>
        <div className="h-px w-16 bg-gradient-to-r from-transparent via-amber-400/40 to-transparent" />
      </div>

      {/* ==================== 主竖装卡兜 ==================== */}
      <div className="flex flex-col items-center gap-2.5 w-full my-auto">
        <button
          type="button"
          onClick={handlePouchClick}
          title={
            canDieDraw
              ? '点击直接从卡兜抽取 1 张力量卡牌（骰面抽牌）'
              : `力量牌库剩余 ${drawPileCount} 张（选择带 🃏 图标的季节骰后可抽牌）`
          }
          className={`group relative w-[112px] h-[206px] flex flex-col items-center justify-end focus:outline-none ${
            canDieDraw ? 'cursor-pointer' : 'cursor-default'
          } ${isExtracting ? 'pouch-extract-recoil' : ''}`}
        >
          {/* 抽出或可抽时的袋口奥术光晕 */}
          {(canDieDraw || isExtracting) && (
            <div
              className={`pointer-events-none absolute inset-x-1 top-3 h-28 rounded-full blur-xl transition-opacity duration-300 ${
                isExtracting ? 'opacity-100 scale-110' : 'opacity-70 group-hover:opacity-100'
              }`}
              style={{
                background: `radial-gradient(circle, ${theme.rimGlow} 0%, rgba(251,191,36,0.22) 55%, transparent 78%)`,
              }}
            />
          )}

          {/* 1. 卡兜深色皮革背板 (z-0) */}
          <div
            className="absolute bottom-0 inset-x-1 h-[156px] rounded-t-2xl rounded-b-[26px] border border-amber-300/30 shadow-[inset_0_12px_20px_rgba(0,0,0,0.75),0_10px_24px_rgba(0,0,0,0.55)]"
            style={{
              background: `linear-gradient(180deg, #070b14 0%, ${theme.leatherBottom} 40%, #050811 100%)`,
            }}
          >
            {/* 背板内衬顶部暗金弧边 */}
            <div className="absolute inset-x-3 top-1.5 h-[2px] rounded-full bg-amber-300/20" />
          </div>

          {/* 2. 竖立插放在卡兜内部的牌堆 (z-10) */}
          <div
            key={wiggleKey}
            className={`relative z-10 mb-[22px] w-[84px] h-[126px] transition-transform duration-300 ${
              wiggleKey > 0 && !canDieDraw ? 'pouch-card-nudge' : ''
            }`}
          >
            {drawPileCount === 0 ? (
              <div className="w-full h-full rounded-lg border border-dashed border-slate-600/70 bg-slate-950/60 flex flex-col items-center justify-start pt-5 px-2 text-center">
                <span className="text-[10px] font-bold text-slate-400">牌库已空</span>
                <span className="text-[9px] text-slate-500 mt-0.5 leading-tight">
                  下次抽牌将自动洗回弃牌
                </span>
              </div>
            ) : (
              <>
                {/* 后方叠层卡缘：呈现厚实立体牌堆 */}
                {Array.from({ length: Math.max(0, stackLayers - 1) }, (_, idx) => {
                  const depth = stackLayers - 1 - idx;
                  return (
                    <div
                      key={depth}
                      className="pointer-events-none absolute inset-0 rounded-lg border border-amber-200/35 bg-gradient-to-b from-amber-100/20 via-indigo-950 to-slate-950 shadow-sm"
                      style={{
                        transform: `translateY(${-depth * 2.2}px) translateX(${depth * 0.7}px) scale(${
                          1 - depth * 0.012
                        })`,
                        opacity: Math.max(0.35, 0.9 - depth * 0.09),
                      }}
                    />
                  );
                })}

                {/* 顶张竖立牌：可抽时微微探出并随悬停上提 */}
                <div
                  ref={pouchCardAnchorRef}
                  className={`relative w-full h-full transition-all duration-300 ease-out ${
                    canDieDraw
                      ? '-translate-y-3.5 group-hover:-translate-y-6 group-hover:-rotate-2'
                      : 'translate-y-0 group-hover:-translate-y-1.5'
                  }`}
                >
                  <CardBackView
                    season={season}
                    variant="deck"
                    glowing={canDieDraw || isExtracting}
                    className={canDieDraw ? 'card-actionable-glow' : ''}
                  />

                  {/* 顶张牌上缘金色高光（增强立体卡片边缘质感） */}
                  <div className="pointer-events-none absolute inset-x-1 top-0 h-[2px] rounded-full bg-gradient-to-r from-amber-200/30 via-amber-100/90 to-amber-200/30" />

                  {/* 可抽时的微光上引箭头（入场轻跳 2 次后定格，避免整回合无限空转） */}
                  {canDieDraw && (
                    <div className="pointer-events-none absolute -top-5 left-1/2 -translate-x-1/2 flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-400/95 text-slate-950 text-[9px] font-black shadow-md whitespace-nowrap attention-bounce-once">
                      <Sparkles className="w-2.5 h-2.5" />
                      抽牌
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {/* 3. 卡兜前袋口护套 (z-20，遮挡卡牌下半部，带经典半月形拇指槽凹口！) */}
          <div
            ref={pouchLipAnchorRef}
            className="pointer-events-none absolute bottom-0 inset-x-0 h-[106px] z-20"
          >
            <svg
              viewBox="0 0 112 106"
              className="w-full h-full drop-shadow-[0_-4px_10px_rgba(0,0,0,0.65)]"
              fill="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={`pouch-front-${season}`} x1="56" y1="0" x2="56" y2="106" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor={theme.leatherTop} />
                  <stop offset="48%" stopColor={theme.leatherMid} />
                  <stop offset="100%" stopColor={theme.leatherBottom} />
                </linearGradient>
                <linearGradient id="pouch-gold-rim" x1="0" y1="0" x2="112" y2="0" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#d97706" stopOpacity="0.6" />
                  <stop offset="50%" stopColor="#fde68a" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#d97706" stopOpacity="0.6" />
                </linearGradient>
              </defs>

              {/* 皮质前兜主体（顶部中央 U 形拇指凹口） */}
              <path
                d="M 4 14 Q 4 6 12 6 L 30 6 Q 56 38 82 6 L 100 6 Q 108 6 108 14 L 108 82 Q 108 102 88 102 L 24 102 Q 4 102 4 82 Z"
                fill={`url(#pouch-front-${season})`}
                stroke="url(#pouch-gold-rim)"
                strokeWidth="1.6"
              />

              {/* 沿半月凹口与兜身的细密手工缝线 */}
              <path
                d="M 9 16 L 9 80 Q 9 96 25 96 L 87 96 Q 103 96 103 80 L 103 16 Q 103 11 98 11 L 84.5 11 Q 56 44 27.5 11 L 14 11 Q 9 11 9 16 Z"
                stroke={theme.stitchColor}
                strokeWidth="1"
                strokeDasharray="3.2 2.8"
                fill="none"
              />

              {/* 四角黄铜铆钉 */}
              <circle cx="15" cy="17" r="2.2" fill="#fbbf24" stroke="#78350f" strokeWidth="0.9" />
              <circle cx="97" cy="17" r="2.2" fill="#fbbf24" stroke="#78350f" strokeWidth="0.9" />
              <circle cx="17" cy="88" r="2" fill="#d97706" stroke="#78350f" strokeWidth="0.8" />
              <circle cx="95" cy="88" r="2" fill="#d97706" stroke="#78350f" strokeWidth="0.8" />
            </svg>

            {/* 嵌在皮兜正中的黄铜牌库计数铭牌 */}
            <div className="absolute inset-x-0 bottom-3.5 flex flex-col items-center justify-center">
              <div
                className={`px-3 py-1 rounded-xl bg-slate-950/85 border ${theme.badgeBorder} shadow-inner flex flex-col items-center leading-none`}
              >
                <span className="text-lg font-black tabular-nums text-amber-200 drop-shadow">
                  {drawPileCount}
                </span>
                <span className={`text-[9px] font-bold tracking-wider mt-0.5 ${theme.badgeText}`}>
                  牌库余量
                </span>
              </div>
            </div>

            {/* 抽卡瞬间袋口向上迸发的奥术微光（纯径向渐变，零实时 blur 模糊pass） */}
            {isExtracting && (
              <div
                className="pointer-events-none absolute -top-3 inset-x-1 h-6 rounded-full attention-pulse-once"
                style={{
                  background:
                    'radial-gradient(ellipse at 50% 50%, rgba(253, 224, 71, 0.72) 0%, rgba(251, 191, 36, 0.28) 48%, transparent 76%)',
                }}
              />
            )}
          </div>
        </button>

        {/* 卡兜下方快捷状态/操作按钮 */}
        <div className="w-full flex flex-col items-center gap-1.5 px-0.5">
          {canDieDraw ? (
            <>
              <button
                type="button"
                onClick={onDieDraw}
                className="w-full py-1.5 px-2 rounded-xl text-[11px] font-extrabold bg-gradient-to-r from-violet-500/35 via-amber-500/30 to-violet-500/35 border border-amber-300/75 text-amber-100 hover:brightness-115 shadow-md shadow-amber-500/15 cursor-pointer transition-all"
              >
                🃏 从卡兜抽 1 张
              </button>
              {canEnhancedDraw && (
                <button
                  type="button"
                  onClick={onEnhancedDraw}
                  title="消耗 1 次奖励行动：从卡兜连抽 2 张并选留 1 张"
                  className="w-full py-1 px-2 rounded-lg text-[10px] font-bold bg-slate-900/90 border border-violet-400/45 text-violet-200 hover:border-amber-300/70 hover:text-amber-100 cursor-pointer transition-colors"
                >
                  ✨ 强化抽牌 (2选1)
                </button>
              )}
            </>
          ) : (
            <div className="w-full text-center px-1.5 py-1 rounded-lg bg-slate-900/70 border border-slate-800 text-[10px] text-slate-400 leading-snug">
              {nudgeTip
                ? '需本轮骰面带 🃏 图标'
                : dieDrawUsed
                  ? '本回合骰面抽牌已用 ✓'
                  : '竖装待抽 · 牌面朝下'}
            </div>
          )}
        </div>
      </div>

      {/* ==================== 下方配套：暗置弃牌槽 ==================== */}
      <div className="w-full pt-2 border-t border-slate-800/80 flex flex-col items-center gap-1">
        <div
          ref={discardAnchorRef}
          title="官方规则：弃牌堆面朝下暗置，不可翻看内容"
          className={`relative w-[84px] h-[94px] flex flex-col items-center justify-end transition-transform duration-300 ${
            isReceivingDiscard ? 'scale-105' : ''
          }`}
        >
          {/* 弃牌槽背板 */}
          <div className="absolute bottom-0 inset-x-1 h-[74px] rounded-t-xl rounded-b-2xl border border-slate-700/70 bg-slate-950/90 shadow-inner" />

          {/* 槽内暗置竖卡 */}
          <div className="relative z-10 mb-3 w-[58px] h-[82px]">
            {discardPileCount === 0 ? (
              <div className="w-full h-full rounded-md border border-dashed border-slate-700/70 bg-slate-900/40 flex items-start justify-center pt-3">
                <span className="text-[9px] text-slate-600">空</span>
              </div>
            ) : (
              <>
                {Array.from({ length: Math.max(0, discardLayers - 1) }, (_, idx) => {
                  const depth = discardLayers - 1 - idx;
                  return (
                    <div
                      key={depth}
                      className="pointer-events-none absolute inset-0 rounded-md border border-slate-500/40 bg-slate-900"
                      style={{
                        transform: `translateY(${-depth * 1.8}px) translateX(${depth * 0.6}px)`,
                        opacity: 0.75 - depth * 0.14,
                      }}
                    />
                  );
                })}
                <div className="relative w-full h-full opacity-80 saturate-75">
                  <CardBackView season={season} variant="mini" />
                </div>
              </>
            )}
          </div>

          {/* 弃牌槽前唇 */}
          <div className="pointer-events-none absolute bottom-0 inset-x-0 h-[50px] z-20">
            <svg viewBox="0 0 84 50" className="w-full h-full" fill="none" aria-hidden="true">
              <path
                d="M 3 8 Q 3 4 8 4 L 24 4 Q 42 20 60 4 L 76 4 Q 81 4 81 8 L 81 36 Q 81 47 70 47 L 14 47 Q 3 47 3 36 Z"
                fill="#0f172a"
                stroke={isReceivingDiscard ? '#fbbf24' : 'rgba(148,163,184,0.45)'}
                strokeWidth="1.4"
              />
            </svg>
            <div className="absolute inset-x-0 bottom-1.5 text-center leading-none">
              <span className="text-xs font-extrabold tabular-nums text-slate-200">
                {discardPileCount}
              </span>
              <span className="block text-[8px] text-slate-400 mt-0.5">暗置弃牌</span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
});

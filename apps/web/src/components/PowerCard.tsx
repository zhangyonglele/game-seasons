import type { CardInstance } from '@seasons/engine';
import {
  ELEMENTS_ORDER,
  getBaseResourceCost,
  getCardDefinition,
  getEffectiveCardTimings,
  type ElementType,
  type PlayerCount,
} from '@seasons/game-data';
import { memo, useEffect, useRef } from 'react';
import { getCardText } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import { ArcaneCornerFiligree, ArcaneDivider } from './ArcaneTheme';
import { CrystalBadge, ElementIcon, TimingBadge } from './ElementIcon';

interface PowerCardProps {
  cardId: number;
  instance?: CardInstance;
  playerCount?: PlayerCount;
  useBgaBalanceErrata?: boolean;
  /** 减费数量（来自 #20 财富之手） */
  energyDiscount?: number;
  /** 对手前置召唤税（来自 #33 奥术水蛭） */
  summonTaxCrystals?: number;
  /** 可召唤或可激活高亮 */
  actionable?: boolean;
  /** 选中高亮（中断模态内） */
  selected?: boolean;
  /** 不可用原因提示 */
  disabledReason?: string;
  /** 是否被 #87 阿戈斯缠绕藤锁死（效果全部失效） */
  isSilenced?: boolean;
  /** 紧凑模式（对手缩略区/战场） */
  compact?: boolean;
  /** 展示形态：default 标准 / hand 手牌定高槽位 / floating 手牌悬停浮出完整态 */
  variant?: 'default' | 'hand' | 'floating';
  /** 由外层统一管理右上角悬停检视器，避免双定时器竞争 */
  disableHoverInspector?: boolean;
  onClick?: () => void;
}

export const PowerCard = memo(function PowerCard({
  cardId,
  instance,
  playerCount = 2,
  useBgaBalanceErrata = true,
  energyDiscount = 0,
  summonTaxCrystals = 0,
  actionable = false,
  selected = false,
  disabledReason,
  isSilenced = false,
  compact = false,
  variant = 'default',
  disableHoverInspector = false,
  onClick,
}: PowerCardProps) {
  const setHoveredCard = useGameStore((s) => s.setHoveredCard);
  const hoverTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
      }
      if (!disableHoverInspector) {
        setHoveredCard(null);
      }
    };
  }, [setHoveredCard, disableHoverInspector]);

  // 观战视角 / 战争迷雾暗置占位牌（cardId === 0）：渲染统一暗置卡背，绝不触发未知卡号报错
  if (cardId <= 0) {
    const hiddenSizeCls = compact
      ? 'w-[108px] h-[74px] p-1.5 rounded-lg'
      : variant === 'floating'
        ? 'w-[172px] min-h-[188px] p-2.5 rounded-xl'
        : variant === 'hand'
          ? 'w-[156px] h-[170px] p-2 rounded-xl'
          : 'w-[156px] min-h-[178px] p-2 rounded-xl';
    return (
      <div
        title="暗置手牌（观战隐私保护）"
        className={`relative flex flex-col items-center justify-center border-2 border-slate-700/80 bg-[radial-gradient(ellipse_at_center,rgba(99,102,241,0.16),rgba(15,23,42,0.96)_72%)] text-center select-none shrink-0 ${hiddenSizeCls}`}
      >
        <div className="w-8 h-8 rounded-full border border-indigo-400/35 bg-indigo-500/10 flex items-center justify-center text-xs font-black text-indigo-300/80">
          ✦
        </div>
        {!compact && (
          <div className="mt-2 text-[11px] font-bold tracking-wider text-slate-400">暗置卡牌</div>
        )}
      </div>
    );
  }

  const def = getCardDefinition(cardId);
  const text = getCardText(cardId);
  const mimickedCardId =
    typeof instance?.metadata?.mimickedCardId === 'number'
      ? instance.metadata.mimickedCardId
      : null;
  const mimickedDef = mimickedCardId !== null ? getCardDefinition(mimickedCardId) : null;
  const effectiveDef = mimickedDef ?? def;
  const baseCost = getBaseResourceCost(def, playerCount, useBgaBalanceErrata);
  const timings = getEffectiveCardTimings(effectiveDef, useBgaBalanceErrata);
  const isItem = def.category === 'ITEM';
  const isTapped = Boolean(instance?.isTapped);
  const isUrmianTrapActive =
    effectiveDef.id === 85 && instance?.metadata?.hasTrapToken === true;
  const isUrmianTrapSpent =
    effectiveDef.id === 85 && instance?.metadata?.hasTrapToken === false;
  const hasDeadboltBound =
    effectiveDef.id === 87 &&
    typeof instance?.metadata?.deadboltedTargetInstanceId === 'string';
  const isCrystalBlocker = effectiveDef.id === 88 && Boolean(instance) && !isSilenced;
  const isReplicaCard = Boolean(def.flags?.isReplicaTokenCard);

  const energyList: ElementType[] = [];
  if (baseCost.energies) {
    for (const el of ELEMENTS_ORDER) {
      const count = baseCost.energies[el] ?? 0;
      for (let i = 0; i < count; i++) energyList.push(el);
    }
  }
  const isDynamicCost = Boolean(def.cost.isDynamicElementChoice);
  const hasFreeCost = !isDynamicCost && energyList.length === 0 && (baseCost.crystals ?? 0) === 0;
  const effectiveDiscount =
    energyList.length > 1 ? Math.min(energyDiscount, energyList.length - 1) : 0;

  const prestigeCls =
    def.prestigePoints > 0
      ? 'bg-gradient-to-b from-amber-300/28 to-amber-700/35 text-amber-100 border-amber-300/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
      : def.prestigePoints < 0
        ? 'bg-gradient-to-b from-rose-500/30 to-rose-900/45 text-rose-100 border-rose-400/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]'
        : 'bg-gradient-to-b from-slate-600/35 to-slate-800/50 text-slate-200 border-slate-400/45';

  const handleMouseEnter = () => {
    if (disableHoverInspector) return;
    hoverTimerRef.current = window.setTimeout(() => {
      setHoveredCard({ cardId, instance });
    }, 220);
  };

  const handleMouseLeave = () => {
    if (disableHoverInspector) return;
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredCard(null);
  };

  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        title={disabledReason ?? `${def.nameZh}：${text.summary}`}
        className={`group relative overflow-hidden flex flex-col justify-between rounded-lg border text-left transition-all duration-200 p-1.5 w-[108px] h-[74px] shadow-[0_3px_10px_rgba(2,6,23,0.55),inset_0_1px_0_rgba(255,255,255,0.08)] ${
          isItem
            ? 'border-violet-400/65 bg-[linear-gradient(165deg,rgba(32,24,58,0.96)_0%,rgba(14,17,34,0.98)_100%)]'
            : 'border-orange-400/65 bg-[linear-gradient(165deg,rgba(48,26,18,0.96)_0%,rgba(18,14,24,0.98)_100%)]'
        } ${actionable ? 'card-actionable-glow cursor-pointer hover:-translate-y-0.5' : ''} ${
          selected ? 'ring-2 ring-amber-400 border-amber-300' : ''
        } ${isTapped ? 'opacity-65 saturate-50' : ''} ${isSilenced ? 'opacity-70 grayscale-[55%] border-rose-400/70' : ''}`}
      >
        <div
          className={`absolute inset-x-0 top-0 h-1 rounded-t-lg ${
            isItem
              ? 'bg-gradient-to-r from-violet-600 via-purple-300 to-violet-600'
              : 'bg-gradient-to-r from-orange-600 via-amber-300 to-orange-600'
          }`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-[2px] rounded-[6px] border ${
            isItem ? 'border-violet-300/12' : 'border-amber-300/14'
          }`}
        />
        <div className="flex items-start justify-between gap-1 pt-0.5">
          <span className="text-[11px] font-bold text-slate-100 leading-tight line-clamp-2">
            {def.nameZh}
          </span>
          <span className={`text-[10px] font-bold px-1 rounded border shrink-0 ${prestigeCls}`}>
            {def.prestigePoints}
          </span>
        </div>

        <div className="flex items-center justify-between gap-1">
          <span className="text-[9px] text-slate-400">
            #{String(def.id).padStart(2, '0')}
            {mimickedDef ? `→${mimickedDef.nameZh}` : ''}
          </span>
          {isSilenced && (
            <span className="text-[9px] px-1 rounded bg-rose-900/90 text-rose-200 border border-rose-400/50">
              🔒锁死
            </span>
          )}
          {!isSilenced && isUrmianTrapActive && (
            <span className="text-[9px] px-1 rounded bg-amber-500/25 text-amber-200 border border-amber-400/50">
              陷阱
            </span>
          )}
          {isTapped && (
            <span className="text-[9px] px-1 rounded bg-slate-700 text-slate-300">已横置</span>
          )}
          {instance && instance.storedEnergies.length > 0 && (
            <div className="flex items-center gap-0.5">
              {instance.storedEnergies.map((el, i) => (
                <ElementIcon key={i} element={el} size="xs" />
              ))}
            </div>
          )}
        </div>
      </button>
    );
  }

  const isHandRest = variant === 'hand';
  const isFloating = variant === 'floating';
  const hasIndependentContainer = Boolean(def.flags?.hasIndependentEnergyContainer && instance);

  const sizeAndOverflowCls = isFloating
    ? 'w-[172px] min-h-[188px] h-auto p-2.5'
    : isHandRest
      ? 'w-[156px] h-[170px] overflow-hidden p-2'
      : 'w-[156px] min-h-[178px] p-2';

  const interactionCls = isFloating
    ? actionable
      ? 'card-actionable-glow cursor-pointer ring-1 ring-amber-300/60'
      : onClick
        ? 'cursor-pointer ring-1 ring-white/25'
        : 'cursor-default ring-1 ring-white/20'
    : isHandRest
      ? actionable
        ? 'card-actionable-glow cursor-pointer'
        : onClick
          ? 'cursor-pointer'
          : 'cursor-default'
      : actionable
        ? 'card-actionable-glow cursor-pointer hover:-translate-y-2'
        : onClick
          ? 'cursor-pointer hover:border-slate-300/80'
          : 'cursor-default';

  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      title={isFloating ? undefined : disabledReason}
      className={`group relative flex flex-col justify-between rounded-xl border-2 text-left transition-all duration-200 select-none ${sizeAndOverflowCls} shrink-0 shadow-[0_8px_22px_rgba(2,6,23,0.62),inset_0_1px_0_rgba(255,255,255,0.1)] ${
        isItem
          ? 'border-violet-400/80 bg-[linear-gradient(170deg,rgba(33,24,62,0.97)_0%,rgba(17,21,40,0.98)_46%,rgba(9,11,23,0.99)_100%)]'
          : 'border-orange-400/80 bg-[linear-gradient(170deg,rgba(52,27,18,0.97)_0%,rgba(24,18,30,0.98)_46%,rgba(11,9,19,0.99)_100%)]'
      } ${interactionCls} ${selected ? 'ring-2 ring-amber-400 border-amber-300 -translate-y-1.5' : ''} ${
        isTapped ? 'rotate-6 hover:rotate-0 opacity-75 saturate-50' : ''
      } ${isSilenced ? 'grayscale-[55%] opacity-75 border-rose-400/80' : ''}`}
    >
      {/* 顶部魔器/神仆金属纹章色带 */}
      <div
        className={`absolute inset-x-0 top-0 h-1.5 rounded-t-[10px] ${
          isItem
            ? 'bg-gradient-to-r from-violet-700 via-purple-300 to-violet-700'
            : 'bg-gradient-to-r from-orange-700 via-amber-300 to-orange-700'
        }`}
      />
      {/* 卡面内嵌细金/紫银边线与微雕四角 */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-[3px] rounded-[9px] border ${
          isItem ? 'border-violet-300/18' : 'border-amber-300/20'
        }`}
      />
      <ArcaneCornerFiligree
        color={isItem ? 'rgba(196, 181, 253, 0.34)' : 'rgba(253, 224, 71, 0.34)'}
        size={11}
        inset={5}
      />

      {/* 费用与声望顶栏 */}
      <div className="flex items-start justify-between gap-1 pt-1 shrink-0">
        <div className="flex flex-wrap items-center gap-1 max-w-[116px]">
          {isDynamicCost && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-gradient-to-r from-sky-500/25 via-emerald-500/25 to-amber-500/25 border border-sky-400/50 text-sky-100 font-bold">
              自选 1-4 元素
            </span>
          )}
          {hasFreeCost && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 font-semibold">
              0 费
            </span>
          )}
          {energyList.map((el, i) => (
            <ElementIcon key={i} element={el} size="xs" />
          ))}
          {(baseCost.crystals ?? 0) > 0 && <CrystalBadge value={baseCost.crystals!} size="xs" />}
          {effectiveDiscount > 0 && (
            <span className="text-[9px] px-1 py-0.5 rounded bg-emerald-500/25 text-emerald-300 border border-emerald-400/40 font-bold">
              -{effectiveDiscount}能
            </span>
          )}
          {summonTaxCrystals > 0 && (
            <span
              className="text-[9px] px-1 py-0.5 rounded bg-rose-500/25 text-rose-200 border border-rose-400/50 font-bold"
              title="对手场上有《奥术水蛭》，从手牌召唤前需先支付税费"
            >
              +{summonTaxCrystals}税
            </span>
          )}
        </div>

        <span
          className={`text-xs font-extrabold px-1.5 py-0.5 rounded-md border shrink-0 ${prestigeCls}`}
          title="终局声望点"
        >
          {def.prestigePoints}
        </span>
      </div>

      {/* 卡名、编号与触发角标 */}
      <div className={`${isHandRest ? 'mt-1' : 'mt-1.5'} shrink-0`}>
        <div className="flex items-center justify-between gap-1">
          <span className="text-xs font-bold text-slate-50 leading-snug truncate">{def.nameZh}</span>
          <span className="text-[10px] font-mono text-slate-400 shrink-0">
            #{String(def.id).padStart(2, '0')}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1 mt-1">
          <span
            className={`text-[9px] px-1 py-0.2 rounded font-medium ${
              isItem ? 'bg-violet-500/25 text-violet-200' : 'bg-orange-500/25 text-orange-200'
            }`}
          >
            {isItem ? '魔器' : '神仆'}
          </span>
          {timings.map((t) => (
            <TimingBadge key={t} timing={t} />
          ))}
        </div>
        <ArcaneDivider tone={isItem ? 'violet' : 'orange'} className="mt-1.5 opacity-80" />
      </div>

      {/* 简明效果区 */}
      <p
        className={`${
          isFloating
            ? 'mt-1.5 text-[11px] leading-relaxed text-slate-100 flex-1'
            : isHandRest
              ? `mt-1 text-[11px] leading-snug text-slate-200/95 flex-1 ${
                  hasIndependentContainer ? 'line-clamp-3' : 'line-clamp-4'
                }`
              : 'mt-1.5 text-[11px] leading-snug text-slate-200/95 line-clamp-4 flex-1'
        }`}
      >
        {text.summary}
      </p>

      {/* 篡位者渡鸦拟态徽章 */}
      {mimickedDef && (
        <div className="mt-1 px-1.5 py-0.5 rounded bg-violet-500/20 border border-violet-400/50 text-[9px] font-bold text-violet-200 truncate shrink-0">
          拟态：{mimickedDef.nameZh} (#{mimickedDef.id})
        </div>
      )}

      {/* 扩展 2 专属状态徽章（锁死 / 陷阱 / 禁水晶 / 复制体） */}
      {isSilenced && (
        <div className="mt-1 px-1.5 py-0.5 rounded bg-rose-950/90 border border-rose-400/70 text-[9px] font-extrabold text-rose-200 text-center shrink-0">
          🔒 已锁死 · 效果失效
        </div>
      )}
      {!isSilenced && isUrmianTrapActive && (
        <div className="mt-1 px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/60 text-[9px] font-extrabold text-amber-200 text-center shrink-0">
          ⚠ 陷阱激活中
        </div>
      )}
      {!isSilenced && isUrmianTrapSpent && (
        <div className="mt-1 px-1.5 py-0.5 rounded bg-slate-800/80 border border-slate-600/60 text-[9px] font-semibold text-slate-400 text-center shrink-0">
          陷阱已耗尽
        </div>
      )}
      {!isSilenced && hasDeadboltBound && (
        <div className="mt-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/50 text-[9px] font-bold text-emerald-200 text-center shrink-0">
          🔒 锁死绑定生效中
        </div>
      )}
      {isCrystalBlocker && (
        <div className="mt-1 px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/60 text-[9px] font-bold text-rose-200 text-center shrink-0">
          ⛔ 禁止获得水晶
        </div>
      )}
      {isReplicaCard && (
        <div className="mt-1 px-1.5 py-0.5 rounded bg-cyan-500/20 border border-cyan-400/50 text-[9px] font-bold text-cyan-200 text-center shrink-0">
          ✦ 复制体指示物（离场移除）
        </div>
      )}

      {/* 独立能量容器挂载槽（#04 水之护符 / #35 贪婪坩埚 / #51 阿戈斯之心 / #53 仙灵巨石 / #62 远古宝石 / #77 永恒圣杯） */}
      {(hasIndependentContainer || effectiveDef.flags?.hasIndependentEnergyContainer) && instance && (
        isHandRest ? (
          <div className="mt-1 flex items-center justify-between text-[9px] text-sky-300 bg-sky-950/60 border border-sky-400/25 -mx-0.5 px-1.5 py-0.5 rounded shrink-0">
            <span>
              {effectiveDef.id === 35
                ? '坩埚容器'
                : effectiveDef.id === 51
                  ? '暂存土槽'
                  : effectiveDef.id === 53
                    ? '冻结巨石'
                    : effectiveDef.id === 62
                      ? '宝石锁存'
                      : effectiveDef.id === 77
                        ? '永恒圣杯'
                        : '独立容器'}
            </span>
            <span>
              {effectiveDef.id === 35
                ? `满7爆裂 (${instance.storedEnergies.length}/7)`
                : effectiveDef.id === 51
                  ? `轮末回储备 (${instance.storedEnergies.length}/1)`
                  : effectiveDef.id === 62
                    ? `${instance.storedEnergies.length}/3 (${instance.storedEnergies.length >= 3 ? '+35' : '-10'})`
                    : effectiveDef.id === 77
                      ? `满4免费召 (${instance.storedEnergies.length}/4)`
                      : `不计储备 (${instance.storedEnergies.length})`}
            </span>
          </div>
        ) : (
          <div className="mt-1.5 pt-1 border-t border-sky-400/30 bg-sky-950/50 -mx-1 px-1.5 py-1 rounded shrink-0">
            <div className="flex items-center justify-between text-[9px] text-sky-300 mb-0.5">
              <span>
                {effectiveDef.id === 35
                  ? '坩埚容器'
                  : effectiveDef.id === 51
                    ? '暂存土槽'
                    : effectiveDef.id === 53
                      ? '冻结巨石'
                      : effectiveDef.id === 62
                        ? '宝石锁存'
                        : effectiveDef.id === 77
                          ? '永恒圣杯'
                          : '独立容器'}
              </span>
              <span>
                {effectiveDef.id === 35
                  ? `满7爆裂 (${instance.storedEnergies.length}/7)`
                  : effectiveDef.id === 51
                    ? `轮末回储备 (${instance.storedEnergies.length}/1)`
                    : effectiveDef.id === 62
                      ? `${instance.storedEnergies.length}/3 (${instance.storedEnergies.length >= 3 ? '+35' : '-10'})`
                      : effectiveDef.id === 77
                        ? `满4免费召 (${instance.storedEnergies.length}/4)`
                        : `不计储备 (${instance.storedEnergies.length})`}
              </span>
            </div>
            <div className="flex flex-wrap gap-0.5 min-h-[16px]">
              {instance.storedEnergies.length === 0 ? (
                <span className="text-[9px] text-slate-500">空</span>
              ) : (
                instance.storedEnergies.map((el, idx) => <ElementIcon key={idx} element={el} size="xs" />)
              )}
            </div>
          </div>
        )
      )}

      {/* 浮出态操作提示条 */}
      {isFloating && (actionable || disabledReason) && (
        <div
          className={`mt-2 pt-1.5 border-t text-[10px] leading-tight shrink-0 ${
            actionable
              ? 'border-amber-400/35 text-center font-bold text-amber-300'
              : 'border-slate-700/80 text-slate-400'
          }`}
        >
          {actionable ? '点击立即召唤' : disabledReason}
        </div>
      )}

      {/* 横置状态标签 */}
      {isTapped && (
        <div className="mt-1 text-center text-[10px] font-semibold text-slate-300 bg-slate-800/90 border border-slate-600/60 rounded py-0.5 shrink-0">
          已横置激活（本轮已用）
        </div>
      )}
    </button>
  );
});

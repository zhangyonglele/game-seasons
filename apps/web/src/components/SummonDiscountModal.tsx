import {
  computeSummonCost,
  createRuleContext,
  type CardInstance,
  type GameState,
  type PlayerState,
} from '@seasons/engine';
import { getCardDefinition } from '@seasons/game-data';
import type { EnergySourceSlot, SummonPaymentPlan } from '@seasons/protocol';
import { Sparkles } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ELEMENT_LABELS } from '../data/cardTexts';
import {
  buildSummonPaymentFromDiscountOption,
  enumerateAffordableDiscountPlans,
  expandElementCounts,
  getRemainingSpendableSlotsForAny,
} from '../utils/summonDiscount';
import { CrystalBadge, ElementIcon } from './ElementIcon';
import { PeekableModal } from './PeekableModal';

interface Props {
  state: GameState;
  player: PlayerState;
  card: CardInstance;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  enableShortcut?: boolean;
  onClose: () => void;
  onConfirm: (payment?: SummonPaymentPlan) => void;
}

export function SummonDiscountModal({
  state,
  player,
  card,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
  onClose,
  onConfirm,
}: Props) {
  const def = getCardDefinition(card.cardId);

  const computed = useMemo(
    () => computeSummonCost(createRuleContext(state), player, card, 'HAND'),
    [state, player, card],
  );

  const options = useMemo(
    () => enumerateAffordableDiscountPlans(player, computed),
    [player, computed],
  );

  const [selectedKey, setSelectedKey] = useState<string>(() => options[0]?.key ?? '');

  // 若状态变化导致当前选中方案失效，自动回落到首个合法方案
  const activeOption = useMemo(
    () => options.find((o) => o.key === selectedKey) ?? options[0] ?? null,
    [options, selectedKey],
  );

  useEffect(() => {
    if (activeOption && activeOption.key !== selectedKey) {
      setSelectedKey(activeOption.key);
    }
  }, [activeOption, selectedKey]);

  // 若选定方案后仍包含 EK_05 自然之灵的 1 枚任意能量费，允许玩家顺手选定用哪枚余下能量支付
  const anySlotCandidates = useMemo(
    () =>
      activeOption && activeOption.remainingAnyCount > 0
        ? getRemainingSpendableSlotsForAny(player, activeOption.remainingFixed)
        : [],
    [player, activeOption],
  );

  // 去重展示（按来源 + 元素归类，避免同元素多枚重复按钮）
  const distinctAnySlots = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ key: string; slot: EnergySourceSlot }> = [];
    for (const slot of anySlotCandidates) {
      const k =
        slot.source === 'RESERVE'
          ? `RESERVE:${slot.element}`
          : `CARD:${slot.cardInstanceId}:${slot.element}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ key: k, slot });
    }
    return out;
  }, [anySlotCandidates]);

  const [selectedAnySlotKey, setSelectedAnySlotKey] = useState<string>('');

  const activeAnySlot = useMemo(() => {
    if (!activeOption || activeOption.remainingAnyCount <= 0) return null;
    const found = distinctAnySlots.find((s) => s.key === selectedAnySlotKey);
    return found ?? distinctAnySlots[0] ?? null;
  }, [activeOption, distinctAnySlots, selectedAnySlotKey]);

  const totalTax = computed.opponentTaxes.reduce((sum, t) => sum + t.crystals, 0);
  const originalFixedList = expandElementCounts({
    water: computed.energies.water ?? 0,
    earth: computed.energies.earth ?? 0,
    fire: computed.energies.fire ?? 0,
    air: computed.energies.air ?? 0,
  });

  const handleConfirm = () => {
    if (!activeOption) return;
    const payment = buildSummonPaymentFromDiscountOption(activeOption, {
      anyEnergySlots:
        activeOption.remainingAnyCount > 0 && activeAnySlot
          ? [activeAnySlot.slot]
          : undefined,
    });
    onConfirm(payment);
  };

  return (
    <PeekableModal
      minimized={minimized}
      onMinimizedChange={onMinimizedChange}
      dockTitle={`财富之手减费 · ${def.nameZh}`}
      dockBadge="观察战局中"
      dockSubtitle="点击展开选择减免哪种能量"
      accent="emerald"
      onClose={onClose}
      enableShortcut={enableShortcut}
      backdropClassName="z-40 bg-slate-950/75"
      panelClassName="w-full max-w-lg rounded-2xl border border-emerald-400/50 bg-slate-900 shadow-2xl p-5 sm:p-6 text-slate-100 space-y-4"
    >
      {({ peekButton, dragHeaderProps }) => (
        <>
          <div
            onPointerDown={dragHeaderProps.onPointerDown}
            title={dragHeaderProps.title}
            className={`flex items-center justify-between gap-2 border-b border-slate-700 pb-3 ${dragHeaderProps.className}`}
          >
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>#20 财富之手 · 自选减费方案</span>
              </div>
              <h3 className="text-base sm:text-lg font-extrabold text-white truncate">
                召唤《{def.nameZh}》：选择要减免的能量
              </h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {peekButton}
              <button
                type="button"
                onClick={onClose}
                className="text-slate-400 hover:text-white px-2 py-1 cursor-pointer"
                aria-label="取消召唤"
              >
                ✕
              </button>
            </div>
          </div>

          {/* 原价概览 */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-slate-400">原始费用：</span>
              {originalFixedList.map((el, idx) => (
                <ElementIcon key={`${el}-${idx}`} element={el} size="xs" />
              ))}
              {computed.anyEnergyCost > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-bold">
                  +{computed.anyEnergyCost} 任意能量（自然之灵）
                </span>
              )}
              {computed.crystals > 0 && <CrystalBadge value={computed.crystals} size="xs" />}
              {totalTax > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/45 text-rose-200 text-[10px] font-bold">
                  +{totalTax} 水蛭税
                </span>
              )}
            </div>
            <span className="text-emerald-300 font-bold">
              可减免 {computed.energyReductionCount} 枚能量
            </span>
          </div>

          {/* 合法减费方案列表 */}
          <div className="space-y-2 max-h-[44vh] overflow-y-auto pr-0.5">
            {options.map((opt) => {
              const selected = activeOption?.key === opt.key;
              const remainingList = expandElementCounts(opt.remainingFixed);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSelectedKey(opt.key)}
                  className={`w-full text-left rounded-xl border px-3.5 py-3 transition-colors cursor-pointer flex items-center justify-between gap-3 ${
                    selected
                      ? 'bg-emerald-500/18 border-emerald-400 ring-1 ring-emerald-400/60'
                      : 'bg-slate-800/75 border-slate-700 hover:border-slate-500 hover:bg-slate-800'
                  }`}
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-bold text-emerald-300">减免：</span>
                      {opt.reducedElements.map((el, idx) => (
                        <span
                          key={`${el}-${idx}`}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-emerald-100 text-[11px] font-bold"
                        >
                          <ElementIcon element={el} size="xs" />
                          <span>{ELEMENT_LABELS[el].zh}</span>
                        </span>
                      ))}
                      {opt.reducedAnyCount > 0 && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/45 text-emerald-100 text-[11px] font-bold">
                          任意能量 ×{opt.reducedAnyCount}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-300">
                      <span className="text-[11px] text-slate-400">实付：</span>
                      {remainingList.map((el, idx) => (
                        <ElementIcon key={`${el}-${idx}`} element={el} size="xs" showLabel />
                      ))}
                      {opt.remainingAnyCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold">
                          任意 ×{opt.remainingAnyCount}
                        </span>
                      )}
                      {opt.totalCrystalsRequired > 0 && (
                        <CrystalBadge value={opt.totalCrystalsRequired} size="xs" />
                      )}
                    </div>
                  </div>
                  <div
                    className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center ${
                      selected
                        ? 'border-emerald-300 bg-emerald-400'
                        : 'border-slate-500 bg-transparent'
                    }`}
                  >
                    {selected && <span className="w-1.5 h-1.5 rounded-full bg-slate-950" />}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 若存在 EK_05 自然之灵附加任意能量且未将其减免，允许指定用哪枚能量支付 */}
          {activeOption && activeOption.remainingAnyCount > 0 && distinctAnySlots.length > 1 && (
            <div className="rounded-xl bg-amber-950/35 border border-amber-400/35 px-3.5 py-2.5 space-y-2">
              <div className="text-[11px] font-bold text-amber-200">
                选择用于支付【自然之灵】附加任意费用的 1 枚能量：
              </div>
              <div className="flex flex-wrap gap-1.5">
                {distinctAnySlots.map(({ key, slot }) => {
                  const chosen = activeAnySlot?.key === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedAnySlotKey(key)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                        chosen
                          ? 'bg-amber-500/25 border-amber-300 text-amber-100'
                          : 'bg-slate-900/75 border-slate-700 text-slate-300 hover:border-slate-500'
                      }`}
                    >
                      <ElementIcon element={slot.element} size="xs" />
                      <span>
                        {ELEMENT_LABELS[slot.element].zh}
                        {slot.source === 'CARD' ? '（水护符）' : ''}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-700 hover:bg-slate-600 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={!activeOption}
              onClick={handleConfirm}
              className="px-5 py-2 rounded-xl text-xs font-extrabold bg-emerald-400 text-slate-950 hover:bg-emerald-300 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              确认减费并召唤
            </button>
          </div>
        </>
      )}
    </PeekableModal>
  );
}

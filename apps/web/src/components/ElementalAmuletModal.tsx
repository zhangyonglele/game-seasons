import {
  computeSummonCost,
  createRuleContext,
  isSpendableEnergyContainerCard,
  resolveSummonPayment,
  type CardInstance,
  type GameState,
  type PlayerState,
} from '@seasons/engine';
import { ELEMENTS_ORDER, type ElementType } from '@seasons/game-data';
import { useState } from 'react';
import { ELEMENT_LABELS } from '../data/cardTexts';
import { ElementIcon } from './ElementIcon';
import { PeekableModal } from './PeekableModal';

interface Props {
  state: GameState;
  player: PlayerState;
  card: CardInstance;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  enableShortcut?: boolean;
  onClose: () => void;
  onConfirm: (chosenElements: ElementType[]) => void;
}

export function ElementalAmuletModal({
  state,
  player,
  card,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
  onClose,
  onConfirm,
}: Props) {
  const [selected, setSelected] = useState<ElementType[]>([]);

  const effectLabel: Record<ElementType, string> = {
    water: '获得 2 枚任意能量放入储备区',
    earth: '立即获得 5 水晶',
    fire: '从牌库顶抽 1 张牌（必留）',
    air: state.config.useBgaBalanceErrata
      ? '召唤等级 +1（BGA 修订版）'
      : '弃置手牌 1 张牌（2012 初印版）',
  };

  const toggleEl = (el: ElementType) => {
    setSelected((prev) => (prev.includes(el) ? prev.filter((x) => x !== el) : [...prev, el]));
  };

  const ctx = createRuleContext(state);
  const computed = computeSummonCost(ctx, player, card, 'HAND', selected);
  const paymentCheck =
    selected.length >= 1
      ? resolveSummonPayment(player, computed)
      : { ok: false as const, message: '请至少选择 1 种元素' };

  const totalTax = computed.opponentTaxes.reduce((s, t) => s + t.crystals, 0);

  return (
    <PeekableModal
      minimized={minimized}
      onMinimizedChange={onMinimizedChange}
      dockTitle="元素护符 · 自选费用"
      dockBadge="观察战局中"
      dockSubtitle={
        selected.length > 0 ? `已选 ${selected.length} 种元素 · 点击展开` : '点击展开选择支付元素'
      }
      accent="sky"
      onClose={onClose}
      enableShortcut={enableShortcut}
      backdropClassName="z-40 bg-slate-950/75 backdrop-blur-sm"
      panelClassName="w-full max-w-xl rounded-2xl border border-sky-400/50 bg-slate-900 shadow-2xl p-6 text-slate-100 space-y-4"
    >
      {({ peekButton, dragHeaderProps }) => (
        <>
          <div
            onPointerDown={dragHeaderProps.onPointerDown}
            title={dragHeaderProps.title}
            className={`flex items-center justify-between gap-2 border-b border-slate-700 pb-3 ${dragHeaderProps.className}`}
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-sky-300">#31 元素护符 · 动态自选费用</div>
              <h3 className="text-lg font-extrabold text-white">选择本次要支付的 1–4 种不同元素</h3>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {peekButton}
              <button
                type="button"
                onClick={onClose}
                className="text-slate-400 hover:text-white px-2 py-1 cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          须先一次性扣清全部选定费用再触发效果（不可用水效果刚得的 2 能量反付本次费用）。
          {computed.energyReductionCount > 0 && (
            <span className="text-emerald-300 font-semibold ml-1">
              当前《财富之手》可减免 {computed.energyReductionCount} 枚能量（最低实付 1 枚）。
            </span>
          )}
          {totalTax > 0 && (
            <span className="text-rose-300 font-semibold ml-1">
              对手《奥术水蛭》前置税费：{totalTax} 水晶。
            </span>
          )}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {ELEMENTS_ORDER.map((el) => {
            const active = selected.includes(el);
            const inReserve = player.reserve.filter((e) => e === el).length;
            const inAmulet = player.inPlay
              .filter((c) => isSpendableEnergyContainerCard(c))
              .reduce((s, c) => s + c.storedEnergies.filter((e) => e === el).length, 0);
            const totalOwned = inReserve + inAmulet;

            return (
              <button
                key={el}
                type="button"
                onClick={() => toggleEl(el)}
                className={`text-left p-3 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                  active
                    ? 'bg-sky-500/20 border-sky-400 ring-2 ring-sky-400/50'
                    : 'bg-slate-800/80 border-slate-700 hover:border-slate-500'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ElementIcon element={el} size="md" />
                    <span className="font-bold text-sm text-white">{ELEMENT_LABELS[el].zh}元素</span>
                  </div>
                  <span className="text-[11px] text-slate-400">可用：{totalOwned}</span>
                </div>
                <div className="text-xs text-slate-300">{effectLabel[el]}</div>
              </button>
            );
          })}
        </div>

        <div className="rounded-xl bg-slate-950/70 border border-slate-800 px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
          <span>
            已选 <strong>{selected.length}</strong> 种元素
            {selected.length > 0 &&
              `（${selected.map((e) => ELEMENT_LABELS[e].zh).join(' + ')}）`}
          </span>
          {!paymentCheck.ok ? (
            <span className="text-rose-300 font-semibold">{paymentCheck.message}</span>
          ) : (
            <span className="text-emerald-300 font-semibold">
              实付 {paymentCheck.energySlots.length} 能量
              {paymentCheck.totalCrystalsRequired > 0
                ? ` + ${paymentCheck.totalCrystalsRequired} 水晶`
                : ''}
            </span>
          )}
        </div>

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
            disabled={!paymentCheck.ok}
            onClick={() => onConfirm(selected)}
            className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            确认召唤《元素护符》
          </button>
        </div>
        </>
      )}
    </PeekableModal>
  );
}

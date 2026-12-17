import {
  createRuleContext,
  getCardTransmuteYieldBonus,
  getEffectiveBaseTransmutationRate,
  hasActiveStaffOfWinterInWinter,
  isSpendableEnergyContainerCard,
  type GameState,
  type PlayerState,
} from '@seasons/engine';
import type { EnergySourceSlot } from '@seasons/protocol';
import { useState } from 'react';
import { SEASON_LABELS } from '../data/cardTexts';
import { CrystalBadge, ElementIcon } from './ElementIcon';
import { PeekableModal } from './PeekableModal';

interface Props {
  state: GameState;
  player: PlayerState;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  enableShortcut?: boolean;
  onClose: () => void;
  onConfirm: (items: EnergySourceSlot[]) => void;
}

interface IndexedSlot {
  key: string;
  slot: EnergySourceSlot;
  label: string;
}

export function TransmuteModal({
  state,
  player,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
  onClose,
  onConfirm,
}: Props) {
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());

  const allSlots: IndexedSlot[] = [
    ...player.reserve.map((element, idx) => ({
      key: `res_${idx}`,
      slot: { source: 'RESERVE' as const, element },
      label: '储备区',
    })),
    ...player.inPlay
      .filter((c) => isSpendableEnergyContainerCard(c, state))
      .flatMap((card) =>
        card.storedEnergies.map((element, idx) => ({
          key: `card_${card.instanceId}_${idx}`,
          slot: { source: 'CARD' as const, cardInstanceId: card.instanceId, element },
          label: card.cardId === 68 ? '渡鸦(水护符)' : '水之护符',
        })),
      ),
  ];

  const cardBonus = getCardTransmuteYieldBonus(createRuleContext(state), player, 'REGULAR');
  const actionBonus = player.turnFlags.transmuteBonusFromAction;
  const enchantmentBonus = state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0;
  const extraPerEnergy = cardBonus + actionBonus + enchantmentBonus;

  const toggle = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const selectedSlots = allSlots.filter((s) => selectedKeys.has(s.key));
  const staffWinterActive = hasActiveStaffOfWinterInWinter(state, player);
  const naturalBalanceActive = state.board.activeEnchantmentId === 'POD_09_NATURAL_BALANCE';
  const totalYield = selectedSlots.reduce(
    (sum, s) => sum + getEffectiveBaseTransmutationRate(state, player, s.slot) + extraPerEnergy,
    0,
  );
  const willTriggerIosMastery =
    state.board.activeEnchantmentId === 'POD_03_IOS_MASTERY' && totalYield >= 15;

  return (
    <PeekableModal
      minimized={minimized}
      onMinimizedChange={onMinimizedChange}
      dockTitle="能量晶化计算器"
      dockBadge="观察战局中"
      dockSubtitle={
        selectedSlots.length > 0
          ? `已选 ${selectedSlots.length} 枚 · 预计 +${totalYield} 水晶`
          : '点击展开继续晶化'
      }
      accent="amber"
      onClose={onClose}
      enableShortcut={enableShortcut}
      backdropClassName="z-30 bg-slate-950/75 backdrop-blur-sm"
      panelClassName="w-full max-w-xl rounded-2xl border border-amber-400/40 bg-slate-900 shadow-2xl p-6 space-y-4"
    >
      {({ peekButton, dragHeaderProps }) => (
        <>
          <div
            onPointerDown={dragHeaderProps.onPointerDown}
            title={dragHeaderProps.title}
            className={`flex items-center justify-between gap-2 border-b border-slate-700 pb-3 ${dragHeaderProps.className}`}
          >
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-white">能量晶化计算器</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                当前季节：{SEASON_LABELS[state.board.season].zh}
                {naturalBalanceActive && (
                  <span className="text-violet-300 ml-2">（自然平衡：基础固定 2 水晶/枚）</span>
                )}
                {staffWinterActive && !naturalBalanceActive && (
                  <span className="text-cyan-300 ml-2">（凛冬法杖：储备区全部视作土元素 3/枚）</span>
                )}
                {state.board.activeEnchantmentId === 'POD_03_IOS_MASTERY' && (
                  <span
                    className={
                      willTriggerIosMastery
                        ? 'text-emerald-300 font-bold ml-2'
                        : 'text-amber-300 ml-2'
                    }
                  >
                    （伊奥精通：单次净得 ≥15 水晶可看顶牌选留/弃置
                    {willTriggerIosMastery ? ' ✓ 已触发' : ''}）
                  </span>
                )}
                {extraPerEnergy > 0 && (
                  <span className="text-emerald-300 ml-2">
                    （额外加成：每枚 +{extraPerEnergy} 水晶
                    {actionBonus > 0 ? `，强化晶化 +${actionBonus}` : ''}
                    {cardBonus > 0 ? `，伊奥钱袋 +${cardBonus}` : ''}）
                  </span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {peekButton}
              <button
                type="button"
                onClick={onClose}
                className="text-slate-400 hover:text-white text-sm px-2 py-1 cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

        {allSlots.length === 0 ? (
          <p className="text-sm text-slate-400 py-6 text-center">当前没有可晶化的能量。</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {allSlots.map((item) => {
              const rate =
                getEffectiveBaseTransmutationRate(state, player, item.slot) + extraPerEnergy;
              const active = selectedKeys.has(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggle(item.key)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'bg-amber-500/25 border-amber-400 ring-2 ring-amber-400/70'
                      : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <ElementIcon element={item.slot.element} size="sm" showLabel />
                  <span className="text-[11px] text-slate-400">{item.label}</span>
                  <CrystalBadge value={rate} size="xs" />
                </button>
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-slate-700">
          <div className="flex items-center gap-2 text-sm">
            <span className="text-slate-300">已选 {selectedSlots.length} 枚，预计获得：</span>
            <CrystalBadge value={totalYield} size="md" />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm bg-slate-700 hover:bg-slate-600 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              disabled={selectedSlots.length === 0}
              onClick={() => onConfirm(selectedSlots.map((s) => s.slot))}
              className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
            >
              确认晶化
            </button>
          </div>
        </div>
        </>
      )}
    </PeekableModal>
  );
}

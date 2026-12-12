import {
  getAvailableEnergyInPool,
  isSpendableEnergyContainerCard,
  type GameState,
  type PlayerState,
} from '@seasons/engine';
import { ELEMENTS_ORDER, MAX_BONUSES_PER_GAME, type ElementType } from '@seasons/game-data';
import type { EnergySourceSlot } from '@seasons/protocol';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { ELEMENT_LABELS } from '../data/cardTexts';
import { getBonusActionPenaltyPreview } from '../utils/bonusActions';
import { ElementIcon } from './ElementIcon';
import { PeekableModal } from './PeekableModal';

interface Props {
  state: GameState;
  player: PlayerState;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  enableShortcut?: boolean;
  onClose: () => void;
  onConfirm: (
    outSlots: [EnergySourceSlot, EnergySourceSlot],
    inElements: [ElementType, ElementType],
  ) => void;
}

export function ExchangeEnergyModal({
  state,
  player,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
  onClose,
  onConfirm,
}: Props) {
  const [outKeys, setOutKeys] = useState<string[]>([]);
  const [inElements, setInElements] = useState<ElementType[]>([]);

  const spendable = [
    ...player.reserve.map((element, idx) => ({
      key: `res_${idx}`,
      slot: { source: 'RESERVE' as const, element },
      label: '储备区',
    })),
    ...player.inPlay
      .filter((c) => isSpendableEnergyContainerCard(c))
      .flatMap((card) =>
        card.storedEnergies.map((element, idx) => ({
          key: `card_${card.instanceId}_${idx}`,
          slot: { source: 'CARD' as const, cardInstanceId: card.instanceId, element },
          label: card.cardId === 68 ? '掠夺乌鸦(水之护符)' : '水之护符',
        })),
      ),
  ];

  const toggleOut = (key: string) => {
    setOutKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : prev.length < 2 ? [...prev, key] : prev,
    );
  };

  const addIn = (el: ElementType) => {
    if (inElements.length >= 2) return;
    setInElements((prev) => [...prev, el]);
  };

  const selectedOutSlots = outKeys
    .map((k) => spendable.find((s) => s.key === k)?.slot)
    .filter((s): s is EnergySourceSlot => Boolean(s));

  const ready = selectedOutSlots.length === 2 && inElements.length === 2;
  const penalty = getBonusActionPenaltyPreview(player.bonusesUsed);

  return (
    <PeekableModal
      minimized={minimized}
      onMinimizedChange={onMinimizedChange}
      dockTitle="元素转换 (2换2)"
      dockBadge="观察战局中"
      dockSubtitle={
        outKeys.length > 0 || inElements.length > 0
          ? `弃 ${outKeys.length}/2 · 换入 ${inElements.length}/2`
          : '点击展开继续转换'
      }
      accent="amber"
      onClose={onClose}
      enableShortcut={enableShortcut}
      backdropClassName="z-30 bg-slate-950/75 backdrop-blur-sm"
      panelClassName="w-full max-w-xl rounded-2xl border border-amber-400/40 bg-slate-900 shadow-2xl p-6 space-y-5"
    >
      {({ peekButton, dragHeaderProps }) => (
        <>
          <div
            onPointerDown={dragHeaderProps.onPointerDown}
            title={dragHeaderProps.title}
            className={`flex items-center justify-between gap-2 border-b border-slate-700 pb-3 ${dragHeaderProps.className}`}
          >
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-white">奖励行动：元素转换（2 换 2）</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                弃置任意 2 枚能量（储备区/水之护符），换取 2 枚任意能量进入<strong>个人储备区</strong>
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

          {/* 奖励槽位与终局罚分提示 */}
          <div className="rounded-xl border border-rose-400/35 bg-rose-950/30 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-rose-200">
                第 {penalty.nextUsed}/{MAX_BONUSES_PER_GAME} 次奖励行动
              </span>
              <span className="text-slate-300">
                终局扣分 -{penalty.currentPenalty}
                <ArrowRight className="inline w-3 h-3 mx-1 text-slate-400" />
                <strong className="text-rose-300">-{penalty.nextPenalty} 分</strong>
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/45 text-rose-200 font-bold text-[11px]">
              本次净扣 -{penalty.deltaPenalty} 分
            </span>
          </div>

        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">
            步骤 1：选择要弃置的 2 枚能量 ({outKeys.length}/2)
          </div>
          <div className="flex flex-wrap gap-2">
            {spendable.map((item) => {
              const active = outKeys.includes(item.key);
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => toggleOut(item.key)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border cursor-pointer ${
                    active
                      ? 'bg-rose-500/25 border-rose-400 ring-2 ring-rose-400/70'
                      : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <ElementIcon element={item.slot.element} size="sm" showLabel />
                  <span className="text-[10px] text-slate-400">{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">
            步骤 2：选择要换入个人储备区的 2 枚能量 ({inElements.length}/2)
          </div>
          <div className="grid grid-cols-4 gap-2 mb-2">
            {ELEMENTS_ORDER.map((el) => {
              const pool = getAvailableEnergyInPool(state, el);
              return (
                <button
                  key={el}
                  type="button"
                  disabled={inElements.length >= 2}
                  onClick={() => addIn(el)}
                  className="flex flex-col items-center gap-1 p-2 rounded-xl border border-slate-700 bg-slate-800 hover:border-amber-400 disabled:opacity-40 cursor-pointer"
                >
                  <ElementIcon element={el} size="md" />
                  <span className="text-xs font-semibold">{ELEMENT_LABELS[el].zh}</span>
                  <span className="text-[10px] text-slate-400">
                    池:{Number.isFinite(pool) ? pool : '∞'}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-800/70 border border-slate-700">
            <span className="text-xs text-slate-400">已选换入：</span>
            {inElements.map((el, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setInElements((prev) => prev.filter((_, idx) => idx !== i))}
                className="cursor-pointer"
              >
                <ElementIcon element={el} size="sm" showLabel />
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-700">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl text-sm bg-slate-700 hover:bg-slate-600 cursor-pointer"
          >
            取消
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={() => {
              if (ready) {
                onConfirm(
                  [selectedOutSlots[0]!, selectedOutSlots[1]!],
                  [inElements[0]!, inElements[1]!],
                );
              }
            }}
            className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            确认转换（-{penalty.deltaPenalty} 分）
          </button>
        </div>
        </>
      )}
    </PeekableModal>
  );
}

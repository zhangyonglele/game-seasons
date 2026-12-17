import {
  computeSummonCost,
  createRuleContext,
  getAvailableEnergyInPool,
  getReserveCapacity,
  getTotalAvailableEnergiesInPool,
  isSpendableEnergyContainerCard,
  resolveSummonPayment,
  type CardInstance,
  type GameState,
  type InterruptTask,
} from '@seasons/engine';
import {
  ELEMENTS_ORDER,
  MONTHS_PER_YEAR,
  getCardDefinition,
  getSeasonFromMonth,
  type ElementType,
} from '@seasons/game-data';
import type { EnergySourceSlot } from '@seasons/protocol';
import { useEffect, useState } from 'react';
import { ELEMENT_LABELS, SEASON_LABELS } from '../data/cardTexts';
import { useGameStore } from '../store/gameStore';
import {
  buildSummonPaymentFromDiscountOption,
  enumerateAffordableDiscountPlans,
  expandElementCounts,
  needsManualDiscountChoice,
} from '../utils/summonDiscount';
import { ElementIcon } from './ElementIcon';
import { PeekableModal } from './PeekableModal';
import { PowerCard } from './PowerCard';
import { SeasonDieView } from './SeasonDieView';

interface Props {
  state: GameState;
  task: InterruptTask;
  /** 是否暂时收起至侧边以观察战局 */
  minimized: boolean;
  /** 切换侧边收起状态回调 */
  onMinimizedChange: (minimized: boolean) => void;
  /** 是否响应快捷键 V 切换收起 */
  enableShortcut?: boolean;
  /** 正在从侧边卡兜飞入亮牌展示区的卡牌 instanceId（暂隐占位避免重影） */
  hiddenRevealCardIds?: ReadonlySet<string>;
  /** 刚落入亮牌展示区、触发落地微光的卡牌 instanceId */
  arrivedRevealCardIds?: ReadonlySet<string>;
  /** 结算亮牌弹窗前同步捕获各卡牌屏幕坐标，用于飞入手牌/弃牌袋动画 */
  onBeforeResolveReveal?: () => void;
}

function getInitialSelectedRevealIds(task: InterruptTask): string[] {
  if (task.type !== 'CHOOSE_CARDS_FROM_REVEAL') return [];
  const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
  const maxSelect = Number(task.payload.maxSelect ?? 1);
  const actionOnSelect = (task.payload.actionOnSelect as string | undefined) ?? 'ADD_TO_HAND';
  if (revealed.length === 1 && maxSelect === 1 && revealed[0]) {
    if (
      actionOnSelect === 'FREE_SUMMON' &&
      getCardDefinition(revealed[0].cardId).flags?.cannotEnterPlayViaOtherCards
    ) {
      return [];
    }
    return [revealed[0].instanceId];
  }
  return [];
}

function getInitialReorderIds(task: InterruptTask): string[] {
  if (task.type !== 'REORDER_TOP_DECK_CARDS') return [];
  const rev = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
  return rev.map((c) => c.instanceId);
}

export function InterruptModalRouter({
  state,
  task,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
  hiddenRevealCardIds,
  arrivedRevealCardIds,
  onBeforeResolveReveal,
}: Props) {
  const sendCommand = useGameStore((s) => s.sendCommand);
  const targetPlayer = state.players.find((p) => p.id === task.targetPlayerId)!;

  // 当切换中断任务时重置全部局部选择状态
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [chosenElements, setChosenElements] = useState<ElementType[]>([]);
  const [selectedCardIds, setSelectedCardIds] = useState<string[]>(() =>
    getInitialSelectedRevealIds(task),
  );
  const [nariaMap, setNariaMap] = useState<Record<string, string>>({});
  const [mirrorFrom, setMirrorFrom] = useState<ElementType | null>(null);
  const [mirrorTo, setMirrorTo] = useState<ElementType | null>(null);
  const [mirrorCount, setMirrorCount] = useState<number>(1);
  const [orbSelectedSlots, setOrbSelectedSlots] = useState<number[]>([]);
  const [reorderIds, setReorderIds] = useState<string[]>(() => getInitialReorderIds(task));
  const [retryElement, setRetryElement] = useState<ElementType>(() => {
    if (task.type === 'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY') {
      return (task.payload.targetElement as ElementType | undefined) ?? 'water';
    }
    return 'water';
  });
  const [ravenChosenTargetId, setRavenChosenTargetId] = useState<string | null>(null);
  const [ravenDynamicEls, setRavenDynamicEls] = useState<ElementType[]>([]);
  const [ravenDiscountKey, setRavenDiscountKey] = useState<string>('');

  useEffect(() => {
    setSelectedIndices([]);
    setChosenElements([]);
    setSelectedCardIds(getInitialSelectedRevealIds(task));
    setNariaMap({});
    setMirrorFrom(null);
    setMirrorTo(null);
    setMirrorCount(1);
    setOrbSelectedSlots([]);
    setReorderIds(getInitialReorderIds(task));
    if (task.type === 'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY') {
      const te = task.payload.targetElement as ElementType | undefined;
      setRetryElement(te ?? 'water');
    }
    setRavenChosenTargetId(null);
    setRavenDynamicEls([]);
    setRavenDiscountKey('');
    // 仅在切换到新的中断任务 ID 时重置局部表单态，避免联机快照重连刷新时误清用户勾选
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task.id]);

  const isDeckRevealModal =
    task.type === 'CHOOSE_CARDS_FROM_REVEAL' ||
    task.type === 'DISTRIBUTE_CARDS' ||
    (task.type === 'CHOOSE_CARD_MODE_OR_OPTION' &&
      task.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_PEEK_DECISION');

  const submit = (choice: Record<string, unknown>) => {
    if (isDeckRevealModal) {
      onBeforeResolveReveal?.();
    }
    sendCommand({
      playerId: task.targetPlayerId,
      type: 'RESOLVE_INTERRUPT',
      interruptId: task.id,
      choice,
    });
  };

  const dockSubtitle = (() => {
    switch (task.type) {
      case 'DISCARD_EXCESS_ENERGY': {
        const cap = getReserveCapacity(createRuleContext(state), targetPlayer);
        const excess = Math.max(0, targetPlayer.reserve.length - cap);
        return `已选 ${selectedIndices.length}/${excess} 枚弃置 · 点击展开`;
      }
      case 'CHOOSE_GAIN_ENERGY': {
        const req = Math.min(Number(task.payload.count ?? 1), getTotalAvailableEnergiesInPool(state));
        return `已选 ${chosenElements.length}/${req} 枚能量 · 点击展开`;
      }
      case 'CHOOSE_CARDS_FROM_REVEAL': {
        const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
        const maxSelect = Math.min(Number(task.payload.maxSelect ?? 1), revealed.length);
        return `已选 ${selectedCardIds.length}/${maxSelect} 张牌 · 点击展开`;
      }
      case 'DISTRIBUTE_CARDS': {
        const recipients = (task.payload.recipientPlayerIds as string[] | undefined) ?? [];
        const assigned = Object.values(nariaMap).filter(Boolean).length;
        return `已指派 ${assigned}/${recipients.length} 位玩家 · 点击展开`;
      }
      case 'CHOOSE_SACRIFICE_CARDS':
        if (task.onResolveEffectId === 'CARD_37_DRAGON_SKULL') {
          return `已选 ${selectedCardIds.length}/3 张献祭 · 点击展开`;
        }
        return '点击展开继续决策';
      case 'CHOOSE_CARD_MODE_OR_OPTION':
        if (task.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_PEEK_DECISION') {
          return orbSelectedSlots.length > 0
            ? `已选 ${orbSelectedSlots.length}/4 枚能量 · 点击展开`
            : '点击展开决定放回或召唤';
        }
        return '点击展开继续选择';
      default:
        return '点击展开继续决策';
    }
  })();

  const dockBadge =
    state.interruptStack.length > 1
      ? `待响应中断 · 栈深 ${state.interruptStack.length}`
      : `待响应中断 · ${targetPlayer.name}`;

  return (
    <PeekableModal
      minimized={minimized}
      onMinimizedChange={onMinimizedChange}
      dockTitle={getInterruptTitle(task)}
      dockBadge={dockBadge}
      dockSubtitle={dockSubtitle}
      accent="amber"
      enableShortcut={enableShortcut}
      backdropClassName={`z-40 ${
        isDeckRevealModal
          ? 'bg-slate-950/55 backdrop-blur-[2px] pr-[156px]'
          : 'bg-slate-950/75 backdrop-blur-sm'
      }`}
      panelClassName="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl border border-amber-400/40 bg-slate-900 shadow-2xl p-6 text-slate-100"
    >
      {({ peekButton, dragHeaderProps }) => (
        <>
          <div
            onPointerDown={dragHeaderProps.onPointerDown}
            title={dragHeaderProps.title}
            className={`flex items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-700/80 ${dragHeaderProps.className}`}
          >
            <div className="min-w-0">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                待响应中断 · {targetPlayer.name}
              </span>
              <h3 className="text-lg font-bold text-white mt-0.5">{getInterruptTitle(task)}</h3>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs px-2.5 py-1 rounded-full bg-slate-800 border border-slate-600 text-slate-300">
                栈深度：{state.interruptStack.length}
              </span>
              {peekButton}
            </div>
          </div>

        {/* 1. 储备区能量溢出弃置 */}
        {task.type === 'DISCARD_EXCESS_ENERGY' && (() => {
          const cap = getReserveCapacity(createRuleContext(state), targetPlayer);
          const excess = Math.max(0, targetPlayer.reserve.length - cap);

          const toggleIdx = (idx: number) => {
            setSelectedIndices((prev) =>
              prev.includes(idx)
                ? prev.filter((i) => i !== idx)
                : prev.length < excess
                  ? [...prev, idx]
                  : prev,
            );
          };

          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                你的个人储备区当前有 <strong className="text-rose-300">{targetPlayer.reserve.length}</strong> 枚能量，超出上限{' '}
                <strong>{cap}</strong>。请点选 <strong className="text-amber-300">{excess}</strong> 枚能量弃置回公共池：
              </p>
              <div className="flex flex-wrap gap-2">
                {targetPlayer.reserve.map((el, idx) => {
                  const active = selectedIndices.includes(idx);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleIdx(idx)}
                      className={`p-2 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-rose-500/30 border-rose-400 ring-2 ring-rose-400 scale-105'
                          : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                      }`}
                    >
                      <ElementIcon element={el} size="md" showLabel />
                    </button>
                  );
                })}
              </div>
              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  disabled={selectedIndices.length !== excess}
                  onClick={() =>
                    submit({
                      elements: selectedIndices.map((idx) => targetPlayer.reserve[idx]!),
                    })
                  }
                  className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  确认弃置 ({selectedIndices.length}/{excess})
                </button>
              </div>
            </div>
          );
        })()}

        {/* 2. 自选获取 N 枚能量 */}
        {task.type === 'CHOOSE_GAIN_ENERGY' && (() => {
          const requestedCount = Number(task.payload.count ?? 1);
          const target = (task.payload.target as string | undefined) ?? 'RESERVE';
          const poolTotal = getTotalAvailableEnergiesInPool(state);
          const requiredCount = Math.min(requestedCount, poolTotal);

          const chosenByEl: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
          for (const el of chosenElements) chosenByEl[el] += 1;

          const addEl = (el: ElementType) => {
            if (chosenElements.length >= requiredCount) return;
            const avail = getAvailableEnergyInPool(state, el);
            if (chosenByEl[el] >= avail) return;
            setChosenElements((prev) => [...prev, el]);
          };

          const removeIdx = (idx: number) => {
            setChosenElements((prev) => prev.filter((_, i) => i !== idx));
          };

          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                请从公共能量池中选择 <strong className="text-amber-300">{requiredCount}</strong> 枚任意能量放入
                <strong className="text-sky-300">
                  {target === 'CARD_CONTAINER' ? '《水之护符》独立容器' : '个人储备区'}
                </strong>
                ：
              </p>

              <div className="grid grid-cols-4 gap-3">
                {ELEMENTS_ORDER.map((el) => {
                  const avail = getAvailableEnergyInPool(state, el);
                  const left = avail - chosenByEl[el];
                  const disabled = chosenElements.length >= requiredCount || left <= 0;
                  return (
                    <button
                      key={el}
                      type="button"
                      disabled={disabled}
                      onClick={() => addEl(el)}
                      className="flex flex-col items-center gap-1.5 p-3 rounded-xl border border-slate-700 bg-slate-800/80 hover:border-amber-400/70 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ElementIcon element={el} size="lg" />
                      <span className="text-sm font-bold">{ELEMENT_LABELS[el].zh}能量</span>
                      <span className="text-[11px] text-slate-400">
                        库存：{Number.isFinite(avail) ? left : '无限'}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl bg-slate-800/60 border border-slate-700 p-3 min-h-[58px]">
                <div className="text-xs text-slate-400 mb-1.5">
                  已选 ({chosenElements.length}/{requiredCount}) — 点击已选图标可取消：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {chosenElements.map((el, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => removeIdx(idx)}
                      className="cursor-pointer hover:scale-105"
                    >
                      <ElementIcon element={el} size="sm" showLabel />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={chosenElements.length !== requiredCount}
                  onClick={() => submit({ elements: chosenElements })}
                  className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  确认获取
                </button>
              </div>
            </div>
          );
        })()}

        {/* 3. 亮牌选卡（骰面抽牌 / 强化抽牌 / 火之护符 / 圣杯） */}
        {task.type === 'CHOOSE_CARDS_FROM_REVEAL' && (() => {
          const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
          const minSelect = Math.min(Number(task.payload.minSelect ?? 0), revealed.length);
          const maxSelect = Math.min(Number(task.payload.maxSelect ?? 1), revealed.length);
          const actionOnSelect = (task.payload.actionOnSelect as string | undefined) ?? 'ADD_TO_HAND';

          const toggleCard = (id: string) => {
            setSelectedCardIds((prev) => {
              if (prev.includes(id)) return prev.filter((x) => x !== id);
              if (maxSelect === 1) return [id];
              return prev.length < maxSelect ? [...prev, id] : prev;
            });
          };

          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                {actionOnSelect === 'FREE_SUMMON'
                  ? '请选择 1 张力量牌免费召唤入场，其余牌暗置进入弃牌堆：'
                  : minSelect === 0
                    ? '你可以选择保留此牌入手，或直接暗置弃置：'
                    : `请从以下牌中选择 ${minSelect} 张加入手牌，其余暗置弃置：`}
              </p>

              <div className="flex flex-wrap justify-center gap-3">
                {revealed.map((card) => {
                  const isFlyingIn = Boolean(hiddenRevealCardIds?.has(card.instanceId));
                  const isArrived = Boolean(arrivedRevealCardIds?.has(card.instanceId));
                  const blockedFreeSummon =
                    actionOnSelect === 'FREE_SUMMON' &&
                    Boolean(getCardDefinition(card.cardId).flags?.cannotEnterPlayViaOtherCards);
                  return (
                    <div
                      key={card.instanceId}
                      data-reveal-card-id={card.instanceId}
                      className={`flex flex-col items-center gap-1 transition-opacity duration-150 ${
                        isFlyingIn ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      } ${isArrived ? 'card-arrival-glow' : ''}`}
                    >
                      <div className={blockedFreeSummon ? 'opacity-45 grayscale cursor-not-allowed' : ''}>
                        <PowerCard
                          cardId={card.cardId}
                          instance={card}
                          playerCount={state.config.playerCount}
                          useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                          selected={!blockedFreeSummon && selectedCardIds.includes(card.instanceId)}
                          onClick={blockedFreeSummon ? undefined : () => toggleCard(card.instanceId)}
                        />
                      </div>
                      {blockedFreeSummon && (
                        <span className="text-[10px] font-bold text-rose-300">
                          不可经卡牌效果免费入场
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                {minSelect === 0 && (
                  <button
                    type="button"
                    onClick={() => submit({ selectedInstanceIds: [] })}
                    className="px-4 py-2 rounded-xl font-semibold text-sm bg-slate-700 hover:bg-slate-600 text-slate-100 cursor-pointer"
                  >
                    暗置弃置
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    selectedCardIds.length < Math.max(1, minSelect) ||
                    selectedCardIds.length > maxSelect
                  }
                  onClick={() => submit({ selectedInstanceIds: selectedCardIds })}
                  className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  {actionOnSelect === 'FREE_SUMMON' ? '确认免费召唤' : '确认收入手牌'}
                </button>
              </div>
            </div>
          );
        })()}

        {/* 4. 时光之靴：季节轮推进/后退 1-3 格 */}
        {task.type === 'CHOOSE_TEMPORAL_SHIFT' && (() => {
          const validDeltas = (task.payload.validDeltas as number[] | undefined) ?? [];
          const absNow = (state.board.year - 1) * MONTHS_PER_YEAR + (state.board.month - 1);

          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                当前时间：<strong>第 {state.board.year} 年 · 第 {state.board.month} 格（{SEASON_LABELS[state.board.season].zh}）</strong>
                。选择季节指示物移动步数（跨季立即触发换季效果）：
              </p>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {[-3, -2, -1, 1, 2, 3].map((delta) => {
                  const allowed = validDeltas.includes(delta);
                  const destAbs = absNow + delta;
                  const triggersGameEnd = destAbs >= 36;
                  const destYear = Math.min(3, Math.max(1, Math.floor(Math.max(0, destAbs) / 12) + 1));
                  const destMonth = (Math.max(0, destAbs) % 12) + 1;
                  const destSeason = getSeasonFromMonth(destMonth);

                  return (
                    <button
                      key={delta}
                      type="button"
                      disabled={!allowed}
                      onClick={() => submit({ delta })}
                      className="flex flex-col items-center p-3 rounded-xl border border-slate-700 bg-slate-800 hover:border-amber-400 hover:bg-slate-700/80 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <span
                        className={`text-lg font-extrabold ${
                          delta > 0 ? 'text-emerald-300' : 'text-sky-300'
                        }`}
                      >
                        {delta > 0 ? `+${delta}` : delta} 格
                      </span>
                      <span className="text-[11px] text-slate-300 mt-1">
                        {!allowed
                          ? '越界不可选'
                          : triggersGameEnd
                            ? '终局（轮末算分）'
                            : `Y${destYear}·${destMonth}月(${SEASON_LABELS[destSeason].zh})`}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* 5. 恶意之骰回合前重掷询问 */}
        {task.type === 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE' && (() => {
          const availableIds = (task.payload.availableCardInstanceIds as string[] | undefined) ?? [];
          const die = state.board.currentRoundDice.find((d) => d.id === targetPlayer.selectedDieId);
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                在结算本轮季节骰资源前，你可以横置场上的《恶意之骰》重掷你的季节骰（必须采用新结果）并立即获得{' '}
                <strong className="text-fuchsia-300">+2 水晶</strong>：
              </p>
              {die && (
                <div className="flex justify-center py-2">
                  <SeasonDieView die={die} size="lg" />
                </div>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => submit({ activateCardInstanceId: null })}
                  className="px-4 py-2 rounded-xl font-semibold text-sm bg-slate-700 hover:bg-slate-600 cursor-pointer"
                >
                  保留当前骰面
                </button>
                {availableIds[0] && (
                  <button
                    type="button"
                    onClick={() => submit({ activateCardInstanceId: availableIds[0] })}
                    className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                  >
                    激活《恶意之骰》重掷 (+2 水晶)
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* 6. 虔诚的西拉斯：对手献祭 1 张场上牌 */}
        {task.type === 'OPPONENT_SACRIFICE_CARD' && (
          <div className="space-y-4">
            <p className="text-sm text-slate-300">
              对手召唤了《虔诚的西拉斯》，请点击你场上的 <strong className="text-rose-300">1 张卡牌</strong> 将其献祭：
            </p>
            <div className="flex flex-wrap justify-center gap-3">
              {targetPlayer.inPlay.map((card) => (
                <PowerCard
                  key={card.instanceId}
                  cardId={card.cardId}
                  instance={card}
                  playerCount={state.config.playerCount}
                  useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                  actionable
                  onClick={() => submit({ cardInstanceId: card.instanceId })}
                />
              ))}
            </div>
          </div>
        )}

        {/* 7. 长颈阿姆苏格 / 赛琳娜的法典：收回 1 张场上魔器 */}
        {task.type === 'PLAYER_BOUNCE_ITEM' && (() => {
          const explicitIds = task.payload.eligibleItemInstanceIds as string[] | undefined;
          const items = explicitIds
            ? targetPlayer.inPlay.filter((c) => explicitIds.includes(c.instanceId))
            : targetPlayer.inPlay.filter(
                (c) => getCardDefinition(c.cardId).category === 'ITEM',
              );
          const isCodex = task.onResolveEffectId === 'CARD_54_SELENIAS_CODEX';
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                {isCodex
                  ? '《赛琳娜的法典》生效：选择己方场上 1 张召唤费含 ≥1 能量的其他魔器收回手牌：'
                  : '《长颈阿姆苏格》生效：请点击你场上的 1 张魔器（紫框）收回手牌：'}
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {items.map((card) => (
                  <PowerCard
                    key={card.instanceId}
                    cardId={card.cardId}
                    instance={card}
                    playerCount={state.config.playerCount}
                    useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                    actionable
                    onClick={() => submit({ cardInstanceId: card.instanceId })}
                  />
                ))}
              </div>
            </div>
          );
        })()}

        {/* 8. 先知娜莉亚：定向分发卡牌 */}
        {task.type === 'DISTRIBUTE_CARDS' && (() => {
          const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
          const recipients = (task.payload.recipientPlayerIds as string[] | undefined) ?? [];
          const usedCardIds = new Set(Object.values(nariaMap));
          const allAssigned =
            recipients.length > 0 &&
            recipients.every((pid) => Boolean(nariaMap[pid])) &&
            usedCardIds.size === recipients.length;

          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                《先知娜莉亚》抽出了 {revealed.length} 张牌，请为每位玩家（含你自己）各指派 1 张不同的卡牌：
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {revealed.map((card) => {
                  const isFlyingIn = Boolean(hiddenRevealCardIds?.has(card.instanceId));
                  const isArrived = Boolean(arrivedRevealCardIds?.has(card.instanceId));
                  return (
                    <div
                      key={card.instanceId}
                      data-reveal-card-id={card.instanceId}
                      className={`transition-opacity duration-150 ${
                        isFlyingIn ? 'opacity-0 pointer-events-none' : 'opacity-100'
                      } ${isArrived ? 'card-arrival-glow' : ''}`}
                    >
                      <PowerCard
                        cardId={card.cardId}
                        instance={card}
                        playerCount={state.config.playerCount}
                        useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                        selected={usedCardIds.has(card.instanceId)}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                {recipients.map((pid) => {
                  const p = state.players.find((x) => x.id === pid)!;
                  return (
                    <label
                      key={pid}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-800 border border-slate-700"
                    >
                      <span className="text-sm font-bold">
                        {p.name} {pid === targetPlayer.id ? '（自己）' : ''}
                      </span>
                      <select
                        value={nariaMap[pid] ?? ''}
                        onChange={(e) =>
                          setNariaMap((prev) => ({ ...prev, [pid]: e.target.value }))
                        }
                        className="rounded-lg bg-slate-900 border border-slate-600 px-2.5 py-1.5 text-xs text-slate-100"
                      >
                        <option value="">-- 选择分配卡牌 --</option>
                        {revealed.map((card) => {
                          const def = getCardDefinition(card.cardId);
                          const takenByOther = Object.entries(nariaMap).some(
                            ([otherPid, cid]) => otherPid !== pid && cid === card.instanceId,
                          );
                          return (
                            <option key={card.instanceId} value={card.instanceId} disabled={takenByOther}>
                              #{String(def.id).padStart(2, '0')} {def.nameZh}
                            </option>
                          );
                        })}
                      </select>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!allAssigned}
                  onClick={() => submit({ assignments: nariaMap })}
                  className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  确认分配
                </button>
              </div>
            </div>
          );
        })()}

        {/* 9. 灰脸路易斯：选择复制储备能量的对手 */}
        {task.type === 'CHOOSE_OPPONENT_TARGET' && (() => {
          const candidates = (task.payload.candidatePlayerIds as string[] | undefined) ?? [];
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                《灰脸路易斯》：选择 1 名对手，复制其<strong>个人储备区</strong>中的全部能量（不含水之护符能量）：
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {candidates.map((pid) => {
                  const opp = state.players.find((p) => p.id === pid)!;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => submit({ targetPlayerId: pid })}
                      className="text-left p-4 rounded-xl border border-slate-700 bg-slate-800 hover:border-amber-400 cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-white">{opp.name}</span>
                        <span className="text-xs text-slate-400">
                          储备区 {opp.reserve.length} 枚
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1 min-h-[24px]">
                        {opp.reserve.length === 0 ? (
                          <span className="text-xs text-slate-500">储备区为空</span>
                        ) : (
                          opp.reserve.map((el, i) => <ElementIcon key={i} element={el} size="sm" />)
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* 10. 多选献祭/弃置中断（#37 龙之头骨 / #44 死灵短剑） */}
        {task.type === 'CHOOSE_SACRIFICE_CARDS' && (() => {
          if (task.onResolveEffectId === 'CARD_37_DRAGON_SKULL') {
            const toggleSac = (id: string) => {
              setSelectedCardIds((prev) =>
                prev.includes(id)
                  ? prev.filter((x) => x !== id)
                  : prev.length < 3
                    ? [...prev, id]
                    : prev,
              );
            };
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《龙之头骨》：请从己方场上选择 <strong className="text-rose-300">3 张卡牌</strong>（可包含龙之头骨自身）献祭以获得{' '}
                  <strong className="text-amber-300">+15 水晶</strong>：
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  {targetPlayer.inPlay.map((card) => (
                    <PowerCard
                      key={card.instanceId}
                      cardId={card.cardId}
                      instance={card}
                      playerCount={state.config.playerCount}
                      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                      selected={selectedCardIds.includes(card.instanceId)}
                      onClick={() => toggleSac(card.instanceId)}
                    />
                  ))}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={selectedCardIds.length !== 3}
                    onClick={() => submit({ cardInstanceIds: selectedCardIds })}
                    className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    确认献祭 3 张牌 ({selectedCardIds.length}/3)
                  </button>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_44_NECROTIC_KRISS') {
            const handIds = (task.payload.handFamiliarIds as string[] | undefined) ?? [];
            const inPlayIds = (task.payload.inPlayFamiliarIds as string[] | undefined) ?? [];
            const handFamiliars = targetPlayer.hand.filter((c) => handIds.includes(c.instanceId));
            const inPlayFamiliars = targetPlayer.inPlay.filter((c) =>
              inPlayIds.includes(c.instanceId),
            );
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《死灵短剑》：点击<strong>弃置手牌 1 张神仆</strong>或<strong>献祭场上 1 张神仆</strong>，随后自选获得{' '}
                  <strong className="text-emerald-300">4 枚任意能量</strong>：
                </p>
                {handFamiliars.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-sky-300">手牌中的神仆（点击弃置）</div>
                    <div className="flex flex-wrap gap-3">
                      {handFamiliars.map((card) => (
                        <PowerCard
                          key={card.instanceId}
                          cardId={card.cardId}
                          instance={card}
                          playerCount={state.config.playerCount}
                          useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                          actionable
                          onClick={() => submit({ zone: 'HAND', cardInstanceId: card.instanceId })}
                        />
                      ))}
                    </div>
                  </div>
                )}
                {inPlayFamiliars.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-orange-300">场上的神仆（点击献祭）</div>
                    <div className="flex flex-wrap gap-3">
                      {inPlayFamiliars.map((card) => (
                        <PowerCard
                          key={card.instanceId}
                          cardId={card.cardId}
                          instance={card}
                          playerCount={state.config.playerCount}
                          useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                          actionable
                          onClick={() =>
                            submit({ zone: 'IN_PLAY', cardInstanceId: card.instanceId })
                          }
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          }

          return <p className="text-sm text-rose-300">未知献祭中断：{task.onResolveEffectId}</p>;
        })()}

        {/* 11. 卡牌模式/选项选择（#05 天平 / #16 凯恩 / #24 梦境药水 / 31–50 大法师牌） */}
        {task.type === 'CHOOSE_CARD_MODE_OR_OPTION' && (() => {
          if (task.onResolveEffectId === 'CARD_05_ISHTAR_CHOOSE_ELEMENT') {
            const eligible = (task.payload.eligibleElements as ElementType[] | undefined) ?? [];
            const req = Number(task.payload.requiredCount ?? 3);
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《伊什塔的天平》：选择要晶化弃置的 {req} 枚同色元素：
                </p>
                <div className="flex flex-wrap gap-3">
                  {eligible.map((el) => (
                    <button
                      key={el}
                      type="button"
                      onClick={() => submit({ element: el })}
                      className="flex items-center gap-2 px-4 py-3 rounded-xl border border-slate-700 bg-slate-800 hover:border-amber-400 cursor-pointer"
                    >
                      <ElementIcon element={el} size="md" showLabel />
                      <span className="text-xs text-slate-300">× {req}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_16_KAIRN_CHOOSE_ENERGY') {
            const slots = (task.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《毁灭者凯恩》：选择弃置 1 枚能量，令每位对手失去 4 水晶：
                </p>
                <div className="flex flex-wrap gap-2">
                  {slots.map((slot, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => submit({ energySource: slot })}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:border-rose-400 cursor-pointer"
                    >
                      <ElementIcon element={slot.element} size="sm" showLabel />
                      <span className="text-[11px] text-slate-400">
                        {slot.source === 'CARD' ? '(水之护符)' : '(储备区)'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_24_POTION_OF_DREAMS_SUMMON') {
            const ids = (task.payload.candidateHandCardIds as string[] | undefined) ?? [];
            const cards = targetPlayer.hand.filter((c) => ids.includes(c.instanceId));
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《梦境药水》：请点击手牌中的 1 张牌免费召唤入场：
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  {cards.map((card) => (
                    <PowerCard
                      key={card.instanceId}
                      cardId={card.cardId}
                      instance={card}
                      playerCount={state.config.playerCount}
                      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                      actionable
                      onClick={() => submit({ cardInstanceId: card.instanceId })}
                    />
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_31_AIR_LEGACY_DISCARD') {
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《元素护符》（2012 初印风效果）：请点击手牌中的 1 张牌将其弃置：
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  {targetPlayer.hand.map((card) => (
                    <PowerCard
                      key={card.instanceId}
                      cardId={card.cardId}
                      instance={card}
                      playerCount={state.config.playerCount}
                      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                      actionable
                      onClick={() => submit({ cardInstanceId: card.instanceId })}
                    />
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_32_TREE_OF_LIGHT') {
            const canGainEnergy = Boolean(task.payload.canGainEnergy);
            const slots = (task.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《光明之树》：请选择本轮激活执行的 1 项效果（横置后本轮不可再用另一项）：
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 p-4 space-y-3">
                    <div className="text-sm font-bold text-emerald-300">分支 A：付 3 水晶 → 获 1 任意能量</div>
                    <p className="text-xs text-slate-400">
                      当前水晶：{targetPlayer.crystals}（需要 ≥ 3）
                    </p>
                    <button
                      type="button"
                      disabled={!canGainEnergy}
                      onClick={() => submit({ mode: 'GAIN_ENERGY' })}
                      className="w-full py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                    >
                      支付 3 水晶获取能量
                    </button>
                  </div>

                  <div className="rounded-xl border border-slate-700 bg-slate-800/70 p-4 space-y-3">
                    <div className="text-sm font-bold text-fuchsia-300">分支 B：弃 1 能量 → 开启晶化权限</div>
                    <p className="text-xs text-slate-400">点击要弃置的能量：</p>
                    {slots.length === 0 ? (
                      <div className="text-xs text-slate-500">当前无可用能量</div>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {slots.map((slot, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => submit({ mode: 'ENABLE_TRANSMUTE', energySource: slot })}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-600 bg-slate-900 hover:border-fuchsia-400 cursor-pointer"
                          >
                            <ElementIcon element={slot.element} size="xs" showLabel />
                            {slot.source === 'CARD' && (
                              <span className="text-[10px] text-sky-300">(护符)</span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_BRANCH') {
            const canBlindDiscard = Boolean(task.payload.canBlindDiscard);
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《水晶球》：请先锁定本次激活分支（窥视后不可切回盲弃）：
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => submit({ branch: 'PEEK' })}
                    className="text-left p-4 rounded-xl border border-sky-400/50 bg-sky-950/30 hover:bg-sky-950/55 cursor-pointer space-y-1.5"
                  >
                    <div className="text-sm font-extrabold text-sky-200">
                      分支 A：窥视牌库顶 1 张牌
                    </div>
                    <p className="text-xs text-slate-300">
                      查看牌库顶 1 张力量牌，随后决定原样放回，或弃置 4 枚任意能量将其免费召唤入场（不受财富之手减费）。
                    </p>
                  </button>
                  <button
                    type="button"
                    disabled={!canBlindDiscard}
                    onClick={() => submit({ branch: 'BLIND_DISCARD' })}
                    className="text-left p-4 rounded-xl border border-rose-400/40 bg-rose-950/25 hover:bg-rose-950/45 disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed space-y-1.5"
                  >
                    <div className="text-sm font-extrabold text-rose-200">
                      分支 B：付 3 水晶盲弃牌库顶
                    </div>
                    <p className="text-xs text-slate-300">
                      不查看牌面，支付 3 水晶直接将牌库顶 1 张牌暗置移入弃牌堆（当前水晶：{targetPlayer.crystals}）。
                    </p>
                  </button>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_34_CRYSTAL_ORB_PEEK_DECISION') {
            const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
            const topCard = revealed[0];
            const canFreeSummon = Boolean(task.payload.canFreeSummon);
            const allSlots: EnergySourceSlot[] = [
              ...targetPlayer.reserve.map((element) => ({ source: 'RESERVE' as const, element })),
              ...targetPlayer.inPlay
                .filter((c) => isSpendableEnergyContainerCard(c))
                .flatMap((c) =>
                  c.storedEnergies.map((element) => ({
                    source: 'CARD' as const,
                    cardInstanceId: c.instanceId,
                    element,
                  })),
                ),
            ];
            const toggleSlot = (idx: number) => {
              setOrbSelectedSlots((prev) =>
                prev.includes(idx)
                  ? prev.filter((x) => x !== idx)
                  : prev.length < 4
                    ? [...prev, idx]
                    : prev,
              );
            };
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《水晶球》窥视结果：你可以将其放回牌库顶，或弃置 <strong>4 枚任意能量</strong>免费召唤入场：
                </p>
                {topCard && (
                  <div className="flex justify-center">
                    <div
                      data-reveal-card-id={topCard.instanceId}
                      className={`transition-opacity duration-150 ${
                        hiddenRevealCardIds?.has(topCard.instanceId)
                          ? 'opacity-0 pointer-events-none'
                          : 'opacity-100'
                      } ${arrivedRevealCardIds?.has(topCard.instanceId) ? 'card-arrival-glow' : ''}`}
                    >
                      <PowerCard
                        cardId={topCard.cardId}
                        instance={topCard}
                        playerCount={state.config.playerCount}
                        useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                      />
                    </div>
                  </div>
                )}
                {canFreeSummon ? (
                  <div className="rounded-xl bg-slate-800/70 border border-slate-700 p-3 space-y-2">
                    <div className="text-xs text-slate-300">
                      若要召唤，请任选 4 枚要弃置的能量（已选 {orbSelectedSlots.length}/4）：
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {allSlots.map((slot, idx) => {
                        const active = orbSelectedSlots.includes(idx);
                        return (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => toggleSlot(idx)}
                            className={`flex items-center gap-1 px-2 py-1 rounded-lg border cursor-pointer ${
                              active
                                ? 'bg-amber-500/25 border-amber-400 ring-1 ring-amber-400'
                                : 'bg-slate-900 border-slate-700 hover:border-slate-500'
                            }`}
                          >
                            <ElementIcon element={slot.element} size="xs" showLabel />
                            {slot.source === 'CARD' && (
                              <span className="text-[10px] text-sky-300">(护符)</span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-rose-300">
                    当前召唤等级已满或可用能量不足 4 枚，仅可放回牌库顶。
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => submit({ action: 'PUT_BACK' })}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-700 hover:bg-slate-600 cursor-pointer"
                  >
                    原样放回牌库顶
                  </button>
                  {canFreeSummon && (
                    <button
                      type="button"
                      disabled={orbSelectedSlots.length !== 4}
                      onClick={() =>
                        submit({
                          action: 'SUMMON',
                          energySources: orbSelectedSlots.map((idx) => allSlots[idx]!),
                        })
                      }
                      className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                    >
                      弃 4 能量免费召唤 ({orbSelectedSlots.length}/4)
                    </button>
                  )}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_35_GLUTTON_CAULDRON_LOAD') {
            const available = (task.payload.availableElements as ElementType[] | undefined) ?? [];
            const cauldronId = task.payload.cauldronInstanceId as string | undefined;
            const cauldron = targetPlayer.inPlay.find((c) => c.instanceId === cauldronId);
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《贪婪坩埚》（当前 {cauldron?.storedEnergies.length ?? 0}/7）：选择将储备区哪 1 枚能量装入坩埚（满 7 枚立即返还并 +15 水晶）：
                </p>
                <div className="flex flex-wrap gap-3">
                  {available.map((el) => (
                    <button
                      key={el}
                      type="button"
                      onClick={() => submit({ element: el })}
                      className="flex items-center gap-2 px-4 py-3 rounded-xl border border-slate-700 bg-slate-800 hover:border-amber-400 cursor-pointer"
                    >
                      <ElementIcon element={el} size="md" showLabel />
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_36_VAMPIRIC_CROWN') {
            const canDraw = Boolean(task.payload.canDraw);
            const handIds = (task.payload.handCardIds as string[] | undefined) ?? [];
            const handCards = targetPlayer.hand.filter((c) => handIds.includes(c.instanceId));
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《吸血王冠》：选择<strong>抽 1 张牌（公开展示并必留）</strong>，或点击<strong>弃置 1 张手牌（公开展示）</strong>，获得等于其声望分的任意能量：
                </p>
                {canDraw && (
                  <button
                    type="button"
                    onClick={() => submit({ mode: 'DRAW' })}
                    className="w-full py-2.5 rounded-xl text-xs font-extrabold bg-sky-500/20 border border-sky-400 text-sky-100 hover:bg-sky-500/35 cursor-pointer"
                  >
                    从牌库顶抽 1 张牌（公开展示并必留）
                  </button>
                )}
                {handCards.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-amber-300">或点击弃置 1 张手牌（下方标注可获能量数）：</div>
                    <div className="flex flex-wrap justify-center gap-3">
                      {handCards.map((card) => {
                        const pts = Math.max(0, getCardDefinition(card.cardId).prestigePoints);
                        return (
                          <div key={card.instanceId} className="flex flex-col items-center gap-1">
                            <PowerCard
                              cardId={card.cardId}
                              instance={card}
                              playerCount={state.config.playerCount}
                              useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                              actionable
                              onClick={() =>
                                submit({ mode: 'DISCARD', cardInstanceId: card.instanceId })
                              }
                            />
                            <span className="text-[11px] font-bold text-emerald-300">
                              弃置可得 +{pts} 能量
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_47_MIRROR_OF_SEASONS') {
            const heldByEl: Record<ElementType, number> = { water: 0, earth: 0, fire: 0, air: 0 };
            for (const el of targetPlayer.reserve) heldByEl[el] += 1;
            const maxXForFrom = mirrorFrom
              ? Math.min(targetPlayer.crystals, heldByEl[mirrorFrom])
              : 0;
            const poolForTo = mirrorTo ? getAvailableEnergyInPool(state, mirrorTo) : 0;
            const effectiveMaxX = mirrorTo ? Math.min(maxXForFrom, poolForTo) : maxXForFrom;
            const clampedCount = Math.max(1, Math.min(mirrorCount, Math.max(1, effectiveMaxX)));
            const canSubmitMirror =
              mirrorFrom !== null &&
              mirrorTo !== null &&
              mirrorFrom !== mirrorTo &&
              effectiveMaxX >= 1 &&
              clampedCount <= effectiveMaxX;

            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《四季之镜》：支付 X 水晶（当前 {targetPlayer.crystals} 水晶），将储备区 X 枚相同元素替换为 X 枚另一种相同元素：
                </p>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-300">1. 选择要替换的原元素（来自储备区）：</div>
                  <div className="grid grid-cols-4 gap-2">
                    {ELEMENTS_ORDER.map((el) => (
                      <button
                        key={el}
                        type="button"
                        disabled={heldByEl[el] === 0}
                        onClick={() => {
                          setMirrorFrom(el);
                          if (mirrorTo === el) setMirrorTo(null);
                          setMirrorCount(1);
                        }}
                        className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                          mirrorFrom === el
                            ? 'bg-amber-500/20 border-amber-400 ring-1 ring-amber-400'
                            : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                        }`}
                      >
                        <ElementIcon element={el} size="md" />
                        <span className="text-xs font-bold">{ELEMENT_LABELS[el].zh}</span>
                        <span className="text-[10px] text-slate-400">持有 {heldByEl[el]}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-300">2. 选择目标元素：</div>
                  <div className="grid grid-cols-4 gap-2">
                    {ELEMENTS_ORDER.map((el) => {
                      const avail = getAvailableEnergyInPool(state, el);
                      const disabled = el === mirrorFrom || avail < 1;
                      return (
                        <button
                          key={el}
                          type="button"
                          disabled={disabled}
                          onClick={() => setMirrorTo(el)}
                          className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                            mirrorTo === el
                              ? 'bg-emerald-500/20 border-emerald-400 ring-1 ring-emerald-400'
                              : 'bg-slate-800 border-slate-700 hover:border-slate-500'
                          }`}
                        >
                          <ElementIcon element={el} size="md" />
                          <span className="text-xs font-bold">{ELEMENT_LABELS[el].zh}</span>
                          <span className="text-[10px] text-slate-400">
                            池余 {Number.isFinite(avail) ? avail : '无限'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {mirrorFrom && mirrorTo && effectiveMaxX >= 1 && (
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-800/70 border border-slate-700 p-3">
                    <span className="text-xs text-slate-300">
                      3. 转换数量 X（消耗 {clampedCount} 水晶）：
                    </span>
                    <div className="flex items-center gap-1.5">
                      {Array.from({ length: effectiveMaxX }, (_, i) => i + 1).map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setMirrorCount(n)}
                          className={`w-8 h-8 rounded-lg text-xs font-extrabold border cursor-pointer ${
                            clampedCount === n
                              ? 'bg-amber-500 text-slate-950 border-amber-300'
                              : 'bg-slate-900 border-slate-600 text-slate-200 hover:border-amber-400'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!canSubmitMirror}
                    onClick={() =>
                      mirrorFrom &&
                      mirrorTo &&
                      submit({ fromElement: mirrorFrom, toElement: mirrorTo, count: clampedCount })
                    }
                    className="px-5 py-2 rounded-xl font-bold text-sm bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                  >
                    确认转换
                  </button>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_50_ONYS_CHOOSE_WATER') {
            const slots = (task.payload.availableSlots as EnergySourceSlot[] | undefined) ?? [];
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《奥尼斯的诅咒之魂》：选择从哪里弃置 1 枚水能量，将本牌移交给左手边下家：
                </p>
                <div className="flex flex-wrap gap-2">
                  {slots.map((slot, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => submit({ energySource: slot })}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:border-sky-400 cursor-pointer"
                    >
                      <ElementIcon element="water" size="sm" showLabel />
                      <span className="text-xs text-slate-300">
                        {slot.source === 'CARD' ? '(水之护符)' : '(储备区)'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          // ---- 扩展 1 CHOOSE_CARD_MODE_OR_OPTION 处理分支 ----
          if (task.onResolveEffectId === 'EK_09_DROUGHT_DECISION') {
            return (
              <div className="space-y-4">
                <p className="text-sm text-amber-200">
                  全局结界【干旱】触发！你是当前严格独占水晶第一的玩家，请二选一：
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => submit({ mode: 'REDUCE_RESERVE' })}
                    className="px-4 py-2.5 rounded-xl text-xs font-extrabold bg-rose-500/25 border border-rose-400/60 text-rose-100 hover:bg-rose-500/35 cursor-pointer"
                  >
                    永久储备区上限 -1（当前 {getReserveCapacity(createRuleContext(state), targetPlayer)} → {Math.max(0, getReserveCapacity(createRuleContext(state), targetPlayer) - 1)}）
                  </button>
                </div>
                {targetPlayer.inPlay.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs text-slate-300">或点击献祭场上 1 张力量牌：</div>
                    <div className="flex flex-wrap justify-center gap-3">
                      {targetPlayer.inPlay.map((card) => (
                        <PowerCard
                          key={card.instanceId}
                          cardId={card.cardId}
                          instance={card}
                          playerCount={state.config.playerCount}
                          useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                          actionable
                          onClick={() => submit({ mode: 'SACRIFICE_CARD', cardInstanceId: card.instanceId })}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_52_HORN_OF_PLENTY') {
            const slots: Array<{ slot: EnergySourceSlot; label: string }> = [
              ...targetPlayer.reserve.map((el) => ({
                slot: { source: 'RESERVE' as const, element: el },
                label: '储备区',
              })),
              ...targetPlayer.inPlay
                .filter((c) => isSpendableEnergyContainerCard(c))
                .flatMap((c) =>
                  c.storedEnergies.map((el) => ({
                    slot: { source: 'CARD' as const, cardInstanceId: c.instanceId, element: el },
                    label: '水之护符',
                  })),
                ),
            ];
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《丰饶号角》轮末强制弃置 1 枚能量；若弃置 <strong className="text-[#d69f70]">土能量</strong> 则立刻获得 <strong>+5 水晶</strong>：
                </p>
                <div className="flex flex-wrap gap-2">
                  {slots.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => submit({ slot: item.slot })}
                      className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border cursor-pointer ${
                        item.slot.element === 'earth'
                          ? 'border-[#b57644]/75 bg-[#5a3115]/50 hover:bg-[#703d1a]/60'
                          : 'border-slate-700 bg-slate-800 hover:border-amber-400'
                      }`}
                    >
                      <ElementIcon element={item.slot.element} size="sm" showLabel />
                      <span className="text-xs text-slate-300">({item.label})</span>
                      {item.slot.element === 'earth' && (
                        <span className="text-[10px] font-bold text-[#e0b289]">+5水晶</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_53_FAIRY_MONOLITH_STORE') {
            const distinct = Array.from(new Set(targetPlayer.reserve));
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《仙灵巨石》轮末：可选将储备区中 1 枚能量移至本牌冻结容器（免疫偷弃），或跳过：
                </p>
                <div className="flex flex-wrap gap-2">
                  {distinct.map((el) => (
                    <button
                      key={el}
                      type="button"
                      onClick={() => submit({ element: el })}
                      className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-400/50 bg-sky-950/40 hover:bg-sky-900/50 cursor-pointer"
                    >
                      <ElementIcon element={el} size="sm" showLabel />
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => submit({ element: null })}
                    className="px-4 py-2 rounded-xl border border-slate-600 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
                  >
                    跳过（不存放）
                  </button>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_53_FAIRY_MONOLITH_RETRIEVE') {
            const stored = (task.payload.storedEnergies as ElementType[] | undefined) ?? [];
            const toggleIdx = (idx: number) =>
              setSelectedIndices((prev) =>
                prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx],
              );
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《仙灵巨石》激活：请勾选至少 1 枚冻结能量取回个人储备区：
                </p>
                <div className="flex flex-wrap gap-2">
                  {stored.map((el, idx) => {
                    const active = selectedIndices.includes(idx);
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => toggleIdx(idx)}
                        className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border cursor-pointer ${
                          active
                            ? 'border-amber-400 bg-amber-500/20'
                            : 'border-slate-700 bg-slate-800 hover:border-sky-400'
                        }`}
                      >
                        <ElementIcon element={el} size="sm" showLabel />
                      </button>
                    );
                  })}
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => submit({ elements: [...stored] })}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 border border-slate-600 text-slate-200 hover:bg-slate-700 cursor-pointer"
                  >
                    全部取回 ({stored.length})
                  </button>
                  <button
                    type="button"
                    disabled={selectedIndices.length === 0}
                    onClick={() =>
                      submit({ elements: selectedIndices.map((i) => stored[i]!) })
                    }
                    className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 disabled:opacity-40 cursor-pointer"
                  >
                    取回已选 ({selectedIndices.length})
                  </button>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_55_SCROLL_CHOOSE_ELEMENT') {
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《伊什塔的卷轴》：请宣告 1 种元素，公开翻牌库直至出现召唤费含该元素的魔器：
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {ELEMENTS_ORDER.map((el) => (
                    <button
                      key={el}
                      type="button"
                      onClick={() => submit({ element: el })}
                      className="flex items-center justify-center gap-2 p-3.5 rounded-xl border border-slate-700 bg-slate-800 hover:border-amber-400 cursor-pointer"
                    >
                      <ElementIcon element={el} size="md" showLabel />
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_57_STATUE_OF_EOLIS') {
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">《艾奥里斯雕像》换季触发：请二选一：</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => submit({ mode: 'GAIN_ENERGY' })}
                    className="p-4 rounded-xl border border-emerald-400/50 bg-emerald-950/35 hover:bg-emerald-900/45 text-left cursor-pointer space-y-1"
                  >
                    <div className="font-bold text-emerald-200">选项 A：获得 1 枚任意能量</div>
                    <div className="text-xs text-slate-300">从公共池任选 1 枚能量入储备（不看牌库顶）</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => submit({ mode: 'CRYSTALS_AND_PEEK' })}
                    className="p-4 rounded-xl border border-sky-400/50 bg-sky-950/35 hover:bg-sky-900/45 text-left cursor-pointer space-y-1"
                  >
                    <div className="font-bold text-sky-200">选项 B：+2 水晶并看牌库顶 1 张</div>
                    <div className="text-xs text-slate-300">立即获得 2 水晶并私密检视牌库顶第 1 张牌</div>
                  </button>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_62_JEWEL_OF_ANCIENTS') {
            const eligible = (task.payload.eligibleElements as ElementType[] | undefined) ?? [];
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《远古宝石》激活：选择 1 种至少拥有 3 枚的元素，弃置 2 枚并将 1 枚永久锁存至本牌（终局 ≥3 枚 +35 水晶）：
                </p>
                <div className="flex flex-wrap gap-3">
                  {eligible.map((el) => (
                    <button
                      key={el}
                      type="button"
                      onClick={() => submit({ element: el })}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl border border-amber-400/60 bg-amber-950/35 hover:bg-amber-900/45 cursor-pointer"
                    >
                      <ElementIcon element={el} size="md" showLabel />
                      <span className="text-xs font-bold text-amber-200">消耗 3 锁存 1</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_69_WARDEN_MODE') {
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《阿戈斯守卫》入场：请选择对<strong>全体玩家（含你自己）</strong>生效的代价：
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => submit({ mode: 'DISCARD_4_ENERGY' })}
                    className="p-4 rounded-xl border border-amber-400/50 bg-amber-950/30 hover:bg-amber-900/40 text-left cursor-pointer space-y-1"
                  >
                    <div className="font-bold text-amber-200">全员弃置 4 枚储备能量</div>
                    <div className="text-xs text-slate-300">不足 4 枚则弃光储备区（独立容器免疫）</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => submit({ mode: 'DISCARD_1_HAND' })}
                    className="p-4 rounded-xl border border-rose-400/50 bg-rose-950/30 hover:bg-rose-900/40 text-left cursor-pointer space-y-1"
                  >
                    <div className="font-bold text-rose-200">全员弃置 1 张手牌</div>
                    <div className="text-xs text-slate-300">空手牌豁免；弃牌时可触发各自的齐拉之盾</div>
                  </button>
                </div>
              </div>
            );
          }

          if (task.onResolveEffectId === 'CARD_69_WARDEN_DISCARD_ENERGIES') {
            const req = Math.min(Number(task.payload.discardCount ?? 4), targetPlayer.reserve.length);
            const toggleIdx = (idx: number) =>
              setSelectedIndices((prev) => {
                if (prev.includes(idx)) return prev.filter((x) => x !== idx);
                if (prev.length >= req) return prev;
                return [...prev, idx];
              });
            return (
              <div className="space-y-4">
                <p className="text-sm text-slate-300">
                  《阿戈斯守卫》：请从你的个人储备区选择 <strong>{req}</strong> 枚能量弃置（已选 {selectedIndices.length}/{req}）：
                </p>
                <div className="flex flex-wrap gap-2">
                  {targetPlayer.reserve.map((el, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => toggleIdx(idx)}
                      className={`px-3 py-2 rounded-xl border cursor-pointer ${
                        selectedIndices.includes(idx)
                          ? 'border-rose-400 bg-rose-500/25'
                          : 'border-slate-700 bg-slate-800 hover:border-amber-400'
                      }`}
                    >
                      <ElementIcon element={el} size="sm" showLabel />
                    </button>
                  ))}
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={selectedIndices.length !== req}
                    onClick={() =>
                      submit({ elements: selectedIndices.map((i) => targetPlayer.reserve[i]!) })
                    }
                    className="px-5 py-2 rounded-xl text-xs font-extrabold bg-rose-500 text-white disabled:opacity-40 cursor-pointer"
                  >
                    确认弃置 ({selectedIndices.length}/{req})
                  </button>
                </div>
              </div>
            );
          }

          return <p className="text-sm text-rose-300">未知中断处理器：{task.onResolveEffectId}</p>;
        })()}

        {/* 12. 扩展 1：#63 齐拉之盾替代护盾确认 */}
        {task.type === 'CONFIRM_SHIELD_OF_ZIRA' && (() => {
          const shieldIds = (task.payload.availableShieldIds as string[] | undefined) ?? [];
          const savedCardId = typeof task.payload.cardId === 'number' ? task.payload.cardId : null;
          const kind = task.payload.kind as 'SACRIFICE' | 'DISCARD_HAND';
          return (
            <div className="space-y-4">
              <div className="rounded-xl bg-amber-500/15 border border-amber-400/50 p-3.5 text-sm text-amber-100">
                你即将{kind === 'SACRIFICE' ? '献祭场上卡牌' : '弃置手牌'}
                {savedCardId ? (
                  <strong className="text-white mx-1">
                    《{getCardDefinition(savedCardId).nameZh}》
                  </strong>
                ) : null}
                。是否改为献祭场上的 <strong className="text-amber-300">《齐拉之盾》</strong> 并立刻获得 <strong>+10 水晶</strong>？
              </div>
              <div className="flex flex-wrap justify-center gap-3">
                {shieldIds.map((sid) => {
                  const scard = targetPlayer.inPlay.find((c) => c.instanceId === sid);
                  if (!scard) return null;
                  return (
                    <PowerCard
                      key={sid}
                      cardId={scard.cardId}
                      instance={scard}
                      playerCount={state.config.playerCount}
                      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                      actionable
                      onClick={() => submit({ useShieldInstanceId: sid })}
                    />
                  );
                })}
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => submit({ useShieldInstanceId: null })}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 border border-slate-600 text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  不使用护盾（正常{kind === 'SACRIFICE' ? '献祭' : '弃置'}）
                </button>
                {shieldIds[0] && (
                  <button
                    type="button"
                    onClick={() => submit({ useShieldInstanceId: shieldIds[0] })}
                    className="px-5 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 hover:brightness-110 cursor-pointer"
                  >
                    献祭齐拉之盾 (+10 水晶)
                  </button>
                )}
              </div>
            </div>
          );
        })()}

        {/* 13. 扩展 1：#64 坚定之骰（含与 #15 恶意之骰共存前置窗） */}
        {task.type === 'CHOOSE_STEADFAST_DIE_OPTION' && (() => {
          const maliceIds = (task.payload.availableMaliceIds as string[] | undefined) ?? [];
          const die = state.board.currentRoundDice.find((d) => d.id === targetPlayer.selectedDieId);
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                回合前置窗口：你可以正常结算所选季节骰，或启用《坚定之骰》完全放弃季节骰并三选一：
              </p>
              {die && (
                <div className="flex justify-center">
                  <SeasonDieView die={die} />
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => submit({ mode: 'KEEP_DIE' })}
                  className="p-3.5 rounded-xl border border-emerald-400/50 bg-emerald-950/35 hover:bg-emerald-900/45 text-left cursor-pointer"
                >
                  <div className="text-xs font-extrabold text-emerald-200">正常结算所选季节骰</div>
                  <div className="text-[11px] text-slate-300 mt-0.5">获取骰面全部元素、水晶与星/抽/晶化</div>
                </button>
                {maliceIds.map((mid, i) => (
                  <button
                    key={mid}
                    type="button"
                    onClick={() => submit({ mode: 'REROLL_MALICE', maliceCardInstanceId: mid })}
                    className="p-3.5 rounded-xl border border-amber-400/60 bg-amber-950/35 hover:bg-amber-900/45 text-left cursor-pointer"
                  >
                    <div className="text-xs font-extrabold text-amber-200">
                      横置《恶意之骰》重掷 (+2 水晶){maliceIds.length > 1 ? ` #${i + 1}` : ''}
                    </div>
                    <div className="text-[11px] text-slate-300 mt-0.5">重掷后可再决定是否启用坚定之骰</div>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => submit({ mode: 'STEADFAST_GAUGE' })}
                  className="p-3.5 rounded-xl border border-violet-400/50 bg-violet-950/35 hover:bg-violet-900/45 text-left cursor-pointer"
                >
                  <div className="text-xs font-extrabold text-violet-200">坚定之骰：召唤等级 +1</div>
                  <div className="text-[11px] text-slate-300 mt-0.5">忽略季节骰全部动作，永久 +1 召唤上限</div>
                </button>
                <button
                  type="button"
                  onClick={() => submit({ mode: 'STEADFAST_ENERGY' })}
                  className="p-3.5 rounded-xl border border-sky-400/50 bg-sky-950/35 hover:bg-sky-900/45 text-left cursor-pointer"
                >
                  <div className="text-xs font-extrabold text-sky-200">坚定之骰：获得 1 枚任意能量</div>
                  <div className="text-[11px] text-slate-300 mt-0.5">忽略季节骰全部动作，自选 1 能量入储备</div>
                </button>
                <button
                  type="button"
                  onClick={() => submit({ mode: 'STEADFAST_TRANSMUTE' })}
                  className="p-3.5 rounded-xl border border-fuchsia-400/50 bg-fuchsia-950/35 hover:bg-fuchsia-900/45 text-left cursor-pointer"
                >
                  <div className="text-xs font-extrabold text-fuchsia-200">坚定之骰：本回合获得晶化权</div>
                  <div className="text-[11px] text-slate-300 mt-0.5">忽略季节骰全部动作，本回合开放常规晶化</div>
                </button>
              </div>
            </div>
          );
        })()}

        {/* 14. 扩展 1：#55 伊什塔的卷轴 / #58 神仆捕捉器 公开翻牌检索保留或重翻 */}
        {task.type === 'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY' && (() => {
          const matched = task.payload.matchedCard as CardInstance;
          const trail = (task.payload.revealedTrail as CardInstance[] | undefined) ?? [];
          const allowElementChange = Boolean(task.payload.allowElementChange);
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                公开翻出 {trail.length + 1} 张牌后命中目标卡牌！请选择保留入手，或弃置并重翻（仅限重翻 1 次，第 2 次强制保留）：
              </p>
              <div className="flex justify-center">
                <PowerCard
                  cardId={matched.cardId}
                  instance={matched}
                  playerCount={state.config.playerCount}
                  useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                  selected
                />
              </div>
              {trail.length > 0 && (
                <div className="text-xs text-slate-400 bg-slate-950/60 rounded-xl p-2.5 border border-slate-800">
                  本次经过的未命中牌（公开入弃牌堆，共 {trail.length} 张）：
                  {trail.map((c) => getCardDefinition(c.cardId).nameZh).join('、')}
                </div>
              )}
              {allowElementChange && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-slate-300">若选择重翻，下次宣告元素：</span>
                  {ELEMENTS_ORDER.map((el) => (
                    <button
                      key={el}
                      type="button"
                      onClick={() => setRetryElement(el)}
                      className={`px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                        retryElement === el
                          ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                          : 'border-slate-700 bg-slate-800 text-slate-300'
                      }`}
                    >
                      {ELEMENT_LABELS[el].zh}
                    </button>
                  ))}
                </div>
              )}
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() =>
                    submit(
                      allowElementChange
                        ? { action: 'RETRY', nextElement: retryElement }
                        : { action: 'RETRY' },
                    )
                  }
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 border border-slate-600 text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  弃置并重翻（最后 1 次）
                </button>
                <button
                  type="button"
                  onClick={() => submit({ action: 'KEEP' })}
                  className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  保留入手
                </button>
              </div>
            </div>
          );
        })()}

        {/* 15. 扩展 1：#66 奥术望远镜 / SAT_12 重排牌库顶 3 张 */}
        {task.type === 'REORDER_TOP_DECK_CARDS' && (() => {
          const revealed = (task.payload.revealedCards as CardInstance[] | undefined) ?? [];
          const byId = new Map(revealed.map((c) => [c.instanceId, c]));
          const orderedCards = reorderIds
            .map((id) => byId.get(id))
            .filter((c): c is CardInstance => Boolean(c));
          const move = (idx: number, dir: -1 | 1) => {
            const nextIdx = idx + dir;
            if (nextIdx < 0 || nextIdx >= reorderIds.length) return;
            setReorderIds((prev) => {
              const copy = [...prev];
              const tmp = copy[idx]!;
              copy[idx] = copy[nextIdx]!;
              copy[nextIdx] = tmp;
              return copy;
            });
          };
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                调整牌库顶卡牌顺序：<strong>第 1 张（最左）将作为下次最先抽到的牌库顶牌</strong>：
              </p>
              <div className="flex flex-wrap justify-center gap-4">
                {orderedCards.map((card, idx) => (
                  <div key={card.instanceId} className="flex flex-col items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-extrabold bg-amber-500/20 border border-amber-400/50 text-amber-200">
                      {idx === 0 ? '① 牌库顶（最先抽）' : idx === 1 ? '② 次顶牌' : '③ 第三张'}
                    </span>
                    <PowerCard
                      cardId={card.cardId}
                      instance={card}
                      playerCount={state.config.playerCount}
                      useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                    />
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => move(idx, -1)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white disabled:opacity-30 cursor-pointer"
                      >
                        ← 提前
                      </button>
                      <button
                        type="button"
                        disabled={idx === orderedCards.length - 1}
                        onClick={() => move(idx, 1)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-600 text-xs text-white disabled:opacity-30 cursor-pointer"
                      >
                        延后 →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={reorderIds.length !== revealed.length}
                  onClick={() => submit({ orderedInstanceIds: reorderIds })}
                  className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                >
                  确认放回牌库顶
                </button>
              </div>
            </div>
          );
        })()}

        {/* 16. 扩展 1：#68 篡位者渡鸦 选择对手魔器拟态 */}
        {task.type === 'CHOOSE_RAVEN_TARGET' && (() => {
          const candidates =
            (task.payload.candidates as
              | Array<{ ownerId: string; cardInstanceId: string; cardId: number }>
              | undefined) ?? [];
          const chosenCand = candidates.find((c) => c.cardInstanceId === ravenChosenTargetId);
          const isDynamic =
            chosenCand !== undefined && getCardDefinition(chosenCand.cardId).cost.isDynamicElementChoice;
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                《篡位者渡鸦》：选择 1 张对手场上的魔器并额外支付其召唤费，永久复制其全部效果（声望恒为 2 分）：
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {candidates.map((cand) => {
                  const opp = state.players.find((p) => p.id === cand.ownerId);
                  const card = opp?.inPlay.find((c) => c.instanceId === cand.cardInstanceId);
                  if (!card) return null;
                  const needDynamic = Boolean(getCardDefinition(cand.cardId).cost.isDynamicElementChoice);
                  const needDiscountPick =
                    !needDynamic &&
                    needsManualDiscountChoice(
                      targetPlayer,
                      computeSummonCost(
                        createRuleContext(state),
                        targetPlayer,
                        card,
                        'HAND',
                        undefined,
                        { skipNatureSpirit: true, skipOpponentTaxes: true },
                      ),
                    );
                  return (
                    <div key={cand.cardInstanceId} className="flex flex-col items-center gap-1">
                      <span className="text-[11px] font-bold text-slate-300">{opp?.name}</span>
                      <PowerCard
                        cardId={card.cardId}
                        instance={card}
                        playerCount={state.config.playerCount}
                        useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                        selected={ravenChosenTargetId === cand.cardInstanceId}
                        actionable
                        onClick={() => {
                          if (needDynamic || needDiscountPick) {
                            setRavenChosenTargetId(cand.cardInstanceId);
                            setRavenDiscountKey('');
                          } else {
                            submit({ targetCardInstanceId: cand.cardInstanceId });
                          }
                        }}
                      />
                    </div>
                  );
                })}
              </div>
              {!isDynamic && chosenCand && (() => {
                const chosenOpp = state.players.find((p) => p.id === chosenCand.ownerId);
                const chosenCardObj = chosenOpp?.inPlay.find(
                  (c) => c.instanceId === chosenCand.cardInstanceId,
                );
                if (!chosenCardObj) return null;
                const computed = computeSummonCost(
                  createRuleContext(state),
                  targetPlayer,
                  chosenCardObj,
                  'HAND',
                  undefined,
                  { skipNatureSpirit: true, skipOpponentTaxes: true },
                );
                const plans = enumerateAffordableDiscountPlans(targetPlayer, computed);
                if (plans.length <= 1) return null;
                const activePlan = plans.find((p) => p.key === ravenDiscountKey) ?? plans[0]!;
                return (
                  <div className="rounded-xl bg-emerald-950/35 border border-emerald-400/40 p-3 space-y-2.5">
                    <div className="text-xs text-emerald-200 font-bold">
                      《财富之手》自选减免：请选择拟态《{getCardDefinition(chosenCand.cardId).nameZh}》时减免的能量：
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {plans.map((plan) => {
                        const on = activePlan.key === plan.key;
                        const rem = expandElementCounts(plan.remainingFixed);
                        return (
                          <button
                            key={plan.key}
                            type="button"
                            onClick={() => setRavenDiscountKey(plan.key)}
                            className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer inline-flex items-center gap-1.5 ${
                              on
                                ? 'border-emerald-300 bg-emerald-500/25 text-emerald-100 font-bold'
                                : 'border-slate-600 bg-slate-900 text-slate-300'
                            }`}
                          >
                            <span className="text-emerald-300">减</span>
                            {plan.reducedElements.map((el, i) => (
                              <ElementIcon key={`${el}-${i}`} element={el} size="xs" />
                            ))}
                            <span className="text-slate-500">/</span>
                            <span className="text-slate-400">付</span>
                            {rem.map((el, i) => (
                              <ElementIcon key={`${el}-${i}`} element={el} size="xs" />
                            ))}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() =>
                          submit({
                            targetCardInstanceId: chosenCand.cardInstanceId,
                            payment: buildSummonPaymentFromDiscountOption(activePlan),
                          })
                        }
                        className="px-4 py-2 rounded-xl text-xs font-extrabold bg-emerald-400 text-slate-950 cursor-pointer"
                      >
                        确认减费并拟态
                      </button>
                    </div>
                  </div>
                );
              })()}
              {isDynamic && chosenCand && (() => {
                const chosenOpp = state.players.find((p) => p.id === chosenCand.ownerId);
                const chosenCardObj = chosenOpp?.inPlay.find(
                  (c) => c.instanceId === chosenCand.cardInstanceId,
                );
                const dynamicComputed = chosenCardObj
                  ? computeSummonCost(
                      createRuleContext(state),
                      targetPlayer,
                      chosenCardObj,
                      'HAND',
                      ravenDynamicEls,
                      {
                        skipNatureSpirit: true,
                        skipOpponentTaxes: true,
                      },
                    )
                  : null;
                const dynamicPlans =
                  dynamicComputed && ravenDynamicEls.length > 0
                    ? enumerateAffordableDiscountPlans(
                        targetPlayer,
                        dynamicComputed,
                        ravenDynamicEls,
                      )
                    : [];
                const activeDynamicPlan =
                  dynamicPlans.find((p) => p.key === ravenDiscountKey) ?? dynamicPlans[0] ?? null;
                const effectiveDynamicPayment = activeDynamicPlan
                  ? (buildSummonPaymentFromDiscountOption(activeDynamicPlan, {
                      chosenElements: ravenDynamicEls,
                    }) ?? { chosenElements: ravenDynamicEls })
                  : { chosenElements: ravenDynamicEls };
                const dynamicPaymentCheck =
                  ravenDynamicEls.length > 0 && dynamicComputed
                    ? resolveSummonPayment(targetPlayer, dynamicComputed, effectiveDynamicPayment)
                    : { ok: false as const, message: '请至少选择 1 种不同元素' };
                return (
                  <div className="rounded-xl bg-slate-800/80 border border-violet-400/40 p-3 space-y-2.5">
                    <div className="text-xs text-violet-200 font-bold">
                      拟态《元素护符》需选择 1–4 种不同元素支付（可结合《财富之手》减费）：
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {ELEMENTS_ORDER.map((el) => {
                        const on = ravenDynamicEls.includes(el);
                        const owned =
                          targetPlayer.reserve.filter((e) => e === el).length +
                          targetPlayer.inPlay
                            .filter((c) => isSpendableEnergyContainerCard(c))
                            .reduce(
                              (sum, c) =>
                                sum + c.storedEnergies.filter((e) => e === el).length,
                              0,
                            );
                        return (
                          <button
                            key={el}
                            type="button"
                            onClick={() =>
                              setRavenDynamicEls((prev) =>
                                prev.includes(el) ? prev.filter((x) => x !== el) : [...prev, el],
                              )
                            }
                            className={`px-3 py-1.5 rounded-lg border text-xs cursor-pointer inline-flex items-center gap-1.5 ${
                              on
                                ? 'border-amber-400 bg-amber-500/20 text-amber-100'
                                : 'border-slate-600 bg-slate-900 text-slate-300'
                            }`}
                          >
                            <ElementIcon element={el} size="xs" />
                            <span>{ELEMENT_LABELS[el].zh}</span>
                            <span className="text-[10px] text-slate-400">({owned})</span>
                          </button>
                        );
                      })}
                    </div>
                    {dynamicPlans.length > 1 && (
                      <div className="rounded-lg bg-emerald-950/40 border border-emerald-400/40 p-2 space-y-1.5">
                        <div className="text-[11px] font-bold text-emerald-300">
                          《财富之手》自选减免：
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {dynamicPlans.map((plan) => {
                            const on = activeDynamicPlan?.key === plan.key;
                            const rem = expandElementCounts(plan.remainingFixed);
                            return (
                              <button
                                key={plan.key}
                                type="button"
                                onClick={() => setRavenDiscountKey(plan.key)}
                                className={`px-2.5 py-1 rounded-md border text-[11px] cursor-pointer inline-flex items-center gap-1 ${
                                  on
                                    ? 'border-emerald-300 bg-emerald-500/25 text-emerald-100 font-bold'
                                    : 'border-slate-600 bg-slate-900 text-slate-300'
                                }`}
                              >
                                <span className="text-emerald-300">减</span>
                                {plan.reducedElements.map((el, i) => (
                                  <ElementIcon key={`${el}-${i}`} element={el} size="xs" />
                                ))}
                                <span className="text-slate-500">/</span>
                                <span className="text-slate-400">付</span>
                                {rem.map((el, i) => (
                                  <ElementIcon key={`${el}-${i}`} element={el} size="xs" />
                                ))}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[11px] ${
                          dynamicPaymentCheck.ok ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        {dynamicPaymentCheck.ok
                          ? '✓ 当前所选元素费用充足'
                          : dynamicPaymentCheck.message}
                      </span>
                      <button
                        type="button"
                        disabled={!dynamicPaymentCheck.ok}
                        onClick={() =>
                          submit({
                            targetCardInstanceId: chosenCand.cardInstanceId,
                            payment: effectiveDynamicPayment,
                          })
                        }
                        className="px-4 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                      >
                        确认拟态并支付
                      </button>
                    </div>
                  </div>
                );
              })()}
            </div>
          );
        })()}

        {/* 17. 扩展 1：#65 时光护符 批量弃手牌重抽 */}
        {task.type === 'CHOOSE_MULTI_DISCARD_FOR_REDRAW' && (() => {
          const toggleCard = (id: string) =>
            setSelectedCardIds((prev) =>
              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
            );
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                《时光护符》：勾选任意 X 张手牌（可为 0 张）弃置并立刻重抽 X 张牌（已选 <strong>{selectedCardIds.length}</strong> 张）：
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {targetPlayer.hand.map((card) => (
                  <PowerCard
                    key={card.instanceId}
                    cardId={card.cardId}
                    instance={card}
                    playerCount={state.config.playerCount}
                    useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                    selected={selectedCardIds.includes(card.instanceId)}
                    actionable
                    onClick={() => toggleCard(card.instanceId)}
                  />
                ))}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => submit({ cardInstanceIds: [] })}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 border border-slate-600 text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  不弃牌（跳过重抽）
                </button>
                <button
                  type="button"
                  onClick={() => submit({ cardInstanceIds: selectedCardIds })}
                  className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
                >
                  弃 {selectedCardIds.length} 张并重抽 {selectedCardIds.length} 张
                </button>
              </div>
            </div>
          );
        })()}

        {/* 18. 扩展 1：弃 1 手牌（或可选献祭 1 场上牌：#60/#69/EK_06/SAT_02） */}
        {task.type === 'CHOOSE_DISCARD_HAND_CARD' && (() => {
          const allowInPlay = Boolean(task.payload.allowSacrificeInPlay);
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                {allowInPlay
                  ? '请选择弃置 1 张手牌，或献祭场上 1 张力量牌：'
                  : '请选择弃置 1 张手牌：'}
              </p>
              {targetPlayer.hand.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-400">手牌（点击弃置）：</div>
                  <div className="flex flex-wrap justify-center gap-3">
                    {targetPlayer.hand.map((card) => (
                      <PowerCard
                        key={card.instanceId}
                        cardId={card.cardId}
                        instance={card}
                        playerCount={state.config.playerCount}
                        useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                        actionable
                        onClick={() => submit({ kind: 'HAND', cardInstanceId: card.instanceId })}
                      />
                    ))}
                  </div>
                </div>
              )}
              {allowInPlay && targetPlayer.inPlay.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <div className="text-xs font-bold text-rose-300">场上力量牌（点击献祭）：</div>
                  <div className="flex flex-wrap justify-center gap-3">
                    {targetPlayer.inPlay.map((card) => (
                      <PowerCard
                        key={card.instanceId}
                        cardId={card.cardId}
                        instance={card}
                        playerCount={state.config.playerCount}
                        useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                        actionable
                        onClick={() => submit({ kind: 'IN_PLAY', cardInstanceId: card.instanceId })}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {/* 19. 扩展 1：#70 鼠辈夜影 从对手储备区偷取能量 */}
        {task.type === 'CHOOSE_STEAL_ENERGY' && (() => {
          const victimId = task.payload.victimPlayerId as string;
          const victim = state.players.find((p) => p.id === victimId);
          const victimReserve = victim?.reserve ?? [];
          const req = Math.min(Number(task.payload.maxSteal ?? 2), victimReserve.length);
          const toggleIdx = (idx: number) =>
            setSelectedIndices((prev) => {
              if (prev.includes(idx)) return prev.filter((x) => x !== idx);
              if (prev.length >= req) return prev;
              return [...prev, idx];
            });
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                《鼠辈夜影》：请从 <strong className="text-white">{victim?.name ?? victimId}</strong> 的个人储备区挑选 <strong>{req}</strong> 枚能量偷入你的储备区（已选 {selectedIndices.length}/{req}）：
              </p>
              <div className="flex flex-wrap gap-2">
                {victimReserve.map((el, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => toggleIdx(idx)}
                    className={`px-3 py-2 rounded-xl border cursor-pointer ${
                      selectedIndices.includes(idx)
                        ? 'border-amber-400 bg-amber-500/25'
                        : 'border-slate-700 bg-slate-800 hover:border-amber-400/70'
                    }`}
                  >
                    <ElementIcon element={el} size="sm" showLabel />
                  </button>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={selectedIndices.length !== req}
                  onClick={() =>
                    submit({ elements: selectedIndices.map((i) => victimReserve[i]!) })
                  }
                  className="px-5 py-2 rounded-xl text-xs font-extrabold bg-amber-500 text-slate-950 disabled:opacity-40 cursor-pointer"
                >
                  确认偷取 ({selectedIndices.length}/{req})
                </button>
              </div>
            </div>
          );
        })()}

        {/* 11. 同一玩家多张常时牌同时触发自选顺序 */}
        {task.type === 'RESOLVE_SIMULTANEOUS_TRIGGERS' && (() => {
          const remaining = (task.payload.remainingCardInstanceIds as string[] | undefined) ?? [];
          const cards = targetPlayer.inPlay.filter((c) => remaining.includes(c.instanceId));
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                你场上有 <strong>{cards.length}</strong> 张常时卡牌同时触发，请点击你希望<strong>先结算</strong>的那一张：
              </p>
              <div className="flex flex-wrap justify-center gap-3">
                {cards.map((card) => (
                  <PowerCard
                    key={card.instanceId}
                    cardId={card.cardId}
                    instance={card}
                    playerCount={state.config.playerCount}
                    useBgaBalanceErrata={state.config.useBgaBalanceErrata}
                    actionable
                    onClick={() => submit({ cardInstanceId: card.instanceId })}
                  />
                ))}
              </div>
            </div>
          );
        })()}
        </>
      )}
    </PeekableModal>
  );
}

function getInterruptTitle(task: InterruptTask): string {
  switch (task.type) {
    case 'DISCARD_EXCESS_ENERGY':
      return '储备区能量溢出 — 必须立即弃置';
    case 'CHOOSE_GAIN_ENERGY':
      return '选择获取能量';
    case 'CHOOSE_CARDS_FROM_REVEAL':
      return '选择卡牌决策';
    case 'CHOOSE_TEMPORAL_SHIFT':
      return task.onResolveEffectId === 'SAT_10_TEMPORAL_SHIFT'
        ? '能力标记 #10 — 移动季节指示物 ±2 格'
        : '《时光之靴》— 拨动季节轮';
    case 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE':
      return '《恶意之骰》— 回合前重掷确认';
    case 'OPPONENT_SACRIFICE_CARD':
      return '《虔诚的西拉斯》— 选择献祭场上卡牌';
    case 'PLAYER_BOUNCE_ITEM':
      return task.onResolveEffectId === 'CARD_54_SELENIAS_CODEX'
        ? '《赛琳娜的法典》— 选择收回己方魔器'
        : '《长颈阿姆苏格》— 选择收回魔器';
    case 'DISTRIBUTE_CARDS':
      return '《先知娜莉亚》— 定向分牌';
    case 'CHOOSE_OPPONENT_TARGET':
      return '《灰脸路易斯》— 选择复制目标';
    case 'CHOOSE_SACRIFICE_CARDS':
      return task.onResolveEffectId === 'CARD_37_DRAGON_SKULL'
        ? '《龙之头骨》— 选择献祭 3 张场上卡牌'
        : task.onResolveEffectId === 'CARD_44_NECROTIC_KRISS'
          ? '《死灵短剑》— 弃置或献祭 1 张神仆'
          : '选择献祭卡牌';
    case 'CHOOSE_CARD_MODE_OR_OPTION':
      return '卡牌 / 结界效果选项';
    case 'RESOLVE_SIMULTANEOUS_TRIGGERS':
      return '多张常时效果同时触发 — 选择结算顺序';
    case 'CONFIRM_SHIELD_OF_ZIRA':
      return '《齐拉之盾》— 是否替代弃牌 / 献祭';
    case 'CHOOSE_STEADFAST_DIE_OPTION':
      return '《坚定之骰》— 回合前置骰子抉择';
    case 'RESOLVE_DECK_SEARCH_KEEP_OR_RETRY':
      return '公开牌库检索 — 保留入手或重翻';
    case 'REORDER_TOP_DECK_CARDS':
      return '检视并重排牌库顶 3 张牌';
    case 'CHOOSE_RAVEN_TARGET':
      return '《篡位者渡鸦》— 选择对手魔器拟态';
    case 'CHOOSE_MULTI_DISCARD_FOR_REDRAW':
      return '《时光护符》— 选择弃置手牌重抽';
    case 'CHOOSE_DISCARD_HAND_CARD':
      return '选择弃置手牌 / 献祭场上牌';
    case 'CHOOSE_STEAL_ENERGY':
      return '《鼠辈夜影》— 从对手储备区偷取能量';
    default:
      return '请响应中断';
  }
}

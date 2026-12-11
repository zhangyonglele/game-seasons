import {
  createRuleContext,
  getAvailableEnergyInPool,
  getReserveCapacity,
  getTotalAvailableEnergiesInPool,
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
  if (revealed.length === 1 && maxSelect === 1 && revealed[0]) {
    return [revealed[0].instanceId];
  }
  return [];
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

  useEffect(() => {
    setSelectedIndices([]);
    setChosenElements([]);
    setSelectedCardIds(getInitialSelectedRevealIds(task));
    setNariaMap({});
    setMirrorFrom(null);
    setMirrorTo(null);
    setMirrorCount(1);
    setOrbSelectedSlots([]);
  }, [task]);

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
                        selected={selectedCardIds.includes(card.instanceId)}
                        onClick={() => toggleCard(card.instanceId)}
                      />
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

        {/* 7. 长颈阿姆苏格：收回 1 张场上魔器 */}
        {task.type === 'PLAYER_BOUNCE_ITEM' && (() => {
          const items = targetPlayer.inPlay.filter(
            (c) => getCardDefinition(c.cardId).category === 'ITEM',
          );
          return (
            <div className="space-y-4">
              <p className="text-sm text-slate-300">
                《长颈阿姆苏格》生效：请点击你场上的 <strong className="text-violet-300">1 张魔器（紫框）</strong> 收回手牌：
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
                .filter((c) => c.cardId === 4)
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

          return <p className="text-sm text-rose-300">未知中断处理器：{task.onResolveEffectId}</p>;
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
      return '《时光之靴》— 拨动季节轮';
    case 'CONFIRM_DIE_OF_MALICE_BEFORE_DIE':
      return '《恶意之骰》— 回合前重掷确认';
    case 'OPPONENT_SACRIFICE_CARD':
      return '《虔诚的西拉斯》— 选择献祭场上卡牌';
    case 'PLAYER_BOUNCE_ITEM':
      return '《长颈阿姆苏格》— 选择收回魔器';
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
      return '卡牌效果选项';
    case 'RESOLVE_SIMULTANEOUS_TRIGGERS':
      return '多张常时效果同时触发 — 选择结算顺序';
    default:
      return '请响应中断';
  }
}

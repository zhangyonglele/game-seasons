import {
  createRuleContext,
  getCardTransmuteYieldBonus,
  getEffectiveBaseTransmutationRate,
  hasActiveStaffOfWinterInWinter,
  type GameState,
  type PlayerState,
} from '@seasons/engine';
import { ELEMENTS_ORDER, MAX_BONUSES_PER_GAME } from '@seasons/game-data';
import { AlertTriangle, ArrowRight, Sparkles, Star, Layers } from 'lucide-react';
import { SEASON_LABELS } from '../data/cardTexts';
import {
  BONUS_ACTION_META,
  getBonusActionPenaltyPreview,
  type ConfirmableBonusActionType,
} from '../utils/bonusActions';
import { ElementIcon } from './ElementIcon';
import { PeekableModal } from './PeekableModal';

interface Props {
  state: GameState;
  player: PlayerState;
  bonusType: ConfirmableBonusActionType;
  spendableEnergyTotal: number;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  enableShortcut?: boolean;
  onClose: () => void;
  onConfirm: () => void;
}

export function BonusActionConfirmModal({
  state,
  player,
  bonusType,
  spendableEnergyTotal,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
  onClose,
  onConfirm,
}: Props) {
  const meta = BONUS_ACTION_META[bonusType];
  const penalty = getBonusActionPenaltyPreview(player.bonusesUsed);
  const staffWinterActive = hasActiveStaffOfWinterInWinter(state, player);
  const naturalBalanceActive = state.board.activeEnchantmentId === 'POD_09_NATURAL_BALANCE';
  const cardTransmuteBonus = getCardTransmuteYieldBonus(
    createRuleContext(state),
    player,
    'REGULAR',
  );
  const currentActionBonus = player.turnFlags.transmuteBonusFromAction;
  const nextActionBonus = currentActionBonus + 1;

  const confirmButtonClass =
    bonusType === 'ENHANCED_TRANSMUTATION'
      ? 'bg-gradient-to-r from-fuchsia-500 to-pink-500 text-white hover:brightness-110 shadow-lg shadow-fuchsia-500/25'
      : bonusType === 'ENHANCED_DRAW'
        ? 'bg-gradient-to-r from-violet-500 to-indigo-500 text-white hover:brightness-110 shadow-lg shadow-violet-500/25'
        : 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 hover:brightness-110 shadow-lg shadow-amber-500/25';

  const headerIconBoxClass =
    bonusType === 'ENHANCED_TRANSMUTATION'
      ? 'bg-fuchsia-500/20 border-fuchsia-400/50 text-fuchsia-200'
      : bonusType === 'ENHANCED_DRAW'
        ? 'bg-violet-500/20 border-violet-400/50 text-violet-200'
        : 'bg-amber-500/20 border-amber-400/50 text-amber-200';

  const panelBorderClass =
    bonusType === 'ENHANCED_TRANSMUTATION'
      ? 'border-fuchsia-400/50'
      : bonusType === 'ENHANCED_DRAW'
        ? 'border-violet-400/50'
        : 'border-amber-400/50';

  const freeSlotsBefore = Math.max(0, player.summoningGauge - player.inPlay.length);
  const freeSlotsAfter = Math.max(0, player.summoningGauge + 1 - player.inPlay.length);

  return (
    <PeekableModal
      minimized={minimized}
      onMinimizedChange={onMinimizedChange}
      dockTitle={`确认：${meta.shortLabel}`}
      dockBadge="奖励行动待确认"
      dockSubtitle={`将消耗第 ${penalty.nextUsed}/${MAX_BONUSES_PER_GAME} 次（新增 -${penalty.deltaPenalty} 分）`}
      accent="amber"
      onClose={onClose}
      enableShortcut={enableShortcut}
      backdropClassName="z-40 bg-slate-950/75 backdrop-blur-sm"
      panelClassName={`w-full max-w-lg rounded-2xl border ${panelBorderClass} bg-slate-900 shadow-2xl p-6 space-y-4`}
    >
      {({ peekButton, dragHeaderProps }) => (
        <>
          {/* 顶栏 */}
          <div
            onPointerDown={dragHeaderProps.onPointerDown}
            title={dragHeaderProps.title}
            className={`flex items-start justify-between gap-3 border-b border-slate-700/80 pb-3 ${dragHeaderProps.className}`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${headerIconBoxClass}`}
              >
                {bonusType === 'ENHANCED_TRANSMUTATION' ? (
                  <Sparkles className="w-4.5 h-4.5" />
                ) : bonusType === 'INCREASE_SUMMONING_GAUGE' ? (
                  <Star className="w-4.5 h-4.5" />
                ) : (
                  <Layers className="w-4.5 h-4.5" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold tracking-wider uppercase text-amber-300/90">
                  奖励行动确认
                </div>
                <h3 className="text-base font-extrabold text-white mt-0.5">
                  {meta.symbol} {meta.label}
                </h3>
              </div>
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

          {/* 终局罚分与次数消耗卡片 */}
          <div className="rounded-xl border border-rose-400/40 bg-rose-950/35 px-3.5 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-bold text-rose-200">
                消耗第 {penalty.nextUsed} / {MAX_BONUSES_PER_GAME} 次奖励行动
              </span>
              <div className="flex items-center gap-1.5" aria-label="奖励槽位预览">
                {Array.from({ length: MAX_BONUSES_PER_GAME }, (_, idx) => {
                  const alreadyUsed = idx < penalty.usedCount;
                  const consumingNow = idx === penalty.usedCount;
                  return (
                    <span
                      key={idx}
                      className={`h-2.5 w-6 rounded-full border transition-all ${
                        alreadyUsed
                          ? 'bg-rose-500/85 border-rose-300/70'
                          : consumingNow
                            ? 'bg-amber-400 border-amber-200 attention-pulse-once shadow-[0_0_8px_rgba(251,191,36,0.75)]'
                            : 'bg-slate-800 border-slate-600'
                      }`}
                      title={
                        alreadyUsed
                          ? `第 ${idx + 1} 次已使用`
                          : consumingNow
                            ? `本次将消耗第 ${idx + 1} 次`
                            : `第 ${idx + 1} 次可用`
                      }
                    />
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">
                终局奖励罚分：
                <strong className="text-slate-200 mx-1">-{penalty.currentPenalty} 分</strong>
                <ArrowRight className="inline w-3 h-3 text-slate-400 mx-0.5" />
                <strong className="text-rose-300 mx-1">-{penalty.nextPenalty} 分</strong>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-rose-500/25 border border-rose-400/50 text-rose-200 font-extrabold text-[11px]">
                本次净扣 -{penalty.deltaPenalty} 分 · 剩余 {penalty.remainingAfter} 次
              </span>
            </div>
          </div>

          {/* 效果详情与实时数值预览 */}
          <div className="rounded-xl border border-slate-700/80 bg-slate-950/65 p-3.5 space-y-3">
            <p className="text-xs text-slate-200 leading-relaxed">{meta.detail}</p>

            {bonusType === 'ENHANCED_TRANSMUTATION' && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs bg-fuchsia-950/40 border border-fuchsia-400/35 rounded-lg px-3 py-2">
                  <span className="text-fuchsia-200 font-semibold">本回合常规晶化额外加成</span>
                  <span className="font-extrabold text-fuchsia-100 flex items-center gap-1.5">
                    <span className="text-slate-300">+{currentActionBonus}/枚</span>
                    <ArrowRight className="w-3.5 h-3.5 text-fuchsia-300" />
                    <span className="text-fuchsia-200">+{nextActionBonus}/枚</span>
                  </span>
                </div>

                {/* 当季 4 元素单价变化预览 */}
                <div className="space-y-1.5">
                  <div className="text-[11px] text-slate-400 flex items-center justify-between gap-2">
                    <span>当季（{SEASON_LABELS[state.board.season].zh}）每枚晶化收益预览</span>
                    <div className="flex items-center gap-2">
                      {naturalBalanceActive && (
                        <span className="text-violet-300">自然平衡(基础2)</span>
                      )}
                      {staffWinterActive && !naturalBalanceActive && (
                        <span className="text-cyan-300">凛冬法杖(储备=土3)</span>
                      )}
                      {state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' && (
                        <span className="text-indigo-300">含伊奥恩赐 +1</span>
                      )}
                      {cardTransmuteBonus > 0 && (
                        <span className="text-emerald-300">含伊奥钱袋 +{cardTransmuteBonus}</span>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {ELEMENTS_ORDER.map((el) => {
                      const ek07Bonus =
                        state.board.activeEnchantmentId === 'EK_07_IOS_BOUNTY' ? 1 : 0;
                      const baseRate = getEffectiveBaseTransmutationRate(state, player, {
                        source: 'RESERVE',
                        element: el,
                      });
                      const beforeRate =
                        baseRate + cardTransmuteBonus + currentActionBonus + ek07Bonus;
                      const afterRate = beforeRate + 1;
                      return (
                        <div
                          key={el}
                          className="flex flex-col items-center gap-1 py-1.5 px-1 rounded-lg bg-slate-900 border border-slate-800"
                        >
                          <ElementIcon element={el} size="xs" />
                          <div className="text-[11px] font-bold flex items-center gap-0.5">
                            <span className="text-slate-400">{beforeRate}</span>
                            <span className="text-slate-500">→</span>
                            <span className="text-fuchsia-300">{afterRate}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {currentActionBonus > 0 && (
                  <div className="text-[11px] text-fuchsia-200/90 bg-fuchsia-500/10 border border-fuchsia-400/30 rounded-lg px-2.5 py-1.5">
                    本回合已激活 {currentActionBonus} 层强化晶化，确认后将叠加至每枚 +{nextActionBonus} 水晶。
                  </div>
                )}

                {spendableEnergyTotal === 0 && (
                  <div className="flex items-start gap-1.5 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-lg px-2.5 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                    <span>
                      当前储备区与水之护符暂无能量；激活后本回合通过卡牌或效果新获得的能量仍可享受此加成。
                    </span>
                  </div>
                )}
              </div>
            )}

            {bonusType === 'INCREASE_SUMMONING_GAUGE' && (
              <div className="flex items-center justify-between text-xs bg-amber-950/35 border border-amber-400/35 rounded-lg px-3 py-2.5">
                <div className="space-y-0.5">
                  <div className="text-amber-200 font-semibold">召唤等级上限变化</div>
                  <div className="text-[11px] text-slate-400">
                    场上剩余空位：{freeSlotsBefore} 格 → {freeSlotsAfter} 格
                  </div>
                </div>
                <div className="font-extrabold text-sm flex items-center gap-1.5">
                  <span className="text-slate-300">
                    {player.inPlay.length}/{player.summoningGauge}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-amber-300" />
                  <span className="text-amber-300">
                    {player.inPlay.length}/{player.summoningGauge + 1}
                  </span>
                </div>
              </div>
            )}

            {bonusType === 'ENHANCED_DRAW' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs bg-violet-950/40 border border-violet-400/35 rounded-lg px-3 py-2">
                  <span className="text-violet-200 font-semibold">翻牌选留预览</span>
                  <span className="font-bold text-violet-100">
                    翻开 2 张选留 1 张 · 牌库余 {state.drawPile.length} 张
                  </span>
                </div>
                <div className="flex items-start gap-1.5 text-[11px] text-amber-200 bg-amber-500/10 border border-amber-400/30 rounded-lg px-2.5 py-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                  <span>此操作会立即翻开未知牌库顶牌，确认激活后无法通过「撤销」回退。</span>
                </div>
              </div>
            )}
          </div>

          {/* 底部按钮 */}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-semibold bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 cursor-pointer"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className={`px-5 py-2 rounded-xl text-sm font-extrabold cursor-pointer transition-all ${confirmButtonClass}`}
            >
              确认激活（-{penalty.deltaPenalty} 分）
            </button>
          </div>
        </>
      )}
    </PeekableModal>
  );
}

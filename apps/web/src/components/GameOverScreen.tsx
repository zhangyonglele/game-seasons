import { isDieOfDestinyEnabled, type GameState } from '@seasons/engine';
import { Crown, RotateCcw, Home } from 'lucide-react';
import { useGameStore } from '../store/gameStore';
import { PeekableModal } from './PeekableModal';

interface Props {
  state: GameState;
  minimized: boolean;
  onMinimizedChange: (minimized: boolean) => void;
  enableShortcut?: boolean;
}

export function GameOverScreen({
  state,
  minimized,
  onMinimizedChange,
  enableShortcut = true,
}: Props) {
  const matchOptions = useGameStore((s) => s.matchOptions);
  const startLocalMatch = useGameStore((s) => s.startLocalMatch);
  const returnToHome = useGameStore((s) => s.returnToHome);
  const isOnlineMatch = useGameStore((s) => s.isOnlineMatch);
  const online = useGameStore((s) => s.online);
  const rematchOnlineGame = useGameStore((s) => s.rematchOnlineGame);
  const leaveOnlineRoom = useGameStore((s) => s.leaveOnlineRoom);

  const isOnlineHost = Boolean(
    isOnlineMatch && online.room && online.room.hostId === online.playerId,
  );

  const scores = [...(state.finalScores ?? [])].sort((a, b) => {
    if (b.totalPrestige !== a.totalPrestige) return b.totalPrestige - a.totalPrestige;
    return b.cardsInPlayCount - a.cardsInPlayCount;
  });

  const winnerSet = new Set(state.winnerIds ?? []);
  const showDestinyColumn =
    isDieOfDestinyEnabled(state.board.activeEnchantmentId) ||
    scores.some((s) => (s.destinyPoints ?? 0) > 0 || (s.destinyBonus ?? 0) > 0);
  const winnerNames = scores
    .filter((s) => winnerSet.has(s.playerId))
    .map((s) => state.players.find((p) => p.id === s.playerId)?.name ?? s.playerId);

  return (
    <PeekableModal
      minimized={minimized}
      onMinimizedChange={onMinimizedChange}
      dockTitle="终局算分结算"
      dockBadge="复盘战局中"
      dockSubtitle={`胜者：${winnerNames.join(' & ')} · 点击返回榜单`}
      accent="amber"
      enableShortcut={enableShortcut}
      backdropClassName="z-50 bg-slate-950/90 backdrop-blur-md overflow-y-auto"
      panelClassName="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-3xl border border-amber-400/40 bg-slate-900 shadow-2xl p-8 space-y-6"
    >
      {({ peekButton, dragHeaderProps }) => (
        <>
          <div
            onPointerDown={dragHeaderProps.onPointerDown}
            title={dragHeaderProps.title}
            className={`relative text-center space-y-2 ${dragHeaderProps.className}`}
          >
            <div className="flex justify-end sm:absolute sm:right-0 sm:top-0">
              {peekButton}
            </div>
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-amber-400/20 border border-amber-400/50 text-amber-300">
              <Crown className="w-8 h-8" />
            </div>
            <h2 className="text-3xl font-extrabold text-white">三年锦标赛圆满落幕</h2>
            <p className="text-lg text-amber-300 font-semibold">
              大法师桂冠：{winnerNames.join(' & ')}
              {winnerNames.length > 1 ? '（共享胜利）' : ''}
            </p>
            <p className="text-xs text-slate-400">
              共历经 {state.board.round} 轮 · 对局种子 #{state.initialSeed} · 平局决胜依据：场上已召唤卡牌总数
            </p>
          </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-700/80">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-800/90 text-slate-300 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">排名</th>
                <th className="px-4 py-3">法师</th>
                <th className="px-4 py-3 text-right">水晶</th>
                <th className="px-4 py-3 text-right">场上牌分</th>
                <th className="px-4 py-3 text-right">终局牌加分</th>
                <th className="px-4 py-3 text-right">能力标记</th>
                {showDestinyColumn && (
                  <th className="px-4 py-3 text-right text-amber-200">命运点奖励</th>
                )}
                <th className="px-4 py-3 text-right">手牌罚分</th>
                <th className="px-4 py-3 text-right">奖励扣分</th>
                <th className="px-4 py-3 text-right">场上牌数</th>
                <th className="px-4 py-3 text-right text-amber-300">最终声望</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {scores.map((sc, idx) => {
                const player = state.players.find((p) => p.id === sc.playerId)!;
                const isWinner = winnerSet.has(sc.playerId);
                return (
                  <tr
                    key={sc.playerId}
                    className={isWinner ? 'bg-amber-500/10 text-white font-semibold' : 'text-slate-300'}
                  >
                    <td className="px-4 py-3">
                      {isWinner ? (
                        <span className="inline-flex items-center gap-1 text-amber-300 font-bold">
                          <Crown className="w-4 h-4" /> #1
                        </span>
                      ) : (
                        `#${idx + 1}`
                      )}
                    </td>
                    <td className="px-4 py-3">{player.name}</td>
                    <td className="px-4 py-3 text-right text-fuchsia-300">+{sc.crystals}</td>
                    <td className="px-4 py-3 text-right text-sky-300">
                      {sc.cardPrestige >= 0 ? `+${sc.cardPrestige}` : sc.cardPrestige}
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-300">+{sc.endGameBonus}</td>
                    <td className="px-4 py-3 text-right text-violet-300">
                      {(sc.specialAbilityBonus ?? 0) >= 0
                        ? `+${sc.specialAbilityBonus ?? 0}`
                        : sc.specialAbilityBonus}
                    </td>
                    {showDestinyColumn && (
                      <td className="px-4 py-3 text-right text-amber-300">
                        ✦{sc.destinyPoints ?? 0}
                        {(sc.destinyBonus ?? 0) > 0 ? ` (+${sc.destinyBonus})` : ''}
                      </td>
                    )}
                    <td className="px-4 py-3 text-right text-rose-300">-{sc.handPenalty}</td>
                    <td className="px-4 py-3 text-right text-rose-300">-{sc.bonusPenalty}</td>
                    <td className="px-4 py-3 text-right text-slate-300">{sc.cardsInPlayCount} 张</td>
                    <td className="px-4 py-3 text-right text-xl font-extrabold text-amber-300">
                      {sc.totalPrestige}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-center gap-4 pt-2">
          {!isOnlineMatch && matchOptions && (
            <button
              type="button"
              onClick={() =>
                startLocalMatch({
                  ...matchOptions,
                  seed: undefined,
                })
              }
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              再来一局
            </button>
          )}
          {isOnlineHost && (
            <button
              type="button"
              onClick={rematchOnlineGame}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-bold bg-amber-500 text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              再来一局（返回备战室）
            </button>
          )}
          {isOnlineMatch && (
            <button
              type="button"
              onClick={leaveOnlineRoom}
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold bg-slate-800 text-slate-100 border border-slate-600 hover:bg-slate-700 cursor-pointer"
            >
              返回联机大厅
            </button>
          )}
          <button
            type="button"
            onClick={returnToHome}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-xl font-semibold bg-slate-800 text-slate-100 border border-slate-600 hover:bg-slate-700 cursor-pointer"
          >
            <Home className="w-4 h-4" />
            返回首页配置
          </button>
        </div>
        </>
      )}
    </PeekableModal>
  );
}

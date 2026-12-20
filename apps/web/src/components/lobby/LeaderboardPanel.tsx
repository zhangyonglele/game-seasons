import type { LeaderboardEntry } from '@seasons/protocol';
import { Award, Crown, Medal, Trophy } from 'lucide-react';
import { MageAvatar } from './lobbyHelpers';

interface LeaderboardPanelProps {
  entries: readonly LeaderboardEntry[];
  myPlayerId: string | null;
  fillHeight?: boolean;
  className?: string;
}

function getRankBadgeStyle(rank: number): {
  container: string;
  label: string;
  icon: 'crown' | 'medal' | 'award' | null;
} {
  if (rank === 1) {
    return {
      container:
        'bg-gradient-to-br from-amber-400/25 to-yellow-500/15 border-amber-400/50 text-amber-300',
      label: '1',
      icon: 'crown',
    };
  }
  if (rank === 2) {
    return {
      container:
        'bg-gradient-to-br from-slate-300/20 to-slate-400/10 border-slate-300/45 text-slate-200',
      label: '2',
      icon: 'medal',
    };
  }
  if (rank === 3) {
    return {
      container:
        'bg-gradient-to-br from-orange-400/20 to-amber-700/15 border-orange-400/45 text-orange-300',
      label: '3',
      icon: 'award',
    };
  }
  return {
    container: 'bg-slate-900 border-slate-800 text-slate-400',
    label: String(rank),
    icon: null,
  };
}

export function LeaderboardPanel({
  entries,
  myPlayerId,
  fillHeight = false,
  className = '',
}: LeaderboardPanelProps) {
  const myEntry = myPlayerId ? entries.find((e) => e.playerId === myPlayerId) : undefined;

  return (
    <div
      className={`rounded-3xl border border-slate-700/80 bg-slate-900/94 shadow-xl overflow-hidden flex flex-col ${
        fillHeight ? 'xl:h-full' : ''
      } ${className}`}
    >
      <div className="shrink-0 px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="w-4 h-4 text-amber-400 shrink-0" />
          <h3 className="text-sm font-extrabold text-white truncate">大法师排行榜</h3>
        </div>
        <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/30">
          {myEntry ? `我的排名 #${myEntry.rank}` : 'ELO 积分榜'}
        </span>
      </div>

      <div
        className={`p-3 overflow-y-auto space-y-2 ${
          fillHeight ? 'max-h-[320px] xl:max-h-none xl:flex-1 xl:min-h-0' : 'max-h-[290px]'
        }`}
      >
        {entries.length === 0 ? (
          <div className="h-full min-h-[220px] py-7 px-4 flex flex-col items-center justify-center text-center space-y-2">
            <div className="w-10 h-10 mx-auto rounded-2xl bg-amber-500/10 border border-amber-400/25 flex items-center justify-center">
              <Trophy className="w-5 h-5 text-amber-300/70" />
            </div>
            <div className="text-xs font-bold text-slate-300">榜首虚位以待</div>
            <p className="text-[11px] text-slate-500 leading-relaxed max-w-[240px]">
              注册轻账号并完成多人联机对战后即刻计入 ELO 与胜率榜单（历史战绩统计永久保留）。
            </p>
          </div>
        ) : (
          entries.map((entry) => {
            const isMe = entry.playerId === myPlayerId;
            const rankMeta = getRankBadgeStyle(entry.rank);
            return (
              <div
                key={entry.playerId}
                className={`rounded-2xl border px-3 py-2 flex items-center justify-between gap-2.5 transition-all ${
                  isMe
                    ? 'bg-amber-950/25 border-amber-400/45 shadow-sm shadow-amber-500/10'
                    : entry.rank === 1
                      ? 'bg-slate-950/75 border-amber-500/25'
                      : 'bg-slate-950/60 border-slate-800/90'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-7 h-7 rounded-xl border flex items-center justify-center text-[11px] font-black shrink-0 ${rankMeta.container}`}
                    title={`第 ${entry.rank} 名`}
                  >
                    {rankMeta.icon === 'crown' ? (
                      <Crown className="w-3.5 h-3.5" />
                    ) : rankMeta.icon === 'medal' ? (
                      <Medal className="w-3.5 h-3.5" />
                    ) : rankMeta.icon === 'award' ? (
                      <Award className="w-3.5 h-3.5" />
                    ) : (
                      rankMeta.label
                    )}
                  </div>

                  <MageAvatar
                    name={entry.nickname}
                    seed={entry.playerId}
                    online={entry.online}
                    size="xs"
                  />

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-white truncate">
                        {entry.nickname}
                      </span>
                      {isMe && (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-400/20 text-amber-200 font-bold shrink-0">
                          我
                        </span>
                      )}
                      {entry.isAccount ? (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-300 border border-sky-400/25 font-semibold shrink-0">
                          轻账号
                        </span>
                      ) : (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-400 font-semibold shrink-0">
                          游客
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5 flex-wrap">
                      <span>
                        {entry.wins}胜/{entry.gamesPlayed}局
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-emerald-300/90 font-semibold">
                        胜率 {entry.winRate}%
                      </span>
                      <span className="text-slate-600">·</span>
                      <span>最高 {entry.highestPrestige}</span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-sm font-black font-mono text-amber-300 leading-tight">
                    {entry.eloRating}
                  </div>
                  <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                    ELO
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

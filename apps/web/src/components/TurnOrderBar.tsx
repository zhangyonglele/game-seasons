import type { Season } from '@seasons/game-data';
import type { GamePhase } from '@seasons/protocol';
import { Bot, Check, ChevronDown, ChevronRight, Crown, Sparkles } from 'lucide-react';
import { memo } from 'react';
import { getTurnOrderTooltip, type PlayerTurnOrderEntry } from '../utils/turnOrder';
import {
  ArcaneDivider,
  SEASON_CHROME_THEMES,
  SeasonGlyphIcon,
  SorcererMedallion,
  getPlayerBoardTheme,
} from './ArcaneTheme';

const PLAYER_COLOR_DOT: Record<string, string> = {
  blue: 'bg-sky-400',
  green: 'bg-emerald-400',
  yellow: 'bg-amber-400',
  red: 'bg-rose-400',
};

export interface PlayerOrderBadgeProps {
  entry: PlayerTurnOrderEntry;
  totalPlayers: number;
  phase?: GamePhase;
  /** 是否在起始玩家旁附加“起始”文字（适合空间充裕的底部己方面板） */
  showFirstLabel?: boolean;
  /** 是否在非起始位次旁附加“顺位”文字 */
  showRankSuffix?: boolean;
  /** 本阶段已完成行动时是否展示微型对勾 */
  showDoneCheck?: boolean;
  size?: 'xs' | 'sm';
  className?: string;
}

/**
 * 紧凑玩家执行位次角标（用于左侧对手席、底部己方面板及序章玩家标签）。
 */
export const PlayerOrderBadge = memo(function PlayerOrderBadge({
  entry,
  totalPlayers,
  phase,
  showFirstLabel = false,
  showRankSuffix = false,
  showDoneCheck = false,
  size = 'xs',
  className = '',
}: PlayerOrderBadgeProps) {
  const tooltip = getTurnOrderTooltip(entry, totalPlayers, phase);
  const isPrelude = phase === 'PRELUDE_DRAFT' || phase === 'PRELUDE_SPLIT';

  const toneClass = entry.isInterruptTarget
    ? 'bg-indigo-500/25 border-indigo-400/75 text-indigo-100'
    : entry.isFirstPlayer
      ? 'bg-amber-500/20 border-amber-400/65 text-amber-200'
      : entry.status === 'active'
        ? 'bg-amber-500/15 border-amber-400/55 text-amber-200'
        : showDoneCheck && entry.status === 'done' && !isPrelude && phase !== 'GAME_OVER'
          ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
          : 'bg-slate-800/90 border-slate-600/70 text-slate-300';

  const sizeClass =
    size === 'sm'
      ? 'px-1.5 py-0.5 text-[11px] gap-1'
      : 'px-1.5 py-[1px] text-[10px] gap-0.5';

  return (
    <span
      title={tooltip}
      className={`inline-flex items-center rounded-md border font-mono font-extrabold leading-tight shrink-0 select-none ${toneClass} ${sizeClass} ${className}`}
    >
      {entry.isFirstPlayer && (
        <Crown
          className={`${size === 'sm' ? 'w-3 h-3' : 'w-2.5 h-2.5'} text-amber-300 shrink-0`}
        />
      )}
      <span>#{entry.rank}</span>
      {entry.isFirstPlayer && showFirstLabel && (
        <span className="font-sans font-bold">起始</span>
      )}
      {!entry.isFirstPlayer && showRankSuffix && (
        <span className="font-sans font-semibold opacity-85">顺位</span>
      )}
      {showDoneCheck && entry.status === 'done' && !isPrelude && phase !== 'GAME_OVER' && (
        <Check className="w-2.5 h-2.5 text-emerald-300 shrink-0" />
      )}
    </span>
  );
});

export interface TurnOrderBarProps {
  entries: readonly PlayerTurnOrderEntry[];
  viewerPlayerId: string;
  botPlayerIds: ReadonlySet<string>;
  phase: GamePhase;
  isBotTurn?: boolean;
  isSpectator?: boolean;
  showPoolDrawRitual?: boolean;
  isTimeDieSealBeat?: boolean;
  /** 排布方向：horizontal（顶部横向条）或 vertical（主区域左侧纵置轨） */
  orientation?: 'horizontal' | 'vertical';
  /** 纵置模式下展示在顶部的当前阶段徽标文案 */
  phaseLabel?: string;
  /** 当前季节（用于纵置顺位轨的四季边缘色调与纹章呼应） */
  season?: Season;
}

/**
 * 「本轮执行顺位」组件：
 * 支持顶部横向条与游戏主区域左侧纵置顺位轨，完整呈现 #1 -> #2 -> #3 -> #4 顺时针执行链、
 * 起始玩家皇冠、当前行动/中断高亮、已完成勾选与“我”的标识。
 */
export const TurnOrderBar = memo(function TurnOrderBar({
  entries,
  viewerPlayerId,
  botPlayerIds,
  phase,
  isBotTurn = false,
  isSpectator = false,
  showPoolDrawRitual = false,
  isTimeDieSealBeat = false,
  orientation = 'horizontal',
  phaseLabel,
  season = 'winter',
}: TurnOrderBarProps) {
  if (entries.length === 0) return null;

  const totalPlayers = entries.length;
  const seasonChrome = SEASON_CHROME_THEMES[season];

  if (orientation === 'vertical') {
    return (
      <aside
        data-tutorial-target="turn-order-bar"
        aria-label="本轮玩家执行顺位"
        className={`relative w-[126px] xl:w-[138px] shrink-0 border-r border-amber-200/15 bg-gradient-to-b ${seasonChrome.railTint} py-3 px-2 flex flex-col gap-2.5 overflow-y-auto select-none shadow-[inset_-1px_0_0_rgba(251,191,36,0.06)]`}
      >
        {/* 顶部当前阶段徽标 + 顺位标题 */}
        <div className="flex flex-col items-center gap-1.5 shrink-0">
          {phaseLabel && (
            <span
              className={`w-full inline-flex items-center justify-center gap-1.5 text-center px-2 py-1 rounded-xl text-[11px] font-extrabold bg-gradient-to-b ${seasonChrome.plaqueBg} border text-amber-100 shadow-[0_2px_10px_rgba(2,6,23,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] truncate`}
            >
              <SeasonGlyphIcon season={season} className="w-3 h-3 opacity-90" />
              <span className="truncate">{phaseLabel}</span>
            </span>
          )}
          <div className="w-full flex items-center justify-center gap-1.5 pt-0.5">
            <ArcaneDivider className="flex-1" />
            <span className="text-[10px] font-bold tracking-widest text-amber-200/75 shrink-0">
              顺位
            </span>
            <ArcaneDivider className="flex-1" />
          </div>
        </div>

        {/* 纵向顺位执行链 */}
        <div className="flex flex-col items-center gap-1 w-full">
          {entries.map((entry, idx) => {
            const isViewer = !isSpectator && entry.player.id === viewerPlayerId;
            const isBot = botPlayerIds.has(entry.player.id);
            const isActingNow =
              !showPoolDrawRitual && !isTimeDieSealBeat && entry.status === 'active';
            const isDone =
              !showPoolDrawRitual &&
              !isTimeDieSealBeat &&
              entry.status === 'done' &&
              phase !== 'GAME_OVER';
            const showBotPulse = isActingNow && isBot && isBotTurn;

            const isViewerActiveHuman = isActingNow && isViewer && !isBot;

            const cardClass = entry.isInterruptTarget
              ? 'border-indigo-400/85 bg-indigo-500/20 text-indigo-100 shadow-sm shadow-indigo-500/25'
              : isViewerActiveHuman
                ? 'border-amber-300 bg-gradient-to-br from-amber-500/30 to-orange-500/20 text-amber-50 shadow-md shadow-amber-500/30 ring-1 ring-amber-300/65'
                : isActingNow
                  ? 'border-amber-400 bg-amber-500/20 text-amber-100 shadow-sm shadow-amber-500/25'
                  : isDone
                    ? 'border-emerald-500/30 bg-slate-900/65 text-slate-400'
                    : isViewer
                      ? 'border-sky-400/50 bg-slate-900/85 text-slate-100'
                      : 'border-slate-700/80 bg-slate-900/75 text-slate-300';

            const playerTheme = getPlayerBoardTheme(entry.player.color);

            return (
              <div key={entry.player.id} className="w-full flex flex-col items-center gap-1">
                <div
                  title={getTurnOrderTooltip(entry, totalPlayers, phase)}
                  className={`relative overflow-hidden w-full rounded-xl border px-2 py-1.5 transition-all space-y-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] ${cardClass}`}
                >
                  {/* 顶部法师秘社细色带 */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${playerTheme.crestBand} ${
                      isDone ? 'opacity-30' : 'opacity-80'
                    }`}
                  />
                  {/* 第 1 行：位次/皇冠 + 状态标签 */}
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`inline-flex items-center gap-0.5 font-mono font-extrabold text-[10px] shrink-0 ${
                        entry.isFirstPlayer
                          ? 'text-amber-300'
                          : isActingNow
                            ? 'text-amber-200'
                            : 'text-slate-400'
                      }`}
                    >
                      {entry.isFirstPlayer && (
                        <Crown className="w-3 h-3 text-amber-300 shrink-0" />
                      )}
                      #{entry.rank}
                    </span>

                    {entry.isInterruptTarget ? (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-[0.5px] rounded bg-indigo-500/35 border border-indigo-300/50 text-[9px] font-bold text-indigo-100 shrink-0">
                        <Sparkles className="w-2.5 h-2.5" />
                        中断
                      </span>
                    ) : isViewerActiveHuman ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-[0.5px] rounded bg-amber-300 text-slate-950 text-[9px] font-black shrink-0 shadow-sm">
                        <span className="relative flex h-1.5 w-1.5">
                          <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-slate-950" />
                        </span>
                        {phase === 'PLAYER_TURN' ? '你的回合' : '轮到你'}
                      </span>
                    ) : isActingNow ? (
                      <span className="px-1.5 py-[0.5px] rounded bg-amber-400/25 text-[9px] font-extrabold text-amber-200 shrink-0">
                        {showBotPulse
                          ? phase === 'ROUND_ROLL_DICE'
                            ? '摇骰中'
                            : '思考中'
                          : entry.statusLabel}
                      </span>
                    ) : isDone ? (
                      <Check className="w-3 h-3 text-emerald-400 shrink-0" />
                    ) : (
                      <span className="text-[9px] text-slate-500 shrink-0">待行动</span>
                    )}
                  </div>

                  {/* 第 2 行：颜色徽章 + 玩家名 + 我/Bot 标 */}
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={isDone ? 'opacity-55' : ''}>
                      <SorcererMedallion color={entry.player.color} size="xs" />
                    </span>
                    <span
                      className={`text-[11px] font-bold truncate flex-1 min-w-0 ${
                        isActingNow || entry.isInterruptTarget
                          ? 'text-white'
                          : isDone
                            ? 'text-slate-400'
                            : 'text-slate-200'
                      }`}
                    >
                      {entry.player.name}
                    </span>

                    {isViewer && (
                      <span className="px-1 py-[0.5px] rounded bg-sky-500/20 border border-sky-400/40 text-[9px] font-bold text-sky-200 shrink-0">
                        我
                      </span>
                    )}

                    {isBot && (
                      <Bot
                        className={`w-3 h-3 shrink-0 ${
                          showBotPulse ? 'text-cyan-300 animate-pulse' : 'text-cyan-300/70'
                        }`}
                      />
                    )}
                  </div>
                </div>

                {idx < entries.length - 1 && (
                  <div className="flex flex-col items-center -my-0.5 text-amber-300/45" aria-hidden="true">
                    <span className="w-px h-1.5 bg-gradient-to-b from-amber-300/45 to-amber-300/20" />
                    <ChevronDown className="w-3 h-3 -mt-1 shrink-0" />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>
    );
  }

  return (
    <div
      data-tutorial-target="turn-order-bar"
      aria-label="本轮玩家执行顺位"
      className="flex flex-wrap items-center gap-1 px-2.5 py-1 rounded-2xl bg-slate-950/70 border border-slate-700/75 backdrop-blur-sm shadow-sm min-w-0"
    >
      <span className="text-[10px] font-bold tracking-wide text-slate-400 pr-1 select-none shrink-0">
        顺位
      </span>

      {entries.map((entry, idx) => {
        const isViewer = !isSpectator && entry.player.id === viewerPlayerId;
        const isBot = botPlayerIds.has(entry.player.id);
        const isActingNow =
          !showPoolDrawRitual && !isTimeDieSealBeat && entry.status === 'active';
        const isDone =
          !showPoolDrawRitual && !isTimeDieSealBeat && entry.status === 'done' && phase !== 'GAME_OVER';
        const showBotPulse = isActingNow && isBot && isBotTurn;

        const chipClass = entry.isInterruptTarget
          ? 'border-indigo-400/80 bg-indigo-500/20 text-indigo-100 shadow-sm shadow-indigo-500/20'
          : isActingNow
            ? 'border-amber-400 bg-amber-500/20 text-amber-100 shadow-sm shadow-amber-500/20'
            : isDone
              ? 'border-emerald-500/30 bg-slate-900/70 text-slate-400'
              : isViewer
                ? 'border-sky-400/50 bg-slate-900/85 text-slate-100'
                : 'border-slate-700/80 bg-slate-900/75 text-slate-300';

        return (
          <div key={entry.player.id} className="inline-flex items-center gap-1 min-w-0">
            <div
              title={getTurnOrderTooltip(entry, totalPlayers, phase)}
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xl border text-[11px] transition-all min-w-0 ${chipClass}`}
            >
              {/* 位次与起始皇冠 */}
              <span
                className={`inline-flex items-center gap-0.5 font-mono font-extrabold text-[10px] shrink-0 ${
                  entry.isFirstPlayer
                    ? 'text-amber-300'
                    : isActingNow
                      ? 'text-amber-200'
                      : 'text-slate-400'
                }`}
              >
                {entry.isFirstPlayer && <Crown className="w-3 h-3 text-amber-300 shrink-0" />}
                #{entry.rank}
              </span>

              {/* 玩家颜色点 + 名称 */}
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  PLAYER_COLOR_DOT[entry.player.color] ?? 'bg-slate-400'
                } ${isDone ? 'opacity-60' : ''}`}
              />
              <span
                className={`font-bold max-w-[78px] truncate ${
                  isActingNow || entry.isInterruptTarget
                    ? 'text-white'
                    : isDone
                      ? 'text-slate-400'
                      : 'text-slate-200'
                }`}
              >
                {entry.player.name}
              </span>

              {isViewer && (
                <span className="px-1 py-[0.5px] rounded bg-sky-500/20 border border-sky-400/40 text-[9px] font-bold text-sky-200 shrink-0">
                  我
                </span>
              )}

              {isBot && (
                <Bot
                  className={`w-3 h-3 shrink-0 ${
                    showBotPulse ? 'text-cyan-300 animate-pulse' : 'text-cyan-300/70'
                  }`}
                />
              )}

              {/* 实时执行状态标记 */}
              {entry.isInterruptTarget ? (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-[0.5px] rounded-md bg-indigo-500/30 border border-indigo-300/50 text-[10px] font-bold text-indigo-100 shrink-0">
                  <Sparkles className="w-2.5 h-2.5" />
                  中断
                </span>
              ) : isActingNow ? (
                <span className="px-1.5 py-[0.5px] rounded-md bg-amber-400/20 text-[10px] font-extrabold text-amber-200 shrink-0">
                  {showBotPulse
                    ? phase === 'ROUND_ROLL_DICE'
                      ? '摇骰中'
                      : '思考中'
                    : entry.statusLabel}
                </span>
              ) : isDone ? (
                <Check className="w-3 h-3 text-emerald-400 shrink-0" />
              ) : null}
            </div>

            {idx < entries.length - 1 && (
              <ChevronRight className="w-3 h-3 text-slate-600 shrink-0" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
});

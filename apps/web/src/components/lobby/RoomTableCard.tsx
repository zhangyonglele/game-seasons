import type { LobbyRoomSummary } from '@seasons/protocol';
import {
  Bot,
  CheckCircle2,
  Clock,
  Crown,
  Dices,
  Eye,
  KeyRound,
  Lock,
  LogIn,
  Plus,
  Undo2,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { PlayerLatencyBadge } from '../PlayerLatencyBadge';
import {
  DIFFICULTY_META,
  MageAvatar,
  SEAT_THEMES,
  formatClockLabel,
  formatRelativeTime,
  getRoomStatusMeta,
} from './lobbyHelpers';

interface RoomTableCardProps {
  room: LobbyRoomSummary;
  myPlayerId: string | null;
  playerLatencies?: Record<string, number>;
  onJoin: (roomCode: string, password?: string, asSpectator?: boolean) => void;
}

export function RoomTableCard({
  room,
  myPlayerId,
  playerLatencies = {},
  onJoin,
}: RoomTableCardProps) {
  const [promptMode, setPromptMode] = useState<null | 'play' | 'spectate'>(null);
  const [passwordInput, setPasswordInput] = useState('');

  const statusMeta = getRoomStatusMeta(room.status, room.seats.length, room.config.playerCount);
  const diffMeta = DIFFICULTY_META[room.config.difficulty];
  const isMyRoom = Boolean(myPlayerId && room.seats.some((s) => s.playerId === myPlayerId));
  const hasOpenSeat = room.status === 'WAITING' && room.seats.length < room.config.playerCount;
  const canJoinToPlay = isMyRoom || hasOpenSeat;

  const triggerJoin = (asSpectator: boolean) => {
    if (room.hasPassword && !isMyRoom) {
      setPromptMode(asSpectator ? 'spectate' : 'play');
      return;
    }
    onJoin(room.roomCode, undefined, asSpectator);
  };

  const confirmPasswordJoin = () => {
    if (!promptMode) return;
    onJoin(room.roomCode, passwordInput.trim() || undefined, promptMode === 'spectate');
    setPasswordInput('');
    setPromptMode(null);
  };

  return (
    <div
      className={`group rounded-2xl border transition-all overflow-hidden flex flex-col justify-between ${
        hasOpenSeat
          ? 'border-emerald-500/30 bg-gradient-to-b from-slate-900/95 via-slate-900/90 to-emerald-950/20 hover:border-emerald-400/55 hover:shadow-lg hover:shadow-emerald-950/40'
          : room.status === 'IN_GAME' || room.status === 'PAUSED'
            ? 'border-sky-500/25 bg-gradient-to-b from-slate-900/95 via-slate-900/90 to-sky-950/20 hover:border-sky-400/45'
            : 'border-slate-700/80 bg-slate-900/85 hover:border-slate-600'
      }`}
    >
      <div className="p-4 space-y-3.5">
        {/* Top Row: Room Name + Code + Status */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h4 className="text-base font-extrabold text-white truncate max-w-[260px] sm:max-w-[360px]">
                {room.roomName}
              </h4>
              {room.hasPassword && (
                <span
                  className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-400/30 whitespace-nowrap shrink-0"
                  title="需要房间密码"
                >
                  <Lock className="w-2.5 h-2.5" />
                  密码
                </span>
              )}
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-slate-950/80 text-amber-200/90 border border-slate-700/80 tracking-wider whitespace-nowrap shrink-0">
                #{room.roomCode}
              </span>
            </div>
            {/* Rules Pill Row */}
            <div className="flex items-center flex-wrap gap-1.5 mt-1.5">
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${diffMeta.badgeClass}`}
              >
                {diffMeta.label}
              </span>
              {room.config.expansions?.includes('ENCHANTED_KINGDOM') && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-violet-500/20 border-violet-400/50 text-violet-200 whitespace-nowrap">
                  ✦ 魔法王国
                </span>
              )}
              {room.config.expansions?.includes('PATH_OF_DESTINY') && (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full border bg-amber-500/20 border-amber-400/50 text-amber-200 whitespace-nowrap">
                  ✦ 命运之路
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300 border border-slate-700/80 whitespace-nowrap">
                <Users className="w-2.5 h-2.5 text-slate-400" />
                {room.seats.length}/{room.config.playerCount} 席
              </span>
              <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-slate-800/90 text-slate-300 border border-slate-700/80 whitespace-nowrap">
                <Clock className="w-2.5 h-2.5 text-slate-400" />
                {formatClockLabel(room.turnClockInitialSec, room.turnClockIncrementSec)}
              </span>
              {room.config.manualDiceRoll && (
                <span className="inline-flex items-center gap-0.5 text-[10px] px-2 py-0.5 rounded-full bg-slate-800/70 text-amber-200/85 border border-slate-700/70 whitespace-nowrap">
                  <Dices className="w-2.5 h-2.5" />
                  手摇骰
                </span>
              )}
              {room.config.allowUndo && (
                <span
                  className="inline-flex items-center gap-0.5 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/35 whitespace-nowrap"
                  title="每人每局限悔棋 1 次，需其他在线真人玩家同意"
                >
                  <Undo2 className="w-2.5 h-2.5" />
                  允许悔棋
                </span>
              )}
            </div>
          </div>

          <span
            className={`shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full border ${statusMeta.className}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
            {statusMeta.label}
          </span>
        </div>

        {/* Visual Tabletop Seats Grid */}
        <div className="rounded-xl bg-slate-950/65 border border-slate-800/90 p-3">
          <div
            className={`grid gap-2.5 ${
              room.config.playerCount === 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {Array.from({ length: room.config.playerCount }).map((_, idx) => {
              const seat = room.seats[idx];
              const theme = SEAT_THEMES[idx % SEAT_THEMES.length]!;
              if (!seat) {
                return (
                  <button
                    key={`empty_${idx}`}
                    type="button"
                    disabled={!hasOpenSeat}
                    onClick={() => triggerJoin(false)}
                    className={`rounded-xl border border-dashed px-2.5 py-2 flex items-center gap-2 text-left transition-all ${
                      hasOpenSeat
                        ? 'border-emerald-500/35 bg-emerald-950/15 hover:bg-emerald-500/15 hover:border-emerald-400/70 cursor-pointer group/seat'
                        : 'border-slate-800 bg-slate-900/30 opacity-60 cursor-default'
                    }`}
                  >
                    <div className="w-7 h-7 rounded-full border border-dashed border-slate-600 group-hover/seat:border-emerald-400 flex items-center justify-center text-slate-500 group-hover/seat:text-emerald-300 shrink-0">
                      <Plus className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-400 group-hover/seat:text-emerald-200 truncate">
                        {hasOpenSeat ? '点击入座' : '空席位'}
                      </div>
                      <div className="text-[10px] text-slate-500 truncate">{theme.seatLabel}</div>
                    </div>
                  </button>
                );
              }

              const isMe = seat.playerId === myPlayerId;
              return (
                <div
                  key={seat.playerId}
                  className={`rounded-xl border px-2.5 py-2 flex items-center justify-between gap-1.5 bg-gradient-to-r ${theme.bgClass} ${
                    isMe ? 'border-emerald-400/70 ring-1 ring-emerald-400/30' : theme.ringClass
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <MageAvatar
                      name={seat.nickname}
                      seed={seat.playerId}
                      isBot={seat.isBot}
                      online={seat.online}
                      seatIndex={idx}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1">
                        <span className="text-xs font-bold text-white truncate">
                          {seat.nickname}
                        </span>
                        {seat.isHost && (
                          <Crown
                            className="w-3 h-3 text-amber-300 shrink-0"
                            aria-label="房主"
                          />
                        )}
                        {seat.isBot && (
                          <Bot
                            className="w-3 h-3 text-cyan-300 shrink-0"
                            aria-label="AI 傀儡"
                          />
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1 flex-wrap">
                        <span className={theme.accentTextClass}>{theme.seasonName}</span>
                        <span>·</span>
                        {isMe && <span className="text-emerald-300 font-semibold">我</span>}
                        {seat.isBot ? (
                          <span>AI 傀儡</span>
                        ) : (
                          <>
                            {isMe && <span>·</span>}
                            <PlayerLatencyBadge
                              latencyMs={playerLatencies[seat.playerId] ?? seat.latencyMs}
                              online={seat.online}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {room.status === 'WAITING' && (
                    <span
                      title={seat.ready ? '已准备' : '未准备'}
                      className={`shrink-0 ${
                        seat.ready ? 'text-emerald-400' : 'text-slate-600'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Inline Password Drawer (when clicking a locked room) */}
        {promptMode && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-950/30 p-2.5 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-amber-300 shrink-0" />
            <input
              type="password"
              autoFocus
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') confirmPasswordJoin();
                if (e.key === 'Escape') setPromptMode(null);
              }}
              placeholder="输入牌桌密码…"
              className="flex-1 min-w-0 rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:border-amber-400"
            />
            <button
              type="button"
              onClick={confirmPasswordJoin}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 cursor-pointer shrink-0"
            >
              确认
            </button>
            <button
              type="button"
              onClick={() => setPromptMode(null)}
              className="px-2 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white cursor-pointer shrink-0"
            >
              取消
            </button>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div className="px-4 py-2.5 bg-slate-950/60 border-t border-slate-800/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-[11px] text-slate-400 whitespace-nowrap">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Eye className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            {room.spectatorCount} 观战
          </span>
          <span className="text-slate-600">·</span>
          <span className="whitespace-nowrap">{formatRelativeTime(room.updatedAt)}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canJoinToPlay && !isMyRoom && (
            <button
              type="button"
              onClick={() => triggerJoin(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 cursor-pointer whitespace-nowrap shrink-0"
              title="以观战者身份旁观"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              观战
            </button>
          )}

          {isMyRoom ? (
            <button
              type="button"
              onClick={() => triggerJoin(false)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 shadow-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              回到牌桌
            </button>
          ) : hasOpenSeat ? (
            <button
              type="button"
              onClick={() => triggerJoin(false)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 shadow-md shadow-emerald-950/40 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              入座加入
            </button>
          ) : (
            <button
              type="button"
              onClick={() => triggerJoin(true)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-bold bg-sky-500/20 hover:bg-sky-500/30 text-sky-200 border border-sky-400/40 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              旁观对局
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

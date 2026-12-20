import type { PlayerCount } from '@seasons/game-data';
import type {
  GameConfig,
  GameDifficulty,
  LobbyPlayerPresence,
  RoomChatEntry,
  RoomPublicSnapshot,
} from '@seasons/protocol';
import {
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  Dices,
  Eye,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PlayerLatencyBadge, getLatencyQuality } from '../PlayerLatencyBadge';
import {
  DIFFICULTY_META,
  MageAvatar,
  SEAT_THEMES,
  formatChatTime,
  formatClockLabel,
  getPlayerStatusMeta,
  getRoomStatusMeta,
} from './lobbyHelpers';

interface WaitingTableViewProps {
  room: RoomPublicSnapshot;
  myPlayerId: string | null;
  playerLatencies: Record<string, number>;
  chatMessages: RoomChatEntry[];
  lobbyPlayers: LobbyPlayerPresence[];
  onLeave: () => void;
  onUpdateConfig: (config: GameConfig) => void;
  onSetReady: (ready: boolean) => void;
  onAddBot: () => void;
  onRemoveBot: (botId: string) => void;
  onKickPlayer: (targetPlayerId: string) => void;
  onStartGame: () => void;
  onSendChat: (text: string) => void;
}

export function WaitingTableView({
  room,
  myPlayerId,
  playerLatencies,
  chatMessages,
  lobbyPlayers,
  onLeave,
  onUpdateConfig,
  onSetReady,
  onAddBot,
  onRemoveBot,
  onKickPlayer,
  onStartGame,
  onSendChat,
}: WaitingTableViewProps) {
  const [chatInput, setChatInput] = useState('');
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [sideTab, setSideTab] = useState<'chat' | 'players'>('chat');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages.length]);

  const mySeat = room.seats.find((s) => s.playerId === myPlayerId) ?? null;
  const isHost = Boolean(myPlayerId && room.hostId === myPlayerId);
  const statusMeta = getRoomStatusMeta(room.status, room.seats.length, room.config.playerCount);
  const diffMeta = DIFFICULTY_META[room.config.difficulty];
  const readyCount = room.seats.filter((s) => s.ready).length;
  const missingSeats = Math.max(0, room.config.playerCount - room.seats.length);
  const allReady = room.seats.length === room.config.playerCount && room.seats.every((s) => s.ready);

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      setCopiedInvite(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(room.roomCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      setCopiedCode(false);
    }
  };

  const handleSendChat = () => {
    if (!chatInput.trim()) return;
    onSendChat(chatInput);
    setChatInput('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[1.55fr_0.95fr] gap-5 items-start">
      {/* 左侧：具象化四季备战牌桌 */}
      <div className="rounded-3xl border border-slate-700/80 bg-slate-900/94 shadow-2xl overflow-hidden">
        {/* 牌桌顶栏 */}
        <div className="px-5 py-4 bg-gradient-to-r from-amber-950/35 via-slate-900/95 to-indigo-950/35 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-extrabold text-white">
                {room.roomName || '四季联机牌桌'}
              </h3>
              <span
                className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusMeta.className}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                {statusMeta.label}
              </span>
              {room.hasPassword && (
                <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-400/30">
                  <Lock className="w-3 h-3" />
                  密码房
                </span>
              )}
            </div>

            <div className="flex items-center flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-amber-400/35 hover:border-amber-300 cursor-pointer"
                title="点击复制 6 位房号"
              >
                <span className="text-[10px] text-slate-400">房号</span>
                <span className="text-sm font-black font-mono tracking-[0.2em] text-amber-300">
                  {room.roomCode}
                </span>
                {copiedCode ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3 text-slate-400" />
                )}
              </button>

              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-bold bg-sky-500/15 text-sky-200 border border-sky-400/35 hover:bg-sky-500/25 cursor-pointer"
              >
                {copiedInvite ? (
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <UserPlus className="w-3.5 h-3.5" />
                )}
                {copiedInvite ? '已复制邀请链接' : '复制好友邀请链接'}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onLeave}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-rose-950/70 text-slate-200 hover:text-rose-200 border border-slate-700 hover:border-rose-500/40 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            返回牌桌大厅
          </button>
        </div>

        {/* 具象化桌面席位区（带丝绒桌面氛围） */}
        <div className="p-5 space-y-4">
          <div className="relative rounded-2xl border border-emerald-500/20 bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.12),rgba(15,23,42,0.92)_72%)] p-4 sm:p-5">
            {/* 中央牌桌徽章条 */}
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-800/80">
              <div className="flex items-center flex-wrap gap-2 text-xs">
                <span className={`px-2.5 py-0.5 rounded-full font-bold border ${diffMeta.badgeClass}`}>
                  {diffMeta.label} · {diffMeta.cardsLabel}
                </span>
                {(room.config.expansions ?? []).includes('ENCHANTED_KINGDOM') && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/40">
                    ✦ 魔法王国
                  </span>
                )}
                {(room.config.expansions ?? []).includes('PATH_OF_DESTINY') && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-200 border border-amber-400/40">
                    ✦ 命运之路
                  </span>
                )}
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900/90 text-slate-300 border border-slate-700/80">
                  <Clock className="w-3 h-3 text-violet-300" />
                  {formatClockLabel(room.turnClockInitialSec, room.turnClockIncrementSec)}
                </span>
                {room.config.manualDiceRoll && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-900/90 text-amber-200 border border-slate-700/80">
                    <Dices className="w-3 h-3" />
                    手摇掷骰
                  </span>
                )}
                {room.config.allowUndo && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-200 border border-emerald-400/40 font-semibold"
                    title="每人每局限悔棋 1 次，需其他在线真人玩家同意"
                  >
                    <Undo2 className="w-3 h-3" />
                    允许悔棋（每人1次）
                  </span>
                )}
              </div>

              {isHost && room.status === 'WAITING' && (
                <div className="flex items-center flex-wrap gap-2">
                  <select
                    value={room.config.difficulty}
                    onChange={(e) => {
                      const nextDiff = e.target.value as GameDifficulty;
                      onUpdateConfig({
                        ...room.config,
                        difficulty: nextDiff,
                        expansions:
                          nextDiff === 'APPRENTICE' ? [] : (room.config.expansions ?? []),
                      });
                    }}
                    className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-200 focus:outline-none focus:border-amber-400"
                  >
                    <option value="APPRENTICE">学徒预设</option>
                    <option value="MAGICIAN">魔法师轮抽</option>
                    <option value="ARCHMAGE">大法师全卡</option>
                  </select>
                  {room.config.difficulty !== 'APPRENTICE' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const curr = room.config.expansions ?? [];
                          const hasEk = curr.includes('ENCHANTED_KINGDOM');
                          const nextExpansions = hasEk
                            ? curr.filter((e) => e !== 'ENCHANTED_KINGDOM')
                            : [...curr, 'ENCHANTED_KINGDOM' as const];
                          const anyExp = nextExpansions.length > 0;
                          onUpdateConfig({
                            ...room.config,
                            expansions: nextExpansions,
                            enchantmentMode: !anyExp
                              ? 'NONE'
                              : room.config.enchantmentMode === 'NONE'
                                ? 'RANDOM'
                                : (room.config.enchantmentMode ?? 'RANDOM'),
                            enableSpecialAbilityTokens: anyExp
                              ? (room.config.enableSpecialAbilityTokens ?? true)
                              : false,
                          });
                        }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold border cursor-pointer transition-all ${
                          (room.config.expansions ?? []).includes('ENCHANTED_KINGDOM')
                            ? 'bg-indigo-500/25 border-indigo-400 text-indigo-100'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'
                        }`}
                      >
                        ✦ 魔法王国
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const curr = room.config.expansions ?? [];
                          const hasPod = curr.includes('PATH_OF_DESTINY');
                          const nextExpansions = hasPod
                            ? curr.filter((e) => e !== 'PATH_OF_DESTINY')
                            : [...curr, 'PATH_OF_DESTINY' as const];
                          const anyExp = nextExpansions.length > 0;
                          onUpdateConfig({
                            ...room.config,
                            expansions: nextExpansions,
                            enchantmentMode: !anyExp
                              ? 'NONE'
                              : room.config.enchantmentMode === 'NONE'
                                ? 'RANDOM'
                                : (room.config.enchantmentMode ?? 'RANDOM'),
                            enableSpecialAbilityTokens: anyExp
                              ? (room.config.enableSpecialAbilityTokens ?? true)
                              : false,
                          });
                        }}
                        className={`rounded-lg px-2.5 py-1 text-xs font-bold border cursor-pointer transition-all ${
                          (room.config.expansions ?? []).includes('PATH_OF_DESTINY')
                            ? 'bg-amber-500/25 border-amber-400 text-amber-100'
                            : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'
                        }`}
                      >
                        ✦ 命运之路
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateConfig({
                        ...room.config,
                        allowUndo: !room.config.allowUndo,
                      })
                    }
                    title="切换是否允许本桌悔棋（每人每局 1 次，需其他真人玩家同意）"
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold border cursor-pointer transition-all ${
                      room.config.allowUndo
                        ? 'bg-emerald-500/20 border-emerald-400 text-emerald-100'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:border-slate-500'
                    }`}
                  >
                    <Undo2 className="w-3 h-3" />
                    允许悔棋
                  </button>
                  <select
                    value={room.config.playerCount}
                    onChange={(e) =>
                      onUpdateConfig({
                        ...room.config,
                        playerCount: Number(e.target.value) as PlayerCount,
                      })
                    }
                    className="rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-1 text-xs font-semibold text-slate-200 focus:outline-none focus:border-amber-400"
                  >
                    <option value={2}>2 人局</option>
                    <option value={3}>3 人局</option>
                    <option value={4}>4 人局</option>
                  </select>
                </div>
              )}
            </div>

            {/* 悔棋规则公示条（仅开启时展示，便于所有入座玩家在准备前知晓影响范围） */}
            {room.config.allowUndo && (
              <div className="mb-4 rounded-xl border border-emerald-400/35 bg-emerald-950/35 px-3.5 py-2.5 flex items-start gap-2.5 text-xs">
                <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0 mt-0.5">
                  <Undo2 className="w-3.5 h-3.5" />
                </div>
                <div className="space-y-0.5 min-w-0">
                  <div className="font-extrabold text-emerald-200">
                    本桌已开启「联机协商悔棋」（每人每局限 1 次）
                  </div>
                  <p className="text-[11px] text-emerald-100/80 leading-relaxed">
                    支持回退刚执行的最新 1 步操作（含选骰、抽牌、召唤、中断选择或刚结束回合；若随后人机已行动将一并回退，其他真人行动后不可撤回）。发起后全员棋钟暂停，需其他在线真人玩家全员同意（30 秒超时自动取消，被拒/超时不消耗次数）。
                  </p>
                </div>
              </div>
            )}

            {/* 席位卡牌网格 */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {Array.from({ length: room.config.playerCount }).map((_, idx) => {
                const seat = room.seats[idx];
                const theme = SEAT_THEMES[idx % SEAT_THEMES.length]!;

                if (!seat) {
                  return (
                    <div
                      key={`empty_${idx}`}
                      className="rounded-2xl border-2 border-dashed border-slate-700/80 bg-slate-950/45 p-4 flex flex-col justify-between min-h-[126px]"
                    >
                      <div className="flex items-center justify-between">
                        <span className={`text-xs font-bold ${theme.accentTextClass}`}>
                          {theme.seatLabel}
                        </span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800/80 text-slate-400">
                          空席位
                        </span>
                      </div>

                      <div className="my-2 text-xs text-slate-400">
                        等待其他法师在大厅点击入座，或凭房号 <span className="font-mono text-amber-300">#{room.roomCode}</span> 加入
                      </div>

                      <div className="flex items-center justify-end">
                        {isHost && room.status === 'WAITING' ? (
                          <button
                            type="button"
                            onClick={onAddBot}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/40 cursor-pointer"
                          >
                            <Bot className="w-3.5 h-3.5" />
                            + 召唤 AI 傀儡
                          </button>
                        ) : (
                          <span className="text-[11px] text-slate-500">等待房主或好友…</span>
                        )}
                      </div>
                    </div>
                  );
                }

                const isMe = seat.playerId === myPlayerId;
                const seatLatency = seat.isBot
                  ? null
                  : (playerLatencies[seat.playerId] ?? seat.latencyMs ?? null);
                const seatQuality = seat.isBot
                  ? null
                  : getLatencyQuality(seatLatency, seat.online);
                return (
                  <div
                    key={seat.playerId}
                    className={`rounded-2xl border-2 p-4 bg-gradient-to-br ${theme.bgClass} min-h-[126px] flex flex-col justify-between transition-all ${
                      seat.ready
                        ? 'border-emerald-400/60 shadow-md shadow-emerald-950/35'
                        : isMe
                          ? 'border-amber-400/60'
                          : theme.ringClass
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <MageAvatar
                          name={seat.nickname}
                          seed={seat.playerId}
                          isBot={seat.isBot}
                          online={seat.online}
                          seatIndex={idx}
                          size="lg"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-extrabold text-white truncate max-w-[140px]">
                              {seat.nickname}
                            </span>
                            {isMe && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 font-bold">
                                我
                              </span>
                            )}
                          </div>
                          {!seat.isBot && (
                            <PlayerLatencyBadge
                              latencyMs={seatLatency}
                              online={seat.online}
                              className="mt-0.5"
                            />
                          )}
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span className={`text-[10px] font-bold ${theme.accentTextClass}`}>
                              {theme.seatLabel}
                            </span>
                            {seat.isHost && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/35 font-bold">
                                <Crown className="w-2.5 h-2.5" />
                                房主
                              </span>
                            )}
                            {seat.isBot && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/35 font-bold">
                                <Bot className="w-2.5 h-2.5" />
                                AI 傀儡
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {isHost && !seat.isHost && room.status === 'WAITING' && (
                        <button
                          type="button"
                          onClick={() =>
                            seat.isBot
                              ? onRemoveBot(seat.playerId)
                              : onKickPlayer(seat.playerId)
                          }
                          className="p-1.5 rounded-lg bg-slate-900/90 hover:bg-rose-950 text-slate-400 hover:text-rose-300 border border-slate-700 cursor-pointer shrink-0"
                          title={seat.isBot ? '移除 AI 傀儡' : '请离牌桌'}
                        >
                          {seat.isBot ? (
                            <Trash2 className="w-3.5 h-3.5" />
                          ) : (
                            <UserX className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                    </div>

                    <div className="flex items-center justify-between pt-3 mt-2 border-t border-white/5">
                      <span className="text-[11px] text-slate-400">
                        {seat.isBot ? '随时可战' : seatQuality?.connectionLabel ?? '连接稳定'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-extrabold px-2.5 py-0.5 rounded-full border ${
                          seat.ready
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                            : 'bg-slate-800/80 text-slate-400 border-slate-700'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {seat.ready ? '已准备' : '等待准备'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 观战席 */}
            <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between flex-wrap gap-2 text-xs text-slate-400">
              <div className="flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-violet-300" />
                {room.spectators.length > 0 ? (
                  <span>
                    观战席 ({room.spectators.length})：
                    <span className="text-slate-200">
                      {room.spectators.map((s) => s.nickname).join('、')}
                    </span>
                  </span>
                ) : (
                  <span>观战席暂无旁观者</span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">
                已入座 <strong className="text-white">{room.seats.length}/{room.config.playerCount}</strong> · 已准备 <strong className="text-emerald-300">{readyCount}/{room.config.playerCount}</strong>
              </div>
            </div>
          </div>

          {/* 底部准备与开局操作栏 */}
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              {mySeat ? (
                <button
                  type="button"
                  onClick={() => onSetReady(!mySeat.ready)}
                  className={`flex-1 py-3 rounded-2xl text-sm font-extrabold border transition-all cursor-pointer ${
                    mySeat.ready
                      ? 'bg-slate-800 border-slate-600 text-slate-200 hover:bg-slate-700'
                      : 'bg-emerald-500/20 border-emerald-400 text-emerald-200 hover:bg-emerald-500/30 shadow-md shadow-emerald-950/30'
                  }`}
                >
                  {mySeat.ready ? '取消准备' : '✓ 点击准备'}
                </button>
              ) : (
                <div className="flex-1 py-3 px-4 rounded-2xl text-xs font-semibold bg-violet-500/10 border border-violet-400/30 text-violet-200 text-center">
                  你正在观战席旁观，开局后将自动进入实时观战视角
                </div>
              )}

              {isHost && (
                <button
                  type="button"
                  disabled={!allReady}
                  onClick={onStartGame}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-3 rounded-2xl text-sm font-extrabold bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-slate-950 shadow-lg shadow-amber-500/20 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Play className="w-4 h-4 fill-current" />
                  开始三年魔法锦标赛
                </button>
              )}
            </div>

            {!allReady && (
              <div className="text-xs text-center text-slate-400 flex items-center justify-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                {missingSeats > 0
                  ? `还差 ${missingSeats} 位法师入座 — 其他玩家已可在大厅看到本桌，房主也可点击空座「召唤 AI 傀儡」立即开战`
                  : '等待所有在座法师点击「准备」后即可开启对局'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 右侧：房间聊天 + 大厅在线法师切换 */}
      <div className="rounded-3xl border border-slate-700/80 bg-slate-900/94 shadow-2xl flex flex-col h-[520px] overflow-hidden">
        <div className="px-4 pt-3 pb-2 border-b border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSideTab('chat')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              sideTab === 'chat'
                ? 'bg-sky-500/20 text-sky-200 border border-sky-400/35'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            牌桌聊天
          </button>
          <button
            type="button"
            onClick={() => setSideTab('players')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all ${
              sideTab === 'players'
                ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                : 'text-slate-400 hover:text-white border border-transparent'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            在线法师 ({lobbyPlayers.length})
          </button>
        </div>

        {sideTab === 'chat' ? (
          <>
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {chatMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
                  <MessageSquare className="w-8 h-8 text-slate-700" />
                  <p className="text-xs text-slate-400">
                    在牌桌内和同桌法师商量规则，或复制房号邀请好友加入！
                  </p>
                </div>
              ) : (
                chatMessages.map((msg) => {
                  const isMine = msg.senderId === myPlayerId;
                  return (
                    <div
                      key={msg.id}
                      className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                        isMine
                          ? 'bg-sky-500/15 border border-sky-400/25 ml-6'
                          : 'bg-slate-950/70 border border-slate-800 mr-6'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-0.5">
                        <span className={`font-bold ${isMine ? 'text-sky-300' : 'text-amber-200'}`}>
                          {msg.senderName}
                        </span>
                        <span className="text-[10px] text-slate-500">
                          {formatChatTime(msg.ts)}
                        </span>
                      </div>
                      <div className="text-slate-200 break-words">{msg.text}</div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            <div className="p-3 border-t border-slate-800 bg-slate-950/50 flex items-center gap-2">
              <input
                type="text"
                maxLength={300}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSendChat();
                }}
                placeholder="发送牌桌消息…"
                className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
              <button
                type="button"
                onClick={handleSendChat}
                className="p-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
                aria-label="发送消息"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {lobbyPlayers.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-8">暂无在线法师</div>
            ) : (
              lobbyPlayers.map((p) => {
                const st = getPlayerStatusMeta(p.status);
                const isMe = p.playerId === myPlayerId;
                return (
                  <div
                    key={p.playerId}
                    className="rounded-xl bg-slate-950/60 border border-slate-800 px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <MageAvatar name={p.nickname} seed={p.playerId} online size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate flex items-center gap-1">
                          <span>{p.nickname}</span>
                          {isMe && <span className="text-[10px] text-emerald-300">(我)</span>}
                        </div>
                        <PlayerLatencyBadge
                          latencyMs={playerLatencies[p.playerId] ?? p.latencyMs}
                          online
                          className="mt-0.5"
                        />
                        {p.roomCode && (
                          <div className="text-[10px] text-slate-400 truncate">
                            {p.roomName ?? `#${p.roomCode}`}
                          </div>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${st.className}`}
                    >
                      {st.label}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}

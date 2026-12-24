import { createDefaultGameConfig, type LobbyPlayerPresence, type LobbyRoomSummary } from '@seasons/protocol';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Dices,
  Eye,
  Hash,
  KeyRound,
  LogIn,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Shield,
  Sparkles,
  UserCheck,
  Users,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveDefaultWebSocketUrl } from '../adapters/WebSocketAdapter';
import { useGameStore } from '../store/gameStore';
import { PlayerLatencyBadge } from './PlayerLatencyBadge';
import { AccountAuthModal } from './lobby/AccountAuthModal';
import { CreateRoomModal } from './lobby/CreateRoomModal';
import { LeaderboardPanel } from './lobby/LeaderboardPanel';
import { RejoinRoomModal } from './lobby/RejoinRoomModal';
import { RoomTableCard } from './lobby/RoomTableCard';
import { WaitingTableView } from './lobby/WaitingTableView';
import {
  MageAvatar,
  formatChatTime,
  generateDefaultMageNickname,
  getPlayerStatusMeta,
} from './lobby/lobbyHelpers';

type RoomFilter = 'ALL' | 'OPEN' | 'PLAYING';

export function OnlineLobbyScreen() {
  const online = useGameStore((s) => s.online);
  const pendingInviteRoomCode = useGameStore((s) => s.pendingInviteRoomCode);
  const closeOnlineLobby = useGameStore((s) => s.closeOnlineLobby);
  const connectOnline = useGameStore((s) => s.connectOnline);
  const loginOnlineAccount = useGameStore((s) => s.loginOnlineAccount);
  const registerOnlineAccount = useGameStore((s) => s.registerOnlineAccount);
  const switchOnlineToGuest = useGameStore((s) => s.switchOnlineToGuest);
  const dismissOnlineTakeover = useGameStore((s) => s.dismissOnlineTakeover);
  const acceptOnlineRejoin = useGameStore((s) => s.acceptOnlineRejoin);
  const dismissOnlineRejoin = useGameStore((s) => s.dismissOnlineRejoin);
  const disconnectOnline = useGameStore((s) => s.disconnectOnline);
  const clearOnlineError = useGameStore((s) => s.clearOnlineError);
  const updateOnlineNickname = useGameStore((s) => s.updateOnlineNickname);
  const requestOnlineLobbyList = useGameStore((s) => s.requestOnlineLobbyList);
  const sendOnlineLobbyChat = useGameStore((s) => s.sendOnlineLobbyChat);
  const createOnlineRoom = useGameStore((s) => s.createOnlineRoom);
  const joinOnlineRoom = useGameStore((s) => s.joinOnlineRoom);
  const leaveOnlineRoom = useGameStore((s) => s.leaveOnlineRoom);
  const updateOnlineRoomConfig = useGameStore((s) => s.updateOnlineRoomConfig);
  const setOnlineReady = useGameStore((s) => s.setOnlineReady);
  const addOnlineBot = useGameStore((s) => s.addOnlineBot);
  const removeOnlineBot = useGameStore((s) => s.removeOnlineBot);
  const kickOnlinePlayer = useGameStore((s) => s.kickOnlinePlayer);
  const startOnlineGame = useGameStore((s) => s.startOnlineGame);
  const sendOnlineChat = useGameStore((s) => s.sendOnlineChat);

  const [wsUrl, setWsUrl] = useState(resolveDefaultWebSocketUrl);
  const [manualDisconnect, setManualDisconnect] = useState(false);
  const [defaultNickname] = useState(
    () => online.nickname || generateDefaultMageNickname(),
  );
  const [reconnectNickname, setReconnectNickname] = useState(
    () => online.nickname || defaultNickname,
  );

  // 顶部内联改名、轻账号弹窗与服务器设置
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState(false);
  const prevAuthIdentityRef = useRef<string | null>(null);

  // 大厅浏览状态
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showCodeJoinBar, setShowCodeJoinBar] = useState(false);
  const [joinCode, setJoinCode] = useState(pendingInviteRoomCode ?? '');
  const [joinPassword, setJoinPassword] = useState('');
  const [joinAsSpectator, setJoinAsSpectator] = useState(false);
  const [dismissedInvite, setDismissedInvite] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // 大厅公屏聊天
  const [lobbyChatInput, setLobbyChatInput] = useState('');
  const lobbyChatEndRef = useRef<HTMLDivElement | null>(null);

  // 进入联机大厅时自动接入服务端，零门槛立刻看到房间与在线玩家（顶号被下线时不自动抢连）
  useEffect(() => {
    if (
      online.status === 'DISCONNECTED' &&
      !manualDisconnect &&
      !online.sessionReplacedReason
    ) {
      connectOnline(online.nickname || defaultNickname, wsUrl);
    }
  }, [
    online.status,
    manualDisconnect,
    online.sessionReplacedReason,
    online.nickname,
    defaultNickname,
    wsUrl,
    connectOnline,
  ]);

  // 轻账号登录/注册成功切换身份后自动关闭弹窗
  useEffect(() => {
    const identityKey =
      online.playerId !== null
        ? `${online.authMode}:${online.accountId ?? ''}:${online.playerId}`
        : null;
    if (
      showAuthModal &&
      !online.pendingTakeover &&
      ((identityKey &&
        prevAuthIdentityRef.current &&
        identityKey !== prevAuthIdentityRef.current) ||
        Boolean(online.pendingRecoverableRoom))
    ) {
      setShowAuthModal(false);
    }
    prevAuthIdentityRef.current = identityKey;
  }, [
    online.playerId,
    online.authMode,
    online.accountId,
    online.pendingTakeover,
    online.pendingRecoverableRoom,
    showAuthModal,
  ]);

  useEffect(() => {
    if (pendingInviteRoomCode && !joinCode) {
      setJoinCode(pendingInviteRoomCode);
    }
  }, [pendingInviteRoomCode, joinCode]);

  useEffect(() => {
    lobbyChatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [online.lobbyChatMessages.length]);

  const isConnected = online.status === 'CONNECTED' && Boolean(online.playerId);
  const room = online.room;
  const activeNickname = online.nickname || defaultNickname;

  const openRoomsCount = useMemo(
    () =>
      online.lobbyRooms.filter(
        (r) => r.status === 'WAITING' && r.seats.length < r.config.playerCount,
      ).length,
    [online.lobbyRooms],
  );

  const playingRoomsCount = useMemo(
    () =>
      online.lobbyRooms.filter(
        (r) => r.status === 'IN_GAME' || r.status === 'PAUSED' || r.status === 'STARTING',
      ).length,
    [online.lobbyRooms],
  );

  const filteredRooms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return online.lobbyRooms.filter((r) => {
      if (roomFilter === 'OPEN') {
        if (!(r.status === 'WAITING' && r.seats.length < r.config.playerCount)) return false;
      } else if (roomFilter === 'PLAYING') {
        if (!(r.status === 'IN_GAME' || r.status === 'PAUSED' || r.status === 'STARTING')) {
          return false;
        }
      }
      if (!q) return true;
      return (
        r.roomCode.toLowerCase().includes(q) ||
        r.roomName.toLowerCase().includes(q) ||
        r.hostNickname.toLowerCase().includes(q) ||
        r.seats.some((s) => s.nickname.toLowerCase().includes(q))
      );
    });
  }, [online.lobbyRooms, roomFilter, searchQuery]);

  const handleManualRefresh = () => {
    requestOnlineLobbyList();
    setRefreshing(true);
    window.setTimeout(() => setRefreshing(false), 500);
  };

  const handleSaveNickname = () => {
    const clean = nameDraft.trim();
    if (clean && clean !== activeNickname) {
      updateOnlineNickname(clean);
      setReconnectNickname(clean);
    }
    setEditingName(false);
  };

  const handleQuickCreate2P = () => {
    createOnlineRoom({
      roomName: `${activeNickname}的2人快速桌`,
      config: createDefaultGameConfig({
        playerCount: 2,
        difficulty: 'ARCHMAGE',
        useBgaBalanceErrata: true,
        finiteEnergyPool: true,
        manualDiceRoll: true,
      }),
      turnClockInitialSec: 600,
      turnClockIncrementSec: 15,
    });
  };

  const handlePlayerClick = (player: LobbyPlayerPresence) => {
    if (!player.roomCode || player.playerId === online.playerId) return;
    const targetRoom: LobbyRoomSummary | undefined = online.lobbyRooms.find(
      (r) => r.roomCode === player.roomCode,
    );
    if (!targetRoom) {
      setJoinCode(player.roomCode);
      setShowCodeJoinBar(true);
      return;
    }
    const asSpectator =
      targetRoom.status !== 'WAITING' ||
      targetRoom.seats.length >= targetRoom.config.playerCount;
    if (targetRoom.hasPassword) {
      setJoinCode(targetRoom.roomCode);
      setJoinAsSpectator(asSpectator);
      setShowCodeJoinBar(true);
      return;
    }
    joinOnlineRoom(targetRoom.roomCode, undefined, asSpectator);
  };

  const handleSendLobbyChat = () => {
    if (!lobbyChatInput.trim()) return;
    sendOnlineLobbyChat(lobbyChatInput);
    setLobbyChatInput('');
  };

  const showLeaderboardRail = isConnected && !room;

  return (
    <div className="min-h-full bg-[radial-gradient(ellipse_at_top,rgba(56,189,248,0.12),transparent_48%),radial-gradient(ellipse_at_bottom_right,rgba(245,158,11,0.10),transparent_45%),linear-gradient(135deg,#020617_0%,#0f172a_50%,#090d1f_100%)] text-slate-100">
      <div
        className={`mx-auto w-full px-4 sm:px-6 py-5 space-y-5 ${
          showLeaderboardRail ? 'max-w-[1520px]' : 'max-w-6xl'
        }`}
      >
        <div
          className={
            showLeaderboardRail
              ? 'grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] 2xl:grid-cols-[minmax(0,1fr)_350px] gap-5 items-stretch'
              : ''
          }
        >
          <div className="min-w-0 space-y-5">
        {/* ==================== 顶部酒馆导航栏 ==================== */}
        <header className="rounded-3xl border border-slate-700/80 bg-slate-900/95 shadow-xl px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (room) leaveOnlineRoom();
                closeOnlineLobby();
              }}
              className="p-2.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 cursor-pointer shrink-0"
              title="返回首页"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>

            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 via-emerald-400 to-sky-500 p-[1.5px] shadow-lg shadow-amber-500/15 shrink-0">
              <div className="w-full h-full rounded-[14px] bg-slate-950 flex items-center justify-center">
                <Dices className="w-5 h-5 text-amber-300" />
              </div>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-extrabold tracking-tight text-white truncate">
                  四季酒馆 · 联机大厅
                </h1>
                {isConnected && (
                  <div className="flex items-center gap-1.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/35">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      {online.lobbyPlayers.length} 位法师在线
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-200 border border-amber-400/35">
                      {online.lobbyRooms.length} 张牌桌
                    </span>
                  </div>
                )}
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">
                查看实时牌桌与在线玩家，一键入座切磋或旁观高阶对局
              </p>
            </div>
          </div>

          {/* 右侧：我的法师名片 + 连接状态 + 设置 */}
          <div className="flex items-center gap-2 flex-wrap">
            {isConnected && (
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-2xl bg-slate-950/75 border border-slate-700/80">
                <MageAvatar
                  name={activeNickname}
                  seed={online.playerId ?? activeNickname}
                  online
                  size="xs"
                />
                {editingName ? (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      autoFocus
                      maxLength={24}
                      value={nameDraft}
                      onChange={(e) => setNameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSaveNickname();
                        if (e.key === 'Escape') setEditingName(false);
                      }}
                      className="w-28 rounded-lg bg-slate-900 border border-amber-400/70 px-2 py-0.5 text-xs text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleSaveNickname}
                      className="p-1 rounded-md bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                      title="保存昵称"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingName(false)}
                      className="p-1 rounded-md text-slate-400 hover:text-white cursor-pointer"
                      title="取消"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="min-w-0 flex flex-col">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setNameDraft(activeNickname);
                          setEditingName(true);
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-white hover:text-amber-200 cursor-pointer"
                        title="点击修改联机昵称"
                      >
                        <span className="max-w-[110px] truncate">{activeNickname}</span>
                        <Pencil className="w-3 h-3 text-slate-400" />
                      </button>
                      {online.authMode === 'account' && online.accountId ? (
                        <span
                          className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-400/35 max-w-[90px] truncate"
                          title={`轻账号 ID：${online.accountId}（仅自己可见）`}
                        >
                          轻账号
                        </span>
                      ) : (
                        <span
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-400 border border-slate-700"
                          title="当前为游客模式（已本地持久保存断线重连凭证）"
                        >
                          游客
                        </span>
                      )}
                    </div>
                    <PlayerLatencyBadge
                      latencyMs={online.myLatencyMs}
                      online={online.status === 'CONNECTED'}
                      className="mt-0.5"
                    />
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                clearOnlineError();
                setShowAuthModal(true);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                online.authMode === 'account'
                  ? 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border-amber-400/40'
                  : 'bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 border-sky-400/35'
              }`}
              title="轻账号免密登录/注册，或切回游客模式"
            >
              {online.authMode === 'account' ? (
                <>
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>切换轻账号</span>
                </>
              ) : (
                <>
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>轻账号登录 / 注册</span>
                </>
              )}
            </button>

            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                online.status === 'CONNECTED'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/35'
                  : online.status === 'CONNECTING' || online.status === 'RECONNECTING'
                    ? 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                    : 'bg-slate-800 text-slate-400 border-slate-700'
              }`}
            >
              {online.status === 'CONNECTED' ? (
                <Wifi className="w-3.5 h-3.5" />
              ) : (
                <WifiOff className="w-3.5 h-3.5" />
              )}
              {online.status === 'CONNECTED'
                ? '在线'
                : online.status === 'CONNECTING'
                  ? '连接中…'
                  : online.status === 'RECONNECTING'
                    ? '重连中…'
                    : '已断开'}
            </span>

            <button
              type="button"
              onClick={() => setShowSettings((v) => !v)}
              className={`p-2 rounded-xl border cursor-pointer ${
                showSettings
                  ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                  : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:text-white'
              }`}
              title="服务器与连接设置"
            >
              <Settings2 className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* 服务器高级设置面板 */}
        {showSettings && (
          <div className="rounded-2xl border border-slate-700/80 bg-slate-900/90 p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex-1 min-w-[240px]">
              <label className="text-xs font-bold text-slate-300 block mb-1">
                联机服务器 WebSocket 地址
              </label>
              <input
                type="text"
                value={wsUrl}
                onChange={(e) => setWsUrl(e.target.value)}
                className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-400"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setManualDisconnect(false);
                  connectOnline(activeNickname, wsUrl);
                  setShowSettings(false);
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
              >
                重新连接
              </button>
              {online.status !== 'DISCONNECTED' && (
                <button
                  type="button"
                  onClick={() => {
                    setManualDisconnect(true);
                    disconnectOnline();
                    setShowSettings(false);
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-rose-950 text-slate-300 hover:text-rose-200 border border-slate-700 cursor-pointer"
                >
                  断开连接
                </button>
              )}
            </div>
          </div>
        )}

        {/* 异地/他窗口顶号下线提示条 */}
        {online.sessionReplacedReason && (
          <div className="rounded-2xl border border-amber-400/50 bg-amber-950/50 px-4 py-3 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />
              <span>{online.sessionReplacedReason}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setManualDisconnect(false);
                  if (online.authMode === 'account' && online.accountId) {
                    loginOnlineAccount(online.accountId, { wsUrl, forceTakeover: true });
                  } else {
                    connectOnline(activeNickname, wsUrl);
                  }
                }}
                className="px-3 py-1.5 rounded-xl text-xs font-extrabold bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer"
              >
                重新接管连接
              </button>
              {online.authMode === 'account' && (
                <button
                  type="button"
                  onClick={() => {
                    setManualDisconnect(false);
                    switchOnlineToGuest(activeNickname, { wsUrl });
                  }}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                >
                  切回游客模式
                </button>
              )}
            </div>
          </div>
        )}

        {/* 错误提示条 */}
        {online.lastError && !online.sessionReplacedReason && !showAuthModal && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-950/50 px-4 py-3 text-xs text-rose-100 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />
              <span>{online.lastError}</span>
            </div>
            <button
              type="button"
              onClick={clearOnlineError}
              className="p-1 rounded-lg hover:bg-rose-900/60 text-rose-200 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* ==================== 未连接 / 正在重连状态卡片 ==================== */}
        {!isConnected && (
          <div className="rounded-3xl border border-slate-700/80 bg-slate-900/95 p-8 max-w-xl mx-auto text-center space-y-5 shadow-2xl">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-sky-500/20 to-amber-500/20 border border-sky-400/35 flex items-center justify-center">
              {online.status === 'CONNECTING' || online.status === 'RECONNECTING' ? (
                <RefreshCw className="w-7 h-7 text-amber-300 animate-spin" />
              ) : (
                <WifiOff className="w-7 h-7 text-slate-400" />
              )}
            </div>

            <div className="space-y-1.5">
              <h2 className="text-lg font-extrabold text-white">
                {online.status === 'CONNECTING'
                  ? '正在踏入四季酒馆…'
                  : online.status === 'RECONNECTING'
                    ? '未能连接到联机服务器，正在自动重试…'
                    : '尚未接入联机大厅'}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {online.status === 'RECONNECTING'
                  ? '请确认后端联机服务已启动（在项目根目录运行 npm run dev），或点击右上角设置检查服务器地址。'
                  : '设置你的法师昵称并进入酒馆，即可实时浏览所有房间与在线玩家。'}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 text-left">
              <input
                type="text"
                maxLength={24}
                value={reconnectNickname}
                onChange={(e) => setReconnectNickname(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    setManualDisconnect(false);
                    connectOnline(reconnectNickname, wsUrl);
                  }
                }}
                placeholder="输入法师昵称…"
                className="flex-1 rounded-xl bg-slate-950 border border-slate-700 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={() => {
                  setManualDisconnect(false);
                  connectOnline(reconnectNickname, wsUrl);
                }}
                className="px-5 py-2.5 rounded-xl text-sm font-extrabold bg-gradient-to-r from-amber-500 to-orange-500 hover:brightness-110 text-slate-950 shadow-lg cursor-pointer"
              >
                {online.status === 'RECONNECTING' ? '立即重试' : '游客进入酒馆'}
              </button>
            </div>
            <div className="pt-1 flex items-center justify-center">
              <button
                type="button"
                onClick={() => {
                  clearOnlineError();
                  setShowAuthModal(true);
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-sky-300 hover:text-sky-200 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5" />
                已有轻账号？免密码直接输入邮箱登录或注册
              </button>
            </div>
          </div>
        )}

        {/* ==================== 邀请链接快捷横幅 ==================== */}
        {isConnected && !room && pendingInviteRoomCode && !dismissedInvite && (
          <div className="rounded-2xl border border-amber-400/45 bg-gradient-to-r from-amber-950/55 via-slate-900/95 to-sky-950/45 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-lg">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300 shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-white">
                  收到好友牌桌邀请 · 房号{' '}
                  <span className="font-mono text-amber-300">#{pendingInviteRoomCode}</span>
                </div>
                <div className="text-xs text-slate-300">
                  点击右侧按钮即可直接入座，若房主设置了密码请先展开「凭房号加入」填写密码
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => joinOnlineRoom(pendingInviteRoomCode, undefined, false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-amber-400 hover:bg-amber-300 text-slate-950 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                立即入座
              </button>
              <button
                type="button"
                onClick={() => joinOnlineRoom(pendingInviteRoomCode, undefined, true)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                观战
              </button>
              <button
                type="button"
                onClick={() => setDismissedInvite(true)}
                className="p-2 rounded-xl text-slate-400 hover:text-white cursor-pointer"
                aria-label="忽略邀请"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ==================== 主大厅视图：实时牌桌列表 + 在线法师与公屏 ==================== */}
        {isConnected && !room && (
          <div className="lobby-subview-enter grid grid-cols-1 lg:grid-cols-[1.65fr_0.95fr] gap-5 items-stretch">
            {/* 左侧：实时牌桌大厅 */}
            <section className="rounded-3xl border border-slate-700/80 bg-slate-900/94 shadow-2xl overflow-hidden flex flex-col">
              {/* 工具栏 */}
              <div className="p-4 sm:p-5 border-b border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  {/* 筛选 Tabs */}
                  <div className="inline-flex items-center rounded-xl bg-slate-950/80 border border-slate-800 p-1 gap-1">
                    {(
                      [
                        { id: 'ALL', label: '全部牌桌', count: online.lobbyRooms.length },
                        { id: 'OPEN', label: '招募中', count: openRoomsCount },
                        { id: 'PLAYING', label: '激战中', count: playingRoomsCount },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRoomFilter(tab.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          roomFilter === tab.id
                            ? 'bg-slate-800 text-white shadow-sm'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                        <span
                          className={`ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full ${
                            roomFilter === tab.id
                              ? 'bg-amber-400/20 text-amber-200'
                              : 'bg-slate-900 text-slate-500'
                          }`}
                        >
                          {tab.count}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* 右侧操作按钮 */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCodeJoinBar((v) => !v)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border cursor-pointer transition-all ${
                        showCodeJoinBar
                          ? 'bg-sky-500/20 border-sky-400/50 text-sky-200'
                          : 'bg-slate-800/90 border-slate-700 text-slate-300 hover:text-white'
                      }`}
                    >
                      <Hash className="w-3.5 h-3.5" />
                      凭房号加入
                    </button>

                    <button
                      type="button"
                      onClick={handleManualRefresh}
                      className="p-2 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 cursor-pointer"
                      title="刷新大厅列表"
                    >
                      <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-amber-300' : ''}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowCreateModal(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-slate-950 shadow-lg shadow-amber-500/20 cursor-pointer"
                    >
                      <Plus className="w-4 h-4 stroke-[2.5]" />
                      开设新牌桌
                    </button>
                  </div>
                </div>

                {/* 搜索栏 */}
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-2.5" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="搜索牌桌名称、6 位房号或玩家昵称…"
                    className="w-full rounded-xl bg-slate-950/75 border border-slate-800 pl-10 pr-9 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400/70"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-white cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* 可折叠：凭房号直达条 */}
                {showCodeJoinBar && (
                  <div className="rounded-2xl border border-sky-400/35 bg-sky-950/25 p-3.5 space-y-2.5">
                    <div className="text-xs font-bold text-sky-200 flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5" />
                      输入好友分享的 6 位房号快速直达
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2">
                      <input
                        type="text"
                        maxLength={12}
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="6 位房号（如 K7M9XP）"
                        className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs font-mono tracking-[0.2em] uppercase text-white focus:outline-none focus:border-sky-400"
                      />
                      <input
                        type="password"
                        maxLength={32}
                        value={joinPassword}
                        onChange={(e) => setJoinPassword(e.target.value)}
                        placeholder="房间密码（如有）"
                        className="rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white focus:outline-none focus:border-sky-400"
                      />
                      <button
                        type="button"
                        disabled={joinCode.trim().length < 4}
                        onClick={() =>
                          joinOnlineRoom(
                            joinCode,
                            joinPassword.trim() || undefined,
                            joinAsSpectator,
                          )
                        }
                        className="px-4 py-2 rounded-xl text-xs font-extrabold bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer disabled:opacity-40"
                      >
                        {joinAsSpectator ? '进入观战' : '直达牌桌'}
                      </button>
                    </div>
                    <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={joinAsSpectator}
                        onChange={(e) => setJoinAsSpectator(e.target.checked)}
                        className="accent-sky-400"
                      />
                      以观战者身份进入旁观
                    </label>
                  </div>
                )}
              </div>

              {/* 牌桌网格内容区 */}
              <div className="p-4 sm:p-5 min-h-[430px] flex-1 flex flex-col">
                {filteredRooms.length > 0 ? (
                  <div className="grid grid-cols-1 gap-3.5">
                    {filteredRooms.map((r) => (
                      <RoomTableCard
                        key={r.roomId}
                        room={r}
                        myPlayerId={online.playerId}
                        playerLatencies={online.playerLatencies}
                        onJoin={(code, pwd, spec) => joinOnlineRoom(code, pwd, Boolean(spec))}
                      />
                    ))}
                  </div>
                ) : online.lobbyRooms.length === 0 ? (
                  /* 具象化空酒馆牌桌引导 */
                  <div className="flex-1 min-h-[380px] flex flex-col items-center justify-center text-center px-6 py-8">
                    <div className="relative w-52 h-32 rounded-3xl border-2 border-dashed border-emerald-500/30 bg-[radial-gradient(ellipse_at_center,rgba(16,185,129,0.12),rgba(15,23,42,0.5)_70%)] flex items-center justify-center mb-5">
                      <span className="absolute -top-3 left-8 w-7 h-7 rounded-full bg-sky-500/20 border border-sky-400/40 flex items-center justify-center text-[10px] font-bold text-sky-300">
                        冬
                      </span>
                      <span className="absolute -top-3 right-8 w-7 h-7 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-[10px] font-bold text-emerald-300">
                        春
                      </span>
                      <span className="absolute -bottom-3 left-8 w-7 h-7 rounded-full bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-[10px] font-bold text-amber-300">
                        夏
                      </span>
                      <span className="absolute -bottom-3 right-8 w-7 h-7 rounded-full bg-rose-500/20 border border-rose-400/40 flex items-center justify-center text-[10px] font-bold text-rose-300">
                        秋
                      </span>
                      <div className="flex flex-col items-center gap-1">
                        <Dices className="w-7 h-7 text-amber-300/80" />
                        <span className="text-[11px] font-semibold text-slate-400">
                          虚位以待的四季牌桌
                        </span>
                      </div>
                    </div>

                    <h3 className="text-base font-extrabold text-white">
                      大厅里还没有活跃牌桌
                    </h3>
                    <p className="text-xs text-slate-400 max-w-md mt-1.5 leading-relaxed">
                      开设一张牌桌后，右侧所有在线法师都会实时看到你的房间并能一键入座；你也可以在牌桌内添加 AI 傀儡立即开局。
                    </p>

                    <div className="flex flex-wrap items-center justify-center gap-3 mt-5">
                      <button
                        type="button"
                        onClick={() => setShowCreateModal(true)}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-extrabold bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-slate-950 shadow-lg shadow-amber-500/20 cursor-pointer"
                      >
                        <Plus className="w-4 h-4 stroke-[2.5]" />
                        自定义开设新牌桌
                      </button>
                      <button
                        type="button"
                        onClick={handleQuickCreate2P}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/40 cursor-pointer"
                      >
                        <Zap className="w-3.5 h-3.5" />
                        一键开设 2 人标准桌
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 min-h-[280px] flex flex-col items-center justify-center text-center space-y-3">
                    <Search className="w-8 h-8 text-slate-600" />
                    <div className="text-sm font-bold text-slate-300">没有符合筛选条件的牌桌</div>
                    <button
                      type="button"
                      onClick={() => {
                        setRoomFilter('ALL');
                        setSearchQuery('');
                      }}
                      className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 cursor-pointer"
                    >
                      查看全部 {online.lobbyRooms.length} 张牌桌
                    </button>
                  </div>
                )}
              </div>
            </section>

            {/* 中右侧栏：在线法师名录 + 酒馆约战公屏 */}
            <aside className="flex flex-col gap-5">
              {/* 在线法师名录 */}
              <div className="rounded-3xl border border-slate-700/80 bg-slate-900/94 shadow-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-emerald-400" />
                    <h3 className="text-sm font-extrabold text-white">在线法师</h3>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                    {online.lobbyPlayers.length} 人在线
                  </span>
                </div>

                <div className="p-3 max-h-[270px] overflow-y-auto space-y-2">
                  {online.lobbyPlayers.length === 0 ? (
                    <div className="text-xs text-slate-500 text-center py-6">
                      正在同步在线法师名单…
                    </div>
                  ) : (
                    online.lobbyPlayers.map((p) => {
                      const st = getPlayerStatusMeta(p.status);
                      const isMe = p.playerId === online.playerId;
                      const clickable = Boolean(p.roomCode && !isMe);
                      return (
                        <div
                          key={p.playerId}
                          onClick={clickable ? () => handlePlayerClick(p) : undefined}
                          title={
                            clickable
                              ? p.status === 'IN_ROOM'
                                ? `点击加入 ${p.nickname} 的牌桌 (#${p.roomCode})`
                                : `点击旁观 ${p.nickname} 所在的牌桌 (#${p.roomCode})`
                              : undefined
                          }
                          className={`rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2 transition-all ${
                            isMe
                              ? 'bg-emerald-950/25 border-emerald-500/35'
                              : clickable
                                ? 'bg-slate-950/65 border-slate-800 hover:border-sky-400/50 hover:bg-slate-800/60 cursor-pointer'
                                : 'bg-slate-950/60 border-slate-800/90'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <MageAvatar
                              name={p.nickname}
                              seed={p.playerId}
                              online
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-bold text-white truncate">
                                  {p.nickname}
                                </span>
                                {isMe && (
                                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-500/20 text-emerald-300 font-bold">
                                    我
                                  </span>
                                )}
                                {p.isAccount && (
                                  <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-400/25 font-semibold">
                                    轻账号
                                  </span>
                                )}
                              </div>
                              <PlayerLatencyBadge
                                latencyMs={online.playerLatencies[p.playerId] ?? p.latencyMs}
                                online
                                className="mt-0.5"
                              />
                              <div className="text-[10px] text-slate-400 truncate mt-0.5">
                                {p.roomCode
                                  ? `${p.roomName ?? '牌桌'} · #${p.roomCode}`
                                  : '正在大厅挑选牌桌'}
                              </div>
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
              </div>

              {/* 酒馆约战公屏 */}
              <div className="rounded-3xl border border-slate-700/80 bg-slate-900/94 shadow-xl overflow-hidden flex flex-col flex-1 min-h-[310px] max-h-[420px]">
                <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-4 h-4 text-sky-400" />
                    <h3 className="text-sm font-extrabold text-white">酒馆约战公屏</h3>
                  </div>
                  <span className="text-[10px] text-slate-400">全体大厅可见</span>
                </div>

                <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
                  {online.lobbyChatMessages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-1.5">
                      <MessageSquare className="w-6 h-6 text-slate-700" />
                      <p className="text-xs text-slate-400">
                        在这里和在线法师打声招呼、约战开桌！
                      </p>
                    </div>
                  ) : (
                    online.lobbyChatMessages.map((msg) => {
                      const isMine = msg.senderId === online.playerId;
                      return (
                        <div
                          key={msg.id}
                          className={`rounded-xl px-3 py-1.5 text-xs leading-relaxed ${
                            isMine
                              ? 'bg-sky-500/15 border border-sky-400/25 ml-5'
                              : 'bg-slate-950/70 border border-slate-800 mr-5'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`font-bold text-[11px] ${
                                isMine ? 'text-sky-300' : 'text-amber-200'
                              }`}
                            >
                              {msg.senderName}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              {formatChatTime(msg.ts)}
                            </span>
                          </div>
                          <div className="text-slate-200 break-words mt-0.5">{msg.text}</div>
                        </div>
                      );
                    })
                  )}
                  <div ref={lobbyChatEndRef} />
                </div>

                <div className="p-2.5 border-t border-slate-800 bg-slate-950/50 flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={300}
                    value={lobbyChatInput}
                    onChange={(e) => setLobbyChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleSendLobbyChat();
                    }}
                    placeholder="在大厅喊一声约战…"
                    className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={handleSendLobbyChat}
                    className="p-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
                    aria-label="发送公屏消息"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </aside>
          </div>
        )}

        {/* ==================== 牌桌备战室视图（已入座或观战） ==================== */}
        {isConnected && room && (
          <div className="lobby-subview-enter">
            <WaitingTableView
              room={room}
              myPlayerId={online.playerId}
              playerLatencies={online.playerLatencies}
              chatMessages={online.chatMessages}
              lobbyPlayers={online.lobbyPlayers}
              onLeave={leaveOnlineRoom}
              onUpdateConfig={updateOnlineRoomConfig}
              onSetReady={setOnlineReady}
              onAddBot={() => addOnlineBot()}
              onRemoveBot={removeOnlineBot}
              onKickPlayer={kickOnlinePlayer}
              onStartGame={startOnlineGame}
              onSendChat={sendOnlineChat}
            />
          </div>
        )}
          </div>

          {/* 最右侧独立栏：大法师排行榜（与顶部导航栏平齐，大屏下随大厅整体居中） */}
          {showLeaderboardRail && (
            <aside className="xl:relative">
              <div className="xl:absolute xl:inset-0">
                <div className="xl:sticky xl:top-5 xl:h-full xl:max-h-[calc(100vh-2.5rem)]">
                  <LeaderboardPanel
                    entries={online.leaderboard}
                    myPlayerId={online.playerId}
                    fillHeight
                  />
                </div>
              </div>
            </aside>
          )}
        </div>

        {/* 底部简要说明 */}
        <footer className="flex items-center justify-center gap-2 text-[11px] text-slate-500 pb-2">
          <Shield className="w-3.5 h-3.5 text-emerald-400/75" />
          服务端公平发牌与手牌隐私保护 · 断线重连自动保留原牌桌席位
        </footer>
      </div>

      {/* 开设新牌桌弹窗 */}
      <CreateRoomModal
        open={showCreateModal}
        defaultNickname={activeNickname}
        onClose={() => setShowCreateModal(false)}
        onCreate={(opts) => createOnlineRoom(opts)}
      />

      {/* 轻账号登录 / 注册与游客切换弹窗 */}
      <AccountAuthModal
        open={showAuthModal}
        currentAuthMode={online.authMode}
        currentAccountId={online.accountId}
        currentNickname={activeNickname}
        pendingTakeover={online.pendingTakeover}
        lastError={online.lastError}
        onClose={() => setShowAuthModal(false)}
        onLogin={(accountId, forceTakeover) => {
          setManualDisconnect(false);
          loginOnlineAccount(accountId, { wsUrl, nickname: activeNickname, forceTakeover });
        }}
        onRegister={(accountId, nickname) => {
          setManualDisconnect(false);
          registerOnlineAccount(accountId, nickname, { wsUrl });
        }}
        onSwitchToGuest={() => {
          setManualDisconnect(false);
          switchOnlineToGuest(activeNickname, { wsUrl });
        }}
        onDismissTakeover={dismissOnlineTakeover}
        onClearError={clearOnlineError}
      />

      {/* 断线重连 / 重新登录后返回原对局确认弹窗 */}
      <RejoinRoomModal
        room={
          isConnected && !room && !showAuthModal && !online.pendingTakeover
            ? online.pendingRecoverableRoom
            : null
        }
        onAccept={acceptOnlineRejoin}
        onDismiss={dismissOnlineRejoin}
      />
    </div>
  );
}

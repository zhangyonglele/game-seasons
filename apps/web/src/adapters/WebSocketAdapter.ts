import {
  materializeProjectedStateForUI,
  type DispatchResult,
  type GameState,
  type ProjectedGameState,
} from '@seasons/engine';
import type {
  ClientMessage,
  DomainEvent,
  GameConfig,
  LeaderboardEntry,
  LobbyPlayerPresence,
  LobbyRoomSummary,
  PlayerCommand,
  RecoverableRoomSummary,
  RoomChatEntry,
  RoomPublicSnapshot,
  ServerMessage,
  UndoOutcome,
  UndoStateSummary,
} from '@seasons/protocol';
import type { GameClientAdapter, StructuredLogEntry } from './GameClientAdapter';

export type OnlineConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING';

export interface PendingAccountTakeover {
  accountId: string;
  nickname: string;
  inRoom: boolean;
  inGame: boolean;
  roomCode?: string | null;
  message: string;
}

export interface OnlineClientSnapshot {
  status: OnlineConnectionStatus;
  playerId: string | null;
  nickname: string;
  sessionToken: string | null;
  authMode: 'guest' | 'account';
  accountId: string | null;
  pendingTakeover: PendingAccountTakeover | null;
  pendingRecoverableRoom: RecoverableRoomSummary | null;
  sessionReplacedReason: string | null;
  room: RoomPublicSnapshot | null;
  lobbyRooms: LobbyRoomSummary[];
  lobbyPlayers: LobbyPlayerPresence[];
  lobbyChatMessages: RoomChatEntry[];
  leaderboard: LeaderboardEntry[];
  lobbyLastUpdatedAt: number | null;
  stateVersion: number;
  gameState: GameState | null;
  logs: StructuredLogEntry[];
  canUndo: boolean;
  undoState: UndoStateSummary | null;
  lastUndoNotice: { id: number; text: string; outcome?: UndoOutcome } | null;
  playerClocks: Record<string, number>;
  clockActivePlayerIds: string[];
  myLatencyMs: number | null;
  playerLatencies: Record<string, number>;
  chatMessages: RoomChatEntry[];
  lastError: string | null;
  lastErrorCode: string | null;
}

export interface WsLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: string,
    listener: (event: { data?: unknown; code?: number; reason?: string }) => void,
  ): void;
}

export type WsFactory = (url: string) => WsLike;

export interface SavedOnlineSessionHint {
  authMode: 'guest' | 'account';
  accountId: string | null;
  nickname: string;
  hasSavedToken: boolean;
  wasInActiveGame: boolean;
}

const BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000];
const INITIAL_PING_DELAY_MS = 200;
const INITIAL_LATENCY_REPORT_DELAY_MS = 250;
const PING_INTERVAL_MS = 4_000;
const HEARTBEAT_TIMEOUT_MS = 12_000;

const LEGACY_SESSION_TOKEN_KEY = 'seasons_online_session_token';
const GUEST_SESSION_TOKEN_KEY = 'seasons_online_guest_token';
const ACCOUNT_SESSION_TOKEN_KEY = 'seasons_online_account_token';
const ACCOUNT_ID_KEY = 'seasons_online_account_id';
const AUTH_MODE_KEY = 'seasons_online_auth_mode';
const NICKNAME_KEY = 'seasons_online_nickname';
const IN_ACTIVE_GAME_KEY = 'seasons_online_in_active_game';

interface PendingAuthIntent {
  authMode: 'guest' | 'login' | 'register';
  accountId?: string;
  nickname?: string;
  sessionToken?: string | null;
  forceTakeover?: boolean;
}

function nowMonotonicMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function safeLocalGet(key: string): string | null {
  try {
    if (typeof window === 'undefined') return null;
    const fromLocal = window.localStorage?.getItem(key) ?? null;
    if (fromLocal !== null) return fromLocal;
    // 兼容迁移：平滑读取旧版 sessionStorage 里的游客 token / 昵称
    const fromSession = window.sessionStorage?.getItem(key) ?? null;
    if (fromSession !== null) {
      window.localStorage?.setItem(key, fromSession);
      return fromSession;
    }
    return null;
  } catch {
    return null;
  }
}

function safeLocalSet(key: string, val: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(key, val);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

function safeLocalRemove(key: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.removeItem(key);
      window.sessionStorage?.removeItem(key);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

function readGuestTokenFromStorage(): string | null {
  return safeLocalGet(GUEST_SESSION_TOKEN_KEY) ?? safeLocalGet(LEGACY_SESSION_TOKEN_KEY);
}

function readAccountTokenFromStorage(): string | null {
  return safeLocalGet(ACCOUNT_SESSION_TOKEN_KEY);
}

function readSavedAuthMode(): 'guest' | 'account' {
  const mode = safeLocalGet(AUTH_MODE_KEY);
  const accountId = safeLocalGet(ACCOUNT_ID_KEY);
  if (mode === 'account' && accountId) {
    return 'account';
  }
  return 'guest';
}

export function readSavedOnlineSessionHint(): SavedOnlineSessionHint {
  const authMode = readSavedAuthMode();
  const accountId = authMode === 'account' ? safeLocalGet(ACCOUNT_ID_KEY) : null;
  const token =
    authMode === 'account' ? readAccountTokenFromStorage() : readGuestTokenFromStorage();
  return {
    authMode,
    accountId,
    nickname: safeLocalGet(NICKNAME_KEY) ?? '',
    hasSavedToken: Boolean(token || accountId),
    wasInActiveGame: safeLocalGet(IN_ACTIVE_GAME_KEY) === '1',
  };
}

/**
 * 权威联机 WebSocket 客户端适配器：
 * - 实现与 LocalHotseatAdapter 相同的 GameClientAdapter 接口；
 * - 支持「轻账号免密登录/注册（含防误顶号保护）」与「游客模式及游客持久断线重连」双轨并存；
 * - 使用 localStorage 持久化会话，配合心跳超时与网络/切前台监听大幅提升断线重连体验。
 */
export class WebSocketAdapter implements GameClientAdapter {
  private ws: WsLike | null = null;
  private wsUrl = '';
  private shouldReconnect = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private initialPingTimer: ReturnType<typeof setTimeout> | null = null;
  private initialReportTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingPings = new Map<number, number>();
  private lastPingTs = 0;
  private lastPongAt = 0;
  private hasReportedLatencyToServer = false;
  private pendingAuthIntent: PendingAuthIntent | null = null;
  private lifecycleBound = false;

  private clientSeq = 1;
  private logIdSeq = 0;
  private undoNoticeSeq = 0;

  private snapshot: OnlineClientSnapshot;

  private readonly listeners = new Set<(snap: OnlineClientSnapshot) => void>();
  private readonly wsFactory: WsFactory;

  constructor(wsFactory?: WsFactory) {
    this.wsFactory =
      wsFactory ?? ((url: string) => new WebSocket(url) as unknown as WsLike);

    const savedMode = readSavedAuthMode();
    const savedAccountId = savedMode === 'account' ? safeLocalGet(ACCOUNT_ID_KEY) : null;
    const savedToken =
      savedMode === 'account' ? readAccountTokenFromStorage() : readGuestTokenFromStorage();

    this.snapshot = {
      status: 'DISCONNECTED',
      playerId: null,
      nickname: safeLocalGet(NICKNAME_KEY) ?? '',
      sessionToken: savedToken,
      authMode: savedMode,
      accountId: savedAccountId,
      pendingTakeover: null,
      pendingRecoverableRoom: null,
      sessionReplacedReason: null,
      room: null,
      lobbyRooms: [],
      lobbyPlayers: [],
      lobbyChatMessages: [],
      leaderboard: [],
      lobbyLastUpdatedAt: null,
      stateVersion: 0,
      gameState: null,
      logs: [],
      canUndo: false,
      undoState: null,
      lastUndoNotice: null,
      playerClocks: {},
      clockActivePlayerIds: [],
      myLatencyMs: null,
      playerLatencies: {},
      chatMessages: [],
      lastError: null,
      lastErrorCode: null,
    };
  }

  subscribe(listener: (snap: OnlineClientSnapshot) => void): () => void {
    this.listeners.add(listener);
    listener(this.snapshot);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getOnlineSnapshot(): OnlineClientSnapshot {
    return this.snapshot;
  }

  // ---- GameClientAdapter 接口实现 ----

  getState(): GameState {
    if (!this.snapshot.gameState) {
      throw new Error('No synchronized online GameState yet');
    }
    return this.snapshot.gameState;
  }

  getLogs(): readonly StructuredLogEntry[] {
    return this.snapshot.logs;
  }

  canUndo(): boolean {
    return this.snapshot.canUndo;
  }

  sendCommand(cmd: PlayerCommand): DispatchResult {
    if (!this.ws || this.ws.readyState !== 1) {
      return {
        ok: false,
        errorCode: 'INVALID_PHASE',
        message: '与权威服务端断开连接，正在自动重连…',
      };
    }
    if (!this.snapshot.gameState || !this.snapshot.playerId) {
      return {
        ok: false,
        errorCode: 'INVALID_PHASE',
        message: '尚未同步到进行中的联机对局',
      };
    }

    const seq = this.clientSeq++;
    this.sendRaw({
      type: 'GAME_COMMAND',
      payload: {
        clientSeq: seq,
        expectedVersion: this.snapshot.stateVersion,
        command: { ...cmd, playerId: this.snapshot.playerId },
      },
    });

    // 异步权威模式：返回当前已同步状态，真实变更由服务端 GAME_PATCH_EVENTS 驱动刷新
    return {
      ok: true,
      state: this.snapshot.gameState,
      events: [],
      undoSafe: false,
    };
  }

  undo(): boolean {
    if (!this.snapshot.canUndo || !this.ws || this.ws.readyState !== 1) {
      return false;
    }
    this.sendRaw({
      type: 'GAME_UNDO_REQUEST',
      payload: {},
    });
    return true;
  }

  respondUndo(requestId: string, decision: 'APPROVE' | 'REJECT' | 'CANCEL'): boolean {
    if (!this.ws || this.ws.readyState !== 1) {
      return false;
    }
    this.sendRaw({
      type: 'GAME_UNDO_RESPOND',
      payload: { requestId, decision },
    });
    return true;
  }

  // ---- 连接、轻账号登录/注册、游客模式与房间大厅控制 API ----

  connect(wsUrl: string, nickname: string, explicitToken?: string): void {
    const trimmedName = nickname.trim() || '旅行法师';
    const isAccount = this.snapshot.authMode === 'account' && Boolean(this.snapshot.accountId);
    const token =
      explicitToken ??
      this.snapshot.sessionToken ??
      (isAccount ? readAccountTokenFromStorage() : readGuestTokenFromStorage());

    this.wsUrl = wsUrl;
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    this.pendingAuthIntent = null;
    safeLocalSet(NICKNAME_KEY, trimmedName);

    this.patchSnapshot({
      nickname: trimmedName,
      sessionToken: token,
      status: 'CONNECTING',
      pendingTakeover: null,
      sessionReplacedReason: null,
      lastError: null,
      lastErrorCode: null,
    });

    this.bindBrowserLifecycle();
    this.openSocket();
  }

  loginAccount(
    accountId: string,
    options?: { wsUrl?: string; nickname?: string; forceTakeover?: boolean },
  ): void {
    const cleanAccountId = accountId.trim();
    if (!cleanAccountId) return;
    const nickname = (options?.nickname ?? this.snapshot.nickname).trim() || undefined;
    const savedSameAccountToken =
      safeLocalGet(ACCOUNT_ID_KEY)?.toLowerCase() === cleanAccountId.toLowerCase()
        ? readAccountTokenFromStorage()
        : null;

    this.wsUrl = options?.wsUrl ?? (this.wsUrl || resolveDefaultWebSocketUrl());
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;

    const intent: PendingAuthIntent = {
      authMode: 'login',
      accountId: cleanAccountId,
      ...(nickname ? { nickname } : {}),
      sessionToken: options?.forceTakeover ? null : savedSameAccountToken,
      forceTakeover: Boolean(options?.forceTakeover),
    };

    this.patchSnapshot({
      pendingTakeover: null,
      sessionReplacedReason: null,
      lastError: null,
      lastErrorCode: null,
    });

    this.bindBrowserLifecycle();
    if (this.ws && this.ws.readyState === 1) {
      this.pendingAuthIntent = null;
      this.sendAuthHello(intent);
    } else {
      this.pendingAuthIntent = intent;
      this.patchSnapshot({ status: 'CONNECTING' });
      this.openSocket();
    }
  }

  registerAccount(accountId: string, nickname: string, options?: { wsUrl?: string }): void {
    const cleanAccountId = accountId.trim();
    if (!cleanAccountId) return;
    const cleanName =
      nickname.trim() || cleanAccountId.split('@')[0]?.slice(0, 24) || '旅行法师';

    this.wsUrl = options?.wsUrl ?? (this.wsUrl || resolveDefaultWebSocketUrl());
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;

    const intent: PendingAuthIntent = {
      authMode: 'register',
      accountId: cleanAccountId,
      nickname: cleanName,
    };

    this.patchSnapshot({
      pendingTakeover: null,
      sessionReplacedReason: null,
      lastError: null,
      lastErrorCode: null,
    });

    this.bindBrowserLifecycle();
    if (this.ws && this.ws.readyState === 1) {
      this.pendingAuthIntent = null;
      this.sendAuthHello(intent);
    } else {
      this.pendingAuthIntent = intent;
      this.patchSnapshot({ status: 'CONNECTING' });
      this.openSocket();
    }
  }

  switchToGuestMode(nickname?: string, options?: { wsUrl?: string }): void {
    const cleanName = (nickname ?? this.snapshot.nickname).trim() || '旅行法师';
    const guestToken = readGuestTokenFromStorage();

    safeLocalSet(AUTH_MODE_KEY, 'guest');
    safeLocalRemove(IN_ACTIVE_GAME_KEY);

    this.wsUrl = options?.wsUrl ?? (this.wsUrl || resolveDefaultWebSocketUrl());
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;

    const intent: PendingAuthIntent = {
      authMode: 'guest',
      nickname: cleanName,
      sessionToken: guestToken,
    };

    this.patchSnapshot({
      authMode: 'guest',
      accountId: null,
      sessionToken: guestToken,
      pendingTakeover: null,
      pendingRecoverableRoom: null,
      sessionReplacedReason: null,
      room: null,
      gameState: null,
      stateVersion: 0,
      logs: [],
      canUndo: false,
      undoState: null,
      lastUndoNotice: null,
      playerClocks: {},
      clockActivePlayerIds: [],
      chatMessages: [],
      lastError: null,
      lastErrorCode: null,
    });

    this.bindBrowserLifecycle();
    if (this.ws && this.ws.readyState === 1) {
      this.pendingAuthIntent = null;
      this.sendAuthHello(intent);
    } else {
      this.pendingAuthIntent = intent;
      this.patchSnapshot({ status: 'CONNECTING' });
      this.openSocket();
    }
  }

  dismissTakeover(): void {
    if (this.snapshot.pendingTakeover) {
      this.patchSnapshot({ pendingTakeover: null });
    }
  }

  acceptRecoverableRoom(): void {
    const target = this.snapshot.pendingRecoverableRoom;
    if (!target) return;
    this.patchSnapshot({ pendingRecoverableRoom: null });
    this.joinRoom(target.roomCode, undefined, target.role === 'SPECTATOR');
  }

  dismissRecoverableRoom(leaveServerRoom = false): void {
    const target = this.snapshot.pendingRecoverableRoom;
    safeLocalRemove(IN_ACTIVE_GAME_KEY);
    this.patchSnapshot({ pendingRecoverableRoom: null });
    if (leaveServerRoom && target) {
      this.sendRaw({
        type: 'ROOM_LEAVE',
        payload: {
          roomCode: target.roomCode,
          abandon: true,
        },
      });
    }
  }

  disconnect(): void {
    this.shouldReconnect = false;
    this.pendingAuthIntent = null;
    this.unbindBrowserLifecycle();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.clearPingTimers();
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.patchSnapshot({
      status: 'DISCONNECTED',
      room: null,
      lobbyRooms: [],
      lobbyPlayers: [],
      lobbyChatMessages: [],
      lobbyLastUpdatedAt: null,
      gameState: null,
      stateVersion: 0,
      logs: [],
      canUndo: false,
      undoState: null,
      lastUndoNotice: null,
      playerClocks: {},
      clockActivePlayerIds: [],
      myLatencyMs: null,
      playerLatencies: {},
      chatMessages: [],
      pendingTakeover: null,
      pendingRecoverableRoom: null,
    });
  }

  clearError(): void {
    if (this.snapshot.lastError || this.snapshot.lastErrorCode) {
      this.patchSnapshot({ lastError: null, lastErrorCode: null });
    }
  }

  updateNickname(nickname: string): void {
    const clean = nickname.trim().slice(0, 24);
    if (!clean) return;
    safeLocalSet(NICKNAME_KEY, clean);
    this.patchSnapshot({ nickname: clean });
    this.sendRaw({
      type: 'AUTH_UPDATE_NICKNAME',
      payload: { nickname: clean },
    });
  }

  requestLobbyList(): void {
    this.sendRaw({
      type: 'LOBBY_LIST_REQUEST',
      payload: {},
    });
  }

  sendLobbyChat(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.sendRaw({
      type: 'LOBBY_CHAT_SEND',
      payload: { text: clean },
    });
  }

  createRoom(options: {
    config: GameConfig;
    roomName?: string;
    password?: string;
    turnClockInitialSec?: number;
    turnClockIncrementSec?: number;
  }): void {
    if (this.snapshot.pendingRecoverableRoom) {
      this.patchSnapshot({ pendingRecoverableRoom: null });
    }
    this.sendRaw({
      type: 'ROOM_CREATE',
      payload: {
        config: options.config,
        ...(options.roomName?.trim() ? { roomName: options.roomName.trim() } : {}),
        ...(options.password ? { password: options.password } : {}),
        ...(options.turnClockInitialSec
          ? { turnClockInitialSec: options.turnClockInitialSec }
          : {}),
        ...(options.turnClockIncrementSec !== undefined
          ? { turnClockIncrementSec: options.turnClockIncrementSec }
          : {}),
      },
    });
  }

  joinRoom(roomCode: string, password?: string, asSpectator = false): void {
    if (this.snapshot.pendingRecoverableRoom) {
      this.patchSnapshot({ pendingRecoverableRoom: null });
    }
    this.sendRaw({
      type: 'ROOM_JOIN',
      payload: {
        roomCode: roomCode.trim().toUpperCase(),
        ...(password ? { password } : {}),
        ...(asSpectator ? { asSpectator: true } : {}),
      },
    });
  }

  leaveRoom(): void {
    const currentStatus = this.snapshot.room?.status;
    const isCurrentSpectator = Boolean(
      this.snapshot.playerId &&
        this.snapshot.room?.spectators.some((s) => s.playerId === this.snapshot.playerId),
    );
    if (isCurrentSpectator || (currentStatus !== 'IN_GAME' && currentStatus !== 'PAUSED')) {
      safeLocalRemove(IN_ACTIVE_GAME_KEY);
    }
    this.sendRaw({ type: 'ROOM_LEAVE', payload: {} });
    this.patchSnapshot({
      room: null,
      pendingRecoverableRoom: null,
      gameState: null,
      stateVersion: 0,
      logs: [],
      canUndo: false,
      undoState: null,
      lastUndoNotice: null,
      playerClocks: {},
      clockActivePlayerIds: [],
      chatMessages: [],
    });
  }

  updateRoomConfig(config: GameConfig): void {
    this.sendRaw({ type: 'ROOM_UPDATE_CONFIG', payload: { config } });
  }

  setReady(ready: boolean): void {
    this.sendRaw({ type: 'ROOM_READY', payload: { ready } });
  }

  addBot(nickname?: string): void {
    this.sendRaw({
      type: 'ROOM_ADD_BOT',
      payload: nickname ? { nickname } : {},
    });
  }

  removeBot(botPlayerId: string): void {
    this.sendRaw({
      type: 'ROOM_REMOVE_BOT',
      payload: { botPlayerId },
    });
  }

  kickPlayer(targetPlayerId: string): void {
    this.sendRaw({
      type: 'ROOM_KICK',
      payload: { targetPlayerId },
    });
  }

  startGame(): void {
    this.sendRaw({ type: 'ROOM_START_GAME', payload: {} });
  }

  rematch(): void {
    this.sendRaw({ type: 'ROOM_REMATCH', payload: {} });
  }

  sendChat(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.sendRaw({ type: 'CHAT_SEND', payload: { text: clean } });
  }

  requestSync(): void {
    this.sendRaw({
      type: 'SYNC_REQUEST',
      payload: { lastKnownVersion: this.snapshot.stateVersion },
    });
  }

  sendPing(): void {
    if (!this.ws || this.ws.readyState !== 1) return;

    // 检测半开连接：若超过 HEARTBEAT_TIMEOUT_MS 未收到 PONG，主动断开触发快速重连
    if (this.lastPongAt > 0 && nowMonotonicMs() - this.lastPongAt > HEARTBEAT_TIMEOUT_MS) {
      try {
        this.ws.close(4001, 'Heartbeat timeout');
      } catch {
        // ignore
      }
      return;
    }

    let ts = Date.now();
    if (ts <= this.lastPingTs) {
      ts = this.lastPingTs + 1;
    }
    this.lastPingTs = ts;
    this.pendingPings.set(ts, nowMonotonicMs());
    if (this.pendingPings.size > 12) {
      const oldestKey = this.pendingPings.keys().next().value;
      if (oldestKey !== undefined) {
        this.pendingPings.delete(oldestKey);
      }
    }
    const rttMs = this.snapshot.myLatencyMs;
    if (rttMs !== null && this.snapshot.playerId) {
      this.hasReportedLatencyToServer = true;
    }
    this.sendRaw({
      type: 'PING',
      payload: {
        ts,
        ...(rttMs !== null ? { rttMs } : {}),
      },
    });
  }

  // ---- 浏览器网络/前台恢复监听 ----

  private readonly handleBrowserOnline = (): void => {
    this.triggerImmediateReconnectOrPing();
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.triggerImmediateReconnectOrPing();
    }
  };

  private bindBrowserLifecycle(): void {
    if (this.lifecycleBound || typeof window === 'undefined') return;
    if (typeof window.addEventListener !== 'function') return;
    this.lifecycleBound = true;
    window.addEventListener('online', this.handleBrowserOnline);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private unbindBrowserLifecycle(): void {
    if (!this.lifecycleBound || typeof window === 'undefined') return;
    this.lifecycleBound = false;
    window.removeEventListener('online', this.handleBrowserOnline);
    if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private triggerImmediateReconnectOrPing(): void {
    if (!this.shouldReconnect) return;
    if (this.ws && this.ws.readyState === 1) {
      this.sendPing();
      return;
    }
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.reconnectAttempt = 0;
    this.openSocket();
  }

  // ---- 内部连接与协议解包 ----

  private clearPingTimers(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.initialPingTimer !== null) {
      clearTimeout(this.initialPingTimer);
      this.initialPingTimer = null;
    }
    if (this.initialReportTimer !== null) {
      clearTimeout(this.initialReportTimer);
      this.initialReportTimer = null;
    }
    this.pendingPings.clear();
    this.hasReportedLatencyToServer = false;
  }

  private sendAuthHello(intent?: PendingAuthIntent | null): void {
    // 仅当客户端当前已身处对局/牌桌内发生网络抖动断线重连时，才无感自动拉回原房；
    // 刷新页面、首次进入大厅、手动登录/切换账号一律传 autoRejoin: false，由用户通过确认弹窗决定是否返回。
    const autoRejoin = !intent && Boolean(this.snapshot.room || this.snapshot.gameState);

    if (intent) {
      this.sendRaw({
        type: 'AUTH_HELLO',
        payload: {
          authMode: intent.authMode,
          ...(intent.accountId ? { accountId: intent.accountId } : {}),
          ...(intent.nickname ? { nickname: intent.nickname } : {}),
          ...(intent.sessionToken ? { sessionToken: intent.sessionToken } : {}),
          ...(intent.forceTakeover ? { forceTakeover: true } : {}),
          autoRejoin: false,
        },
      });
      return;
    }

    const isAccount = this.snapshot.authMode === 'account' && Boolean(this.snapshot.accountId);
    if (isAccount && this.snapshot.accountId) {
      this.sendRaw({
        type: 'AUTH_HELLO',
        payload: {
          authMode: 'login',
          accountId: this.snapshot.accountId,
          ...(this.snapshot.nickname ? { nickname: this.snapshot.nickname } : {}),
          ...(this.snapshot.sessionToken ? { sessionToken: this.snapshot.sessionToken } : {}),
          autoRejoin,
        },
      });
      return;
    }

    this.sendRaw({
      type: 'AUTH_HELLO',
      payload: {
        authMode: 'guest',
        nickname: this.snapshot.nickname || '旅行法师',
        ...(this.snapshot.sessionToken ? { sessionToken: this.snapshot.sessionToken } : {}),
        autoRejoin,
      },
    });
  }

  private openSocket(): void {
    if (this.ws) {
      try {
        this.ws.close(1000, 'Reconnecting');
      } catch {
        // ignore
      }
      this.ws = null;
    }

    const ws = this.wsFactory(this.wsUrl);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.lastPongAt = nowMonotonicMs();
      this.patchSnapshot({ status: 'CONNECTED', lastError: null, lastErrorCode: null });

      const intent = this.pendingAuthIntent;
      this.pendingAuthIntent = null;
      this.sendAuthHello(intent);

      this.clearPingTimers();
      this.initialPingTimer = setTimeout(() => {
        this.initialPingTimer = null;
        this.sendPing();
      }, INITIAL_PING_DELAY_MS);
      this.pingTimer = setInterval(() => {
        this.sendPing();
      }, PING_INTERVAL_MS);
    });

    ws.addEventListener('message', (ev) => {
      if (this.ws !== ws) return;
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        this.handleServerMessage(msg);
      } catch {
        // ignore malformed frames
      }
    });

    ws.addEventListener('close', (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearPingTimers();

      const clearedUndoPatch = {
        canUndo: false,
        undoState: this.snapshot.undoState
          ? {
              ...this.snapshot.undoState,
              canRequest: false,
              pendingRequest: null,
            }
          : null,
      };

      // 被其他设备/窗口顶号（close code 4000），停止自动重连避免互踢死循环
      if (ev.code === 4000) {
        this.shouldReconnect = false;
        this.patchSnapshot({
          status: 'DISCONNECTED',
          myLatencyMs: null,
          ...clearedUndoPatch,
          sessionReplacedReason:
            this.snapshot.sessionReplacedReason ?? '该账号已在其他设备或窗口登录，当前连接已下线',
        });
        return;
      }

      if (!this.shouldReconnect) {
        this.patchSnapshot({ status: 'DISCONNECTED', myLatencyMs: null, ...clearedUndoPatch });
        return;
      }

      const delay =
        BACKOFF_DELAYS_MS[Math.min(this.reconnectAttempt, BACKOFF_DELAYS_MS.length - 1)]!;
      this.reconnectAttempt += 1;
      this.patchSnapshot({ status: 'RECONNECTING', myLatencyMs: null, ...clearedUndoPatch });
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        if (this.shouldReconnect) {
          this.openSocket();
        }
      }, delay);
    });

    ws.addEventListener('error', () => {
      if (this.ws !== ws) return;
      this.patchSnapshot({ lastError: '无法连接到联机服务器，请确认服务端已启动' });
    });
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'AUTH_WELCOME': {
        const resolvedAuthMode: 'guest' | 'account' =
          msg.payload.authMode ?? (msg.payload.accountId ? 'account' : 'guest');
        const resolvedAccountId =
          resolvedAuthMode === 'account' ? (msg.payload.accountId ?? this.snapshot.accountId) : null;
        const resolvedNickname = msg.payload.nickname ?? this.snapshot.nickname;

        safeLocalSet(AUTH_MODE_KEY, resolvedAuthMode);
        if (resolvedAuthMode === 'account') {
          safeLocalSet(ACCOUNT_SESSION_TOKEN_KEY, msg.payload.sessionToken);
          if (resolvedAccountId) {
            safeLocalSet(ACCOUNT_ID_KEY, resolvedAccountId);
          }
        } else {
          safeLocalSet(GUEST_SESSION_TOKEN_KEY, msg.payload.sessionToken);
          safeLocalSet(LEGACY_SESSION_TOKEN_KEY, msg.payload.sessionToken);
        }
        if (resolvedNickname) {
          safeLocalSet(NICKNAME_KEY, resolvedNickname);
        }
        const shouldPromptRejoin =
          msg.payload.autoRejoined === false && Boolean(msg.payload.recoverableRoom);
        const didAutoRejoin =
          Boolean(msg.payload.activeRoomCode) && msg.payload.autoRejoined !== false;

        if (didAutoRejoin) {
          safeLocalSet(IN_ACTIVE_GAME_KEY, '1');
        } else if (!msg.payload.activeRoomCode) {
          safeLocalRemove(IN_ACTIVE_GAME_KEY);
        }

        const switchedIdentity =
          this.snapshot.playerId !== null && this.snapshot.playerId !== msg.payload.playerId;

        const nextLatencies =
          this.snapshot.myLatencyMs !== null
            ? {
                ...this.snapshot.playerLatencies,
                [msg.payload.playerId]: this.snapshot.myLatencyMs,
              }
            : this.snapshot.playerLatencies;

        this.patchSnapshot({
          playerId: msg.payload.playerId,
          sessionToken: msg.payload.sessionToken,
          nickname: resolvedNickname,
          authMode: resolvedAuthMode,
          accountId: resolvedAccountId,
          pendingTakeover: null,
          pendingRecoverableRoom: shouldPromptRejoin ? (msg.payload.recoverableRoom ?? null) : null,
          sessionReplacedReason: null,
          playerLatencies: nextLatencies,
          lastError: null,
          lastErrorCode: null,
          ...(switchedIdentity && !didAutoRejoin
            ? {
                room: null,
                gameState: null,
                stateVersion: 0,
                logs: [],
                canUndo: false,
                undoState: null,
                lastUndoNotice: null,
                playerClocks: {},
                clockActivePlayerIds: [],
                chatMessages: [],
              }
            : {}),
        });
        // 若断线前已有版本号且服务端已自动拉回原房，主动发 SYNC_REQUEST 追帧
        if (didAutoRejoin && this.snapshot.stateVersion > 0 && !switchedIdentity) {
          this.requestSync();
        }
        break;
      }

      case 'AUTH_TAKEOVER_REQUIRED': {
        this.patchSnapshot({
          pendingTakeover: msg.payload,
          lastError: null,
          lastErrorCode: null,
        });
        break;
      }

      case 'LOBBY_SNAPSHOT': {
        const myId = this.snapshot.playerId;
        const nextLatencies: Record<string, number> = { ...this.snapshot.playerLatencies };
        for (const p of msg.payload.players) {
          if (p.latencyMs !== undefined) {
            nextLatencies[p.playerId] = p.latencyMs;
          }
        }
        for (const r of msg.payload.rooms) {
          for (const s of r.seats) {
            if (!s.isBot && s.online && s.latencyMs !== undefined) {
              nextLatencies[s.playerId] = s.latencyMs;
            }
          }
        }
        if (myId && this.snapshot.myLatencyMs !== null) {
          nextLatencies[myId] = this.snapshot.myLatencyMs;
        }
        const players = msg.payload.players.map((p) => {
          const ms = nextLatencies[p.playerId];
          return ms !== undefined ? { ...p, latencyMs: ms } : p;
        });
        const rooms = msg.payload.rooms.map((r) => ({
          ...r,
          seats: r.seats.map((s) => {
            if (s.isBot || !s.online) return s;
            const ms = nextLatencies[s.playerId];
            return ms !== undefined ? { ...s, latencyMs: ms } : s;
          }),
        }));
        this.patchSnapshot({
          lobbyRooms: rooms,
          lobbyPlayers: players,
          lobbyChatMessages: msg.payload.lobbyChat,
          leaderboard: msg.payload.leaderboard ?? this.snapshot.leaderboard,
          lobbyLastUpdatedAt: msg.payload.serverTs,
          playerLatencies: nextLatencies,
        });
        break;
      }

      case 'LOBBY_CHAT_MESSAGE': {
        const exists = this.snapshot.lobbyChatMessages.some((m) => m.id === msg.payload.id);
        if (!exists) {
          this.patchSnapshot({
            lobbyChatMessages: [...this.snapshot.lobbyChatMessages, msg.payload].slice(-50),
          });
        }
        break;
      }

      case 'ROOM_UPDATED': {
        const rawRoom = msg.payload.room as unknown as RoomPublicSnapshot;
        const myId = this.snapshot.playerId;
        const nextLatencies: Record<string, number> = { ...this.snapshot.playerLatencies };
        for (const s of rawRoom.seats) {
          if (s.isBot) continue;
          if (!s.online) {
            delete nextLatencies[s.playerId];
          } else if (s.latencyMs !== undefined) {
            nextLatencies[s.playerId] = s.latencyMs;
          }
        }
        if (myId && this.snapshot.myLatencyMs !== null) {
          nextLatencies[myId] = this.snapshot.myLatencyMs;
        }
        const room: RoomPublicSnapshot = {
          ...rawRoom,
          seats: rawRoom.seats.map((s) => {
            if (s.isBot || !s.online) {
              const { latencyMs: _drop, ...rest } = s;
              return rest;
            }
            const ms = nextLatencies[s.playerId];
            return ms !== undefined ? { ...s, latencyMs: ms } : s;
          }),
        };

        if (room.status === 'IN_GAME' || room.status === 'PAUSED' || room.status === 'STARTING') {
          safeLocalSet(IN_ACTIVE_GAME_KEY, '1');
        } else if (room.status === 'FINISHED' || room.status === 'CLOSED') {
          safeLocalRemove(IN_ACTIVE_GAME_KEY);
        }

        const resetGame = room.status === 'WAITING';
        this.patchSnapshot({
          room,
          pendingRecoverableRoom: null,
          playerLatencies: nextLatencies,
          chatMessages: room.recentChat ?? this.snapshot.chatMessages,
          ...(resetGame
            ? {
                gameState: null,
                stateVersion: 0,
                logs: [],
                canUndo: false,
                undoState: null,
                lastUndoNotice: null,
              }
            : {}),
        });
        break;
      }

      case 'GAME_STATE_SNAPSHOT': {
        const projected = msg.payload.view as unknown as ProjectedGameState;
        const uiState = materializeProjectedStateForUI(projected);
        const nextLogs = this.buildLogsFromEvents(uiState, msg.payload.recentEvents, true);
        if (uiState.phase === 'GAME_OVER') {
          safeLocalRemove(IN_ACTIVE_GAME_KEY);
        } else {
          safeLocalSet(IN_ACTIVE_GAME_KEY, '1');
        }
        const nextUndoState = msg.payload.undoState ?? null;
        this.patchSnapshot({
          stateVersion: msg.payload.stateVersion,
          gameState: uiState,
          logs: nextLogs,
          canUndo: Boolean(nextUndoState?.canRequest ?? msg.payload.canUndo),
          undoState: nextUndoState,
          lastError: null,
          lastErrorCode: null,
        });
        break;
      }

      case 'GAME_PATCH_EVENTS': {
        const projected = msg.payload.view as unknown as ProjectedGameState;
        const uiState = materializeProjectedStateForUI(projected);
        const nextLogs = this.buildLogsFromEvents(uiState, msg.payload.events, false);
        if (uiState.phase === 'GAME_OVER') {
          safeLocalRemove(IN_ACTIVE_GAME_KEY);
        }
        const nextUndoState = msg.payload.undoState ?? this.snapshot.undoState;
        this.patchSnapshot({
          stateVersion: msg.payload.stateVersion,
          gameState: uiState,
          logs: nextLogs,
          canUndo: Boolean(nextUndoState?.canRequest ?? msg.payload.canUndo),
          undoState: nextUndoState,
          lastError: null,
          lastErrorCode: null,
        });
        break;
      }

      case 'GAME_UNDO_STATE': {
        const nextUndoState = msg.payload.undoState;
        const nextNotice = msg.payload.notice
          ? {
              id: ++this.undoNoticeSeq,
              text: msg.payload.notice,
              outcome: msg.payload.outcome,
            }
          : this.snapshot.lastUndoNotice;
        this.patchSnapshot({
          undoState: nextUndoState,
          canUndo: nextUndoState.canRequest,
          lastUndoNotice: nextNotice,
        });
        break;
      }

      case 'COMMAND_ACK': {
        if (!msg.payload.ok) {
          this.patchSnapshot({
            lastError: msg.payload.message ?? `指令被拒绝 (${msg.payload.errorCode ?? 'ERROR'})`,
            lastErrorCode: msg.payload.errorCode ?? 'COMMAND_REJECTED',
          });
        }
        break;
      }

      case 'TIMER_TICK': {
        this.patchSnapshot({
          playerClocks: msg.payload.playerClocks,
          clockActivePlayerIds:
            msg.payload.activePlayerIds ??
            (msg.payload.activePlayerId ? [msg.payload.activePlayerId] : []),
        });
        break;
      }

      case 'PLAYER_PRESENCE': {
        if (!this.snapshot.room) break;
        const nextLatencies = { ...this.snapshot.playerLatencies };
        if (!msg.payload.online) {
          delete nextLatencies[msg.payload.playerId];
        }
        const nextSeats = this.snapshot.room.seats.map((s) =>
          s.playerId === msg.payload.playerId
            ? {
                ...s,
                online: msg.payload.online,
                reconnectDeadlineTs: msg.payload.reconnectDeadlineTs,
                ...(!msg.payload.online ? { latencyMs: undefined } : {}),
              }
            : s,
        );
        this.patchSnapshot({
          playerLatencies: nextLatencies,
          room: {
            ...this.snapshot.room,
            seats: nextSeats,
          },
        });
        break;
      }

      case 'CHAT_MESSAGE': {
        const exists = this.snapshot.chatMessages.some((m) => m.id === msg.payload.id);
        if (!exists) {
          this.patchSnapshot({
            chatMessages: [...this.snapshot.chatMessages, msg.payload].slice(-50),
          });
        }
        break;
      }

      case 'ERROR': {
        if (msg.payload.errorCode === 'SESSION_REPLACED') {
          this.shouldReconnect = false;
          this.patchSnapshot({
            lastError: msg.payload.message,
            lastErrorCode: msg.payload.errorCode,
            sessionReplacedReason: msg.payload.message,
          });
          break;
        }
        this.patchSnapshot({
          lastError: msg.payload.message,
          lastErrorCode: msg.payload.errorCode,
          ...(msg.payload.errorCode === 'KICKED'
            ? {
                room: null,
                gameState: null,
                stateVersion: 0,
                canUndo: false,
                undoState: null,
                lastUndoNotice: null,
              }
            : {}),
        });
        break;
      }

      case 'PLAYER_LATENCIES': {
        const myId = this.snapshot.playerId;
        const nextLatencies: Record<string, number> = { ...this.snapshot.playerLatencies };
        for (const [pid, ms] of Object.entries(msg.payload.latencies)) {
          if (pid === myId && this.snapshot.myLatencyMs !== null) {
            nextLatencies[pid] = this.snapshot.myLatencyMs;
          } else {
            nextLatencies[pid] = ms;
          }
        }
        const nextRoom = this.snapshot.room
          ? {
              ...this.snapshot.room,
              seats: this.snapshot.room.seats.map((s) => {
                if (s.isBot || !s.online) return s;
                const ms = nextLatencies[s.playerId];
                return ms !== undefined ? { ...s, latencyMs: ms } : s;
              }),
            }
          : null;
        const nextLobbyPlayers = this.snapshot.lobbyPlayers.map((p) => {
          const ms = nextLatencies[p.playerId];
          return ms !== undefined ? { ...p, latencyMs: ms } : p;
        });
        const nextLobbyRooms = this.snapshot.lobbyRooms.map((r) => ({
          ...r,
          seats: r.seats.map((s) => {
            if (s.isBot || !s.online) return s;
            const ms = nextLatencies[s.playerId];
            return ms !== undefined ? { ...s, latencyMs: ms } : s;
          }),
        }));
        this.patchSnapshot({
          playerLatencies: nextLatencies,
          room: nextRoom,
          lobbyPlayers: nextLobbyPlayers,
          lobbyRooms: nextLobbyRooms,
        });
        break;
      }

      case 'PONG': {
        this.lastPongAt = nowMonotonicMs();
        const startedAt = this.pendingPings.get(msg.payload.ts);
        this.pendingPings.delete(msg.payload.ts);
        const rawRtt =
          startedAt !== undefined
            ? nowMonotonicMs() - startedAt
            : Date.now() - msg.payload.ts;
        const rttMs = Math.max(0, Math.min(99999, Math.round(rawRtt)));
        const myId = this.snapshot.playerId;
        const nextLatencies = myId
          ? { ...this.snapshot.playerLatencies, [myId]: rttMs }
          : this.snapshot.playerLatencies;
        const nextRoom =
          myId && this.snapshot.room
            ? {
                ...this.snapshot.room,
                seats: this.snapshot.room.seats.map((s) =>
                  s.playerId === myId && !s.isBot && s.online ? { ...s, latencyMs: rttMs } : s,
                ),
              }
            : this.snapshot.room;
        const nextLobbyPlayers = myId
          ? this.snapshot.lobbyPlayers.map((p) =>
              p.playerId === myId ? { ...p, latencyMs: rttMs } : p,
            )
          : this.snapshot.lobbyPlayers;
        const nextLobbyRooms = myId
          ? this.snapshot.lobbyRooms.map((r) => ({
              ...r,
              seats: r.seats.map((s) =>
                s.playerId === myId && !s.isBot && s.online ? { ...s, latencyMs: rttMs } : s,
              ),
            }))
          : this.snapshot.lobbyRooms;

        this.patchSnapshot({
          myLatencyMs: rttMs,
          playerLatencies: nextLatencies,
          room: nextRoom,
          lobbyPlayers: nextLobbyPlayers,
          lobbyRooms: nextLobbyRooms,
        });

        if (!this.hasReportedLatencyToServer && myId && this.initialReportTimer === null) {
          this.initialReportTimer = setTimeout(() => {
            this.initialReportTimer = null;
            this.sendPing();
          }, INITIAL_LATENCY_REPORT_DELAY_MS);
        }
        break;
      }
    }
  }

  private buildLogsFromEvents(
    state: GameState,
    events: DomainEvent[],
    reset: boolean,
  ): StructuredLogEntry[] {
    const base = reset ? [] : [...this.snapshot.logs];
    if (reset) this.logIdSeq = 0;
    for (const ev of events) {
      this.logIdSeq += 1;
      base.push({
        id: this.logIdSeq,
        year: state.board.year,
        month: state.board.month,
        season: state.board.season,
        round: state.board.round,
        event: ev,
      });
    }
    return base;
  }

  private sendRaw(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== 1) return;
    this.ws.send(JSON.stringify(msg));
  }

  private patchSnapshot(patch: Partial<OnlineClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const cb of this.listeners) {
      cb(this.snapshot);
    }
  }
}

export function resolveDefaultWebSocketUrl(): string {
  if (typeof window === 'undefined') {
    return 'ws://127.0.0.1:3001/ws';
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

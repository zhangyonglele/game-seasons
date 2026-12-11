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
  LobbyPlayerPresence,
  LobbyRoomSummary,
  PlayerCommand,
  RoomChatEntry,
  RoomPublicSnapshot,
  ServerMessage,
} from '@seasons/protocol';
import type { GameClientAdapter, StructuredLogEntry } from './GameClientAdapter';

export type OnlineConnectionStatus =
  | 'DISCONNECTED'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'RECONNECTING';

export interface OnlineClientSnapshot {
  status: OnlineConnectionStatus;
  playerId: string | null;
  nickname: string;
  sessionToken: string | null;
  room: RoomPublicSnapshot | null;
  lobbyRooms: LobbyRoomSummary[];
  lobbyPlayers: LobbyPlayerPresence[];
  lobbyChatMessages: RoomChatEntry[];
  lobbyLastUpdatedAt: number | null;
  stateVersion: number;
  gameState: GameState | null;
  logs: StructuredLogEntry[];
  canUndo: boolean;
  playerClocks: Record<string, number>;
  clockActivePlayerIds: string[];
  myLatencyMs: number | null;
  playerLatencies: Record<string, number>;
  chatMessages: RoomChatEntry[];
  lastError: string | null;
}

export interface WsLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener(type: string, listener: (event: { data?: unknown }) => void): void;
}

export type WsFactory = (url: string) => WsLike;

const BACKOFF_DELAYS_MS = [1000, 2000, 4000, 8000];
const INITIAL_PING_DELAY_MS = 200;
const INITIAL_LATENCY_REPORT_DELAY_MS = 250;
const PING_INTERVAL_MS = 4_000;
const SESSION_TOKEN_KEY = 'seasons_online_session_token';
const NICKNAME_KEY = 'seasons_online_nickname';

function nowMonotonicMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function safeStorageGet(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, val: string): void {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(key, val);
    }
  } catch {
    // ignore storage errors in restricted environments
  }
}

/**
 * 权威联机 WebSocket 客户端适配器：
 * 实现与 LocalHotseatAdapter 相同的 GameClientAdapter 接口，
 * 使 GameBoard / PreludeStage / InterruptModalRouter 等前端业务组件零重写即可无缝切换联机。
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
  private hasReportedLatencyToServer = false;

  private clientSeq = 1;
  private logIdSeq = 0;

  private snapshot: OnlineClientSnapshot = {
    status: 'DISCONNECTED',
    playerId: null,
    nickname: safeStorageGet(NICKNAME_KEY) ?? '',
    sessionToken: safeStorageGet(SESSION_TOKEN_KEY),
    room: null,
    lobbyRooms: [],
    lobbyPlayers: [],
    lobbyChatMessages: [],
    lobbyLastUpdatedAt: null,
    stateVersion: 0,
    gameState: null,
    logs: [],
    canUndo: false,
    playerClocks: {},
    clockActivePlayerIds: [],
    myLatencyMs: null,
    playerLatencies: {},
    chatMessages: [],
    lastError: null,
  };

  private readonly listeners = new Set<(snap: OnlineClientSnapshot) => void>();
  private readonly wsFactory: WsFactory;

  constructor(wsFactory?: WsFactory) {
    this.wsFactory =
      wsFactory ?? ((url: string) => new WebSocket(url) as unknown as WsLike);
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

  // ---- 连接与房间大厅控制 API ----

  connect(wsUrl: string, nickname: string, explicitToken?: string): void {
    const trimmedName = nickname.trim() || '旅行法师';
    const token = explicitToken ?? this.snapshot.sessionToken ?? safeStorageGet(SESSION_TOKEN_KEY);

    this.wsUrl = wsUrl;
    this.shouldReconnect = true;
    this.reconnectAttempt = 0;
    safeStorageSet(NICKNAME_KEY, trimmedName);

    this.patchSnapshot({
      nickname: trimmedName,
      sessionToken: token,
      status: 'CONNECTING',
      lastError: null,
    });

    this.openSocket();
  }

  disconnect(): void {
    this.shouldReconnect = false;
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
      playerClocks: {},
      clockActivePlayerIds: [],
      myLatencyMs: null,
      playerLatencies: {},
      chatMessages: [],
    });
  }

  clearError(): void {
    if (this.snapshot.lastError) {
      this.patchSnapshot({ lastError: null });
    }
  }

  updateNickname(nickname: string): void {
    const clean = nickname.trim().slice(0, 24);
    if (!clean) return;
    safeStorageSet(NICKNAME_KEY, clean);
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
    this.sendRaw({ type: 'ROOM_LEAVE', payload: {} });
    this.patchSnapshot({
      room: null,
      gameState: null,
      stateVersion: 0,
      logs: [],
      canUndo: false,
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
      this.patchSnapshot({ status: 'CONNECTED', lastError: null });

      this.sendRaw({
        type: 'AUTH_HELLO',
        payload: {
          nickname: this.snapshot.nickname || '旅行法师',
          ...(this.snapshot.sessionToken ? { sessionToken: this.snapshot.sessionToken } : {}),
        },
      });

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

    ws.addEventListener('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.clearPingTimers();
      if (!this.shouldReconnect) {
        this.patchSnapshot({ status: 'DISCONNECTED', myLatencyMs: null });
        return;
      }

      const delay =
        BACKOFF_DELAYS_MS[Math.min(this.reconnectAttempt, BACKOFF_DELAYS_MS.length - 1)]!;
      this.reconnectAttempt += 1;
      this.patchSnapshot({ status: 'RECONNECTING', myLatencyMs: null });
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
        safeStorageSet(SESSION_TOKEN_KEY, msg.payload.sessionToken);
        const resolvedNickname = msg.payload.nickname ?? this.snapshot.nickname;
        if (resolvedNickname) {
          safeStorageSet(NICKNAME_KEY, resolvedNickname);
        }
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
          playerLatencies: nextLatencies,
          lastError: null,
        });
        // 若断线前已有版本号且服务端提示仍在原房，主动发 SYNC_REQUEST 追帧
        if (msg.payload.activeRoomCode && this.snapshot.stateVersion > 0) {
          this.requestSync();
        }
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
        const resetGame = room.status === 'WAITING';
        this.patchSnapshot({
          room,
          playerLatencies: nextLatencies,
          chatMessages: room.recentChat ?? this.snapshot.chatMessages,
          ...(resetGame
            ? {
                gameState: null,
                stateVersion: 0,
                logs: [],
                canUndo: false,
              }
            : {}),
        });
        break;
      }

      case 'GAME_STATE_SNAPSHOT': {
        const projected = msg.payload.view as unknown as ProjectedGameState;
        const uiState = materializeProjectedStateForUI(projected);
        const nextLogs = this.buildLogsFromEvents(uiState, msg.payload.recentEvents, true);
        this.patchSnapshot({
          stateVersion: msg.payload.stateVersion,
          gameState: uiState,
          logs: nextLogs,
          canUndo: Boolean(msg.payload.canUndo),
          lastError: null,
        });
        break;
      }

      case 'GAME_PATCH_EVENTS': {
        const projected = msg.payload.view as unknown as ProjectedGameState;
        const uiState = materializeProjectedStateForUI(projected);
        const nextLogs = this.buildLogsFromEvents(uiState, msg.payload.events, false);
        this.patchSnapshot({
          stateVersion: msg.payload.stateVersion,
          gameState: uiState,
          logs: nextLogs,
          canUndo: Boolean(msg.payload.canUndo),
          lastError: null,
        });
        break;
      }

      case 'COMMAND_ACK': {
        if (!msg.payload.ok) {
          this.patchSnapshot({
            lastError: msg.payload.message ?? `指令被拒绝 (${msg.payload.errorCode ?? 'ERROR'})`,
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
        this.patchSnapshot({
          lastError: msg.payload.message,
          ...(msg.payload.errorCode === 'KICKED'
            ? { room: null, gameState: null, stateVersion: 0 }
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

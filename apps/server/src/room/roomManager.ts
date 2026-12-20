import { randomBytes, randomUUID } from 'node:crypto';
import {
  createInitialGameState,
  dispatch,
  getLegalCommands,
  nextRandomInt,
  projectEventsForViewer,
  projectStateForViewer,
  type GameState,
} from '@seasons/engine';
import {
  ClientMessageSchema,
  createDefaultGameConfig,
  isValidLightAccountEmail,
  type ClientMessage,
  type DomainEvent,
  type GameConfig,
  type LeaderboardEntry,
  type LobbyPlayerPresence,
  type LobbyPlayerStatus,
  type LobbyRoomSummary,
  type LobbySnapshotPayload,
  type PlayerCommand,
  type PendingUndoRequest,
  type RecoverableRoomSummary,
  type RoomChatEntry,
  type RoomPublicSnapshot,
  type RoomSeat,
  type RoomSpectator,
  type RoomStatus,
  type ServerMessage,
  type UndoOutcome,
  type UndoStateSummary,
  type UndoVoteDecision,
} from '@seasons/protocol';
import {
  TokenBucketRateLimiter,
  hashRoomPassword,
  signSessionToken,
  verifyRoomPassword,
  verifySessionToken,
} from '../auth/sessionAuth';
import {
  DEFAULT_ABANDONED_GAME_MAX_IDLE_MS,
  DEFAULT_MATCH_RETENTION_MS,
  DEFAULT_MAX_DB_SIZE_BYTES,
  DEFAULT_SESSION_TTL_MS,
  DEFAULT_STALE_ROOM_MAX_IDLE_MS,
  type MatchPlayerRow,
  type SeasonsDatabase,
  type StorageMaintenanceReport,
} from '../db/database';
import type { WsConnection } from '../ws/wsTransport';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RING_BUFFER_LIMIT = 120;
const MAX_CHAT_HISTORY = 50;
const MAX_UNDOS_PER_PLAYER = 1;
const UNDO_REQUEST_TIMEOUT_MS = 30_000;
const MAX_UNDO_ATTEMPTS_PER_CHECKPOINT = 2;
const DEFAULT_UNDO_COOLDOWN_MS = 10_000;

function describeCommandForUndo(command: PlayerCommand): string {
  switch (command.type) {
    case 'ROLL_SEASON_DICE':
      return '掷季节骰';
    case 'PICK_DIE':
      return '选择季节骰';
    case 'USE_DIE_STAR':
      return '使用骰子星标（提升召唤等级）';
    case 'USE_DIE_DRAW':
      return '使用骰子抽牌';
    case 'TRANSMUTE_ENERGY':
      return '晶化能量';
    case 'SUMMON_CARD':
      return '召唤力量牌';
    case 'ACTIVATE_CARD':
      return '激活场上卡牌';
    case 'USE_BONUS_ACTION':
      return '使用奖励行动';
    case 'USE_SPECIAL_ABILITY_TOKEN':
      return '使用特殊能力标记';
    case 'USE_ENCHANTMENT_ACTION':
      return '使用结界行动';
    case 'END_TURN':
      return '结束回合';
    case 'RESOLVE_INTERRUPT':
      return '完成中断选择';
    case 'SPLIT_LIBRARIES':
      return '完成序章分牌';
    case 'ELEMENTAL_CONSTRUCTION_SUBMIT':
      return '提交元素构筑选牌';
    case 'DRAFT_PICK_CARD':
      return '完成轮抽选牌';
    case 'PICK_SPECIAL_ABILITY_TOKEN':
      return '选择特殊能力标记';
    default:
      return '上一步操作';
  }
}

function deriveDefaultNicknameFromEmail(email: string): string {
  const localPart = email.split('@')[0]?.trim() || '旅行法师';
  return localPart.slice(0, 24);
}

interface VersionedEventBatch {
  fromVersion: number;
  toVersion: number;
  events: DomainEvent[];
  authStateAfter: GameState;
}

interface UndoCheckpoint {
  version: number;
  state: GameState;
  commandSeqNo: number;
  actorPlayerId: string;
  commandType: PlayerCommand['type'];
  actionSummary: string;
  playerClocksSnapshot: Record<string, number>;
  clockIncrementApplied: { playerId: string; amount: number } | null;
  botRngSnapshot: { rngState: number };
  attemptCount: number;
  lockedOut: boolean;
  lockedOutReason?: string;
}

interface PersistedRoomPayload {
  roomName?: string;
  seats: RoomSeat[];
  spectators: RoomSpectator[];
  playerClocks: Record<string, number>;
  turnClockInitialSec: number;
  turnClockIncrementSec: number;
  matchId: string | null;
  commandSeqNo: number;
  recentChat: RoomChatEntry[];
  authState: GameState | null;
  undoUsedByPlayer?: Record<string, number>;
}

interface ActiveRoomRuntime {
  roomId: string;
  roomCode: string;
  roomName: string;
  hostId: string;
  status: RoomStatus;
  passwordHash: string | null;
  config: GameConfig;
  seats: RoomSeat[];
  spectators: RoomSpectator[];
  turnClockInitialSec: number;
  turnClockIncrementSec: number;
  playerClocks: Record<string, number>;
  stateVersion: number;
  matchId: string | null;
  commandSeqNo: number;
  authState: GameState | null;
  recentChat: RoomChatEntry[];
  eventRing: VersionedEventBatch[];
  /** 用于快照下发与悔棋回滚后保留历史日志的事件序列（独立于增量追帧 eventRing） */
  snapshotEventHistory: VersionedEventBatch[];
  lastUndoCheckpoint: UndoCheckpoint | null;
  undoUsedByPlayer: Record<string, number>;
  undoCooldownUntilByPlayer: Record<string, number>;
  pendingUndoRequest: PendingUndoRequest | null;
  lastClientSeqByPlayer: Map<
    string,
    { seq: number; ack: Extract<ServerMessage, { type: 'COMMAND_ACK' }> }
  >;
  /** 单房间内存 FIFO 串行指令队列 */
  commandQueue: Array<() => void>;
  drainingQueue: boolean;
  botRng: { rngState: number };
  updatedAt: number;
}

interface ClientSessionContext {
  conn: WsConnection;
  authenticated: boolean;
  playerId: string | null;
  nickname: string;
  accountId: string | null;
  sessionToken: string | null;
  roomId: string | null;
  latencyMs: number | null;
  lastLatencyBroadcastAt: number;
  commandLimiter: TokenBucketRateLimiter;
  chatLimiter: TokenBucketRateLimiter;
}

export interface RoomManagerOptions {
  db: SeasonsDatabase;
  sessionSecret?: string;
  /** 统一登录持久化有效期（同时控制游客无状态 Token 与轻账号 sessions 表过期时间，默认 2 天） */
  sessionTtlMs?: number;
  disconnectGraceMs?: number;
  clockTickIntervalMs?: number;
  staleRoomCleanupIntervalMs?: number;
  staleRoomMaxIdleMs?: number;
  abandonedGameMaxIdleMs?: number;
  matchRetentionMs?: number;
  maxDbSizeBytes?: number;
  /** 可关闭自动定时器和 Bot 延迟便于单元测试确定性控制 */
  disableBackgroundTimers?: boolean;
  /** 可选覆盖单连接指令频控（默认突发 15、恢复 10/s） */
  commandRateLimit?: { capacity: number; refillPerSec: number };
  /** 悔棋被拒/取消/超时后的冷却时长（默认 10s，用于防止反复刷请求） */
  undoCooldownMs?: number;
}

function normalizeRestoredGameState(raw: GameState | null | undefined): GameState | null {
  if (!raw || !raw.board || !Array.isArray(raw.players)) return null;
  return {
    ...raw,
    board: {
      ...raw.board,
      droughtTriggeredYears: Array.isArray(raw.board.droughtTriggeredYears)
        ? raw.board.droughtTriggeredYears
        : [],
      replicaStockpileRemaining:
        typeof raw.board.replicaStockpileRemaining === 'number'
          ? raw.board.replicaStockpileRemaining
          : 10,
      otusZone: Array.isArray(raw.board.otusZone) ? raw.board.otusZone : [],
      lastDestinyDieRoll: raw.board.lastDestinyDieRoll ?? null,
      roundPendingForwardSteps:
        typeof raw.board.roundPendingForwardSteps === 'number'
          ? raw.board.roundPendingForwardSteps
          : 0,
      voidTriggeredYears: Array.isArray(raw.board.voidTriggeredYears)
        ? raw.board.voidTriggeredYears
        : [],
    },
    players: raw.players.map((p) => ({
      ...p,
      specialAbilityCandidates: Array.isArray(p.specialAbilityCandidates)
        ? p.specialAbilityCandidates
        : [],
      specialAbilityTokenId: p.specialAbilityTokenId ?? null,
      specialAbilityTokenUsed: Boolean(p.specialAbilityTokenUsed),
      privatePeek: p.privatePeek ?? null,
      destinyPoints: typeof p.destinyPoints === 'number' ? p.destinyPoints : 0,
      usedFertileGrave: Boolean(p.usedFertileGrave),
      turnFlags: {
        ...p.turnFlags,
        heartOfArgosTriggeredIds: Array.isArray(p.turnFlags?.heartOfArgosTriggeredIds)
          ? p.turnFlags.heartOfArgosTriggeredIds
          : [],
        destinyDieUsed: Boolean(p.turnFlags?.destinyDieUsed),
        summonedFromOtusThisTurn: Boolean(p.turnFlags?.summonedFromOtusThisTurn),
      },
    })),
    interruptStack: Array.isArray(raw.interruptStack) ? raw.interruptStack : [],
    pendingTriggers: Array.isArray(raw.pendingTriggers) ? raw.pendingTriggers : [],
    pendingContinuations: Array.isArray(raw.pendingContinuations) ? raw.pendingContinuations : [],
  };
}

export class RoomManager {
  private readonly db: SeasonsDatabase;
  private readonly sessionSecret: string;
  private readonly sessionTtlMs: number;
  private readonly disconnectGraceMs: number;
  private readonly staleRoomMaxIdleMs: number;
  private readonly abandonedGameMaxIdleMs: number;
  private readonly matchRetentionMs: number;
  private readonly maxDbSizeBytes: number;
  private readonly commandRateLimit: { capacity: number; refillPerSec: number };
  private readonly undoCooldownMs: number;

  private readonly roomsById = new Map<string, ActiveRoomRuntime>();
  private readonly roomIdByCode = new Map<string, string>();
  private readonly connectionsById = new Map<string, ClientSessionContext>();
  private readonly activeConnByUserId = new Map<string, ClientSessionContext>();
  private readonly lobbyChat: RoomChatEntry[] = [];

  private clockIntervalHandle: number | undefined;
  private cleanupIntervalHandle: number | undefined;

  constructor(options: RoomManagerOptions) {
    this.db = options.db;
    this.sessionSecret = options.sessionSecret ?? 'seasons-dev-secret-change-in-prod';
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.disconnectGraceMs = options.disconnectGraceMs ?? 90_000;
    this.staleRoomMaxIdleMs = options.staleRoomMaxIdleMs ?? DEFAULT_STALE_ROOM_MAX_IDLE_MS;
    this.abandonedGameMaxIdleMs =
      options.abandonedGameMaxIdleMs ?? DEFAULT_ABANDONED_GAME_MAX_IDLE_MS;
    this.matchRetentionMs = options.matchRetentionMs ?? DEFAULT_MATCH_RETENTION_MS;
    this.maxDbSizeBytes = options.maxDbSizeBytes ?? DEFAULT_MAX_DB_SIZE_BYTES;
    this.commandRateLimit = options.commandRateLimit ?? { capacity: 15, refillPerSec: 10 };
    this.undoCooldownMs = options.undoCooldownMs ?? DEFAULT_UNDO_COOLDOWN_MS;

    this.runStorageMaintenance();
    this.restoreFromDatabase();

    if (!options.disableBackgroundTimers) {
      this.clockIntervalHandle = setInterval(() => {
        this.tickAllClocks(1);
      }, options.clockTickIntervalMs ?? 1000);

      this.cleanupIntervalHandle = setInterval(() => {
        this.cleanupStaleRooms();
      }, options.staleRoomCleanupIntervalMs ?? 5 * 60 * 1000);
    }
  }

  /**
   * 服务端启动/重启时从 SQLite `active_rooms` 恢复所有活跃房间至内存 Map。
   */
  restoreFromDatabase(): number {
    const rows = this.db.loadRecoverableRooms();
    let restored = 0;

    for (const row of rows) {
      try {
        const config = createDefaultGameConfig(JSON.parse(row.config_json) as GameConfig);
        const payload = JSON.parse(row.state_json) as PersistedRoomPayload;

        // 重启后所有真人连接尚未重连，标记为 offline（Bot 保持 online）
        const seats: RoomSeat[] = (payload.seats ?? []).map((s) => ({
          ...s,
          online: s.isBot ? true : false,
          latencyMs: undefined,
        }));
        const spectators: RoomSpectator[] = (payload.spectators ?? []).map((s) => ({
          ...s,
          online: false,
        }));

        const status: RoomStatus =
          row.status === 'IN_GAME' && seats.some((s) => !s.isBot) ? 'PAUSED' : row.status;

        const hostSeat = seats.find((s) => s.playerId === row.host_id) ?? seats[0];
        const roomName =
          payload.roomName?.trim() || `${hostSeat?.nickname ?? '大法师'}的牌桌`;

        const restoredAuthState = normalizeRestoredGameState(payload.authState);

        const room: ActiveRoomRuntime = {
          roomId: row.room_id,
          roomCode: row.room_code,
          roomName,
          hostId: row.host_id,
          status,
          passwordHash: row.password_hash,
          config,
          seats,
          spectators,
          turnClockInitialSec: payload.turnClockInitialSec ?? 600,
          turnClockIncrementSec: payload.turnClockIncrementSec ?? 15,
          playerClocks: payload.playerClocks ?? {},
          stateVersion: row.state_version,
          matchId: payload.matchId ?? null,
          commandSeqNo: payload.commandSeqNo ?? 0,
          authState: restoredAuthState,
          recentChat: payload.recentChat ?? [],
          eventRing: [],
          snapshotEventHistory: [],
          lastUndoCheckpoint: null,
          undoUsedByPlayer: payload.undoUsedByPlayer ?? {},
          undoCooldownUntilByPlayer: {},
          pendingUndoRequest: null,
          lastClientSeqByPlayer: new Map(),
          commandQueue: [],
          drainingQueue: false,
          botRng: { rngState: (restoredAuthState?.rngState ?? 20261210) | 0 || 20261210 },
          updatedAt: row.updated_at,
        };

        this.roomsById.set(room.roomId, room);
        this.roomIdByCode.set(room.roomCode, room.roomId);
        restored += 1;
      } catch (err) {
        console.error(`[RoomManager] Failed to restore room ${row.room_code}:`, err);
      }
    }

    return restored;
  }

  dispose(): void {
    if (this.clockIntervalHandle !== undefined) {
      clearInterval(this.clockIntervalHandle);
      this.clockIntervalHandle = undefined;
    }
    if (this.cleanupIntervalHandle !== undefined) {
      clearInterval(this.cleanupIntervalHandle);
      this.cleanupIntervalHandle = undefined;
    }
  }

  getRoomPublicSnapshotByCode(roomCode: string): RoomPublicSnapshot | null {
    const roomId = this.roomIdByCode.get(roomCode.trim().toUpperCase());
    if (!roomId) return null;
    const room = this.roomsById.get(roomId);
    return room ? this.toPublicSnapshot(room) : null;
  }

  getRoomCount(): number {
    return this.roomsById.size;
  }

  getOnlinePlayerCount(): number {
    let count = 0;
    for (const ctx of this.activeConnByUserId.values()) {
      if (ctx.authenticated && ctx.playerId && ctx.conn.isOpen) {
        count += 1;
      }
    }
    return count;
  }

  getLobbySnapshot(): LobbySnapshotPayload {
    const rooms: LobbyRoomSummary[] = [];
    for (const room of this.roomsById.values()) {
      if (room.status === 'CLOSED') continue;
      const hostSeat = room.seats.find((s) => s.playerId === room.hostId) ?? room.seats[0];
      rooms.push({
        roomId: room.roomId,
        roomCode: room.roomCode,
        roomName: room.roomName,
        hostId: room.hostId,
        hostNickname: hostSeat?.nickname ?? '未知房主',
        status: room.status,
        hasPassword: room.passwordHash !== null,
        config: room.config,
        seats: room.seats.map((s) => this.serializeSeat(s)),
        spectatorCount: room.spectators.filter((sp) => sp.online).length,
        turnClockInitialSec: room.turnClockInitialSec,
        turnClockIncrementSec: room.turnClockIncrementSec,
        updatedAt: room.updatedAt,
      });
    }

    const roomPriority = (r: LobbyRoomSummary): number => {
      if (r.status === 'WAITING' && r.seats.length < r.config.playerCount) return 0;
      if (r.status === 'WAITING') return 1;
      if (r.status === 'IN_GAME' || r.status === 'PAUSED' || r.status === 'STARTING') return 2;
      return 3;
    };

    rooms.sort((a, b) => {
      const diff = roomPriority(a) - roomPriority(b);
      if (diff !== 0) return diff;
      return b.updatedAt - a.updatedAt;
    });

    const players: LobbyPlayerPresence[] = [];
    for (const ctx of this.activeConnByUserId.values()) {
      if (!ctx.authenticated || !ctx.playerId || !ctx.conn.isOpen) continue;
      const room = ctx.roomId ? this.roomsById.get(ctx.roomId) ?? null : null;
      let status: LobbyPlayerStatus = 'IN_LOBBY';
      if (room && room.status !== 'CLOSED') {
        const isSpec = room.spectators.some((s) => s.playerId === ctx.playerId);
        if (isSpec) {
          status = 'SPECTATING';
        } else if (room.status === 'IN_GAME' || room.status === 'PAUSED' || room.status === 'STARTING') {
          status = 'IN_GAME';
        } else {
          status = 'IN_ROOM';
        }
      }
      players.push({
        playerId: ctx.playerId,
        nickname: ctx.nickname,
        status,
        roomCode: room && room.status !== 'CLOSED' ? room.roomCode : null,
        roomName: room && room.status !== 'CLOSED' ? room.roomName : null,
        isAccount: ctx.accountId !== null,
        ...(ctx.latencyMs !== null ? { latencyMs: ctx.latencyMs } : {}),
      });
    }

    const playerOrder: Record<LobbyPlayerStatus, number> = {
      IN_LOBBY: 0,
      IN_ROOM: 1,
      IN_GAME: 2,
      SPECTATING: 3,
    };
    players.sort((a, b) => {
      const diff = playerOrder[a.status] - playerOrder[b.status];
      if (diff !== 0) return diff;
      return a.nickname.localeCompare(b.nickname, 'zh-Hans-CN');
    });

    return {
      rooms,
      players,
      lobbyChat: this.lobbyChat.slice(-MAX_CHAT_HISTORY),
      leaderboard: this.getLeaderboard(20),
      serverTs: Date.now(),
    };
  }

  getLeaderboard(limit = 20): LeaderboardEntry[] {
    const records = this.db.getLeaderboard(limit);
    return records.map((rec, idx) => {
      const active = this.activeConnByUserId.get(rec.playerId);
      return {
        rank: idx + 1,
        ...rec,
        online: Boolean(active && active.authenticated && active.conn.isOpen),
      };
    });
  }

  runStorageMaintenance(nowMs = Date.now()): StorageMaintenanceReport {
    const report = this.db.runStorageMaintenance({
      staleRoomMaxIdleMs: this.staleRoomMaxIdleMs,
      abandonedGameMaxIdleMs: this.abandonedGameMaxIdleMs,
      matchRetentionMs: this.matchRetentionMs,
      maxDbSizeBytes: this.maxDbSizeBytes,
      nowMs,
    });

    const abandonedSet = new Set(report.removedAbandonedRoomIds);
    for (const [roomId, room] of this.roomsById.entries()) {
      const anyOnline = room.seats.some((s) => !s.isBot && s.online);
      if (
        abandonedSet.has(roomId) ||
        (!anyOnline &&
          (room.status === 'WAITING' || room.status === 'CLOSED' || room.status === 'FINISHED') &&
          nowMs - room.updatedAt > this.staleRoomMaxIdleMs)
      ) {
        this.roomsById.delete(roomId);
        this.roomIdByCode.delete(room.roomCode);
      }
    }

    return report;
  }

  cleanupStaleRooms(nowMs = Date.now()): number {
    const report = this.runStorageMaintenance(nowMs);
    return report.removedStaleRooms + report.removedAbandonedRoomIds.length;
  }

  /**
   * 绑定一条新的 WebSocket 连接。
   */
  handleConnection(conn: WsConnection): void {
    const ctx: ClientSessionContext = {
      conn,
      authenticated: false,
      playerId: null,
      nickname: 'Guest',
      accountId: null,
      sessionToken: null,
      roomId: null,
      latencyMs: null,
      lastLatencyBroadcastAt: 0,
      commandLimiter: new TokenBucketRateLimiter(
        this.commandRateLimit.capacity,
        this.commandRateLimit.refillPerSec,
      ),
      chatLimiter: new TokenBucketRateLimiter(3, 1),
    };
    this.connectionsById.set(conn.id, ctx);

    conn.onMessage((text) => {
      try {
        this.handleRawMessage(ctx, text);
      } catch (err) {
        console.error(`[RoomManager] Unhandled error in message handler (${conn.id}):`, err);
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'INTERNAL_ERROR',
            message: '服务端处理消息时出现异常，请重试或重新进入房间',
          },
        });
      }
    });
    conn.onClose(() => {
      try {
        this.handleDisconnect(ctx);
      } catch (err) {
        console.error(`[RoomManager] Unhandled error in disconnect handler (${conn.id}):`, err);
      }
    });
  }

  /**
   * 供定时器和单元测试驱动：推进所有进行中房间的棋钟。
   */
  tickAllClocks(elapsedSec = 1, nowMs = Date.now()): void {
    for (const room of this.roomsById.values()) {
      // 检查掉线保护窗口是否超时（仅做标记与广播，保留座位供重连或托管）
      if (room.status === 'PAUSED') {
        let changed = false;
        for (const seat of room.seats) {
          if (!seat.isBot && !seat.online && seat.reconnectDeadlineTs && nowMs >= seat.reconnectDeadlineTs) {
            seat.reconnectDeadlineTs = undefined;
            changed = true;
          }
        }
        if (changed) {
          this.broadcastRoomUpdated(room);
        }
        continue;
      }

      if (room.status !== 'IN_GAME' || !room.authState) continue;

      // 协商悔棋等待确认期间暂停棋钟，并在超时后自动取消
      if (room.pendingUndoRequest) {
        this.expirePendingUndoIfNeeded(room, nowMs);
        continue;
      }

      // 若悔棋冷却到期，清理记录并同步按钮可用状态
      if (room.config.allowUndo) {
        let cooldownCleared = false;
        for (const [pid, until] of Object.entries(room.undoCooldownUntilByPlayer)) {
          if (nowMs >= until) {
            delete room.undoCooldownUntilByPlayer[pid];
            cooldownCleared = true;
          }
        }
        if (cooldownCleared) {
          this.broadcastUndoStateToAll(room);
        }
      }

      const activeIds = this.getClockActivePlayerIds(room.authState);
      if (activeIds.length === 0) continue;

      for (const pid of activeIds) {
        const seat = room.seats.find((s) => s.playerId === pid);
        if (!seat || seat.isBot) continue;
        const cur = room.playerClocks[pid] ?? room.turnClockInitialSec;
        room.playerClocks[pid] = Math.max(0, cur - elapsedSec);
      }

      this.broadcastToRoom(room, {
        type: 'TIMER_TICK',
        payload: {
          playerClocks: { ...room.playerClocks },
          activePlayerId: activeIds[0] ?? null,
          activePlayerIds: activeIds,
        },
      });
    }
  }

  /**
   * 根据规则判定当前应扣减棋钟的玩家 ID 列表：
   * - 中断栈非空：暂停当前回合玩家，转扣栈顶 targetPlayerId；
   * - 序章同步阶段：扣除尚未锁定/分堆的玩家；
   * - 常规阶段：扣除当前 activePlayer。
   */
  getClockActivePlayerIds(state: GameState): string[] {
    if (state.phase === 'GAME_OVER') return [];

    if (state.interruptStack.length > 0) {
      return [state.interruptStack[state.interruptStack.length - 1]!.targetPlayerId];
    }

    if (state.phase === 'PRELUDE_DRAFT' && state.prelude) {
      if (state.prelude.mode === 'EK_01_SELECT_9_OF_18' && state.prelude.pendingMultiSelectPicks) {
        return state.players
          .filter((p) => state.prelude!.pendingMultiSelectPicks![p.id] === null)
          .map((p) => p.id);
      }
      return state.players
        .filter((p) => state.prelude!.pendingDraftPicks[p.id] === null)
        .map((p) => p.id);
    }

    if (state.phase === 'PRELUDE_SPLIT' && state.prelude) {
      return state.players
        .filter((p) => !state.prelude!.splitSubmitted[p.id])
        .map((p) => p.id);
    }

    if (state.phase === 'PRELUDE_TOKEN_PICK' && state.prelude) {
      return state.players
        .filter((p) => !state.prelude!.pendingTokenPicks?.[p.id])
        .map((p) => p.id);
    }

    const active = state.players[state.activePlayerIndex];
    return active ? [active.id] : [];
  }

  private handleRawMessage(ctx: ClientSessionContext, rawText: string): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'INVALID_JSON', message: 'Message must be valid JSON' },
      });
      return;
    }

    const parsed = ClientMessageSchema.safeParse(parsedJson);
    if (!parsed.success) {
      this.send(ctx, {
        type: 'ERROR',
        payload: {
          errorCode: 'INVALID_MESSAGE',
          message: parsed.error.issues[0]?.message ?? 'Invalid client message schema',
        },
      });
      return;
    }

    const msg = parsed.data;

    // 1. PING 不受认证与频控限制
    if (msg.type === 'PING') {
      this.send(ctx, {
        type: 'PONG',
        payload: { ts: msg.payload.ts, serverTs: Date.now() },
      });
      if (msg.payload.rttMs !== undefined && ctx.authenticated && ctx.playerId) {
        this.handleLatencyReport(ctx, msg.payload.rttMs);
      }
      return;
    }

    // 2. AUTH_HELLO 处理会话鉴权与重连绑定
    if (msg.type === 'AUTH_HELLO') {
      this.handleAuthHello(ctx, msg.payload);
      return;
    }

    // 3. 其余所有消息必须已完成 AUTH_HELLO
    if (!ctx.authenticated || !ctx.playerId) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'UNAUTHENTICATED', message: 'Must send AUTH_HELLO first' },
      });
      return;
    }

    // 4. 单连接频控限流
    if (msg.type === 'CHAT_SEND') {
      if (!ctx.chatLimiter.consume(1)) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'RATE_LIMITED', message: 'Chat rate limit exceeded (1 msg/sec)' },
        });
        return;
      }
      this.handleChatSend(ctx, msg.payload.text);
      return;
    }

    if (msg.type === 'LOBBY_CHAT_SEND') {
      if (!ctx.chatLimiter.consume(1)) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'RATE_LIMITED', message: 'Chat rate limit exceeded (1 msg/sec)' },
        });
        return;
      }
      this.handleLobbyChatSend(ctx, msg.payload.text);
      return;
    }

    if (!ctx.commandLimiter.consume(1)) {
      if (msg.type === 'GAME_COMMAND') {
        this.send(ctx, {
          type: 'COMMAND_ACK',
          payload: {
            clientSeq: msg.payload.clientSeq,
            ok: false,
            errorCode: 'RATE_LIMITED',
            message: 'Command rate limit exceeded (10 cmds/sec)',
          },
        });
      } else {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'RATE_LIMITED', message: 'Rate limit exceeded' },
        });
      }
      return;
    }

    switch (msg.type) {
      case 'AUTH_UPDATE_NICKNAME':
        this.handleUpdateNickname(ctx, msg.payload.nickname);
        break;
      case 'LOBBY_LIST_REQUEST':
        this.handleLobbyListRequest(ctx);
        break;
      case 'ROOM_CREATE':
        this.handleRoomCreate(ctx, msg.payload);
        break;
      case 'ROOM_JOIN':
        this.handleRoomJoin(ctx, msg.payload);
        break;
      case 'ROOM_LEAVE':
        this.handleRoomLeave(ctx, msg.payload);
        break;
      case 'ROOM_UPDATE_CONFIG':
        this.handleRoomUpdateConfig(ctx, msg.payload.config);
        break;
      case 'ROOM_KICK':
        this.handleRoomKick(ctx, msg.payload.targetPlayerId);
        break;
      case 'ROOM_ADD_BOT':
        this.handleRoomAddBot(ctx, msg.payload.nickname);
        break;
      case 'ROOM_REMOVE_BOT':
        this.handleRoomRemoveBot(ctx, msg.payload.botPlayerId);
        break;
      case 'ROOM_READY':
        this.handleRoomReady(ctx, msg.payload.ready);
        break;
      case 'ROOM_START_GAME':
        this.handleRoomStartGame(ctx);
        break;
      case 'ROOM_REMATCH':
        this.handleRoomRematch(ctx);
        break;
      case 'GAME_COMMAND':
        this.handleGameCommand(ctx, msg.payload);
        break;
      case 'GAME_UNDO_REQUEST':
        this.handleUndoRequest(ctx, msg.payload.targetVersion);
        break;
      case 'GAME_UNDO_RESPOND':
        this.handleUndoRespond(ctx, msg.payload);
        break;
      case 'SYNC_REQUEST':
        this.handleSyncRequest(ctx, msg.payload.lastKnownVersion);
        break;
    }
  }

  private findActiveRoomForUser(
    userId: string,
    preferredRoomId?: string | null,
  ): ActiveRoomRuntime | null {
    if (preferredRoomId) {
      const preferred = this.roomsById.get(preferredRoomId);
      if (
        preferred &&
        preferred.status !== 'CLOSED' &&
        (preferred.seats.some((s) => s.playerId === userId) ||
          preferred.spectators.some((s) => s.playerId === userId))
      ) {
        return preferred;
      }
    }

    let bestSeated: ActiveRoomRuntime | null = null;
    let bestSeatedPriority = -1;
    let bestSpectating: ActiveRoomRuntime | null = null;

    for (const room of this.roomsById.values()) {
      if (room.status === 'CLOSED') continue;
      if (room.seats.some((s) => s.playerId === userId)) {
        const priority =
          room.status === 'IN_GAME' || room.status === 'PAUSED' || room.status === 'STARTING'
            ? 2
            : room.status === 'WAITING'
              ? 1
              : 0;
        if (
          priority > bestSeatedPriority ||
          (priority === bestSeatedPriority && (!bestSeated || room.updatedAt > bestSeated.updatedAt))
        ) {
          bestSeated = room;
          bestSeatedPriority = priority;
        }
      } else if (room.spectators.some((s) => s.playerId === userId)) {
        if (!bestSpectating || room.updatedAt > bestSpectating.updatedAt) {
          bestSpectating = room;
        }
      }
    }

    return bestSeated ?? bestSpectating;
  }

  private detachConnectionIdentity(ctx: ClientSessionContext): void {
    if (!ctx.playerId) return;
    const oldPlayerId = ctx.playerId;
    const current = this.activeConnByUserId.get(oldPlayerId);
    if (current === ctx) {
      this.activeConnByUserId.delete(oldPlayerId);
    }

    if (ctx.roomId) {
      const oldRoom = this.roomsById.get(ctx.roomId);
      ctx.roomId = null;
      if (oldRoom) {
        const seat = oldRoom.seats.find((s) => s.playerId === oldPlayerId);
        if (seat) {
          seat.online = false;
          seat.latencyMs = undefined;
          if (oldRoom.status === 'IN_GAME' || oldRoom.status === 'PAUSED') {
            const deadline = Date.now() + this.disconnectGraceMs;
            seat.reconnectDeadlineTs = deadline;
            oldRoom.status = 'PAUSED';
            this.cancelPendingUndoOrSync(oldRoom, '有玩家暂时离开，悔棋请求已自动取消');
            this.persistRoom(oldRoom);
            this.broadcastToRoom(oldRoom, {
              type: 'PLAYER_PRESENCE',
              payload: {
                playerId: oldPlayerId,
                online: false,
                reconnectDeadlineTs: deadline,
              },
            });
          } else {
            this.persistRoom(oldRoom);
            this.broadcastToRoom(oldRoom, {
              type: 'PLAYER_PRESENCE',
              payload: { playerId: oldPlayerId, online: false },
            });
          }
          this.broadcastRoomUpdated(oldRoom);
        } else {
          const spec = oldRoom.spectators.find((s) => s.playerId === oldPlayerId);
          if (spec) {
            spec.online = false;
            this.broadcastRoomUpdated(oldRoom);
          }
        }
      }
    }
  }

  private handleAuthHello(
    ctx: ClientSessionContext,
    payload: Extract<ClientMessage, { type: 'AUTH_HELLO' }>['payload'],
  ): void {
    const explicitAuthMode = payload.authMode;
    const authMode = explicitAuthMode ?? 'guest';
    let playerId: string | null = null;
    let sessionToken: string | null = null;
    let preferredRoomId: string | null = null;
    let accountId: string | null = null;
    let resolvedNickname = payload.nickname?.trim() || '旅行法师';
    let sameSessionReconnect = false;

    // 校验携带的 sessionToken：
    // - 游客 Token（guest: true）纯无状态 HMAC 验签 + 有效期检查，零数据库读写；
    // - 轻账号 Token 走 HMAC 验签 + sessions 表校验。
    let verifiedAccountTokenUserId: string | null = null;
    let verifiedAccountTokenRoomId: string | null = null;
    let verifiedStatelessGuestId: string | null = null;
    if (payload.sessionToken) {
      const verified = verifySessionToken(payload.sessionToken, this.sessionSecret);
      if (verified) {
        if (verified.guest === true) {
          if (Date.now() - verified.issuedAt < this.sessionTtlMs) {
            verifiedStatelessGuestId = verified.userId;
          }
        } else {
          const storedSession = this.db.getSession(payload.sessionToken);
          if (
            storedSession &&
            storedSession.expires_at > Date.now() &&
            storedSession.user_id === verified.userId
          ) {
            verifiedAccountTokenUserId = verified.userId;
            verifiedAccountTokenRoomId = storedSession.active_room_id;
          }
        }
      }
    }

    if (authMode === 'register') {
      if (!isValidLightAccountEmail(payload.accountId)) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'INVALID_ACCOUNT_ID',
            message: '轻账号须为有效的邮箱格式（例如 name@example.com）',
          },
        });
        return;
      }
      const cleanAccountId = payload.accountId.trim();
      const existing = this.db.getUserByAccountId(cleanAccountId);
      if (existing) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'ACCOUNT_ALREADY_EXISTS',
            message: `邮箱「${cleanAccountId}」已被注册，请直接登录或更换其他邮箱`,
          },
        });
        return;
      }

      resolvedNickname =
        payload.nickname?.trim() ||
        (ctx.authenticated ? ctx.nickname : '') ||
        deriveDefaultNicknameFromEmail(cleanAccountId);

      // 若当前作为游客正在房间/牌局内，原位保留 playerId 并首次落库为轻账号，避免丢失当前座位；
      // 否则分配标准 usr_xxx 轻账号 ID（不污染原无状态游客身份）
      if (ctx.authenticated && ctx.playerId && ctx.accountId === null && ctx.roomId) {
        playerId = ctx.playerId;
        preferredRoomId = ctx.roomId;
      } else {
        if (ctx.authenticated && ctx.playerId) {
          this.detachConnectionIdentity(ctx);
        }
        playerId = `usr_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
      }
      sessionToken = signSessionToken(playerId, this.sessionSecret, { isGuest: false });
      accountId = cleanAccountId;
      this.db.upsertUser({
        id: playerId,
        username: resolvedNickname,
        accountId: cleanAccountId,
      });
    } else if (authMode === 'login') {
      if (!isValidLightAccountEmail(payload.accountId)) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'INVALID_ACCOUNT_ID',
            message: '请输入有效的邮箱格式轻账号（例如 name@example.com）',
          },
        });
        return;
      }
      const cleanAccountId = payload.accountId.trim();
      const targetUser = this.db.getUserByAccountId(cleanAccountId);
      if (!targetUser) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'ACCOUNT_NOT_FOUND',
            message: `未找到邮箱轻账号「${cleanAccountId}」，请检查拼写或先注册`,
          },
        });
        return;
      }

      sameSessionReconnect = Boolean(
        payload.sessionToken &&
          verifiedAccountTokenUserId &&
          verifiedAccountTokenUserId === targetUser.id,
      );

      // 小保护：若该轻账号当前已在其他窗口/设备在线且非同一 session 自动重连，需二次确认接管
      const prevOnline = this.activeConnByUserId.get(targetUser.id);
      if (
        prevOnline &&
        prevOnline !== ctx &&
        prevOnline.conn.isOpen &&
        !sameSessionReconnect &&
        !payload.forceTakeover
      ) {
        const prevRoom = this.findActiveRoomForUser(targetUser.id, prevOnline.roomId);
        const inGame = Boolean(
          prevRoom &&
            (prevRoom.status === 'IN_GAME' ||
              prevRoom.status === 'PAUSED' ||
              prevRoom.status === 'STARTING'),
        );
        this.send(ctx, {
          type: 'AUTH_TAKEOVER_REQUIRED',
          payload: {
            accountId: targetUser.account_id ?? cleanAccountId,
            nickname: targetUser.username,
            inRoom: Boolean(prevRoom),
            inGame,
            roomCode: prevRoom?.roomCode ?? null,
            message: inGame
              ? `轻账号「${targetUser.account_id ?? cleanAccountId}」(${targetUser.username}) 当前正在对局中（房号 #${prevRoom!.roomCode}）。确认接管将断开原设备并直接回到该对局。`
              : prevRoom
                ? `轻账号「${targetUser.account_id ?? cleanAccountId}」(${targetUser.username}) 当前已在房间 #${prevRoom.roomCode} 中在线。确认接管将断开原设备连接。`
                : `轻账号「${targetUser.account_id ?? cleanAccountId}」(${targetUser.username}) 当前已在其他设备/窗口在线。确认接管将断开原设备连接。`,
          },
        });
        return;
      }

      if (ctx.authenticated && ctx.playerId && ctx.playerId !== targetUser.id) {
        this.detachConnectionIdentity(ctx);
      }

      playerId = targetUser.id;
      accountId = targetUser.account_id;
      resolvedNickname =
        targetUser.username ||
        payload.nickname?.trim() ||
        deriveDefaultNicknameFromEmail(cleanAccountId);
      sessionToken =
        sameSessionReconnect && payload.sessionToken
          ? payload.sessionToken
          : signSessionToken(playerId, this.sessionSecret, { isGuest: false });
      preferredRoomId = sameSessionReconnect ? verifiedAccountTokenRoomId : null;
    } else {
      // 游客模式（纯无状态 HMAC 鉴权，零 SQLite 写入；同时兼容未指定 authMode 时的轻账号 Token 自动重连）
      if (verifiedStatelessGuestId && payload.sessionToken) {
        const upgradedAccount = this.db.getUser(verifiedStatelessGuestId);
        if (upgradedAccount && upgradedAccount.account_id !== null) {
          // 该 ID 已在房间内原位升级为轻账号：仅在隐式重连时续连轻账号，显式切回游客则发放新游客 ID
          if (explicitAuthMode !== 'guest') {
            if (ctx.authenticated && ctx.playerId && ctx.playerId !== upgradedAccount.id) {
              this.detachConnectionIdentity(ctx);
            }
            playerId = upgradedAccount.id;
            accountId = upgradedAccount.account_id;
            resolvedNickname = upgradedAccount.username || payload.nickname?.trim() || '旅行法师';
            sessionToken = signSessionToken(playerId, this.sessionSecret, { isGuest: false });
            sameSessionReconnect = true;
          }
        } else {
          if (ctx.authenticated && ctx.playerId && ctx.playerId !== verifiedStatelessGuestId) {
            this.detachConnectionIdentity(ctx);
          }
          playerId = verifiedStatelessGuestId;
          accountId = null;
          // 滑动续期无状态游客 Token（零数据库写入）
          sessionToken = signSessionToken(playerId, this.sessionSecret, { isGuest: true });
          resolvedNickname = payload.nickname?.trim() || '旅行法师';
          sameSessionReconnect = true;
        }
      } else if (verifiedAccountTokenUserId && payload.sessionToken) {
        const storedUser = this.db.getUser(verifiedAccountTokenUserId);
        if (storedUser) {
          if (storedUser.account_id !== null && explicitAuthMode !== 'guest') {
            if (ctx.authenticated && ctx.playerId && ctx.playerId !== storedUser.id) {
              this.detachConnectionIdentity(ctx);
            }
            playerId = storedUser.id;
            sessionToken = payload.sessionToken;
            preferredRoomId = verifiedAccountTokenRoomId;
            accountId = storedUser.account_id;
            resolvedNickname = storedUser.username || payload.nickname?.trim() || '旅行法师';
            sameSessionReconnect = true;
          } else if (storedUser.account_id === null) {
            // 兼容老版本曾落库的游客 Token，平滑切换为无状态游客 Token
            if (ctx.authenticated && ctx.playerId && ctx.playerId !== storedUser.id) {
              this.detachConnectionIdentity(ctx);
            }
            playerId = storedUser.id;
            accountId = null;
            preferredRoomId = verifiedAccountTokenRoomId;
            sessionToken = signSessionToken(playerId, this.sessionSecret, { isGuest: true });
            resolvedNickname = payload.nickname?.trim() || storedUser.username || '旅行法师';
            sameSessionReconnect = true;
          }
        }
      }

      if (!playerId || !sessionToken) {
        if (ctx.authenticated && ctx.playerId) {
          this.detachConnectionIdentity(ctx);
        }
        playerId = `gst_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
        sessionToken = signSessionToken(playerId, this.sessionSecret, { isGuest: true });
        accountId = null;
        resolvedNickname = payload.nickname?.trim() || '旅行法师';
      }
    }

    // 仅注册轻账号持久化至 users 表；游客零写入 users/sessions 表，防止游客刷爆数据库
    const isRegisteredAccount = accountId !== null;
    if (isRegisteredAccount) {
      this.db.upsertUser({
        id: playerId,
        username: resolvedNickname,
        accountId,
      });
    }

    // 若同 userId 已有旧连接，礼貌通知并替换为新连接
    const prev = this.activeConnByUserId.get(playerId);
    const prevRoomId = prev && prev !== ctx ? prev.roomId : null;
    if (prev && prev !== ctx) {
      this.send(prev, {
        type: 'ERROR',
        payload: {
          errorCode: 'SESSION_REPLACED',
          message: '该账号已在其他设备或窗口登录，当前连接已下线',
        },
      });
      prev.authenticated = false;
      prev.roomId = null;
      prev.conn.close(4000, 'Replaced by newer session connection');
    }

    ctx.authenticated = true;
    ctx.playerId = playerId;
    ctx.nickname = resolvedNickname;
    ctx.accountId = accountId;
    ctx.sessionToken = sessionToken;
    ctx.roomId = null;
    this.activeConnByUserId.set(playerId, ctx);

    // 按 userId 反查活跃房间（默认支持无感自动重连；当客户端显式传 autoRejoin: false 时仅下发 recoverableRoom 供弹窗确认，绝不强制拉回）
    const shouldAutoRejoin = payload.autoRejoin !== false;
    let activeRoomCode: string | undefined;
    let recoverableRoom: RecoverableRoomSummary | undefined;
    let autoRejoined = false;
    let resumedFromPause = false;
    let sessionActiveRoomId: string | null = null;
    const recoveredRoom = this.findActiveRoomForUser(playerId, preferredRoomId);

    // 若顶号后新连接选择暂不自动回到原对局房间，需将原房该席位标为离线并暂停对局/取消待确认悔棋
    if (prevRoomId && (!shouldAutoRejoin || recoveredRoom?.roomId !== prevRoomId)) {
      const prevRoom = this.roomsById.get(prevRoomId);
      if (prevRoom) {
        const prevSeat = prevRoom.seats.find((s) => s.playerId === playerId);
        if (prevSeat) {
          prevSeat.online = false;
          prevSeat.latencyMs = undefined;
          if (prevRoom.status === 'IN_GAME' || prevRoom.status === 'PAUSED') {
            const deadline = Date.now() + this.disconnectGraceMs;
            prevSeat.reconnectDeadlineTs = deadline;
            prevRoom.status = 'PAUSED';
            this.cancelPendingUndoOrSync(prevRoom, '有玩家切换会话暂离，悔棋请求已自动取消');
            this.persistRoom(prevRoom);
            this.broadcastToRoom(prevRoom, {
              type: 'PLAYER_PRESENCE',
              payload: {
                playerId,
                online: false,
                reconnectDeadlineTs: deadline,
              },
            });
          } else {
            this.persistRoom(prevRoom);
            this.broadcastToRoom(prevRoom, {
              type: 'PLAYER_PRESENCE',
              payload: { playerId, online: false },
            });
          }
          this.broadcastRoomUpdated(prevRoom);
        } else {
          const prevSpec = prevRoom.spectators.find((s) => s.playerId === playerId);
          if (prevSpec) {
            prevSpec.online = false;
            this.broadcastRoomUpdated(prevRoom);
          }
        }
      }
    }

    if (recoveredRoom) {
      const seat = recoveredRoom.seats.find((s) => s.playerId === playerId);
      const spec = recoveredRoom.spectators.find((s) => s.playerId === playerId);
      if (seat || spec) {
        activeRoomCode = recoveredRoom.roomCode;
        sessionActiveRoomId = recoveredRoom.roomId;
        recoverableRoom = {
          roomId: recoveredRoom.roomId,
          roomCode: recoveredRoom.roomCode,
          roomName: recoveredRoom.roomName,
          status: recoveredRoom.status,
          role: seat ? 'PLAYER' : 'SPECTATOR',
          hasPassword: Boolean(recoveredRoom.passwordHash),
          playerCount: recoveredRoom.config.playerCount,
          seatedCount: recoveredRoom.seats.length,
          otherHumanCount: recoveredRoom.seats.filter((s) => !s.isBot && s.playerId !== playerId)
            .length,
        };
        if (shouldAutoRejoin) {
          ctx.roomId = recoveredRoom.roomId;
          autoRejoined = true;
          if (seat) {
            seat.online = true;
            seat.nickname = resolvedNickname;
            seat.reconnectDeadlineTs = undefined;
            if (recoveredRoom.status === 'PAUSED' && this.areAllHumanSeatsOnline(recoveredRoom)) {
              recoveredRoom.status = 'IN_GAME';
              resumedFromPause = true;
            }
          }
          if (spec) {
            spec.online = true;
            spec.nickname = resolvedNickname;
          }
          this.persistRoom(recoveredRoom);
        }
      }
    }

    if (isRegisteredAccount) {
      this.db.replaceUserSession({
        token: sessionToken,
        user_id: playerId,
        active_room_id: sessionActiveRoomId,
        expires_at: Date.now() + this.sessionTtlMs,
      });
    }

    this.send(ctx, {
      type: 'AUTH_WELCOME',
      payload: {
        playerId,
        nickname: resolvedNickname,
        sessionToken,
        authMode: isRegisteredAccount ? 'account' : 'guest',
        accountId,
        ...(activeRoomCode ? { activeRoomCode } : {}),
        ...(recoverableRoom ? { recoverableRoom, autoRejoined } : {}),
      },
    });

    // 自动重连进房后立即广播在线状态并下发最新脱敏快照
    if (ctx.roomId) {
      const room = this.roomsById.get(ctx.roomId);
      if (room) {
        this.broadcastToRoom(room, {
          type: 'PLAYER_PRESENCE',
          payload: { playerId, online: true },
        });
        this.broadcastRoomUpdated(room);
        if (room.authState) {
          this.sendSnapshotToClient(room, ctx);
          if (resumedFromPause && room.config.allowUndo) {
            this.broadcastUndoStateToAll(room);
          }
        }
      }
    }

    this.broadcastLobbySnapshot();
  }

  private handleUpdateNickname(ctx: ClientSessionContext, nickname: string): void {
    const clean = nickname.trim().slice(0, 24);
    if (!clean || !ctx.playerId || !ctx.sessionToken) return;
    ctx.nickname = clean;
    if (ctx.accountId !== null) {
      this.db.upsertUser({ id: ctx.playerId, username: clean });
    }

    if (ctx.roomId) {
      const room = this.roomsById.get(ctx.roomId);
      if (room && (room.status === 'WAITING' || room.status === 'FINISHED')) {
        let changed = false;
        const seat = room.seats.find((s) => s.playerId === ctx.playerId);
        if (seat) {
          seat.nickname = clean;
          changed = true;
        }
        const spec = room.spectators.find((s) => s.playerId === ctx.playerId);
        if (spec) {
          spec.nickname = clean;
          changed = true;
        }
        if (changed) {
          this.persistRoom(room);
          this.broadcastRoomUpdated(room);
        }
      }
    }

    this.send(ctx, {
      type: 'AUTH_WELCOME',
      payload: {
        playerId: ctx.playerId,
        nickname: clean,
        sessionToken: ctx.sessionToken,
        authMode: ctx.accountId ? 'account' : 'guest',
        accountId: ctx.accountId,
      },
    });
    this.broadcastLobbySnapshot();
  }

  private handleLobbyListRequest(ctx: ClientSessionContext): void {
    this.send(ctx, {
      type: 'LOBBY_SNAPSHOT',
      payload: this.getLobbySnapshot(),
    });
  }

  private handleLobbyChatSend(ctx: ClientSessionContext, text: string): void {
    const entry: RoomChatEntry = {
      id: `lchat_${randomBytes(4).toString('hex')}`,
      senderId: ctx.playerId!,
      senderName: ctx.nickname,
      text,
      ts: Date.now(),
    };
    this.lobbyChat.push(entry);
    if (this.lobbyChat.length > MAX_CHAT_HISTORY) {
      this.lobbyChat.shift();
    }
    this.broadcastToLobbySubscribers({
      type: 'LOBBY_CHAT_MESSAGE',
      payload: entry,
    });
  }

  private handleDisconnect(ctx: ClientSessionContext): void {
    this.connectionsById.delete(ctx.conn.id);
    if (!ctx.playerId) return;

    const current = this.activeConnByUserId.get(ctx.playerId);
    if (current === ctx) {
      this.activeConnByUserId.delete(ctx.playerId);
    }

    if (!ctx.roomId) {
      this.broadcastLobbySnapshot();
      return;
    }
    const room = this.roomsById.get(ctx.roomId);
    if (!room) {
      this.broadcastLobbySnapshot();
      return;
    }

    const seat = room.seats.find((s) => s.playerId === ctx.playerId);
    if (seat) {
      seat.online = false;
      seat.latencyMs = undefined;
      if (room.status === 'IN_GAME' || room.status === 'PAUSED') {
        const deadline = Date.now() + this.disconnectGraceMs;
        seat.reconnectDeadlineTs = deadline;
        room.status = 'PAUSED';
        this.cancelPendingUndoOrSync(room, '有玩家暂时掉线，悔棋请求已自动取消');
        this.persistRoom(room);
        this.broadcastToRoom(room, {
          type: 'PLAYER_PRESENCE',
          payload: {
            playerId: ctx.playerId,
            online: false,
            reconnectDeadlineTs: deadline,
          },
        });
        this.broadcastRoomUpdated(room);
      } else {
        this.persistRoom(room);
        this.broadcastToRoom(room, {
          type: 'PLAYER_PRESENCE',
          payload: { playerId: ctx.playerId, online: false },
        });
        this.broadcastRoomUpdated(room);
      }
      this.broadcastLobbySnapshot();
      return;
    }

    const spec = room.spectators.find((s) => s.playerId === ctx.playerId);
    if (spec) {
      spec.online = false;
      this.broadcastRoomUpdated(room);
    }
    this.broadcastLobbySnapshot();
  }

  private handleRoomCreate(
    ctx: ClientSessionContext,
    payload: Extract<ClientMessage, { type: 'ROOM_CREATE' }>['payload'],
  ): void {
    if (ctx.roomId) {
      this.detachPlayerFromCurrentRoom(ctx);
    }

    const roomId = `rm_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const roomCode = this.generateUniqueRoomCode();
    const config = createDefaultGameConfig(payload.config);
    const turnClockInitialSec = payload.turnClockInitialSec ?? 600;
    const turnClockIncrementSec = payload.turnClockIncrementSec ?? 15;

    const hostSeat: RoomSeat = {
      seatIndex: 0,
      playerId: ctx.playerId!,
      nickname: ctx.nickname,
      ready: true,
      online: true,
      isHost: true,
      isBot: false,
    };

    const room: ActiveRoomRuntime = {
      roomId,
      roomCode,
      roomName: payload.roomName?.trim() || `${ctx.nickname}的牌桌`,
      hostId: ctx.playerId!,
      status: 'WAITING',
      passwordHash: payload.password ? hashRoomPassword(payload.password) : null,
      config,
      seats: [hostSeat],
      spectators: [],
      turnClockInitialSec,
      turnClockIncrementSec,
      playerClocks: { [ctx.playerId!]: turnClockInitialSec },
      stateVersion: 0,
      matchId: null,
      commandSeqNo: 0,
      authState: null,
      recentChat: [],
      eventRing: [],
      snapshotEventHistory: [],
      lastUndoCheckpoint: null,
      undoUsedByPlayer: {},
      undoCooldownUntilByPlayer: {},
      pendingUndoRequest: null,
      lastClientSeqByPlayer: new Map(),
      commandQueue: [],
      drainingQueue: false,
      botRng: { rngState: (Date.now() & 0x7fffffff) || 20261210 },
      updatedAt: Date.now(),
    };

    this.roomsById.set(roomId, room);
    this.roomIdByCode.set(roomCode, roomId);
    ctx.roomId = roomId;
    if (ctx.accountId !== null) {
      this.db.updateSessionActiveRoom(ctx.playerId!, roomId);
    }
    this.persistRoom(room);

    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleRoomJoin(
    ctx: ClientSessionContext,
    payload: Extract<ClientMessage, { type: 'ROOM_JOIN' }>['payload'],
  ): void {
    const code = payload.roomCode.trim().toUpperCase();
    const roomId = this.roomIdByCode.get(code);
    if (!roomId) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'ROOM_NOT_FOUND', message: `Room ${code} does not exist` },
      });
      return;
    }

    const room = this.roomsById.get(roomId);
    if (!room || room.status === 'CLOSED') {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'ROOM_NOT_FOUND', message: `Room ${code} is closed` },
      });
      return;
    }

    const playerId = ctx.playerId!;
    const existingSeat = room.seats.find((s) => s.playerId === playerId);
    const existingSpec = room.spectators.find((s) => s.playerId === playerId);

    // 新加入者需要校验密码；原成员重连豁免
    if (!existingSeat && !existingSpec && room.passwordHash) {
      if (!payload.password || !verifyRoomPassword(payload.password, room.passwordHash)) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'INVALID_PASSWORD', message: 'Incorrect room password' },
        });
        return;
      }
    }

    if (ctx.roomId && ctx.roomId !== room.roomId) {
      this.detachPlayerFromCurrentRoom(ctx);
    }

    let resumedFromPause = false;
    if (existingSeat) {
      existingSeat.online = true;
      existingSeat.nickname = ctx.nickname;
      existingSeat.reconnectDeadlineTs = undefined;
      if (room.status === 'PAUSED' && this.areAllHumanSeatsOnline(room)) {
        room.status = 'IN_GAME';
        resumedFromPause = true;
      }
    } else if (existingSpec) {
      existingSpec.online = true;
      existingSpec.nickname = ctx.nickname;
    } else if (payload.asSpectator || room.status !== 'WAITING') {
      room.spectators.push({
        playerId,
        nickname: ctx.nickname,
        online: true,
      });
    } else {
      if (room.seats.length >= room.config.playerCount) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'ROOM_FULL', message: 'Room is already full' },
        });
        return;
      }
      room.seats.push({
        seatIndex: room.seats.length,
        playerId,
        nickname: ctx.nickname,
        ready: false,
        online: true,
        isHost: false,
        isBot: false,
      });
      room.playerClocks[playerId] = room.turnClockInitialSec;
    }

    ctx.roomId = room.roomId;
    if (ctx.accountId !== null) {
      this.db.updateSessionActiveRoom(playerId, room.roomId);
    }
    this.persistRoom(room);

    this.broadcastToRoom(room, {
      type: 'PLAYER_PRESENCE',
      payload: { playerId, online: true },
    });
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();

    if (room.authState) {
      this.sendSnapshotToClient(room, ctx);
      if (resumedFromPause && room.config.allowUndo) {
        this.broadcastUndoStateToAll(room);
      }
    }
  }

  private handleRoomLeave(
    ctx: ClientSessionContext,
    payload?: Extract<ClientMessage, { type: 'ROOM_LEAVE' }>['payload'],
  ): void {
    const abandon = Boolean(payload?.abandon);
    if (ctx.roomId) {
      this.detachPlayerFromRoom(ctx, ctx.roomId, abandon);
      return;
    }
    if (payload?.roomCode && ctx.playerId) {
      const targetId = this.roomIdByCode.get(payload.roomCode.trim().toUpperCase());
      if (targetId) {
        this.detachPlayerFromRoom(ctx, targetId, abandon);
      } else if (ctx.accountId !== null) {
        this.db.updateSessionActiveRoom(ctx.playerId, null);
      }
    }
  }

  private detachPlayerFromCurrentRoom(ctx: ClientSessionContext): void {
    if (!ctx.roomId) return;
    this.detachPlayerFromRoom(ctx, ctx.roomId, false);
  }

  private detachPlayerFromRoom(
    ctx: ClientSessionContext,
    roomId: string,
    abandonSoloGame: boolean,
  ): void {
    if (!ctx.playerId) return;
    const room = this.roomsById.get(roomId);
    const playerId = ctx.playerId;
    if (ctx.roomId === roomId) {
      ctx.roomId = null;
    }

    if (!room) {
      if (ctx.accountId !== null) {
        this.db.updateSessionActiveRoom(playerId, null);
      }
      return;
    }

    // 观战者随时可直接离开
    const specIdx = room.spectators.findIndex((s) => s.playerId === playerId);
    if (specIdx !== -1) {
      if (ctx.accountId !== null) {
        this.db.updateSessionActiveRoom(playerId, null);
      }
      room.spectators.splice(specIdx, 1);
      this.persistRoom(room);
      this.broadcastRoomUpdated(room);
      this.broadcastLobbySnapshot();
      return;
    }

    // 对局进行中/暂停：
    // - 若玩家在重连确认弹窗明确放弃且桌内无其他真人（纯人机桌），直接关闭房间彻底释放；
    // - 否则视作掉线保护，保留座位供随时返回；若明确点击「不再提示」则清理 session 的 active_room_id。
    if (room.status === 'IN_GAME' || room.status === 'PAUSED') {
      const seat = room.seats.find((s) => s.playerId === playerId);
      const hasOtherHuman = room.seats.some((s) => !s.isBot && s.playerId !== playerId);
      if (seat && abandonSoloGame && !hasOtherHuman) {
        if (ctx.accountId !== null) {
          this.db.updateSessionActiveRoom(playerId, null);
        }
        room.status = 'CLOSED';
        this.roomsById.delete(room.roomId);
        this.roomIdByCode.delete(room.roomCode);
        this.db.deleteActiveRoom(room.roomId);
        this.broadcastLobbySnapshot();
        return;
      }
      if (seat) {
        seat.online = false;
        seat.reconnectDeadlineTs = Date.now() + this.disconnectGraceMs;
        room.status = 'PAUSED';
        this.cancelPendingUndoOrSync(room, '有玩家暂时离开，悔棋请求已自动取消');
        this.persistRoom(room);
        this.broadcastToRoom(room, {
          type: 'PLAYER_PRESENCE',
          payload: {
            playerId,
            online: false,
            reconnectDeadlineTs: seat.reconnectDeadlineTs,
          },
        });
        this.broadcastRoomUpdated(room);
      }
      if (abandonSoloGame && ctx.accountId !== null) {
        this.db.updateSessionActiveRoom(playerId, null);
      }
      this.broadcastLobbySnapshot();
      return;
    }

    if (ctx.accountId !== null) {
      this.db.updateSessionActiveRoom(playerId, null);
    }

    // WAITING / FINISHED 阶段移除座位；若无真人则关闭房间
    room.seats = room.seats
      .filter((s) => s.playerId !== playerId)
      .map((s, idx) => ({ ...s, seatIndex: idx }));

    const nextHuman = room.seats.find((s) => !s.isBot);
    if (!nextHuman) {
      room.status = 'CLOSED';
      this.roomsById.delete(room.roomId);
      this.roomIdByCode.delete(room.roomCode);
      this.db.deleteActiveRoom(room.roomId);
      this.broadcastLobbySnapshot();
      return;
    }

    if (room.hostId === playerId) {
      room.hostId = nextHuman.playerId;
      for (const s of room.seats) {
        s.isHost = s.playerId === room.hostId;
      }
    }

    this.persistRoom(room);
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleRoomUpdateConfig(ctx: ClientSessionContext, newConfig: GameConfig): void {
    const room = this.requireHostInWaiting(ctx);
    if (!room) return;

    const validated = createDefaultGameConfig(newConfig);
    if (validated.playerCount < room.seats.length) {
      this.send(ctx, {
        type: 'ERROR',
        payload: {
          errorCode: 'INVALID_CONFIG',
          message: `Cannot shrink playerCount below current seated count (${room.seats.length})`,
        },
      });
      return;
    }

    const configChanged = JSON.stringify(room.config) !== JSON.stringify(validated);
    room.config = validated;
    if (configChanged) {
      for (const seat of room.seats) {
        if (!seat.isHost && !seat.isBot) {
          seat.ready = false;
        }
      }
    }
    this.persistRoom(room);
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleRoomKick(ctx: ClientSessionContext, targetPlayerId: string): void {
    const room = this.requireHostInWaiting(ctx);
    if (!room) return;
    if (targetPlayerId === room.hostId) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'FORBIDDEN', message: 'Host cannot kick themselves' },
      });
      return;
    }

    const idx = room.seats.findIndex((s) => s.playerId === targetPlayerId);
    if (idx === -1) return;

    room.seats.splice(idx, 1);
    room.seats = room.seats.map((s, i) => ({ ...s, seatIndex: i }));
    this.db.updateSessionActiveRoom(targetPlayerId, null);

    const targetConn = this.activeConnByUserId.get(targetPlayerId);
    if (targetConn && targetConn.roomId === room.roomId) {
      targetConn.roomId = null;
      this.send(targetConn, {
        type: 'ERROR',
        payload: { errorCode: 'KICKED', message: 'You were removed from the room by the host' },
      });
    }

    this.persistRoom(room);
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleRoomAddBot(ctx: ClientSessionContext, nickname?: string): void {
    const room = this.requireHostInWaiting(ctx);
    if (!room) return;

    if (room.seats.length >= room.config.playerCount) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'ROOM_FULL', message: 'Room is already full' },
      });
      return;
    }

    const botIndex = room.seats.filter((s) => s.isBot).length + 1;
    const botId = `bot_${randomBytes(4).toString('hex')}`;
    room.seats.push({
      seatIndex: room.seats.length,
      playerId: botId,
      nickname: nickname?.trim() || `秘法傀儡 ${botIndex}`,
      ready: true,
      online: true,
      isHost: false,
      isBot: true,
    });
    room.playerClocks[botId] = room.turnClockInitialSec;

    this.persistRoom(room);
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleRoomRemoveBot(ctx: ClientSessionContext, botPlayerId: string): void {
    const room = this.requireHostInWaiting(ctx);
    if (!room) return;

    const target = room.seats.find((s) => s.playerId === botPlayerId && s.isBot);
    if (!target) return;

    room.seats = room.seats
      .filter((s) => s.playerId !== botPlayerId)
      .map((s, i) => ({ ...s, seatIndex: i }));
    this.persistRoom(room);
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleRoomReady(ctx: ClientSessionContext, ready: boolean): void {
    const room = this.getClientRoom(ctx);
    if (!room || room.status !== 'WAITING') return;

    const seat = room.seats.find((s) => s.playerId === ctx.playerId);
    if (!seat) return;

    seat.ready = ready;
    this.persistRoom(room);
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleRoomStartGame(ctx: ClientSessionContext): void {
    const room = this.requireHostInWaiting(ctx);
    if (!room) return;

    if (room.seats.length !== room.config.playerCount) {
      this.send(ctx, {
        type: 'ERROR',
        payload: {
          errorCode: 'NOT_ENOUGH_PLAYERS',
          message: `Need ${room.config.playerCount} players to start, currently ${room.seats.length}`,
        },
      });
      return;
    }

    if (!room.seats.every((s) => s.ready)) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'PLAYERS_NOT_READY', message: 'All seated players must be ready' },
      });
      return;
    }

    if (!this.areAllHumanSeatsOnline(room)) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'PLAYERS_OFFLINE', message: '有已入座玩家当前离线，无法开始对局' },
      });
      return;
    }

    room.status = 'STARTING';
    const seed = (room.config.seed ?? ((Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0)) || 1;
    const matchConfig = createDefaultGameConfig({
      ...room.config,
      seed,
    });

    const { state, events } = createInitialGameState({
      config: matchConfig,
      players: room.seats.map((s, idx) => ({
        id: s.playerId,
        name: s.nickname,
        presetDeckIndex: idx,
      })),
    });

    const matchId = `m_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    room.status = 'IN_GAME';
    room.matchId = matchId;
    room.authState = state;
    room.stateVersion = 1;
    room.commandSeqNo = 0;
    room.lastUndoCheckpoint = null;
    room.undoUsedByPlayer = {};
    room.undoCooldownUntilByPlayer = {};
    room.pendingUndoRequest = null;
    room.lastClientSeqByPlayer.clear();
    const initialBatch: VersionedEventBatch = {
      fromVersion: 0,
      toVersion: 1,
      events,
      authStateAfter: state,
    };
    room.eventRing = [initialBatch];
    room.snapshotEventHistory = [initialBatch];
    room.playerClocks = {};
    for (const s of room.seats) {
      room.playerClocks[s.playerId] = room.turnClockInitialSec;
    }
    room.botRng = { rngState: (seed ^ 0x5a5a5a5a) | 1 };
    room.updatedAt = Date.now();

    this.db.runInTransaction(() => {
      this.db.createMatch({
        id: matchId,
        room_code: room.roomCode,
        mode: room.seats.some((s) => s.isBot) ? 'ONLINE_WITH_BOT' : 'ONLINE_PVP',
        difficulty: matchConfig.difficulty,
        player_count: matchConfig.playerCount,
        rng_seed: state.initialSeed,
        config_json: JSON.stringify(matchConfig),
        status: 'IN_GAME',
        winner_id: null,
        started_at: Date.now(),
        finished_at: null,
      });
      this.persistRoomRaw(room);
    });

    this.broadcastRoomUpdated(room);
    this.broadcastSnapshotToAll(room, events);
    this.broadcastLobbySnapshot();

    // 若房间内含 Bot 且当前轮到 Bot，自动推进
    this.driveBotTurns(room);
  }

  private handleRoomRematch(ctx: ClientSessionContext): void {
    const room = this.getClientRoom(ctx);
    if (!room) return;
    if (room.hostId !== ctx.playerId) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'FORBIDDEN', message: 'Only the host can start a rematch' },
      });
      return;
    }
    if (room.status !== 'FINISHED' && room.status !== 'ABORTED') return;

    room.status = 'WAITING';
    room.authState = null;
    room.matchId = null;
    room.stateVersion = 0;
    room.commandSeqNo = 0;
    room.eventRing = [];
    room.snapshotEventHistory = [];
    room.lastUndoCheckpoint = null;
    room.undoUsedByPlayer = {};
    room.undoCooldownUntilByPlayer = {};
    room.pendingUndoRequest = null;
    room.lastClientSeqByPlayer.clear();
    for (const seat of room.seats) {
      seat.ready = seat.isHost || seat.isBot;
    }
    this.persistRoom(room);
    this.broadcastRoomUpdated(room);
    this.broadcastLobbySnapshot();
  }

  private handleGameCommand(
    ctx: ClientSessionContext,
    payload: Extract<ClientMessage, { type: 'GAME_COMMAND' }>['payload'],
  ): void {
    const room = this.getClientRoom(ctx);
    if (!room || !room.authState || (room.status !== 'IN_GAME' && room.status !== 'PAUSED')) {
      this.send(ctx, {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq: payload.clientSeq,
          ok: false,
          errorCode: 'GAME_NOT_ACTIVE',
          message: 'No active match in current room',
        },
      });
      return;
    }

    const authenticatedPlayerId = ctx.playerId!;
    const isSeated = room.seats.some((s) => s.playerId === authenticatedPlayerId && !s.isBot);
    if (!isSeated) {
      this.send(ctx, {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq: payload.clientSeq,
          ok: false,
          errorCode: 'SPECTATOR_FORBIDDEN',
          message: 'Spectators cannot submit game commands',
        },
      });
      return;
    }

    // 严格反身份伪造：绝不信任客户端自报的 command.playerId
    if (payload.command.playerId !== authenticatedPlayerId) {
      this.send(ctx, {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq: payload.clientSeq,
          ok: false,
          errorCode: 'PLAYER_ID_MISMATCH',
          message: 'Command playerId does not match authenticated session',
        },
      });
      return;
    }

    // 投递至单房间 FIFO 内存串行指令队列，天然消除并发竞态
    this.enqueueRoomWork(room, () => {
      this.executePlayerCommandLocked(
        room,
        ctx,
        authenticatedPlayerId,
        payload.clientSeq,
        payload.expectedVersion,
        payload.command,
      );
    });
  }

  private executePlayerCommandLocked(
    room: ActiveRoomRuntime,
    ctx: ClientSessionContext,
    playerId: string,
    clientSeq: number,
    expectedVersion: number,
    command: PlayerCommand,
  ): void {
    // 1. 幂等去重（弱网重发同一 clientSeq 直接返回缓存 ACK）
    const cached = room.lastClientSeqByPlayer.get(playerId);
    if (cached && cached.seq === clientSeq) {
      this.send(ctx, cached.ack);
      return;
    }

    if (!room.authState || (room.status !== 'IN_GAME' && room.status !== 'PAUSED')) {
      const ack: Extract<ServerMessage, { type: 'COMMAND_ACK' }> = {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq,
          ok: false,
          errorCode: 'GAME_NOT_ACTIVE',
          message: 'Game is no longer active',
        },
      };
      this.send(ctx, ack);
      return;
    }

    if (room.status === 'PAUSED') {
      const ack: Extract<ServerMessage, { type: 'COMMAND_ACK' }> = {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq,
          ok: false,
          errorCode: 'ROOM_PAUSED',
          message: 'Game is paused waiting for disconnected player',
        },
      };
      this.send(ctx, ack);
      return;
    }

    this.expirePendingUndoIfNeeded(room);

    if (room.pendingUndoRequest) {
      const ack: Extract<ServerMessage, { type: 'COMMAND_ACK' }> = {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq,
          ok: false,
          errorCode: 'UNDO_PENDING',
          message: '当前有待确认的悔棋请求，请先同意或拒绝后再继续操作',
        },
      };
      this.send(ctx, ack);
      return;
    }

    // 2. 乐观并发锁校验：序章同步屏障指令豁免 expectedVersion 互斥，避免并行锁牌冲突
    const isSyncBarrierCmd =
      (room.authState.phase === 'PRELUDE_DRAFT' &&
        (command.type === 'DRAFT_PICK_CARD' ||
          command.type === 'DRAFT_CANCEL_LOCK' ||
          command.type === 'ELEMENTAL_CONSTRUCTION_SUBMIT')) ||
      (room.authState.phase === 'PRELUDE_SPLIT' && command.type === 'SPLIT_LIBRARIES') ||
      (room.authState.phase === 'PRELUDE_TOKEN_PICK' &&
        (command.type === 'PICK_SPECIAL_ABILITY_TOKEN' ||
          command.type === 'CANCEL_TOKEN_PICK_LOCK'));

    if (!isSyncBarrierCmd && expectedVersion !== room.stateVersion) {
      const ack: Extract<ServerMessage, { type: 'COMMAND_ACK' }> = {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq,
          ok: false,
          errorCode: 'VERSION_CONFLICT',
          message: `Expected stateVersion ${room.stateVersion}, got ${expectedVersion}`,
        },
      };
      this.send(ctx, ack);
      this.sendSnapshotToClient(room, ctx);
      return;
    }

    // 3. 绑定权威身份并执行纯函数规则引擎
    const boundCommand: PlayerCommand = { ...command, playerId };
    const prevState = room.authState;
    const prevVersion = room.stateVersion;
    const prevCommandSeqNo = room.commandSeqNo;
    const prevPlayerClocks = { ...room.playerClocks };
    const prevBotRng = { ...room.botRng };

    const result = dispatch(prevState, boundCommand);
    if (!result.ok) {
      const ack: Extract<ServerMessage, { type: 'COMMAND_ACK' }> = {
        type: 'COMMAND_ACK',
        payload: {
          clientSeq,
          ok: false,
          errorCode: result.errorCode,
          message: result.message,
        },
      };
      room.lastClientSeqByPlayer.set(playerId, { seq: clientSeq, ack });
      this.send(ctx, ack);
      return;
    }

    const clockIncrementApplied =
      (boundCommand.type === 'END_TURN' || boundCommand.type === 'RESOLVE_INTERRUPT') &&
      room.turnClockIncrementSec > 0
        ? { playerId, amount: room.turnClockIncrementSec }
        : null;

    // 4. 协商式悔棋检查点维护（仅当房间开启 allowUndo 时记录最新一步真人操作）
    if (!room.config.allowUndo || result.state.phase === 'GAME_OVER') {
      room.lastUndoCheckpoint = null;
    } else if (
      boundCommand.type === 'DRAFT_CANCEL_LOCK' ||
      boundCommand.type === 'CANCEL_TOKEN_PICK_LOCK'
    ) {
      if (room.lastUndoCheckpoint?.actorPlayerId === playerId) {
        room.lastUndoCheckpoint = null;
      }
    } else if (
      (boundCommand.type === 'DRAFT_PICK_CARD' &&
        prevState.phase === 'PRELUDE_DRAFT' &&
        result.state.phase === 'PRELUDE_DRAFT' &&
        prevState.prelude?.draftRound === result.state.prelude?.draftRound) ||
      (boundCommand.type === 'ELEMENTAL_CONSTRUCTION_SUBMIT' &&
        prevState.phase === 'PRELUDE_DRAFT' &&
        result.state.phase === 'PRELUDE_DRAFT') ||
      (boundCommand.type === 'PICK_SPECIAL_ABILITY_TOKEN' &&
        prevState.phase === 'PRELUDE_TOKEN_PICK' &&
        result.state.phase === 'PRELUDE_TOKEN_PICK')
    ) {
      // 同轮尚未同步提交的序章锁定自带免费取消按钮，不作为悔棋检查点
      room.lastUndoCheckpoint = null;
    } else {
      room.lastUndoCheckpoint = {
        version: prevVersion,
        state: prevState,
        commandSeqNo: prevCommandSeqNo,
        actorPlayerId: playerId,
        commandType: boundCommand.type,
        actionSummary: describeCommandForUndo(boundCommand),
        playerClocksSnapshot: prevPlayerClocks,
        clockIncrementApplied,
        botRngSnapshot: prevBotRng,
        attemptCount: 0,
        lockedOut: false,
      };
    }

    // 5. 棋钟加秒（完成回合或响应中断后增加步进秒数）
    if (clockIncrementApplied) {
      const curClock = room.playerClocks[playerId] ?? room.turnClockInitialSec;
      room.playerClocks[playerId] = curClock + clockIncrementApplied.amount;
    }

    // 6. 提交状态变更并单事务落盘 SQLite (active_rooms + match_command_logs + 终局 matches)
    const nextVersion = prevVersion + 1;
    const nextSeqNo = prevCommandSeqNo + 1;
    room.authState = result.state;
    room.stateVersion = nextVersion;
    room.commandSeqNo = nextSeqNo;
    room.updatedAt = Date.now();

    if (result.state.phase === 'GAME_OVER') {
      room.status = 'FINISHED';
      room.lastUndoCheckpoint = null;
      room.pendingUndoRequest = null;
    }

    this.pushEventRing(room, prevVersion, nextVersion, result.events, result.state);
    this.persistCommandCommit(room, nextSeqNo, boundCommand);

    // 7. 返回成功 ACK 并按接收者视角分别投影下发 GAME_PATCH_EVENTS
    const okAck: Extract<ServerMessage, { type: 'COMMAND_ACK' }> = {
      type: 'COMMAND_ACK',
      payload: { clientSeq, ok: true },
    };
    room.lastClientSeqByPlayer.set(playerId, { seq: clientSeq, ack: okAck });
    this.send(ctx, okAck);

    this.broadcastPatchToAll(room, prevVersion, nextVersion, result.events);
    if (room.status === 'FINISHED') {
      this.broadcastRoomUpdated(room);
      this.broadcastLobbySnapshot();
    } else {
      this.driveBotTurns(room);
    }
  }

  private handleUndoRequest(ctx: ClientSessionContext, targetVersion?: number): void {
    const room = this.getClientRoom(ctx);
    if (!room || !room.authState) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'UNDO_UNAVAILABLE', message: '当前没有进行中的对局' },
      });
      return;
    }

    if (room.status === 'PAUSED') {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'ROOM_PAUSED', message: '对局已暂停，等待掉线玩家重连后方可操作' },
      });
      this.send(ctx, {
        type: 'GAME_UNDO_STATE',
        payload: { undoState: this.buildUndoStateForViewer(room, ctx.playerId) },
      });
      return;
    }

    if (room.status !== 'IN_GAME') {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'UNDO_UNAVAILABLE', message: '当前对局状态无法悔棋' },
      });
      return;
    }

    this.enqueueRoomWork(room, () => {
      const playerId = ctx.playerId;
      if (!room.authState || room.status !== 'IN_GAME' || room.authState.phase === 'GAME_OVER') {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_UNAVAILABLE', message: '当前对局状态无法悔棋' },
        });
        return;
      }

      this.expirePendingUndoIfNeeded(room);

      if (!room.config.allowUndo) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_DISABLED', message: '本房间未开启悔棋功能' },
        });
        return;
      }

      const requesterSeat = playerId
        ? room.seats.find((s) => s.playerId === playerId && !s.isBot)
        : undefined;
      if (!playerId || !requesterSeat) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_FORBIDDEN', message: '只有参战玩家才能发起悔棋' },
        });
        return;
      }

      if (room.pendingUndoRequest) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_PENDING', message: '当前已有待确认的悔棋请求' },
        });
        return;
      }

      if ((room.undoUsedByPlayer[playerId] ?? 0) >= MAX_UNDOS_PER_PLAYER) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'UNDO_QUOTA_EXHAUSTED',
            message: `你的本局悔棋次数已用完（0/${MAX_UNDOS_PER_PLAYER}）`,
          },
        });
        return;
      }

      const checkpoint = room.lastUndoCheckpoint;
      if (!checkpoint) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_UNAVAILABLE', message: '当前没有可悔棋的上一步操作' },
        });
        return;
      }

      if (checkpoint.actorPlayerId !== playerId) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'UNDO_FORBIDDEN',
            message: '仅可撤回你自己刚执行的上一步操作（其他玩家行动后不可悔棋）',
          },
        });
        return;
      }

      if (checkpoint.lockedOut) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'UNDO_REJECTED_ALREADY',
            message: checkpoint.lockedOutReason ?? '本步操作已无法再次发起悔棋',
          },
        });
        return;
      }

      if (checkpoint.attemptCount >= MAX_UNDO_ATTEMPTS_PER_CHECKPOINT) {
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'UNDO_ATTEMPTS_EXHAUSTED',
            message: '同一步操作已达悔棋发起上限',
          },
        });
        return;
      }

      const now = Date.now();
      const cooldownUntil = room.undoCooldownUntilByPlayer[playerId] ?? 0;
      if (this.undoCooldownMs > 0 && now < cooldownUntil) {
        const waitSec = Math.max(1, Math.ceil((cooldownUntil - now) / 1000));
        this.send(ctx, {
          type: 'ERROR',
          payload: {
            errorCode: 'UNDO_COOLDOWN',
            message: `悔棋请求过于频繁，请 ${waitSec} 秒后再试`,
          },
        });
        return;
      }

      if (targetVersion !== undefined && checkpoint.version !== targetVersion) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_UNAVAILABLE', message: '请求回退的版本已过期' },
        });
        return;
      }

      const approverIds = room.seats
        .filter((s) => !s.isBot && s.playerId !== playerId)
        .map((s) => s.playerId);

      // 若有其他真人席位处于离线状态，先拒绝发起避免永久卡死
      const hasOfflineApprover = approverIds.some((id) => {
        const seat = room.seats.find((s) => s.playerId === id);
        return Boolean(seat && !seat.online);
      });
      if (hasOfflineApprover) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'ROOM_PAUSED', message: '有对手当前离线，暂无法发起悔棋' },
        });
        return;
      }

      checkpoint.attemptCount += 1;

      // 纯人机桌（房间内无其他真人玩家）直接执行悔棋并消耗本局唯一一次机会
      if (approverIds.length === 0) {
        this.executeApprovedUndoLocked(room, playerId, requesterSeat.nickname, checkpoint);
        return;
      }

      const votes: Record<string, UndoVoteDecision> = {};
      for (const approverId of approverIds) {
        votes[approverId] = 'PENDING';
      }

      room.pendingUndoRequest = {
        requestId: `undo_${randomBytes(4).toString('hex')}`,
        requesterId: playerId,
        requesterName: requesterSeat.nickname,
        actionSummary: checkpoint.actionSummary,
        includesBotActions: room.stateVersion > checkpoint.version + 1,
        stateVersion: room.stateVersion,
        createdAt: now,
        expiresAt: now + UNDO_REQUEST_TIMEOUT_MS,
        serverNow: now,
        approverIds,
        votes,
      };

      this.broadcastUndoStateToAll(room, {
        outcome: 'PENDING',
        notice: `${requesterSeat.nickname} 请求悔棋（撤回「${checkpoint.actionSummary}」），等待其他玩家确认`,
      });
    });
  }

  private handleUndoRespond(
    ctx: ClientSessionContext,
    payload: Extract<ClientMessage, { type: 'GAME_UNDO_RESPOND' }>['payload'],
  ): void {
    const room = this.getClientRoom(ctx);
    if (!room || !room.authState) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'UNDO_REQUEST_NOT_FOUND', message: '该悔棋请求已失效或已结束' },
      });
      return;
    }

    if (room.status === 'PAUSED') {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'ROOM_PAUSED', message: '对局已暂停，等待掉线玩家重连后方可操作' },
      });
      this.send(ctx, {
        type: 'GAME_UNDO_STATE',
        payload: { undoState: this.buildUndoStateForViewer(room, ctx.playerId) },
      });
      return;
    }

    if (room.status !== 'IN_GAME') {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'UNDO_REQUEST_NOT_FOUND', message: '该悔棋请求已失效或已结束' },
      });
      return;
    }

    this.enqueueRoomWork(room, () => {
      if (!room.authState || room.status !== 'IN_GAME' || room.authState.phase === 'GAME_OVER') {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_REQUEST_NOT_FOUND', message: '该悔棋请求已失效或已结束' },
        });
        return;
      }

      this.expirePendingUndoIfNeeded(room);

      const playerId = ctx.playerId;
      const pending = room.pendingUndoRequest;
      if (!playerId || !pending || pending.requestId !== payload.requestId) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_REQUEST_NOT_FOUND', message: '该悔棋请求已失效或已结束' },
        });
        return;
      }

      const now = Date.now();
      if (payload.decision === 'CANCEL') {
        if (pending.requesterId !== playerId) {
          this.send(ctx, {
            type: 'ERROR',
            payload: { errorCode: 'UNDO_FORBIDDEN', message: '仅发起者可取消悔棋请求' },
          });
          return;
        }
        room.pendingUndoRequest = null;
        if (this.undoCooldownMs > 0) {
          room.undoCooldownUntilByPlayer[playerId] = now + this.undoCooldownMs;
        }
        if (
          room.lastUndoCheckpoint &&
          room.lastUndoCheckpoint.attemptCount >= MAX_UNDO_ATTEMPTS_PER_CHECKPOINT
        ) {
          room.lastUndoCheckpoint.lockedOut = true;
          room.lastUndoCheckpoint.lockedOutReason = '同一步操作已达悔棋发起上限';
        }
        this.broadcastUndoStateToAll(room, {
          outcome: 'CANCELLED',
          notice: `${pending.requesterName} 取消了悔棋请求`,
        });
        return;
      }

      if (!pending.approverIds.includes(playerId)) {
        this.send(ctx, {
          type: 'ERROR',
          payload: { errorCode: 'UNDO_FORBIDDEN', message: '你不在本次悔棋的确认名单中' },
        });
        return;
      }

      if (pending.votes[playerId] !== 'PENDING') {
        return;
      }

      const responderSeat = room.seats.find((s) => s.playerId === playerId);
      const responderName = responderSeat?.nickname ?? ctx.nickname;

      if (payload.decision === 'REJECT') {
        if (room.lastUndoCheckpoint) {
          room.lastUndoCheckpoint.lockedOut = true;
          room.lastUndoCheckpoint.lockedOutReason = '对手已拒绝本次悔棋请求';
        }
        if (this.undoCooldownMs > 0) {
          room.undoCooldownUntilByPlayer[pending.requesterId] = now + this.undoCooldownMs;
        }
        room.pendingUndoRequest = null;
        this.broadcastUndoStateToAll(room, {
          outcome: 'REJECTED',
          notice: `${responderName} 拒绝了 ${pending.requesterName} 的悔棋请求`,
        });
        return;
      }

      // APPROVE
      pending.votes[playerId] = 'APPROVED';
      const allApproved = pending.approverIds.every((id) => pending.votes[id] === 'APPROVED');
      if (!allApproved) {
        this.broadcastUndoStateToAll(room, {
          outcome: 'PENDING',
          notice: `${responderName} 已同意悔棋，等待其余玩家确认`,
        });
        return;
      }

      const checkpoint = room.lastUndoCheckpoint;
      if (!checkpoint || checkpoint.actorPlayerId !== pending.requesterId) {
        room.pendingUndoRequest = null;
        this.broadcastUndoStateToAll(room, {
          outcome: 'CANCELLED',
          notice: '悔棋检查点已失效',
        });
        return;
      }

      this.executeApprovedUndoLocked(room, pending.requesterId, pending.requesterName, checkpoint);
    });
  }

  private executeApprovedUndoLocked(
    room: ActiveRoomRuntime,
    requesterId: string,
    requesterName: string,
    checkpoint: UndoCheckpoint,
  ): void {
    // 棋钟还原：还原其他玩家在回滚期间消耗的思考时间，并撤销发起者该步获得的加秒（但不退还发起者自己的额外思考耗时）
    const nextClocks: Record<string, number> = { ...checkpoint.playerClocksSnapshot };
    const currentRequesterClock = room.playerClocks[requesterId] ?? room.turnClockInitialSec;
    const revertedIncrement =
      checkpoint.clockIncrementApplied?.playerId === requesterId
        ? checkpoint.clockIncrementApplied.amount
        : 0;
    const requesterWithoutIncrement = Math.max(0, currentRequesterClock - revertedIncrement);
    const prevRequesterClock =
      checkpoint.playerClocksSnapshot[requesterId] ?? requesterWithoutIncrement;
    nextClocks[requesterId] = Math.min(prevRequesterClock, requesterWithoutIncrement);

    room.authState = checkpoint.state;
    room.commandSeqNo = checkpoint.commandSeqNo;
    room.playerClocks = nextClocks;
    room.botRng = { ...checkpoint.botRngSnapshot };
    room.stateVersion += 1;
    // 清空增量追帧 ring，但保留回滚点之前的历史事件供快照日志与局内派生状态使用
    room.eventRing = [];
    room.snapshotEventHistory = room.snapshotEventHistory.filter(
      (b) => b.toVersion <= checkpoint.version,
    );
    room.lastClientSeqByPlayer.clear();
    room.undoUsedByPlayer[requesterId] = (room.undoUsedByPlayer[requesterId] ?? 0) + 1;
    room.lastUndoCheckpoint = null;
    room.pendingUndoRequest = null;
    room.updatedAt = Date.now();

    this.db.runInTransaction(() => {
      if (room.matchId) {
        this.db.truncateMatchCommandLogsAfter(room.matchId, checkpoint.commandSeqNo);
      }
      this.persistRoomRaw(room);
    });

    this.broadcastSnapshotToAll(room);
    const activeIds = this.getClockActivePlayerIds(room.authState);
    this.broadcastToRoom(room, {
      type: 'TIMER_TICK',
      payload: {
        playerClocks: { ...room.playerClocks },
        activePlayerId: activeIds[0] ?? null,
        activePlayerIds: activeIds,
      },
    });
    this.broadcastUndoStateToAll(room, {
      outcome: 'APPROVED',
      notice: `${requesterName} 悔棋成功（已回退「${checkpoint.actionSummary}」）`,
    });

    // 防御性驱动 Bot（若回滚后轮到 Bot 可避免卡死）
    this.driveBotTurns(room);
  }

  private expirePendingUndoIfNeeded(room: ActiveRoomRuntime, nowMs = Date.now()): boolean {
    const pending = room.pendingUndoRequest;
    if (!pending || nowMs < pending.expiresAt) return false;
    if (room.lastUndoCheckpoint && room.lastUndoCheckpoint.actorPlayerId === pending.requesterId) {
      room.lastUndoCheckpoint.lockedOut = true;
      room.lastUndoCheckpoint.lockedOutReason = '本次悔棋请求已超时，无法重复发起';
    }
    if (this.undoCooldownMs > 0) {
      room.undoCooldownUntilByPlayer[pending.requesterId] = nowMs + this.undoCooldownMs;
    }
    room.pendingUndoRequest = null;
    this.broadcastUndoStateToAll(room, {
      outcome: 'EXPIRED',
      notice: '悔棋请求已超时自动取消',
    });
    return true;
  }

  private cancelPendingUndoOrSync(room: ActiveRoomRuntime, notice: string): void {
    if (room.pendingUndoRequest) {
      room.pendingUndoRequest = null;
      this.broadcastUndoStateToAll(room, {
        outcome: 'CANCELLED',
        notice,
      });
      return;
    }
    if (room.authState && room.config.allowUndo) {
      this.broadcastUndoStateToAll(room);
    }
  }

  private broadcastUndoStateToAll(
    room: ActiveRoomRuntime,
    meta?: { notice?: string; outcome?: UndoOutcome },
  ): void {
    for (const client of this.getConnectedClientsInRoom(room.roomId)) {
      this.send(client, {
        type: 'GAME_UNDO_STATE',
        payload: {
          undoState: this.buildUndoStateForViewer(room, client.playerId),
          notice: meta?.notice,
          outcome: meta?.outcome,
        },
      });
    }
  }

  private handleSyncRequest(ctx: ClientSessionContext, lastKnownVersion: number): void {
    const room = this.getClientRoom(ctx);
    if (!room || !room.authState) return;

    const viewerId = this.getViewerIdForRoom(room, ctx.playerId);

    // 若版本落在内存环形缓冲区间内，补发缺失的脱敏增量事件
    if (lastKnownVersion > 0 && lastKnownVersion < room.stateVersion && room.eventRing.length > 0) {
      const oldest = room.eventRing[0]!;
      if (lastKnownVersion >= oldest.fromVersion) {
        const missingEvents: DomainEvent[] = [];
        for (const batch of room.eventRing) {
          if (batch.toVersion > lastKnownVersion) {
            missingEvents.push(
              ...projectEventsForViewer(batch.events, viewerId, {
                authState: batch.authStateAfter,
              }),
            );
          }
        }
        const view = projectStateForViewer(room.authState, viewerId);
        const undoState = this.buildUndoStateForViewer(room, ctx.playerId);
        this.send(ctx, {
          type: 'GAME_PATCH_EVENTS',
          payload: {
            fromVersion: lastKnownVersion,
            stateVersion: room.stateVersion,
            events: missingEvents,
            view: view as unknown as Record<string, unknown>,
            canUndo: undoState.canRequest,
            undoState,
          },
        });
        return;
      }
    }

    this.sendSnapshotToClient(room, ctx);
  }

  private handleChatSend(ctx: ClientSessionContext, text: string): void {
    const room = this.getClientRoom(ctx);
    if (!room) return;

    const entry: RoomChatEntry = {
      id: `chat_${randomBytes(4).toString('hex')}`,
      senderId: ctx.playerId!,
      senderName: ctx.nickname,
      text,
      ts: Date.now(),
    };
    room.recentChat.push(entry);
    if (room.recentChat.length > MAX_CHAT_HISTORY) {
      room.recentChat.shift();
    }
    this.persistRoom(room);

    this.broadcastToRoom(room, {
      type: 'CHAT_MESSAGE',
      payload: entry,
    });
  }

  private driveBotTurns(room: ActiveRoomRuntime): void {
    if (room.status !== 'IN_GAME' || !room.authState) return;
    const botIds = new Set(room.seats.filter((s) => s.isBot).map((s) => s.playerId));
    if (botIds.size === 0) return;

    let safety = 0;
    while (room.status === 'IN_GAME' && room.authState && safety < 200) {
      safety += 1;
      const state = room.authState;
      if (state.phase === 'GAME_OVER') break;

      let actorBotId: string | null = null;
      if (state.interruptStack.length > 0) {
        const topTarget = state.interruptStack[state.interruptStack.length - 1]!.targetPlayerId;
        if (botIds.has(topTarget)) actorBotId = topTarget;
      } else if (state.phase === 'PRELUDE_DRAFT' && state.prelude) {
        const waitingBot =
          state.prelude.mode === 'EK_01_SELECT_9_OF_18' && state.prelude.pendingMultiSelectPicks
            ? state.players.find(
                (p) =>
                  botIds.has(p.id) && state.prelude!.pendingMultiSelectPicks![p.id] === null,
              )
            : state.players.find(
                (p) => botIds.has(p.id) && state.prelude!.pendingDraftPicks[p.id] === null,
              );
        actorBotId = waitingBot?.id ?? null;
      } else if (state.phase === 'PRELUDE_SPLIT' && state.prelude) {
        const waitingBot = state.players.find(
          (p) => botIds.has(p.id) && !state.prelude!.splitSubmitted[p.id],
        );
        actorBotId = waitingBot?.id ?? null;
      } else if (state.phase === 'PRELUDE_TOKEN_PICK' && state.prelude) {
        const waitingBot = state.players.find(
          (p) => botIds.has(p.id) && !state.prelude!.pendingTokenPicks?.[p.id],
        );
        actorBotId = waitingBot?.id ?? null;
      } else {
        const active = state.players[state.activePlayerIndex];
        if (active && botIds.has(active.id)) actorBotId = active.id;
      }

      if (!actorBotId) break;

      const legal = getLegalCommands(state, actorBotId);
      if (legal.length === 0) break;
      const preferred =
        state.interruptStack.length === 0 && state.phase === 'PLAYER_TURN' && legal.length > 1
          ? legal.filter(
              (c) =>
                c.type === 'SUMMON_CARD' ||
                c.type === 'ACTIVATE_CARD' ||
                c.type === 'USE_DIE_STAR',
            )
          : [];
      const pool = preferred.length > 0 && nextRandomInt(room.botRng, 100) < 70 ? preferred : legal;
      const cmd = pool[nextRandomInt(room.botRng, pool.length)]!;

      const prevVersion = room.stateVersion;
      const res = dispatch(state, cmd);
      if (!res.ok) break;

      const nextVersion = prevVersion + 1;
      const nextSeqNo = room.commandSeqNo + 1;
      room.authState = res.state;
      room.stateVersion = nextVersion;
      room.commandSeqNo = nextSeqNo;
      room.updatedAt = Date.now();
      if (res.state.phase === 'GAME_OVER') {
        room.status = 'FINISHED';
        room.lastUndoCheckpoint = null;
        room.pendingUndoRequest = null;
      }

      this.pushEventRing(room, prevVersion, nextVersion, res.events, res.state);
      this.persistCommandCommit(room, nextSeqNo, cmd);
      this.broadcastPatchToAll(room, prevVersion, nextVersion, res.events);
      if (room.status === 'FINISHED') {
        this.broadcastRoomUpdated(room);
        this.broadcastLobbySnapshot();
      }
    }
  }

  private persistCommandCommit(
    room: ActiveRoomRuntime,
    seqNo: number,
    cmd: PlayerCommand,
  ): void {
    this.db.runInTransaction(() => {
      if (room.matchId) {
        this.db.appendMatchCommandLog({
          matchId: room.matchId,
          seqNo,
          playerId: cmd.playerId,
          commandType: cmd.type,
          payloadJson: JSON.stringify(cmd),
        });
      }

      if (room.authState?.phase === 'GAME_OVER' && room.matchId && room.authState.finalScores) {
        const scores = room.authState.finalScores;
        const winnerId = room.authState.winnerIds?.[0] ?? scores[0]?.playerId ?? null;
        const matchPlayers: MatchPlayerRow[] = scores.map((s, idx) => {
          const p = room.authState!.players.find((pl) => pl.id === s.playerId);
          const seat = room.seats.find((st) => st.playerId === s.playerId);
          return {
            match_id: room.matchId!,
            user_id: s.playerId,
            seat_index: seat?.seatIndex ?? idx,
            color: p?.color ?? 'blue',
            final_prestige: s.totalPrestige,
            crystals: s.crystals,
            cards_in_play_count: s.cardsInPlayCount,
            hand_penalty: s.handPenalty,
            bonus_penalty: s.bonusPenalty,
            rank: idx + 1,
          };
        });
        this.db.finishMatch(room.matchId, winnerId, Date.now(), matchPlayers);
      }

      this.persistRoomRaw(room);
    });
  }

  private persistRoom(room: ActiveRoomRuntime): void {
    room.updatedAt = Date.now();
    this.persistRoomRaw(room);
  }

  private persistRoomRaw(room: ActiveRoomRuntime): void {
    const payload: PersistedRoomPayload = {
      roomName: room.roomName,
      seats: room.seats.map(({ latencyMs: _latencyMs, ...rest }) => rest),
      spectators: room.spectators,
      playerClocks: room.playerClocks,
      turnClockInitialSec: room.turnClockInitialSec,
      turnClockIncrementSec: room.turnClockIncrementSec,
      matchId: room.matchId,
      commandSeqNo: room.commandSeqNo,
      recentChat: room.recentChat,
      authState: room.authState,
      undoUsedByPlayer: room.undoUsedByPlayer,
    };

    this.db.upsertActiveRoom({
      room_id: room.roomId,
      room_code: room.roomCode,
      host_id: room.hostId,
      status: room.status,
      password_hash: room.passwordHash,
      config_json: JSON.stringify(room.config),
      state_version: room.stateVersion,
      state_json: JSON.stringify(payload),
      updated_at: room.updatedAt,
    });
  }

  private pushEventRing(
    room: ActiveRoomRuntime,
    fromVersion: number,
    toVersion: number,
    events: DomainEvent[],
    authStateAfter: GameState,
  ): void {
    const batch: VersionedEventBatch = { fromVersion, toVersion, events, authStateAfter };
    room.eventRing.push(batch);
    if (room.eventRing.length > RING_BUFFER_LIMIT) {
      room.eventRing.shift();
    }
    room.snapshotEventHistory.push(batch);
    if (room.snapshotEventHistory.length > RING_BUFFER_LIMIT) {
      room.snapshotEventHistory.shift();
    }
  }

  private enqueueRoomWork(room: ActiveRoomRuntime, task: () => void): void {
    room.commandQueue.push(task);
    if (room.drainingQueue) return;
    room.drainingQueue = true;
    try {
      while (room.commandQueue.length > 0) {
        const next = room.commandQueue.shift()!;
        next();
      }
    } finally {
      room.drainingQueue = false;
    }
  }

  private broadcastRoomUpdated(room: ActiveRoomRuntime): void {
    const snapshot = this.toPublicSnapshot(room);
    this.broadcastToRoom(room, {
      type: 'ROOM_UPDATED',
      payload: { room: snapshot as unknown as Record<string, unknown> },
    });
  }

  private broadcastSnapshotToAll(room: ActiveRoomRuntime, rawEvents?: DomainEvent[]): void {
    if (!room.authState) return;
    for (const client of this.getConnectedClientsInRoom(room.roomId)) {
      this.sendSnapshotToClient(room, client, rawEvents);
    }
  }

  private sendSnapshotToClient(
    room: ActiveRoomRuntime,
    client: ClientSessionContext,
    rawEvents?: DomainEvent[],
  ): void {
    if (!room.authState) return;
    const viewerId = this.getViewerIdForRoom(room, client.playerId);
    const view = projectStateForViewer(room.authState, viewerId);
    const eventsToProject =
      rawEvents ??
      room.snapshotEventHistory.flatMap((batch) =>
        projectEventsForViewer(batch.events, viewerId, { authState: batch.authStateAfter }),
      );
    const recentEvents = rawEvents
      ? projectEventsForViewer(rawEvents, viewerId, { authState: room.authState })
      : eventsToProject;

    const undoState = this.buildUndoStateForViewer(room, client.playerId);
    this.send(client, {
      type: 'GAME_STATE_SNAPSHOT',
      payload: {
        stateVersion: room.stateVersion,
        view: view as unknown as Record<string, unknown>,
        recentEvents,
        canUndo: undoState.canRequest,
        undoState,
      },
    });
  }

  private broadcastPatchToAll(
    room: ActiveRoomRuntime,
    fromVersion: number,
    toVersion: number,
    rawEvents: DomainEvent[],
  ): void {
    if (!room.authState) return;
    for (const client of this.getConnectedClientsInRoom(room.roomId)) {
      const viewerId = this.getViewerIdForRoom(room, client.playerId);
      const view = projectStateForViewer(room.authState, viewerId);
      const events = projectEventsForViewer(rawEvents, viewerId, { authState: room.authState });
      const undoState = this.buildUndoStateForViewer(room, client.playerId);
      this.send(client, {
        type: 'GAME_PATCH_EVENTS',
        payload: {
          fromVersion,
          stateVersion: toVersion,
          events,
          view: view as unknown as Record<string, unknown>,
          canUndo: undoState.canRequest,
          undoState,
        },
      });
    }
  }

  private buildUndoStateForViewer(
    room: ActiveRoomRuntime,
    playerId: string | null,
  ): UndoStateSummary {
    const enabled = Boolean(room.config.allowUndo);
    const remainingByPlayer: Record<string, number> = {};
    for (const seat of room.seats) {
      if (!seat.isBot) {
        const used = room.undoUsedByPlayer[seat.playerId] ?? 0;
        remainingByPlayer[seat.playerId] = Math.max(0, MAX_UNDOS_PER_PLAYER - used);
      }
    }

    const now = Date.now();
    const pendingRequest = room.pendingUndoRequest
      ? {
          ...room.pendingUndoRequest,
          serverNow: now,
          approverIds: [...room.pendingUndoRequest.approverIds],
          votes: { ...room.pendingUndoRequest.votes },
        }
      : null;

    let canRequest = false;
    let cannotRequestReason: string | undefined;

    if (!enabled) {
      cannotRequestReason = '本房间未开启悔棋功能';
    } else if (!playerId || !room.seats.some((s) => s.playerId === playerId && !s.isBot)) {
      cannotRequestReason = '观战模式不可发起悔棋';
    } else if (room.status === 'PAUSED') {
      cannotRequestReason = '对局已暂停，等待掉线玩家重连';
    } else if (room.status !== 'IN_GAME' || !room.authState || room.authState.phase === 'GAME_OVER') {
      cannotRequestReason = '当前对局状态无法悔棋';
    } else if (room.pendingUndoRequest) {
      cannotRequestReason = '正在等待悔棋确认';
    } else if ((room.undoUsedByPlayer[playerId] ?? 0) >= MAX_UNDOS_PER_PLAYER) {
      cannotRequestReason = `本局悔棋次数已用完（0/${MAX_UNDOS_PER_PLAYER}）`;
    } else if (!room.lastUndoCheckpoint) {
      cannotRequestReason = '暂无可悔棋的上一步操作';
    } else if (room.lastUndoCheckpoint.actorPlayerId !== playerId) {
      cannotRequestReason = '其他玩家已行动，无法悔棋';
    } else if (room.lastUndoCheckpoint.lockedOut) {
      cannotRequestReason =
        room.lastUndoCheckpoint.lockedOutReason ?? '本步操作已无法再次发起悔棋';
    } else if (room.lastUndoCheckpoint.attemptCount >= MAX_UNDO_ATTEMPTS_PER_CHECKPOINT) {
      cannotRequestReason = '同一步操作已达悔棋发起上限';
    } else if (this.undoCooldownMs > 0 && now < (room.undoCooldownUntilByPlayer[playerId] ?? 0)) {
      const waitSec = Math.max(
        1,
        Math.ceil(((room.undoCooldownUntilByPlayer[playerId] ?? 0) - now) / 1000),
      );
      cannotRequestReason = `悔棋冷却中，请 ${waitSec} 秒后再试`;
    } else {
      canRequest = true;
    }

    const previewAction =
      canRequest && room.lastUndoCheckpoint
        ? {
            actionSummary: room.lastUndoCheckpoint.actionSummary,
            includesBotActions: room.stateVersion > room.lastUndoCheckpoint.version + 1,
          }
        : null;

    return {
      enabled,
      maxPerPlayer: MAX_UNDOS_PER_PLAYER,
      remainingByPlayer,
      canRequest,
      cannotRequestReason,
      previewAction,
      pendingRequest,
    };
  }

  private canPlayerUndo(room: ActiveRoomRuntime, playerId: string | null): boolean {
    return this.buildUndoStateForViewer(room, playerId).canRequest;
  }

  private getViewerIdForRoom(room: ActiveRoomRuntime, playerId: string | null): string | null {
    if (!playerId) return null;
    const isSeated = room.seats.some((s) => s.playerId === playerId);
    return isSeated ? playerId : null;
  }

  private areAllHumanSeatsOnline(room: ActiveRoomRuntime): boolean {
    return room.seats.every((s) => s.isBot || s.online);
  }

  private requireHostInWaiting(ctx: ClientSessionContext): ActiveRoomRuntime | null {
    const room = this.getClientRoom(ctx);
    if (!room) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'NOT_IN_ROOM', message: 'You are not in a room' },
      });
      return null;
    }
    if (room.hostId !== ctx.playerId) {
      this.send(ctx, {
        type: 'ERROR',
        payload: { errorCode: 'FORBIDDEN', message: 'Only the host can perform this action' },
      });
      return null;
    }
    if (room.status !== 'WAITING') {
      this.send(ctx, {
        type: 'ERROR',
        payload: {
          errorCode: 'INVALID_ROOM_STATUS',
          message: 'Action only allowed while room is WAITING',
        },
      });
      return null;
    }
    return room;
  }

  private getClientRoom(ctx: ClientSessionContext): ActiveRoomRuntime | null {
    if (!ctx.roomId) return null;
    return this.roomsById.get(ctx.roomId) ?? null;
  }

  private getConnectedClientsInRoom(roomId: string): ClientSessionContext[] {
    const clients: ClientSessionContext[] = [];
    for (const ctx of this.connectionsById.values()) {
      if (ctx.roomId === roomId && ctx.conn.isOpen) {
        clients.push(ctx);
      }
    }
    return clients;
  }

  private broadcastToRoom(room: ActiveRoomRuntime, msg: ServerMessage): void {
    const encoded = JSON.stringify(msg);
    for (const client of this.getConnectedClientsInRoom(room.roomId)) {
      client.conn.send(encoded);
    }
  }

  private send(ctx: ClientSessionContext, msg: ServerMessage): void {
    if (ctx.conn.isOpen) {
      ctx.conn.send(JSON.stringify(msg));
    }
  }

  private getLobbySubscribers(): ClientSessionContext[] {
    const subscribers: ClientSessionContext[] = [];
    for (const ctx of this.activeConnByUserId.values()) {
      if (!ctx.authenticated || !ctx.conn.isOpen) continue;
      if (!ctx.roomId) {
        subscribers.push(ctx);
        continue;
      }
      const room = this.roomsById.get(ctx.roomId);
      if (!room || room.status === 'WAITING' || room.status === 'FINISHED' || room.status === 'CLOSED') {
        subscribers.push(ctx);
      }
    }
    return subscribers;
  }

  private broadcastToLobbySubscribers(msg: ServerMessage): void {
    const encoded = JSON.stringify(msg);
    for (const client of this.getLobbySubscribers()) {
      client.conn.send(encoded);
    }
  }

  private broadcastLobbySnapshot(): void {
    const subscribers = this.getLobbySubscribers();
    if (subscribers.length === 0) return;
    const encoded = JSON.stringify({
      type: 'LOBBY_SNAPSHOT',
      payload: this.getLobbySnapshot(),
    } satisfies ServerMessage);
    for (const client of subscribers) {
      client.conn.send(encoded);
    }
  }

  private handleLatencyReport(ctx: ClientSessionContext, rttMs: number): void {
    if (!ctx.authenticated || !ctx.playerId) return;
    const clamped = Math.max(0, Math.min(99999, Math.round(rttMs)));
    ctx.latencyMs = clamped;

    const now = Date.now();
    if (ctx.lastLatencyBroadcastAt > 0 && now - ctx.lastLatencyBroadcastAt < 1000) {
      return;
    }
    ctx.lastLatencyBroadcastAt = now;

    const notifiedConnIds = new Set<string>();
    const room = this.getClientRoom(ctx);
    if (room) {
      const seat = room.seats.find((s) => s.playerId === ctx.playerId);
      if (seat && !seat.isBot) {
        seat.latencyMs = clamped;
      }
      const roomLatencies: Record<string, number> = {};
      for (const s of room.seats) {
        if (s.isBot || !s.online) continue;
        const live = this.activeConnByUserId.get(s.playerId)?.latencyMs;
        if (live !== null && live !== undefined) {
          roomLatencies[s.playerId] = live;
        }
      }
      if (roomLatencies[ctx.playerId] === undefined) {
        roomLatencies[ctx.playerId] = clamped;
      }
      const roomClients = this.getConnectedClientsInRoom(room.roomId);
      const encoded = JSON.stringify({
        type: 'PLAYER_LATENCIES',
        payload: { latencies: roomLatencies },
      } satisfies ServerMessage);
      for (const client of roomClients) {
        client.conn.send(encoded);
        notifiedConnIds.add(client.conn.id);
      }
    }

    const lobbyClients = this.getLobbySubscribers().filter(
      (c) => !notifiedConnIds.has(c.conn.id),
    );
    if (lobbyClients.length > 0) {
      const encoded = JSON.stringify({
        type: 'PLAYER_LATENCIES',
        payload: { latencies: { [ctx.playerId]: clamped } },
      } satisfies ServerMessage);
      for (const client of lobbyClients) {
        client.conn.send(encoded);
      }
    }
  }

  private serializeSeat(seat: RoomSeat): RoomSeat {
    const { latencyMs: _stored, ...rest } = seat;
    if (seat.isBot || !seat.online) {
      return rest;
    }
    const liveLatency = this.activeConnByUserId.get(seat.playerId)?.latencyMs;
    return liveLatency !== null && liveLatency !== undefined
      ? { ...rest, latencyMs: liveLatency }
      : rest;
  }

  private toPublicSnapshot(room: ActiveRoomRuntime): RoomPublicSnapshot {
    return {
      roomId: room.roomId,
      roomCode: room.roomCode,
      roomName: room.roomName,
      hostId: room.hostId,
      status: room.status,
      hasPassword: room.passwordHash !== null,
      config: room.config,
      seats: room.seats.map((s) => this.serializeSeat(s)),
      spectators: room.spectators.map((s) => ({ ...s })),
      turnClockInitialSec: room.turnClockInitialSec,
      turnClockIncrementSec: room.turnClockIncrementSec,
      stateVersion: room.stateVersion,
      matchId: room.matchId,
      recentChat: room.recentChat.slice(-MAX_CHAT_HISTORY),
    };
  }

  private generateUniqueRoomCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      const bytes = randomBytes(6);
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += ROOM_CODE_ALPHABET[bytes[i]! % ROOM_CODE_ALPHABET.length]!;
      }
      if (!this.roomIdByCode.has(code)) {
        return code;
      }
    }
    return randomBytes(3).toString('hex').toUpperCase();
  }
}

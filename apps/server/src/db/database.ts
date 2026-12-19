import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RoomStatus } from '@seasons/protocol';

export const DEFAULT_SESSION_TTL_DAYS = 2; // 登录持久化统一周期（天）
export const DEFAULT_SESSION_TTL_MS = DEFAULT_SESSION_TTL_DAYS * 24 * 3600 * 1000;
export const DEFAULT_MATCH_RETENTION_MS = 10 * 24 * 3600 * 1000; // 10 天
export const DEFAULT_STALE_ROOM_MAX_IDLE_MS = 24 * 3600 * 1000; // 24 小时
export const DEFAULT_ABANDONED_GAME_MAX_IDLE_MS = 7 * 24 * 3600 * 1000; // 7 天
export const DEFAULT_GUEST_USER_RETENTION_MS = 7 * 24 * 3600 * 1000; // 7 天（仅用于老库遗留匿名游客清理）
export const DEFAULT_MAX_DB_SIZE_BYTES = 200 * 1024 * 1024; // 200 MB

export interface UserRow {
  id: string;
  username: string;
  avatar_url: string | null;
  account_id: string | null;
  account_id_lower: string | null;
  elo_rating: number;
  games_played: number;
  wins: number;
  total_prestige: number;
  highest_prestige: number;
  created_at: number;
  last_active_at: number;
}

export interface SessionRow {
  token: string;
  user_id: string;
  active_room_id: string | null;
  expires_at: number;
}

export interface ActiveRoomRow {
  room_id: string;
  room_code: string;
  host_id: string;
  status: RoomStatus;
  password_hash: string | null;
  config_json: string;
  state_version: number;
  state_json: string;
  updated_at: number;
}

export interface MatchRow {
  id: string;
  room_code: string;
  mode: string;
  difficulty: string;
  player_count: number;
  rng_seed: number;
  config_json: string;
  status: string;
  winner_id: string | null;
  started_at: number;
  finished_at: number | null;
}

export interface MatchPlayerRow {
  match_id: string;
  user_id: string;
  seat_index: number;
  color: string;
  final_prestige: number;
  crystals: number;
  cards_in_play_count: number;
  hand_penalty: number;
  bonus_penalty: number;
  rank: number;
}

export interface MatchCommandLogRow {
  id: number;
  match_id: string;
  seq_no: number;
  player_id: string;
  command_type: string;
  payload_json: string;
  created_at: number;
}

export interface LeaderboardRecord {
  playerId: string;
  nickname: string;
  isAccount: boolean;
  eloRating: number;
  gamesPlayed: number;
  wins: number;
  winRate: number;
  avgPrestige: number;
  highestPrestige: number;
}

export interface StorageMaintenanceOptions {
  staleRoomMaxIdleMs?: number;
  abandonedGameMaxIdleMs?: number;
  matchRetentionMs?: number;
  guestUserRetentionMs?: number;
  maxDbSizeBytes?: number;
  nowMs?: number;
}

export interface StorageMaintenanceReport {
  removedStaleRooms: number;
  removedAbandonedRoomIds: string[];
  removedExpiredMatches: number;
  removedExpiredSessions: number;
  removedDormantGuests: number;
  trimmedOverflowCommandLogs: number;
  dbSizeBytes: number;
  walSizeBytes: number;
}

export interface StorageStats {
  dbSizeBytes: number;
  walSizeBytes: number;
  activeRooms: number;
  matches: number;
  commandLogs: number;
  users: number;
  registeredAccounts: number;
  sessions: number;
}

export function normalizeAccountId(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * 零配置 SQLite (WAL) 单文件持久化层。
 * 使用 Node 22+ 原生 `node:sqlite`，支持 `:memory:` 内存测试库与 `./data/seasons.db` 文件库。
 * 内置轻账号身份、持久化排行榜统计与有界存储维护（默认保留 10 天内已完成对局记录）。
 */
export class SeasonsDatabase {
  private readonly db: DatabaseSync;

  constructor(public readonly dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.configurePragmas();
    this.migrate();
  }

  private configurePragmas(): void {
    if (this.dbPath !== ':memory:') {
      const pageCountRow = this.db.prepare('PRAGMA page_count;').get() as
        | { page_count?: number }
        | undefined;
      if ((pageCountRow?.page_count ?? 0) === 0) {
        this.db.exec('PRAGMA auto_vacuum = INCREMENTAL;');
      }
      this.db.exec('PRAGMA journal_mode = WAL;');
    }
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL,
        avatar_url TEXT,
        account_id TEXT,
        account_id_lower TEXT,
        elo_rating INTEGER NOT NULL DEFAULT 1000,
        games_played INTEGER NOT NULL DEFAULT 0,
        wins INTEGER NOT NULL DEFAULT 0,
        total_prestige INTEGER NOT NULL DEFAULT 0,
        highest_prestige INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        last_active_at INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        active_room_id TEXT,
        expires_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS active_rooms (
        room_id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL UNIQUE,
        host_id TEXT NOT NULL,
        status TEXT NOT NULL,
        password_hash TEXT,
        config_json TEXT NOT NULL,
        state_version INTEGER NOT NULL DEFAULT 0,
        state_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY,
        room_code TEXT NOT NULL,
        mode TEXT NOT NULL,
        difficulty TEXT NOT NULL,
        player_count INTEGER NOT NULL,
        rng_seed INTEGER NOT NULL,
        config_json TEXT NOT NULL,
        status TEXT NOT NULL,
        winner_id TEXT,
        started_at INTEGER NOT NULL,
        finished_at INTEGER
      );

      CREATE TABLE IF NOT EXISTS match_players (
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL,
        seat_index INTEGER NOT NULL,
        color TEXT NOT NULL,
        final_prestige INTEGER NOT NULL,
        crystals INTEGER NOT NULL,
        cards_in_play_count INTEGER NOT NULL,
        hand_penalty INTEGER NOT NULL,
        bonus_penalty INTEGER NOT NULL,
        rank INTEGER NOT NULL,
        PRIMARY KEY (match_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS match_command_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
        seq_no INTEGER NOT NULL,
        player_id TEXT NOT NULL,
        command_type TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
      CREATE INDEX IF NOT EXISTS idx_active_rooms_status ON active_rooms(status);
      CREATE INDEX IF NOT EXISTS idx_matches_status_finished ON matches(status, finished_at);
      CREATE INDEX IF NOT EXISTS idx_match_logs_match_seq ON match_command_logs(match_id, seq_no);
    `);

    this.migrateUsersTableColumns();
  }

  private migrateUsersTableColumns(): void {
    const cols = this.db.prepare('PRAGMA table_info(users);').all() as Array<{ name: string }>;
    const existing = new Set(cols.map((c) => c.name));

    const addColumnIfMissing = (name: string, definition: string) => {
      if (!existing.has(name)) {
        this.db.exec(`ALTER TABLE users ADD COLUMN ${name} ${definition};`);
        existing.add(name);
      }
    };

    addColumnIfMissing('account_id', 'TEXT');
    addColumnIfMissing('account_id_lower', 'TEXT');
    addColumnIfMissing('games_played', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing('wins', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing('total_prestige', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing('highest_prestige', 'INTEGER NOT NULL DEFAULT 0');
    addColumnIfMissing('last_active_at', 'INTEGER NOT NULL DEFAULT 0');

    this.db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_users_account_id_lower
        ON users(account_id_lower)
        WHERE account_id_lower IS NOT NULL;
      CREATE INDEX IF NOT EXISTS idx_users_leaderboard
        ON users(games_played, elo_rating DESC, wins DESC);
      UPDATE users SET last_active_at = created_at WHERE last_active_at = 0;
    `);

    // 若从老版本数据库升级，自动回填已有已完成对局的玩家统计（仅针对尚无统计的行）
    this.db.exec(`
      UPDATE users
      SET
        games_played = COALESCE((
          SELECT COUNT(*)
          FROM match_players mp
          JOIN matches m ON m.id = mp.match_id
          WHERE mp.user_id = users.id AND m.status = 'FINISHED'
        ), 0),
        wins = COALESCE((
          SELECT SUM(CASE WHEN mp.rank = 1 THEN 1 ELSE 0 END)
          FROM match_players mp
          JOIN matches m ON m.id = mp.match_id
          WHERE mp.user_id = users.id AND m.status = 'FINISHED'
        ), 0),
        total_prestige = COALESCE((
          SELECT SUM(mp.final_prestige)
          FROM match_players mp
          JOIN matches m ON m.id = mp.match_id
          WHERE mp.user_id = users.id AND m.status = 'FINISHED'
        ), 0),
        highest_prestige = COALESCE((
          SELECT MAX(mp.final_prestige)
          FROM match_players mp
          JOIN matches m ON m.id = mp.match_id
          WHERE mp.user_id = users.id AND m.status = 'FINISHED'
        ), 0)
      WHERE games_played = 0
        AND EXISTS (
          SELECT 1
          FROM match_players mp
          JOIN matches m ON m.id = mp.match_id
          WHERE mp.user_id = users.id AND m.status = 'FINISHED'
        );
    `);
  }

  /**
   * 原子事务包装器（确保房间快照与指令日志在同一事务提交）。
   */
  runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK;');
      throw err;
    }
  }

  upsertUser(user: {
    id: string;
    username: string;
    avatarUrl?: string | null;
    accountId?: string | null;
    createdAt?: number;
    lastActiveAt?: number;
  }): void {
    const now = user.lastActiveAt ?? user.createdAt ?? Date.now();
    const cleanAccountId = user.accountId?.trim() || null;
    const lowerAccountId = cleanAccountId ? normalizeAccountId(cleanAccountId) : null;
    this.db
      .prepare(
        `INSERT INTO users (id, username, avatar_url, account_id, account_id_lower, created_at, last_active_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           username = excluded.username,
           avatar_url = COALESCE(excluded.avatar_url, users.avatar_url),
           account_id = COALESCE(users.account_id, excluded.account_id),
           account_id_lower = COALESCE(users.account_id_lower, excluded.account_id_lower),
           last_active_at = excluded.last_active_at`,
      )
      .run(
        user.id,
        user.username,
        user.avatarUrl ?? null,
        cleanAccountId,
        lowerAccountId,
        user.createdAt ?? now,
        now,
      );
  }

  bindAccountToUser(
    userId: string,
    accountId: string,
    username?: string,
    nowMs = Date.now(),
  ): UserRow | undefined {
    const clean = accountId.trim();
    const lower = normalizeAccountId(clean);
    if (username && username.trim()) {
      this.db
        .prepare(
          `UPDATE users
           SET account_id = ?, account_id_lower = ?, username = ?, last_active_at = ?
           WHERE id = ?`,
        )
        .run(clean, lower, username.trim(), nowMs, userId);
    } else {
      this.db
        .prepare(
          `UPDATE users
           SET account_id = ?, account_id_lower = ?, last_active_at = ?
           WHERE id = ?`,
        )
        .run(clean, lower, nowMs, userId);
    }
    return this.getUser(userId);
  }

  touchUserActivity(userId: string, nowMs = Date.now()): void {
    this.db.prepare('UPDATE users SET last_active_at = ? WHERE id = ?').run(nowMs, userId);
  }

  getUser(userId: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  }

  getUserByAccountId(accountId: string): UserRow | undefined {
    const lower = normalizeAccountId(accountId);
    if (!lower) return undefined;
    return this.db
      .prepare('SELECT * FROM users WHERE account_id_lower = ?')
      .get(lower) as UserRow | undefined;
  }

  getLeaderboard(limit = 20): LeaderboardRecord[] {
    const capped = Math.min(100, Math.max(1, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, username, account_id, elo_rating, games_played, wins, total_prestige, highest_prestige
         FROM users
         WHERE account_id IS NOT NULL AND games_played > 0
         ORDER BY elo_rating DESC, wins DESC, games_played DESC, highest_prestige DESC, id ASC
         LIMIT ?`,
      )
      .all(capped) as unknown as Array<{
      id: string;
      username: string;
      account_id: string | null;
      elo_rating: number;
      games_played: number;
      wins: number;
      total_prestige: number;
      highest_prestige: number;
    }>;

    return rows.map((row) => ({
      playerId: row.id,
      nickname: row.username,
      isAccount: row.account_id !== null,
      eloRating: row.elo_rating,
      gamesPlayed: row.games_played,
      wins: row.wins,
      winRate:
        row.games_played > 0 ? Math.round((row.wins / row.games_played) * 1000) / 10 : 0,
      avgPrestige:
        row.games_played > 0 ? Math.round(row.total_prestige / row.games_played) : 0,
      highestPrestige: row.highest_prestige,
    }));
  }

  saveSession(session: SessionRow): void {
    this.db
      .prepare(
        `INSERT INTO sessions (token, user_id, active_room_id, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(token) DO UPDATE SET active_room_id = excluded.active_room_id, expires_at = excluded.expires_at`,
      )
      .run(session.token, session.user_id, session.active_room_id, session.expires_at);
  }

  /**
   * 替换指定用户的持久化会话，确保每个轻账号在 sessions 表中仅保留最新 1 条有效记录。
   */
  replaceUserSession(session: SessionRow): void {
    this.runInTransaction(() => {
      this.db
        .prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?')
        .run(session.user_id, session.token);
      this.saveSession(session);
    });
  }

  updateSessionActiveRoom(userId: string, activeRoomId: string | null): void {
    this.db
      .prepare('UPDATE sessions SET active_room_id = ? WHERE user_id = ?')
      .run(activeRoomId, userId);
  }

  getSession(token: string): SessionRow | undefined {
    return this.db.prepare('SELECT * FROM sessions WHERE token = ?').get(token) as
      | SessionRow
      | undefined;
  }

  upsertActiveRoom(row: ActiveRoomRow): void {
    this.db
      .prepare(
        `INSERT INTO active_rooms (
           room_id, room_code, host_id, status, password_hash,
           config_json, state_version, state_json, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(room_id) DO UPDATE SET
           host_id = excluded.host_id,
           status = excluded.status,
           password_hash = excluded.password_hash,
           config_json = excluded.config_json,
           state_version = excluded.state_version,
           state_json = excluded.state_json,
           updated_at = excluded.updated_at`,
      )
      .run(
        row.room_id,
        row.room_code,
        row.host_id,
        row.status,
        row.password_hash,
        row.config_json,
        row.state_version,
        row.state_json,
        row.updated_at,
      );
  }

  deleteActiveRoom(roomId: string): void {
    this.db.prepare('DELETE FROM active_rooms WHERE room_id = ?').run(roomId);
  }

  loadRecoverableRooms(): ActiveRoomRow[] {
    return this.db
      .prepare(
        `SELECT * FROM active_rooms
         WHERE status IN ('WAITING', 'STARTING', 'IN_GAME', 'PAUSED', 'FINISHED')
         ORDER BY updated_at DESC`,
      )
      .all() as unknown as ActiveRoomRow[];
  }

  cleanupStaleRooms(maxIdleMs: number, nowMs = Date.now()): number {
    const cutoff = nowMs - maxIdleMs;
    const res = this.db
      .prepare(
        `DELETE FROM active_rooms
         WHERE status IN ('WAITING', 'CLOSED', 'ABORTED', 'FINISHED') AND updated_at < ?`,
      )
      .run(cutoff);
    return Number(res.changes);
  }

  /**
   * 方案 1：有界存储维护（保留最近 10 天已完成对局记录 + 清理僵尸房间/过期会话/僵尸访客 + WAL 与空闲页空间回收）。
   * 排行榜统计持久化在 `users` 表中，清理过期对局记录不会清空排行榜。
   */
  runStorageMaintenance(options: StorageMaintenanceOptions = {}): StorageMaintenanceReport {
    const nowMs = options.nowMs ?? Date.now();
    const staleRoomMaxIdleMs = options.staleRoomMaxIdleMs ?? DEFAULT_STALE_ROOM_MAX_IDLE_MS;
    const abandonedGameMaxIdleMs =
      options.abandonedGameMaxIdleMs ?? DEFAULT_ABANDONED_GAME_MAX_IDLE_MS;
    const matchRetentionMs = options.matchRetentionMs ?? DEFAULT_MATCH_RETENTION_MS;
    const guestUserRetentionMs =
      options.guestUserRetentionMs ?? DEFAULT_GUEST_USER_RETENTION_MS;
    const maxDbSizeBytes = options.maxDbSizeBytes ?? DEFAULT_MAX_DB_SIZE_BYTES;

    const staleCutoff = nowMs - staleRoomMaxIdleMs;
    const abandonedCutoff = nowMs - abandonedGameMaxIdleMs;
    const matchCutoff = nowMs - matchRetentionMs;
    const guestCutoff = nowMs - guestUserRetentionMs;

    let removedStaleRooms = 0;
    const removedAbandonedRoomIds: string[] = [];
    let removedExpiredMatches = 0;
    let removedExpiredSessions = 0;
    let removedDormantGuests = 0;
    let trimmedOverflowCommandLogs = 0;

    this.runInTransaction(() => {
      // 1. 清理超时空闲的 WAITING / FINISHED / CLOSED / ABORTED 房间
      const staleRes = this.db
        .prepare(
          `DELETE FROM active_rooms
           WHERE status IN ('WAITING', 'CLOSED', 'ABORTED', 'FINISHED') AND updated_at < ?`,
        )
        .run(staleCutoff);
      removedStaleRooms = Number(staleRes.changes);

      // 2. 清理长时间无活动的僵尸进行中/暂停房间（默认 7 天）
      const abandonedRows = this.db
        .prepare(
          `SELECT room_id FROM active_rooms
           WHERE status IN ('STARTING', 'IN_GAME', 'PAUSED') AND updated_at < ?`,
        )
        .all(abandonedCutoff) as unknown as Array<{ room_id: string }>;
      for (const r of abandonedRows) {
        removedAbandonedRoomIds.push(r.room_id);
      }
      if (removedAbandonedRoomIds.length > 0) {
        this.db
          .prepare(
            `DELETE FROM active_rooms
             WHERE status IN ('STARTING', 'IN_GAME', 'PAUSED') AND updated_at < ?`,
          )
          .run(abandonedCutoff);
      }

      // 3. 清理超出保留期（默认 10 天）的对局记录（级联清理 match_players & match_command_logs）
      const matchRes = this.db
        .prepare(
          `DELETE FROM matches
           WHERE (status = 'FINISHED' AND COALESCE(finished_at, started_at) < ?)
              OR (status != 'FINISHED' AND started_at < ?)`,
        )
        .run(matchCutoff, matchCutoff);
      removedExpiredMatches = Number(matchRes.changes);

      // 4. 清理已过期的 session
      const sessionRes = this.db
        .prepare('DELETE FROM sessions WHERE expires_at < ?')
        .run(nowMs);
      removedExpiredSessions = Number(sessionRes.changes);

      // 5. 清理遗留的匿名游客行（新架构下游客零落库，仅清理老版本遗留且无活跃会话的游客行）
      const guestRes = this.db
        .prepare(
          `DELETE FROM users
           WHERE account_id IS NULL
             AND last_active_at < ?
             AND id NOT IN (SELECT user_id FROM sessions)`,
        )
        .run(guestCutoff);
      removedDormantGuests = Number(guestRes.changes);
    });

    // 6. 回收 WAL 与空闲页空间
    this.reclaimDiskSpace();

    // 7. 体积硬上限熔断保护：若仍超过 maxDbSizeBytes，按时间淘汰最旧的一批指令录像日志
    if (this.dbPath !== ':memory:' && maxDbSizeBytes > 0) {
      for (let round = 0; round < 5; round++) {
        const sizes = this.readFileSizes();
        if (sizes.dbSizeBytes + sizes.walSizeBytes <= maxDbSizeBytes) break;

        const oldestMatches = this.db
          .prepare(
            `SELECT DISTINCT m.id
             FROM matches m
             JOIN match_command_logs l ON l.match_id = m.id
             WHERE m.status = 'FINISHED'
             ORDER BY COALESCE(m.finished_at, m.started_at) ASC
             LIMIT 20`,
          )
          .all() as unknown as Array<{ id: string }>;
        if (oldestMatches.length === 0) break;

        let deletedLogs = 0;
        this.runInTransaction(() => {
          const stmt = this.db.prepare('DELETE FROM match_command_logs WHERE match_id = ?');
          for (const row of oldestMatches) {
            deletedLogs += Number(stmt.run(row.id).changes);
          }
        });
        trimmedOverflowCommandLogs += deletedLogs;
        if (deletedLogs === 0) break;
        this.reclaimDiskSpace();
      }
    }

    const sizes = this.readFileSizes();
    return {
      removedStaleRooms,
      removedAbandonedRoomIds,
      removedExpiredMatches,
      removedExpiredSessions,
      removedDormantGuests,
      trimmedOverflowCommandLogs,
      dbSizeBytes: sizes.dbSizeBytes,
      walSizeBytes: sizes.walSizeBytes,
    };
  }

  reclaimDiskSpace(): void {
    if (this.dbPath === ':memory:') return;
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore if checkpoint is momentarily busy
    }
    try {
      const av = this.db.prepare('PRAGMA auto_vacuum;').get() as
        | { auto_vacuum?: number }
        | undefined;
      if (av?.auto_vacuum === 2) {
        this.db.exec('PRAGMA incremental_vacuum(200);');
      }
    } catch {
      // ignore incremental vacuum errors
    }
  }

  private readFileSizes(): { dbSizeBytes: number; walSizeBytes: number } {
    if (this.dbPath === ':memory:') {
      return { dbSizeBytes: 0, walSizeBytes: 0 };
    }
    let dbSizeBytes = 0;
    let walSizeBytes = 0;
    try {
      if (existsSync(this.dbPath)) {
        dbSizeBytes = statSync(this.dbPath).size;
      }
      const walPath = `${this.dbPath}-wal`;
      if (existsSync(walPath)) {
        walSizeBytes = statSync(walPath).size;
      }
    } catch {
      // ignore fs errors
    }
    return { dbSizeBytes, walSizeBytes };
  }

  getStorageStats(): StorageStats {
    const sizes = this.readFileSizes();
    const count = (sql: string): number => {
      const row = this.db.prepare(sql).get() as { c?: number } | undefined;
      return Number(row?.c ?? 0);
    };
    return {
      dbSizeBytes: sizes.dbSizeBytes,
      walSizeBytes: sizes.walSizeBytes,
      activeRooms: count('SELECT COUNT(*) AS c FROM active_rooms'),
      matches: count('SELECT COUNT(*) AS c FROM matches'),
      commandLogs: count('SELECT COUNT(*) AS c FROM match_command_logs'),
      users: count('SELECT COUNT(*) AS c FROM users'),
      registeredAccounts: count('SELECT COUNT(*) AS c FROM users WHERE account_id IS NOT NULL'),
      sessions: count('SELECT COUNT(*) AS c FROM sessions'),
    };
  }

  createMatch(row: MatchRow): void {
    this.db
      .prepare(
        `INSERT INTO matches (
           id, room_code, mode, difficulty, player_count,
           rng_seed, config_json, status, winner_id, started_at, finished_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        row.id,
        row.room_code,
        row.mode,
        row.difficulty,
        row.player_count,
        row.rng_seed,
        row.config_json,
        row.status,
        row.winner_id,
        row.started_at,
        row.finished_at,
      );
  }

  appendMatchCommandLog(entry: {
    matchId: string;
    seqNo: number;
    playerId: string;
    commandType: string;
    payloadJson: string;
    createdAt?: number;
  }): void {
    this.db
      .prepare(
        `INSERT INTO match_command_logs (match_id, seq_no, player_id, command_type, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        entry.matchId,
        entry.seqNo,
        entry.playerId,
        entry.commandType,
        entry.payloadJson,
        entry.createdAt ?? Date.now(),
      );
  }

  truncateMatchCommandLogsAfter(matchId: string, maxSeqNo: number): void {
    this.db
      .prepare('DELETE FROM match_command_logs WHERE match_id = ? AND seq_no > ?')
      .run(matchId, maxSeqNo);
  }

  finishMatch(
    matchId: string,
    winnerId: string | null,
    finishedAt: number,
    players: MatchPlayerRow[],
  ): void {
    const existingMatch = this.getMatch(matchId);
    const alreadyFinished = existingMatch?.status === 'FINISHED';

    this.db
      .prepare('UPDATE matches SET status = ?, winner_id = ?, finished_at = ? WHERE id = ?')
      .run('FINISHED', winnerId, finishedAt, matchId);

    const stmt = this.db.prepare(
      `INSERT INTO match_players (
         match_id, user_id, seat_index, color, final_prestige,
         crystals, cards_in_play_count, hand_penalty, bonus_penalty, rank
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(match_id, user_id) DO UPDATE SET
         final_prestige = excluded.final_prestige,
         crystals = excluded.crystals,
         cards_in_play_count = excluded.cards_in_play_count,
         hand_penalty = excluded.hand_penalty,
         bonus_penalty = excluded.bonus_penalty,
         rank = excluded.rank`,
    );

    for (const p of players) {
      stmt.run(
        p.match_id,
        p.user_id,
        p.seat_index,
        p.color,
        p.final_prestige,
        p.crystals,
        p.cards_in_play_count,
        p.hand_penalty,
        p.bonus_penalty,
        p.rank,
      );
    }

    if (!alreadyFinished && players.length > 0) {
      this.applyLeaderboardStatsForMatch(players, finishedAt);
    }
  }

  private applyLeaderboardStatsForMatch(players: MatchPlayerRow[], finishedAt: number): void {
    const userById = new Map<string, UserRow>();
    for (const p of players) {
      if (p.user_id.startsWith('bot_') || p.user_id.startsWith('gst_')) continue;
      const u = this.getUser(p.user_id);
      if (u && u.account_id !== null) {
        userById.set(p.user_id, u);
      }
    }
    if (userById.size === 0) return;

    const totalPlayers = players.length;
    const denom = Math.max(1, totalPlayers - 1);

    const updateStmt = this.db.prepare(
      `UPDATE users
       SET
         elo_rating = ?,
         games_played = games_played + 1,
         wins = wins + ?,
         total_prestige = total_prestige + ?,
         highest_prestige = CASE WHEN games_played = 0 THEN ? ELSE MAX(highest_prestige, ?) END,
         last_active_at = ?
       WHERE id = ?`,
    );

    for (const p of players) {
      const user = userById.get(p.user_id);
      if (!user) continue;

      let eloDelta = 0;
      for (const opp of players) {
        if (opp.user_id === p.user_id) continue;
        const oppUser = userById.get(opp.user_id);
        const oppRating = oppUser ? oppUser.elo_rating : 1000;
        const kFactor = (oppUser ? 24 : 10) / denom;
        const expected = 1 / (1 + 10 ** ((oppRating - user.elo_rating) / 400));
        const actual = p.rank < opp.rank ? 1 : p.rank === opp.rank ? 0.5 : 0;
        eloDelta += kFactor * (actual - expected);
      }

      const nextElo = Math.max(100, Math.round(user.elo_rating + eloDelta));
      const winInc = p.rank === 1 ? 1 : 0;
      updateStmt.run(
        nextElo,
        winInc,
        p.final_prestige,
        p.final_prestige,
        p.final_prestige,
        finishedAt,
        p.user_id,
      );
    }
  }

  getMatch(matchId: string): MatchRow | undefined {
    return this.db.prepare('SELECT * FROM matches WHERE id = ?').get(matchId) as
      | MatchRow
      | undefined;
  }

  listRecentMatches(limit = 20): MatchRow[] {
    return this.db
      .prepare('SELECT * FROM matches ORDER BY started_at DESC LIMIT ?')
      .all(limit) as unknown as MatchRow[];
  }

  getMatchPlayers(matchId: string): MatchPlayerRow[] {
    return this.db
      .prepare('SELECT * FROM match_players WHERE match_id = ? ORDER BY rank ASC, seat_index ASC')
      .all(matchId) as unknown as MatchPlayerRow[];
  }

  getMatchCommandLogs(matchId: string): MatchCommandLogRow[] {
    return this.db
      .prepare('SELECT * FROM match_command_logs WHERE match_id = ? ORDER BY seq_no ASC, id ASC')
      .all(matchId) as unknown as MatchCommandLogRow[];
  }

  getJournalMode(): string {
    const row = this.db.prepare('PRAGMA journal_mode;').get() as
      | { journal_mode?: string }
      | undefined;
    return row?.journal_mode ?? '';
  }

  close(): void {
    this.db.close();
  }
}

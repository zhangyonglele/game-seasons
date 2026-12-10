import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { RoomStatus } from '@seasons/protocol';

export interface UserRow {
  id: string;
  username: string;
  avatar_url: string | null;
  elo_rating: number;
  created_at: number;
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

/**
 * 零配置 SQLite (WAL) 单文件持久化层。
 * 使用 Node 22+ 原生 `node:sqlite`，支持 `:memory:` 内存测试库与 `./data/seasons.db` 文件库。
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
        elo_rating INTEGER NOT NULL DEFAULT 1000,
        created_at INTEGER NOT NULL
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
      CREATE INDEX IF NOT EXISTS idx_active_rooms_status ON active_rooms(status);
      CREATE INDEX IF NOT EXISTS idx_match_logs_match_seq ON match_command_logs(match_id, seq_no);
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

  upsertUser(user: { id: string; username: string; avatarUrl?: string | null; createdAt?: number }): void {
    this.db
      .prepare(
        `INSERT INTO users (id, username, avatar_url, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET username = excluded.username, avatar_url = excluded.avatar_url`,
      )
      .run(user.id, user.username, user.avatarUrl ?? null, user.createdAt ?? Date.now());
  }

  getUser(userId: string): UserRow | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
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

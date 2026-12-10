import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { SeasonsDatabase } from './db/database';
import { RoomManager, type RoomManagerOptions } from './room/roomManager';
import { attachWebSocketServer } from './ws/wsTransport';

export interface SeasonsServerOptions {
  port?: number;
  host?: string;
  dbPath?: string;
  sessionSecret?: string;
  disconnectGraceMs?: number;
  clockTickIntervalMs?: number;
  disableBackgroundTimers?: boolean;
  commandRateLimit?: { capacity: number; refillPerSec: number };
}

export interface SeasonsServerInstance {
  readonly db: SeasonsDatabase;
  readonly roomManager: RoomManager;
  readonly httpServer: Server;
  start(): Promise<{ host: string; port: number; httpUrl: string; wsUrl: string }>;
  stop(): Promise<void>;
}

function sendJson(res: ServerResponse, statusCode: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(payload);
}

export function createSeasonsServer(options: SeasonsServerOptions = {}): SeasonsServerInstance {
  const host = options.host ?? '127.0.0.1';
  const requestedPort = options.port ?? 3001;
  const dbPath = options.dbPath ?? './data/seasons.db';

  const db = new SeasonsDatabase(dbPath);
  const managerOpts: RoomManagerOptions = {
    db,
    sessionSecret: options.sessionSecret,
    disconnectGraceMs: options.disconnectGraceMs,
    clockTickIntervalMs: options.clockTickIntervalMs,
    disableBackgroundTimers: options.disableBackgroundTimers,
    commandRateLimit: options.commandRateLimit,
  };
  const roomManager = new RoomManager(managerOpts);

  const handleHttpRequest = (req: IncomingMessage, res: ServerResponse): void => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
      });
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${host}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/health') {
      sendJson(res, 200, {
        ok: true,
        rooms: roomManager.getRoomCount(),
        onlinePlayers: roomManager.getOnlinePlayerCount(),
        dbPath: db.dbPath,
        journalMode: db.getJournalMode(),
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/lobby') {
      sendJson(res, 200, {
        ok: true,
        ...roomManager.getLobbySnapshot(),
      });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/rooms') {
      sendJson(res, 200, {
        ok: true,
        rooms: roomManager.getLobbySnapshot().rooms,
      });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/api/rooms/')) {
      const code = pathname.slice('/api/rooms/'.length).trim();
      const snapshot = roomManager.getRoomPublicSnapshotByCode(code);
      if (!snapshot) {
        sendJson(res, 404, { ok: false, errorCode: 'ROOM_NOT_FOUND', message: 'Room not found' });
        return;
      }
      sendJson(res, 200, { ok: true, room: snapshot });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/matches') {
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 20) || 20));
      const matches = db.listRecentMatches(limit);
      sendJson(res, 200, { ok: true, matches });
      return;
    }

    if (req.method === 'GET' && pathname.startsWith('/api/matches/') && pathname.endsWith('/replay')) {
      const matchId = pathname.slice('/api/matches/'.length, -'/replay'.length);
      const match = db.getMatch(matchId);
      if (!match) {
        sendJson(res, 404, { ok: false, errorCode: 'MATCH_NOT_FOUND', message: 'Match not found' });
        return;
      }
      // 防泄密：仅允许下载已完结对局的完整录像（避免进行中对局泄露 rng_seed 与对手指令）
      if (match.status !== 'FINISHED') {
        sendJson(res, 403, {
          ok: false,
          errorCode: 'MATCH_NOT_FINISHED',
          message: 'Replay is only available after the match has finished',
        });
        return;
      }
      const players = db.getMatchPlayers(matchId);
      const commands = db.getMatchCommandLogs(matchId).map((row) => ({
        seqNo: row.seq_no,
        playerId: row.player_id,
        command: JSON.parse(row.payload_json),
        createdAt: row.created_at,
      }));
      sendJson(res, 200, {
        ok: true,
        replay: {
          match,
          players,
          commands,
        },
      });
      return;
    }

    sendJson(res, 404, { ok: false, errorCode: 'NOT_FOUND', message: 'Endpoint not found' });
  };

  const httpServer = createServer(handleHttpRequest);
  const wsServer = attachWebSocketServer(httpServer, '/ws', (conn) => {
    roomManager.handleConnection(conn);
  });

  return {
    db,
    roomManager,
    httpServer,
    start: () =>
      new Promise((resolve, reject) => {
        httpServer.on('error', reject);
        httpServer.listen(requestedPort, host, () => {
          const addr = httpServer.address();
          const boundPort =
            addr && typeof addr === 'object' ? addr.port : requestedPort;
          const httpUrl = `http://${host}:${boundPort}`;
          const wsUrl = `ws://${host}:${boundPort}/ws`;
          resolve({ host, port: boundPort, httpUrl, wsUrl });
        });
      }),
    stop: () =>
      new Promise((resolve) => {
        roomManager.dispose();
        wsServer.closeAll();
        httpServer.close(() => {
          db.close();
          resolve();
        });
      }),
  };
}

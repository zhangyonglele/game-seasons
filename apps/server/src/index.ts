import { resolve } from 'node:path';
import { DEFAULT_SESSION_TTL_DAYS } from './db/database';
import { createSeasonsServer } from './server';

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = process.env.DB_PATH ?? resolve(process.cwd(), 'data/seasons.db');
const staticDir = process.env.STATIC_DIR || undefined;
const sessionSecret = process.env.SESSION_SECRET ?? 'seasons-local-dev-secret';
const sessionTtlDays = Math.max(
  1,
  Number(process.env.SESSION_TTL_DAYS ?? DEFAULT_SESSION_TTL_DAYS) || DEFAULT_SESSION_TTL_DAYS,
);
const matchRetentionDays = Math.max(1, Number(process.env.MATCH_RETENTION_DAYS ?? 10) || 10);
const maxDbSizeMb = Math.max(10, Number(process.env.MAX_DB_SIZE_MB ?? 200) || 200);

const server = createSeasonsServer({
  port,
  host,
  dbPath,
  staticDir,
  sessionSecret,
  sessionTtlMs: sessionTtlDays * 24 * 3600 * 1000,
  matchRetentionMs: matchRetentionDays * 24 * 3600 * 1000,
  maxDbSizeBytes: maxDbSizeMb * 1024 * 1024,
});

server
  .start()
  .then((info) => {
    console.log(
      `[seasons-server] Authoritative server listening on ${info.httpUrl} (WS: ${info.wsUrl}, SQLite: ${dbPath})`,
    );
  })
  .catch((err) => {
    console.error('[seasons-server] Failed to start:', err);
    process.exit(1);
  });

const shutdown = () => {
  server.stop().then(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

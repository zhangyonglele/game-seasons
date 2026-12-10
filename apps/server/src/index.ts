import { resolve } from 'node:path';
import { createSeasonsServer } from './server';

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? '127.0.0.1';
const dbPath = process.env.DB_PATH ?? resolve(process.cwd(), 'data/seasons.db');
const staticDir = process.env.STATIC_DIR || undefined;
const sessionSecret = process.env.SESSION_SECRET ?? 'seasons-local-dev-secret';

const server = createSeasonsServer({
  port,
  host,
  dbPath,
  staticDir,
  sessionSecret,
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

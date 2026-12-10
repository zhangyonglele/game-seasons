import { spawn } from 'node:child_process';

const children = [];

function launch(name, command, args) {
  const proc = spawn(command, args, {
    stdio: 'inherit',
    env: process.env,
    shell: process.platform === 'win32',
  });
  proc.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[dev] ${name} exited with code ${code}`);
    }
  });
  children.push(proc);
  return proc;
}

console.log('[seasons] Launching authoritative server (3001) + Vite web client (5173)...');
launch('server', 'npm', ['run', 'dev', '--workspace=@seasons/server']);
launch('web', 'npm', ['run', 'dev', '--workspace=@seasons/web']);

function shutdown() {
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

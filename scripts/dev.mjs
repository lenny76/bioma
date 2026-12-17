// Dev: avvia il server di simulazione (porta 3000) e il client Vite (porta 5173).
// Uso: npm run dev  ->  apri http://localhost:5173 (HMR; /ws proxy -> server).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));   // scripts/
const root = path.dirname(here);                              // root del progetto
const procs = [];

function run(name, cmd, args) {
  const p = spawn(cmd, args, { cwd: root, stdio: 'inherit' });
  procs.push(p);
  p.on('exit', (code) => {
    console.log(`[${name}] exited ${code}`);
    shutdown();
  });
}

function shutdown() {
  for (const p of procs) { try { p.kill(); } catch {} }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

run('server', process.execPath, ['server/index.js']);
run('vite', process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js')]);
console.log('Bioma: server su :3000, client Vite su :5173 — apri http://localhost:5173');
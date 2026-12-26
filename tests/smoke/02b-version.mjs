import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
/* ---------- 2b. versione build (js/version.js — generata da scripts/set-version.mjs) ---------- */
console.log('versione build');
const { VERSION } = await import(pathToFileURL(path.join(root, 'js/version.js')).href);
ok('VERSION: timestamp build AAAA.MM.GG.HH.mm', () => {
  assert.match(VERSION, /^\d{4}\.\d{2}\.\d{2}\.\d{2}\.\d{2}$/);
});


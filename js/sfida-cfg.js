// Sfida: override della CFG per scenario (modulo puro, nessun DOM).
// I valori VERGINI di tutti i percorsi sovrascrivibili sono catturati al
// caricamento del modulo, prima di ogni run: il ripristino torna sempre ai
// default di equilibrio, mai agli override dello scenario precedente.
import { CFG } from './config.js';

/* ---------- percorso CFG: 'a.b[0].c' -> lettura/scrittura ---------- */
export function pathGet(obj, path) {
  let cur = obj;
  for (const part of path.replace(/\[(\d+)\]/g, '.$1').split('.')) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}
export function pathSet(obj, path, value) {
  const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]];
  cur[parts[parts.length - 1]] = value;
}

const VIRGIN_PATHS = ['foodPerSec', 'maxFood', 'respawnPreyRate', 'respawnDecRate',
  'respawnScavRate', 'respawnPredRate', 'fire.chance', 'disease.chance', 'caps.prey',
  'weather.weights[0].drought', 'weather.weights[1].drought',
  'weather.weights[2].drought', 'weather.weights[3].drought'];
const VIRGIN = {};
for (const p of VIRGIN_PATHS) VIRGIN[p] = pathGet(CFG, p);

export function restoreDefaults() {
  for (const [p, v] of Object.entries(VIRGIN)) pathSet(CFG, p, v);
}
export function applyOverrides(ov) {
  for (const { path, value } of ov) pathSet(CFG, path, value);
}

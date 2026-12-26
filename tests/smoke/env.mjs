// Ambiente condiviso dei test smoke: finto localStorage PRIMA di importare
// config.js (legge il seed all'avvio), poi seed fisso 4242 + initTerrain.
// Lo stato del mondo e' condiviso tra le sezioni (girano in sequenza nello
// stesso processo, come il vecchio file unico).
import assert from 'node:assert';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// finto localStorage PRIMA di importare config.js (legge il seed all'avvio)
const mem = new Map();
globalThis.localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  clear: () => mem.clear(),
};

// tests/smoke/env.mjs -> root del progetto (due livelli su)
export const root = path.dirname(path.dirname(fileURLToPath(new URL('.', import.meta.url))));
export const imp = rel => import(pathToFileURL(path.join(root, rel)).href);
export { assert, path, pathToFileURL };

export const cfg = await imp('js/config.js');
// mondo procedurale deterministico per i test: seed fisso + initTerrain (fase 1:
// il terreno è funzione pura del seed — ogni setSeed del mondo va accompagnato)
cfg.setSeed(4242);
export const terrain = await imp('js/terrain.js');
terrain.initTerrain(4242);

// Sfida: progressione per-browser (sblozzi + record) in localStorage.
// Key separata dal save del mondo (bioma3d.save.v1): la progressione non tocca
// la sandbox. Load difensivo: dato corrotto/assente -> progressione vuota.
import { scenarioById } from './scenarios.js';

const PROG_KEY = 'bioma3d.sfida.v1';

export function loadProgress() {
  const def = { passed: [], best: {} };
  try {
    const raw = typeof localStorage !== 'undefined' && localStorage.getItem(PROG_KEY);
    if (!raw) return def;
    const p = JSON.parse(raw) || {};
    const passed = Array.isArray(p.passed) ? p.passed.filter(id => scenarioById(id)) : [];
    const best = p.best && typeof p.best === 'object' && !Array.isArray(p.best) ? p.best : {};
    return { passed, best };
  } catch { return def; }
}
export function saveProgress(progress) {
  try { localStorage.setItem(PROG_KEY, JSON.stringify(progress)); } catch { /* quota/privato */ }
}

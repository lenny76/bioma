// Coda di eventi visivi prodotti dal modello e drenata dalla view.
// Nessuna dipendenza three.js: il modello (sim) resta headless e testabile.
export const fxQueue = [];
export function pushFx(type, data = {}) {
  fxQueue.push({ type, ...data });
}

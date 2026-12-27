// Coda di eventi visivi prodotti dal modello e drenata dalla view.
// Nessuna dipendenza three.js: il modello (sim) resta headless e testabile.
// #28: cap difensivo — se la view è lenta/assente la coda non cresce
// all'infinito: oltre il cap si scarta la voce più vecchia (FIFO).
export const fxQueue = [];
export const FX_CAP = 160;
export function pushFx(type, data = {}) {
  if (fxQueue.length >= FX_CAP) fxQueue.shift();
  fxQueue.push({ type, ...data });
}

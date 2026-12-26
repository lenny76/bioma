// Harness minimale dei test smoke: `ok(nome, fn)` esegue il test sincrono,
// stampa l'esito e conta i passaggi. Condiviso tra le sezioni in tests/smoke/.
let pass = 0;
export function ok(name, fn) {
  try { fn(); console.log('  ok - ' + name); pass++; }
  catch (e) { console.error('  FAIL - ' + name + ': ' + e.message); process.exitCode = 1; }
}
export function getPass() { return pass; }

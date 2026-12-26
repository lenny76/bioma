import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
/* ---------- 2. config.js RNG deterministico ---------- */
console.log('config.js RNG');
// mondo procedurale deterministico per i test: seed fisso + initTerrain (fase 1:
// il terreno è funzione pura del seed — ogni setSeed del mondo va accompagnato)
ok('stesso seed -> stessa sequenza', () => {
  cfg.setSeed(12345);
  const s1 = Array.from({ length: 50 }, () => cfg.rng());
  cfg.setSeed(12345);
  const s2 = Array.from({ length: 50 }, () => cfg.rng());
  assert.deepStrictEqual(s1, s2);
  assert.notDeepStrictEqual(s1, Array.from({ length: 50 }, () => cfg.rng()));
});
ok('getSeed/setSeed coerenti', () => {
  cfg.setSeed(777);
  assert.strictEqual(cfg.getSeed(), 777);
});
ok('stato RNG serializzabile: il flusso riprende dopo il ripristino', () => {
  cfg.setSeed(31337);
  cfg.rng(); cfg.rng();
  const st = cfg.getRngState();
  const a = cfg.rng(), b = cfg.rng();
  cfg.setSeed(999); cfg.rng();            // flusso disturbato
  cfg.setRngState(st);
  assert.strictEqual(cfg.rng(), a);
  assert.strictEqual(cfg.rng(), b);
});

ok('urlSeed: URL con ?seed= -> seed estratto', () => {
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=42'), 42);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=42&x=1'), 42);
  assert.strictEqual(cfg.urlSeed('http://example.com/?x=1&seed=123456'), 123456);
});
ok('urlSeed: valori non validi -> 0', () => {
  assert.strictEqual(cfg.urlSeed('http://example.com/'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=0'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=abc'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=-1'), 0);
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=4294967296'), 0);
  assert.strictEqual(cfg.urlSeed(''), 0);
});
ok('urlSeed: uint32 max accettato', () => {
  assert.strictEqual(cfg.urlSeed('http://example.com/?seed=4294967295'), 4294967295);
});


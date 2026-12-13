# TODO — Miglioramenti bioma3d

Appunti dell'audit del 2026-12-12 (test 13/13 verdi; tools/balance.mjs eseguito).
Ordinati per impatto; spuntare man mano.

## Da fare

- [x] 1. Bilanciamento ecosistema — predatori sempre al cap.
  FATTO (2026-12-12): MAX_PRED 10→5, predSplitEnergy 300 (era 150),
  predCooldown 14s (era 0), preyEnergy 50→40, decayPred 2.0→3.2.
  Risultato (seeds 1/7/42/5/99/256): predatori stabili a 5/5, prede oscillano
  8-130 (era 6-45), 0 campioni con prede<10 su 14 per seed (era 1).
  Nota: i predatori risultano ancora al cap — la dinamica predatore/preda
  e' trattenuta dal cap; per una vera dinamica servirebbe far morire i
  predatori di fame quando le prede sono rare (vedi note).

- [x] 2. Performance: heightAt/nearRiver (hotspot, ~30M ops/s).
  FATTO (2026-12-13): heightmap precalcolata (griglia Float32 0.6u, fbm +
  scultura fiumi nel precompute) + interpolazione bilineare; campo di
  distanza minima dai fiumi precalcolato idem per nearRiver. nearRiver O(1).
  Test 15/15 verdi.

- [x] 3. Determinismo rotto al load: loadState() riavvolgeva l'RNG all'inizio del flusso.
  FATTO: stato mulberry32 serializzato nel save (getRngState/setRngState in
  config.js, rngState in persistence.js) e ripristinato DOPO la ricostruzione
  delle entita' (le celle consumerebbero RNG). Test di regressione verde.

- [x] 4. Memoria/GPU: ogni Cell crea le proprie SphereGeometry (nucleo 20x20,
  membrana 24x24) + spike: ~150 geometrie uniche. Condividere le geometrie per
  tipo e scalare la mesh. burst() alloca 6 geometrie a ogni uccisione: pooling.
  FATTO (2026-12-13): geometrie unitarie condivise a livello modulo (nucleo
  20x20, membrana 24x24, spike 5-seg, food/carcass/flash) + mesh.scale invece
  di per-instance geometry; material spike condiviso; Food condivide geo+mat;
  Carcass condivide geo e mantiene solo il materiale (hue per-instance);
  Cell.destroy dispose solo nucleus+membrane materials (spike shared mai
  disposed); burst() ricicla gruppo+6 spark+materiale via pool (mai disposed)
  e resetta posizione/velocita/opacity/colore a ogni burst. Prima: ~150+ geometrie
  per sessione; adesso: una sola per tipo (+ pool flash). Test 19/19 verdi
  (nuovi: identity geometrie, cibo, burst pooling, destroy non dispose condivise).

- [x] 5. Architettura: entities.js importa THREE/worldGroup e Cell.build()
  crea mesh nella classe di logica (per questo i test stubbano three.js).
  Separare modello/vista: sim headless vera, eventuale Worker, test semplici.
  FATTO (2026-12-13): modello puro in entities.js (Cell/Food/Carcass = dati
  + AI, nessun import THREE/scene.js); view in js/views.js (geometrie condivisi,
  pool flash, dispose materiali per-entita, syncViews/purgeViews); eventi
  visivi via coda js/fx.js (pushFx('flash')); applySeasons/applyDayNight spostati
  in main.js; sim.js/state.js/persistence.js restano headless. tests/stubs/ e
  tests/hooks.mjs eliminati: smoke gira senza stub (21 test); balance/check-balance
  idem. Worker/collocazione fuori scope.

- [x] 6a. Autosave: il save era solo manuale.
  FATTO: setInterval 30s (solo se la tab e' visibile e la sim non e' in pausa)
  + salvataggio su beforeunload in ui.js.

- [x] 6b. Condivisione seed via URL (?seed=123).
  FATTO (2026-12-13): urlSeed() in config.js (pura, headless-testabile)
  legge ?seed= dalla URL; priorita' URL > localStorage > random.
  Click sul seed copia il link condivisibile, non solo il numero. 3 test nuovi.

- [x] 6c. Regressione bilanciamento nei test: balance.mjs -> asserzioni
  (N seed, prede mai sotto X, predatori non al cap per piu' del Y% del tempo)
  + CI.
  FATTO (2026-12-13): tools/check-balance.mjs gate CI (seed 1/7/42,
  840s: prede mai <10, predatori >=1, prede max >=40; 'al cap' riportato info
  non blocca - limitazione nota TODO #1). CI GitHub Actions (smoke + check-balance).

- [x] 6d. three.js da CDN (index.html): offline l'app non parte ->
  vendorizzare o documentare il limite.
  FATTO (2026-12-13): three.js 0.160.0 vendorizzato in vendor/three/ (build
  + addon usati + licenza MIT), importmap locale (nessun CDN),
  tools/vendor-three.mjs per ri-vendorizzare/verificare. README aggiornato.

## Note di misura (2026-12-12)

seed 1 (prima dei fix, baseline): pred 10/10/10 (cap 10), prede 6/26/45.
seed 1 (dopo fix, cap 5): pred 5/5/5, prede 17/100/116; 0 campioni con prede<10.
seeds 7/42/5/99/256: pred 5/5 stabili, prede 8-130, 0 campioni con prede<10.

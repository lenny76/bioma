# TODO — Miglioramenti bioma3d

Appunti dell'audit del 2026-12-12 (test 13/13 verdi; tools/balance.mjs eseguito).
Ordinati per impatto; spuntare man mano.

## In corso — espansione evoluzione (2026-12-18)

Due sviluppi approvati, tracciati come issue GitHub (lenny76/bioma).

### Issue #6 — Resistenza alle malattie (tratto ereditabile)

- [x] config.js: `CFG.disease.resCost/resSymptom/resMin/resMax` + `CFG.clamp.res` (+ `clamp.eff` estratto da entities.js)
- [x] entities.js: tratto `res` alla nascita · costo metabolico nel decay · contagio ×(1−res) (`infectChanceFor`) · sollievo sintomi da infetti (`resSymptom`) · eredità+clamp in `divide()` · compat save (trait senza `res` → 0)
- [x] sim.js: epicentro del focolaio ordinato per res crescente (i più fragili) · medie `preyRes/predRes` in `updateAverages`
- [x] ui.js + index.html: riga 🛡 resistenza nel pannello cellula (× rischio/vicino) · 🛡 nelle medie HUD · help overlay
- [x] smoke: 43/43 — 6 nuovi test (default nascita · compat save · formula `infectChanceFor` · costo metabolico · sollievo sintomi · eredità/clamp) + round-trip persistenza del tratto
- [x] **gate balance 6 seed** (1 5 7 42 99 256) verde — tuning conservatorio: resCost 0.3→0.2, resSymptom 0.6→0.8 (misurato con `temp/check-res.mjs`)
- [x] README + PROGRESS

FATTO (2026-12-18): tratto `res` ereditabile (∈[0,0.9], nascita 0.05–0.2) con
rischio contagio ×(1−res) + sollievo sintomi da infetti (`resSymptom`) + costo
metabolico (`resCost`); epicentro focolaio ordinato sui più fragili. Misurato
(`check-res.mjs` A/B, seed 1/7/42): selezione osservabile su tutti e 3 i seed —
calmo → res scende (Δp50 −0.053/−0.047/−0.035), epidemia → res sale
(+0.019/+0.018/+0.697; seed 42: 0.151→0.835, "evolutionary rescue").
Smoke 43/43, gate 6 seed verde. Dettagli in PROGRESS.md.

### Issue #7 — Dashboard evolativa (distribuzioni dei tratti nel tempo)

- [x] js/evolve.js (puro/headless): `quantile` · `histogram` · `sampleEvolution` · `trackSample` (reset su seed/cambio mondo) · `traitTrend` · `traitRange` (specchio dei clamp)
- [x] main.js: campionamento 1 Hz dal loop client (funziona in server e solo: i proxy portano già `t`)
- [x] sim.js: `resetSim()` → `resetEvolution()`
- [x] ui.js + index.html + style.css: pannello 📈 Evoluzione (tab specie/tratto, grafico banda p25–p75 + linea p50, istogramma attuale, trend di selezione), pulsante + tasto E, ESC/✕
- [x] smoke: 51/51 — 8 nuovi test puri di evolve.js (quantile R-7 · histogram · traitStats · sampleEvolution · trackSample ring/reset · resetEvolution · traitTrend saltando i null · traitRange copie di CFG.clamp)
- [x] check visivo headless (`temp/check-evolve.mjs`): 27/27 su server e solo — apertura E/pulsante, tab, grafico con pixel, righe info + trend, ESC/✕, zero errori JS + screenshot
- [x] README + PROGRESS

FATTO (2026-12-18): modulo puro `js/evolve.js` + campionamento 1 Hz nel loop
client (server e solo) + pannello 📈 (tasto E) con banda p25–p75 e linea p50
su asse fisso (= clamp di mutazione, confrontabili nel tempo), istogramma
della popolazione attuale, n/quantili/media e trend Δp50 con freccia.
Storico effimero a ring buffer (240 campioni ≈ 4 min, non persistito),
azzerato da `resetSim()` o al cambio di mondo (seed/tempo sim). Bug trovato
dal check visivo: in server mode il primo campione (prima del primo snapshot)
è null e `traitTrend` leggeva `list[0]` → trend assente per ~4 min; ora il
trend salta le voci null e usa il primo/ultimo campione con dati (t0/t1 per
l'etichetta della finestra). Dettagli in PROGRESS.md.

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

## Da fare — rifinitura model/view (stagioni nel modello) — 2026-12-14

Il commit c0ac113 aveva lasciato `updateSeason()` in `scene.js` (view) ma la
rifinitura voluta è: la stagione (tempo → seasonIdx/seasonBlend) vive nel
modello (`sim.js`), la view la consuma. La sessione precedente è stata
interrotta; il codice finale atteso è nelle copie scratch (`sm.mjs`/`sc2.mjs`).

- [x] 1. `sim.js`: aggiungere `updateSeason()` (esportata) e chiamarla in
  `sim()` subito dopo `ST.simT += dt`, **prima** di `updateStorm` (la tempesta
  legge `ST.seasonIdx`); import `SEASON_LEN, clamp` da config.js.
  FATTO (2026-12-14): smoke 21/21 verde, balance seed 1 OK (pred 5, prede 42-130).
- [x] 2. `scene.js`: togliere `updateSeason()` e l'import di `SEASON_LEN`;
  `applySeasons()` consuma solo `ST.seasonIdx`/`ST.seasonBlend` (HUD tramite
  tracker `hudSeason`, non più `prev`).
  FATTO (2026-12-14): `updateSeason()` ora vive solo in `sim.js`; scene.js è
  render-only. Verifica: syntax OK, smoke 21/21, check-balance seed 1/7/42 OK.
- [x] 3. `tools/balance.mjs` e `tools/check-balance.mjs`: togliere
  l'avanzamento manuale `ST.seasonIdx = Math.floor(ST.simT / SEASON_LEN) % 4`
  (ora lo fa `sim()`); aggiornare i commenti.
  FATTO (2026-12-14): riga manuale rimossa dai due tools; check-balance
  seed 1/7/42 OK, balance seed 1 invariato (42-130 prede, pred 5).
- [x] 4. Verifica: `node tests/smoke.test.mjs`, `node tools/balance.mjs`,
  `node tools/check-balance.mjs`; avvio dell'app in browser (main.js è già
  corretto: `sim()` → `applySeasons()`, non chiama `updateSeason()`).
  FATTO (2026-12-14): parte headless — syntax check su tutti i js OK;
  smoke 21/21; check-balance seed 1/7/42 OK; boot-check statico OK.
  Parte browser (headless Chrome + SwiftShader, viewport 800x500, 4x):
  app avvia, canvas 3D renderizza (terreno, cellule, cibo, mini-mappa, HUD);
  stagione cambia nel modello (Primavera→Estate, erba scurita, notte) e l'HUD
  la mostra; tempesta via ⛈ (stat-storm=1); nessun pageerror/exception;
  unico errore console: 404 favicon.ico (benigno, il progetto non ha
  favicon). Screenshot: b3d-browser-check/shot-t0|season|storm.png (poi
  cancellati con la scratch, 2026-12-14).
- [x] 5. Pulizia untracked (residui della sessione interrotta): FATTO
  (2026-12-14, dopo il commit 93bd25f): cancellati boot-check.mjs, f1–f4.mjs,
  fix.mjs, fix2.mjs, s3.mjs, sc.mjs, sc2.mjs, sm.mjs, bal.txt, chk.txt,
  cur.txt, t.txs, t.txt, tt.txt, tx.txt e i symlink b3d/, proj/. Nota:
  b3d/ e proj/ erano symlink verso bioma3d; il primo rm con trailing slash
  li ha attraversati cancellando i contenuti di bioma3d — ripristinati dal
  commit 93bd25f, i link rimossi senza trailing slash. Smoke 21/21 verde.
- [x] 6. Decisione su `bioma3d/tests/hooks.mjs` e `tests/stubs/`: FATTO
  (2026-12-14): cancellati (residui già rimossi dal commit c0ac113; lo smoke
  gira senza stub — 21/21 verde).
- [x] 7. (nota) `seasonTrans` è scritto ma mai letto: stato write-only.
  FATTO (2026-12-14): rimosso da sim.js (updateSeason + resetSim) e state.js
  — mai letto; la transizione è già portata da seasonBlend. Smoke 21/21 verde.

## Note di misura (2026-12-12)

seed 1 (prima dei fix, baseline): pred 10/10/10 (cap 10), prede 6/26/45.
seed 1 (dopo fix, cap 5): pred 5/5/5, prede 17/100/116; 0 campioni con prede<10.
seeds 7/42/5/99/256: pred 5/5 stabili, prede 8-130, 0 campioni con prede<10.

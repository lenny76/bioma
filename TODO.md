# TODO — bioma3d improvements

Notes from the 2026-12-12 audit (13/13 tests green; tools/balance.mjs run).
Ordered by impact; tick them off as you go.

## In progress — evolution expansion (2026-12-18)

Two approved developments, tracked as GitHub issues (lenny76/bioma).

### Issue #6 — Disease resistance (heritable trait)

- [x] config.js: `CFG.disease.resCost/resSymptom/resMin/resMax` + `CFG.clamp.res` (+ `clamp.eff` extracted from entities.js)
- [x] entities.js: trait `res` at birth · metabolic cost in decay · contagion ×(1−res) (`infectChanceFor`) · symptom relief from infected (`resSymptom`) · inheritance+clamp in `divide()` · save compat (trait without `res` → 0)
- [x] sim.js: outbreak epicenter ordered by ascending res (the most fragile) · `preyRes/predRes` averages in `updateAverages`
- [x] ui.js + index.html: 🛡 resistance row in the cell panel (× risk/neighbor) · 🛡 in the HUD averages · help overlay
- [x] smoke: 43/43 — 6 new tests (birth default · save compat · `infectChanceFor` formula · metabolic cost · symptom relief · inheritance/clamp) + trait persistence round-trip
- [x] **6-seed balance gate** (1 5 7 42 99 256) green — conservative tuning: resCost 0.3→0.2, resSymptom 0.6→0.8 (measured with `temp/check-res.mjs`)
- [x] README + PROGRESS

DONE (2026-12-18): heritable trait `res` (∈[0,0.9], birth 0.05–0.2) with
contagion risk ×(1−res) + symptom relief from infected (`resSymptom`) + metabolic
cost (`resCost`); outbreak epicenter ordered on the most fragile. Measured
(`check-res.mjs` A/B, seeds 1/7/42): observable selection on all 3 seeds —
calm → res drops (Δp50 −0.053/−0.047/−0.035), epidemic → res rises
(+0.019/+0.018/+0.697; seed 42: 0.151→0.835, "evolutionary rescue").
Smoke 43/43, 6-seed gate green. Details in PROGRESS.md.

### Issue #7 — Evolution dashboard (trait distributions over time)

- [x] js/evolve.js (pure/headless): `quantile` · `histogram` · `sampleEvolution` · `trackSample` (reset on seed/world change) · `traitTrend` · `traitRange` (mirror of the clamps)
- [x] main.js: 1 Hz sampling from the client loop (works in server and solo: the proxies already carry `t`)
- [x] sim.js: `resetSim()` → `resetEvolution()`
- [x] ui.js + index.html + style.css: 📈 Evolution panel (species/trait tabs, p25–p75 band + p50 line chart, current histogram, selection trend), button + E key, ESC/✕
- [x] smoke: 51/51 — 8 new pure tests of evolve.js (R-7 quantile · histogram · traitStats · sampleEvolution · trackSample ring/reset · resetEvolution · traitTrend skipping nulls · traitRange copies of CFG.clamp)
- [x] headless visual check (`temp/check-evolve.mjs`): 27/27 on server and solo — opening via E/button, tabs, chart with pixels, info rows + trend, ESC/✕, zero JS errors + screenshots
- [x] README + PROGRESS

DONE (2026-12-18): pure module `js/evolve.js` + 1 Hz sampling in the
client loop (server and solo) + 📈 panel (E key) with p25–p75 band and p50 line
on a fixed axis (= mutation clamps, comparable across time), histogram
of the current population, n/quantiles/mean and Δp50 trend with arrow.
Ephemeral ring-buffer history (240 samples ≈ 4 min, not persisted),
reset by `resetSim()` or on world change (seed/sim time). Bug found
by the visual check: in server mode the first sample (before the first snapshot)
is null and `traitTrend` read `list[0]` → trend missing for ~4 min; now the
trend skips null entries and uses the first/last sample with data (t0/t1 for
the window label). Details in PROGRESS.md.

## To do

- [x] 1. Ecosystem balance — predators always at cap.
  DONE (2026-12-12): MAX_PRED 10→5, predSplitEnergy 300 (was 150),
  predCooldown 14s (was 0), preyEnergy 50→40, decayPred 2.0→3.2.
  Result (seeds 1/7/42/5/99/256): predators stable at 5/5, prey oscillate
  8-130 (was 6-45), 0 samples with prey<10 out of 14 per seed (was 1).
  Note: predators still at cap — the predator/prey
  dynamics are held by the cap; a real dynamics would need predators to
  die of hunger when prey are rare (see notes).

- [x] 2. Performance: heightAt/nearRiver (hotspot, ~30M ops/s).
  DONE (2026-12-13): precomputed heightmap (Float32 grid 0.6u, fbm +
  river carving in the precompute) + bilinear interpolation; minimum-distance-
  from-rivers field precomputed the same way for nearRiver. nearRiver O(1).
  Tests 15/15 green.

- [x] 3. Determinism broken on load: loadState() rewound the RNG to the start of the flow.
  DONE: mulberry32 state serialized in the save (getRngState/setRngState in
  config.js, rngState in persistence.js) and restored AFTER entity reconstruction
  (cells would consume RNG). Regression test green.

- [x] 4. Memory/GPU: every Cell creates its own SphereGeometry (core 20x20,
  membrane 24x24) + spikes: ~150 unique geometries. Share geometries per
  type and scale the mesh. burst() allocates 6 geometries on every kill: pooling.
  DONE (2026-12-13): unit geometries shared at module level (core
  20x20, membrane 24x24, 5-seg spike, food/carcass/flash) + mesh.scale instead
  of per-instance geometry; shared spike material; Food shares geo+mat;
  Carcass shares geo and keeps only the material (per-instance hue);
  Cell.destroy disposes only nucleus+membrane materials (shared spike never
  disposed); burst() recycles group+6 sparks+material via pool (never disposed)
  and resets position/velocity/opacity/color on every burst. Before: ~150+ geometries
  per session; now: one per type (+ flash pool). Tests 19/19 green
  (new: geometry identity, food, burst pooling, destroy doesn't dispose shared).

- [x] 5. Architecture: entities.js imports THREE/worldGroup and Cell.build()
  creates meshes in the logic class (that's why tests stub three.js).
  Separate model/view: real headless sim, possible Worker, simpler tests.
  DONE (2026-12-13): pure model in entities.js (Cell/Food/Carcass = data
  + AI, no THREE/scene.js imports); view in js/views.js (shared geometries,
  flash pool, per-entity material dispose, syncViews/purgeViews); visual
  events via js/fx.js queue (pushFx('flash')); applySeasons/applyDayNight moved
  to main.js; sim.js/state.js/persistence.js stay headless. tests/stubs/ and
  tests/hooks.mjs removed: smoke runs without stubs (21 tests); balance/check-balance
  likewise. Worker/colocation out of scope.

- [x] 6a. Autosave: save was manual only.
  DONE: setInterval 30s (only if the tab is visible and the sim is not paused)
  + save on beforeunload in ui.js.

- [x] 6b. Seed sharing via URL (?seed=123).
  DONE (2026-12-13): urlSeed() in config.js (pure, headless-testable)
  reads ?seed= from the URL; priority URL > localStorage > random.
  Clicking the seed copies the shareable link, not just the number. 3 new tests.

- [x] 6c. Balance regression in tests: balance.mjs -> assertions
  (N seeds, prey never below X, predators not at cap for more than Y% of the time)
  + CI.
  DONE (2026-12-13): tools/check-balance.mjs CI gate (seeds 1/7/42,
  840s: prey never <10, predators >=1, prey max >=40; 'at cap' reported as info,
  doesn't block — known limitation TODO #1). GitHub Actions CI (smoke + check-balance).

- [x] 6d. three.js from CDN (index.html): offline the app doesn't start ->
  vendor it or document the limit.
  DONE (2026-12-13): three.js 0.160.0 vendored in vendor/three/ (build
  + addons used + MIT license), local importmap (no CDN),
  tools/vendor-three.mjs to re-vendor/verify. README updated.

## To do — model/view polish (seasons in the model) — 2026-12-14

Commit c0ac113 had left `updateSeason()` in `scene.js` (view) but the
intended polish is: the season (time → seasonIdx/seasonBlend) lives in the
model (`sim.js`), the view consumes it. The previous session was
interrupted; the expected final code is in the scratch copies (`sm.mjs`/`sc2.mjs`).

- [x] 1. `sim.js`: add `updateSeason()` (exported) and call it in
  `sim()` right after `ST.simT += dt`, **before** `updateStorm` (the storm
  reads `ST.seasonIdx`); import `SEASON_LEN, clamp` from config.js.
  DONE (2026-12-14): smoke 21/21 green, balance seed 1 OK (pred 5, prey 42-130).
- [x] 2. `scene.js`: remove `updateSeason()` and the `SEASON_LEN` import;
  `applySeasons()` consumes only `ST.seasonIdx`/`ST.seasonBlend` (HUD via
  tracker `hudSeason`, no longer `prev`).
  DONE (2026-12-14): `updateSeason()` now lives only in `sim.js`; scene.js is
  render-only. Verify: syntax OK, smoke 21/21, check-balance seeds 1/7/42 OK.
- [x] 3. `tools/balance.mjs` and `tools/check-balance.mjs`: remove
  the manual advance `ST.seasonIdx = Math.floor(ST.simT / SEASON_LEN) % 4`
  (now done by `sim()`); update the comments.
  DONE (2026-12-14): manual line removed from the two tools; check-balance
  seeds 1/7/42 OK, balance seed 1 unchanged (42-130 prey, pred 5).
- [x] 4. Verify: `node tests/smoke.test.mjs`, `node tools/balance.mjs`,
  `node tools/check-balance.mjs`; app startup in browser (main.js is already
  correct: `sim()` → `applySeasons()`, doesn't call `updateSeason()`).
  DONE (2026-12-14): headless part — syntax check on all js OK;
  smoke 21/21; check-balance seeds 1/7/42 OK; static boot-check OK.
  Browser part (headless Chrome + SwiftShader, viewport 800x500, 4x):
  app starts, 3D canvas renders (terrain, cells, food, mini-map, HUD);
  season changes in the model (Spring→Summer, grass darkened, night) and the HUD
  shows it; storm via ⛈ (stat-storm=1); no pageerror/exception;
  only console error: 404 favicon.ico (benign, the project has no
  favicon). Screenshots: b3d-browser-check/shot-t0|season|storm.png (later
  deleted with the scratch, 2026-12-14).
- [x] 5. Untracked cleanup (leftovers of the interrupted session): DONE
  (2026-12-14, after commit 93bd25f): deleted boot-check.mjs, f1–f4.mjs,
  fix.mjs, fix2.mjs, s3.mjs, sc.mjs, sc2.mjs, sm.mjs, bal.txt, chk.txt,
  cur.txt, t.txs, t.txt, tt.txt, tx.txt and the b3d/, proj/ symlinks. Note:
  b3d/ and proj/ were symlinks to bioma3d; the first rm with a trailing slash
  went through them deleting bioma3d's contents — restored from
  commit 93bd25f, links removed without trailing slash. Smoke 21/21 green.
- [x] 6. Decision on `bioma3d/tests/hooks.mjs` and `tests/stubs/`: DONE
  (2026-12-14): deleted (leftovers already removed by commit c0ac113; smoke
  runs without stubs — 21/21 green).
- [x] 7. (note) `seasonTrans` is written but never read: write-only state.
  DONE (2026-12-14): removed from sim.js (updateSeason + resetSim) and state.js
  — never read; the transition is already carried by seasonBlend. Smoke 21/21 green.

## Measurement notes (2026-12-12)

seed 1 (before the fixes, baseline): pred 10/10/10 (cap 10), prey 6/26/45.
seed 1 (after fixes, cap 5): pred 5/5/5, prey 17/100/116; 0 samples with prey<10.
seeds 7/42/5/99/256: pred 5/5 stable, prey 8-130, 0 samples with prey<10.
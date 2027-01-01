# AGENTS.md

Bioma 3D — headless ecosystem simulation on Node (WebSocket server) + three.js client.
The folder is named `unsloth` but the published repo is `lenny76/bioma`; GitHub Pages
serves `main` (pushing deploys the live site).

## Commands

- Smoke test (headless model): `node tests/smoke.test.mjs`
  (currently 177 tests; keep it green). Sections live in `tests/smoke/NN-*.mjs`.
- Browser-only checks (temp/, gitignored): `temp/check-new.mjs` covers quality
  presets/auto-FPS, photo mode, PWA/SW offline, localized weather, markers/compass,
  chronicle/minimap and life-cycle FX; `temp/check-mobile-server.mjs` covers mobile
  layout/splash and server snapshot propagation; `temp/check-events.mjs` covers
  event markers. Run `npm run build && npm run build:single` first.
- PWA assets live in `public/` (manifest, `sw.js`, `icons/`). The service worker is
  registered only in production http/https (`js/pwa.js`) and skips `?nosw`/`file://`;
  `public/sw.js` precaches shell/icons plus hashed JS/CSS discovered from `index.html`.
  Single-file `dist/bioma.html` inlines minified CSS and the minified JS bundle
  gzip-compressed + base64 (~443 kB, decoded at runtime with `DecompressionStream`).
- `npm test` = smoke + tracked balance gate. Balance gate - run before committing
  any balance/ecology change: `node tests/balance.test.mjs [seed...]`
  (default seeds 1 7 42; robustness set 1 5 7 42 99 256; slow ~2+ min/seed).
  `temp/check-balance.mjs` remains as the old local copy (temp/ gitignored).
- Browser smoke test (headless Chrome via `puppeteer-core`, all in CI):
  `npm run build && npm run build:single && node tests/browser-smoke.mjs`
  (`npm run test:browser` runs just the script; auto-skips if no Chrome,
  override with `CHROME_PATH`).
- `npm run dev` — sim server :3000 + Vite :5173; open http://localhost:5173 (`/ws` proxied to :3000).
- `npm start` — server only, http://localhost:3000. Env: `PORT`, `BIOMA_DATA`
  (isolated world-data dir — use it for test servers so you don't touch the real `data/`).
- `npm run build` (vite → `dist/`); `npm run build:single` → `dist/bioma.html`
  (single file, opens from `file://`).

## Architecture

- Model/view split: `js/config.js`, `state.js`, `grid.js`, `terrain.js`, `entities.js`,
  `entity-rules.js`, `veg.js`, `sim.js`, `savefmt.js`, `persistence.js`, `host.js`, `harmony.js`,
  `scenarios.js`, `inspect.js`, `evolve.js`, `chronicle.js` are headless (zero three.js imports/
  zero DOM) and run under Node too. `dom.js`, `views.js`, `scene.js` (+ `scene-sky.js`,
  `scene-terrain.js`, `scene-water.js`, `scene-veg.js`, `scene-visuals.js`,
  `scene-ponds.js`, `scene-fauna.js`, `scene-landmarks.js`), `ui.js`
  (+ `ui-*.js`, `ui-panel-sync.js`), `main.js`, `touch.js`, `audio.js`, `net.js`, `taa.js`, `fx.js`,
  `sfida.js` (+ `sfida-*.js`), `gridinspect.js`, `quality.js`, `pwa.js`, `boot.js`, `photo.js`,
  `i18n.js` (IT/EN switch, default IT), `a11y.js` (reduced-motion + focus
  modali) are browser-only - smoke doesn't cover them;
  verify with `node tests/browser-smoke.mjs` (tracked) and the `temp/check-*.mjs` scripts.
- `tests/smoke.test.mjs` is the entry point importing `tests/smoke/*.mjs` in order in one
  process; `env.mjs` (localStorage stub, seed 4242), `model.mjs` (shared imports) and
  `harness.mjs` (`ok`/getPass) are shared by the sections.
- Save format/validation is single-sourced in `js/savefmt.js` (`SAVE_VERSION`, serializers,
  record validators): used by both `server/index.js` and `js/persistence.js`.
- `js/host.js` is the single engine shared by server and solo mode: `runSimTicks()` +
  `applyCommand(m, ctx)` with persistence injected via `ctx` (disk on server,
  localStorage in solo — solo = `?solo=1`, `file://`, or after 2 WS failures). Never
  fork command logic into `server/index.js`. Sfida valves are commands here too
  (`immigrazione` clamp 0..3, `cibo`); `ST.immigrazione` (default 1) is ephemeral —
  not persisted, reset by `resetSim()` and the run lifecycle — so sandbox equilibrium
  is untouched by interventions.
- No circular imports: config ← state ← terrain ← grid/veg/entity-rules ← entities ← sim ← host.
  In particular `entities.js` must not import `sim.js` (it uses the local `wxFx()` helper in
  `entity-rules.js` instead) and `sfida.js` must not import `ui.js` (one-way: ui imports sfida).
- All balance numbers live in `CFG` in `js/config.js` — tune there, not in code.
- Deterministic seeded RNG (mulberry32): same seed = same world; terrain is seed-driven;
  RNG state is serialized in saves (restored after entities, or flows diverge).
- three.js 0.187.0 is vendored in `vendor/three/` (no npm dep, no CDN); resolved via
  vite aliases and the index.html importmap. The r187 bundle is split: `three.module.js`
  imports `./three.core.js` — both vendored. Re-vendor: `node tools/vendor-three.mjs`
  (version pinned at the top of the script; override with `THREE_VERSION=0.x.y`).

## Balance workflow (hard-won)

- Gate rules: over 840s of sim, prey never < 10, predators and scavengers never 0,
  prey peak >= 40. Predators hitting cap is reported as info, not a failure.
- Tune conservatively and measure. Past tuning that sterilized the ecosystem: fire
  `burnDps` 30 (→10), disease `infectChance` 0.25 then 0.06 (→0.04 — R0 explodes when
  prey crowd at cap). Sweep tools: `temp/tune.mjs`, `temp/balance.mjs`.
- New persistent species/mechanic: bump `SAVE_VERSION` in `js/savefmt.js` (both the
  server's `loadDisk` and localStorage saves discard older versions → fresh world).
  Field-level additions still need compat defaults in `savefmt.js`/`persistence.js`/`net.js`.

## Automazione giornaliera

- Un'automazione OpenCode (cron `0 9 * * *`, Europe/Rome) avvia un subagent
  `general` che a ogni run esplora il progetto e aggiunge 1-2 nuove idee concrete
  in `BACKLOG.md`, poi prende il primo item non spuntato (o una issue aperta se
  esiste), apre/chiude una issue GitHub, implementa con test verdi
  (smoke, build, build:single, browser-smoke; balance gate se tocca il modello),
  aggiorna docs/PROGRESS, fa il bump patch di `package.json` + build stamp,
  **committa e pusha su `main`** (ogni sviluppo viene pubblicato; il push
  aggiorna GitHub Pages e avvia CI). Le istruzioni complete sono nel prompt
  dell'automazione stessa.

## Conventions & gotchas

- Comments in Italian, identifiers in English.
- `data/` (world saves) and `temp/` (diagnostic scripts) are gitignored — never commit;
  don't delete `temp/` scripts either, they are the local gate + verification harness.
- Multi-file sources don't run from `file://` (ES modules) — use `npm run dev`, a static
  server, or `dist/bioma.html`.
- `?seed=` only applies on the first server start with no persisted world; `↺ Reset`
  means new world + immediate save.
- `PROGRESS.md` is the working log of the expansion project — update it at each
  meaningful step. Per it: regular commits are authorized, pushes are not (a push
  publishes to the live Pages site).
- `.claude/agents/*.md` contain stale balance numbers (pre-×10 rebalance) — trust
  `js/config.js` and `PROGRESS.md` instead.
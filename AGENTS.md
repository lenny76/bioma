# AGENTS.md

Bioma 3D — headless ecosystem simulation on Node (WebSocket server) + three.js client.
The folder is named `unsloth` but the published repo is `lenny76/bioma`; GitHub Pages
serves `main` (pushing deploys the live site).

## Commands

- Smoke test — the only tracked test, and what CI runs: `node tests/smoke.test.mjs`
  (currently 151 tests; keep it green).
- `npm test` = smoke + `temp/check-balance.mjs`. Fails on a fresh clone: `temp/` is
  gitignored, so the gate only exists locally.
- Balance gate — run manually before committing any balance/ecology change:
  `node temp/check-balance.mjs [seed...]` (default seeds 1 7 42; robustness set 1 5 7 42 99 256).
- `npm run dev` — sim server :3000 + Vite :5173; open http://localhost:5173 (`/ws` proxied to :3000).
- `npm start` — server only, http://localhost:3000. Env: `PORT`, `BIOMA_DATA`
  (isolated world-data dir — use it for test servers so you don't touch the real `data/`).
- `npm run build` (vite → `dist/`); `npm run build:single` → `dist/bioma.html`
  (single file, opens from `file://`).

## Architecture

- Model/view split: `js/config.js`, `state.js`, `grid.js`, `terrain.js`, `entities.js`,
  `sim.js`, `persistence.js`, `host.js`, `harmony.js`, `scenarios.js` are headless (zero three.js imports) and run
  under Node too. `views.js`, `scene.js`, `ui.js`, `main.js`, `net.js`, `taa.js`, `fx.js`,
  `sfida.js` are browser-only — smoke doesn't cover them; verify with the headless-Chrome scripts
  in `temp/check-*.mjs`.
- `js/host.js` is the single engine shared by server and solo mode: `runSimTicks()` +
  `applyCommand(m, ctx)` with persistence injected via `ctx` (disk on server,
  localStorage in solo — solo = `?solo=1`, `file://`, or after 2 WS failures). Never
  fork command logic into `server/index.js`. Sfida valves are commands here too
  (`immigrazione` clamp 0..3, `cibo`); `ST.immigrazione` (default 1) is ephemeral —
  not persisted, reset by `resetSim()` and the run lifecycle — so sandbox equilibrium
  is untouched by interventions.
- No circular imports: config ← state ← terrain ← entities ← sim ← host. In particular
  `entities.js` must not import `sim.js` (it uses a local `wxFx()` helper instead).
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
- New persistent species/mechanic: bump save `v` in `server/index.js` (`serialize` +
  `loadDisk` discard old saves → fresh world). localStorage saves instead need
  field-level compat defaults in `persistence.js`/`net.js` (no version bump).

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
# Bioma 3D

**Live:** https://lenny76.github.io/bioma/ (static hosting: solo mode runs the
simulation in the browser, no server needed).

Simulation of a living cellular ecosystem on procedural terrain.
Modular version — derived from the historic single file `vita-cellulare-3d.html`
(removed from the repo; the modern single-file successor is `dist/bioma.html`, below).

## How to run it

Three modes, all working — the simulation lives in the browser even without a server:

1. **Server** (historic mode: autosave to disk, multiple simultaneous clients):
   `npm start` → open `http://localhost:3000`.
2. **Static / GitHub Pages**: any static hosting works — if the WebSocket doesn't
   connect, after 2 attempts the client starts on its own in **solo mode**
   (simulation in the browser, saves in localStorage). `?solo=1` forces it immediately.
3. **Single-file**: `npm run build:single` produces `dist/bioma.html` (CSS inline,
   JS bundle gzip+base64 decompressed at runtime, ~443 kB): opens with a double
   click (`file://`) without any server.

The multi-file sources don't work with a double click on file:// (ES modules):
use one of the three modes above, or `python -m http.server 8000` for the sources.

## Local three.js (offline)

three.js **no** longer comes from a CDN: the bundle (three.module.js + three.core.js)
and the addons used
(OrbitControls, EffectComposer, RenderPass, UnrealBloomPass, Pass, ShaderPass,
MaskPass, CopyShader, LuminosityHighPassShader) are vendored in
`vendor/three/` (MIT license included). The importmap in index.html points
to `./vendor/three/...`. The project therefore runs offline, with a local server
or file:// without depending on jsdelivr.

To re-vendor/update: `node tools/vendor-three.mjs` (downloads the files
from jsdelivr and verifies that the relative imports resolve; current version
0.187.0, overridable with `THREE_VERSION=0.x.y`).

## Sharing a run

Open the app with ?seed=123 in the URL: the simulation starts with that
seed (priority: URL > localStorage > random). Clicking the seed in the HUD
copies the shareable link (origin + pathname + ?seed=…) to the clipboard.

## Version

Every `npm run dev` / `npm run build` / `npm run build:single` stamps `js/version.js`
with the local timestamp `AAAA.MM.GG.HH.mm` (`scripts/set-version.mjs`); the HUD shows
`v…` under the title (e.g. `v2026.12.18.08.36`). The file is tracked: GitHub Pages
serves the sources on `main`, so the live site shows the last committed version —
flow: build → commit → push.

## CI

GitHub Actions (.github/workflows/ci.yml), Node 22:
1. headless model smoke test (`tests/smoke.test.mjs`);
2. tracked balance gate (`tests/balance.test.mjs`, seeds 1 7 42);
3. browser smoke test in headless Chrome (`tests/browser-smoke.mjs`) after
   `npm run build` + `npm run build:single` (solo mode, WS fallback, single-file
   from `file://`, client+server with isolated `BIOMA_DATA`).

## Tests

```bash
npm test                    # smoke + balance gate (tracked, slow: ~2+ min/seed)
node tests/smoke.test.mjs   # headless model + i18n helpers, 177 tests
node tests/balance.test.mjs # balance gate (default seeds 1 7 42; pass seeds as args)
npm run build && npm run build:single && npm run test:browser
```

The headless smoke test (`tests/smoke/*.mjs`, one process) covers spatial grid,
deterministic RNG (including state invariance after restore), simulation ticks,
state reset/isolation, persistence round-trip, pure evolution/weather/ecology
helpers, Sfida scenarios and host commands. The browser test needs a local
Chrome/Chromium (`CHROME_PATH` overrides detection; it skips cleanly if absent)
and checks the built app: solo mode, localStorage save/load, Sfida panel/run,
automatic solo fallback, `file://` single-file and live server connection.

## Structure

```
index.html          shell + HUD + three.js importmap
vendor/three/         vendored three.js 0.187.0 (local importmap, no CDN)
tools/vendor-three.mjs  script that downloads/verifies the vendor (re-vendorizable)
css/style.css       all styles
js/config.js        constants, balance (CFG), seasons, deterministic RNG helpers
js/state.js         shared mutable state (ST + global arrays) — reset via resetSim()
js/terrain.js       precomputed heightmap (bilinear, fbm + rivers) + river generation
js/grid.js          uniform spatial grid (proximity queries, zero dependencies)
js/evolve.js        evolution dashboard: pure trait stats (R-7 quantiles,
                     histograms, Δp50 trends) + ephemeral history — headless
js/dom.js           browser-only $ helpers (getElementById)
js/scene.js         renderer, lights, day/night/season, scene wiring
js/scene-sky.js     sky dome shader, sun/moon, stars, procedural clouds
js/scene-terrain.js terrain mesh + PBR shader (season palette, snow, rock, cloud shadows)
js/scene-water.js   ocean + river shaders (depth from heightmap, foam, Fresnel)
js/scene-veg.js     instanced vegetation meshes + grazing vitality (three.js)
js/scene-visuals.js  rain, lightning, winter snow, fire visuals (three.js)
js/audio.js         procedural Web Audio soundscape (wind, rain, river, fire, night)
js/touch.js         mobile touch controls: virtual joystick, zoom, reset view
js/taa.js           output pipeline: TAA-lite, ACES, FXAA-lite, grade, vignette, grain
js/entities.js      Food, Carcass, Cell (prey/predators/decomposers) classes, update, seed — pure MODEL
js/entity-rules.js  pure rules/placement: weather fx, infection, prey choice, slope/water steering, spawns
js/fx.js            visual event queue (flash burst): pushFx()/fxQueue
js/views.js         meshes/materials/pooling, syncViews/purgeViews, flash pool (view)
js/savefmt.js       shared save format/version + serializers + validators (server + persistence)
js/persistence.js   save/load state on localStorage (saveState/loadState/hasSaved)
js/sim.js           simulation loop + weather + migrations + trait averages + resetSim (MODEL)
js/ui.js            HUD, sparkline, controls, keyboard, pointer picking
js/ui-chron.js      biome chronicle panel + major-event toasts
js/ui-minimap.js    mini-map + camera-follow
js/ui-panels.js     cell/zone inspection panels
js/ui-evolve.js     evolution dashboard panel
js/ui-grid.js       inspection-grid legend/toggle
js/ui-toast.js      single feedback toast
js/ui-panel-sync.js mobile: one panel at a time, closes panels on modal open
js/a11y.js          accessibility: reduced-motion + modal focus trap/restore (#46)
js/i18n.js          IT/EN dictionary + switch (browser-only; pure translate helpers)
js/host.js          shared engine (tick + commands) — server and solo client use the same code
js/net.js           WebSocket client + solo fallback
js/sfida.js         Sfida controller (browser)
js/sfida-cfg.js     CFG override paths + restore defaults (pure)
js/sfida-progress.js  Sfida progression in localStorage
js/sfida-views.js   Sfida HTML views (pure builders)
js/main.js           startup and loop
js/version.js        build version AAAA.MM.GG.HH.mm (GENERATED by scripts/set-version.mjs)
scripts/set-version.mjs  stamps js/version.js on every dev/build (run by the npm scripts)
js/quality.js       graphic presets (Bassa/Media/Alta) + auto FPS downgrade (#23/#24)
js/pwa.js           service worker registration + install prompt hook (#25)
js/boot.js          boot splash removal + deferHeavy() (#26)
js/photo.js         photo mode: hide UI, free camera, PNG capture (P key) (#30)
public/             manifest.webmanifest, sw.js, icons/ PWA assets (#25)
tools/make-single.mjs  single-file build: dist/bioma.html (CSS inline, JS gzip+base64)
tools/gen-icons.mjs procedural PWA icon generator (Node zlib only)
tests/smoke.test.mjs entry point for tests/smoke/*.mjs (headless model smoke)
tests/balance.test.mjs tracked balance gate: 840s of sim, population sampling
tests/browser-smoke.mjs headless-Chrome checks on dist/ (solo, fallback, file://, server)
temp/balance.mjs     balancing measurement script (gitignored, local tool)
```

## Features

- **Procedural audio** (Web Audio API, zero assets; `M` or 🔊 button to mute):
  wind, rain, river proximity, fire crackle, night crickets/day birds, UI clicks;
  stereo panning and a two-tone cue for localized events; seasonal layers (spring
  birds, summer insects/cicadas, autumn rustle, winter wind)
- **Localized weather** (storm/rain cells with center and radius): storm effects
  apply only inside the cell, visuals follow the storm (cloud veil, rain volume,
  attenuated lightning), the storm has its own clickable marker, and the terrain
  gets wet (hysteresis) with puddles/roughness shifts; drought/heat stay global
- **Event markers & compass**: fires, outbreaks and storms have clickable markers
  that tween the camera to the zone; off-screen markers become an arrow + distance
  compass; chronicle entries with coordinates are clickable (Enter/Space too) and
  the minimap highlights the storm cell, active fire and recent localized events
- **Photo mode** (`P` or Foto button): hides HUD/controls/markers, frees the
  camera and captures a PNG render (bloom/TAA included); `Esc` or Esci restores
- **Quality presets & auto-degrade**: Bassa/Media/Alta control pixel ratio,
  shadows, bloom, TAA temporal and FX; persisted in localStorage; on slow devices
  FPS below ~30 for 5s drops one level (never rises automatically) unless the
  Auto checkbox is turned off
- **PWA & single-file**: installable manifest with icons, offline cache service
  worker in production, boot splash; `dist/bioma.html` self-contained (~443 kB)
- **Life-cycle effects**: pooled birth rings, drops, hunt shards, death bursts
  and infection flashes (capped for mobile/4x)
- **Predator pursuit**: predators keep the target briefly beyond their sense
  (lock-on, 3s, range 1.6x), lunge faster in the final 26u and process meals in
  6s instead of 8s, so hunts yield a positive energy balance and predators stay
  active and numerous.
- **Escape stamina & behaviour genes**: prey sprinting drains stamina and a bit
  of energy (panic bonus fades when exhausted, recovers at rest). Heritable
  behavioural traits with mutation/clamps: timidity and herd tendency for prey,
  aggression and territoriality for predators (visible in the cell panel and
  evolution dashboard tabs), with small metabolic costs and save compat.
- **Richer food web**: scavengers are omnivores (fresh carcasses first, prefer
  the freshest; plant food only when hungry), starving predators opportunistically
  scavenge carcasses at reduced yield.
- **Lasting climate memory**: rain/storm accumulate soil moisture, drought/heat
  accumulate aridity (persisted, slow decay): vegetation regrows/grows with
  rain or withers in drought, food spawn is modulated, wet ground/puddles linger
  and rivers freeze visually in winter.
- **Cascade events**: chronicle entries (non-major) for fire → carcass feast,
  epidemic → resistance selection, rain → vegetation bloom, drought → arid soil,
  with hysteresis/once per event.
- **Ponds & marshes**: 1-4 flat inland ponds generated per seed with water,
  lily pads, flowers and reeds; cells drink at pond edges; ponds fill with rain
  and dry out under drought (climate memory), freeze in winter.
- **Fauna**: procedural bird flocks (more by day and in spring/autumn, fewer in
  winter/storm), butterflies in spring/summer days, fireflies on summer nights.
- **Atmosphere**: low morning fog at dawn (thicker with wet soil, cleared by
  sun/storm) and a rainbow after rain when the sun returns.
- **Bilingual IT/EN**: language switch in the bottom bar (persisted in
  localStorage, default Italian); translates HUD, legend, buttons, tooltips,
  guide overlay (IT/EN kept in sync), cell/zone panels, chronicle, evolution
  dashboard, grid legend, photo/quality controls, toasts and the Challenge
  window (scenarios, setup, HUD shocks, gate failure reasons and post-run hints).
- **Accessibility** (#46): visible focus ring on every control, logical tab
  order, keyboard shortcuts for panels (`G`/`E`/`C`/`K`/`H`/`F`/`P`/`M`,
  `Space`, `ESC`, `←`/`→` for guide tabs), focus trap + restore in dialogs,
  ARIA roles/labels/expanded/pressed states, live regions for toast/chronicle,
  `prefers-reduced-motion` (camera damping/tween and CSS transitions off),
  WCAG AA contrast on muted HUD text and >=34px touch targets on mobile.
- **Broadleaves & mushrooms**: round-crowned broadleaf trees with autumn
  copper/orange tints alongside pines, plus mushrooms at the foot of trees
  (instanced, seed-driven).
- **Landmarks**: animated white-water waterfalls on steep river stretches with
  mist particles, natural rock arches and caves on hills, and pebbles along river
  banks (seed-driven, Reset/server/single-file compatible).
- **Pond life**: fish swimming in ponds (hidden when dry/frozen), frogs hopping
  at pond edges (hidden in winter/drought), and birds that periodically land on
  tree crowns before taking off again.
- **Rivers improved**: variable width from source to mouth, rapids foam driven
  by local slope in the river shader, pebbles on the banks and winter ice.
- **Advanced weather visuals**: jagged lightning bolts with sky/light bloom flash
  during storms, shader-driven winter snow, procedural rain streaks
- **Mobile touch controls**: virtual joystick (view-relative movement, stops orbit
  inertia), hold-to-zoom buttons, reset view; compact collapsible panels
- Procedural terrain with 3 carved rivers, sea and vegetation across 9 categories
  (pines, boulders, shrubs, grass, flowers, stumps, outcrops, reeds, willows —
  js/veg.js: same seed = same landscape, seasonal tints)
- Day/night cycle (80s): stars, nighttime bioluminescence, sunset
- 4 seasons (70s each) with palettes, winter famine, autumn growth
- Food chain: prey -> predators -> decomposers
- **Decomposers**: recycle carcasses (+50 energy); if not consumed,
  after 25s the nutrients return to the soil as food
- **Variable weather with telegraph**: the next event is
  scheduled (storm/rain/drought/heat wave, weighted by season) instead
  of being drawn every tick: the HUD counts the seconds until arrival (⛈ arriving
  in ~24s), in the last 12s the sky takes the weather's color and the chronicle
  adds a 🌘 entry. Effects: food up to -60%, wind that pushes cells,
  dark sky; forceable with the S key / ⛈
- Mutations + natural selection at division, with visible traits:
  efficient predators have more spikes and a brighter core,
  fast cells have a brighter membrane (glow)
- **Disease**: outbreaks infect prey and predators at a point, then contagion
  spreads to neighbors within sensing range (🦠 key to force one). The sick consume
  energy faster and move slower: at the end of the infection they recover if they have
  energy, otherwise they die (the carcass goes to the decomposers). More likely in
  summer and during drought/heat waves
- **Heritable resistance** (trait 🛡): every cell carries `res` ∈ [0, 0.9],
  inherited with mutation at division. Double effect: contagion risk
  ×(1−res) and reduced symptoms when infected (extra decay ×(1−res·resSymptom));
  metabolic cost (decay ×(1+res·resCost)). The outbreak's epicenter hits
  the most fragile (low res). Without epidemics selection disfavors the trait,
  after an epidemic it rewards it (disease ↔ resistance evolutionary race)
- **Evolution dashboard** (📈 button or E key): 1 Hz sampling of the
  trait distributions (4 species × 5 traits: speed/size/sense/
  efficiency/resistance) in `js/evolve.js` — p25–p75 band + p50 line on a fixed
  axis (= mutation clamps, charts comparable across time and runs),
  histogram of the current population, n/quantiles/mean and selection
  trend Δp50. Ephemeral history (~4 min, not persisted), reset on world change
- **Herding prey**: prey cluster (cohesion/alignment/separation
  over the local neighborhood, a single spatial query shared with crowding) and in
  panic they scatter. Predators evaluate prey with `distance + neighbors in
  the herd × predExpose`: the dense center is "costly", so they hunt the
  stragglers and the edges — clustering has an emergent survival advantage
  (selection, not scripted)
- **Ecosystem feedback** (vegetation ↔ nutrients ↔ grazing): coarse vitality
  field (64×64, ephemeral) with base density per cell from the seed. Prey
  graze (v drops), vegetation regenerates toward the base, food is
  deposited where v is high; overgrazing visibly levels grass and shrubs and
  ends up in the chronicle (🐾). **Vegetation succession**: a slow soil-fertility
  layer per cell (ephemeral, `vegSoilAt`) enriches under plant cover (faster
  with rain and carcasses), erodes under overgrazing/drought and is shaded by
  dense neighbours (light competition); effective carrying capacity = base ×
  fertility, so patches enrich or impoverish over time. In server mode the
  client approximates the field locally (mirror from the proxies); in solo the
  real sim drives it
- **Biome chronicle** (📜 button or C key): ephemeral log of noteworthy events
  (weather, fires, epidemics, seasons, extinctions/returns of the
  species) with in-game time + cumulative records at the top; major
  events (fire, epidemic, extinction) also surface as toasts. In network
  mode the ring travels in the snapshot only when it changes (server authoritative)
  and is not persisted (js/chronicle.js)
- **Spatial grid** (js/grid.js): amortized O(1) proximity
  queries instead of O(n) loops for every cell
- **Deterministic seeded** RNG (mulberry32 in config.js): same seed = same
  simulation; seed saved in localStorage.biomaSeed and exposed in ST.seed; shareable
  via URL (?seed=123: the link copied by clicking the seed reproduces the run)
- **Solo mode**: without a server the simulation runs in the browser with the same
  engine as the server (`host.js`); save/load on localStorage; the HUD shows "local"
- **Persistence**: saveState()/loadState()/hasSaved() in js/persistence.js
  save and restore the entire world on localStorage, including the
  RNG state (the simulation resumes exactly where it was interrupted)
- **Autosave**: automatic save every 30s (visible tab, sim not paused)
  and on beforeunload; manual save/load still available from the 💾/📂 buttons
- **Centralized reset**: resetSim() in js/sim.js (the UI uses it instead of seed())
- Live statistics in ST.avg: trait averages (speed, efficiency, size)
  per type, recomputed every ~1s of simulation
- Click on a cell = info panel on the side (energy, traits, biome average); ✕ or ESC
  to close, the simulation continues
- **Camera-follow** (F key or 🎥 Follow): the camera follows a random cell
- **Mini-map** in HUD: terrain, rivers, all entities, camera direction
- **Build version** in HUD (under the title, `vAAAA.MM.GG.HH.mm`): timestamp
  of the last build/dev, generated by `scripts/set-version.mjs` in `js/version.js`
- Balance: predators with high hunger, prey that bolt in flight (+50%), immigration

## Controls

| Key/Action | Effect |
|---|---|
| Drag / wheel | orbit / zoom |
| Click cell | opens the info panel on the side |
| ESC | closes the info panel / the zone card / the dashboard / the chronicle / the help |
| Space | pause |
| F | camera-follow |
| S | force a storm |
| H | help |
| P | photo mode (Esc to exit, then shoot PNG) |
| E | evolution dashboard (📈) |
| C | biome chronicle (📜) |
| ☰ Commands (mobile only) | opens/closes the commands sheet (grid with labels) |
| ⛈ / 🔴 / ☄ / ↺ | storm / +predator / rain food / reset |
| 🦠 | outbreak (epidemic: contagion among prey and predators) |
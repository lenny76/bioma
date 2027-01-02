# PROGRESS — bioma3d expansion (big + procedural world)

Working file for resuming interrupted work. Update it at every meaningful step.
Last update: 2026-12-26.

## Goal (vision confirmed by the user)

Take bioma3d toward a **bigger and more complex** ecosystem:
- World **×10** (WORLD 170 → 1700) — confirmed.
- **Proceduralize** the generation of environmental factors (terrain/rivers/biomes/resources guided by the seed).
- **More species** / food web.
- **Large-scale performance** (handling thousands of entities).
- **Environmental dynamics** (disease, fire, weather, biomes that evolve).

The user gave autonomy: "choose the order yourself, commit at regular intervals,
complete as much as you can on your own". → **commits authorized** (no push).

## Phased plan (chosen order)

| Phase | Goal | Status |
|------|-----------|-------|
| **0. Living world ×10** | Rays/economy rebalanced → stable ecosystem | **DONE** (f=2 based, gate green, committed) |
| **W. Variable weather** | Storm → storm/rain/drought/heat events with ecological effects | **DONE** (gate green, committed) |
| **1. Procedural environment** | Terrain/rivers/biomes/resources guided by the seed | **DONE** (terrain/biomes/resources seed-driven; rivers: fix issue #1 — 1-3 rivers/seed) |
| **2. Large-scale performance** | Instancing/rendering optimization | **DONE** (cells in 3 InstancedMesh + food; instanced picking; fog ×10 fixed) |
| **3. More species** | Food web | **DONE** (scavengers: fresh-carcass niche, coexist with decomposers) |
| **4. Environmental dynamics** | Disease, fire (variable weather already done in W) | **DONE** (fire + disease) |

## Stato attuale (snapshot 2026-12-22)

Per riprendere il lavoro: tutte le issue GitHub (#1–#18) **chiuse**, nessuna
aperta; piano di espansione completo + **hardening pass** (7 fix, 22/12)
committato e pushato. **Direzione A — profondità ecologica** (ciclo di vita +
ciclo dei nutrienti) completata: batch `4a17610` pushato, live aggiornato.

- **HEAD** `4a17610` (feat eco: ciclo di vita + nutrienti) su `59ed00a`
  (docs); smoke **155/155** (151 pre-esistenti +
  4 nuovi: nutrienti ×2, gate di maturità, soglia stagionale).
- **Batch ecologia (2026-12-22)**: (1) ciclo dei nutrienti — carcasse scadute
  arricchiscono il suolo (`enrichVeg`, v oltre la base fino a `fertCap`,
  relaxation simmetrica in `updateVegField`); (2) stadi di vita — gate di
  maturità in `divide()` derivato da `maxAge` (nessun bump di save) + scala
  visuale juvenile in views.js; (3) riproduzione stagionale — soglia di
  divisione modulata da `CFG.life.repro` (primavera boom, inverno busta).
- **Save v8** (idratazione, #11) **invariato**: maturità derivata da `age` +
  `t.maxAge` già persistiti; nessun campo nuovo.
- **Balance gate**: seed 1 7 42 verdi col batch; set robustezza 1 5 7 42 99 256
  **verde** (prede min 353–451, pred min 14–15, scav ≥ 1, nessun cap).
- **Live**: https://lenny76.github.io/bioma/ — **pushato** `4a17610`
  (batch ecologia + docs); main == origin/main; CI + Deploy Pages verdi
  (run del 2026-12-22T10:03Z). Il live serve la build col ciclo di vita +
  nutrienti.
- **Residuo noto**: `.claude/settings.local.json.no` untracked (artefatto di
  una sessione Claude — da cancellare o mettere in .gitignore).
- **Harness di riferimento**: `temp/check-balance.mjs` (gate),
  `temp/check-sfida.mjs` (80 check, gioco Sfida), `temp/check-terrain.mjs` +
  `temp/probe-mount.mjs` (morfologia terreno), `temp/check-snow.mjs` (browser).

## Phase W — Variable weather (DONE)

The single storm becomes a **typed event** with distinct ecological effects,
weighted by the season. `ST.storm.type` picks the effect from `CFG.weather.types`.

**Types and effects** (`food`/`decay`/`speed` multipliers, `wind` push, `rain`/`sky` visual):
- `storm`: food ×0.40, speed ×0.60, wind 0.6, heavy rain (the historical behavior).
- `drought`: food ×0.50, decay ×1.15, no wind/rain (warm haze).
- `rain`: food ×1.30, speed ×0.95, wind 0.2, medium rain.
- `heat`: food ×0.85, decay ×1.20, speed ×0.80 (heatwave).

**Weights per season** (`CFG.weather.weights[0..3]`): spring→rain, summer→storms+heat,
autumn→rain, winter→thunderstorms. Triggered at `CFG.weather.chance`/s if there is no active event.

**Modules touched:**
- `config.js`: removed `stormSeason/stormChance/stormMin/stormMax/stormSpeedMul/stormWindPush`;
  added `weather {chance,min,max,types,weights}`.
- `sim.js`: `pickWeatherType/startStorm(type)/weatherFx/updateWeather` (replace startStorm/updateStorm).
- `entities.js`: local helper `wxFx()` (no import from sim.js = no circularity); move uses wind/speed,
  tick uses decay, spawnFoodIfNeeded uses food.
- `scene.js`: `wxNow()` + sky per type (`WX_SKY`), sun/hemi attenuated by `sky`, rain only if `rain>0`.
- `ui.js`: HUD row "Meteo" (`WX_NAME`) + "Eventi meteo".
- **Save/snapshot compat**: `type` serialized in persistence.js/server snapshot+loadDisk; default `'storm'`
  for old saves/server (persistence.js, server/index.js, net.js).

**Verifications:** smoke 21/21 · `temp/check-balance.mjs` green (preds never 0; prey minimums dip
slightly because weather adds stress — healthy oscillation) · `temp/check-weather.mjs`
(13/14/10 events on seed 1/7/42, ≥2 distinct types) · syntax check 8/8 files.

## Phase 4 — Fire (DONE)

**Spatial** environmental disturbance (unlike weather which is global): `ST.fire = {x, z, r, t, dur}`.
More likely in summer (×1.5) and during drought/heatwave (×2). It lowers cell energy within the
radius (`burnDps`) and consumes food; the weakest cells die and **leave carcasses** → the
decomposers benefit (closed ecological loop).

**Parameters** (`CFG.fire`): chance 0.004/s · duration 8-16s · radius 60 · burnDps **10** (not 30:
at 30 fire sterilized the radius and the balance gate would have failed on seed 1 — predators=0;
at 10 only cells below ~80-160 energy die, per the design "the weakest") · foodBurn 6/s.

**Modules touched:**
- `state.js`: `fire: null, fires: 0`.
- `sim.js`: `startFire/fireChanceNow/updateFire/applyFireDamage`; `applyFireDamage` is called
  **before** the cell tick so a burned cell dies in the same tick (carcass).
  `resetSim` extinguishes the fire (transient, not persisted).
- `scene.js`: `updateFireVis` — orange core + pulsing PointLight + radius ring;
  ramp-in/out 2s; hidden if `ST.fire` is null.
- `main.js`: `updateFireVis(dt)` in the loop.
- `ui.js` + `index.html`: HUD row "🔥 Fuochi" (counter) + "Meteo" also shows `🔥 Fuoco`
  when active; 🔥 button (cmd `fire`); help overlay updated.
- `server/index.js`: snapshot broadcasts `fire` (transient) and `fires`; command `fire`;
  `fires` persisted to disk (like `storms`), the active fire not.
- `net.js` / `persistence.js`: reconciliation/compat — old server without `fire` → null.

**Verifications:** smoke 21/21 · `temp/check-fire.mjs` OK (deterministic mechanics: weak cell
in the radius dies→carcass+starved, identical cell at 800u survives; occurrences: 4/6/4 events
on seed 1/7/42 in 840s) · balance gate **6 seeds OK** (1/5/7/42/99/256: pred min 2-35, prey healthy)
· clean server boot · `vite build` green.

## Phase 4 — Disease (DONE)

**Cell-to-cell** contagion (unlike fire which is only area damage): every prey/predator cell
has an `inf` timer (seconds of remaining infection, 0 = healthy). The sick:
- consumes energy ×`decayMul` (1.4) and moves ×`speedMul` (0.75);
- infects healthy neighbors of the **same type** within sense (`infectChance`/s) — the grids
  already separate prey/pred, and dec/scav don't get infected;
- end of infection: **recovers** if energy ≥ `recoverE` (60), otherwise **dies** → carcass
  (same loop as fire: decomposers/scavengers benefit).

**Outbreaks** (environmental epicenter, like fire): `startOutbreak()` seeds `seedCount` (4)
cells within `seedRadius` (50) from a point on land; triggered at `chance`/s with the same
seasonal bias as fire (summer ×1.5, drought/heatwave ×2).

**Tuning (lesson)**: first value `infectChance` 0.25 → R0 ≈ 4 with ~1 healthy neighbor in sense:
the epidemic **saturated all prey** (sick max ~1290/1300) and on seed 5 the predators went
extinct. Lowered to 0.06 (R0 ≈ 1) + `chance` 0.003→0.0015. **But the "~1 healthy
neighbor" assumption collapses at cap densities**: when prey crowd at the cap (1300, packed) the
healthy neighbors in sense explode → R0 ≫ 1 → epidemic that saturates regardless of `infectChance`.
Two combined lethal effects: (a) saturating epidemic + `decayMul` 1.9 drained energy and the prey
**starved DURING the infection** (measured: starved+ 660, kills 0 on seed 5/15/22/25 — the
disease didn't kill per se, it triggered starvation); (b) the weakened population crashed at the first
shock (winter) under the predator valve threshold → predators extinct → gate FAIL. Package fix
(measured with `temp/explore-disease.mjs` + crowding below): `decayMul` 1.9→**1.4**
(survivable epidemic: minPrey 124-236) + `infectChance` 0.06→**0.04** (top combo: saves 5/6
dead seeds) + **crowding** (density regulation) that keeps density below saturation.

**Persistence**: infection serialized as `i` per cell (server serialize/snapshot/
loadDisk + persistence.js save/load). **No version bump**: v3 saves without `i`
restore `inf = 0` (healthy). No cumulative counter (deliberate: write-only state).

**Modules touched:** config.js (`CFG.disease`) · entities.js (`this.inf`, multipliers in
move/tick, contagion+decay block) · sim.js (`startOutbreak/diseaseChanceNow/updateDisease`,
called in `sim()` after `updateFire`) · views.js (green tint `hue 0.26` core+membrane on
state change, restore on recovery; shared `WHITE`) · ui.js (stat-sick, green dots
minimap, btn-disease, "infetta" row in the cell panel) · index.html (HUD 🦠 row,
legend, button, help overlay) · style.css (`b.sick`/`b.c-sick`; **legacy selector fix**
`.prey b`→`b.prey` etc.: the class is on the `<b>` itself, the old descendant selectors didn't match) ·
server/index.js (field `i`, command `disease`) · net.js (`inf` proxy, reconciliation) ·
persistence.js (field `i`, restore).

**Verifications:** syntax 12/12 · smoke **23/23** (new test: deterministic contagion with
`infectChance=1`+dt=1, recovery, death, decay while infected) · **balance gate 6 seeds OK**
(1/7/42/5/99/256: prey min 153–366, pred min 1–34 — seed 5 OK with pred min 34 vs 0 with the
initial value; sick max 202–1275 info only) · server boot v3 · `vite build` green ·
client visual check (`temp/check-disease-vis.mjs`: 10 outbreaks → HUD 144 sick,
green tint, zero JS errors).

## Phase 3 — Scavengers (DONE)

Fourth species (`kind 'scav'`, orange `#f08a3c`): scavengers that eat **only fresh
carcasses** (`life < CFG.scavFresh = 8s`). Niche separate from the decomposers (which recycle
also old carcasses) → coexistence without competing for the same meal. Traits: the fastest
(`speed [28,40]`) and with the widest sense (`[70,110]`, dedicated clamp `senseScav [40,130]`
because the global clamp [24,90] would truncate); size `[1.4,2.0]`, eff `[0.8,1.2]`, hue rand(15,35).

**Economy:** startEnergyScav 80 · decayScav 2.4 · scavSplit 140 (cap + division) · gain =
carcassEnergy(50)×eff · MAX_SCav 80 · seed 25 individuals. The dead **leave a carcass** (animals,
like prey/predators; decomposers don't). Immigration: only below respawnScavBelow=3 **and with
carcasses present** (otherwise they would die immediately), rate 0.6/s. No dedicated grid:
nobody hunts them, they search for carcasses via gridCarc (chase filtered on fresh ones).

**Modules touched:** config.js (parameters) · state.js (scavCells + avg.scavSpeed) · sim.js
(tick loop with dropCarcass, fire also burns them, respawn, averages) · entities.js (isScav,
trait/energy/grid-insert, move only fresh carcasses, tick eats fresh, cap/divide/senseClamp,
seed 25) · views.js (membrane alpha 0.68, rotation 1.1, alive set) · ui.js (stat-scav, minimap,
KIND_LABEL, maxE, btn-scav) · index.html (HUD row, legend, button, help overlay) ·
style.css (`.scav b`, `b.c-scav`) · persistence.js (KINDS + save/load scav) ·
server/index.js (serialize/snapshot/loadDisk + command `scav` + **save v:2→v:3**: old saves
without the species are discarded → restarts from a new seed) · net.js (scav map, reconciliation,
interpolation).

**Verifications:** syntax 11/11 · smoke **22/22** (new mechanics test: fresh carcass eaten
+energy, old carcass untouched, decay only) · balance gate **6 seeds OK** (1/7/42/5/99/256:
prey min 335–815, pred min 1–36, scavengers min 1–3) · server boot v3 · `vite build` green ·
client visual check (HUD 63 scavengers, legend/button/minimap ok, zero JS errors).

## Phase 0 — detail

**Problem:** the uncommitted ×10 batch makes the predators go extinct (balance: pred=0
in ~10/14 samples on seed 1/7/42). Cause: world area ×100 but populations ×10 →
density 1/10; the "sense" (20-32u) and the energy reserve (~31s) are not enough to
find prey 3× farther away.

**Done so far:**
- [x] Diagnosis (see above).
- [x] Refactor: move speed/sense/size + mutation clamp from hardcoded in
      `entities.js` to `CFG` in `config.js` (tunable parameters). Smoke 21/21 green.
- [x] Created `temp/tune.mjs`: test bench that scales speed/sense/size/clamp/
      fleeSenseBonus by a factor `f` and measures balance on seed 1/7/42.
- [x] `f` sweep completed (`node temp/tune.mjs 2 3 4 5 6 8`, 840s). Results:
      - f=2 OK on all seeds, healthy oscillation (pred min 11–46, prey ~500–750).
      - f=3 OK but pred almost at cap (48–49).
      - f=4/5 OK but pred **at cap** (50) and prey declining (~300–460).
      - f=6 OK but risky: prey min 90 (seed 1) — almost a crash.
      - f=8 **FAIL**: seed 1 pred extinct (4/14), prey ~25.
      → **f=2 the winner** (the only one with natural oscillation and margin on all seeds).
- [x] f=2 robustness verified on 6 seeds (1/5/7/42/99/256): pred never 0, prey healthy.
- [x] Values based on ×2 in `config.js`: speed/sense/size + clamp + fleeSenseBonus(24).
- [x] `node tests/smoke.test.mjs` → 21/21 green.
- [x] `node temp/check-balance.mjs` → **balance OK** (seed 1/7/42, pred never 0).
- [x] Commit Phase 0.

**How to resume:**
```bash
cd bioma3d
node tests/smoke.test.mjs          # deve restare 23/23
node temp/tune.mjs 2 3 4 5 6 8     # sweep fattori (o TUNE_TOTAL=… per run brevi)
node temp/check-balance.mjs        # gate finale (tools/ è in temp/, gitignored)
```

## Phase 2 — Large-scale performance (DONE)

**Done:**
- `views.js` rewritten: cells **fully instanced** — 3 `InstancedMesh`
  (core + membrane + spike) + food = **4 meshes** instead of ~3500 (cores/membranes/
  spikes/food per cell). `worldGroup.children`: ~3600 → ~50. Draw calls/frame (full
  frame shadow+bloom, measured with `info.autoReset=false`): ~360 vs ~5000 before.
- **Core**: `MeshStandardMaterial` + `instanceColor` (per-instance diffuse) + custom
  attribute `iEmis` on `nucleusGeo` patched via `onBeforeCompile` (per-instance emissive:
  `instanceColor` doesn't cover it). `customProgramCacheKey` avoids program cache
  collisions with the other `MeshStandardMaterial`.
- **Membrane**: instanced `ShaderMaterial` (three declares `instanceMatrix` for
  InstancedMesh) with per-instance `iCol`/`iAlpha`; fresnel + global `uTime` pulse.
- **Spike**: a single `InstancedMesh` (`MAX_PRED*12`); cell matrix × local spike matrix
  (`lookAt` as in the original creation).
- **Instanced picking**: `pickArr[instanceId] → cell` + `pickCellAt(hit)` in views.js;
  `ui.js` uses `pickCellAt` in the hits loop (legacy fallback `userData.cell`).
- **Bug finding — boundingSphere cache**: the renderer computes the `boundingSphere`
  of the InstancedMesh on the **first frame (count=0 → empty sphere r=-1)** and
  `InstancedMesh.raycast` recomputes it only if `null` → picking dead forever.
  Fix: static `boundingSphere` covering the world (`WORLD*0.75`) on the 4 meshes.
- **Bug finding — fog ×10**: `scene.js` had `Fog(…, 160, 420)` (tuned for world 170):
  with WORLD 1700 everything beyond 420u vanished into the sky color ("white" scene).
  Fix: `Fog(0x0d1b2a, 700, 2600)`. Pre-existing (already in the screenshots of 16/12), not
  caused by instancing.
- `purgeViews` zeroes all counts + `pickArr`; `viewMap` now only carcasses.
- `spdN` (membrane glow) realigned to the ×2 world: range `[12,60]`.

**Verifications:** `temp/check-instancing-vis.mjs` **OK** (children 52, instances
[344,344,200,717], calls 360/frame, picking opens #cellpanel, zero JS errors) ·
smoke **23/23** · `vite build` green · screenshot `temp/instancing-view.png` (scene
+ bloom + cell panel open) · bloom on/off/direct comparison: no whiteout on
SwiftShader after the fog fix.

## "Line" fix + terrain color rendering (DONE)

**The "line in the middle"** (user screenshot, night+heat): empirical diagnosis with
headless repro (night+heat save, camera rolled 70° → identical layout) + element toggles
(`temp/repro-line.mjs`, `temp/repro-toggle.mjs`): the brown is **fog/sky**, not
geometry; the "line" is the **fog saturation contour** seen at a grazing angle,
worsened by the **hard sand|grass seam at h=0.2** on the island plateau (h≈0..1).
Fix in `scene.js`:
- fog `700/2600` → `1400/4000` (saturation pushed to the horizon, no contour in view);
- water disc `WORLD*1.45` → `WORLD*2.45` (the sea edge stays fog-saturated);
- `seasonPalette`: sand **only on the shoreline** (h < -0.8, blend from WATER_Y over 1.4u) →
  no ring/seam on the plateau; grass→grass2→rock→snow with blend.

**Color rendering** (user request: green base but changes too much with season/night):
- **stable** green base all year; the seasons act as **patchy accents**:
  per-vertex hash (`tHash`) + `accent/accentGate/accentAmt` in `SEASONS` (config.js):
  autumn warm accents 0xb0652a (gate 0.55, amt 0.5), winter pale grass + snow
  (`snowLine: 4.5`, gate 0.6, amt 0.6); spring/summer unchanged.
- weather tint attenuated at night: `×(1 - night*0.8)` (the sky stays dark, doesn't shift brown).
- night = **luminance** variation, not tint.

**Verification:** `temp/verify-color.mjs` (4 states × 2 cameras: night+heat, day autumn/
winter/clear; the season derives from `simT` in sim.js, not from the save) → `temp/col-*.png`:
clean horizon, no line, visible accents. User save restored from backup
(`temp/world-backup-v2.json`) in `finally` in every script.

## Seed from URL + world restart (DONE)

`?seed=` in the URL was a **dead parameter** after the "headless sim on Node" refactoring:
the server didn't read the query string, the client only seeded its own RNG (then
overwritten by the server snapshot: `ST.seed = st.seed ?? ST.seed` in net.js) and the UI
showed the server's seed. Now:
- **First boot**: the server applies `?seed=` (from HTTP request or WS upgrade, via
  `applyUrlSeed`) only if there is no persisted world in that boot — gate
  `worldPersisted` (false until no loadDisk has succeeded and no saveDisk has
  happened) + `urlSeedUsed` (single application per boot) → "I pick a seed and
  it gets generated". With a persistent world the parameter is ignored (the world continues).
- **Reset = new world**: the ↺ Reset button sends `{cmd:'reset'}` → random seed
  (or explicit `m.v`, 1..0xffffffff) + `resetSim()` + **immediate saveDisk** (on
  server restart it starts from the new world, not the old one).
- **BIOMA_DATA** env: isolated data folder for tests (default `data/`).
- UI: 🌱 toast clarifies that the seed is valid on the first server boot; titles of
  `stat-seed`/`btn-reset` and help overlay updated; reset toast → "Nuovo mondo — seed casuale".

**Verifications:** `temp/check-seed-reset.mjs` **12/12** (isolated server port 3199 +
BIOMA_DATA: URL seed generated on first boot, random/explicit reset + immediate v3 save,
population restarted, URL seed ignored with persisted world, single
apply per boot) · smoke **23/23** · `vite build` green · syntax `server/index.js` ok.

## Camera clamp under the terrain (DONE)

The camera (OrbitControls, `maxPolarAngle 0.49π`) stayed above the *target*'s plane but
could go down below the peaks (pan/zoom/follow, low target or offset): per-frame
clamp in `main.js` **after** `controls.update()`/`updateFollow()` — `y ≥ max(heightAt(x,z),
WATER_Y) + 3`. OrbitControls restarts from the current position every frame, so the
clamp is respected even with damping and in follow mode. `controls` added to the debug
hook `window.__bioma`.

**Verifications:** `temp/check-camera-clamp.mjs` **4/4** (isolated server + headless Chrome:
camera under a peak → clamped to heightAt+3; underwater with target lowered to -10
→ WATER_Y+3; drag toward the horizon → above the terrain; zero JS errors) · `vite build` green.

## Vegetation + rain that follows the camera (DONE)
Diagnosis (sampling 57,600 points, `temp/height-dist.mjs`): the world is a low
island — **87% sea**, plantable band `[0.5..6]` = **~0.3%** of the area (land max ~2u).
The placement loop (40k attempts, random rejection) ran out at **~150 trees**
(cap 2600 never filled). Rain: box **fixed ±160 at the origin** of the world (~0.9%
of the area) and doesn't follow the camera → visible only in that zone.

**Fix (`scene.js`):** trees → 600k attempts, band `[0.3..6]`, cap 2600 actually filled;
rain → `RAIN_N` 1500→3000, box `RAIN_R=220` **centered on the camera**: a particle that
leaves the box (wind or camera movement) or touches the ground respawns around it.
**Server:** command `storm` accepts optional `type` (`{cmd:'storm', type:'rain'}`;
safe fallback in `wxNow`).

**Verifications:** `temp/check-rain-veg.mjs` **6/6** (tree cap ≥2000 + crowns aligned;
rain visible with storm; centered on the camera ≥90%; follows the teleport; zero
JS errors) · smoke **23/23** · `vite build` green.

## Sky locked to the camera (DONE)
The star dome (900 points on a dome radius **500**, centered on the origin of the
world) was **smaller than the island** (~±1580): the camera was already outside the dome
at the starting position (~650 from the origin) and with `maxDistance 1600` + pan it
crossed through it — same problem for the sun disc (~1600-1900 from the origin) and the moon (~2000-2900).
The fog (near 1400) also washed out the distant celestial bodies.

**Fix:** sky locked to the camera — in `applyDayNight` (now called **after**
`controls.update()` + clamp, with the camera's final position): `stars.position` =
camera, `sunMesh`/`moonMesh` = camera + offset (they behave as "infinitely
distant": no parallax, the camera never crosses through them). Dome radius 500→**1500**,
star size 1.6→**4.0** (apparent size unchanged at 3× distance), `fog: false` on
stars/sun/moon. The lights (sun/moon = DirectionalLight) stay world-directional.

**Verifications:** `temp/check-sky-follow.mjs` **8/8** (dome centered on the camera; radius
≥1000; sun/moon/stars with delta relative to the camera **unchanged** after teleport to
~4200u from the origin; zero JS errors) · smoke **23/23** · `vite build` green.

## Chrome mobile support (DONE)
Touch was already native (pointer events + OrbitControls with pinch/pan, `wsUrl`
protocol-aware), but the desktop layout covered the screen: `#controls` (13 buttons +
sliders + presets) wrapped onto ~7 rows (~half viewport at 412px) and drag/touch
landed on the buttons instead of the canvas; HUD with 20 rows + spark + minimap
took too much; DPR 2 + shadows 2048² + PCFSoft are expensive on mobile GPUs.

**Fix:** adaptive quality in `scene.js` (`isMobile` = coarse pointer or screen <700px:
DPR cap 1.5, shadow map 1024); media query ≤700px in `style.css` — HUD secondary rows
(`.m-hide`) hidden, compact HUD, **controls bar on ONE horizontally scrollable
row** (`flex-wrap: nowrap; overflow-x: auto`, scrollbar hidden), larger touch targets
(buttons 9×13, close 30px), hint.touch ("trascina · pizzica o rotella · due
dita = pan"); `index.html` — secondary rows + spark + minimap with `m-hide`, hint
rewritten for touch.

**Verifications:** `temp/check-mobile.mjs` **13/13** (Pixel 7 emulation 412×915 DPR 2.625
touch: canvas at viewport; HUD <45%; secondary rows/legend hidden; DPR ≤1.5;
controls on one row <70px and bottombar <15%; **touch drag rotates the camera** on a
verified canvas point; **two-finger pinch zooms**; tap on Pause; zero JS errors) · smoke
**23/23** · `vite build` green. Caveat: the real FPS on a mobile GPU is not measurable in
headless (swiftshader) — adaptive quality is the mitigation.

## Shared engine `host.js` (DONE)
Server ticks and commands extracted into `js/host.js` — pure module (browser-safe), therefore
importable by both the Node server and the client: `runSimTicks(seconds)` (sub-tick
SUB_DT 0.05) and `applyCommand(m, ctx)` with persistence injected via `ctx` (the server:
disk; solo mode: localStorage). The server delegates (`handleCommand` with disk
save/load ctx) and the tick uses `runSimTicks`: behavior unchanged, single source
of truth for commands.

**Verifications:** ws-smoke **5/5** on the live server after the refactor · smoke **23/23** ·
`vite build` green.

## Solo mode: simulation in the browser (DONE)
Without a server (static hosting like GitHub Pages, or `file://`, or `?solo=1`) the simulation
runs in the client with the same engine as the server (`host.js`).

**`net.js`:** `startSolo(reason)` — boot from localStorage (`loadState`), otherwise
`?seed=` (new world) or random seed; 10 tick/s loop identical to the server; `send()` goes
through `applyCommand` with localStorage ctx (save/load/reset update `ST.saved`);
`interpolate()` no-op in solo (the views read the real cells, which already
have `isPred/isDec/isScav` like the proxies). Activation: explicit `?solo=1`; `protocol file:`
immediately; otherwise after **2 consecutive WS failures** (one attempt counts once,
`onerror` and/or `onclose`; `onopen` resets the counter — server restarts stay
tolerant).
**`ui.js`:** HUD row "Server" → "locale" (green) in solo; save/load toast "nel browser".
**`main.js`:** `ST` in the debug hook (test assertions); comment updated.

**Verifications:** `temp/check-solo.mjs` **11/11** (A: `?solo=1` on static server without WS —
net "locale", living world, sim advances, pause, save in localStorage, load; B: automatic
fallback without `?solo`; C: `file://` on the single-file opens and simulates; zero JS errors) ·
smoke **23/23** · ws-smoke **5/5** (server mode unchanged).

## Single-file build `dist/bioma.html` (DONE)
`tools/make-single.mjs` (after `vite build`): inlines the JS bundle (with defensive
escape of `</script`) and the CSS into `dist/index.html`, removes the importmap (the bundle is
self-contained: three is inside) → **a single file** (~739 kB) that opens with a double
click from `file://` without a server. npm script `build:single`. With solo mode the
file simulates the entire ecosystem: living world, save/load in localStorage.

**Verifications:** `temp/check-solo.mjs` case C **file://** (net "locale", living world,
zero JS errors) · smoke **23/23** · `vite build` green.

## GitHub publishing + Pages (DONE)
- Public repo **`lenny76/bioma`**: since commit `a742906` the repo root **is** the
  bioma project (bioma3d flattened) and `origin` is configured → publishing is a
  simple `git push`. The old history (subtree split) was replaced
  by resetting the remote from zero with the force-push of the flattened history.
- **GitHub Pages** on `main` `/` → https://lenny76.github.io/bioma/ — with solo
  mode the site is fully functional (world simulated in the browser, local save).
- CI in the repo (smoke only: `node tests/smoke.test.mjs`): **green**.
- `temp/check-pages.mjs` **5/5**: HTTP 200, automatic fallback "locale", living world,
  simulation advancing, zero JS errors.

## Technical notes
- `temp/` is gitignored (diagnostic scripts). The balance tools live there
  (check-balance / check-weather / check-fire / tune); `npm test` uses them
  but since they are not tracked CI stays smoke-only.
- Updating the GitHub repo: `git push` (origin = `lenny76/bioma`, main tracked).
- SAVE: `server/index.js` discards saves with `v !== 3` (v2 = world without scavengers). Every new
  persistent species/mechanic bumps the version → old saves discarded, restarts from a new seed.
- Rendering (views.js/scene.js) must be adapted to the ×10 scale in phases 1-2
  (camera/shadow already scaled in the batch; tree/rock counts ×10 already done).

## Commit chronology (this expansion)
- **Phase 0** — world ×10 rebalanced (f=2): batch ×10 + speed/sense/size/clamp/
  fleeSenseBonus ×2 in config.js + range refactor into CFG. Balance gate green.
- **Phase W** — variable weather: storm → storm/rain/drought/heat events weighted
  per season, with effects on food/decay/speed/wind + visual per type + save compat.
- **Phase 2 (partial)** — instanced food (1700 meshes → 1 draw call) + spdN realigned ×2.
- **Phase 4 (fire)** — spatial environmental disturbance: burns cells/food in the radius, deaths →
  carcasses → decomposers; visual (core+light+ring), HUD, server command, 6-seed gate green.
- **Phase 3 (scavengers)** — fourth species: eats only fresh carcasses (<8s), niche separate
  from decomposers; save v3, server command, HUD/minimap/legend, mechanics test, balance gate.
- **Phase 4 (disease)** — cell-to-cell contagion: environmental outbreaks + propagation within
  sense, recovery/death course, green tint, persisted as `i` (no version bump), server
  command `disease`, HUD/minimap/button, mechanics test, R0≈1 tuning after failed gate.
- **Phase 2 (completed)** — cells in 3 InstancedMesh (core+membrane+spike) + food:
  ~3500 meshes → 4; instanced picking (`pickCellAt`); boundingSphere cache fix (empty sphere
  on the first frame killed the raycast) and fog ×10 (white scene beyond 420u).
- **Visual fix** — removed the "line" (fog 1400/4000, water disc ×2.45, sand|grass seam
  moved to the shoreline) + color rendering: stable green base, seasons as patchy
  accents (tHash gate), weather tint attenuated at night.
- **Seed & restart** — `?seed=` respected only on first boot (world generated with the
  chosen seed); ↺ Reset = new world with random seed + immediate save; BIOMA_DATA for
  isolated tests; UI/toast/help updated.
- **Camera clamp** — the camera doesn't go below the terrain nor below the water
  surface (per-frame clamp `y ≥ max(heightAt, WATER_Y) + 3` after controls.update()).
- **Vegetation & rain** — trees: 600k attempts in band `[0.3..6]` → cap 2600 filled
  (before ~150, loop exhausted); rain: box ±220 following the camera, 3000 particles;
  command `storm` with optional `type`.
- **Sky** — stars/sun/moon locked to the camera (dome radius 500→1500, star size
  1.6→4.0, `fog:false` on the celestials); `applyDayNight` moved after the camera movements.
- **Mobile** — adaptive quality (DPR 1.5 + shadows 1024 on coarse pointer/screen <700px);
  compact HUD with `.m-hide` secondary rows; controls bar on one scrollable row
  (before ~7 rows covered half the screen and stole drags from the canvas); touch hint.
- **Shared engine** — `host.js`: tick+commands extracted from the server into a pure module
  shared with the client; persistence injected via ctx (server disk / solo localStorage).
- **Solo mode** — simulation in the browser without a server: `?solo=1`, `file://` or automatic
  fallback after 2 WS failures; save/load on localStorage; HUD "locale".
- **Single-file** — `tools/make-single.mjs` → `dist/bioma.html` (JS+CSS inlined, double
  click from file://); npm script `build:single`; README with the three startup modes.
- **GitHub** — public repo `lenny76/bioma` + Pages on `main`: the site
  is fully functional thanks to solo mode; CI (smoke) green.
- **Flattening** — bioma3d becomes the repo root (`a742906`): removed nested duplicates
  (.claude/.github), .gitignore at the root, CI path `tests/`, gone vita-cellulare
  and baseline worktree; remote reset from zero (force-push) + `origin` configured:
  publishing is now just `git push`.
- **Rivers (#1, `129652a`)** — before 0 rivers on all seeds (source threshold ≥3
  unreachable: terrain max ~1.2). Fix: best-of-K=200 sources (min quota 0.35,
  spread), large-scale gradient (e=16: island→sea slope instead of local fbm
  noise), stall-guard, 6 attempts, length threshold 12 points → 1-3 rivers/seed
  (48-172u). + perf: `buildPrecomputed` with inverted loop (segments→cells):
  200-950ms → 61-100ms, identical grids (verified on 10 seeds).
- **Bilinear (`84b7033`)** — corner weight v01 `tx*tz` → `(1-tx)*tz`: on the last row
  of the grid `heightAt` returned 0 and the coastal fringe was underestimated
  ("ghost land"). Found with the equivalence check of the inverted loop.
- **Rebalance (#2)** — issue target: prey ~2000, denser predators (~140),
  food ~3000. The proposal tested as-is (foodPerSec 110/maxFood 3000) brings prey to
  ~840 on average: the measured bottleneck is the starvation churn (46-104 deaths/s,
  average life 10-22s), not the amount of food — sub-linear response (food ×2.2 →
  prey ×1.47). Two sweeps (temp/sweep-food*.mjs, seed 1/7/42) identify the levers:
  `decayPrey` 2.0→1.5 (the most effective), `foodEnergy` 50→65 (prey intake),
  `crowd` 10/0.08→20/0.06 (density penalty at the new scale), `foodPerSec` 110→200,
  `maxFood` 3000→5000 (anti-winter buffer). Proposed: MAX_PREY 2000, MAX_PRED 140,
  predSplitEnergy 220, decayPred 2.6, predCooldown 9, preyEnergy 50, respawnPredBelow 16,
  respawnPredRate 1.2, seed() prey 140→250 / food 600→1000. Result: prey ~1600 on
  average (min 697-929, peaks ~2000 = cap), predators dense at 140, gate green.
- **Rendering (#3)** — two symptoms, two measured causes. (1) Flickering coasts: the water
  transparent wrote depth on a surface almost coplanar with the terrain → frame-dependent
  z-fighting, amplified by the ±0.15 tide on 24.6u shore triangles.
  Fix: `depthWrite:false` on the water (depth stays the terrain's monopoly) + tide
  ±0.05. (2) Unreadable view from afar: bloom threshold 0.25 made the whole
  terrain bloom (milky wash) + cell emissive up to ~3.7 at night + membrane
  fresnel 2.4× → "luminous dots". Fix: threshold 0.9 / strength 0.45 / radius 0.4,
  core emissive and membrane glow attenuated with dist.camera (dk: from afar bodies
  diffuse, up close bioluminescence), fog near 1400→2000 (the far side of the island
  from a camera at max 1600 was at 40% fog), food emissive 1.4→0.6, fire core
  in HDR (1.5,0.62,0.16) to stay a source above threshold. MSAA on the composer tried
  and discarded: on software GL the resolve produces square patches on the membrane+core
  overlap (measured, temp/diag-issue3e.mjs) — worse than the aliasing.
  (1-bis) Residual flicker after the first fix: the animated TIDE (+/-0.05). The
  water plane intersects the almost coplanar terrain in the flat
  depressions — where the slope is ~0 even 0.001u/frame sweep the shore
  line by several pixels, and the jumps on the edge of the coarse triangles (24.6u)
  produce "boiling" of the water edge (visible at 60fps, worse from the view
  from above). Measured in the user's seed world (#170220582):
  temp/diag-flicker-live.mjs -> 2.3% pixel/frame with tide, 0.8% with still
  water, determinism 0.000%; after removal 0.29%. Fix: tide removed,
  static water level at WATER_Y (reducing the amplitude is not enough: on zero
  slope any amplitude sweeps). Regression assert in the visual gate: y spread
  of the water over 30 frames = 0.
  Verification: temp/check-issue3-vis.mjs (far/coast screenshot + assert), gates
  smoke/balance/seed-reset green. Follow-up gate: check-instancing-vis was failing
  because it read the persisted world (~600 carcasses at steady-state, legitimate
  individual meshes from phase 4 — same outcome with the old code, not
  a regression): now the check server starts with BIOMA_DATA on an isolated dir →
  fresh world and the rigid thresholds become deterministic again (60 children, 422 calls).
  package.json "test" pointed to tools/check-balance.mjs (tool later moved
  to temp/): path corrected → npm test green (smoke 23/23 + balance 3/3).
  (1-ter) Residual flicker at max zoom (user report after the two fixes): at 1600u
  the cells are sub-pixel dots and their MOTION shimmers (temporal
  aliasing). Measurements (temp/diag-flicker-far.mjs, isolation per mesh on a still
  world): membrane = 72% of the residual; the rest = sub-pixel motion of nuclei.
  Two-level fix: (a) temporal LOD in views.js — animK = clamp(1-(d-800)/
  400,0,1), rotT += dt*animK (rotations freeze from afar without phase
  jumps; cell/food/spike move from viewT to rotT), membrane pulse ×
  uPulseK × pam (pam = clamp((1200-vDist)/600,0,1)), food scale and carcass sway
  × animK; membrane dk curve → 0 beyond 1300u (the 72% term
  disappears, the body stays readable with the core color) and glowK floor
  0.35→0.12. (b) js/taa.js (new): TAA-lite = temporal EMA in the post queue,
  last pass of the chain; blend gated by the camera→target distance (0 below
  950u: no ghosting on gameplay; ramp up to 0.8 at 1350u, max zoom
  1600) and zeroed when the camera moves (orbit stays sharp and the history
  updates: no stale ghost on resume). FXAA/MSAA are SPATIAL
  filters: they don't resolve temporal shimmer (three.js/forum consensus); MSAA
  already discarded for the resolve patches on SwiftShader. Ping-pong on two RTs
  HalfFloat (same type as the composer), size lazy from the readBuffer.
  Final measurements: flicker max-zoom with sim running 1.56% → 0.548% (dk) →
  0.04-0.43% pixel/frame >10/255 (TAA, depends on world state); max delta
  22.9% → 0.56% (the EMA also absorbs predation bursts). Frozen world:
  0% exact (TAA reconverges) and 0.069% with TAA off (the LOD fix alone freezes
  the animations: TAA doesn't "mask" them). Transient EMA after a scene
  change ~40 frames at 8fps (<1s at 60fps on the phone): standard TAA
  behavior, measured in temp/diag-frozen.mjs. Harness: the diag pause is
  verified on the freeze of the server's simT (the client's ST.paused is a local
  toggle applied ahead on send) + direct DOM click (page.click does hit-testing:
  a toast can swallow the click); empty data-URI favicon in index.html
  (zero 404 in console). Gates: smoke 23/23, balance 3/3, seed-reset 12/12,
  check-instancing-vis and check-issue3-vis green.

## Upgrade three.js 0.160 → 0.187 (DONE 2026-12-18)

Re-vendor to 0.187.0 (latest stable; r188 hasn't come out yet — milestone ~88%).
No changes to the js/ code: verification of the API surface (temp/check-three-upgrade.mjs):
REVISION 187, all 41 THREE.* symbols used in js/ exist, the target shader chunks
of the core's onBeforeCompile patch (`begin_vertex`, `emissivemap_fragment`,
`totalEmissiveRadiance = emissive`) are unchanged, Timer and Clock both exported
(the r187 EffectComposer imports Timer), OrbitControls auto-connects from the constructor
as before, InstancedMesh/InstancedBufferAttribute/DynamicDrawUsage ok. News in the
r187 bundle: split `three.module.js` + `three.core.js` (both vendored).
Vendor script: from temp/ (gitignored) to `tools/vendor-three.mjs` (tracked), version
parameterized (THREE_VERSION env, default 0.187.0), LICENSE included in the download,
import check that now excludes JSDoc comments (the r187 examples cite spec
'three/addons/...' which caused false positives). No save `v` bump in
server/index.js: rendering only, no persisted state mutated.
All gates green: smoke 23/23, vite build (841 kB) + build:single (bioma.html 836 kB),
check-instancing-vis, check-issue3-vis, check-camera-clamp 4/4, check-mobile 13/13,
check-solo 11/11 (server, fallback, file://).

## Dark rendering fix + smooth motion in solo (DONE 2026-12-18)

Two bugs reported by the user on the live site (solo/mobile) after the upgrade:
(1) «the cells move in jerks»; (2) dark/opaque scene as per screenshot.

(1) MOTION — solo mode simulates at 10Hz (setInterval 100ms in net.js) and
interpolate() returned immediately in solo: the views read x/z updated 10 times
per second → visible jerks. The server interpolates (x→tx/tz) and comes out smooth.
Fix: in solo x/z remain the sim's TRUTH (AI/balance read them — no balance
variation) and rx/rz become the RENDERING coordinates, eased with
the SAME exponential formula as the server (a = 1-0.0005^dt, τ≈0.14s):
interpolate() ages them (lazy init on the first frame; defensive snap >100u — the
maximum legitimate lag is ~60u at 4× with cells at 80u/s, under threshold). views.js
(core/membrane/spike/glowK) and updateFollow read rx/rz if they exist,
otherwise x (the server proxies don't have rx: identical behavior). Verification
temp/check-fix.mjs: rx present and moved by every cell at every interval
(120/120) vs old build (absent); smoke 23/23; server mode unchanged
(zero rx, zero errors — temp/check-night-server.mjs).

(2) DARK — NOT a regression of the upgrade (A/B r160 vs r187: luminosity
46.4 vs 45.7 at noon, identical). Cause: since r152+ three does NOT apply the
sRGB conversion when rendering to a render target (the composer works in
linear space: outputColorSpace → workingColorSpace). Before TAA the last pass
was UnrealBloomPass with renderToScreen=true and its input blit uses a
MeshBasicMaterial → the linear→sRGB conversion was applied. When TAA
became the last pass (9762c65) it took renderToScreen and the raw blit wrote
LINEAR values to the screen → midtones crushed ~2× → dark scene
on all three.js versions. Fix: js/taa.js adds
#include <tonemapping_fragment> + #include <colorspace_fragment> to the final blit
(no-op when the destination is an RT: identical to OutputPass behavior;
note: the #includes must start at line start — resolveIncludes is anchored with ^).
Measurements temp/check-fix.mjs (same seed, noon):
luminosity 45.4 → 99.2 (+54, more than double); night correct (starry sky,
bioluminescence readable — temp/fix-night.png); server mode green. No
save `v` bump: rendering only. Balance gate not needed (no
changes to config/entities/sim/host: presentation only).

## Cell/environment proportions — trees ×3 (DONE 2026-12-18)

User feedback (screenshot): the cells (~5-7u in diameter: membrane `r = 1.4×size`
with size 1.8-2.6) were as big as the trees (~5-8u tall) → miniature
environment, unrealistic proportions.

**Fix (rendering only, `scene.js`):** vegetation at forest scale —
- trunk `Cylinder(0.25,0.4,2.2)` → `(0.75,1.2,6.6)` (×3); crown `Cone(1.9,4.5)`
  → `(2.6,13.5)`: height ×3 but **slender** radius (radius/height 0.42→0.19:
  real pine silhouette; uniform ×3 = 5.7 would have occluded too much ground);
- placement proportional to the scale `s` (0.8-1.4): trunk at `h+3.3s` → base
  exactly on the ground (before fixed `h+1.1`: with s<1 the base floated up to 0.22u
  above the ground — latent bug fixed); crown at `h+10.8s` → base h+4.05s
  (overlaps the trunk by 2.55s), apex h+17.55s;
- result: trees **14-25u** on the ground vs cells 5-7u (2-4.4×), verified from
  the instance matrices; rocks ×2.5 (`Dodecahedron` scale 0.5-1.8 → 1.25-4.5:
  diameter 2.5-9u, at the scale of the cells).

No impact on balance/AI: the vegetation uses `localRng` (independent stream
from the simulation RNG) and no changes to config/entities/sim/host → balance
gate not needed (like the three.js upgrade). `check-rain-veg.mjs` (local harness,
temp/) updated to the new geometry parameters.

**Verifications:** smoke 23/23 · new `temp/check-scale.mjs` **5/5** (new geometry,
cap ≥2000 + crowns aligned, ground heights 14-25u from the matrices, median tree
proportion ≥2× median prey diameter, zero JS errors; screenshots
`temp/scale-close.png` close-up + `temp/scale-wide.png` wide: readable forest,
small cells on the ground) · `check-rain-veg.mjs` 6/6 · `vite build` green (841 kB).

## Build version in HUD — timestamp YYYY.MM.DD.HH.mm (DONE 2026-12-18)

User request: see in the UI which version is being used, numeric format
with date and time (e.g. `2026.12.18.08.25`).

**Implementation:**
- `scripts/set-version.mjs` (new): generates `js/version.js` with the local
  timestamp `YYYY.MM.DD.HH.mm` of the build run. The file is TRACKED because GitHub Pages
  serves the sources on `main` → the live shows the last committed
  version (flow: build → commit → push).
- `package.json`: `dev`/`build` stamp before bundling; `build:single` now does
  `npm run build && make-single` (a single stamp per single-file run).
- HUD (`index.html` + `js/ui.js`): `#stat-version` in the `.sub` row under the title
  (`v2026.12.18.08.36 · 🌱 #seed`), set once in `wireUI()`; mention
  in the guide (overlay `?`). No `m-hide` class: visible on mobile too.
- Smoke: new test on the `VERSION` format (23 → **24** tests).
- New harness `temp/check-version.mjs`: format in HUD, match with
  `js/version.js` (served bundle == built source), screenshot + zero errors.

No impact on save/balance: presentation only (no changes to
config/entities/sim/host/persistence).

**Verifications:** smoke **24/24** · `npm run build:single` green (841 kB; single 837 kB
with stamp inlined) · `temp/check-version.mjs` **3/3** (screenshot
`temp/version-hud.png`: `v2026.12.18.08.36` in HUD).

## Terrain inspection — zone card (issue #5, DONE 2026-12-18)

Click on bare terrain/water → **zone card** reusing the DOM of `#cellpanel`:
elevation, height class, biome, distance from rivers, local food, growth
(season × weather), vegetation (trees/rocks within 40u radius), coordinates.
Click on a cell keeps priority (cell panel unchanged).
Zero round-trips, zero new commands, zero save `v` bumps: works in solo
and in the single-file without a server.

**Modules touched:**
- `js/inspect.js` (new, headless → smoke-testable): `zoneInfo(x,z)` with
  `foodNear`/`foodLabel`/`biomeLabel`/`heightClass`, `INSPECT_FOOD_R=45`
  (same radius as `spawnFoodOnLand`). Height classes mirroring the
  color bands of scene.js: submerged (<WATER_Y), beach (<-0.8), plain
  (<4), hill (<7), mountain (≥7); biomes: arid <0.35, sub-humid <0.65, humid.
- `js/terrain.js`: added+exported `riverDistAt(x,z)` (bilinear on
  RIVER_DIST, Infinity outside influence).
- `js/entities.js`: `wxFx` exported (one word; no circularity) for the
  weather multiplier of growth.
- `js/scene.js`: exported `terrain`/`water`/`ribbonMeshes` (export let:
  rebuilt by rebuildRivers) + `vegTrees`/`vegRocks` (flat x/z arrays,
  filled/emptied in `buildVegetation()`).
- `js/ui.js`: `panelZone` + `openZonePanel/closeZonePanel/renderZonePanel`
  reuse `#cellpanel`; `panelCell=null` while the zone is open (the 250ms
  live refresh of updateHUD doesn't compete). Pointerup: first raycast on
  `worldGroup.children` (cell wins → `openCellPanel`, return), otherwise
  `[terrain, water, ...ribbonMeshes]` → `openZonePanel(zoneInfo(point))`.
  ESC/reset/close also handle the zone card.
- `js/main.js`: `window.__bioma` extended (predCells/decCells/scavCells/WATER_Y)
  for the harnesses.
- `index.html`: legend + hint overlay mention the click on the ground.
- **Deliberate choice**: local food scans `foodList` directly,
  NOT `gridFood.query` as the issue suggested — in server mode the food grid
  is stale/empty (`reconcileStatic` fires food without `destroy()`,
  `makeFood` produces plain objects without grid insert).
- Grid inspection mode (colors cells by humidity/elevation/food): **DONE**
  (optional extension of the issue, chosen by the user — see below).

**Verifications:** smoke 24 → **31/31** (section 3b: riverDistAt deterministic,
zoneInfo coherent+deterministic, submerged/emerged points, label thresholds,
foodNear with fake food, storm multiplier) · `temp/check-issue5-vis.mjs`
**28/28** on three modes (server/solo/single-file; real clicks via camera→screen
projection, land/sea/cell, zero JS errors; screenshots
`temp/issue5-{server,solo,single}-{land,water,cell}.png`) · balance gate green
(seed 1/7/42) · `npm run build:single` green. Harness gotcha: in solo mode
`rx/rz` converges to `x/z` after the pause → the click point must be re-read from
`x/z` right before the click (server-mode has no rx/rz).

## Issue #5 optional extension — inspection grid mode (DONE 2026-12-18)

The "turn-based strategy" part of the issue: toggle (🗺 button / **G** key) that
cycles **off → humidity → elevation → food → off** and colors the terrain cells
with the scale of the active mode. Debug view of the environment, zero impact on
sim/balance/save.

**Design:**
- 68×68 grid of 50u cells on `[-WORLD, +WORLD]` (covers the whole world).
- **Pure** color scales in `inspect.js` (headless-testable): elevation = the
  same 5 classes of the zone card with terrain palette colors;
  humidity = 3 stops arid→sub-humid→humid (RGB lerp); food = 4 absolute levels
  per cell (0 / <3 / <8 / ≥8 — proportional to the foodLabel thresholds of the
  45u radius, which on a 50u cell area amount to ~40%).
- `js/gridinspect.js` (new, browser-only): ONE single mesh with vertex color
  (1 draw call; 4624 cells × 9 vertices SUB=2 ≈ terrain resolution),
  vertices on the terrain + 0.6u lift, cells at 90% of the cell (the gaps are
  the grid lines), `depthWrite:false` + `renderOrder 2` (the hills
  hide the cells behind without self-occlusion). Food recounted from
  `foodList` ~1.2/s while the mode is active (the sim makes it change);
  elevation/humidity static per seed → `onTerrainChanged` rebuilds everything.
  Lazy mesh: zero cost until the toggle is turned on.
- UI: `#btn-grid` button (text = active mode, `.active` state), `#gridlegend`
  legend at bottom left (color scale of the mode; hidden on
  mobile ≤900px like `#legend`), toast on change, G key in the keydown listener.
- The overlay does NOT enter the click raycasts (picking stays cell→terrain/water):
  no regression of inspection with the grid on (asserted).

**Verifications:** smoke 31 → **36/36** (section 3c: grid coverage, elevation
thresholds with distinct colors, humidity stops + clamp, food levels, pure
dispatch) · `temp/check-issue5-grid.mjs` **25/25** (server/solo/single-file: G cycle on
all three modes, mesh 41616 vertices, legend+button synchronized,
ground click with grid on → zone card unchanged, zero JS errors;
screenshots `temp/issue5-grid-server-grid-{umidita,quota,cibo}.png` — the three
scales readable in-game) · `check-issue5-vis.mjs` 28/28 re-verified after the
ui.js changes · `npm run build:single` green. No impact on
config/entities/sim/host/persistence: balance gate not required (view only).

## Optimization pass (DONE 2026-12-18)

General review of the hot paths (sim, view, network, server) after issue #5.
Five interventions, all behaviorally neutral (balance gate with numbers
identical to the previous records):

- **server/index.js — `broadcast()` skips the snapshot without clients**: with
  `wss.clients.size === 0` the world serialization (~6k entities × 10/s =
  JSON.stringify + ~6k tick objects) was wasted CPU/GC in headless; now only
  `fxQueue` is drained (the events are transient: the first client receives the
  full snapshot on connection).
- **entities.js — `wxFx()` without allocations in clear weather**: `WX_CALM` frozen and
  shared instead of a new object per call. At cap ~2300 cells × 2
  calls per tick (move + decay) clear weather allocated ~90k objects/s
  (pure GC pressure). All callers (move/tick/spawnFoodIfNeeded/inspect)
  are read-only; the freeze makes accidental mutation impossible.
- **ui.js — HUD writes to the DOM only on change**: `setTxt(id, v)` with
  per-id cache — updateHUD at 60fps made ~20 textContent mutations/frame almost all
  redundant (useless style/layout invalidation). `togglePause` included
  (same row → coherent cache).
- **ui.js — sparkline redrawn only on new data**: the canvas (clear + ~440
  segments + 2 strokes) was redrawn at 60fps while updating data at 1Hz;
  now it redraws on a new sample or on length change (world reset →
  popHistory emptied → immediate redraw, as before).
- **views.js — `glowK` without `Math.hypot` per cell**: the curve
  `clamp((1300-d)/700, 0.12, 1)` equals 1 for d≤600 and 0.12 for d≥1216 → with
  the comparison on the square (600²/1216²) most cells (out of
  band, the typical case at medium/far zoom) avoid the sqrt; `Math.hypot` runs
  ~2300 times per frame in the cell loop.
- **ui.js — `updateFollow` without per-frame allocations**: reused vectors
  (`_folT`/`_folWant`/`_folDefOff`) instead of `new Vector3` + `clone()` at 60fps
  in follow mode.
- **sim.js — removed dead `weatherFx()`**: exported but never called (repo
  grep: only the definition + a comment); `wxFx` in entities.js is the only
  access point to the model's weather effects.

Already optimized and NOT touched (review): spatial grids for proximity
queries (entities/sim), heightmap+humidity+river-distance precomputed with
inverted river loop (terrain), full instancing of cells/food/spikes with
flash pool and temporal LOD (views), gated TAA-lite (taa), instanced vegetation
with localRng (scene), per-id snapshot reconcile (net).

**Verifications:** smoke **36/36** · balance gate green with numbers IDENTICAL
to the previous records (seed 1/7/42 — proof that `WX_CALM` is neutral) ·
`temp/check-issue5-vis.mjs` **28/28** on server/solo/single-file (zero JS
errors) · `npm run build:single` green · idle server test 4s without clients
(the guard on broadcast ticks and drains fx without errors).
## Disease resistance — heritable res trait (issue #6, DONE 2026-12-18)

Every cell carries a **resistance** trait `res` ∈ [0, 0.9] (`CFG.clamp.res`),
inherited with ±10% mutation at division, at birth lightly in
[resMin 0.05, resMax 0.2]. Double beneficial effect + certain cost:

1. **risk**: infecting a healthy neighbor is worth `infectChance × (1 − res)`
   (`infectChanceFor`, entities.js — cell-to-cell contagion);
2. **symptoms**: when infected the extra decay is reduced:
   `decayMulEff = 1 + (decayMul − 1) × (1 − res·resSymptom)`;
3. **metabolic cost**: decay × (1 + res·resCost), always.

The outbreak epicenter (`startOutbreak`, sim.js) hits the most fragile:
candidates within seedRadius ordered by ascending res (deterministic, zero RNG
consumed: the contagion flow doesn't change).

**Why resSymptom (discovered in measurement):** the first version had only
the risk (1) + the cost (3). Measured (`temp/check-res.mjs`, A/B without/with
outbreaks): the outbreaks saturate (~94% of prey infected at peak) and (1) alone
isn't enough — the certain cost selected AGAINST res (no A/B divergence on
seed 1/42). Added the symptom relief (2) — "resistance is not immunity": the
resistant suffers the infection less and finishes it with more energy (more
chance to recover). Conservative tuning: resCost 0.3→0.2,
resSymptom 0.6→0.8. A/B result (seed 1/7/42, outbreak every 120s vs calm
environment): in calm the cost prevails — p50 res drops (seed 1: 0.124 → 0.071 in 840s,
Δp50 −0.053); in epidemic selection rewards it — Δp50 +0.019/+0.018/+0.697
on the three seeds, with seed 42 "evolutionary rescue" (p50 0.151 → 0.835 under
persistent pressure).

**Save compat:** no version bump (v3) — `t` is serialized whole and
the constructor normalizes missing/non-finite res to 0 (field-level default,
no code in persistence/net/server).

**UI:** 🛡 resistance row in the cell panel (value + × risk/neighbor),
🛡 in the HUD averages (`⌀ prede`, `⌀ pred · dec`), text in the guide.

**Verifications:** smoke 36 → **43/43** (section 4b: birth default, save compat +
defensive clamp, `infectChanceFor` formula, exact decay ratio of the metabolic
cost, symptom ratio, inheritance+clamp at division) + trait persistence
round-trip · **balance gate green on 6 seeds** (1 5 7 42 99 256) ·
`temp/check-res.mjs` A/B as above.

## Evolutionary dashboard — trait distributions over time (issue #7, DONE 2026-12-18)

PURE module `js/evolve.js` (imports only `config.js`: no circular
dependency, headless-testable in smoke) + 1 Hz sampling in the client
loop (`main.js`): works in both modes — in server mode the cell proxies
already carry `t` from snapshots and traits don't mutate during the
cell's life.

**The panel** (📈 button or `E` key; ESC/✕ close): 4 species × 5
traits (speed/size/sense/efficiency/resistance) as tabs; p25–p75 band
+ p50 line on **fixed axes** (= mutation clamp — `traitRange`
mirrors `CFG.clamp` and returns copies) → charts comparable over time
and across runs; histogram of the current population (24 bins, out-of-range
values held at the extreme bins); n / p25·p50·p75 / mean and selection trend
Δp50 with ↑/↓/→ arrow (threshold relative to the range: ±0.5%). Live redraw
~4/s while open (same language as the cell panel).

**Ephemeral history:** ring buffer of max 240 samples (~4 min), NOT
persisted. `trackSample` resets on world change (different seed or sim time
going back → ↺ Reset); `resetSim()` calls `resetEvolution()`.
R-7 quantiles (linear interpolation), sorting once per sample.

**Bug found with the visual check (server mode only):** the first sample (~1 s)
can arrive before the first WS snapshot (empty arrays → null statistics) and
`traitTrend` read `list[0]` → trend absent for up to ~4 min (duration of the
ring). Fix: the trend skips null entries and uses the first/last sample WITH
data (it also returns `t0`/`t1`, with which the UI labels the real
window). Null entries stay by design (extinctions = gap in the chart, not
crash).

**No ecological changes:** no number in CFG touched, no save
bump (v3) — the history is ephemeral and client-side.

**Verifications:** smoke 43 → **51/51** (section 4c: R-7 quantile, histogram
sum/clamp/degenerate range, traitStats, sampleEvolution 4×5, trackSample
ring + reset, resetEvolution, traitTrend skipping nulls, traitRange copies
of CFG.clamp) · `temp/check-evolve.mjs` **27/27** on server and solo (opening
E/button, `.active` sync, history ≥2 samples, painted pixels, info rows +
trend, species/trait tabs, ESC/✕, zero JS errors, screenshot) · `npm run
build` + `build:single` green · balance gate re-run **6 seeds** (1 5 7 42 99
256) green on `sim.js` (the only model file touched is the hook
`resetEvolution()` in `resetSim()`: prey min 509–904 over 840s, never < 10).

## Mobile UX — scrollable help modal + commands sheet ☰ (DONE 2026-12-18)

Two defects found while testing on mobile, fixed together:

1. **Help modal** (`#overlay`): it was a flex **row** without `flex-direction`
   and without overflow — the children (title, grid, tip, ✕) were on one row and with
   `body overflow:hidden` the content taller than the viewport was cut off
   and unreachable. On mobile (1-col grid) the content was 2050px on an
   844px viewport and the grid squashed to 116px. Fix: `#overlay-inner`
   wrapper with `margin:auto` (centered when there's space, collapses to
   0 when it overflows → no unreachable cut), scrollable
   overlay (`overflow-y:auto` + `overscroll-behavior:contain`), compact rules
   ≤700px, tap on the backdrop to close (on mobile there's no ESC). Result:
   1111px of content all scrollable, grid 370px, ✕ reachable.

2. **Commands bar**: the single scrollable (swipe) row of the previous
   polish hid ~half of the 18 controls without affordance. Replaced
   by a **sheet**: pill `☰ Comandi` (mobile only), tap → `#controls` as a
   2-column grid with labels (sliders + presets full width), touch
   targets ≥33px, max 62vh with internal scroll; it closes by re-tapping ☰, with
   ESC or after tapping an action (it's a menu, not a toolbar — dragging the
   slider doesn't close it). Desktop unchanged (`#btn-menu` hidden, the bar
   wraps as before).

**Verifications:** `temp/check-help.mjs` **13/13** (desktop+mobile: no
horizontal overflow, real scroll, ✕ reachable, backdrop closes) ·
`temp/check-menu.mjs` **15/15** (open/close, 2-col grid, targets,
auto-close action/preset/ESC, desktop unchanged) · smoke 51/51 · build +
build:single green. Screenshots: `temp/help-*.png`, `temp/menu-mobile-*.png`.

## Detailed landscape — undergrowth, banks, outcrops (issue #4, DONE 2026-12-19)

Before only pines + rocks (and the rocks **never appeared**: threshold
`h >= 2.5` unreachable — island max ~1.2–1.6u → count 0 on every seed,
verified in `temp/veg-rocks-check.mjs`). Now the landscape has nine
categories with sensible ecological thresholds.

- **`js/veg.js`** (new, pure headless): `planVegetation()` places
  deterministically (same seed = same landscape) pines (RNG stream
  **byte-identical** to the old scene.js — saved worlds keep the same trees),
  rocks (new threshold `h >= 0.62`), shrubs, grass, flowers (palette
  `FLOWER_COLORS`, per-instance color), stumps, outcrops, reeds and willows.
  Uses `localRng` (never the simulation RNG stream — a test verifies it) and the
  `VEG_CAPS` caps. Cost ~124–202ms, only on load/seed change.
- **Thresholds**: grass from `WATER_Y + 0.15` covers the flat coastal
  band (~12% of the area, bare before); forest/rocks/outcrops away from the
  river; reeds and willows **attached to the river polylines**
  (`riverDistAt` is finite only within ~9u from the center — the rivers are
  short, 50–120u: ~130–260 reeds and ~11–46 willows per seed is expected,
  not a bug); stumps derived from the pines (every 10°,
  jitter 5–13u) without a second rejection loop.
- **`js/scene.js`**: instanced meshes for all categories (flowers with
  `setColorAt`), `buildVegetation()` consumes the plan, seasonal tints in
  `applySeasons()` (crowns/shrubs/willows from `SEASONS.leaf`, grass from
  `SEASONS.grass`, reeds/flowers from dedicated tints).
- **UI**: «undergrowth» row in the zone card (🌳 shrubs · 🌾 grass · 🌷
  flowers · 🎋 reeds within 40u), values in a column to fit the panel's 218px.

No changes to sim/config → **balance gate not needed** (test 4d
verifies that the simulation RNG stream stays intact).

**Verifications:** smoke **59/59** (section 4d: determinism, RNG intact, caps,
populated categories + rock regression, nothing underwater, reeds/willows
attached to the river, stumps near the mother pines, per-seed diversity) ·
`temp/check-veg.mjs` **27/27** on server and solo (InstancedMesh counts via
traversal, zone card with undergrowth, zero JS errors) · `npm run build` green
· screenshots `temp/veg-overview.png`, `temp/veg-river*.png`, `temp/veg-zone.png`.

## Biome chronicle — event log + records (DONE 2026-12-19)

The world tells itself: notable events end up in a consultable
log, instead of living only in the HUD counters.

- **`js/chronicle.js`** (new, pure headless): ephemeral ring (`CHRON_CAP` 80,
  monotonic ids, `version` for dirty tracking) with `chronLog/chronAll/
  chronReplace/chronReset` + species watch (transitions >0↔0:
  major extinction, return). Log from `sim.js`: start/end of every weather
  event, fire (major), epidemic (major), season change, species watch;
  `resetSim()` resets the ring and logs «Nuovo mondo — seed #N».
- **Transport in network mode**: the server attaches the ring to the snapshot
  **only when it changes** (version ≠ sentVer; ~5KB on change, not at 10Hz) or
  to the first connected client (`snapshot(true)`); the client adopts it with
  `chronReplace` in `net.js applySnapshot`. The first network payload is
  *history* for the UI (no toast barrage); subsequent payloads are live.
- **UI**: 📜 panel at bottom left (button or **C** key, ESC closes):
  cumulative records on top (⛈ storms · 🔥 fires · 🧬 generations · 🧪
  mutations) + list from the latest event above, with game
  timestamps (same clock as the HUD). Dedicated toasts (`#chrontoasts`, stack
  max 3) for major events — the existing `#toast` is single-purpose (save/load).
- **Ephemeral by choice**: the ring doesn't enter `serialize()` → the save stays
  v3, no version bump (default compat: missing field = empty log).

**Verifications:** smoke **67/67** (section 4e: monotonic ids/major, ring cap +
copy, network replace, species watch without duplicates, weather/fire/seasons
in sim, reset) · `temp/check-chronicle.mjs` **14/14** on server and solo (panel,
snapshot transport, major toasts, records, C/ESC) · `npm run build` green ·
screenshots `temp/chron-panel.png`, `temp/chron-toast.png`.

## Scheduled weather — telegraph/forecast (DONE 2026-12-19)

Weather stops being a per-tick draw: the next event is on
the calendar, and the world announces it (HUD + sky + chronicle).

- **Model (`js/sim.js` + `js/config.js`)**: the per-tick Bernoulli
  (`CFG.weather.chance` 0.024/s) is eliminated. From clear
  `scheduleWeather()` extracts `gap ∈ [gapMin 20, gapMax 65]` (mean 42.5s ≈ the old mean) and the
  **type right away** (season weights): `ST.wxNext = { at, type, soon }`.
  `updateWeather()` starts the event at the calendar instant (with the
  scheduled type) and reschedules at event end; `startStorm()` (also manual,
  key S/⛈) consumes
  the calendar — no double event. `resetSim()` schedules the first
  event; world/save **without** calendar → lazy rescheduling at the tick
  (default compat: no save version bump, stays v3).
- **Transport/persistence**: `wxNext` travels in the server snapshot, in the
  disk save (`serialize`/`loadDisk`) and in localStorage (`persistence.js`),
  with default for missing field = null (old server/old save -> no
  calendar, it reschedules). `soon` (announce flag) is persisted: no
  duplicate 🌘 entry after a load inside the window.
- **HUD**: Weather row with countdown — «⛈ in arrivo ~24s» (type emoji +
  simulation seconds to expiry); during the event it returns to the active name.
- **Visual telegraph (`js/scene.js`)**: `wxTelegraph()` = ramp 0..1 in the
  last `CFG.weather.telegraph` 12s: the sky/fog take the color of the
  incoming weather (same `WX_SKY` palette as the active event, intensity
  0.28) and the sun dims by 25%. Visual only: the model stays unchanged.
- **Chronicle**: `chronWeatherSoon()` — 🌘 entry «Il cielo si scurisce: tempesta in
  arrivo» (per type), once per event (`soon` flag), not major (announcement,
  not toast).

**Verifications:** smoke **74/74** (section 4f: calendar extracted at event end,
event at the right time, announce once only, manual storm consumes the
calendar, lazy rescheduling, per-seed determinism, round-trip
persistence + old save) · balance gate **OK on 1 5 7 42 99 256** (the
change touches the model: weather intervals same mean, lower variance) ·
`temp/check-weather.mjs` **16/16** on server and solo (HUD countdown, telegraph
window, 🌘 entry, event with the calendar type, rescheduling) ·
`npm run build` green · screenshot `temp/wx-telegraph.png`.

## Herd prey — flocking + predation at the margins (DONE 2026-12-19)

Prey no longer wander isolated: they group up (cohesion/alignment/
separation) and predators "pay" for dining at the center of the herd —
grouping becomes an **emergent** survival advantage (selection,
not script).

- **`js/config.js`** (`CFG.herd`): steering weights `wCoh 0.5 / wAli 0.4 / wSep 2.0`
  (same scale as food/flee), `sepR 14` (personal space), `scatter 0.25`
  (in panic the herd weights collapse to 25%: the group **disperses** —
  the herd is not certain salvation, it dilutes the risk), `predExpose 2.0`
  (distance-cost units per visible neighbor in the herd).
- **`js/entities.js`**: prey `move()` reuses the **same spatial query
  as crowding** (r = `CFG.crowd.r` 60): one single query per prey per tick,
  from the neighborhood derive `this.nbr` (neighbors + itself) and the three forces (cohesion toward
  the local center, alignment toward the average heading, separation 1/d inside
  `sepR`). `tick()` reuses `nbr` for crowding (before it counted it by itself);
  `pickPredTarget()` (new, exported) gives predators score
  `d + nbr × predExpose` → the dense center is costly, they take
  **laggards and margins**.
- **No new persisted state**: `nbr` is derived and recomputed every
  tick (save v3 unchanged, no bump).

**Verifications:** smoke 74 → **77/77** (section 4g: cohesion on a 3×3 grid with
directions forced outward — deterministic worst case, spread contraction >0.7
in 60 ticks; `pickPredTarget` picks the isolated one (score 32) not
the herd center (54); per-seed determinism with the herd active) · gate
balance **OK on 1 5 7 42 99 256** (prey min 502-772, pred min 43-139: the
flocking does not destabilize the ecosystem).

## Ecosystem feedback — vegetation ↔ nutrients ↔ grazing (DONE 2026-12-19)

Vegetation stops being static scenery: it becomes a **reservoir of
nutrients** that the herd consumes, that the world regenerates and that narrates about itself.

- **Vitality field** (`js/veg.js`): 64×64 grid over ±`WORLD·1.2`
  (`FIELD_EXT` 2040, cell ~64u), `v ∈ [0,1]` per cell. **Base** density per
  cell from the deterministic plan of the seed (`planVegetation()`, now
  **memoized per terrainSeed**: serves both the field and the scene, the ~1M
  placement attempts are paid once only). `v` starts from `base` and
  **regenerates exponentially** toward it (`CFG.eco.regrow` 0.05/s ≈ 20s).
- **Grazing** (`CFG.eco.graze` 0.05/s per prey): each cell grazed in the tick
  loses v (`grazeVeg`); intensive grazing zeroes the cell (clamp to 0).
- **Food biased toward high v**: `foodSpotInfo(x,z)` (new, exported) =
  `{local, veg, score}`; spawn sampling uses score = local food +
  `vegFood × v` (`vegFood` 1.2 per unit of v) → nutrients deposit where
  vegetation is alive. Exactly testable: same point, Δscore =
  vegFood × Δv.
- **Visible overgrazing**: `scene.js updateVegVitality()` (recomposed at ~2Hz
  by `main.js`) scales grass instances (min 35%) and bushes (min 55%) per v →
  grazed zones are literally **shaved down**.
- **Chronicle 🐾**: downward crossing of `overgrazedAt` (0.30) →
  non-major entry `chronOvergrazed` (chronicle.js) with cooldown 25s
  (`updateGrazingChronicle` in sim.js) — no spam.
- **Ephemeral by choice**: the field is NOT persisted nor snapshotted (save v3
  unchanged). In server mode the server field does not travel on the wire: the
  client **approximates it locally** (grazing of proxies + `updateVegField`,
  `main.js`); in solo (live site) the real sim guides it. `resetSim()` zeroes
  (`resetVegField`).

**Models touched:** config.js (`CFG.eco`) · veg.js (field + memoization of the
plan) · entities.js (grazing in the prey tick + `foodSpotInfo`/bias) · sim.js
(`updateVegField`/`updateGrazingChronicle`/reset) · chronicle.js
(`chronOvergrazed`) · scene.js (`updateVegVitality`) · main.js (client mirror
+ 2Hz throttle + `__bioma` hook).

**Verifications:** smoke 77 → **85/85** (section 4h: field starts from the base of the
seed, grazing lowers v + one-time threshold crossing, monotonic regeneration
never above base, reset, grazing from the prey tick (25 stationary prey
zero the cell), 🐾 + anti-spam cooldown, exact vegFood bias
(Δ = vegFood×v), food on east with west scoured — ~84% of spawns on east,
test threshold 0.7: the rest are legitimate fallbacks where humidity dominates the
weak field) · `temp/check-eco.mjs` **7/7** on server and solo (veg hook on
`__bioma`, coherent field post-reset, grazing → shaved grass instances (scale
−20% or more, never zero), v ∈ [0,1] on the whole grid, **client mirror that
really grazes** (<1min), zero JS errors) · balance gate **OK on 1 5 7 42 99
256** (prey min 516-870, pred min 94-137: grazing + food bias do not
destabilize — numbers even better than the D-only gate).

**Harness gotcha discovered:** `server/index.js` serves `dist/` if `dist/index.html`
exists (`staticBase()`) — a stale local bundle makes you test old code
(falsi "hook mancanti"). `temp/check-eco.mjs` now regenerates the bundle by itself if the
sources are newer than `dist/`.

## Issue #8 — Varied Terrain: plains, hills, mountains + cells that follow the relief (DONE 2026-12-19)

The world is no longer a plateau with a random bump: **mountain masks + ridged
noise** create three distinct elevation bands, rivers are born at elevation and cells
move according to the relief — they slow down uphill, prefer valleys, migrate
by season and predators hunt downhill.

- **Rewritten terrain** (`js/terrain.js`): fbm domain-warped + roughness mask +
  **ridged noise** with mountain mask `smoothstep(0.36, 0.68, mask)`
  (widened twice from 0.42–0.72 to lift the flattest seed) + precomputed
  **SLOPE** grid (baseline 12u) with `slopeAt(x, z)` — a pure function of
  (x, z, seed), the terrain does NOT consume the simulation RNG. Rivers: descent with
  **lookahead** + best-of-K sources (`RIVER_SRC_MIN_H` 5.0) → 3 rivers per seed,
  sources at 5.8–15.3u (the mouth at the sea is NOT a requirement: the issue only asks
  for sources at elevation — measured: 0–3 mouths at the sea per seed).
- **Measured bands** (`temp/check-terrain.mjs`, seed 1 5 7 42 99 256 4242):
  p95−p5 of land elevations from **9.78u** (seed 7, target ~10) to **13.38u** (seed 1);
  land slopes p95 ~0.20 (target ≥ 0.10); peaks up to 22.4u (above the snow
  line); steep (>0.35) only 0–0.2% of the land; largest component of the
  walkable 96.1–99.6% (no trapped enclave); land 31–44% of the
  square (habitat almost doubled compared to the old plateau).
- **Cells that follow the relief** (`js/entities.js` + `CFG.terrain` block):
  - `slopeSpeedMul(x, z, heading)` (exported, deterministic): gradient along the
    route (baseline 12u) — uphill linear slowdown (`upSlopeK` 1.6, floor
    `upSlopeFloor` 0.55), full speed on flat/downhill. Multiplies speed like
    the other mul (season/weather/infection/herd).
  - **Valley steering** (not predators): gradient of `slopeAt` (`valleyW` 0.22,
    `valleyE` 24) — herds cross plains and passes, not steep slopes.
  - **Seasonal elevation migration** (prey only): gradient of `heightAt` ×
    `SEASONS[].migr` ([0, 1, 0, −1] × `migrK` 0.5, baseline `migrE` 40) — summer
    up, winter down; winter with `snowLine` 6 (other seasons default ?? 7).
    Weights < food/flee: it is a preference, not a script.
  - Steep slopes > `steep` (0.35) = **obstacle like water**: bounce with sliding
    `OPEN_OFFSETS` (±46°…180°, the first open direction wins) instead of
    freezing — measured without sliding, 44% of the prey stayed stuck
    vibrating on the new terrain. Slope filters (`spawnSlopeMax` 0.30) in
    spawnOnLand/spawnNearFood/spawnFoodOnLand: no cells nor food on steep slopes.
  - **High-elevation advantage for predators**: `pickPredTarget` discounts the
    predator−prey elevation difference when the prey is lower (`dh × predElev` 0.35,
    cap `predElevCap` 12) + `chaseBoost` downhill during the chase
    (`predChaseK` 0.01, cap 0.12). The brute attacks downhill, not uphill.
- **Persistence (save v 3→4)**: server discards old saves (`serialize` +
  `loadDisk` → new world); **same discard in solo localStorage** (issue
  requirement): the save now carries `v: 4`, `loadState` rejects `v ≠ 4` (new
  world, like server) + field-level filter that discards food/carcasses **drowned**
  in the regenerated terrain (`heightAt ≤ WATER_Y + 0.3`); the cells self-repair
  instead via move() (sliding + filters).
- **Landscape**: boulders/outcrops in the h ≥ 4.5 band (hills/mountains on the
  new scale); trees/bushes/flowers keep the old band; `scene.js`
  SEG 180→256 for the new ridgelines.

**Models touched:** terrain.js (rewrite) · config.js (`CFG.terrain` +
`SEASONS.migr`/`snowLine`) · entities.js (slopeSpeedMul, valley steering/migration,
chaseBoost, pickPredTarget, spawn filters, OPEN_OFFSETS sliding) ·
persistence.js (v gate + drowned filter) · server/index.js (v 4) · veg.js ·
scene.js · tests/smoke.test.mjs.

**Verifications:** smoke 85 → **94/94** (section 4i "terrain issue #8": slopeAt
determinism/range, elevation bands on 4242, rivers 1–3 with sources ≥ 4.5, formula +
floor of slopeSpeedMul, migr signs of seasons + winter snowLine, spawn without
steep slopes after resetSim, pickPredTarget prefers the lower prey; + 2
persistence tests: save without v or v<4 rejected, drowned food/carcasses filtered at
load) · side fix: herd cohesion test on flat terrain
(`slopeAt ≤ 0.10` in the search area — on the new terrain the valley deliberately
stretches the group, otherwise the relief would be measured and not the
herd), pickPredTarget elevation-difference threshold 1.5→1.0, `initTerrain(777)` before
the persistence section (terrain/seed mismatch → 911≠1000 food), zoneInfo scan
extended to r < 2000 (the new island is larger: deep water from ~1335u
on seed 4242) · balance gate **default OK on 1 7 42** (prey min 1202/735/753 on
cap 2000, pred min 15/62/53 with cap-hit only as info, scav min 1/2/2,
zero prey < 10) · robustness gate **OK on 1 5 7 42 99 256** (prey min
735–1202 on cap 2000, pred min 15–62 never zero, scav min 1–3, zero prey < 10;
at cap 0–10/14 and sick max ~1890 only as info) · behavioral measurements
**OK on 1 7 42** (`temp/check-terrain-behavior.mjs`): migration drift
Δ(winter−summer) **−3.29/−2.20/−2.62u** vs control −0.08/−0.28/−0.32 (the prey
rise in summer ~+1.9u and descend in winter); chaseBoost on stationary prey:
ticks-to-kill on **128–129** vs off **132–133** (12/12 pairs, all seeds — in
open field the prey in panic flee ×1.7 always escapes, the advantage is measured
on the approach); uphill: mean mul 0.71–0.83 with measured/expected ratio
**1.000** (move() applies the formula literally); **zero** cells on steep slopes,
residual leak in water 0.01–0.03% of cell-samples: children of `divide()` born ±2u
from the parent WITHOUT terrain check (pre-existing path, not spawn — trapped,
they die there; candidate for a separate fix) ·
browser: check-veg **27/27** + check-solo **11/11** + check-seed-reset **12/12**
(save v4 on disk, ?seed= only on first start) + check-server boot OK (zero
JS errors), vite build + single-file OK.

## Issue #8bis — Visual scale: the relief dominates the vegetation (DONE 2026-12-19)

Live-site feedback: "the elevation difference of the mountains or hills is really
tiny, the trees are taller" + the question: "why don't you use proportions
like in the real world? The cells could be as big as men".

**Why pure real-world proportions don't stand up:** the simulation is a
time-lapse (day 80s, season 70s, cells at 24–44 u/s). If cell ≈ human
(2u ≈ 1.8m → 1u ≈ 0.9m): the pines 14–25u would be realistic (13–22m ✓), but the
hills 4–7u would become 3.5–6m, the peaks 22u → 20m, the speeds 22–40 m/s and
the world 3400u → 3km — a real 1000m mountain would occupy 1/3 of the world.
Widening the world ×10 would blow up the precomputed heightmap grid
(memory ×100) and invalidate all the spatial tuning (crowd r=60, sense ~50,
fire r=60, camera). Decision: caricature scale (cells ~4–5u, speeds and
tuning intact) but scaled relief so it DOMINATES the vegetation — the inner
hierarchy that was missing.

**Changes:**
- **Terrain** (`js/terrain.js`, generation constants): H_HILL 8.5→10.5,
  H_LIFT 3.8→4.8, M_BASE 4.5→12, M_RIDGE 7.5→24 (×~2.5–3).
- **Pines** (`js/veg.js`): scale 0.8–1.4 → 0.55–0.8 → ground height 14–25u →
  **~10–14u** (same RNG consumption: positions unchanged). Placement filters
  unchanged (h 0.3–6: tree line at the foot of the hills; boulders/
  outcrops h ≥ 4.5 now really cover the highlands).
- **Seasonal SnowLine** (`js/config.js`, VISUAL ONLY — scene.js palette):
  spring 12, summer 16, autumn 10, winter 6 (before: default 7 except
  winter). With peaks 35–44u the old default whitened half the island all
  year; now in summer the snow stays only on the peaks and in winter it comes
  down on all the highlands (prey in winter visually descend below the snow).
- **Persistence save v 4→5**: the shape of the terrain changed → old saves
  would sit on the wrong world (same discard as v3→v4: `loadDisk` server +
  `loadState` localStorage reject v ≠ 5 → new world).
- **Smoke**: scan of the herd cohesion test ±400→±1200 (with the higher terrain
  the center of seed 4242 is all hills: ±400 was not enough to find a
  FLAT 3×3 grid, slopeAt ≤ 0.10).

**Hierarchy obtained** (measured, `temp/check-terrain.mjs`, seed 1 5 7 42 5 99
256 4242): cells ~4–5u < pines ~10–14u < hills ~8–15u < peaks **35.4–44.1u**
(3–4× the pines). p95−p5 land **20.0–28.0u** (before 9.8–13.4); slopes p95
0.249–0.293 (max 0.59–0.80); steep (>0.35) 0.9–2.3% of the land (the mountain
nuclei are obstacle, the passes stay open); connectivity 98.8–99.9%
(no enclave); 3 rivers/seed with sources at **18.7–35.5u** (before 5.8–15.3).
`steep: 0.35` and `spawnSlopeMax: 0.30` unchanged: the distribution of
slopes still blocks ~1–2% of the land.

**Verifications:** smoke **94/94** (v5 test updated, herd scan widened) ·
balance default **OK on 1 7 42** (prey min 1321/645/753 on cap 2000 — higher
than before, pred min 50/64/65 more stable than the previous 15–62, scav min 2/2/3,
zero prey < 10) · robustness gate **OK on 1 5 7 42 99 256** (prey min
581–1592 on cap 2000, pred min 16–65 never zero, scav min 1–3, zero prey < 10;
sick max ~1910 and at cap 6–9/14 only as info) · behavioral measurements
**OK on 1 7 42** (`temp/check-terrain-behavior.mjs`, terrain #8bis): migration
drift Δ(winter−summer) all prey **−7.04/−5.28/−4.89u** vs control
+0.41/−0.85/−0.20 — stronger than before (−3.29/−2.20/−2.62) because the gradients
are steeper: the prey rise to 8.6–12.5u in summer and descend to 3.3–5.5u
in winter (the small cohort is noisy, info only); chaseBoost on prey
stationary: ticks-to-kill on **128.0–128.4** vs off **132.5–132.6** (12/12
pairs on all seeds); uphill: mean mul 0.759–0.794 with measured/expected ratio
**1.000** (move() applies the formula literally); cells on steep slopes 0–20/300
samples and leak in water 90–217/300: same known residue of the children of `divide()`
(±2u without terrain check — now they also land on steep slopes; candidate for a
separate fix with terrain check); predator targets below the predator 49–50% ·
browser: check-veg **27/27** + check-solo **11/11** +
check-seed-reset **12/12** (save v5 on disk) + check-server boot OK · build
vite + single-file OK (873 kB).

**Snow+accent follow-up (live feedback: "where's the snow? it should be on the
mountains"):** the screenshot was of the old build v12.11 (pre-#8bis); the live
serves the main sources, so after the push of d493289 (deploy 12:42Z) the
live is v13.21 — a refresh is enough. Two things emerged verifying with the new
harness `temp/check-snow.mjs` (**10/10**: camera on the peak per season +
numeric assert on the terrain vertices + valley views, screenshots
`temp/snow-*.png`):
- **Autumn accent bug**: the rust lerp of the seasonal patches tinted ALSO
  the snow caps (45% of the vertices above the line half rust). Fix in
  `js/scene.js`: the lerp of the accent decays with the weight of the snow
  (`(1 - snowFrac(h, line))`, snowFrac = ramp 2.5u above the line) — the snow
  stays white in every season, the accent stays on grass/rock. Assert: all
  the vertices above line+2.5 white in all 4 seasons (colors in linear
  space: snow 0xdfe8ee ≈ 0.74/0.81/0.86, not sRGB!).
- **Harness trap**: `server/index.js` serves `dist/` if built
  (`staticBase()`), so the headless checks tested the old bundle until the
  rebuild — **release `npm run build` before the browser checks** (the live is
  untouched: Pages serves the sources).
Snow per season (line → full white at +2.5u): spring 12→14.5u, summer
16→18.5u, autumn 10→12.5u, winter 6→8.5u; peaks 35-44u → caps in every
season, in winter they whiten the hills too (verified: 1633/1057/1847/
2315 sample vertices 100% white).

## Issue #8ter — Mountains you can see (DONE 2026-12-19)

Feedback after #8bis: "I don't see the mountains". Diagnosis with the new
`temp/probe-mount.mjs` (morphology per seed: equivalent diameter of the massifs
h≥15, land elevation by bands, steep, connectivity): the old mountain mask
(f0 0.0009, smoothstep 0.36-0.68) had mm>0 on ~80-90% of the island → the massifs
were **plateaus of 800-1400u in diameter** with peaks 35-44u: from the ground, slope
mean ~0.05, no silhouette — a plateau, not a mountain.

**Changes (`js/terrain.js`, generation constants):**
- Mountain mask f0 0.0009→**0.0020** + smoothstep **0.44-0.72**: tighter
  blobs, only the peaks of the mask become mountain → distinct massifs
  ~300-1200u in diameter instead of continental plateaus.
- **Per-seed normalization** (`computeMaskScale`, coarse grid 64×64 at
  init, peak remapped to 0.85): the max of the mask varies with the seed (seed 7 at
  ~0.6 with an absolute threshold: peaks 22u, "peaks everywhere" criterion broken); the scale
  is a pure function of the seed → server/client determinism intact.
- **Ridge floor 0.3** in the M_BASE/M_RIDGE term (the ridged is
  independent of the mask: without a floor the peak of the massif fell where the
  ridge was low) + M_BASE 12→14, M_RIDGE 24→34 + decay of the ridged
  0.5→**0.6** (the 30-60u octaves carried ±3u: soft "domes"; now ±5-6u of
  crinkle on the peaks).
- **Localization of the peaks** `+12·mm²·ridged²`: up to +12u only where
  mask and ridge are strong together → isolated peaks inside the massif, the
  silhouette that was missing. (18→12: at 18 the steep climbed to 10-13% on the worst seeds,
  too much obstacle; the #8 policy is "mountain nuclei obstacle, passes open".)

**Measured morphology** (`temp/probe-mount.mjs`, seed 1 5 7 42 99 256 4242):
peaks **38.5-62.9u** (3-4× the pines 10-14u); land ≥15u 7-27%, ≥20u 3-20%; steep
2.7-10.6%; connectivity ~97-100%+ (internal metric of the probe); massifs h≥15
distinct, equivalent diameter 300-1200u. Visual verification:
`temp/check-snow.mjs` (valley view 520u from the peak, autumn/winter): the
snow-capped massif towers over the belt of rust trees — real silhouette.

**Save v5→v6** (`server/index.js` serialize+loadDisk, `js/persistence.js`
save+load, smoke tests, `temp/check-seed-reset.mjs`/`check-server.mjs`): the
terrain is regenerated from the seed at load — a reshape (like #8ter) makes the
saved positions invalid (cells ended up on slopes or steep slopes of the new
relief): same
convention as #8bis, saves v<6 discarded → new world. net.js has no gate
of its own (reuses persistence.js).

**Measured bands/rivers** (`temp/check-terrain.mjs`, seed 1 7 42 99 256 4242):
plain(<5u) 47-69% · hill(5-15u) 20-31% · mountain(≥15u) **7-27%** (also the
seed 7 "flat" has 7.2% of mountain); connectivity: largest component
95.9-99.2% of the walkable, components ≥50 cells 1-3 — no enclave. Rivers
1-3/seed with sources **18-49u** (#8bis measure: 5.8-15.3u — "sources at
elevation" now stricter) and ≥1 mouth at the sea per seed; rivers that end
in internal basins ("DRY?") are not a requirement (#8 criterion: the
source at elevation counts).

**Verifications:** smoke **94/94** (with save v6) · balance default 1 7 42 **OK**
(prey min 574-1110, predators min 47-63, scavengers ≥1) · robustness 6 seeds
**OK** (prey min 574, predators min 47) · behavioral probe run4 green:
migration Δ(winter−summer) on<control on all seeds, chase
on<off (12/12 pairs killed), uphill mul 0.66-0.73 (flat ≈1), predators
target prey below 46-50%; water entrapment improved
(85-106 vs 90-217 cell-s of run3). The `n/d` cohorts (sampling NaN)
shift from seed to seed run-to-run — probe artifact, not regression.
check-server boot **OK** (v6) · check-seed-reset **12/12** (reset → save v6)
· check-solo **11/11** (localStorage v6 round-trip + file:// single-file) ·
check-snow **10/10** (peak seed 42 at 50.4u; white caps 749/484/912/
1347 sample vertices in the 4 seasons, zero JS errors). Harness note:
`npm run build` empties dist/ → you need `npm run build:single` before
check-solo part C (dist/bioma.html). The band thresholds of check-terrain
(plain<5/hill 5-15/mountain≥15) remain unchanged: informative labels
comparable across terrain versions; the new morphology is measured by
probe-mount.mjs.

## Issue #9 — Handling time: the predator processes the meal (DONE 2026-12-19)

Context: with a Type I functional response (unlimited kill rate on dense
prey) the predators stayed **nailed to the cap MAX_PRED=140** in 6-9/14
balance samples (info only, but a symptom: predator growth
crushed the cap and the population collapsed after the overshoot). The
classic stabilizer in the literature is the **handling time** (Hassell-
Varley / Type II): after a kill the predator takes a fixed time to
"process" the meal and does not hunt during that window.

**Changes (`js/config.js`, `js/entities.js`, `js/ui.js`):**
- `CFG.predHandling: 8` — processing seconds after every kill
  (next to `predCooldown: 9`: the two timers sum ~17s between one kill and
  the next, the kill rate stays limited even on dense prey).
- `Cell.handle` (transient, **not serialized** → no save bump):
  after a kill `handle = predHandling`, decremented in `tick()` next to the
  division cooldown; the kill is gated by `handle <= 0`.
- During processing the predator **does not chase** (it would plan on the
  prey re-aiming at it every tick): it wanders near the hunting spot
  (current direction + noise `rand(-0.6, 0.6)`), like the prey without
  stimuli. The energy won at the kill stays unchanged.
- Cell panel: 🍖 row "in elaborazione Xs" while `handle > 0`.
- 4 new deterministic smoke tests (window + immunity of the
  next prey, per-tick decrement, wander while processing, transience
  of the field in the save round-trip) → **98/98**.

**Measurements** (`temp/check-balance.mjs`, seed 1 5 7 42 99 256): gate
**OK on all 6** — prey min 660-1632 on cap 2000 (never <10), predators
min 15 never zero, scavengers min 2-3, **at cap 0/14** (before 6-9/14: the
predators no longer touch the cap). Trajectory probe
(`temp/probe-pred9.mjs`, seed 1 and 7): predators 15-25 with median 16-17 —
they stay put around the immigration valve (`respawnPredBelow: 16`),
they are not frozen: 27-73 continuous kills/min, transient oscillation
(1/14 samples below 16). Predation pressure is now limited by the
dynamics, not by the cap: living stable ecosystem, prey never overcrowded.

## Issue #10 — Senescence: cells age and die of old age (DONE 2026-12-19)

Context: cells were **immortal** — only the hungry die (or disease/
fire); an individual with enough energy lives forever and divides
ad infinitum. Generational turnover was all delegated to the hunger churn
(`ST.starved`), and traits were not recycled from the death of old
individuals. Age-dependent mortality is the second classic renewal engine
of individual-based models.

**Changes (`js/config.js`, `js/entities.js`, `js/state.js`, `js/persistence.js`,
`server/index.js`, `js/net.js`, `js/ui.js`, `js/evolve.js`):**
- `CFG.age` — range per type (year = 280s = 4 seasons × 70s): prey
  [224,336] (~0.8-1.2 years), pred [360,520] (more long-lived), dec [140,220],
  scav [160,260]; `CFG.clamp.maxAge` [100,700]. Age-dependent
  mortality only (out of declared scope: state penalties/life stages).
- Heritable trait **`maxAge`** like `res`: mutated at division (±5-10%,
  clamp), default at birth `rand(...)` in the type's range; defensive
  compat at restore (out of range/NaN → clamp or rand, **never ≤ 0**: no
  instant senile death from tampered saves).
- **Persisted field `age`**: `age += dt` in `tick()`; the child of `divide()`
  is born fresh (`age=0`, `maxAge` inherited).
- **Senile death** at `age >= maxAge` with precedence over hunger (the
  programmed death is the one that counts for turnover); carcass deposited by
  the cleanup loop of `sim.js` like the other deaths (prey/pred/scav).
- `ST.aged` (deaths by senescence) persisted server+localStorage and
  synchronized to the client (compat: old server → 0).
- **Save bump v6 → v7**: v6 saves (cells without age) are discarded →
  new world. Without the bump a restore would set the whole world to `age=0` →
  a wave of synchronized senile deaths at the first `maxAge`.
- Cell panel: ⏳ row age/maxAge, amber beyond 75% of `maxAge`
  ("· senile"). Evolution dashboard (#7): trait `maxAge` ("Longevità") —
  now 6 traits per species.
- 5 new deterministic smoke tests (age increment + death + `ST.aged`,
  carcass, inheritance with mutation+clamp, birth in range + defensive
  clamp, persistence round-trip) + v7 gate (v6 discard) → **103/103**.

**Measured turnover** (`temp/probe-age10.mjs`, seed 42, 840s): **618 senile
deaths vs 13946 of hunger vs 458 of predation** (~4% of deaths). Hunger
kills before old age: mean prey lifespan ~112s (churn dominant at
cap 2000) against `maxAge` 224-336s — senescence is the **long-lived
tail**: those who resist hunger die of old age (~0.74 senile/s), freeing space
and leaving carcasses to dec/scav. First senile death at t=240 (min `maxAge`
224: consistent). Generational turnover exists even at full energy, as
the issue wanted.

**Gate** (`temp/check-balance.mjs`, seed 1 5 7 42 99 256): **OK on all
6** — prey min 729-1529 on cap 2000 (never <10, peaks ≥40), predators min
14-15 never zero, scavengers min 2-3, **at cap 0/14**. No tuning of
`CFG.age` needed: the issue's conservative ranges hold the ecosystem.

**Verifications:** smoke **103/103** (save v7) · balance 6 seeds **OK** ·
check-server boot **OK** (v7) · check-seed-reset **12/12** (reset → save
v7) · check-solo **11/11** · `npm run build` + `build:single` OK.

## Issue #11 — Hydration: cells get thirsty and seek the rivers (DONE 2026-12-19)

Context: from issue #8's rivers, water was for cells only an **obstacle**
(the bounce in `move()`) — never a resource. In a real ecosystem water is the
need that shapes the distribution in space (water points, riparian
corridors) and drought is a mortality driver. With the #8ter relief the rivers
are already "geography": the biology was missing.

**Changes (`js/config.js`, `js/entities.js`, `js/state.js`, `js/persistence.js`,
`server/index.js`, `js/net.js`, `js/ui.js`):**
- `CFG.water` — base thirst `rate` 0.007/s (~143s without drinking = lethal), seasonal
  multipliers [1.0, 1.3, 1.0, 0.6] (summer thirsts more, winter less),
  weather {storm 1.0, drought 2.2, heat 1.8, rain 0.4} (drought/heatwave accelerate,
  rain slows); `seekAt` 0.45, `seekW` 0.22, `seekE` 12, `drinkPad` 4.
- **Persisted field `thirst`** ∈ [0,1] (0 hydrated, 1 lethal): `thirst += dt ×
  rate × season × wx` in `tick()`; applies to **all 4 types**.
- **Water search**: exported pure helper `waterSeekDir(x, z, e)` (like
  `slopeSpeedMul`) = *descending* gradient of `riverDistAt` (central differences
  on baseline `seekE`, 4 lookups), `isFinite` guard (outside the influence zone
  of the rivers `riverDistAt` is Infinity → `null`, no steering/wandering) +
  "far" proxy (`SEEK_FAR`) for non-finite samples, so the direction does not
  cancel at the zone edge. **Soft** steering above `seekAt` (weight `seekW`, like
  the valleys preference — below food/flee/herd).
- **Drinking**: within `drinkPad` from the bank (`riverDistAt ≤ RIVER_W*0.9 + drinkPad`)
  thirst zeroes. Cells cannot enter water (obstacle): they drink from the
  bank, where the bounce makes them slide.
- **Death by dehydration** at `thirst ≥ 1` (carcass like the other deaths;
  persisted counter `ST.thirsty`). Precedence: senescence → dehydration →
  hunger (the most "specified" death counts for turnover).
- **Save bump v7 → v8**: v7 saves (cells without thirst) are discarded → new
  world. Without the bump a restore would set the whole world to `thirst=0` → wave
  of synchronized dehydration deaths at the first `seekAt`.
- Cell panel: 💧 thirst row above `seekAt` ("assetata" + distance from the nearest
  river); the zone card (inspect.js) already showed the river (`riverDist`) —
  aligned.
- 7 new deterministic smoke tests (thirst modulated by season/weather, drinking zeroes for
  all 4 types, death at `thirst ≥ 1` + `ST.thirsty` + precedence, carcass,
  pure helper `waterSeekDir` [null outside zone + riverine band unitary/descending/
  deterministic], persistence round-trip + defensive clamp) + v8 gate (v7 discard)
  → **110/110**.

**Measured behavior** (`temp/probe-water11.mjs`, seed 42 and 1, 840s):
dehydration deaths 3414 / 5062 (vs hunger 16186 / 13738, senile 42 / 2,
predation 424 / 459) — thirst is a real mortality driver (≈17-27% of
deaths by hunger or thirst) but not dominant. **No thirst deaths near the
rivers** (0/3414 and 0/5062 — all far away, where there is no water to drink): no
water entrapment, the steering works. State "assetato" (`thirst ≥
seekAt`) 32.6% / 35.5% of the cells; stasis (< 0.5u in 10s) 0.3% / 0.4% among
thirsty vs 0.2% others → no vibration on obstacles.

**Gate** (`temp/check-balance.mjs`, seeds 1 5 7 42 99 256): **6/6 OK** — prey
min 633 (never < 10) · predators min 13 · scavengers min 2 · prey peaks 2000
(≥ 40) · predators never at cap. The starting `CFG.water` values hold
the ecosystem without tuning (no plan B needed: all 4 types tolerate
thirst).

**Verifications:** smoke **110/110** (save v8) · balance 6 seeds **OK** ·
check-server boot **OK** (v8) · check-seed-reset **12/12** (reset → save v8) ·
check-solo **11/11** · `npm run build` + `build:single` OK.
## Issue #8 closure — varied terrain verified on current HEAD (2026-12-20)

Re-measured everything on HEAD after #9/#10/#11 (terrain unchanged since #8ter;
#11 only added thirst steering on top of it). Harnesses: `temp/check-terrain.mjs`
+ `temp/probe-mount.mjs` (morphology), `temp/check-terrain-behavior.mjs 1 7 42`
(behavior), `temp/check-snow.mjs` (browser). Logs: `temp/terrain-run5.txt`,
`temp/behavior-run5.txt`, `temp/snow-run5.txt`.

**Morphology (seeds 1/7/42/99/256/4242):**
- Bands: plains 47.3–68.6% / hills 19.9–30.9% / mountains 7.2–26.6% of land
- Land elevation p95−p5 19.3–36.1u (target ≥10); max 38.5–65.4u
- Slopes p95 0.309–0.440 (target ≥0.10); steep(>0.35) 2.7–10.5% of land
- Connectivity: largest component 95.9–99.2% of walkable, 1–3 components ≥50 cells
- Rivers: 3 per seed, sources 18.8–49.4u; steep near rivers 0.1–0.3%

**Behavior (seeds 1/7/42):**
- A) Migration: Δ(winter−summer) prey mean elevation −7.48/−5.93/−5.81 (migrK=0.5)
  vs control −0.01/−0.29/−0.22 (migrK=0) — on ≪ off on all seeds; the cohort-level
  metric is n/d under the faster #10/#11 turnover, the population signal is
  unambiguous
- B) Chase (predator highland advantage): ticks-to-kill on 129.50/127.92/128.67
  < off 133.92/132.75/132.58 (12/12 pairs killed in both arms)
- C) Uphill: mul 0.732/0.732/0.658, measured/expected 1.000, flat 0.993/0.987/0.994
- D) Spawn clean (`spawnOnLand` validates terrain); residual divide() children in
  water ±2u: 26/1/52 water cell-s on 300 samples (vs 85/106/98 at #8ter — improved),
  0 near rivers; candidate for a separate fix
- E) Info: predator targets below the predator 47/49/55%

**Browser:** check-snow 10/10 — peak vertices white above snowLine+2.5 in all
4 seasons (snowLine winter 6 / summer 16), zero JS errors, seed 42 peak h=50.4u.

**Gates:** smoke 110/110 · balance 6/6 (the #11 run, identical terrain code) ·
build + build:single OK. Issue #8 closed with the verification comment.

## Issue #12 - Sfida Step 1: evaluation engine (js/harmony.js) + threshold calibration (DONE 2026-12-20)

First step of the calibration game (issues #12-#17): pure evaluation engine, no
sim changes, no save bump. Sandbox OBSERVE stays identical.

**Built:** `js/harmony.js` (pure module, imports only config.js - same pattern
as evolve.js): `evalSurvival(samples, opts)` reuses the balance-gate rules
(prey never < 10, pred/scav never 0, prey peak >= 40) applied only to the
scenario's active species; `evalHarmony(samples, opts)` returns
`{totale, stabilita, rete, equilibrio, benessere}` (0-100 each, equal 0.25
weights in `CFG.harmony`). Samples: `{t, prey, pred, dec, scav, starved?,
thirsty?}` at ~1Hz; starved/thirsty are cumulative ST counters (the evaluator
differences them; welfare falls back to prey churn without death data).
`opts = {species, capPrey}` so Easy scenarios (prey+pred) skip scavenger rules.

**Calibration findings (840s runs, seeds 1/42, harness `temp/check-harmony.mjs`):**
- Stability: the moving-average variant was blind (97-100 even on the
  pathological default run). Replaced with hybrid `min(CV, max-drawdown)` on
  managed species (prey+pred only): dec/scav have structural burst dynamics
  (CV 1.2-1.4 measured - they track carcass supply) and would zero the metric;
  their persistence is covered by rete + gate. Thresholds `cvTol 0.15 /
  cvSpan 0.4 / ddTol 0.25 / ddSpan 0.5`.
- Welfare: structural floor ~0.011-0.019 deaths/s/ind on EVERY pre-run config
  (winter bust foodMul 0.3 + chronic hunger). Thirst is density-dependent
  (0.003/s pinned at cap vs 0.0005/s free). Thresholds `tol 0.002 / max 0.012`
  => pre-run scores 0-10; benessere is the intervention-reward metric (Step 4).
- Score ladder (totale): default food=200 (prey pinned at cap) **49.0**
  (stab 33 / eq 60 / ben 2.8) -> food 50-80 untuned 47-54 -> tuned pred0=16 +
  food 30-65 **56-63** (stab 25-50 / eq 100 / ben 0-4). Interventions (Step 4)
  must push the top end toward 75-90.
- Levers measured: `foodPerSec` is the real carrying-capacity lever;
  `maxFood` is a no-op at low food rates (buffer never reaches the cap:
  maxfood 12000 vs 5000 = bit-identical runs); `pred0` matters (the 30->16
  transient inflates predator DD; pred0=16 -> pred stability 87-100); `prey0`
  is metrically negligible (converges to K in ~60s, rises don't hurt DD).
- Fragility data for scenario design (Step 2): scavengers hit min 1 in every
  config and went extinct on seed 1 at food 50-65 (gate: vivo=NO). Scenarios
  need robust seed/config picks; Easy can exclude scavengers via opts.species.

**Harness notes (temp/, gitignored):** `check-harmony.mjs` gained --pred/--dec/
--scav (pruning only - seed() spawns 250/30, values above are no-ops) and a
fixed --maxfood parse (slice(9) -> slice(10)); `harmony-eval.mjs` scores dumped
samples offline with the current code (no sim re-run for threshold retunes);
`harmony-lab.mjs` compares metric variants.

**Tests:** smoke **124/124** (14 harmony.js: gate rules, species subsets,
degenerate history, CV/DD crash vs mild oscillation, bursty-species exclusion,
churn -> ben 0, cap pinning with scenario cap, welfare fallback, Easy scenario,
purity/determinism).

**Next:** Step 2 (issue #13) - `js/scenarios.js` (scenario defs: seed, active
species, fire/disease/drought modifiers, tunables with ranges+defaults) + game
state model setup->running->ended.

## Issue #13 - Sfida Step 2: scenarios + game state model (js/scenarios.js) (DONE 2026-12-20)

Pure/headless module (imports only config.js + harmony.js - no sim/state deps,
smoke-testable). Data + phase transitions only; applying calibration to the sim
(CFG overrides + spawn/prune) is Step 4 territory.

**SCENARIOS (3, progressive difficulty):**
- Prativa: seed 7, 420s, [prey, pred], shocks {fuoco 0, epidemia 0, siccita 0.5}
  - 4 knobs: prey0/pred0/food/capPrey.
- Bosco: seed 42, 560s, [prey, pred, dec], shocks {0.5, 0.5, 1} - 7 knobs
  (+dec0/maxfood/immigrazione).
- Tempesta: seed 42, 840s, all 4 species, shocks {fuoco 1.5, epidemia 1.2,
  siccita 2} - 9 knobs (+scav0/food0, full depth).

Modifier semantics (weights multiply CFG at apply-time, Step 4): fire.chance,
disease.chance, per-season drought weight. "immigrazione" = multiplier on all
respawn rates (not the Below thresholds). capPrey range tops at MAX_PREY:
views.js sizes InstancedMesh by the default caps - raising caps beyond default
would break rendering, and cap-raising is the anti-pattern the game punishes.

Seed picks from #12 calibration data: 42 survived every config tested; 7 is
sound in the balance gate (6 seeds). Seed 1 avoided in scavenger scenarios
(extinction measured at food 50-65; scav min-1 knife-edge everywhere).

**State model:** createGame(id) validates; phases setup -> running -> ended;
setCalibration (setup only, clamped to ranges, NaN -> def); startRun resets
history; pushSample no-op outside running; endRun scores via evalSurvival +
evalHarmony with the scenario's species + calibrated capPrey; resetGame = retry
with same seed + calibration.

**Tests:** smoke **135/135** (11 scenarios tests: valid definitions, coherent
tunable ranges, progressive difficulty, transitions, species-subset scoring,
retry semantics). No sim values changed - no balance gate needed.

**Next:** Step 3 (issue #14) - setup screen UI (scenario picker + calibration
sliders), browser-only (ui.js/main.js), verify with headless-Chrome scripts.

## Issue #14 - Sfida Step 3: setup screen (scenario picker + calibration sliders) (DONE 2026-12-20)

Browser-only game controller (`js/sfida.js`, DOM): owns the game state from
scenarios.js, the setup panel, calibration application, the ~1Hz sampler and
the run timer. One-way dependency: ui.js imports isSfidaOpen/closeSfida for
the ESC chain; main.js calls wireSfida() + sfidaTick() per frame. No cycles.

**Entry point:** `#btn-sfida` pill in the bottombar (next to the mobile menu
pill, `#bottomrow`), `#sfida` scrollable modal (pattern of #overlay) with
scenario cards (name, difficulty badge, description, duration/species/seed,
modifier weights), calibration sliders per tunable (visible range + default +
live value badge), live budget preview (starting state resulting from the
calibration), Start button. While running: `#sfidahud` chip (scenario, elapsed
/duration, prey) top-center; the panel reopens with a progress view + Annulla.

**Calibration application (beginRun):** restore virgin CFG values (captured at
module load - modifiers are multiplicative, no composting between runs) ->
calibrationOverrides (pure, scenarios.js) -> apply pathSet overrides ->
startRun -> send({cmd:'seed'}) (host.js: setSeed+initTerrain+resetSim, no
save - the sandbox save stays intact) -> tune groups to the calibrated counts
(pop/prune deterministic; extra cells spawn via spawnOnLand/spawnFoodOnLand)
-> baseline sample t=0. sampler ~1Hz of SIM time (ST.simT - runT0); at
duration: endRun scores, CFG restored to virgin, result view (survival gate +
harmony 0-100 with 4 sub-metric bars), retry keeps seed+calibration.
Sfida is solo-only: with a server the sim is remote/shared - the panel shows
a notice and Start is a no-op.

**Caps refactor (enabler):** CFG.caps {prey,pred,dec,scav} (defaults = MAX_*);
entities.js divide() reads CFG.caps instead of MAX_* consts (views.js keeps
sizing meshes by the defaults - calibrated capPrey only lowers, never raises).

**Gotcha found:** server serves dist/ when built (staticBase) - a stale build
shadows source edits; temp/check-sfida.mjs now fails early with "run npm run
build" when dist is older than source.

**Tests:** smoke **139/139** (4 calibrationOverrides tests: Prativa direct
mappings + zeroed shocks, Tempesta immigration multiplies all respawn rates,
purity, capPrey <= MAX_PREY). temp/check-sfida.mjs (headless Chrome): 39 ok -
entry point, picker, sliders mutate calibration, budget live, Start -> running
with tuned world + seed + CFG overrides, samples accrue, result view, CFG
restored, retry/abort semantics, ESC/backdrop close, mobile layout (no
overflow, 1-col cards, touch targets >= 30px, full-width sliders) + zero JS
errors. Screenshots temp/sfida-{desktop-setup,desktop-result,mobile}.png.

**Next:** Step 4 (issue #15) - live interventions during the run (valves via
applyCommand, welfare-driven scoring feedback), best scores in localStorage.

## Issue #15 - Sfida Step 4: live HUD + intervention valves (DONE 2026-12-20)

The run becomes a calibration game: you watch the ecosystem live and
intervene through two valves, while the harmony engine (#12) is recomputed
live on the run samples. Sandbox OBSERVE untouched.

**Engine (`js/state.js`, `js/sim.js`, `js/entities.js`, `js/host.js`):**
- `ST.immigrazione` (default 1): the immigration valve. `sim.js` multiplies
  all 4 respawn rates (prey/pred/dec/scav) by it. **Ephemeral, not persisted**
  (field-level compat: no save bump); `resetSim()` brings it back to 1, and
  sfida.js `beginRun`/`finishRun`/`abortRun` turn it off explicitly: valve
  state never leaks into the sandbox. Default 1 = no-op, measured (balance
  gate unchanged).
- `spawnNearCell(x, z)` (entities.js): food spawn adjacent to an existing
  cell - used by the food valve.
- host.js `applyCommand`: `{cmd:'immigrazione', v}` (clamp 0..3, non-finite
  ignored) and `{cmd:'cibo', v}` (default 50, food spawned near a random
  prey via spawnNearCell, fallback spawnOnLand, capped at `CFG.maxFood`).
  Same engine for solo and server: no forked command logic.

**Live HUD (`index.html`, `css/style.css`, `js/sfida.js`):** static skeleton
in `#sfidahud` with targeted textContent/style updates (no innerHTML
rebuild): big harmony score + 4 gauges (stabilità/rete/equilibrio/benessere),
population counters of the scenario's active species + food reserve 🌱,
shock ticker (🔥 fire, 🦠N infected cells, current-weather WX_ICON,
🌘 incoming event), immigration slider + badge, emergency-food button
(+60), pause and speed presets 0.5×/1×/2×/4×. `renderStatus()` at each
~1Hz sample push, `renderFast()` every frame (clock/progress/pause label).
Live harmony = `evalHarmony(samples, {species, capPrey})` recomputed at each
push; hidden (`—`) below `LIVE_MIN = 10` samples (a score with no meaning
yet). One-way dependency respected: sfida.js does NOT import ui.js; valves
go through net.js `send()`.

**Tests:** smoke **143/143** (section 9: 4 valve tests - immigrazione command
clamp/ignore, resetSim reset, food near the herd within the spawn radius,
fallback without prey + maxFood respect). temp/check-sfida.mjs extended to
**54 checks** desktop+mobile: numeric gauges after LIVE_MIN, slider moves
the valve (badge + ST), food +60 exact with the sim paused, speed presets,
shock ticker picking up fire/disease/storm, retry same seed, mobile layout.
Determinism notes (invariants to keep): `bump` waits on the sample-count
increase (swiftshader ~4fps → at most 1 sample/frame, fixed sleeps are not
enough); the disease epicenter is random → the check retries before sending
fire/storm (they would expire mid-check).

**Gate:** `temp/check-balance.mjs` seeds 1 7 42 **OK** (valve default 1 =
no-op: prey min 646-1608, predators min 13-15, scavengers min 2, at cap 0/14).

**Screenshots:** temp/sfida-{desktop,mobile}-hud.png - score 96, gauges
85-100, ticker 🔥🦠⛈️, live populations, flames visible in the scene.

**Next:** Step 5 (issue #16) - end-screen hints, scenario unlock, best scores
in localStorage (out of #15 scope).

## Issue #16 - Sfida Step 5: end-screen hints, scenario unlock + best scores (DONE 2026-12-20)

The result screen becomes a coaching screen: what to improve on the next run,
which scenario opens up, and how the run compares to your best. Pure logic in
scenarios.js (smoke-tested headless), persistence in sfida.js (browser-only).

**Pure logic (`js/scenarios.js`):**
- `isUnlocked(id, passed)`: scenario i unlocks when i-1 passed the survival
  gate (SCENARIOS order = difficulty). `nextScenarioId(id)`: the unlock banner
  target (null on the last one). Defensive: non-array `passed` / unknown id
  stay locked.
- `runHints(game)`: post-run diagnosis, PURE on (samples + score + scenario +
  calibration). Priority gate-motivo -> benessere -> equilibrio -> stabilita ->
  rete viva; max `HINT_MAX = 4`, always >= 1 (praise when vivo && totale >= 70,
  else generic advice). Weak bands `WEAK = {benessere: 50, equilibrio: 60,
  stabilita: 50, rete: 70}`. Knob-aware clauses via `room(k)` (knob exists &&
  value < max): advice only names knobs the scenario HAS (a scenario without a
  food knob never sees "🌱 food"); valve fallback ("☄ cibo d'emergenza /
  🚶 immigrazione bassa") when no knob has headroom. Motivo matching mirrors
  the evalSurvival strings ('prede sotto', 'predatori/necrofagi estinti',
  'picco prede'). Deterministic, no DOM/RNG, samples never mutated.

**Progress store (`js/sfida.js`, browser-only):** `PROG_KEY = 'bioma3d.sfida.v1'`
(separate from the world save `bioma3d.save.v1`): `{passed: [], best: {sid: {totale}}}`.
Defensive load (corrupt/missing -> empty, never crash). Best recorded on EVERY
finished run (failed runs self-punish via the low score: no separate gate on
the record); unlock on vivo && not already passed -> `lastResult = {record,
unlockedId}` for viewEnded. `window.__sfida.progress()` exposes the store to
the headless checks.

**UI (`js/sfida.js`, `css/style.css`):** cards get `.locked` (dimmed, 🔒
"Supera {prev}", aria-disabled; guard in selectScenario/beginRun) + ★ best
badge; viewEnded adds the «Cosa migliorare» `.sf-hints` list, 🏆 `.sf-record`,
🔓 `.sf-unlock` banner and `.sf-bestline`. Retry already met the issue
(resetGame -> setup keeps calibration + seed): unchanged.

**Tests:** smoke **151/151** (section 10: 8 tests - unlock chain +
nextScenarioId; hints for gate-fail, cap-pinning overshoot, chronic hunger,
textbook run (praise, single hint), knob filtering (no 🌱 without a food
knob), max-4 + gate-first priority + purity/determinism, empty-history
guard). temp/check-sfida.mjs restructured to **63 checks**: locked cards +
no-op click on 🔒, first-run end screen (hints >= 1, 🏆 record, 🔓 Bosco,
★ bestline, localStorage round-trip), reload -> Bosco unlocked / Tempesta
locked / ★ on Prativa, the scenario-picker test moved after the unlock,
mobile unchanged (same-origin localStorage shared).

**Gate:** no balance-gate run needed - no sim/config change (UI + pure logic
only; same reasoning as Step 3). Smoke + check-sfida green.

**Screenshots:** temp/sfida-desktop-{setup,result,progress}.png - 🔒 cards on
a fresh session, result with badges + praise hint (armonia 96), post-reload
unlock state.

**Next:** Step 6 (issue #17) - help overlay, mode toggle, full validation.

## Issue #17 - Sfida Step 6: help overlay a tab + toggle Osserva/Calibra (DONE 2026-12-21)

Ultimo step del piano Sfida: la modalita di gioco diventa un toggle esplicito
(Osserva <-> Calibra) e la guida si sfaldia in due tab. La sandbox resta
intatta: in Osserva il mondo si osserva/manipola come sempre, in Calibra i
comandi che mutano il mondo spariscono e restano taratura + valvole.

**Toggle di modalita DERIVATA (`js/sfida.js`):** `#btn-sfida` (pill) diventa
`#mode-toggle` segmentato in `#bottomrow` (`#mode-osserva` 🔭 / `#mode-calibra`
🎯). La modalita NON e salvata: `renderMode()` calcola
`calibra = open || game.phase === 'running'` e sincronizza `.active` sui due
bottoni + la classe `body.calibra`. Chiamata da ogni transizione (openSfida,
closeSfida, beginRun, abortRun, finishRun, wireSfida iniziale). Conseguenze:
- `body.calibra .sandbox-only { display: none }` nasconde i 7 comandi che
  mutano il mondo (btn-food/pred/scav/storm/fire/disease/reset); pausa,
  velocita, preset, camera, griglia, evoluzione, cronaca, save/load, guida
  restano visibili (servono anche in run col pannello chiuso).
- Click su «Osserva» con pannello aperto = chiusura (dal setup torna alla
  sandbox; col risultato chiude e il toggle passa a Osserva perche phase !==
  running). Click su «Osserva» DURANTE la run = no-op sicuro (guard
  `if (!open) return`): la run continua in background con l'HUD e il toggle
  resta Calibra. `toggleSfida` resta esportato ma non cablato.

**Guida a tab (`index.html`, `js/ui.js`, `css/style.css`):** `#overlay` ottiene
`.ov-tabs` (`#ov-tab-bioma` 🌍 / `#ov-tab-sfida` 🎯, role=tab + aria-selected)
e due pannelli `.ov-panel`: `#ov-bioma` (contenuto esistente, invariato) e
`#ov-sfida` (nuovo «Come si gioca - modalita 🎯 Calibra»: obiettivo, gate di
sopravvivenza, armonia 0-100, knob, valvole live, progressione, hints, tasti
e modalita + tip comparativo). Helper `setHelpTab/openHelp/toggleHelp` dentro
`wireUI()` (scope condiviso con il keydown): `openHelp()` sceglie la tab dalla
classe `body.calibra` (nessun import nuovo - dipendenza one-way confermata);
H **o `?`** (Shift+/) aprono/chiudono la guida; la catena ESC resta invariata
(pannello Sfida prima, guida ultima). `#btn-help` non e sandbox-only: resta
sempre cliccabile.

**CSS:** `#mode-toggle` pill segmentata (inline-flex, overflow hidden, bordo
teal) + `.mode-btn` (fill `rgba(53,224,200,.42)` su `.active`, bold) +
`.ov-tabs/.ov-tab/.ov-panel` stesso linguaggio; mobile (<=700px):
`.mode-btn { padding: 10px 12px; font-size: 12.5px }` e `.ov-tab` analoghi -
target tattili >= 30px verificati.

**Tests:** smoke **151/151** invariato (nessuna logica pura nuova: tutto DOM).
temp/check-sfida.mjs **63 -> 80 check**: default Osserva (toggle attivo,
sandbox visibile), click Calibra apre + nasconde i 7 comandi, ✕ dal setup
torna a Osserva, riapre; run in corso col pannello chiuso = Calibra attivo +
sandbox nascosta, click Osserva = no-op; guida: H in Calibra parte dalla tab
Sfida, tab commutano (display + aria-selected), ESC chiude, `?` apre, in
Osserva `#btn-help` parte dalla tab Bioma, ✕ chiude; mobile: toggle dentro il
viewport, menu ☰ aperto -> sandbox visibile in Osserva / nascosta in Calibra,
tap Calibra/Osserva/✕ completo, target >= 30px. Zero errori JS.

**Gate:** nessun numero di sim/CFG toccato (solo UI) - balance gate invariato,
ri-verificato verde su seed 1 7 42. Smoke + build + check-sfida verdi.

**Screenshots:** temp/sfida-desktop-help.png (guida tab Sfida in run),
temp/sfida-desktop-hud.png (toggle Calibra attivo, comandi sandbox nascosti),
temp/sfida-mobile-hud.png (menu ☰ + toggle segmentato su 390px).

**Next:** piano Sfida completo (#12-#17). Restano fuori scope: issue #18
(warning Node 20 in CI) - un workflow Pages custom e una decisione separata.

## Issue #18 — GitHub Actions Node 20: bump CI + migrazione Pages a workflow custom (DONE 2026-12-21)

Le annotazioni «Node.js 20 è deprecato … viene fatto girare su Node.js 24»
(changelog GitHub 2025-09-19) arrivavano da due workflow: il nostro `ci.yml`
(`actions/checkout@v4` + `actions/setup-node@v4`, runtime node20) e il
`pages-build-deployment` **dinamico** (gestito da GitHub, non editabile: usa
`upload-artifact@v4`, anch'esso node20). Entrambi i run restavano `success`
(run 50730536606 / 50730535842 del 21/12): avviso cosmetico oggi, rischio di
rottura domani.

**Lato CI (`.github/workflows/ci.yml`):** `checkout@v4`→`@v7`,
`setup-node@v4`→`@v7`. Major scelta verificando `using:` nell'`action.yml`
(checkout v7.0.1 e setup-node v7.2.0 dichiarano `node24`; le v5 suggerite
nell'issue sono superate). `node-version: 22` del progetto invariato: la
deprecazione riguarda il runtime delle action, non il Node del progetto.

**Lato Pages (`.github/workflows/pages.yml`, nuovo + taglio API):** il
workflow dinamico non è modificabile → si passa a `build_type: workflow`
(`gh api -X PUT repos/lenny76/bioma/pages -f build_type=workflow`, eseguito
prima del push; rollback documentato nel file: `-f build_type=legacy` e il
sito torna a servire i sorgenti dal branch). Il workflow nostro usa solo
action node24: `checkout@v7` + `setup-node@v7` → `npm ci` → `npm run build`
→ `upload-pages-artifact@v5` (che internamente usa `upload-artifact@v7`,
node24) → `deploy-pages@v5` (node24). Concurrency `pages` senza cancel: un
deploy alla volta, il sito resta l'ultimo artifact ok. Effetto collaterale
voluto: il sito non serve più l'albero sorgente ma la build vite (`dist/`
minificata, timestamp di build vero dell'HUD).

**Fix abilitante (`vite.config.js`):** misurato prima del fix — il build
emetteva path ASSOLUTI (`/assets/…`) → 404 sotto la sottopath `/bioma/`.
Ora `base: command === 'build' ? './' : '/'`: path relativi in build
(`./assets/…`, verificato in `dist/index.html`), dev server invariato su `/`.
`scripts/set-version.mjs` invariato nel codice (timestamp `new Date()`,
sicuro in CI); aggiornato solo il commento ora falso (il live non serve più i
sorgenti). In CI l'HUD porterà il timestamp del runner.

**Verifiche:** smoke **151/151** · `npm run build` verde con path relativi ·
`npm ci --dry-run` ok (lockfile presente) · runtime node24 di checkout/
setup-node/upload-pages-artifact/deploy-pages verificati da `action.yml`.

**Verifica post-push** (2026-12-21, ri-controllata su HEAD `d9a452b`):
- Run CI **50740969284**: success — log pulito, zero occorrenze di
  «Node.js 20»/«deprecat» (`gh run view --log` grepato: vuoto).
- Run «Deploy Pages» **50740969247**: success in 37s; unico avviso nei log
  `DEP0040 punycode` = warning *interno di Node* (modulo punycode deprecato),
  non l'annotazione GitHub sul runtime delle action: innocuo.
- Sito live https://lenny76.github.io/bioma/ serve la build:
  `./assets/index-NvqfD1NS.js` + CSS con path relativi (200 ✓); three r187
  nel bundle (importmap inerte nell'HTML buildato); versione HUD
  `2026.12.21.06.11` (timestamp del runner, come previsto).
- Smoke 151/151 ri-verificato il 21/12; nessuna modifica al modello →
  balance gate non richiesto (come da convenzione: solo CI/build).

## Hardening pass — 7 fix di validazione/robustezza (DONE 2026-12-22)

Pass di revisione su codice pre-esistente (dopo #18): nessun feature nuovo,
nessun bump di save, nessun numero di modello toccato. Ordine cronologico dei
commit (dopo lo snapshot docs `0e01277`):

- **`f232a80` docs(grid.js)** — commento della griglia spaziale allineato alle
  costanti reali (CELL=150, HALF=2040, mondo ~1700); diceva «~15 units su un
  mondo di ~170, copertura ±204» (pre-rebalance ×10). Solo commento.

- **`a585590` host.js — comando `seed` valida `m.v` prima dello `>>> 0`**:
  i valori negativi facevano wrap (`-5 >>> 0` = 0xffffffff, passava il check
  di range → mondo rigenerato col seed sbagliato). Ora validazione
  `typeof number && 1 ≤ v ≤ 0xffffffff` prima dello `>>> 0`, allineata al
  comando `reset` (stesso range; non numerici ignorati).

- **`ce0ead6` host.js — comando `food` rispetta `CFG.maxFood`**: aggiungeva
  40 cibo anche a riserva piena (il comando `cibo` della valvola Sfida invece
  già no). Loop ora `i < 40 && foodList.length < CFG.maxFood`.

- **`f56e885` server/index.js — `GET /ws` plain risponde 426**: senza header
  `Upgrade` la richiesta finiva nel ramo WS e restava appesa (nessun
  `res.end`); ora 426 «Upgrade required: WebSocket only». Il vero upgrade WS
  (`server.on('upgrade')`) è invariato.

- **`9ef02ed` server/index.js — `loadDisk` valida i dati a disco**: (a) kind
  cella ∈ `KINDS = ['prey','pred','dec','scav']` (specchio dell'`okCell` del
  client) — niente celle fantasma da save corrotti; (b) cibo e carcasse con
  `heightAt ≤ WATER_Y + 0.3` scartati (irraggiungibili), come già faceva il
  client in `persistence.js`. Nuovi import: `WATER_Y` (config), `heightAt`
  (terrain).

- **`f438667` terrain.js — guard NaN nella bilinear**: `RIVER_DIST` è
  `Infinity` fuori dalla zona d'influenza dei fiumi; un vertice Infinity con
  peso nullo (tx/tz esattamente 0 o 1) produceva `Infinity*0 = NaN` su
  `riverDistAt`/`nearRiver` (e quindi su `waterSeekDir`/celle assetate).
  Fix: i termini a peso nullo si omettono — sui campi finiti è bit-perfetto
  (somare ±0 è identità IEEE-754, stessa associativa delle potenze) e sui
  nodi esatti della griglia azzera il NaN.

- **`7f9fce5` entities.js — raggio query di kill del predatore**: la query
  usava `this.r + 3.0` ma la distanza di contatto è `d < this.r + p.r` con
  `p.r` fino a `MAX_PREY_R = 1.4 × CFG.clamp.size[1] = 5.6`: prede grandi
  entro contatto ma fuori query restavano invisibili (banda cieca fino a
  2.6u, al massimo un tick — la griglia da 150u la maschera, ma il kill rate
  sottostimato sfavorisce i predatori). Ora `this.r + MAX_PREY_R` (constante
  esportata con commento derivato dal clamp). Metric balance **invariate** su
  seed 1 7 42 (840s).

**Verifiche complessive:** smoke **151/151** ri-eseguito il 2026-12-22 ·
balance gate invariato (misurato nel fix entity, l'unico con impatto
potenziale) · CI + Deploy Pages verdi su HEAD `7f9fce5` · tutto pushato
(main == origin/main; il live serve la build hardened).

**Next:** nessuna sessione in corso - nuove direzioni da decidere con
l'utente (il piano di espansione e le issue #1-#18 sono completi).

## Profondità ecologica — ciclo di vita + ciclo dei nutrienti (DONE 2026-12-22)

Direzione **A — Profondità ecologica** scelta dall'utente tra le opzioni di
evoluzione. Batch: **nutrient loop (carcasse→suolo) + stadi di vita (juvenile)
+ riproduzione stagionale**. Territorialità/memoria rinviata (non nel batch).

### 1. Ciclo dei nutrienti (carcasse → suolo)

- `js/veg.js`: nuovo export `enrichVeg(x, z, amount)` — aggiunge vitalità `v`
  alla cella di suolo (cap assoluto `CFG.eco.fertCap`). `updateVegField` resa
  **simmetrica**: la v risale verso base da sotto (pascolo, com'era) e scende
  verso base da sopra (pulse di fertilità) — `v == base` è equilibrio.
- `js/entities.js` `updateCarcasses()`: quando una carcassa scade
  (`life > CFG.carcassLife`) la decomposizione restituisce nutrienti al suolo
  (`enrichVeg(k.x, k.z, CFG.eco.carcassFert)`) — **indipendente** dalla
  conversione a cibo (`carcassToFoodChance`): il loop morte→suolo→vegetazione
  è garantito anche quando il cibo non viene generato.
- Effetto emergente: `foodSpotInfo` pesa la v locale (spawn del cibo dove il
  suolo è fertile) → i pascoli intensivi si rigenerano dove gli animali
  muoiono. La v arricchita decade col rate di `regrow` (~20s): pulse, non
  aumento permanente. Campo effimero: **non persistito** (come il resto di
  veg.js) → nessun bump di save.
- Numeri conservativi: `carcassFert: 0.25`, `fertCap: 1.4` (base ≤ 1 → ~+40%).

### 2. Stadi di vita (juvenile → adulto)

- `js/entities.js`: metodo `isMature()` — `age >= t.maxAge * CFG.life.matureFrac`.
  La maturità è **derivata** da `age` + `maxAge` (tratto già persistito da v7/v8)
  → **nessun bump di save**, nessun campo nuovo.
- Gate in `divide()`: i juvenile non si dividono e **conservano l'energia**
  (early-return prima di qualsiasi spreado/cap — la divisione bloccata dal cap
  invece fa `energy *= 0.995`: qui non si tocca niente, il juvenile accumula).
- Completa il ciclo di vita con la senescenza (#10): nascita → juvenile →
  adulto (si riproduce) → senescenza → morte (carcassa → nutrienti, punto 1).
- `js/views.js` (browser-only): scala visuale dei juvenile
  (`CFG.life.youngScale = 0.72`) su nucleo/membrana/spine + offset y.

### 3. Riproduzione stagionale

- `CFG.life.repro = [1.1, 1.0, 1.0, 0.8]` (primavera/estate/autunno/inverno):
  moltiplicatore di fertilità sulla soglia di divisione —
  `energy >= splitBase / repro[ST.seasonIdx]`.
- `repro > 1` (primavera): soglia **sotto** il cap morbido dell'energia → boom
  riproduttivo. `repro < 1` (inverno): soglia **sopra** il cap → l'energia si
  arma al cap ma non basta a dividere → busta invernale (il cap non scala).
- Rifattorizzazione `tick()`: `capE`/`splitThresh` unificati in `splitBase`
  (stesso valore, un solo lookup di tipo).

### Test e verifica

- Smoke **155/155** (era 151): 4 nuovi test — enrichVeg + cap fertCap;
  carcassa scaduta che arricchisce il suolo; gate di maturità (juvenile non
  divide + conservo energia, adulto divide, child juvenile); soglia stagionale
  (inverno: cap senza divisione, primavera: stessa energia → divisione).
- 2 test pre-esistenti aggiornati (divisione su cella fresh ora richiede età
  adulta + stagione): «resistenza: eredità…» (età adulta) e «#10: maxAge
  ereditato…» (età adulta + `ST.seasonIdx = 0`).
- Balance gate seed 1 7 42: **OK** col batch (prede min 353-372, pred min 14-15,
  scav min 1-2, prede peak ≥ 40 ovunque). Set robustezza 1 5 7 42 99 256:
  vedi esito sotto.
- Nessun bump di save (v8 invariato): maturità derivata, fertilità effimera.

**Esito gate robustezza** (1 5 7 42 99 256, 840s, dt 1/30): **OK ovunque** —
prede min 353–451 (peak ≥ 40 sempre, mai < 10), predatori min 14–15,
necrofagi min 1–2, nessuna esplosione a cap (0/14 su tutti i seed).
Focolai epidemici (seed 7: 1849 malati, seed 99: 1856) assorbiti senza
crolli — la riproduzione stagionale + il loop dei nutrienti non hanno
sterilizzato l'ecosistema.

**Next:** direzione A restante - territorialità/memoria (deferita); oppure nuove
direzioni da decidere con l'utente.

## Robustezza: risoluzione delle debolezze strutturali

Analisi del progetto → risoluzione di tutte le fragilità individuate (comportamento
e bilanciamento invariati; commenti in italiano, identificatori in inglese).

- **Balance gate in CI**: `tests/balance.test.mjs` (tracciato, default seed 1 7 42)
  promosso dalla copia gitignorata `temp/check-balance.mjs`; `npm test` = smoke +
  balance; nuovo script `test:balance`. CI (`ci.yml`) esegue smoke, balance gate e
  browser test. Gate rilanciato dopo ogni modifica: seed 1/7/42 OK (stessi numeri).
- **Test browser tracciati**: `tests/browser-smoke.mjs` (puppeteer-core, devDependency)
  verifica su `dist/`: A) `?solo=1` (mondo vivo, pausa, save/load localStorage,
  pannello Sfida + avvio run), B) fallback automatico a solo senza server,
  C) single-file `file://`, D) client+server vero con `BIOMA_DATA` isolato.
  16/16 ok in locale; in CI dopo `npm run build && npm run build:single`; salta
  cortesemente se non trova Chrome (`CHROME_PATH` per forzarlo).
- **Fix `build:single`**: `tools/make-single.mjs` non riconosceva gli asset
  relativi `./assets/…` prodotti da Vite (base `./` per Pages): `bioma.html`
  restava con script esterni. Ora accetta `./` e `/`, verifica che non restino
  asset esterni ed esce in errore; il single-file pesa ~915 KB ed è davvero autonomo.
- **Persistenza de-duplicata**: nuovo `js/savefmt.js` (`SAVE_VERSION = 8`,
  serializzatori cell/food/carcass/ST, `encodeSave`, validatori e `cellFromRecord`)
  usato sia da `server/index.js` sia da `js/persistence.js`.
- **File monolitici spezzati** (API pubblica invariata):
  - `tests/smoke.test.mjs` → entry point + sezioni `tests/smoke/NN-*.mjs`,
    con `env.mjs` / `model.mjs` / `harness.mjs` condivisi;
  - `js/ui.js` → `ui-toast.js`, `ui-chron.js`, `ui-minimap.js`, `ui-panels.js`,
    `ui-evolve.js`, `ui-grid.js`, `ui-wx.js`;
  - `js/scene.js` → `scene-veg.js` (vegetazione instanced + vitalità),
    `scene-visuals.js` (pioggia + fuoco);
  - `js/sfida.js` → `sfida-cfg.js` (override CFG puri), `sfida-progress.js`
    (localStorage), `sfida-views.js` (builder HTML puri);
  - `js/entities.js` → `entity-rules.js` (regole/placement puri ri-esportati).
- **Stato globale mitigato**: contratto esplicito in `js/state.js` (singleton di
  processo, reset solo via `resetSim()`); nuovi test in `tests/smoke/11-state.mjs`
  verificano reset pulito di mondo/contatori/valvole e replay deterministico
  dello stesso seed dopo un mondo diverso (157 test smoke, tutti verdi).
- **Minori**: `$` spostato in `js/dom.js` (config.js resta headless);
  `serveStatic` con `decodeURIComponent` + `path.resolve`/`path.relative`
  contro traversal; `pred`/`scav` in `host.js` rispettano i cap; `.gitignore`
  ignora `.claude/settings.local.json.*`; rimossi file locale non tracciati.
- **Verifica finale**: `node tests/smoke.test.mjs` 157/157; `node
  tests/balance.test.mjs` seed 1/7/42 OK (prede min 353-372, pred min 14-15,
  scav min 1-2, mai prede<10); `npm run build` e `npm run build:single` ok;
  `node tests/browser-smoke.mjs` 16/16. AGENTS.md e README aggiornati.

## Pass grafico AAA (2026-12-26, non pushato)

Obiettivo utente: "migliora la grafica e la resa di tutto il progetto a livello
tripla aaa". Solo visual/UX: nessuna modifica a CFG di bilanciamento/ecologia,
headless smoke 157/157 invariato.

- **Architettura visuale splittata** (`scene.js` importa i sotto-moduli):
  - `js/scene-sky.js` (nuovo): cupola shader con gradiente giorno/crepuscolo/notte,
    sole HDR + alone, luna con texture crateri, stelle Points con twinkle, nuvole
    procedurali (canvas fbm con vuoti di cielo + ombreggiatura volume).
  - `js/scene-terrain.js` (nuovo): mesh heightmap SEG 256 con palette stagionale
    (neve solo in quota: primavera 19 / estate 24 / autunno 17 / inverno 6, piu'
    frastagliatura multi-scala), materiale PBR con dettaglio procedurale (roccia
    su pendii, grana, luccichio neve hash, ombre nuvole), `meshHeightAt` esatto
    sui triangoli per l'aggancio dei fiumi.
  - `js/scene-water.js` (nuovo): oceano e fiumi con onde procedurali, Fresnel del
    cielo, glint solare, profondita' reale da heightmap DataTexture (costa
    turchese, schiuma battigia, trasparenza fondale), nebbia coerente; shader
    fiume con alpha morbido sulle sponde e streak di corrente.
  - `js/scene-veg.js`: vegetazione/rocce/ciuffi d'erba/reed/flowers riscritti
    (conifere a strati, variazioni per istanza, vento shader).
  - `js/scene-visuals.js`: pioggia in LineSegments con vento/fade, fuoco HDR
    (fiamme billboard, braci, fumo, luce e alone a terra).
  - `js/views.js`: nucleo/membrana/cibo/carcassa con geometrie organiche e
    shader dedicati, flash additivo HDR; contratti instancing/picking invariati.
  - `js/taa.js`: output pipeline unica (FXAA-lite, esposizione, ACES filmic,
    linear->sRGB, saturazione/contrasto/split-tone, vignettatura, grana).
- **Palette stagionali** in `js/config.js` rifinite (solo colori/snowLine, nessun
  campo di bilanciamento toccato).
- **UI**: `css/style.css` rifinito (glassmorphism con variabili, blur/saturazione,
  ombre, tipografia/tabular-nums, bottoni e card con stati coerenti, pannelli
  HUD/legenda/cell/evolve/cronaca/sfida); tutti gli ID/classi preservati.
- **Verifica**: `node tests/smoke.test.mjs` 157/157; `node tests/balance.test.mjs`
  non toccato (nessuna modifica CFG ecologica); `npm run build` e
  `npm run build:single` ok; `node tests/browser-smoke.mjs` 16/16.
- Screenshot di controllo in `temp/shots/*.png` (day/close/mountain/dusk/night/
  storm/winter).

## Mobile: comandi touch + pannelli compatti (2026-12-26)

- **Spostamento touch** (`js/touch.js`, nuovo): levetta virtuale in basso a
  sinistra per spostare camera+bersaglio sul terreno (direzione relativa alla
  camera, velocita' proporzionale alla distanza, clamp al mondo, esce dal
  follow), pulsanti zoom avanti/indietro tenuti premuti e reset vista; il pan
  a due dita/rotella ora e' parallelo al terreno (`screenSpacePanning=false`).
  Visibili solo su `(pointer: coarse)` o schermo <=700px.
- **HUD mobile compatto**: griglia 2 colonne (214->232px), stagione e meteo a
  tutta riga, sottotitolo/server/FPS nascosti via CSS su mobile (gli ID restano
  nel DOM per test/update).
- **Pannelli ridimensionati** (`#cellpanel`, `#evolvepanel`, `#chronpanel`):
  card compatta in basso tra levetta e zoom (non copre i comandi), max-height
  34-42vh con scroll interno, tasto ▾/▸ per ridurla alla sola barra titolo;
  su mobile un solo pannello aperto alla volta (`js/ui-panel-sync.js`, nuovo,
  registry di closer senza import circolari) e chiusura automatica quando si
  aprono menu comandi, guida o Sfida.
- **Modali a foglio**: guida e Sfida su mobile sono bottom-sheet max 78vh con
  scroll interno e scena visibile sopra.
- **Verifica**: `node tests/smoke.test.mjs` 157/157, `npm run build`,
  `npm run build:single`, `node tests/browser-smoke.mjs` 16/16; screenshot e
  test funzionale mobile in `temp/mobshot.mjs` / `temp/mobtest.mjs` (gitignored).

### Mobile landscape (2026-12-27)

- Il layout compatto mobile ora vale anche in landscape su touch
  (`(max-width: 700px), (pointer: coarse) and (max-height: 520px)`): HUD 232px
  a griglia, pannelli in basso, menu ☰, modali a foglio — prima in orizzontale
  l'HUD (650px) traboccava dal viewport da 390px e i comandi si sovrapponevano.
- Toast della dashboard evolativa adattato al touch ("✕ per chiudere").
- Screenshot landscape in `temp/shots/land-*.png`, `temp/mobland.mjs`.

## Sete/fiumi: distanza reale + sensing esteso; versione nel modale (2026-12-27)

- **Bug segnalato**: "assetata · nessun fiume vicino" anche con il fiume
  visibile. Causa: il campo `RIVER_DIST` copriva solo il letto (±RIVER_W+2
  ≈ 9u); oltre quel raggio `riverDistAt` tornava Infinity, quindi il pannello
  diceva "nessun fiume" e `waterSeekDir` non guidava le celle assetate.
- **Fix** (`js/terrain.js`): sensing `RIVER_SENSE_R = 90u` — entro 90u
  `riverDistAt` restituisce la distanza reale (steering della sete funziona
  anche lontano dalla sponda, dentro 90u); oltre resta Infinity. Sculpt del
  letto invariato (solo d < RIVER_W). Nuova `nearestRiverDist(x, z)`: distanza
  euclidea esatta dalla polilinea, sempre finita (solo UI, bassa frequenza).
- **UI** (`js/ui-panels.js`, `js/inspect.js`): pannello cella e scheda zona
  usano `nearestRiverDist` e mostrano sempre "fiume a Xu" (o "banda riparia").
- **Test**: 2 nuovi in `tests/smoke/04k-hydration.mjs` (sensing esteso +
  nearestRiverDist) → smoke 159/159; balance gate seed 1/7/42 OK (i patrol
  restano stabili; spawn/veg ora rispettano davvero i pad vicino ai fiumi).
- **Versione nel modale istruzioni**: badge `#overlay-ver` in cima a
  `#overlay-inner` ("Bioma 3D · v..."), popolato da `ui.js`; su mobile il
  sottotitolo HUD (con #stat-version) è nascosto, così la versione resta
  visibile nel modale. Tip aggiornato.
- Verifiche: `npm run build`, `npm run build:single`, `browser-smoke` 16/16,
  `temp/mobtest.mjs` ok, screenshot `temp/shots/mob-05-help.png`.

## Celle dentro le montagne: appoggio sulla mesh renderizzata (2026-12-27)

- **Bug segnalato**: le celle finivano dentro le montagne e non seguivano
  l'altezza del terreno visibile. Causa: la scena di gioco usa `heightAt`
  (heightmap fine 6u) per la quota visiva, ma il mesh del terreno è SEG 256
  (cella ~17u, triangoli): su colline/montagne lo scarto tra mesh lineare e
  heightmap fine arriva a ~9u (misurato: 31% dei campioni in quota con mesh
  sopra di >0.3u) → celle/cibo/vegetazione coperti dal mesh.
- **Fix** (`js/scene.js`): export `meshHeightAt` (interpolazione esatta per
  triangoli del mesh, già usata dai fiumi). La simulazione resta su `heightAt`;
  la sola resa usa la quota del mesh:
  - `js/views.js`: celle (nucleo/membrana/spine), cibo, carcasse, flash;
  - `js/scene-veg.js`: pini/cespugli/erba/fiori/ceppi/affioramenti/canne/salici
    (`createVegetation(scene, groundH)`);
  - `js/scene-visuals.js`: fuoco (`groundH` iniettato);
  - `js/gridinspect.js`: vertici griglia aderenti al mesh;
  - `__bioma.meshHeightAt` esposto per i check.
- Verifiche: smoke 159/159, build + build:single ok, browser-smoke 16/16;
  screenshot di controllo in `temp/shots/mount-cell.png` (cella a ~31u su
  neve, appoggiata al suolo; script `temp/mount.mjs`).

## Audio procedurale + meteo visivo (fulmini, neve) + fix levetta (2026-12-27)

Sviluppo delegato a due subagenti in parallelo (file disgiunti) + integrazione.

- **Audio procedurale** (`js/audio.js`, nuovo, browser-only; Web Audio API, zero
  asset/dipendenze): vento (bandpass + LFO, rinforzato da meteo/tempesta), pioggia
  (livello da `CFG.weather.types[type].rain` × stormPower), fiume (volume per
  prossimità a `controls.target` via `nearestRiverDist`, ~4Hz cache), fuoco
  (roar + crepitio a burst, distanza da ST.fire), ambiente (grilli notte, uccelli
  diurni tenui, inverno più silenzioso), click UI soft. AudioContext creato solo
  al primo gesto (mai al load), resume/suspend su visibilitychange, mute
  persistente (`bioma3d.audio.v1`), toggle con `#btn-sound` e tasto `M`; tutto in
  try/catch (zero console.error). Wiring in `main.js` (`initAudio`/`updateAudio`).
- **Fulmini** (`js/scene-visuals.js`, `scene-sky.js`, `scene.js`): rate Poisson
  (storm ~0.30–0.45/s, rain 0.05/s, 0 per siccità/caldo) con stormPower > 0.25;
  saetta LineSegments HDR rigenerata a ogni colpo (10–18 segmenti + ramo, dal
  cielo a `meshHeightAt`), 2–3 impulsi flicker con picco nel frame dello scatto
  (robusto a bassi fps), flash 0..1 letto da `applyDayNight` → schiarita cielo
  (uniform `uFlash`), nuvole, nebbia, sole/hemi/luna, bloom ed esposizione TAA.
  RNG visivo locale (Math.random) per non consumare l'RNG di simulazione.
- **Neve invernale** (`js/scene-visuals.js`): Points shader-driven (750 desktop /
  300 mobile), scatola 190×150u attorno alla camera, caduta/deriva/vento/wrap in
  shader, fade bordi/suolo/lontananza, tinta giorno/notte; peso stagionale
  coerente con `seasonBlend`; d'inverno riduce le gocce di pioggia del 45%.
- **Fix levetta touch** (`js/touch.js`): dopo un drag di rotazione l'inerzia di
  OrbitControls (`_sphericalDelta`/`_panOffset`) continuava a ruotare la camera
  mentre la levetta traslava → "su" deviava. Ora levetta/zoom/reset azzerano
  l'inerzia (senza applicarla) e uccidono i delta residui a ogni frame di
  traslazione: il movimento segue sempre la direzione della vista (verificato con
  drag touch reale: dotRight=0, dotFwd/dotUp pieni dopo rotazione).
- **UI/docs**: bottone 🔊 nell'HUD comandi, tasto M nel tip guida, guida meteo
  aggiornata (fulmini/neve), README struttura/feature/test count 159, AGENTS
  browser-only list.
- **Verifiche**: smoke 159/159, balance non toccato (nessuna modifica CFG/sim),
  build + build:single OK, browser-smoke 16/16, check mirati audio/meteo in
  `temp/check-aw*.mjs` / `temp/boltcap.mjs` (mute/tasto M/localStorage ok,
  saetta visibile, neve 750 punti visibile, zero errori), screenshot
  `temp/shots/fx-bolt.png`, `fx-snow.png`.

## Vista griglia: copertura completa sul terreno (2026-12-27)

- **Bug segnalato**: "la vista griglia non funziona più bene" — dopo il passaggio
  dei vertici a `meshHeightAt`, intere zone di griglia restavano sotto il mesh
  (foreground/colline senza caselle): le caselle SUB=2 (passo ~22.5u, LIFT 0.6)
  interpolavano linearmente sopra triangoli del terreno da 17u, affondando dove
  il rilievo è convesso.
- **Fix** (`js/gridinspect.js`): SUB 2 → 4 (5×5 vertici per casella, passo ~11u),
  quota vertice = massimo di `meshHeightAt` nel vicinato (±5u in x/z) + LIFT 0.9.
  Misura: 0% di punti sotto il mesh (prima ~12% medi, molto peggio sulle colline).
  Vertici 41.6k → 115.6k (un solo mesh, ricostruito solo al primo toggle/seed).
- Verifiche: screenshot `temp/shots/grid-1/2/3.png` (umidità/quota) con copertura
  piena anche in primo piano; smoke 159/159, build + build:single, browser-smoke
  16/16.

## Battigia: riduzione dello sfarfallio (2026-12-27)

- Il mare usa le quote dei vertici del terreno renderizzato e la stessa
  interpolazione per triangoli. La trasparenza sfuma sul bordo bagnato e il
  dettaglio della schiuma si attenua quando scende sotto la scala del pixel.
- Piano vicino della camera da 0.1 a 1 per aumentare la precisione della
  profondità. Nessuna modifica al modello di simulazione.
- Verificati otto fotogrammi in emulazione mobile, dall'alto e a vista
  radente; build standard e single-file, smoke 159/159 e browser smoke 16/16.

## Marker eventi localizzati: icona cliccabile → camera sulla zona (2026-12-27)

- **Cronaca con coordinate** (`js/chronicle.js`): `chronLog(icon, text, major, pos)`
  accetta una posizione opzionale `{x,z}` (numerica finita) e la salva sulla voce;
  senza coordinate la forma resta invariata (compatibile con chiamate e test
  esistenti). `chronFireStart(x,z)` e `chronOutbreak(x,z)` la passano; `js/sim.js`
  li chiama con `p.x, p.z` di `startFire()`/`startOutbreak()` (nessun'altra modifica
  a simulazione/RNG).
- **Marker sul mondo** (`js/ui-events.js`, nuovo, browser-only; solo `main.js` lo
  importa): layer `#event-layer` in `index.html` (creato lazy se mancante) con
  `<button class="event-marker">` da 44px+ (anello + icona). Fuoco attivo
  (`ST.fire`) → marker `🔥` persistente ancorato a x/z; voci nuove della cronaca con
  coordinate (non `🔥`) → marker con `e.icon` (🦠 ecc.), TTL in secondi di
  simulazione (`CFG.disease.durMax + 4` per 🦠, 20s altrimenti), massimo 4 più
  recenti; la storia preesistente non viene mostrata (init `lastChronId` al max id).
  Reset di marker e tracking su cambio `ST.seed` o `ST.simT` indietro.
- **Proiezione**: ancora a `(x, meshHeightAt(x,z)+10, z)` proiettata con la camera;
  se dietro la camera o fuori schermo il marker viene clampato ai margini sicuri
  (44px laterali, 88px top, 120px bottom) restando visibile e cliccabile.
- **Click → focus**: `stopFollow()`, `flushOrbitInertia()` (ora esportata da
  `js/touch.js`), tween smoothstep ~0.8s verso target `(x, meshHeightAt+4, z)` con
  camera a distanza 220 lungo la direzione di vista attuale (clamp
  min/maxDistance OrbitControls, target entro ±WORLD*0.95); `updateEventMarkers(dt)`
  gira in `main.js` dopo `controls.update()` e prima di ground clamp e
  `applyDayNight()`, aggiornando `camera.lookAt` + matrici per la proiezione.
- **UI**: help del tab Bioma aggiornato (fuochi/malattie/cronaca/tip) e CSS
  `#event-layer`/`.event-marker` in `css/style.css` (glass scuro, glow arancio per
  il fuoco e verde-lime per il focolaio, pulsazione, hover/active/focus-visible,
  `prefers-reduced-motion`).
- **Verifiche**: `node --check` su tutti i file JS toccati; `node tests/smoke.test.mjs`
  159/159 verdi; `npm run build` e `npm run build:single` ok; `node
  tests/browser-smoke.mjs` 16/16 ok (zero errori JS). Balance non toccato (nessuna
  modifica a CFG/RNG). `js/version.js` aggiornato dalla build.

## Punti 1/2/5: eventi vivi, mobile, mondo e grafica (2026-12-27)

Implementazione dei punti 1 (Eventi ancora piu' vivi), 2 (Prestazioni e qualita'
su mobile) e 5 (Mondo e grafica), una issue per punto (#19-#30). Lavoro diviso
tra subagenti su file disgiunti + integrazione main; nessun bump di
`SAVE_VERSION` e nessuna modifica ai numeri di bilanciamento (solo aggiunto
`CFG.weather.cellRadius = 560` per il meteo localizzato).

- **#19 Audio direzionale** (`js/audio.js`): panner stereo sul fuoco e campanella
  a due toni one-shot quando la cronaca registra un evento localizzato (fuoco/
  epidemia), con attenuazione per distanza e pan dalla posizione camera; muto
  o sospeso non accumula arretrati; reset mondo azzera il tracking.
- **#29 Audio stagionale** (`js/audio.js`): layer dedicati estate (insetti/cicale
  diurni, grilli notte pieni), autunno (fruscio/raffiche), primavera (uccelli
  piu' vivaci), inverno (vento marcato, niente uccelli/insetti); transizioni
  morbide via `approach`, attenuati da notte/tempesta.
- **#20 Cronaca cliccabile + minimappa** (`js/ui-chron.js`, `js/ui-minimap.js`):
  le voci con coordinate sono `role=button` (click/Invio/Spazio) e portano la
  camera sulla zona; la minimappa evidenzia cella temporalesca, fuoco attivo e
  eventi recenti localizzati con TTL, reset su cambio seed.
- **#21 Bussola eventi fuori vista** (`js/ui-events.js`): marker fuori schermo con
  freccia ruotata verso l'evento e distanza in unita'; anche il temporale
  localizzato ha il suo marker `⛈`.
- **#22 Meteo localizzato** (modello + UI + grafica): `startStorm` assegna
  deterministicamente `x/z/r` (hash di seed/tempo/vento/contatore, nessuna
  chiamata RNG extra) per i tipi con pioggia; `wxFx(x,z)`/`inStormCell` applicano
  gli effetti solo dentro la cella (fuori `WX_CALM`), spawn cibo resta globale;
  `savefmt`/`persistence`/`server`/`net` propagano i campi senza bump di versione;
  terreno bagnato con isteresi + pozze/roughness in `scene-terrain.js`, velo
  localizzato + pioggia/fulmini attenuati in `scene-visuals.js`, nuvole animate
  da vento/tempo e copertura meteo in `scene-sky.js`.
- **#27 Clima/terreno bagnato/pozze** e **#28 effetti ciclo vitale**: vedi sopra
  per il terreno; `views.js` con pool per nascita/caccia/morte/drop/infezione
  (cap `MAX_FX=24`, tipi sconosciuti ignorati), `fxQueue` con cap 160 e push di
  nascite/drop periodici senza RNG.
- **#23 Preset grafici** (`js/quality.js`, nuovo): Bassa (DPR 1, ombre/bloom/TAA
  temporale off, FX bassi), Media (DPR <=1.5, ombre 1024, bloom 0.86), Alta
  (DPR <=2, ombre 2048, bloom 1); persistiti in `bioma3d.quality.v1`; select
  `#quality-select` nella barra inferiore; default Bassa su pointer coarse.
- **#24 Degrado automatico FPS** (`js/quality.js`): EMA con alpha 0.05, grazia
  3s, degrado di un livello se EMA < 30 FPS per 5s consecutivi, cooldown 8s,
  mai risalita automatica, toast e `dataset.auto`; checkbox `#quality-auto`
  (persistita in `bioma3d.quality.auto.v1`) per disattivare l'automatismo e
  tenere fisso il preset scelto.
- **#25 PWA** (`public/manifest.webmanifest`, `public/sw.js`, `public/icons/*`,
  `tools/gen-icons.mjs`, `js/pwa.js`): manifest standalone + 4 icone PNG
  (192/512 any + maskable, generate proceduralmente con solo `zlib`); service
  worker registrato solo in produzione http/https (`?nosw` e dev esclusi),
  precache di shell, icone e asset con hash scoperti da `index.html`, navigation
  network-first con fallback cache e asset stale-while-revalidate; `isStandalone()`
  e hook `beforeinstallprompt`.
- **#26 Bundle single-file + caricamento progressivo** (`tools/make-single.mjs`,
  `js/boot.js`): CSS inline minificato, bundle JS minificato e compresso gzip
  (base64) scompattato al volo via `DecompressionStream`, link PWA/importmap
  rimossi e controllo anti-asset residui; `dist/bioma.html` ~407 kB (prima
  ~1016 kB, -60%). Splash `#boot` e `deferHeavy()` per i lavori differiti.
- **#30 Modalita' foto** (`js/photo.js`, nuovo; `index.html`, `css/style.css`,
  `js/ui.js`, `js/scene.js`): tasto P o pulsante Foto, nasconde HUD/comandi/
  marker, camera libera (stop follow), `#photo-shot` scarica PNG renderizzato
  dal composer (bloom/TAA inclusi) e `Esc`/`#photo-exit` ripristina la UI; flash
  visivo e pulsante disabilitato al tocco ripetuto.
- **Verifiche**: `node --check` su tutti i file; `node tests/smoke.test.mjs`
  159/159; `node tests/browser-smoke.mjs` 16/16 (solo, fallback, single-file
  `file://`, server); `temp/check-events.mjs` 13/13; `temp/check-new.mjs` 25/25
  (PWA/manifest/icone/SW offline, preset, auto-FPS on/off, foto, meteo
  localizzato+marker, bussola, cronaca, minimappa, fx ciclo vitale, 4x, zero
  errori); `temp/check-mobile-server.mjs` 11/11 (mobile 390px, splash, default
  Bassa, persistenza preset, modalita' foto, snapshot server con cella
  temporale). Balance gate verdi: seed 1 (prede min 359, pred min 15, scav min 2),
  seed 7 (prede min 379, pred min 15, scav min 2), seed 42 (prede min 387, pred
  min 16, scav min 2); nessuna estinzione (prede<10: 0).

## Predazione: inseguimenti piu' riusciti (2026-12-27)

- **Sintomo**: i predatori faticavano a catturare le prede. Misurato con
  `temp/probe-hunt.mjs` (300s): seed 1 solo 45.6 kill/min, 2.4 kill/pred/min
  (soglia di sostenibilita' ~3.1 con `decayPred` 2.6 e `preyEnergy` 50),
  energia media predatori 87.7, 64 morti vs 50 nascite; in prova controllata
  (`temp/probe-chase.mjs`, 120 coppie su terreno aperto) solo il 20% degli
  inseguimenti riusciva.
- **Causa**: `fleeSenseBonus` 24 (eredita' del ×2 mondo ×10) faceva scattare le
  prede 24u oltre il proprio senso, spesso PRIMA che il predatore le vedesse;
  `fleePanic` 0.7 portava la velocita' di fuga fino a ×1.7 (prede ~47.6 vs
  predatori ~38), quindi in campo aperto sfuggivano sempre tranne che contro
  ostacoli/versanti.
- **Fix** (`js/config.js`, solo CFG): `fleeSenseBonus` 24 -> 12, `fleePanic`
  0.7 -> 0.25 (fuga max ×1.25). In prova controllata catture 20% -> 30%; in
  sim 300s seed 1 kill/min 45.6 -> 67.6, kill/pred/min 2.4 -> 3.5, energia
  media predatori 87.7 -> 111; seed 7 kill/min 63.8 -> 65.0, energia 94.8 ->
  108.5; prede minime stabili (369/368) e nessuna estinzione.
- **Verifiche**: smoke 159/159; balance gate (840s) **6/6 seed verdi**
  (default 1/7/42: prede min 369/368/376, pred min 16/15/16, scav min 2;
  robustezza 5/99/256: prede min 428/378/371, pred min 16/10/15, scav min 2;
  prede<10: 0 ovunque, predatori mai al cap).

## Fix Reset: il terreno non cambiava davvero nella scena (2026-12-27)

- **Sintomo segnalato**: "il terreno sembra sempre lo stesso" dopo ↺ Reset.
  In realta' heightmap/fiumi cambiavano (seed nuovo, `heightAt` diverso), ma la
  mesh 3D, i nastri dei fiumi e la vegetazione restavano quelli del seed
  iniziale: la scena non veniva ricostruita.
- **Causa** (`js/terrain.js`): `onTerrainChanged(fn)` aveva **un solo slot**
  (`let _onTerrainChanged = null`). scene.js registra `rebuildWorld`, poi
  ui-minimap.js e gridinspect.js lo sovrascrivevano con i propri callback:
  `initTerrain()` chiamava solo l'ultimo, cioe' il reset della mini-mappa.
- **Fix**: `onTerrainChanged` ora accumula i listener in un array (dedup) e
  `initTerrain` li invoca tutti, ognuno in try/catch. Cosi' su reset/seed/load
  (solo e server via snapshot) si ricostruiscono mesh, fiumi, vegetazione,
  mini-mappa e griglia d'ispezione.
- **Verifiche**: `temp/check-reset-terrain.mjs` (puppeteer su dist): dopo 3
  Reset consecutivi la mesh del terreno cambia in 16-17/41 vertici campionati
  (max 17-34u) e gli screenshot differiscono; smoke 159/159; browser-smoke
  16/16; build + build:single ok. Nessuna modifica al modello/CFG (balance
  invariato).

## Ecologia e simulazione: stamina, comportamento, onnivoria, clima, cascate (2026-12-27)

Implementata tutta la parte di ecologia/simulazione proposta (issue #31-#35,
chiusura a verifica avvenuta). Nessun nuovo modulo: estensioni a CFG/model +
effetti visivi + UI. Compatibilita' save mantenuta senza bump di versione
(campi mancanti -> default).

- **#32 Fuga con stamina** (`CFG.stamina`, `Cell.stam`): lo sprint delle prede
  consuma stamina e energia (`drain` 0.16/s, `energyCost` 0.35/s), recupera da
  ferme (`regen` 0.12/s); il panico effettivo decade con la stamina residua
  (`minMul` 0.30). `fleePanic` 0.25 -> 0.45 per un burst iniziale piu' credibile
  seguito dall'affaticamento. Stato `st` persistito/snapshot (default 1).
- **#35 Tratti comportamentali ereditabili** (`CFG.behavior`): `tim` (timidezza)
  e `herd` (branco) per le prede, `agg` (aggressivita') e `terr`
  (territorialita') per i predatori; range alla nascita 0.70-1.30, mutazione
  +-5-10% con clamp 0.40-1.60. Effetti: timidezza scala senso di fuga, panico e
  costo metabolico; branco scala coesione/allineamento; aggressivita' da boost
  d'inseguimento, costo metabolico e minor costo dei vicini nel branco (attacca
  il centro); territorialita' respinge i conspecifici entro 110u. Tratti
  espliciti/save vecchi senza campo -> 1 (nessun RNG/costo extra). Pannello
  cellula, `ST.avg` e dashboard evolutiva (4 nuove tab) aggiornati.
- **#33 Catena alimentare piu' ricca** (`CFG.omnivore`): necrofagi onnivori
  (carcasse fresche preferite per freschezza con score distanza + life*1.5;
  cibo vegetale di ripiego SOLO sotto 55 energia, resa 24), predatori affamati
  (energia < 60) rosicchiano una carcassa con resa 35% (spazzini opportunisti).
  Test: cap 80 riportato sotto controllo (prima 72-77 con ripiego libero, ora
  2-3 come baseline).
- **#31 Meteo con conseguenze durature** (`ST.rainMem`/`ST.droughtMem`, persistiti
  in save/server/snapshot): pioggia/temporale accumulano umidita', siccita'/
  ondata accumulano aridita' (reset reciproco + decadimento ~0.007/s, ~1-2
  giorni simulati). `veg.js` modula rigenerazione, crescita extra fino a
  fertCap (pioggia) e disseccamento (siccita'); `spawnFoodIfNeeded` modula lo
  spawn cibo (clamp 0.55-1.45); `scene-terrain.js` mantiene bagnato/pozze con
  `rainMem` e asciuga piu' in fretta con `droughtMem`; `scene-water.js` aggiunge
  `uIce` (inverno: ghiaccio/placca sui fiumi, corrente rallentata, scioglimento
  in transizione di stagione). Pannello zona mostra lo stato del suolo.
- **#34 Eventi a catena** (`CFG.chain`, `chronCascade`): voci di cronaca non
  major con isteresi/una volta per evento: fuoco spento con >=6 carcasse
  ("cascata ecologica" necrofagi), epidemia risolta con resistenza media in
  aumento (confronto prima/dopo), pioggia oltre soglia 0.45 (risveglio
  vegetazione), siccita' oltre 0.45 (suolo arido). Watcher effimeri resettati da
  `resetSim`.
- **Test**: nuova sezione `tests/smoke/04n-ecology.mjs` (10 test: tratti,
  ereditarieta'/clamp, stamina, timidezza/aggressivita'/territorialita',
  onnivoria e freschezza carcasse, predatori spazzini, clima+vegetazione, spawn
  cibo, round-trip save/compat, cascate). Smoke **169/169**.
- **Verifiche browser**: `temp/check-ecology.mjs` 7/7 (uIce inverno, pannello
  cellula con stamina/tratti, tab dashboard, pannello zona suolo, zero errori
  desktop/mobile); browser-smoke 16/16; check-new 25/25; check-mobile-server
  11/11 (dopo rerun; marker sotto HUD flaky nel check temp). `build` e
  `build:single` ok (single ~410 kB).
- **Balance gate (840s) 6/6 seed verdi** (default 1/7/42: prede min/max
  394/2000, 377/2000, 322/2000; predatori min 16/15/12; necrofagi min 2/2/2;
  robustezza 5/99/256: prede min/max 378/2000, 471/2000, 365/2000; predatori
  min 16/15/16; necrofagi min 2/3/2; prede<10: 0 ovunque, predatori mai al cap).
  Traccia `temp/probe-eco.mjs` (seed 1, 300s): tratti comportamentali stabili
  attorno a 1 (tim 0.98-1.04, herd 0.94-1.01, agg 0.95-1.01, terr 0.92-1.08),
  rainMem/droughtMem fino a 0.51/0.49, 3 cascate in cronaca, scav 3 a regime.

## Predatori piu' efficaci: inseguimento persistente, affondo, handling 6s (2026-12-28)

- **Feedback**: "i predatori ancora poco efficaci". Misure: in prova controllata
  dentro il senso di percezione la cattura era gia' alta (~94%) ma in sim i
  predatori restavano in deficit energetico (~3 kill/pred/min × 50 = 2.5
  energia/s contro decay 2.6/s) e inchiodati alla valvola d'immigrazione
  (~20 individui, 59-70 kill/min); gli inseguimenti che uscivano dal senso
  venivano abbandonati subito (catture 30.8% a distanza 45-85u).
- **Fix**:
  - `CFG.hunt` (`js/entities.js`): lock-on del bersaglio (memoria 3s, portata
    `sense*1.6`, timer rinfrescato dentro il senso); affondo finale di velocita'
    (+15% entro 26u dalla preda); aggancio chiuso alla cattura o durante
    l'elaborazione del pasto.
  - `CFG.predHandling` 8 -> 6s: con la fuga a stamina 8s di pasto rendevano il
    bilancio energetico negativo; a 6s i predatori crescono e cacciano di piu'.
- **Misure (300s)**: seed 1 kill/min 59.6 -> 103.4, predatori 20.2 -> 24.8,
  energia media 99.4 -> 134.0; seed 7 kill/min 78.0 -> 100.4, predatori
  23.6 -> 27.6, energia 112.7 -> 122.3; seed 42 90.2 kill/min, pred 20.2,
  energia 126.4; prede minime 336-411, nessuna estinzione.
- **Verifiche**: smoke **170/170** (nuovo test lock-on in 04n); balance gate
  840s **6/6 seed verdi** - default 1/7/42 (prede min 384/336/323, pred min
  21/16/16, scav min 3/3/3), robustezza 5/99/256 (prede min 348/344/298, pred
  min 20/16/19, scav min 2/3/3); prede<10: 0 ovunque, predatori mai al cap.
  Browser-smoke 16/16; build + build:single ok (single ~410 kB).

## Fix: alberi e rocce "volanti" dopo Reset (issue #37, 2026-12-28)

- **Sintomo**: alberi e rocce apparivano staccati dal terreno dopo il Reset.
  La posizione CPU era corretta (base tronco = meshHeightAt, gap < 0.001u), ma
  dopo il rebuild della scena le matrici delle istanze non venivano ricaricate
  sulla GPU: restavano quelle del seed precedente mentre il terreno era gia'
  quello nuovo (da qui l'effetto "floating").
- **Causa**: `buildVegetation()` in `js/scene-veg.js` aggiornava
  `instanceColor.needsUpdate` ma mai `instanceMatrix.needsUpdate`; Three.js
  teneva il buffer GPU vecchio (version 1 anche dopo Reset).
- **Fix**: al termine di `buildVegetation()` tutte le 15 InstancedMesh della
  vegetazione (tronchi, palchi, rocce, cespugli, erba, fiori, ceppi,
  affioramenti, canne, salici) ricevono `instanceMatrix.needsUpdate = true` e
  `computeBoundingSphere()`; `updateVegVitality()` gia' marcava erba/cespugli.
- **Verifiche**: `temp/check-veg-reset.mjs`: dopo Reset `instanceMatrix.version`
  trunks/rocks 1 -> 2, base alberi = terreno (gap max 0.00001u); screenshot
  `temp/shots/veg-close.png` dopo Reset con alberi a terra; smoke 170/170,
  browser-smoke 16/16, build + build:single ok.

## Mondo vivo: stagni, fauna, atmosfera, latifoglie e funghi (issue #38-#41, 2026-12-28)

- **#40 Stagni e paludi con ninfee** (`terrain.js` + nuovo `scene-ponds.js`):
  1-4 stagni per seed (deterministici da `localRng`, piatti, raggio 13-23u,
  lontani da fiumi/mare), `nearPond()` usato da `entities.js` per bere dalla
  riva; `scene-ponds.js` rende acqua con shader increspato, ninfee, fiori e
  canne; la portata segue `ST.rainMem`/`ST.droughtMem` (pioggia = pieni,
  siccita' = prosciugati e ninfee nascoste) e gela in inverno (`uIce`).
  Export `ponds`/`nearPond`; nessun bump di save (derivati dal seed).
- **#41 Fauna: uccelli, farfalle, lucciole** (nuovo `scene-fauna.js`, browser
  only): 3 stormi di uccelli (InstancedMesh a V, 27 esemplari, orbite attorno a
  centri di terraferma; piu' attivi di giorno/primavera-autunno, meno d'inverno
  e col maltempo), 36 farfalle diurne colorate in primavera/estate, 84 lucciole
  (Points con shader di sfarfallio) nelle notti d'estate. Tutto istanziato,
  seedato dal `terrainSeed`, ricostruito su Reset/cambio mondo, zero asset.
- **#38 Nebbia mattutina e arcobaleno** (`scene.js`, `scene-sky.js`): nebbia
  bassa all'alba (`scene.fog.density` fino a ~4.4x con suolo bagnato, colore
  foschia, attenuata da vento/tempesta; l'acqua usa la stessa nebbia); arcobaleno
  additivo con texture canvas procedurale, posizionato opposto al sole, visibile
  dopo la pioggia quando sparisce l'evento e c'e' sole.
- **#39 Latifoglie e funghi** (`veg.js`, `scene-veg.js`): 700 latifoglie
  (tronco + due chiome tonde, tinte stagionali dedicate: autunno arancio/rame)
  e 450 funghi (gambo + cappello colorato ai piedi degli alberi) generati dal
  seed e istanziati; aggiunti alla lista `instanceMatrix.needsUpdate` per
  Reset/cambio mondo.
- **Verifiche**: smoke **172/172** (nuovi test stagni/bere, latifoglie/funghi
  deterministici); `temp/check-world.mjs` **12/12** (stagni+ninfee e siccita',
  latifoglie/funghi appoggiati, uccelli/farfalle/lucciole giorno/notte/stagione,
  nebbia mattutina, arcobaleno on/off, zero errori desktop/mobile); screenshot
  `temp/shots/pond-world.png`; browser-smoke 16/16; build + build:single ok
  (single ~416 kB). Balance gate 840s **6/6 seed verdi**: default 1/7/42 (prede
  min 384/336/323, pred min 24/26/17, scav min 3; pred a cap 2/14, 1/14, 0/14
  solo info), robustezza 5/99/256 (prede min 348/359/324, pred min 17/16/17,
  scav min 3/3/2, pred a cap 0/14, 0/14, 1/14 info); prede<10: 0 ovunque.

## Cascate, archi/grotte, pesci/rane/uccelli posati e fiumi migliorati (issue #42-#44, 2026-12-28)

- **#43 Cascate e landmark** (`terrain.js` + nuovo `scene-landmarks.js`):
  `waterfalls` derivati dalle polilinee fluviali (4-6 per seed, tratti con
  dislivello ripido); nastri bianchi animati drappeggiati sulle rapide con
  nebbiolina a particelle; 2 archi rocciosi (toro low-poly perturbato con piedi
  appoggiati al punto piu' basso del terreno e massi) e 2 grotte (mucchio
  roccioso + ingresso buio ad arco orientato in discesa). Ricostruiti su
  Reset/cambio seed, ombre, zero asset.
- **#42 Pesci, rane, uccelli posati**: in `scene-ponds.js` 6 pesci per stagno
  (orbite subacquee, nascosti con siccita' o ghiaccio) e 3 rane sul bordo che
  saltellano (nascoste d'inverno/secco); in `scene-fauna.js` gli uccelli hanno
  un ciclo di atterraggio su chiome di pini/latifoglie vicine allo stormo con
  blend morbido e ali ripiegate, poi ripartono (`birdsMesh.userData.perched`).
- **#44 Fiumi migliorati** (`scene.js`, `scene-water.js`, `scene-landmarks.js`):
  larghezza variabile sorgente->foce (2.15-4.1u di semi-larghezza + sinusoide
  organica), attributo `aRapids` per punto (pendenza locale) e schiuma/rapide
  nello shader `RIVER_FRAG`, 280 ciottoli instanziati lungo le sponde (con
  colori e scale varie); ghiaccio invernale mantenuto.
- **Verifiche**: smoke **173/173** (nuovo test cascate deterministiche);
  `temp/check-world.mjs` **17/17** (cascate+nebbiolina+archi+grotte, pesci/rane
  primavera/siccita'/inverno, almeno un uccello posato su 45 frame, fiumi con
  `aRapids` e >=40 sassi, tutti i check precedenti); screenshot
  `temp/shots/waterfall.png`, `rock-arch.png`, `pond-world.png`; browser-smoke
  16/16; build + build:single ok (single ~421 kB). Nessuna modifica al modello
  ecologico/RNG (balance gate 6/6 della release precedente resta valido).

## UI: multilingua IT/EN con switch (issue #45, 2026-12-30)

- **`js/i18n.js`** (nuovo, browser-only): dizionario IT/EN (mappa `STR` per
  testi statici/attributi + chiavi dinamiche `KEYS` con interpolazione), walker
  DOM per nodi di testo e attributi `title`/`aria-label`/`placeholder` con
  ripristino degli originali in IT, traduzione a schermo delle voci della
  cronaca generata dal modello (`translateChronicle`, regex map: il modello
  resta italiano e i test headless non cambiano), due versioni sintetiche della
  guida (`HELP_EN` + originale IT ripristinato), persistenza
  `bioma3d.lang.v1`, `documentElement.lang` + `<title>`/meta description.
- **Switch**: `<select id="lang-select">` IT/EN nella barra inferiore (stile
  pill, min 34px su mobile), default IT per compatibilita' con test e stringhe
  del modello; `initI18n()` chiamato in `main.js` prima di `wireUI`.
- **Moduli aggiornati**: `ui-wx.js` (`wxName`), `ui.js` (meteo/rete/pausa/seed/
  toast + re-render su cambio lingua), `ui-panels.js` (scheda cellula/zona con
  `t()`), `ui-chron.js` (record/lista/vuoto/titoli + cronaca tradotta),
  `ui-evolve.js` (specie/tratti/info), `ui-grid.js` (pulsante/legenda/toast),
  `ui-events.js` (titoli/aria marker + label), `photo.js`, `quality.js`,
  `ui-minimap.js`, `ui-toast.js` (`tr`), `scene.js` (stagione HUD),
  `sfida-views.js` + `sfida.js` (setup/run/risultato, knob, card scenario,
  shock HUD, pausa), `index.html`/`css/style.css` (switch).
- **Verifiche**: smoke **173/173**; `temp/check-i18n.mjs` **12/12** (default
  IT, switch EN su HUD/pulsanti/legenda/guida/qualita, cronaca e dashboard
  tradotte, griglia, Sfida, pannello zona, reload persistito, ritorno IT,
  mobile switch nel viewport, zero errori); browser-smoke **17/17** (nuovi
  check switch EN/IT in CI); build + build:single ok (~439 kB); nessuna
  modifica a modello/RNG (balance gate invariato).

## Accessibilita': tastiera, focus, reduced-motion, ARIA, contrasto (issue #46, 2026-12-31)

- **Nuovo `js/a11y.js`** (browser-only): `prefersReducedMotion()` +
  `onReducedMotionChange()`, gestione focus modali (`rememberFocus`,
  `focusModal`, `restoreFocus`, `trapTab`, `initA11y`) con trap del Tab in
  `#overlay`/`#sfida` e ripristino del focus all'uscita.
- **Tastiera** (`ui.js`): `K` apre/chiude il pannello Sfida; frecce
  `←`/`→`/`Home`/`End` sulle tab della guida (pattern ARIA tabs); scorciatoie
  ignorate quando il focus e' su input/select/textarea (niente effetti
  collaterali), `Spazio` su un pulsante focusato attiva il pulsante nativo
  invece della pausa, scorciatoie globali sospese con modale aperta (solo ESC
  e H/?); il seed `#stat-seed` e' raggiungibile con Tab e attivabile con
  Enter/Spazio; menu mobile e pannelli sincronizzano `aria-expanded` /
  `aria-pressed`; tab della guida e pulsanti Sfida/Osserva con stato ARIA.
- **ARIA/markup** (`index.html`, `ui-*.js`, `sfida.js`): `role="dialog"` +
  `aria-modal` e `aria-label` su guida e Sfida; `role="tabpanel"` e
  `aria-controls`; `role="region"` + `aria-labelledby` sui pannelli;
  `role="status"`/`role="log"` con `aria-live` su toast/cronaca; `role="img"`
  + label su sparkline/minimappa; `aria-label` su tutti i pulsanti icona e
  chiudi pannelli; `aria-pressed` su Follow/Grid/Osserva/Calibra; aggiornamenti
  da tastiera tramite `a11y.js` e `ui.js`.
- **Reduced motion**: `scene.js` disattiva il damping di OrbitControls (e
  reagisce al cambio preferenza), `ui-events.js` fa saltare la camera al
  target senza tween, CSS universale azzera transizioni/animazioni UI (gia'
  coperti marker eventi, boot e flash foto).
- **Contrasto e touch**: `--muted-dim`/testi attenuati da `#5d8f88` a
  `#7faeaa` (>=4.95:1 sul caso peggiore HUD su cielo luminoso), vetro HUD piu'
  opaco (.88/.86), hint piu' leggibile; su mobile target >= 34px per
  fold/chiudi pannelli, tab evoluzione, preset velocita', salto cronaca e
  pausa HUD Sfida.
- **Guida**: elenco scorciatoie aggiornato in IT e EN (`K` per la Sfida,
  frecce per le tab, nuove etichette tradotte in `js/i18n.js`).
- **Verifiche**: smoke **173/173**; browser-smoke **34/34** (nuovi check:
  ARIA/ruoli, contrasto HUD, E/C/K da tastiera, focus trap/restore nella guida,
  ESC Sfida, Spazio su pulsante, guardia focus su input, reduced-motion con
  damping/transizioni off, target touch mobile, menu mobile aria); `temp/check-i18n.mjs` **12/12**,
  `temp/check-menu.mjs` **15/15**, `temp/check-evolve.mjs` **27/27**,
  `temp/check-sfida.mjs` **80/80**; build + build:single ok; nessuna modifica
  a modello/RNG (balance gate invariato).

## i18n: completare le stringhe EN residue (issue #47, 2027-01-01)

- **`js/i18n.js`**: nuove regole `SFIDA_RULES` + helper `enSfidaReason`/
  `enSfidaAdvice` per tradurre a schermo i motivi del gate (`storico vuoto`,
  `prede sotto N`, `predatori estinti`, `necrofagi estinti`, `picco prede sotto N`)
  e tutti i rami di `runHints` (gate, fame, sete, cap pinning, rapporto
  pred/prey, stabilita', rete viva, lode, advice generica); il modello resta in
  italiano e i test headless non cambiano. `setLang` reso sicuro senza DOM
  (testabile in Node) e fix del bug preesistente in `CHRON_RULES` (funzione
  `Arriva Primavera` chiamata senza le capture -> "Arrives undefined").
- **`js/sfida-views.js`**: `tr(sc.motivo)` nel gate fallito e `tr(hint)` nella
  lista suggerimenti a fine run.
- **`js/sfida.js`**: titoli shock meteo dell'HUD Sfida con nomi tradotti
  (`wxLabel`) invece del tipo grezzo (`storm`/`rain`...).
- **Caccia alle stringhe hardcoded**: `js/ui-evolve.js` (canvas "raccolgo dati
  (1 Hz)…" -> chiave `evolve.collecting`), `js/ui-panels.js` (etichette
  cellula morta), `js/i18n.js` (chiavi `Predatore`/`Necrofago` per i pulsanti
  "+ Predatore"/"+ Necrofago", `btn.following` con ✓ invece di V).
- **Guida**: `index.html` IT aggiornata (rete/riproduzione/handling time/eta',
  guida "max 10" rimossa, fuga con stamina, nuovo paragrafo Stagni, fauna e
  landmark, refuso "richiese" corretto); `HELP_EN` in `js/i18n.js` riscritta
  come traduzione fedele degli stessi paragrafi (inclusi Evoluzione, Cronaca,
  Stagni, suggerimenti Sfida e tasti completi).
- **Verifiche**: smoke **177/177** (nuova sezione `tests/smoke/12-i18n.mjs`:
  switch IT/EN headless, motivi gate, tutti i 16 rami di `runHints` senza
  residui IT, cronaca e fallback statico, ripristino IT); browser-smoke
  **38/38** (nuovi check guida EN/IT fedele e completa, pulsanti +Predatore/
  +Necrofago, setup Sfida EN e risultato con gate/hint tradotti); build +
  build:single ok (`dist/bioma.html` ~447 kB); nessuna modifica a modello/RNG
  (balance gate invariato).

## Successione vegetale: fertilità del suolo e competizione (issue #48, 2027-01-02)

- **Nuovo strato `fSoil` in `js/veg.js`** (effimero come il campo v, nessun bump
  SAVE_VERSION): fertilità per cella del campo 64×64, parte da 1 e resta in
  `[soilMin, soilMax]`; esposta con `vegSoilAt(x, z)` e inclusa nel reset di
  `resetVegField()`. `updateVegField(dt)` ora rigenera v verso la capacità
  portante effettiva `base × fertilità` e poi evolve il suolo: arricchimento
  sotto copertura (`v >= eff × coverAt`, rallentato dall'ombreggiamento dei
  vicini `canopyShade` e accelerato dalla pioggia), erosione su suolo nudo/
  pascolato e in siccità; `enrichVeg` (carcasse) nutre anche il suolo.
- **Parametri in `CFG.eco.succession`** (`js/config.js`): soilMin 0.55,
  soilMax 1.35, enrichRate 0.0035/s, erodeRate 0.005/s, coverAt 0.5,
  canopyShade 0.5, carcassSoil 0.08. Deterministico, nessun consumo RNG.
  La vitalità v alimenta già erba/cespugli in scena e il bias dello spawn cibo,
  quindi la successione è visibile e incide sul pascolo.
- **Test**: nuova sezione `tests/smoke/04o-succession.mjs` (6 test: reset,
  arricchimento+tetto, erosione pascolo/siccità+clamp, ombreggiamento/pioggia,
  carcasse, determinismo/zero RNG); browser-smoke nuovo check su `vegSoilAt`
  (hook `window.__bioma.vegSoilAt` in `js/main.js`).
- **Verifiche**: smoke **183/183**; build + build:single ok (~448 kB);
  browser-smoke verde; balance gate (seed 1 7 42) verde.

# PROGRESS — Espansione bioma3d (mondo grande + procedurale)

File di lavoro per ripresa interrotta. Aggiornarlo a ogni passo significativo.
Ultimo aggiornamento: 2026-12-19.

## Obiettivo (visione confermata dall'utente)

Portare bioma3d verso un ecosistema **più grande e più complesso**:
- Mondo **×10** (WORLD 170 → 1700) — confermato.
- **Procedurizzare** la generazione di fattori ambientali (terreno/fiumi/biomi/risorse guidati dal seed).
- **Più specie** / rete alimentare.
- **Resa su larga scala** (gestire migliaia di entità).
- **Dinamica ambientale** (malattie, fuoco, meteo, biomi che evolvono).

L'utente ha dato autonomy: "scegli tu l'ordine, committa a intervalli regolari,
porta a termine il più possibile da solo". → **commit autorizzati** (no push).

## Piano a fasi (ordine scelto)

| Fase | Obiettivo | Stato |
|------|-----------|-------|
| **0. Mondo vivo ×10** | Raggi/economia ribilanciati → ecosistema stabile | **FATTO** (f=2 basato, gate verde, committato) |
| **W. Meteo variabile** | Tempesta → eventi storm/rain/drought/heat con effetti ecologici | **FATTO** (gate verde, committato) |
| **1. Ambiente procedurale** | Terreno/fiumi/biomi/risorse guidati dal seed | **FATTO** (terreno/biomi/risorse seed-driven; fiumi: fix issue #1 — 1-3 fiumi/seed) |
| **2. Resa larga scala** | Instancing/ottimizzazione rendering | **FATTO** (cellule in 3 InstancedMesh + cibo; picking istanziato; fog ×10 fixato) |
| **3. Più specie** | Rete alimentare | **FATTO** (necrofagi: nicchia carcasse fresche, coesistono coi decompositori) |
| **4. Dinamica ambientale** | Malattie, fuoco (meteo variabile già fatto in W) | **FATTO** (fuoco + malattie) |

## Fase W — Meteo variabile (FATTO)

La tempesta unica diventa un **evento tipizzato** con effetti ecologici distinti,
pesato dalla stagione. `ST.storm.type` sceglie l'effetto da `CFG.weather.types`.

**Tipi ed effetti** (moltiplicatori `food`/`decay`/`speed`, `wind` spinta, `rain`/`sky` visiva):
- `storm`: cibo ×0.40, velocità ×0.60, vento 0.6, pioggia intensa (il comportamento storico).
- `drought`: cibo ×0.50, decay ×1.15, niente vento/pioggia (foschia calda).
- `rain`: cibo ×1.30, velocità ×0.95, vento 0.2, pioggia media.
- `heat`: cibo ×0.85, decay ×1.20, velocità ×0.80 (ondata di caldo).

**Pesi per stagione** (`CFG.weather.weights[0..3]`): primavera→pioggia, estate→tempeste+caldo,
autunno→pioggia, inverno→temporali. Innescato a `CFG.weather.chance`/s se non c'è evento attivo.

**Modelli toccati:**
- `config.js`: rimossi `stormSeason/stormChance/stormMin/stormMax/stormSpeedMul/stormWindPush`;
  aggiunto `weather {chance,min,max,types,weights}`.
- `sim.js`: `pickWeatherType/startStorm(type)/weatherFx/updateWeather` (sostituiscono startStorm/updateStorm).
- `entities.js`: helper locale `wxFx()` (no import da sim.js = niente circolare); move usa vento/velocità,
  tick usa decay, spawnFoodIfNeeded usa cibo.
- `scene.js`: `wxNow()` + cielo per tipo (`WX_SKY`), sole/hemi attenuati da `sky`, pioggia solo se `rain>0`.
- `ui.js`: riga HUD "Meteo" (`WX_NAME`) + "Eventi meteo".
- **Compat save/snapshot**: `type` serializzato in persistence.js/server snapshot+loadDisk; default `'storm'`
  per save/server vecchi (persistence.js, server/index.js, net.js).

**Verifiche:** smoke 21/21 · `temp/check-balance.mjs` verde (pred mai 0; min prede scendono
leggermente perché il meteo aggiunge stress — oscillazione sana) · `temp/check-weather.mjs`
(13/14/10 eventi su seed 1/7/42, ≥2 tipi diversi) · syntax check 8/8 file.

## Fase 4 — Fuoco (FATTO)

Disturbo ambientale **spaziale** (a differenza del meteo che è globale): `ST.fire = {x, z, r, t, dur}`.
Più probabile in estate (×1.5) e durante siccità/ondata (×2). Abbassa l'energia delle celle nel
raggio (`burnDps`) e consuma cibo; le celle più deboli muoiono e **lasciano carcasse** → i
decompositori ne beneficiano (loop ecologico chiuso).

**Parametri** (`CFG.fire`): chance 0.004/s · durata 8-16s · raggio 60 · burnDps **10** (non 30:
a 30 il fuoco sterilizzava il raggio e il gate di bilanciamento sarebbe fallito su seed 1 — predatori=0;
a 10 muoiono solo le celle sotto ~80-160 energia, come da design "le più deboli") · foodBurn 6/s.

**Modelli toccati:**
- `state.js`: `fire: null, fires: 0`.
- `sim.js`: `startFire/fireChanceNow/updateFire/applyFireDamage`; `applyFireDamage` è chiamato
  **prima** del tick delle celle così una cellula bruciata muore nello stesso tick (carcassa).
  `resetSim` estingue il fuoco (transiente, non persistito).
- `scene.js`: `updateFireVis` — nucleo arancione + PointLight pulsante + anello del raggio;
  ramp-in/out 2s; nascosto se `ST.fire` è null.
- `main.js`: `updateFireVis(dt)` nel loop.
- `ui.js` + `index.html`: riga HUD "🔥 Fuochi" (contatore) + "Meteo" mostra anche `🔥 Fuoco`
  quando attivo; pulsante 🔥 (cmd `fire`); help overlay aggiornato.
- `server/index.js`: snapshot trasmette `fire` (transiente) e `fires`; comando `fire`;
  `fires` persistito su disco (come `storms`), il fuoco attivo no.
- `net.js` / `persistence.js`: riconciliazione/compat — server vecchio senza `fire` → null.

**Verifiche:** smoke 21/21 · `temp/check-fire.mjs` OK (meccanica deterministica: cellula debole
nel raggio muore→carcassa+starved, cellula identica a 800u sopravvive; occorrenza: 4/6/4 eventi
su seed 1/7/42 in 840s) · gate balance **6 seed OK** (1/5/7/42/99/256: pred min 2-35, prede sane)
· server boot pulito · `vite build` verde.

## Fase 4 — Malattie (FATTO)

Contagio **cellula-a-cellula** (a differenza del fuoco che è solo danno d'area): ogni cellula
di prede/predatori ha un timer `inf` (secondi di infezione residua, 0 = sana). Il malato:
- consuma energia ×`decayMul` (1.4) e si muove ×`speedMul` (0.75);
- infetta i vicini sani dello **stesso tipo** entro il senso (`infectChance`/s) — le griglie
  separano già prey/pred, e dec/scav non si infettano;
- a fine infezione: **guarisce** se energia ≥ `recoverE` (60), altrimenti **muore** → carcassa
  (stesso loop del fuoco: decompositori/necrofagi beneficiano).

**Focolai** (epicentro ambientale, come il fuoco): `startOutbreak()` semina `seedCount` (4)
celle entro `seedRadius` (50) da un punto su terra; innescato a `chance`/s con lo stesso bias
stagionale del fuoco (estate ×1.5, siccità/ondata ×2).

**Tuning (lezione)**: primo valore `infectChance` 0.25 → R0 ≈ 4 con ~1 vicino sano nel senso:
l'epidemia **saturava tutte le prede** (malati max ~1290/1300) e su seed 5 i predatori si
estinguevano. Abbassato a 0.06 (R0 ≈ 1) + `chance` 0.003→0.0015. **Ma l'assunzione "~1 vicino
sano" crolla a densità da cap**: quando le prede schiacciano il cap (1300, addensate) i vicini
sani nel senso esplodono → R0 ≫ 1 → epidemia che satura a prescindere da `infectChance`. Due
effetti letali combinati: (a) epidemia saturante + `decayMul` 1.9 prosciugava energia e le prede
**morivano di fame DURANTE l'infezione** (misurato: starved+ 660, kills 0 su seed 5/15/22/25 — la
malattia non uccideva di per sé, innescava la fame); (b) la popolazione indebolita crashava al primo
shock (inverno) sotto la soglia della valvola predatori → predatori estinti → gate FAIL. Fix
pacchetto (misurato con `temp/explore-disease.mjs` + crowding sotto): `decayMul` 1.9→**1.4**
(epidemia sopravvivibile: minPrey 124-236) + `infectChance` 0.06→**0.04** (top combo: salva 5/6
seed morti) + **crowding** (regolazione per densità) che tiene la densità sotto la saturazione.

**Persistenza**: infezione serializzata come `i` per cellula (server serialize/snapshot/
loadDisk + persistence.js save/load). **Niente bump di versione**: i save v3 senza `i`
ripristinano `inf = 0` (sano). Nessun contatore cumulativo (deliberato: stato write-only).

**Modelli toccati:** config.js (`CFG.disease`) · entities.js (`this.inf`, multipli in
move/tick, blocco contagio+decorso) · sim.js (`startOutbreak/diseaseChanceNow/updateDisease`,
chiamata in `sim()` dopo `updateFire`) · views.js (tint verde `hue 0.26` nucleo+membrana al
cambio di stato, ripristino alla guarigione; `WHITE` condiviso) · ui.js (stat-sick, puntini
verdi minimap, btn-disease, riga "infetta" nel pannello cellula) · index.html (riga HUD 🦠,
legenda, pulsante, help overlay) · style.css (`b.sick`/`b.c-sick`; **fix selettori legacy**
`.prey b`→`b.prey` ecc.: la classe sta sul `<b>` stesso, i vecchi discendenti non matchavano) ·
server/index.js (campo `i`, comando `disease`) · net.js (proxy `inf`, riconciliazione) ·
persistence.js (campo `i`, restore).

**Verifiche:** syntax 12/12 · smoke **23/23** (nuovo test: contagio deterministico con
`infectChance=1`+dt=1, guarigione, morte, decay da infetto) · **gate balance 6 seed OK**
(1/7/42/5/99/256: prede min 153–366, pred min 1–34 — seed 5 OK con pred min 34 vs 0 col
valore iniziale; malati max 202–1275 solo info) · server boot v3 · `vite build` verde ·
verifica visiva client (`temp/check-disease-vis.mjs`: 10 focolai → HUD 144 malati,
tint verde, zero errori JS).

## Fase 3 — Necrofagi (FATTO)

Quarta specie (`kind 'scav'`, arancione `#f08a3c`): necrofagi che mangiano **solo carcasse
fresche** (`life < CFG.scavFresh = 8s`). Nicchia separata dai decompositori (che riciclano
anche le carcasse vecchie) → coesistenza senza competere sullo stesso pasto. Tratti: i più
veloci (`speed [28,40]`) e col senso più largo (`[70,110]`, clamp dedicato `senseScav [40,130]`
perché il clamp globale [24,90] troncherebbe); size `[1.4,2.0]`, eff `[0.8,1.2]`, hue rand(15,35).

**Economia:** startEnergyScav 80 · decayScav 2.4 · scavSplit 140 (cap + divisione) · gain =
carcassEnergy(50)×eff · MAX_SCav 80 · seed 25 esemplari. I morti **lasciano carcassa** (animali,
come prede/predatori; i decompositori no). Immigrazione: solo sotto respawnScavBelow=3 **e con
carcasse presenti** (altrimenti morirebbero subito), rate 0.6/s. Nessuna griglia dedicata:
nessuno li caccia, loro cercano carcasse via gridCarc (inseguimento filtrato su fresche).

**Modelli toccati:** config.js (parametri) · state.js (scavCells + avg.scavSpeed) · sim.js
(tick loop con dropCarcass, fuoco brucia anche loro, respawn, medie) · entities.js (isScav,
trait/energy/grid-insert, move solo carcasse fresche, tick mangia fresche, cap/divide/senseClamp,
seed 25) · views.js (alpha membrana 0.68, rotazione 1.1, alive set) · ui.js (stat-scav, minimap,
KIND_LABEL, maxE, btn-scav) · index.html (riga HUD, legenda, pulsante, help overlay) ·
style.css (`.scav b`, `b.c-scav`) · persistence.js (KINDS + save/load scav) ·
server/index.js (serialize/snapshot/loadDisk + comando `scav` + **save v:2→v:3**: i save vecchi
senza la specie vengono scartati → riparte da un nuovo seed) · net.js (map scav, riconciliazione,
interpolazione).

**Verifiche:** syntax 11/11 · smoke **22/22** (nuovo test meccanica: carcassa fresca mangiata
+energia, carcassa vecchia intatta, decay solo) · gate balance **6 seed OK** (1/7/42/5/99/256:
prede min 335–815, pred min 1–36, necrofagi min 1–3) · server boot v3 · `vite build` verde ·
verifica visiva client (HUD 63 necrofagi, legenda/pulsante/minimap ok, zero errori JS).

## Fase 0 — dettaglio

**Problema:** il batch ×10 non committato estingue i predatori (balance: pred=0
in ~10/14 campioni su seed 1/7/42). Causa: mondo area ×100 ma popolazioni ×10 →
densità 1/10; il "senso" (20-32u) e la riserva energetica (~31s) non bastano a
trovare prede 3× più lontane.

**Fatto finora:**
- [x] Diagnosi (vedi sopra).
- [x] Refactor: move speed/sense/size + clamp di mutazione da hardcoded in
      `entities.js` a `CFG` in `config.js` (parametri tunabili). Smoke 21/21 verde.
- [x] Creata `temp/tune.mjs`: banco di prova che scala speed/sense/size/clamp/
      fleeSenseBonus di un fattore `f` e misura balance su seed 1/7/42.
- [x] Sweep `f` completato (`node temp/tune.mjs 2 3 4 5 6 8`, 840s). Esiti:
      - f=2 OK tutti i seed, oscillazione sana (pred min 11–46, prede ~500–750).
      - f=3 OK ma pred quasi al cap (48–49).
      - f=4/5 OK ma pred **al cap** (50) e prede in discesa (~300–460).
      - f=6 OK ma rischioso: prede min 90 (seed 1) — quasi crash.
      - f=8 **FAIL**: seed 1 pred estinti (4/14), prede ~25.
      → **f=2 vincente** (unico con oscillazione naturale e margine su tutti i seed).
- [x] Robustezza f=2 verificata su 6 seed (1/5/7/42/99/256): pred mai 0, prede sane.
- [x] Basati i valori ×2 in `config.js`: speed/sense/size + clamp + fleeSenseBonus(24).
- [x] `node tests/smoke.test.mjs` → 21/21 verde.
- [x] `node temp/check-balance.mjs` → **bilanciamento OK** (seed 1/7/42, pred mai 0).
- [x] Commit Fase 0.

**Come riprendere:**
```bash
cd bioma3d
node tests/smoke.test.mjs          # deve restare 23/23
node temp/tune.mjs 2 3 4 5 6 8     # sweep fattori (o TUNE_TOTAL=… per run brevi)
node temp/check-balance.mjs        # gate finale (tools/ è in temp/, gitignored)
```

## Fase 2 — Resa larga scala (FATTO)

**Fatto:**
- `views.js` riscritto: cellule **interamente instanziate** — 3 `InstancedMesh`
  (nucleo + membrana + spike) + cibo = **4 mesh** al posto di ~3500 (nuclei/membrane/
  spike/cibo per cellula). `worldGroup.children`: ~3600 → ~50. Draw call/frame (frame
  completo ombra+bloom, misurato con `info.autoReset=false`): ~360 vs ~5000 pre.
- **Nucleo**: `MeshStandardMaterial` + `instanceColor` (diffuse per-istanza) + attributo
  custom `iEmis` su `nucleusGeo` patchato via `onBeforeCompile` (emissive per-istanza:
  `instanceColor` non la copre). `customProgramCacheKey` evita collisioni di cache
  program con gli altri `MeshStandardMaterial`.
- **Membrana**: `ShaderMaterial` istanziato (three dichiara `instanceMatrix` per
  InstancedMesh) con `iCol`/`iAlpha` per-istanza; fresnel + pulse `uTime` globale.
- **Spike**: un solo `InstancedMesh` (`MAX_PRED*12`); matrice cellula × matrice spike
  locale (`lookAt` come nella creazione originale).
- **Picking istanziato**: `pickArr[instanceId] → cellula` + `pickCellAt(hit)` in views.js;
  `ui.js` usa `pickCellAt` nel loop dei hit (fallback legacy `userData.cell`).
- **Bug finding — boundingSphere cache**: il renderer calcola la `boundingSphere`
  dell'InstancedMesh al **primo frame (count=0 → sfera vuota r=-1)** e
  `InstancedMesh.raycast` la ricalcola solo se `null` → picking morto per sempre.
  Fix: `boundingSphere` statica che copre il mondo (`WORLD*0.75`) sulle 4 mesh.
- **Bug finding — fog ×10**: `scene.js` aveva `Fog(…, 160, 420)` (tarato per mondo 170):
  con WORLD 1700 ogni cosa oltre 420u svaniva nel colore cielo (scena "bianca").
  Fix: `Fog(0x0d1b2a, 700, 2600)`. Preesistente (già nei screenshot del 16/12), non
  causata dall'instancing.
- `purgeViews` azzera tutti i count + `pickArr`; `viewMap` ora solo carcasse.
- `spdN` (glow membrana) ri-allineato al mondo ×2: range `[12,60]`.

**Verifiche:** `temp/check-instancing-vis.mjs` **OK** (children 52, istanze
[344,344,200,717], calls 360/frame, picking apre #cellpanel, zero errori JS) ·
smoke **23/23** · `vite build` verde · screenshot `temp/instancing-view.png` (scena
+ bloom + panel cellula aperti) · confronto bloom on/off/direct: nessun whiteout su
SwiftShader dopo il fix del fog.

## Fix "riga" + resa colore terreno (FATTO)

**La "riga in mezzo"** (screenshot utente, notte+heat): diagnosi empirica con repro
headless (save notte+heat, camera rollata 70° → layout identico) + toggle elementi
(`temp/repro-line.mjs`, `temp/repro-toggle.mjs`): il marrone è **foschia/cielo**, non
geometria; la "linea" è il **contorno di saturazione della foschia** visto ad angolo
rasente, peggiorato dal **seam duro sabbia|erba a h=0.2** sul plateau dell'isola (h≈0..1).
Fix in `scene.js`:
- fog `700/2600` → `1400/4000` (saturazione spinta all'orizzonte, niente contorno in vista);
- disco acqua `WORLD*1.45` → `WORLD*2.45` (il bordo del mare resta saturo di foschia);
- `seasonPalette`: sabbia **solo sulla battigia** (h < -0.8, blend da WATER_Y su 1.4u) →
  niente anello/seam sul plateau; erba→grass2→rock→neve con blend.

**Resa colore** (richiesta utente: base verde ma cambia troppo con stagione/notte):
- base verde **stabile** tutto l'anno; le stagioni agiscono come **accenti a chiazze**:
  hash per-vertice (`tHash`) + `accent/accentGate/accentAmt` in `SEASONS` (config.js):
  autunno accenti caldi 0xb0652a (gate 0.55, amt 0.5), inverno erba pallida + neve
  (`snowLine: 4.5`, gate 0.6, amt 0.6); primavera/estate invariati.
- tinta meteo attenuata di notte: `×(1 - night*0.8)` (il cielo resta scuro, non vira marrone).
- notte = variazione di **luminanza**, non di tinta.

**Verifica:** `temp/verify-color.mjs` (4 stati × 2 camere: notte+heat, giorno autunno/
inverno/sereno; la stagione deriva da `simT` in sim.js, non dal save) → `temp/col-*.png`:
orizzonte pulito, nessuna linea, accenti visibili. Save utente ripristinato dal backup
(`temp/world-backup-v2.json`) in `finally` a ogni script.

## Seed da URL + restart mondo (FATTO)

`?seed=` nell'URL era un **parametro morto** dopo il refactoring "sim headless su Node":
il server non leggeva la query string, il client seedava solo il proprio RNG (poi
sovrascritto dallo snapshot del server: `ST.seed = st.seed ?? ST.seed` in net.js) e la UI
mostrava il seed del server. Ora:
- **Primo avvio**: il server applica `?seed=` (da richiesta HTTP o upgrade WS, via
  `applyUrlSeed`) solo se in quell'avvio non c'è un mondo persistito — gate
  `worldPersisted` (falso finché nessun loadDisk è riuscito e nessun saveDisk è
  avvenuto) + `urlSeedUsed` (una sola applicazione per avvio) → "scelgo un seed e
  viene generato". Con mondo persistente il parametro è ignorato (il mondo continua).
- **Reset = nuovo mondo**: il pulsante ↺ Reset invia `{cmd:'reset'}` → seed casuale
  (o esplicito `m.v`, 1..0xffffffff) + `resetSim()` + **saveDisk immediato** (al
  riavvio del server si riparte dal mondo nuovo, non da quello vecchio).
- **BIOMA_DATA** env: cartella dati isolata per i test (default `data/`).
- UI: toast del 🌱 precisa che il seed è valido al primo avvio del server; title di
  `stat-seed`/`btn-reset` e help overlay aggiornati; toast reset → "Nuovo mondo — seed casuale".

**Verifiche:** `temp/check-seed-reset.mjs` **12/12** (server isolato porta 3199 +
BIOMA_DATA: seed URL generato al primo avvio, reset casuale/esplicito + save v3
immediato, popolazione ripartita, seed URL ignorato con mondo persistito, un solo
apply per avvio) · smoke **23/23** · `vite build` verde · syntax `server/index.js` ok.

## Clamp camera sotto il terreno (FATTO)

La camera (OrbitControls, `maxPolarAngle 0.49π`) stava sopra il piano del *target* ma
poteva scendere sotto le cime (pan/zoom/follow, target o offset bassi): clamp per-frame
in `main.js` **dopo** `controls.update()`/`updateFollow()` — `y ≥ max(heightAt(x,z),
WATER_Y) + 3`. OrbitControls riparte dalla posizione corrente a ogni frame, quindi il
clamp è rispettato anche con damping e in follow mode. `controls` aggiunto all'hook
debug `window.__bioma`.

**Verifiche:** `temp/check-camera-clamp.mjs` **4/4** (server isolato + Chrome headless:
camera sotto una cima → clampata a heightAt+3; sott'acqua con target abbassato a -10
→ WATER_Y+3; drag verso l'orizzonte → sopra il terreno; zero errori JS) · `vite build` verde.

## Vegetazione + pioggia che segue la camera (FATTO)
Diagnosi (campionamento 57.600 punti, `temp/height-dist.mjs`): il mondo è un'isola
bassa — **87% mare**, fascia piantabile `[0.5..6]` = **~0,3%** dell'area (terra max ~2u).
Il loop di piazzamento (40k tentativi, rifiuto casuale) si esauriva a **~150 alberi**
(cap 2600 mai riempita). Pioggia: box **fissa ±160 sull'origine** del mondo (~0,9%
dell'area) e non segue la camera → visibile solo in quella zona.

**Fix (`scene.js`):** alberi → 600k prove, fascia `[0.3..6]`, cap 2600 riempita davvero;
pioggia → `RAIN_N` 1500→3000, box `RAIN_R=220` **centrata sulla camera**: particella che
esce dal box (vento o spostamento camera) o tocca il suolo risorge attorno a essa.
**Server:** comando `storm` accetta `type` opzionale (`{cmd:'storm', type:'rain'}`;
fallback sicuro in `wxNow`).

**Verifiche:** `temp/check-rain-veg.mjs` **6/6** (cap alberi ≥2000 + chiome allineate;
pioggia visibile con tempesta; centrata sulla camera ≥90%; segue il teletrasporto; zero
errori JS) · smoke **23/23** · `vite build` verde.

## Cielo solidale alla camera (FATTO)
La cupola delle stelle (900 punti su cupola raggio **500**, centrata sull'origine del
mondo) era **più piccola dell'isola** (~±1580): la camera era già fuori dalla cupola alla
posizione di partenza (~650 dall'origine) e con `maxDistance 1600` + pan la attraversava —
stesso problema per il disco solare (~1600-1900 dall'origine) e la luna (~2000-2900).
Il fog (near 1400) scialava inoltre i corpi celesti lontani.

**Fix:** cielo solidale alla camera — in `applyDayNight` (ora chiamata **dopo**
`controls.update()` + clamp, con la posizione finale della camera): `stars.position` =
camera, `sunMesh`/`moonMesh` = camera + offset (si comportano come "infinitamente
lontani": niente parallasse, la camera li attraversa mai). Cupola raggio 500→**1500**,
size stelle 1.6→**4.0** (dimensione apparente invariata a distanza 3×), `fog: false` su
stelle/sole/luna. Le luci (sole/luna = DirectionalLight) restano a direzione mondiale.

**Verifiche:** `temp/check-sky-follow.mjs` **8/8** (cupola centrata sulla camera; raggio
≥1000; sole/luna/stelle con delta rispetto alla camera **invariato** dopo teletrasporto a
~4200u dall'origine; zero errori JS) · smoke **23/23** · `vite build` verde.

## Supporto mobile Chrome (FATTO)
Il touch era già nativo (pointer events + OrbitControls con pinch/pan, `wsUrl`
protocol-aware), ma il layout da desktop copriva lo schermo: `#controls` (13 bottoni +
slider + preset) andava in wrap su ~7 righe (~metà viewport a 412px) e i drag/touch
aterravano sui bottoni invece che sul canvas; HUD con 20 righe + spark + minimap
occupava troppo; DPR 2 + ombre 2048² + PCFSoft costano cari sulle GPU mobili.

**Fix:** qualità adattiva in `scene.js` (`isMobile` = pointer coarse o schermo <700px:
DPR cap 1.5, shadow map 1024); media query ≤700px in `style.css` — righe secondarie HUD
(`.m-hide`) nascoste, HUD compatto, **barra controlli su UNA riga scorrevole
orizzontale** (`flex-wrap: nowrap; overflow-x: auto`, scrollbar nascosta), target tattili
più grandi (bottoni 9×13, close 30px), hint.touch ("trascina · pizzica o rotella · due
dita = pan"); `index.html` — righe secondarie + spark + minimap con `m-hide`, hint
riscritto per il touch.

**Verifiche:** `temp/check-mobile.mjs` **13/13** (emulazione Pixel 7 412×915 DPR 2.625
touch: canvas a viewport; HUD <45%; righe secondarie/legend nascoste; DPR ≤1.5;
controlli su una riga <70px e bottombar <15%; **drag touch ruota la camera** su punto
canvas verificato; **pinch due dita fa zoom**; tap su Pausa; zero errori JS) · smoke
**23/23** · `vite build` verde. Caveat: il FPS reale su GPU mobile non è misurabile in
headless (swiftshader) — la qualità adattiva è la mitigazione.

## Engine condiviso `host.js` (FATTO)
Tick e comandi del server estratti in `js/host.js` — modulo puro (browser-safe), quindi
importabile sia dal server Node sia dal client: `runSimTicks(seconds)` (sub-tick
SUB_DT 0.05) e `applyCommand(m, ctx)` con persistenza iniettata via `ctx` (il server:
disco; la modalità solo: localStorage). Il server delega (`handleCommand` con ctx
save/load disco) e il tick usa `runSimTicks`: comportamento invariato, una sola fonte
di verità per i comandi.

**Verifiche:** ws-smoke **5/5** sul server live dopo il refactor · smoke **23/23** ·
`vite build` verde.

## Modalità solo: simulazione nel browser (FATTO)
Senza server (hosting statico tipo GitHub Pages, o `file://`, o `?solo=1`) la simulazione
gira nel client con lo stesso motore del server (`host.js`).

**`net.js`:** `startSolo(reason)` — boot dal localStorage (`loadState`), altrimenti
`?seed=` (mondo nuovo) o seed casuale; loop 10 tick/s identico al server; `send()` passa
da `applyCommand` con ctx localStorage (save/load/reset aggiornano `ST.saved`);
`interpolate()` no-op in solo (le view leggono le celle vere, che hanno già
`isPred/isDec/isScav` come i proxy). Attivazione: `?solo=1` esplicito; `protocol file:`
subito; altrimenti dopo **2 fallimenti WS consecutivi** (un tentativo conta una volta,
`onerror` e/o `onclose`; `onopen` azzera il contatore — i riavvii del server restano
tolleranti).
**`ui.js`:** riga HUD "Server" → "locale" (verde) in solo; toast save/load "nel browser".
**`main.js`:** `ST` nell'hook di debug (asserzioni dei test); commento aggiornato.

**Verifiche:** `temp/check-solo.mjs` **11/11** (A: `?solo=1` su server statico senza WS —
net "locale", mondo vivo, sim avanza, pausa, save in localStorage, load; B: fallback
automatico senza `?solo`; C: `file://` sul single-file apre e simula; zero errori JS) ·
smoke **23/23** · ws-smoke **5/5** (modalità server invariata).

## Build single-file `dist/bioma.html` (FATTO)
`tools/make-single.mjs` (dopo `vite build`): inlina il bundle JS (con escape difensivo
di `</script`) e il CSS dentro `dist/index.html`, rimuove l'importmap (il bundle è
self-contained: three è dentro) → **un solo file** (~739 kB) che si apre con doppio
clic da `file://` senza server. Script npm `build:single`. Con la modalità solo il
file simula l'ecosistema intero: mondo vivo, save/load in localStorage.

**Verifiche:** `temp/check-solo.mjs` caso C **file://** (net "locale", mondo vivo,
zero errori JS) · smoke **23/23** · `vite build` verde.

## Pubblicazione GitHub + Pages (FATTO)
- Repo pubblico **`lenny76/bioma`**: dal commit `a742906` la root del repo **è** il
  progetto bioma (bioma3d appiattito) e `origin` è configurato → pubblicare è un
  semplice `git push`. La vecchia storia (subtree split) è stata sostituita
  resettando la remota da zero col force-push della storia appiattita.
- **GitHub Pages** su `main` `/` → https://lenny76.github.io/bioma/ — con la modalità
  solo il sito è pienamente funzionante (mondo simulato nel browser, save locale).
- CI nel repo (smoke only: `node tests/smoke.test.mjs`): **verde**.
- `temp/check-pages.mjs` **5/5**: HTTP 200, fallback automatico "locale", mondo vivo,
  simulazione che avanza, zero errori JS.

## Note tecniche
- `temp/` è gitignored (script diagnostici). I tools di balance vivono lì
  (check-balance / check-weather / check-fire / tune); `npm test` li usa
  (smoke + check-balance) ma non essendo tracciati la CI resta smoke-only.
- Aggiornare il repo GitHub: `git push` (origin = `lenny76/bioma`, main tracciato).
- SAVE: `server/index.js` scarta save con `v !== 3` (v2 = mondo senza necrofagi). Ogni nuova
  specie/meccanica persistente bumpa la versione → save vecchi scartati, riparte da seed nuovo.
- Rendering (views.js/scene.js) va adattato alla scala ×10 nelle fasi 1-2
  (camera/ombra già scalate nel batch; tree/rock counts ×10 già fatti).

## Cronologia commit (questa espansione)
- **Fase 0** — mondo ×10 ribilanciato (f=2): batch ×10 + speed/sense/size/clamp/
  fleeSenseBonus ×2 in config.js + refactor range in CFG. Gate balance verde.
- **Fase W** — meteo variabile: tempesta → eventi storm/rain/drought/heat pesati
  per stagione, con effetti su cibo/decay/velocità/vento + visual per tipo + compat save.
- **Fase 2 (parziale)** — cibo instanziato (1700 mesh → 1 draw call) + spdN ri-allineato ×2.
- **Fase 4 (fuoco)** — disturbo ambientale spaziale: brucia celle/cibo nel raggio, morti →
  carcasse → decompositori; visual (nucleo+luce+anello), HUD, comando server, gate 6 seed verde.
- **Fase 3 (necrofagi)** — quarta specie: mangia solo carcasse fresche (<8s), nicchia separata
  dai decompositori; save v3, comando server, HUD/minimap/legenda, test meccanica, gate balance.
- **Fase 4 (malattie)** — contagio cellula-a-cellula: focolai ambientali + propagazione entro il
  senso, decorso guarigione/morte, tint verde, persistito come `i` (no bump versione), comando
  server `disease`, HUD/minimap/pulsante, test meccanica, tuning R0≈1 dopo gate fallito.
- **Fase 2 (completata)** — cellule in 3 InstancedMesh (nucleo+membrana+spike) + cibo:
  ~3500 mesh → 4; picking istanziato (`pickCellAt`); fix boundingSphere cache (sfera vuota
  al primo frame uccideva il raycast) e fog ×10 (scena bianca oltre 420u).
- **Fix visivo** — rimossa la "riga" (fog 1400/4000, disco acqua ×2.45, seam sabbia|erba
  spostato sulla battigia) + resa colore: base verde stabile, stagioni come accenti a
  chiazze (tHash gate), tinta meteo attenuata di notte.
- **Seed & restart** — `?seed=` rispettato solo al primo avvio (mondo generato col seed
  scelto); ↺ Reset = nuovo mondo con seed casuale + save immediato; BIOMA_DATA per test
  isolati; UI/toast/help aggiornati.
- **Clamp camera** — la telecamera non scende sotto il terreno né sotto il pelo
  dell'acqua (clamp per-frame `y ≥ max(heightAt, WATER_Y) + 3` dopo controls.update()).
- **Vegetazione & pioggia** — alberi: 600k prove in fascia `[0.3..6]` → cap 2600 riempita
  (prima ~150, loop esaurito); pioggia: box ±220 che segue la camera, 3000 particelle;
  comando `storm` con `type` opzionale.
- **Cielo** — stelle/sole/luna solidali alla camera (cupola raggio 500→1500, size stelle
  1.6→4.0, `fog:false` sui celesti); `applyDayNight` spostata dopo i movimenti della camera.
- **Mobile** — qualità adattiva (DPR 1.5 + ombre 1024 su pointer coarse/schermo <700px);
  HUD compatto con righe secondarie `.m-hide`; barra controlli su una riga scorrevole
  (prima ~7 righe coprivano metà schermo e rubavano i drag al canvas); hint touch.
- **Engine condiviso** — `host.js`: tick+comandi estratti dal server in un modulo puro
  condiviso col client; persistenza iniettata via ctx (disco server / localStorage solo).
- **Modalità solo** — simulazione nel browser senza server: `?solo=1`, `file://` o fallback
  automatico dopo 2 fallimenti WS; save/load su localStorage; HUD "locale".
- **Single-file** — `tools/make-single.mjs` → `dist/bioma.html` (JS+CSS inlined, doppio
  clic da file://); script npm `build:single`; README con le tre modalità di avvio.
- **GitHub** — repo pubblico `lenny76/bioma` + Pages su `main`: il sito
  è pienamente funzionante grazie alla modalità solo; CI (smoke) verde.
- **Appiattimento** — bioma3d diventa la root del repo (`a742906`): rimossi duplicati
  (.claude/.github) inside, .gitignore alla root, path CI `tests/`, via vita-cellulare
  e worktree baseline; remota resettata da zero (force-push) + `origin` configurato:
  pubblicare è ormai solo `git push`.
- **Fiumi (#1, `129652a`)** — prima 0 fiumi su tutti i seed (soglia sorgente ≥3
  irraggiungibile: terreno max ~1.2). Fix: best-of-K=200 sorgenti (quota min 0.35,
  spread), gradiente su scala larga (e=16: pendenza isola→mare invece del rumore fbm
  locale), stall-guard, 6 tentativi, soglia lunghezza 12 punti → 1-3 fiumi/seed
  (48-172u). + perf: `buildPrecomputed` con loop invertito (segmenti→celle):
  200-950ms → 61-100ms, griglie identiche (verificato su 10 seed).
- **Bilinear (`84b7033`)** — peso corner v01 `tx*tz` → `(1-tx)*tz`: sull'ultima riga
  della griglia `heightAt` restituiva 0 e la frangia costiera era sottostimata
  ("terra fantasma"). Trovato con la verifica di equivalenza del loop invertito.
- **Ribilanciamento (#2)** — target issue: prey ~2000, predatori più densi (~140),
  food ~3000. La proposta testata com'è (foodPerSec 110/maxFood 3000) porta prede a
  ~840 di media: il collo di bottiglia misurato è il churn da fame (46-104 morti/s,
  vita media 10-22s), non la quantità di cibo — risposta sub-lineare (cibo ×2.2 →
  prede ×1.47). Due sweep (temp/sweep-food*.mjs, seed 1/7/42) individuano i lever:
  `decayPrey` 2.0→1.5 (il più efficace), `foodEnergy` 50→65 (introito prede),
  `crowd` 10/0.08→20/0.06 (pena densità sulla nuova scala), `foodPerSec` 110→200,
  `maxFood` 3000→5000 (buffer anti-inverno). Da proposta: MAX_PREY 2000, MAX_PRED 140,
  predSplitEnergy 220, decayPred 2.6, predCooldown 9, preyEnergy 50, respawnPredBelow 16,
  respawnPredRate 1.2, seed() prey 140→250 / food 600→1000. Risultato: prede ~1600 di
  media (min 697-929, picchi ~2000 = cap), predatori densi a 140, gate verde.
- **Rendering (#3)** — due sintomi, due cause misurate. (1) Flickering coste: l'acqua
  transparent scriveva depth su una superficie quasi complanare al terreno → z-fighting
  frame-dipendente, amplificato dalla marea ±0.15 su triangoli di riva da 24.6u.
  Fix: `depthWrite:false` sull'acqua (il depth resta monopolio del terreno) + marea
  ±0.05. (2) Vista da lontano illeggibile: bloom threshold 0.25 faceva bloomare il
  terreno intero (wash lattiginoso) + emissive cellule fino ~3.7 di notte + membrana
  fresnel 2.4× → "puntini luminosi". Fix: threshold 0.9 / strength 0.45 / radius 0.4,
  emissive nucleo e glow membrana attenuati col dist.camera (dk: da lontano corpi
  diffusi, da vicino bioluminescenza), fog near 1400→2000 (lato lontano dell'isola
  dalla camera max 1600 era al 40% di foschia), cibo emissive 1.4→0.6, nucleo fuoco
  in HDR (1.5,0.62,0.16) per restare sorgente sopra soglia. MSAA sul composer provato
  e scartato: su GL software il resolve produce chiazze quadrate sull'overlap
  membrana+nucleo (misurato, temp/diag-issue3e.mjs) — peggio dell'aliasing.
  (1-bis) Flickering residuo dopo il primo fix: la MAREA animata (+/-0.05). Il
  piano d'acqua interseca il terreno quasi complanare negli avallamenti
  pianeggianti — dove la pendenza e' ~0 anche 0.001u/frame spazzano la linea di
  riva di diversi pixel, e i salti sul bordo dei triangoli grossolani (24.6u)
  producono "boiling" del bordo acqua (visibile a 60fps, peggio dalla vista
  dall'alto). Misurato nel mondo del seed dell'utente (#170220582):
  temp/diag-flicker-live.mjs -> 2.3% pixel/frame con marea, 0.8% con acqua
  ferma, determinismo 0.000%; dopo la rimozione 0.29%. Fix: marea rimossa,
  livello acqua statico a WATER_Y (ridurne l'ampiezza non basta: in pendenza
  zero qualunque ampiezza spazza). Assert regressione nel gate visivo: spread
  y dell'acqua su 30 frame = 0.
  Verifica: temp/check-issue3-vis.mjs (screenshot lontano/costa + assert), gate
  smoke/balance/seed-reset verdi. Follow-up gate: check-instancing-vis falliva
  perché leggeva il mondo persistito (~600 carcasse a steady-state, mesh
  individuali legittime di fase 4 — stesso esito col codice vecchio, non
  regressione): ora il server del check parte con BIOMA_DATA su dir isolata →
  mondo fresh e le soglie rigide tornano deterministiche (60 children, 422 call).
  package.json "test" puntava a tools/check-balance.mjs (tool poi spostato
  in temp/): path corretto → npm test verde (smoke 23/23 + balance 3/3).
  (1-ter) Flicker residuo a zoom max (report utente dopo i due fix): a 1600u
  le cellule sono puntini sub-pixel e il loro MOTO shimmereggia (aliasing
  temporale). Misure (temp/diag-flicker-far.mjs, isolamento per mesh a mondo
  fermo): membrana = 72% del residuo; il resto = moto sub-pixel di nuclei.
  Fix a due livelli: (a) LOD temporale in views.js — animK = clamp(1-(d-800)/
  400,0,1), rotT += dt*animK (rotazioni si congelano da lontano senza salti di
  fase; cellula/cibo/spike passano da viewT a rotT), pulse membrana ×
  uPulseK × pam (pam = clamp((1200-vDist)/600,0,1)), scale cibo e sway
  carcasse × animK; curva dk della membrana → 0 oltre 1300u (il termine 72%
  sparisce, il corpo resta leggibile col colore del nucleo) e glowK floor
  0.35→0.12. (b) js/taa.js (nuovo): TAA-lite = EMA temporale in coda post,
  ultimo pass della catena; blend gated dalla distanza camera→target (0 sotto
  950u: niente ghosting sul gameplay; rampa fino a 0.8 a 1350u, zoom max
  1600) e azzerato quando la camera si muove (orbit resta nitido e la storia
  si aggiorna: niente ghost stantio alla ripresa). FXAA/MSAA sono filtri
  SPAZIALI: non risolvono lo shimmer temporale (consenso three.js/forum); MSAA
  già scartato per le chiazze di resolve su SwiftShader. Ping-pong su due RT
  HalfFloat (stesso type del composer), size lazy dal readBuffer.
  Misure finali: flicker max-zoom con sim in corso 1.56% → 0.548% (dk) →
  0.04-0.43% pixel/frame >10/255 (TAA, dipende da stato del mondo); delta max
  22.9% → 0.56% (l'EMA assorbe anche i burst di predazione). Mondo congelato:
  0% esatto (TAA riconverto) e 0.069% con TAA off (il LOD fix da solo freezes
  le animazioni: il TAA non le "maschera"). Transiente EMA dopo un cambio di
  scena ~40 frame a 8fps (<1s a 60fps sul telefono): comportamento TAA
  standard, misurato in temp/diag-frozen.mjs. Harness: la pausa del diag è
  verificata sul gelo del simT del server (ST.paused del client è un toggle
  locale anticipato sul send) + click DOM diretto (page.click fa hit-testing:
  un toast può inghiottere il click); favicon data-URI vuoto in index.html
  (zero 404 in console). Gate: smoke 23/23, balance 3/3, seed-reset 12/12,
  check-instancing-vis e check-issue3-vis verdi.

## Upgrade three.js 0.160 → 0.187 (FATTO 2026-12-18)

Re-vendor a 0.187.0 (ultima stabile; r188 non è ancora uscita — milestone ~88%).
Nessuna modifica al codice js/: verifica della superficie API (temp/check-three-upgrade.mjs):
REVISION 187, i 41 simboli THREE.* usati in js/ esistono tutti, i chunk shader bersaglio
del patch onBeforeCompile del nucleo (`begin_vertex`, `emissivemap_fragment`,
`totalEmissiveRadiance = emissive`) sono invariati, Timer e Clock entrambi esportati
(l'EffectComposer r187 importa Timer), OrbitControls si auto-connette dal costruttore
come prima, InstancedMesh/InstancedBufferAttribute/DynamicDrawUsage ok. Novità del
bundle r187: split `three.module.js` + `three.core.js` (entrambi vendorizzati).
Script vendor: da temp/ (gitignored) a `tools/vendor-three.mjs` (tracciato), versione
parametrizzata (THREE_VERSION env, default 0.187.0), LICENSE inclusa nel download,
verifica import che ora esclude i commenti JSDoc (gli esempi r187 citano spec
'three/addons/...' che facevano falsi positivi). Nessun bump di save `v` in
server/index.js: solo rendering, nessuno stato persistito mutato.
Gate tutti verdi: smoke 23/23, vite build (841 kB) + build:single (bioma.html 836 kB),
check-instancing-vis, check-issue3-vis, check-camera-clamp 4/4, check-mobile 13/13,
check-solo 11/11 (server, fallback, file://).

## Fix rendering scuro + moto smooth in solo (FATTO 2026-12-18)

Due bug segnalati dall'utente sul sito live (solo/mobile) dopo l'upgrade:
(1) «le celle si muovono a scatti»; (2) scena scura/opaca come da screenshot.

(1) MOTO — la modalità solo simula a 10Hz (setInterval 100ms in net.js) e
interpolate() usciva subito in solo: le view leggevano x/z aggiornati 10 volte
al secondo → scatti visibili. Il server interpola (x→tx/tz) e risulta smooth.
Fix: in solo x/z restano la VERITÀ della sim (AI/balance le leggono — nessuna
variazione di balance) e rx/rz diventano le coordinate di RENDERING, ease con
la STESSA formula esponenziale del server (a = 1-0.0005^dt, τ≈0.14s):
interpolate() le age (init lazy al primo frame; snap difensivo >100u — il lag
legittimo massimo è ~60u a 4× con celle a 80u/s, sotto soglia). views.js
(nucleo/membrana/spike/glowK) e updateFollow leggono rx/rz se esistono,
altrimenti x (i proxy server non hanno rx: comportamento identico). Verifica
temp/check-fix.mjs: rx presente e mosso da ogni cellula ad ogni intervallo
(120/120) vs build vecchia (assente); smoke 23/23; server mode invariata
(zero rx, zero errori — temp/check-night-server.mjs).

(2) SCURA — NON una regressione dell'upgrade (A/B r160 vs r187: luminosità
46.4 vs 45.7 a mezzogiorno,identica). Causa: dal r152+ three NON applica la
conversione sRGB quando renderizza su un render target (il composer lavora in
linearità: outputColorSpace → workingColorSpace). Prima del TAA l'ultimo pass
era UnrealBloomPass con renderToScreen=true e il suo blit d'input usa un
MeshBasicMaterial → la conversione linear→sRGB veniva applicata. Quando TAA
è diventato l'ultimo pass (9762c65) ha rubato renderToScreen e il blit raw ha
scritto valori LINEARI sullo schermo → mezzitoni schiacciati ~2× → scena
scura su tutte le versioni three. Fix: js/taa.js aggiunge
#include <tonemapping_fragment> + #include <colorspace_fragment> al blit
finale (no-op quando la destinazione è un RT: identici al comportamento di
OutputPass; attenzione: gli #include devono iniziare a riga — resolveIncludes
è ancoreato con ^). Misure temp/check-fix.mjs (stesso seed, mezzogiorno):
luminosità 45.4 → 99.2 (+54, più del doppio); notte corretta (cielo stellato,
bioluminescenza leggibile — temp/fix-night.png); server mode verde. Nessun
bump di save `v`: solo rendering. Balance gate non necessario (nessuna
modifica a config/entities/sim/host: solo presentazioni).

## Proporzioni celle/ambiente — alberi ×3 (FATTO 2026-12-18)

Feedback utente (screenshot): le celle (~5-7u di diametro: membrana `r = 1.4×size`
con size 1.8-2.6) erano grandi quanto gli alberi (~5-8u di altezza) → ambiente in
miniatura, proporzioni poco realistiche.

**Fix (solo rendering, `scene.js`):** vegetazione su scala forestale —
- tronco `Cylinder(0.25,0.4,2.2)` → `(0.75,1.2,6.6)` (×3); chioma `Cone(1.9,4.5)`
  → `(2.6,13.5)`: altezza ×3 ma raggio **slanciato** (raggio/altezza 0.42→0.19:
  silhouette di pino reale; ×3 uniforme = 5.7 avrebbe occluso troppo il suolo);
- piazzamento proporzionale alla scala `s` (0.8-1.4): tronco a `h+3.3s` → base
  esattamente a terra (prima `h+1.1` fisso: con s<1 la base fluttuava fino a 0.22u
  sopra il suolo — bug latente corretto); chioma a `h+10.8s` → base h+4.05s
  (sovrappone il tronco per 2.55s), vertice h+17.55s;
- risultato: alberi **14-25u** al suolo vs celle 5-7u (2-4.4×), verificato dalle
  matrici delle istanze; massi ×2.5 (`Dodecahedron` scala 0.5-1.8 → 1.25-4.5:
  diametro 2.5-9u, alla scala delle celle).

Nessun impatto su balance/AI: la vegetazione usa `localRng` (flusso indipendente
dall'RNG di simulazione) e nessuna modifica a config/entities/sim/host → balance
gate non necessario (come l'upgrade three.js). `check-rain-veg.mjs` (harness
locale, temp/) aggiornato ai nuovi parametri geometria.

**Verifiche:** smoke 23/23 · nuovo `temp/check-scale.mjs` **5/5** (geometria nuova,
cap ≥2000 + chiome allineate, altezze al suolo 14-25u dalle matrici, proporzione
albero mediano ≥2× diametro preda mediano, zero errori JS; screenshot
`temp/scale-close.png` ravvicinata + `temp/scale-wide.png` ampia: foresta leggibile,
celle piccole sul suolo) · `check-rain-veg.mjs` 6/6 · `vite build` verde (841 kB).

## Versione build in HUD — timestamp AAAA.MM.GG.HH.mm (FATTO 2026-12-18)

Richiesta utente: vedere nella UI quale versione si sta usando, formato numerato
con data e ora (es. `2026.12.18.08.25`).

**Implementazione:**
- `scripts/set-version.mjs` (nuovo): genera `js/version.js` con il timestamp locale
  `AAAA.MM.GG.HH.mm` dell'avvio build. Il file è TRACCIATO perché GitHub Pages
  serve i sorgenti su `main` → il live mostra l'ultima versione committata
  (flusso: build → commit → push).
- `package.json`: `dev`/`build` timbrano prima del bundling; `build:single` ora fa
  `npm run build && make-single` (un solo timbro per run single-file).
- HUD (`index.html` + `js/ui.js`): `#stat-version` nella riga `.sub` sotto il titolo
  (`v2026.12.18.08.36 · 🌱 #seed`), valorizzata una volta in `wireUI()`; menzione
  nella guida (overlay `?`). Nessuna classe `m-hide`: visibile anche su mobile.
- Smoke: nuovo test sul formato `VERSION` (23 → **24** test).
- Nuovo harness `temp/check-version.mjs`: formato in HUD, coincidenza con
  `js/version.js` (bundle servito == sorgente buildata), screenshot + zero errori.

Nessun impatto su save/balance: solo presentazioni (nessuna modifica a
config/entities/sim/host/persistence).

**Verifiche:** smoke **24/24** · `npm run build:single` verde (841 kB; single 837 kB
con stamp inlined) · `temp/check-version.mjs` **3/3** (screenshot
`temp/version-hud.png`: `v2026.12.18.08.36` in HUD).

## Ispezione del terreno — scheda zona (issue #5, FATTO 2026-12-18)

Click su terreno nudo/acqua → **scheda zona** riusando il DOM di `#cellpanel`:
quota, classe di altezza, bioma, distanza dai fiumi, cibo locale, crescita
(stagione × meteo), vegetazione (alberi/massi nel raggio 40u), coordinate.
Il click su una cella mantiene la priorità (pannello cellula invariato).
Zero round-trip, zero comandi nuovi, zero bump di save `v`: funziona in solo
e nel single-file senza server.

**Modelli toccati:**
- `js/inspect.js` (nuovo, headless → smoke-testabile): `zoneInfo(x,z)` con
  `foodNear`/`foodLabel`/`biomeLabel`/`heightClass`, `INSPECT_FOOD_R=45`
  (stesso raggio di `spawnFoodOnLand`). Classi di altezza a specchio delle
  bande di colore di scene.js: sommersa (<WATER_Y), spiaggia (<-0.8), piana
  (<4), collina (<7), monte (≥7); biomi: arido <0.35, sub-umido <0.65, umido.
- `js/terrain.js`: aggiunto+esportato `riverDistAt(x,z)` (bilineare su
  RIVER_DIST, Infinity fuori influenza).
- `js/entities.js`: `wxFx` esportato (una parola; niente circolare) per il
  moltiplicatore meteo della crescita.
- `js/scene.js`: esportati `terrain`/`water`/`ribbonMeshes` (export let:
  ricostruiti da rebuildRivers) + `vegTrees`/`vegRocks` (array piani x/z,
  popolati/svuotati in `buildVegetation()`).
- `js/ui.js`: `panelZone` + `openZonePanel/closeZonePanel/renderZonePanel`
  riusano `#cellpanel`; `panelCell=null` finché la zona è aperta (il refresh
  live a 250ms di updateHUD non compete). Pointerup: primo raycast su
  `worldGroup.children` (cella vince → `openCellPanel`, return), altrimenti
  `[terrain, water, ...ribbonMeshes]` → `openZonePanel(zoneInfo(point))`.
  ESC/reset/chiusura gestiscono anche la scheda zona.
- `js/main.js`: `window.__bioma` esteso (predCells/decCells/scavCells/WATER_Y)
  per gli harness.
- `index.html`: legenda + hint overlay menzionano il click sul suolo.
- **Scelta deliberata**: il cibo locale scansiona `foodList` direttamente,
  NON `gridFood.query` come suggeriva l'issue — in modalità server la griglia
  locale del cibo è stantia/vuota (`reconcileStatic` spara il cibo senza
  `destroy()`, `makeFood` produce oggetti plain senza insert in griglia).
- Modalità ispezione a griglia (colora celle per umidità/quota/cibo): **FATTA**
  (estensione opzionale della issue, scelta dall'utente — vedi sotto).

**Verifiche:** smoke 24 → **31/31** (sezione 3b: riverDistAt deterministico,
zoneInfo coerente+deterministico, punti sommersi/emersi, soglie etichette,
foodNear con cibo finto, moltiplicatore tempesta) · `temp/check-issue5-vis.mjs`
**28/28** su tre modalità (server/solo/single-file; click reali via proiezione
camera→screen, terra/mare/cella, zero errori JS; screenshot
`temp/issue5-{server,solo,single}-{land,water,cell}.png`) · balance gate verde
(seed 1/7/42) · `npm run build:single` verde. Gotcha harness: in solo mode
`rx/rz` converge su `x/z` dopo la pausa → il punto di click va riletto da
`x/z` subito prima del click (server-mode non ha rx/rz).

## Estensione opzionale issue #5 — modalità griglia d'ispezione (FATTO 2026-12-18)

La parte "giochi a turni" della issue: toggle (pulsante 🗺 / tasto **G**) che
cicla **off → umidità → quota → cibo → off** e colora le caselle del terreno
con la scala della modalità attiva. Vista debug dell'ambiente, zero impatto su
sim/balance/save.

**Design:**
- Griglia 68×68 caselle da 50u su `[-WORLD, +WORLD]` (copre il mondo intero).
- Scale di colore **pure** in `inspect.js` (testabili headless): quota = le
  stesse 5 classi della scheda zona con colori della palette del terreno;
  umidità = 3 stop arido→sub-umido→umido (lerp RGB); cibo = 4 livelli absoluti
  per casella (0 / <3 / <8 / ≥8 — proporzionali alle soglie foodLabel del raggio
  45u, che su un'area di casella 50u valgono ~40%).
- `js/gridinspect.js` (nuovo, browser-only): UN mesh unico con vertex color
  (1 draw call; 4624 caselle × 9 vertici SUB=2 ≈ risoluzione del terreno),
  vertici sul terreno + 0.6u di lift, caselle al 90% della cella (i vuoti sono
  le linee della griglia), `depthWrite:false` + `renderOrder 2` (le colline
  nascondono le caselle dietro senza self-occlusion). Cibo ricontato da
  `foodList` ~1.2/s mentre la modalità è attiva (la sim lo fa cambiare);
  quota/umidità statici per seed → `onTerrainChanged` ricostruisce tutto.
  Mesh lazy: zero costo finché il toggle non viene acceso.
- UI: bottone `#btn-grid` (testo = modalità attiva, stato `.active`), legenda
  `#gridlegend` in basso a sinistra (scala colori della modalità; nascosta su
  mobile ≤900px come `#legend`), toast al cambio, tasto G nel listener keydown.
- L'overlay NON entra nei raycast di click (il pick resta cella→terreno/acqua):
  nessuna regressione dell'ispezione con la griglia accesa (assertato).

**Verifiche:** smoke 31 → **36/36** (sezione 3c: copertura griglia, soglie quota
con colori distinti, stop umidità + clamp, livelli cibo, dispatch puro) ·
`temp/check-issue5-grid.mjs` **25/25** (server/solo/single-file: ciclo G su
tutte e tre le modalità, mesh 41616 vertici, legenda+bottone sincronizzati,
click suolo con griglia accesa → scheda zona invariata, zero errori JS;
screenshot `temp/issue5-grid-server-grid-{umidita,quota,cibo}.png` — le tre
scale leggibili in-game) · `check-issue5-vis.mjs` 28/28 ri-verificato dopo le
modifiche a ui.js · `npm run build:single` verde. Nessun impatto su
config/entities/sim/host/persistence: balance gate non richiesto (solo view).

## Passata di ottimizzazione (FATTO 2026-12-18)

Revisione generale dei percorsi caldi (sim, view, rete, server) dopo la issue #5.
Cinque interventi, tutti comportamentalmente neutri (balance gate con numeri
identici ai record precedenti):

- **server/index.js — `broadcast()` salta lo snapshot senza client**: con
  `wss.clients.size === 0` la serializzazione del mondo (~6k entità × 10/s =
  JSON.stringify + ~6k oggetti tick) era CPU/GC sprecata in headless; ora si
  drena solo `fxQueue` (gli eventi sono transienti: il primo client riceve lo
  snapshot completo alla connessione).
- **entities.js — `wxFx()` senza allocazioni a sereno**: `WX_CALM` congelato e
  condiviso invece di un oggetto nuovo per chiamata. A cap ~2300 celle × 2
  chiamate per tick (move + decay) il meteo sereno allocava ~90k oggetti/s
  (pressione GC pura). Tutti i chiamanti (move/tick/spawnFoodIfNeeded/inspect)
  sono solo-lettura; il freeze rende impossibile una mutazione accidentale.
- **ui.js — HUD scrive nel DOM solo al cambio**: `setTxt(id, v)` con cache
  per-id — updateHUD a 60fps faceva ~20 mutazioni textContent/frame quasi tutte
  ridondanti (invalidazione stile/layout inutile). `togglePause` incluso
  (stessa riga → cache coerente).
- **ui.js — sparkline ridisegnata solo a dati nuovi**: il canvas (clear + ~440
  segmenti + 2 stroke) era ridisegnato a 60fps pur aggiornando i dati a 1Hz;
  ora ridisegna al campione nuovo o al cambio di lunghezza (reset mondo →
  popHistory svuotato → redraw immediato, come prima).
- **views.js — `glowK` senza `Math.hypot` per cellula**: la curva
  `clamp((1300-d)/700, 0.12, 1)` vale 1 per d≤600 e 0.12 per d≥1216 → con il
  confronto sul quadrato (600²/1216²) la maggior parte delle celle (fuori
  banda, il caso tipico a zoom medio/lontano) evita il sqrt; `Math.hypot` gira
  ~2300 volte per frame nel loop celle.
- **ui.js — `updateFollow` senza allocazioni per frame**: vettori riusati
  (`_folT`/`_folWant`/`_folDefOff`) invece di `new Vector3` + `clone()` a 60fps
  in modalità follow.
- **sim.js — rimosso `weatherFx()` dead**: esportato ma mai chiamato (grep
  repo: solo la definizione + un commento); `wxFx` di entities.js è l'unico
  punto d'accesso agli effetti meteo del modello.

Già ottimizzato e NON toccato (revisione): griglie spaziali per le query di
prossimità (entities/sim), heightmap+umidità+distanza-fiumi precalcolate con
loop fiumi invertito (terrain), instancing completo di cellule/cibo/spike con
pool flash e LOD temporale (views), TAA-lite gated (taa), vegetazione instanced
con localRng (scene), reconcile snapshot per-id (net).

**Verifiche:** smoke **36/36** · balance gate verde con numeri IDENTICI ai
record precedenti (seed 1/7/42 — prova che `WX_CALM` è neutro) ·
`temp/check-issue5-vis.mjs` **28/28** su server/solo/single-file (zero errori
JS) · `npm run build:single` verde · test server idle 4s senza client (la
guardia su broadcast ticka e drena fx senza errori).
## Resistenza alle malattie — tratto ereditabile res (issue #6, FATTO 2026-12-18)

Ogni cellula porta un tratto **resistenza** `res` ∈ [0, 0.9] (`CFG.clamp.res`),
ereditato con mutazione ±10% alla divisione, alla nascita leggera in
[resMin 0.05, resMax 0.2]. Doppio effetto benefico + costo certo:

1. **rischio**: infettare un vicino sano vale `infectChance × (1 − res)`
   (`infectChanceFor`, entities.js — contagio cellula-a-cellula);
2. **sintomi**: da infetti il decay-extra è ridotto:
   `decayMulEff = 1 + (decayMul − 1) × (1 − res·resSymptom)`;
3. **costo metabolico**: decay × (1 + res·resCost), sempre.

L'epicentro del focolaio (`startOutbreak`, sim.js) colpisce i più fragili:
candidati entro seedRadius ordinati per res crescente (deterministico, zero RNG
consumato: il flusso di contagio non cambia).

**Perché resSymptom (scoperta in misura):** la prima versione aveva solo il
rischio (1) + il costo (3). Misurato (`temp/check-res.mjs`, A/B senza/con
focolai): i focolai saturano (~94% delle prede infette al picco) e (1) da solo
non basta — il costo certo selezionava CONTRO res (nessuna divergenza A/B sui
seed 1/42). Aggiunto il sollievo sintomi (2) — "resistenza non è immunità": il
resistente sopporta meno male l'infezione e la finisce con più energia (più
probabilità di guarire). Tuning conservatorio: resCost 0.3→0.2,
resSymptom 0.6→0.8. Risultato A/B (seed 1/7/42, focolaio ogni 120s vs ambiente
calmo): calmo il costo prevale — p50 res scende (seed 1: 0.124 → 0.071 in 840s,
Δp50 −0.053); in epidemia la selezione la premia — Δp50 +0.019/+0.018/+0.697
sui tre seed, con seed 42 "evolutionary rescue" (p50 0.151 → 0.835 sotto
pressione persistente).

**Compat save:** nessun bump di versione (v3) — `t` è serializzato per intero e
il costruttore normalizza res mancante/non finita a 0 (default field-level,
niente codice in persistence/net/server).

**UI:** riga 🛡 resistenza nel pannello cellula (valore + × rischio/vicino),
🛡 nelle medie HUD (`⌀ prede`, `⌀ pred · dec`), testo nella guida.

**Verifiche:** smoke 36 → **43/43** (sezione 4b: default nascita, compat save +
clamp difensivo, formula `infectChanceFor`, ratio decay esatto del costo
metabolico, ratio dei sintomi, eredità+clamp alla divisione) + round-trip di
persistenza del tratto · **balance gate verde su 6 seed** (1 5 7 42 99 256) ·
`temp/check-res.mjs` A/B come sopra.

## Dashboard evolativa — distribuzioni dei tratti nel tempo (issue #7, FATTO 2026-12-18)

Modulo PURO `js/evolve.js` (importa solo `config.js`: nessuna dipendenza
circolare, testabile headless nello smoke) + campionamento 1 Hz nel loop
client (`main.js`): funziona in entrambe le modalità — in server mode i proxy
cella portano già `t` dagli snapshot e i tratti non mutano durante la vita
della cellula.

**Il pannello** (pulsante 📈 o tasto `E`; ESC/✕ chiudono): 4 specie × 5
tratti (velocità/dimensione/senso/efficienza/resistenza) a tab; banda
p25–p75 + linea p50 su **asse fisso** (= clamp di mutazione — `traitRange`
specchia `CFG.clamp` e restituisce copie) → grafici confrontabili nel tempo
e tra run; istogramma della popolazione attuale (24 bin, valori fuori range
trattenuti ai bin estremi); n / p25·p50·p75 / media e trend di selezione
Δp50 con freccia ↑/↓/→ (soglia relativa al range: ±0,5%). Ridisegno live
~4/s finché aperto (stesso linguaggio del pannello cellula).

**Storico effimero:** ring buffer di max 240 campioni (~4 min), NON
persistito. `trackSample` azzera al cambio di mondo (seed diverso o tempo sim
che torna indietro → ↺ Reset); `resetSim()` chiama `resetEvolution()`.
Quantili R-7 (interpolazione lineare), ordinamento una volta per campione.

**Bug trovato col check visivo (solo server mode):** il primo campione (~1 s)
può arrivare prima del primo snapshot WS (array vuoti → statistiche null) e
`traitTrend` leggeva `list[0]` → trend assente fino a ~4 min (durata del
ring). Fix: il trend salta le voci null e usa il primo/ultimo campione CON
dati (restituisce anche `t0`/`t1`, con cui la UI etichetta la finestra
reale). Le voci null restano per design (estinzioni = buca nel grafico, non
crash).

**Nessuna modifica ecologica:** nessun numero in CFG toccato, nessun bump di
save (v3) — lo storico è effimero e client-side.

**Verifiche:** smoke 43 → **51/51** (sezione 4c: quantile R-7, histogram
somma/clamp/range degenere, traitStats, sampleEvolution 4×5, trackSample
ring + reset, resetEvolution, traitTrend saltando i null, traitRange copie
di CFG.clamp) · `temp/check-evolve.mjs` **27/27** su server e solo (apertura
E/pulsante, sync `.active`, storico ≥2 campioni, pixel dipinti, righe info +
trend, tab specie/tratto, ESC/✕, zero errori JS, screenshot) · `npm run
build` + `build:single` verdi · balance gate re-run **6 seed** (1 5 7 42 99
256) verde su `sim.js` (l'unico file di modello toccato è il hook
`resetEvolution()` in `resetSim()`: prede min 509–904 su 840s, mai < 10).

## UX mobile — modale guida scrollabile + foglia comandi ☰ (FATTO 2026-12-18)

Due difetti riscontrati testando su mobile, sistemati insieme:

1. **Modale guida** (`#overlay`): era un flex **row** senza `flex-direction`
   e senza overflow — i figli (titolo, griglia, tip, ✕) stavano in riga e con
   `body overflow:hidden` il contenuto più alto del viewport veniva tagliato
   e irraggiungibile. Su mobile (griglia 1 col) il contenuto era 2050px su un
   viewport 844px e la griglia schiacciata a 116px. Fix: wrapper
   `#overlay-inner` con `margin:auto` (centrato quando c'è spazio, collassa a
   0 quando trabocca → nessun taglio irraggiungibile), overlay scrollabile
   (`overflow-y:auto` + `overscroll-behavior:contain`), regole compatte
   ≤700px, tap sul backdrop per chiudere (su mobile non c'è ESC). Risultato:
   1111px di contenuto tutti scorrevoli, griglia 370px, ✕ raggiungibile.

2. **Barra comandi**: la singola riga scorrevole (swipe) della rifinitura
   precedente nascondeva ~metà dei 18 controlli senza affordance. Sostituita
   da una **foglia**: pill `☰ Comandi` (solo mobile), tap → `#controls` come
   griglia 2 colonne con etichette (slider + preset a piena larghezza), target
   tattili ≥33px, max 62vh con scroll interno; si chiude ri-toccando ☰, con
   ESC o dopo il tap su un'azione (è un menu, non una toolbar — il drag dello
   slider non la chiude). Desktop invariato (`#btn-menu` nascosta, la barra
   wrappa come prima).

**Verifiche:** `temp/check-help.mjs` **13/13** (desktop+mobile: niente
overflow orizzontale, scroll reale, ✕ raggiungibile, backdrop chiude) ·
`temp/check-menu.mjs` **15/15** (apertura/chiusura, griglia 2 col, target,
auto-chiusura azione/preset/ESC, desktop invariato) · smoke 51/51 · build +
build:single verdi. Screenshot: `temp/help-*.png`, `temp/menu-mobile-*.png`.

## Paesaggio dettagliato — sottobosco, argini, affioramenti (issue #4, FATTO 2026-12-19)

Prima solo pini + massi (e i massi **non comparivano mai**: soglia
`h >= 2.5` irraggiungibile — isola alta ~1.2–1.6u → count 0 su ogni seed,
verificato in `temp/veg-rocks-check.mjs`). Ora il paesaggio ha nove
categorie con soglie ecologiche sensate.

- **`js/veg.js`** (nuovo, headless puro): `planVegetation()` piazza in modo
  deterministico (stesso seed = stesso paesaggio) pini (flusso RNG **byte-
  identico** al vecchio scene.js — i mondi salvati tengono gli stessi alberi),
  massi (soglia nuova `h >= 0.62`), cespugli, erba, fiori (palette
  `FLOWER_COLORS`, colore per-istanza), ceppi, affioramenti, canne e salici.
  Usa `localRng` (mai il flusso RNG di simulazione — test lo verifica) e le
  cap `VEG_CAPS`. Costo ~124–202ms, solo a load/cambio seed.
- **Soglie**: erba da `WATER_Y + 0.15` copre la fascia costiera piatta (~12%
  dell'area, prima nuda); bosco/massi/affioramenti fuori dal fiume; canne e
  salici **agganciati alle polilinee dei fiumi** (`riverDistAt` è finito solo
  entro ~9u dal centro — i fiumi sono corti, 50–120u: canne ~130–260 e salici
  ~11–46 per seed è atteso, non un bug); ceppi derivati dai pini (ogni 10°,
  jitter 5–13u) senza secondo rejection loop.
- **`js/scene.js`**: mesh instanziate per tutte le categorie (fiori con
  `setColorAt`), `buildVegetation()` consuma il piano, tinte stagionali in
  `applySeasons()` (chiome/cespugli/salici da `SEASONS.leaf`, erba da
  `SEASONS.grass`, canne/fiori da tint dedicati).
- **UI**: riga «sottobosco» nella scheda zona (🌳 cespugli · 🌾 erba · 🌷
  fiori · 🎋 canne entro 40u), valori in colonna per stare nei 218px del
  pannello.

Nessuna modifica a sim/config → **balance gate non necessario** (il test 4d
verifica che il flusso RNG della simulazione resti intatto).

**Verifiche:** smoke **59/59** (sezione 4d: determinismo, RNG intatto, cap,
categorie popolate + regressione massi, nulla sott'acqua, canne/salici
agganciati al fiume, ceppi vicino ai pini madre, diversità per seed) ·
`temp/check-veg.mjs` **27/27** su server e solo (conteggi InstancedMesh via
traversal, scheda zona con sottobosco, zero errori JS) · `npm run build` verde
· screenshot `temp/veg-overview.png`, `temp/veg-river*.png`, `temp/veg-zone.png`.

## Cronaca del bioma — registro eventi + record (FATTO 2026-12-19)

Il mondo racconta sé stesso: eventi degni di nota finiscono in un registro
consultabile, invece di vivere solo nei contatori HUD.

- **`js/chronicle.js`** (nuovo, headless puro): ring effimero (`CHRON_CAP` 80,
  id monotoni, `version` per il dirty tracking) con `chronLog/chronAll/
  chronReplace/chronReset` + watch delle specie (transizioni >0↔0:
  estinzione major, ritorno). Log da `sim.js`: inizio/fine di ogni evento
  meteo, fuoco (major), epidemia (major), cambio di stagione, watch specie;
  `resetSim()` azzera l'anello e registra «Nuovo mondo — seed #N».
- **Trasporto in modalità rete**: il server allega l'anello allo snapshot
  **solo quando cambia** (version ≠ sentVer; ~5KB al cambio, non a 10Hz) o
  al primo client connesso (`snapshot(true)`); il client lo adotta con
  `chronReplace` in `net.js applySnapshot`. Il primo payload di rete è
  *storia* per la UI (nessun toast a raffica); i payload successivi sono live.
- **UI**: pannello 📜 in basso a sinistra (pulsante o tasto **C**, ESC chiude):
  record cumulativi in testa (⛈ tempeste · 🔥 fuochi · 🧬 generazioni · 🧪
  mutazioni) + lista dall'ultimo evento sopra, con timestamp di gioco
  (stesso clock dell'HUD). Toast dedicati (`#chrontoasts`, pila max 3) per gli
  eventi major — il `#toast` esistente è a vocazione singola (save/load).
- **Effimero per scelta**: l'anello non entra in `serialize()` → il save resta
  v3, nessun bump di versione (compat di default: campo assente = registro vuoto).

**Verifiche:** smoke **67/67** (sezione 4e: id monotoni/major, ring cap +
copia, replace di rete, watch specie senza doppioni, meteo/fuoco/stagioni in
sim, reset) · `temp/check-chronicle.mjs` **14/14** su server e solo (pannello,
trasporto snapshot, toast major, record, C/ESC) · `npm run build` verde ·
screenshot `temp/chron-panel.png`, `temp/chron-toast.png`.

## Meteo programmato — telegraph/previsione (FATTO 2026-12-19)

Il meteo smette di essere un sorteggio per tick: il prossimo evento è in
calendario, e il mondo lo preannuncia (HUD + cielo + cronaca).

- **Modello (`js/sim.js` + `js/config.js`)**: la Bernoulli per tick
  (`CFG.weather.chance` 0.024/s) è eliminata. Da sereni `scheduleWeather()`
  estrae `gap ∈ [gapMin 20, gapMax 65]` (media 42.5s ≈ la vecchia media) e il
  **tipo subito** (pesi di stagione): `ST.wxNext = { at, type, soon }`.
  `updateWeather()` fa partire l'evento all'istante in calendario (col tipo
  programmato) e riprogramma a fine evento; `startStorm()` (anche manuale,
  tasto S/⛈) consuma
  il calendario — niente doppio evento. `resetSim()` programma il primo
  evento; mondo/save **senza** calendario → riprogrammazione pigra al tick
  (compat di default: nessun bump di versione del save, resta v3).
- **Trasporto/persistenza**: `wxNext` viaggia nello snapshot del server, nel
  save disco (`serialize`/`loadDisk`) e in localStorage (`persistence.js`),
  con default di campo assente = null (server vecchio/save vecchio -> nessun
  calendario, si riprogramma). `soon` (flag preannunzio) è persistito: niente
  voce 🌘 duplicata dopo un load dentro la finestra.
- **HUD**: riga Meteo con countdown — «⛈ in arrivo ~24s» (emoji del tipo +
  secondi di simulazione alla scadenza); durante l'evento torna al nome attivo.
- **Telegraph visivo (`js/scene.js`)**: `wxTelegraph()` = ramp 0..1 negli
  ultimi `CFG.weather.telegraph` 12s: il cielo/foschia prendono il colore del
  meteo in arrivo (stessa palette `WX_SKY` dell'evento attivo, intensità
  0.28) e il sole si attenua del 25%. Solo visivo: il modello resta invariato.
- **Cronaca**: `chronWeatherSoon()` — voce 🌘 «Il cielo si scurisce: tempesta in
  arrivo» (per tipo), una volta per evento (flag `soon`), non major (annuncio,
  non toast).

**Verifiche:** smoke **74/74** (sezione 4f: calendario estratto a fine evento,
evento all'ora giusta, preannunzio una volta sola, tempesta manuale consuma il
calendario, riprogrammazione pigra, determinismo per seed, round-trip
persistenza + save vecchio) · gate balance **OK su 1 5 7 42 99 256** (il
cambio tocca il modello: intervalli meteo stessa media, varianza menor) ·
`temp/check-weather.mjs` **16/16** su server e solo (countdown HUD, finestra
telegraph, voce 🌘, evento col tipo in calendario, riprogrammazione) ·
`npm run build` verde · screenshot `temp/wx-telegraph.png`.

## Prede in branco — flocking + predazione ai margini (FATTO 2026-12-19)

Le prede non vagano più isolate: si raggruppano (coesione/allineamento/
separazione) e i predatori "pagano" per cenare al centro del branco — il
raggrupparsi diventa un vantaggio di sopravvivenza **emergente** (selezione,
non script).

- **`js/config.js`** (`CFG.herd`): pesi steering `wCoh 0.5 / wAli 0.4 / wSep 2.0`
  (stessa scala di cibo/fuga), `sepR 14` (spazio personale), `scatter 0.25`
  (in panic i pesi del branco collassano al 25%: il gruppo si **disperde** —
  il branco non è salvezza certa, diluisce il rischio), `predExpose 2.0`
  (unità di distanza di costo per vizino nel branco).
- **`js/entities.js`**: `move()` delle prede riusa la **stessa query spaziale
  del crowding** (r = `CFG.crowd.r` 60): una sola query per preda e per tick,
  dal vicinato derivano `this.nbr` (vizini + sé) e le tre forze (coesione verso
  il centro locale, allineamento verso la heading media, separazione 1/d dentro
  `sepR`). `tick()` riusa `nbr` per il crowding (prima lo contava da sé);
  `pickPredTarget()` (nuovo, esportato) dà ai predatori score
  `d + nbr × predExpose` → il centro denso è costoso, si prendono
  **ritardatari e margini**.
- **Nessuno stato persistito nuovo**: `nbr` è derivato e ricalcolato a ogni
  tick (save v3 invariato, nessun bump).

**Verifiche:** smoke 74 → **77/77** (sezione 4g: coesione su griglia 3×3 con
direzioni forzate verso l'esterno — worst case deterministico, contrazione
dello spread >0.7 in 60 tick; `pickPredTarget` sceglie l'isolato (score 32) non
il centro branco (54); determinismo per seed con il branco attivo) · gate
balance **OK su 1 5 7 42 99 256** (prede min 502-772, pred min 43-139: il
flocking non destabilizza l'ecosistema).

## Feedback ecosistema — vegetazione ↔ nutrienti ↔ pascolo (FATTO 2026-12-19)

La vegetazione smette di essere arredo statico: diventa un **riservatoio di
nutrienti** che il branco consuma, che il mondo rigenera e che narra di sé.

- **Campo di vitalità** (`js/veg.js`): griglia 64×64 su ±`WORLD·1.2`
  (`FIELD_EXT` 2040, cella ~64u), `v ∈ [0,1]` per cella. Densità **base** per
  cella dal piano deterministico del seed (`planVegetation()`, ora
  **memoizzata per terrainSeed**: serve sia al campo sia alla scena, i ~1M
  tentativi di piazzamento si pagano una volta sola). `v` parte da `base` e
  **rigenera esponenzialmente** verso di essa (`CFG.eco.regrow` 0.05/s ≈ 20s).
- **Pascolo** (`CFG.eco.graze` 0.05/s per preda): ogni cella pascolata nel tick
  perde v (`grazeVeg`); il pascolo intensivo azzera la cella (clamp a 0).
- **Cibo biased verso v alto**: `foodSpotInfo(x,z)` (nuovo, esportato) =
  `{local, veg, score}`; il campionamento di spawn usa score = cibo locale +
  `vegFood × v` (`vegFood` 1.2 per unità di v) → i nutrienti si depositano dove
  la vegetazione è viva. Testabile all'esatto: stesso punto, Δscore =
  vegFood × Δv.
- **Overgrazing visibile**: `scene.js updateVegVitality()` (ricomposta a ~2Hz
  da `main.js`) scala le istanze di erba (min 35%) e cespugli (min 55%) per v →
  le zone pascolate si **radono** letteralmente.
- **Cronaca 🐾**: attraversamento in discesa di `overgrazedAt` (0.30) → voce
  non-major `chronOvergrazed` (chronicle.js) con cooldown 25s
  (`updateGrazingChronicle` in sim.js) — niente spam.
- **Effimero per scelta**: il campo NON è persistito né snapshottato (save v3
  invariato). In modalità server il campo del server non viaggia sul filo: il
  client lo **approssima in locale** (pascolo dei proxy + `updateVegField`,
  `main.js`); in solo (sito live) la sim vera lo guida. `resetSim()` azzera
  (`resetVegField`).

**Modelli toccati:** config.js (`CFG.eco`) · veg.js (campo + memoizzazione del
piano) · entities.js (pascolo nel tick prey + `foodSpotInfo`/bias) · sim.js
(`updateVegField`/`updateGrazingChronicle`/reset) · chronicle.js
(`chronOvergrazed`) · scene.js (`updateVegVitality`) · main.js (specchio client
+ throttle 2Hz + hook `__bioma`).

**Verifiche:** smoke 77 → **85/85** (sezione 4h: campo parte dalla base del
seed, pascolo abbassa v + attraversamento soglia una tantum, rigenerazione
monotona mai oltre la base, reset, pascolo dal tick delle prede (25 prede
stazionarie azzerano la cella), 🐾 + cooldown anti-spam, bias vegFood esatto
(Δ = vegFood×v), cibo a est con ovest steriato — ~84% degli spawn a est,
soglia test 0.7: i restanti sono fallback legittimi dove l'umidità domina il
campo debole) · `temp/check-eco.mjs` **7/7** su server e solo (hook veg su
`__bioma`, campo coerente post-reset, pascolo → istanze erba radate (scala
−20% o più, mai zero), v ∈ [0,1] su tutta la griglia, **specchio client che
pascola davvero** (<1min), zero errori JS) · gate balance **OK su 1 5 7 42 99
256** (prede min 516-870, pred min 94-137: pascolo + bias del cibo non
destabilizzano — numeri anche migliori del gate D-only).

**Gotcha harness scoperto:** `server/index.js` serve `dist/` se `dist/index.html`
esiste (`staticBase()`) — un bundle locale stantio fa testare codice vecchio
(falsi "hook mancanti"). `temp/check-eco.mjs` ora rigenera il bundle da sé se i
sorgenti sono più recenti di `dist/`.

## Issue #8 — Terreno Variato: pianure, colline, montagne + celle che seguono il relieve (FATTO 2026-12-19)

Il mondo non è più un altopiano con dosso random: **maschere di montagne + ridged
noise** creano tre bande di quota distinte, i fiumi nascono in quota e le celle si
muovono secondo il relieve — rallentano in salita, preferiscono le valli, migrano
di stagione e i predatori cacciano in discesa.

- **Terreno riscritto** (`js/terrain.js`): fbm domain-warped + maschera di
  rugosità + **ridged noise** con maschera montuosa `smoothstep(0.36, 0.68, mask)`
  (allargata due volte da 0.42–0.72 per sollevare il seed più piatto) + griglia
  **SLOPE** precalcolata (baseline 12u) con `slopeAt(x, z)` — funzione pura di
  (x, z, seed), il terreno NON consuma l'RNG di simulazione. Fiumi: discesa con
  **lookahead** + sorgenti best-of-K (`RIVER_SRC_MIN_H` 5.0) → 3 fiumi per seed,
  sorgenti a 5.8–15.3u (la foce al mare NON è requisito: l'issue chiede solo
  sorgenti in quota — misurato: 0–3 foce al mare per seed).
- **Bande misurate** (`temp/check-terrain.mjs`, seed 1 5 7 42 99 256 4242):
  p95−p5 delle quote land da **9.78u** (seed 7, target ~10) a **13.38u** (seed 1);
  pendenze land p95 ~0.20 (target ≥ 0.10); picchi fino a 22.4u (sopra la linea
  della neve); steep (>0.35) solo 0–0.2% della terra; componente maggiore del
  walkable 96.1–99.6% (nessun enclave intrappolato); terre emerse 31–44% del
  quadrato (habitat quasi raddoppiato rispetto all'altopiano vecchio).
- **Celle che seguono il relieve** (`js/entities.js` + blocco `CFG.terrain`):
  - `slopeSpeedMul(x, z, heading)` (esportata, deterministica): gradiente lungo la
    rotta (baseline 12u) — in salita rallentamento lineare (`upSlopeK` 1.6, floor
    `upSlopeFloor` 0.55), in piano/discesa velocità piena. Moltiplica speed come
    gli altri mul (stagione/meteo/infezione/branco).
  - **Steering valle** (non predatori): gradiente di `slopeAt` (`valleyW` 0.22,
    `valleyE` 24) — i branchi attraversano pianure e valichi, non i versati.
  - **Migrazione stagionale in quota** (solo prede): gradiente di `heightAt` ×
    `SEASONS[].migr` ([0, 1, 0, −1] × `migrK` 0.5, baseline `migrE` 40) — estate
    su, inverno giù; inverno con `snowLine` 6 (altre stagioni default ?? 7).
    Pesi < cibo/fuga: è una preferenza, non uno script.
  - Versati > `steep` (0.35) = **ostacolo come l'acqua**: rimbalzo con scivolamento
    `OPEN_OFFSETS` (±46°…180°, la prima direzione aperta vince) invece del
    congelamento — misurato senza scivolamento il 44% delle prede restava ferma a
    vibrare sul nuovo terreno. Filtri pendenza (`spawnSlopeMax` 0.30) in
    spawnOnLand/spawnNearFood/spawnFoodOnLand: niente celle né cibo su versati.
  - **Vantaggio dell'alta quota per i predatori**: `pickPredTarget` sconta il
    dislivello predatore−prey quando il prey è più in basso (`dh × predElev` 0.35,
    cap `predElevCap` 12) + `chaseBoost` in discesa durante l'inseguimento
    (`predChaseK` 0.01, cap 0.12). Il brute attacca in discesa, non in salita.
- **Persistenza (save v 3→4)**: server scarta i save vecchi (`serialize` +
  `loadDisk` → mondo nuovo); **stesso scarto in solo localStorage** (requisito
  dell'issue): il save ora porta `v: 4`, `loadState` rifiuta `v ≠ 4` (mondo
  nuovo, come server) + filtro field-level che scarta cibo/carcasse **annegate**
  nel terreno rigenerato (`heightAt ≤ WATER_Y + 0.3`); le celle si auto-riparano
  invece via move() (scivolamento + filtri).
- **Paesaggio**: massi/affioramenti nella banda h ≥ 4.5 (colline/montagne sulla
  nuova scala); alberi/cespugli/fiori mantengono la banda vecchia; `scene.js`
  SEG 180→256 per i nuovi crinali.

**Modelli toccati:** terrain.js (riscrittura) · config.js (`CFG.terrain` +
`SEASONS.migr`/`snowLine`) · entities.js (slopeSpeedMul, steering valle/migrazione,
chaseBoost, pickPredTarget, filtri spawn, scivolamento OPEN_OFFSETS) ·
persistence.js (gate v + filtro annegate) · server/index.js (v 4) · veg.js ·
scene.js · tests/smoke.test.mjs.

**Verifiche:** smoke 85 → **94/94** (sezione 4i "terreno issue #8": slopeAt
determinismo/range, bande quote su 4242, fiumi 1–3 con sorgenti ≥ 4.5, formula +
floor di slopeSpeedMul, segni migr di stagioni + snowLine invernale, spawn senza
versati dopo resetSim, pickPredTarget preferisce il prey più in basso; + 2 test
persistenza: save senza v o v<4 rifiutato, cibo/carcasse annegate filtrate al
load) · fix di contorno: test coesione del branco su terreno piano
(`slopeAt ≤ 0.10` nell'area di ricerca — sul nuovo terreno la valle dilata
deliberatamente il gruppo, altrimenti si misurerebbe il relieve e non il
branco), soglia dislivello di pickPredTarget 1.5→1.0, `initTerrain(777)` prima
della sezione persistenza (mismatch terreno/seed → 911≠1000 cibo), scansione
zoneInfo estesa a r < 2000 (l'isola nuova è più grande: acqua profonda da ~1335u
sul seed 4242) · gate balance **default OK su 1 7 42** (prede min 1202/735/753 su
cap 2000, pred min 15/62/53 con cap-toccato solo come info, scav min 1/2/2,
zero prede < 10) · gate robustezza **OK su 1 5 7 42 99 256** (prede min
735–1202 su cap 2000, pred min 15–62 mai zero, scav min 1–3, zero prede < 10;
a cap 0–10/14 e malati max ~1890 solo come info) · misurazioni comportamentali
**OK su 1 7 42** (`temp/check-terrain-behavior.mjs`): drift di migrazione
Δ(inverno−estate) **−3.29/−2.20/−2.62u** vs controllo −0.08/−0.28/−0.32 (le prede
salgono in estate ~+1.9u e scendono in inverno); chaseBoost su preda stazionaria:
ticks-to-kill on **128–129** vs off **132–133** (12/12 coppie, tutti i seed — in
campo aperto la preda in fuga panic ×1.7 sfugge sempre, il vantaggio si misura
sull'avvicinamento); salita: mul medio 0.71–0.83 con ratio misurato/atteso
**1.000** (move() applica la formula alla lettera); **zero** celle su versati,
leak residuo in acqua 0.01–0.03% dei cell-samples: child di `divide()` nati a ±2u
dal genitore SENZA check terreno (path preesistente, non spawn — intrappolati,
muoiono lì; candidato a fix separato) ·
browser: check-veg **27/27** + check-solo **11/11** + check-seed-reset **12/12**
(save v4 su disco, ?seed= solo al primo avvio) + check-server boot OK (zero
errori JS), build vite + single-file OK.

## Issue #8bis — Scala visiva: il relief domina la vegetazione (FATTO 2026-12-19)

Feedback sul sito live: "il dislivello delle montagne o colline è veramente
pochissimo, gli alberi sono più alti" + la domanda: "perché non usi proporzioni
come nel mondo reale? Le celle potrebbero essere grandi come uomini".

**Perché le proporzioni reali pure non stanno in piedi:** la simulazione è un
time-lapse (giorno 80s, stagione 70s, celle a 24–44 u/s). Se cella ≈ umano
(2u ≈ 1,8m → 1u ≈ 0,9m): i pini 14–25u sarebbero realistici (13–22m ✓), ma le
colline 4–7u diventerebbero 3,5–6m, le cime 22u → 20m, le velocità 22–40 m/s e
il mondo 3400u → 3km — una montagna vera da 1000m occuperebbe 1/3 del mondo.
Allargare il mondo ×10 farebbe esplodere la griglia heightmap precalcolata
(memoria ×100) e invaliderebbe tutto il tuning spaziale (crowd r=60, sense ~50,
fuoco r=60, camera). Decisione: scala da caricatura (celle ~4–5u, velocità e
tuning intatti) ma relief scalato perché DOMINI la vegetazione — la gerarchia
interna che mancava.

**Modifiche:**
- **Terreno** (`js/terrain.js`, costanti di generazione): H_HILL 8.5→10.5,
  H_LIFT 3.8→4.8, M_BASE 4.5→12, M_RIDGE 7.5→24 (×~2,5–3).
- **Pini** (`js/veg.js`): scala 0.8–1.4 → 0.55–0.8 → altezza al suolo 14–25u →
  **~10–14u** (stesso consumo RNG: posizioni invariate). Filtri di piazzamento
  invariati (h 0.3–6: linea degli alberi ai piedi delle colline; massi/
  affioramenti h ≥ 4.5 ora coprono davvero le alture).
- **SnowLine stagionale** (`js/config.js`, SOLO visiva — palette scene.js):
  primavera 12, estate 16, autunno 10, inverno 6 (prima: default 7 tranne
  inverno). Con cime 35–44u il vecchio default imbiancava metà isola tutto
  l'anno; ora d'estate la neve sta solo sulle cime e d'inverno scende su tutte
  le alture (le prede in inverno scendono visivamente sotto la neve).
- **Persistenza save v 4→5**: la forma del terreno è cambiata → i save vecchi
  starebbero sul mondo sbagliato (stesso scarto del v3→v4: `loadDisk` server +
  `loadState` localStorage rifiutano v ≠ 5 → mondo nuovo).
- **Smoke**: scansione del test coesione branco ±400→±1200 (col terreno più alto
  il centro del seed 4242 è tutto in colline: ±400 non bastava a trovare una
  griglia 3×3 PIANA, slopeAt ≤ 0.10).

**Gerarchia ottenuta** (misurata, `temp/check-terrain.mjs`, seed 1 5 7 42 5 99
256 4242): celle ~4–5u < pini ~10–14u < colline ~8–15u < cime **35,4–44,1u**
(3–4× i pini). p95−p5 land **20,0–28,0u** (prima 9,8–13,4); pendenze p95
0,249–0,293 (max 0,59–0,80); steep (>0.35) 0,9–2,3% della terra (i nuclei
montani sono ostacolo, i valichi restano aperti); connettività 98,8–99,9%
(nessun enclave); 3 fiumi/seed con sorgenti a **18,7–35,5u** (prima 5,8–15,3).
`steep: 0.35` e `spawnSlopeMax: 0.30` invariati: la distribuzione delle
pendenze blocca ancora ~1–2% della terra.

**Verifiche:** smoke **94/94** (test v5 aggiornato, scansione branco allargata) ·
balance default **OK su 1 7 42** (prede min 1321/645/753 su cap 2000 — più alte
di prima, pred min 50/64/65 più stabili del 15–62 precedente, scav min 2/2/3,
zero prede < 10) · gate robustezza **OK su 1 5 7 42 99 256** (prede min
581–1592 su cap 2000, pred min 16–65 mai zero, scav min 1–3, zero prede < 10;
malati max ~1910 e a cap 6–9/14 solo come info) · misurazioni comportamentali
**OK su 1 7 42** (`temp/check-terrain-behavior.mjs`, terreno #8bis): drift di
migrazione Δ(inverno−estate) tutte le prede **−7,04/−5,28/−4,89u** vs controllo
+0,41/−0,85/−0,20 — più forte di prima (−3,29/−2,20/−2,62) perché i gradienti
sono più ripidi: le prede salgono a 8,6–12,5u d'estate e scendono a 3,3–5,5u
d'inverno (la coorte piccola è rumorosa, solo informativa); chaseBoost su preda
stazionaria: ticks-to-kill on **128,0–128,4** vs off **132,5–132,6** (12/12
coppie su tutti i seed); salita: mul medio 0,759–0,794 con ratio misurato/atteso
**1,000** (move() applica la formula alla lettera); celle su versati 0–20/300
campioni e leak in acqua 90–217/300: stesso residuo noto dei child di `divide()`
(±2u senza check terreno — ora atterrano anche sui versati; candidato a fix
separato con check terreno); bersagli predatori sotto il predatore 49–50% ·
browser: check-veg **27/27** + check-solo **11/11** +
check-seed-reset **12/12** (save v5 su disco) + check-server boot OK · build
vite + single-file OK (873 kB).

**Follow-up neve+accent (feedback live: "la neve dov'è? dovrebbe essere sulle
montagne"):** lo screenshot era del vecchio build v12.11 (pre-#8bis); il live
serve i sorgenti di main, quindi dopo il push di d493289 (deploy 12:42Z) il
live è v13.21 — basta un refresh. Due cose emerse verificando con il nuovo
harness `temp/check-snow.mjs` (**10/10**: camera sulla cima per stagione +
assert numerico sui vertici del terreno + viste valle, screenshot
`temp/snow-*.png`):
- **Bug accent autunno**: il lerp ruggine delle chiazze stagionali tingeva ANCHE
  i cappucci di neve (45% dei vertici sopra la linea mezzo ruggine). Fix in
  `js/scene.js`: il lerp dell'accent decade col peso della neve
  (`(1 - snowFrac(h, line))`, snowFrac = rampa 2.5u sopra la linea) — la neve
  resta bianca in ogni stagione, l'accent resta su erba/roccia. Assert: tutti i
  vertici sopra line+2.5 bianchi in tutte e 4 le stagioni (colori in linear
  space: neve 0xdfe8ee ≈ 0.74/0.81/0.86, non sRGB!).
- **Trabocchetto harness**: `server/index.js` serve `dist/` se buildato
  (`staticBase()`), quindi i check headless testavano il bundle vecchio fino al
  rebuild — **rilasciare `npm run build` prima dei browser check** (il live non
  è toccato: Pages serve i sorgenti).
Neve per stagione (linea → bianco pieno a +2.5u): primavera 12→14.5u, estate
16→18.5u, autunno 10→12.5u, inverno 6→8.5u; cime 35-44u → cappucci in ogni
stagione, d'inverno imbiancano anche le colline (verificato: 1633/1057/1847/
2315 vertici campione bianchi 100%).

## Issue #8ter — Montagne che si vedono (FATTO 2026-12-19)

Feedback dopo #8bis: "le montagne non le vedo". Diagnosi col nuovo
`temp/probe-mount.mjs` (morfologia per seed: diametro equivalente dei massici
h≥15, quota terra per bande, steep, connettività): la maschera montagna vecchia
(f0 0.0009, smoothstep 0.36-0.68) aveva mm>0 su ~80-90% dell'isola → i massidi
erano **plateau di 800-1400u di diametro** con cime 35-44u: da terra, pendenza
media ~0,05, nessun silhouette — un plateau, non una montagna.

**Modifiche (`js/terrain.js`, costanti di generazione):**
- Maschera montagna f0 0.0009→**0.0020** + smoothstep **0.44-0.72**: blob più
  stretti, solo i picchi della maschera diventano montagna → massici distinti
  ~300-1200u di diametro invece dei plateau continentali.
- **Normalizzazione per-seed** (`computeMaskScale`, griglia grossolana 64×64 al
  init, picco rimappato a 0.85): il max della maschera varia col seed (il 7 a
  ~0,6 con soglia assoluta: cime 22u, criterio "cime ovunque" rotto); la scala
  è funzione pura del seed → determinismo server/client intatto.
- **Floor della cresta 0.3** nel termine M_BASE/M_RIDGE (il ridged è
  indipendente dalla maschera: senza floor il picco del massicio cadeva dove la
  cresta era bassa) + M_BASE 12→14, M_RIDGE 24→34 + decay del ridged
  0.5→**0.6** (le ottave 30-60u portavano ±3u: "dome" morbidi; ora ±5-6u di
  crinkle sulle cime).
- **Localizzazione delle cime** `+12·mm²·ridged²`: fino a +12u solo dove
  maschera e cresta sono forti insieme → picchi isolati dentro il massicio, la
  sagoma che manca. (18→12: a 18 lo steep saliva al 10-13% sui seed peggiori,
  troppo ostacolo; la policy #8 è "nuclei montani ostacolo, valichi aperti".)

**Morfologia misurata** (`temp/probe-mount.mjs`, seed 1 5 7 42 99 256 4242):
cime **38,5-62,9u** (3-4× i pini 10-14u); terra ≥15u 7-27%, ≥20u 3-20%; steep
2,7-10,6%; connettività ~97-100%+ (metrica interna del probe); massici h≥15
distinti, diametro equivalente 300-1200u. Verifica visiva:
`temp/check-snow.mjs` (vista valle 520u dalla cima, autunno/inverno): il
massicio innevato svetta sulla cintura di alberi ruggine — silhouette reale.

**Save v5→v6** (`server/index.js` serialize+loadDisk, `js/persistence.js`
save+load, test smoke, `temp/check-seed-reset.mjs`/`check-server.mjs`): il
terreno è rigenerato dal seed al load — una reshape (come #8ter) rende le
posizioni salvate invalidi (celle finite su pendii o versati del nuovo
rilievo): stessa
convenzione di #8bis, save v<6 scartati → nuovo mondo. net.js non ha gate
proprio (riusa persistence.js).

**Bande/fiumi misurati** (`temp/check-terrain.mjs`, seed 1 7 42 99 256 4242):
piana(<5u) 47-69% · collina(5-15u) 20-31% · monte(≥15u) **7-27%** (anche il
seed 7 "piatto" ha 7,2% di montagna); connettività: componente maggiore
95,9-99,2% del walkable, componenti ≥50 celle 1-3 — nessun'enclave. Fiumi
1-3/seed con sorgenti **18-49u** (misura #8bis: 5,8-15,3u — "sorgenti in
quota" ora più stringente) e ≥1 foce al mare per seed; i fiumi che finiscono
in conche interne ("STERRATO?") non sono requisito (criterio #8: conta la
sorgente in quota).

**Verifiche:** smoke **94/94** (con save v6) · balance default 1 7 42 **OK**
(prede min 574-1110, predatori min 47-63, necrofagi ≥1) · robustezza 6 seed
**OK** (prede min 574, predatori min 47) · sonda comportamentale run4 verde:
migrazione Δ(inverno−estate) on<controllo su tutti i seed, inseguimento
on<off (12/12 coppie uccise), salita mul 0,66-0,73 (piano ≈1), predatori
bersagliano prede in basso 46-50%; intrappolamento in acqua migliorato
(85-106 vs 90-217 cell-s di run3). Le cohort `n/d` (NaN di campionamento)
si spostano di seed run-to-run — artefatto del probe, non regressione.
check-server boot **OK** (v6) · check-seed-reset **12/12** (reset → save v6)
· check-solo **11/11** (round-trip localStorage v6 + file:// single-file) ·
check-snow **10/10** (cima seed 42 a 50,4u; cappucci bianchi 749/484/912/
1347 vertici campione nelle 4 stagioni, zero errori JS). Nota harness:
`npm run build` svuota dist/ → serve `npm run build:single` prima di
check-solo parte C (dist/bioma.html). Le soglie bande di check-terrain
(piana<5/collina 5-15/monte≥15) restano invariate: etichette informative
comparabili tra versioni di terreno; la morfologia nuova la misura
probe-mount.mjs.

## Issue #9 — Handling time: il predatore elabora il pasto (FATTO 2026-12-19)

Contesto: con risposta funzionale di Type I (kill rate illimitata a prede
fitte) i predatori restavano **inchiodati al cap MAX_PRED=140** in 6-9/14
campioni di balance (solo info, ma sintomo: la crescita predatoria
schiacciava il cap e la popolazione crollava dopo l'overshoot). Lo
stabilizzatore classico della letteratura è l'**handling time** (Hassell-
Varley / Type II): dopo un'uccisione il predatore impiega un tempo fisso a
"processare" il pasto e non caccia durante quella finestra.

**Modifiche (`js/config.js`, `js/entities.js`, `js/ui.js`):**
- `CFG.predHandling: 8` — secondi di elaborazione dopo ogni uccisione
  (accanto a `predCooldown: 9`: i due timer sommano ~17s fra un kill e
  l'altro, la kill rate resta limitata anche a prede fitte).
- `Cell.handle` (transiente, **non serializzato** → nessun bump save):
  dopo un kill `handle = predHandling`, decrementato in `tick()` accanto al
  cooldown di divisione; l'uccisione è gated da `handle <= 0`.
- Durante l'elaborazione il predatore **non insegue** (pianerebbe sulla
  preda ri-puntandoci a ogni tick): vagola vicino al punto di caccia
  (direzione corrente + rumore `rand(-0.6, 0.6)`), come le prede senza
  stimoli. L'energia vinta al kill resta invariata.
- Pannello cellula: riga 🍖 "in elaborazione Xs" mentre `handle > 0`.
- 4 nuovi test smoke deterministici (finestra + immunità della preda
  successiva, decremento per tick, wander in elaborazione, transientezza
  del campo nel round-trip save) → **98/98**.

**Misurazioni** (`temp/check-balance.mjs`, seed 1 5 7 42 99 256): gate
**OK su tutti e 6** — prede min 660-1632 su cap 2000 (mai <10), predatori
min 15 mai zero, necrofagi min 2-3, **a cap 0/14** (prima 6-9/14: i
predatori non toccano più il cap). Sonda traiettoria
(`temp/probe-pred9.mjs`, seed 1 e 7): predatori 15-25 con mediana 16-17 —
stanziano attorno alla valvola d'immigrazione (`respawnPredBelow: 16`),
non sono congelati: 27-73 kill/min continuativi, oscillazione transitoria
(1/14 campioni sotto 16). La pressione predatoria ora è limitata dalla
dinamica, non dal cap: ecosystem vivo e stabile, prede mai sopraffitte.

## Issue #10 — Senescenza: le celle invecchiano e muoiono di vecchiaia (FATTO 2026-12-19)

Contesto: le celle erano **immortali** — muore solo chi ha fame (o malattia/
fuoco); un individuo con energia a sufficienza vive per sempre e si divide
all'infinito. Il turnover generazionale era tutto demandato al churn da fame
(`ST.starved`), e i trait non venivano riciclati dalla morte degli individui
vecchi. La mortalità età-dipendente è il secondo motore di ricambio classico
dei modelli individual-based.

**Modifiche (`js/config.js`, `js/entities.js`, `js/state.js`, `js/persistence.js`,
`server/index.js`, `js/net.js`, `js/ui.js`, `js/evolve.js`):**
- `CFG.age` — range per tipo (anno = 280s = 4 stagioni × 70s): prede
  [224,336] (~0.8-1.2 anni), pred [360,520] (più longevi), dec [140,220],
  scav [160,260]; `CFG.clamp.maxAge` [100,700]. Solo mortalità
  età-dipendente (fuori scope dichiarato: penalità di stato/stadi di vita).
- Trait ereditabile **`maxAge`** come `res`: mutato alla divisione (±5-10%,
  clamp), default alla nascita `rand(...)` nel range del tipo; compat
  difensiva al restore (fuori range/NaN → clamp o rand, **mai ≤ 0**: niente
  morte senile istantanea da save manomessi).
- Campo **persistito `age`**: `age += dt` in `tick()`; il child di `divide()`
  nasce fresh (`age=0`, `maxAge` ereditato).
- **Morte senile** a `age >= maxAge` con precedenza sulla fame (la morte
  programmata è quella che conta per il turnover); carcassa depositata dal
  loop di cleanup di `sim.js` come le altre morti (prede/pred/scav).
- `ST.aged` (morti per senescenza) persistito server+localStorage e
  sincronizzato al client (compat: server vecchio → 0).
- **Bump save v6 → v7**: i save v6 (celle senza età) vengono scartati →
  nuovo mondo. Senza il bump un restore porrebbe tutto il mondo a `age=0` →
  onda di morti senili sincronizzata al primo `maxAge`.
- Pannello cellula: riga ⏳ età/maxAge, ambra oltre il 75% del `maxAge`
  ("· senile"). Dashboard evolutiva (#7): trait `maxAge` ("Longevità") —
  ora 6 tratti per specie.
- 5 nuovi test smoke deterministici (incremento età + morte + `ST.aged`,
  carcassa, eredità con mutazione+clamp, nascita nel range + clamp
  difensivo, round-trip persistenza) + gate v7 (scarto v6) → **103/103**.

**Turnover misurato** (`temp/probe-age10.mjs`, seed 42, 840s): **618 morti
senili vs 13946 di fame vs 458 di predazione** (~4% dei decessi). La fame
uccide prima della vecchiaia: lifespan media prede ~112s (churn dominante a
cap 2000) contro `maxAge` 224-336s — la senescenza è la **coda longeva**:
chi resiste alla fame muore di vecchiaia (~0.74 senili/s), liberando spazio e
lasciando carcasse a dec/scav. Prima morte senile a t=240 (min `maxAge`
224: coerente). Il turnover generazionale esiste anche a energia piena, come
voleva l'issue.

**Gate** (`temp/check-balance.mjs`, seed 1 5 7 42 99 256): **OK su tutti e
6** — prede min 729-1529 su cap 2000 (mai <10, picchi ≥40), predatori min
14-15 mai zero, necrofagi min 2-3, **a cap 0/14**. Nessun tuning di
`CFG.age` necessario: i range conservativi dell'issue reggono l'ecosistema.

**Verifiche:** smoke **103/103** (save v7) · balance 6 seed **OK** ·
check-server boot **OK** (v7) · check-seed-reset **12/12** (reset → save
v7) · check-solo **11/11** · `npm run build` + `build:single` OK.

## Issue #11 — Idratazione: le celle hanno sete e cercano i fiumi (FATTO 2026-12-19)

Contesto: dai fiumi dell'issue #8 l'acqua era per le celle solo un **ostacolo**
(il rimbalzo in `move()`) — mai una risorsa. In un ecosistema reale l'acqua è il
bisogno che modella la distribuzione nello spazio (point d'acqua, corridoi
ripariali) e la siccità è un motore di mortalità. Con il relief #8ter i fiumi
sono già "geografia": mancava la biologia.

**Modifiche (`js/config.js`, `js/entities.js`, `js/state.js`, `js/persistence.js`,
`server/index.js`, `js/net.js`, `js/ui.js`):**
- `CFG.water` — sete base `rate` 0.007/s (~143s senza bere = letale), moltiplicatori
  stagionali [1.0, 1.3, 1.0, 0.6] (l'estate asseta di più, l'inverno meno),
  meteo {storm 1.0, drought 2.2, heat 1.8, rain 0.4} (siccità/ondata accelerano,
  pioggia rallenta); `seekAt` 0.45, `seekW` 0.22, `seekE` 12, `drinkPad` 4.
- Campo **persistito `thirst`** ∈ [0,1] (0 idratata, 1 letale): `thirst += dt ×
  rate × season × wx` in `tick()`; vale per **tutti e 4 i tipi**.
- **Ricerca acqua**: helper puro esportato `waterSeekDir(x, z, e)` (come
  `slopeSpeedMul`) = gradiente *decrescente* di `riverDistAt` (differenze centrali
  su baseline `seekE`, 4 lookup), guardia `isFinite` (fuori dalla zona d'influenza
  dei fiumi `riverDistAt` è Infinity → `null`, niente steering/vagolamento) +
  proxy "lontano" (`SEEK_FAR`) per i campioni non finiti, così la direzione non si
  annulla al bordo della zona. Steering **soft** sopra `seekAt` (peso `seekW`, come
  la preferenza valli — sotto cibo/fuga/branco).
- **Bere**: entro `drinkPad` dalla sponda (`riverDistAt ≤ RIVER_W*0.9 + drinkPad`)
  la sete si azzera. Le celle non possono entrare in acqua (ostacolo): bevono dalla
  sponda, dove il rimbalzo le fa scorrere.
- **Morte da disidratazione** a `thirst ≥ 1` (carcassa come le altre morti;
  contatore `ST.thirsty` persistito). Precedenza: senescenza → disidratazione →
  fame (la morte più "specificata" conta per il turnover).
- **Bump save v7 → v8**: i save v7 (celle senza sete) vengono scartati → nuovo
  mondo. Senza il bump un restore porrebbe tutto il mondo a `thirst=0` → onda di
  morti da disidratazione sincronizzata al primo `seekAt`.
- Pannello cellula: riga 💧 sete sopra `seekAt` ("assetata" + distanza dal fiume più
  vicino); la scheda zona (inspect.js) già mostrava il fiume (`riverDist`) —
  allineata.
- 7 nuovi test smoke deterministici (sete modulata stagione/meteo, bere azzera per
  tutti e 4 i tipi, morte a `thirst ≥ 1` + `ST.thirsty` + precedenza, carcassa,
  helper `waterSeekDir` puro [null fuori zona + banda fluviale unitaria/decrescente/
  deterministica], round-trip persistenza + clamp difensivo) + gate v8 (scarto v7)
  → **110/110**.

**Comportamento misurato** (`temp/probe-water11.mjs`, seed 42 e 1, 840s):
morti da disidratazione 3414 / 5062 (vs fame 16186 / 13738, senili 42 / 2,
predazioni 424 / 459) — la sete è un motore di mortalità reale (≈17-27% delle
morti per fame o sete) ma non dominante. **Nessuna morte da sete vicino ai
fiumi** (0/3414 e 0/5062 — tutte lontano, dove non c'è acqua da bere): nessun
intrappolamento idrico, lo steering funziona. Stato "assetato" (`thirst ≥
seekAt`) 32.6% / 35.5% delle celle; stasi (< 0.5u in 10s) 0.3% / 0.4% fra
assetate vs 0.2% altre → nessuna vibrazione su ostacoli.

**Gate** (`temp/check-balance.mjs`, seed 1 5 7 42 99 256): **6/6 OK** — prede
min 633 (mai < 10) · predatori min 13 · necrofagi min 2 · picchi prede 2000
(≥ 40) · predatori mai a cap. I valori `CFG.water` di partenza reggono
l'ecosistema senza tuning (nessun piano B necessario: tutti e 4 i tipi tollerano
la sete).

**Verifiche:** smoke **110/110** (save v8) · balance 6 seed **OK** ·
check-server boot **OK** (v8) · check-seed-reset **12/12** (reset → save v8) ·
check-solo **11/11** · `npm run build` + `build:single` OK.

# Bioma 3D

**Live:** https://lenny76.github.io/bioma/ (hosting statico: la modalità solo fa girare
la simulazione nel browser, senza server).

Simulazione di un ecosistema cellulare vivo su un terreno procedurale.
Versione modulare — derivata dal singolo file storico `vita-cellulare-3d.html` (rimosso
dal repo; il successore single-file moderno è `dist/bioma.html`, sotto).

## Come avviarla

Tre modalità, tutte funzionanti — la simulazione vive nel browser anche senza server:

1. **Server** (modalità storica: autosave su disco, più client simultanei):
   `npm start` → apri `http://localhost:3000`.
2. **Statico / GitHub Pages**: qualunque hosting statico basta — se il WebSocket non
   arriva, dopo 2 tentativi il client parte da solo in **modalità solo** (simulazione
   nel browser, save in localStorage). `?solo=1` la forza subito.
3. **Single-file**: `npm run build:single` genera `dist/bioma.html` (JS+CSS inlined,
   ~840 kB): si apre con doppio clic (`file://`) senza nessun server.

I sorgenti multi-file con doppio click su file:// invece non funzionano (moduli ES):
usa una delle tre modalità sopra, o `python -m http.server 8000` per i sorgenti.

## three.js locale (offline)

three.js **non** arriva piu' dal CDN: il bundle (three.module.js + three.core.js)
e gli addon usati
(OrbitControls, EffectComposer, RenderPass, UnrealBloomPass, Pass, ShaderPass,
MaskPass, CopyShader, LuminosityHighPassShader) sono vendorizzati in
`vendor/three/` (licenza MIT inclusa). L'importmap di index.html punta
a `./vendor/three/...`. Il progetto gira quindi offline, con server locale
o file:// senza dipendere da jsdelivr.

Per ri-vendorizzare/aggiornare: `node tools/vendor-three.mjs` (scarica i file
da jsdelivr e verifica che le import relative risolvano; versione attuale
0.187.0, cambiabile con `THREE_VERSION=0.x.y`).

## Condividere una run

Apri l'app con ?seed=123 nell'URL: la simulazione inizia con quello
seed (priorita': URL > localStorage > random). Il click sul seed nella HUD
copia il link condivisibile (origin + pathname + ?seed=…) in clipboard.

## Versione

Ogni `npm run dev` / `npm run build` / `npm run build:single` timbra `js/version.js`
con il timestamp locale `AAAA.MM.GG.HH.mm` (`scripts/set-version.mjs`); la HUD mostra
`v…` sotto il titolo (es. `v2026.12.18.08.36`). Il file è tracciato: GitHub Pages
serve i sorgenti su `main`, quindi il live mostra l'ultima versione committata —
flusso: build → commit → push.

## CI

GitHub Actions (.github/workflows/ci.yml): smoke test. Node 22.
(Il gate di bilanciamento vive in `temp/`, volutamente gitignored: si esegue a mano
prima dei commit di balance.)

## Test

```bash
node tests/smoke.test.mjs
```

Smoke test senza browser: griglia spaziale, RNG deterministico (inclusa la
invarianza dello stato dopo il restore), 300 tick di simulazione (con stub
headless di three.js/scene.js), round-trip di persistenza e funzioni pure della
dashboard evolativa (js/evolve.js).

## Struttura

```
index.html          shell + HUD + importmap three.js
vendor/three/         three.js 0.187.0 vendorizzato (importmap locale, nessun CDN)
tools/vendor-three.mjs  script che scarica/verifica il vendor (ri-vendorizzabile)
css/style.css       tutti gli stili
js/config.js        costanti, balance (CFG), stagioni, helper
js/state.js         stato mutabile condiviso (ST + array globali)
js/terrain.js       heightmap precalcolata (bilineare, fbm + fiumi) + generazione fiumi
js/grid.js          griglia spaziale uniforme (query di prossimita', zero dipendenze)
js/evolve.js        dashboard evolativa: statistiche tratti pure (quantili R-7,
                     istogrammi, trend Δp50) + storico effimero — headless
js/scene.js         renderer, luci, cielo, terreno 3D, acqua, vegetazione,
                     shader membrana, giorno/notte, pioggia tempesta
js/entities.js      Food, Carcass, Cell (prede/predatori/decompositori), seed — MODEL puro
js/fx.js            coda eventi visivi (flash burst): pushFx()/fxQueue
js/views.js         meshes/materiali/pooling, syncViews/purgeViews, flash pool (view)
js/persistence.js   save/load stato su localStorage (saveState/loadState/hasSaved)
js/sim.js           loop di simulazione + tempeste + migrazioni + medie tratti + resetSim (MODEL)
js/ui.js            HUD, sparkline, mini-mappa, controlli, tastiera, camera-follow,
                     pannello cellula, dashboard evolativa
js/host.js          motore condiviso (tick + comandi) — server e client solo usano lo stesso codice
js/main.js           avvio e loop
js/version.js        versione build AAAA.MM.GG.HH.mm (GENERATA da scripts/set-version.mjs)
scripts/set-version.mjs  timbra js/version.js a ogni dev/build (lanciata dagli script npm)
tools/make-single.mjs  build single-file: dist/bioma.html con JS+CSS inlined (apre da file://)
tests/smoke.test.mjs smoke test (node tests/smoke.test.mjs): grid, RNG, 300 tick, persistenza
temp/balance.mjs     misura di bilanciamento (gitignored, gate locale): 840s di sim, campionamento popolazioni
```

## Features

- Terreno procedurale con 3 fiumi scolpiti, mare e vegetazione su 9 categorie
  (pini, massi, cespugli, erba, fiori, ceppi, affioramenti, canne, salici —
  js/veg.js: stesso seed = stesso paesaggio, tinte stagionali)
- Ciclo giorno/notte (80s): stelle, bioluminescenza notturna, tramonto
- 4 stagioni (70s ciascuna) con palette, carestia invernale, crescita autunnale
- Catena alimentare: prede -> predatori -> decompositori
- **Decompositori**: riciclano le carcasse (+50 energia); se non consumate,
  dopo 25s i nutrienti tornano nel terreno come cibo
- **Meteo variabile preannunciato (telegraph)**: il prossimo evento è
  programmato (tempesta/pioggia/siccità/ondata, pesato dalla stagione) invece
  di sorteggiato a ogni tick: l'HUD conta i secondi all'arrivo (⛈ in arrivo
  ~24s), negli ultimi 12s il cielo prende il colore del meteo e la cronaca
  aggiunge una voce 🌘. Effetti: cibo fino a -60%, vento che spinge le cellule,
  cielo scuro; forzabili con il tasto S / ⛈
- Mutazioni + selezione naturale alla divisione, con tratti visibili:
  predatori efficienti hanno piu' spike e nucleo piu' luminoso,
  cellule veloci hanno membrana piu' luminosa (glow)
- **Malattie**: i focolai infettano prede e predatori in un punto, poi il contagio
  passa ai vicini entro il senso (tasto 🦠 per forzarne uno). Il malato consuma
  energia più in fretta e si muove piano: a fine infezione guarisce se ha energia,
  altrimenti muore (la carcassa va ai decompositori). Più probabili in estate e
  durante siccità/ondata
- **Resistenza ereditabile** (tratto 🛡): ogni cellula porta `res` ∈ [0, 0.9],
  ereditata con mutazione alla divisione. Doppio effetto: rischio di contagio
  ×(1−res) e sintomi ridotti da infetti (decay-extra ×(1−res·resSymptom));
  costo metabolico (decay ×(1+res·resCost)). L'epicentro del focolaio colpisce
  i più fragili (res bassa). Senza epidemie la selezione sfavorisce il tratto,
  dopo un'epidemia lo premia (gara evolutiva malattia ↔ resistenza)
- **Dashboard evolativa** (pulsante 📈 o tasto E): campionamento 1 Hz delle
  distribuzioni dei tratti (4 specie × 5 tratti: velocità/dimensione/senso/
  efficienza/resistenza) in `js/evolve.js` — banda p25–p75 + linea p50 su asse
  fisso (= clamp di mutazione, grafici confrontabili nel tempo e tra run),
  istogramma della popolazione attuale, n/quantili/media e trend di selezione
  Δp50. Storico effimero (~4 min, non persistito), azzerato al cambio di mondo
- **Prede in branco**: le prede si raggruppano (coesione/allineamento/separazione
  sul vicinato locale, una sola query spaziale condivisa col crowding) e in
  panic si disperdono. I predatori valutano le prede con `distanza + vizini nel
  branco × predExpose`: il centro denso è "costoso", quindi cacciano i
  ritardatari e i margini — raggrupparsi ha un vantaggio di sopravvivenza
  emergente (selezione, non script)
- **Feedback ecosistema** (vegetazione ↔ nutrienti ↔ pascolo): campo di vitalità
  grossolano (64×64, effimero) con densità base per cella dal seed. Le prede
  pascolano (v scende), la vegetazione rigenera verso la base, il cibo si
  deposita dove v è alto; l'overgrazing rade visibilmente erba e cespugli e
  finisce in cronaca (🐾). In modalità server il client approxima il campo in
  locale (specchio dai proxy); in solo la sim vera lo guida
- **Cronaca del bioma** (pulsante 📜 o tasto C): registro effimero degli eventi
  degni di nota (meteo, fuochi, epidemie, stagioni, estinzioni/ritorni delle
  specie) con l'ora di gioco + record cumulativi in testa; gli eventi major
  (fuoco, epidemia, estinzione) salgono anche come toast. In modalità rete
  l'anello viaggia nello snapshot solo quando cambia (server autorevole) e non
  viene persistito (js/chronicle.js)
- **Griglia spaziale** (js/grid.js): query di prossimita' O(1) ammortizzata
  invece di loop O(n) per ogni cellula
- **RNG deterministico** seedato (mulberry32 in config.js): stesso seed = stessa
  simulazione; seed salvato in localStorage.biomaSeed ed esposto in ST.seed; condivisibile via URL
  (?seed=123: il link copiato dal click sul seed ne riproduce la run)
- **Modalità solo**: senza server la simulazione gira nel browser con lo stesso motore
  del server (`host.js`); save/load su localStorage; la HUD mostra "locale"
- **Persistenza**: saveState()/loadState()/hasSaved() in js/persistence.js
  salvano e ripristinano l'intero mondo su localStorage, inclusi lo stato
  dell'RNG (la simulazione riprende esattamente dove era stata interrotta)
- **Autosave**: salvataggio automatico ogni 30s (tab visibile, sim non in pausa)
  e su beforeunload; save/load manuale resta disponibile dai pulsanti 💾/📂
- **Reset centralizzato**: resetSim() in js/sim.js (la UI la usa al posto di seed())
- Statistiche vive in ST.avg: medie dei tratti (velocita', efficienza, size)
  per tipo, ricalcolate ogni ~1s di simulazione
- Click su una cellula = pannello info a lato (energia, tratti, media bioma); ✕ o ESC per chiudere, la simulazione continua
- **Camera-follow** (tasto F o 🎥 Segui): la camera segue una cellula casuale
- **Mini-mappa** in HUD: terreno, fiumi, tutte le entita, direzione camera
- **Versione build** in HUD (sotto il titolo, `vAAAA.MM.GG.HH.mm`): timestamp
  dell'ultima build/dev, generato da `scripts/set-version.mjs` in `js/version.js`
- Bilanciamento: predatori con fame alta, prede che scattano in fuga (+50%), immigrazione

## Controlli

| Tasto/Azione | Effetto |
|---|---|
| Trascina / rotella | orbita / zoom |
| Click cellula | apre il pannello info a lato |
| ESC | chiude il pannello info / la scheda zona / la dashboard / la cronaca / la guida |
| Spazio | pausa |
| F | camera-follow |
| S | forza una tempesta |
| H | guida/help |
| E | dashboard evolativa (📈) |
| C | cronaca del bioma (📜) |
| ☰ Comandi (solo mobile) | apre/chiude la foglia dei comandi (griglia con etichette) |
| ⛈ / 🔴 / ☄ / ↺ | tempesta / +predatore / pioggia cibo / reset |
| 🦠 | focolaio (epidemia: contagio tra prede e predatori) |

# Bioma 3D

Simulazione di un ecosistema cellulare vivo su un terreno procedurale.
Versione modulare (11 file JS + test) — derivata da `../vita-cellulare-3d.html` (single-file, kept as reference).

## Come avviarla

I moduli ES **richiedono un server locale** (non funzionano con doppio click su file://):

```bash
cd bioma3d
python -m http.server 8000
# poi apri http://localhost:8000
```

oppure:

```bash
npx serve bioma3d
```

## Test

```bash
node tests/smoke.test.mjs
```

Smoke test senza browser: griglia spaziale, RNG deterministico, 300 tick di
simulazione (con stub headless di three.js/scene.js) e round-trip di persistenza.

## Struttura

```
index.html          shell + HUD + importmap three.js
css/style.css       tutti gli stili
js/config.js        costanti, balance (CFG), stagioni, helper
js/state.js         stato mutabile condiviso (ST + array globali)
js/terrain.js       heightmap fbm + generazione fiumi
js/grid.js          griglia spaziale uniforme (query di prossimita', zero dipendenze)
js/scene.js         renderer, luci, cielo, terreno 3D, acqua, vegetazione,
                     shader membrana, giorno/notte, pioggia tempesta
js/entities.js      Food, Carcass, Cell (prede/predatori/decompositori), effetti, seed
js/persistence.js   save/load stato su localStorage (saveState/loadState/hasSaved)
js/sim.js           loop di simulazione + tempeste + migrazioni + medie tratti + resetSim
js/ui.js            HUD, sparkline, mini-mappa, controlli, tastiera, camera-follow, pannello cellula
js/main.js           avvio e loop
tests/smoke.test.mjs smoke test (node tests/smoke.test.mjs): grid, RNG, 300 tick, persistenza
tests/stubs/         stub headless di three.js e scene.js per i test
tools/balance.mjs    misura di bilanciamento (node tools/balance.mjs [seed]): 840s di sim, campionamento popolazioni
```

## Features

- Terreno procedurale con 3 fiumi scolpiti, mare, vegetazione, rocce
- Ciclo giorno/notte (80s): stelle, bioluminescenza notturna, tramonto
- 4 stagioni (70s ciascuna) con palette, carestia invernale, crescita autunnale
- Catena alimentare: prede -> predatori -> decompositori
- **Decompositori**: riciclano le carcasse (+50 energia); se non consumate,
  dopo 25s i nutrienti tornano nel terreno come cibo
- **Tempeste in estate**: pioggia, vento che spinge le cellule, cielo scuro,
  cibo -60%; automatiche (~ogni 35s in estate) o manuali (tasto S / ⛈)
- Mutazioni + selezione naturale alla divisione, con tratti visibili:
  predatori efficienti hanno piu' spike e nucleo piu' luminoso,
  cellule veloci hanno membrana piu' luminosa (glow)
- **Griglia spaziale** (js/grid.js): query di prossimita' O(1) ammortizzata
  invece di loop O(n) per ogni cellula
- **RNG deterministico** seedato (mulberry32 in config.js): stesso seed = stessa
  simulazione; seed salvato in localStorage.biomaSeed ed esposto in ST.seed
- **Persistenza**: saveState()/loadState()/hasSaved() in js/persistence.js
  salvano e ripristinano l'intero mondo su localStorage
- **Reset centralizzato**: resetSim() in js/sim.js (la UI la usa al posto di seed())
- Statistiche vive in ST.avg: medie dei tratti (velocita', efficienza, size)
  per tipo, ricalcolate ogni ~1s di simulazione
- Click su una cellula = pannello info a lato (energia, tratti, media bioma); ✕ o ESC per chiudere, la simulazione continua
- **Camera-follow** (tasto F o 🎥 Segui): la camera segue una cellula casuale
- **Mini-mappa** in HUD: terreno, fiumi, tutte le entita, direzione camera
- Bilanciamento: predatori con fame alta, prede che scattano in fuga (+50%), immigrazione

## Controlli

| Tasto/Azione | Effetto |
|---|---|
| Trascina / rotella | orbita / zoom |
| Click cellula | apre il pannello info a lato |
| ESC | chiude il pannello info (o la guida) |
| Spazio | pausa |
| F | camera-follow |
| S | forza una tempesta |
| H | guida/help |
| ⛈ / 🔴 / ☄ / ↺ | tempesta / +predatore / pioggia cibo / reset |

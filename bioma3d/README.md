# Bioma 3D

Simulazione di un ecosistema cellulare vivo su un terreno procedurale.
Versione modulare (9 file JS) — derivata da `../vita-cellulare-3d.html` (single-file, kept as reference).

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

## Struttura

```
index.html          shell + HUD + importmap three.js
css/style.css       tutti gli stili
js/config.js        costanti, balance (CFG), stagioni, helper
js/state.js         stato mutabile condiviso (ST + array globali)
js/terrain.js       heightmap fbm + generazione fiumi
js/scene.js         renderer, luci, cielo, terreno 3D, acqua, vegetazione,
                     shader membrana, giorno/notte, pioggia tempesta
js/entities.js      Food, Carcass, Cell (prede/predatori/decompositori), effetti, seed
js/interior.js      modalita "dentro la cellula"
js/sim.js           loop di simulazione + state machine tempeste + migrazioni
js/ui.js            HUD, sparkline, mini-mappa, controlli, tastiera, camera-follow
js/main.js           avvio e loop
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
- Mutazioni + selezione naturale alla divisione
- Click su una cellula = entra dentro (nucleo, DNA, mitocondri, ribosomi)
- **Camera-follow** (tasto F o 🎥 Segui): la camera segue una cellula casuale
- **Mini-mappa** in HUD: terreno, fiumi, tutte le entita, direzione camera
- Bilanciamento: predatori con fame alta, prede che scattano in fuga (+50%), immigrazione

## Controlli

| Tasto/Azione | Effetto |
|---|---|
| Trascina / rotella | orbita / zoom |
| Click cellula | entra dentro |
| ESC | esce dalla cellula |
| Spazio | pausa |
| F | camera-follow |
| S | forza una tempesta |
| H | guida/help |
| ⛈ / 🔴 / ☄ / ↺ | tempesta / +predatore / pioggia cibo / reset |

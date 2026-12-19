// Vegetazione del bioma: PIAZZAMENTI procedurali guidati dal seed (issue #4).
// Modulo PURO/headless (nessuna dipendenza three.js): la scena (scene.js)
// istanzia le mesh instanced da questi piani. Stessa filosofia del terreno
// (terrain.js): funzione pura di (x, z, seed) tramite localRng — il flusso RNG
// di simulazione (config.js) non viene toccato, quindi server e client
// rigenerano il paesaggio identico dal solo seed e il balance non cambia.
//
// Categorie (issue #4): pini (logica invariata) e massi (soglie corrette, see
// sotto), più cespugli, ciuffi d'erba, fiori, ceppi, affioramenti rocciosi sulle
// alture e vegetazione riparia (canne + salici lungo i fiumi).
import { WORLD, WATER_Y, RIVER_W, TAU, localRng } from './config.js';
import { heightAt, nearRiver, moistureAt, terrainSeed, rivers } from './terrain.js';

/* cap per categoria (instance mesh): abbastanza densi da "riempire" il bioma,
   abbastanza leggeri da restare instanced senza shadow map extra */
export const VEG_CAPS = {
  trees: 2600, rocks: 600, bushes: 1400, grass: 3000, flowers: 600,
  stumps: 260, outcrops: 520, reeds: 900, willows: 140,
};
// palette fiori (indici in .col): bianco/giallo/rosa/viola/rosso
export const FLOWER_COLORS = [0xf5f0e6, 0xf2d24b, 0xe86fa0, 0x9a6fd0, 0xd04848];
// banda riparia: le canne stanno entro +22u dal centro fiume, i salici oltre.
// Le canne più interne possono capitare nel letto scolpito (RIVER_W): il filtro
// h > WATER_Y+0.3 in planVegetation() le scarta (l'argine resta asciutto).
const REED_BAND = RIVER_W * 0.8;
const REED_MAX = REED_BAND + 22;
const WILLOW_MAX = REED_BAND + 45;

/* piano di vegetazione: { trees:[{x,z,s,rot}], rocks:[…], bushes:[…],
   grass:[…], flowers:[{…,col}], stumps:[…], outcrops:[…], reeds:[…], willows:[…] }
   Deterministico: stesso terrainSeed() = stesso piano (chiamato da scene.js a
   ogni rebuildWorld e testabile headless in smoke). */
export function planVegetation() {
  const rnd = localRng((terrainSeed() ^ 0x51633e25) | 0);
  const plan = {
    trees: [], rocks: [], bushes: [], grass: [], flowers: [],
    stumps: [], outcrops: [], reeds: [], willows: [],
  };
  /* --- pini: logica IDENTICA alla vecchia buildVegetation() di scene.js
     (stesso consumo RNG nell'ordine stesso => stesse posizioni dei mondi
     esistenti). 600k prove: la terra emersa è ~0.6% dell'area di campionamento
     (isola bassa) — senza il budget lungo la cap non si riempirebbe. */
  for (let i = 0; i < 600000 && plan.trees.length < VEG_CAPS.trees; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 30)) continue;
    const h = heightAt(x, z);
    if (h < 0.3 || h > 6) continue;
    // bioma: le prove nelle zone aride vengono scartate (bias soft), ma dopo
    // 300k il bias si rilassa per garantirsi che la cap si riempia
    if (i < 300000 && rnd() > 0.3 + 0.7 * moistureAt(x, z)) continue;
    const s = 0.8 + rnd() * 0.6;
    const rot = rnd() * TAU;
    plan.trees.push({ x, z, s, rot });
  }

  /* --- massi: la soglia antica era h >= 2.5, ma l'isola attuale tocca al max
     ~1.6u => i massi NON venivano mai piazzati (residuo della vecchia scala del
     terreno, misurato: rocks=0 su ogni seed). Ora 0.62: rocce sparse sulle alture
     basse, come previsto dall'idea originale. */
  for (let i = 0; i < 300000 && plan.rocks.length < VEG_CAPS.rocks; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 3)) continue;
    const h = heightAt(x, z);
    if (h < 0.62) continue;
    plan.rocks.push({ x, z, rx: rnd() * TAU, ry: rnd() * TAU, rz: rnd() * TAU, s: 1.25 + rnd() * 3.25 });
  }

  /* --- cespugli: fascia arbustiva tra il suolo nudo e il bosco — h da 0.15 in
     su, bias umidità più tenue dei pini (0.45+0.55m contro 0.3+0.7m): i
     cespugli tollerano le zone più secche. */
  for (let i = 0; i < 420000 && plan.bushes.length < VEG_CAPS.bushes; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 20)) continue;
    const h = heightAt(x, z);
    if (h < 0.15 || h > 6) continue;
    if (rnd() > 0.45 + 0.55 * moistureAt(x, z)) continue;
    plan.bushes.push({ x, z, s: 0.55 + rnd() * 0.75, rot: rnd() * TAU });
  }
  /* --- erba: il tappeto basso — ovunque sopra la linea d'acqua, COMPRESE le
     basse pianure costiere (h >= WATER_Y+0.15 ≈ -2.05: l'isola ha una fascia
     piatta poco sopra il pelo d'acqua, ~12% dell'area, che altrimenti resterebbe
     nuda). Bias umidità molto tenue (0.55+0.45m): erba quasi ovunque, più fitta
     dove c'è umidità. */
  for (let i = 0; i < 70000 && plan.grass.length < VEG_CAPS.grass; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 2)) continue;
    const h = heightAt(x, z);
    if (h < WATER_Y + 0.15) continue;
    if (rnd() > 0.55 + 0.45 * moistureAt(x, z)) continue;
    plan.grass.push({ x, z, s: 0.7 + rnd() * 0.9, rot: rnd() * TAU, tilt: (rnd() - 0.5) * 0.5 });
  }

  /* --- fiori: chiazze nelle zone umide — bias FORTE su moistureAt (0.15+0.85m):
     i fiori compaiono nei prati umidi, non sparsi a caso. Colore palette
     FLOWER_COLORS (indice in .col). */
  for (let i = 0; i < 260000 && plan.flowers.length < VEG_CAPS.flowers; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 8)) continue;
    const h = heightAt(x, z);
    if (h < 0.15 || h > 6) continue;
    if (rnd() > 0.15 + 0.85 * moistureAt(x, z)) continue;
    plan.flowers.push({ x, z, s: 0.7 + rnd() * 0.6, col: (rnd() * FLOWER_COLORS.length) | 0 });
  }

  /* --- ceppi: "alberi abbattuti" — DERIVATI dai pini (ogni 10°, partenza 3 per
     variare la fase): jitter 5-13u accanto a un pino in piedi. Riusa la fascia
     arborea già validata: nessun secondo loop di prove. */
  for (let i = 3; i < plan.trees.length && plan.stumps.length < VEG_CAPS.stumps; i += 10) {
    const t = plan.trees[i];
    const a = rnd() * TAU, d = 5 + rnd() * 8;
    const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
    if (nearRiver(x, z, 2)) continue;
    const h = heightAt(x, z);
    if (h < WATER_Y + 0.4) continue;          // jitter finito in acqua: scarta
    plan.stumps.push({ x, z, s: 0.7 + rnd() * 0.6, rot: rnd() * TAU });
  }

  /* --- affioramenti: roccia a filo del suolo sulle alture (h >= 0.72, le più
     alte dell'isola), lontane dai fiumi. Fittamente "raggruppati" dalle poche
     alture esistenti: sono il dettaglio che segna le colline. */
  for (let i = 0; i < 340000 && plan.outcrops.length < VEG_CAPS.outcrops; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 12)) continue;
    const h = heightAt(x, z);
    if (h < 0.72) continue;
    plan.outcrops.push({ x, z, s: 1.6 + rnd() * 2.6, rot: rnd() * TAU, tilt: (rnd() - 0.5) * 0.3 });
  }

  /* --- vegetazione riparia (canne + salici): riverDistAt() è finito solo entro
     ~9u dal centro fiume (finestra RIVER_W+2 del campo precalcolato), quindi la
     banda +22u NON è interrogabile per rejection sampling: si CAMMINA lungo le
     polilinee dei fiumi (rivers, esportata da terrain.js) e si piazzano gli
     offset perpendicolari. Deterministico: stesso seed = stessi fiumi = stessi
     offset. Il filtro h > WATER_Y tiene le canne sull'argine, non in acqua. */
  const STEP = 7;                              // stazione ogni ~7u di polilinea
  for (const pts of rivers) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      const nx = -dz / len, nz = dx / len;     // normale alla polilinea
      const n = Math.max(1, Math.round(len / STEP));
      for (let k = 0; k < n; k++) {
        if (plan.reeds.length >= VEG_CAPS.reeds && plan.willows.length >= VEG_CAPS.willows) break;
        const t = (k + rnd() * 0.8) / n;       // jitter lungo il segmento
        const cx = a.x + dx * t, cz = a.z + dz * t;
        // canne: entrambi i lati, banda [REED_BAND, REED_MAX], 25% di buchi
        // naturali (il canneto non è un muro continuo)
        for (let side = -1; side <= 1; side += 2) {
          if (plan.reeds.length >= VEG_CAPS.reeds) break;
          if (rnd() < 0.25) continue;
          const off = REED_BAND + rnd() * (REED_MAX - REED_BAND);
          const x = cx + nx * off * side, z = cz + nz * off * side;
          const h = heightAt(x, z);
          if (h < WATER_Y + 0.3) continue;     // ancora sott'acqua: niente canne
          plan.reeds.push({ x, z, s: 0.8 + rnd() * 0.7, rot: rnd() * TAU, tilt: (rnd() - 0.5) * 0.35 });
        }
        // salici: ogni 2ª stazione, un lato random, banda più esterna
        if (plan.willows.length < VEG_CAPS.willows && k % 2 === 0 && rnd() < 0.55) {
          const side = rnd() < 0.5 ? -1 : 1;
          const off = RIVER_W + 4 + rnd() * (WILLOW_MAX - RIVER_W - 4);
          const x = cx + nx * off * side, z = cz + nz * off * side;
          const h = heightAt(x, z);
          if (h < 0.05) continue;
          plan.willows.push({ x, z, s: 0.9 + rnd() * 0.5, rot: rnd() * TAU });
        }
      }
    }
  }
  return plan;
}

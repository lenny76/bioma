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
import { WORLD, WATER_Y, RIVER_W, TAU, localRng, CFG, clamp } from './config.js';
import { heightAt, nearRiver, moistureAt, terrainSeed, rivers } from './terrain.js';
import { ST } from './state.js';

/* cap per categoria (instance mesh): abbastanza densi da "riempire" il bioma,
   abbastanza leggeri da restare instanced senza shadow map extra */
export const VEG_CAPS = {
  trees: 2600, rocks: 600, bushes: 1400, grass: 3000, flowers: 600,
  stumps: 260, outcrops: 520, reeds: 900, willows: 140,
  broadleaves: 700, mushrooms: 450,   // issue #39: latifoglie + funghi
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
/* Memoizzazione per seed: la costruzione del piano costa ~1M di prove e il
   campo di vitalità (sotto) si ricostruisce sopra — stesso seed = stesso
   oggetto. Il piano è READ-ONLY: scene.js istanzia le mesh, ensureVegField()
   aggrega le densità base. */
let planCache = null, planCacheSeed = null;
export function planVegetation() {
  const seed = terrainSeed();
  if (planCache && planCacheSeed === seed) return planCache;
  const rnd = localRng((seed ^ 0x51633e25) | 0);
  const plan = {
    trees: [], rocks: [], bushes: [], grass: [], flowers: [],
    stumps: [], outcrops: [], reeds: [], willows: [],
    broadleaves: [], mushrooms: [],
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
    // issue #8bis — pini ~10-14u (17.55u per s=1 in scene.js): prima 0.8-1.4
    // (14-25u) erano più alti delle colline. Stesso consumo RNG (1 draw) ⇒
    // stesse posizioni; solo la dimensione scende.
    const s = 0.55 + rnd() * 0.25;
    const rot = rnd() * TAU;
    plan.trees.push({ x, z, s, rot });
  }

  /* --- massi: le rocce stanno sulle ALTURE (issue #8: il nuovo terreno ha
      colline a 4-7u e montagne ≥7u) — h >= 4.5 le limita a colline/montagne,
      come previsto dall'idea originale (sulla nuova scala i massi non invadono
      le pianure). Soglia antica 0.62: era tarata sull'isola vecchia (~1.6u max). */
  for (let i = 0; i < 300000 && plan.rocks.length < VEG_CAPS.rocks; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 3)) continue;
    const h = heightAt(x, z);
    if (h < 4.5) continue;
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

  /* --- affioramenti: roccia a filo del suolo sulle alture (issue #8: h >= 4.5
      = colline/montagne, la nuova scala del terreno), lontane dai fiumi.
      Fittamente "raggruppati" dalle poche alture esistenti: sono il dettaglio
      che segna le colline. Soglia antica 0.72: tarata sull'isola vecchia. */
  for (let i = 0; i < 340000 && plan.outcrops.length < VEG_CAPS.outcrops; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 12)) continue;
    const h = heightAt(x, z);
    if (h < 4.5) continue;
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
  /* --- latifoglie (issue #39): piano/mezza collina, piu' umide e miti --- */
  for (let i = 0; i < 320000 && plan.broadleaves.length < VEG_CAPS.broadleaves; i++) {
    const x = (rnd() * 2 - 1) * WORLD * 1.2, z = (rnd() * 2 - 1) * WORLD * 1.2;
    if (nearRiver(x, z, 14)) continue;
    const h = heightAt(x, z);
    if (h < 0.9 || h > 6.4) continue;
    const m = moistureAt(x, z);
    if (rnd() > 0.28 + 0.72 * m) continue;
    plan.broadleaves.push({ x, z, s: 0.72 + rnd() * 0.42, rot: rnd() * TAU });
  }
  /* --- funghi (issue #39): ai piedi di pini e latifoglie, nel sottobosco --- */
  const allTrees = plan.trees.concat(plan.broadleaves);
  for (let i = 2; i < allTrees.length && plan.mushrooms.length < VEG_CAPS.mushrooms; i += 3) {
    const t = allTrees[i];
    const a = rnd() * TAU, d = 2 + rnd() * 5;
    const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
    if (nearRiver(x, z, 1)) continue;
    const h = heightAt(x, z);
    if (h < WATER_Y + 0.2) continue;
    plan.mushrooms.push({ x, z, s: 0.7 + rnd() * 0.8, rot: rnd() * TAU, col: (rnd() * 3) | 0 });
  }
  planCache = plan; planCacheSeed = seed;
  return plan;
}

/* ---------- campo di vitalità (feedback ecosistema) ----------
   Griglia grossolana (VEG_FIELD_N per lato) sulla vegetazione pianificata:
   densità BASE per cella (funzione pura del seed, dal piano: erba + cespugli +
   fiori) e VITALITÀ corrente v (dinamica). Le prede pascolano dove si trovano
   (entities.js: grazeVeg a ogni tick), v rigenera verso base (sim.js:
   updateVegField) e il cibo si deposita dove v è alto (entities.js:
   spawnFoodOnLand) — nutrienti seguono la vegetazione, l'overgrazing diventa
   visibile (erba che si rade in scene.js) e in cronaca (🐾). Campo EFFIMERO:
   non persistito (come la cronaca) — al load v riparte da base. */
export const VEG_FIELD_N = 64;
export const FIELD_EXT = WORLD * 1.2;              // stessa estensione del piano di veg
let fBase = null, fV = null, fSoil = null, fSeed = null;
let overgrazeCross = false;                 // attraversamento in discesa in sospeso

export function vegIndex(x, z) {
  const fx = (x + FIELD_EXT) / (2 * FIELD_EXT) * VEG_FIELD_N;
  const fz = (z + FIELD_EXT) / (2 * FIELD_EXT) * VEG_FIELD_N;
  const ix = fx < 0 ? 0 : fx >= VEG_FIELD_N ? VEG_FIELD_N - 1 : fx | 0;
  const iz = fz < 0 ? 0 : fz >= VEG_FIELD_N ? VEG_FIELD_N - 1 : fz | 0;
  return iz * VEG_FIELD_N + ix;
}
/* Costruisce (una volta per seed) base da planVegetation() e azzera v su base.
   planVegetation() è costoso (~1M di prove): la build è pigra (prima lettura
   del campo) e per-seed — il server lo paga una volta all'avvio del mondo. */
export function ensureVegField() {
  if (fBase && fSeed === terrainSeed()) return;
  const n = VEG_FIELD_N * VEG_FIELD_N;
  fBase = new Float32Array(n); fV = new Float32Array(n); fSoil = new Float32Array(n); fSeed = terrainSeed();
  fSoil.fill(1);                                    // fertilità di partenza uniforme
  const plan = planVegetation();
  for (const g of plan.grass) fBase[vegIndex(g.x, g.z)] += 1;
  for (const b of plan.bushes) fBase[vegIndex(b.x, b.z)] += 1.5;
  for (const f of plan.flowers) fBase[vegIndex(f.x, f.z)] += 0.5;
  for (let i = 0; i < n; i++) fBase[i] = Math.min(1, fBase[i] / 6);
  fV.set(fBase);
  overgrazeCross = false;
}
export function vegBaseAt(x, z) { ensureVegField(); return fBase[vegIndex(x, z)]; }
export function vegVAt(x, z) { ensureVegField(); return fV[vegIndex(x, z)]; }
/* fertilità del suolo della cella (successione vegetale): 1 = partenza;
   arricchita da humus/carcasse, erosa da pascolo e siccità. */
export function vegSoilAt(x, z) { ensureVegField(); return fSoil[vegIndex(x, z)]; }
/* pascolo: v scende ad amount; marca l'attraversamento in discesa della soglia
   (letto dalla cronaca via drainOvergraze). Ritorna il nuovo v. */
export function grazeVeg(x, z, amount) {
  ensureVegField();
  const i = vegIndex(x, z);
  const v0 = fV[i];
  const v = v0 - amount;
  fV[i] = v < 0 ? 0 : v;
  if (v0 >= CFG.eco.overgrazedAt && fV[i] < CFG.eco.overgrazedAt) overgrazeCross = true;
  return fV[i];
}
/* ciclo dei nutrienti: una carcassa che scade arricchisce il suolo — v sale
   (oltre la base, fino a fertCap). La updateVegField la riporta verso base col
   rate di regrow: è un pulse di fertilità, non un aumento permanente (i pascoli
   intensivi rigenerano dove muoiono gli animali, poi tornano alla densità base). */
export function enrichVeg(x, z, amount) {
  ensureVegField();
  const i = vegIndex(x, z);
  const v = fV[i] + amount;
  fV[i] = v > CFG.eco.fertCap ? CFG.eco.fertCap : v;
  // successione: anche il suolo si arricchisce un po' (humus/nutrienti)
  const S = CFG.eco.succession;
  const s = fSoil[i] + amount * S.carcassSoil;
  fSoil[i] = s > S.soilMax ? S.soilMax : s;
}
/* rigenerazione esponenziale verso base (rate = CFG.eco.regrow, ~20s di
   costante di tempo): le zone pascolate si richiudono quando il branco va via.
   Simmetrica: sale verso base se v < base (pascolo) e scende verso base se
   v > base (pulse di fertilità da carcassa) — v == base è equilibrio. */
export function updateVegField(dt) {
  if (!fBase) ensureVegField();
  // memoria climatica: pioggia = rigenerazione piu' rapida + crescita extra
  // (fino a fertCap); siccita' = rigenerazione rallentata + disseccamento.
  const rain = ST.rainMem || 0, dry = ST.droughtMem || 0;
  const C = CFG.climate;
  const rate = CFG.eco.regrow * Math.max(0.08, 1 + rain * C.regrowRain - dry * C.regrowDrought);
  const k = Math.min(1, rate * dt);
  const growth = C.growthRain * rain * dt;
  const wither = C.witherDrought * dry * dt;
  const cap = CFG.eco.fertCap;
  const S = CFG.eco.succession;
  const N = VEG_FIELD_N;
  // passo 1: v rigenera verso la capacità portante effettiva = base × fertilità
  for (let i = 0; i < fV.length; i++) {
    let v = fV[i];
    const eff = fBase[i] * fSoil[i];
    if (v !== eff) v += (eff - v) * k;
    if (growth > 0) v = Math.min(cap, v + growth * (1 - Math.min(1, v / cap)));
    if (wither > 0) v = Math.max(0, v - wither);
    fV[i] = v;
  }
  // passo 2: successione lenta del suolo (solo dove c'è vegetazione di base).
  // Arricchimento sotto copertura (rallentato dall'ombreggiamento dei vicini e
  // accelerato dalla pioggia); erosione su suolo nudo/pascolato e in siccità.
  for (let iz = 0; iz < N; iz++) {
    const z0 = iz > 0 ? -N : 0, z1 = iz < N - 1 ? N : 0;
    for (let ix = 0; ix < N; ix++) {
      const i = iz * N + ix;
      const b = fBase[i];
      if (b <= 0.02) continue;                     // roccia/acqua: suolo assente
      const eff = b * fSoil[i];
      const v = fV[i];
      const x0 = ix > 0 ? -1 : 0, x1 = ix < N - 1 ? 1 : 0;
      const nSum = fV[i + x0] + fV[i + x1] + fV[i + z0] + fV[i + z1];
      const shade = 1 - S.canopyShade * Math.min(1, nSum * 0.25);
      let s = fSoil[i];
      if (eff > 1e-6 && v >= eff * S.coverAt) {
        s += S.enrichRate * dt * shade * (1 + rain * 0.8);
      }
      if (v < CFG.eco.overgrazedAt || dry > 0) {
        const er = (v < CFG.eco.overgrazedAt ? 1 : 0) + dry * 0.6;
        s -= S.erodeRate * dt * er;
      }
      fSoil[i] = s < S.soilMin ? S.soilMin : s > S.soilMax ? S.soilMax : s;
    }
  }
}
export function drainOvergraze() { const c = overgrazeCross; overgrazeCross = false; return c; }
export function resetVegField() { ensureVegField(); fV.set(fBase); fSoil.fill(1); overgrazeCross = false; }

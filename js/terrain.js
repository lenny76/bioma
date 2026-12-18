// Terreno: heightmap procedurale GUIDATO DAL SEED (fbm con value-noise hashato)
// + scultura dei fiumi + campo di umidità (biomi: la vegetazione e le risorse
// seguono l'umidità). Tutto è funzione pura di (x, z, seed): il terreno NON
// consuma l'RNG di simulazione (config.js resta dedicato all'ecosistema), così
// server e client rigenerano il mondo identico dal solo seed via initTerrain().
import { WORLD, WATER_Y, RIVER_W, getSeed, clamp, localRng } from './config.js';

/* ---------- noise seedato: value-noise su hash di cella (niente RNG globale) ----------
   hash2(ix, iz, s) -> [0,1): pseudo-casuale deterministico dalla cella e dal seed.
   vnoise: interpolatione bilineare con smoothing (3t²-2t³) sui 4 hash della cella. */
function hash2(ix, iz, s) {
  let h = (Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + Math.imul(s, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, z, s) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, s), b = hash2(ix + 1, iz, s);
  const c = hash2(ix, iz + 1, s), d = hash2(ix + 1, iz + 1, s);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

let TERRAIN_SEED = 0;
export function terrainSeed() { return TERRAIN_SEED; }

/* fbm del terreno: 5 ottave, output ~[-1, 1] (stesso inviluppo del vecchio fbm
   trigonometrico: forma isola preservata — margine che scende in mare, plateau
   interno basso). Ogni ottave usa un offset di seed diverso (decorrelate). */
export function fbm(x, z) {
  let v = 0, amp = 1, freq = 0.014;
  for (let o = 0; o < 5; o++) {
    v += amp * (2 * vnoise(x * freq + o * 17.3, z * freq * 1.31 - o * 9.1, TERRAIN_SEED + o * 1013) - 1);
    amp *= 0.55; freq *= 2.13;
  }
  return v;
}
export function baseHeight(x, z) {
  const d = Math.hypot(x, z) / WORLD;
  const edge = clamp(1 - d * d * 1.15, 0, 1);
  return fbm(x, z) * edge - (1 - edge) * 8;
}

/* umidità (biomi): fbm a frequenza più bassa (chiazze larghe ~200-400u), 4
   ottave, rimappata in [0,1]. Guidala vegetazione (densità alberi) e le risorse
   (il cibo si concentra nelle zone umide). Seed-offset diverso dal terreno. */
function moistureNoise(x, z) {
  let v = 0, amp = 1, freq = 0.0045;
  for (let o = 0; o < 4; o++) {
    v += amp * (2 * vnoise(x * freq + o * 7.7 + 131.5, z * freq * 1.17 - o * 5.3 - 77.2,
      ((TERRAIN_SEED + o * 313) ^ 0x5f356495) | 0) - 1);
    amp *= 0.5; freq *= 2.31;
  }
  return clamp((v + 1) / 2, 0, 1);
}

/* genero i fiumi scorrendo in discesa dalla montagna. RNG LOCALE seedato
   (localRng): i fiumi sono funzione pura del seed — server e client li
   rigenerano identici senza toccare il flusso RNG di simulazione.
   Selezione sorgenti "best-of-K": il terreno (fbm*edge) raggiunge al max ~1.2,
   quindi una soglia assoluta irraggiungibile (es. >=3) non farebbe nascere
   nessun fiume. Campioniamo K punti, teniamo il più alto raggiungibile, lontano
   dalle sorgenti già scelte (spread) — la discesa e lo smoothing sono invariati. */
export const rivers = [];
const RIVER_SRC_K = 200;                 // campioni per sorgente (best-of-K)
const RIVER_SRC_MIN_H = 0.35;            // quota minima sorgente (max terreno ~1.2)
const RIVER_SRC_MIN_SEP = WORLD * 0.22;  // distanza minima tra sorgenti (spread)
function pickRiverSource(rnd, chosen) {
  let bx = 0, bz = 0, bh = -Infinity;
  for (let k = 0; k < RIVER_SRC_K; k++) {
    const x = (rnd() * 2 - 1) * WORLD * 0.8;
    const z = (rnd() * 2 - 1) * WORLD * 0.8;
    const h = baseHeight(x, z);
    if (h < RIVER_SRC_MIN_H || h <= bh) continue;
    let spread = true;
    for (const c of chosen) if (Math.hypot(x - c.x, z - c.z) < RIVER_SRC_MIN_SEP) { spread = false; break; }
    if (!spread) continue;
    bx = x; bz = z; bh = h;
  }
  return bh >= RIVER_SRC_MIN_H ? { x: bx, z: bz } : null;
}
function genRivers(rnd) {
  const chosen = [];
  for (let r = 0; r < 6; r++) {
    const src = pickRiverSource(rnd, chosen);
    if (!src) continue;
    chosen.push(src);
    let x = src.x, z = src.z;
    const pts = [{ x, z }];
    let ax = x, az = z, still = 0;   // stall-guard: ancora + contatore step
    for (let step = 0; step < 400; step++) {
      if (baseHeight(x, z) < WATER_Y + 0.8) break;
      // gradiente su scala larga (e grande): il fiume segue la pendenza macro
      // (dell'isola verso il mare) invece del rumore fbm locale, che lo
      // intrappolerebbe in avallamenti facendolo oscillare sul posto.
      const e = 16;
      const gx = baseHeight(x + e, z) - baseHeight(x - e, z);
      const gz = baseHeight(x, z + e) - baseHeight(x, z - e);
      const gl = Math.hypot(gx, gz) || 1;
      let dx = -gx / gl, dz = -gz / gl;
      const me = Math.sin(step * 0.12 + r * 2.4) * 0.6;
      const ca = Math.cos(me), sa = Math.sin(me);
      const rx = dx * ca - dz * sa, rz = dx * sa + dz * ca;
      x += rx * 2.2; z += rz * 2.2;
      pts.push({ x, z });
      if (Math.hypot(x, z) > WORLD * 1.05) break;
      if (++still >= 12) {                          // ogni 12 step: ha progredito?
        if (Math.hypot(x - ax, z - az) < 2) break;  // no -> incastrato, fermiamo
        still = 0; ax = x; az = z;
      }
    }
    if (pts.length < 12) continue;  // >= ~26u: anche torrenti corti contano
    for (let s = 0; s < 2; s++) {
      for (let i = 1; i < pts.length - 1; i++) {
        pts[i].x = (pts[i-1].x + pts[i].x * 2 + pts[i+1].x) / 4;
        pts[i].z = (pts[i-1].z + pts[i].z * 2 + pts[i+1].z) / 4;
      }
    }
    rivers.push(pts);
  }
}

/* -------- heightmap precalcolata + distanza min dai fiumi + umidità --------
   fbm + scultura fiume sono calmi(_HOT_SPOT) e vengono interrogati per ogni
   cellula/tick: precalcoliamo una griglia bilineare a cell = 6u e un campo
   di distanza minima ai fiumi che nearRiver consulta in O(1). L'umidità viaggia
   sulla stessa griglia (stessa lookup bilineare). */
const HM_HALF = WORLD * 1.2;          // copertura oltre il bordo del mondo
const HM_CELL = 6.0;
const HM_N = Math.ceil((HM_HALF * 2) / HM_CELL) + 1;
const HMAP = new Float32Array(HM_N * HM_N);
const RIVER_DIST = new Float32Array(HM_N * HM_N);
const MOIST = new Float32Array(HM_N * HM_N);
/* buildPrecomputed: due passate.
   A) terreno base + umidità: fbm puro per ogni cella (nessun fiume coinvolto).
   B) contributo fiumi — loop INVERTITO: invece di scansionare tutti i segmenti
      per ogni cella (O(celle×segmenti), ~10^8 bbox check), si scorrono i
      segmenti e si aggiornano solo le celle nel loro raggio (RIVER_W+2).
      Risultato identico al vecchio loop per-cella: l'ordine di scansione
      (fiumi in ordine, segmenti in ordine) è lo stesso, quindi lo sculpt
      sequenziale del letto fiume coincide; fuori dal raggio RIVER_DIST resta
      Infinity (come prima: nearRiver -> false). */
function buildPrecomputed() {
  for (let iz = 0; iz < HM_N; iz++) {
    const z = -HM_HALF + iz * HM_CELL;
    for (let ix = 0; ix < HM_N; ix++) {
      const x = -HM_HALF + ix * HM_CELL;
      const i = iz * HM_N + ix;
      HMAP[i] = baseHeight(x, z);
      MOIST[i] = moistureNoise(x, z);
    }
  }
  RIVER_DIST.fill(Infinity);
  for (const pts of rivers) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const bed = Math.min(baseHeight(a.x, a.z), baseHeight(b.x, b.z)) - 1.2;
      // bbox delle celle entro RIVER_W+2 dal segmento (raggio max dei due campi)
      const ix0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - RIVER_W - 2 + HM_HALF) / HM_CELL));
      const ix1 = Math.min(HM_N - 1, Math.floor((Math.max(a.x, b.x) + RIVER_W + 2 + HM_HALF) / HM_CELL));
      const iz0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - RIVER_W - 2 + HM_HALF) / HM_CELL));
      const iz1 = Math.min(HM_N - 1, Math.floor((Math.max(a.z, b.z) + RIVER_W + 2 + HM_HALF) / HM_CELL));
      for (let iz = iz0; iz <= iz1; iz++) {
        const z = -HM_HALF + iz * HM_CELL;
        for (let ix = ix0; ix <= ix1; ix++) {
          const x = -HM_HALF + ix * HM_CELL;
          const idx = iz * HM_N + ix;
          const d = segDist(x, z, a.x, a.z, b.x, b.z);
          if (d < RIVER_DIST[idx]) RIVER_DIST[idx] = d;   // campo distanza
          if (d < RIVER_W) {                              // sculpt del letto fiume
            const t = d / RIVER_W;
            HMAP[idx] = bed + (HMAP[idx] - bed) * t * t;
          }
        }
      }
    }
  }
}

function bilinear(grid, x, z) {
  const fx = (x + HM_HALF) / HM_CELL, fz = (z + HM_HALF) / HM_CELL;
  const ix = Math.max(0, Math.min(HM_N - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(HM_N - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const i = iz * HM_N + ix;
  const v00 = grid[i], v10 = grid[i + 1], v01 = grid[i + HM_N], v11 = grid[i + HM_N + 1];
  return v00 * (1 - tx) * (1 - tz) + v10 * tx * (1 - tz) + v01 * (1 - tx) * tz + v11 * tx * tz;
}

function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const t = clamp(((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
export function nearRiver(x, z, pad = 0) {
  return bilinear(RIVER_DIST, x, z) < RIVER_W * 0.9 + pad;
}
/* riverDistAt: distanza approssimata dal fiume più vicino (stesso campo
   bilineare di nearRiver; Infinity fuori dalla zona d'influenza). Funzione pura
   del seed, headless — usata dalla scheda di ispezione del terreno (inspect.js). */
export function riverDistAt(x, z) {
  return bilinear(RIVER_DIST, x, z);
}

/* heightAt: interpolazione bilineare sull'heightmap precalcolato */
export function heightAt(x, z) {
  return bilinear(HMAP, x, z);
}
/* moistureAt: umidità [0,1] sulla stessa griglia (biomi/risorse) */
export function moistureAt(x, z) {
  return bilinear(MOIST, x, z);
}

/* Hook per il client (scene.js, ui.js): invocato dopo OGNI (ri)generazione del
   terreno — il cambio seed ricostruisce mesh/fiumi/vegetazione/minimappa.
   Il server non lo registra (nessuna scena): initTerrain resta puro. */
let _onTerrainChanged = null;
export function onTerrainChanged(fn) { _onTerrainChanged = fn; }

/* initTerrain(seed): (ri)genera il mondo procedurale per quel seed — fiumi +
   griglie precalcolate. Idempotente (stesso seed = nessun rebuild). Chiamata
   da server (avvio/urlSeed/reset/load), host.js (reset/seed) e dal client
   (net.js) quando il seed cambia: il terreno è funzione pura del seed, niente
   persistenza. */
export function initTerrain(seed) {
  const s = (seed >>> 0) || 1;
  if (s === TERRAIN_SEED) return;
  TERRAIN_SEED = s;
  rivers.length = 0;
  genRivers(localRng((s ^ 0x9e3779b9) | 0));
  buildPrecomputed();
  if (_onTerrainChanged) _onTerrainChanged(s);
}
initTerrain(getSeed());   // al load: mondo del seed corrente (config.js lo ha già risolto)
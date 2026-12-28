// Terreno: heightmap procedurale GUIDATO DAL SEED (fbm con value-noise hashato,
// domain-warped) + maschere di rugosità/montagne + ridged noise (issue #8:
// pianure, colline e montagne) + scultura dei fiumi + campo di umidità (biomi:
// la vegetazione e le risorse seguono l'umidità) + campo di pendenza precalcolato
// (il movimento delle celle segue il relieve: entities.js). Tutto è funzione pura
// di (x, z, seed): il terreno NON consuma l'RNG di simulazione (config.js resta
// dedicato all'ecosistema), così server e client rigenerano il mondo identico dal
// solo seed via initTerrain().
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

/* ---------- issue #8: warp + maschere + ridged ----------
   Il terreno vecchio era ~piatto (dislivello ~3u su 3400u): tre strati
   sovrapposti creano le bande di quota pianure/colline/montagne:
    1) base fbm DOMAIN-WARPED (coordinate offset da un noise a bassa frequenza
       → forme organiche, niente pattern di rumore ripetitivo);
    2) maschera di RUGOSITÀ (low-freq): modula l'ondulazione della base —
       rugosità bassa = pianure, alta = colline (e le solleva: H_LIFT, così le
       valli collinari restano sopra il mare e non si formano laghi interni);
    3) maschera MONTAGNA (molto low-freq, sharpened) × ridged noise: massidi
       con creste distinte dalle colline — da lì nascono i fiumi.
   Costanti di generazione (non di bilanciamento: stanno qui come nel vecchio
   terrain.js; i numeri che toccano l'ecosistema vivono in CFG, config.js). */
const WARP_F = 0.0022;        // frequenza del warp (chiazze ~900u)
const WARP_D = 110;           // spostamento delle coordinate (u)
const H_PLAIN = 2.0;          // ondulazione base dove la rugosità è 0 (piana)
// issue #8bis — scala visiva: le proporzioni interne devono reggere (feedback:
// "il dislivello è pochissimo, gli alberi sono più alti delle montagne").
// Gerarchia: celle ~4-5u < pini ~10-14u < colline ~8-15u < cime ~38-63u (#8ter).
// Le proporzioni "reali" pure non stanno in piedi (cella=umano ⇒ 1u≈0.9m ⇒
// mondo 3400u=3km: una montagna vera occuperebbe 1/3 del mondo, e le velocità
// 24-44 u/s sarebbero 22-40 m/s): il mondo è una caricatura time-lapse
// (giorno 80s), quindi si scala il RELIEF perché domini la vegetazione, non
// l'altro modo intorno. H_HILL/H_LIFT/M_BASE/M_RIDGE ×~2.5-3 rispetto a prima.
const H_HILL = 10.5;          // ondulazione base dove la rugosità è 1 (collina)
const H_LIFT = 4.8;           // sollevamento delle colline (valli sopra il mare)
// issue #8ter — "le montagne non le vedo": la maschera montagna vecchia
// (f0 0.0009, soglia 0.36) copriva ~80-90% dell'isola → i massidi erano
// plateau di 800-1400u di diametro, da terra invisibili. Ora: blob più stretti
// + soglia alta (solo i picchi della maschera diventano montagna → massici
// distinti ~300-1200u) + creste più aguzze; M_BASE/M_RIDGE su perché mm raggiunge
// 1 solo sui picchi (misurato: temp/probe-mount.mjs).
const M_BASE = 14;            // sollevamento minimo dei massidi montani
const M_RIDGE = 34;           // contributo delle creste ridged (cime fino a ~63u
                              // col termine di localizzazione +12·mm²·ridged²)
const RIM_DROP = 8;           // immersione del margine verso il mare (invariato)

function smoothstep(a, b, t) { const u = clamp((t - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); }

/* Warp: due noise a bassissima frequenza offsettano le coordinate → forme
   organiche. Seed-offset dedicato (non collide con gli altri campi). */
const _warp = { x: 0, z: 0 };
function warpAt(x, z) {
  const s = (TERRAIN_SEED ^ 0x51ab) | 0;
  const w1 = vnoise(x * WARP_F + 31.7, z * WARP_F - 11.3, s);
  const w2 = vnoise(x * WARP_F - 47.1, z * WARP_F + 23.9, s ^ 0x7c3d);
  _warp.x = x + (w1 - 0.5) * 2 * WARP_D;
  _warp.z = z + (w2 - 0.5) * 2 * WARP_D;
}
/* Noise a 3 ottave per le maschere → ~[0,1] (chiazze alla scala di f0).
   Seed-offset diversi → maschere indipendenti (rugosità vs montagne). */
function maskAt(x, z, seedXor, f0) {
  let v = 0, amp = 1, freq = f0;
  for (let o = 0; o < 3; o++) {
    v += amp * vnoise(x * freq + o * 5.3 + 19.7, z * freq * 1.21 - o * 2.9 - 8.3,
      ((TERRAIN_SEED ^ seedXor) | 0) + o * 617);
    amp *= 0.5; freq *= 2.3;
  }
  return v / 1.75;
}
/* fbm base su coordinate warpate: 5 ottave, output ~[-1, 1]. Ogni ottava usa
   un offset di seed diverso (decorrelate), come prima. Le escursioni negative
   sono compresse (×0.4): le colline non sprofondano sotto il livello del mare
   (niente laghi interni / enclave acquatiche) e le bande di quota si separano
   nettamente per quota (issue #8). */
function fbmAt(wx, wz) {
  let v = 0, amp = 1, freq = 0.013;
  for (let o = 0; o < 5; o++) {
    v += amp * (2 * vnoise(wx * freq + o * 17.3, wz * freq * 1.31 - o * 9.1, TERRAIN_SEED + o * 1013) - 1);
    amp *= 0.5; freq *= 2.13;
  }
  return v < 0 ? v * 0.4 : v;
}
/* ridged noise su coordinate warpate: 4 ottave di (1 − |2n − 1|)² → creste
   aguzze, normalizzato ~[0,1]. Catene montane distinte dalle colline.
   issue #8ter: decay 0.5→0.6 — con 0.5 le ottave alte (wl 30-60u) pesavano
   ±3u e i massidi leggevano "dome" morbidi; 0.6 porta ±5-6u di crinkle sulle
   cime (sagoma digradante, non plateau). */
function ridgedAt(wx, wz) {
  let v = 0, amp = 1, freq = 0.008;
  for (let o = 0; o < 4; o++) {
    const n = 1 - Math.abs(2 * vnoise(wx * freq + o * 23.7, wz * freq * 1.19 - o * 6.1,
      TERRAIN_SEED + 5000 + o * 733) - 1);
    v += amp * n * n;
    amp *= 0.6; freq *= 2.05;
  }
  return v / 2.176;
}
/* API storica: fbm puro (warp + base) in (x, z) — scene.js la usa. */
export function fbm(x, z) { warpAt(x, z); return fbmAt(_warp.x, _warp.z); }

export function baseHeight(x, z) {
  const d = Math.hypot(x, z) / WORLD;
  const edge = clamp(1 - d * d * 1.15, 0, 1);
  warpAt(x, z);
  const wx = _warp.x, wz = _warp.z;
  // pianure → colline: fbm base × maschera di rugosità (+ sollevamento)
  const rough = smoothstep(0.18, 0.64, maskAt(x, z, 0x2f1b, 0.0018));
  let h = fbmAt(wx, wz) * (H_PLAIN + (H_HILL - H_PLAIN) * rough) + H_LIFT * rough;
  // massidi: maschera montagna (normalizzata per-seed) × (base + creste ridged)
  // + picchi localizzati. issue #8ter: soglia alta + f0 0.0020 → massici
  // distinti (~300-1200u di diametro) invece dei plateau 800-1400u che da terra
  // "non si vedevano"; computeMaskScale() garantisce un massicio su ogni seed
  // (il seed 7, con maschera debole, arrivava a cime 22u).
  const mm = smoothstep(0.44, 0.72, maskAt(x, z, 0x6a4d, 0.0020) * M_MASK_SCALE);
  // floor della cresta (0.3): il ridged è indipendente dalla maschera — senza
  // floor il picco del massicio cadeva dove la cresta era bassa (seed 7: cime
  // 22u). Il floor garantisce un massicio vero su ogni seed; le creste alte
  // restano le cime.
  // termine di LOCALIZZAZIONE delle cime (issue #8ter): 12·mm²·ridged² aggiunge
  // fino a +12u solo dove maschera e cresta sono forti insieme — picchi isolati
  // dentro il massicio, non più la cupola uniforme che da lontano leggeva
  // "pendio innevato" (feedback: "le montagne non le vedo"). 18 → 12: steep
  // 10-13% sui seed peggiori era troppo ostacolo (policy: nuclei ostacolo,
  // valichi aperti); 12 tiene la sagoma e ~metà del steep.
  const rg = ridgedAt(wx, wz);
  if (mm > 0) h += mm * (M_BASE + M_RIDGE * (0.3 + 0.7 * rg)) + 12 * mm * mm * rg * rg;
  return h * edge - (1 - edge) * RIM_DROP;
}
/* Normalizzazione per-seed della maschera montagna (issue #8ter): il max della
   maschera varia col seed (il 7 arrivava a ~0,6 con soglia assoluta: cime deboli,
   criterio "cime misurabili ovunque" rotto). Campionando la maschera su griglia
   grossolana e rimappando il picco a 0.85, ogni seed ha un massicio vero — la
   scala è funzione pura del seed (determinismo server/client intatto). */
let M_MASK_SCALE = 1;
function computeMaskScale() {
  let mx = 0;
  const N = 64, HALF = WORLD * 0.95;
  for (let i = 0; i < N; i++)
    for (let j = 0; j < N; j++) {
      const v = maskAt(-HALF + (2 * HALF) * i / (N - 1), -HALF + (2 * HALF) * j / (N - 1), 0x6a4d, 0.0020);
      if (v > mx) mx = v;
    }
  M_MASK_SCALE = mx > 0 ? 0.85 / mx : 1;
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
   Selezione sorgenti "best-of-K": campioniamo K punti, tengo il più alto sopra
   la soglia di quota (issue #8: sorgenti IN QUOTA — colline/montagne), lontano
   dalle sorgenti già scelte (spread). Discesa: LOOKAHEAD (12 direzioni, quota
   a 30u + inerzia) — i fiumi seguono le valli e attraversano i valichi tra i
   crinali ridged; la discesa a gradiente puro li intrappolava nelle conche.
   Max 3 tentativi: il criterio issue #8 vuole 1–3 fiumi per seed. */
export const rivers = [];
/* Stagni/paludi (issue #40): specchi d'acqua interni piatti, funzione pura
   del seed come i fiumi (nessun RNG di simulazione). Usati dalla vista
   (scene-ponds.js) e dall'ecologia (bere in prossimita', entities.js). */
export const ponds = [];
/* Cascate (issue #43): tratti ripidi dei fiumi dove l'acqua cade; derivati dalle
   polilinee fluviali, funzione pura del seed. Usati da scene-landmarks.js. */
export const waterfalls = [];
const RIVER_SRC_K = 200;                 // campioni per sorgente (best-of-K)
const RIVER_SRC_MIN_H = 5.0;             // quota minima sorgente (colline/montagne)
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
  for (let r = 0; r < 3; r++) {   // max 3 fiumi per seed (criterio issue #8)
    const src = pickRiverSource(rnd, chosen);
    if (!src) continue;
    chosen.push(src);
    let x = src.x, z = src.z;
    const pts = [{ x, z }];
    let ax = x, az = z, still = 0;   // stall-guard: ancora + contatore step
    let ang = 0;                     // direzione corrente della discesa (rad)
    // direzione iniziale: gradiente macro (verso il mare), fallback est
    {
      const e = 26;
      const gx = baseHeight(x + e, z) - baseHeight(x - e, z);
      const gz = baseHeight(x, z + e) - baseHeight(x, z - e);
      ang = (gx || gz) ? Math.atan2(-gz, -gx) : 0;
    }
    const LOOK = 30;                 // lookahead della discesa (u)
    for (let step = 0; step < 600; step++) {
      if (baseHeight(x, z) < WATER_Y + 0.8) break;
      // discesa con lookahead: 12 direzioni attorno a quella corrente,
      // punteggio = quota a LOOK + inerzia (le svolte costano). Il fiume
      // sceglie la valle più in basso tra quelle raggiungibili: attraversa i
      // valichi tra i crinali ridged invece di impigliarsi in una conca
      // (misurato col gradiente puro: foci a quota 2-7 dopo 500 step).
      let bestScore = Infinity, bestAng = ang;
      const radOut = Math.atan2(z, x);        // direzione radiale uscente: il mare
      for (let k = 0; k < 12; k++) {
        const a = ang + (k - 5.5) * (Math.PI / 6);
        // quota a LOOK + inerzia (le svolte costano) + bias radiale: in quota il
        // gradiente domina e il fiume segue le valli; in pianura (Δquote < 0.5)
        // il bias radiale prevale e accompagna il fiume alla foce invece di
        // farlo vagare all'infinito (misurato: 600 step in pianura senza mare).
        const s = baseHeight(x + Math.cos(a) * LOOK, z + Math.sin(a) * LOOK)
                + Math.abs(a - ang) * 0.3
                + (1 - Math.cos(a - radOut)) * 0.22;
        if (s < bestScore) { bestScore = s; bestAng = a; }
      }
      let da = bestAng - ang;
      if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
      ang += da * 0.55;                             // steering soft: niente svolte a 90°
      const me = Math.sin(step * 0.12 + r * 2.4) * 0.35;   // meandro naturale
      x += Math.cos(ang + me) * 2.2; z += Math.sin(ang + me) * 2.2;
      pts.push({ x, z });
      if (Math.hypot(x, z) > WORLD * 1.05) break;
      if (++still >= 14) {                          // ogni 14 step: ha progredito?
        if (Math.hypot(x - ax, z - az) < 2.5) break;   // conca isolata: fermiamo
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
   fbm + scultura fiume sono hot path: vengono interrogati per ogni cellula/tick:
   cellula/tick: precalcoliamo una griglia bilineare a cell = 6u e un campo
   di distanza minima ai fiumi che nearRiver consulta in O(1). L'umidità viaggia
   sulla stessa griglia (stessa lookup bilineare). */
/* Raggio del campo distanza dai fiumi (RIVER_DIST): entro questo raggio
   riverDistAt restituisce la distanza reale dal fiume (usata dallo steering
   della sete e dalla UI), oltre resta Infinity ("fuori dalla zona d'influenza").
   Prima il campo copriva solo il letto (± RIVER_W+2 ≈ 9u): le celle assetate
   fuori da quella fascia non trovavano mai il fiume e il pannello diceva
   "nessun fiume vicino" anche con un fiume a poche decine di unità.
   Costo: bbox per segmento (2·RIVER_SENSE_R/6)² ≈ 1000 celle, init ~1M op. */
const RIVER_SENSE_R = 90;
const HM_HALF = WORLD * 1.2;          // copertura oltre il bordo del mondo
const HM_CELL = 6.0;
const HM_N = Math.ceil((HM_HALF * 2) / HM_CELL) + 1;
const HMAP = new Float32Array(HM_N * HM_N);
const RIVER_DIST = new Float32Array(HM_N * HM_N);
const MOIST = new Float32Array(HM_N * HM_N);
const SLOPE = new Float32Array(HM_N * HM_N);     // issue #8: |gradiente h|
const SLOPE_T = new Float32Array(HM_N * HM_N);   // buffer per il blur 3×3
/* buildPrecomputed: tre passate.
   A) terreno base + umidità: fbm puro per ogni cella (nessun fiume coinvolto).
   B) contributo fiumi — loop INVERTITO: invece di scansionare tutti i segmenti
      per ogni cella (O(celle×segmenti), ~10^8 bbox check), si scorrono i
      segmenti e si aggiornano solo le celle nel loro raggio (RIVER_DIST entro
      RIVER_SENSE_R = 90u; sculpt del letto solo entro RIVER_W).
      L'ordine di scansione (fiumi in ordine, segmenti in ordine) è lo stesso,
      quindi lo sculpt sequenziale del letto fiume coincide; fuori dal raggio
      RIVER_DIST resta Infinity (nearRiver -> false, steering sete -> null).
   C) campo pendenza da HMAP (dopo lo sculpt dei fiumi) + blur 3×3. */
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
      // bbox delle celle entro RIVER_SENSE_R dal segmento (campo distanza):
      // lo sculpt del letto tocca solo d < RIVER_W, ma la distanza serve anche
      // più lontano per lo steering della sete e per la UI.
      const ix0 = Math.max(0, Math.ceil((Math.min(a.x, b.x) - RIVER_SENSE_R + HM_HALF) / HM_CELL));
      const ix1 = Math.min(HM_N - 1, Math.floor((Math.max(a.x, b.x) + RIVER_SENSE_R + HM_HALF) / HM_CELL));
      const iz0 = Math.max(0, Math.ceil((Math.min(a.z, b.z) - RIVER_SENSE_R + HM_HALF) / HM_CELL));
      const iz1 = Math.min(HM_N - 1, Math.floor((Math.max(a.z, b.z) + RIVER_SENSE_R + HM_HALF) / HM_CELL));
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
  /* Campo pendenza (issue #8): |gradiente| di HMAP con differenza centrale
     (baseline 2 celle = 12u) + un blur 3×3. Il gradiente su griglia 6u è
     rumoroso (ottave alte dell'fbm sotto la risoluzione della griglia:
     aliasing); una passata liscia il campo prima che lo steering (entities.js)
     lo legga: salita rallenta, versati oltre CFG.terrain.steep = ostacolo.
     Il letto dei fiumi è incluso: le sponde fluviali sono ripide e le celle
     le evitano già anche via nearRiver. */
  for (let iz = 0; iz < HM_N; iz++) {
    const iz0 = Math.max(0, iz - 1) * HM_N, iz1 = Math.min(HM_N - 1, iz + 1) * HM_N;
    const gzDiv = (Math.min(HM_N - 1, iz + 1) - Math.max(0, iz - 1)) * HM_CELL;
    const base = iz * HM_N;
    for (let ix = 0; ix < HM_N; ix++) {
      const ix0 = Math.max(0, ix - 1), ix1 = Math.min(HM_N - 1, ix + 1);
      const gx = (HMAP[base + ix1] - HMAP[base + ix0]) / ((ix1 - ix0) * HM_CELL);
      const gz = (HMAP[iz1 + ix] - HMAP[iz0 + ix]) / gzDiv;
      SLOPE[base + ix] = Math.hypot(gx, gz);
    }
  }
  for (let iz = 0; iz < HM_N; iz++) {
    const iz0 = Math.max(0, iz - 1), iz1 = Math.min(HM_N - 1, iz + 1);
    for (let ix = 0; ix < HM_N; ix++) {
      const ix0 = Math.max(0, ix - 1), ix1 = Math.min(HM_N - 1, ix + 1);
      let s = 0;
      for (let jz = iz0; jz <= iz1; jz++)
        for (let jx = ix0; jx <= ix1; jx++) s += SLOPE[jz * HM_N + jx];
      SLOPE_T[iz * HM_N + ix] = s / ((iz1 - iz0 + 1) * (ix1 - ix0 + 1));
    }
  }
  SLOPE.set(SLOPE_T);
}

function bilinear(grid, x, z) {
  const fx = (x + HM_HALF) / HM_CELL, fz = (z + HM_HALF) / HM_CELL;
  const ix = Math.max(0, Math.min(HM_N - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(HM_N - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix)), tz = Math.max(0, Math.min(1, fz - iz));
  const i = iz * HM_N + ix;
  const v00 = grid[i], v10 = grid[i + 1], v01 = grid[i + HM_N], v11 = grid[i + HM_N + 1];
  // RIVER_DIST è Infinity fuori dalla zona d'influenza dei fiumi: un vertice
  // Infinity con peso nullo darebbe Infinity*0 = NaN. I termini a peso nullo
  // (tx/tz esattamente 0 o 1) valgono ±0 sui campi finiti — ometterli è
  // bit-perfetto (sommare 0 è identità IEEE-754) e azzera il NaN sui nodi esatti
  // della griglia (riverDistAt/nearRiver). Stessa associativa delle potenze.
  const ax = 1 - tx, az = 1 - tz;
  let s = 0;
  if (ax > 0 && az > 0) s += v00 * ax * az;
  if (tx > 0 && az > 0) s += v10 * tx * az;
  if (ax > 0 && tz > 0) s += v01 * ax * tz;
  if (tx > 0 && tz > 0) s += v11 * tx * tz;
  return s;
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
   bilineare di nearRiver; Infinity fuori dal raggio RIVER_SENSE_R). Funzione
   pura del seed, headless — usata dallo steering della sete (entity-rules.js)
   e dalla scheda di ispezione del terreno (inspect.js). */
export function riverDistAt(x, z) {
  return bilinear(RIVER_DIST, x, z);
}
/* nearestRiverDist: distanza euclidea ESATTA dalla polilinea fluviale più
   vicina (nessun raggio massimo, Infinity solo se non ci sono fiumi). Pensata
   per la UI (pannello cellula/zona): risponde sempre col numero vero, anche
   oltre il campo RIVER_DIST usato dallo steering. O(segmenti) → chiamata a
   bassa frequenza, mai nel loop di simulazione. */
export function nearestRiverDist(x, z) {
  let best = Infinity;
  for (const pts of rivers) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const d = segDist(x, z, a.x, a.z, b.x, b.z);
      if (d < best) best = d;
    }
  }
  return best;
}

/* heightAt: interpolazione bilineare sull'heightmap precalcolato */
export function heightAt(x, z) {
  return bilinear(HMAP, x, z);
}
/* moistureAt: umidità [0,1] sulla stessa griglia (biomi/risorse) */
export function moistureAt(x, z) {
  return bilinear(MOIST, x, z);
}
/* slopeAt: pendenza |gradiente h| (adimensionale: 0.2 = 20% ≈ 11°) sulla griglia
   precalcolata (issue #8). Lo steering del movimento la usa (entities.js):
   salita = rallenta, versati oltre CFG.terrain.steep = ostacolo (scivolamento
   via OPEN_OFFSETS, come l'acqua). Headless e funzione pura del seed. */
export function slopeAt(x, z) {
  return bilinear(SLOPE, x, z);
}

/* (ri)genera gli stagni: 0-4 conche piatte emerse lontane dai fiumi e dal
   mare, radius 16-26u, dislivello interno < 0.75u. Deterministico dal seed. */
function genPonds(rnd) {
  ponds.length = 0;
  const MAX = 4;
  let tries = 0;
  while (ponds.length < MAX && tries++ < 1600) {
    const x = (rnd() * 2 - 1) * WORLD * 0.62;
    const z = (rnd() * 2 - 1) * WORLD * 0.62;
    const h0 = heightAt(x, z);
    if (h0 < WATER_Y + 1.6 || h0 > 9) continue;
    if (nearRiver(x, z, 14)) continue;
    if (slopeAt(x, z) > 0.075) continue;
    const r = 13 + rnd() * 10;
    let minH = h0, maxH = h0, ok = true;
    for (let k = 0; k < 12 && ok; k++) {
      const a = (k / 12) * Math.PI * 2;
      for (const rr of [r * 0.52, r]) {
        const px = x + Math.cos(a) * rr, pz = z + Math.sin(a) * rr;
        const hh = heightAt(px, pz);
        if (hh < WATER_Y + 0.8 || slopeAt(px, pz) > 0.13 || nearRiver(px, pz, 5)) { ok = false; break; }
        if (hh < minH) minH = hh;
        if (hh > maxH) maxH = hh;
      }
    }
    if (!ok || maxH - minH > 1.25) continue;
    if (ponds.some(p => Math.hypot(p.x - x, p.z - z) < 260)) continue;
    ponds.push({ x, z, r: +r.toFixed(2), h: +((minH + maxH) * 0.5 + 0.10).toFixed(3), minH: +minH.toFixed(3), maxH: +maxH.toFixed(3) });
  }
}

/* (ri)genera le cascate: tratti di fiume con dislivello ripido (finestra di 4
   punti ~9u). Prima passata severa, fallback piu' permissivo se il seed non
   ne trova. Al massimo 6, distanziate >= 100u. */
function genWaterfalls() {
  waterfalls.length = 0;
  const scan = (minDh, minSlope, minDist) => {
    for (const pts of rivers) {
      for (let i = 2; i < pts.length - 4; i++) {
        const a = pts[i], b = pts[i + 4];
        const dh = heightAt(a.x, a.z) - heightAt(b.x, b.z);
        const dist = Math.hypot(b.x - a.x, b.z - a.z) || 1;
        if (dh < minDh || dh / dist < minSlope) continue;
        if (waterfalls.some(w => Math.hypot(w.x - a.x, w.z - a.z) < minDist)) continue;
        const dx = (b.x - a.x) / dist, dz = (b.z - a.z) / dist;
        const slice = pts.slice(Math.max(0, i - 2), Math.min(pts.length, i + 8));
        waterfalls.push({
          x: +a.x.toFixed(2), z: +a.z.toFixed(2), dx: +dx.toFixed(3), dz: +dz.toFixed(3),
          drop: +dh.toFixed(2),
          pts: slice.map(p => ({ x: +p.x.toFixed(2), z: +p.z.toFixed(2) })),
        });
        if (waterfalls.length >= 6) return true;
      }
    }
    return false;
  };
  if (!scan(0.9, 0.13, 100)) scan(0.5, 0.08, 90);
}

/* nearPond: true se il punto e' dentro lo stagno (o entro pad dal bordo). */
export function nearPond(x, z, pad = 0) {
  for (const p of ponds) {
    const dx = x - p.x, dz = z - p.z;
    const rr = p.r + pad;
    if (dx * dx + dz * dz <= rr * rr) return true;
  }
  return false;
}

/* Hook per il client (scene.js, ui-minimap.js, gridinspect.js): invocati dopo
   OGNI (ri)generazione del terreno — il cambio seed ricostruisce mesh/fiumi/
   vegetazione/minimappa/griglia. Piu' ascoltatori (non un solo slot: prima
   l'ultimo registrato sovrascriveva gli altri e la scena restava sul vecchio
   terreno). Il server non li registra (nessuna scena): initTerrain resta puro. */
const _terrainListeners = [];
export function onTerrainChanged(fn) {
  if (typeof fn === 'function' && !_terrainListeners.includes(fn)) _terrainListeners.push(fn);
}

/* initTerrain(seed): (ri)genera il mondo procedurale per quel seed — fiumi +
   griglie precalcolate. Idempotente (stesso seed = nessun rebuild). Chiamata
   da server (avvio/urlSeed/reset/load), host.js (reset/seed) e dal client
   (net.js) quando il seed cambia: il terreno è funzione pura del seed, niente
   persistenza. */
export function initTerrain(seed) {
  const s = (seed >>> 0) || 1;
  if (s === TERRAIN_SEED) return;
  TERRAIN_SEED = s;
  computeMaskScale();
  rivers.length = 0;
  genRivers(localRng((s ^ 0x9e3779b9) | 0));
  buildPrecomputed();
  genPonds(localRng((s ^ 0x70ad5) | 0));
  genWaterfalls();
  for (const fn of _terrainListeners) {
    try { fn(s); } catch (err) { console.error('[terrain] listener fallito:', err); }
  }
}
initTerrain(getSeed());   // al load: mondo del seed corrente (config.js lo ha già risolto)
// Ispezione del terreno (issue #5): dati per la scheda "zona" che il click apre.
// Modulo MODEL: zero dipendenze three.js — gira headless (testato dallo smoke),
// la view (ui.js) si limita a renderizzare. Terreno/umidità/fiumi sono funzioni
// pure del seed (terrain.js); cibo e meteo si leggono dallo stato (ST/foodList):
// nessuna round-trip al server, funziona anche in solo mode e nel single-file.
import { WATER_Y, SEASONS, WORLD, clamp } from './config.js';
import { ST, foodList } from './state.js';
import { heightAt, moistureAt, nearRiver, nearestRiverDist } from './terrain.js';
import { wxFx, inStormCell } from './entities.js';

// Raggio della query cibo: lo stesso della logica gap-filling di spawnFoodOnLand
// (entities.js) — la scheda racconta il cibo "come lo vede" l'ecosistema.
export const INSPECT_FOOD_R = 45;

/* Classificazione quota: stesse fasce della palette del terreno (scene.js:
   sabbia < -0.8, erba < 4, roccia < 7) + livello del mare WATER_Y. */
export function heightClass(h) {
  if (h < WATER_Y) return 'sommersa';
  if (h < -0.8) return 'spiaggia';
  if (h < 4) return 'piana';
  if (h < 7) return 'collina';
  return 'monte';
}

/* Bioma dall'umidità [0,1]: la stessa campo che guida densità degli alberi e
   bias del cibo (spawnFoodOnLand) — etichette qualitative per la scheda. */
export function biomeLabel(m) {
  if (m < 0.35) return 'arido';
  if (m < 0.65) return 'sub-umido';
  return 'umido';
}

/* Cibo locale: conteggio nel raggio r. Si scandisce foodList (NON gridFood):
   in server-mode la gridFood client è stale/assente — reconcileStatic (net.js)
   crea food di render con plain object (niente insert in grid) e i rimossi
   vengono splice-ati senza destroy(). foodList è la verità in entrambe le
   modalità (solo: live; server: reconciliata dagli snapshot). */
export function foodNear(x, z, r = INSPECT_FOOD_R) {
  let n = 0;
  const r2 = r * r;
  for (const f of foodList) {
    if (f.eaten) continue;
    const dx = f.x - x, dz = f.z - z;
    if (dx * dx + dz * dz <= r2) n++;
  }
  return n;
}

/* Etichetta densità cibo (45u): 0 deserti alimentari, come li intende il
   gap-filling di spawnFoodOnLand. */
export function foodLabel(n) {
  if (n === 0) return 'assente';
  if (n < 5) return 'scarso';
  if (n < 15) return 'moderato';
  return 'abbondante';
}

/* zoneInfo(x, z): la scheda completa della zona — headless, deterministica
   dal seed (tranne cibo/meteo/stagione: stato corrente della simulazione).
   La view aggiunge solo le coordinate di rendering e la vegetazione piazzata
   (scene.js: pini/massi sono funzioni del seed ma vivono lato view). */
export function zoneInfo(x, z) {
  const h = heightAt(x, z);
  const m = moistureAt(x, z);
  const season = SEASONS[ST.seasonIdx] || SEASONS[0];
  // #22: effetti meteo localizzati nel punto; senza x/z/r (save vecchi) o per
  // siccità/ondata wxFx torna la tabella globale come prima (test 03b).
  const wx = wxFx(x, z);
  const storm = ST.storm;
  const wxLocal = !!(storm && Number.isFinite(storm.x) && Number.isFinite(storm.z) && Number.isFinite(storm.r));
  const food = foodNear(x, z);
  return {
    x, z,
    h,                                        // quota (WATER_Y = livello del mare)
    water: h < WATER_Y,                       // sommersa (mare/lago/letto fiume)
    depth: Math.max(0, WATER_Y - h),          // profondità relativa (0 sulla terra)
    heightClass: heightClass(h),
    moisture: m,                              // [0,1]
    biome: biomeLabel(m),
    riverDist: nearestRiverDist(x, z),        // distanza esatta dal fiume più vicino (Infinity solo senza fiumi)
    riparian: nearRiver(x, z),                // dentro la banda riparia (letto ±RIVER_W*0.9)
    food,                                     // cibo non mangiato nel raggio INSPECT_FOOD_R
    foodR: INSPECT_FOOD_R,
    foodLabel: foodLabel(food),
    season: season.name,
    seasonFoodMul: season.foodMul,            // moltiplicatore stagionale
    wxFoodMul: wx.food,                       // moltiplicatore meteo locale (1 se sereno/fuori cella)
    foodMul: season.foodMul * wx.food,        // crescita cibo qui e ora
    wxType: storm ? (storm.type || 'storm') : null,
    wxLocal,                                  // #22: evento localizzato su cella {x,z,r}
    wxInCell: storm ? inStormCell(x, z) : false,  // il punto riceve gli effetti meteo attivi
    // memoria climatica (conseguenze durature di pioggia/siccita')
    rainMem: ST.rainMem || 0, droughtMem: ST.droughtMem || 0,
  };
}

/* ---------- modalità griglia d'ispezione (estensione opzionale issue #5) ----------
   Vista debug "giochi a turni": caselle quadrate che colorano il terreno per
   umidità/quota/cibo. La griglia copre [-WORLD, +WORLD] con caselle di
   GRID_CELL u (68×68 = 4624). Le scale di colore sono funzioni PURE (hex):
   testabili headless; il mesh (vertex color per casella) vive in gridinspect.js. */
export const GRID_CELL = 50;
export const GRID_N = Math.round((WORLD * 2) / GRID_CELL);          // 68 caselle per asse
export const GRID_MODES = ['umidita', 'quota', 'cibo'];
export const GRID_LABELS = { umidita: '💧 Umidità', quota: '⛰️ Quota', cibo: '🌿 Cibo' };

/* Quota: le stesse classi della scheda zona (heightClass) → colori discreti
   nel linguaggio della palette del terreno (scene.js: deep/sabbia/erba/roccia). */
export const GRID_QUOTA_COLORS = {
  sommersa: 0x1c4a6e, spiaggia: 0xc9b98a, piana: 0x4f9c46, collina: 0x2e6330, monte: 0x9aa4ae,
};
export function gridColorQuota(h) { return GRID_QUOTA_COLORS[heightClass(h)]; }

/* Umidità [0,1]: tre stop (arido → sub-umido → umido), lerp RGB lineare. */
const MOIST_STOPS = [0xc98f3d, 0x4a9c46, 0x2a6ad0];
export function gridColorMoisture(m) {
  const t = clamp(m, 0, 1) * (MOIST_STOPS.length - 1);
  const i = Math.min(Math.floor(t), MOIST_STOPS.length - 2), f = t - i;
  const a = MOIST_STOPS[i], b = MOIST_STOPS[i + 1];
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * f);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * f);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * f);
  return (r << 16) | (g << 8) | bl;
}

/* Cibo: conteggio ASSOLUTO per casella (50u). La scheda zona usa un raggio
   45u (~6360u²); una casella è ~40% di quell'area → soglie proporzionali
   alle etichette foodLabel (0 / scarso / moderato / abbondante). */
export function gridColorFood(n) {
  if (n === 0) return 0x3a3f45;
  if (n < 3) return 0xb08a3a;
  if (n < 8) return 0x7ac04a;
  return 0x2ee86a;
}

/* Dispatch del colore per modalità (puro: h/m/food arrivano dal chiamante). */
export function gridColor(mode, h, m, food) {
  if (mode === 'quota') return gridColorQuota(h);
  if (mode === 'cibo') return gridColorFood(food);
  return gridColorMoisture(m);
}
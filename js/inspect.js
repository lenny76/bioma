// Ispezione del terreno (issue #5): dati per la scheda "zona" che il click apre.
// Modulo MODEL: zero dipendenze three.js — gira headless (testato dallo smoke),
// la view (ui.js) si limita a renderizzare. Terreno/umidità/fiumi sono funzioni
// pure del seed (terrain.js); cibo e meteo si leggono dallo stato (ST/foodList):
// nessuna round-trip al server, funziona anche in solo mode e nel single-file.
import { WATER_Y, SEASONS } from './config.js';
import { ST, foodList } from './state.js';
import { heightAt, moistureAt, nearRiver, riverDistAt } from './terrain.js';
import { wxFx } from './entities.js';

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
  const wx = wxFx();
  const food = foodNear(x, z);
  return {
    x, z,
    h,                                        // quota (WATER_Y = livello del mare)
    water: h < WATER_Y,                       // sommersa (mare/lago/letto fiume)
    depth: Math.max(0, WATER_Y - h),          // profondità relativa (0 sulla terra)
    heightClass: heightClass(h),
    moisture: m,                              // [0,1]
    biome: biomeLabel(m),
    riverDist: riverDistAt(x, z),             // Infinity = fuori dalla zona d'influenza
    riparian: nearRiver(x, z),                // dentro la banda riparia (letto ±RIVER_W*0.9)
    food,                                     // cibo non mangiato nel raggio INSPECT_FOOD_R
    foodR: INSPECT_FOOD_R,
    foodLabel: foodLabel(food),
    season: season.name,
    seasonFoodMul: season.foodMul,            // moltiplicatore stagionale
    wxFoodMul: wx.food,                       // moltiplicatore meteo attivo (1 se sereno)
    foodMul: season.foodMul * wx.food,        // crescita cibo qui e ora
    wxType: ST.storm ? (ST.storm.type || 'storm') : null,
  };
}
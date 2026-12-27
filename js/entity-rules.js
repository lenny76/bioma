// Regole e piazzamenti delle entità (helper puri/headless): effetti meteo,
// formula di contagio, scelta preda, penalità di salita, ricerca d'acqua,
// spawn sul terreno e scelta del punto per il cibo. Estratti da entities.js
// per tenere il modulo delle classi snello; entities.js li ri-esporta (stessa
// API pubblica). Nessuna dipendenza da classi o da sim.js.
import { WORLD, WATER_Y, CFG, rand, rng, clamp } from './config.js';
import { heightAt, nearRiver, moistureAt, slopeAt, riverDistAt } from './terrain.js';
import { gridPrey, gridFood } from './grid.js';
import { ST, foodList } from './state.js';
import { vegVAt } from './veg.js';

/* effetti del meteo attivo (neutri se sereno). Helper locale: entities.js è
   importato da sim.js, quindi non può importare weatherFx da lì (circolare).
   Esportato anche per inspect.js (scheda ispezione terreno: moltiplicatore cibo).
   WX_CALM condiviso e frozen: i chiamanti sono SOLO-LETTURA (move/tick/
   spawnFoodIfNeeded/inspect) — a cap ~2300 celle × 2 chiamate per tick,
   allocare un oggetto per chiamata con meteo sereno sarebbe pura pressione
   GC (~90k/s); il freeze rende impossibile una mutazione accidentale. */
const WX_CALM = Object.freeze({ food: 1, decay: 1, speed: 1, wind: 0 });
const wxTable = s => CFG.weather.types[s.type] || CFG.weather.types.storm;
/* #22: cella temporalesca localizzata — x,z,r tutti finiti e raggio > 0.
   Senza questi campi (siccità/ondata o save vecchi) l'evento è globale. */
function wxCell(s) {
  return !!s && Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.r) && s.r > 0;
}
/* wxFx(x?, z?): effetti meteo nel punto — SOLO-LETTURA, zero allocazioni.
   - sereno -> WX_CALM;
   - evento globale o senza coordinate -> tabella piena del tipo (compat: lo
     spawn cibo globale e i chiamanti non spaziali restano come prima);
   - cella localizzata con coordinate -> tabella piena dentro il raggio,
     WX_CALM fuori (nessun effetto meteo). */
export function wxFx(x, z) {
  const s = ST.storm;
  if (!s) return WX_CALM;
  if (!Number.isFinite(x) || !Number.isFinite(z)) return wxTable(s);
  if (wxCell(s)) {
    const dx = x - s.x, dz = z - s.z;
    if (dx * dx + dz * dz > s.r * s.r) return WX_CALM;
  }
  return wxTable(s);
}
/* #22: true se il punto riceve gli effetti del meteo attivo (dentro la cella
   localizzata, oppure ovunque per eventi globali / senza coordinate). */
export function inStormCell(x, z) {
  const s = ST.storm;
  if (!s) return false;
  if (!wxCell(s) || !Number.isFinite(x) || !Number.isFinite(z)) return true;
  const dx = x - s.x, dz = z - s.z;
  return dx * dx + dz * dz <= s.r * s.r;
}

/* Probabilità per-tick di infettare un vicino sano con resistenza res (issue #6):
   infectChance × (1 − res). res=0 → infezione base; res=clamp.res → −90%.
   Esportata per i test (formula deterministica) e per sim.js (epicentro focolaio). */
export function infectChanceFor(res) {
  return CFG.disease.infectChance * (1 - (Number.isFinite(res) ? res : 0));
}

/* Scelta della preda da parte del predatore (branchio): score = distanza +
   vizini × predExpose − bonus quota (issue #8) — il centro denso del branco è
   "costoso", il predatore sceglie i margini/ritardatari; il prey SOTTO il
   predatore costa meno (il brute in discesa è più facile). Esportata per i
   test headless (deterministica: nessuna RNG, solo stato delle griglie). */
export function pickPredTarget(pred) {
  const S = pred.t.sense;
  const T = CFG.terrain;
  const hP = heightAt(pred.x, pred.z);          // quota del predatore (una volta)
  // aggressivita': i predatori aggressivi attaccano anche il centro del branco
  // (costo dei vicini ridotto), i timidi restano sui margini
  const agg = pred.t && Number.isFinite(pred.t.agg) ? pred.t.agg : 1;
  const expose = CFG.herd.predExpose * Math.max(0.3, 1 - (agg - 1) * CFG.behavior.aggExpose);
  let best = Infinity, bestD = 0, tgt = null;
  gridPrey.query(pred.x, pred.z, S, p => {
    if (p.dead) return;
    const d = Math.hypot(p.x - pred.x, p.z - pred.z);
    // vantaggio dell'alta quota: dislivello predatore−prey (solo se il prey è
    // più in basso), cap per non dominare la distanza a lunga gittata.
    const dh = clamp(hP - heightAt(p.x, p.z), 0, T.predElevCap);
    const score = d + (p.nbr || 1) * expose - dh * T.predElev;
    if (score < best) { best = score; bestD = d; tgt = p; }
  });
  return bestD < S ? tgt : null;
}

/* issue #8 — penalità di salita: gradiente lungo la rotta (differenza in avanti
   su baseline SLOPE_E = 12u, la stessa scala della griglia SLOPE di terrain.js).
   In salita la velocità cala linearmente (upSlopeK), mai sotto upSlopeFloor;
   in discesa/piano = 1. Funzione pura di (x, z, heading): esportata per i test
   headless e usata da move() (moltiplica speed, come gli altri mul). */
const SLOPE_E = 12;
export function slopeSpeedMul(x, z, heading) {
  const T = CFG.terrain;
  const dh = heightAt(x + Math.cos(heading) * SLOPE_E, z + Math.sin(heading) * SLOPE_E) - heightAt(x, z);
  if (dh <= 0) return 1;
  return Math.max(T.upSlopeFloor, 1 - T.upSlopeK * (dh / SLOPE_E));
}

/* issue #11 — ricerca d'acqua: direzione verso il fiume più vicino = gradiente
   DECRESCENTE di riverDistAt (differenze centrali su baseline e, 4 lookup).
   Guardie: centro fuori dalla zona d'influenza dei fiumi (Infinity/NaN) →
   null (niente steering, vagolamento); campioni non finiti → proxy "lontano"
   (FAR): la distanza vera oltre la zona è comunque maggiore, così la
   direzione del gradiente resta quella giusta (verso il fiume) invece di
   annullarsi al bordo della zona. Gradiente degenere → null. Funzione pura
   del seed, headless — testata come slopeSpeedMul, usata da move(). */
const SEEK_FAR = 1e4;
export function waterSeekDir(x, z, e) {
  const d0 = riverDistAt(x, z);
  if (!isFinite(d0)) return null;                 // fuori zona d'influenza: vagolamento
  const g = d => (isFinite(d) ? d : SEEK_FAR);    // proxy: oltre la zona = "lontanissimo"
  const gx = g(riverDistAt(x + e, z)) - g(riverDistAt(x - e, z));
  const gz = g(riverDistAt(x, z + e)) - g(riverDistAt(x, z - e));
  const gl = Math.hypot(gx, gz);
  if (gl <= 1e-4) return null;                    // gradiente nullo: nessuna direzione
  return { x: -gx / gl, z: -gz / gl };            // verso la distanza MINORE (il fiume)
}

/* ---------- spawn / seed ---------- */
/* issue #8: nessun spawn su versati (spawnSlopeMax < soglia ostacolo steep):
   le celle non nascono impigliate sulle montagne — attraversano i valichi. */
export function spawnOnLand() {
  for (let i = 0; i < 40; i++) {
    const x = rand(-WORLD * 0.9, WORLD * 0.9), z = rand(-WORLD * 0.9, WORLD * 0.9);
    if (nearRiver(x, z, 15)) continue;
    if (heightAt(x, z) < WATER_Y + 1) continue;
    if (slopeAt(x, z) > CFG.terrain.spawnSlopeMax) continue;
    return { x, z };
  }
  // fallback: griglia di ricerca (stessa logica di spawnFoodOnLand)
  for (let x = -WORLD * 0.9; x <= WORLD * 0.9; x += 25) {
    for (let z = -WORLD * 0.9; z <= WORLD * 0.9; z += 25) {
      if (!nearRiver(x, z, 15) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
    }
  }
  return { x: 0, z: 0 };
}
/* Spawn ancorato al cibo: le immigrazioni (prede) appaiono accanto a un nutriente
   invece che in un punto casuale — così chi rientra mangia subito e la
   popolazione cresce davvero, invece di morire in una zona già pascolata (che
   tiene il respawn inchiodato al floor). Fallback a spawnOnLand se non c'è cibo. */
export function spawnNearFood() {
  if (foodList.length > 0) {
    const f = foodList[(rng() * foodList.length) | 0];
    // Validazione terra: l'offset ±10 può cadere in acqua (l'isola è ~87% mare e il
    // cibo si concentra lungo la costa) — una preda spawnata in acqua non esce, resta
    // impigliata e muore di fame (misurato: inWater 10/18 al floor, prey=18 stuck).
    // Riprova pochi offset; fallback alla posizione del cibo (che è su terra).
    for (let i = 0; i < 8; i++) {
      const x = f.x + rand(-10, 10), z = f.z + rand(-10, 10);
      if (!nearRiver(x, z, 2) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
    }
    return { x: f.x, z: f.z };
  }
  return spawnOnLand();
}
/* Cibo d'emergenza (Sfida issue #15): deposito di cibo ACCANTO a una cellula
   (il branco) — intervento mirato, diverso dalla pioggia casuale (comando
   'food' di host.js). Validazione terra come spawnNearFood: l'offset ±radius
   può cadere in acqua (ritenta; fallback la posizione della cellula, su terra). */
export function spawnNearCell(c, radius = 10) {
  for (let i = 0; i < 8; i++) {
    const x = c.x + rand(-radius, radius), z = c.z + rand(-radius, radius);
    if (!nearRiver(x, z, 2) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
  }
  return { x: c.x, z: c.z };
}
/* Analizza un punto per lo spawn del cibo: { local, veg, score }. score =
   gap-filling (meno cibo locale = meglio) − umidità − vegetazione viva (bias
   vegFood: i nutrienti seguono la vegetazione — tra i gap vuoti si preferisce
   quello più verde). Più basso = migliore. Estratta ed esportata per i test
   (smoke 4h): il bias è misurabile a parità di punto (Δ score = vegFood × Δv,
   umidità e cibo locali invariati). */
export function foodSpotInfo(x, z) {
  let local = 0;
  gridFood.query(x, z, 45, f => { if (!f.eaten) local++; });
  const veg = vegVAt(x, z);
  return { local, veg, score: local - 2 * moistureAt(x, z) - CFG.eco.vegFood * veg };
}
export function spawnFoodOnLand() {
  /* Copertura uniforme (fix Allee): il cibo si deposita dove c'è MENO cibo
    (gap-filling), con un leggero tie-break verso le zone umide. Senza questo il
    overgrazing del boom delle prede "congela" deserti alimentari quando il cap
    blocca lo spawn: al calare della densità le prede non foraggiano più e il
    sistema resta inchiodato al floor di respawn (effetto Allee). Il bias di
    umidità resta ma come preferenza, non come filtro che crea deserti. */
  let best = null, bestScore = Infinity;
  for (let i = 0; i < 40; i++) {
    const x = rand(-WORLD * 0.9, WORLD * 0.9), z = rand(-WORLD * 0.9, WORLD * 0.9);
    if (nearRiver(x, z, 15)) continue;
    if (heightAt(x, z) < WATER_Y + 1) continue;
    if (slopeAt(x, z) > CFG.terrain.spawnSlopeMax) continue;   // issue #8: niente cibo su versati
    const s = foodSpotInfo(x, z);
    if (s.score < bestScore) { bestScore = s.score; best = { x, z }; }
    // L'early-exit resta solo sul gap IDEALE (vuoto + verde); nei mondi
    // pascolati si campiona l'intero budget di prove per il gap più vitalizzato.
    if (s.local === 0 && s.veg >= CFG.eco.overgrazedAt) break;
  }
  if (best) return best;
  // fallback deterministico: scansiona una griglia grossolana e prende il primo
  // punto valido (raro; la griglia trova terra se esiste)
  for (let x = -WORLD * 0.9; x <= WORLD * 0.9; x += 25) {
    for (let z = -WORLD * 0.9; z <= WORLD * 0.9; z += 25) {
      if (!nearRiver(x, z, 15) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
    }
  }
  return { x: 0, z: 0 };
}

// Costanti globali e helper condivisi da tutti i moduli
export const WORLD = 170;
export const WATER_Y = -2.2;
export const DAY_LEN = 80;        // secondi simulati per un giorno completo
export const SEASON_LEN = 70;     // secondi per stagione (anno = 280s)
export const RIVER_W = 7;         // semi-larghezza del fiume scolpito nel terreno
export const MAX_PREY = 130, MAX_PRED = 5, MAX_DEC = 12;
export const CFG = {
  foodPerSec: 7, maxFood: 170,
  startEnergyPrey: 90, startEnergyPred: 100, startEnergyDec: 70,
  decayPrey: 2.0, decayPred: 3.2, decayDec: 1.2,
  predCooldown: 14,  // secondi minimi tra una divisione e la successiva (predatori)
  predSplitEnergy: 300,   // energia necessaria a un predatore per dividersi (vs 150 prede)
  foodEnergy: 50, preyEnergy: 40, carcassEnergy: 50,   // MAJOR-5: preyEnergy 80->50 (predatori non dominanti)
  splitEnergy: 150, decSplit: 120,
  stormSeason: 1,                 // estate
  stormChance: 0.03,              // prob. per secondo in estate
  stormMin: 15, stormMax: 30,     // durata in secondi
  // respawn / immigrazioni (sim.js)
  respawnPreyBelow: 18, respawnPreyRate: 1.2,   // soglia prede e rate/s
  respawnDecBelow: 4, respawnDecRate: 0.5,      // soglia decompositori e rate/s
  // carcasse (entities.js)
  maxCarcasses: 30, carcassLife: 25, carcassToFoodChance: 0.5,
  // movimento / fuga (entities.js move)
  fleeSenseBonus: 12,             // senso extra con cui le prede notano i predatori (MAJOR-5: 6->12)
  fleeWeight: 1.8, fleeBlend: 1.2, fleePanic: 0.7, // forza fuga e panic max = 1 + fleePanic (MAJOR-5 iter: 0.5->0.7)
  headingJitter: 0.25,            // rumore di direzione per tick
  lowEnergySpeed: 60, lowEnergySpeedMul: 0.8,     // prede lente se affamate
  stormSpeedMul: 0.6, stormWindPush: 0.6,         // maltempo
  worldBounce: 0.95,              // frazione di WORLD oltre cui rimbalza
};
export const SEASONS = [
  { name: '🌸 Primavera', grass: 0x4f9c46, grass2: 0x3d8a3a, rock: 0x5d6670, snow: 0xdfe8ee, leaf: 0x3f8f42, foodMul: 1.0,  speedMul: 1.0,  decayMul: 1.0 },
  { name: '☀️ Estate',    grass: 0x2e6330, grass2: 0x275427, rock: 0x5d6670, snow: 0xdfe8ee, leaf: 0x2f7a3a, foodMul: 1.0,  speedMul: 1.0,  decayMul: 1.0 },
  { name: '🍂 Autunno',   grass: 0xa8642a, grass2: 0x8a4f22, rock: 0x5d6670, snow: 0xdfe8ee, leaf: 0xb0652a, foodMul: 1.25, speedMul: 0.95, decayMul: 1.0 },
  { name: '❄️ Inverno',   grass: 0xdde8ee, grass2: 0xc8d6de, rock: 0x9aa4ae, snow: 0xeef4f8, leaf: 0xd8e4ea, foodMul: 0.3,  speedMul: 0.8,  decayMul: 1.25 },
];

/* ---------- RNG deterministico (mulberry32, stato serializzabile) ---------- */
let _seed = 1, _state = 1;
export function setSeed(s) {
  _seed = (s >>> 0) || 1;
  _state = _seed;                   // nuova run: il flusso riparte dal seed
  try { localStorage.setItem('biomaSeed', String(_seed)); } catch {}
}
export function getSeed() { return _seed; }
/* Stato interno del flusso: un solo intero, serializzabile nel save
   per riprendere la simulazione esatta dov'era stata interrotta (vedi persistence.js). */
export function getRngState() { return _state; }
export function setRngState(v) { _state = (v | 0) || 1; }
export function rng() {
  // mulberry: lo stato è a livello di modulo (prima era in closure)
  _state |= 0; _state = (_state + 0x6D2B79F5) | 0;
  let t = Math.imul(_state ^ (_state >>> 15), 1 | _state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
// Seed iniziale: da URL (?seed=123, condivisibile) > localStorage > random.
// urlSeed() e pura (nessun DOM): cosi i test la esercitano headless.
export function urlSeed(href) {
  try {
    const m = String(href || '').match(/[?&]seed=(\d+)/);
    const v = m ? parseInt(m[1], 10) : 0;
    return (Number.isInteger(v) && v >= 1 && v <= 0xffffffff) ? v >>> 0 : 0;
  } catch { return 0; }
}
{
  let s = 0;
  try { s = urlSeed(typeof location !== 'undefined' ? location.href : ''); } catch {}
  if (!s) {
    try { s = parseInt(localStorage.getItem('biomaSeed'), 10) || 0; } catch {}
  }
  if (!s) s = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
  setSeed(s);
}
export const rand = (a, b) => a + rng() * (b - a);
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const $ = id => document.getElementById(id);

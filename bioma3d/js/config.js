// Costanti globali e helper condivisi da tutti i moduli
export const WORLD = 170;
export const WATER_Y = -2.2;
export const DAY_LEN = 80;        // secondi simulati per un giorno completo
export const SEASON_LEN = 70;     // secondi per stagione (anno = 280s)
export const RIVER_W = 7;         // semi-larghezza del fiume scolpito nel terreno
export const MAX_PREY = 130, MAX_PRED = 18, MAX_DEC = 12;
export const CFG = {
  foodPerSec: 7, maxFood: 170,
  startEnergyPrey: 90, startEnergyPred: 100, startEnergyDec: 70,
  decayPrey: 2.0, decayPred: 2.0, decayDec: 1.2,
  foodEnergy: 50, preyEnergy: 80, carcassEnergy: 50,
  splitEnergy: 150, decSplit: 120,
  stormSeason: 1,                 // estate
  stormChance: 0.03,              // prob. per secondo in estate
  stormMin: 15, stormMax: 30,     // durata in secondi
};
export const SEASONS = [
  { name: '🌸 Primavera', grass: 0x4f9c46, grass2: 0x3d8a3a, rock: 0x5d6670, snow: 0xdfe8ee, leaf: 0x3f8f42, foodMul: 1.0,  speedMul: 1.0,  decayMul: 1.0 },
  { name: '☀️ Estate',    grass: 0x2e6330, grass2: 0x275427, rock: 0x5d6670, snow: 0xdfe8ee, leaf: 0x2f7a3a, foodMul: 1.0,  speedMul: 1.0,  decayMul: 1.0 },
  { name: '🍂 Autunno',   grass: 0xa8642a, grass2: 0x8a4f22, rock: 0x5d6670, snow: 0xdfe8ee, leaf: 0xb0652a, foodMul: 1.25, speedMul: 0.95, decayMul: 1.0 },
  { name: '❄️ Inverno',   grass: 0xdde8ee, grass2: 0xc8d6de, rock: 0x9aa4ae, snow: 0xeef4f8, leaf: 0xd8e4ea, foodMul: 0.3,  speedMul: 0.8,  decayMul: 1.25 },
];

export const rand = (a, b) => a + Math.random() * (b - a);
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const $ = id => document.getElementById(id);

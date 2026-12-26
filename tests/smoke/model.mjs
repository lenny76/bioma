// Moduli del modello caricati una sola volta e condivisi tra le sezioni smoke.
// Importato per la prima volta dalla sezione 3 (dopo i test puri di grid/config).
import { imp } from './env.mjs';

export const { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } = await imp('js/state.js');
export const { gridPrey, gridPred, gridFood, gridCarc } = await imp('js/grid.js');
export const {
  Cell, Food, Carcass, seed, spawnFoodIfNeeded, clearWorld, infectChanceFor,
  spawnOnLand, updateCarcasses, pickPredTarget, waterSeekDir, spawnFoodOnLand,
  foodSpotInfo, slopeSpeedMul,
} = await imp('js/entities.js');
export const {
  sim, resetSim, updateAverages, startStorm, startFire, startOutbreak, updateSeason,
} = await imp('js/sim.js');
export const { fxQueue } = await imp('js/fx.js');
export const veg = await imp('js/veg.js');
export const chron = await imp('js/chronicle.js');
export const pers = await imp('js/persistence.js');
export const { saveState: saveHandling, loadState: loadHandling } = pers;

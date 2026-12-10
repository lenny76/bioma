// Logica di simulazione: tempo, tempeste, cellule, migrazioni
import { CFG, rand, TAU } from './config.js';
import { ST, preyCells, predCells, decCells, foodList, carcasses } from './state.js';
import { spawnFoodIfNeeded, updateCarcasses, updateFlashes, dropCarcass, spawnOnLand, Cell } from './entities.js';
import { applySeasons, applyDayNight } from './scene.js';

export function startStorm() {
  if (ST.storm) return;
  ST.storm = { t: 0, dur: rand(CFG.stormMin, CFG.stormMax), wind: rand(0, TAU) };
  ST.storms++;
}
function updateStorm(dt) {
  const s = ST.storm;
  if (s) {
    s.t += dt;
    s.wind += dt * 0.3;
    if (s.t >= s.dur) ST.storm = null;
  } else if (ST.seasonIdx === CFG.stormSeason) {
    if (Math.random() < CFG.stormChance * dt) startStorm();
  }
}

export function sim(dt) {
  ST.simT += dt;
  updateStorm(dt);
  spawnFoodIfNeeded(dt);
  for (const f of foodList) f.update(dt);
  updateCarcasses(dt);

  const allPrey = preyCells.slice();
  for (let i = preyCells.length - 1; i >= 0; i--) {
    const c = preyCells[i];
    c.tick(dt, allPrey);
    if (c.dead) { dropCarcass(c); c.destroy(); preyCells.splice(i, 1); }
  }
  for (let i = predCells.length - 1; i >= 0; i--) {
    const c = predCells[i];
    c.tick(dt, allPrey);
    if (c.dead) { dropCarcass(c); c.destroy(); predCells.splice(i, 1); }
  }
  for (let i = decCells.length - 1; i >= 0; i--) {
    const c = decCells[i];
    c.tick(dt, allPrey);
    if (c.dead) { c.destroy(); decCells.splice(i, 1); }
  }
  updateFlashes(dt);

  if (preyCells.length < 18 && Math.random() < dt * 1.2) {
    const p = spawnOnLand();
    preyCells.push(new Cell(p.x, p.z, 'prey'));
  }
  if (decCells.length < 4 && Math.random() < dt * 0.5 && carcasses.length > 0) {
    const p = spawnOnLand();
    decCells.push(new Cell(p.x, p.z, 'dec'));
  }
  applySeasons();
  applyDayNight();
}

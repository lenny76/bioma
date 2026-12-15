// Terreno: heightmap procedurale (fbm) + scultura dei fiumi
import { WORLD, WATER_Y, RIVER_W, rand, clamp } from './config.js';

export function fbm(x, z) {
  let v = 0, amp = 1, freq = 0.014;
  for (let o = 0; o < 5; o++) {
    v += amp * 0.5 * (
      Math.sin(x * freq + o * 17.3) * Math.cos(z * freq * 1.31 - o * 9.1) +
      Math.sin((x + z) * freq * 0.73 + o * 5.7)
    );
    amp *= 0.55; freq *= 2.13;
  }
  return v;
}
export function baseHeight(x, z) {
  const d = Math.hypot(x, z) / WORLD;
  const edge = clamp(1 - d * d * 1.15, 0, 1);
  return fbm(x, z) * edge - (1 - edge) * 8;
}

/* genero i fiumi scorrendo in discesa dalla montagna */
export const rivers = [];
export function genRivers() {
  for (let r = 0; r < 3; r++) {
    let x = 0, z = 0, tries = 0;
    do { x = rand(-WORLD * 0.8, WORLD * 0.8); z = rand(-WORLD * 0.8, WORLD * 0.8); tries++; }
    while (baseHeight(x, z) < 3 && tries < 300);
    if (tries >= 300) continue;
    const pts = [{ x, z }];
    for (let step = 0; step < 400; step++) {
      if (baseHeight(x, z) < WATER_Y + 0.8) break;
      const e = 1.0;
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
    }
    if (pts.length < 25) continue;
    for (let s = 0; s < 2; s++) {
      for (let i = 1; i < pts.length - 1; i++) {
        pts[i].x = (pts[i-1].x + pts[i].x * 2 + pts[i+1].x) / 4;
        pts[i].z = (pts[i-1].z + pts[i].z * 2 + pts[i+1].z) / 4;
      }
    }
    rivers.push(pts);
  }
}
genRivers();

/* -------- heightmap precalcolata + distanza min dai fiumi --------
   fbm + scultura fiume sono calmi(_HOT_SPOT) e vengono interrogati per ogni
   cellula/tick: precalcoliamo una griglia bilineare a cell = 0.5u e un campo
   di distanza minima ai fiumi (cell = 1u) che nearRiver consulta in O(1). */
const HM_HALF = WORLD * 1.2;          // copertura oltre il bordo del mondo
const HM_CELL = 6.0;
const HM_N = Math.ceil((HM_HALF * 2) / HM_CELL) + 1;
const HMAP = new Float32Array(HM_N * HM_N);
const RIVER_DIST = new Float32Array(HM_N * HM_N);
function rawHeightAt(x, z) {
  let h = baseHeight(x, z);
  for (const pts of rivers) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i+1];
      const d = segDist(x, z, a.x, a.z, b.x, b.z);
      if (d < RIVER_W) {
        const bed = Math.min(baseHeight(a.x, a.z), baseHeight(b.x, b.z)) - 1.2;
        const t = d / RIVER_W;
        h = bed + (h - bed) * t * t;
      }
    }
  }
  return h;
}
function rawRiverDist(x, z) {
  let best = Infinity;
  for (const pts of rivers) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i+1];
      if (x < Math.min(a.x, b.x) - RIVER_W - 2 || x > Math.max(a.x, b.x) + RIVER_W + 2) continue;
      if (z < Math.min(a.z, b.z) - RIVER_W - 2 || z > Math.max(a.z, b.z) + RIVER_W + 2) continue;
      const d = segDist(x, z, a.x, a.z, b.x, b.z);
      if (d < best) best = d;
    }
  }
  return best;
}
function buildPrecomputed() {
  for (let iz = 0; iz < HM_N; iz++) {
    const z = -HM_HALF + iz * HM_CELL;
    for (let ix = 0; ix < HM_N; ix++) {
      const x = -HM_HALF + ix * HM_CELL;
      HMAP[iz * HM_N + ix] = rawHeightAt(x, z);
      RIVER_DIST[iz * HM_N + ix] = rawRiverDist(x, z);
    }
  }
}
buildPrecomputed();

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

/* heightAt: interpolazione bilineare sull'heightmap precalcolato */
export function heightAt(x, z) {
  return bilinear(HMAP, x, z);
}

// Modalità griglia d'ispezione (issue #5, estensione opzionale): overlay di
// caselle colorate per umidità/quota/cibo — vista debug dell'ambiente.
// Browser-only (three.js): UN mesh unico con vertex color (1 draw call); ogni
// casella segue il terreno (heightAt per vertice + LIFT), i vuoti tra caselle
// (GAP) formano le linee della griglia. I dati statici (quota/umidità) si
// rigenerano al cambio seed (onTerrainChanged); il cibo si riconta mentre la
// modalità cibo è attiva (la simulazione lo fa cambiare).
// Le scale di colore sono pure (inspect.js) → testate headless dallo smoke.
import * as THREE from 'three';
import { WORLD } from './config.js';
import { heightAt, moistureAt, onTerrainChanged } from './terrain.js';
import { foodList } from './state.js';
import { GRID_CELL, GRID_N, GRID_MODES, gridColor } from './inspect.js';
import { scene, meshHeightAt } from './scene.js';

const SUB = 4;        // suddivisioni per lato casella (5×5 vertici, passo ~11u: segue il mesh 17u)
const GAP = 0.9;      // la casella copre il 90% della cella → i vuoti sono le linee della griglia
const LIFT = 0.9;     // margine sopra il terreno: niente z-fighting né caselle sotto il mesh
const PAD = 5;        // max locale (±5u): il vertice sta sopra le creste tra un campione e l'altro

let mesh = null;      // creata al primo accensione (lazy: zero costo a regime normale)
let mode = -1;        // -1 = off; 0..2 = indice in GRID_MODES
let geo = null;       // geometria corrente (ricostruita quando cambia il seed)
let cells = null;     // per casella: {x, z, h, m, food} — h/m statici per seed, food dinamico

/* dati delle caselle: centro + quota/umidità del terreno (pure dal seed) */
function buildCells() {
  cells = new Array(GRID_N * GRID_N);
  for (let iz = 0; iz < GRID_N; iz++) for (let ix = 0; ix < GRID_N; ix++) {
    const x = -WORLD + (ix + 0.5) * GRID_CELL;
    const z = -WORLD + (iz + 0.5) * GRID_CELL;
    cells[iz * GRID_N + ix] = { x, z, h: heightAt(x, z), m: moistureAt(x, z), food: 0 };
  }
}

/* conteggio cibo per casella: scan di foodList (NON gridFood — stale in
   server-mode, vedi inspect.js:foodNear). O(foodList), puntuale. */
function countFood() {
  for (const c of cells) c.food = 0;
  for (const f of foodList) {
    if (f.eaten) continue;
    const ix = Math.floor((f.x + WORLD) / GRID_CELL);
    const iz = Math.floor((f.z + WORLD) / GRID_CELL);
    if (ix < 0 || ix >= GRID_N || iz < 0 || iz >= GRID_N) continue;
    cells[iz * GRID_N + ix].food++;
  }
}

/* geometria: per ogni casella un piano SUB×SUB con i vertici sul terreno.
   Indici statici (la topologia non cambia mai): solo position cambia al seed. */
function buildGeometry() {
  const V = SUB + 1, per = V * V;
  const nCells = GRID_N * GRID_N;
  const pos = new Float32Array(nCells * per * 3);
  const col = new Float32Array(nCells * per * 3);
  const idx = [];
  const half = GRID_CELL * GAP * 0.5;
  for (let i = 0; i < nCells; i++) {
    const c = cells[i];
    for (let v = 0; v < per; v++) {
      const vx = c.x - half + (v % V) * (2 * half / SUB);
      const vz = c.z - half + Math.floor(v / V) * (2 * half / SUB);
      const o = (i * per + v) * 3;
      // quota = massimo del mesh renderizzato nel vicinato: i triangoli della
      // casella (passo 11u) coprono quelli del terreno (17u) senza affondare
      // nelle colline/montagne (prima intere zone di griglia restavano coperte).
      let gy = meshHeightAt(vx, vz);
      gy = Math.max(gy, meshHeightAt(vx + PAD, vz), meshHeightAt(vx - PAD, vz),
        meshHeightAt(vx, vz + PAD), meshHeightAt(vx, vz - PAD));
      pos[o] = vx; pos[o + 1] = gy + LIFT; pos[o + 2] = vz;
    }
    const b = i * per;
    for (let r = 0; r < SUB; r++) for (let q = 0; q < SUB; q++) {
      const a = b + r * V + q;
      idx.push(a, a + V, a + 1, a + 1, a + V, a + V + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/* ricolora tutte le caselle per la modalità attiva (cibo: riconta prima) */
const tmpC = new THREE.Color();
function refreshColors() {
  if (!geo || mode < 0) return;
  const m = GRID_MODES[mode];
  if (m === 'cibo') countFood();
  const col = geo.attributes.color;
  const per = (SUB + 1) * (SUB + 1);
  for (let i = 0; i < GRID_N * GRID_N; i++) {
    const c = cells[i];
    tmpC.setHex(gridColor(m, c.h, c.m, c.food));
    for (let v = 0; v < per; v++) col.setXYZ(i * per + v, tmpC.r, tmpC.g, tmpC.b);
  }
  col.needsUpdate = true;
}

function ensureMesh() {
  if (mesh) return;
  mesh = new THREE.Mesh(buildGeometry(), new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.62,
    depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.visible = false;
  mesh.renderOrder = 2;          // sopra il terreno (depthTest resta: le colline nascondono le caselle dietro)
  mesh.frustumCulled = false;    // span mondiale: il bounding sphere è la scena intera
  geo = mesh.geometry;
  scene.add(mesh);
}

/* ciclo modalità: off → umidità → quota → cibo → off. Ritorna la modalità
   attiva (nome) o null se spenta. La view (ui.js) sincronizza bottone/legenda. */
export function gridCycle() {
  mode += 1;
  if (mode >= GRID_MODES.length) mode = -1;
  if (mode < 0) {
    if (mesh) mesh.visible = false;
    return null;
  }
  if (!cells) buildCells();      // le celle servono alla geometria del mesh
  ensureMesh();
  refreshColors();
  mesh.visible = true;
  return GRID_MODES[mode];
}

/* update del loop: la modalità cibo segue la simulazione (~1.2/s) */
let foodAcc = 0;
export function gridInspectUpdate(dt) {
  if (mode < 0 || GRID_MODES[mode] !== 'cibo') return;
  foodAcc += dt;
  if (foodAcc < 0.8) return;
  foodAcc = 0;
  refreshColors();
}

/* cambio seed: dati + geometria nuovo mondo (la modalità resta com'è) */
onTerrainChanged(() => {
  buildCells();
  if (geo) {
    geo.dispose();
    geo = buildGeometry();
    if (mesh) mesh.geometry = geo;
    refreshColors();
  }
});

/* hook di debug per gli harness visivi (temp/check-issue5-grid.mjs) */
export function gridDebug() {
  return {
    mode,
    modeName: mode < 0 ? null : GRID_MODES[mode],
    visible: !!(mesh && mesh.visible),
    vertices: geo ? geo.attributes.position.count : 0,
    cells: GRID_N * GRID_N,
  };
}
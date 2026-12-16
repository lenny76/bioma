// View: tutto il rendering (three.js). Il modello (entities.js) resta headless.
// Ogni frame, syncViews(dt):
//   - drena la coda fx degli eventi visivi (flash burst)
//   - crea le view mancanti delle entità vive (cellule, cibo, carcasse)
//   - anima/aggiorna posizione, uniforms, scale
//   - rimuove ed effettua il dispose delle view di entità morte/scomparse
// Geometrie/materiali condivisi (mai disposed): nucleus/membrane/spike/food/carcass/flash.
// Per-entità (disposed al destroy): materiale nucleo e membrana per-cellula, materiale carcassa.
import * as THREE from 'three';
import { CFG, TAU, clamp, rand } from './config.js';
import { worldGroup, membraneMaterial } from './scene.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from './state.js';
import { fxQueue } from './fx.js';
import { heightAt } from './terrain.js';

/* ---------- risorse condivise ---------- */
const nucleusGeo = new THREE.SphereGeometry(1, 20, 20);
const membraneGeo = new THREE.SphereGeometry(1, 24, 24);
const spikeGeo = new THREE.ConeGeometry(1, 1, 5);
const foodGeo = new THREE.IcosahedronGeometry(0.55, 0);
const carcassGeo = new THREE.IcosahedronGeometry(0.7, 0);
const flashGeo = new THREE.SphereGeometry(0.25, 6, 6);
const spikeMat = new THREE.MeshStandardMaterial({ color: 0xff5d8f, emissive: 0x99223f, emissiveIntensity: 0.8 });
const foodMat = new THREE.MeshStandardMaterial({ color: 0x4dff9a, emissive: 0x2fbf6a, emissiveIntensity: 1.4, roughness: 0.3 });
const WHITE = new THREE.Color(0xffffff);          // per il tint della membrana (vedi ensureCellView)

/* Cibo: un solo InstancedMesh (fino a maxFood istanze) invece di N mesh singole:
   ~1700 draw call -> 1. Le variazioni per-food (pulsazione/rotazione) sono derivate
   da un phase stabile (id) + clock di view, senza stato per-food né viewMap. */
const foodInst = new THREE.InstancedMesh(foodGeo, foodMat, CFG.maxFood);
foodInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
foodInst.count = 0;
foodInst.frustumCulled = false;   // istanze sparse su tutto il mondo: niente culling sul bounding sphere
worldGroup.add(foodInst);
const foodDummy = new THREE.Object3D();
let viewT = 0;                    // clock di view (pulsazione/rotazione cibo)

/* ---------- stati interni ---------- */
const viewMap = new Map();      // entità -> handle view
let flashes = [];               // gruppi flash attivi
const flashPool = [];           // gruppi flash riciclati

function ensureCellView(cell) {
  let h = viewMap.get(cell);
  if (h) return h;
  const hue = cell.t.hue;
  const col = new THREE.Color().setHSL(hue / 360, 0.85, 0.6);
  const group = new THREE.Group();
  group.userData.cell = cell;   // il click (ui.js) risale i genitori per trovare la cellula
  const effN = clamp((cell.t.eff - 0.5) / 2, 0, 1);
  const nucleus = new THREE.Mesh(nucleusGeo, new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.6 + effN * 1.0, roughness: 0.3 }));
  nucleus.scale.setScalar(cell.r * 0.45);
  nucleus.castShadow = true;
  group.add(nucleus);
  const membrane = new THREE.Mesh(membraneGeo, membraneMaterial(col.clone().lerp(WHITE, 0.2), cell.isPred ? 0.75 : cell.isScav ? 0.68 : cell.isDec ? 0.6 : 0.55));
  membrane.scale.setScalar(cell.r);
  group.add(membrane);
  // range对齐 al mondo ×2 (speed 12..~60 tipici): prima [4,36] saturava i predatori
  const spdN = clamp((cell.t.speed - 12) / 48, 0, 1);
  const memGlow = 0.75 + spdN * 0.9;
  if (cell.isPred) {
    // numero e ampiezza degli spike ∝ eff: predatori efficienti più "armati"
    const nSpikes = 5 + Math.round(effN * 7);          // 5..12
    const spikeScale = cell.r * 0.16;
    const spikeHeight = cell.r * (0.45 + effN * 0.4);
    for (let i = 0; i < nSpikes; i++) {
      const s = new THREE.Mesh(spikeGeo, spikeMat);
      s.scale.set(spikeScale, spikeHeight, spikeScale);
      const a = (i / nSpikes) * TAU;
      s.position.set(Math.cos(a) * cell.r * 0.9, Math.sin(a * 3) * cell.r * 0.25, Math.sin(a) * cell.r * 0.9);
      s.lookAt(s.position.clone().multiplyScalar(2));
      group.add(s);
    }
  }
  worldGroup.add(group);
  // sick/col: stato infezione + colore base, per il tint verde al contagio
  // (transizione nel syncViews — anche la guarigione ripristina i colori).
  h = { type: 'cell', group, nucleus, membrane, memGlow, sick: false, col: col.clone() };
  viewMap.set(cell, h);
  return h;
}
function ensureCarcassView(k) {
  let h = viewMap.get(k);
  if (h) return h;
  const mesh = new THREE.Mesh(carcassGeo, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(k.hue / 360, 0.5, 0.22), roughness: 0.95 }));
  mesh.position.set(k.x, heightAt(k.x, k.z) + 0.3, k.z);
  worldGroup.add(mesh);
  h = { type: 'carcass', mesh };
  viewMap.set(k, h);
  return h;
}

function disposeView(h) {
  if (h.type === 'cell') {
    worldGroup.remove(h.group);
    h.nucleus.material.dispose && h.nucleus.material.dispose();
    if (h.membrane.material && h.membrane.material.dispose) h.membrane.material.dispose();
  } else if (h.type === 'carcass') {
    worldGroup.remove(h.mesh);
    h.mesh.material.dispose && h.mesh.material.dispose();
  }
}

/* ---------- eventi visivi (flash burst) ---------- */
function createFlash(hue) {
  let g = flashPool.pop();
  if (!g) {
    g = new THREE.Group();
    g.userData.mat = new THREE.MeshBasicMaterial({ color: new THREE.Color().setHSL(hue / 360, 0.9, 0.7), transparent: true, opacity: 1 });
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(flashGeo, g.userData.mat);
      s.userData.v = new THREE.Vector3();
      g.add(s);
    }
  }
  const mat = g.userData.mat;
  mat.color.setHSL(hue / 360, 0.9, 0.7);
  mat.opacity = 1;
  g.userData.life = 0;
  for (let i = 0; i < 6; i++) {
    const s = g.children[i];
    const a = (i / 6) * TAU;
    s.position.set(0, 0, 0);
    s.userData.v.set(Math.cos(a) * 3, 2 + rand(0, 2), Math.sin(a) * 3);
  }
  return g;
}

function drainFx() {
  for (const ev of fxQueue) {
    if (ev.type === 'flash') {
      const g = createFlash(ev.hue);
      g.position.set(ev.x, heightAt(ev.x, ev.z) + 1.2, ev.z);
      worldGroup.add(g);
      flashes.push(g);
    }
  }
  fxQueue.length = 0;
}

function updateFlashes(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const g = flashes[i];
    g.userData.life += dt;
    const t = g.userData.life / 1.2;
    for (const s of g.children) {
      s.position.addScaledVector(s.userData.v, dt);
      s.userData.v.y -= 6 * dt;
      s.material.opacity = Math.max(0, 1 - t);
    }
    if (t >= 1) {
      worldGroup.remove(g);
      flashPool.push(g);      // ricicla il gruppo (geometrie/materiali condivisi)
      flashes.splice(i, 1);
    }
  }
}

/* ---------- sync principale ---------- */
export function syncViews(dt) {
  drainFx();
  // anime cellule
  for (const list of [preyCells, predCells, decCells, scavCells]) {
    for (const c of list) {
      const h = ensureCellView(c);
      h.group.position.set(c.x, heightAt(c.x, c.z) + c.r * 0.9, c.z);
      h.group.rotation.y += dt * (c.isPred ? 1.5 : c.isScav ? 1.1 : 0.8);
      h.membrane.material.uniforms.uTime.value += dt;
      h.membrane.material.uniforms.uAlpha.value = (c.isPred ? 0.75 : c.isScav ? 0.68 : c.isDec ? 0.6 : 0.55) * h.memGlow * (1 + ST.night * 1.1);
      h.nucleus.material.emissiveIntensity = (0.6 + clamp((c.t.eff - 0.5) / 2, 0, 1)) * (0.9 * (1 + ST.night * 1.6));
      // tint "malato" (verde) al cambio di stato infezione; ripristino alla guarigione
      const sick = c.inf > 0;
      if (sick !== h.sick) {
        h.sick = sick;
        if (sick) {
          h.nucleus.material.color.setHSL(0.26, 0.95, 0.55);
          h.nucleus.material.emissive.setHSL(0.26, 0.95, 0.45);
          h.membrane.material.uniforms.uColor.value.setHSL(0.26, 0.9, 0.55);
        } else {
          h.nucleus.material.color.copy(h.col);
          h.nucleus.material.emissive.copy(h.col);
          h.membrane.material.uniforms.uColor.value.copy(h.col).lerp(WHITE, 0.2);
        }
      }
    }
  }
  // cibo: pulsazione e rotazione via InstancedMesh (una matrix per cibo)
  viewT += dt;
  let fi = 0;
  for (const f of foodList) {
    if (fi >= CFG.maxFood) break;
    const ph = (f.id * 0.6180339887) % TAU;          // phase stabile per cibo
    foodDummy.position.set(f.x, f.y, f.z);
    foodDummy.rotation.set(0, viewT + ph, 0);
    foodDummy.scale.setScalar(1 + Math.sin(viewT * 3 + ph) * 0.15);
    foodDummy.updateMatrix();
    foodInst.setMatrixAt(fi, foodDummy.matrix);
    fi++;
  }
  foodInst.count = fi;
  foodInst.instanceMatrix.needsUpdate = true;
  // carcasse: scala col life
  for (const k of carcasses) {
    const h = ensureCarcassView(k);
    h.mesh.scale.setScalar(Math.max(0.2, 1 - k.life / CFG.carcassLife) * (1 + Math.sin(k.life * 4) * 0.08));
  }
  updateFlashes(dt);
  // rimuovi le view di entità morte/scomparse
  const alive = new Set();
  for (const c of preyCells) alive.add(c);
  for (const c of predCells) alive.add(c);
  for (const c of decCells) alive.add(c);
  for (const c of scavCells) alive.add(c);
  for (const f of foodList) alive.add(f);
  for (const k of carcasses) alive.add(k);
  for (const [ent, h] of viewMap) {
    if (!alive.has(ent)) { disposeView(h); viewMap.delete(ent); }
  }
}

/* rimuove tutte le view (clearWorld / loadState): nessuna istanza resta sullo schermo */
export function purgeViews() {
  for (const [, h] of viewMap) disposeView(h);
  viewMap.clear();
  foodInst.count = 0;           // cibo istanziato: azzera (niente mesh residue)
  for (const g of flashes) worldGroup.remove(g);
  flashPool.push(...flashes);   // flash riciclati via pool
  flashes = [];
}

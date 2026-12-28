// Vegetazione 3D (issue #4: biomi completi) - versione AAA: pini a tre palchi
// con variazione cromatica per istanza, rocce/cespugli/affioramenti organici
// (geometrie perturbate + flat shading), erba e canne a ciuffo con vento nello
// shader, salici a doppia chioma. Mesh instanced create una volta e ripopolate
// dal piano puro di veg.js (nessun three.js in veg.js; localRng non consuma
// l'RNG di simulazione). updateVegVitality() rende visibile l'overgrazing.
import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { planVegetation, VEG_CAPS, FLOWER_COLORS, vegVAt } from './veg.js';

/* ---------- helper geometrici (procedurali, nessuna dipendenza extra) ---------- */
/* perturbazione deterministica dei vertici: stessa posizione -> stesso offset,
   quindi le facce restano chiuse; il risultato e' low-poly organico */
function perturbGeo(base, amp, seed) {
  const g = base.clone();
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453;
    const f = (s - Math.floor(s)) * 2 - 1;
    const k = 1 + f * amp;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/* ciuffo d'erba/canna: lame triangolari a due segmenti con normals verso
   l'alto (luce morbida, niente coni scuri). Le facce sono duplicate con
   winding opposto e stessa normale: nessun flip di normal su DoubleSide. */
function makeTuftGeometry(blades, height, width, seed = 1, lean = 0.35) {
  const pos = [], nrm = [];
  const rnd = (i) => { const s = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453; return s - Math.floor(s); };
  for (let b = 0; b < blades; b++) {
    const a = (b / blades) * Math.PI * 2 + rnd(b * 3 + 1) * 1.1;
    const ca = Math.cos(a), sa = Math.sin(a);
    const r0 = 0.16 * (0.35 + rnd(b * 5 + 2));
    const cx = ca * r0, cz = sa * r0;
    const sx = -sa, sz = ca;
    const h = height * (0.72 + rnd(b * 7 + 3) * 0.55);
    const lk = lean * (0.6 + rnd(b * 11 + 4) * 0.8);
    const wB = width * 0.5, wM = width * 0.36, wT = width * 0.07;
    const midH = h * 0.55;
    const mx = cx + ca * lk * h * 0.28, mz = cz + sa * lk * h * 0.28;
    const tx = cx + ca * lk * h, tz = cz + sa * lk * h;
    const P = [
      [cx - sx * wB, 0, cz - sz * wB],
      [cx + sx * wB, 0, cz + sz * wB],
      [mx + sx * wM, midH, mz + sz * wM],
      [mx - sx * wM, midH, mz - sz * wM],
      [tx, h, tz],
    ];
    const nx = ca * 0.28, ny = 0.92, nz = sa * 0.28;
    const tris = [[0, 1, 2], [0, 2, 3], [3, 2, 4]];
    for (const tri of tris) {
      for (let pass = 0; pass < 2; pass++) {
        const order = pass === 0 ? tri : [tri[0], tri[2], tri[1]];
        for (const idx of order) {
          pos.push(P[idx][0], P[idx][1], P[idx][2]);
          nrm.push(nx, ny, nz);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return g;
}

/* vento nello shader: sposta le parti alte del ciuffo con fase legata alla
   posizione dell'istanza; uniform condiviso uTime (ST.simT). */
function patchWind(mat, uTime, amp, cacheKey) {
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uWindAmp = { value: amp };
    shader.vertexShader = 'uniform float uTime;\nuniform float uWindAmp;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        '#ifdef USE_INSTANCING',
        '  float wh = clamp(transformed.y / 1.1, 0.0, 2.0);',
        '  float wph = instanceMatrix[3].x * 0.16 + instanceMatrix[3].z * 0.13;',
        '  float wsw = sin(uTime * 1.9 + wph) * 0.6 + sin(uTime * 3.1 + wph * 1.7) * 0.25;',
        '  transformed.x += wsw * uWindAmp * wh * wh;',
        '  transformed.z += cos(uTime * 1.5 + wph * 0.8) * uWindAmp * 0.5 * wh * wh;',
        '#endif',
      ].join('\n'));
  };
  mat.customProgramCacheKey = () => cacheKey;
}

const fract = v => v - Math.floor(v);
const hashAt = (x, z, salt) => fract(Math.sin(x * 12.9898 + z * 78.233 + salt) * 43758.5453);

/* Crea mesh e materiali della vegetazione, le aggiunge a `scene` e restituisce
   i binding condivisi con scene.js (materiali tinti da applySeasons, posizioni
   per la scheda zona, build/update). */
export function createVegetation(scene, groundH = heightAt) {
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();

  /* ---------- materiali ---------- */
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.84, metalness: 0.0, flatShading: true });
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5d4433, roughness: 0.92, flatShading: true });
  const rockMatR = new THREE.MeshStandardMaterial({ color: 0x7f858d, roughness: 0.92, metalness: 0.0, flatShading: true });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.9, metalness: 0.0, flatShading: true });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x4f9c46, roughness: 1.0, metalness: 0.0, side: THREE.FrontSide });
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0.0 });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x3d7a3a, roughness: 0.9 });
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0x4a3527, roughness: 0.95, flatShading: true });
  const outcropMat = new THREE.MeshStandardMaterial({ color: 0x666b73, roughness: 0.95, flatShading: true });
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x7a8a3a, roughness: 0.92, side: THREE.FrontSide });
  const willowLeafMat = new THREE.MeshStandardMaterial({ color: 0x6aa84f, roughness: 0.86, flatShading: true });
  // issue #39: latifoglie (chiome tonde, tinte stagionali) e funghi
  const broadLeafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, flatShading: true });
  const BROAD_TINT = [0x5aa84a, 0x3f8f3a, 0xc97a2e, 0x8f8674];
  const mushStemMat = new THREE.MeshStandardMaterial({ color: 0xe8dfc6, roughness: 0.9, flatShading: true });
  const mushCapMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, flatShading: true });
  const MUSH_COLS = [0xc94b3a, 0xd9863a, 0xe3d4a8];
  // tinte stagionali di canne (verde -> secco autunnale -> paglierino invernale) e
  // fiori (pieni -> spenti: il colore del materiale MOLTIPLICA i colori per istanza)
  const REED_TINT = [0x7a8a3a, 0x6f7d33, 0xa89040, 0xb9b5a2];
  const FLOWER_TINT = [0xffffff, 0xffffff, 0xf2e2c4, 0x9aa4b4];
  const tintA = new THREE.Color(), tintB = new THREE.Color();
  const WHITE_C = new THREE.Color(0xffffff);

  const uTime = { value: 0 };
  patchWind(grassMat, uTime, 0.16, 'bioma-grass-wind');
  patchWind(reedMat, uTime, 0.22, 'bioma-reed-wind');

  /* ---------- pini a tre palchi ---------- */
  // Proporzioni: alberi ~3x le celle; chioma slanciata a 3 coni sovrapposti
  // (sagoma di conifera credibile, non un unico cono). Tutto istanziato.
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 1.05, 6.6, 6), trunkMat, VEG_CAPS.trees);
  const leafGeoA = new THREE.ConeGeometry(2.95, 6.2, 8);
  const leafGeoB = new THREE.ConeGeometry(2.32, 5.8, 8);
  const leafGeoC = new THREE.ConeGeometry(1.62, 5.2, 8);
  const leavesA = new THREE.InstancedMesh(leafGeoA, leafMat, VEG_CAPS.trees);
  const leavesB = new THREE.InstancedMesh(leafGeoB, leafMat, VEG_CAPS.trees);
  const leavesC = new THREE.InstancedMesh(leafGeoC, leafMat, VEG_CAPS.trees);
  const leafLayers = [leavesA, leavesB, leavesC];
  trunks.castShadow = leavesA.castShadow = leavesB.castShadow = leavesC.castShadow = true;

  /* ---------- latifoglie (issue #39): tronco + due chiome tonde ---------- */
  const broadTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.9, 5.2, 6), trunkMat, VEG_CAPS.broadleaves);
  const broadCrownGeo = perturbGeo(new THREE.IcosahedronGeometry(1, 1), 0.17, 13.7);
  const broadCrownsA = new THREE.InstancedMesh(broadCrownGeo, broadLeafMat, VEG_CAPS.broadleaves);
  const broadCrownsB = new THREE.InstancedMesh(broadCrownGeo, broadLeafMat, VEG_CAPS.broadleaves);
  broadTrunks.name = 'broadTrunks';
  broadCrownsA.name = 'broadCrownsA';
  broadCrownsB.name = 'broadCrownsB';
  broadTrunks.castShadow = broadCrownsA.castShadow = broadCrownsB.castShadow = true;

  /* ---------- funghi (issue #39): gambo + cappello ---------- */
  const mushStems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.16, 0.55, 5), mushStemMat, VEG_CAPS.mushrooms);
  const mushCaps = new THREE.InstancedMesh(new THREE.ConeGeometry(0.42, 0.36, 7), mushCapMat, VEG_CAPS.mushrooms);
  mushStems.name = 'mushStems';
  mushCaps.name = 'mushCaps';

  /* ---------- massi, cespugli, affioramenti ---------- */
  const rockGeo = perturbGeo(new THREE.DodecahedronGeometry(1, 0), 0.26, 1.3);
  const rocks = new THREE.InstancedMesh(rockGeo, rockMatR, VEG_CAPS.rocks);
  rocks.castShadow = true;
  const bushGeo = perturbGeo(new THREE.IcosahedronGeometry(1, 1), 0.16, 4.2);
  const bushes = new THREE.InstancedMesh(bushGeo, bushMat, VEG_CAPS.bushes);
  const outcropGeo = perturbGeo(new THREE.DodecahedronGeometry(1, 0), 0.3, 7.7);
  const outcrops = new THREE.InstancedMesh(outcropGeo, outcropMat, VEG_CAPS.outcrops);

  /* ---------- sottobosco ---------- */
  const grassGeo = makeTuftGeometry(7, 1.15, 0.22, 2.1, 0.32);
  const grassTufts = new THREE.InstancedMesh(grassGeo, grassMat, VEG_CAPS.grass);
  const flowerGeo = perturbGeo(new THREE.IcosahedronGeometry(0.34, 0), 0.12, 9.1);
  const flowerHeads = new THREE.InstancedMesh(flowerGeo, flowerMat, VEG_CAPS.flowers);
  const flowerStems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.065, 1, 4), stemMat, VEG_CAPS.flowers);
  const stumpMesh = new THREE.InstancedMesh(perturbGeo(new THREE.CylinderGeometry(0.55, 0.82, 1, 7), 0.08, 5.5), stumpMat, VEG_CAPS.stumps);
  const reedGeo = makeTuftGeometry(4, 2.6, 0.12, 5.2, 0.14);
  const reedMesh = new THREE.InstancedMesh(reedGeo, reedMat, VEG_CAPS.reeds);

  /* ---------- salici a doppia chioma ---------- */
  const willowTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.4, 0.72, 5, 6), trunkMat, VEG_CAPS.willows);
  const willowCrownGeo = perturbGeo(new THREE.IcosahedronGeometry(1, 1), 0.15, 11.3);
  const willowCrowns = new THREE.InstancedMesh(willowCrownGeo, willowLeafMat, VEG_CAPS.willows);
  const willowCrowns2 = new THREE.InstancedMesh(willowCrownGeo, willowLeafMat, VEG_CAPS.willows);
  willowTrunks.castShadow = willowCrowns.castShadow = willowCrowns2.castShadow = true;

  // Posizioni (x,z piatti) di OGNI categoria piazzata da buildVegetation: la
  // scheda di ispezione del terreno (ui-panels.js) conta la vegetazione nel raggio
  // del click. Ripopolate a ogni rebuild (cambio seed).
  const vegTrees = [];
  const vegRocks = [];
  const vegBushes = [];
  const vegGrass = [];
  const vegFlowers = [];
  const vegReeds = [];
  const vegWillows = [];

  let grassPlan = [], bushPlan = [];

  function buildVegetation() {
    const plan = planVegetation();
    grassPlan = plan.grass; bushPlan = plan.bushes;
    vegTrees.length = 0; vegRocks.length = 0; vegBushes.length = 0;
    vegGrass.length = 0; vegFlowers.length = 0; vegReeds.length = 0; vegWillows.length = 0;

    /* --- pini --- */
    let i = 0;
    const leafOff = [7.0, 10.6, 13.6];
    for (const t of plan.trees) {
      const h = groundH(t.x, t.z);
      dummy.position.set(t.x, h + 3.3 * t.s, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      const h1 = hashAt(t.x, t.z, 0.7), h2 = hashAt(t.x, t.z, 2.9), h3 = hashAt(t.x, t.z, 5.3);
      for (let li = 0; li < 3; li++) {
        const mesh = leafLayers[li];
        const k = li === 0 ? 0.94 + h1 * 0.14 : li === 1 ? 0.93 + h2 * 0.13 : 0.92 + h3 * 0.16;
        dummy.position.set(t.x, h + leafOff[li] * t.s, t.z);
        dummy.rotation.set(0, t.rot + li * 0.62, 0);
        dummy.scale.set(t.s * k, t.s * (0.96 + (li === 1 ? h1 : h2) * 0.1), t.s * k);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        tmpColor.setRGB(0.8 + h1 * 0.28, 0.84 + h2 * 0.24, 0.78 + h3 * 0.26);
        mesh.setColorAt(i, tmpColor);
      }
      vegTrees.push(t.x, t.z);
      i++;
    }
    trunks.count = leavesA.count = leavesB.count = leavesC.count = i;
    for (const m of leafLayers) if (m.instanceColor) m.instanceColor.needsUpdate = true;

    /* --- latifoglie (issue #39) --- */
    i = 0;
    for (const b of plan.broadleaves) {
      const h = groundH(b.x, b.z);
      const h1 = hashAt(b.x, b.z, 1.3), h2 = hashAt(b.x, b.z, 3.1), h3 = hashAt(b.x, b.z, 5.9);
      dummy.position.set(b.x, h + 2.6 * b.s, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.setScalar(b.s);
      dummy.updateMatrix();
      broadTrunks.setMatrixAt(i, dummy.matrix);
      const k = 0.92 + h1 * 0.16;
      dummy.position.set(b.x, h + 6.0 * b.s, b.z);
      dummy.rotation.set(h2 * 0.45, b.rot, h3 * 0.35);
      dummy.scale.set(2.95 * b.s * k, 2.45 * b.s * (0.9 + h2 * 0.2), 2.95 * b.s * k);
      dummy.updateMatrix();
      broadCrownsA.setMatrixAt(i, dummy.matrix);
      broadCrownsA.setColorAt(i, tmpColor.setRGB(0.86 + h1 * 0.22, 0.9 + h2 * 0.18, 0.78 + h3 * 0.22));
      const ca = Math.cos(b.rot), sa = Math.sin(b.rot);
      dummy.position.set(b.x + ca * 1.55 * b.s, h + 5.25 * b.s, b.z + sa * 1.55 * b.s);
      dummy.rotation.set(h3 * 0.5, b.rot + 1.1, h1 * 0.4);
      dummy.scale.set(1.85 * b.s * (0.92 + h2 * 0.16), 1.65 * b.s * (0.9 + h3 * 0.18), 1.85 * b.s * (0.92 + h1 * 0.16));
      dummy.updateMatrix();
      broadCrownsB.setMatrixAt(i, dummy.matrix);
      broadCrownsB.setColorAt(i, tmpColor.setRGB(0.82 + h3 * 0.2, 0.88 + h1 * 0.16, 0.76 + h2 * 0.2));
      i++;
    }
    broadTrunks.count = broadCrownsA.count = broadCrownsB.count = i;
    if (broadCrownsA.instanceColor) broadCrownsA.instanceColor.needsUpdate = true;
    if (broadCrownsB.instanceColor) broadCrownsB.instanceColor.needsUpdate = true;

    /* --- funghi (issue #39) --- */
    i = 0;
    for (const m of plan.mushrooms) {
      const h = groundH(m.x, m.z);
      dummy.rotation.set(0, m.rot, 0);
      dummy.scale.setScalar(m.s);
      dummy.position.set(m.x, h + 0.27 * m.s, m.z);
      dummy.updateMatrix();
      mushStems.setMatrixAt(i, dummy.matrix);
      dummy.position.set(m.x, h + 0.67 * m.s, m.z);
      dummy.scale.set(m.s * 1.08, m.s, m.s * 1.08);
      dummy.updateMatrix();
      mushCaps.setMatrixAt(i, dummy.matrix);
      mushCaps.setColorAt(i, tmpColor.setHex(MUSH_COLS[m.col % MUSH_COLS.length]));
      i++;
    }
    mushStems.count = mushCaps.count = i;
    if (mushCaps.instanceColor) mushCaps.instanceColor.needsUpdate = true;

    /* --- massi --- */
    i = 0;
    for (const r of plan.rocks) {
      dummy.position.set(r.x, groundH(r.x, r.z) + 0.25, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      dummy.scale.set(r.s * (0.9 + hashAt(r.x, r.z, 1.1) * 0.2), r.s * 0.86, r.s * (0.9 + hashAt(r.x, r.z, 3.7) * 0.2));
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      const g1 = 0.82 + hashAt(r.x, r.z, 6.1) * 0.3;
      rocks.setColorAt(i, tmpColor.setRGB(g1, g1 * (0.96 + hashAt(r.x, r.z, 8.3) * 0.08), g1 * 0.97));
      i++;
      vegRocks.push(r.x, r.z);
    }
    rocks.count = i;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;

    /* --- cespugli --- */
    i = 0;
    for (const b of plan.bushes) {
      const hb = groundH(b.x, b.z);
      dummy.position.set(b.x, hb + 0.5 * b.s, b.z);
      dummy.rotation.set(0, b.rot, 0);
      const k = 0.94 + hashAt(b.x, b.z, 2.2) * 0.14;
      dummy.scale.set(b.s * k, b.s * 0.72, b.s * (1.92 - k));
      dummy.updateMatrix();
      bushes.setMatrixAt(i, dummy.matrix);
      const c1 = hashAt(b.x, b.z, 4.4), c2 = hashAt(b.x, b.z, 6.6);
      bushes.setColorAt(i, tmpColor.setRGB(0.82 + c1 * 0.24, 0.84 + c2 * 0.22, 0.78 + c1 * 0.2));
      i++;
      vegBushes.push(b.x, b.z);
    }
    bushes.count = i;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;

    /* --- erba --- */
    i = 0;
    for (const g of plan.grass) {
      dummy.position.set(g.x, groundH(g.x, g.z), g.z);
      dummy.rotation.set(g.tilt * 0.45, g.rot, g.tilt);
      dummy.scale.set(g.s, g.s * (0.85 + hashAt(g.x, g.z, 3.1) * 0.35), g.s);
      dummy.updateMatrix();
      grassTufts.setMatrixAt(i, dummy.matrix);
      const c1 = hashAt(g.x, g.z, 1.9), c2 = hashAt(g.x, g.z, 4.7);
      grassTufts.setColorAt(i, tmpColor.setRGB(0.84 + c1 * 0.22, 0.88 + c2 * 0.2, 0.84 + c1 * 0.18));
      i++;
      vegGrass.push(g.x, g.z);
    }
    grassTufts.count = i;
    if (grassTufts.instanceColor) grassTufts.instanceColor.needsUpdate = true;

    /* --- fiori --- */
    i = 0;
    for (const f of plan.flowers) {
      const h = groundH(f.x, f.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(f.s);
      dummy.position.set(f.x, h + 0.45 * f.s, f.z);
      dummy.updateMatrix();
      flowerStems.setMatrixAt(i, dummy.matrix);
      dummy.position.y = h + 1.0 * f.s;
      dummy.updateMatrix();
      flowerHeads.setMatrixAt(i, dummy.matrix);
      flowerHeads.setColorAt(i, tmpColor.set(FLOWER_COLORS[f.col]));
      vegFlowers.push(f.x, f.z);
      i++;
    }
    flowerStems.count = flowerHeads.count = i;
    if (flowerHeads.instanceColor) flowerHeads.instanceColor.needsUpdate = true;

    /* --- ceppi --- */
    i = 0;
    for (const s of plan.stumps) {
      dummy.position.set(s.x, groundH(s.x, s.z) + 0.4 * s.s, s.z);
      dummy.rotation.set(0, s.rot, 0);
      dummy.scale.setScalar(s.s);
      dummy.updateMatrix();
      stumpMesh.setMatrixAt(i++, dummy.matrix);
    }
    stumpMesh.count = i;

    /* --- affioramenti --- */
    i = 0;
    for (const o of plan.outcrops) {
      dummy.position.set(o.x, groundH(o.x, o.z) + 0.12 * o.s, o.z);
      dummy.rotation.set(o.tilt, o.rot, o.tilt * 0.7);
      dummy.scale.set(o.s, o.s * 0.45, o.s * (0.85 + hashAt(o.x, o.z, 2.6) * 0.3));
      dummy.updateMatrix();
      outcrops.setMatrixAt(i, dummy.matrix);
      const g1 = 0.8 + hashAt(o.x, o.z, 5.9) * 0.32;
      outcrops.setColorAt(i, tmpColor.setRGB(g1, g1 * 0.98, g1 * 0.95));
      i++;
    }
    outcrops.count = i;
    if (outcrops.instanceColor) outcrops.instanceColor.needsUpdate = true;

    /* --- canne --- */
    i = 0;
    for (const r of plan.reeds) {
      dummy.position.set(r.x, groundH(r.x, r.z), r.z);
      dummy.rotation.set(r.tilt, r.rot, r.tilt);
      const k = 0.86 + hashAt(r.x, r.z, 7.3) * 0.34;
      dummy.scale.set(r.s * k, r.s * (0.85 + hashAt(r.x, r.z, 1.7) * 0.4), r.s * k);
      dummy.updateMatrix();
      reedMesh.setMatrixAt(i, dummy.matrix);
      const c1 = hashAt(r.x, r.z, 2.8);
      reedMesh.setColorAt(i, tmpColor.setRGB(0.85 + c1 * 0.25, 0.87 + c1 * 0.18, 0.75 + c1 * 0.2));
      i++;
      vegReeds.push(r.x, r.z);
    }
    reedMesh.count = i;
    if (reedMesh.instanceColor) reedMesh.instanceColor.needsUpdate = true;

    /* --- salici --- */
    i = 0;
    for (const w of plan.willows) {
      const h = groundH(w.x, w.z);
      dummy.rotation.set(0, w.rot, 0);
      dummy.scale.setScalar(w.s);
      dummy.position.set(w.x, h + 2.2 * w.s, w.z);
      dummy.updateMatrix();
      willowTrunks.setMatrixAt(i, dummy.matrix);
      const c1 = hashAt(w.x, w.z, 1.5), c2 = hashAt(w.x, w.z, 3.3);
      const k = 0.94 + c1 * 0.14;
      // chioma principale (r 2.3) + lobo secondario decentrato
      dummy.position.set(w.x, h + 5.1 * w.s, w.z);
      dummy.rotation.set(0, w.rot, 0);
      dummy.scale.set(w.s * 2.3 * k, w.s * 1.65, w.s * 2.3 * k);
      dummy.updateMatrix();
      willowCrowns.setMatrixAt(i, dummy.matrix);
      willowCrowns.setColorAt(i, tmpColor.setRGB(0.84 + c2 * 0.22, 0.86 + c1 * 0.2, 0.8 + c1 * 0.2));
      const ca = Math.cos(w.rot), sa = Math.sin(w.rot);
      dummy.position.set(w.x + ca * 1.35 * w.s, h + 4.55 * w.s, w.z + sa * 1.35 * w.s);
      dummy.scale.set(w.s * 1.35 * k, w.s * 1.05, w.s * 1.35 * k);
      dummy.updateMatrix();
      willowCrowns2.setMatrixAt(i, dummy.matrix);
      willowCrowns2.setColorAt(i, tmpColor.setRGB(0.8 + c1 * 0.22, 0.84 + c2 * 0.2, 0.78 + c1 * 0.2));
      vegWillows.push(w.x, w.z);
      i++;
    }
    willowTrunks.count = willowCrowns.count = willowCrowns2.count = i;
    if (willowCrowns.instanceColor) willowCrowns.instanceColor.needsUpdate = true;
    if (willowCrowns2.instanceColor) willowCrowns2.instanceColor.needsUpdate = true;
    // Dopo un rebuild (Reset / cambio seed / load) le matrici su GPU vanno
    // ricaricate: senza needsUpdate restavano quelle del mondo precedente e
    // alberi/rocce sembravano galleggiare sopra il nuovo terreno.
    for (const m of [trunks, leavesA, leavesB, leavesC, broadTrunks, broadCrownsA, broadCrownsB,
      mushStems, mushCaps, rocks, bushes, grassTufts,
      flowerStems, flowerHeads, stumpMesh, outcrops, reedMesh,
      willowTrunks, willowCrowns, willowCrowns2]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.count > 0) m.computeBoundingSphere();
    }
  }
  buildVegetation();
  scene.add(trunks, leavesA, leavesB, leavesC, broadTrunks, broadCrownsA, broadCrownsB,
    mushStems, mushCaps, rocks, bushes, grassTufts,
    flowerStems, flowerHeads, stumpMesh, outcrops, reedMesh,
    willowTrunks, willowCrowns, willowCrowns2);

  /* Feedback ecosistema: overgrazing visibile. Il campo di vitalita' (veg.js)
     scende sotto la pressione del branco; erba e cespugli scalano con v. */
  function updateVegVitality() {
    let i = 0;
    for (const g of grassPlan) {
      const m = 0.35 + 0.65 * vegVAt(g.x, g.z);
      dummy.position.set(g.x, groundH(g.x, g.z), g.z);
      dummy.rotation.set(g.tilt * 0.45, g.rot, g.tilt);
      dummy.scale.set(g.s * m, g.s * m, g.s * m);
      dummy.updateMatrix();
      grassTufts.setMatrixAt(i++, dummy.matrix);
    }
    grassTufts.instanceMatrix.needsUpdate = true;
    i = 0;
    for (const b of bushPlan) {
      const m = 0.55 + 0.45 * vegVAt(b.x, b.z);
      dummy.position.set(b.x, groundH(b.x, b.z) + 0.5 * b.s * m, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.s * m, b.s * 0.72 * m, b.s * m);
      dummy.updateMatrix();
      bushes.setMatrixAt(i++, dummy.matrix);
    }
    bushes.instanceMatrix.needsUpdate = true;
  }

  function setVegTime(t) { uTime.value = t; }

  return {
    leafMat, bushMat, grassMat, flowerMat, reedMat, willowLeafMat, broadLeafMat,
    REED_TINT, FLOWER_TINT, BROAD_TINT, tintA, tintB, WHITE_C,
    vegTrees, vegRocks, vegBushes, vegGrass, vegFlowers, vegReeds, vegWillows,
    buildVegetation, updateVegVitality, setVegTime,
  };
}

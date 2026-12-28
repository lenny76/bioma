// Fauna visiva (issue #41, browser-only): stormi di uccelli, farfalle diurne e
// lucciole notturne. Tutto procedurale e istanziato (zero asset): uccelli e
// farfalle sono InstancedMesh, le lucciole Points con shader di sfarfallio.
// Posizioni deterministiche dal seed del terreno (localRng, nessun impatto
// sull'RNG di simulazione); ricostruite a ogni cambio mondo, animate con dt reale.
import * as THREE from 'three';
import { localRng, TAU, WORLD, WATER_Y, clamp } from './config.js';
import { terrainSeed } from './terrain.js';
import { ST } from './state.js';
import { planVegetation } from './veg.js';

const BIRDS = 27;
const BUTTERFLIES = 36;
const FIREFLIES = 84;
const BUTTERFLY_COLS = [0xffffff, 0xf5e86a, 0xffb34d, 0x9fd0ff, 0xf29ac2];

function makeBirdGeometry() {
  // sagoma a V: due ali triangolari, muso verso +Z
  const g = new THREE.BufferGeometry();
  const p = [
    0, 0, 0.55, -1.15, 0, -0.25, 0, 0, 0.05,
    0, 0, 0.55, 0, 0, 0.05, 1.15, 0, -0.25,
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}
function makeButterflyGeometry() {
  const g = new THREE.BufferGeometry();
  const p = [
    -0.55, 0, 0.12, 0, 0, 0.34, 0, 0, -0.12,
    0.55, 0, 0.12, 0, 0, -0.12, 0, 0, 0.34,
  ];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}

const FIRE_VERT = [
  'attribute float aPhase; uniform float uTime; uniform float uOpacity; uniform float uDpr;',
  'varying float vA;',
  'void main(){',
  '  vec3 p = position;',
  '  p.x += sin(uTime * 0.65 + aPhase * 6.283) * 2.4;',
  '  p.z += cos(uTime * 0.57 + aPhase * 4.71) * 2.4;',
  '  p.y += sin(uTime * 0.9 + aPhase * 9.0) * 0.8;',
  '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
  '  gl_Position = projectionMatrix * mv;',
  '  float blink = 0.22 + 0.78 * pow(0.5 + 0.5 * sin(uTime * 2.4 + aPhase * 12.566), 3.0);',
  '  vA = blink * uOpacity;',
  '  gl_PointSize = (3.0 + 3.5 * fract(aPhase * 7.31)) * uDpr;',
  '}',
].join('\n');
const FIRE_FRAG = [
  'varying float vA;',
  'void main(){',
  '  vec2 c = gl_PointCoord - 0.5; float d = length(c);',
  '  float a = smoothstep(0.5, 0.04, d);',
  '  if (vA * a < 0.005) discard;',
  '  gl_FragColor = vec4(vec3(0.86, 1.0, 0.42) * (0.75 + 0.45 * a), a * vA);',
  '}',
].join('\n');

export function createFauna({ scene, groundH }) {
  const birdsMesh = new THREE.InstancedMesh(
    makeBirdGeometry(),
    new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }),
    BIRDS);
  birdsMesh.name = 'birds';
  birdsMesh.frustumCulled = false;
  birdsMesh.count = 0;
  scene.add(birdsMesh);

  const butterflyMat = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const butterfliesMesh = new THREE.InstancedMesh(makeButterflyGeometry(), butterflyMat, BUTTERFLIES);
  butterfliesMesh.name = 'butterflies';
  butterfliesMesh.frustumCulled = false;
  butterfliesMesh.count = 0;
  scene.add(butterfliesMesh);

  const fireGeo = new THREE.BufferGeometry();
  fireGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(FIREFLIES * 3), 3));
  fireGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(FIREFLIES), 1));
  const fireMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uDpr: { value: 1 } },
    vertexShader: FIRE_VERT,
    fragmentShader: FIRE_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const fireflies = new THREE.Points(fireGeo, fireMat);
  fireflies.name = 'fireflies';
  fireflies.frustumCulled = false;
  fireflies.visible = false;
  scene.add(fireflies);

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const flocks = [];
  let birds = [], butterflies = [];
  let time = 0;

  function randomLand(rnd, extent) {
    for (let i = 0; i < 30; i++) {
      const x = (rnd() * 2 - 1) * WORLD * extent, z = (rnd() * 2 - 1) * WORLD * extent;
      const h = groundH(x, z);
      if (h > WATER_Y + 0.8) return { x, z, h };
    }
    return { x: 0, z: 0, h: groundH(0, 0) };
  }

  function rebuild() {
    const rnd = localRng(((terrainSeed() >>> 0) ^ 0xf0a117) | 0);
    // uccelli: 3 stormi con orbite attorno a centri sulla terraferma
    flocks.length = 0;
    birds = [];
    for (let f = 0; f < 3; f++) {
      const c = randomLand(rnd, 0.36);
      flocks.push({ x: c.x, z: c.z, h: c.h });
    }
    // posatoi sulle chiome degli alberi (pini e latifoglie) per l'atterraggio
    const plan = planVegetation();
    const perches = [];
    for (const t of plan.trees) {
      const gh = groundH(t.x, t.z);
      perches.push({ x: t.x, z: t.z, y: gh + 16.1 * t.s * 0.95, fx: 0, fz: 0 });
    }
    for (const b of plan.broadleaves) {
      const gh = groundH(b.x, b.z);
      perches.push({ x: b.x, z: b.z, y: gh + 8.4 * b.s * 0.95, fx: 0, fz: 0 });
    }
    for (let i = 0; i < BIRDS; i++) {
      const f = flocks[i % flocks.length];
      // posatoio vicino al proprio stormo (volo breve per atterrare)
      let near = null, nearN = 0;
      for (const pc of perches) {
        if (Math.hypot(pc.x - f.x, pc.z - f.z) < 300) {
          nearN++;
          if (rnd() < 1 / nearN) near = pc;
        }
      }
      if (!near && perches.length) near = perches[(rnd() * perches.length) | 0];
      const cycle = 17 + rnd() * 15;
      const pStart = 0.52 + rnd() * 0.12;
      birds.push({
        fx: f.x, fz: f.z, fh: f.h,
        r: 28 + rnd() * 75,
        alt: 24 + rnd() * 38,
        speed: (0.05 + rnd() * 0.09) * (rnd() < 0.5 ? 1 : -1),
        phase: rnd() * TAU,
        flap: 5.5 + rnd() * 3.5,
        bob: 1.2 + rnd() * 2.2,
        scale: 0.72 + rnd() * 0.55,
        px: near ? near.x : f.x, pz: near ? near.z : f.z, py: near ? near.y : f.h + 30,
        pyaw: rnd() * TAU, cycle, cyclePhase: rnd(), pStart, pDur: 0.20 + rnd() * 0.09,
      });
      const shade = 0.18 + rnd() * 0.25;
      birdsMesh.setColorAt(i, color.setRGB(shade, shade + 0.015, shade + 0.03));
    }
    if (birdsMesh.instanceColor) birdsMesh.instanceColor.needsUpdate = true;

    // farfalle: sentieri attorno ad ancore di terra
    butterflies = [];
    for (let i = 0; i < BUTTERFLIES; i++) {
      const a = randomLand(rnd, 0.52);
      butterflies.push({
        ax: a.x, az: a.z,
        r: 2.2 + rnd() * 5.5,
        speed: 0.55 + rnd() * 1.3,
        phase: rnd() * TAU,
        yOff: 0.9 + rnd() * 1.1,
        flap: 8 + rnd() * 6,
        scale: 0.55 + rnd() * 0.45,
        wob: rnd() * TAU,
      });
      butterfliesMesh.setColorAt(i, color.setHex(BUTTERFLY_COLS[(rnd() * BUTTERFLY_COLS.length) | 0]));
    }
    if (butterfliesMesh.instanceColor) butterfliesMesh.instanceColor.needsUpdate = true;

    // lucciole: posizioni base attorno a terra/acqua bassa
    const pos = fireGeo.attributes.position.array;
    const ph = fireGeo.attributes.aPhase.array;
    for (let i = 0; i < FIREFLIES; i++) {
      const a = randomLand(rnd, 0.5);
      const ox = (rnd() * 2 - 1) * 22, oz = (rnd() * 2 - 1) * 22;
      const x = a.x + ox, z = a.z + oz;
      const gh = groundH(x, z);
      pos[i * 3] = x;
      pos[i * 3 + 1] = (gh > WATER_Y ? gh : a.h) + 1.1 + rnd() * 3.4;
      pos[i * 3 + 2] = z;
      ph[i] = rnd();
    }
    fireGeo.attributes.position.needsUpdate = true;
    fireGeo.attributes.aPhase.needsUpdate = true;
  }

  function update(dt) {
    time += dt;
    const night = ST.night || 0;
    const sp = ST.storm ? clamp(Math.min(ST.storm.t, ST.storm.dur - ST.storm.t) / 4, 0, 1) : 0;

    // uccelli: piu' attivi di giorno, meno in inverno e col maltempo
    const seasonK = [0.85, 0.7, 0.95, 0.35][ST.seasonIdx] ?? 0.7;
    const dayK = clamp(1 - night * 0.82, 0, 1);
    const nB = Math.floor(birds.length * seasonK * dayK * (1 - sp * 0.65));
    birdsMesh.count = nB;
    birdsMesh.visible = nB > 0;
    let perched = 0;
    for (let i = 0; i < nB; i++) {
      const b = birds[i];
      const ang = b.phase + time * b.speed;
      const ox = b.fx + Math.cos(ang) * b.r;
      const oz = b.fz + Math.sin(ang) * b.r;
      let oy = b.fh + b.alt + Math.sin(time * 0.8 + b.phase * 2.1) * b.bob;
      const gh = groundH(ox, oz);
      if (oy < gh + 10) oy = gh + 10;
      const dir = b.speed >= 0 ? -ang : -ang + Math.PI;
      let x = ox, y = oy, z = oz;
      let yaw = -dir;
      let flap = 0.62 + 0.38 * (0.5 + 0.5 * Math.sin(time * b.flap + b.phase * 3.0));
      // ciclo di atterraggio: ogni tanto si posa sulla chioma e poi riparte
      const cyc = (((time / b.cycle) + b.cyclePhase) % 1 + 1) % 1;
      const pEnd = b.pStart + b.pDur;
      let blend = 0;
      if (cyc > b.pStart && cyc < pEnd) blend = 1;
      else if (cyc > b.pStart - 0.045 && cyc <= b.pStart) blend = (cyc - (b.pStart - 0.045)) / 0.045;
      else if (cyc >= pEnd && cyc < pEnd + 0.045) blend = 1 - (cyc - pEnd) / 0.045;
      if (blend > 0) {
        const e = blend * blend * (3 - 2 * blend);
        const py = b.py + Math.sin(time * 1.7 + b.phase) * 0.10;
        x = ox + (b.px - ox) * e;
        y = oy + (py - oy) * e;
        z = oz + (b.pz - oz) * e;
        let dyaw = ((b.pyaw - yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
        yaw += dyaw * e;
        flap += (0.26 - flap) * e;
        if (blend >= 1) perched++;
      }
      dummy.position.set(x, y, z);
      dummy.rotation.set(Math.sin(time * 0.5 + b.phase) * 0.12 * (1 - blend), yaw, Math.sin(time * 0.7 + b.phase) * 0.16 * (1 - blend));
      dummy.scale.set(b.scale * flap, b.scale, b.scale);
      dummy.updateMatrix();
      birdsMesh.setMatrixAt(i, dummy.matrix);
    }
    birdsMesh.userData.perched = perched;
    if (nB > 0) birdsMesh.instanceMatrix.needsUpdate = true;

    // farfalle: primavera/estate, solo di giorno e senza tempesta
    const bSeason = [1, 1, 0.35, 0][ST.seasonIdx] ?? 0;
    const nF = Math.floor(butterflies.length * bSeason * clamp(1 - night * 1.08, 0, 1) * (1 - sp * 0.8));
    butterfliesMesh.count = nF;
    butterfliesMesh.visible = nF > 0;
    for (let i = 0; i < nF; i++) {
      const f = butterflies[i];
      const ang = f.phase + time * f.speed;
      const x = f.ax + Math.cos(ang) * f.r + Math.sin(time * 2.1 + f.wob) * 1.2;
      const z = f.az + Math.sin(ang * 0.83) * f.r + Math.cos(time * 1.8 + f.wob) * 1.2;
      const gh = groundH(x, z);
      const y = Math.max(gh, WATER_Y) + f.yOff + Math.sin(time * 2.4 + f.wob) * 0.35;
      const flap = 0.25 + 0.75 * Math.abs(Math.sin(time * f.flap + f.phase));
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, ang * 0.7, 0);
      dummy.scale.set(f.scale * flap, f.scale, f.scale);
      dummy.updateMatrix();
      butterfliesMesh.setMatrixAt(i, dummy.matrix);
    }
    if (nF > 0) butterfliesMesh.instanceMatrix.needsUpdate = true;

    // lucciole: notti d'estate, lontano da tempeste
    const summer = ST.seasonIdx === 1 ? 1 : 0;
    const fOp = summer * clamp((night - 0.05) * 1.7, 0, 1) * (1 - sp * 0.8);
    fireMat.uniforms.uTime.value = time;
    fireMat.uniforms.uOpacity.value = fOp;
    fireMat.uniforms.uDpr.value = Math.min(globalThis.devicePixelRatio || 1, 2);
    fireflies.visible = fOp > 0.01;
  }

  rebuild();
  return { rebuild, update, objects: { birdsMesh, butterfliesMesh, fireflies } };
}

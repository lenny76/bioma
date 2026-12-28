// Stagni e paludi (issue #40, browser-only): specchi d'acqua nei punti piatti
// generati da terrain.js (ponds), con ninfee, fiori e canne. La portata segue
// la memoria climatica (ST.rainMem / ST.droughtMem): pioggia = pieni, siccita'
// = si prosciugano (acqua quasi trasparente, ninfee nascoste); d'inverno gelano.
import * as THREE from 'three';
import { localRng, TAU, clamp } from './config.js';
import { ponds, terrainSeed } from './terrain.js';
import { ST } from './state.js';

const MAX_PONDS = 6;
const LILIES_PER_POND = 9;
const FLOWERS_PER_POND = 4;
const REEDS_PER_POND = 12;
const MAX_LILIES = MAX_PONDS * LILIES_PER_POND;
const MAX_FLOWERS = MAX_PONDS * FLOWERS_PER_POND;
const MAX_REEDS = MAX_PONDS * REEDS_PER_POND;

const POND_VERT = [
  'varying vec2 vUv; varying vec3 vW;',
  'void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;',
  ' gl_Position = projectionMatrix * viewMatrix * wp; }',
].join('\n');

const POND_FRAG = [
  'uniform float uTime; uniform float uNight; uniform float uIce; uniform float uWet;',
  'varying vec2 vUv; varying vec3 vW;',
  'void main(){',
  '  vec2 c = vUv * 2.0 - 1.0;',
  '  float d = length(c);',
  '  float edge = smoothstep(1.0, 0.74, d);',
  // increspature lente: due armoniche scorrelate
  '  float r1 = sin(vW.x * 0.42 + uTime * 0.85 + sin(vW.z * 0.31 + 0.7) * 1.8);',
  '  float r2 = sin(vW.z * 0.55 - uTime * 0.62 + sin(vW.x * 0.27 - 0.4) * 1.4);',
  '  float rip = r1 * 0.55 + r2 * 0.45;',
  '  vec3 deep = mix(vec3(0.035, 0.16, 0.17), vec3(0.01, 0.055, 0.08), uNight * 0.62);',
  '  vec3 shal = mix(vec3(0.10, 0.33, 0.31), vec3(0.035, 0.12, 0.16), uNight * 0.68);',
  '  vec3 col = mix(deep, shal, clamp(0.30 + 0.32 * rip + 0.28 * (1.0 - d), 0.0, 1.0));',
  // riflesso chiaro (sole/luna) e bordo fangoso
  '  col += vec3(0.30, 0.36, 0.34) * smoothstep(0.70, 1.0, rip) * (1.0 - uNight * 0.55) * 0.55;',
  '  col = mix(col, vec3(0.12, 0.13, 0.09) * (1.0 - uNight * 0.4), smoothstep(0.84, 1.0, d) * 0.62);',
  // siccita': acqua torbida/opaca; inverno: placca di ghiaccio chiara
  '  col = mix(vec3(0.20, 0.19, 0.13) * (1.0 - uNight * 0.4), col, clamp(0.25 + 0.75 * uWet, 0.0, 1.0));',
  '  vec3 iceC = vec3(0.76, 0.85, 0.90) * (0.55 + 0.45 * (1.0 - uNight * 0.6));',
  '  float ice = clamp(uIce * (0.55 + 0.35 * sin(vW.x * 0.6 + vW.z * 0.4)), 0.0, 0.9);',
  '  col = mix(col, iceC, ice * 0.62);',
  '  float alpha = edge * (0.34 + 0.50 * uWet);',
  '  if (alpha < 0.02) discard;',
  '  gl_FragColor = vec4(col, alpha);',
  '}',
].join('\n');

export function createPonds({ scene, groundH }) {
  const group = new THREE.Group();
  group.name = 'ponds';
  scene.add(group);

  const waterGeo = new THREE.CircleGeometry(1, 40);
  const waterMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uIce: { value: 0 }, uWet: { value: 0.65 } },
    vertexShader: POND_VERT,
    fragmentShader: POND_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const waters = [];
  for (let i = 0; i < MAX_PONDS; i++) {
    const m = new THREE.Mesh(waterGeo, waterMat);
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = 2;
    m.visible = false;
    group.add(m);
    waters.push(m);
  }

  const lilyGeo = new THREE.CircleGeometry(1, 9);
  lilyGeo.rotateX(-Math.PI / 2);
  const lilyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0.0, side: THREE.DoubleSide });
  const lilies = new THREE.InstancedMesh(lilyGeo, lilyMat, MAX_LILIES);
  lilies.name = 'lilies';
  lilies.frustumCulled = false;
  group.add(lilies);

  const flowerGeo = new THREE.ConeGeometry(0.32, 0.42, 6);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.0 });
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, MAX_FLOWERS);
  flowers.name = 'pondFlowers';
  flowers.frustumCulled = false;
  group.add(flowers);

  const reedGeo = new THREE.ConeGeometry(0.14, 2.3, 4);
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x7f8d45, roughness: 0.92, metalness: 0.0, flatShading: true });
  const reeds = new THREE.InstancedMesh(reedGeo, reedMat, MAX_REEDS);
  reeds.name = 'pondReeds';
  reeds.frustumCulled = false;
  group.add(reeds);

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const LILY_COLS = [0x3f8a3a, 0x4d9a44, 0x367a36, 0x5aa84a];
  const FLOWER_COLS = [0xf4c7d8, 0xffffff, 0xf2d86a, 0xe98bb2];

  function rebuild() {
    const rnd = localRng(((terrainSeed() >>> 0) ^ 0x50d5a7) | 0);
    let li = 0, fi = 0, ri = 0;
    for (let i = 0; i < MAX_PONDS; i++) {
      const m = waters[i];
      if (i >= ponds.length) { m.visible = false; m.userData.active = false; continue; }
      const p = ponds[i];
      m.visible = true;
      m.userData.active = true;
      m.position.set(p.x, p.h, p.z);
      m.scale.setScalar(p.r);
      // ninfee: dentro il disco, con colori e rotazioni varie
      const nl = Math.min(LILIES_PER_POND, MAX_LILIES - li);
      for (let k = 0; k < nl; k++) {
        const a = rnd() * TAU, rr = p.r * (0.12 + rnd() * 0.62);
        const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        const s = 0.65 + rnd() * 0.7;
        dummy.position.set(x, p.h + 0.05, z);
        dummy.rotation.set(0, rnd() * TAU, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        lilies.setMatrixAt(li, dummy.matrix);
        lilies.setColorAt(li, col.setHex(LILY_COLS[(rnd() * LILY_COLS.length) | 0]));
        // fiore su alcune ninfee
        if (k < FLOWERS_PER_POND && fi < MAX_FLOWERS && rnd() < 0.75) {
          const fs = 0.7 + rnd() * 0.5;
          dummy.position.set(x + (rnd() - 0.5) * 0.35, p.h + 0.20, z + (rnd() - 0.5) * 0.35);
          dummy.rotation.set(0, rnd() * TAU, 0);
          dummy.scale.setScalar(fs);
          dummy.updateMatrix();
          flowers.setMatrixAt(fi, dummy.matrix);
          flowers.setColorAt(fi, col.setHex(FLOWER_COLS[(rnd() * FLOWER_COLS.length) | 0]));
          fi++;
        }
        li++;
      }
      // canne sul bordo (base sul terreno/acqua)
      const nr = Math.min(REEDS_PER_POND, MAX_REEDS - ri);
      for (let k = 0; k < nr; k++) {
        const a = (k / nr) * TAU + rnd() * 0.5;
        const rr = p.r * (0.86 + rnd() * 0.26);
        const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr;
        const gy = Math.max(p.h - 0.15, groundH(x, z));
        const s = 0.7 + rnd() * 0.6;
        dummy.position.set(x, gy + 1.15 * s, z);
        dummy.rotation.set((rnd() - 0.5) * 0.25, rnd() * TAU, (rnd() - 0.5) * 0.25);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        reeds.setMatrixAt(ri, dummy.matrix);
        ri++;
      }
    }
    lilies.count = li;
    flowers.count = fi;
    reeds.count = ri;
    if (lilies.instanceColor) lilies.instanceColor.needsUpdate = true;
    if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
    for (const m of [lilies, flowers, reeds]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.count > 0) m.computeBoundingSphere();
    }
  }

  function update(time, night, ice) {
    const rain = clamp(ST.rainMem || 0, 0, 1);
    const dry = clamp(ST.droughtMem || 0, 0, 1);
    // portata: base 0.65, pioggia la porta a 1, siccita' la riduce fino a ~0.13
    const wet = clamp(0.65 + rain * 0.35 - dry * 0.65, 0.12, 1);
    const u = waterMat.uniforms;
    u.uTime.value = time || 0;
    u.uNight.value = night || 0;
    u.uIce.value = ice || 0;
    u.uWet.value = wet;
    const lush = wet > 0.32;
    lilies.visible = lush && lilies.count > 0;
    flowers.visible = lush && wet > 0.42 && flowers.count > 0;
    reeds.visible = wet > 0.22 && reeds.count > 0;
    for (const m of waters) m.visible = !!m.userData.active && wet > 0.14;
  }

  rebuild();
  return { group, rebuild, update, get wet() { return waterMat.uniforms.uWet.value; } };
}

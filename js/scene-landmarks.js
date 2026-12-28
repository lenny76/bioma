// Cascate e landmark rocciosi (issue #43, browser-only): tratti bianchi animati
// sui salti dei fiumi con nebbiolina, archi naturali e grotte sulle colline.
// Tutto derivato dal seed (nessun asset, nessun impatto sull'RNG di simulazione).
import * as THREE from 'three';
import { WORLD, WATER_Y, localRng, TAU, clamp } from './config.js';
import { waterfalls, rivers, terrainSeed, heightAt, slopeAt, nearRiver, nearPond } from './terrain.js';

function perturbGeometry(geo, amp, seed) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453;
    const f = (s - Math.floor(s)) * 2 - 1;
    const k = 1 + f * amp;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

const WATERFALL_VERT = [
  'varying vec2 vUv; varying vec3 vW;',
  'void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz;',
  ' gl_Position = projectionMatrix * viewMatrix * wp; }',
].join('\n');
const WATERFALL_FRAG = [
  'uniform float uTime; uniform float uNight; uniform float uIce;',
  'varying vec2 vUv; varying vec3 vW;',
  'void main(){',
  '  float flow = vUv.y * 0.9 - uTime * 3.2;',
  '  float s1 = sin(flow * 6.283 + sin(vUv.x * 9.0) * 1.5);',
  '  float s2 = sin(flow * 11.0 - vUv.x * 18.0);',
  '  float foam = smoothstep(0.05, 0.95, s1 * 0.6 + s2 * 0.4 + 0.22);',
  '  float edge = smoothstep(0.0, 0.20, vUv.x) * smoothstep(1.0, 0.80, vUv.x);',
  '  vec3 col = mix(vec3(0.16, 0.44, 0.54), vec3(0.88, 0.96, 1.0), foam * 0.88);',
  '  col *= (1.0 - uNight * 0.45);',
  '  col = mix(col, vec3(0.80, 0.88, 0.92), uIce * 0.35);',
  '  float alpha = edge * (0.34 + 0.50 * foam) * (1.0 - uIce * 0.35);',
  '  if (alpha < 0.02) discard;',
  '  gl_FragColor = vec4(col, alpha);',
  '}',
].join('\n');

const MIST_VERT = [
  'attribute float aPhase; uniform float uTime; uniform float uDpr; varying float vA;',
  'void main(){',
  '  float life = fract(aPhase + uTime * 0.32);',
  '  vec3 p = position;',
  '  p.x += sin(aPhase * 31.0 + uTime * 0.9) * 1.4 * life + life * 0.8;',
  '  p.z += cos(aPhase * 17.0 + uTime * 0.8) * 1.4 * life;',
  '  p.y += life * 3.0;',
  '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
  '  gl_Position = projectionMatrix * mv;',
  '  vA = (1.0 - life) * smoothstep(0.0, 0.12, life);',
  '  gl_PointSize = (4.5 + 5.0 * life) * uDpr;',
  '}',
].join('\n');
const MIST_FRAG = [
  'varying float vA; uniform float uOpacity;',
  'void main(){',
  '  vec2 c = gl_PointCoord - 0.5; float d = length(c);',
  '  float a = smoothstep(0.5, 0.08, d);',
  '  float al = a * vA * uOpacity; if (al < 0.004) discard;',
  '  gl_FragColor = vec4(vec3(0.88, 0.95, 1.0), al * 0.42);',
  '}',
].join('\n');

export function createLandmarks({ scene, groundH }) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  scene.add(group);

  const fallGroup = new THREE.Group();
  fallGroup.name = 'waterfalls';
  group.add(fallGroup);
  const archGroup = new THREE.Group();
  archGroup.name = 'landmarkArches';
  group.add(archGroup);
  const caveGroup = new THREE.Group();
  caveGroup.name = 'landmarkCaves';
  group.add(caveGroup);

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7d8084, roughness: 0.95, metalness: 0.0, flatShading: true });
  const rockMatDark = new THREE.MeshStandardMaterial({ color: 0x696d72, roughness: 0.96, metalness: 0.0, flatShading: true });
  const darkMat = new THREE.MeshBasicMaterial({ color: 0x050607 });

  // issue #44: sassi e ciottoli lungo le sponde dei fiumi
  const MAX_RIVER_ROCKS = 280;
  const riverRockGeo = perturbGeometry(new THREE.DodecahedronGeometry(1, 0), 0.24, 41.3);
  const riverRockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.0, flatShading: true });
  const riverRocks = new THREE.InstancedMesh(riverRockGeo, riverRockMat, MAX_RIVER_ROCKS);
  riverRocks.name = 'riverRocks';
  riverRocks.frustumCulled = false;
  riverRocks.castShadow = true;
  riverRocks.receiveShadow = true;
  riverRocks.count = 0;
  group.add(riverRocks);

  const fallMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uNight: { value: 0 }, uIce: { value: 0 } },
    vertexShader: WATERFALL_VERT,
    fragmentShader: WATERFALL_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const MAX_MIST = 180;
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_MIST * 3), 3));
  mistGeo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(MAX_MIST), 1));
  const mistMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDpr: { value: 1 }, uOpacity: { value: 1 } },
    vertexShader: MIST_VERT,
    fragmentShader: MIST_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.NormalBlending,
    fog: false,
  });
  const mist = new THREE.Points(mistGeo, mistMat);
  mist.name = 'waterfallMist';
  mist.frustumCulled = false;
  mist.renderOrder = 4;
  group.add(mist);

  function clearGroup(g) {
    while (g.children.length) {
      const c = g.children.pop();
      if (c.geometry) c.geometry.dispose();
    }
  }

  function findSite(rnd, kind, taken) {
    for (let i = 0; i < 500; i++) {
      const x = (rnd() * 2 - 1) * WORLD * 0.58, z = (rnd() * 2 - 1) * WORLD * 0.58;
      const h = heightAt(x, z);
      if (h < 2.2 || h > 15) continue;
      if (nearRiver(x, z, 12) || nearPond(x, z, 12)) continue;
      const sl = slopeAt(x, z);
      if (kind === 'arch' ? (sl < 0.045 || sl > 0.30) : (sl < 0.10 || sl > 0.36)) continue;
      if (taken.some(p => Math.hypot(p.x - x, p.z - z) < 120)) continue;
      return { x, z, h: groundH(x, z), sl };
    }
    return null;
  }

  function buildWaterfalls(rnd) {
    clearGroup(fallGroup);
    const pos = mistGeo.attributes.position.array;
    const ph = mistGeo.attributes.aPhase.array;
    let mi = 0;
    for (const w of waterfalls) {
      const pts = w.pts;
      if (!pts || pts.length < 2) continue;
      // nastro bianco drappeggiato sul tratto ripido (stessa logica dei fiumi)
      const verts = [], uvs = [], idx = [];
      let len = 0, baseY = 0;
      const hw = 2.5;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        if (i > 0) len += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
        const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
        let dx = q.x - o.x, dz = q.z - o.z;
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const lx = p.x - dz * hw, lz = p.z + dx * hw, rx = p.x + dz * hw, rz = p.z - dx * hw;
        let mh = groundH(p.x, p.z);
        for (let k = 1; k <= 4; k++) {
          const f = k / 4;
          mh = Math.max(mh, groundH(lx + (rx - lx) * f, lz + (rz - lz) * f));
        }
        const y = mh + 0.34;
        if (i === pts.length - 1) baseY = y;
        verts.push(lx, y, lz, rx, y, rz);
        const v = len * 0.35;
        uvs.push(0, v, 1, v);
        if (i < pts.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, fallMat);
      mesh.name = 'waterfall';
      mesh.renderOrder = 3;
      fallGroup.add(mesh);

      // nebbiolina alla base (punto piu' a valle)
      const last = pts[pts.length - 1];
      const gy = baseY || groundH(last.x, last.z) + 0.3;
      const nM = 18;
      for (let k = 0; k < nM && mi < MAX_MIST; k++) {
        const a = rnd() * TAU, rr = rnd() * 4.5;
        pos[mi * 3] = last.x + Math.cos(a) * rr;
        pos[mi * 3 + 1] = gy + 0.15 + rnd() * 0.6;
        pos[mi * 3 + 2] = last.z + Math.sin(a) * rr;
        ph[mi] = rnd();
        mi++;
      }
    }
    mistGeo.setDrawRange(0, mi);
    mistGeo.attributes.position.needsUpdate = true;
    mistGeo.attributes.aPhase.needsUpdate = true;
    mist.visible = mi > 0;
  }

  function buildArches(rnd, sites) {
    clearGroup(archGroup);
    const taken = [];
    for (let k = 0; k < 2; k++) {
      const s = findSite(rnd, 'arch', taken);
      if (!s) continue;
      taken.push(s);
      const geo = perturbGeometry(new THREE.TorusGeometry(5.2, 1.55, 5, 10, Math.PI), 0.14, 9.1 + k * 3.7);
      const m = new THREE.Mesh(geo, rockMat);
      m.castShadow = true; m.receiveShadow = true;
      const sc = 0.9 + rnd() * 0.35;
      m.scale.setScalar(sc);
      const ry = rnd() * TAU;
      const ca = Math.cos(ry), sa = Math.sin(ry);
      // quota appoggiata al punto piu' basso tra i due piedi (niente gambe a vuoto)
      const f1x = s.x + ca * 5.2 * sc, f1z = s.z - sa * 5.2 * sc;
      const f2x = s.x - ca * 5.2 * sc, f2z = s.z + sa * 5.2 * sc;
      const footY = Math.min(groundH(f1x, f1z), groundH(f2x, f2z), s.h);
      m.position.set(s.x, footY + 0.3 * sc, s.z);
      m.rotation.set((rnd() - 0.5) * 0.12, ry, (rnd() - 0.5) * 0.10);
      m.name = 'rockArch';
      archGroup.add(m);
      // due massi ai piedi
      for (const side of [-1, 1]) {
        const bg = perturbGeometry(new THREE.DodecahedronGeometry(1, 0), 0.25, 21.4 + side + k * 5);
        const b = new THREE.Mesh(bg, rockMatDark);
        b.castShadow = true; b.receiveShadow = true;
        const bs = 1.2 + rnd() * 1.0;
        b.scale.set(bs, bs * 0.8, bs);
        const bx = s.x + ca * 5.2 * sc * side, bz = s.z - sa * 5.2 * sc * side;
        b.position.set(bx, groundH(bx, bz) + bs * 0.16, bz);
        b.rotation.set(rnd() * 2, rnd() * TAU, rnd() * 2);
        archGroup.add(b);
      }
    }
    sites.arches = taken;
  }

  function buildCaves(rnd, sites) {
    clearGroup(caveGroup);
    const taken = [];
    for (let k = 0; k < 2; k++) {
      const s = findSite(rnd, 'cave', taken);
      if (!s) continue;
      taken.push(s);
      const g = new THREE.Group();
      g.name = 'cave';
      g.position.set(s.x, s.h - 0.5, s.z);
      // orientamento verso il basso (pendenza discendente)
      const gx = groundH(s.x + 6, s.z) - groundH(s.x - 6, s.z);
      const gz = groundH(s.x, s.z + 6) - groundH(s.x, s.z - 6);
      const gl = Math.hypot(gx, gz) || 1;
      g.rotation.y = Math.atan2(-gx / gl, -gz / gl);
      const mg = perturbGeometry(new THREE.DodecahedronGeometry(1, 1), 0.16, 31.7 + k * 4.3);
      const mound = new THREE.Mesh(mg, rockMat);
      mound.scale.set(4.2 + rnd() * 1.2, 3.1 + rnd() * 0.8, 3.4 + rnd() * 0.8);
      mound.position.y = 1.6;
      mound.castShadow = true; mound.receiveShadow = true;
      g.add(mound);
      // ingresso buio ad arco, leggermente davanti alla roccia
      const og = new THREE.CircleGeometry(1, 14);
      const opening = new THREE.Mesh(og, darkMat);
      opening.scale.set(1.35, 1.75, 1);
      opening.position.set(0, 1.55, 3.25 + rnd() * 0.25);
      g.add(opening);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.34, 4, 10, Math.PI), rockMatDark);
      rim.position.copy(opening.position);
      rim.position.z += 0.06;
      rim.scale.set(0.95, 1.25, 1);
      rim.castShadow = true;
      g.add(rim);
      caveGroup.add(g);
    }
    sites.caves = taken;
  }

  function buildRiverRocks(rnd) {
    let n = 0;
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (const pts of rivers) {
      for (let i = 2; i < pts.length - 2 && n < MAX_RIVER_ROCKS; i += 2) {
        const p = pts[i];
        const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
        let dx = q.x - o.x, dz = q.z - o.z;
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const side = rnd() < 0.5 ? -1 : 1;
        if (rnd() < 0.35) continue;            // sponde non continue
        const off = 3.4 + rnd() * 2.4;
        const x = p.x - dz * off * side, z = p.z + dx * off * side;
        if (nearPond(x, z, 8)) continue;
        const gy = groundH(x, z);
        if (gy < WATER_Y + 0.25 || gy > 28) continue;
        const s = 0.42 + rnd() * rnd() * 1.35;
        dummy.position.set(x, gy + s * 0.18, z);
        dummy.rotation.set(rnd() * TAU, rnd() * TAU, rnd() * TAU);
        dummy.scale.set(s * (0.8 + rnd() * 0.4), s * (0.6 + rnd() * 0.4), s * (0.8 + rnd() * 0.4));
        dummy.updateMatrix();
        riverRocks.setMatrixAt(n, dummy.matrix);
        const g = 0.74 + rnd() * 0.34;
        riverRocks.setColorAt(n, col.setRGB(g, g * (0.97 + rnd() * 0.06), g * 0.95));
        n++;
      }
    }
    riverRocks.count = n;
    if (riverRocks.instanceColor) riverRocks.instanceColor.needsUpdate = true;
    riverRocks.instanceMatrix.needsUpdate = true;
    if (n > 0) riverRocks.computeBoundingSphere();
  }

  function rebuild() {
    const rnd = localRng(((terrainSeed() >>> 0) ^ 0x1a4d5) | 0);
    buildWaterfalls(rnd);
    const sites = {};
    buildArches(rnd, sites);
    buildCaves(rnd, sites);
    archGroup.userData.sites = sites.arches || [];
    caveGroup.userData.sites = sites.caves || [];
    buildRiverRocks(rnd);
  }

  function update(time, night, ice) {
    fallMat.uniforms.uTime.value = time || 0;
    fallMat.uniforms.uNight.value = night || 0;
    fallMat.uniforms.uIce.value = ice || 0;
    mistMat.uniforms.uTime.value = time || 0;
    mistMat.uniforms.uDpr.value = Math.min(globalThis.devicePixelRatio || 1, 2);
    mistMat.uniforms.uOpacity.value = 1 - clamp(ice || 0, 0, 1) * 0.55;
  }

  rebuild();
  return { group, rebuild, update, fallGroup, archGroup, caveGroup };
}

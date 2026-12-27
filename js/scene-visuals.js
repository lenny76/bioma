// Effetti visivi meteo: pioggia (scie in LineSegments con alpha sfumata), fulmini
// (saetta LineSegments + flash cielo/luci), neve invernale (Points shader-driven)
// e fuoco (fiamme procedurali billboard + braci + fumo + luce pulsante + bagliore).
// Creati una volta e aggiunti alla scena; le funzioni di update sono restituite
// e ri-esportate da scene.js (unica API verso main.js).
import * as THREE from 'three';
import { CFG, WORLD, rand, clamp } from './config.js';
import { ST } from './state.js';
import { heightAt } from './terrain.js';

const FRACT = v => v - Math.floor(v);

/* stormPower/wxNow sono funzioni della scena (di stato ST): iniettate dal
   chiamante per evitare import circolari scene.js <- scene-visuals.js. */
export function createWeatherVisuals({ scene, camera, stormPower, wxNow, groundH = heightAt }) {
  // RNG visivo locale per fulmini/neve: NON consuma l'RNG di simulazione (config.rand)
  const vr = (a, b) => a + Math.random() * (b - a);
  /* ---------- pioggia: scie (2 vertici per goccia) che seguono la camera ---------- */
  const RAIN_N = 2600;
  const RAIN_R = 220;
  const rainBase = new Float32Array(RAIN_N * 3);
  const rainVel = new Float32Array(RAIN_N);
  const rainTip = new Float32Array(RAIN_N * 2);
  for (let i = 0; i < RAIN_N; i++) {
    rainBase[i * 3] = camera.position.x + rand(-RAIN_R, RAIN_R);
    rainBase[i * 3 + 1] = rand(6, 90);
    rainBase[i * 3 + 2] = camera.position.z + rand(-RAIN_R, RAIN_R);
    rainVel[i] = rand(42, 72);
    rainTip[i * 2] = 0; rainTip[i * 2 + 1] = 1;
  }
  const rainGeo = new THREE.BufferGeometry();
  const rainPos = new THREE.BufferAttribute(new Float32Array(RAIN_N * 2 * 3), 3);
  rainPos.setUsage(THREE.DynamicDrawUsage);
  rainGeo.setAttribute('position', rainPos);
  rainGeo.setAttribute('aTip', new THREE.BufferAttribute(rainTip, 1));
  const rainMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xb8d2ec) },
      uOpacity: { value: 0 },
    },
    vertexShader:
      'attribute float aTip; varying float vTip;' +
      'void main(){ vTip = aTip; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform vec3 uColor; uniform float uOpacity; varying float vTip;' +
      'void main(){ gl_FragColor = vec4(uColor, uOpacity * (0.12 + 0.88 * vTip * vTip)); }',
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
  });
  const rainLines = new THREE.LineSegments(rainGeo, rainMat);
  rainLines.frustumCulled = false;
  rainLines.visible = false;
  rainLines.renderOrder = 5;
  scene.add(rainLines);

  /* ---------- cella temporalesca localizzata (issue #22) ----------
     Se ST.storm espone x,z,r finiti è una cella localizzata: velo di pioggia
     cilindrico translucido + cappello nuvoloso scuro, con fade legato a
     stormPower*rainK. Senza x,z,r resta il comportamento globale. */
  function stormCell() {
    const s = ST.storm;
    if (!s) return null;
    if (!Number.isFinite(s.x) || !Number.isFinite(s.z) || !Number.isFinite(s.r)) return null;
    if (!(s.r > 0)) return null;
    return s;
  }
  function cellHeight(r) { return clamp(r * 0.85, 90, 220); }

  const cellGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true);
  const cellMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0xa9c0d8) },
      uK: { value: 0 }, uTime: { value: 0 },
    },
    vertexShader:
      'varying vec2 vUv;' +
      'void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform vec3 uColor; uniform float uK; uniform float uTime; varying vec2 vUv;',
      'void main(){',
      // striature verticali di pioggia che scendono (scorrimento in v)
      '  float a = vUv.x * 6.28318;',
      '  float w1 = 0.5 + 0.5 * sin(a * 5.0 + sin(vUv.y * 6.0 - uTime * 1.4) * 1.8);',
      '  float w2 = 0.5 + 0.5 * sin(a * 11.0 + vUv.y * 18.0 - uTime * 3.4);',
      '  float streak = 0.42 + 0.36 * w1 + 0.22 * w2;',
      '  float vf = smoothstep(0.0, 0.10, vUv.y) * (1.0 - 0.55 * smoothstep(0.70, 1.0, vUv.y));',
      '  float alpha = uK * streak * vf * 0.30;',
      '  if (alpha < 0.004) discard;',
      '  gl_FragColor = vec4(uColor * (0.78 + 0.22 * w1), alpha);',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
  });
  const cellVeil = new THREE.Mesh(cellGeo, cellMat);
  cellVeil.visible = false;
  cellVeil.frustumCulled = false;
  cellVeil.renderOrder = 2;
  scene.add(cellVeil);

  const capGeo = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const capMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(0x35404f) }, uK: { value: 0 } },
    vertexShader:
      'varying float vNy;' +
      'void main(){ vNy = normalize(normal).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'uniform vec3 uColor; uniform float uK; varying float vNy;',
      'void main(){',
      // bordo morbido verso il basso: il cappello sfuma nel velo
      '  float alpha = smoothstep(0.0, 0.8, vNy) * uK * 0.55;',
      '  if (alpha < 0.004) discard;',
      '  gl_FragColor = vec4(uColor, alpha);',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide,
  });
  const cellCap = new THREE.Mesh(capGeo, capMat);
  cellCap.visible = false;
  cellCap.frustumCulled = false;
  cellCap.renderOrder = 3;
  scene.add(cellCap);

  const cellDayC = new THREE.Color(0xa9c0d8), cellNightC = new THREE.Color(0x3a4c66);
  const capDayC = new THREE.Color(0x35404f), capNightC = new THREE.Color(0x131a26);
  const cellCol = new THREE.Color(), capCol = new THREE.Color();
  let cellKCur = 0;
  let rainCx = camera.position.x, rainCz = camera.position.z;

  function updateCell(dt, cell, sp, rainK) {
    let target = 0;
    if (cell) {
      // solo pioggia/temporale: siccità/ondata hanno rainK = 0 -> cella spenta
      target = clamp(sp * rainK * 1.15, 0, 1);
      const gy = groundH(cell.x, cell.z);
      const r = Math.max(8, cell.r);
      const h = cellHeight(r);
      cellVeil.position.set(cell.x, gy + h * 0.5, cell.z);
      cellVeil.scale.set(r, h, r);
      cellCap.position.set(cell.x, gy + h, cell.z);
      cellCap.scale.set(r * 1.08, Math.max(10, r * 0.24), r * 1.08);
    }
    // fade morbido in/out anche se ST.storm sparisce di colpo
    cellKCur += (target - cellKCur) * Math.min(1, dt * 3.0);
    if (cellKCur < 0.012 && target <= 0) {
      cellKCur = 0;
      cellVeil.visible = cellCap.visible = false;
      return;
    }
    cellVeil.visible = cellCap.visible = true;
    const night = clamp(ST.night || 0, 0, 1);
    cellCol.copy(cellDayC).lerp(cellNightC, night);
    cellMat.uniforms.uColor.value.copy(cellCol);
    cellMat.uniforms.uK.value = cellKCur;
    cellMat.uniforms.uTime.value = ST.simT || 0;
    capCol.copy(capDayC).lerp(capNightC, night);
    capMat.uniforms.uColor.value.copy(capCol);
    capMat.uniforms.uK.value = cellKCur;
  }

  /* ---------- fuoco ---------- */
  const flameGeo = new THREE.PlaneGeometry(1, 1);
  const flameUniforms = (phase) => ({
    uTime: { value: 0 }, uK: { value: 0 }, uPhase: { value: phase },
  });
  const FLAME_VERT =
    'varying vec2 vUv;' +
    'void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
  const FLAME_FRAG = [
    'uniform float uTime; uniform float uK; uniform float uPhase; varying vec2 vUv;',
    'void main(){',
    '  float yy = vUv.y;',
    '  float t = uTime + uPhase;',
    // sagoma a goccia: larga alla base, appuntita in cima, con ondeggìo che cresce in quota
    '  float wob = (sin(yy * 7.5 - t * 6.0 + uPhase * 3.0) * 0.09',
    '            + sin(yy * 14.0 - t * 9.5 + 1.7) * 0.045) * (0.15 + yy);',
    '  float cx = vUv.x - 0.5 - wob * 0.5;',
    '  float halfW = mix(0.40, 0.045, pow(yy, 0.72));',
    '  float d = abs(cx) / max(halfW, 0.012);',
    '  float body = smoothstep(1.0, 0.12, d);',
    // lingua di fuoco che si stacca in alto (frastagliata da rumore verticale)
    '  float lick = smoothstep(0.45, 1.0, yy) * (0.55 + 0.45 * sin(vUv.x * 17.0 + t * 5.5));',
    '  body *= 1.0 - lick * 0.85 * smoothstep(0.55, 1.0, yy);',
    '  float core = pow(body, 2.4);',
    '  float flick = 0.84 + 0.16 * sin(t * 11.0 + yy * 6.0);',
    // gradiente termico: bianco-giallo al cuore, arancio/rosso ai bordi e in cima
    '  vec3 hot = vec3(1.0, 0.93, 0.68);',
    '  vec3 mid = vec3(1.0, 0.55, 0.10);',
    '  vec3 outC = vec3(0.85, 0.16, 0.02);',
    '  vec3 col = mix(outC, mid, smoothstep(0.0, 0.55, body));',
    '  col = mix(col, hot, smoothstep(0.55, 1.0, core));',
    '  float a = body * smoothstep(1.0, 0.62, yy * 0.92 + 0.08) * flick * uK;',
    '  gl_FragColor = vec4(col * a * 2.6, a);',
    '}',
  ].join('\n');
  const flames = [];
  const flameSpecs = [
    { ox: 0, oy: 15, w: 24, h: 30, phase: 0.0 },
    { ox: -5, oy: 11, w: 15, h: 22, phase: 1.7 },
    { ox: 5, oy: 11.5, w: 16, h: 23, phase: 3.4 },
  ];
  for (const fs of flameSpecs) {
    const mat = new THREE.ShaderMaterial({
      uniforms: flameUniforms(fs.phase),
      vertexShader: FLAME_VERT,
      fragmentShader: FLAME_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(flameGeo, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 8;
    scene.add(mesh);
    flames.push({ mesh, mat, spec: fs });
  }

  // nucleo HDR interno (bloom) + luce puntuale + bagliore radiale a terra
  const fireCore = new THREE.Mesh(
    new THREE.SphereGeometry(1, 14, 14),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.15, 0.35) }));
  fireCore.visible = false;
  scene.add(fireCore);

  const fireLight = new THREE.PointLight(0xff6a1a, 0, 260, 1.8);
  scene.add(fireLight);

  const glowMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(1.0, 0.42, 0.1) }, uK: { value: 0 }, uTime: { value: 0 } },
    vertexShader: FLAME_VERT,
    fragmentShader: [
      'uniform vec3 uColor; uniform float uK; uniform float uTime; varying vec2 vUv;',
      'void main(){',
      '  vec2 q = vUv - 0.5; float r = length(q) * 2.0;',
      '  float a = smoothstep(1.0, 0.05, r) * smoothstep(0.0, 0.55, r);',
      '  a *= 0.78 + 0.22 * sin(uTime * 7.0 + r * 9.0);',
      '  gl_FragColor = vec4(uColor * a * uK * 1.5, a * uK * 0.85);',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glowMat);
  glowPlane.rotation.x = -Math.PI / 2;
  glowPlane.visible = false;
  glowPlane.renderOrder = 6;
  scene.add(glowPlane);

  /* braci e fumo: particelle shader-driven (nessun update CPU per-frame) */
  function makeBurstPointMat(additive, vertCode, fragCode, blending) {
    return new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uK: { value: 0 } },
      vertexShader: vertCode,
      fragmentShader: fragCode,
      transparent: true, depthWrite: false, blending,
    });
  }
  const MOTE_N = 130;
  const moteGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(MOTE_N * 3);
    const seed = new Float32Array(MOTE_N * 3);
    for (let i = 0; i < MOTE_N; i++) {
      pos[i * 3] = (rand(0, 1) - 0.5) * 14;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = (rand(0, 1) - 0.5) * 14;
      seed[i * 3] = rand(0, 1); seed[i * 3 + 1] = rand(0, 1); seed[i * 3 + 2] = rand(0, 1);
    }
    moteGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    moteGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  }
  const emberVert = [
    'attribute vec3 aSeed; uniform float uTime; uniform float uK;',
    'varying float vLife;',
    'void main(){',
    '  float life = fract(aSeed.x + uTime * (0.28 + aSeed.y * 0.42));',
    '  vLife = life;',
    '  vec3 p = position;',
    '  float ang = aSeed.z * 6.28318 + life * 4.0;',
    '  float rad = 1.5 + life * (5.0 + aSeed.y * 9.0);',
    '  p.x += cos(ang) * rad;',
    '  p.z += sin(ang) * rad * 0.8;',
    '  p.y += life * 26.0 + life * life * 12.0;',
    '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
    '  gl_Position = projectionMatrix * mv;',
    '  gl_PointSize = clamp((1.1 + aSeed.y * 1.9) * (1.0 - life * 0.55) * uK * (620.0 / max(-mv.z, 1.0)), 1.2, 14.0);',
    '}',
  ].join('\n');
  const emberFrag = [
    'uniform float uK; varying float vLife;',
    'void main(){',
    '  vec2 c = gl_PointCoord - 0.5; float d = length(c);',
    '  float a = smoothstep(0.5, 0.05, d) * smoothstep(1.0, 0.55, vLife);',
    '  if (a * uK < 0.004) discard;',
    '  vec3 col = mix(vec3(2.4, 0.85, 0.18), vec3(1.5, 0.28, 0.04), vLife);',
    '  gl_FragColor = vec4(col * a * uK, a);',
    '}',
  ].join('\n');
  const emberMat = makeBurstPointMat(true, emberVert, emberFrag, THREE.AdditiveBlending);
  const embers = new THREE.Points(moteGeo, emberMat);
  embers.visible = false;
  embers.frustumCulled = false;
  embers.renderOrder = 9;
  scene.add(embers);

  const SMOKE_N = 26;
  const smokeGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(SMOKE_N * 3);
    const seed = new Float32Array(SMOKE_N * 3);
    for (let i = 0; i < SMOKE_N; i++) {
      pos[i * 3] = (rand(0, 1) - 0.5) * 10;
      pos[i * 3 + 1] = 0;
      pos[i * 3 + 2] = (rand(0, 1) - 0.5) * 10;
      seed[i * 3] = rand(0, 1); seed[i * 3 + 1] = rand(0, 1); seed[i * 3 + 2] = rand(0, 1);
    }
    smokeGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    smokeGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  }
  const smokeVert = [
    'attribute vec3 aSeed; uniform float uTime; uniform float uK;',
    'varying float vLife;',
    'void main(){',
    '  float life = fract(aSeed.x + uTime * (0.055 + aSeed.y * 0.03));',
    '  vLife = life;',
    '  vec3 p = position;',
    '  p.x += sin(aSeed.z * 6.28 + life * 3.0) * (3.0 + life * 14.0);',
    '  p.z += cos(aSeed.z * 5.0 + life * 2.4) * (3.0 + life * 12.0);',
    '  p.y += 16.0 + life * 46.0;',
    '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
    '  gl_Position = projectionMatrix * mv;',
    '  gl_PointSize = clamp((12.0 + life * 30.0) * uK * (620.0 / max(-mv.z, 1.0)), 4.0, 320.0);',
    '}',
  ].join('\n');
  const smokeFrag = [
    'uniform float uK; varying float vLife;',
    'void main(){',
    '  vec2 c = gl_PointCoord - 0.5; float r = length(c) * 2.0;',
    '  float a = smoothstep(1.0, 0.15, r) * smoothstep(0.0, 0.18, vLife) * smoothstep(1.0, 0.45, vLife);',
    '  a *= 0.26;',
    '  if (a * uK < 0.003) discard;',
    '  vec3 col = mix(vec3(0.13, 0.11, 0.10), vec3(0.32, 0.30, 0.30), vLife);',
    '  gl_FragColor = vec4(col, a * uK);',
    '}',
  ].join('\n');
  const smokeMat = makeBurstPointMat(false, smokeVert, smokeFrag, THREE.NormalBlending);
  const smoke = new THREE.Points(smokeGeo, smokeMat);
  smoke.visible = false;
  smoke.frustumCulled = false;
  smoke.renderOrder = 7;
  scene.add(smoke);

  /* ---------- fulmini: saetta LineSegments + flash cielo/luci ---------- */
  const BOLT_CAP = 64;                          // coppie di vertici (segmenti)
  const boltPos = new Float32Array(BOLT_CAP * 2 * 3);
  const boltGeo = new THREE.BufferGeometry();
  const boltAttr = new THREE.BufferAttribute(boltPos, 3);
  boltAttr.setUsage(THREE.DynamicDrawUsage);
  boltGeo.setAttribute('position', boltAttr);
  boltGeo.setDrawRange(0, 0);
  const boltMat = new THREE.LineBasicMaterial({
    color: new THREE.Color(2.6, 3.3, 4.8),       // HDR: supera la soglia bloom
    transparent: true, opacity: 0, fog: false,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const bolt = new THREE.LineSegments(boltGeo, boltMat);
  bolt.frustumCulled = false;
  bolt.visible = false;
  bolt.renderOrder = 12;
  scene.add(bolt);

  /* stato fulmini: accumulatore Poisson, impulsi del flash (doppio/triplo lampo) */
  let boltAcc = 0;
  let flashClock = 0, flashCur = 0, flashAtten = 1, pulseN = 0;
  const pulseAt = [0, 0, 0], pulseAmp = [0, 0, 0], pulseDur = [0, 0, 0];
  const _fwd = new THREE.Vector3();

  function pushBoltSeg(ax, ay, az, bx, by, bz, w) {
    if (w >= BOLT_CAP) return w;
    const o = w * 6;
    boltPos[o] = ax; boltPos[o + 1] = ay; boltPos[o + 2] = az;
    boltPos[o + 3] = bx; boltPos[o + 4] = by; boltPos[o + 5] = bz;
    return w + 1;
  }

  /* rigenera la saetta davanti alla camera (o dentro la cella localizzata),
     dal cielo a terra */
  function triggerStrike() {
    const lim = WORLD * 0.92;
    const cell = stormCell();
    let bx, bz, topY, gx, gz;
    if (cell) {
      // temporale localizzato: la saetta cade dentro la cella (x,z ± r)
      const cr = Math.max(10, cell.r);
      bx = clamp(cell.x + vr(-1, 1) * cr * 0.85, -lim, lim);
      bz = clamp(cell.z + vr(-1, 1) * cr * 0.85, -lim, lim);
      topY = groundH(cell.x, cell.z) + cellHeight(cr) * vr(0.72, 0.98);
      gx = clamp(bx + vr(-1, 1) * cr * 0.22, -lim, lim);
      gz = clamp(bz + vr(-1, 1) * cr * 0.22, -lim, lim);
      // il flash globale resta ma si attenua con la distanza camera-cella
      const dc = Math.hypot(camera.position.x - cell.x, camera.position.z - cell.z);
      flashAtten = clamp(1 - Math.max(0, dc - cr) / 1200, 0.35, 1);
    } else {
      flashAtten = 1;
      const cx = camera.position.x, cz = camera.position.z;
      camera.getWorldDirection(_fwd);
      _fwd.y = 0;
      let fl = Math.hypot(_fwd.x, _fwd.z);
      if (fl < 1e-4) { _fwd.set(0, 0, -1); fl = 1; }
      _fwd.x /= fl; _fwd.z /= fl;
      const dist = vr(140, 380);
      const side = vr(-190, 190);
      bx = clamp(cx + _fwd.x * dist - _fwd.z * side, -lim, lim);
      bz = clamp(cz + _fwd.z * dist + _fwd.x * side, -lim, lim);
      topY = vr(130, 190);
      gx = clamp(bx + vr(-35, 35), -lim, lim);
      gz = clamp(bz + vr(-35, 35), -lim, lim);
    }
    const gy = groundH(gx, gz);
    const nSeg = Math.round(vr(10, 18));
    const spread = vr(10, 24);
    let w = 0;
    let px = bx, py = topY, pz = bz;
    const branchAt = 3 + Math.floor(vr(0, Math.max(1, nSeg - 6)));
    let brX = 0, brY = 0, brZ = 0, hasBranch = false;
    for (let i = 1; i <= nSeg; i++) {
      const f = i / nSeg;
      let nx, ny, nz;
      if (i === nSeg) { nx = gx; ny = gy; nz = gz; }
      else {
        const amp = spread * (0.35 + 0.65 * (1 - f * 0.55));
        nx = bx + (gx - bx) * f + vr(-1, 1) * amp;
        nz = bz + (gz - bz) * f + vr(-1, 1) * amp;
        ny = topY + (gy - topY) * f + vr(-5, 5);
      }
      w = pushBoltSeg(px, py, pz, nx, ny, nz, w);
      px = nx; py = ny; pz = nz;
      if (i === branchAt) { brX = nx; brY = ny; brZ = nz; hasBranch = true; }
    }
    // ramo secondario: si stacca a metà e scende di lato
    if (hasBranch) {
      const bSeg = Math.round(vr(4, 8));
      const ang = vr(0, Math.PI * 2);
      const reach = vr(35, 90), drop = vr(40, 90);
      const ex = brX + Math.cos(ang) * reach, ez = brZ + Math.sin(ang) * reach;
      const b0y = brY;
      let px2 = brX, py2 = brY, pz2 = brZ;
      for (let j = 1; j <= bSeg; j++) {
        const f = j / bSeg;
        const nx = brX + (ex - brX) * f + vr(-1, 1) * 7;
        const nz = brZ + (ez - brZ) * f + vr(-1, 1) * 7;
        let ny = b0y - drop * f + vr(-4, 4);
        ny = Math.max(ny, groundH(nx, nz));
        w = pushBoltSeg(px2, py2, pz2, nx, ny, nz, w);
        px2 = nx; py2 = ny; pz2 = nz;
      }
    }
    boltGeo.setDrawRange(0, w * 2);
    boltAttr.needsUpdate = true;
    bolt.visible = w > 0;
    // impulsi del lampo: 2-3 flicker ravvicinati, decadimento rapido
    flashClock = 0;
    pulseN = vr(0, 1) < 0.55 ? 3 : 2;
    let tc = 0;
    for (let k = 0; k < pulseN; k++) {
      pulseAt[k] = tc;
      pulseAmp[k] = k === 0 ? 1 : vr(0.45, 0.9);
      pulseDur[k] = vr(0.06, 0.09);
      tc += vr(0.065, 0.10);
    }
  }

  /* rate Poisson per tipo di evento: solo temporale/tempesta (stormPower > 0.25) */
  function updateLightning(dt) {
    const s = ST.storm;
    const sp = stormPower();
    let rate = 0;
    if (s && sp > 0.25) {
      if (s.type === 'storm') rate = 0.30 + 0.15 * sp;   // ~0.30-0.45 colpi/s
      else if (s.type === 'rain') rate = 0.05;
    }
    if (rate > 0) {
      boltAcc += rate * dt;
      if (boltAcc >= 1) { boltAcc -= 1; triggerStrike(); }
    } else {
      boltAcc = 0;
    }
    // envelope del lampo: max dei 2-3 impulsi attivi, decade da solo fino a 0.
    // Calcolata PRIMA di avanzare flashClock: cosi' il colpo ha il picco (1.0)
    // nel frame stesso dello scatto anche a fps bassi (dt clampato a 0.05).
    let fl = 0;
    for (let k = 0; k < pulseN; k++) {
      const age = flashClock - pulseAt[k];
      if (age >= 0 && age < pulseDur[k]) {
        const x = 1 - age / pulseDur[k];
        const v = pulseAmp[k] * x * x;
        if (v > fl) fl = v;
      }
    }
    flashCur = fl;
    if (fl > 0.02) {
      bolt.visible = true;
      boltMat.opacity = clamp(fl * 1.35, 0, 1);
    } else {
      bolt.visible = false;
      boltMat.opacity = 0;
    }
    flashClock += dt;
  }

  /* ---------- neve d'inverno: particelle shader-driven attorno alla camera ---------- */
  const snowMobile = (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
    || Math.min(globalThis.innerWidth || 1280, globalThis.innerHeight || 720) < 700;
  const SNOW_N = snowMobile ? 300 : 750;
  const SNOW_R = 95, SNOW_H = 150;
  const snowGeo = new THREE.BufferGeometry();
  {
    const pos = new Float32Array(SNOW_N * 3);
    const seed = new Float32Array(SNOW_N * 3);
    for (let i = 0; i < SNOW_N; i++) {
      pos[i * 3] = vr(-SNOW_R, SNOW_R);
      pos[i * 3 + 1] = vr(0, SNOW_H);
      pos[i * 3 + 2] = vr(-SNOW_R, SNOW_R);
      seed[i * 3] = vr(0.6, 1.4);       // velocità di caduta
      seed[i * 3 + 1] = vr(0, 1);       // fase deriva
      seed[i * 3 + 2] = vr(0.55, 1.25); // dimensione
    }
    snowGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
  }
  const snowMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uK: { value: 0 }, uFall: { value: 14 },
      uWind: { value: new THREE.Vector2(0, 0) },
      uBoxR: { value: SNOW_R }, uBoxH: { value: SNOW_H },
      uDpr: { value: 1 }, uColor: { value: new THREE.Color(0.92, 0.96, 1.0) },
    },
    vertexShader: [
      'attribute vec3 aSeed;',
      'uniform float uTime; uniform float uK; uniform float uFall;',
      'uniform vec2 uWind; uniform float uBoxR; uniform float uBoxH; uniform float uDpr;',
      'varying float vA;',
      'void main(){',
      '  vec3 p = position;',
      '  float t = uTime;',
      '  float fall = uFall * (0.65 + aSeed.x * 0.55);',
      '  p.y = mod(position.y - t * fall, uBoxH);',
      '  float wx = uWind.x + sin(t * 0.7 + aSeed.y * 6.28318) * 1.8;',
      '  float wz = uWind.y + cos(t * 0.55 + aSeed.y * 6.28318) * 1.8;',
      '  p.x = mod(position.x + t * wx + uBoxR, 2.0 * uBoxR) - uBoxR;',
      '  p.z = mod(position.z + t * wz + uBoxR, 2.0 * uBoxR) - uBoxR;',
      '  vec4 mv = modelViewMatrix * vec4(p, 1.0);',
      '  gl_Position = projectionMatrix * mv;',
      '  float dist = max(-mv.z, 2.0);',
      '  gl_PointSize = clamp((1.1 + aSeed.z * 1.5) * uDpr * (520.0 / dist), 1.0, 26.0);',
      '  float edge = 1.0 - smoothstep(uBoxR * 0.72, uBoxR, max(abs(p.x), abs(p.z)));',
      '  float low = smoothstep(0.0, 5.0, p.y);',
      '  float far = 1.0 - smoothstep(180.0, 320.0, dist);',
      '  vA = uK * edge * low * far;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor; varying float vA;',
      'void main(){',
      '  vec2 c = gl_PointCoord - 0.5; float d = length(c);',
      '  float a = smoothstep(0.5, 0.12, d);',
      '  if (a * vA < 0.004) discard;',
      '  gl_FragColor = vec4(uColor * (0.85 + 0.25 * a), a * vA);',
      '}',
    ].join('\n'),
    transparent: true, depthWrite: false, depthTest: true, blending: THREE.NormalBlending,
  });
  const snow = new THREE.Points(snowGeo, snowMat);
  snow.visible = false;
  snow.frustumCulled = false;
  snow.renderOrder = 4;
  scene.add(snow);
  let snowTime = 0, snowKCur = 0;
  const snowDayC = new THREE.Color(0.92, 0.96, 1.0);
  const snowNightC = new THREE.Color(0.36, 0.44, 0.6);
  const snowCol = new THREE.Color();

  /* peso neve: inverno pieno, fade dolce nella parte finale di autunno/inverno
     (stessa semantica di ST.seasonBlend usata da applySeasons in scene.js) */
  function winterSnowWeight() {
    const b = ST.seasonBlend < 1 ? ST.seasonBlend : 0;
    if (ST.seasonIdx === 3) return 1 - b;
    if (ST.seasonIdx === 2) return b;
    return 0;
  }

  function updateSnow(dt) {
    snowTime += dt;
    const wk = winterSnowWeight();
    if (wk <= 0.01) {
      snowKCur = 0;
      snow.visible = false;
      return;
    }
    const sp = stormPower();
    const we = wxNow();
    const wmul = we ? we.wind / 0.6 : 0;
    // più fitta col maltempo/inverno, caduta e deriva col vento
    snowKCur = wk * (0.5 + 0.4 * clamp(sp * 0.8 + wmul * 0.35, 0, 1));
    const wAng = ST.storm ? ST.storm.wind : 0;
    const wSpd = 3.0 + sp * 24 * (0.6 + wmul * 0.4);
    snowMat.uniforms.uTime.value = snowTime;
    snowMat.uniforms.uK.value = snowKCur;
    snowMat.uniforms.uFall.value = 12 + sp * 9 * (0.6 + wmul * 0.4);
    snowMat.uniforms.uWind.value.set(Math.cos(wAng) * wSpd, Math.sin(wAng) * wSpd);
    snowMat.uniforms.uDpr.value = Math.min(globalThis.devicePixelRatio || 1, 2);
    snowCol.copy(snowNightC).lerp(snowDayC, clamp(1 - (ST.night || 0) * 0.72, 0, 1));
    snowMat.uniforms.uColor.value.copy(snowCol);
    snow.position.set(camera.position.x, 0, camera.position.z);
    snow.visible = true;
  }

  /* aggiorna il fuoco: ramp-in/out di 2s, fiamme billboard, braci, luce.
     Niente fire (ST.fire null) -> tutto nascosto (il reset estingue). */
  function updateFireVis(dt) {
    const f = ST.fire;
    if (!f) {
      fireCore.visible = glowPlane.visible = embers.visible = smoke.visible = false;
      for (const fl of flames) fl.mesh.visible = false;
      fireLight.intensity = 0;
      return;
    }
    const k = clamp(Math.min(f.t, f.dur - f.t) / 2, 0, 1);      // ramp-in/out
    const t = ST.simT;
    const pulse = 0.86 + 0.10 * Math.sin(t * 9.3) + 0.04 * Math.sin(t * 23.7);
    const y = groundH(f.x, f.z);

    fireCore.visible = glowPlane.visible = embers.visible = smoke.visible = true;
    fireCore.position.set(f.x, y + 5.5, f.z);
    fireCore.scale.setScalar(2.6 * k * pulse);

    // fiamme: plane billboard verso la camera, ancorate a terra
    for (const fl of flames) {
      const sp = fl.spec;
      fl.mesh.visible = k > 0.01;
      fl.mesh.position.set(f.x + sp.ox * k, y + sp.oy * k * (0.9 + 0.1 * pulse), f.z);
      fl.mesh.quaternion.copy(camera.quaternion);
      fl.mesh.scale.set(sp.w * k, sp.h * k * (0.92 + 0.08 * pulse), 1);
      fl.mat.uniforms.uTime.value = t;
      fl.mat.uniforms.uK.value = k;
    }

    // bagliore a terra
    glowPlane.position.set(f.x, y + 0.45, f.z);
    glowPlane.scale.setScalar(CFG.fire.radius * 3.0 * k);
    glowMat.uniforms.uK.value = k;
    glowMat.uniforms.uTime.value = t;

    // braci e fumo: origine al suolo, seguono il fuoco
    embers.position.set(f.x, y + 1.0, f.z);
    embers.material.uniforms.uTime.value = t;
    embers.material.uniforms.uK.value = k;
    smoke.position.set(f.x, y, f.z);
    smoke.material.uniforms.uTime.value = t;
    smoke.material.uniforms.uK.value = k;

    fireLight.position.set(f.x, y + 12, f.z);
    fireLight.intensity = 1350 * k * pulse;
    fireLight.color.setRGB(1.0, 0.42 + 0.08 * pulse, 0.12);
  }

  function updateRain(dt) {
    // fulmini e neve girano sempre, anche senza pioggia visibile
    updateLightning(dt);
    updateSnow(dt);
    const sp = stormPower();
    const we = wxNow();
    const rainK = we ? we.rain : 0;                 // siccità/caldo: niente particelle
    const cell = stormCell();
    updateCell(dt, cell, sp, rainK);
    // d'inverno la neve prende parte del volume: meno gocce per non eccedere
    const op = sp * 0.62 * rainK * (1 - snowKCur * 0.45);
    rainMat.uniforms.uOpacity.value = op;
    rainLines.material.uniforms.uOpacity.value = op;
    rainLines.visible = op > 0.012;
    if (!rainLines.visible) return;
    const w = ST.storm ? ST.storm.wind : 0;
    const windK = we ? we.wind / 0.6 : 0;          // tempesta = riferimento (invariata)
    const wx = Math.cos(w) * 16 * sp * windK, wz = Math.sin(w) * 16 * sp * windK;
    let cx = camera.position.x, cz = camera.position.z;
    if (cell) {
      // localizzato: gocce attorno alla camera solo se dentro/entro ~r+RAIN_R;
      // se la camera è lontana il volume segue la cella (centro inseguito in
      // modo morbido: nessun salto di wrap)
      const dcx = camera.position.x - cell.x, dcz = camera.position.z - cell.z;
      if (Math.hypot(dcx, dcz) > cell.r + RAIN_R) {
        const k = Math.min(1, dt * 1.8);
        rainCx += (cell.x - rainCx) * k;
        rainCz += (cell.z - rainCz) * k;
        cx = rainCx; cz = rainCz;
      } else {
        rainCx = camera.position.x; rainCz = camera.position.z;
      }
    }
    const attr = rainGeo.attributes.position;
    const arr = attr.array;
    const fallMul = 0.55 + sp * 0.55;
    for (let i = 0; i < rainActiveN; i++) {
      const o = i * 3;
      let x = rainBase[o] + wx * dt;
      let y = rainBase[o + 1] - rainVel[i] * fallMul * dt;
      let z = rainBase[o + 2] + wz * dt;
      if (y < 0.2 || Math.abs(x - cx) > RAIN_R || Math.abs(z - cz) > RAIN_R) {
        y = 55 + rand(0, 35);
        x = cx + rand(-RAIN_R, RAIN_R);
        z = cz + rand(-RAIN_R, RAIN_R);
      }
      rainBase[o] = x; rainBase[o + 1] = y; rainBase[o + 2] = z;
      // scia: coda sopra la goccia lungo la direzione di moto (vento + caduta)
      const vy = -rainVel[i] * fallMul;
      const inv = 1 / Math.hypot(wx, vy, wz);
      const len = (2.4 + sp * 1.8);
      const tx = x - wx * inv * len, ty = y - vy * inv * len, tz = z - wz * inv * len;
      const v = i * 6;
      arr[v] = tx; arr[v + 1] = ty; arr[v + 2] = tz;
      arr[v + 3] = x; arr[v + 4] = y; arr[v + 5] = z;
    }
    attr.needsUpdate = true;
  }

  /* qualità effetti (0 bassa, 1 media, 2 alta): riduce solo il drawRange
     di pioggia/neve/braci/fumo, senza ricreare materiali o buffer */
  const FX_FRAC = [0.35, 0.65, 1];
  let rainActiveN = RAIN_N;
  function setFxQuality(level) {
    const lv = level | 0;
    const cl = lv < 0 ? 0 : lv > 2 ? 2 : lv;
    const f = FX_FRAC[cl];
    rainActiveN = Math.max(120, Math.floor(RAIN_N * f));
    rainGeo.setDrawRange(0, rainActiveN * 2);
    snowGeo.setDrawRange(0, Math.max(40, Math.floor(SNOW_N * f)));
    moteGeo.setDrawRange(0, Math.max(12, Math.floor(MOTE_N * f)));
    smokeGeo.setDrawRange(0, Math.max(6, Math.floor(SMOKE_N * f)));
  }
  setFxQuality(2);

  return {
    updateFireVis, updateRain,
    flashLevel: () => flashCur * flashAtten,
    setFxQuality,
  };
}

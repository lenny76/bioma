// Effetti visivi meteo: pioggia (scie in LineSegments con alpha sfumata) e fuoco
// (fiamme procedurali billboard + braci + fumo + luce pulsante + bagliore a terra).
// Creati una volta e aggiunti alla scena; le funzioni di update sono restituite
// e ri-esportate da scene.js (unica API verso main.js).
import * as THREE from 'three';
import { CFG, rand, clamp } from './config.js';
import { ST } from './state.js';
import { heightAt } from './terrain.js';

const FRACT = v => v - Math.floor(v);

/* stormPower/wxNow sono funzioni della scena (di stato ST): iniettate dal
   chiamante per evitare import circolari scene.js <- scene-visuals.js. */
export function createWeatherVisuals({ scene, camera, stormPower, wxNow, groundH = heightAt }) {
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
    const sp = stormPower();
    const we = wxNow();
    const rainK = we ? we.rain : 0;                 // siccità/caldo: niente particelle
    const op = sp * 0.62 * rainK;
    rainMat.uniforms.uOpacity.value = op;
    rainLines.material.uniforms.uOpacity.value = op;
    rainLines.visible = op > 0.012;
    if (!rainLines.visible) return;
    const w = ST.storm.wind;
    const windK = we.wind / 0.6;                    // tempesta = riferimento (invariata)
    const wx = Math.cos(w) * 16 * sp * windK, wz = Math.sin(w) * 16 * sp * windK;
    const cx = camera.position.x, cz = camera.position.z;
    const attr = rainGeo.attributes.position;
    const arr = attr.array;
    const fallMul = 0.55 + sp * 0.55;
    for (let i = 0; i < RAIN_N; i++) {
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

  return { updateFireVis, updateRain };
}

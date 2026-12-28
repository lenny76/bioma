// Acqua e fiumi (browser-only, three.js): shader con onde procedurali, Fresnel
// del cielo, glint solare, profondita reale dal heightmap (costa turchese +
// schiuma di battigia + trasparenza sul fondale) e nebbia atmosferica.
// Il mare campiona le quote dei vertici della mesh del terreno.
import * as THREE from 'three';
import { WORLD, WATER_Y } from './config.js';

const VERT = [
  'varying vec3 vWorldPos; varying vec2 vUv;',
  'void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0); vWorldPos = wp.xyz;',
  ' gl_Position = projectionMatrix * viewMatrix * wp; }',
].join('\n');

const RIVER_VERT = [
  'attribute float aRapids; varying vec3 vWorldPos; varying vec2 vUv; varying float vRapids;',
  'void main(){ vUv = uv; vRapids = aRapids; vec4 wp = modelMatrix * vec4(position, 1.0); vWorldPos = wp.xyz;',
  ' gl_Position = projectionMatrix * viewMatrix * wp; }',
].join('\n');

/* Corpo comune (colore, Fresnel, sole, nebbia) condiviso da mare e fiumi. */
const WATER_COMMON = [
  'uniform float uTime; uniform vec3 uSunDir; uniform vec3 uSunColor; uniform vec3 uZenith; uniform vec3 uHorizon;',
  'uniform vec3 uFogColor; uniform float uSunVis; uniform float uFogDensity; uniform float uNight;',
  'varying vec3 vWorldPos; varying vec2 vUv;',
  'vec3 skyReflect(vec3 r){ return mix(uHorizon, uZenith, clamp(r.y * 1.4, 0.0, 1.0)); }',
  'vec3 applyFog(vec3 col, vec3 wpos){ float d = length(cameraPosition - wpos); float f = 1.0 - exp(-uFogDensity * uFogDensity * d * d); return mix(col, uFogColor, clamp(f, 0.0, 1.0)); }',
].join('\n');

const OCEAN_FRAG = [
  WATER_COMMON,
  'uniform sampler2D uHeightMap; uniform float uSeaLevel; uniform float uTerrainSize;',
  // Stessa griglia e stessa diagonale di PlaneGeometry e meshHeightAt.
  'float groundHeight(vec2 p){',
  '  ivec2 last = textureSize(uHeightMap, 0) - 1;',
  '  vec2 grid = clamp(p / uTerrainSize + 0.5, 0.0, 1.0) * vec2(last);',
  '  ivec2 i = min(ivec2(grid), last - 1);',
  '  vec2 f = grid - vec2(i);',
  '  float h10 = texelFetch(uHeightMap, i + ivec2(1, 0), 0).r;',
  '  float h01 = texelFetch(uHeightMap, i + ivec2(0, 1), 0).r;',
  '  if (f.x + f.y <= 1.0) {',
  '    float h00 = texelFetch(uHeightMap, i, 0).r;',
  '    return h00 + dot(vec2(h10, h01) - h00, f);',
  '  }',
  '  float h11 = texelFetch(uHeightMap, i + ivec2(1), 0).r;',
  '  return h11 + dot(vec2(h01, h10) - h11, 1.0 - f);',
  '}',
  'vec2 waveNormal(vec2 p, float t){',
  '  float nx = sin(p.x * 1.35 + t * 1.05 + sin(p.y * 1.8 - t * 0.7) * 0.8) * 0.060',
  '           + sin(p.x * 0.52 - t * 0.62 + p.y * 0.31) * 0.038',
  '           + sin(p.x * 5.2 + p.y * 2.7 + t * 2.4) * 0.016',
  '           + cos(p.y * 11.0 - t * 3.1) * 0.008;',
  '  float nz = cos(p.y * 1.55 - t * 1.20 + sin(p.x * 1.25 + t * 0.55) * 0.8) * 0.060',
  '           + cos(p.y * 0.58 + t * 0.72 + p.x * 0.27) * 0.038',
  '           + cos(p.y * 5.6 - p.x * 2.2 - t * 2.1) * 0.016',
  '           + sin(p.x * 12.5 + t * 3.4) * 0.008;',
  '  return vec2(nx, nz);',
  '}',
  'void main(){',
  '  vec2 wuv = vWorldPos.xz * 0.017;',
  '  vec2 wn = waveNormal(wuv, uTime);',
  '  vec3 n = normalize(vec3(wn.x, 1.0, wn.y));',
  '  vec3 V = normalize(cameraPosition - vWorldPos);',
  '  float ndv = max(dot(n, V), 0.0);',
  '  float fres = 0.025 + 0.975 * pow(1.0 - ndv, 5.0);',
  // Sfumatura sul lato bagnato: elimina la fascia quasi complanare e
  // allarga il bordo quanto basta quando la costa occupa pochi pixel.
  '  float signedDepth = uSeaLevel - groundHeight(vWorldPos.xz);',
  '  float shorelineWidth = clamp(fwidth(signedDepth), 0.045, 0.65);',
  '  float coverage = smoothstep(0.0, shorelineWidth, signedDepth);',
  '  float depth = max(0.0, signedDepth);',
  '  float shallow = exp(-depth * 0.33);',
  // colore corpo: turchese chiaro in secca -> blu profondo; di notte piu cupo
  '  vec3 deepC = mix(vec3(0.012, 0.085, 0.155), vec3(0.006, 0.028, 0.075), uNight);',
  '  vec3 shallowC = mix(vec3(0.055, 0.38, 0.37), vec3(0.025, 0.12, 0.19), uNight * 0.75);',
  '  vec3 body = mix(deepC, shallowC, shallow * 0.92);',
  // luce diffusa/sub-surface del sole (semplice, scalata da uSunVis)
  '  body += uSunColor * vec3(0.018, 0.055, 0.045) * uSunVis * (0.4 + shallow);',
  // riflesso del cielo
  '  vec3 R = reflect(-V, n); R.y = abs(R.y);',
  '  vec3 refl = skyReflect(R);',
  '  vec3 col = mix(body, refl, fres * 0.86);',
  // glint solare: lobo largo + scintilla HDR (bloom)
  '  float sd = max(dot(R, normalize(uSunDir)), 0.0);',
  '  float spec = pow(sd, 90.0) * 0.55 + pow(sd, 900.0) * 3.2;',
  '  col += uSunColor * spec * uSunVis * (0.35 + 0.65 * smoothstep(0.0, 0.15, depth));',
  // Attenua le increspature della schiuma prima che diventino sub-pixel.
  '  vec2 foamPhase = vWorldPos.xz * vec2(0.42, 0.37) + uTime * vec2(1.25, -1.05);',
  '  vec2 phaseWidth = fwidth(foamPhase);',
  '  float detail = 1.0 - smoothstep(0.45, 1.55, max(phaseWidth.x, phaseWidth.y));',
  '  float fnoise = sin(foamPhase.x) * sin(foamPhase.y) * detail;',
  '  float shore = 1.0 - smoothstep(0.12, 0.95, depth + fnoise * 0.08);',
  '  float foam = shore * (0.46 + 0.24 * fnoise);',
  '  col = mix(col, vec3(0.82, 0.92, 0.95) * (1.0 - uNight * 0.40), foam * 0.56);',
  // trasparenza: fondale visibile in secca, pieno in mare aperto
  '  float alpha = mix(0.96, 0.46, shallow * 0.95);',
  '  alpha = max(alpha, foam * 0.85);',
  '  col = applyFog(col, vWorldPos);',
  '  gl_FragColor = vec4(col, alpha * coverage);',
  '}',
].join('\n');

const RIVER_FRAG = [
  WATER_COMMON,
  'uniform vec3 uRiverDeep; uniform vec3 uRiverShallow; uniform float uIce;',
  'varying float vRapids;',
  'void main(){',
  '  float t = uTime * (1.0 - uIce * 0.85);',   // ghiaccio: corrente rallentata/quasi ferma
  '  float rap = smoothstep(0.20, 0.90, vRapids);',
  // flusso lungo la polilinea (vUv.y = lunghezza * 0.12) + increspature lente
  '  float f1 = sin(vUv.y * 3.4 - t * 1.9 + sin(vUv.x * 9.42 + vUv.y * 0.6) * 1.3);',
  '  float f2 = sin(vUv.y * 7.0 - t * 3.0 + sin(vUv.x * 18.85) * 1.1);',
  '  float edge = abs(vUv.x - 0.5) * 2.0;',           // 0 centro, 1 bordo
  '  float edgeW = smoothstep(1.0, 0.62, edge);',      // 1 centro, 0 sponda
  '  vec3 n = normalize(vec3(f1 * 0.07 + f2 * 0.03, 1.0, f2 * 0.06));',
  '  vec3 V = normalize(cameraPosition - vWorldPos);',
  '  float ndv = max(dot(n, V), 0.0);',
  '  float fres = 0.04 + 0.96 * pow(1.0 - ndv, 3.2);',
  '  vec3 body = mix(uRiverDeep, uRiverShallow, (0.25 + 0.75 * edgeW) * 0.7 + 0.12 * f1);',
  '  body *= (1.0 - uNight * 0.5);',
  '  vec3 R = reflect(-V, n); R.y = abs(R.y);',
  '  vec3 col = mix(body, skyReflect(R) * 0.82, fres * 0.48);',
  '  float sd = max(dot(R, normalize(uSunDir)), 0.0);',
  '  col += uSunColor * (pow(sd, 70.0) * 0.18 + pow(sd, 420.0) * 0.5) * uSunVis;',
  // corrente: sottili streak chiare al centro + velo di schiuma solo a riva
  '  float streak = smoothstep(0.92, 1.0, sin(vUv.y * 5.0 - t * 2.6 + sin(vUv.x * 9.42) * 1.5 + edge) * 0.5 + 0.5) * edgeW * 0.10;',
  '  float foamEdge = smoothstep(0.88, 0.99, edge) * (0.45 + 0.35 * f1) * 0.36;',
  // rapide: dove il fiume scende, schiuma piu' fitta e corrente piu' vorticosa
  '  float rf1 = sin(vUv.y * 8.5 - t * 5.2 + sin(vUv.x * 14.0) * 2.0);',
  '  float rf2 = sin(vUv.y * 15.0 - t * 7.0 + vUv.x * 9.0);',
  '  float rapidFoam = rap * (0.35 + 0.45 * smoothstep(-0.2, 0.7, rf1 * 0.6 + rf2 * 0.4));',
  '  float foam = clamp(streak + foamEdge + rapidFoam, 0.0, 1.0);',
  '  vec3 foamC = mix(vec3(0.72, 0.88, 0.94) * (0.5 + 0.5 * (1.0 - uNight * 0.7)), vec3(0.95, 0.99, 1.0), rap) * (1.0 - uNight * 0.35);',
  '  col = mix(col, foamC, clamp(foam * (0.34 + rap * 0.32), 0.0, 0.85));',
  // inverno: ghiaccio lungo le rive e placche sul pelo dell'acqua (uIce 0..1)
  '  float icePatch = sin(vUv.y * 2.6 + 1.7) * sin(vUv.x * 9.42 - vUv.y * 0.9) * 0.5 + 0.5;',
  '  float iceK = clamp(uIce * (0.42 + 0.48 * smoothstep(0.55, 0.95, edge) + 0.38 * icePatch), 0.0, 0.92);',
  '  vec3 iceC = vec3(0.78, 0.87, 0.93) * (0.55 + 0.45 * (1.0 - uNight * 0.6));',
  '  col = mix(col, iceC, iceK * 0.72);',
  '  float alpha = (0.88 + 0.06 * edgeW) * smoothstep(1.0, 0.74, edge) + foam * 0.05 + iceK * 0.06;',
  '  col = applyFog(col, vWorldPos);',
  '  gl_FragColor = vec4(col, alpha);',
  '}',
].join('\n');

function baseUniforms() {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) },
    uSunColor: { value: new THREE.Color(0xfff0c8) },
    uZenith: { value: new THREE.Color(0x2e6fc8) },
    uHorizon: { value: new THREE.Color(0xa8d0ec) },
    uFogColor: { value: new THREE.Color(0xa8d0ec) },
    uSunVis: { value: 1 },
    uFogDensity: { value: 0.00042 },
    uNight: { value: 0 },
    uIce: { value: 0 },
  };
}

export function createWater({ scene, heightTexture, terrainSize }) {
  const uOcean = {
    ...baseUniforms(),
    uHeightMap: { value: heightTexture },
    uSeaLevel: { value: WATER_Y },
    uTerrainSize: { value: terrainSize },
  };
  const oceanMat = new THREE.ShaderMaterial({
    uniforms: uOcean,
    vertexShader: VERT,
    fragmentShader: OCEAN_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WORLD * 5.2, WORLD * 5.2, 1, 1), oceanMat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = WATER_Y;
  mesh.renderOrder = 1;
  scene.add(mesh);

  const uRiver = {
    ...baseUniforms(),
    uRiverDeep: { value: new THREE.Color(0x052a3a) },
    uRiverShallow: { value: new THREE.Color(0x0e5f70) },
  };
  const riverMat = new THREE.ShaderMaterial({
    uniforms: uRiver,
    vertexShader: RIVER_VERT,
    fragmentShader: RIVER_FRAG,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  let t = 0;
  /* env: { time, sunDir, sunColor, sunVis, zenith, horizon, fogColor, fogDensity, night } */
  function update(dt, env) {
    t = env.time !== undefined ? env.time : t + dt;
    for (const u of [uOcean, uRiver]) {
      u.uTime.value = t;
      u.uSunDir.value.copy(env.sunDir).normalize();
      u.uSunColor.value.copy(env.sunColor);
      u.uSunVis.value = env.sunVis;
      u.uZenith.value.copy(env.zenith);
      u.uHorizon.value.copy(env.horizon);
      u.uFogColor.value.copy(env.fogColor);
      u.uFogDensity.value = env.fogDensity;
      u.uNight.value = env.night;
      u.uIce.value = env.ice || 0;
    }
  }

  return { mesh, riverMat, update };
}

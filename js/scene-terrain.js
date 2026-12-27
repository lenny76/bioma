// Terreno 3D (browser-only, three.js): heightmap sul piano (SEG 256), palette
// stagionale con neve solo in quota e materiale PBR con dettaglio procedurale
// (roccia sui pendii, variazione cromatica, luccichio neve, ombre di nuvole).
// Modulo separato da scene.js: espone la mesh pickabile e le funzioni di
// rebuild/refresh chiamate da scene.js su cambio seed e stagione.
import * as THREE from 'three';
import { WORLD, WATER_Y, SEASONS, clamp } from './config.js';
import { heightAt, moistureAt } from './terrain.js';

const SEG = 256, TSIZE = WORLD * 2.6;

/* ruota di colore senza allocazioni: tmpA/tmpB/tmpC sono scratch */
const cWetSand = new THREE.Color(0x6f6250);
const cSand = new THREE.Color(0x9a865e);
const cDeep = new THREE.Color(0x274a5c);
const cDry = new THREE.Color(0x96894f);
const cRock = new THREE.Color(0x70737a);
const cSnow = new THREE.Color(0xf3f8fc);

/* Palette visiva per stagione: SEASONS in config.js resta la sorgente dei
   colori e di snowLine; qui si aggiungono solo le tinte ausiliarie (sabbia
   bagnata, secco) e la sfumatura della neve in quota. */
function seasonColor(h, s, m, gate, patch, out, x, z) {
  if (h < WATER_Y) {
    // fondale: sabbia bagnata/blu profondo sotto il pelo dell'acqua
    const k = clamp((h - (WATER_Y - 3.5)) / 3.5, 0, 1);
    out.copy(cDeep).lerp(cWetSand, k * 0.75);
    return 0;
  }
  if (h < WATER_Y + 0.9) {
    // battigia: sabbia chiara che sfuma nell'erba
    const k = clamp((h - (WATER_Y + 0.15)) / 1.1, 0, 1);
    out.copy(cWetSand).lerp(cSand, clamp((h - WATER_Y) / 1.4, 0, 1));
    if (k > 0) out.lerp(tmpGrass(s, m, h, x, z, gate), k * k * (3 - 2 * k));
    return 0;
  }
  // quota bassa: prato con chiazze secche (bioma arido) e avvallamenti piu scuri
  const g = tmpGrass(s, m, h, x, z, gate);
  if (h < 5.0) {
    const rk = clamp((h - 3.8) / 2.2, 0, 1);
    out.copy(g).lerp(cRock, rk * 0.35);
  } else {
    const rk = clamp((h - 4.2) / 4.2, 0, 1);
    out.copy(g).lerp(cRock, rk);
  }
  // accenti stagionali a chiazze (autunno): non tingono la neve
  if (s.accent && gate > (s.accentGate ?? 0)) {
    out.lerp(tmpAccent.set(s.accent), (s.accentAmt ?? 0.4) * 0.8);
  }
  // neve: linea stagionale (spostata in alto: solo le cime, non le colline;
  // d'inverno scende di meno) + bordo frastagliato (patch), rampa dolce
  const line = (s.snowLine ?? 7) + (s === SEASONS[3] ? 1.0 : 2.0) + patch * 2.4;
  let sk = clamp((h - line) / 3.2, 0, 1);
  sk = sk * sk * (3 - 2 * sk);
  if (sk > 0) out.lerp(cSnow, sk);
  // inverno: gelo leggero anche sotto la linea (velo freddo/subtile)
  if (s === SEASONS[3]) {
    const frost = clamp((h - 1.0) / 7.0, 0, 1) * 0.22;
    out.lerp(cSnow, frost * (1 - sk));
  }
  return sk;
}

const tmpAccent = new THREE.Color();
/* erba con due toni + secco; usa tmpG per non calpestare out */
const tmpG = new THREE.Color();
function tmpGrass(s, m, h, x, z, gate) {
  tmpG.set(s.grass2).lerp(tmpAccent.set(s.grass), clamp(0.35 + m * 0.55 + (gate - 0.5) * 0.18, 0, 1));
  // chiazze piu scure/brune: variazione deterministica legata a gate + quota
  if (m < 0.5) tmpG.lerp(cDry, (0.5 - m) * 0.55);
  // erba piu chiara sulle quote basse assolate, piu cupa in ombra/valle
  tmpG.multiplyScalar(0.9 + gate * 0.18);
  return tmpG;
}

export function createTerrain() {
  const geo = new THREE.PlaneGeometry(TSIZE, TSIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const n = pos.count;
  const heights = new Float32Array(n);
  // La profondità del mare usa le stesse quote dei triangoli visibili.
  const heightTexture = new THREE.DataTexture(heights, SEG + 1, SEG + 1, THREE.RedFormat, THREE.FloatType);
  const hash = new Float32Array(n);
  const moist = new Float32Array(n);
  const patch = new Float32Array(n);
  const colAttr = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
  const snowAttr = new THREE.BufferAttribute(new Float32Array(n), 1);
  geo.setAttribute('color', colAttr);
  geo.setAttribute('aSnow', snowAttr);
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const v = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
    hash[i] = v - Math.floor(v);
    // stessa funzione del shader per le ombre di nuvole / chiazze
    patch[i] = Math.sin(x * 0.047 + Math.sin(z * 0.031) * 2.3)
      * Math.sin(z * 0.041 + Math.sin(x * 0.027) * 1.9);
  }

  const uTime = { value: 0 };
  const uNight = { value: 0 };
  const uWet = { value: 0 };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.0 });
  mat.onBeforeCompile = shader => {
    shader.uniforms.uTime = uTime;
    shader.uniforms.uNight = uNight;
    shader.uniforms.uWet = uWet;
    shader.vertexShader =
      'attribute float aSnow;\nvarying float vSnow;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n' +
      shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n' +
        '\tvSnow = aSnow;\n' +
        '\tvWPos = (modelMatrix * vec4(position, 1.0)).xyz;\n' +
        '\tvWN = normalize(mat3(modelMatrix) * normal);');
    shader.fragmentShader =
      'uniform float uTime; uniform float uNight; uniform float uWet;\n' +
      'varying float vSnow; varying vec3 vWPos; varying vec3 vWN;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        '{',
        '  vec3 base = diffuseColor.rgb;',
        // pendenza: 0 pianura, 1 parete verticale
        '  float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);',
        // variazioni macro: chiazze di colore (stessa armonica dell'attr patch)
        '  float p1 = sin(vWPos.x * 0.047 + sin(vWPos.z * 0.031) * 2.3) * sin(vWPos.z * 0.041 + sin(vWPos.x * 0.027) * 1.9);',
        '  float p2 = sin(vWPos.x * 0.013 + 1.7) * cos(vWPos.z * 0.017 - 0.6);',
        '  float p3 = sin(vWPos.x * 0.37 + vWPos.z * 0.29) * 0.5 + 0.5;',
        // dettaglio fine del terreno (due scale) per non avere prati piatti
        '  float d1 = sin(vWPos.x * 1.93 + vWPos.z * 0.61) * sin(vWPos.z * 2.27 + vWPos.x * 0.83);',
        '  float d2 = sin(vWPos.x * 5.37 - vWPos.z * 4.13) * sin(vWPos.z * 6.11 + vWPos.x * 3.71);',
        '  base *= 0.92 + p1 * 0.09 + p2 * 0.07;',
        // leggera virata cromatica: zone piu calde / piu verdi-azzurre
        '  base *= mix(vec3(0.95, 1.02, 0.94), vec3(1.05, 1.0, 0.94), p2 * 0.5 + 0.5);',
        // roccia nuda sui pendii ripidi (anche sotto la neve, ma meno)
        '  float rockK = smoothstep(0.10, 0.38, slope) * (1.0 - vSnow * 0.25);',
        '  vec3 rockC = mix(vec3(0.115, 0.108, 0.105), vec3(0.30, 0.275, 0.245), p3);',
        '  rockC *= 0.82 + 0.32 * (0.5 + 0.5 * p1) + d1 * 0.05;',
        '  base = mix(base, rockC, rockK * 0.85);',
        // battigia bagnata: piu scura e satura vicino al pelo dell'acqua
        '  float shore = smoothstep(-2.15, -1.75, vWPos.y) * (1.0 - smoothstep(-1.45, -0.4, vWPos.y));',
        '  base *= 1.0 - shore * (0.18 + uWet * 0.12);',
        // grana fine del suolo (erba/terra) + micro contrasto
        '  base *= 0.89 + 0.08 * p3 + d1 * 0.07 + d2 * 0.035;',
        // neve: albedo leggermente piu' bassa, tinta fredda, variazione e
        // frastagliatura del bordo (rumore multi-scala) + luccichio cristallino
        '  float snowN = sin(vWPos.x * 0.31 + sin(vWPos.z * 0.27) * 2.0) * sin(vWPos.z * 0.33 + vWPos.x * 0.11);',
        '  float snowEdge = 4.0 * vSnow * (1.0 - vSnow);',
        '  float snowField = vSnow * (1.0 - smoothstep(0.34, 0.66, slope) * 0.55)',
        '    + (p3 - 0.5) * 0.20 * snowEdge + d1 * 0.11 * snowEdge;',
        '  float snowMix = smoothstep(0.16, 0.84, snowField);',
        '  vec3 snowC = base * vec3(0.86, 0.91, 0.98) * (0.92 + 0.08 * snowN + d1 * 0.03);',
        '  snowC = mix(snowC, snowC * vec3(0.90, 0.95, 1.03), (1.0 - p3) * 0.45);',
        '  base = mix(base, snowC, snowMix);',
        // luccichio cristallino sparso (hash, non sinusoidi: niente moire)
        '  float hsh = fract(sin(dot(floor(vWPos.xz * 2.5), vec2(12.9898, 78.233))) * 43758.5453);',
        '  float spark = step(0.965, hsh);',
        '  base += vec3(0.028, 0.034, 0.044) * snowMix * spark * (1.0 - uNight * 0.55);',
        // ombre di nuvole in movimento (economiche: due armoniche)
        '  float cl = sin(vWPos.x * 0.0042 + uTime * 0.035 + sin(vWPos.z * 0.0035 + uTime * 0.02) * 1.6)',
        '           * sin(vWPos.z * 0.0047 - uTime * 0.028);',
        '  float cloudShade = smoothstep(0.05, 0.85, cl * 0.5 + 0.5);',
        '  float stormK = uWet;',
        '  base *= 1.0 - cloudShade * (0.055 + stormK * 0.14);',
        '  diffuseColor.rgb = max(base, vec3(0.0));',
        '}',
      ].join('\n'));
  };
  mat.customProgramCacheKey = () => 'bioma-terrain-aaa';

  const terrain = new THREE.Mesh(geo, mat);
  terrain.receiveShadow = true;
  terrain.castShadow = false;
  terrain.frustumCulled = false;

  function rebuild() {
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = heightAt(x, z);
      heights[i] = h;
      pos.setY(i, h);
      moist[i] = moistureAt(x, z);
    }
    pos.needsUpdate = true;
    heightTexture.needsUpdate = true;
    geo.computeVertexNormals();
  }

  const cA = new THREE.Color(), cB = new THREE.Color();
  /* ricolora i vertici per la stagione (blend tra due palette) e aggiorna
     l'attributo neve usato dal dettaglio del materiale. */
  function refresh(seasonA, seasonB, blend) {
    const col = colAttr.array;
    const sn = snowAttr.array;
    const t = blend || 0;
    for (let i = 0; i < n; i++) {
      const h = heights[i], m = moist[i], gate = hash[i], x = pos.getX(i), z = pos.getZ(i);
      const p = patch[i];
      let snow = seasonColor(h, seasonA, m, gate, p, cA, x, z);
      if (t > 0 && seasonB) {
        const snowB = seasonColor(h, seasonB, m, gate, p, cB, x, z);
        cA.lerp(cB, t);
        snow = snow + (snowB - snow) * t;
      }
      col[i * 3] = cA.r; col[i * 3 + 1] = cA.g; col[i * 3 + 2] = cA.b;
      sn[i] = snow;
    }
    colAttr.needsUpdate = true;
    snowAttr.needsUpdate = true;
  }

  rebuild();
  refresh(SEASONS[0], SEASONS[0], 0);

  /* quota della MESH del terreno (interpolazione esatta per triangoli, cella
     di ~17u): serve ai nastri dei fiumi per restare sopra il terreno disegnato
     (la heightmap fine scolpisce il letto, ma la mesh coarse lo attraversa).
     Stessa diagonale (b-d) usata da PlaneGeometry: (a,b,d) + (b,c,d). */
  const CELL = TSIZE / SEG;
  function meshHeightAt(x, z) {
    const fx = clamp((x + TSIZE / 2) / CELL, 0, SEG - 0.0001);
    const fz = clamp((z + TSIZE / 2) / CELL, 0, SEG - 0.0001);
    const ix = Math.floor(fx), iz = Math.floor(fz);
    const tx = fx - ix, tz = fz - iz;
    const r0 = iz * (SEG + 1), r1 = r0 + (SEG + 1);
    const h00 = heights[r0 + ix], h10 = heights[r0 + ix + 1];
    const h01 = heights[r1 + ix], h11 = heights[r1 + ix + 1];
    if (tx + tz <= 1) return h00 + (h10 - h00) * tx + (h01 - h00) * tz;
    return h11 + (h01 - h11) * (1 - tx) + (h10 - h11) * (1 - tz);
  }

  return {
    terrain,
    heightTexture,
    size: TSIZE,
    rebuild,
    refresh,
    meshHeightAt,
    setTime(t) { uTime.value = t; },
    setEnv(night, wet) { uNight.value = night; uWet.value = wet; },
  };
}

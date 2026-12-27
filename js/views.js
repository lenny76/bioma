// View: tutto il rendering (three.js). Il modello (entities.js) resta headless.
// Ogni frame, syncViews(dt):
//   - drena la coda fx degli eventi visivi (flash burst)
//   - aggiorna le InstancedMesh (cellule, cibo) e le view singole (carcasse)
//   - rimuove le view di entità morte/scomparse (carcasse; le cellule sono instanziate)
// Le cellule sono INTERAMENTE instanziate (fase 2): 3 InstancedMesh (nucleo +
// membrana + spike) al posto di ~3500 mesh singole con materiali per-cellula
// (~3500 draw call -> 3, e il shadow pass passa da ~1500 a 1). Dati per-istanza
// in InstancedBufferAttribute (iEmis/iCol/iAlpha) + instanceColor, riscritti
// ogni frame (colore base, tint "malato" verde, emissive, alpha notturna).
import * as THREE from 'three';
import { CFG, TAU, WORLD, clamp, rand, MAX_PREY, MAX_PRED, MAX_DEC, MAX_SCav } from './config.js';
import { worldGroup, camera, controls, meshHeightAt } from './scene.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from './state.js';
import { fxQueue } from './fx.js';

/* ---------- risorse condivise ---------- */
const fract = v => v - Math.floor(v);
const hash3 = (x, y, z, s) => fract(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + s) * 43758.5453);
/* sfera organica: lieve perturbazione radiale deterministica dei vertici */
function organicSphere(r, wSeg, hSeg, amp, seed) {
  const g = new THREE.SphereGeometry(r, wSeg, hSeg);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const l = Math.hypot(x, y, z) || 1;
    const k = 1 + (hash3(x / l, y / l, z / l, seed) - 0.5) * 2 * amp;
    p.setXYZ(i, x * k, y * k, z * k);
  }
  p.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}
/* unisce piu' blob (icosaedri perturbati) in un'unica geometria non indicizzata:
   evita dipendenze extra per il cibo a grappolo e le carcasse organiche */
function mergeBlobs(parts) {
  const pos = [], nrm = [];
  for (const part of parts) {
    const g = new THREE.IcosahedronGeometry(part.r, part.detail || 0);
    const p = g.attributes.position, n = g.attributes.normal;
    const sx = part.sx || 1, sy = part.sy || 1, sz = part.sz || 1;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const l = Math.hypot(x, y, z) || 1;
      const k = 1 + (hash3(x / l, y / l, z / l, part.seed || 1) - 0.5) * 2 * (part.amp || 0.12);
      x *= k * sx; y *= k * sy; z *= k * sz;
      pos.push(x + (part.x || 0), y + (part.y || 0), z + (part.z || 0));
      const nx = n.getX(i) / sx, ny = n.getY(i) / sy, nz = n.getZ(i) / sz;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nrm.push(nx / nl, ny / nl, nz / nl);
    }
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}
const nucleusGeo = organicSphere(1, 18, 14, 0.045, 3.7);
const membraneGeo = new THREE.SphereGeometry(1, 24, 24);
const spikeGeo = new THREE.ConeGeometry(1, 1, 5);
// cibo: grappolo di bacche (blob centrale + 3 lobi) per una sagoma organica
const foodGeo = mergeBlobs([
  { r: 0.46, detail: 1, amp: 0.16, seed: 1.3 },
  { r: 0.32, detail: 0, amp: 0.14, seed: 2.1, x: 0.34, y: 0.16, z: 0.08 },
  { r: 0.28, detail: 0, amp: 0.14, seed: 3.4, x: -0.30, y: 0.18, z: -0.10 },
  { r: 0.26, detail: 0, amp: 0.14, seed: 4.9, x: 0.02, y: -0.10, z: 0.36 },
]);
// carcassa: ammasso organico appiattito con costole/bitorzoli
const carcassGeo = mergeBlobs([
  { r: 0.62, detail: 1, amp: 0.2, seed: 5.3, sx: 1.15, sy: 0.72, sz: 1.0 },
  { r: 0.34, detail: 0, amp: 0.18, seed: 6.7, x: 0.42, y: 0.2, z: -0.18 },
  { r: 0.3, detail: 0, amp: 0.18, seed: 7.9, x: -0.36, y: 0.16, z: 0.24 },
  { r: 0.22, detail: 0, amp: 0.16, seed: 8.2, x: 0.05, y: 0.34, z: 0.22 },
]);
const flashGeo = new THREE.SphereGeometry(0.28, 7, 7);
const shardGeo = new THREE.TetrahedronGeometry(0.24);      // schegge hunt
const ringGeo = new THREE.RingGeometry(0.46, 0.62, 20);    // anello birth
const MAX_FX = 24;                                         // cap effetti attivi
const spikeMat = new THREE.MeshStandardMaterial({ color: 0xff5d8f, emissive: 0xb02a4c, emissiveIntensity: 0.9, roughness: 0.45 });
// emissive tenue: col bloom threshold 0.75 il cibo deve restare "verde-leggibile"
// e non un puntino glow (1.4 lo portava sopra soglia → aloni da lontano)
const foodMat = new THREE.MeshStandardMaterial({ color: 0x4dff9a, emissive: 0x2fbf6a, emissiveIntensity: 0.62, roughness: 0.28 });
const WHITE = new THREE.Color(0xffffff);          // schiaritura del colore membrana

/* ---------- cellule: instancing (fase 2) ----------
   Nucleo: MeshStandardMaterial con instanceColor (diffuse, gestito da three)
   + attributo custom iEmis per l'emissive per-istanza (instanceColor NON
   copre l'emissive -> patch onBeforeCompile). customProgramCacheKey evita
   collisioni di cache con gli altri MeshStandardMaterial (stessi define). */
const MAX_CELLS = MAX_PREY + MAX_PRED + MAX_DEC + MAX_SCav;   // somma dei cap (scala coi MAX_* in config.js)

const nucleusMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32 });
nucleusMat.customProgramCacheKey = () => 'bioma-nucleus-inst-aaa';
nucleusMat.onBeforeCompile = shader => {
  shader.vertexShader = 'attribute vec3 iEmis;\nvarying vec3 vIE;\nvarying vec3 vObjPos;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvIE = iEmis;\n\tvObjPos = position;');
  shader.fragmentShader = 'varying vec3 vIE;\nvarying vec3 vObjPos;\n' +
    shader.fragmentShader.replace('#include <color_fragment>', [
      '#include <color_fragment>',
      // organuli/macchie sul nucleo: modulazione diffusa coerente col pattern emissivo
      '{',
      '  float on = sin(vObjPos.x * 6.0 + sin(vObjPos.y * 5.0) * 2.1) * sin(vObjPos.y * 6.5 + vObjPos.z * 4.5);',
      '  float on2 = sin(vObjPos.z * 9.0 + vObjPos.x * 3.7 + 1.3);',
      '  float og = 0.78 + 0.22 * on * (0.7 + 0.3 * on2);',
      '  diffuseColor.rgb *= og;',
      '}',
    ].join('\n')).replace('#include <emissivemap_fragment>', [
      // nucleo pulsante: emissive per-istanza (iEmis) modulato dalle stesse armoniche
      '  float en = sin(vObjPos.x * 6.0 + sin(vObjPos.y * 5.0) * 2.1) * sin(vObjPos.y * 6.5 + vObjPos.z * 4.5);',
      '  float en2 = sin(vObjPos.z * 9.0 + vObjPos.x * 3.7 + 1.3);',
      '  float eg = 0.70 + 0.50 * en * (0.7 + 0.3 * en2);',
      '  totalEmissiveRadiance = vIE * eg;',
    ].join('\n'));
};
const nucleusInst = new THREE.InstancedMesh(nucleusGeo, nucleusMat, MAX_CELLS);
nucleusInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
nucleusInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CELLS * 3), 3);
nucleusInst.instanceColor.setUsage(THREE.DynamicDrawUsage);
nucleusGeo.setAttribute('iEmis', new THREE.InstancedBufferAttribute(new Float32Array(MAX_CELLS * 3), 3));
nucleusInst.count = 0;
nucleusInst.frustumCulled = false;   // istanze sparse su tutto il mondo
nucleusInst.castShadow = true;
worldGroup.add(nucleusInst);

/* Membrana: shader custom istanziato. three dichiara gia' `instanceMatrix`
   nel prefisso vertex per InstancedMesh; colore/alpha per-istanza via iCol/iAlpha.
   Glow attenuato col DISTANZA camera (dk): da lontano la membrana sfuma e la cellula
   resta un corpo colorato leggibile; da vicino riprende il glow fresnel completo
   (issue #3: da lontano le cellule erano puntini luminosi). */
const membraneMat = new THREE.ShaderMaterial({
  uniforms: { uTime: { value: 0 }, uPulseK: { value: 1 } },
  vertexShader:
    'attribute vec3 iCol; attribute float iAlpha; uniform float uTime;' +
    'varying vec3 vN; varying vec3 vV; varying vec3 vCol; varying float vAlpha; varying float vDist; varying vec3 vObj;' +
    'void main(){' +
    ' mat4 instW = modelMatrix * instanceMatrix;' +
    // deformazione organica "breathing": solo da vicino (nearK da istanza) per
    // non introdurre shimmer sub-pixel a zoom massimo
    ' float d0 = length(cameraPosition - instW[3].xyz);' +
    ' float nearK = clamp((700.0 - d0) / 500.0, 0.0, 1.0);' +
    ' vec3 pos = position;' +
    ' float wob = sin(uTime * 1.6 + position.y * 4.0 + position.x * 2.7) * sin(uTime * 1.1 + position.z * 3.3);' +
    ' pos *= 1.0 + wob * 0.045 * nearK;' +
    ' vec4 wp = instW * vec4(pos, 1.0);' +
    ' vObj = position;' +
    ' vN = normalize(mat3(instW) * normal);' +
    ' vV = normalize(cameraPosition - wp.xyz); vCol = iCol; vAlpha = iAlpha;' +
    ' vDist = length(cameraPosition - wp.xyz);' +
    ' gl_Position = projectionMatrix * viewMatrix * wp; }',
  fragmentShader:
    // fresnel 2.4 -> 1.4 e alpha (0.18+f*1.5) -> (0.16+f*0.9): il glow del bordo
    // sopra soglia bloomava → da lontano le cellule erano puntini luminosi invece
    // che corpi colorati (leggibilità ecosistema, issue #3)
    'uniform float uTime; uniform float uPulseK; varying vec3 vN; varying vec3 vV; varying vec3 vCol; varying float vAlpha; varying float vDist; varying vec3 vObj;' +
    'void main(){ float f = pow(1.0-abs(dot(vN,vV)),2.5);' +
    // pulse LOD (issue #3): da lontano la membrana e' sub-pixel e la pulsazione ±15%
    // shimmereggia -> ampiezza attenuata per istanza (pam) × globale (uPulseK):
    // sotto ~600u pulse pieno, sopra ~1200u zero. La fase (uTime) continua: niente salti.
    ' float pam = clamp((1200.0 - vDist) / 600.0, 0.0, 1.0); float pulse = 0.85+0.15*sin(uTime*2.0)*uPulseK*pam;' +
    // dk -> 0 oltre 1300u: a zoom max la membrana è sub-pixel e il SUO MOTO
    // shimmereggia (72% del flicker residuo, misurato a mondo fermo): a distanza
    // la membrana sparisce e il corpo resta leggibile col colore del nucleo.
    ' float dk = clamp((1300.0 - vDist) / 700.0, 0.0, 1.0);' +
    // pattern di membrana (bande organiche scorrevoli) e iridescenza sul bordo
    ' float band = sin(vObj.y * 9.0 + sin(vObj.x * 5.0 + uTime * 0.9) * 1.8 + uTime * 0.4) * 0.5 + 0.5;' +
    ' vec3 irid = 0.5 + 0.5 * cos(6.28318 * (vec3(0.0, 0.33, 0.67) + f * 1.1 + uTime * 0.06));' +
    ' vec3 rimC = mix(vCol, irid, 0.34) * f * 1.15;' +
    ' vec3 col = (vCol * (0.22 + f * 1.15) + vCol * 0.16 * band + rimC * 0.5) * pulse * dk;' +
    ' float alpha = vAlpha * (0.15 + f * 0.82 + band * 0.05) * dk;' +
    ' gl_FragColor = vec4(col, alpha); }',
  transparent: true, side: THREE.DoubleSide, depthWrite: false,
});
const membraneInst = new THREE.InstancedMesh(membraneGeo, membraneMat, MAX_CELLS);
membraneInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
membraneGeo.setAttribute('iCol', new THREE.InstancedBufferAttribute(new Float32Array(MAX_CELLS * 3), 3));
membraneGeo.setAttribute('iAlpha', new THREE.InstancedBufferAttribute(new Float32Array(MAX_CELLS), 1));
membraneInst.count = 0;
membraneInst.frustumCulled = false;
worldGroup.add(membraneInst);

/* Spike: solo predatori (5-12 per cellula, ∝ efficienza) -> un solo InstancedMesh. */
const spikeInst = new THREE.InstancedMesh(spikeGeo, spikeMat, MAX_PRED * 12);
spikeInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
spikeInst.count = 0;
spikeInst.frustumCulled = false;
worldGroup.add(spikeInst);

/* Cibo: un solo InstancedMesh (capacità maxFood) invece di ~1700 mesh singole.
   Pulsazione/rotazione per-food derivate da un phase stabile (id) + viewT. */
const foodInst = new THREE.InstancedMesh(foodGeo, foodMat, CFG.maxFood);
foodInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
foodInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CFG.maxFood * 3), 3);
foodInst.instanceColor.setUsage(THREE.DynamicDrawUsage);
foodInst.count = 0;
foodInst.frustumCulled = false;
worldGroup.add(foodInst);

/* boundingSphere statico che copre il mondo: il renderer lo calcola da solo al
   primo frame (count=0 -> sfera vuota r=-1) e InstancedMesh.raycast lo ricalcola
   solo se null: la sfera vuota in cache uccide il picking per sempre. Con una
   sfera valida il test in world space passa sempre e decide il test per-istanza. */
const worldSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), WORLD * 0.75);
nucleusInst.boundingSphere = worldSphere.clone();
membraneInst.boundingSphere = worldSphere.clone();
spikeInst.boundingSphere = worldSphere.clone();
foodInst.boundingSphere = worldSphere.clone();

const dummy = new THREE.Object3D();        // matrici nucleo/membrana/cibo
const spikeDummy = new THREE.Object3D();   // spike locali (lookAt senza genitore)
const tmpM = new THREE.Matrix4();
const tmpV = new THREE.Vector3();
const colA = new THREE.Color(), colB = new THREE.Color(), colC = new THREE.Color();
const pickArr = [];                        // slot istanza -> cellula (picking ui.js)
let viewT = 0;                             // clock di view (rotazioni/pulsazioni)
let rotT = 0;                              // clock di rotazione: avanza a velocita' animK (si congela da lontano)

/* ---------- stati interni ---------- */
const viewMap = new Map();      // entità -> handle view (ora solo carcasse)
let flashes = [];               // gruppi effetti attivi
const fxPools = { flash: [], hunt: [], death: [], birth: [], drop: [] };

function ensureCarcassView(k) {
  let h = viewMap.get(k);
  if (h) return h;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color().setHSL(k.hue / 360, 0.42, 0.2),
    roughness: 0.94, flatShading: true,
  });
  const mesh = new THREE.Mesh(carcassGeo, mat);
  mesh.position.set(k.x, meshHeightAt(k.x, k.z) + 0.34, k.z);
  worldGroup.add(mesh);
  h = { type: 'carcass', mesh };
  viewMap.set(k, h);
  return h;
}

function disposeView(h) {
  if (h.type === 'carcass') {
    worldGroup.remove(h.mesh);
    h.mesh.material.dispose && h.mesh.material.dispose();
  }
}

/* Picking (ui.js): i click su InstancedMesh restituiscono instanceId -> cellula.
   Gli altri oggetti (flash, carcasse) non hanno cellula: il loop dei hit continua. */
export function pickCellAt(hit) {
  if (hit.instanceId != null && (hit.object === nucleusInst || hit.object === membraneInst)) {
    return pickArr[hit.instanceId] || null;
  }
  let o = hit.object;
  while (o && !o.userData.cell) o = o.parent;
  return o ? o.userData.cell : null;
}

/* ---------- eventi visivi (ciclo vitale + flash burst) ----------
   Un Group pooled per tipo con geometrie condivise e un solo materiale per
   gruppo (colore/opacità animati). Cap MAX_FX attivi per mobile/4x; nel loop
   di update nessuna allocazione per-frame. */
function makeFx(kind) {
  const g = new THREE.Group();
  g.userData.kind = kind;
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(1, 1, 1), transparent: true, opacity: 1,
    blending: (kind === 'death' || kind === 'drop') ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false,
  });
  g.userData.mat = mat;
  const add = geo => {
    const s = new THREE.Mesh(geo, mat);
    s.userData.v = new THREE.Vector3();
    s.userData.spin = new THREE.Vector3();
    g.add(s);
    return s;
  };
  if (kind === 'flash') {
    for (let i = 0; i < 6; i++) add(flashGeo);
  } else if (kind === 'hunt') {
    for (let i = 0; i < 6; i++) add(shardGeo);
  } else if (kind === 'death') {
    for (let i = 0; i < 5; i++) add(flashGeo);
  } else if (kind === 'birth') {
    const ring = add(ringGeo);
    ring.rotation.x = -Math.PI / 2;
    for (let i = 0; i < 3; i++) add(flashGeo);
  } else { // drop
    for (let i = 0; i < 3; i++) add(flashGeo);
  }
  return g;
}

function spawnFx(kind, x, z, hue) {
  if (flashes.length >= MAX_FX) return;           // cap: evento scartato
  let g = fxPools[kind].pop();
  if (!g) g = makeFx(kind);
  const u = g.userData;
  const mat = u.mat;
  const h = Number.isFinite(hue) ? hue : 50;
  const n = g.children.length;
  u.life = 0;
  if (kind === 'flash') {
    // comportamento storico (infect/assente): burst HDR bianco-tinto
    u.dur = 1.2;
    mat.color.setHSL(h / 360, 0.9, 0.62).multiplyScalar(2.4);
    mat.opacity = 1;
    for (let i = 0; i < n; i++) {
      const s = g.children[i];
      const a = (i / n) * TAU;
      s.position.set(0, 0, 0);
      s.scale.setScalar(1);
      s.userData.v.set(Math.cos(a) * 3, 2 + rand(0, 2), Math.sin(a) * 3);
    }
    g.position.set(x, meshHeightAt(x, z) + 1.2, z);
  } else if (kind === 'hunt') {
    // precisione: burst più vivo con schegge nel colore della preda
    u.dur = 0.62;
    mat.color.setHSL(h / 360, 0.85, 0.60).multiplyScalar(1.6);
    mat.opacity = 1;
    for (let i = 0; i < n; i++) {
      const s = g.children[i];
      const a = (i / n) * TAU + rand(0, 0.5);
      s.position.set(0, 0, 0);
      s.scale.setScalar(rand(0.6, 1.15));
      s.userData.v.set(Math.cos(a) * rand(4, 7), 2.5 + rand(0, 3), Math.sin(a) * rand(4, 7));
      s.userData.spin.set(rand(-6, 6), rand(-6, 6), rand(-6, 6));
    }
    g.position.set(x, meshHeightAt(x, z) + 1.3, z);
  } else if (kind === 'death') {
    // morte: particelle scure/mute che salgono appena e ricadono
    u.dur = 0.9;
    mat.color.setHSL(h / 360, 0.18, 0.17);
    mat.opacity = 0.85;
    for (let i = 0; i < n; i++) {
      const s = g.children[i];
      const a = (i / n) * TAU + rand(0, 0.6);
      s.position.set(rand(-0.2, 0.2), rand(-0.1, 0.2), rand(-0.2, 0.2));
      s.scale.setScalar(rand(0.55, 1.0));
      s.userData.v.set(Math.cos(a) * rand(0.8, 2.2), 1.0 + rand(0, 1.6), Math.sin(a) * rand(0.8, 2.2));
    }
    g.position.set(x, meshHeightAt(x, z) + 1.5, z);
  } else if (kind === 'birth') {
    // nascita: anello + pulviscolo luminoso verde-ciano tenue che sale
    u.dur = 0.72;
    mat.color.setHSL(0.46, 0.62, 0.58).multiplyScalar(0.95);
    mat.opacity = 0.85;
    const ring = g.children[0];
    ring.position.set(0, 0.15, 0);
    ring.scale.setScalar(0.55);
    ring.userData.v.set(0, 0, 0);
    for (let i = 1; i < n; i++) {
      const s = g.children[i];
      const a = ((i - 1) / 3) * TAU + 0.4;
      s.position.set(Math.cos(a) * 0.35, 0, Math.sin(a) * 0.35);
      s.scale.setScalar(rand(0.35, 0.55));
      s.userData.v.set(Math.cos(a) * 0.5, 1.4 + rand(0, 0.6), Math.sin(a) * 0.5);
    }
    g.position.set(x, meshHeightAt(x, z) + 0.7, z);
  } else { // drop
    // seme caduto: minuscolo sbuffo verde-terroso che cade a terra
    u.dur = 0.5;
    mat.color.setHSL(0.24, 0.34, 0.34);
    mat.opacity = 0.8;
    for (let i = 0; i < n; i++) {
      const s = g.children[i];
      s.position.set(rand(-0.25, 0.25), rand(0, 0.4), rand(-0.25, 0.25));
      s.scale.setScalar(rand(0.4, 0.65));
      s.userData.v.set(rand(-0.7, 0.7), -1.2 - rand(0, 0.6), rand(-0.7, 0.7));
    }
    g.position.set(x, meshHeightAt(x, z) + 1.7, z);
  }
  worldGroup.add(g);
  flashes.push(g);
}

function drainFx() {
  for (const ev of fxQueue) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.type === 'flash') {
      // solo hunt/death hanno un effetto dedicato; infect o assente = storico
      const kind = ev.kind === 'hunt' ? 'hunt' : ev.kind === 'death' ? 'death' : 'flash';
      const x = Number.isFinite(ev.x) ? ev.x : 0;
      const z = Number.isFinite(ev.z) ? ev.z : 0;
      spawnFx(kind, x, z, ev.hue);
    } else if (ev.type === 'birth' || ev.type === 'drop') {
      const x = Number.isFinite(ev.x) ? ev.x : 0;
      const z = Number.isFinite(ev.z) ? ev.z : 0;
      spawnFx(ev.type, x, z, ev.hue);
    }
    // tipi sconosciuti ignorati senza errori
  }
  fxQueue.length = 0;
}

function updateFlashes(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const g = flashes[i];
    const u = g.userData;
    u.life += dt;
    const t = u.life / u.dur;
    if (t >= 1) {
      worldGroup.remove(g);
      fxPools[u.kind].push(g);      // ricicla il gruppo (geometrie/materiali condivisi)
      flashes.splice(i, 1);
      continue;
    }
    const kind = u.kind;
    const mat = u.mat;
    const n = g.children.length;
    if (kind === 'flash') {
      for (let j = 0; j < n; j++) {
        const s = g.children[j];
        s.position.addScaledVector(s.userData.v, dt);
        s.userData.v.y -= 6 * dt;
      }
      mat.opacity = Math.max(0, 1 - t);
    } else if (kind === 'hunt') {
      for (let j = 0; j < n; j++) {
        const s = g.children[j];
        s.position.addScaledVector(s.userData.v, dt);
        s.userData.v.y -= 8 * dt;
        s.rotation.x += s.userData.spin.x * dt;
        s.rotation.y += s.userData.spin.y * dt;
        s.rotation.z += s.userData.spin.z * dt;
      }
      mat.opacity = Math.max(0, 1 - t * t);
    } else if (kind === 'death') {
      for (let j = 0; j < n; j++) {
        const s = g.children[j];
        s.position.addScaledVector(s.userData.v, dt);
        s.userData.v.y -= 7 * dt;
        s.userData.v.x *= 0.98; s.userData.v.z *= 0.98;
      }
      const f = 1 - t;
      mat.opacity = 0.85 * f * f;
    } else if (kind === 'birth') {
      const ring = g.children[0];
      const rs = 0.55 + t * 2.5;
      ring.scale.set(rs, rs, rs);
      ring.position.y = 0.15 + t * 0.85;
      for (let j = 1; j < n; j++) {
        const s = g.children[j];
        s.position.addScaledVector(s.userData.v, dt);
        s.userData.v.y *= 0.98;
      }
      const f = 1 - t;
      mat.opacity = 0.85 * f * f;
    } else { // drop
      for (let j = 0; j < n; j++) {
        const s = g.children[j];
        s.position.addScaledVector(s.userData.v, dt);
        s.userData.v.y -= 6.5 * dt;
      }
      const f = 1 - t;
      mat.opacity = 0.8 * f;
    }
  }
}

/* ---------- sync principale ---------- */
export function syncViews(dt) {
  drainFx();
  viewT += dt;
  membraneMat.uniforms.uTime.value = viewT;
  // LOD temporale (issue #3): da lontano (zoom max) cellule/cibo/spike sono sub-pixel
  // e pulse/rotazioni shimmereggiano -> attenua con la distanza camera→target
  // (pieno sotto 800u, zero sopra 1200u). rotT accumula la fase di rotazione a
  // velocita' animK: da lontano si congela senza salti di fase. La membrana ha la
  // stessa curva per-istanza nel shader (uPulseK × pam su vDist).
  const animK = clamp(1 - (camera.position.distanceTo(controls.target) - 800) / 400, 0, 1);
  rotT += dt * animK;
  membraneMat.uniforms.uPulseK.value = animK;

  // cellule: matrix + colore + emissive + alpha per istanza (tint malato = verde)
  const iEmis = nucleusGeo.attributes.iEmis;
  const iColN = nucleusInst.instanceColor;
  const iColM = membraneGeo.attributes.iCol;
  const iAlpha = membraneGeo.attributes.iAlpha;
  const nightI = 0.5 * (1 + ST.night * 1.8);     // emissive nucleare: giorno 0.25-0.5 (sotto soglia bloom), notte 0.7-1.4 (bioluminescenza)
  const nightA = 1 + ST.night * 0.6;             // alpha membrana di notte (1.1 la saturava a 1 → ammassi glow da lontano)
  const camX = camera.position.x, camY = camera.position.y, camZ = camera.position.z;
  let ci = 0;
  for (const list of [preyCells, predCells, decCells, scavCells]) {
    for (const c of list) {
      if (ci >= MAX_CELLS) break;
      // coordinate di rendering: in solo net.js-ease rx/rz verso x/z (la sim
      // aggiorna x/z a scatti di 10Hz); i proxy server non hanno rx (x e'
      // gia' interpolato da net.interpolate verso tx/tz).
      const px = c.rx !== undefined ? c.rx : c.x;
      const pz = c.rz !== undefined ? c.rz : c.z;
      // Ciclo di vita (solo visuale): i juvenile sono disegnati ridotti
      // (youngScale) — la maturità è derivata da age/maxAge, nessuno stato extra.
      const jk = c.age < c.t.maxAge * CFG.life.matureFrac ? CFG.life.youngScale : 1;
      const y = meshHeightAt(px, pz) + c.r * 0.9 * jk;
      const rot = rotT * (c.isPred ? 1.5 : c.isScav ? 1.1 : 0.8) + (c.id * 0.6180339887) % TAU;
      dummy.position.set(px, y, pz);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.setScalar(c.r * 0.45 * jk);         // nucleo
      dummy.updateMatrix();
      nucleusInst.setMatrixAt(ci, dummy.matrix);
      dummy.scale.setScalar(c.r * jk);                // membrana
      dummy.updateMatrix();
      membraneInst.setMatrixAt(ci, dummy.matrix);
      const sick = c.inf > 0;
      if (sick) {
        colA.setHSL(0.26, 0.95, 0.55);           // nucleo: colore
        colB.setHSL(0.26, 0.95, 0.45);           // nucleo: emissive
        colC.setHSL(0.26, 0.9, 0.55);            // membrana
      } else {
        colA.setHSL(c.t.hue / 360, 0.85, 0.6);
        colB.copy(colA);
        colC.copy(colA).lerp(WHITE, 0.2);
      }
      iColN.setXYZ(ci, colA.r, colA.g, colA.b);
      // emissive scalata col dist camera (stessa curva della membrana): da lontano
      // le cellule sono corpi diffusi, il glow bioluminescente resta da vicino.
      // Floor 0.12 (non 0.35): da lontano il glow residuo shimmereggia col moto
      // sub-pixel (issue #3) -> tenlo minimo, il corpo resta leggibile col colore.
      // clamp((1300-d)/700, 0.12, 1) vale 1 per d<=600 e 0.12 per d>=1216: con
      // il confronto sul QUADRATO (600²/1216²) la maggior parte delle celle
      // (fuori banda) evita il sqrt — Math.hypot gira ~2300 volte per frame.
      const gdx = px - camX, gdy = y - camY, gdz = pz - camZ;
      const gd2 = gdx * gdx + gdy * gdy + gdz * gdz;
      const glowK = gd2 <= 360000 ? 1 : gd2 >= 1478656 ? 0.12 : (1300 - Math.sqrt(gd2)) / 700;
      const ei = (0.5 + clamp((c.t.eff - 0.5) / 2, 0, 1) * 0.5) * nightI * glowK;
      iEmis.setXYZ(ci, colB.r * ei, colB.g * ei, colB.b * ei);
      iColM.setXYZ(ci, colC.r, colC.g, colC.b);
      // glow membrana ∝ velocità (range allineato al mondo ×2: speed 12..~60)
      const spdN = clamp((c.t.speed - 12) / 48, 0, 1);
      const baseA = c.isPred ? 0.75 : c.isScav ? 0.68 : c.isDec ? 0.6 : 0.55;
      iAlpha.setX(ci, baseA * (0.75 + spdN * 0.9) * nightA);
      pickArr[ci] = c;
      ci++;
    }
  }
  nucleusInst.count = membraneInst.count = ci;
  nucleusInst.instanceMatrix.needsUpdate = true;
  iColN.needsUpdate = true;
  iEmis.needsUpdate = true;
  membraneInst.instanceMatrix.needsUpdate = true;
  iColM.needsUpdate = true;
  iAlpha.needsUpdate = true;

  // spike predatori: matrice cellula × matrice spike locale (lookAt come prima)
  let si = 0;
  for (const c of predCells) {
    if (si >= MAX_PRED * 12) break;
    const px = c.rx !== undefined ? c.rx : c.x;
    const pz = c.rz !== undefined ? c.rz : c.z;
    const effN = clamp((c.t.eff - 0.5) / 2, 0, 1);
    const nSpikes = 5 + Math.round(effN * 7);          // 5..12
    // juvenile ridotti anche sulle spine (vedi ciclo di vita nel loop celle)
    const jk = c.age < c.t.maxAge * CFG.life.matureFrac ? CFG.life.youngScale : 1;
    const spikeScale = c.r * 0.16 * jk;
    const spikeHeight = c.r * (0.45 + effN * 0.4) * jk;
    dummy.position.set(px, meshHeightAt(px, pz) + c.r * 0.9 * jk, pz);
    dummy.rotation.set(0, rotT * 1.5 + (c.id * 0.6180339887) % TAU, 0);
    dummy.scale.setScalar(1);
    dummy.updateMatrix();
    for (let i = 0; i < nSpikes && si < MAX_PRED * 12; i++) {
      const a = (i / nSpikes) * TAU;
      spikeDummy.position.set(Math.cos(a) * c.r * 0.9 * jk, Math.sin(a * 3) * c.r * 0.25 * jk, Math.sin(a) * c.r * 0.9 * jk);
      spikeDummy.scale.set(spikeScale, spikeHeight, spikeScale);
      tmpV.copy(spikeDummy.position).multiplyScalar(2);
      spikeDummy.lookAt(tmpV);
      spikeDummy.updateMatrix();
      tmpM.multiplyMatrices(dummy.matrix, spikeDummy.matrix);
      spikeInst.setMatrixAt(si++, tmpM);
    }
  }
  spikeInst.count = si;
  spikeInst.instanceMatrix.needsUpdate = true;

  // cibo: pulsazione, rotazione e tinta per-istanza (bacche sempre leggibili)
  let fi = 0;
  const fCol = foodInst.instanceColor;
  for (const f of foodList) {
    if (fi >= CFG.maxFood) break;
    const ph = (f.id * 0.6180339887) % TAU;          // phase stabile per cibo
    dummy.position.set(f.x, meshHeightAt(f.x, f.z) + 0.6, f.z);
    dummy.rotation.set(0, rotT + ph, 0);
    dummy.scale.setScalar(1 + Math.sin(viewT * 3 + ph) * 0.15 * animK);
    dummy.updateMatrix();
    foodInst.setMatrixAt(fi, dummy.matrix);
    const hv = hash3(f.x, f.y, f.z, 1.7);
    fCol.setXYZ(fi, 0.86 + hv * 0.24, 0.94 + hv * 0.12, 0.78 + (1 - hv) * 0.2);
    fi++;
  }
  foodInst.count = fi;
  foodInst.instanceMatrix.needsUpdate = true;
  fCol.needsUpdate = true;

  // carcasse: scala col life
  for (const k of carcasses) {
    const h = ensureCarcassView(k);
    h.mesh.scale.setScalar(Math.max(0.2, 1 - k.life / CFG.carcassLife) * (1 + Math.sin(k.life * 4) * 0.08 * animK));
  }
  updateFlashes(dt);
  // rimuovi le view delle carcasse scomparse (le cellule non hanno più view)
  const alive = new Set();
  for (const k of carcasses) alive.add(k);
  for (const [ent, h] of viewMap) {
    if (!alive.has(ent)) { disposeView(h); viewMap.delete(ent); }
  }
}

/* rimuove tutte le view (clearWorld / loadState): nessuna istanza resta sullo schermo */
export function purgeViews() {
  for (const [, h] of viewMap) disposeView(h);
  viewMap.clear();
  nucleusInst.count = membraneInst.count = spikeInst.count = 0;
  foodInst.count = 0;           // azzera le istanze (niente residui)
  pickArr.length = 0;
  for (const g of flashes) {
    worldGroup.remove(g);
    fxPools[g.userData.kind].push(g);   // effetti riciclati via pool
  }
  flashes = [];
}
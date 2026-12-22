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
import { worldGroup, camera, controls } from './scene.js';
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
// emissive tenue: col bloom threshold 0.75 il cibo deve restare "verde-leggibile"
// e non un puntino glow (1.4 lo portava sopra soglia → aloni da lontano)
const foodMat = new THREE.MeshStandardMaterial({ color: 0x4dff9a, emissive: 0x2fbf6a, emissiveIntensity: 0.6, roughness: 0.3 });
const WHITE = new THREE.Color(0xffffff);          // schiaritura del colore membrana

/* ---------- cellule: instancing (fase 2) ----------
   Nucleo: MeshStandardMaterial con instanceColor (diffuse, gestito da three)
   + attributo custom iEmis per l'emissive per-istanza (instanceColor NON
   copre l'emissive -> patch onBeforeCompile). customProgramCacheKey evita
   collisioni di cache con gli altri MeshStandardMaterial (stessi define). */
const MAX_CELLS = MAX_PREY + MAX_PRED + MAX_DEC + MAX_SCav;   // somma dei cap (scala coi MAX_* in config.js)

const nucleusMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
nucleusMat.customProgramCacheKey = () => 'bioma-nucleus-inst';
nucleusMat.onBeforeCompile = shader => {
  shader.vertexShader = 'attribute vec3 iEmis;\nvarying vec3 vIE;\n' +
    shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvIE = iEmis;');
  shader.fragmentShader = 'varying vec3 vIE;\n' +
    shader.fragmentShader.replace('#include <emissivemap_fragment>', '\ttotalEmissiveRadiance = vIE;');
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
    'attribute vec3 iCol; attribute float iAlpha; varying vec3 vN; varying vec3 vV; varying vec3 vCol; varying float vAlpha; varying float vDist;' +
    'void main(){ vec4 wp = modelMatrix * instanceMatrix * vec4(position,1.0);' +
    ' vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);' +
    ' vV = normalize(cameraPosition - wp.xyz); vCol = iCol; vAlpha = iAlpha;' +
    ' vDist = length(cameraPosition - wp.xyz);' +
    ' gl_Position = projectionMatrix * viewMatrix * wp; }',
  fragmentShader:
    // fresnel 2.4 -> 1.4 e alpha (0.18+f*1.5) -> (0.16+f*0.9): il glow del bordo
    // sopra soglia bloomava → da lontano le cellule erano puntini luminosi invece
    // che corpi colorati (leggibilità ecosistema, issue #3)
    'uniform float uTime; uniform float uPulseK; varying vec3 vN; varying vec3 vV; varying vec3 vCol; varying float vAlpha; varying float vDist;' +
    'void main(){ float f = pow(1.0-abs(dot(vN,vV)),2.6);' +
    // pulse LOD (issue #3): da lontano la membrana e' sub-pixel e la pulsazione ±15%
    // shimmereggia -> ampiezza attenuata per istanza (pam) × globale (uPulseK):
    // sotto ~600u pulse pieno, sopra ~1200u zero. La fase (uTime) continua: niente salti.
    ' float pam = clamp((1200.0 - vDist) / 600.0, 0.0, 1.0); float pulse = 0.85+0.15*sin(uTime*2.0)*uPulseK*pam;' +
    // dk -> 0 oltre 1300u: a zoom max la membrana è sub-pixel e il SUO MOTO
    // shimmereggia (72% del flicker residuo, misurato a mondo fermo): a distanza
    // la membrana sparisce e il corpo resta leggibile col colore del nucleo.
    ' float dk = clamp((1300.0 - vDist) / 700.0, 0.0, 1.0);' +
    ' vec3 col = vCol*(0.25+f*1.4)*pulse*dk; gl_FragColor = vec4(col, vAlpha*(0.16+f*0.9)*dk); }',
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
let flashes = [];               // gruppi flash attivi
const flashPool = [];           // gruppi flash riciclati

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
      const y = heightAt(px, pz) + c.r * 0.9 * jk;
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
    dummy.position.set(px, heightAt(px, pz) + c.r * 0.9 * jk, pz);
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

  // cibo: pulsazione e rotazione via InstancedMesh (una matrix per cibo)
  let fi = 0;
  for (const f of foodList) {
    if (fi >= CFG.maxFood) break;
    const ph = (f.id * 0.6180339887) % TAU;          // phase stabile per cibo
    dummy.position.set(f.x, f.y, f.z);
    dummy.rotation.set(0, rotT + ph, 0);
    dummy.scale.setScalar(1 + Math.sin(viewT * 3 + ph) * 0.15 * animK);
    dummy.updateMatrix();
    foodInst.setMatrixAt(fi, dummy.matrix);
    fi++;
  }
  foodInst.count = fi;
  foodInst.instanceMatrix.needsUpdate = true;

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
  for (const g of flashes) worldGroup.remove(g);
  flashPool.push(...flashes);   // flash riciclati via pool
  flashes = [];
}
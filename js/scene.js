// Scena three.js: renderer, luci, cielo, terreno 3D, acqua, vegetazione, membrane, meteo
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { TaaPass } from './taa.js';
import { WORLD, WATER_Y, DAY_LEN, SEASONS, CFG, rand, TAU, clamp, $ } from './config.js';
import { ST } from './state.js';
import { heightAt, baseHeight, rivers, moistureAt, onTerrainChanged } from './terrain.js';
import { planVegetation, VEG_CAPS, FLOWER_COLORS, vegVAt } from './veg.js';

/* ---------- renderer / scena / camera ---------- */
const app = $('app');
// mobile (pointer coarse o schermo piccolo): DPR 1.5 e ombre 1024 — bloom +
// PCFSoftShadow a DPR 2 costano cari FPS sulle GPU mobili
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
app.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1b2a);
// nebbia scala col mondo (×10): con i vecchi 160/420 il mondo intero finiva
// dentro la nebbia (tutto del colore del cielo = scena "spenta")
// far spinto oltre l'orizzonte visibile: la saturazione della foschia cade all'orizzonte
// invece di tagliare il terreno in mezzo alla vista (la "riga" diagonale).
// near 1400 -> 2000: con camera max 1600 mezza isola era foschia dalla vista da
// lontano (lato opposto ~2450u -> 40%); ora l'isola resta leggibile e la foschia
// morde solo il mare oltre l'orizzonte. far invariato (4000 < raggio mare 4165:
// il bordo resta saturo, niente linea).
scene.fog = new THREE.Fog(0x0d1b2a, 2000, 4000);

export const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 4000);
camera.position.set(200, 250, 600);

export const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.maxDistance = 1600;
controls.minDistance = 15;
controls.maxPolarAngle = Math.PI * 0.49;
controls.target.set(0, 4, 0);

/* ---------- luci ---------- */
export const hemi = new THREE.HemisphereLight(0x9fc4e8, 0x2a3d2a, 0.9);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xffe8c0, 2.0);
sun.position.set(90, 140, 60);
sun.castShadow = true;
sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
sun.shadow.camera.left = -1400; sun.shadow.camera.right = 1400;
sun.shadow.camera.top = 1400; sun.shadow.camera.bottom = -1400;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 4000;
sun.shadow.bias = -0.0004;
scene.add(sun);
const moonLight = new THREE.DirectionalLight(0x8fb8ff, 0);
moonLight.position.set(-90, 80, -60);
scene.add(moonLight);

/* ---------- postprocessing ----------
   MSAA SULLA MEMBRANA TRANSPARENTE: provato e SCARTATO — con samples>0 il
   resolve del composer su GL software (SwiftShader) produce chiazze quadrate
   luminescenti sull'overlap membrana-trasparente + nucleo-opaco (misurato in
   temp/diag-issue3e.mjs: msaa 0 -> chiazze spariscono). Peggio dell'aliasing
   che risolveva: puntini a blocchi = proprio il sintomo della issue #3.
   Target default (HalfFloat, no MSAA); la leggibilità da lontano viene da
   bloom/emissive/fog calibrati, non dall'AA. */
export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// threshold 0.25 -> 0.9: col vecchio valore anche il terreno illuminato superava
// la soglia → bloom su TUTTA la scena (wash lattiginoso, mondo illeggibile da
// lontano). Ora bloomano solo le sorgenti vere: fuoco (HDR), bioluminescenza
// notturna, glint dell'acqua. strength 0.7 -> 0.45, radius 0.55 -> 0.4 (alone
// stretto: le celle restano corpi leggibili, non lucciole).
export const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.4, 0.9);
composer.addPass(bloomPass);
// TAA-lite (issue #3): EMA temporale gated dalla distanza, ultimo della catena.
// A zoom max le celle sono puntini sub-pixel e il loro moto shimmereggia
// (aliasing TEMPORALE: FXAA/MSAA sono spaziali e non lo risolvono). L'EMA
// miscela il frame con la storia solo da lontano (blend 0 da vicino: niente
// ghosting sul gameplay) e si azzera quando la camera si muove. See js/taa.js.
export const taaPass = new TaaPass(camera, controls);
composer.addPass(taaPass);
// sincronizza subito i render target e il pass bloom al pixelRatio del renderer:
// al load i target del composer sono a DPR ma bloomPass resta a risoluzione CSS
// (sin cronico finché non scatta un resize) — disallineamento che su GPU reali
// puo' produrre artefatti di compositing.
composer.setSize(innerWidth, innerHeight);

/* ---------- sole, luna e stelle ---------- */
const sunMesh = new THREE.Mesh(new THREE.SphereGeometry(9, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0xfff2c0, fog: false }));
scene.add(sunMesh);
function makeMoonTexture() {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#cfe4f8';
  c.fillRect(0, 0, 256, 256);
  const craters = [[60, 70, 22], [150, 110, 16], [90, 170, 12], [190, 60, 10], [120, 40, 8], [200, 180, 14], [40, 200, 9], [160, 220, 7], [230, 120, 6]];
  for (const [x, y, r] of craters) {
    c.fillStyle = 'rgba(150, 175, 200, 0.55)';
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(120, 145, 170, 0.5)';
    c.beginPath(); c.arc(x - r * 0.2, y - r * 0.2, r * 0.7, 0, Math.PI * 2); c.fill();
  }
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}
const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(4.5, 24, 24),
  new THREE.MeshBasicMaterial({ map: makeMoonTexture(), fog: false }));
scene.add(moonMesh);
// Skybox: la cupola segue la camera ogni frame (applyDayNight) — le stelle sono
// "infinitamente lontane": niente parallasse, la camera non le attraversa mai e
// la cupola non è legata alla scala dell'isola. Raggio 1500 con fog:false (il
// fog near=1400 altrimenti le scialla); size 1.6→4.0 per mantenere la dimensione
// apparente a distanza 3× maggiore.
const STAR_R = 1500;
const starMat = new THREE.PointsMaterial({ color: 0xd8ecff, size: 4.0, transparent: true, opacity: 0, depthWrite: false, fog: false });
let stars;
{
  const n = 900, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const th = rand(0, TAU), ph = rand(0.05, 1.35);
    pos[i*3] = Math.cos(th) * Math.sin(ph) * STAR_R;
    pos[i*3+1] = Math.cos(ph) * STAR_R;
    pos[i*3+2] = Math.sin(th) * Math.sin(ph) * STAR_R;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  stars = new THREE.Points(g, starMat);
  scene.add(stars);
}

/* ---------- terreno 3D ---------- */
// SEG 256 (issue #8): il nuovo terreno ha creste ridged (wl ~170u) e fbm
// (wl ~77u) — a 180 segmenti (passo ~24u) i versati erano spigolosi; 256
// (passo ~17u) li distendono senza pesare (66k vertici, normals on-the-fly).
const SEG = 256, TSIZE = WORLD * 2.6;
const terrainGeo = new THREE.PlaneGeometry(TSIZE, TSIZE, SEG, SEG);
terrainGeo.rotateX(-Math.PI / 2);
const tPos = terrainGeo.attributes.position;
const tHeights = new Float32Array(tPos.count);
const tHash = new Float32Array(tPos.count);   // hash per-vertice: accenti stagionali a chiazze
const tMoist = new Float32Array(tPos.count);  // umidità per-vertice (X/Z fissi: valida anche dopo rebuildWorld)
for (let i = 0; i < tPos.count; i++) {
  const v = Math.sin(tPos.getX(i) * 12.9898 + tPos.getZ(i) * 78.233) * 43758.5453;
  tHash[i] = v - Math.floor(v);
}
/* (ri)posiziona i vertici sul heightmap corrente e rinfresca l'umidità
   per-vertice — chiamata al load e da rebuildWorld quando il seed cambia
   (la topologia fissa non cambia mai; X/Z dei vertici sono fissi) */
function rebuildTerrainHeights() {
  for (let i = 0; i < tPos.count; i++) {
    const h = heightAt(tPos.getX(i), tPos.getZ(i));
    tHeights[i] = h;
    tPos.setY(i, h);
    tMoist[i] = moistureAt(tPos.getX(i), tPos.getZ(i));
  }
  tPos.needsUpdate = true;
  terrainGeo.computeVertexNormals();
}
rebuildTerrainHeights();
terrainGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(tPos.count * 3), 3));
const terrain = new THREE.Mesh(terrainGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
terrain.receiveShadow = true;
scene.add(terrain);
export { terrain };   // pickabile dal click di ispezione del terreno (ui.js)

const cSand = new THREE.Color(0x7a6a4e), cDeep = new THREE.Color(0x274156);
const cDry = new THREE.Color(0x8a7f4a);   // bioma arido: erba tendente al secco (fase 1)
const tmpA = new THREE.Color(), tmpB = new THREE.Color(), tmpC = new THREE.Color();
/* m = umidità [0,1] del vertice (campo seedato, terrain.js): le bande d'erba
   viraano verso il secco dove il bioma è arido — chiazze procedurali stabili
   (la base verde resta: il bias è soft, max ~35%) */
function seasonPalette(h, s, m = 1) {
  if (h < WATER_Y - 1) return cDeep;
  // sabbia solo sulla battigia (linea d'acqua -> -0.8) con blend: niente anello/seam
  // sulla piana interna (che sta a h≈0..1 e deve restare verde)
  if (h < -0.8) return tmpA.copy(cSand).lerp(tmpB.set(s.grass), clamp((h - (WATER_Y)) / 1.4, 0, 1));
  if (h < 4) return tmpA.set(s.grass).lerp(tmpB.set(s.grass2), clamp((h + 0.8) / 4.8, 0, 1)).lerp(cDry, (1 - m) * 0.35);
  if (h < 7) return tmpA.set(s.grass2).lerp(tmpB.set(s.rock), clamp((h - 4) / 3, 0, 1)).lerp(cDry, (1 - m) * 0.18);
  // linea della neve per stagione (in inverno scende)
  return tmpA.set(s.rock).lerp(tmpB.set(s.snow), clamp((h - (s.snowLine ?? 7)) / 2.5, 0, 1));
}
const tmpD = new THREE.Color();
/* l'accent stagionale (chiazze autunno) tinge erba e roccia, NON i cappucci di
   neve: il lerp decade con il peso della neve (linea+2.5u), così la neve resta
   bianca in ogni stagione (issue #8bis: "la neve dovrebbe essere sulle montagne") */
const snowFrac = (h, line) => clamp((h - (line ?? 7)) / 2.5, 0, 1);
function refreshTerrain(sA, sB, t) {
  const col = terrainGeo.attributes.color;
  for (let i = 0; i < tPos.count; i++) {
    const h = tHeights[i], gate = tHash[i], m = tMoist[i];
    seasonPalette(h, sA, m); tmpD.copy(tmpA);
    if (sA.accent && gate > (sA.accentGate ?? 0)) tmpD.lerp(tmpB.set(sA.accent), (sA.accentAmt ?? 0.4) * (1 - snowFrac(h, sA.snowLine)));
    if (t > 0) {
      seasonPalette(h, sB, m); tmpC.copy(tmpA);
      if (sB.accent && gate > (sB.accentGate ?? 0)) tmpC.lerp(tmpB.set(sB.accent), (sB.accentAmt ?? 0.4) * (1 - snowFrac(h, sB.snowLine)));
      tmpD.lerp(tmpC, t);
    }
    col.setXYZ(i, tmpD.r, tmpD.g, tmpD.b);
  }
  col.needsUpdate = true;
}

/* ---------- mare ---------- */
const water = new THREE.Mesh(
  new THREE.CircleGeometry(WORLD * 2.45, 96),   // r >= fog far: il bordo del mare resta saturo di foschia (niente linea)
  // depthWrite:false — alla battigia acqua e terreno sono quasi complanari: con
  // la scrittura depth attiva le due superfici si contendono il depth buffer in
  // modo frame-dipendente (flickering delle coste). Senza scrittura il depth resta
  // monopolio del terreno: l'acqua lo testa e si blended sopra (battigia pulita,
  // i fondali bassi si intravedono attraverso l'opacità 0.82).
  new THREE.MeshStandardMaterial({ color: 0x1c5a7a, transparent: true, opacity: 0.82, roughness: 0.15, metalness: 0.1, emissive: 0x0a2a3a, emissiveIntensity: 0.5, depthWrite: false })
);
water.rotation.x = -Math.PI / 2;
water.position.y = WATER_Y;
scene.add(water);
export { water };   // pickabile dal click di ispezione del terreno (ui.js)

/* ---------- nastro d'acqua dei fiumi ---------- */
const ribbonMat = new THREE.MeshStandardMaterial({
  color: 0x2a7a9a, transparent: true, opacity: 0.85, roughness: 0.2,
  emissive: 0x0a2a3a, emissiveIntensity: 0.6, side: THREE.DoubleSide
});
export let ribbonMeshes = [];   // (ri)assegnato da rebuildRivers: export let = binding live per ui.js
/* (ri)genera i nastri dei fiumi: al cambio seed i vecchi mesh vengono rimossi
   e le geometrie dispose (il materiale è condiviso, vive con la scena) */
function rebuildRivers() {
  for (const m of ribbonMeshes) { scene.remove(m); m.geometry.dispose(); }
  ribbonMeshes = [];
  for (const pts of rivers) {
    const verts = [], idx = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
      let dx = q.x - o.x, dz = q.z - o.z;
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const y = baseHeight(p.x, p.z) - 0.9;
      verts.push(p.x - dz * 2.4, y, p.z + dx * 2.4, p.x + dz * 2.4, y, p.z - dx * 2.4);
      if (i < pts.length - 1) idx.push(i*2, i*2+1, i*2+2, i*2+1, i*2+3, i*2+2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const ribbon = new THREE.Mesh(g, ribbonMat);
    scene.add(ribbon);
    ribbonMeshes.push(ribbon);
  }
}
rebuildRivers();
refreshTerrain(SEASONS[0], SEASONS[0], 0);

/* ---------- vegetazione (issue #4: biomi completi) ----------
   I PIAZZAMENTI vivono in js/veg.js (modulo puro/headless, testato in smoke):
   planVegetation() restituisce gli elenchi {x,z,s,…} per categoria e qui
   istanziamo le mesh. Mesh instanced create una volta; buildVegetation() le
   ripopola (matrici + count) al load e a ogni cambio seed — nessuna
   ricreazione, nessun leak. RNG LOCALE seedato (localRng in veg.js): la
   vegetazione è funzione pura del seed e NON consuma il flusso RNG di
   simulazione. Densità: bias soft su moistureAt per categoria (i pini nelle
   zone umide, i cespugli tollerano il secco, i fiori solo i prati umidi). */
export let leafMat;
const dummy = new THREE.Object3D();
const tmpColor = new THREE.Color();
leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.85 });
// materiali stagionali: applySeasons() li tinge fra i colori di SEASONS
// (chiome/cespugli su .leaf, erba su .grass, canne e fiori su tinte proprie)
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.9 });
const bushMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.9 });
const grassMat = new THREE.MeshStandardMaterial({ color: 0x4f9c46, roughness: 0.95 });
const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
const stemMat = new THREE.MeshStandardMaterial({ color: 0x3d7a3a, roughness: 0.9 });
const stumpMat = new THREE.MeshStandardMaterial({ color: 0x4a3527, roughness: 0.95 });
const outcropMat = new THREE.MeshStandardMaterial({ color: 0x646a72, roughness: 0.95 });
const reedMat = new THREE.MeshStandardMaterial({ color: 0x7a8a3a, roughness: 0.9 });
const willowLeafMat = new THREE.MeshStandardMaterial({ color: 0x6aa84f, roughness: 0.85 });
// tinte stagionali di canne (verde → secco autunnale → paglierino invernale) e
// fiori (pieni → spenti: il colore del materiale MOLTIPLICA i colori per
// istanza, quindi una tinta grigia in inverno spegne i fiori senza toccarli)
const REED_TINT = [0x7a8a3a, 0x6f7d33, 0xa89040, 0xb9b5a2];
const FLOWER_TINT = [0xffffff, 0xffffff, 0xf2e2c4, 0x9aa4b4];
const tintA = new THREE.Color(), tintB = new THREE.Color();
const WHITE_C = new THREE.Color(0xffffff);

// Proporzioni (feedback utente): le celle (~5-7u di diametro) erano grandi quanto
// gli alberi (~5-8u) → ambiente in miniatura. Alberi ×3 in altezza (14-25u totali,
// 2-4× una cellula) con chioma più slanciata per una silhouette di pino realistica
// (raggio/altezza 0.42 → 0.19, non ×3 uniforme = 5.7: occlude meno il suolo).
// Solo visivo: la vegetazione usa localRng, non tocca l'RNG di simulazione né il balance.
const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 1.2, 6.6, 6), trunkMat, VEG_CAPS.trees);
const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 13.5, 7), leafMat, VEG_CAPS.trees);
trunks.castShadow = leaves.castShadow = true;
const rocks = new THREE.InstancedMesh(
  new THREE.DodecahedronGeometry(1, 0),
  new THREE.MeshStandardMaterial({ color: 0x6a7078, roughness: 0.95 }), VEG_CAPS.rocks);
rocks.castShadow = true;
// issue #4: cespugli, ciuffi d'erba, fiori (testa colorata per istanza + stelo),
// ceppi, affioramenti sulle alture, canne e salici lungo i fiumi. Ombre solo su
// pini/massi/salici: il sottobosco è troppo piccolo per costare shadow map.
const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), bushMat, VEG_CAPS.bushes);
const grassTufts = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1.5, 4), grassMat, VEG_CAPS.grass);
const flowerHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 6, 5), flowerMat, VEG_CAPS.flowers);
const flowerStems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 1, 4), stemMat, VEG_CAPS.flowers);
const stumpMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.8, 1, 7), stumpMat, VEG_CAPS.stumps);
const outcrops = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), outcropMat, VEG_CAPS.outcrops);
const reedMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.1, 3, 4), reedMat, VEG_CAPS.reeds);
const willowTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.75, 5, 6), trunkMat, VEG_CAPS.willows);
const willowCrowns = new THREE.InstancedMesh(new THREE.SphereGeometry(2.4, 7, 6), willowLeafMat, VEG_CAPS.willows);
willowTrunks.castShadow = willowCrowns.castShadow = true;
// Posizioni (x,z piatti) di OGNI categoria piazzata da buildVegetation: la
// scheda di ispezione del terreno (ui.js) conta la vegetazione nel raggio del
// click. Ripopolate a ogni rebuild (cambio seed): nessuna crescita tra un load
// e l'altro.
export const vegTrees = [];
export const vegRocks = [];
export const vegBushes = [];
export const vegGrass = [];
export const vegFlowers = [];
export const vegReeds = [];
export const vegWillows = [];

/* Riempe le mesh instanced dal piano di veg.js. Le altezze y sono relative al
   terreno (heightAt) perché il piano contiene solo (x,z): le geometrie sono
   centinate, quindi la base va a h + semialtezza×scala. */
/* Riferimenti al piano di erba e cespugli (stesso oggetto, per seed):
   updateVegVitality() ricomponne le loro matrici quando il campo di vitalità
   cambia — overgrazing visibile come erba più rada / cespugli più sottili. */
let grassPlan = [], bushPlan = [];
function buildVegetation() {
  const plan = planVegetation();
  grassPlan = plan.grass; bushPlan = plan.bushes;
  vegTrees.length = 0; vegRocks.length = 0; vegBushes.length = 0;
  vegGrass.length = 0; vegFlowers.length = 0; vegReeds.length = 0; vegWillows.length = 0;
  let i = 0;
  // pini: base del tronco a terra (centro h + 3.3s = metà altezza 6.6/2),
  // chioma h + 10.8s → vertice h+17.55s → altezza al suolo ~10-14u (issue
  // #8bis: s = 0.55-0.8 in veg.js; le colline/montagne devono dominarli)
  for (const t of plan.trees) {
    const h = heightAt(t.x, t.z);
    dummy.position.set(t.x, h + 3.3 * t.s, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.setScalar(t.s);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    dummy.position.y = h + 10.8 * t.s;
    dummy.updateMatrix();
    leaves.setMatrixAt(i, dummy.matrix);
    vegTrees.push(t.x, t.z);
    i++;
  }
  trunks.count = leaves.count = i;
  i = 0;
  for (const r of plan.rocks) {
    dummy.position.set(r.x, heightAt(r.x, r.z) + 0.2, r.z);
    dummy.rotation.set(r.rx, r.ry, r.rz);
    // ×2.5: massi alla scala delle celle (diametro 2.5-9u vs celle 5-7u)
    dummy.scale.setScalar(r.s);
    dummy.updateMatrix();
    rocks.setMatrixAt(i++, dummy.matrix);
    vegRocks.push(r.x, r.z);
  }
  rocks.count = i;
  i = 0;
  for (const b of plan.bushes) {
    dummy.position.set(b.x, heightAt(b.x, b.z) + 0.5 * b.s, b.z);
    dummy.rotation.set(0, b.rot, 0);
    dummy.scale.set(b.s, b.s * 0.72, b.s);          // cespugolo schiacciato
    dummy.updateMatrix();
    bushes.setMatrixAt(i++, dummy.matrix);
    vegBushes.push(b.x, b.z);
  }
  bushes.count = i;
  i = 0;
  for (const g of plan.grass) {
    dummy.position.set(g.x, heightAt(g.x, g.z) + 0.65 * g.s, g.z);
    dummy.rotation.set(g.tilt, g.rot, g.tilt * 0.7);
    dummy.scale.setScalar(g.s);
    dummy.updateMatrix();
    grassTufts.setMatrixAt(i++, dummy.matrix);
    vegGrass.push(g.x, g.z);
  }
  grassTufts.count = i;
  i = 0;
  for (const f of plan.flowers) {
    const h = heightAt(f.x, f.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.setScalar(f.s);
    dummy.position.set(f.x, h + 0.45 * f.s, f.z);   // stelo: base a terra
    dummy.updateMatrix();
    flowerStems.setMatrixAt(i, dummy.matrix);
    dummy.position.y = h + 1.0 * f.s;               // testa sopra lo stelo
    dummy.updateMatrix();
    flowerHeads.setMatrixAt(i, dummy.matrix);
    flowerHeads.setColorAt(i, tmpColor.set(FLOWER_COLORS[f.col]));
    vegFlowers.push(f.x, f.z);
    i++;
  }
  flowerStems.count = flowerHeads.count = i;
  if (flowerHeads.instanceColor) flowerHeads.instanceColor.needsUpdate = true;
  i = 0;
  for (const s of plan.stumps) {
    dummy.position.set(s.x, heightAt(s.x, s.z) + 0.4 * s.s, s.z);
    dummy.rotation.set(0, s.rot, 0);
    dummy.scale.setScalar(s.s);
    dummy.updateMatrix();
    stumpMesh.setMatrixAt(i++, dummy.matrix);
  }
  stumpMesh.count = i;
  i = 0;
  for (const o of plan.outcrops) {
    dummy.position.set(o.x, heightAt(o.x, o.z) + 0.12 * o.s, o.z);
    dummy.rotation.set(o.tilt, o.rot, o.tilt * 0.7);
    dummy.scale.set(o.s, o.s * 0.45, o.s);          // lastra appiattita a filo
    dummy.updateMatrix();
    outcrops.setMatrixAt(i++, dummy.matrix);
  }
  outcrops.count = i;
  i = 0;
  for (const r of plan.reeds) {
    dummy.position.set(r.x, heightAt(r.x, r.z) + 1.4 * r.s, r.z);
    dummy.rotation.set(r.tilt, r.rot, r.tilt);
    dummy.scale.setScalar(r.s);
    dummy.updateMatrix();
    reedMesh.setMatrixAt(i++, dummy.matrix);
    vegReeds.push(r.x, r.z);
  }
  reedMesh.count = i;
  i = 0;
  for (const w of plan.willows) {
    const h = heightAt(w.x, w.z);
    dummy.rotation.set(0, w.rot, 0);
    dummy.scale.setScalar(w.s);
    dummy.position.set(w.x, h + 2.2 * w.s, w.z);    // tronco (geometria altura 5)
    dummy.updateMatrix();
    willowTrunks.setMatrixAt(i, dummy.matrix);
    dummy.position.y = h + 5.1 * w.s;               // chioma globosa
    dummy.scale.set(w.s, w.s * 0.72, w.s);
    dummy.updateMatrix();
    willowCrowns.setMatrixAt(i, dummy.matrix);
    vegWillows.push(w.x, w.z);
    i++;
  }
  willowTrunks.count = willowCrowns.count = i;
}
buildVegetation();
scene.add(trunks, leaves, rocks, bushes, grassTufts, flowerStems, flowerHeads,
  stumpMesh, outcrops, reedMesh, willowTrunks, willowCrowns);

/* Feedback ecosistema: overgrazing visibile. Il campo di vitalità (veg.js)
   scende sotto il pressione del branco; erba e cespugli scalano con v — nelle
   celle pascolate l'erba si rada (min 35% dell'altezza) e i cespugli si
   assottigliano (min 55%). Ricomposto a bassa frequenza da main.js (~2Hz):
   alcune migliaia di matrici, irrilevante; a 60fps sarebbe uno spreco.
   v=1 (densità base del seed) = scala piena del piano. */
export function updateVegVitality() {
  let i = 0;
  for (const g of grassPlan) {
    const m = 0.35 + 0.65 * vegVAt(g.x, g.z);
    dummy.position.set(g.x, heightAt(g.x, g.z) + 0.65 * g.s * m, g.z);
    dummy.rotation.set(g.tilt, g.rot, g.tilt * 0.7);
    dummy.scale.setScalar(g.s * m);
    dummy.updateMatrix();
    grassTufts.setMatrixAt(i++, dummy.matrix);
  }
  grassTufts.instanceMatrix.needsUpdate = true;
  i = 0;
  for (const b of bushPlan) {
    const m = 0.55 + 0.45 * vegVAt(b.x, b.z);
    dummy.position.set(b.x, heightAt(b.x, b.z) + 0.5 * b.s * m, b.z);
    dummy.rotation.set(0, b.rot, 0);
    dummy.scale.set(b.s * m, b.s * 0.72 * m, b.s * m);
    dummy.updateMatrix();
    bushes.setMatrixAt(i++, dummy.matrix);
  }
  bushes.instanceMatrix.needsUpdate = true;
}

/* rebuildWorld(): ricostruisce tutta la scena procedurale (vertici + umidità,
   fiumi, vegetazione, colorazione stagionale) sul terreno corrente. Registrata
   come hook di terrain.js: ogni initTerrain(seed) con seed diverso la richiama
   automaticamente. Il server non importa scene.js: nessun overhead. */
export function rebuildWorld() {
  rebuildTerrainHeights();   // vertici Y + tMoist (X/Z fissi, validi sempre)
  rebuildRivers();
  buildVegetation();
  refreshTerrain(SEASONS[ST.seasonIdx], SEASONS[ST.seasonIdx], 0);
}
onTerrainChanged(rebuildWorld);

// (il shader della membrana delle cellule è in views.js: ora istanziato, con
// colore/alpha per-istanza via attributi custom iCol/iAlpha)

export const worldGroup = new THREE.Group();
scene.add(worldGroup);

/* ---------- giorno/notte: apply ---------- */
const skyNight = new THREE.Color(0x040816), skyDusk = new THREE.Color(0xc2542e), skyDay = new THREE.Color(0x7ab8e8);
// cielo per tipo di meteo: tempesta/pioggia scuriscono, siccità/caldo = foschia calda
const WX_SKY = { storm: 0x3a4456, rain: 0x55657c, drought: 0x8a7a52, heat: 0x96683c };
const wxSkyC = new THREE.Color();
const skyC = new THREE.Color(), leafA = new THREE.Color(), leafB = new THREE.Color();
/* effetti del meteo attivo (neutri/ null se sereno) */
export function wxNow() {
  const s = ST.storm;
  return s ? (CFG.weather.types[s.type] || CFG.weather.types.storm) : null;
}
let lastTerrainKey = '';

export function dayPhase() {
  const dayT = (ST.simT / DAY_LEN) % 1;
  ST.night = clamp((-Math.sin(dayT * TAU) - 0.02) * 5, 0, 1);
}
export function stormPower() {
  const s = ST.storm;
  return s ? clamp(Math.min(s.t, s.dur - s.t) / 4, 0, 1) : 0;
}
/* Preannunzio (telegraph): ramp 0..1 negli ultimi CFG.weather.telegraph secondi
   dell'evento programmato (ST.wxNext) — il cielo prende il colore del meteo che
   sta arrivando. Solo visivo: il modello resta invariato (evento = ST.storm). */
export function wxTelegraph() {
  const n = ST.wxNext;
  if (!n || ST.storm) return 0;
  const w = CFG.weather.telegraph;
  return w > 0 ? clamp(1 - (n.at - ST.simT) / w, 0, 1) : 0;
}
export function applyDayNight() {
  dayPhase();
  const dayT = (ST.simT / DAY_LEN) % 1;
  const th = dayT * TAU;
  const a = Math.sin(th);
  const sp = stormPower();
  const we = wxNow();
  const dim = we ? we.sky : 0;                    // 0 sereno -> 0.65 tempesta
  sun.position.set(Math.cos(th) * 0.9 * 1600, a * 1600, 0.35 * 1600);
  // cielo solidale alla camera: i dischi visivi (sole, luna, stelle) si pongono
  // rispetto alla camera — si comportano come "infinitamente lontani", niente
  // parallasse e la camera li attraversa mai. Le direzioni delle luci
  // (sun/moonLight, DirectionalLight) restano instead mondane, invariate.
  sunMesh.position.copy(camera.position).add(sun.position);
  sunMesh.visible = a > -0.15;
  moonMesh.position.set(-sun.position.x * 1.4, Math.max(800, -sun.position.y * 1.2), -sun.position.z * 1.4).add(camera.position);
  moonMesh.visible = a < 0.05;
  const t1 = clamp((a + 0.18) / 0.18, 0, 1);
  skyC.copy(skyNight).lerp(skyDusk, t1).lerp(skyDay, clamp(a / 0.25, 0, 1));
  // il meteo tinge cielo/foschia: di notte attenuato (il terreno non virale al colore del meteo)
  if (sp > 0 && we) skyC.lerp(wxSkyC.set(WX_SKY[ST.storm.type] || WX_SKY.storm), sp * (0.3 + dim * 0.55) * (1 - ST.night * 0.8));
  // preannunzio: gli ultimi secondi dell'evento in programma tingono il cielo
  // del suo colore (ramp graduale — il telegraph visivo della previsione meteo)
  const pre = wxTelegraph();
  if (pre > 0) skyC.lerp(wxSkyC.set(WX_SKY[ST.wxNext.type] || WX_SKY.storm), pre * 0.28 * (1 - ST.night * 0.8));
  scene.background.copy(skyC);
  scene.fog.color.copy(skyC);
  sun.intensity = clamp(a * 2.6, 0, 2.2) * (1 - sp * dim * 1.2) * (1 - pre * 0.25);
  hemi.intensity = 0.9 * (1 - sp * dim * 0.7);
  moonLight.intensity = ST.night * 0.5;
  stars.position.copy(camera.position);
  starMat.opacity = ST.night * (1 - sp);
  bloomPass.strength = 0.45 + ST.night * 0.3;
  // NIENTE marea animata (rimossa): il piano d'acqua interseca il terreno quasi
  // complanare negli avallamenti pianeggianti — dove la pendenza è ~0 anche
  // 0.001u/frame di oscillazione spazzano la linea di riva di diversi pixel, e
  // i triangoli grossolani della riva (24.6u) rendono lo scorrere a salti →
  // flickering (misurato in temp/diag-flicker-live.mjs: marea 2.3% pixel/frame
  // vs 0.8% con acqua ferma, vista dall'alto; ridurne l'ampiezza non basta:
  // in zona a pendenza zero qualunque ampiezza spazza). Il livello resta
  // WATER_Y, fissato alla creazione del mesh (niente assegnazione qui).
}
let hudSeason = -1; // ultima stagione mostrata in HUD

export function applySeasons() {
  const blend = ST.seasonBlend < 1 ? ST.seasonBlend : 0;
  leafA.set(SEASONS[ST.seasonIdx].leaf);
  leafB.set(SEASONS[(ST.seasonIdx + 1) % 4].leaf);
  leafMat.color.copy(leafA).lerp(leafB, blend);
  //(issue #4) il sottobosco segue la stagione: cespugli/salici come le chiome,
  // erba sui colori .grass, canne e fiori su tinte dedicate (inverno: fiori
  // spenti, canne paglierine — il materiale moltiplica i colori per istanza)
  bushMat.color.copy(leafA).lerp(leafB, blend);
  willowLeafMat.color.copy(leafA).lerp(leafB, blend).lerp(WHITE_C, 0.25);
  tintA.set(SEASONS[ST.seasonIdx].grass);
  tintB.set(SEASONS[(ST.seasonIdx + 1) % 4].grass);
  grassMat.color.copy(tintA).lerp(tintB, blend);
  tintA.set(REED_TINT[ST.seasonIdx]);
  tintB.set(REED_TINT[(ST.seasonIdx + 1) % 4]);
  reedMat.color.copy(tintA).lerp(tintB, blend);
  tintA.set(FLOWER_TINT[ST.seasonIdx]);
  tintB.set(FLOWER_TINT[(ST.seasonIdx + 1) % 4]);
  flowerMat.color.copy(tintA).lerp(tintB, blend);
  const key = ST.seasonIdx + ':' + ST.seasonBlend.toFixed(2);
  if (key !== lastTerrainKey) {
    lastTerrainKey = key;
    if (ST.seasonBlend < 1) refreshTerrain(SEASONS[ST.seasonIdx], SEASONS[(ST.seasonIdx + 1) % 4], ST.seasonBlend);
    else refreshTerrain(SEASONS[ST.seasonIdx], SEASONS[ST.seasonIdx], 0);
  }
  if (ST.seasonIdx !== hudSeason) { hudSeason = ST.seasonIdx; $('stat-season').textContent = SEASONS[ST.seasonIdx].name; }
}

/* ---------- pioggia (evento meteo: solo storm/rain hanno rain > 0) ----------
   La box di pioggia segue la camera (RAIN_R attorno a camera.x/z), non il mondo:
   prima era fissa ±160 sull'origine → pioggia visibile solo in quella zona. */
const RAIN_N = 3000;
const RAIN_R = 220;
const rainPos = new Float32Array(RAIN_N * 3);
const rainVel = new Float32Array(RAIN_N);
for (let i = 0; i < RAIN_N; i++) {
  rainPos[i*3] = rand(-RAIN_R, RAIN_R); rainPos[i*3+1] = rand(0, 90); rainPos[i*3+2] = rand(-RAIN_R, RAIN_R);
  rainVel[i] = rand(45, 70);
}
const rainGeo = new THREE.BufferGeometry();
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainMat = new THREE.PointsMaterial({ color: 0xa8c4e0, size: 0.9, transparent: true, opacity: 0, depthWrite: false });
const rainPts = new THREE.Points(rainGeo, rainMat);
rainPts.visible = false;
scene.add(rainPts);


/* ---------- fuoco (evento ambientale spaziale): nucleo + luce + anello ---------- */
const fireCore = new THREE.Mesh(
  new THREE.SphereGeometry(4, 16, 16),
  // colore > 1 (HDR nel target HalfFloat): col bloom threshold 0.9 il vecchio
  // 0xff7a1a non avrebbe più bloomato — così il nucleo resta una sorgente luminosa
  new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.62, 0.16) }));
const fireLight = new THREE.PointLight(0xff6a1a, 0, 260, 1.8);
const fireRing = new THREE.Mesh(
  new THREE.RingGeometry(CFG.fire.radius * 0.96, CFG.fire.radius, 64),
  new THREE.MeshBasicMaterial({ color: 0xff5a1a, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
fireRing.rotation.x = -Math.PI / 2;
fireCore.visible = fireRing.visible = false;
scene.add(fireCore, fireLight, fireRing);

/* aggiorna il fuoco: ramp-in/out di 2s, pulsazione, posizione sul terreno.
   Niente fire (ST.fire null) -> tutto nascosto (il reset estingue). */
export function updateFireVis(dt) {
  const f = ST.fire;
  if (!f) { fireCore.visible = fireRing.visible = false; fireLight.intensity = 0; return; }
  const k = clamp(Math.min(f.t, f.dur - f.t) / 2, 0, 1);      // ramp-in/out
  const pulse = 0.85 + 0.15 * Math.sin(ST.simT * 9);
  const y = heightAt(f.x, f.z);
  fireCore.visible = fireRing.visible = true;
  fireCore.position.set(f.x, y + 5, f.z);
  fireCore.scale.setScalar(4 * k * pulse);
  fireRing.position.set(f.x, y + 0.4, f.z);
  fireRing.scale.setScalar(k);
  fireRing.material.opacity = 0.35 * k;
  fireLight.position.set(f.x, y + 12, f.z);
  fireLight.intensity = 1200 * k * pulse;
}

export function updateRain(dt) {
  const sp = stormPower();
  const we = wxNow();
  const rainK = we ? we.rain : 0;                 // siccità/caldo: niente particelle
  rainMat.opacity = sp * 0.65 * rainK;
  rainPts.visible = sp > 0.02 && rainK > 0.02;
  if (!rainPts.visible) return;
  const w = ST.storm.wind;
  const windK = we.wind / 0.6;                    // tempesta = riferimento (invariata)
  const dx = Math.cos(w) * 8 * sp * windK, dz = Math.sin(w) * 8 * sp * windK;
  // box di pioggia centrata sulla camera: particelle che escono (vento o
  // spostamento della camera) oppure toccano il suolo risorgono attorno a essa
  const cx = camera.position.x, cz = camera.position.z;
  const pos = rainGeo.attributes.position;
  for (let i = 0; i < RAIN_N; i++) {
    let y = pos.getY(i) - rainVel[i] * dt * (0.5 + sp * 0.5);
    let x = pos.getX(i) + dx * dt, z = pos.getZ(i) + dz * dt;
    if (y < 0 || Math.abs(x - cx) > RAIN_R || Math.abs(z - cz) > RAIN_R) {
      y = 90;
      x = cx + rand(-RAIN_R, RAIN_R);
      z = cz + rand(-RAIN_R, RAIN_R);
    }
    pos.setXYZ(i, x, y, z);
  }
  pos.needsUpdate = true;
}

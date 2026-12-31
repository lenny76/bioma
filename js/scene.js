// Scena three.js: renderer, luci, cielo atmosferico, terreno 3D, acqua, vegetazione,
// membrane, meteo. I sottomoduli (scene-sky/water/terrain/veg/visuals) sono browser-only.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { TaaPass } from './taa.js';
import { WORLD, WATER_Y, DAY_LEN, SEASONS, CFG, clamp, TAU } from './config.js';
import { heightAt } from './terrain.js';
import { $ } from './dom.js';
import { ST } from './state.js';
import { baseHeight, rivers, onTerrainChanged } from './terrain.js';
import { createTerrain } from './scene-terrain.js';
import { createSky } from './scene-sky.js';
import { createWater } from './scene-water.js';
import { createVegetation } from './scene-veg.js';
import { createWeatherVisuals } from './scene-visuals.js';
import { createPonds } from './scene-ponds.js';
import { createFauna } from './scene-fauna.js';
import { createLandmarks } from './scene-landmarks.js';
import { tr, onLangChange } from './i18n.js';
import { prefersReducedMotion, onReducedMotionChange } from './a11y.js';

/* ---------- renderer / scena / camera ---------- */
const app = $('app');
// mobile (pointer coarse o schermo piccolo): DPR 1.5 e ombre 1024 - bloom +
// PCFSoftShadow a DPR 2 costano cari FPS sulle GPU mobili
const isMobile = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 700;
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isMobile ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// la tone map (ACES) e la color grade vivono nell'ultimo pass (taa.js): qui si
// resta in linearita' HDR verso i target del composer.
renderer.toneMapping = THREE.NoToneMapping;
app.appendChild(renderer.domElement);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc9e8);
// nebbia esponenziale: piu' densa in basso/orizzonte, satura oltre ~3.5km.
// La stessa densita' e' usata dallo shader dell'acqua per fondersi col cielo.
const FOG_DENSITY = 0.00042;
scene.fog = new THREE.FogExp2(0x9fc9e8, FOG_DENSITY);

// Più precisione di profondità all'incrocio tra mare e terreno in lontananza.
export const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 1, 4000);
camera.position.set(200, 250, 600);

export const controls = new OrbitControls(camera, renderer.domElement);
// issue #46: con prefers-reduced-motion niente inerzia della camera
controls.enableDamping = !prefersReducedMotion();
onReducedMotionChange(r => {
  controls.enableDamping = !r;
  if (r) try { controls.update(); } catch { /* best effort */ }
});
controls.dampingFactor = 0.06;
controls.maxDistance = 1600;
controls.minDistance = 15;
controls.maxPolarAngle = Math.PI * 0.49;
controls.screenSpacePanning = false;   // pan (due dita / tasto destro) parallelo al terreno
controls.target.set(0, 4, 0);

/* ---------- luci ---------- */
export const hemi = new THREE.HemisphereLight(0x9fc4e8, 0x2a3d2a, 1.0);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xffe8c0, 2.2);
sun.position.set(90, 140, 60);
sun.castShadow = true;
sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
sun.shadow.camera.left = -1400; sun.shadow.camera.right = 1400;
sun.shadow.camera.top = 1400; sun.shadow.camera.bottom = -1400;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 4000;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.5;
scene.add(sun);
const moonLight = new THREE.DirectionalLight(0x8fb8ff, 0);
moonLight.position.set(-90, 80, -60);
scene.add(moonLight);

/* ---------- postprocessing ----------
   MSAA SULLA MEMBRANA TRASPARENTE: provato e SCARTATO - con samples>0 il
   resolve del composer su GL software (SwiftShader) produce chiazze quadrate
   luminescenti sull'overlap membrana-trasparente + nucleo-opaco. Target default
   (HalfFloat, no MSAA); la qualita' visiva viene da bloom + TAA-lite + ACES/
   color grade/FXAA nell'ultimo pass, senza un target multisample. */
export const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// bloom HDR selettivo: soglia alta (0.85) -> solo sole, fuoco, bioluminescenza
// notturna e glint dell'acqua superano la soglia; forza/raggio morbidi.
export const bloomPass = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.42, 0.55, 0.85);
composer.addPass(bloomPass);
// TAA-lite + output HDR->LDR: miscela temporale gated dalla distanza, poi
// ACES filmic, color grade, vignettatura, grana e FXAA-lite in un solo pass.
export const taaPass = new TaaPass(camera, controls);
composer.addPass(taaPass);
composer.setSize(innerWidth, innerHeight);

/* ---------- cielo atmosferico (cupola, sole, luna, stelle, nuvole) ---------- */
const sky = createSky({ scene, camera });

/* ---------- terreno 3D ---------- */
const terrainView = createTerrain();
const terrain = terrainView.terrain;
scene.add(terrain);
export { terrain };   // pickabile dal click di ispezione del terreno (ui.js)
/* quota della MESH renderizzata (interpolazione per triangoli, cella ~17u):
   le entita' visive (cellule, cibo, carcasse, vegetazione, fuoco) si appoggiano
   qui, non sulla heightmap fine (6u), altrimenti su colline/montagne il mesh
   coarse le copre (fino a ~9u di scarto). La simulazione resta su heightAt. */
export const meshHeightAt = terrainView.meshHeightAt;

/* ---------- mare e fiumi ---------- */
const waterView = createWater({ scene, heightTexture: terrainView.heightTexture, terrainSize: terrainView.size });
export const water = waterView.mesh;
scene.add(water);      // createWater lo aggiunge gia': esplicito per chiarezza picking

export let ribbonMeshes = [];   // (ri)assegnato da rebuildRivers: export let = binding live per ui.js
/* (ri)genera i nastri dei fiumi con UV per lo scorrimento e aRapids per la
   schiuma sulle pendenze; larghezza variabile dalla sorgente alla foce. */
function rebuildRivers() {
  for (const m of ribbonMeshes) { scene.remove(m); m.geometry.dispose(); }
  ribbonMeshes = [];
  for (const pts of rivers) {
    const verts = [], uvs = [], rapids = [], idx = [];
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    let len = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i > 0) len += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
      let dx = q.x - o.x, dz = q.z - o.z;
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      // larghezza naturale: stretta in quota, ampia verso la foce, con leggera
      // variazione organica lungo il corso
      const t = total > 0 ? len / total : 0;
      const hw = 2.15 + 1.95 * t + 0.35 * Math.sin(len * 0.045 + i * 0.37);
      // il nastro resta sopra la MESH del terreno (griglia coarse): quota =
      // massimo della mesh su piu' punti della sezione trasversale + margine
      const lx = p.x - dz * hw, lz = p.z + dx * hw, rx = p.x + dz * hw, rz = p.z - dx * hw;
      let mh = terrainView.meshHeightAt(p.x, p.z);
      for (let k = 1; k <= 4; k++) {
        const f = k / 4;
        mh = Math.max(mh, terrainView.meshHeightAt(lx + (rx - lx) * f, lz + (rz - lz) * f));
      }
      // campiona anche meta' passo lungo la polilinea (nessun crinale tra stazioni)
      const nxt = pts[Math.min(i + 1, pts.length - 1)];
      if (i < pts.length - 1) {
        const mx = (p.x + nxt.x) * 0.5, mz = (p.z + nxt.z) * 0.5;
        mh = Math.max(mh, terrainView.meshHeightAt(mx, mz),
          terrainView.meshHeightAt(mx - dz * hw, mz + dx * hw),
          terrainView.meshHeightAt(mx + dz * hw, mz - dx * hw));
      }
      const y = Math.max(baseHeight(p.x, p.z) - 0.9, mh + 0.30);
      // pendenza locale lungo il corso: alimenta rapide/schiuma nello shader
      const segLen = Math.hypot(nxt.x - p.x, nxt.z - p.z) || 1;
      const segDrop = heightAt(p.x, p.z) - heightAt(nxt.x, nxt.z);
      const rap = clamp((segDrop / segLen - 0.09) / 0.32, 0, 1);
      verts.push(lx, y, lz, rx, y, rz);
      rapids.push(rap, rap);
      const v = len * 0.12;
      uvs.push(0, v, 1, v);
      if (i < pts.length - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('aRapids', new THREE.Float32BufferAttribute(rapids, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    const ribbon = new THREE.Mesh(g, waterView.riverMat);
    ribbon.renderOrder = 2;
    scene.add(ribbon);
    ribbonMeshes.push(ribbon);
  }
}
rebuildRivers();
terrainView.refresh(SEASONS[ST.seasonIdx], SEASONS[ST.seasonIdx], 0);

/* ---------- vegetazione ----------
   Mesh instanced create una volta e ripopolate da buildVegetation() a ogni
   cambio seed; i piazzamenti vengono dal piano puro di js/veg.js (localRng:
   non consuma l'RNG di simulazione). */
const veg = createVegetation(scene, meshHeightAt);
export const leafMat = veg.leafMat;
const { bushMat, grassMat, flowerMat, reedMat, willowLeafMat, broadLeafMat,
  REED_TINT, FLOWER_TINT, BROAD_TINT, tintA, tintB, WHITE_C,
  vegTrees, vegRocks, vegBushes, vegGrass, vegFlowers, vegReeds, vegWillows,
  buildVegetation, updateVegVitality, setVegTime } = veg;
export { vegTrees, vegRocks, vegBushes, vegGrass, vegFlowers, vegReeds, vegWillows, updateVegVitality };

/* stagni/paludi con ninfee (issue #40): generati da terrain.js, vista dedicata */
const pondView = createPonds({ scene, groundH: meshHeightAt });
/* fauna visiva (issue #41): uccelli, farfalle, lucciole */
const fauna = createFauna({ scene, groundH: meshHeightAt });
export const updateFauna = fauna.update;
/* cascate + archi/grotte + sassi di fiume (issue #43/#44) */
const landmarkView = createLandmarks({ scene, groundH: meshHeightAt });

/* rebuildWorld(): ricostruisce tutta la scena procedurale (vertici + umidita',
   fiumi, vegetazione, colorazione stagionale) sul terreno
   corrente. Registrata come hook di terrain.js: ogni initTerrain(seed) con seed
   diverso la richiama automaticamente. Il server non importa scene.js. */
export function rebuildWorld() {
  terrainView.rebuild();
  rebuildRivers();
  buildVegetation();
  pondView.rebuild();
  fauna.rebuild();
  landmarkView.rebuild();
  terrainView.refresh(SEASONS[ST.seasonIdx], SEASONS[ST.seasonIdx], 0);
}
onTerrainChanged(rebuildWorld);

export const worldGroup = new THREE.Group();
scene.add(worldGroup);

/* ---------- giorno/notte e meteo ---------- */
const WX_SKY = { storm: 0x3a4658, rain: 0x5a6b82, drought: 0x9a8458, heat: 0xa06a3c };
const wxSkyC = new THREE.Color();
const skyFallback = new THREE.Color();
const sunDayC = new THREE.Color(0xfff0d4), sunDuskC = new THREE.Color(0xff9a58);
const hemiNightC = new THREE.Color(0x2c4268), hemiDayC = new THREE.Color(0xa8c8ec);
const hemiGroundNight = new THREE.Color(0x121c28), hemiGroundDay = new THREE.Color(0x33452e);
const stormGray = new THREE.Color(0x4a5868);
const flashLightC = new THREE.Color(0xd6e4ff);   // tinta del lampo su nebbia/luci
const mistC = new THREE.Color(0xdbe7ea);         // foschia/nebbia mattutina (issue #38)
let weatherVis = null;                           // inizializzato in fondo al modulo
let bloomScale = 1;                              // moltiplicatore bloom dal preset qualità
const leafA = new THREE.Color(), leafB = new THREE.Color();
let lastTerrainKey = '';

export function wxNow() {
  const s = ST.storm;
  return s ? (CFG.weather.types[s.type] || CFG.weather.types.storm) : null;
}

export function dayPhase() {
  const dayT = (ST.simT / DAY_LEN) % 1;
  ST.night = clamp((-Math.sin(dayT * TAU) - 0.02) * 5, 0, 1);
}
export function stormPower() {
  const s = ST.storm;
  return s ? clamp(Math.min(s.t, s.dur - s.t) / 4, 0, 1) : 0;
}
/* Preannunzio (telegraph): ramp 0..1 negli ultimi CFG.weather.telegraph secondi
   dell'evento programmato (ST.wxNext) - il cielo prende il colore del meteo che
   sta arrivando. Solo visivo: il modello resta invariato (evento = ST.storm). */
export function wxTelegraph() {
  const n = ST.wxNext;
  if (!n || ST.storm) return 0;
  const w = CFG.weather.telegraph;
  return w > 0 ? clamp(1 - (n.at - ST.simT) / w, 0, 1) : 0;
}

const _moonW = new THREE.Vector3();
const _waterEnv = {
  time: 0, sunDir: new THREE.Vector3(), sunColor: new THREE.Color(),
  sunVis: 1, zenith: new THREE.Color(), horizon: new THREE.Color(),
  fogColor: new THREE.Color(), fogDensity: FOG_DENSITY, night: 0,
};

export function applyDayNight() {
  dayPhase();
  const dayT = (ST.simT / DAY_LEN) % 1;
  const th = dayT * TAU;
  const a = Math.sin(th);
  const night = ST.night;
  const sp = stormPower();
  const we = wxNow();
  const dim = we ? we.sky : 0;                    // 0 sereno -> 0.65 tempesta
  const pre = wxTelegraph();
  const stormType = ST.storm ? ST.storm.type : 'storm';
  const flash = weatherVis ? weatherVis.flashLevel() : 0;   // 0..1, decade da solo

  // direzione del sole (luce direzionale) e luna opposta
  sun.position.set(Math.cos(th) * 0.9 * 1600, a * 1600, 0.35 * 1600);
  _moonW.set(-sun.position.x * 1.4, Math.max(800, -sun.position.y * 1.2), -sun.position.z * 1.4);
  sky.sunDir.copy(sun.position).normalize();
  sky.moonDir.copy(_moonW).normalize();

  // nebbia mattutina (issue #38): fascia bassa all'alba, piu' densa con suolo
  // bagnato e calma di vento; sparisce quando il sole sale o col maltempo
  const morningK = clamp((a - 0.005) / 0.07, 0, 1) * clamp((0.36 - a) / 0.26, 0, 1);
  const fogK = morningK * (1 - sp * 0.78) * (0.55 + 0.45 * clamp(ST.rainMem || 0, 0, 1));
  // arcobaleno (issue #38): dopo pioggia/temporale, con sole e senza evento attivo
  const sunUpK = clamp((a - 0.06) / 0.18, 0, 1);
  const rainbowK = clamp(((ST.rainMem || 0) - 0.15) * 1.6, 0, 0.9) * clamp(1 - sp * 1.5, 0, 1) * sunUpK * (1 - night);

  // cielo atmosferico: gradiente giorno/crepuscolo/notte + meteo + nuvole
  sky.updateSky({
    a, night, sp, we, stormType, pre,
    wxNextType: ST.wxNext ? ST.wxNext.type : 'storm',
    simT: ST.simT,
    wind: ST.storm ? ST.storm.wind : 0,
    cloudK: 0.45 + night * 0.05,
    flash,
    rainbowK,
  });
  scene.fog.color.copy(sky.horizon);
  scene.background.copy(sky.horizon);
  if (fogK > 0.001) {
    scene.fog.color.lerp(mistC, fogK * 0.62);
    scene.background.lerp(mistC, fogK * 0.28);
  }
  scene.fog.density = FOG_DENSITY * (1 + fogK * 3.4);
  if (flash > 0.001) {
    // nebbia/sfondo seguono il lampo come la cupola
    scene.fog.color.lerp(flashLightC, flash * 0.55);
    scene.background.lerp(flashLightC, flash * 0.55);
  }

  // luci: sole caldo di giorno, arancio al crepuscolo, luna blu di notte
  const dayK = clamp((a + 0.12) / 0.38, 0, 1);
  const duskK = Math.max(0, 1 - Math.abs(a) * 4.2);
  sun.color.copy(sunDayC).lerp(sunDuskC, Math.min(1, duskK * 1.1));
  sun.intensity = clamp(a * 2.3, 0, 1.95) * (1 - sp * dim * 1.15) * (1 - pre * 0.2);
  hemi.intensity = (0.32 + dayK * 0.64) * (1 - sp * dim * 0.55);
  hemi.color.copy(hemiNightC).lerp(hemiDayC, dayK).lerp(stormGray, sp * 0.35 * (1 - night * 0.5));
  hemi.groundColor.copy(hemiGroundNight).lerp(hemiGroundDay, dayK);
  moonLight.intensity = night * 0.65 * (1 - sp * 0.45);
  if (flash > 0.001) {
    // il lampo alza temporaneamente luci ambientali/direzionali e raffredda la tinta
    sun.intensity += flash * 1.4;
    hemi.intensity += flash * 1.05;
    hemi.color.lerp(flashLightC, flash * 0.6);
    moonLight.intensity += flash * 0.8;
  }

  // bloom/finestra: di notte il bloom sale per la bioluminescenza, col lampo schizza
  bloomPass.strength = (0.34 + night * 0.3 + flash * 0.6) * bloomScale;

  // esposizione e grade del pass finale (piu' luminoso di giorno, piu' cupo di notte)
  if (taaPass.setExposure) taaPass.setExposure((1.0 + night * 0.1 + flash * 0.22) * (1 - sp * dim * 0.12));

  // uniform temporali/ambiente per terreno, vegetazione, acqua
  terrainView.setTime(ST.simT);
  terrainView.setEnv(night, sp);
  if (setVegTime) setVegTime(ST.simT);
  _waterEnv.time = ST.simT;
  _waterEnv.sunDir.copy(sun.position).normalize();
  _waterEnv.sunColor.copy(sky.sunColor);
  _waterEnv.sunVis = clamp((a + 0.08) / 0.16, 0, 1) * (1 - sp * 0.82);
  // il cielo riflesso dall'acqua tiene conto del meteo/notte come la cupola
  _waterEnv.zenith.copy(sky.zenith);
  _waterEnv.horizon.copy(sky.horizon);
  _waterEnv.fogColor.copy(scene.fog.color);
  _waterEnv.fogDensity = scene.fog.density;
  _waterEnv.night = night;
  // inverno: i fiumi gelano (uniform uIce nel shader dei nastri); in coda
  // all'inverno il ghiaccio si scioglie con la transizione di stagione
  _waterEnv.ice = ST.seasonIdx === 3 ? (ST.seasonBlend < 1 ? 1 - ST.seasonBlend : 1) : 0;
  waterView.update(0, _waterEnv);
  pondView.update(ST.simT, night, _waterEnv.ice);
  landmarkView.update(ST.simT, night, _waterEnv.ice);
}
let hudSeason = -1; // ultima stagione mostrata in HUD
onLangChange(() => { hudSeason = -1; });

export function applySeasons() {
  const blend = ST.seasonBlend < 1 ? ST.seasonBlend : 0;
  leafA.set(SEASONS[ST.seasonIdx].leaf);
  leafB.set(SEASONS[(ST.seasonIdx + 1) % 4].leaf);
  leafMat.color.copy(leafA).lerp(leafB, blend);
  //(issue #4) il sottobosco segue la stagione: cespugli/salici come le chiome,
  // erba sui colori .grass, canne e fiori su tinte dedicate (inverno: fiori
  // spenti, canne paglierine - il materiale moltiplica i colori per istanza)
  bushMat.color.copy(leafA).lerp(leafB, blend);
  // latifoglie (issue #39): tinte proprie, autunno arancio/rame
  tintA.set(BROAD_TINT[ST.seasonIdx]);
  tintB.set(BROAD_TINT[(ST.seasonIdx + 1) % 4]);
  broadLeafMat.color.copy(tintA).lerp(tintB, blend);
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
    const nextIdx = (ST.seasonIdx + 1) % 4;
    terrainView.refresh(SEASONS[ST.seasonIdx], SEASONS[nextIdx], ST.seasonBlend < 1 ? ST.seasonBlend : 0);
    // il cambio stagione puo' cambiare la neve anche sui vertici non ancora aggiornati
    terrainView.setEnv(ST.night, stormPower());
  }
  if (ST.seasonIdx !== hudSeason) { hudSeason = ST.seasonIdx; $('stat-season').textContent = tr(SEASONS[ST.seasonIdx].name); }
}

/* ---------- pioggia, fulmini, neve e fuoco (js/scene-visuals.js) ---------- */
weatherVis = createWeatherVisuals({ scene, camera, stormPower, wxNow, groundH: meshHeightAt });
const { updateFireVis, updateRain } = weatherVis;
export { updateFireVis, updateRain };

/* Qualità degli effetti meteo/particelle (0=bassa, 1=media, 2=alta):
   bridge verso scene-visuals.js, chiamato da js/quality.js. */
export function setFxQuality(level) {
  if (weatherVis && typeof weatherVis.setFxQuality === 'function') {
    weatherVis.setFxQuality(level);
  }
}

/* Scala del bloom impostata dal preset qualità (0=bassa, 0.86=media, 1=alta):
   applyDayNight() la applica a ogni frame. */
export function setBloomScale(v) {
  bloomScale = clamp(Number(v) || 0, 0, 1);
}

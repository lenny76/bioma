// Mini-mappa (heightmap + fiumi + popolazioni) e camera-follow
import * as THREE from 'three';
import { WORLD, CFG } from './config.js';
import { $ } from './dom.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses } from './state.js';
import { rivers, heightAt, onTerrainChanged } from './terrain.js';
import { camera, controls } from './scene.js';
import { chronAll } from './chronicle.js';
import { t, onLangChange } from './i18n.js';

/* ---------- mini-mappa ---------- */
const mm = $('minimap'), mctx = mm.getContext('2d');
const MMW = 140;
let mmBg = null;
// eventi localizzati attivi: seed corrente e floor id al cambio mondo
let mmSeed = null;
let mmChronFloor = 0;
const mmX = x => (x / (WORLD * 2) + 0.5) * MMW;
const mmY = z => (z / (WORLD * 2) + 0.5) * MMW;
// cambio seed: il background della mini-mappa (heightmap + fiumi) va ridisegnato
onTerrainChanged(() => { mmBg = null; });
function buildMinimapBg() {
  const S = 35;
  const off = document.createElement('canvas');
  off.width = off.height = S;
  const c = off.getContext('2d');
  for (let iy = 0; iy < S; iy++) for (let ix = 0; ix < S; ix++) {
    const x = (ix / (S - 1) - 0.5) * 2 * WORLD, z = (iy / (S - 1) - 0.5) * 2 * WORLD;
    const h = heightAt(x, z);
    c.fillStyle = h < -1.5 ? '#16334d' : h < 0.2 ? '#7a6a4e' : h < 4 ? '#3d7a38' : h < 7 ? '#2a5a2a' : '#6a7078';
    c.fillRect(ix, iy, 1, 1);
  }
  mmBg = off;
}
export function drawMinimap() {
  if (!mmBg) buildMinimapBg();
  mctx.drawImage(mmBg, 0, 0, MMW, MMW);
  const w2m = p => [(p.x / (WORLD * 2) + 0.5) * MMW, (p.z / (WORLD * 2) + 0.5) * MMW];
  mctx.strokeStyle = 'rgba(80,180,230,.8)'; mctx.lineWidth = 1.2;
  for (const pts of rivers) {
    mctx.beginPath();
    pts.forEach((p, i) => { const [mx, my] = w2m(p); i ? mctx.lineTo(mx, my) : mctx.moveTo(mx, my); });
    mctx.stroke();
  }
  const dot = (arr, color, r) => {
    mctx.fillStyle = color;
    for (const c of arr) { const [mx, my] = w2m(c); mctx.fillRect(mx - r/2, my - r/2, r, r); }
  };
  dot(foodList, '#9dff6a', 2);
  for (const k of carcasses) { const [mx, my] = w2m(k); mctx.fillStyle = '#6a4a30'; mctx.fillRect(mx-1.5, my-1.5, 3, 3); }
  dot(preyCells, '#4df0c0', 3);
  dot(predCells, '#ff5d8f', 3);
  dot(decCells, '#c8a050', 3);
  dot(scavCells, '#f08a3c', 3);
  // malati: puntini verdi sopra prede/predatori infette (stato, non tipo)
  mctx.fillStyle = '#8aff4a';
  for (const c of preyCells) if (c.inf > 0) { const [mx, my] = w2m(c); mctx.fillRect(mx - 2, my - 2, 4, 4); }
  for (const c of predCells) if (c.inf > 0) { const [mx, my] = w2m(c); mctx.fillRect(mx - 2, my - 2, 4, 4); }

  /* ---- eventi attivi localizzati (sopra le popolazioni, sotto la linea camera) ---- */
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const pulse = 0.5 + 0.5 * Math.sin(nowMs / 160);
  // temporale localizzato (cella con x/z/r): cerchio azzurro del raggio + alone
  const st = ST.storm;
  if (st && Number.isFinite(st.x) && Number.isFinite(st.z) && Number.isFinite(st.r) && st.r > 0) {
    const sx = mmX(st.x), sy = mmY(st.z);
    const sr = st.r / (WORLD * 2) * MMW;
    mctx.save();
    mctx.fillStyle = 'rgba(110,195,255,.14)';
    mctx.strokeStyle = 'rgba(140,215,255,.9)';
    mctx.lineWidth = 1.4;
    mctx.beginPath(); mctx.arc(sx, sy, Math.max(1.5, sr), 0, Math.PI * 2); mctx.fill(); mctx.stroke();
    mctx.strokeStyle = 'rgba(120,200,255,.38)';
    mctx.lineWidth = 2;
    mctx.beginPath(); mctx.arc(sx, sy, Math.max(1.5, sr) + 2.5 + 1.5 * pulse, 0, Math.PI * 2); mctx.stroke();
    mctx.restore();
  }
  // fuoco attivo: anello arancione pulsante
  const fire = ST.fire;
  if (fire && Number.isFinite(fire.x) && Number.isFinite(fire.z)) {
    const fx = mmX(fire.x), fy = mmY(fire.z);
    mctx.save();
    mctx.strokeStyle = 'rgba(255,146,66,.95)';
    mctx.lineWidth = 1.6;
    mctx.shadowColor = 'rgba(255,110,40,.9)';
    mctx.shadowBlur = 6;
    mctx.beginPath(); mctx.arc(fx, fy, 4.5 + 1.8 * pulse, 0, Math.PI * 2); mctx.stroke();
    mctx.fillStyle = '#ff8a3c';
    mctx.beginPath(); mctx.arc(fx, fy, 1.5, 0, Math.PI * 2); mctx.fill();
    mctx.restore();
  }
  // cronaca recente con coordinate (escluso 🔥): anello verde-lime con TTL
  const ring = chronAll();
  if (ST.seed !== mmSeed) {
    if (mmSeed !== null) {
      let maxId = 0;
      for (let i = 0; i < ring.length; i++) {
        const id = ring[i].id;
        if (Number.isFinite(id) && id > maxId) maxId = id;
      }
      mmChronFloor = maxId;        // cambio mondo: ignora le voci del mondo precedente
    }
    mmSeed = ST.seed;
  }
  const tt = ST.simT;
  if (Number.isFinite(tt)) {
    mctx.save();
    mctx.strokeStyle = 'rgba(160,255,96,.92)';
    mctx.fillStyle = 'rgba(160,255,96,.85)';
    mctx.lineWidth = 1.3;
    for (let i = 0; i < ring.length; i++) {
      const e = ring[i];
      if (!Number.isFinite(e.x) || !Number.isFinite(e.z)) continue;
      if (e.icon === '🔥') continue;                 // gestito da ST.fire
      if (Number.isFinite(e.id) && e.id <= mmChronFloor) continue;
      const born = Number.isFinite(e.t) ? e.t : tt;
      const ttl = e.icon === '🦠' ? CFG.disease.durMax + 4 : 20;
      if (!Number.isFinite(born) || tt < born || tt - born > ttl) continue;
      const ex = mmX(e.x), ey = mmY(e.z);
      mctx.beginPath(); mctx.arc(ex, ey, 3.2 + 1.2 * pulse, 0, Math.PI * 2); mctx.stroke();
      mctx.beginPath(); mctx.arc(ex, ey, 1.3, 0, Math.PI * 2); mctx.fill();
    }
    mctx.restore();
  }

  const [cx, cy] = w2m(camera.position);
  mctx.strokeStyle = '#ffffff'; mctx.lineWidth = 1.5;
  mctx.beginPath();
  mctx.moveTo(cx, cy);
  mctx.lineTo(cx + (camera.position.x - controls.target.x) / (WORLD * 2) * 600, cy + (camera.position.z - controls.target.z) / (WORLD * 2) * 600);
  mctx.stroke();
  mctx.strokeStyle = 'rgba(255,255,255,.9)'; mctx.lineWidth = 1;
  mctx.beginPath(); mctx.arc(cx, cy, 3, 0, Math.PI * 2); mctx.stroke();
}

/* ---------- camera follow ---------- */
function pickFollowCell() {
  const pool = preyCells.length ? preyCells : decCells;
  ST.followCell = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
}
export function toggleFollow() {
  ST.followMode = !ST.followMode;
  if (ST.followMode) {
    ST.followOffset = camera.position.clone().sub(controls.target);
    if (ST.followOffset.length() > 300) ST.followOffset.setLength(300);
    pickFollowCell();
  } else ST.followCell = null;
  $('btn-follow').textContent = '🎥 ' + t(ST.followMode ? 'btn.following' : 'btn.follow');
  $('btn-follow').setAttribute('aria-pressed', String(ST.followMode));
}
onLangChange(() => { $('btn-follow').textContent = '🎥 ' + t(ST.followMode ? 'btn.following' : 'btn.follow'); });
export function stopFollow() { if (ST.followMode) toggleFollow(); }
/* vettori riusati dal follow (updateFollow gira a 60fps: niente allocazioni
   per frame — clone()/new Vector3 erano 2-3 oggetti/frame in modalità follow) */
const _folT = new THREE.Vector3(), _folWant = new THREE.Vector3();
const _folDefOff = new THREE.Vector3(0, 25, 25);
export function updateFollow(dt) {
  if (!ST.followMode) return;
  let c = ST.followCell;
  if (!c || c.dead) { pickFollowCell(); c = ST.followCell; }
  if (!c) { toggleFollow(); return; }
  // posizione renderizzata (rx/rz in solo: la cellula disegnata è lì, non x/z)
  const fx = c.rx !== undefined ? c.rx : c.x;
  const fz = c.rz !== undefined ? c.rz : c.z;
  _folT.set(fx, heightAt(fx, fz) + 4, fz);
  controls.target.lerp(_folT, 1 - Math.pow(0.02, dt));
  _folWant.copy(_folT).add(ST.followOffset || _folDefOff);
  camera.position.lerp(_folWant, 1 - Math.pow(0.05, dt));
}

// Marker degli eventi localizzati (browser-only): fuoco attivo e focolai
// recenti dalla cronaca compaiono come icone cliccabili sopra il mondo.
// Click = stop follow, stop inerzia OrbitControls e tween morbido della camera
// sulla zona dell'evento. Non importato dai moduli headless (solo main.js).
import * as THREE from 'three';
import { WORLD, CFG, clamp } from './config.js';
import { ST } from './state.js';
import { chronAll, chronArrived } from './chronicle.js';
import { $ } from './dom.js';
import { camera, controls, meshHeightAt } from './scene.js';
import { stopFollow } from './ui-minimap.js';
import { flushOrbitInertia } from './touch.js';
import { t, translateChronicle, onLangChange } from './i18n.js';
import { prefersReducedMotion } from './a11y.js';

const MAX_MARKERS = 4;                 // massimo di marker da cronaca (i più recenti)
const TTL_DEFAULT = 20;                // durata in secondi di simulazione
const FOCUS_DUR = 0.8;                 // durata tween camera (s)
const FOCUS_DIST = 220;                // distanza camera-bersaglio dopo il focus
// ingombro del marker: 48x48 con ancora al centro-basso (translate(-50%,-100%))
const HALF_W = 24, HEIGHT = 48;
const EDGE = 8;                        // margine minimo dal bordo viewport
const GAP = 8;                         // margine tra marker e HUD/comandi
const OBSTACLE_IDS = ['hud', 'legend', 'bottombar', 'joy', 'zoomctl', 'sfidahud',
  'gridlegend', 'cellpanel', 'evolvepanel', 'chronpanel'];

let layer = null;
let markers = new Map();               // key -> { key, kind, icon, label, x, z, bornSim, ttl, el, arrow, distEl, px, py, off, angle, distVal }
let lastChronId = null;
let chronInit = false;                 // primo payload di rete = storia, non evento live
let prevSeed = null;
let prevSimT = null;
let tween = null;
let obstacles = [];
let obstaclesAt = -1;

const _v = new THREE.Vector3();
const _camSpace = new THREE.Vector3();
const _off = new THREE.Vector3();

function ensureLayer() {
  if (layer && layer.isConnected) return layer;
  layer = $('event-layer');
  if (!layer && typeof document !== 'undefined' && document.body) {
    layer = document.createElement('div');
    layer.id = 'event-layer';
    layer.setAttribute('aria-label', t('events.title'));
    document.body.appendChild(layer);
  }
  return layer;
}

export function initEventMarkers() {
  ensureLayer();
  onLangChange(() => {
    const l = ensureLayer();
    if (l) l.setAttribute('aria-label', t('events.title'));
    for (const m of markers.values()) {
      const title = (m.distVal != null && m.off) ? t('events.focusDist', { label: m.label, d: m.distVal }) : markerTitle(m.label);
      m.el.title = title;
      m.el.setAttribute('aria-label', title);
    }
  });
}

function markerTitle(label) { return t('events.focus', { label }); }

function createMarker(key, kind, icon, label, x, z, bornSim, ttl) {
  const el = document.createElement('button');
  el.type = 'button';
  const cls = kind === 'fire' ? 'is-fire' : kind === 'storm' ? 'is-storm' : (icon === '🦠' ? 'is-disease' : 'is-chron');
  el.className = 'event-marker ' + cls;
  el.dataset.event = kind === 'fire' ? 'fire' : kind === 'storm' ? 'storm' : ('chron-' + key.slice(6));
  el.dataset.x = String(x);
  el.dataset.z = String(z);
  const title = markerTitle(label);
  el.title = title;
  el.setAttribute('aria-label', title);
  const ring = document.createElement('span');
  ring.className = 'event-marker-ring';
  const ic = document.createElement('span');
  ic.className = 'event-marker-icon';
  ic.textContent = icon;
  // freccia direzionale + distanza: visibili solo con .is-offscreen (CSS)
  const arrow = document.createElement('span');
  arrow.className = 'event-marker-arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '➤';
  const dist = document.createElement('span');
  dist.className = 'event-marker-dist';
  el.appendChild(ring);
  el.appendChild(ic);
  el.appendChild(arrow);
  el.appendChild(dist);
  // niente rotazione/pan del canvas quando si preme il marker
  el.addEventListener('pointerdown', e => e.stopPropagation());
  el.addEventListener('click', e => {
    e.preventDefault();
    e.stopPropagation();
    const tx = parseFloat(el.dataset.x), tz = parseFloat(el.dataset.z);
    if (Number.isFinite(tx) && Number.isFinite(tz)) focusEvent(tx, tz);
  });
  layer.appendChild(el);
  const m = {
    key, kind, icon, label, x, z, bornSim, ttl, el, arrow, distEl: dist,
    px: null, py: null, off: false, angle: null, distVal: null,
  };
  markers.set(key, m);
  return m;
}

function removeMarker(key) {
  const m = markers.get(key);
  if (!m) return;
  if (m.el && m.el.parentNode) m.el.parentNode.removeChild(m.el);
  markers.delete(key);
}

function clearMarkers() {
  for (const k of Array.from(markers.keys())) removeMarker(k);
}

function setAnchor(m, x, z) {
  m.x = x; m.z = z;
  m.el.dataset.x = String(x);
  m.el.dataset.z = String(z);
}

/* ---------- camera focus: tween smoothstep verso la zona dell'evento ---------- */
export function focusEvent(x, z) {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return;
  stopFollow();
  flushOrbitInertia();
  const lim = WORLD * 0.95;
  const tx = clamp(x, -lim, lim), tz = clamp(z, -lim, lim);
  const toTgt = new THREE.Vector3(tx, meshHeightAt(tx, tz) + 4, tz);
  // preserva la direzione di vista attuale, a distanza fissa entro i limiti OrbitControls
  _off.subVectors(camera.position, controls.target);
  if (_off.lengthSq() < 1e-6) _off.set(0, 0, 1);
  const dist = clamp(FOCUS_DIST, controls.minDistance, controls.maxDistance);
  _off.normalize().multiplyScalar(dist);
  const toCam = toTgt.clone().add(_off);
  // issue #46: reduced-motion = salto secco, niente tween animato
  if (prefersReducedMotion()) {
    tween = null;
    camera.position.copy(toCam);
    controls.target.copy(toTgt);
    camera.lookAt(controls.target);
    camera.updateMatrixWorld();
    return;
  }
  tween = {
    // tempo reale (non dt del render): il tween dura FOCUS_DUR anche se il
    // frame rate crolla (software renderer, dispositivi lenti)
    t0: (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000,
    dur: FOCUS_DUR,
    fromCam: camera.position.clone(), fromTgt: controls.target.clone(),
    toCam, toTgt,
  };
}

/* ---------- ostacoli UI (HUD, pannelli, comandi touch): il marker non ci finisce sotto ---------- */
function refreshObstacles() {
  const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  if (obstaclesAt >= 0 && now - obstaclesAt < 250) return;
  obstaclesAt = now;
  const list = [];
  for (const id of OBSTACLE_IDS) {
    const el = document.getElementById(id);
    if (!el) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    list.push({ l: r.left, r: r.right, t: r.top, b: r.bottom });
  }
  obstacles = list;
}

function hitsRect(x, y, o) {
  const l = o.l - GAP, r = o.r + GAP, t = o.t - GAP, b = o.b + GAP;
  return x + HALF_W > l && x - HALF_W < r && y > t && y - HEIGHT < b;
}

/* Sposta l'ancora fuori dagli ostacoli (e dai marker già piazzati) scegliendo
   lo spostamento minimo che resta dentro il viewport. */
function avoidObstacles(x, y, taken, w, h) {
  const minX = HALF_W + EDGE, maxX = w - HALF_W - EDGE;
  const minY = HEIGHT + EDGE, maxY = h - EDGE;
  const clampX = v => clamp(v, minX, Math.max(minX, maxX));
  const clampY = v => clamp(v, minY, Math.max(minY, maxY));
  x = clampX(x); y = clampY(y);
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const o of obstacles) {
      if (!hitsRect(x, y, o)) continue;
      const l = o.l - GAP, r = o.r + GAP, t = o.t - GAP, b = o.b + GAP;
      const cand = [
        { x: l - HALF_W, y }, { x: r + HALF_W, y },
        { x, y: t }, { x, y: b + HEIGHT },
      ].filter(c => c.x >= minX && c.x <= maxX && c.y >= minY && c.y <= maxY);
      if (!cand.length) continue;
      cand.sort((a, b2) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b2.x - x, b2.y - y));
      x = cand[0].x; y = cand[0].y; moved = true;
      break;
    }
    if (moved) continue;
    for (const t of taken) {
      if (Math.abs(x - t.x) >= HALF_W * 2 + GAP + 2 || Math.abs(y - t.y) >= HEIGHT + GAP + 2) continue;
      const cand = [
        { x: x, y: t.y - HEIGHT - GAP - 2 }, { x: x, y: t.y + HEIGHT + GAP + 2 },
        { x: t.x - HALF_W * 2 - GAP - 2, y }, { x: t.x + HALF_W * 2 + GAP + 2, y },
      ].filter(c => c.x >= minX && c.x <= maxX && c.y >= minY && c.y <= maxY)
        .filter(c => obstacles.every(o => !hitsRect(c.x, c.y, o)))
        .filter(c => taken.every(u => Math.abs(c.x - u.x) >= HALF_W * 2 + GAP + 2 ||
          Math.abs(c.y - u.y) >= HEIGHT + GAP + 2));
      if (!cand.length) continue;
      cand.sort((a, b2) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b2.x - x, b2.y - y));
      x = cand[0].x; y = cand[0].y; moved = true;
      break;
    }
    if (!moved) break;
  }
  return { x: clampX(x), y: clampY(y) };
}

/* ---------- proiezione mondo -> viewport con clamp ai margini sicuri ---------- */
function projectAnchor(x, z) {
  const w = innerWidth, h = innerHeight;
  _v.set(x, meshHeightAt(x, z) + 10, z);
  _camSpace.copy(_v).applyMatrix4(camera.matrixWorldInverse);
  let sx, sy;
  const behind = _camSpace.z > -0.001;
  if (!behind) {
    _v.project(camera);
    sx = (_v.x * 0.5 + 0.5) * w;
    sy = (-_v.y * 0.5 + 0.5) * h;
  } else {
    // dietro la camera: spingi verso il bordo nella direzione opposta sullo schermo
    const lx = _camSpace.x, ly = _camSpace.y;
    const l = Math.hypot(lx, ly);
    if (l < 1e-4) { sx = w * 0.5; sy = h - 120; }
    else {
      sx = w * 0.5 - (lx / l) * w * 0.75;
      sy = h * 0.5 + (ly / l) * h * 0.75;
    }
  }
  return { x: sx, y: sy, behind };
}

function placeMarker(m, taken) {
  const w = innerWidth, h = innerHeight;
  const raw = projectAnchor(m.x, m.z);
  // fuori viewport o dietro la camera: il marker resta clampato al bordo e
  // mostra freccia direzionale + distanza
  const off = raw.behind || raw.x < 0 || raw.x > w || raw.y < 0 || raw.y > h;
  const p = avoidObstacles(raw.x, raw.y, taken, w, h);
  taken.push({ x: p.x, y: p.y });
  if (m.px === null || m.py === null || Math.abs(p.x - m.px) > 0.05 || Math.abs(p.y - m.py) > 0.05) {
    m.px = p.x; m.py = p.y;
    m.el.style.left = p.x.toFixed(1) + 'px';
    m.el.style.top = p.y.toFixed(1) + 'px';
  }
  if (off !== m.off) {
    m.off = off;
    m.el.classList.toggle('is-offscreen', off);
    if (!off) {
      // in vista: nascondi freccia/distanza (via CSS) e ripristina il titolo base
      m.angle = null;
      m.arrow.style.transform = '';
      if (m.distVal !== null) {
        m.distVal = null;
        m.distEl.textContent = '';
        const title = markerTitle(m.label);
        m.el.title = title;
        m.el.setAttribute('aria-label', title);
      }
    }
  }
  if (!off) return;
  // direzione dal centro schermo verso l'ancora proiettata (➤ punta a destra a 0°)
  const ang = Math.atan2(raw.y - h * 0.5, raw.x - w * 0.5) * 180 / Math.PI;
  if (m.angle === null || Math.abs(ang - m.angle) > 0.5) {
    m.angle = ang;
    m.arrow.style.transform = 'rotate(' + ang.toFixed(1) + 'deg)';
  }
  // distanza orizzontale dal target della camera, aggiornata solo se cambia >1
  const dx = m.x - controls.target.x, dz = m.z - controls.target.z;
  const d = Math.round(Math.sqrt(dx * dx + dz * dz));
  if (m.distVal === null || Math.abs(d - m.distVal) > 1) {
    m.distVal = d;
    m.distEl.textContent = d + 'u';
    const title = t('events.focusDist', { label: m.label, d });
    m.el.title = title;
    m.el.setAttribute('aria-label', title);
  }
}

/* ---------- sincronizzazione marker (fuoco attivo + cronaca localizzata) ---------- */
function syncFire() {
  const f = ST.fire;
  if (f && Number.isFinite(f.x) && Number.isFinite(f.z)) {
    const m = markers.get('fire');
    if (!m) createMarker('fire', 'fire', '🔥', t('events.label.fire'), f.x, f.z, ST.simT, Infinity);
    else if (m.x !== f.x || m.z !== f.z) setAnchor(m, f.x, f.z);
  } else if (markers.has('fire')) {
    removeMarker('fire');
  }
}

// temporale localizzato (cella con x/z): marker dedicato, rimosso se sparisce
function syncStorm() {
  const s = ST.storm;
  if (s && Number.isFinite(s.x) && Number.isFinite(s.z)) {
    const m = markers.get('storm');
    if (!m) createMarker('storm', 'storm', '⛈', t('events.label.storm'), s.x, s.z, ST.simT, Infinity);
    else if (m.x !== s.x || m.z !== s.z) setAnchor(m, s.x, s.z);
  } else if (markers.has('storm')) {
    removeMarker('storm');
  }
}

function syncChronicle() {
  const ring = chronAll();
  if (!chronInit && chronArrived()) {
    // primo payload di rete: è la storia del server, non eventi live
    chronInit = true;
    let maxId = 0;
    for (const e of ring) if (Number.isFinite(e.id) && e.id > maxId) maxId = e.id;
    lastChronId = maxId;
    return;
  }
  if (lastChronId === null) {
    // prima osservazione (solo/sandbox): la storia preesistente non deve comparire
    let maxId = 0;
    for (const e of ring) if (Number.isFinite(e.id) && e.id > maxId) maxId = e.id;
    lastChronId = maxId;
    return;
  }
  for (const e of ring) {
    if (!Number.isFinite(e.id) || e.id <= lastChronId) continue;
    lastChronId = Math.max(lastChronId, e.id);
    if (e.icon === '🔥') continue;                // il fuoco è gestito da ST.fire
    if (!Number.isFinite(e.x) || !Number.isFinite(e.z)) continue;
    const key = 'chron-' + e.id;
    if (markers.has(key)) continue;
    const ttl = e.icon === '🦠' ? CFG.disease.durMax + 4 : TTL_DEFAULT;
    const label = e.text ? translateChronicle(e.text) : (e.icon || t('events.label.event'));
    const born = Number.isFinite(e.t) ? Math.min(e.t, ST.simT) : ST.simT;
    createMarker(key, 'chron', e.icon || '❗', label, e.x, e.z, born, ttl);
  }
  // cap: tieni solo i MAX_MARKERS più recenti tra i marker da cronaca
  const chron = [];
  for (const m of markers.values()) if (m.kind === 'chron') chron.push(m);
  if (chron.length > MAX_MARKERS) {
    chron.sort((a, b) => (a.bornSim - b.bornSim) || (a.key < b.key ? -1 : 1));
    while (chron.length > MAX_MARKERS) removeMarker(chron.shift().key);
  }
}

function expireMarkers() {
  const t = ST.simT;
  for (const m of Array.from(markers.values())) {
    if (m.kind !== 'chron') continue;
    if (!Number.isFinite(t) || !Number.isFinite(m.bornSim) || t < m.bornSim || t - m.bornSim > m.ttl) {
      removeMarker(m.key);
    }
  }
}

// chiamata ogni frame da main.js DOPO controls.update() e PRIMA del ground clamp
export function updateEventMarkers(dt) {
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  // avanza il tween camera (orologio reale)
  if (tween) {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    const k = Math.min(1, Math.max(0, (now - tween.t0) / tween.dur));
    const s = k * k * (3 - 2 * k);
    camera.position.lerpVectors(tween.fromCam, tween.toCam, s);
    controls.target.lerpVectors(tween.fromTgt, tween.toTgt, s);
    camera.lookAt(controls.target);
    if (k >= 1) {
      camera.position.copy(tween.toCam);
      controls.target.copy(tween.toTgt);
      camera.lookAt(controls.target);
      tween = null;
    }
    camera.updateMatrixWorld();
  }

  if (!ensureLayer()) return;

  // reset (nuovo mondo): seed cambiato o tempo che torna indietro
  const reset = ST.seed !== prevSeed ||
    (Number.isFinite(prevSimT) && Number.isFinite(ST.simT) && ST.simT < prevSimT - 1e-6);
  if (reset) {
    clearMarkers();
    lastChronId = null;
    chronInit = false;
    tween = null;
    prevSeed = ST.seed;
  }
  prevSimT = ST.simT;

  syncFire();
  syncStorm();
  syncChronicle();
  expireMarkers();

  refreshObstacles();
  camera.updateMatrixWorld();
  const taken = [];
  for (const m of markers.values()) placeMarker(m, taken);
}

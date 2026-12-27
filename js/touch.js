// Comandi touch per mobile (browser-only): levetta virtuale per spostare la
// camera sul terreno, pulsanti zoom (+/- tenuti premuti) e reset vista.
// Gli elementi sono mostrati via CSS solo su touch / schermo piccolo; su
// desktop restano nascosti e questi listener non fanno nulla.
import * as THREE from 'three';
import { WORLD, clamp } from './config.js';
import { $ } from './dom.js';
import { camera, controls } from './scene.js';
import { stopFollow } from './ui-minimap.js';

const JOY_R = 32;                 // raggio utile della levetta (px)
let joyActive = false, joyId = null, joyX = 0, joyY = 0;
let zoomDir = 0;                  // +1 zoom avanti, -1 indietro (tenuto premuto)

const _fwd = new THREE.Vector3(), _right = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0), _delta = new THREE.Vector3();
// azzera i delta residui di OrbitControls (inerzia del damping) SENZA applicarli:
// altrimenti dopo un drag la camera continua a ruotare attorno al target mentre
// la levetta trasla, curvando il movimento ("su" non segue piu' la direzione
// della vista). I campi _sphericalDelta/_panOffset sono interni di OrbitControls
// (vendor three r187); in versioni future il try/catch evita crash.
export function flushOrbitInertia() {
  try {
    if (controls._sphericalDelta) controls._sphericalDelta.set(0, 0, 0);
    if (controls._panOffset) controls._panOffset.set(0, 0, 0);
  } catch { /* best effort */ }
}

function setKnob(dx, dy) {
  const k = $('joy-knob');
  if (k) k.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
}

function resetView() {
  stopFollow();
  flushOrbitInertia();
  camera.position.set(200, 250, 600);
  controls.target.set(0, 4, 0);
  controls.update();
}

export function initTouchControls() {
  const joy = $('joy');
  if (!joy) return;

  const move = e => {
    if (!joyActive || e.pointerId !== joyId) return;
    const r = joy.getBoundingClientRect();
    let dx = e.clientX - (r.left + r.width * 0.5);
    let dy = e.clientY - (r.top + r.height * 0.5);
    const len = Math.hypot(dx, dy);
    if (len > JOY_R) { dx = (dx / len) * JOY_R; dy = (dy / len) * JOY_R; }
    joyX = dx / JOY_R;
    joyY = dy / JOY_R;
    setKnob(dx, dy);
  };
  const end = e => {
    if (e && e.pointerId !== undefined && e.pointerId !== joyId) return;
    joyActive = false; joyId = null; joyX = 0; joyY = 0;
    setKnob(0, 0);
    joy.classList.remove('active');
  };
  joy.addEventListener('pointerdown', e => {
    e.preventDefault();
    joyActive = true; joyId = e.pointerId;
    flushOrbitInertia();              // ferma subito l'eventuale inerzia di rotazione
    joy.classList.add('active');
    try { joy.setPointerCapture(e.pointerId); } catch { /* best effort */ }
    move(e);
  });
  joy.addEventListener('pointermove', move);
  joy.addEventListener('pointerup', end);
  joy.addEventListener('pointercancel', end);
  joy.addEventListener('lostpointercapture', end);
  joy.addEventListener('contextmenu', e => e.preventDefault());

  // zoom: tenere premuto accelera dolcemente; il pointerup/lascio ferma subito
  const hold = (id, dir) => {
    const b = $(id);
    if (!b) return;
    const on = e => {
      e.preventDefault();
      zoomDir = dir;
      b.classList.add('active');
      try { b.setPointerCapture(e.pointerId); } catch { /* best effort */ }
      stopFollow();
      flushOrbitInertia();        // niente rotazione residua mentre si zooma
    };
    const off = () => {
      if (zoomDir === dir) zoomDir = 0;
      b.classList.remove('active');
    };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    b.addEventListener('lostpointercapture', off);
    b.addEventListener('contextmenu', e => e.preventDefault());
  };
  hold('zoom-in', 1);
  hold('zoom-out', -1);

  const rst = $('cam-reset');
  if (rst) {
    rst.addEventListener('click', resetView);
    rst.addEventListener('contextmenu', e => e.preventDefault());
  }
}

// chiamata ogni frame da main.js PRIMA di controls.update()
export function updateTouchControls(dt) {
  const mag = Math.hypot(joyX, joyY);
  if (mag > 0.12) {
    stopFollow();
    flushOrbitInertia();   // niente inerzia di rotazione mentre si trasla
    // avanti = direzione orizzontale camera -> target; destra = avanti × su
    _fwd.subVectors(controls.target, camera.position);
    _fwd.y = 0;
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1);
    _fwd.normalize();
    _right.crossVectors(_fwd, _up).normalize();
    const dist = camera.position.distanceTo(controls.target);
    const speed = clamp(dist * 0.85, 30, 700);
    const k = Math.min(1, mag) * speed * dt;
    _delta.set(0, 0, 0)
      .addScaledVector(_fwd, -joyY * k)
      .addScaledVector(_right, joyX * k);
    camera.position.add(_delta);
    controls.target.add(_delta);
    // il bersaglio non esce dal mondo (la camera lo segue rigida)
    const lim = WORLD * 1.15;
    const tx = clamp(controls.target.x, -lim, lim);
    const tz = clamp(controls.target.z, -lim, lim);
    if (tx !== controls.target.x || tz !== controls.target.z) {
      camera.position.x += tx - controls.target.x;
      camera.position.z += tz - controls.target.z;
      controls.target.x = tx;
      controls.target.z = tz;
    }
  }
  if (zoomDir) {
    const off = _delta.subVectors(camera.position, controls.target);
    const len = off.length();
    if (len > 1e-4) {
      const nl = clamp(len * Math.exp(-zoomDir * 1.7 * dt), controls.minDistance, controls.maxDistance);
      off.multiplyScalar(nl / len);
      camera.position.copy(controls.target).add(off);
    }
  }
}

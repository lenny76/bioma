// Effetti visivi meteo: pioggia (evento storm/rain) e fuoco (nucleo + luce +
// anello). Creati una volta e aggiunti alla scena; le funzioni di update sono
// restituite e ri-esportate da scene.js (unica API verso main.js).
import * as THREE from 'three';
import { CFG, rand, clamp } from './config.js';
import { ST } from './state.js';
import { heightAt } from './terrain.js';

/* stormPower/wxNow sono funzioni della scena (di stato ST): iniettate dal
   chiamante per evitare import circolari scene.js ← scene-visuals.js. */
export function createWeatherVisuals({ scene, camera, stormPower, wxNow }) {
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
  function updateFireVis(dt) {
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

  function updateRain(dt) {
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

  return { updateFireVis, updateRain };
}

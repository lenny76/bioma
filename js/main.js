// Avvio e loop principale — il client è un RENDERER: con server la simulazione gira lì
// (il loop interpola le posizioni dagli snapshot); senza server (o ?solo) parte la
// modalità solo e la simulazione gira nel browser con lo stesso motore (host.js).
import * as THREE from 'three';
import { renderer, camera, controls, composer, bloomPass, taaPass, scene, worldGroup, applyDayNight, applySeasons, updateRain, updateFireVis, updateVegVitality, updateFauna, meshHeightAt } from './scene.js';
import { syncViews } from './views.js';
import { updateHUD, drawMinimap, updateFollow, wireUI, updateFPS, toast } from './ui.js';
import { gridInspectUpdate, gridDebug } from './gridinspect.js';
import { connect, interpolate, connected, solo } from './net.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList } from './state.js';
import { heightAt } from './terrain.js';
import { CFG, WATER_Y } from './config.js';
import { updateVegField, grazeVeg, vegVAt, vegBaseAt, vegSoilAt, resetVegField } from './veg.js';
import { sampleEvolution, trackSample, evolveHistory } from './evolve.js';
import { wireSfida, sfidaTick } from './sfida.js';
import { initTouchControls, updateTouchControls } from './touch.js';
import { initAudio, updateAudio } from './audio.js';
import { initEventMarkers, updateEventMarkers } from './ui-events.js';
import { initQuality, updateQuality, getQuality } from './quality.js';
import { initPWA } from './pwa.js';
import { initBootSplash } from './boot.js';
import { initPhoto } from './photo.js';
import { fxQueue } from './fx.js';
import { initI18n } from './i18n.js';
import { initA11y } from './a11y.js';

// hook di debug per i check visivi (proiezione celle, conteggio draw call);
// innocuo per il gameplay
window.__bioma = { THREE, camera, controls, scene, renderer, worldGroup, ST, preyCells, predCells, decCells, scavCells, foodList, heightAt, meshHeightAt, WATER_Y, composer, bloomPass, taaPass, gridDebug, evolveHistory, vegVAt, vegBaseAt, vegSoilAt, grazeVeg, updateVegField, resetVegField, updateVegVitality, getQuality, fxQueue, CFG };

initI18n();
initA11y();
connect();
wireUI();
initTouchControls();
initAudio();
wireSfida();
initEventMarkers();
initPhoto();
initQuality();
initPWA();
updateHUD();
drawMinimap();
initBootSplash();

let last = performance.now();
let mmAcc = 0;
let evolveAcc = 0;
let vegAcc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000;
  const dt = Math.min(0.05, raw);          // dt clampato per l'animazione; raw per l'FPS
  last = now;
  updateFPS(raw);
  updateQuality(raw);                       // preset qualità + degrado automatico bassi FPS
  interpolate(dt);                          // posizioni verso il target del server
  syncViews(dt);
  // feedback ecosistema (specchio client): in modalità server il campo di
  // vitalità vive sul server — il client lo approssima con i proxy del branco
  // (pascolo) e la rigenerazione verso la base. In solo la simulazione reale
  // (host.js) aggiorna già il campo: niente doppia applicazione.
  if (!solo && connected) {
    updateVegField(dt);
    for (const c of preyCells) grazeVeg(c.x, c.z, CFG.eco.graze * dt);
  }
  vegAcc += raw;                            // visuale overgrazing ~2Hz
  if (vegAcc >= 0.5) { vegAcc = 0; updateVegVitality(); }
  applySeasons();
  updateHUD();
  sfidaTick();                            // Sfida (issue #14): campiona la run ~1Hz e la termina a durata
  updateRain(dt);
  updateFireVis(dt);
  updateAudio(dt);                   // audio procedurale: aggiorna i gain (zero alloc)
  gridInspectUpdate(dt);              // modalità griglia: riconta il cibo se attiva
  updateTouchControls(dt);   // levetta/zoom touch: prima di follow e controls.update
  updateFollow(dt);
  mmAcc += dt;
  if (mmAcc > 0.15) { mmAcc = 0; drawMinimap(); }
  // issue #7: campiona le distribuzioni dei tratti a 1 Hz (storico effimero
  // della dashboard). Funziona in server e solo: i proxy cella portano già t.
  evolveAcc += raw;
  if (evolveAcc >= 1) {
    evolveAcc = 0;
    trackSample(evolveHistory, ST.simT, ST.seed,
      sampleEvolution({ prey: preyCells, pred: predCells, dec: decCells, scav: scavCells }));
  }
  controls.update();
  updateEventMarkers(dt);             // marker eventi + tween camera (dopo OrbitControls)
  // La camera non scende sotto il terreno (né sotto il pelo dell'acqua): clamp
  // DOPO controls.update() e updateFollow() — OrbitControls riparte dalla posizione
  // corrente a ogni frame, quindi il clamp viene rispettato anche con il damping.
  const groundY = Math.max(heightAt(camera.position.x, camera.position.z), WATER_Y);
  if (camera.position.y < groundY + 3) camera.position.y = groundY + 3;
  applyDayNight();   // dopo i movimenti della camera: il cielo (sole/luna/stelle)
                     // è solidale alla posizione finale — niente lag durante i drag
  updateFauna(dt);   // uccelli, farfalle, lucciole (dopo night/season aggiornati)
  composer.render();
}
requestAnimationFrame(loop);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});
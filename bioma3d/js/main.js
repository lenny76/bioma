// Avvio e loop principale — il client è un RENDERER: la simulazione gira sul server.
// Il loop locale interpola le posizioni dagli snapshot, renderizza e gestisce camera/UI.
import * as THREE from 'three';
import { renderer, camera, controls, composer, bloomPass, scene, worldGroup, applyDayNight, applySeasons, updateRain, updateFireVis } from './scene.js';
import { syncViews } from './views.js';
import { updateHUD, drawMinimap, updateFollow, wireUI, updateFPS, toast } from './ui.js';
import { connect, interpolate } from './net.js';
import { preyCells } from './state.js';
import { heightAt } from './terrain.js';

// hook di debug per i check visivi (proiezione celle, conteggio draw call);
// innocuo per il gameplay
window.__bioma = { THREE, camera, scene, renderer, worldGroup, preyCells, heightAt, composer, bloomPass };

connect();
wireUI();
updateHUD();
drawMinimap();

let last = performance.now();
let mmAcc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000;
  const dt = Math.min(0.05, raw);          // dt clampato per l'animazione; raw per l'FPS
  last = now;
  updateFPS(raw);
  interpolate(dt);                          // posizioni verso il target del server
  syncViews(dt);
  applyDayNight();
  applySeasons();
  updateHUD();
  updateRain(dt);
  updateFireVis(dt);
  updateFollow(dt);
  mmAcc += dt;
  if (mmAcc > 0.15) { mmAcc = 0; drawMinimap(); }
  controls.update();
  composer.render();
}
requestAnimationFrame(loop);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});
// Avvio e loop principale
import { renderer, camera, controls, composer, applyDayNight, applySeasons, updateRain } from './scene.js';
import { ST } from './state.js';
import { seed } from './entities.js';
import { sim } from './sim.js';
import { getInsideGroup } from './interior.js';
import { updateHUD, drawMinimap, updateFollow, wireUI, updateFPS } from './ui.js';

seed();
applySeasons();
applyDayNight();
wireUI();
updateHUD();
drawMinimap();

let last = performance.now();
let mmAcc = 0;
function loop(now) {
  requestAnimationFrame(loop);
  const raw = (now - last) / 1000;
  const dt = Math.min(0.05, raw);          // dt clampato per la fisica; raw per l'FPS
  last = now;
  updateFPS(raw);
  if (!ST.paused && !ST.insideMode) {
    sim(dt * ST.speed);
    updateHUD();
  }
  updateRain(dt);
  if (ST.insideMode) {
    const g = getInsideGroup();
    if (g) g.rotation.y += dt * 0.15;
  } else {
    updateFollow(dt);
    mmAcc += dt;
    if (mmAcc > 0.15) { mmAcc = 0; drawMinimap(); }
  }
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

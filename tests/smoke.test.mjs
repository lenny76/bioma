// Smoke test Bioma 3D — come lanciarlo (dalla root del progetto):
//   node tests/smoke.test.mjs
// Il modello (entities.js/sim.js/state.js/grid.js/config.js) e' puro
// (nessun import di three.js/scene.js): gira senza stub headless.
// Strategia: (1) unit test puro su grid.js e config.js;
// (2) test di simulazione headless (300 tick);
// (3) round-trip di persistence.js su un finto localStorage globale.
// Le sezioni vivono in tests/smoke/ e girano in sequenza nello stesso
// processo (condividono lo stato del mondo: seed 4242 poi 777).
import { getPass } from './smoke/harness.mjs';

await import('./smoke/01-grid.mjs');
await import('./smoke/02-config-rng.mjs');
await import('./smoke/02b-version.mjs');
await import('./smoke/03-model.mjs');
await import('./smoke/03b-inspect.mjs');
await import('./smoke/03c-inspect-grid.mjs');
await import('./smoke/04-sim.mjs');
await import('./smoke/04b-resistance.mjs');
await import('./smoke/04c-evolve.mjs');
await import('./smoke/04d-veg.mjs');
await import('./smoke/04e-chronicle.mjs');
await import('./smoke/04f-weather.mjs');
await import('./smoke/04g-herd.mjs');
await import('./smoke/04h-handling.mjs');
await import('./smoke/04i-senescence.mjs');
await import('./smoke/04j-lifecycle.mjs');
await import('./smoke/04k-hydration.mjs');
await import('./smoke/04l-eco.mjs');
await import('./smoke/04m-terrain.mjs');
await import('./smoke/04n-ecology.mjs');
await import('./smoke/04o-succession.mjs');
await import('./smoke/05-persistence.mjs');
await import('./smoke/06-harmony.mjs');
await import('./smoke/07-scenarios.mjs');
await import('./smoke/08-calibration.mjs');
await import('./smoke/09-host-valves.mjs');
await import('./smoke/10-progression.mjs');
await import('./smoke/11-state.mjs');
await import('./smoke/12-i18n.mjs');

console.log('\n' + getPass() + ' test superati' + (process.exitCode ? ' (alcuni FALLITI)' : ' — tutto verde'));

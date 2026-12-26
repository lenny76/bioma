import { ok } from './harness.mjs';
import { assert, path, pathToFileURL, root, imp, cfg, terrain } from './env.mjs';
/* ---------- 1. grid.js (modulo puro) ---------- */
console.log('grid.js');
const { SpatialGrid } = await import(pathToFileURL(path.join(root, 'js/grid.js')).href);
ok('insert/query/radius', () => {
  const g = new SpatialGrid(10, 100);
  const a = { x: 0, z: 0 }, b = { x: 90, z: 90 }, c = { x: 5, z: 5 };
  g.insert(a); g.insert(b); g.insert(c);
  let hit = [];
  g.query(0, 0, 10, o => hit.push(o));
  assert.ok(hit.includes(a) && hit.includes(c));
  assert.ok(!hit.includes(b), 'lontano non deve comparire');
});
ok('remove', () => {
  const g = new SpatialGrid(10, 100);
  const a = { x: 3, z: 4 };
  g.insert(a);
  g.remove(a);
  let n = 0;
  g.query(3, 4, 10, () => n++);
  assert.strictEqual(n, 0);
});
ok('boundary (fuori griglia non crasha)', () => {
  const g = new SpatialGrid(10, 50);
  g.insert({ x: 1e6, z: -1e6 });
  let n = 0;
  g.query(0, 0, 20, () => n++);
  assert.ok(n >= 0);
  g.query(1e6, -1e6, 5, () => {});
});
ok('rebuild sostituisce il contenuto', () => {
  const g = new SpatialGrid(10, 100);
  g.insert({ x: 0, z: 0 });
  g.rebuild([{ x: 50, z: 50 }]);
  let found = false;
  g.query(50, 50, 5, () => { found = true; });
  assert.ok(found);
  g.query(0, 0, 5, o => assert.fail('vecchio oggetto ancora in griglia'));
});


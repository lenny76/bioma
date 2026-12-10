// Entità: nutrienti, carcasse, cellule (prede/predatori/decompositori), effetti, seed
import * as THREE from 'three';
import { WORLD, WATER_Y, CFG, SEASONS, MAX_PREY, MAX_PRED, MAX_DEC, rand, TAU, clamp } from './config.js';
import { heightAt, nearRiver } from './terrain.js';
import { worldGroup, membraneMaterial } from './scene.js';
import { ST, preyCells, predCells, decCells, foodList, flashes, carcasses, popHistory } from './state.js';

/* ---------- nutrienti ---------- */
export class Food {
  constructor(x, z) {
    this.x = x; this.z = z;
    this.y = heightAt(this.x, this.z) + 0.6;
    this.mesh = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.55, 0),
      new THREE.MeshStandardMaterial({ color: 0x4dff9a, emissive: 0x2fbf6a, emissiveIntensity: 1.4, roughness: 0.3 }));
    this.mesh.position.set(this.x, this.y, this.z);
    this.phase = rand(0, TAU);
    worldGroup.add(this.mesh);
  }
  update(dt) {
    this.phase += dt * 3;
    this.mesh.scale.setScalar(1 + Math.sin(this.phase) * 0.15);
    this.mesh.rotation.y += dt;
    this.y = heightAt(this.x, this.z) + 0.6;
    this.mesh.position.y = this.y;
  }
  destroy() { worldGroup.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/* ---------- carcasse (morti che i decompositori riciclano) ---------- */
export class Carcass {
  constructor(x, z, hue) {
    this.x = x; this.z = z; this.life = 0;
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 0),
      new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue / 360, 0.5, 0.22), roughness: 0.95 }));
    this.mesh.position.set(x, heightAt(x, z) + 0.3, z);
    worldGroup.add(this.mesh);
  }
  update(dt) {
    this.life += dt;
    this.mesh.scale.setScalar(Math.max(0.2, 1 - this.life / 25) * (1 + Math.sin(this.life * 4) * 0.08));
  }
  destroy() { worldGroup.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
export function dropCarcass(c) {
  if (carcasses.length > 30) return;
  carcasses.push(new Carcass(c.x, c.z, c.t.hue));
}
export function updateCarcasses(dt) {
  for (let i = carcasses.length - 1; i >= 0; i--) {
    const k = carcasses[i];
    k.update(dt);
    if (k.life > 25) {
      if (Math.random() < 0.5 && foodList.length < CFG.maxFood) foodList.push(new Food(k.x, k.z));
      k.destroy();
      carcasses.splice(i, 1);
    }
  }
}

/* ---------- cellule ---------- */
export class Cell {
  constructor(x, z, kind, traits = {}) {
    this.kind = kind;                          // 'prey' | 'pred' | 'dec'
    this.isPred = kind === 'pred';
    this.isDec = kind === 'dec';
    this.x = x; this.z = z;
    this.heading = rand(0, TAU);
    this.t = traits || {};
    if (!this.t.speed) this.t = {
      speed: this.isPred ? rand(16, 22) : this.isDec ? rand(6, 10) : rand(12, 16),
      size: this.isDec ? rand(0.6, 0.9) : rand(0.9, 1.3),
      sense: this.isDec ? rand(25, 40) : rand(20, 32),
      eff: rand(0.8, 1.2),
      hue: this.isPred ? rand(330, 350) : this.isDec ? rand(40, 65) : rand(150, 200),
      ...traits,
    };
    this.r = 1.4 * this.t.size;
    this.energy = this.isPred ? CFG.startEnergyPred : this.isDec ? CFG.startEnergyDec : CFG.startEnergyPrey;
    this.dead = false;
    this.build();
  }
  build() {
    this.group = new THREE.Group();
    const hue = this.t.hue;
    const col = new THREE.Color().setHSL(hue / 360, 0.85, 0.6);
    this.nucleus = new THREE.Mesh(
      new THREE.SphereGeometry(this.r * 0.45, 20, 20),
      new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.3 }));
    this.nucleus.castShadow = true;
    this.group.add(this.nucleus);
    this.membrane = new THREE.Mesh(
      new THREE.SphereGeometry(this.r, 24, 24),
      membraneMaterial(col.clone().lerp(new THREE.Color(0xffffff), 0.2), this.isPred ? 0.75 : this.isDec ? 0.6 : 0.55));
    this.group.add(this.membrane);
    if (this.isPred) {
      const spikeGeo = new THREE.ConeGeometry(this.r * 0.16, this.r * 0.55, 5);
      const spikeMat = new THREE.MeshStandardMaterial({ color: 0xff5d8f, emissive: 0x99223f, emissiveIntensity: 0.8 });
      for (let i = 0; i < 8; i++) {
        const s = new THREE.Mesh(spikeGeo, spikeMat);
        const a = (i / 8) * TAU;
        s.position.set(Math.cos(a) * this.r * 0.9, Math.sin(a * 3) * this.r * 0.25, Math.sin(a) * this.r * 0.9);
        s.lookAt(s.position.clone().multiplyScalar(2));
        this.group.add(s);
      }
    }
    this.group.position.set(this.x, heightAt(this.x, this.z) + this.r * 0.9, this.z);
    this.group.userData.cell = this;
    worldGroup.add(this.group);
  }
  move(dt, allPrey) {
    let ax = 0, az = 0;
    let panic = 1;
    const S = this.t.sense;
    let tgt = null, best = Infinity;
    if (this.isPred) {
      for (const p of allPrey) {
        const d = Math.hypot(p.x - this.x, p.z - this.z);
        if (d < best) { best = d; tgt = p; }
      }
      if (tgt && best < S) { ax += tgt.x - this.x; az += tgt.z - this.z; }
    } else if (this.isDec) {
      for (const k of carcasses) {
        const d = Math.hypot(k.x - this.x, k.z - this.z);
        if (d < best && d < S) { best = d; ax = k.x - this.x; az = k.z - this.z; }
      }
      if (Math.hypot(ax, az) < 0.01) { ax = Math.cos(this.heading); az = Math.sin(this.heading); }
    } else {
      let fx = 0, fz = 0, fx2 = 0, fz2 = 0;
      for (const f of foodList) {
        const d = Math.hypot(f.x - this.x, f.z - this.z);
        if (d < S && d > 0.01) { fx += (f.x - this.x) / d; fz += (f.z - this.z) / d; }
      }
      for (const p of predCells) {
        const d = Math.hypot(p.x - this.x, p.z - this.z);
        if (d < S + 6 && d > 0.01) {
          fx2 -= (p.x - this.x) / d * 1.8; fz2 -= (p.z - this.z) / d * 1.8;
          panic = Math.max(panic, 1 + (1 - d / (S + 6)) * 0.5);
        }
      }
      ax = fx + fx2 * 1.2; az = fz + fz2 * 1.2;
      if (Math.hypot(ax, az) < 0.01) { ax = Math.cos(this.heading); az = Math.sin(this.heading); }
    }
    const storm = ST.storm;
    if (storm) { ax += Math.cos(storm.wind) * 0.6; az += Math.sin(storm.wind) * 0.6; }
    if (Math.abs(ax) + Math.abs(az) > 0.001) this.heading = Math.atan2(az, ax) + rand(-0.25, 0.25);
    const season = SEASONS[ST.seasonIdx];
    const spd = this.t.speed * season.speedMul * panic *
      (this.isPred ? 1 : (this.energy < 60 ? 0.8 : 1)) * (storm ? 0.6 : 1);
    let nx = this.x + Math.cos(this.heading) * spd * dt;
    let nz = this.z + Math.sin(this.heading) * spd * dt;
    if (Math.hypot(nx, nz) > WORLD * 0.95) { nx = this.x; nz = this.z; this.heading += Math.PI * rand(0.7, 1.3); }
    else if (heightAt(nx, nz) < WATER_Y + 0.6 || nearRiver(nx, nz, 0.5)) { nx = this.x; nz = this.z; this.heading += Math.PI * rand(0.6, 1.4); }
    this.x = nx; this.z = nz;
    this.group.position.y = heightAt(this.x, this.z) + this.r * 0.9;
    this.group.position.x = this.x;
    this.group.position.z = this.z;
    this.group.rotation.y += dt * (this.isPred ? 1.5 : 0.8);
    this.membrane.material.uniforms.uTime.value += dt;
    this.membrane.material.uniforms.uAlpha.value = (this.isPred ? 0.75 : this.isDec ? 0.6 : 0.55) * (1 + ST.night * 1.1);
    this.nucleus.material.emissiveIntensity = 0.9 * (1 + ST.night * 1.6);
  }
  tick(dt, allPrey) {
    const season = SEASONS[ST.seasonIdx];
    this.move(dt, allPrey);
    this.energy -= (this.isPred ? CFG.decayPred : this.isDec ? CFG.decayDec : CFG.decayPrey) * season.decayMul * dt;
    if (this.isDec) {
      for (let i = carcasses.length - 1; i >= 0; i--) {
        const k = carcasses[i];
        if (Math.hypot(k.x - this.x, k.z - this.z) < this.r + 1.0) {
          this.energy += CFG.carcassEnergy * this.t.eff;
          ST.mutations++;
          burst(k.x, k.z, 50);
          k.destroy();
          carcasses.splice(i, 1);
          break;
        }
      }
    } else {
      for (const f of foodList) {
        if (!this.isPred && Math.hypot(f.x - this.x, f.z - this.z) < this.r + 0.7) {
          this.energy += CFG.foodEnergy * this.t.eff;
          f.destroy();
          foodList.splice(foodList.indexOf(f), 1);
          break;
        }
      }
    }
    if (this.isPred) {
      for (const p of allPrey) {
        if (!p.dead && Math.hypot(p.x - this.x, p.z - this.z) < this.r + p.r) {
          p.dead = true;
          this.energy += CFG.preyEnergy * this.t.eff;
          ST.kills++;
          burst(p.x, p.z, p.t.hue);
          break;
        }
      }
    }
    if (this.energy >= (this.isDec ? CFG.decSplit : CFG.splitEnergy)) this.divide();
    if (this.energy <= 0) { this.dead = true; ST.starved++; burst(this.x, this.z, this.t.hue); }
  }
  divide() {
    const list = this.isPred ? predCells : this.isDec ? decCells : preyCells;
    const cap = this.isPred ? MAX_PRED : this.isDec ? MAX_DEC : MAX_PREY;
    if (list.length >= cap) { this.energy *= 0.995; return; }
    this.energy /= 2;
    const mut = () => rand(-1, 1) * rand(0.05, 0.10);
    const child = new Cell(this.x + rand(-2, 2), this.z + rand(-2, 2), this.kind, {
      speed: clamp(this.t.speed * (1 + mut()), this.isDec ? 4 : 12, this.isDec ? 20 : 40),
      size: clamp(this.t.size * (1 + mut()), 0.6, 2.0),
      sense: clamp(this.t.sense * (1 + mut()), 12, 45),
      eff: clamp(this.t.eff * (1 + mut()), 0.5, 2.5),
      hue: (this.t.hue + rand(-16, 16) + 360) % 360,
    });
    list.push(child);
    ST.mutations++;
    ST.generation++;
  }
  destroy() {
    worldGroup.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
}

/* ---------- effetti (flash) ---------- */
export function burst(x, z, hue) {
  const g = new THREE.Group();
  g.position.set(x, heightAt(x, z) + 1.2, z);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color().setHSL(hue / 360, 0.9, 0.7), transparent: true, opacity: 1,
  });
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 6), mat);
    const a = (i / 6) * TAU;
    s.userData.v = new THREE.Vector3(Math.cos(a) * 3, 2 + rand(0, 2), Math.sin(a) * 3);
    g.add(s);
  }
  g.userData.life = 0;
  worldGroup.add(g);
  flashes.push(g);
}
export function updateFlashes(dt) {
  for (let i = flashes.length - 1; i >= 0; i--) {
    const g = flashes[i];
    g.userData.life += dt;
    const t = g.userData.life / 1.2;
    g.children.forEach(s => {
      s.position.addScaledVector(s.userData.v, dt);
      s.userData.v.y -= 6 * dt;
      s.material.opacity = Math.max(0, 1 - t);
    });
    if (t >= 1) {
      worldGroup.remove(g);
      g.children.forEach(s => s.geometry.dispose());
      flashes.splice(i, 1);
    }
  }
}

/* ---------- spawn / seed ---------- */
export function spawnOnLand() {
  for (let i = 0; i < 40; i++) {
    const x = rand(-WORLD * 0.9, WORLD * 0.9), z = rand(-WORLD * 0.9, WORLD * 0.9);
    if (nearRiver(x, z, 1.5)) continue;
    if (heightAt(x, z) < WATER_Y + 1) continue;
    return { x, z };
  }
  return { x: 0, z: 0 };
}
let foodAcc = 0;
export function spawnFoodIfNeeded(dt) {
  foodAcc += CFG.foodPerSec * SEASONS[ST.seasonIdx].foodMul * (ST.storm ? 0.4 : 1) * dt;
  while (foodAcc >= 1 && foodList.length < CFG.maxFood) {
    foodAcc--;
    const p = spawnOnLand();
    foodList.push(new Food(p.x, p.z));
  }
}
export function clearWorld() {
  for (const c of preyCells) c.destroy();
  for (const c of predCells) c.destroy();
  for (const c of decCells) c.destroy();
  for (const f of foodList) f.destroy();
  for (const k of carcasses) k.destroy();
  for (const g of flashes) { worldGroup.remove(g); g.children.forEach(s => s.geometry.dispose()); }
  preyCells.length = 0; predCells.length = 0; decCells.length = 0;
  foodList.length = 0; carcasses.length = 0; flashes.length = 0;
  ST.generation = 0; ST.mutations = 0; ST.kills = 0; ST.starved = 0;
  popHistory.length = 0;
}
export function seed() {
  clearWorld();
  for (let i = 0; i < 14; i++) { const p = spawnOnLand(); preyCells.push(new Cell(p.x, p.z, 'prey')); }
  for (let i = 0; i < 3; i++) { const p = spawnOnLand(); predCells.push(new Cell(p.x, p.z, 'pred')); }
  for (let i = 0; i < 4; i++) { const p = spawnOnLand(); decCells.push(new Cell(p.x, p.z, 'dec')); }
  for (let i = 0; i < 60; i++) { const p = spawnOnLand(); foodList.push(new Food(p.x, p.z)); }
}

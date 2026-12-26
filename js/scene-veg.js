// Vegetazione 3D (issue #4: biomi completi): mesh instanced create una volta
// dallo scene.js e ripopolate dal piano puro di veg.js (nessun three.js in
// veg.js). Il piano è funzione pura del seed (localRng): non consuma l'RNG di
// simulazione. updateVegVitality() rende visibile l'overgrazing.
import * as THREE from 'three';
import { heightAt } from './terrain.js';
import { planVegetation, VEG_CAPS, FLOWER_COLORS, vegVAt } from './veg.js';

/* Crea mesh e materiali della vegetazione, le aggiunge a `scene` e restituisce
   i binding condivisi con scene.js (materiali tinti da applySeasons, posizioni
   per la scheda zona, build/update). */
export function createVegetation(scene) {
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.85 });
  // materiali stagionali: applySeasons() li tinge fra i colori di SEASONS
  // (chiome/cespugli su .leaf, erba su .grass, canne e fiori su tinte proprie)
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 0.9 });
  const bushMat = new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.9 });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x4f9c46, roughness: 0.95 });
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x3d7a3a, roughness: 0.9 });
  const stumpMat = new THREE.MeshStandardMaterial({ color: 0x4a3527, roughness: 0.95 });
  const outcropMat = new THREE.MeshStandardMaterial({ color: 0x646a72, roughness: 0.95 });
  const reedMat = new THREE.MeshStandardMaterial({ color: 0x7a8a3a, roughness: 0.9 });
  const willowLeafMat = new THREE.MeshStandardMaterial({ color: 0x6aa84f, roughness: 0.85 });
  // tinte stagionali di canne (verde → secco autunnale → paglierino invernale) e
  // fiori (pieni → spenti: il colore del materiale MOLTIPLICA i colori per
  // istanza, quindi una tinta grigia in inverno spegne i fiori senza toccarli)
  const REED_TINT = [0x7a8a3a, 0x6f7d33, 0xa89040, 0xb9b5a2];
  const FLOWER_TINT = [0xffffff, 0xffffff, 0xf2e2c4, 0x9aa4b4];
  const tintA = new THREE.Color(), tintB = new THREE.Color();
  const WHITE_C = new THREE.Color(0xffffff);

  // Proporzioni (feedback utente): le celle (~5-7u di diametro) erano grandi quanto
  // gli alberi (~5-8u) → ambiente in miniatura. Alberi ×3 in altezza (14-25u totali,
  // 2-4× una cellula) con chioma più slanciata per una silhouette di pino realistica
  // (raggio/altezza 0.42 → 0.19, non ×3 uniforme = 5.7: occlude meno il suolo).
  // Solo visivo: la vegetazione usa localRng, non tocca l'RNG di simulazione né il balance.
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.75, 1.2, 6.6, 6), trunkMat, VEG_CAPS.trees);
  const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 13.5, 7), leafMat, VEG_CAPS.trees);
  trunks.castShadow = leaves.castShadow = true;
  const rocks = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: 0x6a7078, roughness: 0.95 }), VEG_CAPS.rocks);
  rocks.castShadow = true;
  // issue #4: cespugli, ciuffi d'erba, fiori (testa colorata per istanza + stelo),
  // ceppi, affioramenti sulle alture, canne e salici lungo i fiumi. Ombre solo su
  // pini/massi/salici: il sottobosco è troppo piccolo per costare shadow map.
  const bushes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), bushMat, VEG_CAPS.bushes);
  const grassTufts = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1.5, 4), grassMat, VEG_CAPS.grass);
  const flowerHeads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 6, 5), flowerMat, VEG_CAPS.flowers);
  const flowerStems = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.07, 1, 4), stemMat, VEG_CAPS.flowers);
  const stumpMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.8, 1, 7), stumpMat, VEG_CAPS.stumps);
  const outcrops = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), outcropMat, VEG_CAPS.outcrops);
  const reedMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.1, 3, 4), reedMat, VEG_CAPS.reeds);
  const willowTrunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.45, 0.75, 5, 6), trunkMat, VEG_CAPS.willows);
  const willowCrowns = new THREE.InstancedMesh(new THREE.SphereGeometry(2.4, 7, 6), willowLeafMat, VEG_CAPS.willows);
  willowTrunks.castShadow = willowCrowns.castShadow = true;
  // Posizioni (x,z piatti) di OGNI categoria piazzata da buildVegetation: la
  // scheda di ispezione del terreno (ui-panels.js) conta la vegetazione nel raggio
  // del click. Ripopolate a ogni rebuild (cambio seed): nessuna crescita tra un
  // load e l'altro.
  const vegTrees = [];
  const vegRocks = [];
  const vegBushes = [];
  const vegGrass = [];
  const vegFlowers = [];
  const vegReeds = [];
  const vegWillows = [];

  /* Riempe le mesh instanced dal piano di veg.js. Le altezze y sono relative al
     terreno (heightAt) perché il piano contiene solo (x,z): le geometrie sono
     centinate, quindi la base va a h + semialtezza×scala. */
  /* Riferimenti al piano di erba e cespugli (stesso oggetto, per seed):
     updateVegVitality() ricompone le loro matrici quando il campo di vitalità
     cambia — overgrazing visibile come erba più rada / cespugli più sottili. */
  let grassPlan = [], bushPlan = [];
  function buildVegetation() {
    const plan = planVegetation();
    grassPlan = plan.grass; bushPlan = plan.bushes;
    vegTrees.length = 0; vegRocks.length = 0; vegBushes.length = 0;
    vegGrass.length = 0; vegFlowers.length = 0; vegReeds.length = 0; vegWillows.length = 0;
    let i = 0;
    // pini: base del tronco a terra (centro h + 3.3s = metà altezza 6.6/2),
    // chioma h + 10.8s → vertice h+17.55s → altezza al suolo ~10-14u (issue
    // #8bis: s = 0.55-0.8 in veg.js; le colline/montagne devono dominarli)
    for (const t of plan.trees) {
      const h = heightAt(t.x, t.z);
      dummy.position.set(t.x, h + 3.3 * t.s, t.z);
      dummy.rotation.set(0, t.rot, 0);
      dummy.scale.setScalar(t.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      dummy.position.y = h + 10.8 * t.s;
      dummy.updateMatrix();
      leaves.setMatrixAt(i, dummy.matrix);
      vegTrees.push(t.x, t.z);
      i++;
    }
    trunks.count = leaves.count = i;
    i = 0;
    for (const r of plan.rocks) {
      dummy.position.set(r.x, heightAt(r.x, r.z) + 0.2, r.z);
      dummy.rotation.set(r.rx, r.ry, r.rz);
      // ×2.5: massi alla scala delle celle (diametro 2.5-9u vs celle 5-7u)
      dummy.scale.setScalar(r.s);
      dummy.updateMatrix();
      rocks.setMatrixAt(i++, dummy.matrix);
      vegRocks.push(r.x, r.z);
    }
    rocks.count = i;
    i = 0;
    for (const b of plan.bushes) {
      dummy.position.set(b.x, heightAt(b.x, b.z) + 0.5 * b.s, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.s, b.s * 0.72, b.s);          // cespuglio schiacciato
      dummy.updateMatrix();
      bushes.setMatrixAt(i++, dummy.matrix);
      vegBushes.push(b.x, b.z);
    }
    bushes.count = i;
    i = 0;
    for (const g of plan.grass) {
      dummy.position.set(g.x, heightAt(g.x, g.z) + 0.65 * g.s, g.z);
      dummy.rotation.set(g.tilt, g.rot, g.tilt * 0.7);
      dummy.scale.setScalar(g.s);
      dummy.updateMatrix();
      grassTufts.setMatrixAt(i++, dummy.matrix);
      vegGrass.push(g.x, g.z);
    }
    grassTufts.count = i;
    i = 0;
    for (const f of plan.flowers) {
      const h = heightAt(f.x, f.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(f.s);
      dummy.position.set(f.x, h + 0.45 * f.s, f.z);   // stelo: base a terra
      dummy.updateMatrix();
      flowerStems.setMatrixAt(i, dummy.matrix);
      dummy.position.y = h + 1.0 * f.s;               // testa sopra lo stelo
      dummy.updateMatrix();
      flowerHeads.setMatrixAt(i, dummy.matrix);
      flowerHeads.setColorAt(i, tmpColor.set(FLOWER_COLORS[f.col]));
      vegFlowers.push(f.x, f.z);
      i++;
    }
    flowerStems.count = flowerHeads.count = i;
    if (flowerHeads.instanceColor) flowerHeads.instanceColor.needsUpdate = true;
    i = 0;
    for (const s of plan.stumps) {
      dummy.position.set(s.x, heightAt(s.x, s.z) + 0.4 * s.s, s.z);
      dummy.rotation.set(0, s.rot, 0);
      dummy.scale.setScalar(s.s);
      dummy.updateMatrix();
      stumpMesh.setMatrixAt(i++, dummy.matrix);
    }
    stumpMesh.count = i;
    i = 0;
    for (const o of plan.outcrops) {
      dummy.position.set(o.x, heightAt(o.x, o.z) + 0.12 * o.s, o.z);
      dummy.rotation.set(o.tilt, o.rot, o.tilt * 0.7);
      dummy.scale.set(o.s, o.s * 0.45, o.s);          // lastra appiattita a filo
      dummy.updateMatrix();
      outcrops.setMatrixAt(i++, dummy.matrix);
    }
    outcrops.count = i;
    i = 0;
    for (const r of plan.reeds) {
      dummy.position.set(r.x, heightAt(r.x, r.z) + 1.4 * r.s, r.z);
      dummy.rotation.set(r.tilt, r.rot, r.tilt);
      dummy.scale.setScalar(r.s);
      dummy.updateMatrix();
      reedMesh.setMatrixAt(i++, dummy.matrix);
      vegReeds.push(r.x, r.z);
    }
    reedMesh.count = i;
    i = 0;
    for (const w of plan.willows) {
      const h = heightAt(w.x, w.z);
      dummy.rotation.set(0, w.rot, 0);
      dummy.scale.setScalar(w.s);
      dummy.position.set(w.x, h + 2.2 * w.s, w.z);    // tronco (geometria altura 5)
      dummy.updateMatrix();
      willowTrunks.setMatrixAt(i, dummy.matrix);
      dummy.position.y = h + 5.1 * w.s;               // chioma globosa
      dummy.scale.set(w.s, w.s * 0.72, w.s);
      dummy.updateMatrix();
      willowCrowns.setMatrixAt(i, dummy.matrix);
      vegWillows.push(w.x, w.z);
      i++;
    }
    willowTrunks.count = willowCrowns.count = i;
  }
  buildVegetation();
  scene.add(trunks, leaves, rocks, bushes, grassTufts, flowerStems, flowerHeads,
    stumpMesh, outcrops, reedMesh, willowTrunks, willowCrowns);

  /* Feedback ecosistema: overgrazing visibile. Il campo di vitalità (veg.js)
     scende sotto la pressione del branco; erba e cespugli scalano con v — nelle
     celle pascolate l'erba si rada (min 35% dell'altezza) e i cespugli si
     assottigliano (min 55%). Ricomposto a bassa frequenza da main.js (~2Hz):
     alcune migliaia di matrici, irrilevante; a 60fps sarebbe uno spreco.
     v=1 (densità base del seed) = scala piena del piano. */
  function updateVegVitality() {
    let i = 0;
    for (const g of grassPlan) {
      const m = 0.35 + 0.65 * vegVAt(g.x, g.z);
      dummy.position.set(g.x, heightAt(g.x, g.z) + 0.65 * g.s * m, g.z);
      dummy.rotation.set(g.tilt, g.rot, g.tilt * 0.7);
      dummy.scale.setScalar(g.s * m);
      dummy.updateMatrix();
      grassTufts.setMatrixAt(i++, dummy.matrix);
    }
    grassTufts.instanceMatrix.needsUpdate = true;
    i = 0;
    for (const b of bushPlan) {
      const m = 0.55 + 0.45 * vegVAt(b.x, b.z);
      dummy.position.set(b.x, heightAt(b.x, b.z) + 0.5 * b.s * m, b.z);
      dummy.rotation.set(0, b.rot, 0);
      dummy.scale.set(b.s * m, b.s * 0.72 * m, b.s * m);
      dummy.updateMatrix();
      bushes.setMatrixAt(i++, dummy.matrix);
    }
    bushes.instanceMatrix.needsUpdate = true;
  }

  return {
    leafMat, bushMat, grassMat, flowerMat, reedMat, willowLeafMat,
    REED_TINT, FLOWER_TINT, tintA, tintB, WHITE_C,
    vegTrees, vegRocks, vegBushes, vegGrass, vegFlowers, vegReeds, vegWillows,
    buildVegetation, updateVegVitality,
  };
}

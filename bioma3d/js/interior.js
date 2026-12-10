// Modalità "dentro la cellula": scena separata con nucleo, DNA, mitocondri, ribosomi
import * as THREE from 'three';
import { TAU, rand, $ } from './config.js';
import { ST } from './state.js';
import { scene, camera, composer, membraneMaterial } from './scene.js';

let insideScene = null, insideCam = null, insideGroup = null;

export function buildInterior(cell) {
  ST.insideMode = true;
  insideScene = new THREE.Scene();
  insideScene.background = new THREE.Color(0x040a14);
  insideScene.fog = new THREE.Fog(0x040a14, 45, 100);
  insideCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 200);
  insideCam.position.set(0, 4, 15);
  insideCam.lookAt(0, 0, 0);
  insideScene.add(new THREE.AmbientLight(0x88aaff, 0.6));
  const pl = new THREE.PointLight(0x66ddff, 2.5, 90);
  pl.position.set(6, 8, 6);
  insideScene.add(pl);
  insideGroup = new THREE.Group();
  const hue = cell.t.hue;
  const col = new THREE.Color().setHSL(hue / 360, 0.8, 0.6);
  const memb = new THREE.Mesh(new THREE.SphereGeometry(26, 48, 48),
    membraneMaterial(col.clone().lerp(new THREE.Color(0xffffff), 0.25), 0.4));
  insideGroup.add(memb);
  const nuc = new THREE.Mesh(new THREE.SphereGeometry(6.5, 32, 32),
    new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.3, roughness: 0.4 }));
  insideGroup.add(nuc);
  const dna = new THREE.Mesh(new THREE.TorusKnotGeometry(3, 0.5, 100, 8),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x88ccff, emissiveIntensity: 0.7 }));
  insideGroup.add(dna);
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.7, 2.6, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0xff9a5c, emissive: 0x994422, emissiveIntensity: 0.8 }));
    const a = (i / 9) * TAU;
    m.position.set(Math.cos(a) * rand(10, 18), rand(-6, 6), Math.sin(a) * rand(10, 18));
    m.rotation.set(rand(0, TAU), rand(0, TAU), rand(0, TAU));
    insideGroup.add(m);
  }
  const ribo = new THREE.InstancedMesh(new THREE.SphereGeometry(0.28, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0xc0eaff, emissive: 0x2288aa, emissiveIntensity: 0.9 }), 90);
  const d = new THREE.Object3D();
  for (let i = 0; i < 90; i++) {
    d.position.setFromSphericalCoords(rand(8, 23), rand(0.3, 2.8), rand(0, TAU));
    d.updateMatrix();
    ribo.setMatrixAt(i, d.matrix);
  }
  insideGroup.add(ribo);
  const n = 400, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const v = new THREE.Vector3().setFromSphericalCoords(rand(3, 24), rand(0.2, 2.9), rand(0, TAU));
    pos[i*3] = v.x; pos[i*3+1] = v.y; pos[i*3+2] = v.z;
  }
  const pg = new THREE.BufferGeometry();
  pg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  insideGroup.add(new THREE.Points(pg, new THREE.PointsMaterial({
    color: 0x9fd8ff, size: 0.18, transparent: true, opacity: 0.55, depthWrite: false })));
  insideScene.add(insideGroup);
  composer.passes[0].scene = insideScene;
  composer.passes[0].camera = insideCam;
  const kindLabel = cell.isPred ? 'PREDATORE' : cell.isDec ? 'DECOMPOSITORE' : 'PREDA';
  const a = ST.avg;
  const avgLine = '<br><span style="color:#7fb0a8">media bioma: vel ' + a.preySpeed.toFixed(1) +
    ' · eff prede ' + a.preyEff.toFixed(2) + ' · eff pred ' + a.predEff.toFixed(2) + '</span>';
  $('inside').innerHTML = '<b>DENTRO: ' + kindLabel + '</b> · vel. ' + cell.t.speed.toFixed(1) +
    ' · size ' + cell.t.size.toFixed(2) + ' · senso ' + cell.t.sense.toFixed(0) +
    ' · eff. ' + cell.t.eff.toFixed(2) + ' · energia ' + cell.energy.toFixed(0) +
    avgLine +
    ' <span style="color:#5d8f88">— ESC per uscire</span>';
  $('inside').style.display = 'block';
}
export function exitInterior() {
  ST.insideMode = false;
  if (insideScene) {
    insideScene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    insideScene = insideCam = insideGroup = null;
  }
  composer.passes[0].scene = scene;
  composer.passes[0].camera = camera;
  $('inside').style.display = 'none';
}
export function getInsideGroup() { return insideGroup; }

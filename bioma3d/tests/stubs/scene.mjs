// Stub di scene.js: sole le export usate da entities.js e sim.js
import { Group } from './three.mjs';
export const worldGroup = new Group();
export function membraneMaterial(color, alpha) {
  return { uniforms: { uColor: { value: color }, uAlpha: { value: alpha }, uTime: { value: 0 } } };
}
export function applySeasons() {}
export function applyDayNight() {}
export function updateRain() {}

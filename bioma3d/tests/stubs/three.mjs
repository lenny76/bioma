// Stub minimale di three.js per i test headless (solo la superfice usata da entities.js)
export class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new Vector3(this.x, this.y, this.z); }
  setScalar(s) { this.x = this.y = this.z = s; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  length() { return Math.hypot(this.x, this.y, this.z); }
  setLength(l) { const n = this.length() || 1; this.multiplyScalar(l / n); return this; }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  setFromSphericalCoords(r, phi, theta) {
    this.x = r * Math.sin(phi) * Math.cos(theta); this.y = r * Math.cos(phi); this.z = r * Math.sin(phi) * Math.sin(theta);
    return this;
  }
}
export class Color {
  constructor(c) { this.r = 1; this.g = 1; this.b = 1; if (c !== undefined) this.set(c); }
  set(c) { if (c && c.isColor) this.copy(c); return this; }
  setHSL(h, s, l) { this.r = this.g = this.b = l; this.isColor = true; return this; }
  clone() { const c = new Color(); c.r = this.r; c.g = this.g; c.b = this.b; c.isColor = true; return c; }
  copy(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
  lerp(c, t) { this.r += (c.r - this.r) * t; this.g += (c.g - this.g) * t; this.b += (c.b - this.b) * t; return this; }
}
export class Mesh {
  constructor(geometry, material) {
    this.geometry = geometry; this.material = material;
    this.position = new Vector3(); this.rotation = { x: 0, y: 0, z: 0 };
    this.scale = { setScalar() {} };
    this.userData = {}; this.castShadow = false; this.visible = true;
    this.lookAt = () => {};
  }
}
export class Group {
  constructor() {
    this.children = []; this.position = new Vector3();
    this.rotation = { x: 0, y: 0, z: 0 }; this.scale = { setScalar() {} }; this.userData = {};
  }
  add(...o) { for (const c of o) this.children.push(c); return this; }
  remove(o) { const i = this.children.indexOf(o); if (i >= 0) this.children.splice(i, 1); return this; }
  traverse(cb) { cb(this); for (const c of this.children) c.traverse ? c.traverse(cb) : cb(c); }
}
class Geo { dispose() {} }
export class SphereGeometry extends Geo {}
export class IcosahedronGeometry extends Geo {}
export class ConeGeometry extends Geo {}
export class CylinderGeometry extends Geo {}
export class MeshStandardMaterial { constructor(o = {}) { Object.assign(this, o); this.uniforms = o.uniforms || {}; } dispose() {} }
export class MeshBasicMaterial extends MeshStandardMaterial {}
export class ShaderMaterial extends MeshStandardMaterial {}
export class ColorManagement {}

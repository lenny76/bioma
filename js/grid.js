// Griglia spaziale uniforme per query di prossimita' (modulo puro, zero dipendenze)
// Cella 150 units su un mondo di ~1700 (copertura fino a +-2040).
const CELL = 150, HALF = 2040;

export class SpatialGrid {
  constructor(cell = CELL, half = HALF) {
    this.cell = cell; this.half = half;
    this.n = Math.ceil(half * 2 / cell);
    this.buckets = [];
    for (let i = 0; i < this.n * this.n; i++) this.buckets.push([]);
  }
  _idx(x, z) {
    const ix = Math.max(0, Math.min(this.n - 1, Math.floor((x + this.half) / this.cell)));
    const iz = Math.max(0, Math.min(this.n - 1, Math.floor((z + this.half) / this.cell)));
    return iz * this.n + ix;
  }
  clear() { for (const b of this.buckets) b.length = 0; }
  insert(o) { this.buckets[this._idx(o.x, o.z)].push(o); }
  remove(o) { const b = this.buckets[this._idx(o.x, o.z)]; const i = b.indexOf(o); if (i >= 0) b.splice(i, 1); }
  rebuild(list) { this.clear(); for (const o of list) this.insert(o); }
  // visita ogni oggetto nella bounding-box del raggio (cb non puo' interrompere la visita)
  query(x, z, r, cb) {
    const x0 = Math.max(0, Math.floor((x - r + this.half) / this.cell));
    const x1 = Math.min(this.n - 1, Math.floor((x + r + this.half) / this.cell));
    const z0 = Math.max(0, Math.floor((z - r + this.half) / this.cell));
    const z1 = Math.min(this.n - 1, Math.floor((z + r + this.half) / this.cell));
    for (let iz = z0; iz <= z1; iz++) for (let ix = x0; ix <= x1; ix++) {
      const b = this.buckets[iz * this.n + ix];
      for (let i = 0; i < b.length; i++) cb(b[i]);
    }
  }
}

// Istanze condivise: prede, predatori, cibo, carcasse
export const gridPrey = new SpatialGrid();
export const gridPred = new SpatialGrid();
export const gridFood = new SpatialGrid();
export const gridCarc = new SpatialGrid();

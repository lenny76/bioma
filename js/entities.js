// Entità: nutrienti, carcasse, cellule (prede/predatori/decompositori), seed.
// Questo modulo è il MODEL: nessuna dipendenza three.js o di scene.js.
// Le meshes/il rendering vivono in views.js; il modello comunica gli eventi
// visivi (flash burst) tramite la coda fx.js.
import { WORLD, WATER_Y, CFG, SEASONS, rand, rng, TAU, clamp } from './config.js';
import { heightAt, nearRiver, moistureAt, slopeAt, riverDistAt } from './terrain.js';
import { gridPrey, gridPred, gridFood, gridCarc } from './grid.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses, popHistory } from './state.js';
import { fxQueue, pushFx } from './fx.js';
import { grazeVeg, vegVAt, enrichVeg } from './veg.js';

/* ---------- id entità (stabili per la sincronizzazione server->client) ---------- */
let _id = 0;
export function allocId() { return ++_id; }
export function setIdFloor(n) { if (n > _id) _id = n; }   // dopo un load da disco

/* ---------- nutrienti ---------- */
export class Food {
  constructor(x, z) {
    this.id = allocId();
    this.x = x; this.z = z;
    this.y = heightAt(this.x, this.z) + 0.6;
    this.eaten = false;                    // già consumato in questo tick?
    gridFood.insert(this);
  }
  destroy() { gridFood.remove(this); }
}

/* ---------- carcasse (morti che i decompositori riciclano) ---------- */
export class Carcass {
  constructor(x, z, hue) {
    this.id = allocId();
    this.x = x; this.z = z; this.life = 0;
    this.eaten = false;
    this.hue = hue;
    gridCarc.insert(this);
  }
  update(dt) {
    this.life += dt;
  }
  destroy() { gridCarc.remove(this); }
}
export function dropCarcass(c) {
  if (carcasses.length >= CFG.maxCarcasses) return;
  carcasses.push(new Carcass(c.x, c.z, c.t.hue));
}
export function updateCarcasses(dt) {
  for (let i = carcasses.length - 1; i >= 0; i--) {
    const k = carcasses[i];
    k.update(dt);
    if (k.life > CFG.carcassLife) {
      // ciclo dei nutrienti: la decomposizione restituisce nutrienti al suolo
      // (v sale oltre la base, fino a fertCap) — i pascoli si rigenerano dove
      // muoiono gli animali. Indipendente dalla conversione a cibo sotto.
      enrichVeg(k.x, k.z, CFG.eco.carcassFert);
      if (rng() < CFG.carcassToFoodChance && foodList.length < CFG.maxFood) foodList.push(new Food(k.x, k.z));
      k.destroy();
      carcasses.splice(i, 1);
    }
  }
}

/* effetti del meteo attivo (neutri se sereno). Helper locale: entities.js è
   importato da sim.js, quindi non può importare weatherFx da lì (circolare).
   Esportato anche per inspect.js (scheda ispezione terreno: moltiplicatore cibo).
   WX_CALM condiviso e frozen: i chiamanti sono SOLO-LETTURA (move/tick/
   spawnFoodIfNeeded/inspect) — a cap ~2300 celle × 2 chiamate per tick,
   allocare un oggetto per chiamata con meteo sereno sarebbe pura pressione
   GC (~90k/s); il freeze rende impossibile una mutazione accidentale. */
const WX_CALM = Object.freeze({ food: 1, decay: 1, speed: 1, wind: 0 });
export function wxFx() {
  const s = ST.storm;
  return s ? (CFG.weather.types[s.type] || CFG.weather.types.storm) : WX_CALM;
}

/* ---------- cellule ---------- */
/* offsets di direzione provati al rimbalzo da un ostacolo (radianti, in ordine
   di lontananza dalla direzione voluta: ±46°, ±92°, ±132°, 180°). La prima
   direzione aperta vince → la cellula scivola lungo l'ostacolo. */
const OPEN_OFFSETS = [0.8, -0.8, 1.6, -1.6, 2.3, -2.3, Math.PI];
/* Probabilità per-tick di infettare un vicino sano con resistenza res (issue #6):
   infectChance × (1 − res). res=0 → infezione base; res=clamp.res → −90%.
   Esportata per i test (formula deterministica) e per sim.js (epicentro focolaio). */
export function infectChanceFor(res) {
  return CFG.disease.infectChance * (1 - (Number.isFinite(res) ? res : 0));
}
/* Scelta della preda da parte del predatore (branchio): score = distanza +
   vizini × predExpose − bonus quota (issue #8) — il centro denso del branco è
   "costoso", il predatore sceglie i margini/ritardatari; il prey SOTTO il
   predatore costa meno (il brute in discesa è più facile). Esportata per i
   test headless (deterministica: nessuna RNG, solo stato delle griglie). */
export function pickPredTarget(pred) {
  const S = pred.t.sense;
  const T = CFG.terrain;
  const hP = heightAt(pred.x, pred.z);          // quota del predatore (una volta)
  let best = Infinity, bestD = 0, tgt = null;
  gridPrey.query(pred.x, pred.z, S, p => {
    if (p.dead) return;
    const d = Math.hypot(p.x - pred.x, p.z - pred.z);
    // vantaggio dell'alta quota: dislivello predatore−prey (solo se il prey è
    // più in basso), cap per non dominare la distanza a lunga gittata.
    const dh = clamp(hP - heightAt(p.x, p.z), 0, T.predElevCap);
    const score = d + (p.nbr || 1) * CFG.herd.predExpose - dh * T.predElev;
    if (score < best) { best = score; bestD = d; tgt = p; }
  });
  return bestD < S ? tgt : null;
}

/* issue #8 — penalità di salita: gradiente lungo la rotta (differenza in avanti
   su baseline SLOPE_E = 12u, la stessa scala della griglia SLOPE di terrain.js).
   In salita la velocità cala linearmente (upSlopeK), mai sotto upSlopeFloor;
   in discesa/piano = 1. Funzione pura di (x, z, heading): esportata per i test
   headless e usata da move() (moltiplica speed, come gli altri mul). */
const SLOPE_E = 12;
export function slopeSpeedMul(x, z, heading) {
  const T = CFG.terrain;
  const dh = heightAt(x + Math.cos(heading) * SLOPE_E, z + Math.sin(heading) * SLOPE_E) - heightAt(x, z);
  if (dh <= 0) return 1;
  return Math.max(T.upSlopeFloor, 1 - T.upSlopeK * (dh / SLOPE_E));
}

/* issue #11 — ricerca d'acqua: direzione verso il fiume più vicino = gradiente
   DECRESCENTE di riverDistAt (differenze centrali su baseline e, 4 lookup).
   Guardie: centro fuori dalla zona d'influenza dei fiumi (Infinity/NaN) →
   null (niente steering, vagolamento); campioni non finiti → proxy "lontano"
   (FAR): la distanza vera oltre la zona è comunque maggiore, così la
   direzione del gradiente resta quella giusta (verso il fiume) invece di
   annullarsi al bordo della zona. Gradiente degenere → null. Funzione pura
   del seed, headless — testata come slopeSpeedMul, usata da move(). */
const SEEK_FAR = 1e4;
export function waterSeekDir(x, z, e) {
  const d0 = riverDistAt(x, z);
  if (!isFinite(d0)) return null;                 // fuori zona d'influenza: vagolamento
  const g = d => (isFinite(d) ? d : SEEK_FAR);    // proxy: oltre la zona = "lontissimo"
  const gx = g(riverDistAt(x + e, z)) - g(riverDistAt(x - e, z));
  const gz = g(riverDistAt(x, z + e)) - g(riverDistAt(x, z - e));
  const gl = Math.hypot(gx, gz);
  if (gl <= 1e-4) return null;                    // gradiente nullo: nessuna direzione
  return { x: -gx / gl, z: -gz / gl };            // verso la distanza MINORE (il fiume)
}

/* Raggio massimo preda: size clampata a CFG.clamp.size (max 4.0) e r = 1.4*size,
   quindi p.r ≤ 5.6. La query di kill del predatore deve coprire l'intera
   distanza di contatto d < this.r + p.r: con +3.0 fisso le prede grandi entro
   contatto ma fuori dal raggio query restavano invisibili (banda cieca fino a
   2.6u, al massimo un tick — la griglia da 150u la maschera, ma il kill rate
   sottostimato sfavorisce i predatori). */
const MAX_PREY_R = 1.4 * CFG.clamp.size[1];

export class Cell {
  constructor(x, z, kind, traits = {}) {
    this.id = allocId();
    this.kind = kind;                          // 'prey' | 'pred' | 'dec' | 'scav'
    this.isPred = kind === 'pred';
    this.isDec = kind === 'dec';
    this.isScav = kind === 'scav';
    this.x = x; this.z = z;
    this.heading = rand(0, TAU);
    this.t = traits || {};
    if (!this.t.speed) this.t = {
      speed: rand(...(this.isPred ? CFG.speed.pred : this.isScav ? CFG.speed.scav : this.isDec ? CFG.speed.dec : CFG.speed.prey)),
      size: rand(...(this.isScav ? CFG.size.scav : this.isDec ? CFG.size.dec : CFG.size.prey)),
      sense: rand(...(this.isScav ? CFG.sense.scav : this.isDec ? CFG.sense.dec : CFG.sense.prey)),
      eff: rand(0.8, 1.2),
      hue: this.isPred ? rand(330, 350) : this.isScav ? rand(15, 35) : this.isDec ? rand(40, 65) : rand(150, 200),
      res: rand(CFG.disease.resMin, CFG.disease.resMax),   // issue #6: alla nascita res leggera
      ...traits,
    };
    // compat save (issue #6): i save v3 non avevano res → 0 (default field-level,
    // niente bump di versione). Clamp difensivo: i trait arrivate da snapshot/load
    // non devono mai fuori range (divide() già clampa, questo copre restore/vecchi save).
    const r = Number(this.t.res);
    this.t.res = Number.isFinite(r) ? clamp(r, ...CFG.clamp.res) : 0;
    // #10: senescenza — maxAge ereditabile come res: assente/fuori range (save
    // vecchi, snapshot manomettibili) → clamp difensivo o rand nel range del
    // tipo. Un maxAge ≤ 0 sarebbe morte senile istantanea: mai accettarlo.
    const ma = Number(this.t.maxAge);
    this.t.maxAge = Number.isFinite(ma) ? clamp(ma, ...CFG.clamp.maxAge)
      : rand(...CFG.age[this.isPred ? 'pred' : this.isScav ? 'scav' : this.isDec ? 'dec' : 'prey']);
    this.r = 1.4 * this.t.size;
    this.energy = this.isPred ? CFG.startEnergyPred : this.isScav ? CFG.startEnergyScav : this.isDec ? CFG.startEnergyDec : CFG.startEnergyPrey;
    this.dead = false;
    this.inf = 0;                           // secondi di infezione residui (0 = sano)
    this.cooldown = 0;
    this.handle = 0;                        // #9: secondi di elaborazione del pasto (handling time, transiente)
    this.age = 0;                           // #10: secondi vissuti (persistito; il child di divide() nasce fresh)
    this.thirst = 0;                        // #11: sete ∈ [0,1] (0 idratata, 1 letale; persistita, nasce idratata)
    this.nbr = 1;                           // vizini locali (inclusa sé): move() lo
                                            // ricalcola col query del branco/crowding;
                                            // 1 finché la prima mossa non è avvenuta
                                            // (load da save: i predatori hanno un default)
    // registrazione nella griglia spaziale in base al kind (MINOR-7):
    // così divide/immigrazioni/loadState/bottone UI sono bersagliabili subito.
    // (i necrofagi non stanno in griglie: nessuno li caccia, loro cercano carcasse)
    if (this.isPred) gridPred.insert(this);
    else if (!this.isDec && !this.isScav) gridPrey.insert(this);
  }
  /* Ciclo di vita: la maturità riproduttiva è derivata da maxAge (tratto
     persistito) → NESSUN bump di save. Una cella è juvenile (age < maxAge ×
     matureFrac) e non si divide; da adulta (age ≥ soglia) si riproduce fino alla
     senescenza (#10). Completa il ciclo: nascita → juvenile → adulto → senescente. */
  isMature() { return this.age >= this.t.maxAge * CFG.life.matureFrac; }
  move(dt) {
    let ax = 0, az = 0;
    let panic = 1;
    let chaseBoost = 1;                        // issue #8: boost discesa del predatore
    const S = this.t.sense;
    if (this.isPred) {
      if (this.handle > 0) {
        // #9: pasto in elaborazione (handling time) — non insegue: pianerebbe
        // sulla preda ri-puntandoci a ogni tick. Vagola vicino al punto di
        // caccia (direzione corrente + rumore), come le prede senza stimoli.
        const h = this.heading + rand(-0.6, 0.6);
        ax = Math.cos(h); az = Math.sin(h);
      } else {
        // branchio: non la preda più vicina ma quella con score minimo (distanza
        // + vizini × predExpose): i margini del branco, non il centro
        this._tgt = pickPredTarget(this);
        if (this._tgt) {
          ax += this._tgt.x - this.x; az += this._tgt.z - this.z;
          // issue #8: vantaggio dell'alta quota nell'inseguimento — prey più in
          // basso del predatore = boost di velocità proporzionale al dislivello
          // (cap). Il predatore attacca in discesa, non in salita.
          const dh = heightAt(this.x, this.z) - heightAt(this._tgt.x, this._tgt.z);
          if (dh > 0) chaseBoost = 1 + Math.min(CFG.terrain.predChaseK * dh, CFG.terrain.predChaseCap);
        }
      }
      this._tgt = null;                        // NIT-11: non tenere viva una cellula distrutta
    } else if (this.isDec || this.isScav) {
      let best = Infinity;
      gridCarc.query(this.x, this.z, S, k => {
        if (k.eaten) return;
        if (this.isScav && k.life >= CFG.scavFresh) return;   // i necrofagi inseguono solo carcasse fresche
        const d = Math.hypot(k.x - this.x, k.z - this.z);
        if (d < best) { best = d; this._tgt = k; }
      });
      if (this._tgt && best < S) { ax = this._tgt.x - this.x; az = this._tgt.z - this.z; }
      this._tgt = null;                        // NIT-11: idem per carcasse mangiate/distrutte
      if (Math.hypot(ax, az) < 0.01) { ax = Math.cos(this.heading); az = Math.sin(this.heading); }
    } else {
      // cibo: attraction normalizzata; predatori: fuga con panic
      let fx = 0, fz = 0, fx2 = 0, fz2 = 0;
      gridFood.query(this.x, this.z, S, f => {
        if (f.eaten) return;
        const d = Math.hypot(f.x - this.x, f.z - this.z);
        if (d < S && d > 0.01) { fx += (f.x - this.x) / d; fz += (f.z - this.z) / d; }
      });
      const S2 = S + CFG.fleeSenseBonus;
      gridPred.query(this.x, this.z, S2, p => {
        if (p.dead) return;                    // mai fuggire da un predatore gia' morto
        const d = Math.hypot(p.x - this.x, p.z - this.z);
        if (d < S2 && d > 0.01) {
          fx2 -= (p.x - this.x) / d * CFG.fleeWeight; fz2 -= (p.z - this.z) / d * CFG.fleeWeight;
          panic = Math.max(panic, 1 + (1 - d / S2) * CFG.fleePanic);
        }
      });
      // branco: coesione/allineamento/separazione sul vicinato locale. Stessa
      // query spaziale del crowding (r = CFG.crowd.r) => una sola query per
      // preda e per tick; nbr (vizini + sé) lo riusano tick() (crowding) e
      // pickPredTarget (predatori che scelgono i margini). In panic il branco
      // si disperde: la fuga dal predatore prevale sul raggrupparsi.
      let gx = 0, gz = 0, hn = 0, cx = 0, cz = 0, hx = 0, hz = 0, sx = 0, sz = 0;
      gridPrey.query(this.x, this.z, CFG.crowd.r, p => {
        if (p === this || p.dead) return;
        const dx = p.x - this.x, dz = p.z - this.z;
        hn++; cx += dx; cz += dz;
        hx += Math.cos(p.heading); hz += Math.sin(p.heading);
        const d = Math.hypot(dx, dz);
        if (d < CFG.herd.sepR && d > 0.01) {   // separazione: spazio personale
          const w = (1 - d / CFG.herd.sepR) / d;
          sx -= dx * w; sz -= dz * w;
        }
      });
      this.nbr = hn + 1;
      if (hn > 0) {
        const mul = panic > 1 ? CFG.herd.scatter : 1;
        const inv = 1 / hn;
        const cd = Math.hypot(cx, cz);
        if (cd > 0.01) { gx += (cx * inv / cd) * CFG.herd.wCoh * mul; gz += (cz * inv / cd) * CFG.herd.wCoh * mul; }
        const hd = Math.hypot(hx, hz);
        if (hd > 0.01) { gx += (hx / hd) * CFG.herd.wAli * mul; gz += (hz / hd) * CFG.herd.wAli * mul; }
        const sd = Math.hypot(sx, sz);
        if (sd > 0.01) { gx += (sx / sd) * CFG.herd.wSep * mul; gz += (sz / sd) * CFG.herd.wSep * mul; }
      }
      ax = fx + fx2 * CFG.fleeBlend + gx; az = fz + fz2 * CFG.fleeBlend + gz;
      if (Math.hypot(ax, az) < 0.01) { ax = Math.cos(this.heading); az = Math.sin(this.heading); }
    }
    /* issue #8 — steering morbido sul relieve (non predatori). Preferenza
       valli: il gradiente di slopeAt (baseline valleyE) punta verso le
       pendenze basse — i branchi attraversano pianure e valichi, non i versati.
       Migrazione stagionale in quota (solo prede): gradiente di heightAt ×
       SEASONS[].migr × migrK — estate su, inverno giù. Pesi < cibo/fuga
       (~1.0): è una preferenza, non uno script (il branco resta padrone). */
    if (!this.isPred) {
      const T = CFG.terrain;
      const ve = T.valleyE;
      const sx = slopeAt(this.x + ve, this.z) - slopeAt(this.x - ve, this.z);
      const sz = slopeAt(this.x, this.z + ve) - slopeAt(this.x, this.z - ve);
      const sl = Math.hypot(sx, sz);
      if (sl > 1e-4) { ax -= (sx / sl) * T.valleyW; az -= (sz / sl) * T.valleyW; }
      const migr = SEASONS[ST.seasonIdx].migr || 0;
      if (migr && !this.isDec && !this.isScav) {
        const me = T.migrE;
        const mx = heightAt(this.x + me, this.z) - heightAt(this.x - me, this.z);
        const mz = heightAt(this.x, this.z + me) - heightAt(this.x, this.z - me);
        const ml = Math.hypot(mx, mz);
        if (ml > 1e-4) { ax += (mx / ml) * migr * T.migrK; az += (mz / ml) * migr * T.migrK; }
      }
    }
    // issue #11 — sete: sopra seekAt cerca il fiume più vicino (tutti i tipi):
    // steering soft verso il gradiente decrescente di riverDistAt (waterSeekDir,
    // guardia isFinite: fuori dalla zona d'influenza niente steering, vagolamento).
    // Peso come la preferenza valli: sotto cibo/fuga/branco (preferenza, non script).
    if (this.thirst >= CFG.water.seekAt) {
      const dir = waterSeekDir(this.x, this.z, CFG.water.seekE);
      if (dir) { ax += dir.x * CFG.water.seekW; az += dir.z * CFG.water.seekW; }
    }
    const wx = wxFx();
    if (wx.wind && ST.storm) { ax += Math.cos(ST.storm.wind) * wx.wind; az += Math.sin(ST.storm.wind) * wx.wind; }
    if (Math.abs(ax) + Math.abs(az) > 0.001) this.heading = Math.atan2(az, ax) + rand(-CFG.headingJitter, CFG.headingJitter);
    const season = SEASONS[ST.seasonIdx];
    // issue #8: la salita rallenta (slopeSpeedMul), la discesa del predatore
    // lo acelera (chaseBoost): il relieve entra nella velocità come gli altri mul.
    const spd = this.t.speed * season.speedMul * panic * chaseBoost *
      slopeSpeedMul(this.x, this.z, this.heading) *
      (this.isPred ? 1 : (this.energy < CFG.lowEnergySpeed ? CFG.lowEnergySpeedMul : 1)) *
      (this.inf > 0 ? CFG.disease.speedMul : 1) * wx.speed;
    let nx = this.x + Math.cos(this.heading) * spd * dt;
    let nz = this.z + Math.sin(this.heading) * spd * dt;
    if (Math.hypot(nx, nz) > WORLD * CFG.worldBounce) { nx = this.x; nz = this.z; this.heading += Math.PI * rand(0.7, 1.3); }
    else if (heightAt(nx, nz) < WATER_Y + 0.6 || nearRiver(nx, nz, 0.5) || slopeAt(nx, nz) > CFG.terrain.steep) {
      // Rimbalzo da acqua/fiumi/versati (issue #8): NON congelare la cellula.
      // L'attrazione (cibo oltre l'acqua, fuga) ri-punterebbe la stessa cella
      // bloccata a ogni tick
      // e la rotazione casuale verrebbe sovrascrita subito dopo: la cellula
      // vibra sul posto e muore di fame a pochi passi dal cibo (misurato: 44%
      // delle prede ferme sul nuovo terreno seedato). Si sceglie invece la
      // direzione APERTA più vicina a quella voluta — la cellula scivola lungo
      // l'ostacolo verso il proprio obiettivo. Se tutte chiuse: rotazione casuale.
      const step = spd * dt;
      let found = false;
      for (let i = 0; i < OPEN_OFFSETS.length; i++) {
        const h = this.heading + OPEN_OFFSETS[i] + rand(-0.12, 0.12);
        const tx = this.x + Math.cos(h) * step, tz = this.z + Math.sin(h) * step;
        if (heightAt(tx, tz) >= WATER_Y + 0.6 && !nearRiver(tx, tz, 0.5) && slopeAt(tx, tz) <= CFG.terrain.steep) {
          this.heading = h; nx = tx; nz = tz; found = true; break;
        }
      }
      if (!found) { nx = this.x; nz = this.z; this.heading += Math.PI * rand(0.6, 1.4); }
    }
    this.x = nx; this.z = nz;
  }
  tick(dt) {
    const season = SEASONS[ST.seasonIdx];
    this.move(dt);
    // crowding: densità locale di prede = competizione (vedi CFG.crowd). sopra la
    // soglia il decay cresce proporzionalmente all'eccesso, frenando l'overshoot.
    let crowd = 1;
    if (!this.isPred && !this.isDec && !this.isScav) {
      // nbr arriva da move() (stessa query del branco): un solo query per
      // preda e per tick, prima due (crowding qui + branco in move)
      const n = this.nbr;
      if (n > CFG.crowd.threshold) crowd = 1 + (n - CFG.crowd.threshold) * CFG.crowd.k;
      // feedback ecosistema: pascolo continuo — il branco abbassa la vitalità
      // della cella in cui si trova (veg.js); la cronaca legge gli attraversamenti
      grazeVeg(this.x, this.z, CFG.eco.graze * dt);
    }
    // issue #6: la resistenza costa — il decay è moltiplicato per (1 + res·resCost).
    // Da infetti, inoltre, il decay-extra (decayMul − 1) è ridotto dalla
    // resistenza (resSymptom): il resistente sopporta meno male l'infezione.
    // Senza focolai il tratto è sfavorito dal costo; dopo un'epidemia la
    // selezione lo premia → gara evolutiva malattia ↔ evoluzione.
    const resMul = this.inf > 0
      ? 1 + (CFG.disease.decayMul - 1) * (1 - this.t.res * CFG.disease.resSymptom)
      : 1;
    this.energy -= (this.isPred ? CFG.decayPred : this.isScav ? CFG.decayScav : this.isDec ? CFG.decayDec : CFG.decayPrey) * season.decayMul * wxFx().decay * resMul * (1 + this.t.res * CFG.disease.resCost) * crowd * dt;
    // Malattie (fase 4 — dinamica ambientale): contagio tra celle dello stesso tipo
    // entro il senso (le griglie separano già prey/pred: dec/scav non si infettano).
    // A fine infezione: guarigione se l'energia basta, altrimenti morte (carcassa
    // depositata dal loop in sim.js, come per la fame).
    if (this.inf > 0) {
      this.inf -= dt;
      const grid = this.isPred ? gridPred : gridPrey;
      grid.query(this.x, this.z, this.t.sense, n => {
        if (n === this || n.dead || n.inf > 0) return;
        // issue #6: il rischio conta la resistenza di chi RICEVE il contagio
        if (rng() < infectChanceFor(n.t.res) * dt) {
          n.inf = rand(CFG.disease.durMin, CFG.disease.durMax);
          pushFx('flash', { x: n.x, z: n.z, hue: 95 });
        }
      });
      if (this.inf <= 0) {
        this.inf = 0;
        if (this.energy < CFG.disease.recoverE) { this.dead = true; pushFx('flash', { x: this.x, z: this.z, hue: 95 }); }
      }
    }
    if (this.isScav) {
      // mangia la carcassa FRESca più vicina entro r+1 (nicchia: solo life < scavFresh;
      // le carcasse vecchie sono dei decompositori -> coesistenza)
      let best = null, bd = Infinity;
      gridCarc.query(this.x, this.z, this.r + 1.0, k => {
        if (k.eaten || k.life >= CFG.scavFresh) return;
        const d = Math.hypot(k.x - this.x, k.z - this.z);
        if (d < this.r + 1.0 && d < bd) { bd = d; best = k; }
      });
      if (best) {
        best.eaten = true;
        this.energy += CFG.carcassEnergy * this.t.eff;
        ST.mutations++;
        pushFx('flash', { x: best.x, z: best.z, hue: 50 });
        const i = carcasses.indexOf(best);
        if (i >= 0) carcasses.splice(i, 1);
        best.destroy();
      }
    } else if (this.isDec) {
      // mangia la carcassa più vicina entro r+1 (query su griglia)
      let best = null, bd = Infinity;
      gridCarc.query(this.x, this.z, this.r + 1.0, k => {
        if (k.eaten) return;
        const d = Math.hypot(k.x - this.x, k.z - this.z);
        if (d < this.r + 1.0 && d < bd) { bd = d; best = k; }
      });
      if (best) {
        best.eaten = true;
        this.energy += CFG.carcassEnergy * this.t.eff;
        ST.mutations++;
        pushFx('flash', { x: best.x, z: best.z, hue: 50 });
        const i = carcasses.indexOf(best);
        if (i >= 0) carcasses.splice(i, 1);
        best.destroy();
      }
    } else if (!this.isPred) {
      // mangia il nutriente più vicino entro r+0.7
      let best = null, bd = Infinity;
      gridFood.query(this.x, this.z, this.r + 0.7, f => {
        if (f.eaten) return;
        const d = Math.hypot(f.x - this.x, f.z - this.z);
        if (d < this.r + 0.7 && d < bd) { bd = d; best = f; }
      });
      if (best) {
        best.eaten = true;
        this.energy += CFG.foodEnergy * this.t.eff;
        const i = foodList.indexOf(best);
        if (i >= 0) foodList.splice(i, 1);
        best.destroy();
      }
    }
    if (this.isPred) {
      // cacca la preda più vicina entro r+rp — #9: bloccata durante l'elaborazione
      // del pasto precedente (handling time): la kill rate resta limitata anche a
      // prede fitte (risposta funzionale di Type II, stabilizzatore classico).
      if (this.handle <= 0) {
        let best = null, bd = Infinity;
        gridPrey.query(this.x, this.z, this.r + MAX_PREY_R, p => {
          if (p.dead) return;
          const d = Math.hypot(p.x - this.x, p.z - this.z);
          if (d < this.r + p.r && d < bd) { bd = d; best = p; }
        });
        if (best) {
          best.dead = true;
          this.energy += CFG.preyEnergy * this.t.eff;
          this.handle = CFG.predHandling;      // #9: pasto da elaborare prima di cacciare di nuovo
          ST.kills++;
          pushFx('flash', { x: best.x, z: best.z, hue: best.t.hue });
        }
      }
    }
    // Cap morbido: l'energia non supera mai la soglia di divisione; l'eccesso
    // (prede mangiate con divisione bloccata da cooldown/cap) viene sprecato,
    // altrimenti il predatore accumula centinaia di punti sopra il massimo.
    const splitBase = this.isPred ? CFG.predSplitEnergy : this.isScav ? CFG.scavSplit : this.isDec ? CFG.decSplit : CFG.splitEnergy;
    if (this.energy > splitBase) this.energy = splitBase;
    // Cooldown divisione + #9: countdown dell'elaborazione del pasto
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.handle > 0) this.handle -= dt;
    // Riproduzione stagionale: la soglia è modulata dalla fertilità della
    // stagione (CFG.life.repro). repro > 1 → soglia sotto il cap (boom, si
    // divide prima); repro < 1 → soglia sopra il cap (busta: l'energia si arma
    // al cap ma non basta a dividere). Il gate di maturità vive in divide().
    const reproMul = CFG.life.repro[ST.seasonIdx] || 1;
    if (this.energy >= splitBase / reproMul) this.divide();
    // issue #11 — sete: cresce al rate base modulato da stagione e meteo
    // (siccità/ondata accelerano, pioggia rallenta); entro drinkPad dalla
    // sponda beve e si azzera (le celle non possono entrare in acqua —
    // bevono dalla sponda, dove il rimbalzo le fa scorrere).
    this.thirst += dt * CFG.water.rate * CFG.water.season[ST.seasonIdx] *
      (ST.storm ? (CFG.water.wx[ST.storm.type] ?? 1) : 1);
    if (nearRiver(this.x, this.z, CFG.water.drinkPad)) this.thirst = 0;
    // #10: senescenza — l'età accumula a ogni tick; a maxAge morte naturale
    // (la carcassa la deposita il loop di cleanup di sim.js, come le altre
    // morti). Precedenza: senescenza (programmata) → disidratazione (#11) →
    // fame: la morte più "specificata" è quella che conta per il turnover
    // (ST.aged / ST.thirsty / ST.starved).
    this.age += dt;
    if (this.age >= this.t.maxAge) { this.dead = true; ST.aged++; pushFx('flash', { x: this.x, z: this.z, hue: this.t.hue }); }
    else if (this.thirst >= 1) { this.dead = true; ST.thirsty++; pushFx('flash', { x: this.x, z: this.z, hue: this.t.hue }); }
    else if (this.energy <= 0) { this.dead = true; ST.starved++; pushFx('flash', { x: this.x, z: this.z, hue: this.t.hue }); }
  }
  divide() {
    // Ciclo di vita: i juvenile non sono ancora riproduttivamente maturi — non
    // si dividono (conservano l'energia, che diventerà theirs da adulti). La
    // maturità è derivata da maxAge (persistito): nessun bump di save.
    if (!this.isMature()) return;
    const list = this.isPred ? predCells : this.isScav ? scavCells : this.isDec ? decCells : preyCells;
    const cap = this.isPred ? CFG.caps.pred : this.isScav ? CFG.caps.scav : this.isDec ? CFG.caps.dec : CFG.caps.prey;
    if (list.length >= cap) { this.energy *= 0.995; return; }
    // i predatori hanno un cooldown tra divisioni + handling time (#9): la
    // dinamica, non il cap, bilancia l'ecosistema
    if (this.isPred) {
      if (this.cooldown > 0) { this.energy *= 0.995; return; }
      this.cooldown = CFG.predCooldown;
    }
    this.energy /= 2;
    const mut = () => rand(-1, 1) * rand(0.05, 0.10);
    const child = new Cell(this.x + rand(-2, 2), this.z + rand(-2, 2), this.kind, {
      speed: clamp(this.t.speed * (1 + mut()), ...(this.isDec ? CFG.clamp.speed.dec : CFG.clamp.speed.other)),
      size: clamp(this.t.size * (1 + mut()), ...CFG.clamp.size),
      sense: clamp(this.t.sense * (1 + mut()), ...(this.isScav ? CFG.clamp.senseScav : CFG.clamp.sense)),
      eff: clamp(this.t.eff * (1 + mut()), ...CFG.clamp.eff),
      res: clamp(this.t.res * (1 + mut()), ...CFG.clamp.res),   // issue #6: eredità della resistenza
      maxAge: clamp(this.t.maxAge * (1 + mut()), ...CFG.clamp.maxAge),   // #10: eredità della longevità (il child nasce con age=0)
      hue: (this.t.hue + rand(-16, 16) + 360) % 360,
    });
    list.push(child);
    ST.mutations++;
    ST.generation++;
  }
  destroy() {
    // deregistrazione dalla griglia (MINOR-7): la cellula non deve più essere bersaglio
    if (this.isPred) gridPred.remove(this);
    else if (!this.isDec && !this.isScav) gridPrey.remove(this);
    this.dead = true;
  }
}

/* ---------- spawn / seed ---------- */
/* issue #8: nessun spawn su versati (spawnSlopeMax < soglia ostacolo steep):
   le celle non nascono impigliate sulle montagne — attraversano i valichi. */
export function spawnOnLand() {
  for (let i = 0; i < 40; i++) {
    const x = rand(-WORLD * 0.9, WORLD * 0.9), z = rand(-WORLD * 0.9, WORLD * 0.9);
    if (nearRiver(x, z, 15)) continue;
    if (heightAt(x, z) < WATER_Y + 1) continue;
    if (slopeAt(x, z) > CFG.terrain.spawnSlopeMax) continue;
    return { x, z };
  }
  // fallback: griglia di ricerca (stessa logica di spawnFoodOnLand)
  for (let x = -WORLD * 0.9; x <= WORLD * 0.9; x += 25) {
    for (let z = -WORLD * 0.9; z <= WORLD * 0.9; z += 25) {
      if (!nearRiver(x, z, 15) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
    }
  }
  return { x: 0, z: 0 };
}
/* Spawn ancorato al cibo: le immigrazioni (prede) appaiono accanto a un nutriente
   invece che in un punto casuale — così chi rientra mangia subito e la
   popolazione cresce davvero, invece di morire in una zona già pascolata (che
   tiene il respawn inchiodato al floor). Fallback a spawnOnLand se non c'è cibo. */
export function spawnNearFood() {
  if (foodList.length > 0) {
    const f = foodList[(rng() * foodList.length) | 0];
    // Validazione terra: l'offset ±10 può cadere in acqua (l'isola è ~87% mare e il
    // cibo si concentra lungo la costa) — una preda spawnata in acqua non esce, resta
    // impigliata e muore di fame (misurato: inWater 10/18 al floor, prey=18 stuck).
    // Riprova pochi offset; fallback alla posizione del cibo (che è su terra).
    for (let i = 0; i < 8; i++) {
      const x = f.x + rand(-10, 10), z = f.z + rand(-10, 10);
      if (!nearRiver(x, z, 2) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
    }
    return { x: f.x, z: f.z };
  }
  return spawnOnLand();
}
/* Cibo d'emergenza (Sfida issue #15): deposito di cibo ACCANTO a una cellula
   (il branco) — intervento mirato, diverso dalla pioggia casuale (comando
   'food' di host.js). Validazione terra come spawnNearFood: l'offset ±radius
   può cadere in acqua (ritenta; fallback la posizione della cellula, su terra). */
export function spawnNearCell(c, radius = 10) {
  for (let i = 0; i < 8; i++) {
    const x = c.x + rand(-radius, radius), z = c.z + rand(-radius, radius);
    if (!nearRiver(x, z, 2) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
  }
  return { x: c.x, z: c.z };
}
/* Risorse follow i biomi (fase 1 — ambiente procedurale): il cibo si concentra
   nelle zone umide (moistureAt, campo seedato in terrain.js). Bias SOFT:
   accettazione ∝ umidità con rapporto max 2:1 (0.5+0.5m) — il cibo segue i
   biomi ma non crea deserti alimentari (un bias 4:1 leave il 65% della terra
   senza cibo nel senso delle prede: al calare della densità le prede non
   foraggiano più e l'ecosistema collassa al floor di respawn). Dopo 30
   tentativi il bias è rilassato; fallback finale: griglia di ricerca (maiuscolo
   {x:0,z:0} potrebbe essere inondato → cibo inaccessibile che riempie il cap). */
/* Analizza un punto per lo spawn del cibo: { local, veg, score }. score =
   gap-filling (meno cibo locale = meglio) − umidità − vegetazione viva (bias
   vegFood: i nutrienti seguono la vegetazione — tra i gap vuoti si preferisce
   quello più verde). Più basso = migliore. Estratta ed esportata per i test
   (smoke 4h): il bias è misurabile a parità di punto (Δ score = vegFood × Δv,
   umidità e cibo locali invariati). */
export function foodSpotInfo(x, z) {
  let local = 0;
  gridFood.query(x, z, 45, f => { if (!f.eaten) local++; });
  const veg = vegVAt(x, z);
  return { local, veg, score: local - 2 * moistureAt(x, z) - CFG.eco.vegFood * veg };
}
export function spawnFoodOnLand() {
  /* Copertura uniforme (fix Allee): il cibo si deposita dove c'è MENO cibo
    (gap-filling), con un leggero tie-break verso le zone umide. Senza questo il
    overgrazing del boom delle prede "congela" deserti alimentari quando il cap
    blocca lo spawn: al calare della densità le prede non foraggiano più e il
    sistema resta inchiodato al floor di respawn (effetto Allee). Il bias di
    umidità resta ma come preferenza, non come filtro che crea deserti. */
  let best = null, bestScore = Infinity;
  for (let i = 0; i < 40; i++) {
    const x = rand(-WORLD * 0.9, WORLD * 0.9), z = rand(-WORLD * 0.9, WORLD * 0.9);
    if (nearRiver(x, z, 15)) continue;
    if (heightAt(x, z) < WATER_Y + 1) continue;
    if (slopeAt(x, z) > CFG.terrain.spawnSlopeMax) continue;   // issue #8: niente cibo su versati
    const s = foodSpotInfo(x, z);
    if (s.score < bestScore) { bestScore = s.score; best = { x, z }; }
    // L'early-exit resta solo sul gap IDEALE (vuoto + verde); nei mondi
    // pascolati si campiona l'intero budget di prove per il gap più vitalizzato.
    if (s.local === 0 && s.veg >= CFG.eco.overgrazedAt) break;
  }
  if (best) return best;
  // fallback deterministico: scansiona una griglia grossolana e prende il primo
  // punto valido (raro; la griglia trova terra se esiste)
  for (let x = -WORLD * 0.9; x <= WORLD * 0.9; x += 25) {
    for (let z = -WORLD * 0.9; z <= WORLD * 0.9; z += 25) {
      if (!nearRiver(x, z, 15) && heightAt(x, z) >= WATER_Y + 1 && slopeAt(x, z) <= CFG.terrain.spawnSlopeMax) return { x, z };
    }
  }
  return { x: 0, z: 0 };
}
let foodAcc = 0;
export function spawnFoodIfNeeded(dt) {
  foodAcc += CFG.foodPerSec * SEASONS[ST.seasonIdx].foodMul * wxFx().food * dt;
  // MAJOR-1: a cap pieno l'accumulatore non può crescere all'infinito,
  // altrimenti al rilascio (prede mangiate) esplode un burst di cibo in un tick
  if (foodList.length >= CFG.maxFood) { foodAcc = Math.min(foodAcc, 1); return; }
  while (foodAcc >= 1 && foodList.length < CFG.maxFood) {
    foodAcc--;
    const p = spawnFoodOnLand();
    foodList.push(new Food(p.x, p.z));
  }
}
export function clearWorld() {
  for (const c of preyCells) c.destroy();
  for (const c of predCells) c.destroy();
  for (const c of decCells) c.destroy();
  for (const c of scavCells) c.destroy();
  for (const f of foodList) f.destroy();
  for (const k of carcasses) k.destroy();
  preyCells.length = 0; predCells.length = 0; decCells.length = 0; scavCells.length = 0;
  foodList.length = 0; carcasses.length = 0;
  fxQueue.length = 0;                        // svuota gli eventi visivi in sospeso
  ST.generation = 0; ST.mutations = 0; ST.kills = 0; ST.starved = 0; ST.aged = 0; ST.thirsty = 0;
  ST.storms = 0; ST.fires = 0;
  popHistory.length = 0;
  foodAcc = 0;                               // riproducibilità: l'accumulatore cibo è
                                             // stato di modulo — senza azzerarlo, run multi-seed
                                             // nello stesso processo si contaminate (caos)
}
export function seed() {
  clearWorld();
  // #2: spawn iniziali sulla nuova scala (prey 140->250, food 600->1000):
  // il mondo parte gia' denso abbastanza da sostenere il cap piu' alto.
  for (let i = 0; i < 250; i++) { const p = spawnOnLand(); preyCells.push(new Cell(p.x, p.z, 'prey')); }
  for (let i = 0; i < 30; i++) { const p = spawnOnLand(); predCells.push(new Cell(p.x, p.z, 'pred')); }
  for (let i = 0; i < 40; i++) { const p = spawnOnLand(); decCells.push(new Cell(p.x, p.z, 'dec')); }
  for (let i = 0; i < 25; i++) { const p = spawnOnLand(); scavCells.push(new Cell(p.x, p.z, 'scav')); }
  for (let i = 0; i < 1000; i++) { const p = spawnOnLand(); foodList.push(new Food(p.x, p.z)); }
}

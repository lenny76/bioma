// Entità: nutrienti, carcasse, cellule (prede/predatori/decompositori), seed.
// Questo modulo è il MODEL: nessuna dipendenza three.js o di scene.js.
// Le meshes/il rendering vivono in views.js; il modello comunica gli eventi
// visivi (flash burst) tramite la coda fx.js.
import { WORLD, WATER_Y, CFG, SEASONS, rand, rng, TAU, clamp } from './config.js';
import { heightAt, nearRiver, nearPond, slopeAt } from './terrain.js';
import { gridPrey, gridPred, gridFood, gridCarc } from './grid.js';
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses, popHistory } from './state.js';
import { fxQueue, pushFx } from './fx.js';
import { grazeVeg, enrichVeg } from './veg.js';
import { wxFx, inStormCell, infectChanceFor, pickPredTarget, slopeSpeedMul, waterSeekDir, spawnOnLand, spawnFoodOnLand } from './entity-rules.js';
export { wxFx, inStormCell, infectChanceFor, pickPredTarget, slopeSpeedMul, waterSeekDir, spawnOnLand, spawnNearFood, spawnNearCell, foodSpotInfo, spawnFoodOnLand } from './entity-rules.js';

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

/* ---------- cellule ---------- */
/* offsets di direzione provati al rimbalzo da un ostacolo (radianti, in ordine
   di lontananza dalla direzione voluta: ±46°, ±92°, ±132°, 180°). La prima
   direzione aperta vince → la cellula scivola lungo l'ostacolo. */
const OPEN_OFFSETS = [0.8, -0.8, 1.6, -1.6, 2.3, -2.3, Math.PI];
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
    const explicit = !!traits && typeof traits === 'object' && Object.keys(traits).length > 0;
    this.t = traits || {};
    if (!this.t.speed) this.t = {
      speed: rand(...(this.isPred ? CFG.speed.pred : this.isScav ? CFG.speed.scav : this.isDec ? CFG.speed.dec : CFG.speed.prey)),
      size: rand(...(this.isScav ? CFG.size.scav : this.isDec ? CFG.size.dec : CFG.size.prey)),
      sense: rand(...(this.isScav ? CFG.sense.scav : this.isDec ? CFG.sense.dec : CFG.sense.prey)),
      eff: rand(0.8, 1.2),
      hue: this.isPred ? rand(330, 350) : this.isScav ? rand(15, 35) : this.isDec ? rand(40, 65) : rand(150, 200),
      res: rand(CFG.disease.resMin, CFG.disease.resMax),   // issue #6: alla nascita res leggera
      // tratti comportamentali: solo per nascite naturali (tratti espliciti/save
      // senza campo -> default 1, nessun costo ne' RNG extra)
      ...(explicit ? {} : {
        tim: (!this.isPred && !this.isDec && !this.isScav) ? rand(...CFG.behavior.range) : 1,
        herd: (!this.isPred && !this.isDec && !this.isScav) ? rand(...CFG.behavior.range) : 1,
        agg: this.isPred ? rand(...CFG.behavior.range) : 1,
        terr: this.isPred ? rand(...CFG.behavior.range) : 1,
      }),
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
    // tratti comportamentali (compat save vecchi / tratti espliciti: assenti -> 1)
    const bcl = CFG.behavior.clamp;
    for (const k of ['tim', 'herd', 'agg', 'terr']) {
      const v = Number(this.t[k]);
      this.t[k] = Number.isFinite(v) ? clamp(v, bcl[0], bcl[1]) : 1;
    }
    this.r = 1.4 * this.t.size;
    this.energy = this.isPred ? CFG.startEnergyPred : this.isScav ? CFG.startEnergyScav : this.isDec ? CFG.startEnergyDec : CFG.startEnergyPrey;
    this.dead = false;
    this.inf = 0;                           // secondi di infezione residui (0 = sano)
    this.cooldown = 0;
    this.handle = 0;                        // #9: secondi di elaborazione del pasto (handling time, transiente)
    this.age = 0;                           // #10: secondi vissuti (persistito; il child di divide() nasce fresh)
    this.thirst = 0;                        // #11: sete ∈ [0,1] (0 idratata, 1 letale; persistita, nasce idratata)
    this.stam = 1;                          // stamina di fuga (0..1): lo sprint la consuma, da fermi recupera
    this.dropT = 0;                         // #28: accumulatore deiezioni (transiente, deterministica, non persistita)
    this.lock = null;                       // predatore: bersaglio agganciato (inseguimento persistente, transiente)
    this.lockT = 0;                         // secondi residui di aggancio oltre il senso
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
        this.lock = null; this.lockT = 0;
        const h = this.heading + rand(-0.6, 0.6);
        ax = Math.cos(h); az = Math.sin(h);
      } else {
        // inseguimento persistente: se il bersaglio agganciato è ancora valido
        // e vicino (entro sense × lockRange) continua a seguirlo anche se esce
        // dal senso; dentro il senso il timer si rinfresca, fuori conta alla rovescia.
        const H = CFG.hunt;
        let tgt = null;
        if (this.lock) {
          if (this.lock.dead) { this.lock = null; this.lockT = 0; }
          else {
            const d = Math.hypot(this.lock.x - this.x, this.lock.z - this.z);
            if (d <= S * H.lockRange) {
              tgt = this.lock;
              if (d <= S) this.lockT = H.lockTime;
            } else { this.lock = null; this.lockT = 0; }
          }
        }
        if (!tgt) {
          // branchio: non la preda più vicina ma quella con score minimo (distanza
          // + vizini × predExpose): i margini del branco, non il centro
          tgt = pickPredTarget(this);
          if (tgt) { this.lock = tgt; this.lockT = H.lockTime; }
        }
        if (this.lock && this.lockT > 0) this.lockT -= dt;
        if (tgt) {
          ax += tgt.x - this.x; az += tgt.z - this.z;
          // aggressivita': leggero boost di inseguimento (sempre col target)
          chaseBoost = 1 + (this.t.agg - 1) * CFG.behavior.aggChase;
          // issue #8: vantaggio dell'alta quota nell'inseguimento — prey più in
          // basso del predatore = boost di velocità proporzionale al dislivello
          // (cap). Il predatore attacca in discesa, non in salita.
          const dh = heightAt(this.x, this.z) - heightAt(tgt.x, tgt.z);
          if (dh > 0) chaseBoost *= 1 + Math.min(CFG.terrain.predChaseK * dh, CFG.terrain.predChaseCap);
          // affondo finale: quando e' addosso alla preda allunga il passo
          const dT = Math.hypot(tgt.x - this.x, tgt.z - this.z);
          if (dT < H.lungeR) chaseBoost *= 1 + H.lungeBoost * (1 - dT / H.lungeR);
        }
      }
      // territorialita': repulsione morbida dai conspecifici vicini (spalma i
      // predatori sul territorio invece di sovrapporsi; una query per predatore)
      const terr = this.t.terr || 1;
      if (terr > 0.01) {
        const R = CFG.behavior.terrR;
        let tx = 0, tz = 0;
        gridPred.query(this.x, this.z, R, n => {
          if (n === this || n.dead) return;
          const dx = this.x - n.x, dz = this.z - n.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.01 && d < R) {
            const w = (1 - d / R) / d;
            tx += dx * w; tz += dz * w;
          }
        });
        if (Math.hypot(tx, tz) > 0.01) { ax += tx * CFG.behavior.terrW * terr; az += tz * CFG.behavior.terrW * terr; }
      }
    } else if (this.isDec || this.isScav) {
      let bestScore = Infinity, bestD = 0, tgt = null;
      gridCarc.query(this.x, this.z, S, k => {
        if (k.eaten) return;
        if (this.isScav && k.life >= CFG.scavFresh) return;   // i necrofagi inseguono solo carcasse fresche
        const d = Math.hypot(k.x - this.x, k.z - this.z);
        // selettivita': i necrofagi preferiscono la carcassa piu' fresca (life basso)
        const score = this.isScav ? d + k.life * CFG.omnivore.scavSelect : d;
        if (score < bestScore) { bestScore = score; bestD = d; tgt = k; }
      });
      if (tgt && bestD < S) { ax = tgt.x - this.x; az = tgt.z - this.z; }
      else if (this.isScav && this.energy < CFG.omnivore.scavFoodBelow) {
        // onnivoro di ripiego: solo se affamato, senza carcasse fresche cerca cibo vegetale
        let fb = null, fbd = Infinity;
        gridFood.query(this.x, this.z, S, f => {
          if (f.eaten) return;
          const d = Math.hypot(f.x - this.x, f.z - this.z);
          if (d < S && d < fbd) { fbd = d; fb = f; }
        });
        if (fb) { ax = fb.x - this.x; az = fb.z - this.z; }
      }
      if (Math.hypot(ax, az) < 0.01) { ax = Math.cos(this.heading); az = Math.sin(this.heading); }
    } else {
      // cibo: attraction normalizzata; predatori: fuga con panic
      let fx = 0, fz = 0, fx2 = 0, fz2 = 0;
      gridFood.query(this.x, this.z, S, f => {
        if (f.eaten) return;
        const d = Math.hypot(f.x - this.x, f.z - this.z);
        if (d < S && d > 0.01) { fx += (f.x - this.x) / d; fz += (f.z - this.z) / d; }
      });
      // timidezza: le prede timide notano i predatori prima e scattano piu' forte
      const tim = this.t.tim || 1;
      const S2 = S + CFG.fleeSenseBonus * tim;
      gridPred.query(this.x, this.z, S2, p => {
        if (p.dead) return;                    // mai fuggire da un predatore gia' morto
        const d = Math.hypot(p.x - this.x, p.z - this.z);
        if (d < S2 && d > 0.01) {
          fx2 -= (p.x - this.x) / d * CFG.fleeWeight; fz2 -= (p.z - this.z) / d * CFG.fleeWeight;
          panic = Math.max(panic, 1 + (1 - d / S2) * CFG.fleePanic * tim);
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
        // socialita': le prede con herd alto restano piu' coese (costo: crowding)
        const mul = (panic > 1 ? CFG.herd.scatter : 1) * (this.t.herd || 1);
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
      // stamina di fuga: scattare consuma energia e stanca; il panico effettivo
      // decade con la stamina residua, cosi' l'inseguimento ha un esito nel tempo
      const St = CFG.stamina;
      if (panic > 1.001) {
        const pn = clamp((panic - 1) / Math.max(1e-6, CFG.fleePanic * tim), 0, 1);
        this.stam = Math.max(0, this.stam - St.drain * (0.5 + 0.5 * pn) * dt);
        this.energy -= St.energyCost * (0.5 + 0.5 * pn) * dt;
      } else if (this.stam < 1) {
        this.stam = Math.min(1, this.stam + St.regen * dt);
      }
      if (this.stam < 1) panic = 1 + (panic - 1) * (St.minMul + (1 - St.minMul) * this.stam);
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
    // #22: effetti meteo localizzati alla posizione della cella (fuori dalla
    // cella temporalesca -> WX_CALM, zero allocazioni; eventi globali invariati)
    const wx = wxFx(this.x, this.z);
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
    // costo metabolico dei tratti comportamentali: timidezza per le prede,
    // aggressivita' per i predatori (a 1 = nessun costo, compat tratti espliciti)
    const behMul = this.isPred ? 1 + (this.t.agg - 1) * CFG.behavior.aggCost
      : (this.isDec || this.isScav) ? 1 : 1 + (this.t.tim - 1) * CFG.behavior.timCost;
    this.energy -= (this.isPred ? CFG.decayPred : this.isScav ? CFG.decayScav : this.isDec ? CFG.decayDec : CFG.decayPrey) * season.decayMul * wxFx(this.x, this.z).decay * resMul * (1 + this.t.res * CFG.disease.resCost) * behMul * crowd * dt;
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
          pushFx('flash', { x: n.x, z: n.z, hue: 95, kind: 'infect' });
        }
      });
      if (this.inf <= 0) {
        this.inf = 0;
        if (this.energy < CFG.disease.recoverE) { this.dead = true; pushFx('flash', { x: this.x, z: this.z, hue: 95, kind: 'death' }); }
      }
    }
    if (this.isScav) {
      // mangia la carcassa FRESca più vicina entro r+1 (nicchia: solo life < scavFresh;
      // le carcasse vecchie sono dei decompositori -> coesistenza)
      let best = null, bd = Infinity;
      gridCarc.query(this.x, this.z, this.r + 1.0, k => {
        if (k.eaten || k.life >= CFG.scavFresh) return;
        const d = Math.hypot(k.x - this.x, k.z - this.z);
        if (d >= this.r + 1.0) return;
        // stessa preferenza per la carcassa piu' fresca usata in move()
        const score = d + k.life * CFG.omnivore.scavSelect;
        if (score < bd) { bd = score; best = k; }
      });
      if (best) {
        best.eaten = true;
        this.energy += CFG.carcassEnergy * this.t.eff;
        ST.mutations++;
        pushFx('flash', { x: best.x, z: best.z, hue: 50 });
        const i = carcasses.indexOf(best);
        if (i >= 0) carcasses.splice(i, 1);
        best.destroy();
      } else if (this.energy < CFG.omnivore.scavFoodBelow) {
        // onnivoro di ripiego: solo se affamato mangia cibo vegetale
        // (resa inferiore: la carcassa resta la nicchia principale)
        let fb = null, fbd = Infinity;
        gridFood.query(this.x, this.z, this.r + 0.7, f => {
          if (f.eaten) return;
          const d = Math.hypot(f.x - this.x, f.z - this.z);
          if (d < this.r + 0.7 && d < fbd) { fbd = d; fb = f; }
        });
        if (fb) {
          fb.eaten = true;
          this.energy += CFG.omnivore.scavFoodEnergy * this.t.eff;
          const i = foodList.indexOf(fb);
          if (i >= 0) foodList.splice(i, 1);
          fb.destroy();
        }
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
      let killed = false;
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
          this.lock = null; this.lockT = 0;    // preda catturata: aggancio chiuso
          ST.kills++;
          killed = true;
          pushFx('flash', { x: best.x, z: best.z, hue: best.t.hue, kind: 'hunt' });
        }
      }
      // spazzino opportunista: un predatore affamato rosicchia una carcassa
      // (resa ridotta: predScavFrac). Nuova via trofica che ammortizza la fame.
      if (!killed && this.energy < CFG.lowEnergySpeed) {
        let carc = null, bcd = Infinity;
        gridCarc.query(this.x, this.z, this.r + 1.0, k => {
          if (k.eaten) return;
          const d = Math.hypot(k.x - this.x, k.z - this.z);
          if (d < this.r + 1.0 && d < bcd) { bcd = d; carc = k; }
        });
        if (carc) {
          carc.eaten = true;
          this.energy += CFG.carcassEnergy * CFG.omnivore.predScavFrac * this.t.eff;
          ST.mutations++;
          pushFx('flash', { x: carc.x, z: carc.z, hue: 50 });
          const i = carcasses.indexOf(carc);
          if (i >= 0) carcasses.splice(i, 1);
          carc.destroy();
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
    // #22: il moltiplicatore meteo della sete vale solo dentro la cella
    // temporalesca (per siccità/ondata o save vecchi senza x/z/r = globale).
    const wxWater = (ST.storm && inStormCell(this.x, this.z)) ? (CFG.water.wx[ST.storm.type] ?? 1) : 1;
    this.thirst += dt * CFG.water.rate * CFG.water.season[ST.seasonIdx] * wxWater;
    // bevono anche dagli stagni/paludi (issue #40): stessa banda di riva
    if (nearRiver(this.x, this.z, CFG.water.drinkPad) || nearPond(this.x, this.z, CFG.water.drinkPad)) this.thirst = 0;
    // #10: senescenza — l'età accumula a ogni tick; a maxAge morte naturale
    // (la carcassa la deposita il loop di cleanup di sim.js, come le altre
    // morti). Precedenza: senescenza (programmata) → disidratazione (#11) →
    // fame: la morte più "specificata" è quella che conta per il turnover
    // (ST.aged / ST.thirsty / ST.starved).
    this.age += dt;
    if (this.age >= this.t.maxAge) { this.dead = true; ST.aged++; pushFx('flash', { x: this.x, z: this.z, hue: this.t.hue, kind: 'death' }); }
    else if (this.thirst >= 1) { this.dead = true; ST.thirsty++; pushFx('flash', { x: this.x, z: this.z, hue: this.t.hue, kind: 'death' }); }
    else if (this.energy <= 0) { this.dead = true; ST.starved++; pushFx('flash', { x: this.x, z: this.z, hue: this.t.hue, kind: 'death' }); }
    // #28: deiezioni — evento visivo leggero a bassa frequenza deterministica
    // (6-12s per cella, sfasato dall'id: nessun rng()); solo animali vivi,
    // niente decompositori. Il cap in fx.js protegge comunque la coda.
    if (!this.isDec && !this.dead) {
      this.dropT += dt;
      const period = 6 + (this.id % 7);
      if (this.dropT >= period) {
        this.dropT -= period;
        pushFx('drop', { x: this.x, z: this.z, hue: this.t.hue });
      }
    }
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
    const bcl = CFG.behavior.clamp;
    const preyKind = !this.isPred && !this.isDec && !this.isScav;
    const child = new Cell(this.x + rand(-2, 2), this.z + rand(-2, 2), this.kind, {
      speed: clamp(this.t.speed * (1 + mut()), ...(this.isDec ? CFG.clamp.speed.dec : CFG.clamp.speed.other)),
      size: clamp(this.t.size * (1 + mut()), ...CFG.clamp.size),
      sense: clamp(this.t.sense * (1 + mut()), ...(this.isScav ? CFG.clamp.senseScav : CFG.clamp.sense)),
      eff: clamp(this.t.eff * (1 + mut()), ...CFG.clamp.eff),
      res: clamp(this.t.res * (1 + mut()), ...CFG.clamp.res),   // issue #6: eredità della resistenza
      maxAge: clamp(this.t.maxAge * (1 + mut()), ...CFG.clamp.maxAge),   // #10: eredità della longevità (il child nasce con age=0)
      // tratti comportamentali ereditati con mutazione (solo specie pertinenti)
      tim: preyKind ? clamp(this.t.tim * (1 + mut()), ...bcl) : 1,
      herd: preyKind ? clamp(this.t.herd * (1 + mut()), ...bcl) : 1,
      agg: this.isPred ? clamp(this.t.agg * (1 + mut()), ...bcl) : 1,
      terr: this.isPred ? clamp(this.t.terr * (1 + mut()), ...bcl) : 1,
      hue: (this.t.hue + rand(-16, 16) + 360) % 360,
    });
    list.push(child);
    // #28: evento di nascita nella coda fx (leggero, nessuna RNG extra)
    pushFx('birth', { x: child.x, z: child.z, hue: this.t.hue });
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

let foodAcc = 0;
export function spawnFoodIfNeeded(dt) {
  // memoria climatica: dopo la pioggia il suolo fertile produce piu' cibo,
  // dopo la siccita' meno (moltiplicatore limitato a [0.55, 1.45]).
  const climMul = clamp(1 + (ST.rainMem || 0) * CFG.climate.foodRain - (ST.droughtMem || 0) * CFG.climate.foodDrought, 0.55, 1.45);
  foodAcc += CFG.foodPerSec * SEASONS[ST.seasonIdx].foodMul * wxFx().food * climMul * dt;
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

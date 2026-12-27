// Persistenza su localStorage: save/load dello stato della simulazione.
// Questo modulo non importa three.js direttamente (solo le classi di entities).
import { ST, preyCells, predCells, decCells, scavCells, foodList, carcasses, popHistory } from './state.js';
import { Food, Carcass, clearWorld } from './entities.js';
import { setSeed, getSeed, setRngState, WATER_Y } from './config.js';
import { initTerrain, heightAt } from './terrain.js';
import { SAVE_VERSION, encodeSave, num, arr, okCellRecord, okPointRecord, cellFromRecord, stormCellFields } from './savefmt.js';

const KEY = 'bioma3d.save.v1';

function hasStorage() { try { return typeof localStorage !== 'undefined' && localStorage; } catch { return null; } }

export function hasSaved() {
  const ls = hasStorage();
  try { return !!(ls && ls.getItem(KEY)); } catch { return false; }
}

export function saveState() {
  const ls = hasStorage();
  if (!ls) return;
  try {
    // formato condiviso col server (js/savefmt.js); il client non persiste gli id
    // (li rigenera) e include la storia del grafico popHistory
    const data = encodeSave({ withIds: false, withPopHistory: true });
    ls.setItem(KEY, JSON.stringify(data));
  } catch { /* quota o storage non disponibile: ignora */ }
}

/* Ricostruisce il mondo dal salvataggio. Ritorna false se assente/corrotto, senza lanciare.
   MINOR-6: tutti i campi sono validati e normalizzati PRIMA di clearWorld, cosi' un save
   corrotto non tocca mai il mondo vivente. */
export function loadState() {
  const ls = hasStorage();
  if (!ls) return false;
  let d;
  try {
    const raw = ls.getItem(KEY);
    if (!raw) return false;
    d = JSON.parse(raw);
  } catch { return false; }
  if (!d || typeof d !== 'object' || !d.st || typeof d.st !== 'object') return false;
  // issue #8/#8bis/#8ter/#10/#11: save di una versione precedente (senza v o v<8) —
  // le posizioni divergerebbero dal terreno E le celle non hanno età/sete (restore a
  // age=0/thirst=0 = onde di morti senili/disidratazione sincronizzate): stesso scarto del server (nuovo mondo)
  if (d.v !== SAVE_VERSION) return false;
  const st = d.st;
  const n = {
    seed: (num(d.seed, 0) >>> 0) || 0,
    rngState: (typeof d.rngState === 'number' && isFinite(d.rngState)) ? (d.rngState | 0) : null,
    simT: num(st.simT, ST.simT),
    seasonIdx: Math.min(3, Math.max(0, (num(st.seasonIdx, 0) | 0))),   // clamp 0..3 (SEASONS)
    seasonBlend: Math.min(1, Math.max(0, num(st.seasonBlend, 1))),
    storms: num(st.storms, 0) | 0, fires: num(st.fires, 0) | 0, generation: num(st.generation, 0) | 0,
    mutations: num(st.mutations, 0) | 0, kills: num(st.kills, 0) | 0, starved: num(st.starved, 0) | 0,
    aged: num(st.aged, 0) | 0, thirsty: num(st.thirsty, 0) | 0,
    rainMem: Math.min(1, Math.max(0, num(st.rainMem, 0))), droughtMem: Math.min(1, Math.max(0, num(st.droughtMem, 0))),
    speed: num(st.speed, 1) > 0 ? num(st.speed, 1) : 1,
    // compat: save vecchi senza `type` -> tempesta; #22: x,z,r solo se validi
    // (save vecchi senza cella -> evento globale, nessun bump di versione)
    storm: (st.storm && isFinite(st.storm.t)) ? {
      type: typeof st.storm.type === 'string' ? st.storm.type : 'storm',
      t: +st.storm.t, dur: num(st.storm.dur, 20) || 20, wind: num(st.storm.wind, 0),
      ...(stormCellFields(st.storm) || {}),
    } : null,
    // meteo programmato (telegraph): compat di default — save senza wxNext -> null,
    // updateWeather riprogramma al tick successivo (nessun bump di versione del save)
    wxNext: (st.wxNext && isFinite(st.wxNext.at)) ? { at: +st.wxNext.at, type: typeof st.wxNext.type === 'string' ? st.wxNext.type : 'storm', soon: !!st.wxNext.soon } : null,
    prey: arr(d.prey).filter(okCellRecord), pred: arr(d.pred).filter(okCellRecord), dec: arr(d.dec).filter(okCellRecord),
    scav: arr(d.scav).filter(okCellRecord),
    food: arr(d.food).filter(okPointRecord),
    carc: arr(d.carc).filter(okPointRecord),   // carcass assente -> []
    popHistory: arr(d.popHistory).filter(v => typeof v === 'number' && isFinite(v)),
  };
  // --- da qui il save e' sano: si puo' toccare il mondo ---
  try {
    clearWorld();
    ST.followCell = null;          // MAJOR-3: la cellula seguita e' stata distrutta, niente camera fantasma
    if (n.seed) { setSeed(n.seed); ST.seed = getSeed(); initTerrain(getSeed()); }   // il mondo procedurale segue il seed del save
    ST.simT = n.simT; ST.seasonIdx = n.seasonIdx; ST.seasonBlend = n.seasonBlend;
    ST.storms = n.storms; ST.fires = n.fires; ST.generation = n.generation; ST.mutations = n.mutations;
    ST.kills = n.kills; ST.starved = n.starved; ST.aged = n.aged; ST.thirsty = n.thirsty; ST.speed = n.speed; ST.storm = n.storm;
    ST.wxNext = n.wxNext;
    ST.rainMem = n.rainMem; ST.droughtMem = n.droughtMem;
    const restore = (src, list) => {
      for (const c of src) {
        // energy/inf/heading/age/thirst con default difensivi e clamp: js/savefmt.js
        list.push(cellFromRecord(c));
      }
    };
    restore(n.prey, preyCells);
    restore(n.pred, predCells);
    restore(n.dec, decCells);
    restore(n.scav, scavCells);
    // issue #8 (rigenerazione terreno): un save vecchio può avere cibo/carcasse
    // dove il NUOVO mondo è acqua — irraggiungibili e peso morto nel cap: si
    // scartano. Le celle in acqua/versati si riparano da sole (move() le fa
    // scivolare fuori), nessun riposizionamento (e nessun RNG consumato).
    for (const f of n.food) if (heightAt(f.x, f.z) > WATER_Y + 0.3) foodList.push(new Food(f.x, f.z));
    for (const k of n.carc) {
      if (heightAt(k.x, k.z) <= WATER_Y + 0.3) continue;
      const c = new Carcass(k.x, k.z, isFinite(k.hue) ? k.hue : 40); c.life = num(k.life, 0); carcasses.push(c);
    }
    popHistory.push(...n.popHistory);
    // il flusso RNG va ripristinato DOPO la ricostruzione delle entita'
    // (le celle consumerebbero RNG): cosi' il prossimo rng() riprende
    // esattamente dal punto del salvataggio.
    if (n.rngState !== null) setRngState(n.rngState);
    return true;
  } catch { return false; }
}

// Cronaca del bioma: registro EFFIMERO degli eventi degni di nota (meteo,
// fuochi, epidemie, stagioni, estinzioni/ritorni) + id monotono per riconoscere
// le voci nuove lato client. Vive solo in memoria: non viene persistito su
// disco né in localStorage; in modalità rete viaggia nello snapshot (il server
// è autorevole, il client lo adotta con chronReplace). CHRON_CAP limita la
// memoria: le voci più vecchie vengono scartate.
import { ST } from './state.js';
import { SEASONS } from './config.js';

export const CHRON_CAP = 80;

let ring = [];
let nextId = 1;
let version = 0;                     // dirty tracking lato server (snapshot)
let arrived = false;                 // client di rete: primo payload cronaca arrivato

/* watch delle specie: registra le transizioni >0 -> 0 (estinzione, toast) e
   0 -> >0 (ritorno). Chiamato una volta per tick da sim(); i conteggi
   precedenti vivono qui (effimeri, non nel save). */
const SPECIES = [
  ['prey', 'Le prede si estinguono', 'Le prede tornano (immigrazione)'],
  ['pred', 'I predatori si estinguono', 'I predatori tornano (immigrazione)'],
  ['dec', 'I decompositori si estinguono', 'I decompositori tornano (immigrazione)'],
  ['scav', 'I necrofagi si estinguono', 'I necrofagi tornano (immigrazione)'],
];
const prev = { prey: -1, pred: -1, dec: -1, scav: -1 };

/* meteo: icona/testo di inizio e di fine per tipo (WX di CFG.weather.types) */
const WX = {
  storm:   ['⛈️', 'Tempesta in arrivo', 'La tempesta si placa'],
  rain:    ['🌧️', 'Pioggia battente', 'La pioggia termina'],
  drought: ['🏜️', 'Siccità in arrivo', 'La siccità finisce'],
  heat:    ['🌡️', 'Ondata di calore', "L'ondata di calore termina"],
};

export function chronLog(icon, text, major = false, pos = null) {
  const e = { id: nextId++, t: Math.round(ST.simT * 10) / 10, icon, text, major: major ? 1 : 0 };
  // posizione opzionale per eventi localizzati (fuoco/focolaio): solo se valida
  if (pos && typeof pos === 'object' && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
    e.x = pos.x; e.z = pos.z;
  }
  ring.push(e);
  if (ring.length > CHRON_CAP) ring.splice(0, ring.length - CHRON_CAP);
  version++;
}
export function chronAll() { return ring.slice(); }
export function chronVersion() { return version; }
// client di rete: adotta l'anello autoritativo del server
export function chronReplace(list) {
  ring = (Array.isArray(list) ? list : []).slice(-CHRON_CAP);
  arrived = true;
  version++;
}
// il primo payload di rete è STORIA (il ring del server può essere vecchio):
// la UI lo adotta senza toast; i payload successivi sono eventi live
export function chronArrived() { return arrived; }
export function chronReset() {
  ring = [];
  prev.prey = prev.pred = prev.dec = prev.scav = -1;
  version++;
}
export function chronSpecies(counts) {
  for (const [k, ext, back] of SPECIES) {
    const n = counts[k] | 0, p = prev[k];
    if (p > 0 && n === 0) chronLog('☠️', ext, true);
    else if (p === 0 && n > 0) chronLog('🌱', back);
    prev[k] = n;
  }
}

/* preannunzio (telegraph): negli ultimi secondi dell'evento programmato il
   cielo inizia a cambiare — una voce 🌘 nel registro (non major: nessun toast,
   è un annuncio, non un evento). Una volta per evento (flag `soon` in sim.js). */
const WX_SOON = {
  storm:   'Il cielo si scurisce: tempesta in arrivo',
  rain:    "L'aria si fa pesante: pioggia in arrivo",
  drought: "L'aria si asciuga: siccità in arrivo",
  heat:    "L'aria si scalda: ondata di calore in arrivo",
};

/* helper di logging chiamati da sim.js (il modulo resta puro: nessun view) */
export function chronSeason(idx) {
  const parts = String((SEASONS[idx] || SEASONS[0]).name || '').split(' ');
  const em = parts.shift() || '🌿';
  chronLog(em, 'Arriva ' + parts.join(' '));
}
export function chronWeatherStart(type) { const w = WX[type] || WX.storm; chronLog(w[0], w[1]); }
/* feedback ecosistema: attraversamento in discesa della soglia di vitalità
   (pascolo intensivo) — non major: è un trend, non un evento (niente toast). */
export function chronOvergrazed() { chronLog('🐾', "Pascolo intensivo: l'erba si rada attorno al branco"); }
export function chronWeatherSoon(type) { chronLog('🌘', WX_SOON[type] || WX_SOON.storm); }
export function chronWeatherEnd(type) { const w = WX[type] || WX.storm; chronLog('🌤️', w[2]); }
export function chronCascade(text) { chronLog('🌿', text); }
export function chronFireStart(x, z) { chronLog('🔥', 'Fuoco: disturbo localizzato in corso', true, { x, z }); }
export function chronFireEnd() { chronLog('🌫️', 'Il fuoco si spegne'); }
export function chronOutbreak(x, z) { chronLog('🦠', 'Focolaio epidemico: le prime celle infette', true, { x, z }); }
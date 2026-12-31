// Audio procedurale del client (Web Audio API, zero asset esterni/dipendenze).
// Modulo SOLO browser: il contesto nasce al primo gesto utente (mai al load —
// politiche autoplay) e ogni operazione è protetta da try/catch. I nodi sono
// persistenti; il loop aggiorna solo gain/frequenze (nessuna allocazione per
// frame) e riusa due buffer noise in loop per tutte le catene filtrate.
import { CFG, clamp } from './config.js';
import { ST } from './state.js';
import { camera, controls } from './scene.js';
import { nearestRiverDist } from './terrain.js';
import { chronAll, chronVersion } from './chronicle.js';

const LS_KEY = 'bioma3d.audio.v1';
const MASTER_VOL = 0.45;       // master basso: margine anti-clipping
const RIVER_CACHE_DT = 0.25;   // campione distanza fiume ~4Hz
const RIVER_MAX = 90;          // fiume udibile entro ~90u
const RIVER_NEAR = 15;         // fiume pieno vicino (~15u)
const FIRE_MAX = 150;          // crepitio udibile entro ~150u

let muted = false;
let inited = false;
let ctx = null;
let nodes = null;
let audioT = 0;

// ultimi target inviati ai parametri: evita di riscrivere l'automazione ogni frame
const mix = {
  wind: -1, windF: -1, rain: -1, river: -1, riverF: -1, fire: -1, firePan: 2,
  insect: -1, insectF: -1, rustle: -1,
  riverAcc: 0, riverDist: 1e9, crackleAcc: 0, cricketTimer: 0.4, birdTimer: 5,
};

// cronaca: ultimo id visto + versione (evita chronAll() a ogni frame) e reset mondo
let lastChronId = null;
let chronSeenVer = -1;
let prevSeed = null;
let prevSimT = NaN;

// Preferenza mute persistita (default: audio attivo, parte al primo gesto).
try { muted = localStorage.getItem(LS_KEY) === '1'; } catch {}

function updateSoundButton() {
  try {
    const btn = document.getElementById('btn-sound');
    if (!btn) return;
    btn.textContent = muted ? '🔇' : '🔊';
    btn.title = 'Audio (M)';
    btn.setAttribute('aria-label', muted ? 'Audio disattivato (M)' : 'Audio attivo (M)');
    btn.setAttribute('aria-pressed', muted ? 'false' : 'true');
  } catch {}
}

function persist() {
  try { localStorage.setItem(LS_KEY, muted ? '1' : '0'); } catch {}
}

// Fade morbido su un AudioParam: evita i click da variazione brusca di gain.
function fade(param, v, tau) {
  if (!ctx || !param) return;
  try {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setTargetAtTime(v, t, tau);
  } catch {
    try { param.value = v; } catch {}
  }
}

// Aggiorna un target solo se cambia in modo percepibile (override opzionale).
function approach(key, param, v, tau, eps = 0.01) {
  if (Math.abs(v - mix[key]) < eps) return;
  mix[key] = v;
  fade(param, v, tau);
}

function resumeCtx() {
  if (!ctx) return;
  try {
    const p = ctx.resume();
    if (p && p.catch) p.catch(() => {});
  } catch {}
}

function suspendCtx() {
  if (!ctx) return;
  try {
    if (ctx.state === 'running') {
      const p = ctx.suspend();
      if (p && p.catch) p.catch(() => {});
    }
  } catch {}
}

/* ---------- costruzione del grafo (una sola volta, lazy) ---------- */
function buildGraph() {
  const master = ctx.createGain();
  master.gain.value = MASTER_VOL;
  master.connect(ctx.destination);

  // buffer noise bianco riusato da tutte le catene (2s in loop, nessun seam percepibile)
  const sr = ctx.sampleRate || 44100;
  const len = Math.max(1, Math.floor(sr * 2));
  const buf = ctx.createBuffer(1, len, sr);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

  const mkSrc = () => {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start();
    return s;
  };
  const mkFilter = (type, freq, q) => {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    if (q != null) f.Q.value = q;
    return f;
  };
  const mkGain = (v = 0) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const mkOsc = (freq, type = 'sine') => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.start();
    return o;
  };
  // panner stereo opzionale: null = fallback mono (catena collegata diretta al master)
  const mkPan = () => {
    try {
      if (!ctx.createStereoPanner) return null;
      const p = ctx.createStereoPanner();
      p.pan.value = 0;
      return p;
    } catch { return null; }
  };

  // due sorgenti noise in loop: una per i suoni "d'aria" (vento/pioggia/fiume),
  // una per il fuoco (roar + crepitio) — ogni catena ha il proprio filtro.
  const srcAir = mkSrc();
  const srcFire = mkSrc();

  // VENTO: bandpass largo con LFO lento applicato in JS su gain/frequenza
  const windFilter = mkFilter('bandpass', 360, 0.55);
  const windGain = mkGain(0);
  srcAir.connect(windFilter);
  windFilter.connect(windGain);
  windGain.connect(master);

  // PIOGGIA: bandpass alto (hiss)
  const rainFilter = mkFilter('bandpass', 2600, 0.45);
  const rainGain = mkGain(0);
  srcAir.connect(rainFilter);
  rainFilter.connect(rainGain);
  rainGain.connect(master);

  // FIUME: bandpass medio tipo scorrimento
  const riverFilter = mkFilter('bandpass', 620, 0.8);
  const riverGain = mkGain(0);
  srcAir.connect(riverFilter);
  riverFilter.connect(riverGain);
  riverGain.connect(master);

  // FUOCO: roar filtrato in lowpass + crepitio in bandpass, entrambi sotto fireGain
  // (che porta distanza e ramp-in/out dell'evento); firePan porta il pan stereo
  // direzionale verso la posizione dell'evento rispetto alla camera
  const fireGain = mkGain(0);
  const firePan = mkPan();
  if (firePan) { fireGain.connect(firePan); firePan.connect(master); }
  else fireGain.connect(master);
  const fireLP = mkFilter('lowpass', 420, 0.7);
  const roarGain = mkGain(0.9);
  srcFire.connect(fireLP);
  fireLP.connect(roarGain);
  roarGain.connect(fireGain);
  const crackleBP = mkFilter('bandpass', 2300, 1.1);
  const crackleGain = mkGain(0);
  srcFire.connect(crackleBP);
  crackleBP.connect(crackleGain);
  crackleGain.connect(fireGain);

  // AMBIENTE: grillo notturno (oscillatore alto con impulsi in ampiezza),
  // uccello diurno (glissato tenue), click UI — tutti spenti a riposo (gain 0)
  const cricketOsc = mkOsc(4300);
  const cricketGain = mkGain(0);
  cricketOsc.connect(cricketGain);
  cricketGain.connect(master);

  const birdOsc = mkOsc(2400, 'triangle');
  const birdGain = mkGain(0);
  birdOsc.connect(birdGain);
  birdGain.connect(master);

  const clickOsc = mkOsc(700);
  const clickGain = mkGain(0);
  clickOsc.connect(clickGain);
  clickGain.connect(master);

  // INSETTI/CICALE (estate, diurno): noise in bandpass stretto con LFO lento
  // di ampiezza per il frinire; il gain di livello resta pilotato da approach()
  const insectFilter = mkFilter('bandpass', 4600, 3.5);
  const insectGain = mkGain(0);
  const insectMod = mkGain(1);
  const insectLfo = mkOsc(27);
  const insectDepth = mkGain(0.35);
  srcAir.connect(insectFilter);
  insectFilter.connect(insectGain);
  insectGain.connect(insectMod);
  insectMod.connect(master);
  insectLfo.connect(insectDepth);
  insectDepth.connect(insectMod.gain);

  // AUTUNNO: fruscio di foglie (noise filtrato, raffiche modulate in JS)
  const rustleFilter = mkFilter('bandpass', 1500, 0.5);
  const rustleGain = mkGain(0);
  srcAir.connect(rustleFilter);
  rustleFilter.connect(rustleGain);
  rustleGain.connect(master);

  // CUE EVENTI LOCALIZZATI: campanella a due toni (due oscillatori + due gain
  // separati per il ding-dong) sotto cuePan stereo; nodi creati una sola volta
  const cueOsc1 = mkOsc(740);
  const cueOsc2 = mkOsc(588);
  const cueG1 = mkGain(0);
  const cueG2 = mkGain(0);
  const cuePan = mkPan();
  cueOsc1.connect(cueG1);
  cueOsc2.connect(cueG2);
  if (cuePan) { cueG1.connect(cuePan); cueG2.connect(cuePan); cuePan.connect(master); }
  else { cueG1.connect(master); cueG2.connect(master); }

  nodes = {
    master, windFilter, windGain, rainFilter, rainGain, riverFilter, riverGain,
    fireGain, firePan, fireLP, roarGain, crackleBP, crackleGain,
    cricketOsc, cricketGain, birdOsc, birdGain, clickOsc, clickGain,
    insectFilter, insectGain, insectMod, insectLfo, insectDepth,
    rustleFilter, rustleGain,
    cueOsc1, cueOsc2, cueG1, cueG2, cuePan,
  };
}

function ensureContext() {
  if (ctx) return true;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    buildGraph();
    return true;
  } catch {
    try { if (ctx && ctx.close) ctx.close(); } catch {}
    ctx = null;
    nodes = null;
    return false;
  }
}

function unlock() {
  if (muted) return;                 // muto: non creare/riprendere nulla
  try {
    if (!ensureContext()) return;
    if (ctx.state === 'suspended' && !document.hidden) resumeCtx();
  } catch {}
}

/* ---------- eventi one-shot (allocazioni solo allo scatto, non per frame) ---------- */
function chirpCricket(level) {
  if (!ctx || !nodes) return;
  try {
    const g = nodes.cricketGain.gain;
    const f = nodes.cricketOsc.frequency;
    const t = ctx.currentTime + 0.02;
    const peak = clamp(0.06 * level, 0, 0.06);
    g.cancelScheduledValues(t);
    g.setValueAtTime(0, t);
    f.setValueAtTime(4100 + Math.random() * 700, t);
    // tre impulsi ravvicinati (~28ms l'uno): trillo discreto
    for (let i = 0; i < 3; i++) {
      const t0 = t + i * 0.06;
      g.linearRampToValueAtTime(peak, t0 + 0.012);
      g.linearRampToValueAtTime(0, t0 + 0.042);
    }
  } catch {}
}

function chirpBird(level) {
  if (!ctx || !nodes) return;
  try {
    const f = nodes.birdOsc.frequency;
    const g = nodes.birdGain.gain;
    const t = ctx.currentTime + 0.03;
    const f0 = 2100 + Math.random() * 900;
    const peak = clamp(0.025 * level, 0, 0.025);
    f.cancelScheduledValues(t);
    g.cancelScheduledValues(t);
    g.setValueAtTime(0, t);
    f.setValueAtTime(f0, t);
    f.exponentialRampToValueAtTime(f0 * 1.35, t + 0.07);
    f.exponentialRampToValueAtTime(f0 * 0.92, t + 0.16);
    g.linearRampToValueAtTime(peak, t + 0.025);
    g.linearRampToValueAtTime(0, t + 0.09);
    // seconda sillaba più breve
    const t2 = t + 0.16;
    f.setValueAtTime(f0 * 1.1, t2);
    f.exponentialRampToValueAtTime(f0 * 1.4, t2 + 0.06);
    f.exponentialRampToValueAtTime(f0, t2 + 0.13);
    g.setValueAtTime(0, t2);
    g.linearRampToValueAtTime(peak * 0.8, t2 + 0.02);
    g.linearRampToValueAtTime(0, t2 + 0.12);
  } catch {}
}

function triggerCrackle(intensity) {
  if (!ctx || !nodes) return;
  try {
    const g = nodes.crackleGain.gain;
    const t = ctx.currentTime;
    const peak = clamp((0.35 + Math.random() * 0.65) * (0.35 + 0.65 * intensity), 0.02, 1);
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(peak, t + 0.006);
    g.exponentialRampToValueAtTime(0.0001, t + 0.035 + Math.random() * 0.06);
  } catch {}
}

function playClick() {
  if (!ctx || !nodes || muted || ctx.state !== 'running') return;
  try {
    const t = ctx.currentTime;
    const g = nodes.clickGain.gain;
    const f = nodes.clickOsc.frequency;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(0.035, t + 0.004);
    g.exponentialRampToValueAtTime(0.0001, t + 0.06);
    f.cancelScheduledValues(t);
    f.setValueAtTime(740, t);
    f.exponentialRampToValueAtTime(420, t + 0.05);
  } catch {}
}

/* ---------- eventi localizzati (issue #19): pan stereo + cue one-shot ---------- */
// Pan [-1,1] dell'evento rispetto alla camera: proietta la direzione verso
// l'evento (in XZ) sul vettore destro della camera; fallback se matrixWorld
// non è disponibile o degenere (destra = (-fz, fx) da camera->controls.target).
function eventPan(ex, ez) {
  try {
    if (!camera || !camera.position) return 0;
    let rx = 0, rz = 0;
    try { if (camera.updateMatrixWorld) camera.updateMatrixWorld(); } catch {}
    const m = camera.matrixWorld && camera.matrixWorld.elements;
    if (m) { rx = m[0] || 0; rz = m[2] || 0; }
    let rl = Math.hypot(rx, rz);
    if (!(rl > 1e-6) && controls && controls.target) {
      let fx = controls.target.x - camera.position.x;
      let fz = controls.target.z - camera.position.z;
      const fl = Math.hypot(fx, fz);
      if (fl > 1e-6) { fx /= fl; fz /= fl; rx = -fz; rz = fx; rl = 1; }
    }
    if (!(rl > 1e-6)) return 0;
    const dx = ex - camera.position.x;
    const dz = ez - camera.position.z;
    const dl = Math.hypot(dx, dz);
    if (!(dl > 1e-6)) return 0;
    let p = (dx * rx + dz * rz) / (dl * rl);
    if (!Number.isFinite(p)) p = 0;
    return clamp(p, -1, 1);
  } catch { return 0; }
}

function scheduleCueTone(osc, gain, freq, t, peak) {
  try {
    const f = osc.frequency;
    const g = gain.gain;
    f.cancelScheduledValues(t);
    f.setValueAtTime(freq, t);
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(peak, t + 0.012);
    g.exponentialRampToValueAtTime(0.0001, t + 0.42);
  } catch {}
}

// Campanella a due toni (ding-dong) pannata verso l'evento; attenuazione di
// distanza coerente col fuoco (ascoltatore = controls.target). Zero allocazioni:
// oscillatori/gain/panner vivono nel grafo.
function triggerEventCue(icon, x, z) {
  if (!ctx || !nodes || muted || ctx.state !== 'running') return;
  try {
    const n = nodes;
    let att = 0;
    try {
      const d = Math.hypot(x - controls.target.x, z - controls.target.z);
      att = clamp(1 - d / FIRE_MAX, 0, 1);
    } catch { att = 0.5; }
    if (att <= 0.02) return;
    const t = ctx.currentTime + 0.03;
    if (n.cuePan && n.cuePan.pan) {
      const pp = n.cuePan.pan;
      pp.cancelScheduledValues(t);
      pp.setValueAtTime(eventPan(x, z), t);
    }
    const fire = icon === '🔥';
    const f1 = fire ? 740 : 560;         // frequenze leggermente diverse fuoco vs focolaio
    const f2 = fire ? 988 : 742;
    const peak = clamp(0.055 * att, 0.008, 0.055);
    scheduleCueTone(n.cueOsc1, n.cueG1, f1, t, peak);
    scheduleCueTone(n.cueOsc2, n.cueG2, f2, t + 0.17, peak * 0.85);
  } catch {}
}

// Osserva la cronaca: salta la storia al primo update e dopo un reset mondo,
// poi suona un cue per ogni nuova voce localizzata (🔥/🦠). Quando play=false
// (muto/sospeso/contesto non running) avanza solo lastChronId, senza suonare.
function syncChronicle(play) {
  try {
    const seed = ST.seed;
    const simT = ST.simT;
    const reset = (prevSeed !== null && seed !== prevSeed) ||
      (Number.isFinite(prevSimT) && Number.isFinite(simT) && simT < prevSimT - 1e-6);
    prevSeed = seed;
    prevSimT = simT;
    if (reset) {
      lastChronId = null;
      chronSeenVer = -1;
    }
    if (lastChronId === null) {
      const ring = chronAll();
      let maxId = 0;
      for (let i = 0; i < ring.length; i++) {
        const id = ring[i] && ring[i].id;
        if (Number.isFinite(id) && id > maxId) maxId = id;
      }
      lastChronId = maxId;
      chronSeenVer = chronVersion();
      return;
    }
    const ver = chronVersion();
    if (ver === chronSeenVer) return;
    chronSeenVer = ver;
    const ring = chronAll();
    for (let i = 0; i < ring.length; i++) {
      const e = ring[i];
      if (!e || !Number.isFinite(e.id) || e.id <= lastChronId) continue;
      lastChronId = e.id;
      if (!play) continue;
      if (e.icon !== '🔥' && e.icon !== '🦠') continue;
      if (!Number.isFinite(e.x) || !Number.isFinite(e.z)) continue;
      triggerEventCue(e.icon, e.x, e.z);
    }
  } catch {}
}

/* ---------- API pubblica ---------- */
export function initAudio() {
  if (inited) return;
  inited = true;
  updateSoundButton();
  try {
    // gesti che sbloccano il contesto (autoplay policy): mai al load
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) {
      addEventListener(ev, unlock, { passive: true, capture: true });
    }

    // bottone #btn-sound
    const btn = document.getElementById('btn-sound');
    if (btn) btn.addEventListener('click', () => toggleSound());

    // tasto M (ignora e.repeat e le scorciatoie con modificatori)
    addEventListener('keydown', e => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target && e.target.tagName;
      if (t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
      if (document.querySelector && document.querySelector('#overlay.show, #sfida.show')) return;
      if (e.code === 'KeyM') toggleSound();
    });

    // click soft sui bottoni della barra comandi (delegato, volume minimo)
    addEventListener('click', e => {
      if (muted) return;
      const target = e.target;
      const el = target && target.closest ? target.closest('#controls button') : null;
      if (el) playClick();
    }, true);

    // pagina nascosta: sospendi il contesto; al ritorno riprendi solo se non muto
    document.addEventListener('visibilitychange', () => {
      try {
        if (!ctx) return;
        if (document.hidden) suspendCtx();
        else if (!muted && ctx.state === 'suspended') resumeCtx();
      } catch {}
    });
  } catch {}
}

export function isMuted() {
  return muted;
}

export function toggleSound() {
  muted = !muted;
  persist();
  updateSoundButton();
  try {
    if (muted) {
      // silenzia e sospendi: niente CPU audio mentre è muto
      if (ctx && nodes) { try { nodes.master.gain.cancelScheduledValues(ctx.currentTime); nodes.master.gain.setValueAtTime(0, ctx.currentTime); } catch {} }
      suspendCtx();
    } else {
      if (!ensureContext()) return;
      resumeCtx();
      if (nodes) fade(nodes.master.gain, MASTER_VOL, 0.12);
    }
  } catch {}
}

// Chiamata una volta per frame dal loop principale (dopo updateFireVis).
export function updateAudio(dt) {
  if (!ctx || !nodes || muted || ctx.state !== 'running') {
    syncChronicle(false);               // segna la cronaca vista: niente arretrati al ritorno
    return;
  }
  try {
    const step = Math.min(0.1, Math.max(0, dt || 0));
    audioT += step;
    const t = audioT;
    const n = nodes;
    syncChronicle(true);                // cue one-shot per nuovi eventi localizzati

    // meteo corrente (stessa rampa di scene.js: ramp-in/out di 4s)
    const s = ST.storm;
    let sp = 0, wx = null;
    if (s) {
      sp = clamp(Math.min(s.t, s.dur - s.t) / 4, 0, 1);
      wx = CFG.weather.types[s.type] || CFG.weather.types.storm;
    }
    const dayK = 1 - ST.night;
    const season = ST.seasonIdx | 0;        // 0 primavera, 1 estate, 2 autunno, 3 inverno
    const winterK = season === 3;

    // VENTO: brezza leggera di giorno + rinforzo col meteo ventoso/tempesta;
    // in inverno più marcato (issue #29)
    const windStorm = wx ? clamp(wx.wind / 0.6, 0, 1) : 0;    // tempesta = riferimento
    const windLevel = clamp(0.05 + 0.10 * dayK + (winterK ? 0.14 : 0) + sp * windStorm * 0.5, 0, 0.7);
    const gust = 0.72 + 0.20 * Math.sin(t * 0.31) + 0.08 * Math.sin(t * 0.83 + 1.7);
    approach('wind', n.windGain.gain, windLevel * gust, 0.35);
    const wf = 260 + 520 * windLevel + 90 * Math.sin(t * 0.47 + 0.4);
    approach('windF', n.windFilter.frequency, wf, 0.4, 22);

    // PIOGGIA: solo se il tipo meteo ha rain > 0 (siccità/caldo = 0)
    const rainW = wx ? wx.rain : 0;
    const rainTarget = clamp(sp * rainW * 0.46 * (0.9 + 0.1 * Math.sin(t * 2.7)), 0, 0.46);
    approach('rain', n.rainGain.gain, rainTarget, 0.3, 0.01);

    // FIUME: distanza dal punto osservato (controls.target) campionata ~4Hz
    mix.riverAcc += step;
    if (mix.riverAcc >= RIVER_CACHE_DT) {
      mix.riverAcc = 0;
      try {
        const d = nearestRiverDist(controls.target.x, controls.target.z);
        mix.riverDist = Number.isFinite(d) ? d : 1e9;
      } catch { mix.riverDist = 1e9; }
    }
    const rd = mix.riverDist;
    let riverAtt = 0;
    if (rd < RIVER_MAX) {
      riverAtt = 1 - clamp((rd - RIVER_NEAR) / (RIVER_MAX - RIVER_NEAR), 0, 1);
      riverAtt = riverAtt * riverAtt * (3 - 2 * riverAtt);  // smoothstep
    }
    const riverMod = 0.86 + 0.14 * Math.sin(t * 1.3 + Math.sin(t * 0.4));
    approach('river', n.riverGain.gain, riverAtt * 0.38 * riverMod, 0.45, 0.008);
    approach('riverF', n.riverFilter.frequency, 560 + 140 * riverAtt + 60 * Math.sin(t * 1.1), 0.4, 15);

    // FUOCO: roar + crepitio attenuati dalla distanza di ST.fire da controls.target
    const f = ST.fire;
    let fireIntensity = 0;
    let fireTarget = 0;
    if (f) {
      const k = clamp(Math.min(f.t, f.dur - f.t) / 2, 0, 1);    // ramp-in/out
      const dx = f.x - controls.target.x;
      const dz = f.z - controls.target.z;
      const d = Math.hypot(dx, dz);
      const att = clamp(1 - d / FIRE_MAX, 0, 1);
      const pulse = 0.86 + 0.10 * Math.sin(t * 9.3) + 0.04 * Math.sin(t * 23.7);
      fireIntensity = k * att;
      fireTarget = fireIntensity * pulse * 0.5;
      if (n.firePan && n.firePan.pan) approach('firePan', n.firePan.pan, eventPan(f.x, f.z), 0.18, 0.02);
      if (fireIntensity > 0.02) {
        mix.crackleAcc -= step;
        if (mix.crackleAcc <= 0) {
          // ritmo ~4-14 burst/s in base all'intensità
          mix.crackleAcc = (0.06 + Math.random() * 0.14) / (0.35 + 0.65 * fireIntensity);
          triggerCrackle(fireIntensity);
        }
      }
    } else {
      mix.crackleAcc = 0;
      if (n.firePan && n.firePan.pan) approach('firePan', n.firePan.pan, 0, 0.18, 0.02);
    }
    approach('fire', n.fireGain.gain, fireTarget, 0.12, 0.015);

    // AMBIENTE STAGIONALE (issue #29): layer continui con approach per
    // transizioni morbide, attenuati da notte e tempesta (sp).
    // ESTATE: insetti/cicale diurni (cicale assenti di notte/in tempesta)
    const insectDay = clamp(1 - ST.night * 3, 0, 1);
    const insectLvl = season === 1 ? 0.04 * insectDay * (1 - sp * 0.9) : 0;
    const insectPulse = 0.78 + 0.22 * Math.sin(t * 1.7 + 0.6);
    approach('insect', n.insectGain.gain, insectLvl * insectPulse, 0.7, 0.004);
    approach('insectF', n.insectFilter.frequency, 4600 + 420 * Math.sin(t * 0.63), 0.5, 30);

    // AUTUNNO: fruscio/raffiche di foglie (notte/tempesta attenuate)
    const rustleDay = 0.25 + 0.75 * dayK;
    const rustleLvl = season === 2 ? 0.085 * rustleDay * (1 - sp * 0.75) : 0;
    const rustleGust = 0.62 + 0.26 * Math.sin(t * 0.53 + 0.7) + 0.12 * Math.sin(t * 1.37 + 2.1);
    approach('rustle', n.rustleGain.gain, clamp(rustleLvl * rustleGust, 0, 0.14), 0.55, 0.006);

    // GRILLI notturni discreti: pieni d'estate, ridotti/assenti nelle altre
    // stagioni e in tempesta
    const cricketSeason = season === 1 ? 1 : (winterK ? 0.3 : 0.75);
    const cricketLevel = clamp(ST.night * cricketSeason * (1 - sp * 0.85), 0, 1);
    mix.cricketTimer -= step;
    if (mix.cricketTimer <= 0) {
      mix.cricketTimer = 0.55 + Math.random() * 0.95;
      if (cricketLevel > 0.08) chirpCricket(cricketLevel);
    }

    // UCCELLI diurni: primavera più presenti e vivaci, estate/autunno
    // attenuati, inverno assenti; niente di notte/in tempesta
    mix.birdTimer -= step;
    if (mix.birdTimer <= 0) {
      const birdDay = clamp(1 - ST.night * 2.4, 0, 1);
      const birdSeason = season === 0 ? 1.15 : season === 1 ? 0.75 : season === 2 ? 0.55 : 0;
      mix.birdTimer = season === 0 ? 3 + Math.random() * 4.5 :
        winterK ? 12 + Math.random() * 12 : 6 + Math.random() * 10;
      if (birdSeason > 0 && birdDay > 0.25 && sp < 0.3) {
        if (Math.random() < birdDay * birdSeason) {
          chirpBird(season === 0 ? 0.8 + 0.4 * birdDay : 0.6 + 0.4 * birdDay);
        }
      }
    }
  } catch {}
}

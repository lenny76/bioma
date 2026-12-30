// Preset grafici Bassa/Media/Alta (issue #23) + degrado automatico FPS (issue #24).
// Browser-only: importa la scena e applica pixel ratio, ombre, bloom, TAA/FXAA e
// qualita' particelle/FX. La scelta manuale e' persistita in localStorage
// ('bioma3d.quality.v1'); il degrado automatico scende di un livello quando gli
// FPS restano sotto soglia per alcuni secondi e non risale mai da solo.
import * as sceneApi from './scene.js';
import { toast } from './ui-toast.js';
import { t, onLangChange } from './i18n.js';

const STORAGE_KEY = 'bioma3d.quality.v1';
const AUTO_KEY = 'bioma3d.quality.auto.v1';
const LEVEL_KEYS = ['low', 'medium', 'high'];
export const QUALITY_NAMES = ['Bassa', 'Media', 'Alta'];

// soglie degrado automatico (#24)
const LOW_FPS = 30;
const LOW_SECONDS = 5;
const COOLDOWN_SECONDS = 8;
const STARTUP_GRACE = 3;
const FPS_EMA_ALPHA = 0.05;

let current = 0;            // 0=bassa, 1=media, 2=alta
let inited = false;
let selectEl = null;
let autoEl = null;          // checkbox #quality-auto (degrado automatico on/off)
let autoEnabled = true;     // persistito in localStorage (AUTO_KEY)

// contatori auto-FPS
let emaFps = 0;
let lowAcc = 0;
let cooldown = 0;
let elapsed = 0;

/* ---------- persistenza / default ---------- */
function parseLevel(v) {
  if (typeof v === 'number' && Number.isFinite(v)) {
    const n = Math.round(v);
    return n < 0 ? 0 : n > 2 ? 2 : n;
  }
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (!s) return null;
    if (s === 'low' || s === '0') return 0;
    if (s === 'medium' || s === 'med' || s === '1') return 1;
    if (s === 'high' || s === '2') return 2;
    const n = Number(s);
    if (Number.isFinite(n)) return parseLevel(n);
  }
  return null;
}

function loadLevel() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw != null) {
      const lv = parseLevel(raw);
      if (lv != null) return lv;
    }
  } catch { /* localStorage non disponibile (privacy/file://) */ }
  return defaultLevel();
}

function saveLevel(level) {
  try { localStorage.setItem(STORAGE_KEY, LEVEL_KEYS[level]); } catch {}
}

function loadAuto() {
  try {
    const raw = localStorage.getItem(AUTO_KEY);
    if (raw === '0') return false;
    if (raw === '1') return true;
  } catch { /* localStorage non disponibile */ }
  return true;
}

function saveAuto() {
  try { localStorage.setItem(AUTO_KEY, autoEnabled ? '1' : '0'); } catch {}
}

/* Default: telefono/tablet (pointer coarse) -> bassa; schermo piccolo desktop ->
   media; desktop -> alta. */
function defaultLevel() {
  try {
    const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const w = (typeof innerWidth === 'number' ? innerWidth : 1920);
    const h = (typeof innerHeight === 'number' ? innerHeight : 1080);
    const small = Math.min(w, h) < 700;
    if (coarse) return 0;
    if (small) return 1;
    return 2;
  } catch {
    return 2;
  }
}

/* ---------- applicazione preset ---------- */
function refreshMaterials(scene) {
  if (!scene || typeof scene.traverse !== 'function') return;
  try {
    scene.traverse((o) => {
      const m = o && o.material;
      if (!m) return;
      if (Array.isArray(m)) {
        for (const one of m) if (one && one.needsUpdate !== undefined) one.needsUpdate = true;
      } else if (m.needsUpdate !== undefined) {
        m.needsUpdate = true;
      }
    });
  } catch { /* scena parziale: ignora */ }
}

function applyLevel(level) {
  const renderer = sceneApi.renderer;
  const camera = sceneApi.camera;
  const composer = sceneApi.composer;
  const bloomPass = sceneApi.bloomPass;
  const taaPass = sceneApi.taaPass;
  const sun = sceneApi.sun;
  const scene = sceneApi.scene;

  const w = (typeof innerWidth === 'number' && innerWidth > 0) ? innerWidth : 1280;
  const h = (typeof innerHeight === 'number' && innerHeight > 0) ? innerHeight : 720;

  // 1) pixel ratio: bassa 1, media <=1.5, alta <=2
  const dpr = (typeof devicePixelRatio === 'number' && devicePixelRatio > 0) ? devicePixelRatio : 1;
  const pr = level === 0 ? 1 : Math.min(dpr, level === 1 ? 1.5 : 2);
  if (renderer) {
    try {
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h);
    } catch {}
  }
  if (composer) {
    try {
      // EffectComposer cattura il pixelRatio alla costruzione: va aggiornato a mano,
      // altrimenti i render target restano alla risoluzione vecchia.
      if (typeof composer.setPixelRatio === 'function') composer.setPixelRatio(pr);
      composer.setSize(w, h);
    } catch {}
  }
  if (camera) {
    try {
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    } catch {}
  }

  // 2) ombre: spente in bassa; 1024 in media, 2048 in alta
  let needShadowRefresh = false;
  const wantShadow = level > 0;
  if (renderer && renderer.shadowMap) {
    const was = !!renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = wantShadow;
    if (was !== wantShadow) needShadowRefresh = true;
  }
  if (sun) {
    try {
      const prevCast = !!sun.castShadow;
      sun.castShadow = wantShadow;
      if (prevCast !== wantShadow) needShadowRefresh = true;
      if (wantShadow && sun.shadow) {
        const size = level === 2 ? 2048 : 1024;
        const ms = sun.shadow.mapSize;
        if (!ms || ms.x !== size || ms.y !== size) {
          if (ms) ms.set(size, size);
          // three ricrea la shadow map al prossimo render se map === null
          if (sun.shadow.map) {
            try { sun.shadow.map.dispose(); } catch {}
            sun.shadow.map = null;
          }
          if (sun.shadow.mapPass) sun.shadow.mapPass = null;
        }
      } else if (!wantShadow && sun.shadow) {
        // libera la VRAM della shadow map quando le ombre sono spente
        if (sun.shadow.map) {
          try { sun.shadow.map.dispose(); } catch {}
          sun.shadow.map = null;
        }
        if (sun.shadow.mapPass) sun.shadow.mapPass = null;
      }
    } catch {}
  }
  if (renderer && renderer.shadowMap) {
    try { renderer.shadowMap.needsUpdate = true; } catch {}
  }
  if (needShadowRefresh) refreshMaterials(scene);

  // 3) bloom: spento in bassa, piu' morbido in media
  if (bloomPass) {
    try {
      bloomPass.enabled = level > 0;
      if (level > 0) {
        bloomPass.strength = level === 1 ? 0.36 : 0.42;
        bloomPass.radius = 0.55;
        bloomPass.threshold = 0.85;
      }
    } catch {}
  }
  // applyDayNight() riscrive bloomPass.strength ogni frame: passa lo stesso
  // moltiplicatore del preset (0/0.86/1) se scene.js espone setBloomScale.
  try {
    if (typeof sceneApi.setBloomScale === 'function') {
      sceneApi.setBloomScale(level === 0 ? 0 : level === 1 ? 0.86 : 1);
    }
  } catch {}

  // 4) TAA temporale: spento in bassa (il pass resta attivo per ACES/grade/FXAA).
  // FXAA resta sempre acceso: 5 tap, utile sui bordi anche a qualita' bassa.
  if (taaPass) {
    try {
      if (typeof taaPass.setTemporal === 'function') taaPass.setTemporal(level > 0);
      if (typeof taaPass.setFxaa === 'function') taaPass.setFxaa(true);
    } catch {}
  }

  // 5) particelle/fx (pioggia, neve, braci...): il main esporta setFxQuality da scene.js;
  // chiamata difensiva perche' in dev parziale puo' non esserci ancora.
  try {
    if (typeof sceneApi.setFxQuality === 'function') sceneApi.setFxQuality(level);
  } catch {}
}

/* ---------- UI select ---------- */
function ensureSelect() {
  if (typeof document === 'undefined') return null;
  let sel = document.getElementById('quality-select');
  if (!sel) {
    sel = document.createElement('select');
    sel.id = 'quality-select';
    sel.className = 'quality-select';
    sel.setAttribute('aria-label', 'Qualità grafica');
    const host = document.getElementById('bottomrow') || document.getElementById('controls') || document.body;
    if (host) host.appendChild(sel);
  }
  // popola le opzioni solo se mancanti (il main puo' fornirle in index.html)
  try {
    const hasOpts = sel.querySelector && sel.querySelector('option');
    if (!hasOpts) {
      for (let i = 0; i < 3; i++) {
        const opt = document.createElement('option');
        opt.value = LEVEL_KEYS[i];
        opt.textContent = t('quality.' + LEVEL_KEYS[i]);
        sel.appendChild(opt);
      }
    }
  } catch {}
  return sel;
}

function syncSelect(auto) {
  if (!selectEl) return;
  try {
    selectEl.value = LEVEL_KEYS[current];
    const label = `${t('quality.label')}: ${t('quality.' + LEVEL_KEYS[current])}${auto ? ' ' + t('quality.auto') : ''}`;
    selectEl.title = label;
    selectEl.setAttribute('aria-label', label);
    if (auto) selectEl.dataset.auto = '1';
    else delete selectEl.dataset.auto;
  } catch {}
}
onLangChange(() => { syncSelect(!!(selectEl && selectEl.dataset.auto === '1')); });

function resetAutoCounters() {
  emaFps = 0;
  lowAcc = 0;
  cooldown = 0;
  elapsed = 0;
}

/* ---------- API pubblica ---------- */
export function getQuality() {
  return current;
}

export function isAutoQuality() {
  return autoEnabled;
}

// Attiva/disattiva il degrado automatico (issue #24): la scelta e' persistita.
export function setAutoQuality(on) {
  autoEnabled = !!on;
  saveAuto();
  if (autoEl) autoEl.checked = autoEnabled;
  resetAutoCounters();
  syncSelect(false);
  return autoEnabled;
}

// moltiplicatore per chi imposta bloomPass.strength ogni frame (es. applyDayNight):
// bassa 0 (bloom spento), media 0.86, alta 1.
export function getBloomScale() {
  return current === 0 ? 0 : current === 1 ? 0.86 : 1;
}

export function setQuality(level) {
  const lv = parseLevel(level);
  if (lv == null) return current;
  if (!inited) initQuality();
  current = lv;
  applyLevel(current);
  saveLevel(current);
  resetAutoCounters();
  syncSelect(false);
  return current;
}

export function initQuality() {
  if (inited) return current;
  inited = true;
  current = loadLevel();
  autoEnabled = loadAuto();
  selectEl = ensureSelect();
  if (selectEl) {
    try {
      if (selectEl.__biomaQualityWired) { /* listener gia' agganciato */ }
      else {
        selectEl.__biomaQualityWired = true;
        selectEl.addEventListener('change', () => {
          const lv = parseLevel(selectEl.value);
          if (lv != null) setQuality(lv);
        });
      }
    } catch {}
  }
  // checkbox "Auto": se manca nel DOM, l'automatismo resta attivo
  try {
    autoEl = typeof document !== 'undefined' ? document.getElementById('quality-auto') : null;
    if (autoEl) {
      if (!autoEl.__biomaQualityAutoWired) {
        autoEl.__biomaQualityAutoWired = true;
        autoEl.addEventListener('change', () => setAutoQuality(autoEl.checked));
      }
      autoEl.checked = autoEnabled;
    }
  } catch { autoEl = null; }
  applyLevel(current);
  resetAutoCounters();
  syncSelect(false);
  return current;
}

// Chiamata dal loop principale ogni frame con il dt REALE (non clampato) in secondi.
export function updateQuality(rawDt) {
  if (!inited) initQuality();
  // automatismo disattivato dall'utente: il preset scelto resta fisso
  if (!autoEnabled) return;
  // ignora dt non validi, tab nascosta / hitch lunghi (>1s) e primi frame
  if (!(rawDt > 0) || rawDt > 1) return;
  elapsed += rawDt;
  if (cooldown > 0) {
    cooldown -= rawDt;
    if (cooldown < 0) cooldown = 0;
  }
  const inst = 1 / rawDt;
  if (emaFps <= 0) emaFps = inst;
  else emaFps += (inst - emaFps) * FPS_EMA_ALPHA;

  // grazia iniziale: non degradare nei primi ~3s dall'avvio
  if (elapsed < STARTUP_GRACE) { lowAcc = 0; return; }

  if (emaFps < LOW_FPS) lowAcc += rawDt;
  else lowAcc = 0;

  if (lowAcc >= LOW_SECONDS && cooldown <= 0 && current > 0) {
    const next = current - 1;
    current = next;
    applyLevel(current);
    saveLevel(current);   // ricorda il livello ridotto anche al prossimo avvio
    lowAcc = 0;
    cooldown = COOLDOWN_SECONDS;
    emaFps = 0;           // rimisura da capo al nuovo livello
    syncSelect(true);
    try {
      toast(t('toast.autoQuality', { level: t('quality.' + LEVEL_KEYS[current]) }), 2600);
    } catch { /* #toast assente */ }
  }
}

// Sfida: metadati dei knob + builder HTML delle viste (setup, run, risultato).
// Funzioni pure sui dati passati dal controller (sfida.js): nessuno stato
// proprio, nessun listener — il DOM del pannello è renderizzato con innerHTML
// e la delega eventi vive in sfida.js.
import { SCENARIOS, scenarioById, isUnlocked, runHints } from './scenarios.js';

// Etichette per il giocatore dei tarabili (scenarios.js porta min/max/def/step).
export const KNOBS = {
  prey0:        { label: '🟢 Prede iniziali' },
  pred0:        { label: '🔴 Predatori iniziali' },
  dec0:         { label: '🟤 Decompositori iniziali' },
  scav0:        { label: '🟠 Necrofagi iniziali' },
  food0:        { label: '☄ Cibo iniziale' },
  food:         { label: '🌱 Cibo al secondo' },
  maxfood:      { label: '📦 Riserva di cibo max' },
  capPrey:      { label: '🧮 Cap delle prede' },
  immigrazione: { label: '🚶 Immigrazione' },
};
export const SPECIES_EMOJI = { prey: '🟢', pred: '🔴', dec: '🟤', scav: '🟠' };
export const fmtVal = (k, v) => (k === 'immigrazione' ? v.toFixed(1) : String(Math.round(v)));
export const knobLabel = k => (KNOBS[k] || { label: k }).label;

// Card scenario: difficoltà, descrizione, durata/specie/seed, pesi dei modificatori.
// Issue #16: card bloccate (🔒 — si sbloccano superando lo scenario precedente,
// isUnlocked) + badge del best armonia (★). Le card bloccate non sono
// selezionabili (guard in selectScenario/beginRun).
export function scenarioCard(s, i, game, progress) {
  const active = game && game.scenario.id === s.id;
  const unlocked = isUnlocked(s.id, progress.passed);
  const best = progress.best[s.id];
  const sp = s.specie.map(k => SPECIES_EMOJI[k]).join('');
  const m = s.modificatori;
  const bestBadge = best && Number.isFinite(best.totale)
    ? `<span class="sf-best" title="miglior armonia su questa run">★ ${best.totale}</span>` : '';
  const lock = unlocked ? '' :
    `<span class="sf-lock" title="Supera ${SCENARIOS[i - 1].name} (sopravvivenza) per sbloccare">🔒 Supera ${SCENARIOS[i - 1].name}</span>`;
  return `<button class="sf-card${active ? ' active' : ''}${unlocked ? '' : ' locked'}" data-id="${s.id}"${unlocked ? '' : ' aria-disabled="true"'}>
    <b>${s.name} <span class="sf-diff d${i}">${s.diff}</span>${bestBadge}</b>
    <span class="sf-desc">${s.desc}</span>
    <span class="sf-meta">${s.durata}s · ${sp} · seed #${s.seed}</span>
    <span class="sf-meta" title="pesi dei disturbanti: fuoco · epidemia · siccità">🔥×${m.fuoco} · 🦠×${m.epidemia} · 🌵×${m.siccita}</span>
    ${lock}
  </button>`;
}

// Slider di un tarabile: range visibile + default + badge del valore live.
export function slideHtml(k, t, v) {
  return `<div class="sf-slide">
    <div class="sf-slide-head"><span>${knobLabel(k)}</span><b>${fmtVal(k, v)}</b></div>
    <input type="range" data-k="${k}" min="${t.min}" max="${t.max}" step="${t.step}" value="${v}" aria-label="${knobLabel(k)}">
    <div class="sf-range-hint">${t.min} – ${t.max} · def ${t.def}</div>
  </div>`;
}

// Testo del "budget" live della taratura (lo stato di partenza risultante).
export function budgetText(c) {
  const parts = [];
  if ('prey0' in c) parts.push('🟢 ' + c.prey0);
  if ('pred0' in c) parts.push('🔴 ' + c.pred0);
  if ('dec0' in c) parts.push('🟤 ' + c.dec0);
  if ('scav0' in c) parts.push('🟠 ' + c.scav0);
  if ('food0' in c) parts.push('☄ init ' + c.food0);
  if ('food' in c) parts.push('🌱 ' + c.food + '/s');
  if ('maxfood' in c) parts.push('📦 ' + c.maxfood);
  if ('capPrey' in c) parts.push('🧮 ' + c.capPrey);
  if ('immigrazione' in c) parts.push('🚶 ×' + c.immigrazione.toFixed(1));
  return 'Stato di partenza: ' + parts.join(' · ');
}

export function viewSetup(game, progress, solo) {
  const s = game.scenario, cal = game.calibration;
  const slides = Object.entries(s.tarabili).map(([k, t]) => slideHtml(k, t, cal[k])).join('');
  // la taratura muta la CFG del client: con server la sim è remota/condivisa
  const note = solo ? '' :
    '<div class="sf-note">⚠ Con un server la simulazione è remota e condivisa: la taratura ' +
    'agisce solo nel browser. Gioca la Sfida in modalità solo (URL con <b>?solo=1</b>, ' +
    'hosting statico o server spento).</div>';
  return `<div class="sf-sec">Scegli lo scenario</div>
    <div class="sf-cards">${SCENARIOS.map((sc, i) => scenarioCard(sc, i, game, progress)).join('')}</div>
    <div class="sf-sec">Taratura — ${s.name}</div>
    <div class="sf-slides">${slides}</div>
    <div id="sfida-budget" class="sf-budget"></div>
    <div class="sf-actions"><button id="sf-start" class="sf-primary">▶ Inizia la run</button></div>
    ${note}`;
}

export function viewRunning(game, runT0, simT, paused, speed, immigrazione, popsHtml) {
  const s = game.scenario;
  const el = Math.min(s.durata, Math.max(0, Math.floor(simT - runT0)));
  const pct = Math.round((el / s.durata) * 100);
  const imm = immigrazione;
  return `<div class="sf-sec">Run in corso — ${s.name}</div>
    <div class="sf-progress"><b>${el}s</b> / ${s.durata}s</div>
    <div class="sf-bar"><i style="width:${pct}%"></i></div>
    <div class="sf-pops">${popsHtml}</div>
    <div class="sf-sec">Valvole live — intervieni sui disturbi</div>
    <div class="sf-slide">
      <div class="sf-slide-head"><span>🚶 Immigrazione</span><b id="sf-imm-badge">×${imm.toFixed(1)}</b></div>
      <input type="range" id="sf-imm" min="0" max="3" step="0.1" value="${imm}" aria-label="Immigrazione live">
      <div class="sf-range-hint">0 – 3 · moltiplicatore sui rate di respawn (si somma alla taratura)</div>
    </div>
    <div class="sf-actions">
      <button id="sf-cibo" class="sf-primary" title="Sgancia cibo vicino al branco (+60, fino alla riserva max)">☄ Cibo d'emergenza</button>
    </div>
    <div class="sf-sec">Ritmo</div>
    <div class="sf-actions">
      <button id="sf-pause-run">${paused ? '▶ Riprendi' : '⏸ Pausa'}</button>
      ${[0.5, 1, 2, 4].map(v => `<button class="sf-preset${speed === v ? ' active' : ''}" data-speed="${v}">${v}×</button>`).join('')}
    </div>
    <div class="sf-actions">
      <button id="sf-close-run" class="sf-primary">👁 Osserva il bioma</button>
      <button id="sf-abort" class="sf-danger">✕ Annulla la run</button>
    </div>
    <div class="sf-note">La run continua anche con questo pannello chiuso: l'HUD 🎯 in alto mostra
    armonia live, gauge, shocks e popolazioni (click per riaprire). Le valvole sono live:
    agiscono subito sulla sim (comandi host.js). <b>Spazio</b> pausa la simulazione e con
    essa il timer della run.</div>`;
}

export function viewEnded(game, progress, lastResult) {
  const s = game.scenario, sc = game.score, h = sc.harmony;
  const gate = sc.vivo
    ? '<div class="sf-gate ok">✓ Sopravvivenza superata</div>'
    : `<div class="sf-gate bad">✗ Sopravvivenza fallita — ${sc.motivo}</div>`;
  const metric = (name, v) => {
    const p = Math.round(v);
    return `<div class="sf-metric"><span>${name}</span><div class="sf-bar"><i style="width:${p}%"></i></div><b>${p}</b></div>`;
  };
  // Issue #16: badge record/sblocco + best della run + hints «cosa migliorare».
  const best = progress.best[s.id];
  const badges =
    (lastResult && lastResult.record ? '<span class="sf-record">🏆 Nuovo record!</span>' : '') +
    (lastResult && lastResult.unlockedId
      ? `<span class="sf-unlock">🔓 Sbloccato: ${scenarioById(lastResult.unlockedId).name}</span>` : '') +
    (best && Number.isFinite(best.totale)
      ? `<span class="sf-bestline">Record ${s.name}: ★ ${best.totale}</span>` : '');
  const hints = runHints(game);
  return `<div class="sf-sec">Risultato — ${s.name}</div>
    ${gate}
    ${badges}
    <div class="sf-score">Armonia <b>${Math.round(h.totale)}</b><span>/100</span></div>
    ${metric('Stabilità', h.stabilita)}
    ${metric('Rete viva', h.rete)}
    ${metric('Equilibrio trofico', h.equilibrio)}
    ${metric('Benessere', h.benessere)}
    ${hints.length ? `<div class="sf-sec">Cosa migliorare</div>
    <ul class="sf-hints">${hints.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}
    <div class="sf-actions">
      <button id="sf-retry" class="sf-primary">↺ Riprova — stessa taratura</button>
      <button id="sf-menu">🎯 Cambia scenario</button>
    </div>`;
}

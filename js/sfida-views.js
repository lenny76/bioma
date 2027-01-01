// Sfida: metadati dei knob + builder HTML delle viste (setup, run, risultato).
// Funzioni pure sui dati passati dal controller (sfida.js): nessuno stato
// proprio, nessun listener - il DOM del pannello è renderizzato con innerHTML
// e la delega eventi vive in sfida.js.
import { SCENARIOS, scenarioById, isUnlocked, runHints } from './scenarios.js';
import { t, tr } from './i18n.js';

// Etichette per il giocatore dei tarabili (scenarios.js porta min/max/def/step).
export const KNOBS = {
  prey0:        { label: 'Prede iniziali' },
  pred0:        { label: 'Predatori iniziali' },
  dec0:         { label: 'Decompositori iniziali' },
  scav0:        { label: 'Necrofagi iniziali' },
  food0:        { label: 'Cibo iniziale' },
  food:         { label: 'Cibo al secondo' },
  maxfood:      { label: 'Riserva di cibo max' },
  capPrey:      { label: 'Cap delle prede' },
  immigrazione: { label: 'Immigrazione' },
};
export const SPECIES_EMOJI = { prey: '🟢', pred: '🔴', dec: '🟤', scav: '🟠' };
export const fmtVal = (k, v) => (k === 'immigrazione' ? v.toFixed(1) : String(Math.round(v)));
export const knobLabel = k => (KNOBS[k] ? t('sfida.knob.' + k) : k);

export function scenarioCard(s, i, game, progress) {
  const active = game && game.scenario.id === s.id;
  const unlocked = isUnlocked(s.id, progress.passed);
  const best = progress.best[s.id];
  const sp = s.specie.map(k => SPECIES_EMOJI[k]).join('');
  const m = s.modificatori;
  const bestBadge = best && Number.isFinite(best.totale)
    ? `<span class="sf-best" title="${t('sfida.bestTitle')}">★ ${best.totale}</span>` : '';
  const lock = unlocked ? '' :
    `<span class="sf-lock" title="${t('sfida.lockTitle', { prev: SCENARIOS[i - 1].name })}">🔒 ${t('sfida.lock', { prev: SCENARIOS[i - 1].name })}</span>`;
  const diffKey = { Facile: 'facile', Medio: 'medio', Difficile: 'difficile' }[s.diff] || 'facile';
  return `<button class="sf-card${active ? ' active' : ''}${unlocked ? '' : ' locked'}" data-id="${s.id}"${unlocked ? '' : ' aria-disabled="true"'}>
    <b>${s.name} <span class="sf-diff d${i}">${t('sfida.diff.' + diffKey)}</span>${bestBadge}</b>
    <span class="sf-desc">${t('sfida.desc.' + s.id)}</span>
    <span class="sf-meta">${s.durata}s · ${sp} · seed #${s.seed}</span>
    <span class="sf-meta" title="${t('sfida.diffTitle')}">🔥×${m.fuoco} · 🦠×${m.epidemia} · ☀×${m.siccita}</span>
    ${lock}
  </button>`;
}

export function slideHtml(k, tt, v) {
  const label = knobLabel(k);
  return `<div class="sf-slide">
    <div class="sf-slide-head"><span>${label}</span><b>${fmtVal(k, v)}</b></div>
    <input type="range" data-k="${k}" min="${tt.min}" max="${tt.max}" step="${tt.step}" value="${v}" aria-label="${label}">
    <div class="sf-range-hint">${tt.min} - ${tt.max} · def ${tt.def}</div>
  </div>`;
}

export function budgetText(c) {
  const parts = [];
  if ('prey0' in c) parts.push('🟢 ' + c.prey0);
  if ('pred0' in c) parts.push('🔴 ' + c.pred0);
  if ('dec0' in c) parts.push('🟤 ' + c.dec0);
  if ('scav0' in c) parts.push('🟠 ' + c.scav0);
  if ('food0' in c) parts.push('🌱 ' + c.food0);
  if ('food' in c) parts.push('🌱 ' + c.food + '/s');
  if ('maxfood' in c) parts.push('🌱 ' + c.maxfood);
  if ('capPrey' in c) parts.push('🟢 ' + c.capPrey);
  if ('immigrazione' in c) parts.push('🚶 ×' + c.immigrazione.toFixed(1));
  return t('sfida.budget', { parts: parts.join(' · ') });
}

export function viewSetup(game, progress, solo) {
  const s = game.scenario, cal = game.calibration;
  const slides = Object.entries(s.tarabili).map(([k, tt]) => slideHtml(k, tt, cal[k])).join('');
  const note = solo ? '' : '<div class="sf-note">⚠ ' + t('sfida.noteSrv') + '</div>';
  return `<div class="sf-sec">${t('sfida.choose')}</div>
    <div class="sf-cards">${SCENARIOS.map((sc, i) => scenarioCard(sc, i, game, progress)).join('')}</div>
    <div class="sf-sec">${t('sfida.tune', { name: s.name })}</div>
    <div class="sf-slides">${slides}</div>
    <div id="sfida-budget" class="sf-budget"></div>
    <div class="sf-actions"><button id="sf-start" class="sf-primary">▶ ${t('sfida.start')}</button></div>
    ${note}`;
}

export function viewRunning(game, runT0, simT, paused, speed, immigrazione, popsHtml) {
  const s = game.scenario;
  const el = Math.min(s.durata, Math.max(0, Math.floor(simT - runT0)));
  const pct = Math.round((el / s.durata) * 100);
  const imm = immigrazione;
  return `<div class="sf-sec">${t('sfida.run', { name: s.name })}</div>
    <div class="sf-progress"><b>${el}s</b> / ${s.durata}s</div>
    <div class="sf-bar"><i style="width:${pct}%"></i></div>
    <div class="sf-pops">${popsHtml}</div>
    <div class="sf-sec">${t('sfida.valves')}</div>
    <div class="sf-slide">
      <div class="sf-slide-head"><span>🚶 ${t('sfida.imm')}</span><b id="sf-imm-badge">×${imm.toFixed(1)}</b></div>
      <input type="range" id="sf-imm" min="0" max="3" step="0.1" value="${imm}" aria-label="${t('sfida.imm')}">
      <div class="sf-range-hint">${t('sfida.immHint')}</div>
    </div>
    <div class="sf-actions">
      <button id="sf-cibo" class="sf-primary" title="${t('sfida.emergencyFoodTitle')}">☄ ${t('sfida.emergencyFood')}</button>
    </div>
    <div class="sf-sec">${t('sfida.rhythm')}</div>
    <div class="sf-actions">
      <button id="sf-pause-run">${paused ? '▶ ' + t('sfida.resume') : '⏸ ' + t('sfida.pause')}</button>
      ${[0.5, 1, 2, 4].map(v => `<button class="sf-preset${speed === v ? ' active' : ''}" data-speed="${v}">${v}×</button>`).join('')}
    </div>
    <div class="sf-actions">
      <button id="sf-close-run" class="sf-primary">🔭 ${t('sfida.observe')}</button>
      <button id="sf-abort" class="sf-danger">✕ ${t('sfida.abort')}</button>
    </div>
    <div class="sf-note">${t('sfida.continueNote')}</div>`;
}

export function viewEnded(game, progress, lastResult) {
  const s = game.scenario, sc = game.score, h = sc.harmony;
  const gate = sc.vivo
    ? `<div class="sf-gate ok">✓ ${t('sfida.gateOk')}</div>`
    : `<div class="sf-gate bad">✕ ${t('sfida.gateBad', { reason: tr(sc.motivo) })}</div>`;
  const metric = (name, v) => {
    const p = Math.round(v);
    return `<div class="sf-metric"><span>${name}</span><div class="sf-bar"><i style="width:${p}%"></i></div><b>${p}</b></div>`;
  };
  const best = progress.best[s.id];
  const badges =
    (lastResult && lastResult.record ? `<span class="sf-record">🏆 ${t('sfida.record')}</span>` : '') +
    (lastResult && lastResult.unlockedId
      ? `<span class="sf-unlock">🔓 ${t('sfida.unlocked', { name: scenarioById(lastResult.unlockedId).name })}</span>` : '') +
    (best && Number.isFinite(best.totale)
      ? `<span class="sf-bestline">${t('sfida.recordLine', { name: s.name, v: best.totale })}</span>` : '');
  const hints = runHints(game);
  return `<div class="sf-sec">${t('sfida.result', { name: s.name })}</div>
    ${gate}
    ${badges}
    <div class="sf-score">${t('sfida.harmony')} <b>${Math.round(h.totale)}</b><span>/100</span></div>
    ${metric(t('sfida.stability'), h.stabilita)}
    ${metric(t('sfida.web'), h.rete)}
    ${metric(t('sfida.trophic'), h.equilibrio)}
    ${metric(t('sfida.welfare'), h.benessere)}
    ${hints.length ? `<div class="sf-sec">${t('sfida.improve')}</div>
    <ul class="sf-hints">${hints.map(x => `<li>${tr(x)}</li>`).join('')}</ul>` : ''}
    <div class="sf-actions">
      <button id="sf-retry" class="sf-primary">↻ ${t('sfida.retry')}</button>
      <button id="sf-menu">☰ ${t('sfida.change')}</button>
    </div>`;
}

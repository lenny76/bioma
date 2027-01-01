// Test headless delle traduzioni IT/EN (issue #47): i18n.js e' browser-only ma
// le funzioni pure di traduzione (tr/translateChronicle/setLang senza DOM) girano
// anche in Node. Copre motivi del gate (harmony.js), hint Sfida (scenarios.js),
// cronaca (chronicle.js) e ripristino IT.
import { ok } from './harness.mjs';
import { assert, imp } from './env.mjs';

console.log('i18n.js (traduzioni EN di Sfida, cronaca e corso lingua)');
const i18n = await imp('js/i18n.js');
const sc = await imp('js/scenarios.js');

const base = (sid, over = {}) => {
  const s = sc.scenarioById(sid);
  const g = sc.createGame(sid);
  g.calibration = { ...sc.defaultCalibration(s), ...(over.cal || {}) };
  g.samples = over.samples || [
    { t: 0, prey: 100, pred: 16, dec: 40, scav: 25, starved: 0, thirsty: 0 },
    { t: 10, prey: 100, pred: 16, dec: 40, scav: 25, starved: 0, thirsty: 0 },
  ];
  g.score = {
    vivo: true, motivo: null,
    harmony: { totale: 90, stabilita: 100, rete: 100, equilibrio: 100, benessere: 100 },
    ...(over.score || {}),
  };
  if (over.harmony) g.score.harmony = { ...g.score.harmony, ...over.harmony };
  return g;
};
const IT_WORDS = /\b(prede|predatori|necrofagi|decompositori|abbassa|alza|Troppa|Rete|taratura|oscillanti|sopravvivenza|storico vuoto|estinti)\b/i;

ok('i18n: setLang en/it funziona anche senza DOM e tr resta invariato in IT', () => {
  assert.strictEqual(i18n.getLang(), 'it');
  const it = i18n.tr('prede sotto 10');
  assert.strictEqual(it, 'prede sotto 10', 'default IT invariato');
  assert.strictEqual(i18n.setLang('en'), 'en');
  assert.strictEqual(i18n.getLang(), 'en');
  assert.strictEqual(i18n.setLang('it'), 'it');
  assert.strictEqual(i18n.getLang(), 'it');
});

ok('i18n: motivi del gate Sfida tradotti in EN (e ripristinati in IT)', () => {
  i18n.setLang('en');
  const map = {
    'storico vuoto': 'empty history',
    'prede sotto 10': 'prey below 10',
    'predatori estinti': 'predators extinct',
    'necrofagi estinti': 'scavengers extinct',
    'picco prede sotto 40': 'prey peak below 40',
  };
  for (const [it, en] of Object.entries(map)) {
    assert.strictEqual(i18n.tr(it), en, it);
    assert.strictEqual(i18n.translateChronicle(it), en, it + ' (chronicle)');
  }
  i18n.setLang('it');
  for (const it of Object.keys(map)) assert.strictEqual(i18n.tr(it), it, 'ripristino IT: ' + it);
});

ok('i18n: hint Sfida (tutti i rami di runHints) tradotti senza residui IT', () => {
  const gEmpty = base('prativa'); gEmpty.samples = [];
  const blood = base('tempesta'); blood.score.vivo = false; blood.score.motivo = 'prede sotto 10';
  const gPred = base('tempesta'); gPred.score.vivo = false; gPred.score.motivo = 'predatori estinti';
  const gScav = base('tempesta'); gScav.score.vivo = false; gScav.score.motivo = 'necrofagi estinti';
  const gPeak = base('tempesta'); gPeak.score.vivo = false; gPeak.score.motivo = 'picco prede sotto 40';
  const gUnk = base('tempesta'); gUnk.score.vivo = false; gUnk.score.motivo = 'storico vuoto';
  const gHunger = base('tempesta', {
    samples: [
      { t: 0, prey: 100, pred: 16, dec: 40, scav: 25, starved: 0, thirsty: 0 },
      { t: 10, prey: 100, pred: 16, dec: 40, scav: 25, starved: 50, thirsty: 0 },
    ],
    harmony: { totale: 50, benessere: 0 },
  });
  const gThirst = base('tempesta', {
    samples: [
      { t: 0, prey: 100, pred: 16, dec: 40, scav: 25, starved: 0, thirsty: 0 },
      { t: 10, prey: 100, pred: 16, dec: 40, scav: 25, starved: 0, thirsty: 50 },
    ],
    harmony: { totale: 50, benessere: 0 },
  });
  const gCap = base('bosco', {
    samples: [
      { t: 0, prey: 2000, pred: 16, dec: 40, scav: 0 },
      { t: 10, prey: 2000, pred: 16, dec: 40, scav: 0 },
    ],
    harmony: { totale: 50, equilibrio: 0 },
  });
  const gHigh = base('bosco', {
    samples: [
      { t: 0, prey: 100, pred: 140, dec: 40, scav: 0 },
      { t: 10, prey: 100, pred: 140, dec: 40, scav: 0 },
    ],
    harmony: { totale: 50, equilibrio: 0 },
  });
  const gLow = base('bosco', {
    samples: [
      { t: 0, prey: 1900, pred: 1, dec: 40, scav: 0 },
      { t: 10, prey: 1900, pred: 1, dec: 40, scav: 0 },
    ],
    harmony: { totale: 50, equilibrio: 0 },
  });
  const gOsc = base('bosco', {
    samples: [
      { t: 0, prey: 200, pred: 16, dec: 40, scav: 0 },
      { t: 10, prey: 800, pred: 16, dec: 40, scav: 0 },
      { t: 20, prey: 100, pred: 16, dec: 40, scav: 0 },
    ],
    harmony: { totale: 50, stabilita: 0 },
  });
  const gWeb = base('tempesta', {
    samples: [
      { t: 0, prey: 100, pred: 16, dec: 0, scav: 0 },
      { t: 10, prey: 100, pred: 16, dec: 0, scav: 25 },
    ],
    harmony: { totale: 50, rete: 0 },
  });
  const gWeb2 = base('tempesta', { harmony: { totale: 50, rete: 0 } });
  const gPraise = base('tempesta');
  const gGeneric = base('tempesta', { harmony: { totale: 50 } });
  const cases = [
    [gEmpty, 'Run with no samples'],
    [blood, 'Prey ran out'],
    [gPred, 'Predators extinct'],
    [gScav, 'Scavengers extinct'],
    [gPeak, 'Prey never take off'],
    [gUnk, 'Run not evaluated: empty history'],
    [gHunger, 'Too much hunger'],
    [gThirst, 'Too much thirst'],
    [gCap, 'Prey pinned at the cap'],
    [gHigh, 'Too many predators'],
    [gLow, 'Too few predators'],
    [gOsc, 'Populations swinging widely'],
    [gWeb, 'Fragile living web: decomposers, scavengers went extinct'],
    [gWeb2, 'Fragile living web: some species always live below one individual'],
    [gPraise, 'Textbook run'],
    [gGeneric, 'No major issues'],
  ];
  i18n.setLang('en');
  for (const [g, expect] of cases) {
    const hints = sc.runHints(g);
    assert.ok(hints.length > 0, 'almeno un hint: ' + expect);
    const en = hints.map(x => i18n.tr(x));
    assert.ok(en[0].includes(expect), `atteso "${expect}" in "${en[0]}"`);
    for (const h of en) assert.ok(!IT_WORDS.test(h), 'residuo IT in EN: ' + h);
  }
  i18n.setLang('it');
  // in IT runHints resta la stringa originale del modello
  assert.strictEqual(sc.runHints(gPraise)[0], i18n.tr(sc.runHints(gPraise)[0]));
});

ok('i18n: cronaca tradotta + fallback statico, nessuna regressione in IT', () => {
  i18n.setLang('en');
  assert.strictEqual(i18n.translateChronicle('Tempesta in arrivo'), 'Storm approaching');
  assert.strictEqual(i18n.translateChronicle('Arriva Primavera'), 'Arrives Spring');
  assert.strictEqual(i18n.tr('Pausa'), 'Pause');
  assert.strictEqual(i18n.tr('🔥 Fuoco'), '🔥 Fire');
  assert.strictEqual(i18n.tr('🔴 + Predatore'), '🔴 + Predator');
  assert.strictEqual(i18n.tr('🟠 + Necrofago'), '🟠 + Scavenger');
  i18n.setLang('it');
  assert.strictEqual(i18n.translateChronicle('Tempesta in arrivo'), 'Tempesta in arrivo');
  assert.strictEqual(i18n.tr('🔴 + Predatore'), '🔴 + Predatore');
});

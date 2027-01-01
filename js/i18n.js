// Internazionalizzazione IT/EN (issue #45, browser-only). Default IT (compat
// con test e stringhe del modello); scelta persistita in localStorage
// ('bioma3d.lang.v1'). I testi statici di index.html vengono tradotti a runtime
// camminando i nodi di testo e gli attributi title/aria-label (mappa STR);
// i moduli UI dinamici usano t(key, vars) o tr(text).
import { $ } from './dom.js';

const STORAGE_KEY = 'bioma3d.lang.v1';
export const LANGS = ['it', 'en'];

let lang = 'it';
const listeners = [];

/* ---------- mappa IT -> EN per testi statici / frammenti ---------- */
const STR = {
  // document
  'Bioma 3D — vita su un terreno: stagioni, tempeste, decompositori': 'Bioma 3D — life on terrain: seasons, storms, decomposers',
  'Bioma 3D: ecosistema procedurale vivo con stagioni, tempeste, fuochi, epidemie ed evoluzione.': 'Bioma 3D: living procedural ecosystem with seasons, storms, fires, epidemics and evolution.',
  'risveglio del bioma…': 'waking up the biome…',
  'vita sul terreno': 'life on terrain',
  'stagioni · tempeste · catena alimentare · mutazione': 'seasons · storms · food chain · mutation',
  'Primavera': 'Spring', 'Estate': 'Summer', 'Autunno': 'Autumn', 'Inverno': 'Winter',
  // HUD
  'Server': 'Server', 'Prede': 'Prey', 'Predatori': 'Predators', 'Decompositori': 'Decomposers',
  'Predatore': 'Predator', 'Necrofago': 'Scavenger',
  'Necrofagi': 'Scavengers', 'Nutrienti': 'Nutrients', 'Generazioni': 'Generations',
  'Mutazioni + decomposizione': 'Mutations + decomposition', 'Morti (predazione)': 'Deaths (predation)',
  'Morti (fame)': 'Deaths (starvation)', 'Eventi meteo': 'Weather events', 'Fuochi': 'Fires',
  'Malati': 'Sick', 'Meteo': 'Weather', 'sereno': 'clear', 'FPS': 'FPS',
  'prede': 'prey', 'pred · dec': 'pred · dec',
  // legend
  'prede — mangiano nutrienti': 'prey — eat nutrients',
  'predatore — caccia le prede': 'predator — hunts prey',
  'decompositore — ricicla i morti': 'decomposer — recycles the dead',
  'necrofago — carcasse fresche': 'scavenger — fresh carcasses',
  'malato — contagio in corso (verde)': 'sick — infection in progress (green)',
  'nutriente (cresce sul terreno)': 'nutrient (grows on the ground)',
  'estate: tempeste · inverno: carestia ·': 'summer: storms · winter: famine ·',
  'di notte le cellule brillano ·': 'at night cells glow ·',
  'click su una cellula = pannello info · click sul suolo = scheda zona': 'click a cell = info panel · click the ground = zone card',
  // panels / sfida HUD
  'Cellula': 'Cell', 'Evoluzione': 'Evolution', 'Cronaca del bioma': 'Biome chronicle',
  'registro effimero: non viene salvato con il mondo': 'ephemeral log: not saved with the world',
  'armonia live': 'live harmony',
  'Stabilità': 'Stability', 'Rete viva': 'Living web', 'Equilibrio': 'Balance', 'Benessere': 'Welfare',
  'Sfida — calibra il bioma': 'Challenge — tune the biome',
  // controls / hints
  'trascina per ruotare · pizzica o rotella per zoom · due dita = pan': 'drag to orbit · pinch or wheel to zoom · two fingers = pan',
  'levetta: sposta · trascina: ruota · pizzica: zoom': 'stick: move · drag: orbit · pinch: zoom',
  'Pausa': 'Pause', 'Via': 'Resume', 'velocità': 'speed',
  'Pioggia': 'Rain', '+ Predatore': '+ Predator', '+ Necrofago': '+ Scavenger',
  'Tempesta': 'Storm', 'Fuoco': 'Fire', 'Focolaio': 'Outbreak', 'Segui': 'Follow', 'Segui ✓': 'Following ✓',
  'Griglia': 'Grid', 'Cronaca': 'Chronicle', 'Salva': 'Save', 'Carica': 'Load', 'Reset': 'Reset',
  'Foto': 'Photo', 'Esci foto': 'Exit photo', 'Osserva': 'Observe', 'Calibra': 'Tune',
  'Qualità': 'Quality', 'Bassa': 'Low', 'Media': 'Medium', 'Alta': 'High', 'Auto': 'Auto',
  'Comandi': 'Commands', 'Scatta': 'Shoot', 'Esci': 'Exit', 'Bioma': 'Biome', 'Sfida': 'Challenge',
  'Chiudi': 'Close', 'Umidità': 'Moisture', 'Quota': 'Elevation', 'Cibo': 'Food',
  // tooltips / aria statici
  'Caricamento del bioma': 'Loading the biome',
  'versione build — data/ora dell\'ultima build (formato vAAAA.MM.GG.HH.mm)': 'build version — date/time of the last build (format vYYYY.MM.DD.HH.mm)',
  'click: copia il link condivisibile (?seed=…) — genera un mondo nuovo solo al primo avvio del server (senza save)': 'click: copy shareable link (?seed=…) — only starts a new world on first server boot (no save)',
  'collegamento WebSocket al server di simulazione': 'WebSocket connection to the simulation server',
  'Necrofagi: mangiano solo carcasse fresche (nicchia separata dai decompositori)': 'Scavengers: eat only fresh carcasses (separate niche from decomposers)',
  'Fuochi avvenuti (disturbo localizzato: brucia celle e cibo nel raggio)': 'Fires occurred (localized disturbance: burns cells and food in range)',
  'Cellule infette: il contagio passa ai vicini entro il senso; a fine infezione guariscono se hanno energia, altrimenti muoiono': 'Infected cells: contagion spreads to neighbours within sense range; they recover if they have energy, otherwise die',
  'Evento ambientale attivo (effetti su cibo/decay/velocità) — o in arrivo: il meteo è programmato e preannunciato con il countdown': 'Active weather event (food/decay/speed effects) — or incoming: weather is scheduled and announced with a countdown',
  'Media tratti prede: velocità · efficienza · dimensione · resistenza (🛡)': 'Mean prey traits: speed · efficiency · size · resistance (🛡)',
  'Media predatore (velocità · efficienza · resistenza) · media velocità decompositori': 'Mean predator traits (speed · efficiency · resistance) · mean decomposer speed',
  'Riduci pannello': 'Collapse panel', 'Espandi pannello': 'Expand panel', 'chiudi (ESC)': 'close (ESC)',
  'Chiudi pannello': 'Close panel', 'Chiudi Sfida': 'Close Challenge',
  'Guida': 'Guide', 'Guida (H)': 'Help (H)',
  'Copia il link condivisibile del seed': 'Copy the seed share link',
  'Andamento popolazioni (prede e predatori)': 'Population trend (prey and predators)',
  'Mini-mappa del mondo': 'World minimap',
  'Chiudi i comandi': 'Close commands',
  'record cumulativi del mondo': 'cumulative world records',
  'Sfida in corso — click: apri le valvole': 'Challenge running — click: open valves',
  'Disturbi attivi: 🔥 fuoco · 🦠 infetti · meteo · 🌘 in arrivo': 'Active disturbances: 🔥 fire · 🦠 infected · weather · 🌘 incoming',
  'Pausa/riprendi (Spazio)': 'Pause/resume (Space)',
  'Stabilità — oscillazioni e crolli delle specie gestite (prede+predatori)': 'Stability — oscillations and crashes of managed species (prey+predators)',
  'Rete viva — ogni specie attiva presente nel tempo': 'Living web — every active species present over time',
  'Equilibrio trofico — rapporto predatori/prede e cap delle prede': 'Trophic balance — predator/prey ratio and prey cap',
  'Benessere — mortalità per fame e sete': 'Welfare — starvation and thirst mortality',
  'Aggiungi un necrofago': 'Add a scavenger',
  'Innesca un fuoco (disturbo localizzato)': 'Start a fire (localized disturbance)',
  'Innesca un focolaio (contagio tra prede e predatori)': 'Start an outbreak (contagion among prey and predators)',
  'Modalità griglia d\'ispezione (G): colora le caselle del terreno per umidità, quota, cibo': 'Inspection grid mode (G): colors terrain cells by moisture, elevation, food',
  'Dashboard evolativa (E): distribuzioni dei tratti nel tempo per specie': 'Evolution dashboard (E): trait distributions over time per species',
  'Cronaca del bioma (C): eventi e record del mondo': 'Biome chronicle (C): world events and records',
  'Ricomincia da un nuovo mondo (seed casuale)': 'Start over with a new world (random seed)',
  'Audio (M)': 'Audio (M)', 'Audio attivo (M)': 'Audio on (M)',
  'Modalità foto (P): nasconde l\'interfaccia e libera la camera': 'Photo mode (P): hides the UI and frees the camera',
  'Modalità foto (P)': 'Photo mode (P)', 'Modalità di gioco': 'Game mode',
  'Osserva: sandbox libera, il bioma evolve da solo': 'Observe: free sandbox, the biome evolves on its own',
  'Calibra: taratura + valvole, gioco Sfida': 'Tune: calibration + valves, Challenge game',
  'Qualità grafica: il preset Alta/Media/Bassa cambia pixel ratio, ombre, bloom, TAA e particelle': 'Graphics quality: High/Medium/Low changes pixel ratio, shadows, bloom, TAA and particles',
  'Qualità grafica': 'Graphics quality',
  'Degrado automatico se gli FPS restano sotto ~30': 'Automatic downgrade if FPS stay below ~30',
  'Degrado automatico qualità sotto 30 FPS': 'Automatic quality downgrade below 30 FPS',
  'Apri i comandi (mobile)': 'Open commands (mobile)',
  'Sposta la camera': 'Move camera', 'Levetta di spostamento': 'Movement stick',
  'Zoom avanti': 'Zoom in', 'Zoom indietro': 'Zoom out', 'Reimposta vista': 'Reset view',
  'Eventi nel mondo': 'World events',
  'Salva uno screenshot PNG': 'Save a PNG screenshot',
  'Esci dalla modalità foto (P / ESC)': 'Exit photo mode (P / ESC)',
  'Guide': 'Guides',
  // toasts e messaggi
  'Nuovo mondo - seed casuale': 'New world - random seed',
  'Impossibile salvare lo screenshot': 'Could not save the screenshot',
  'Bioma salvato nel browser': 'Biome saved in the browser',
  'Bioma salvato sul server': 'Biome saved on the server',
  'Bioma ricaricato dal browser': 'Biome reloaded from the browser',
  'Bioma ricaricato dal server': 'Biome reloaded from the server',
  'Link copiato - seed #': 'Link copied - seed #',
  'Griglia d\'ispezione: off': 'Inspection grid: off',
  'Dashboard evolativa - E per chiudere': 'Evolution dashboard - E to close',
  'Dashboard evolativa - ? per chiudere': 'Evolution dashboard - ? to close',
  'niente di registrato ancora': 'nothing recorded yet',
  'Vai alla zona': 'Go to zone',
  // pannello cellula/zona
  'la cellula è morta': 'the cell is dead',
  'tratti al momento della morte:': 'traits at time of death:',
  'energia': 'energy', 'velocità ': 'speed ', 'dimensione': 'size', 'senso': 'sense',
  'efficienza': 'efficiency', 'aggressività': 'aggression', 'territorio': 'territory',
  'timidezza': 'timidity', 'branco': 'herd', 'resistenza': 'resistance',
  'stamina': 'stamina', 'stato': 'state', 'infetta': 'infected',
  'in elaborazione ': 'processing ', 'età': 'age', 'senile': 'senile',
  'sete': 'thirst', 'assetata': 'thirsty', 'fiume a ': 'river at ', 'nessun fiume': 'no river',
  'media bioma: vel prede ': 'biome mean: prey spd ', 'eff prede ': 'prey eff ', 'eff pred ': 'pred eff ',
  'o ESC per chiudere': 'or ESC to close',
  'banda riparia': 'riparian band', 'a ': 'at ', 'sotto il pelo': 'below water level',
  'Acqua': 'Water', 'profondità': 'depth', 'fiume': 'river', 'coordinate': 'coordinates',
  'il terreno qui sta a ': 'ground height here is ', 'pelo dell\'acqua ': 'water level ',
  'quota': 'elevation', 'bioma': 'biome', 'crescita cibo': 'food growth', 'suolo': 'soil',
  'bagnato': 'wet', 'arido': 'arid', 'normale': 'normal', 'vegetazione': 'vegetation',
  'sottobosco': 'undergrowth', 'cibo': 'food', 'assente': 'absent', 'scarso': 'scarce',
  'moderato': 'moderate', 'abbondante': 'abundant', 'sub-umido': 'sub-humid', 'umido': 'humid',
  'sommersa': 'submerged', 'spiaggia': 'beach', 'piana': 'plain', 'collina': 'hill', 'monte': 'mountain',
  'Zona · ': 'Zone · ', 'PREDA': 'PREY', 'PREDATORE': 'PREDATOR', 'DECOMPOSITORE': 'DECOMPOSER', 'NECROFAGO': 'SCAVENGER',
  // cronaca / eventi / evoluzione
  'Vai alla zona': 'Go to zone',
  'g': 'd', 'gen': 'gen',
  'media': 'mean', 'n': 'n', 'p50 ': 'p50 ', 'asse = clamp mutazione ': 'axis = mutation clamp ',
  'banda p25-p75 · linea p50 · istogramma popolazione attuale': 'p25-p75 band · p50 line · current population histogram',
  'E o ? per chiudere': 'E or ? to close',
  'Timidezza': 'Timidity', 'Branco': 'Herding', 'Aggressività': 'Aggression', 'Territorio': 'Territory',
  'Resistenza': 'Resistance', 'Longevità': 'Longevity', 'Dimensione': 'Size', 'Senso': 'Sense', 'Efficienza': 'Efficiency',
  'Prede': 'Prey', 'Pred.': 'Pred.', 'Dec.': 'Dec.', 'Necro.': 'Scav.',
};

/* Traduzioni delle voci generate dalla simulazione (chronicle.js): il modello
   resta in italiano (test headless invariati), la UI traduce a schermo. */
const CHRON_RULES = [
  [/^Nuovo mondo - seed #(\d+)$/, 'New world - seed #$1'],
  [/^Nuovo mondo — seed #(\d+)$/, 'New world — seed #$1'],
  [/^Arriva (.+)$/, (m, p1) => 'Arrives ' + translateText(p1)],
  [/^Tempesta in arrivo$/, 'Storm approaching'],
  [/^La tempesta si placa$/, 'The storm calms down'],
  [/^Pioggia battente$/, 'Heavy rain'],
  [/^La pioggia termina$/, 'The rain ends'],
  [/^Siccità in arrivo$/, 'Drought approaching'],
  [/^La siccità finisce$/, 'The drought ends'],
  [/^Ondata di calore$/, 'Heat wave'],
  [/^L'ondata di calore termina$/, 'The heat wave ends'],
  [/^Il cielo si scurisce: tempesta in arrivo$/, 'The sky darkens: storm approaching'],
  [/^L'aria si fa pesante: pioggia in arrivo$/, 'The air turns heavy: rain approaching'],
  [/^L'aria si asciuga: siccità in arrivo$/, 'The air dries up: drought approaching'],
  [/^L'aria si scalda: ondata di calore in arrivo$/, 'The air warms up: heat wave approaching'],
  [/^Fuoco: disturbo localizzato in corso$/, 'Fire: localized disturbance in progress'],
  [/^Il fuoco si spegne$/, 'The fire dies out'],
  [/^Focolaio epidemico: le prime celle infette$/, 'Epidemic outbreak: first infected cells'],
  [/^Le prede si estinguono$/, 'Prey go extinct'],
  [/^Le prede tornano \(immigrazione\)$/, 'Prey return (immigration)'],
  [/^I predatori si estinguono$/, 'Predators go extinct'],
  [/^I predatori tornano \(immigrazione\)$/, 'Predators return (immigration)'],
  [/^I decompositori si estinguono$/, 'Decomposers go extinct'],
  [/^I decompositori tornano \(immigrazione\)$/, 'Decomposers return (immigration)'],
  [/^I necrofagi si estinguono$/, 'Scavengers go extinct'],
  [/^I necrofagi tornano \(immigrazione\)$/, 'Scavengers return (immigration)'],
  [/^Pascolo intensivo: l'erba si rada attorno al branco$/, 'Intensive grazing: grass gets cropped around the herd'],
  [/^Cascata ecologica: dopo il fuoco i necrofagi banchettano sulle carcasse$/, 'Ecological cascade: scavengers feast on carcasses after the fire'],
  [/^Cascata evolutiva: dopo l'epidemia la resistenza media sale$/, 'Evolutionary cascade: average resistance rises after the epidemic'],
  [/^Cascata: la pioggia risveglia la vegetazione, più erba e cibo$/, 'Cascade: rain wakes up the vegetation, more grass and food'],
  [/^Cascata: la siccità inaridisce il suolo, l'erba si ritira$/, 'Cascade: drought parches the soil, grass retreats'],
];

/* Traduzioni delle stringhe generate dalla Sfida (harmony.js motivi del gate e
   scenarios.js runHints): il modello resta in italiano (test headless invariati),
   la UI traduce a schermo via tr(). Ordine: prima le frasi complete degli hints,
   poi i motivi brevi (usati anche dentro "Run non valutata: ..."). */
const SFIDA_SPECIES = { prede: 'prey', predatori: 'predators', decompositori: 'decomposers', necrofagi: 'scavengers' };
function enSfidaSpecies(list) {
  return String(list).split(',').map(s => {
    const k = s.trim();
    return SFIDA_SPECIES[k] || k;
  }).join(', ');
}
function enSfidaReason(txt) {
  const s = String(txt);
  if (s === 'storico vuoto') return 'empty history';
  let m = s.match(/^prede sotto (\d+)$/);
  if (m) return 'prey below ' + m[1];
  if (s === 'predatori estinti') return 'predators extinct';
  if (s === 'necrofagi estinti') return 'scavengers extinct';
  m = s.match(/^picco prede sotto (\d+)$/);
  if (m) return 'prey peak below ' + m[1];
  return null;
}
function enSfidaAdvice(txt) {
  const map = [
    ['alza 🌱 food', 'raise 🌱 food'], ['abbassa 🌱 food', 'lower 🌱 food'],
    ['alza 🔴 pred0', 'raise 🔴 pred0'], ['abbassa 🔴 pred0', 'lower 🔴 pred0'],
    ['alza 🟢 prey0', 'raise 🟢 prey0'], ['abbassa 🟢 prey0', 'lower 🟢 prey0'],
    ['abbassa 🧮 capPrey', 'lower 🧮 capPrey'], ['alza 🧮 capPrey', 'raise 🧮 capPrey'],
    ['abbassa 🚶 immigrazione', 'lower 🚶 immigration'],
    ["in run usa ☄ cibo d'emergenza e 🚶 immigrazione bassa", 'during a run use ☄ emergency food and low 🚶 immigration'],
    ["in run usa ☄ cibo d'emergenza per più prede", 'during a run use ☄ emergency food for more prey'],
    ["in run usa ☄ cibo d'emergenza per rialzarle", 'during a run use ☄ emergency food to bring them back'],
    ['in run usa 🚶 immigrazione bassa', 'during a run use low 🚶 immigration'],
  ];
  let s = String(txt);
  for (const [it, en] of map) s = s.split(it).join(en);
  return s.replace(/\boppure\b/g, 'or');
}
const SFIDA_RULES = [
  [/^Run senza campioni: la simulazione non è corsa \(in pausa il timer si ferma\)\.$/,
    'Run with no samples: the simulation did not run (while paused the timer stops).'],
  [/^Le prede sono finite: ([\s\S]*); in run usa ☄ cibo d'emergenza per rialzarle\.$/,
    (s, p1) => 'Prey ran out: ' + enSfidaAdvice(p1) + '; during a run use ☄ emergency food to bring them back.'],
  [/^Predatori estinti \(senza prede non mangiano\): ([\s\S]*)\.$/,
    (s, p1) => 'Predators extinct (without prey they starve): ' + enSfidaAdvice(p1) + '.'],
  [/^Necrofagi estinti \(poche carcasse in giro\): più prede\/predatori a supporto della rete( o parti con più 🟠 scav0)?\.$/,
    (s, p1) => 'Scavengers extinct (few carcasses around): more prey/predators to support the web' + (p1 ? ' or start with more 🟠 scav0' : '') + '.'],
  [/^Le prede non decollano \(picco sotto 40\): meno predazione( \(abbassa 🔴 pred0\))?( e più 🌱 food)?\.$/,
    (s, p1, p2) => 'Prey never take off (peak below 40): less predation' + (p1 ? ' (lower 🔴 pred0)' : '') + (p2 ? ' and more 🌱 food' : '') + '.'],
  [/^Run non valutata: ([\s\S]+)\.$/,
    (s, p1) => 'Run not evaluated: ' + (enSfidaReason(p1) || enSfidaAdvice(p1)) + '.'],
  [/^Troppa fame: ([\s\S]+)\.$/,
    (s, p1) => 'Too much hunger: ' + enSfidaAdvice(p1) + '.'],
  [/^Troppa sete: monitora 🌘 \(siccità in arrivo\) e in run usa ☄ cibo d'emergenza per tenere il branco vicino ai fiumi\.$/,
    'Too much thirst: watch 🌘 (drought incoming) and during a run use ☄ emergency food to keep the herd near rivers.'],
  [/^Prede inchiodate al cap \(overshoot cronico\): ([\s\S]+)\.$/,
    (s, p1) => 'Prey pinned at the cap (chronic overshoot): ' + enSfidaAdvice(p1) + '.'],
  [/^Predatori troppi per quante prede: ([\s\S]+)\.$/,
    (s, p1) => 'Too many predators for the prey: ' + enSfidaAdvice(p1) + '.'],
  [/^Predatori pochi per quante prede: ([\s\S]+)\.$/,
    (s, p1) => 'Too few predators for the prey: ' + enSfidaAdvice(p1) + '.'],
  [/^Popolazioni molto oscillanti \(crash o picchi\): taratura più morbida( — prey0\/pred0 vicino ai default)?(, meno 🌱 food)?\.$/,
    (s, p1, p2) => 'Populations swinging widely (crashes or spikes): gentler calibration' +
      (p1 ? ' — prey0/pred0 close to defaults' : '') + (p2 ? ', less 🌱 food' : '') + '.'],
  [/^Rete viva fragile: ([\s\S]+?) si (?:sono estinte|si estinta) — più prede\/cibo a supporto della rete\.$/,
    (s, p1) => 'Fragile living web: ' + enSfidaSpecies(p1) + ' went extinct — more prey/food to support the web.'],
  [/^Rete viva fragile: qualche specie vive sempre sotto un individuo — più prede\/cibo a supporto\.$/,
    'Fragile living web: some species always live below one individual — more prey/food to support.'],
  [/^✓ Run da manuale: sopravvivenza superata con armonia (\d+)\/100\. Riprova per battere il record o passa allo scenario successivo\.$/,
    (s, p1) => '✓ Textbook run: survival passed with harmony ' + p1 + '/100. Try again to beat the record or move on to the next scenario.'],
  [/^Nessun problema grave: stringi la taratura \(food\/prede\/predatori\) — le gauge live in run indicano dove intervenire\.$/,
    'No major issues: tighten the calibration (food/prey/predators) — the live gauges during a run show where to intervene.'],
];
function translateSfida(text) {
  for (const [re, rep] of SFIDA_RULES) {
    const m = text.match(re);
    if (m) return typeof rep === 'function' ? rep(...m) : text.replace(re, rep);
  }
  const reason = enSfidaReason(text);
  return reason == null ? null : reason;
}

/* ---------- chiavi dinamiche ---------- */
const KEYS = {
  'doc.title': { it: 'Bioma 3D — vita su un terreno: stagioni, tempeste, decompositori', en: 'Bioma 3D — life on terrain: seasons, storms, decomposers' },
  'doc.desc': { it: 'Bioma 3D: ecosistema procedurale vivo con stagioni, tempeste, fuochi, epidemie ed evoluzione.', en: 'Bioma 3D: living procedural ecosystem with seasons, storms, fires, epidemics and evolution.' },
  'wx.storm': { it: 'Tempesta', en: 'Storm' },
  'wx.rain': { it: 'Pioggia', en: 'Rain' },
  'wx.drought': { it: 'Siccità', en: 'Drought' },
  'wx.heat': { it: 'Caldo', en: 'Heat' },
  'wx.clear': { it: 'sereno', en: 'clear' },
  'wx.incoming': { it: '{wx} in arrivo ~{s}s', en: '{wx} arriving ~{s}s' },
  'net.local': { it: 'locale', en: 'local' },
  'net.online': { it: 'collegato', en: 'connected' },
  'net.offline': { it: 'non collegato', en: 'disconnected' },
  'btn.pause': { it: 'Pausa', en: 'Pause' },
  'btn.resume': { it: 'Via', en: 'Resume' },
  'btn.follow': { it: 'Segui', en: 'Follow' },
  'btn.following': { it: 'Segui ✓', en: 'Following ✓' },
  'btn.menu.open': { it: 'Apri i comandi (mobile)', en: 'Open commands (mobile)' },
  'btn.menu.close': { it: 'Chiudi i comandi', en: 'Close commands' },
  'seed.aria': { it: 'Copia il link condivisibile del seed', en: 'Copy the seed share link' },
  'panel.collapse': { it: 'Riduci pannello', en: 'Collapse panel' },
  'panel.expand': { it: 'Espandi pannello', en: 'Expand panel' },
  'toast.saved.local': { it: 'Bioma salvato nel browser', en: 'Biome saved in the browser' },
  'toast.saved.server': { it: 'Bioma salvato sul server', en: 'Biome saved on the server' },
  'toast.loaded.local': { it: 'Bioma ricaricato dal browser', en: 'Biome reloaded from the browser' },
  'toast.loaded.server': { it: 'Bioma ricaricato dal server', en: 'Biome reloaded from the server' },
  'toast.newWorld': { it: 'Nuovo mondo - seed casuale', en: 'New world - random seed' },
  'toast.linkCopied': { it: 'Link copiato - seed #{seed} · valido al primo avvio del server', en: 'Link copied - seed #{seed} · valid on first server boot' },
  'toast.linkFallback': { it: 'Link per seed #{seed}: {url}', en: 'Link for seed #{seed}: {url}' },
  'toast.autoQuality': { it: 'Qualità ridotta automaticamente: {level} (FPS bassi)', en: 'Quality automatically reduced: {level} (low FPS)' },
  'toast.photoFail': { it: 'Impossibile salvare lo screenshot', en: 'Could not save the screenshot' },
  'toast.gridOff': { it: 'Griglia d\'ispezione: off', en: 'Inspection grid: off' },
  'toast.gridMode': { it: '{mode} - G per la prossima', en: '{mode} - G for next' },
  'toast.evolveClose': { it: 'Dashboard evolativa - E per chiudere', en: 'Evolution dashboard - E to close' },
  'toast.evolveCloseTouch': { it: 'Dashboard evolativa - ? per chiudere', en: 'Evolution dashboard - ? to close' },
  'quality.label': { it: 'Qualità grafica', en: 'Graphics quality' },
  'quality.low': { it: 'Bassa', en: 'Low' },
  'quality.medium': { it: 'Media', en: 'Medium' },
  'quality.high': { it: 'Alta', en: 'High' },
  'quality.auto': { it: '(auto)', en: '(auto)' },
  // HUD / pannelli / zona
  'panel.cell.prey': { it: 'PREDA', en: 'PREY' },
  'panel.cell.pred': { it: 'PREDATORE', en: 'PREDATOR' },
  'panel.cell.dec': { it: 'DECOMPOSITORE', en: 'DECOMPOSER' },
  'panel.cell.scav': { it: 'NECROFAGO', en: 'SCAVENGER' },
  'panel.cell': { it: 'Cellula', en: 'Cell' },
  'panel.energy': { it: 'energia', en: 'energy' },
  'panel.stamina': { it: 'stamina', en: 'stamina' },
  'panel.speed': { it: 'velocità', en: 'speed' },
  'panel.size': { it: 'dimensione', en: 'size' },
  'panel.sense': { it: 'senso', en: 'sense' },
  'panel.eff': { it: 'efficienza', en: 'efficiency' },
  'panel.agg': { it: 'aggressività', en: 'aggression' },
  'panel.terr': { it: 'territorio', en: 'territory' },
  'panel.tim': { it: 'timidezza', en: 'timidity' },
  'panel.herd': { it: 'branco', en: 'herding' },
  'panel.res': { it: 'resistenza', en: 'resistance' },
  'panel.resHint': { it: '/vicino', en: '/neighbour' },
  'panel.state': { it: 'stato', en: 'state' },
  'panel.infected': { it: 'infetta', en: 'infected' },
  'panel.processing': { it: 'in elaborazione {s}s', en: 'processing {s}s' },
  'panel.age': { it: 'età', en: 'age' },
  'panel.senile': { it: 'senile', en: 'senile' },
  'panel.thirst': { it: 'sete', en: 'thirst' },
  'panel.thirsty': { it: 'assetata', en: 'thirsty' },
  'panel.riverAt': { it: 'fiume a {d}u', en: 'river at {d}u' },
  'panel.noRiver': { it: 'nessun fiume', en: 'no river' },
  'panel.dead': { it: 'la cellula è morta', en: 'the cell is dead' },
  'panel.deadTraits': { it: 'tratti al momento della morte:', en: 'traits at time of death:' },
  'panel.biomeMean': { it: 'media bioma: vel prede {preySpeed} · eff prede {preyEff} · eff pred {predEff}', en: 'biome mean: prey spd {preySpeed} · prey eff {preyEff} · pred eff {predEff}' },
  'panel.close': { it: '✕ o ESC per chiudere', en: '✕ or ESC to close' },
  'zone.zona': { it: 'Zona · {cls}', en: 'Zone · {cls}' },
  'zone.water': { it: 'Acqua', en: 'Water' },
  'zone.class.sommersa': { it: 'sommersa', en: 'submerged' },
  'zone.class.spiaggia': { it: 'spiaggia', en: 'beach' },
  'zone.class.piana': { it: 'piana', en: 'plain' },
  'zone.class.collina': { it: 'collina', en: 'hill' },
  'zone.class.monte': { it: 'monte', en: 'mountain' },
  'zone.depth': { it: 'profondità', en: 'depth' },
  'zone.depthVal': { it: '{d}u sotto il pelo', en: '{d}u below water level' },
  'zone.river': { it: 'fiume', en: 'river' },
  'zone.riverRiparian': { it: 'banda riparia', en: 'riparian band' },
  'zone.riverAt': { it: 'a {d}u', en: 'at {d}u' },
  'zone.noRiver': { it: 'nessun fiume', en: 'no river' },
  'zone.coords': { it: 'coordinate', en: 'coordinates' },
  'zone.groundNote': { it: 'il terreno qui sta a {h} (pelo dell\'acqua {w})', en: 'ground height here is {h} (water level {w})' },
  'zone.quota': { it: 'quota', en: 'elevation' },
  'zone.biome': { it: 'bioma', en: 'biome' },
  'zone.food': { it: 'cibo ({r}u)', en: 'food ({r}u)' },
  'zone.foodGrowth': { it: 'crescita cibo', en: 'food growth' },
  'zone.soil': { it: 'suolo', en: 'soil' },
  'zone.soilWet': { it: 'bagnato ({p}%)', en: 'wet ({p}%)' },
  'zone.soilDry': { it: 'arido ({p}%)', en: 'arid ({p}%)' },
  'zone.soilNormal': { it: 'normale', en: 'normal' },
  'zone.vegetation': { it: 'vegetazione ({r}u)', en: 'vegetation ({r}u)' },
  'zone.undergrowth': { it: 'sottobosco', en: 'undergrowth' },
  'zone.foodNote': { it: 'cibo: {season} ×{seasonMul} · {wx} ×{wxMul}', en: 'food: {season} ×{seasonMul} · {wx} ×{wxMul}' },
  'zone.biome.arido': { it: 'arido', en: 'arid' },
  'zone.biome.subumido': { it: 'sub-umido', en: 'sub-humid' },
  'zone.biome.umido': { it: 'umido', en: 'humid' },
  'zone.foodLabel.assente': { it: 'assente', en: 'absent' },
  'zone.foodLabel.scarso': { it: 'scarso', en: 'scarce' },
  'zone.foodLabel.moderato': { it: 'moderato', en: 'moderate' },
  'zone.foodLabel.abbondante': { it: 'abbondante', en: 'abundant' },
  // insight/zone etc
  'zone.biome.arido2': { it: 'arido', en: 'arid' },
  'grid.btn': { it: 'Griglia', en: 'Grid' },
  'grid.umidita': { it: 'Umidità', en: 'Moisture' },
  'grid.quota': { it: 'Quota', en: 'Elevation' },
  'grid.cibo': { it: 'Cibo', en: 'Food' },
  'grid.key': { it: 'G per cambiare', en: 'G to change' },
  'grid.val.arido': { it: 'arido', en: 'arid' },
  'grid.val.subumido': { it: 'sub-umido', en: 'sub-humid' },
  'grid.val.umido': { it: 'umido', en: 'humid' },
  'grid.val.assente': { it: 'assente', en: 'absent' },
  'grid.val.scarso': { it: 'scarso', en: 'scarce' },
  'grid.val.moderato': { it: 'moderato', en: 'moderate' },
  'grid.val.abbondante': { it: 'abbondante', en: 'abundant' },
  // chron / evolve
  'chron.records': { it: '🌪 {storms} · 🔥 {fires} · 🧬 gen {gen} · 🧪 {mut}', en: '🌪 {storms} · 🔥 {fires} · 🧬 gen {gen} · 🧪 {mut}' },
  'chron.empty': { it: 'niente di registrato ancora', en: 'nothing recorded yet' },
  'chron.goto': { it: 'Vai alla zona', en: 'Go to zone' },
  'chronStamp.day': { it: 'g{d}', en: 'd{d}' },
  'evolve.species.prey': { it: 'Prede', en: 'Prey' },
  'evolve.species.pred': { it: 'Pred.', en: 'Pred.' },
  'evolve.species.dec': { it: 'Dec.', en: 'Decomposers' },
  'evolve.species.scav': { it: 'Necro.', en: 'Scavengers' },
  'evolve.trait.speed': { it: 'Velocità', en: 'Speed' },
  'evolve.trait.size': { it: 'Dimensione', en: 'Size' },
  'evolve.trait.sense': { it: 'Senso', en: 'Sense' },
  'evolve.trait.eff': { it: 'Efficienza', en: 'Efficiency' },
  'evolve.trait.res': { it: 'Resistenza', en: 'Resistance' },
  'evolve.trait.maxAge': { it: 'Longevità', en: 'Longevity' },
  'evolve.trait.tim': { it: 'Timidezza', en: 'Timidity' },
  'evolve.trait.herd': { it: 'Branco', en: 'Herding' },
  'evolve.trait.agg': { it: 'Aggressività', en: 'Aggression' },
  'evolve.trait.terr': { it: 'Territorio', en: 'Territory' },
  'evolve.n': { it: 'n', en: 'n' },
  'evolve.quantiles': { it: 'p25 · p50 · p75', en: 'p25 · p50 · p75' },
  'evolve.mean': { it: 'media', en: 'mean' },
  'evolve.trend': { it: 'Δp50 finestra ({s}s)', en: 'Δp50 window ({s}s)' },
  'evolve.note': { it: 'asse = clamp mutazione [{lo}, {hi}] · banda p25-p75 · linea p50 · istogramma popolazione attuale', en: 'axis = mutation clamp [{lo}, {hi}] · p25-p75 band · p50 line · current population histogram' },
  'evolve.close': { it: 'E o ? per chiudere', en: 'E or ? to close' },
  'evolve.openToast': { it: 'Dashboard evolativa - E per chiudere', en: 'Evolution dashboard - E to close' },
  'evolve.openToastTouch': { it: 'Dashboard evolativa - ? per chiudere', en: 'Evolution dashboard - ? to close' },
  // events
  'events.title': { it: 'Eventi nel mondo', en: 'World events' },
  'events.focus': { it: '{label} - clicca per andare nella zona', en: '{label} - click to go to the area' },
  'events.focusDist': { it: '{label} - clicca per andare nella zona · {d}u', en: '{label} - click to go to the area · {d}u' },
  'events.label.fire': { it: 'Fuoco', en: 'Fire' },
  'events.label.storm': { it: 'Temporale', en: 'Storm' },
  'events.label.disease': { it: 'Focolaio', en: 'Outbreak' },
  'events.label.event': { it: 'Evento', en: 'Event' },
  // photo / quality / boot
  'photo.btn': { it: '📷 Foto', en: '📷 Photo' },
  'photo.btnExit': { it: '☑ Esci foto', en: '☑ Exit photo' },
  'photo.shot': { it: '📷 Scatta', en: '📷 Shoot' },
  'photo.exit': { it: '✕ Esci', en: '✕ Exit' },
  'photo.aria': { it: 'Modalità foto (P)', en: 'Photo mode (P)' },
  'photo.title': { it: 'Modalità foto (P): nasconde l\'interfaccia e libera la camera', en: 'Photo mode (P): hides the UI and frees the camera' },
  'photo.shotTitle': { it: 'Salva uno screenshot PNG', en: 'Save a PNG screenshot' },
  'photo.exitTitle': { it: 'Esci dalla modalità foto (P / ESC)', en: 'Exit photo mode (P / ESC)' },
  'photo.fail': { it: 'Impossibile salvare lo screenshot', en: 'Could not save the screenshot' },
  'quality.autoToast': { it: 'Qualità ridotta automaticamente: {level} (FPS bassi)', en: 'Quality automatically reduced: {level} (low FPS)' },
  // sfida
  'sfida.title': { it: 'Sfida — calibra il bioma', en: 'Challenge — tune the biome' },
  'sfida.diff.facile': { it: 'Facile', en: 'Easy' },
  'sfida.diff.medio': { it: 'Medio', en: 'Medium' },
  'sfida.diff.difficile': { it: 'Difficile', en: 'Hard' },
  'sfida.choose': { it: 'Scegli lo scenario', en: 'Choose scenario' },
  'sfida.tune': { it: 'Taratura - {name}', en: 'Calibration - {name}' },
  'sfida.run': { it: 'Run in corso - {name}', en: 'Run in progress - {name}' },
  'sfida.start': { it: 'Inizia la run', en: 'Start run' },
  'sfida.valves': { it: 'Valvole live - intervieni sui disturbi', en: 'Live valves - act on disturbances' },
  'sfida.imm': { it: 'Immigrazione', en: 'Immigration' },
  'sfida.immHint': { it: '0 - 3 · moltiplicatore sui rate di respawn (si somma alla taratura)', en: '0 - 3 · respawn rate multiplier (adds to calibration)' },
  'sfida.emergencyFood': { it: 'Cibo d\'emergenza', en: 'Emergency food' },
  'sfida.emergencyFoodTitle': { it: 'Sgancia cibo vicino al branco (+60, fino alla riserva max)', en: 'Drop food near the herd (+60, up to max stock)' },
  'sfida.rhythm': { it: 'Ritmo', en: 'Pace' },
  'sfida.pause': { it: 'Pausa', en: 'Pause' },
  'sfida.resume': { it: 'Riprendi', en: 'Resume' },
  'sfida.observe': { it: 'Osserva il bioma', en: 'Observe the biome' },
  'sfida.abort': { it: 'Annulla la run', en: 'Cancel run' },
  'sfida.continueNote': { it: 'La run continua anche con questo pannello chiuso: l\'HUD in alto mostra armonia live, gauge, shocks e popolazioni (click per riaprire). Le valvole sono live: agiscono subito sulla sim (comandi host.js). Spazio pausa la simulazione e con essa il timer della run.', en: 'The run keeps going with this panel closed: the top HUD shows live harmony, gauges, shocks and populations (click to reopen). Valves are live: they act immediately on the sim (host.js commands). Space pauses the simulation and the run timer.' },
  'sfida.result': { it: 'Risultato - {name}', en: 'Result - {name}' },
  'sfida.gateOk': { it: 'Sopravvivenza superata', en: 'Survival passed' },
  'sfida.gateBad': { it: 'Sopravvivenza fallita - {reason}', en: 'Survival failed - {reason}' },
  'sfida.harmony': { it: 'Armonia', en: 'Harmony' },
  'sfida.stability': { it: 'Stabilità', en: 'Stability' },
  'sfida.web': { it: 'Rete viva', en: 'Living web' },
  'sfida.trophic': { it: 'Equilibrio trofico', en: 'Trophic balance' },
  'sfida.welfare': { it: 'Benessere', en: 'Welfare' },
  'sfida.improve': { it: 'Cosa migliorare', en: 'What to improve' },
  'sfida.retry': { it: 'Riprova - stessa taratura', en: 'Retry - same calibration' },
  'sfida.change': { it: 'Cambia scenario', en: 'Change scenario' },
  'sfida.record': { it: 'Nuovo record!', en: 'New record!' },
  'sfida.unlocked': { it: 'Sbloccato: {name}', en: 'Unlocked: {name}' },
  'sfida.recordLine': { it: 'Record {name}: ★ {v}', en: 'Record {name}: ★ {v}' },
  'sfida.budget': { it: 'Stato di partenza: {parts}', en: 'Starting state: {parts}' },
  'sfida.bestTitle': { it: 'miglior armonia su questa run', en: 'best harmony on this run' },
  'sfida.lockTitle': { it: 'Supera {prev} (sopravvivenza) per sbloccare', en: 'Pass {prev} (survival) to unlock' },
  'sfida.lock': { it: 'Supera {prev}', en: 'Pass {prev}' },
  'sfida.knob.prey0': { it: 'Prede iniziali', en: 'Starting prey' },
  'sfida.knob.pred0': { it: 'Predatori iniziali', en: 'Starting predators' },
  'sfida.knob.dec0': { it: 'Decompositori iniziali', en: 'Starting decomposers' },
  'sfida.knob.scav0': { it: 'Necrofagi iniziali', en: 'Starting scavengers' },
  'sfida.knob.food0': { it: 'Cibo iniziale', en: 'Starting food' },
  'sfida.knob.food': { it: 'Cibo al secondo', en: 'Food per second' },
  'sfida.knob.maxfood': { it: 'Riserva di cibo max', en: 'Max food stock' },
  'sfida.knob.capPrey': { it: 'Cap delle prede', en: 'Prey cap' },
  'sfida.knob.immigrazione': { it: 'Immigrazione', en: 'Immigration' },
  'sfida.desc.prativa': { it: 'Due specie, urti nulli: solo siccità leggera. Per imparare la taratura.', en: 'Two species, no shocks: only mild drought. A good place to learn calibration.' },
  'sfida.desc.bosco': { it: 'Tre specie con decompositori; fuochi ed epidemie leggeri, siccità piena.', en: 'Three species with decomposers; light fires and epidemics, full drought.' },
  'sfida.desc.tempesta': { it: 'Quattro specie e urti pesanti: fuochi intensi, epidemie ricorrenti, siccità doppia.', en: 'Four species and heavy shocks: intense fires, recurring epidemics, double drought.' },
  'sfida.noteSrv': { it: 'Con un server la simulazione è remota e condivisa: la taratura agisce solo nel browser. Gioca la Sfida in modalità solo (URL con ?solo=1, hosting statico o server spento).', en: 'With a server the simulation is remote and shared: calibration only affects the browser. Play the Challenge in solo mode (?solo=1 URL, static hosting or server off).' },
  'sfida.diffTitle': { it: 'pesi dei disturbanti: fuoco · epidemia · siccità', en: 'disturbance weights: fire · epidemic · drought' },
  'sfida.shock.fire': { it: 'Fuoco in corso', en: 'Fire in progress' },
  'sfida.shock.sick': { it: '{n} celle infette', en: '{n} infected cells' },
  'sfida.shock.wx': { it: 'Meteo: {wx}', en: 'Weather: {wx}' },
  'sfida.shock.incoming': { it: '{wx} in arrivo', en: '{wx} arriving' },
  'sfida.paused': { it: 'Via', en: 'Resume' },
  'evolve.collecting': { it: 'raccolgo dati (1 Hz)…', en: 'collecting data (1 Hz)…' },
  'panel.deadVel': { it: 'vel', en: 'spd' },
  'panel.deadSize': { it: 'size', en: 'size' },
  'panel.deadEff': { it: 'eff', en: 'eff' },
  // eventi/fauna etc non UI
};

/* contenuti guida (HTML) per EN; in IT si tiene l'originale di index.html.
   Deve restare la traduzione fedele delle stesse voci IT (stessi paragrafi). */
const HELP_EN = {
  '#ov-bioma h2': 'How the biome works',
  '#ov-bioma .tip': '🖱 Drag to orbit · wheel to zoom · <b>click a cell</b> for its info panel on the side · <b>click ground or water</b> for the zone card (elevation, biome, rivers, local food) — ✕ or ESC to close, the simulation keeps running · <b>G</b> for the inspection grid (colours cells by moisture/elevation/food) · <b>E</b> for the evolution dashboard (📈 trait distributions) · <b>C</b> for the chronicle (📜 world events and records) · <b>K</b> for the Challenge panel · <b>F</b> to follow a cell with the camera · <b>S</b> for a storm · <b>M</b> for audio (🔊/🔇) · <b>Space</b> to pause · <b>click the 🔥/🦠 icons</b> in the world to move the camera to the event area<br>⚡ Presets <b>0.5× · 1× · 2× · 4×</b> for speed · <b>Ctrl+S</b> (or 💾) saves the biome in the browser, <b>📂</b> reloads it · <b>↺ Reset</b> starts over with a new world (random seed) · <b>?seed=</b> in the URL starts a specific world on first server boot · <b>⌀</b> rows show trait means (hover for details) · click the <b>🌱 seed</b> to copy it · the build <b>version</b> (vYYYY.MM.DD.HH.mm) is at the top of this panel (and in the HUD on desktop)',
  '#ov-bioma .grid': [
    '<p><b class="c-prey">🟢 Prey</b> — eat green nutrients on the ground and, once adult, divide when they have energy (mutating speed, sense, size and efficiency). Predators hunt them: when fleeing they use stamina to sprint faster, but sprinting drains energy and stamina.</p>',
    '<p><b class="c-pred">🔴 Predators</b> — faster, but they starve if they do not hunt. One prey = +50 energy; after each meal they must process it (handling time). They divide once adult (cooldown between divisions). When starving they can also gnaw a carcass. Behaviour traits (aggression, territory) are heritable; they age and die of old age.</p>',
    '<p><b class="c-dec">🟤 Decomposers</b> — recycle the dead: every dead cell leaves a carcass they can eat (+50 energy). If they do not consume it, after 25s the nutrients return to the soil as food.</p>',
    '<p><b class="c-scav">🟠 Scavengers</b> — fast with wide sense: they find carcasses from afar and devour only the <b>fresh</b> ones (just died). When starving they fall back on plant food. Decomposers also recycle older ones: separate niche, they coexist competing on time.</p>',
    '<p><b class="c-storm">⛈ Storms and weather</b> — the next event is <b>scheduled and announced</b>: the HUD counts the seconds to arrival (⛈ arriving ~24s), in the last seconds the sky changes colour and the chronicle 🌘 flags it. Storm = rain, wind pushing cells, dark sky, scarcer food, lightning; in summer also drought and heat waves; in winter it snows. Force one with <b>S</b>.</p>',
    '<p><b class="c-storm">🔥 Fires</b> — localized disturbances (more likely in summer and during drought): burn energy and food in range; the weakest cells die and leave carcasses for decomposers. Force one with the 🔥 button. A clickable 🔥 icon appears on the world: tap it to move the camera to the fire area.</p>',
    '<p><b class="c-sick">🦠 Diseases</b> — outbreaks infect prey and predators at one point, then contagion spreads to neighbours within sense range. Sick cells burn energy faster and move slower: at the end of the infection they recover if they have energy, otherwise they die (the carcass goes to decomposers). More likely in summer and during drought/heat wave. 🦠 button to force one. A clickable 🦠 icon on the world moves the camera to the outbreak area. Every cell carries a heritable <b>resistance</b> (🛡 in the cell panel): it lowers contagion risk but costs energy — without epidemics selection disfavours it, after an outbreak it rewards it.</p>',
    '<p><b>📈 Evolution</b> — the dashboard (<b>E</b> key or 📈 button) shows trait distributions over time: p25–p75 band + median per species and trait, current population histogram and selection trend. History is ephemeral (~4 minutes) and resets with each new world.</p>',
    '<p><b>📜 Chronicle</b> — the world log (<b>C</b> key or 📜 button): weather, fires, epidemics, seasons and extinctions with the in-game time; important events also pop up as a notification at the top. At the top of the panel, cumulative records (storms, fires, generations, mutations). Localized events (🔥 fire, 🦠 outbreak) also show a clickable symbol on the world that moves the camera to the area. The log is ephemeral: it is not saved with the world.</p>',
    '<p><b class="c-storm">🏞 Ponds, wildlife and landmarks</b> — seed-driven ponds with lily pads, fish and frogs; birds, butterflies and fireflies; waterfalls on steep river stretches; rock arches and caves; broadleaf trees and mushrooms; morning fog and rainbows after rain.</p>',
  ].join(''),
  '#ov-sfida h2': 'How to play — 🎯 Tune mode',
  '#ov-sfida .tip': '🔭 <b>Observe</b> = free sandbox (all world actions active). 🎯 <b>Tune</b> = Challenge game (calibration + valves). The bottom toggle switches between them: during a run the mode stays <b>Tune</b> even with the panel closed (the run continues, the live HUD is always there).',
  '#ov-sfida .grid': [
    '<p><b>🎯 Goal</b> — tune the biome <b>before</b> the run (calibration sliders + budget), then let it live and <b>intervene as little as possible</b>. Win by passing the <b>survival gate</b> with the highest <b>Harmony</b> score.</p>',
    '<p><b>✅ Survival gate</b> — at the end of a run it passes if every required species stays <b>alive</b> (none extinct) and prey reach the <b>minimum peak</b>. A failed gate records the reason but does not unlock the next scenario; the <b>best score</b> is saved anyway.</p>',
    '<p><b>📊 Harmony (0–100)</b> — score = weighted mean of 4 sub-metrics, live in the HUD: <b class="c-prey">Stability</b> (oscillations and crashes of managed species), <b>Living web</b> (every active species present over time), <b>Trophic balance</b> (predator/prey ratio + prey cap), <b>Welfare</b> (starvation and thirst mortality).</p>',
    '<p><b>🎚 Calibration knobs</b> — in setup you tune scenario parameters (starting populations, food, prey cap, immigration…) within a <b>budget</b>. There is no single "right" value: every knob has pros and cons, and the Challenge rewards a <b>self-sustaining balance</b>, not maximum numbers.</p>',
    '<p><b>🚰 Live valves</b> — only during a run: <b>☄ food</b> (emergency stock near the herd) and <b>🚶 immigration</b> (×0–×3, multiplies respawn rates). They are the only allowed interventions: use them sparingly — the score rewards good calibration, not rescues.</p>',
    '<p><b>🔓 Progression</b> — 3 scenarios of increasing difficulty (Prativa → Bosco → Tempesta). Passing one <b>unlocks</b> the next; the <b>best score ★</b> per scenario stays saved in the browser (localStorage — does not touch the sandbox).</p>',
    '<p><b>💡 Hints</b> — at the end of a run the result screen lists up to <b>4 suggestions</b> on "what to improve" (gate → welfare → balance → stability → web), tied to the knobs the scenario actually has and with room in range.</p>',
    '<p><b>⌨️ Keys and modes</b> — <b>ESC</b> closes the panel (the run continues in the background with the HUD), <b>H</b> or <b>?</b> opens this guide, <b>K</b> opens the Challenge, <b>←</b>/<b>→</b> switch guide tabs, <b>Space</b> pauses, presets <b>0.5×–4×</b> set speed. In Tune mode world-mutating actions (☄ 🔴 🟠 ⛈ 🔥 🦠 ↺) are <b>hidden</b>: you calibrate, not manipulate.</p>',
  ].join(''),
};

const origText = new WeakMap();
const origAttrs = new WeakMap();
let helpOrig = null;

function loadLang() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v === 'en' || v === 'it') return v;
  } catch { /* storage non disponibile */ }
  return 'it';
}
function saveLang(l) { try { localStorage.setItem(STORAGE_KEY, l); } catch {} }

export function getLang() { return lang; }

function translateText(src) {
  if (lang !== 'en' || typeof src !== 'string') return src;
  const ws = src.match(/^(\s*)([\s\S]*?)(\s*)$/);
  if (!ws) return src;
  const lead = ws[1], core = ws[2], tail = ws[3];
  if (!core) return src;
  const pm = core.match(/^([^\p{L}\p{N}]+)([\s\S]*)$/u);
  const prefix = pm ? pm[1] : '';
  const body = pm ? pm[2] : core;
  let out = STR[body];
  if (out == null && prefix) out = STR[core];
  if (out == null) return src;
  return lead + (STR[body] != null ? prefix : '') + out + tail;
}

/* Traduce una frase italiana generata dalla simulazione (cronaca). */
export function translateChronicle(text) {
  if (lang !== 'en' || typeof text !== 'string') return text;
  for (const [re, rep] of CHRON_RULES) {
    const m = text.match(re);
    if (m) return typeof rep === 'function' ? rep(...m) : text.replace(re, rep);
  }
  const sf = translateSfida(text);
  if (sf != null) return sf;
  return translateText(text);
}

export function tr(text) {
  if (typeof text !== 'string') return text;
  const base = translateText(text);
  if (base !== text) return base;
  return translateChronicle(text);
}

export function t(key, vars) {
  const e = KEYS[key];
  let s = e ? (lang === 'en' ? e.en : e.it) : key;
  if (vars) {
    for (const k in vars) s = s.replace(new RegExp('\\{' + k + '\\}', 'g'), String(vars[k]));
  }
  return s;
}

function isSkipped(el) {
  if (!el || el.nodeType !== 1) return false;
  try {
    if (el.closest('[data-no-i18n]')) return true;
    if (el.closest(SCRIPT_SKIP)) return true;
  } catch {}
  return false;
}
const SCRIPT_SKIP = 'script,style,noscript,textarea,#event-layer,#toast,#chrontoasts,#cellpanel-body,#chron-list,#chron-records,#evolve-tabs-species,#evolve-tabs-traits,#evolve-info,#gridlegend,#sfida-body,#sfida-pops,#sfida-shocks,#sfida-name,#sfida-clock,#stat-net,#stat-weather,#btn-pause,#btn-photo,#btn-sound,#stat-seed';

function walk(root) {
  if (!root) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement;
      if (!p || isSkipped(p)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) nodes.push(n);
  for (const node of nodes) {
    if (lang === 'en') {
      if (!origText.has(node)) origText.set(node, node.nodeValue);
      const src = origText.get(node);
      const out = translateText(src);
      if (out !== node.nodeValue) node.nodeValue = out;
    } else {
      const orig = origText.get(node);
      if (orig !== undefined && node.nodeValue !== orig) {
        // ripristina solo se il testo attuale corrisponde a una traduzione
        if (translateTextAs(orig, 'en') === node.nodeValue) node.nodeValue = orig;
      }
    }
  }
  // attributi title / aria-label / placeholder
  const els = [];
  if (root.nodeType === 1) els.push(root);
  if (root.querySelectorAll) els.push(...root.querySelectorAll('[title],[aria-label],[placeholder]'));
  for (const el of els) {
    if (isSkipped(el)) continue;
    let map = origAttrs.get(el);
    for (const attr of ['title', 'aria-label', 'placeholder']) {
      if (!el.hasAttribute || !el.hasAttribute(attr)) continue;
      const cur = el.getAttribute(attr);
      if (lang === 'en') {
        if (!map) { map = {}; origAttrs.set(el, map); }
        if (!(attr in map)) map[attr] = cur;
        const out = translateText(map[attr]);
        if (out !== cur) el.setAttribute(attr, out);
      } else if (map && attr in map) {
        const orig = map[attr];
        if (translateTextAs(orig, 'en') === cur) el.setAttribute(attr, orig);
      }
    }
  }
}
function translateTextAs(src, l) {
  const old = lang;
  // piccola utility per ripristino: valuta la traduzione EN
  if (l === 'en') {
    if (old === 'en') return translateText(src);
    // formula EN inline: non cambia lang globale
    const ws = src.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!ws) return src;
    const core = ws[2];
    const pm = core.match(/^([^\p{L}\p{N}]+)([\s\S]*)$/u);
    const prefix = pm ? pm[1] : '', body = pm ? pm[2] : core;
    const out = STR[body];
    if (out == null) return src;
    return ws[1] + (STR[body] != null ? prefix : '') + out + ws[3];
  }
  return src;
}

function applyHelp() {
  if (!helpOrig && typeof document !== 'undefined') {
    helpOrig = {};
    for (const sel of Object.keys(HELP_EN)) {
      const el = document.querySelector(sel);
      if (el) helpOrig[sel] = el.innerHTML;
    }
  }
  if (!helpOrig) return;
  for (const sel of Object.keys(HELP_EN)) {
    const el = document.querySelector(sel);
    if (!el) continue;
    if (lang === 'en') el.innerHTML = HELP_EN[sel];
    else if (helpOrig[sel] !== undefined) el.innerHTML = helpOrig[sel];
  }
}

export function applyI18n(root = document.body) {
  if (!root || typeof document === 'undefined') return;
  if (document.body) applyHelp();
  walk(root);
  updateDocMeta();
}

function updateDocMeta() {
  try {
    document.title = t('doc.title');
    const m = document.querySelector('meta[name="description"]');
    if (m) m.setAttribute('content', t('doc.desc'));
  } catch {}
}

export function setLang(next) {
  const l = next === 'en' ? 'en' : 'it';
  const hasDom = typeof document !== 'undefined' && document.body;
  if (l === lang) { if (hasDom) applyI18n(document.body); return lang; }
  lang = l;
  saveLang(lang);
  try { document.documentElement.lang = lang; } catch {}
  try {
    const sel = document.getElementById('lang-select');
    if (sel && sel.value !== lang) sel.value = lang;
  } catch { /* headless (test Node): nessun DOM */ }
  if (hasDom) applyI18n(document.body);
  for (const fn of listeners) { try { fn(lang); } catch {} }
  return lang;
}

export function onLangChange(fn) {
  if (typeof fn === 'function') listeners.push(fn);
}

export function initI18n() {
  lang = loadLang();
  try { document.documentElement.lang = lang; } catch {}
  if (document.body) applyHelp();
  const sel = document.getElementById('lang-select');
  if (sel) {
    sel.value = lang;
    if (!sel.__biomaLangWired) {
      sel.__biomaLangWired = true;
      sel.addEventListener('change', () => setLang(sel.value));
    }
  }
  applyI18n(document.body);
  return lang;
}

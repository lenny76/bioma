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
  'btn.following': { it: 'Segui V', en: 'Following V' },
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
  // eventi/fauna etc non UI
};

/* contenuti guida (HTML) per EN; in IT si tiene l'originale di index.html */
const HELP_EN = {
  '#ov-bioma h2': 'How the biome works',
  '#ov-bioma .tip': '🖱 Drag to orbit · wheel to zoom · <b>click a cell</b> for its info panel · <b>click ground or water</b> for the zone card (elevation, biome, rivers, local food) — ✕ or ESC to close, the simulation keeps running · <b>G</b> inspection grid · <b>E</b> evolution dashboard · <b>C</b> chronicle · <b>K</b> Challenge panel · <b>F</b> follow a cell · <b>S</b> storm · <b>M</b> audio · <b>Space</b> pause · <b>P</b> photo mode · <b>+ / -</b> language switch in the bottom bar · <b>?seed=</b> in the URL starts a specific world on first server boot',
  '#ov-bioma .grid': [
    '<p><b class="c-prey">🟢 Prey</b> — eat green nutrients on the ground and divide when they have energy, mutating speed, sense, size and efficiency. Predators hunt them: fleeing prey can sprint faster, but stamina drains.</p>',
    '<p><b class="c-pred">🔴 Predators</b> — faster, but they starve without hunting. One prey = +50 energy. They can also scavenge carcasses when starving. Behaviour genes (aggression, territory) are inherited.</p>',
    '<p><b class="c-dec">🟤 Decomposers</b> — recycle the dead: every dead cell leaves a carcass they can eat (+50 energy). Unconsumed carcasses return nutrients to the soil as food after 25s.</p>',
    '<p><b class="c-scav">🟠 Scavengers</b> — fast with wide sense: find carcasses from afar and only eat <b>fresh</b> ones; when hungry they can also eat plant food.</p>',
    '<p><b class="c-storm">⛈ Weather</b> — the next event is scheduled and announced with a countdown; sky and chronicle signal it. Storms, rain, drought and heat waves affect food, decay, speed and ground moisture; rain fills ponds, drought dries them; winter freezes rivers and brings snow. Force one with <b>S</b>.</p>',
    '<p><b class="c-storm">🔥 Fires</b> — localized disturbances (more likely in summer and drought): burn energy and food in range, the weakest cells die and leave carcasses. Click the 🔥 marker to move the camera to the area.</p>',
    '<p><b class="c-sick">🦠 Diseases</b> — outbreaks infect prey and predators at a point, then spread to neighbours; sick cells burn energy faster and move slower, recovering if they have energy or dying otherwise. Each cell has heritable <b>resistance</b> (🛡): lower contagion risk at an energy cost.</p>',
    '<p><b class="c-storm">🏞 Ponds, wildlife, landmarks</b> — seed-driven ponds with lily pads, fish and frogs; birds, butterflies, fireflies; waterfalls on steep river stretches; rock arches and caves; broadleaf trees and mushrooms; morning fog and rainbows after rain.</p>',
  ].join(''),
  '#ov-sfida h2': 'How to play — 🎯 Tune mode',
  '#ov-sfida .tip': '🔭 <b>Observe</b> = free sandbox (all world actions active). 🎯 <b>Tune</b> = Challenge game (calibration + valves). The bottom toggle switches between them: during a run the mode stays <b>Tune</b> even with the panel closed (the run continues, the live HUD stays visible).',
  '#ov-sfida .grid': [
    '<p><b>🎯 Goal</b> — tune the biome <b>before</b> the run (calibration sliders + budget), then let it live and <b>intervene as little as possible</b>. Win by passing the <b>survival gate</b> with the highest <b>Harmony</b> score.</p>',
    '<p><b>✅ Survival gate</b> — at the end of a run it passes if every required species stays <b>alive</b> and prey reach the <b>minimum peak</b>. A failed gate records the reason but does not unlock the next scenario; the <b>best score</b> is saved anyway.</p>',
    '<p><b>📊 Harmony (0–100)</b> — weighted mean of 4 sub-metrics, live in the HUD: <b class="c-prey">Stability</b>, <b>Living web</b>, <b>Trophic balance</b>, <b>Welfare</b>.</p>',
    '<p><b>🎚 Calibration knobs</b> — in setup you tune scenario parameters within a <b>budget</b>. Every knob has trade-offs; the Challenge rewards a <b>self-sustaining balance</b>, not maximum numbers.</p>',
    '<p><b>🚰 Live valves</b> — only during a run: <b>☄ food</b> (emergency stock near the herd) and <b>🚶 immigration</b> (×0–×3 respawn rate multiplier). Use them wisely.</p>',
    '<p><b>🔓 Progression</b> — 3 scenarios of increasing difficulty; passing one <b>unlocks</b> the next; your <b>best score ★</b> is stored in the browser.</p>',
    '<p><b>💡 Hints</b> — at the end of a run the result screen lists up to <b>4 suggestions</b> on what to improve, tied to the scenario knobs.</p>',
    '<p><b>⌨️ Keys and modes</b> — <b>ESC</b> closes the panel (the run continues), <b>H</b> or <b>?</b> opens this guide, <b>K</b> opens the Challenge panel, <b>←</b>/<b>→</b> switch guide tabs, <b>Space</b> pauses; presets <b>0.5×–4×</b> set speed. In Tune mode world-mutating actions are <b>hidden</b>: you calibrate, not manipulate.</p>',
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
    if (m) return typeof rep === 'function' ? rep(m) : text.replace(re, rep);
  }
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
  if (l === lang) { applyI18n(document.body); return lang; }
  lang = l;
  saveLang(lang);
  try { document.documentElement.lang = lang; } catch {}
  const sel = document.getElementById('lang-select');
  if (sel && sel.value !== lang) sel.value = lang;
  applyI18n(document.body);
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

// Costanti globali e helper condivisi da tutti i moduli
export const WORLD = 1700;
export const WATER_Y = -2.2;
export const DAY_LEN = 80;        // secondi simulati per un giorno completo
export const SEASON_LEN = 70;     // secondi per stagione (anno = 280s)
export const RIVER_W = 7;         // semi-larghezza del fiume scolpito nel terreno
export const MAX_PREY = 2000, MAX_PRED = 140, MAX_DEC = 120, MAX_SCav = 80;
export const CFG = {
  // #2: cibo — la proposta (110/3000) misurata porta prede a ~840 di media (cap
  // 2000 mai toccato): la risposta e' sub-lineare perche' il collo di bottiglia e'
  // il churn da fame (46-104 morti/s), non la quantita' di cibo. Sweep (temp/sweep-food*.mjs,
  // seed 1/7/42): 200/5000 + metabolismo/crowd rivisti porta prede a ~1600 di media
  // (min 697-929, picchi ~2000). maxFood 5000 = buffer anti-inverno (foodMul 0.3).
  foodPerSec: 200, maxFood: 5000,
  // Sfida (issue #14): cap EFFETTIVI per specie — default = MAX_* (che restano il
  // limite delle mesh in views.js: MAX_CELLS = somma dei default). La taratura di
  // scenario abbassa solo capPrey (range ≤ MAX_PREY): entities.js legge caps.prey
  // alla divisione, le mesh non vengono ridimensionate.
  caps: { prey: MAX_PREY, pred: MAX_PRED, dec: MAX_DEC, scav: MAX_SCav },
  startEnergyPrey: 90, startEnergyPred: 100, startEnergyDec: 70, startEnergyScav: 80,
  // #2: decayPrey 2.0->1.5 — il lever piu' efficace sul numero di prede (sweep:
  // decay 1.5 con meno cibo batte decay 2.0 con piu' cibo). decayPred 3.2->2.6
  // (pop predatore piu' densa, meno valanga di mortalita').
  decayPrey: 1.5, decayPred: 2.6, decayDec: 1.2, decayScav: 2.4,
  predCooldown: 9,   // #2: 14->9 (cap piu' alto, colonizzazione piu' rapida)
  // #9: handling time (risposta funzionale di Type II) — dopo un'uccisione il
  // predatore non caccia per predHandling secondi (vagola vicino al pasto):
  // la kill rate resta limitata anche a prede fitte, cosi la crescita
  // predatoria non schiaccia piu' la popolazione al cap. Campo transiente
  // (Cell.handle, non persistito: nessun bump di versione save). Tuning
  // conservativo: gate temp/check-balance.mjs.
  // 8->6: con la fuga a stamina i predatori restavano in deficit energetico
  // (2.9 kill/pred/min ~ 2.4 energia/s contro decay 2.6/s) e inchiodati alla
  // valvola d'immigrazione; 6s di elaborazione li rende piu' efficaci (~100
  // kill/min, predatori 25-28, energia media 120-134) mantenendo prede sane.
  predHandling: 6,
  predSplitEnergy: 220,   // #2: 300->220 (soglia divisione scalata col nuovo cap)
  // #2: foodEnergy 50->65 — introito prede per cella di cibo (+30%): alza la
  // capacita' di carico delle prede senza toccare la rete predatoria (preyEnergy
  // 40->50 = gain predatore per preda, come da proposta).
  foodEnergy: 65, preyEnergy: 50, carcassEnergy: 50,
  splitEnergy: 150, decSplit: 120, scavSplit: 140,
  // range dei tratti alla nascita (entities.js) — già scalati ×2 per il mondo ×10.
  // Vincitore del sweep temp/tune.mjs: f=2 è l'unico che tiene l'oscillazione
  // predatore/preda sana su tutti i seed (f≥4 manda i predatori al cap e le prede
  // in crash; f=8 le estingue). Base ×2: speed/sense/size + clamp + fleeSenseBonus.
  speed: { prey: [24, 32], pred: [32, 44], scav: [28, 40], dec: [12, 20] },
  sense: { prey: [40, 64], pred: [40, 64], scav: [70, 110], dec: [50, 80] },
  size:  { prey: [1.8, 2.6], pred: [1.8, 2.6], scav: [1.4, 2.0], dec: [1.2, 1.8] },
  // #10: senescenza — maxAge (secondi di vita) è un trait ereditabile: alla
  // nascita rand(...) per tipo, mutato alla divisione come res (±5-10%),
  // clampato da clamp.maxAge. Solo mortalità età-dipendente (nessuna
  // penalità di stato/stadi di vita — fuori scope dichiarato in issue #10).
  // anno = 280s (4 stagioni × 70s): ipotesi di partenza prede ~0.8-1.2 anni,
  // predatori più longevi, decompositori/necrofagi più corti. Tuning
  // conservativo: il gate temp/check-balance.mjs decide i range.
  age: { prey: [224, 336], pred: [360, 520], dec: [140, 220], scav: [160, 260] },
  // limiti di mutazione alla divisione (devono scalare coi range sopra, senò
  // i discendenti vengono ri-troncati al vecchio ordine di grandezza)
  // eff: clamp estratto da entities.js (prima hardcoded) così la dashboard
  // (evolve.js) legge gli stessi range da cui derivano le distribuzioni.
  clamp: { speed: { dec: [8, 40], other: [24, 80] }, sense: [24, 90], senseScav: [40, 130], size: [1.2, 4.0], eff: [0.5, 2.5], res: [0, 0.9], maxAge: [100, 700] },
  // Ciclo di vita (profondità ecologica): maturità riproduttiva + riproduzione
  // stagionale. La MATURITÀ è derivata da maxAge (tratto già persistito da v7):
  // una cella è juvenile finché age < maxAge × matureFrac e NON si divide —
  // NESSUN bump di save (età + trait bastano a derivare lo stadio). Completa il
  // ciclo di vita con la senescenza (#10): nascita → juvenile → adulto (si
  // riproduce) → senescenza → morte (carcassa → nutrienti nel suolo, vedi eco).
  // `repro` è la fertilità stagionale [primavera, estate, autunno, inverno]:
  // moltiplicatore sulla soglia di divisione (threshold = splitEnergy / repro).
  // repro > 1 → soglia sotto il cap dell'energia → riproduzione facile (boom
  // primaverile); repro < 1 → soglia sopra il cap → riproduzione soppressa
  // (l'energia si arma al cap senza dividere: busta invernale). Tuning
  // conservativo: gate temp/check-balance.mjs (seed 1 7 42 + set robustezza).
  life: {
    matureFrac: 0.12,                 // frazione di maxAge per la maturità (~34s prede, ~53s pred)
    repro: [1.1, 1.0, 1.0, 0.8],      // fertilità stagionale: boom primavera, busta inverno
    youngScale: 0.72,                 // (solo visuale) scala dei juvenile in views.js
  },
  // meteo variabile (dinamica ambientale): la tempesta diventa un evento fra più
  // tipi, ognuno con effetti ecologici distinti. ST.storm.type sceglie l'effetto;
  // i pesi per stagione ([primavera, estate, autunno, inverno]) governano la occorrenza.
  // Il prossimo evento è PROGRAMMATO (telegraph), non più Bernoulli per tick
  // (vecchia chance 0.024/s ≈ un evento ogni 42s in media): da sereni si estrae
  // gap ∈ [gapMin, gapMax] (media 42.5s ≈ la vecchia media) e il tipo subito —
  // il preannunzio lo rivela. ST.wxNext = { at, type, soon } (sim.js).
  weather: {
    gapMin: 20, gapMax: 65,       // intervallo tra eventi (s), estratto alla fine di ciascuno
    telegraph: 12,                // secondi di preannunzio (cielo + cronaca) prima dell'evento
    min: 15, max: 30,             // durata in secondi
    // #22: i tipi con rain > 0 (storm/rain) sono localizzati su una cella di questo
    // raggio (centro in ST.storm.x/z); siccità/ondata (rain=0) restano globali.
    cellRadius: 560,
    // tipi: food/decay/speed = moltiplicatori; wind = spinta; rain/sky = intensità visiva
    types: {
      storm:   { food: 0.40, decay: 1.00, speed: 0.60, wind: 0.6, rain: 1.00, sky: 0.65 },
      drought: { food: 0.50, decay: 1.15, speed: 0.85, wind: 0.0, rain: 0.00, sky: 0.10 },
      rain:    { food: 1.30, decay: 1.00, speed: 0.95, wind: 0.2, rain: 0.85, sky: 0.30 },
      heat:    { food: 0.85, decay: 1.20, speed: 0.80, wind: 0.0, rain: 0.00, sky: 0.20 },
    },
    weights: [
      { storm: 1.0, rain: 2.0, drought: 0.5, heat: 0.2 },  // primavera: piove
      { storm: 2.0, heat: 2.0, drought: 1.0, rain: 0.5 },  // estate: tempeste + ondate
      { storm: 1.0, rain: 1.5, drought: 0.5, heat: 0.1 },  // autunno: pioggia
      { storm: 1.5, rain: 0.5, drought: 0.3, heat: 0.0 },  // inverno: temporali
    ],
  },
  // fuoco (dinamica ambientale spaziale, sim.js): disturbo localizzato che abbassa
  // l'energia delle celle nel raggio e consuma cibo; le morti lasciano carcasse (dec benefit).
  // Più probabile in estate/siccità (bias stagionale in sim.js).
  fire: {
    chance: 0.004,                // prob/s di innesco quando non c'è fuoco attivo
    min: 8, max: 16,              // durata in secondi
    radius: 60,                   // raggio di bruciatura (~3.5% del raggio del mondo ×10)
    burnDps: 10,                  // energia/s persa dalle celle dentro il raggio (muoiono solo le più deboli)
    foodBurnPerSec: 6,            // nutrienti consumati per secondo dentro il raggio
  },
  // malattie (fase 4 — dinamica ambientale): contagio cellula-a-cellula tra prede e
  // predatori (solo dello stesso tipo). Il malato consuma energia più in fretta e si
  // muove piano; a fine infezione guarisce se l'energia basta, altrimenti muore (e la
  // carcassa va ai decompositori — stesso loop del fuoco). Focolaio = epicentro in un
  // punto che infetta poche celle; il contagio poi si propaga (entities.js).
  disease: {
    chance: 0.0015,             // prob/s di innescare un focolaio (bias stagionale in sim.js)
    seedCount: 4,               // celle infette per focolaio
    seedRadius: 50,             // raggio attorno all'epicentro del focolaio
    // prob/s di infettare un vicino sano entro il senso. Tenuta bassa: la trasmissione
    // è per-cella-infetta-per-vicino-sano, quindi a cap (~1300 prede addensate) R0
    // esplode e l'epidemia satura TUTTE le prede. 0.04 (vs 0.06) abbassa R0 sotto la
    // saturazione: i focolaui restano eventi reali ma non apocalittici (misurato:
    // decayMul1.4+infect0.04 salva 5/6 seed morti, top combo dell'esplorazione).
    infectChance: 0.04,
    durMin: 14, durMax: 24,     // durata dell'infezione (s)
    // Decay dell'energia moltiplicato da infetto. 1.9 era letale: un'epidemia che
    // satura (tutte le prede infette a cap ~1300) prosciugava energia e le prede
    // morivano di fame DURANTE l'infezione (misurato: starved+ 660, kills 0 su seed
    // 5/15/22/25). 1.4 rende l'epidemia sopravvivibile (minPrey 124-236) mantenendo
    // il contagio significativo (peakInf ~1290: la malattia resta un evento reale).
    decayMul: 1.4,
    speedMul: 0.75,             // velocità moltiplicata da infetto
    recoverE: 60,               // energia a fine infezione per guarire (sotto -> morte)
    // --- resistenza (issue #6): tratto ereditabile res ∈ [0, clamp.res] ---
    // Doppio effetto, con costo metabolico (decay × (1 + res·resCost)):
    //  1) rischio: infettare un vicino sano vale infectChance × (1 − res);
    //  2) sintomi: da infetti il decay-extra è ridotto — decayMulEff =
    //     1 + (decayMul − 1) × (1 − res·resSymptom). "Resistenza non è
    //     immunità": il resistente sopporta meno male l'infezione e la
    //     finisce con più energia (più probabilità di guarire).
    // Senza il (2) la gara non sta in piedi: i focolai saturano (~94% delle
    // prede infette al picco, misurato in temp/check-res.mjs) e (1) da solo
    // non basta — il costo certo avrebbe selezionato CONTRO res. Con (2):
    // ecosistema calmo → il costo prevale (res scende), epidemia → la
    // selezione la premia (res sale). Tuning conservatorio: gate balance.
    resCost: 0.2,               // costo decay a res=1: ×1.2
    resSymptom: 0.8,            // sollievo sintomi: res 0.2 → decayMul 1.4→1.34; res 0.9 → 1.13
    resMin: 0.05, resMax: 0.2,  // res alla nascita: leggera, le epidemie restano minacciose
  },
  // crowding — regolazione per densità (fix overshoot, robustezza ecosistema): la
  // competizione locale aumenta il decay delle prede. Senza questo la popolazione
  // sale al cap, oltre la capacità di foraggiamento (limitata dal movimento
  // verso il cibo): al cap una frazione muore di fame cronicamente (starved+
  // 200-370/30s misurati), il sistema si indebolisce e al primo shock (epidemia +
  // inverno) crasha sotto la soglia della valvola predatori → predatori estinti →
  // gate fallito (seed 9/14). Il crowding tiene la densità sotto l'overshoot: ogni
  // seed trova la propria capacità di carico invece di schiacciare tutto al cap.
  // #2: soglia scalata sulla nuova scala di densita' (10 -> 20) e k 0.08 -> 0.06:
  // con prede ~1600 la vecchia soglia schiacciava il decay nelle zone fitte; la
  // combo (sweep round 2) tiene prede min 697+ su tutti i seed di riferimento.
  crowd: { r: 60, threshold: 20, k: 0.06 },
  // branco (comportamento delle prede): le prede si raggruppano (coesione/
  // allineamento/separazione) sul vicinato locale — la stessa query spaziale
  // del crowding (r = crowd.r): una sola query per preda e per tick. In
  // presenza di un predatore vicino (panic) il branco si DISPERDE (scatter).
  // A ciò si lega la predazione: i predatori valutano le prede con score =
  // distanza + nbr × predExpose, quindi il centro denso del branco è "costoso"
  // e i predatori prendono i ritardatari/margini — il raggrupparsi ha un
  // vantaggio di sopravvivenza (selezione, non script).
  herd: {
    wCoh: 0.5, wAli: 0.4, wSep: 2.0,   // pesi steering (stessa scala di cibo/fuga)
    sepR: 14,                          // spazio personale (separazione)
    scatter: 0.25,                     // moltiplicatore branco in panic
    predExpose: 2.0,                   // costo (unità di distanza) per vizino nel branco
  },
  // feedback ecosistema: vitalità della vegetazione su campo grossolano (veg.js).
  // Le prede pascolano dove si trovano (v scende sotto il peso del branco), v
  // rigenera verso la densità base del seed; il cibo si deposita dove v è alto
  // (nutrienti seguono la vegetazione). L'overgrazing diventa visibile (erba che
  // si rade) e in cronaca (🐾). Campo effimero: non persistito.
  eco: {
    graze: 0.05,          // v perso al secondo per preda nella cella
    regrow: 0.05,         // rigenerazione esponenziale verso base (~20s di tempo)
    vegFood: 1.2,         // preferenza di spawn del cibo per unità di v (score)
    overgrazedAt: 0.30,   // soglia cronaca: attraversamento in discesa di v
    chronCooldown: 25,    // secondi tra voci 🐾 (niente spam)
    // Ciclo dei nutrienti (profondità ecologica): una carcassa in decomposizione
    // (scade oltre carcassLife) restituisce nutrienti al SUOLO — la vitalità v
    // della cella sale (oltre la base, fino a fertCap). Il cibo si deposita dove
    // v è alto (foodSpotInfo), quindi i pascoli intensivi si rigenerano dove gli
    // animali muoiono: loop chiuso morte → suolo → vegetazione → cibo. La v
    // Arricchita risale verso base col rate di regrow (pulse di fertilità, non
    // permanente). Campo effimero: non persistito (come il resto di veg.js).
    carcassFert: 0.25,    // v aggiunto al suolo per ogni carcassa che scade
    fertCap: 1.4,         // tetto assoluto di v (la base è ≤ 1: ~+40% di fertilità)
    // Successione vegetale (profondità ecologica): strato lento di fertilità del
    // suolo per cella del campo veg (fSoil, effimero come il resto). Sotto
    // copertura vegetale il suolo si arricchisce di humus (più in fretta con
    // pioggia), mentre pascolo eccessivo e siccità lo erodono; la vegetazione
    // fitta delle celle vicine ombreggia e rallenta l'arricchimento (competizione
    // per la luce). La capacità portante effettiva diventa base × fertilità:
    // nascono patch che si arricchiscono o impoveriscono nel tempo. Tuning
    // conservativo: gate balance.
    succession: {
      soilMin: 0.55, soilMax: 1.35,   // fertilità (1 = suolo di partenza)
      enrichRate: 0.0035,             // fertilità/s sotto copertura vegetale
      erodeRate: 0.0050,              // fertilità/s persa su suolo nudo/pascolato o in siccità
      coverAt: 0.5,                   // copertura minima (v / capacità effettiva) per arricchire
      canopyShade: 0.5,               // ombreggiamento max dei vicini sulla crescita
      carcassSoil: 0.08,              // fertilità aggiunta da una carcassa (× carcassFert)
    },
  },
  // respawn / immigrazioni (sim.js)
  respawnPreyBelow: 18, respawnPreyRate: 1.2,   // soglia prede e rate/s
  respawnDecBelow: 4, respawnDecRate: 0.5,      // soglia decompositori e rate/s
  respawnScavBelow: 3, respawnScavRate: 0.6,    // soglia necrofagi e rate/s (solo se ci sono carcasse)
  // Valvola predatori (sim.js): i predatori NON hanno respawn in natura — senza
  // questa, l'estinzione è permanente e il gate (predatori>=1) fallisce su ogni
  // seed. Immigrano solo quando le prede sono sopra una soglia (altrimenti
  // arriverebbero a morire di fame e trascinerebbero le prede al floor).
  respawnPredBelow: 16, respawnPredRate: 1.2,   // #2: 6->16 e 0.8->1.2 (cap pred 140: la valvola riattiva prima e piu' in fretta)
  predImmigrantPrey: 50,                        // prede minime per accogliere un predatore
  // necrofagi (fase 3 — nuova specie): mangiano solo carcasse FRESche (life < scavFresh);
  // i decompositori riciclano anche quelle vecchie -> nicchia separata, coesistenza.
  scavFresh: 8,                                 // secondi in cui una carcassa è "fresca" per i necrofagi
  // carcasse (entities.js)
  maxCarcasses: 30, carcassLife: 25, carcassToFoodChance: 0.5,
  // movimento / fuga (entities.js move)
  // Predazione: con fleeSenseBonus 24 e fleePanic 0.7 le prede scattavano prima
  // dei predatori (senso extra 24u oltre il loro) con panic fino a ×1.7, più
  // veloci di un predatore medio: in prova controllata (temp/probe-chase.mjs)
  // solo il 20% degli inseguimenti riusciva e i predatori dipendevano dalla
  // valvola d'immigrazione. Ora notano i predatori 12u oltre il proprio senso e
  // scattano fino a ×1.25: catture ~30% in prova e +40-50% di kill/min in sim
  // (temp/probe-hunt.mjs), con prede e predatori più in salute. Gate 840s verificato.
  fleeSenseBonus: 12,             // senso extra con cui le prede notano i predatori
  fleeWeight: 1.8, fleeBlend: 1.2, fleePanic: 0.45, // forza fuga e panic max = 1 + fleePanic (la stamina lo fa decadere)
  // Stamina di fuga: lo sprint delle prede consuma stamina (e un po' di energia)
  // e quando si esaurisce il bonus di panico si riduce (minMul). Recupera da
  // ferme. Trasiente ma persistita (`st`) per riprendere la run esatta.
  stamina: { drain: 0.16, regen: 0.12, energyCost: 0.35, minMul: 0.30 },
  // Tratti comportamentali ereditabili (timidezza e branco per le prede,
  // aggressivita' e territorialita' per i predatori). Range alla nascita e
  // clamp di mutazione; i coefficienti sotto danno effetti misurabili con
  // costi metabolici contenuti. Vecchi save/tratti espliciti senza campo -> 1.
  behavior: {
    range: [0.70, 1.30], clamp: [0.40, 1.60],
    timCost: 0.12,        // costo decay prede: * (1 + (tim-1)*timCost)
    aggChase: 0.18,       // aggressivita' -> boost velocita' in inseguimento
    aggExpose: 0.50,      // aggressivita' -> costo dei vicini nel branco (attacca piu' il centro)
    aggCost: 0.10,        // costo decay predatori: * (1 + (agg-1)*aggCost)
    terrR: 110, terrW: 0.35, // territorialita': repulsione dai conspecifici entro terrR
  },
  // Catena alimentare piu' ricca: necrofagi onnivori (carcasse fresche + cibo
  // vegetale di ripiego), selezione della carcassa piu' fresca, e predatori
  // che quando sono affamati rosicchiano una carcassa (spazzini opportunisti).
  omnivore: {
    scavFoodEnergy: 24,   // energia da cibo vegetale per i necrofagi (carcassa = 50)
    scavFoodBelow: 55,    // il ripiego vegetale scatta solo sotto questa energia (altrimenti solo carcasse)
    scavSelect: 1.5,      // peso della freschezza (life) nello score del necrofago
    predScavFrac: 0.35,   // frazione di carcassEnergy per il predatore affamato
  },
  // Memoria climatica (meteo con conseguenze durature): pioggia/temporale
  // accumulano umidita' del suolo (rainMem), siccita'/ondata accumulano aridita'
  // (droughtMem); decadono in decine di secondi (~1 giorno simulato). Effetti:
  // rigenerazione/crescita/disseccamento della vegetazione (veg.js), spawn cibo,
  // terreno bagnato/pozze visive prolungate (scene-terrain.js).
  climate: {
    wetGain: 0.030, wetDecay: 0.0070,
    dryGain: 0.034, dryDecay: 0.0065,
    reset: 0.05,
    regrowRain: 1.6, regrowDrought: 0.75,
    growthRain: 0.018, witherDrought: 0.022,
    foodRain: 0.35, foodDrought: 0.35,
  },
  // Inseguimento: il predatore non molla il bersaglio appena esce dal senso.
  // lockTime = secondi di memoria oltre il senso (rinfrescata dentro il senso),
  // lockRange = entro quanto (volte il senso) resta agganciato; lunge = affondo
  // di velocita' quando e' vicino alla preda (ultimo sprint prima del morso).
  hunt: { lockTime: 3.0, lockRange: 1.6, lungeR: 26, lungeBoost: 0.15 },
  // Eventi a catena: soglie per le voci di cronaca (non major)
  chain: { fireCarcasses: 6, bloomAt: 0.45, droughtAt: 0.45 },
  headingJitter: 0.25,            // rumore di direzione per tick
  lowEnergySpeed: 60, lowEnergySpeedMul: 0.8,     // prede lente se affamate
  worldBounce: 0.95,              // frazione di WORLD oltre cui rimbalza
  // issue #8 — terreno e movimento: le celle seguono il relieve. Numeri di
  // bilanciamento (non di generazione): compongono con speedMul di stagione/
  // meteo/infezione. Tuning conservativo: gate temp/check-balance.mjs.
  terrain: {
    // velocità per pendenza: in salita si rallenta (gradiente lungo la rotta,
    // baseline 12u = scala della griglia SLOPE), mai sotto upSlopeFloor;
    // in discesa/piano piena velocità.
    upSlopeK: 1.6, upSlopeFloor: 0.55,
    // versati troppo ripidi = ostacolo (scivolamento OPEN_OFFSETS come l'acqua):
    // le montagne si attraversano dai valichi, non si scalano. Misurato:
    // pendenze land p95 ~0.20, max ~0.55 → 0.35 blocca ~0-0.2% della terra.
    steep: 0.35,
    // preferenza valli (non predatori): steering soft verso pendenze basse —
    // i branchi attraversano pianure e valichi. Gradiente di slopeAt su
    // baseline valleyE (4 lookup).
    valleyW: 0.22, valleyE: 24,
    // migrazione stagionale in quota (prede): forza = ∇h × migr × migrK su
    // baseline migrE. Il coefficiente vive in SEASONS[].migr (estate +,
    // inverno −). Soft: non prevale su cibo/fuga/branco.
    migrK: 0.5, migrE: 40,
    // predatori e quota: il prey SOTTO il predatore vale un bonus di score
    // ∝ dislivello (cap predElevCap) in pickPredTarget + boost di velocità
    // in inseguimento quando il target è in quota più bassa (predChaseK,
    // cap predChaseCap): il vantaggio dell'alta quota nel brute.
    predElev: 0.35, predElevCap: 12, predChaseK: 0.01, predChaseCap: 0.12,
    // spawn: celle/cibo non su pendenze oltre spawnSlopeMax (sotto la soglia
    // ostacolo steep: nessuna cella nasce impigliata su un versato).
    spawnSlopeMax: 0.30,
  },
  // issue #11 — sete/idratazione: thirst ∈ [0,1] (0 idratata, 1 letale), vale
  // per tutti e 4 i tipi. La sete cresce a rate/s modulata da stagione e meteo
  // (siccità/ondata accelerano, pioggia rallenta); sopra seekAt la cella cerca
  // il fiume più vicino (steering soft verso il gradiente decrescente di
  // riverDistAt — peso come la preferenza valli, sotto cibo/fuga/branco);
  // dalla sponda (drinkPad oltre la banda riparia) beve e si azzera; a 1
  // morte da disidratazione (ST.thirsty). Le celle non possono entrare in
  // acqua (ostacolo in move()): bevono dalla sponda, dove il rimbalzo le fa
  // scorrere. Tuning conservativo: gate temp/check-balance.mjs decide.
  water: {
    rate: 0.007,                  // sete base per secondo (~143s senza bere = letale)
    // moltiplicatori stagionali [primavera, estate, autunno, inverno]:
    // l'estate asseta di più, l'inverno meno.
    season: [1.0, 1.3, 1.0, 0.6],
    // moltiplicatori meteo (ST.storm.type): siccità/ondata accelerano,
    // pioggia rallenta; la tempesta è neutra (il rischio lì è un altro).
    wx: { storm: 1.0, drought: 2.2, heat: 1.8, rain: 0.4 },
    seekAt: 0.45,                 // sopra questa sete la cella cerca il fiume
    seekW: 0.22,                  // peso steering (come terrain.valleyW: preferenza, non script)
    seekE: 12,                    // baseline del gradiente di riverDistAt (4 lookup)
    drinkPad: 4,                  // bere entro RIVER_W*0.9 + drinkPad dalla sponda
  },
  // Sfida (issue #12): motore di valutazione della modalita' di gioco (js/harmony.js,
  // modulo puro). Numeri SOLO lato gioco: non toccano l'equilibrio della simulazione
  // (la sandbox OBSERVA resta identica). Regole di sopravvivenza = stesso gate del
  // bilanciamento (temp/check-balance.mjs), applicato alle specie attive dello scenario.
  harmony: {
    // Sopravvivenza (condizione di fallimento): prede mai sotto minPrey in alcun
    // campione, predatori/necrofagi mai 0, picco prede >= minPeakPrey.
    surv: { minPrey: 10, minPred: 1, minScav: 1, minPeakPrey: 40 },
    // Pesi delle 4 sub-metriche: totale = media pesata (0-100).
    pesi: { stabilita: 0.25, rete: 0.25, equilibrio: 0.25, benessere: 0.25 },
    // Stabilità: min(variazione relativa cronica CV, peggior crollo dal picco
    // DD) sulle specie "gestite" (prede+predatori: i dec/scav hanno burst
    // strutturali legati alle carcasse — CV misurati 1.2-1.4 su run reali — la
    // loro persistenza e' coperta da rete + gate). CV = std/media (oscillazione
    // continua), DD = max drawdown (crash stagionali/a cascata). tol = banda
    // libera, span = discesa lineare a 0. Riferimento run reale seed 1 (default,
    // overshoot a cap): prey CV .17/DD .42, pred CV .24/DD .87 (crollo 30->4).
    stab: { cvTol: 0.15, cvSpan: 0.4, ddTol: 0.25, ddSpan: 0.5 },
    // Rete viva: frazione di campioni con almeno minVivo individui per specie attiva.
    rete: { minVivo: 1 },
    // Equilibrio trofico: banda del rapporto pred/prey + penalita' di "cap pinning"
    // (prede inchiodate al cap = stato di overshoot con starvation cronica, misurato
    // in PROGRESS: 232-459 morti fame/30s a cap 2000).
    eq: {
      ratioMin: 0.004, ratioMax: 0.05, ratioSpan: 3,     // score 0 a ratioMin/span e ratioMax*span
      capPin: 0.98,                                     // frazione di cap sopra cui "pinning"
      capPinTol: 0.10, capPinMax: 0.50,                 // pinning free / pinning letale (frazione campioni)
      wRatio: 0.6, wCap: 0.4,                           // pesi dei due componenti
    },
    // Benessere = tasso di mortalita' da fame/disidratazione per individuo per
    // secondo (delta dei contatori cumulativi ST.starved/ST.thirsty nei campioni).
    // Pavimento strutturale misurato: ~0.011-0.019/s su OGNI configurazione pre-run
    // (crash invernale foodMul 0.3 + fame cronica; la sete e' densita'-dipendente:
    // 0.003/s a cap 2000 vs 0.0005/s a densita' bassa). tol = target calibrato, max =
    // patologico: pre-run tutti 0-10, le interazioni live (Step 4) sono la leva
    // per scendere sotto. fbTol/fbMax = fallback senza dati di morte (churn prede).
    ben: { tol: 0.002, max: 0.012, fbTol: 0.03, fbMax: 0.25 },
  },
};
// base verde stabile: le stagioni agiscono come ACCENTI a chiazze (accent/accentGate/accentAmt),
// non ripingendo l'isola.
// snowLine (issue #8bis, SOLO visiva — palette scene.js; la neve sta sopra la
// linea + 2.5u di rampa): con le cime a 38-63u (#8ter) il vecchio default 7 imbiancava
// metà isola tutto l'anno. Ciclo stagionale del bianco: estate 16 (solo le
// cime), autunno 10, inverno 6 (tutte le alture) — la neve scende d'inverno.
// migr (issue #8): coef. di migrazione stagionale in quota delle PREDE —
// estate + (salgono), inverno − (scendono); forza = ∇h × migr × CFG.terrain.migrK.
export const SEASONS = [
  { name: '🌸 Primavera', grass: 0x5a9c40, grass2: 0x356e2d, rock: 0x6b6f76, snow: 0xf4f8fb, leaf: 0x36883f, foodMul: 1.0,  speedMul: 1.0,  decayMul: 1.0,  migr: 0, snowLine: 19 },
  { name: '☀️ Estate',    grass: 0x3f7d31, grass2: 0x275a28, rock: 0x757068, snow: 0xf4f8fb, leaf: 0x2a6f34, foodMul: 1.0,  speedMul: 1.0,  decayMul: 1.0,  migr: 1, snowLine: 24 },
  { name: '🍂 Autunno',   grass: 0x8f8b3d, grass2: 0x6f662c, rock: 0x6e685f, snow: 0xf0f5f9, leaf: 0xbf6a2a, accent: 0xb85a22, accentGate: 0.52, accentAmt: 0.55, foodMul: 1.25, speedMul: 0.95, decayMul: 1.0,  migr: 0, snowLine: 17 },
  { name: '❄️ Inverno',   grass: 0x7d9082, grass2: 0x5d7569, rock: 0x74808a, snow: 0xf2f7fb, leaf: 0x7c9690, accent: 0xdce8ee, accentGate: 0.62, accentAmt: 0.38, foodMul: 0.3,  speedMul: 0.8,  decayMul: 1.25, migr: -1, snowLine: 6 },
];

/* ---------- RNG deterministico (mulberry32, stato serializzabile) ---------- */
let _seed = 1, _state = 1;
export function setSeed(s) {
  _seed = (s >>> 0) || 1;
  _state = _seed;                   // nuova run: il flusso riparte dal seed
  try { localStorage.setItem('biomaSeed', String(_seed)); } catch {}
}
export function getSeed() { return _seed; }
/* Stato interno del flusso: un solo intero, serializzabile nel save
   per riprendere la simulazione esatta dov'era stata interrotta (vedi persistence.js). */
export function getRngState() { return _state; }
export function setRngState(v) { _state = (v | 0) || 1; }
export function rng() {
  // mulberry: lo stato è a livello di modulo (prima era in closure)
  _state |= 0; _state = (_state + 0x6D2B79F5) | 0;
  let t = Math.imul(_state ^ (_state >>> 15), 1 | _state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/* RNG mulberry32 LOCALE (stesso algoritmo, flusso indipendente): pergenerazioni
   deterministiche dal seed (terreno/fiumi in terrain.js, vegetazione in
   scene.js) senza toccare il flusso RNG di simulazione (_state sopra). */
export function localRng(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
// Seed iniziale: da URL (?seed=123, condivisibile) > localStorage > random.
// urlSeed() e pura (nessun DOM): cosi i test la esercitano headless.
export function urlSeed(href) {
  try {
    const m = String(href || '').match(/[?&]seed=(\d+)/);
    const v = m ? parseInt(m[1], 10) : 0;
    return (Number.isInteger(v) && v >= 1 && v <= 0xffffffff) ? v >>> 0 : 0;
  } catch { return 0; }
}
{
  let s = 0;
  try { s = urlSeed(typeof location !== 'undefined' ? location.href : ''); } catch {}
  if (!s) {
    try { s = parseInt(localStorage.getItem('biomaSeed'), 10) || 0; } catch {}
  }
  if (!s) s = (Date.now() ^ (Math.random() * 0xffffffff)) >>> 0;
  setSeed(s);
}
export const rand = (a, b) => a + rng() * (b - a);
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

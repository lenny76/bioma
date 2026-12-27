// Stato mutabile condiviso tra i moduli (un solo oggetto + array esportati).
// Contratto: è un singleton di processo per scelta (hot path a zero allocazioni
// e stesso oggetto letto da model/view). Ogni mondo nuovo passa da resetSim()
// (js/sim.js), che azzera contatori, array e RNG; i test di isolamento vivono
// in tests/smoke/11-state.mjs. Non mutare ST fuori da sim.js/host.js/net.js.
import { DAY_LEN, getSeed } from './config.js';

export const ST = {
  simT: DAY_LEN * 0.15, night: 0,
  seasonIdx: 0, seasonBlend: 1,
  paused: false, speed: 1,
  followMode: false, followCell: null, followOffset: null,
  // #22: storm = { type, t, dur, wind, x?, z?, r? }. x/z/r esistono solo per i
  // tipi localizzati (rain > 0): centro e raggio della cella temporalesca;
  // siccità/ondata (e save vecchi senza x/z/r) restano eventi globali.
  storm: null, storms: 0,
  wxNext: null,                        // meteo programmato (telegraph): { at, type, soon }
  rainMem: 0, droughtMem: 0,           // memoria climatica: umidita' dopo pioggia, aridita' dopo siccita'/calore
  fire: null, fires: 0,            // evento di fuoco (dinamica ambientale spaziale)
  immigrazione: 1,                   // valvola Sfida (issue #15): moltiplicatore live sui rate di
                                     // respawn (sim.js). 1 = invariato; reset dal resetSim (mondo
                                     // nuovo = valvola spenta). Non persistita: stato effimero di run.
  generation: 0, mutations: 0, kills: 0, starved: 0, aged: 0,   // aged: #10 morti per senescenza
  thirsty: 0,                          // thirsty: #11 morti per disidratazione
  seed: getSeed(),               // seed RNG corrente (riferimento per la UI)
  // medie dei tratti per tipo, ricalcolate ogni ~1s in sim.js (per la UI)
  avg: { preySpeed: 0, preyEff: 0, preySize: 0, preyRes: 0, predSpeed: 0, predEff: 0, predRes: 0, decSpeed: 0, scavSpeed: 0,
         preyTim: 0, preyHerd: 0, predAgg: 0, predTerr: 0 },
};
export const preyCells = [], predCells = [], decCells = [], scavCells = [], foodList = [];
export const carcasses = [], popHistory = [];

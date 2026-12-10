// Stato mutabile condiviso tra i moduli (un solo oggetto + array esportati)
import { DAY_LEN } from './config.js';

export const ST = {
  simT: DAY_LEN * 0.15, night: 0,
  seasonIdx: 0, seasonBlend: 1, seasonTrans: false,
  paused: false, speed: 1, insideMode: false,
  followMode: false, followCell: null, followOffset: null,
  storm: null, storms: 0,
  generation: 0, mutations: 0, kills: 0, starved: 0,
};
export const preyCells = [], predCells = [], decCells = [], foodList = [];
export const flashes = [], carcasses = [], popHistory = [];

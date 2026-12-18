// Genera js/version.js con il timestamp dell'ultima build: AAAA.MM.GG.HH.mm (ora locale).
// Gli script npm (dev/build/build:single) lo lanciano prima del bundling, così la versione
// in HUD (#stat-version) coincide con l'avvio/build avviato.
// Il file è TRACCIATO: GitHub Pages serve i sorgenti su main, quindi il sito live mostra
// l'ultima versione committata — il flusso corretto è build -> commit -> push.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const d = new Date();
const p2 = n => String(n).padStart(2, '0');
const stamp = `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())}.${p2(d.getHours())}.${p2(d.getMinutes())}`;

const content = `// Versione build — file GENERATO da scripts/set-version.mjs (npm run dev/build/build:single).
// Non editare a mano: viene sovrascritto a ogni avvio. Formato AAAA.MM.GG.HH.mm (ora locale).
// La UI la mostra in HUD (js/ui.js -> #stat-version); lo smoke test ne verifica il formato.
export const VERSION = '${stamp}';
`;

writeFileSync(path.join(root, 'js', 'version.js'), content);
console.log(`[version] ${stamp}`);
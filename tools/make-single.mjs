// Genera dist/bioma.html: UN singolo file HTML con JS+CSS inlined — si apre anche da
// file:// (doppio clic) senza server. Da usare DOPO `vite build`.
// Uso: node tools/make-single.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const proj = path.dirname(root);
const dist = path.join(proj, 'dist');

let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');

// script bundle -> inline (escape difensivo di </script dentro il JS).
// In build Vite usa base relativa './assets/…' (Pages in sottopath): accetta
// sia './assets/' sia '/assets/'.
html = html.replace(/<script type="module" crossorigin src="(?:\.\/|\/)?(assets\/[^"]+\.js)"><\/script>/, (m, src) => {
  const js = fs.readFileSync(path.join(dist, src), 'utf8');
  return `<script type="module">\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>`;
});
// stylesheet -> inline
html = html.replace(/<link rel="stylesheet" crossorigin href="(?:\.\/|\/)?(assets\/[^"]+\.css)">/, (m, href) => {
  const css = fs.readFileSync(path.join(dist, href), 'utf8');
  return `<style>\n${css}\n</style>`;
});
if (/<script[^>]+src=|<link[^>]+href="(?:\.\/|\/)?assets\//.test(html)) {
  console.error('[single] ERRORE: asset esterni residui nel single-file (aggiornare tools/make-single.mjs)');
  process.exit(1);
}
// l'importmap non serve più: il bundle è self-contained (three è dentro)
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\n?/, '');

const out = path.join(dist, 'bioma.html');
fs.writeFileSync(out, html);
console.log(`[single] ${out} — ${(fs.statSync(out).size / 1024).toFixed(0)} kB`);
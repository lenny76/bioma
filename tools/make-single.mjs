// Genera dist/bioma.html: UN singolo file HTML con CSS inlined (minificato) e
// bundle JS minificato + compresso gzip (base64) scompattato al volo con
// DecompressionStream: apre da file:// (doppio clic) senza server e riduce
// sensibilmente il peso rispetto al JS inline non compresso (issue #26).
// Da usare DOPO `vite build`. Uso: node tools/make-single.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

// esbuild e' presente in node_modules come dipendenza di Vite; se manca si
// prosegue con i sorgenti non minificati (fallback).
let esbuild = null;
try { esbuild = await import('esbuild'); } catch { esbuild = null; }

const root = path.dirname(fileURLToPath(import.meta.url));
const proj = path.dirname(root);
const dist = path.join(proj, 'dist');

const kb = (n) => (n / 1024).toFixed(0);

function minifyJs(code) {
  if (!esbuild || typeof esbuild.transformSync !== 'function') return code;
  try {
    return esbuild.transformSync(code, {
      loader: 'js',
      minify: true,
      target: ['es2020'],
      format: 'esm',
      legalComments: 'none',
    }).code;
  } catch (err) {
    console.warn(`[single] minify JS fallito, uso sorgente originale: ${err && err.message ? err.message : err}`);
    return code;
  }
}

function minifyCss(code) {
  if (!esbuild || typeof esbuild.transformSync !== 'function') return code;
  try {
    return esbuild.transformSync(code, { loader: 'css', minify: true }).code;
  } catch (err) {
    console.warn(`[single] minify CSS fallito, uso sorgente originale: ${err && err.message ? err.message : err}`);
    return code;
  }
}

let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const indexBytes = Buffer.byteLength(html, 'utf8');
let jsBefore = 0, jsAfter = 0, cssBefore = 0, cssAfter = 0;
let gzBytes = 0, b64Bytes = 0;

// script bundle -> payload gzip base64 + loader che lo importa da Blob URL.
// In build Vite usa base relativa './assets/.': accetta './assets/' e '/assets/'.
html = html.replace(/<script type="module" crossorigin src="(?:\.\/|\/)?(assets\/[^"]+\.js)"><\/script>/, (m, src) => {
  const js = fs.readFileSync(path.join(dist, src), 'utf8');
  jsBefore += Buffer.byteLength(js, 'utf8');
  const min = minifyJs(js);
  jsAfter += Buffer.byteLength(min, 'utf8');
  // gzip: il bundle three+app e' molto ripetitivo, la compressione taglia
  // ~60% del peso; base64 aggiunge ~33% ma il file resta molto piu' piccolo.
  const gz = zlib.gzipSync(Buffer.from(min, 'utf8'), { level: 9 });
  gzBytes += gz.length;
  const b64 = gz.toString('base64');
  b64Bytes += b64.length;
  const loader = [
    '<script type="application/octet-stream" id="bioma-bundle">',
    b64,
    '</script>',
    '<script type="module">',
    '(async()=>{',
    'const t=document.getElementById("bioma-bundle").textContent.trim();',
    'const s=atob(t),u=new Uint8Array(s.length);',
    'for(let i=0;i<s.length;i++)u[i]=s.charCodeAt(i);',
    'let code;',
    'try{',
    'if(typeof DecompressionStream!=="undefined"){',
    'const d=new DecompressionStream("gzip");',
    'code=await new Response(new Blob([u]).stream().pipeThrough(d)).text();',
    '}',
    '}catch(e){}',
    'if(!code){document.documentElement.setAttribute("data-bioma-error","decode");return;}',
    'const url=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));',
    'try{await import(url);}finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}',
    '})();',
    '</script>',
  ].join('\n');
  return loader;
});

// stylesheet -> inline (minificato)
html = html.replace(/<link rel="stylesheet" crossorigin href="(?:\.\/|\/)?(assets\/[^"]+\.css)">/, (m, href) => {
  const css = fs.readFileSync(path.join(dist, href), 'utf8');
  cssBefore += Buffer.byteLength(css, 'utf8');
  const min = minifyCss(css);
  cssAfter += Buffer.byteLength(min, 'utf8');
  return `<style>\n${min}\n</style>`;
});

if (!jsBefore) {
  console.error('[single] ERRORE: bundle JS non trovato in dist/index.html');
  process.exit(1);
}

// Il single-file deve restare autosufficiente: via i link a manifest/icone PWA
// (nel build multi-file stanno in dist/, qui non servono e non devono restare residui).
html = html.replace(/<link\b[^>]*\brel=["'](?:manifest|apple-touch-icon)["'][^>]*>\s*/gi, '');

if (/<script[^>]+src=|<link[^>]+href="(?:\.\/|\/)?assets\//.test(html)) {
  console.error('[single] ERRORE: asset esterni residui nel single-file (aggiornare tools/make-single.mjs)');
  process.exit(1);
}
// l'importmap non serve piu': il bundle e' self-contained (three e' dentro)
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\n?/, '');

const out = path.join(dist, 'bioma.html');
fs.writeFileSync(out, html);
const outBytes = fs.statSync(out).size;
const beforeBytes = indexBytes + jsBefore + cssBefore;
console.log(`[single] JS: ${kb(jsBefore)} kB -> ${kb(jsAfter)} kB (min) -> ${kb(gzBytes)} kB (gzip) -> ${kb(b64Bytes)} kB (base64)`);
console.log(`[single] CSS: ${kb(cssBefore)} kB -> ${kb(cssAfter)} kB`);
console.log(`[single] ${out}: ${kb(outBytes)} kB (prima, JS+CSS non compressi: ${kb(beforeBytes)} kB; -${Math.max(0, Math.round((1 - outBytes / beforeBytes) * 100))}%)`);

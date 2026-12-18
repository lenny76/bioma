import fs from 'node:fs';
import path from 'node:path';

// Versione vendorizzata: aggiorna qui (o passa THREE_VERSION=0.x.y) e ri-esegui.
const VERSION = process.env.THREE_VERSION || '0.187.0';
const BASE = `https://cdn.jsdelivr.net/npm/three@${VERSION}`;
const FILES = [
  'LICENSE',
  'build/three.core.js',
  'build/three.module.js',
  'examples/jsm/controls/OrbitControls.js',
  'examples/jsm/postprocessing/EffectComposer.js',
  'examples/jsm/postprocessing/RenderPass.js',
  'examples/jsm/postprocessing/UnrealBloomPass.js',
  'examples/jsm/postprocessing/Pass.js',
  'examples/jsm/postprocessing/ShaderPass.js',
  'examples/jsm/postprocessing/MaskPass.js',
  'examples/jsm/shaders/CopyShader.js',
  'examples/jsm/shaders/LuminosityHighPassShader.js',
];

const root = path.resolve('vendor/three');
fs.rmSync(root, { recursive: true, force: true });

for (const rel of FILES) {
  const res = await fetch(`${BASE}/${rel}`);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${rel}`);
  const text = await res.text();
  const dest = path.join(root, rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, text);
  console.log(`ok ${rel} (${(text.length / 1024).toFixed(1)} KB)`);
}

// Verifica che tutte le import negli addon risolvano.
// Commenti esclusi (gli esempi JSDoc citano spec 'three/addons/...' non risolvibili su disco);
// gli spec 'three/addons/...' reali sono risolti via importmap/alias -> examples/jsm/.
const missing = [];
for (const rel of FILES.filter(f => f.startsWith('examples/'))) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  const re = /from\s+['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const spec = m[1];
    if (spec === 'three') continue;
    const target = spec.startsWith('three/addons/')
      ? path.join(root, 'examples/jsm', spec.slice('three/addons/'.length))
      : path.resolve(path.dirname(path.join(root, rel)), spec);
    if (!fs.existsSync(target)) missing.push(`${rel} -> ${spec}`);
  }
}
if (missing.length) {
  console.error('IMPORT MANCANTE:\n' + missing.join('\n'));
  process.exit(1);
}
console.log('tutte le import relative risolvono — vendor OK');

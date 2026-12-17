// Vite per il client: dev HMR + build. Risolve 'three'/'three/addons' sul vendor locale
// (nessun CDN, nessuna dipendenza npm da three). Proxy /ws verso il server di simulazione.
import { defineConfig } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    // ordine: 'three/addons/' prima di 'three' (altrimenti il prefisso 'three' wins)
    alias: [
      { find: /^three\/addons\//, replacement: path.join(root, 'vendor/three/examples/jsm/') },
      { find: /^three$/, replacement: path.join(root, 'vendor/three/build/three.module.js') },
    ],
  },
  server: {
    port: 5173,
    proxy: {
      // WebSocket del server di simulazione (stesso path usato dal client)
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
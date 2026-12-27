// Genera le icone PWA (issue #25) proceduralmente con Node puro (solo zlib built-in,
// nessuna dipendenza): public/icons/icon-{192,512}{,-maskable}.png
// Sfondo scuro #0a1420, alone teal, cellula organica verde-ciano.
// Uso: node tools/gen-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const proj = path.dirname(root);
const outDir = path.join(proj, 'public', 'icons');

/* ---------- PNG encoder minimale (RGBA 8 bit, filtro 0) ---------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // color type RGBA
  ihdr[10] = 0;  // compression
  ihdr[11] = 0;  // filter
  ihdr[12] = 0;  // interlace
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const dst = y * (stride + 1);
    raw[dst] = 0; // filtro None
    rgba.copy(raw, dst + 1, y * stride, y * stride + stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- disegno procedurale ---------- */
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (a, b, t) => a + (b - a) * t;
function smoothstep(e0, e1, x) {
  if (e0 === e1) return x < e0 ? 0 : 1;
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}
function mixRgb(out, rgb, t) {
  out[0] = mix(out[0], rgb[0], t);
  out[1] = mix(out[1], rgb[1], t);
  out[2] = mix(out[2], rgb[2], t);
}

// colore di un punto in coordinate normalizzate u,v in [-1,1] (0,0 = centro icona)
function shade(u, v, size, maskable) {
  const px = 2 / size;             // ampiezza di 1 pixel in coordinate normalizzate
  const aa = px * 1.4;

  // alpha del contenitore: angoli arrotondati per "any", square pieno per maskable
  let cornerA = 1;
  if (!maskable) {
    const half = 0.94, rad = 0.20;
    const qx = Math.abs(u) - (half - rad), qy = Math.abs(v) - (half - rad);
    const dx = Math.max(qx, 0), dy = Math.max(qy, 0);
    const sd = Math.hypot(dx, dy) + Math.min(Math.max(qx, qy), 0) - rad;
    cornerA = 1 - smoothstep(-aa, aa, sd);
  }

  // sfondo #0a1420 + alone teal/ciano
  const col = [10, 20, 32];
  const r0 = Math.hypot(u, v);
  const glow = Math.exp(-(r0 * r0) / (0.62 * 0.62)) * 0.62;
  const g2 = Math.exp(-(((u - 0.34) ** 2 + (v - 0.36) ** 2)) / 0.26) * 0.28;
  mixRgb(col, [18, 112, 122], clamp01(glow));
  mixRgb(col, [28, 150, 150], clamp01(g2) * 0.6);

  // cellula organica (blob polare)
  const R0 = maskable ? 0.50 : 0.58;
  const theta = Math.atan2(v, u);
  const wobble = 0.10 * Math.sin(3 * theta + 0.7) + 0.055 * Math.cos(5 * theta - 0.4) + 0.025 * Math.sin(7 * theta + 1.3);
  const rr = R0 * (1 + wobble);
  const cellA = 1 - smoothstep(rr - aa, rr + aa, r0);

  // alone attorno alla membrana
  const halo = Math.exp(-(((r0 - rr) / 0.09) ** 2)) * 0.42;
  mixRgb(col, [45, 225, 190], clamp01(halo));

  if (cellA > 0.001) {
    const t = clamp01(r0 / rr);
    // riempimento: nucleo luminoso -> bordo verde-ciano
    const fill = [mix(140, 30, t), mix(255, 205, t), mix(212, 150, t)];
    // seconda sfumatura verso il bordo
    mixRgb(fill, [16, 150, 124], smoothstep(0.55, 1.0, t) * 0.85);

    // membrana: anello luminoso vicino al bordo
    const ring = smoothstep(rr - 0.085, rr - 0.045, r0) * (1 - smoothstep(rr - 0.012, rr + 0.008, r0));
    mixRgb(fill, [185, 255, 232], ring * 0.85);

    // nucleo
    const nx = -0.10 * R0, ny = -0.08 * R0;
    const nr = R0 * 0.27;
    const nd = Math.hypot(u - nx, v - ny);
    const nucA = 1 - smoothstep(nr - aa, nr + aa, nd);
    if (nucA > 0.001) {
      const core = [205, 255, 236];
      mixRgb(core, [110, 238, 200], 1 - clamp01(nd / nr));
      mixRgb(fill, core, nucA * 0.92);
    }
    // nucleolo
    const nucleolusA = 1 - smoothstep(nr * 0.38 - aa, nr * 0.38 + aa, nd);
    if (nucleolusA > 0.001) mixRgb(fill, [30, 175, 150], nucleolusA * 0.7);

    // organelli (piccoli corpuscoli)
    const orgs = [
      [0.44 * R0, 0.16 * R0, 0.075 * R0],
      [-0.30 * R0, 0.44 * R0, 0.058 * R0],
      [0.14 * R0, -0.46 * R0, 0.052 * R0],
      [-0.46 * R0, -0.24 * R0, 0.045 * R0],
    ];
    for (const [ox, oy, orad] of orgs) {
      const od = Math.hypot(u - ox, v - oy);
      const oa = (1 - smoothstep(orad - aa, orad + aa, od)) * 0.78;
      if (oa > 0.001) mixRgb(fill, [24, 186, 156], oa);
    }
    // riflesso speculare in alto a sinistra
    const hd = Math.hypot(u + 0.26 * R0, v + 0.30 * R0);
    const hr = 0.13 * R0;
    const ha = (1 - smoothstep(hr - aa, hr + aa, hd)) * 0.28;
    if (ha > 0.001) mixRgb(fill, [235, 255, 250], ha);

    mixRgb(col, fill, cellA);
  }

  return [col[0], col[1], col[2], cornerA * 255];
}

function renderIcon(size, maskable) {
  const SS = 2; // supersampling 2x2
  const rgba = Buffer.alloc(size * size * 4);
  const inv = 1 / (size * SS);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = ((x * SS + sx + 0.5) * inv) * 2 - 1;
          const v = ((y * SS + sy + 0.5) * inv) * 2 - 1;
          const c = shade(u, v, size, maskable);
          r += c[0]; g += c[1]; b += c[2]; a += c[3];
        }
      }
      const n = SS * SS;
      const o = (y * size + x) * 4;
      rgba[o] = Math.max(0, Math.min(255, Math.round(r / n)));
      rgba[o + 1] = Math.max(0, Math.min(255, Math.round(g / n)));
      rgba[o + 2] = Math.max(0, Math.min(255, Math.round(b / n)));
      rgba[o + 3] = Math.max(0, Math.min(255, Math.round(a / n)));
    }
  }
  return encodePng(size, size, rgba);
}

/* ---------- verifica PNG (magic + IHDR) ---------- */
function verifyPng(file, size) {
  const buf = fs.readFileSync(file);
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < sig.length; i++) {
    if (buf[i] !== sig[i]) throw new Error(`${file}: magic PNG non valido`);
  }
  if (buf.toString('ascii', 12, 16) !== 'IHDR') throw new Error(`${file}: IHDR mancante`);
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (w !== size || h !== size) throw new Error(`${file}: dimensioni ${w}x${h} != ${size}x${size}`);
  if (buf[24] !== 8 || buf[25] !== 6) throw new Error(`${file}: formato inatteso (bit depth ${buf[24]}, color type ${buf[25]})`);
  // controlla che termini con IEND
  if (buf.toString('ascii', buf.length - 8, buf.length - 4) !== 'IEND') throw new Error(`${file}: IEND mancante`);
  return { w, h, bytes: buf.length };
}

/* ---------- main ---------- */
fs.mkdirSync(outDir, { recursive: true });
const jobs = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'icon-192-maskable.png', size: 192, maskable: true },
  { file: 'icon-512-maskable.png', size: 512, maskable: true },
];
for (const job of jobs) {
  const png = renderIcon(job.size, job.maskable);
  const out = path.join(outDir, job.file);
  fs.writeFileSync(out, png);
  const info = verifyPng(out, job.size);
  console.log(`[icons] ${job.file} — ${info.w}x${info.h}, ${(info.bytes / 1024).toFixed(1)} kB`);
}
console.log(`[icons] OK: ${jobs.length} icone in ${outDir}`);

// TAA-lite (issue #3) + output pipeline: smoothing temporale della catena post.
// A zoom max le cellule sono puntini sub-pixel: il loro MOTTO (interpolato dal
// server a 10Hz) produce aliasing temporale = shimmer. FXAA/MSAA sono filtri
// SPAZIALI: non risolvono lo shimmer temporale. Qui si miscela il frame
// corrente con la storia (EMA) -> smoothing TEMPORALE senza reproiezione. Il
// blend e' gated dalla distanza camera->target: 0 da vicino (niente ghosting
// sul gameplay), pieno da lontano (dove lo shimmer vive). Se la camera si muove
// il blend si azzera.
// L'ultimo pass (copy) fa anche da output pipeline: FXAA-lite, ACES filmic,
// color grade (saturazione/contrasto/split-tone), vignettatura e grana, poi
// conversione linear -> sRGB. Tutto in un solo fullscreen pass.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { clamp } from './config.js';

const VERT = 'varying vec2 vUv;' +
  'void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';

const COPY_FRAG = [
  'uniform sampler2D tDiffuse;',
  'uniform vec2 uTexel;',
  'uniform float uTime;',
  'uniform float uExposure;',
  'uniform float uSaturation;',
  'uniform float uContrast;',
  'uniform float uVignette;',
  'uniform float uGrain;',
  'uniform float uFxaa;',
  'varying vec2 vUv;',
  'float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }',
  'vec3 sampleSafe(vec2 uv){ return texture2D(tDiffuse, clamp(uv, vec2(0.0), vec2(1.0))).rgb; }',
  // ACES filmic (Narkowicz): compressione HDR pulita con alte luci morbide
  'vec3 aces(vec3 x){',
  '  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;',
  '  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);',
  '}',
  'vec3 lin2srgb(vec3 c){',
  '  c = max(c, vec3(0.0));',
  '  vec3 hi = 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055;',
  '  return mix(hi, c * 12.92, step(c, vec3(0.0031308)));',
  '}',
  'void main(){',
  '  vec3 col = sampleSafe(vUv);',
  // FXAA-lite: se il contrasto locale e' alto (bordi di alberi/creste) mescola
  // leggermente con la media dei 4 vicini; 5 tap totali, nessun pass extra.
  '  if (uFxaa > 0.5) {',
  '    vec2 px = uTexel;',
  '    vec3 cN = sampleSafe(vUv + vec2(0.0, px.y));',
  '    vec3 cS = sampleSafe(vUv - vec2(0.0, px.y));',
  '    vec3 cE = sampleSafe(vUv + vec2(px.x, 0.0));',
  '    vec3 cW = sampleSafe(vUv - vec2(px.x, 0.0));',
  '    float lc = luma(col), lN = luma(cN), lS = luma(cS), lE = luma(cE), lW = luma(cW);',
  '    float lMin = min(lc, min(min(lN, lS), min(lE, lW)));',
  '    float lMax = max(lc, max(max(lN, lS), max(lE, lW)));',
  '    float edge = smoothstep(0.035, 0.28, lMax - lMin);',
  '    vec3 avg = (cN + cS + cE + cW) * 0.25;',
  '    col = mix(col, avg, edge * 0.42);',
  '  }',
  // HDR -> LDR (esposizione + ACES) e linear -> sRGB
  '  col = lin2srgb(aces(col * uExposure));',
  // color grade in spazio display: saturazione, contrasto a S, split-tone
  '  float l = luma(col);',
  '  col = mix(vec3(l), col, uSaturation);',
  '  col = mix(col, col * col * (3.0 - 2.0 * col), uContrast);',
  '  col += vec3(-0.012, 0.004, 0.018) * (1.0 - l);',
  '  col += vec3(0.016, 0.006, -0.014) * smoothstep(0.55, 1.0, l);',
  // vignettatura cinematografica (piu' marcata ai bordi/angoli)
  '  vec2 q = (vUv - 0.5) * vec2(1.25, 1.0);',
  '  col *= clamp(1.0 - dot(q, q) * uVignette, 0.0, 1.0);',
  // grana pellicola leggerissima (evita banding del cielo e da' "film look")
  '  float n = fract(sin(dot(gl_FragCoord.xy + vec2(uTime * 61.7, uTime * 23.3), vec2(12.9898, 78.233))) * 43758.5453);',
  '  col += (n - 0.5) * uGrain;',
  '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
  '}',
].join('\n');

export class TaaPass extends Pass {
  constructor(camera, controls) {
    super();
    this.camera = camera;
    this.controls = controls;
    this.blend = 0;          // blend effettivo dell'ultimo frame (per debug)
    this.temporalEnabled = true; // false = TAA temporale spento (qualita' bassa); il pass resta per ACES/grade/FXAA
    this.cur = 0;            // indice dello storico valido
    this.rt = [null, null];  // ping-pong (lazily, da readBuffer in render)
    this._prev = new THREE.Vector3(NaN, NaN, NaN); // NaN: primo frame, no moto
    this._mixMat = new THREE.ShaderMaterial({
      uniforms: { tCurrent: { value: null }, tHistory: { value: null }, uBlend: { value: 0 } },
      vertexShader: VERT,
      fragmentShader:
        'uniform sampler2D tCurrent; uniform sampler2D tHistory; uniform float uBlend; varying vec2 vUv;' +
        'void main(){ gl_FragColor = mix( texture2D(tCurrent, vUv), texture2D(tHistory, vUv), uBlend ); }',
      depthTest: false, depthWrite: false,
    });
    this._copyMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uTexel: { value: new THREE.Vector2(1 / 1440, 1 / 900) },
        uTime: { value: 0 },
        uExposure: { value: 1.0 },
        uSaturation: { value: 1.05 },
        uContrast: { value: 0.10 },
        uVignette: { value: 0.42 },
        uGrain: { value: 0.010 },
        uFxaa: { value: 1 },
      },
      vertexShader: VERT,
      fragmentShader: COPY_FRAG,
      depthTest: false, depthWrite: false,
    });
    this._quad = new FullScreenQuad(this._mixMat);
  }

  setExposure(v) { this._copyMat.uniforms.uExposure.value = v; }
  setFxaa(on) { this._copyMat.uniforms.uFxaa.value = on ? 1 : 0; }
  // issue #23: il preset grafico basso spegne solo la miscela temporale;
  // l'output pipeline (ACES/sRGB/grade/FXAA) continua a girare.
  setTemporal(on) { this.temporalEnabled = !!on; }

  /* RT al size reale del buffer del composer (include il pixelRatio): il
     resize happen ad ogni frame, la ricreazione solo al cambio di size. */
  _ensure(w, h, type) {
    if (this.rt[0] && this.rt[0].width === w && this.rt[0].height === h) return;
    for (const rt of this.rt) if (rt) rt.dispose();
    const opts = { type, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, stencilBuffer: false };
    this.rt = [new THREE.WebGLRenderTarget(w, h, opts), new THREE.WebGLRenderTarget(w, h, opts)];
    this.cur = 0;
  }

  render(renderer, writeBuffer, readBuffer) {
    this._ensure(readBuffer.width, readBuffer.height, readBuffer.texture.type);
    // gate distanza: 0 <= 950u (gameplay), rampa 950->1350, max 0.8 (zoom max 1600)
    const d = this.camera.position.distanceTo(this.controls.target);
    let b = clamp((d - 950) / 400, 0, 1) * 0.8;
    // gate moto: camera spostata di >0.5u/frame -> output nitido, history = corrente
    if (this._prev.distanceToSquared(this.camera.position) > 0.25) b = 0;
    // temporal disabilitato dal preset grafico (bassa): niente miscela con la storia
    if (!this.temporalEnabled) b = 0;
    this._prev.copy(this.camera.position);
    this.blend = b;
    const nxt = 1 - this.cur;
    // 1) mix(current, history) -> storico nxt
    this._mixMat.uniforms.tCurrent.value = readBuffer.texture;
    this._mixMat.uniforms.tHistory.value = this.rt[this.cur].texture;
    this._mixMat.uniforms.uBlend.value = b;
    this._quad.material = this._mixMat;
    renderer.setRenderTarget(this.rt[nxt]);
    this._quad.render(renderer);
    // 2) blit con output pipeline (FXAA + ACES + grade + sRGB) -> screen/writeBuffer
    const u = this._copyMat.uniforms;
    u.tDiffuse.value = this.rt[nxt].texture;
    u.uTexel.value.set(1 / readBuffer.width, 1 / readBuffer.height);
    u.uTime.value = (typeof performance !== 'undefined' ? performance.now() : Date.now()) * 0.001;
    this._quad.material = this._copyMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this._quad.render(renderer);
    this.cur = nxt;
  }

  dispose() {
    for (const rt of this.rt) if (rt) rt.dispose();
    this._mixMat.dispose();
    this._copyMat.dispose();
    this._quad.dispose();
  }
}

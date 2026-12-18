// TAA-lite (issue #3): smoothing temporale della catena post.
// A zoom max le cellule sono puntini sub-pixel: il loro MOTTO (interpolato dal
// server a 10Hz) produce aliasing temporale = shimmer. FXAA/MSAA sono filtri
// SPAZIALI: non risolvono lo shimmer temporale (consenso three.js/forum). Qui
// si miscela il frame corrente con la storia (EMA) -> smoothing TEMPORALE senza
// reproiezione. Il blend e' gated dalla distanza camera->target: 0 da vicino
// (niente ghosting sul gameplay), pieno da lontano (dove lo shimmer vive).
// Se la camera si muove (orbit/pan) il blend si azzera: l'output resta nitido
// e la storia viene aggiornata ogni frame -> alla ripresa non c'e' ghost stantio.
// Due RT HalfFloat (stesso type dei buffer del composer) in ping-pong:
// mix(current, history) -> history[nxt], poi blit di history[nxt] -> output.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { clamp } from './config.js';

const VERT = 'varying vec2 vUv;' +
  'void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }';

export class TaaPass extends Pass {
  constructor(camera, controls) {
    super();
    this.camera = camera;
    this.controls = controls;
    this.blend = 0;          // blend effettivo dell'ultimo frame (per debug)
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
      uniforms: { tDiffuse: { value: null } },
      vertexShader: VERT,
      // OUTPUT: dal r152+ three NON applica la conversione sRGB quando si
      // renderizza su un render target (il composer lavora in linearita':
      // outputColorSpace -> workingColorSpace). Il blit finale verso lo schermo
      // DEVE convertire linear->sRGB, altrimenti l'intera scena si stampa scura
      // (mezzitoni schiacciati ~2x). Da quando TAA e' l'ultimo pass ha rubato
      // renderToScreen a bloom (che prima blitta(va) l'input con un
      // MeshBasicMaterial -> conversione applicata): senza questi chunk il sito
      // live era buio. I chunk sono no-op quando la destinazione e' un RT
      // (identita'): corretti in entrambi i casi, stesso effetto di OutputPass.
      fragmentShader:
        'uniform sampler2D tDiffuse; varying vec2 vUv;' +
        'void main(){ gl_FragColor = texture2D( tDiffuse, vUv );\n' +
        '#include <tonemapping_fragment>\n' +
        '#include <colorspace_fragment>\n' +
        ' }',
      depthTest: false, depthWrite: false,
    });
    this._quad = new FullScreenQuad(this._mixMat);
  }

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
    // 2) blit dello storico misto -> screen (ultimo pass) o writeBuffer
    this._copyMat.uniforms.tDiffuse.value = this.rt[nxt].texture;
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

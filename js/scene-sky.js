// Cielo atmosferico (browser-only, three.js): cupola con gradiente giorno/notte
// + disco/alone solare, luna con alone, stelle con twinkle e strato di nuvole
// procedurali. Un solo ShaderMaterial per la cupola (costo GPU basso), texture
// canvas generate una volta con RNG locale (nessun consumo dell'RNG di sim).
import * as THREE from 'three';
import { localRng, TAU } from './config.js';

const SKY_R = 3400;

const SKY_VERT =
  'varying vec3 vDir;' +
  'void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const SKY_FRAG = [
  'uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGround;',
  'uniform vec3 uSunDir; uniform vec3 uMoonDir; uniform vec3 uSunColor;',
  'uniform float uSunVis; uniform float uMoonVis; uniform float uAtmo; uniform float uFlash;',
  'varying vec3 vDir;',
  'void main(){',
  '  vec3 d = normalize(vDir);',
  // gradiente verticale: orizzonte -> zenit, sotto l'orizzonte sfuma nel colore del mare
  '  float h = clamp(d.y, -0.2, 1.0);',
  '  float t = pow(smoothstep(-0.02, 0.30, h), 0.55);',
  '  vec3 col = mix(uHorizon, uZenith, t);',
  '  col = mix(col, uGround, smoothstep(0.0, -0.2, d.y));',
  // fasce di foschia orizzontale (piu densa vicino all'orizzonte)
  '  float haze = exp(-abs(d.y) * 9.0);',
  '  col = mix(col, uHorizon * 1.04, haze * 0.10);',
  // sole: alone ampio + disco HDR (bloom)
  '  float sd = max(dot(d, normalize(uSunDir)), 0.0);',
  '  float glow = pow(sd, 6.0) * 0.22 + pow(sd, 48.0) * 0.65 + pow(sd, 360.0) * 1.5;',
  '  col += uSunColor * glow * uSunVis * uAtmo;',
  '  float disk = smoothstep(0.99955, 0.99985, sd) * uSunVis;',
  '  col = mix(col, uSunColor * 5.0, disk);',
  // luna: alone freddo + disco luminoso (il mesh della luna aggiunge i crateri)
  '  float md = max(dot(d, normalize(uMoonDir)), 0.0);',
  '  col += vec3(0.42, 0.60, 0.95) * (pow(md, 16.0) * 0.16 + pow(md, 120.0) * 0.42) * uMoonVis;',
  // lampo: schiarita bianco-azzurra del cielo (più intensa verso lo zenit)
  '  col += vec3(0.72, 0.84, 1.0) * uFlash * (0.55 + 0.45 * smoothstep(-0.05, 0.5, d.y));',
  // dithering leggero per evitare banding del gradiente
  '  col += (fract(sin(dot(d.xz, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.004;',
  '  gl_FragColor = vec4(col, 1.0);',
  '}',
].join('\n');

/* Texture nuvole: campo fbm procedurale con vuoti di cielo azzurro (non un
   velo bianco uniforme), tileable in U, con ombreggiatura interna per volume. */
function makeCloudTexture() {
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const img = c.createImageData(W, H);
  const hash = (ix, iy, s) => {
    let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(s, 1442695041)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const vnoise = (x, y, perX, s) => {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const x0 = ((ix % perX) + perX) % perX, x1 = (x0 + 1) % perX;
    const a = hash(x0, iy, s), b = hash(x1, iy, s), d = hash(x0, iy + 1, s), e = hash(x1, iy + 1, s);
    return a + (b - a) * ux + (d - a) * uy + (a - b - d + e) * ux * uy;
  };
  const fbm = (x, y, perX, s) => {
    let v = 0, amp = 0.5, f = 1, tot = 0;
    for (let o = 0; o < 5; o++) {
      v += amp * vnoise(x * f, y * f, perX * f, s + o * 37);
      tot += amp; amp *= 0.52; f *= 2.03;
    }
    return v / tot;
  };
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 0; y < H; y++) {
    const v = y / (H - 1);
    // maschera di latitudine: nuvole tra orizzonte e zenit, diradate ai poli
    const lat = smooth(0.02, 0.16, v) * smooth(1.0, 0.82, v);
    for (let x = 0; x < W; x++) {
      const u = x / W;
      const n = fbm(u * 7.0, v * 3.6, 7, 11);
      const d = fbm(u * 17.0 + 3.1, v * 8.0 + 1.7, 17, 53);
      let field = n * 0.78 + d * 0.22;
      // soglia: ampi vuoti sereni + cumuli definiti con bordi frastagliati
      const a = smooth(0.50, 0.65, field) * lat;
      // ombreggiatura: base piu scura, sommita luminosa (volume)
      const lit = 0.70 + 0.30 * smooth(0.46, 0.78, d + (field - 0.55) * 0.6);
      const col = Math.round(255 * lit);
      const o = (y * W + x) * 4;
      img.data[o] = col; img.data[o + 1] = col; img.data[o + 2] = Math.round(255 * (lit * 0.97 + 0.03));
      img.data[o + 3] = Math.round(a * 255);
    }
  }
  c.putImageData(img, 0, 0);
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.wrapS = THREE.RepeatWrapping;
  // anche in verticale: ai poli la maschera di latitudine porta l'alpha a 0,
  // quindi lo scroll di offset.y resta senza cuciture
  tx.wrapT = THREE.RepeatWrapping;
  tx.anisotropy = 2;
  return tx;
}

function makeMoonTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.fillStyle = '#dbe7f3';
  c.fillRect(0, 0, S, S);
  // leggero chiaroscuro e crateri con ombra interna
  const g = c.createRadialGradient(S * 0.35, S * 0.32, S * 0.08, S * 0.5, S * 0.5, S * 0.62);
  g.addColorStop(0, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.65, 'rgba(210,224,240,0.15)');
  g.addColorStop(1, 'rgba(120,145,175,0.45)');
  c.fillStyle = g; c.fillRect(0, 0, S, S);
  const rnd = localRng(0x3001);
  for (let i = 0; i < 36; i++) {
    const x = rnd() * S, y = rnd() * S, r = 3 + rnd() * rnd() * 26;
    c.fillStyle = 'rgba(105,132,162,0.42)';
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(240,247,255,0.35)';
    c.beginPath(); c.arc(x - r * 0.18, y - r * 0.18, r * 0.68, 0, Math.PI * 2); c.fill();
  }
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}

/* Arcobaleno (issue #38): texture canvas con semicerchio di bande morbide,
   additiva e trasparente, mostrata dopo la pioggia quando torna il sole. */
function makeRainbowTexture() {
  const W = 512, H = 256;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, W, H);
  const cx = W / 2, cy = H;
  const bands = [
    [218, 'rgba(255,70,60,0.52)'], [196, 'rgba(255,150,50,0.52)'],
    [174, 'rgba(255,230,80,0.52)'], [152, 'rgba(90,220,100,0.52)'],
    [130, 'rgba(70,150,255,0.52)'], [108, 'rgba(160,90,230,0.52)'],
  ];
  c.lineCap = 'round';
  for (const [r, col] of bands) {
    c.strokeStyle = col;
    c.lineWidth = 20;
    c.beginPath(); c.arc(cx, cy, r, Math.PI, Math.PI * 2); c.stroke();
    // alone morbido
    c.strokeStyle = col.replace('0.52', '0.18');
    c.lineWidth = 34;
    c.beginPath(); c.arc(cx, cy, r, Math.PI, Math.PI * 2); c.stroke();
  }
  const tx = new THREE.CanvasTexture(cv);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}

/* Stelle: Points con size/twinkle per-stella (shader), additive. */
function makeStars(rnd) {
  const N = 1100;
  const pos = new Float32Array(N * 3);
  const col = new Float32Array(N * 3);
  const size = new Float32Array(N);
  const phase = new Float32Array(N);
  const tmp = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const th = rnd() * TAU, ph = Math.acos(1 - rnd() * 1.05); // leggermente oltre l'equatore
    const y = Math.cos(ph);
    pos[i * 3] = Math.cos(th) * Math.sin(ph) * SKY_R * 0.92;
    pos[i * 3 + 1] = Math.max(0.02, y) * SKY_R * 0.92;
    pos[i * 3 + 2] = Math.sin(th) * Math.sin(ph) * SKY_R * 0.92;
    const warm = rnd();
    tmp.setHSL(warm < 0.25 ? 0.08 : warm > 0.82 ? 0.58 : 0.6, warm < 0.25 ? 0.35 : 0.18, 0.72 + rnd() * 0.25);
    col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
    const mag = Math.pow(rnd(), 4);
    size[i] = (0.9 + mag * 3.4);
    phase[i] = rnd() * TAU;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  g.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uDpr: { value: 1 } },
    vertexShader:
      'attribute vec3 aColor; attribute float aSize; attribute float aPhase;' +
      'uniform float uTime; uniform float uOpacity; uniform float uDpr;' +
      'varying vec3 vColor; varying float vA;' +
      'void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;' +
      ' float tw = 0.62 + 0.38 * sin(uTime * (0.7 + aPhase * 0.35) + aPhase * 17.0);' +
      ' vColor = aColor; vA = tw * uOpacity;' +
      ' gl_PointSize = aSize * uDpr; }',
    fragmentShader:
      'varying vec3 vColor; varying float vA;' +
      'void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c);' +
      ' float a = smoothstep(0.5, 0.04, d); if (vA * a < 0.003) discard;' +
      ' gl_FragColor = vec4(vColor * (0.8 + a * 0.6), a * vA); }',
    transparent: true, depthWrite: false, depthTest: true,
    blending: THREE.AdditiveBlending, fog: false,
  });
  const pts = new THREE.Points(g, mat);
  pts.frustumCulled = false;
  pts.renderOrder = -60;
  return pts;
}

/* Crea tutti gli elementi del cielo. Ritorna i binding e updateSky(payload). */
export function createSky({ scene, camera }) {
  const skyUniforms = {
    uZenith: { value: new THREE.Color(0x2f6fc4) },
    uHorizon: { value: new THREE.Color(0x9fc9e8) },
    uGround: { value: new THREE.Color(0x16324a) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunColor: { value: new THREE.Color(0xffe2a8) },
    uSunVis: { value: 1 },
    uMoonVis: { value: 0 },
    uAtmo: { value: 1 },
    uFlash: { value: 0 },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_R, 40, 24), skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -1000;
  scene.add(skyMesh);

  // nuvole: seconda cupola leggermente piu interna con texture alpha
  const cloudTex = makeCloudTexture();
  const cloudMat = new THREE.MeshBasicMaterial({
    map: cloudTex, transparent: true, opacity: 0.55, depthWrite: false, depthTest: true,
    side: THREE.BackSide, fog: false, color: 0xffffff,
  });
  const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_R * 0.94, 36, 20), cloudMat);
  cloudMesh.frustumCulled = false;
  cloudMesh.renderOrder = -50;
  scene.add(cloudMesh);

  const stars = makeStars(localRng(0x57a45));
  scene.add(stars);

  const moonMat = new THREE.MeshBasicMaterial({
    map: makeMoonTexture(), fog: false, transparent: true, opacity: 0,
    color: new THREE.Color(1.15, 1.2, 1.32),
  });
  const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(24, 28, 28), moonMat);
  moonMesh.visible = false;
  scene.add(moonMesh);

  // arcobaleno (issue #38)
  const rainbowMat = new THREE.MeshBasicMaterial({
    map: makeRainbowTexture(), transparent: true, opacity: 0, depthWrite: false, depthTest: true,
    blending: THREE.AdditiveBlending, fog: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const rainbowMesh = new THREE.Mesh(new THREE.PlaneGeometry(1600, 800), rainbowMat);
  rainbowMesh.name = 'rainbow';
  rainbowMesh.visible = false;
  rainbowMesh.frustumCulled = false;
  rainbowMesh.renderOrder = -40;
  scene.add(rainbowMesh);

  const rnd = localRng(0x0fa11);
  const cZen = new THREE.Color(), cHor = new THREE.Color(), cGnd = new THREE.Color();
  const cDuskHor = new THREE.Color(0xff8a4e), cDuskZen = new THREE.Color(0x3a3f78);
  const cNightZen = new THREE.Color(0x040918), cNightHor = new THREE.Color(0x0e1a30);
  const cDayZen = new THREE.Color(0x1a56bd), cDayHor = new THREE.Color(0x6ea9dd);
  const cCloudDay = new THREE.Color(0xfff6e8), cCloudNight = new THREE.Color(0x232d44);
  const cSunDay = new THREE.Color(0xfff0c8), cSunDusk = new THREE.Color(0xff9a50);
  const cStorm = new THREE.Color(0x3b4655), cRain = new THREE.Color(0x5a6a7d);
  const cDrought = new THREE.Color(0x9a8558), cHeat = new THREE.Color(0xa8703c);
  const cWx = new THREE.Color(), cTmp = new THREE.Color();
  const cFlash = new THREE.Color(1.35, 1.5, 1.85);   // HDR: nuvole illuminate dal lampo
  const WX_SKY = { storm: cStorm, rain: cRain, drought: cDrought, heat: cHeat };

  const horizon = new THREE.Color();
  const zenith = new THREE.Color();
  const sunDir = new THREE.Vector3();
  const moonDir = new THREE.Vector3();
  // stato scroll nuvole: accumulato in dt di simT, così un cambio di vento
  // non provoca salti di fase (reset se simT torna indietro)
  let cloudLastT = 0, cloudOffX = 0, cloudOffY = 0, cloudRotY = 0.4;

  /* payload: { a, night, sp, we, stormType, pre, wxNextType, dt, simT, wind, cloudK, flash, rainbowK } */
  function updateSky(p) {
    const { a, night, sp = 0, we = null, stormType = 'storm', pre = 0, wxNextType = 'storm', simT = 0, wind = 0, flash = 0, rainbowK = 0 } = p;
    const fl = clamp01(flash);
    // fase del giorno: notte -> crepuscolo -> giorno (palette separate)
    const dayK = clamp01((a + 0.12) / 0.38);
    const duskK = Math.max(0, 1 - Math.abs(a) * 4.2) * (a > -0.2 ? 1 : 0.45);
    cZen.copy(cNightZen).lerp(cDayZen, dayK);
    cHor.copy(cNightHor).lerp(cDayHor, dayK);
    // crepuscolo caldo all'orizzonte, indaco allo zenit
    cZen.lerp(cDuskZen, duskK * 0.55);
    cHor.lerp(cDuskHor, duskK * 0.85);
    // meteo attivo: desatura e scurisce cielo/foschia
    if (sp > 0 && we) {
      const wc = WX_SKY[stormType] || cStorm;
      const k = sp * (0.28 + (we.sky || 0) * 0.55) * (1 - night * 0.72);
      cZen.lerp(wc, k); cHor.lerp(wc, k * 1.15);
    }
    // preannunzio: tinta leggera verso il tipo in arrivo
    if (pre > 0) {
      const wc = WX_SKY[wxNextType] || cStorm;
      const k = pre * 0.22 * (1 - night * 0.75);
      cZen.lerp(wc, k); cHor.lerp(wc, k * 1.1);
    }
    // di notte il cielo non va mai a nero puro (mantiene profondita)
    cZen.lerp(cNightZen, night * 0.55);
    cHor.lerp(cNightHor, night * 0.55);
    horizon.copy(cHor);
    zenith.copy(cZen);
    skyUniforms.uZenith.value.copy(cZen);
    skyUniforms.uHorizon.value.copy(cHor);
    skyUniforms.uGround.value.copy(cHor).lerp(cZen, 0.55).multiplyScalar(0.55);
    skyUniforms.uSunVis.value = clamp01((a + 0.08) / 0.16) * (1 - sp * 0.82);
    skyUniforms.uMoonVis.value = night * (1 - sp * 0.85);
    skyUniforms.uSunColor.value.copy(cSunDay).lerp(cSunDusk, Math.min(1, duskK * 1.1));
    skyUniforms.uAtmo.value = 1 + duskK * 0.5;
    skyUniforms.uSunDir.value.copy(sunDir).normalize();
    skyUniforms.uMoonDir.value.copy(moonDir).normalize();
    skyUniforms.uFlash.value = fl;
    // nuvole: piu dense con pioggia/tempesta e vento, bianche di giorno
    // (controluce caldo al crepuscolo), grigie col maltempo, blu scuro di notte
    const windK = clamp01((we ? we.wind : 0) / 0.6);   // 0 calmo -> 1 tempesta
    const cover = clamp01((p.cloudK ?? 0.55) + sp * (0.45 + windK * 0.18)
      + pre * 0.15 + windK * 0.12);
    cTmp.copy(cCloudNight).lerp(cCloudDay, dayK).lerp(cSunDusk, duskK * 0.32);
    if (sp > 0 && we) cTmp.lerp(WX_SKY[stormType] || cStorm, Math.min(0.86, sp * (0.85 + windK * 0.08)));
    else if (windK > 0) cTmp.lerp(WX_SKY.rain, windK * 0.12 * (1 - night * 0.7));
    cloudMat.color.copy(cTmp);
    if (fl > 0) cloudMat.color.lerp(cFlash, Math.min(1, fl * 0.85));
    cloudMat.opacity = Math.min(1, (0.52 + cover * 0.38) * (1 - night * 0.40) + fl * 0.3);
    cloudMesh.position.copy(camera.position);
    // scorrimento texture coerente col vento (direzione ST.storm.wind) +
    // rotazione lenta accumulata: la copertura si muove in modo percepibile
    let dtS = simT - cloudLastT;
    if (dtS < -1e-3) { cloudOffX = 0; cloudOffY = 0; cloudRotY = 0.4; }
    else if (dtS < 0) dtS = 0;
    if (dtS > 1) dtS = 1;                              // clamp dopo pausa/tab
    cloudLastT = simT;
    const wa = wind || 0;
    const drift = 0.006 + windK * 0.018 + sp * 0.010;  // unità UV / secondo
    cloudOffX -= dtS * drift * Math.cos(wa) * 0.55;
    cloudOffY -= dtS * drift * Math.sin(wa) * 0.22;
    cloudOffX -= Math.floor(cloudOffX);
    cloudOffY -= Math.floor(cloudOffY);
    if (cloudMat.map) cloudMat.map.offset.set(cloudOffX, cloudOffY);
    cloudMesh.rotation.y = cloudRotY;
    cloudRotY += dtS * (0.004 + windK * 0.016 + sp * 0.008);
    cloudMesh.rotation.z = Math.sin(simT * 0.002) * 0.03;
    skyMesh.position.copy(camera.position);

    // stelle e luna seguono la camera (infinitamente lontane)
    stars.position.copy(camera.position);
    stars.material.uniforms.uTime.value = simT;
    stars.material.uniforms.uOpacity.value = night * (1 - sp * 0.8) * 0.95;
    stars.material.uniforms.uDpr.value = Math.min(globalThis.devicePixelRatio || 1, 2);
    moonMesh.position.copy(camera.position).addScaledVector(moonDir, SKY_R * 0.82);
    moonMesh.visible = night > 0.02 || a < 0.05;
    moonMesh.rotation.y = simT * 0.01;
    const moonOp = clamp01(night * 1.4 + 0.15) * (1 - sp * 0.7) * (1 - pre * 0.4);
    moonMat.opacity = moonOp;

    // arcobaleno: opposto al sole, sopra l'orizzonte, solo con asciutto/sole
    const rb = clamp01(rainbowK) * (1 - sp) * dayK;
    rainbowMat.opacity = rb * 0.85;
    rainbowMesh.visible = rb > 0.01;
    if (rainbowMesh.visible) {
      const sx = sunDir.x, sz = sunDir.z;
      const sl = Math.hypot(sx, sz) || 1;
      const dx = -sx / sl, dz = -sz / sl;
      rainbowMesh.position.set(
        camera.position.x + dx * SKY_R * 0.68,
        camera.position.y + 420,
        camera.position.z + dz * SKY_R * 0.68);
      rainbowMesh.lookAt(camera.position.x, camera.position.y + 140, camera.position.z);
    }
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  return { skyMesh, cloudMesh, stars, moonMesh, sunDir, moonDir, horizon, zenith,
    sunColor: skyUniforms.uSunColor.value, sunVis: skyUniforms.uSunVis, updateSky };
}

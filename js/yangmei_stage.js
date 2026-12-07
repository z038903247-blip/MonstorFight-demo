// 楊梅 stage for the fighting game: the streamed photoreal city (MODEL/環境/楊梅/RELEASE → assets/city/yangmei, see
// city_stream.html) with the fighters standing in it. The city lives in metres; all gameplay (fighters, particles,
// supers) lives inside `root`, a group scaled by U (1 game unit = 4.7 m) and placed on the street in front of 楊梅車站.
// YangmeiWorld implements the small world API the fighters use (damage / stomp / crater / fireCone / collideFighter …)
// on top of the city's building destruction.
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CityStream, AO } from './citystream.js';
import { Destruction } from './destruction.js';
import { loadForest } from './forest.js';
import { sfx } from './audio.js';

export const U = 4.7;                    // metres per game unit (kaiju 10.4 u ≈ 49 m)
const ARENA_R = 105;                     // fighters stay within this many units of the arena centre (~490 m)
// start areas (Blender x / y of a landmark; the arena is then placed on the most open spot within ~160 m of it)
export const AREAS = [
  { name: '楊梅車站前', sub: '站前街區・密集街屋', at: null },              // null = the city's own start point (station square)
  { name: '老城區', sub: '楊梅故事園區・老街巷弄', at: [533, 295] },
  { name: '秀才路', sub: '中華汽車廠外・秀才路上', at: [-568, -1440], r: 40 },   // 廠區南側外的秀才路段，鏡頭朝北看得到中華汽車廠房
];

function cloudNoise(S = 256) {
  const out = new Float32Array(S * S), rnd = (x, y, n) => { const h = Math.sin((x % n) * 127.1 + (y % n) * 311.7 + n * 74.7) * 43758.5453; return h - Math.floor(h); };
  let amp = 0.5, tot = 0;
  for (const n of [4, 8, 16, 32, 64]) {
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const fx = x / S * n, fy = y / S * n, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = rnd(ix, iy, n), b = rnd(ix + 1, iy, n), c = rnd(ix, iy + 1, n), d = rnd(ix + 1, iy + 1, n);
      out[y * S + x] += amp * ((a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy);
    }
    tot += amp; amp *= 0.5;
  }
  const u8 = new Uint8Array(S * S); for (let k = 0; k < S * S; k++) u8[k] = Math.round(out[k] / tot * 255);
  const t = new THREE.DataTexture(u8, S, S, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}

// same three looks as the city viewer (day / dusk / night)
export const TIMES = {
  day:   { name: '白天', grad: [0x2f6fc4, 0xb7cadb, 0x8a8f86, 0xfff1d8, 1.35], rim: 0, el: 38, az: 300, sun: [0xfff0dc, 4.3], env: 0.5, ambFar: [0.112, 0.192, 0.416], hemi: [0xbcd4f0, 0x7a6a55, 0.3], fog: [0xb7cadb, 0.00045], exp: 0.8,
           bloom: [0.12, 0.35, 1.2], night: 0, cloud: { cover: 0.56, lit: 0xffffff, shade: 0x8a95a6, glow: 0x302820, op: 0.97, shadow: 0.45, sharp: 0.1, stretch: 1, cirrus: 0.3, cirCol: 0xf4f7ff, under: 0x0c0c0a } },
  dusk:  { name: '黃昏', rim: 0.35, bloom: [0.35, 0.35, 1.1], el: 5, az: 258, sky: [10, 2.6, 0.012, 0.93], sun: [0xff8c48, 2.4], env: 0.5, ambFar: [0.153, 0.213, 0.277], hemi: [0xe8b494, 0x3a2c36, 0.22], fog: [0xc99a86, 0.0006], exp: 0.78,
           night: 0.35, cloud: { cover: 0.5, lit: 0xffb27a, shade: 0x5a4660, glow: 0xff7a30, op: 0.95, shadow: 0.15, sharp: 0.3, stretch: 3.5, cirrus: 0.85, cirCol: 0xff9a78, under: 0x5a2818 } },
  night: { name: '夜晚', rim: 0.35, bloom: [0.55, 0.35, 1.0], el: 40, az: 140, moon: true, bg: 0x070c18, sun: [0x9db2ff, 0.3], env: 0.04, ambFar: [0.0124, 0.0174, 0.023], hemi: [0x2c3a58, 0x0c0c10, 0.18], fog: [0x0b1220, 0.0007], exp: 1.0,
           night: 1, cloud: { cover: 0.55, lit: 0x26304a, shade: 0x0b0f18, glow: 0x18223a, op: 0.85, shadow: 0.0, sharp: 0.4, stretch: 2, cirrus: 0.15, cirCol: 0x1c2438, under: 0x3a2616 } },
};

export async function createYangmei(renderer, scene, bloom, onProgress = () => {}) {
  scene.fog = new THREE.FogExp2(0xb4c6d8, 0.00045);
  const sky = new Sky(); sky.scale.setScalar(8000); scene.add(sky);
  const su = sky.material.uniforms;
  const hemi = new THREE.HemisphereLight(0xcfe0f0, 0x6a5c48, 0.25); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe6c4, 3.4); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -220, right: 220, top: 220, bottom: -220, near: 10, far: 1600 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target);
  const sunDir = new THREE.Vector3(0, 1, 0);

  AO.cloudTex.value = cloudNoise();
  const cloudU = { cloudTex: AO.cloudTex, cloudOff: AO.cloudOff, sunDirW: AO.sunDirW, camPos: { value: new THREE.Vector3() },
    cover: { value: 0.5 }, lit: { value: new THREE.Color() }, shade: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, opacity: { value: 1 },
    sharp: { value: 0.15 }, stretch: { value: 1 }, cirrus: { value: 0 }, cirCol: { value: new THREE.Color() }, under: { value: new THREE.Color() } };
  const clouds = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: cloudU, side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform sampler2D cloudTex; uniform vec2 cloudOff; uniform vec3 sunDirW, camPos, lit, shade, glow, cirCol, under; uniform float cover, opacity, sharp, stretch, cirrus; varying vec3 vDir;
      float shapeAt(vec2 q) { return texture2D(cloudTex, q / 2600.0).r * 0.72 + texture2D(cloudTex, q / 640.0 + 0.37).r * 0.28; }
      void main() {
        vec3 d = normalize(vDir); if (d.y < 0.015) discard;
        vec2 p = camPos.xz + d.xz / d.y * (1200.0 - camPos.y) + cloudOff;
        vec2 q = vec2(p.x / stretch, p.y);
        float n = texture2D(cloudTex, q / 2600.0).r, n2 = texture2D(cloudTex, q / 640.0 + 0.37).r, n3 = texture2D(cloudTex, q / 170.0 + 0.71).r;
        float shp = n * 0.7 + n2 * 0.22 + n3 * 0.08;
        float dens = smoothstep(cover, cover + sharp, shp);
        float th = clamp((shp - cover) / 0.25, 0.0, 1.0);
        float hz = smoothstep(0.015, 0.22, d.y);
        float cs = max(dot(d, normalize(sunDirW)), 0.0), sunA = pow(cs, 6.0);
        vec2 sd = normalize(sunDirW.xz + 1e-4) * vec2(1.0 / stretch, 1.0); float occ = 0.0;
        occ += max(shapeAt(q + sd * 90.0) - cover, 0.0) * 1.0;
        occ += max(shapeAt(q + sd * 240.0) - cover, 0.0) * 0.8;
        occ += max(shapeAt(q + sd * 520.0) - cover, 0.0) * 0.6;
        float lightT = exp(-occ * 9.0);
        float powder = 1.0 - exp(-max(shp - cover, 0.0) * 30.0);
        float sunLit = lightT * mix(0.55, 1.0, powder);
        vec3 col = mix(shade, lit, clamp(sunLit * (1.0 - 0.55 * smoothstep(0.2, 1.0, th)), 0.0, 1.0)) * (0.88 + 0.24 * n3);
        col = mix(col, shade * 0.82, smoothstep(0.5, 1.0, th) * (1.0 - lightT) * 0.6);
        col += glow * (sunA * (1.0 - dens * 0.6) + pow(cs, 24.0) * (1.0 - th) * 1.5);
        col += under * th * (1.0 - 0.6 * d.y);
        float ci = cirrus * smoothstep(0.52, 0.8, texture2D(cloudTex, vec2(p.x / 14000.0, p.y / 1700.0) + 0.13).r)
                 * smoothstep(0.3, 0.7, texture2D(cloudTex, vec2(p.x / 2200.0, p.y / 260.0) + 0.5).r);
        float a = dens + ci * 0.55 * (1.0 - dens);
        col = mix(cirCol * (1.0 + glow * sunA), col, dens / max(a, 1e-3));
        gl_FragColor = vec4(col, a * hz * opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
  clouds.renderOrder = 1; clouds.frustumCulled = false; scene.add(clouds);

  const stars = (() => {
    const N = 2600, P = new Float32Array(N * 3), C = new Float32Array(N * 3); let s = 7;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < N; i++) {
      const y = 0.04 + rnd() * 0.96, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y), b = 0.25 + Math.pow(rnd(), 4) * 1.6;
      P.set([Math.cos(a) * r * 2900, y * 2900, Math.sin(a) * r * 2900], i * 3);
      const w = rnd(); C.set([b * (0.85 + 0.15 * w), b * 0.9, b * (1.05 - 0.2 * w)], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    const p = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, depthWrite: false }));
    p.frustumCulled = false; p.renderOrder = 0; p.visible = false; scene.add(p); return p;
  })();

  const gskyU = { zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, gnd: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() }, sunDirW: AO.sunDirW, gain: { value: 1 } };
  const gskyMat = new THREE.ShaderMaterial({ uniforms: gskyU, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 zen, hor, gnd, sunCol, sunDirW; uniform float gain; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir); float h = d.y;
        vec3 c = mix(hor, zen, pow(clamp(h, 0.0, 1.0), 0.42));
        c = mix(c, gnd, smoothstep(0.0, -0.08, h));
        float sd = max(dot(d, normalize(sunDirW)), 0.0);
        c += sunCol * (pow(sd, 6.0) * 0.22 + pow(sd, 60.0) * 0.5) + sunCol * smoothstep(0.9993, 0.9996, sd) * 25.0;
        gl_FragColor = vec4(c * gain, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
  const gsky = new THREE.Mesh(new THREE.SphereGeometry(3200, 32, 16), gskyMat); gsky.frustumCulled = false; gsky.renderOrder = -1; scene.add(gsky);

  onProgress('載入楊梅市區…');
  const city = await new CityStream(scene).init();
  city.waitForest = true;
  city.renderer = renderer;   // lets collapse AO updates upload only the changed rows
  const boom = new Destruction(city);
  // warm-up: create the debris instanced mesh now (one invisible piece) so its colour + shadow shaders
  // compile during loading instead of stalling the frame of the first collapse
  boom._pool('chunk', boom.chunkGeo).add(new THREE.Matrix4().compose(new THREE.Vector3(city.start?.x ?? 0, -500, city.start?.z ?? 0), new THREE.Quaternion(), new THREE.Vector3(1e-4, 1e-4, 1e-4)).elements, null, 0, 0, 0, 0);
  let lampHeads = null, forest = null;
  try {
    const L = await (await fetch('assets/city/yangmei/lamps.json')).json();
    const heads = city.setLamps(L);
    const g = new THREE.BoxGeometry(0.5, 0.22, 1.1);
    lampHeads = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff }), heads.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    heads.forEach(([x, y, z, dx, dy], i) => { q.setFromAxisAngle(up, Math.atan2(dx, -dy)); m.compose(v.set(x, y, z), q, one); lampHeads.setMatrixAt(i, m); });
    lampHeads.frustumCulled = false; lampHeads.visible = false; scene.add(lampHeads);
  } catch (e) { console.warn('lamps', e); }
  onProgress('種樹中…');
  try { forest = await loadForest(city, scene, 'assets/city/yangmei/forest.bin.gz'); } catch (e) { console.warn('forest', e); }
  if (forest) city.forestAdd = forest.addTrees; city.waitForest = false;

  // fighting ground: the street in front of the station (the viewer's start point)
  const root = new THREE.Group();
  root.scale.setScalar(U);
  root.position.copy(city.start); root.position.y = city.heightAt(city.start.x, city.start.z);
  scene.add(root);
  root.updateMatrixWorld(true);

  const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null, timeName = null;
  const env = {
    city, boom, root, sun, hemi, scene, TIMES, get timeName() { return timeName; }, get forest() { return forest; },
    shadowDirty: true,
    setTime(name) {
      const T = TIMES[name]; if (!T || timeName === name) return; timeName = name; env.shadowDirty = true;
      sunDir.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - T.el), THREE.MathUtils.degToRad(T.az)); AO.sunDirW.value.copy(sunDir);
      sky.visible = !T.moon && !T.grad; gsky.visible = !!T.grad; scene.background = T.moon ? new THREE.Color(T.bg) : null;
      if (T.grad) {
        const [z, h, g, sc, gain] = T.grad; gskyU.zen.value.set(z); gskyU.hor.value.set(h); gskyU.gnd.value.set(g); gskyU.sunCol.value.set(sc); gskyU.gain.value = gain;
        const envScene = new THREE.Scene(), g2 = new THREE.Mesh(new THREE.SphereGeometry(80, 32, 16), gskyMat); envScene.add(g2);
        if (envRT) envRT.dispose(); envRT = pmrem.fromScene(envScene, 0.04); scene.environment = envRT.texture; g2.geometry.dispose();
      } else if (!T.moon) {
        [su.turbidity.value, su.rayleigh.value, su.mieCoefficient.value, su.mieDirectionalG.value] = T.sky; su.sunPosition.value.copy(sunDir);
        const envScene = new THREE.Scene(), sky2 = new Sky(); sky2.scale.setScalar(80);
        for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG', 'sunPosition']) sky2.material.uniforms[k].value = su[k].value;
        envScene.add(sky2); if (envRT) envRT.dispose(); envRT = pmrem.fromScene(envScene, 0.04); scene.environment = envRT.texture;
      }
      scene.environmentIntensity = T.env;
      sun.color.set(T.sun[0]); sun.intensity = T.sun[1];
      hemi.color.set(T.hemi[0]); hemi.groundColor.set(T.hemi[1]); hemi.intensity = T.hemi[2];
      scene.fog.color.set(T.fog[0]); scene.fog.density = T.fog[1]; renderer.toneMappingExposure = T.exp;
      AO.nightK.value = T.night; AO.cloudShadow.value = T.cloud.shadow;
      // 遠景便宜材質（Lambert）的補光：在瀏覽器裡對近景 PBR 做最小平方擬合得到（誤差 2–4%）；玻璃假反射取地平線色
      AO.ambFar.value.setRGB(...T.ambFar); AO.skyRefl.value.set(T.fog[0]).multiplyScalar(Math.max(T.env, 0.08) * 1.1);
      stars.visible = !!T.moon;
      if (forest) { const F = forest.uniforms; F.sunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
        F.ambSky.value.copy(hemi.color).multiplyScalar(hemi.intensity + T.env * 1.2); F.ambGnd.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity + T.env * 0.5); }
      if (bloom) { bloom.enabled = T.night > 0; if (T.bloom) [bloom.strength, bloom.radius, bloom.threshold] = T.bloom; }   // daytime: skip the bloom passes
      if (lampHeads) { lampHeads.visible = T.night > 0; lampHeads.material.color.setRGB(1, 0.78, 0.52).multiplyScalar(2 + 4 * T.night); }
      cloudU.cover.value = T.cloud.cover; cloudU.lit.value.set(T.cloud.lit); cloudU.shade.value.set(T.cloud.shade); cloudU.glow.value.set(T.cloud.glow); cloudU.opacity.value = T.cloud.op;
      cloudU.sharp.value = T.cloud.sharp; cloudU.stretch.value = T.cloud.stretch; cloudU.cirrus.value = T.cloud.cirrus; cloudU.cirCol.value.set(T.cloud.cirCol); cloudU.under.value.set(T.cloud.under);
    },
    // per frame: stream tiles around the action, move sky / sun / shadows with it
    update(dt, focusW, camera) {
      city.update(focusW);
      boom.update(dt);
      sun.position.copy(focusW).addScaledVector(sunDir, 800); sun.target.position.copy(focusW);
      AO.cloudOff.value.x += dt * 6; AO.cloudOff.value.y += dt * 2.5;
      clouds.position.copy(camera.position); gsky.position.copy(camera.position); cloudU.camPos.value.copy(camera.position); stars.position.copy(camera.position);
      camera.updateMatrixWorld(); city.cullInstances(camera);
      if (forest) { const F = forest.uniforms; F.shadowMat.value = sun.shadow.matrix; F.shadowTex.value = sun.shadow.map ? sun.shadow.map.texture : null; F.shadowOn.value = sun.shadow.map ? 1 : 0; }
    },
    // move the whole arena to start area k: search the most open spot near the landmark (fewest building cells
    // in the 110 × 50 m box the fighters start in), drop the root onto the ground there
    area: 0,
    setArea(k) {
      const A = AREAS[k] || AREAS[0]; env.area = AREAS.indexOf(A);
      const c = A.at ? new THREE.Vector3(A.at[0], 0, -A.at[1]) : city.start.clone();
      let best = c.clone(), bs = Infinity;
      if (city.surfaceAt(c.x, c.z)) {                         // every area (also the station: the 2026-12-07 release filled its blocks in)
        const R = A.r ?? 160, S = A.r ? 10 : 20;   // r: stay near the landmark (e.g. on the road outside a site, not inside it)
        for (let dz = -R; dz <= R; dz += S) for (let dx = -R; dx <= R; dx += S) {
          const x0 = c.x + dx, z0 = c.z + dz; let blocked = 0, n = 0;
          for (let v = -25; v <= 25; v += 5) for (let u = -55; u <= 55; u += 5) {
            const q = city.surfaceAt(x0 + u, z0 + v); n++; if (!q || q.top > q.ground + 1.5) blocked++;
          }
          const sc = blocked / n + Math.hypot(dx, dz) / 1600;      // open first, then close to the landmark
          if (sc < bs) { bs = sc; best.set(x0, 0, z0); }
        }
      }
      const q = city.surfaceAt(best.x, best.z);
      root.position.set(best.x, q ? q.ground : city.heightAt(best.x, best.z), best.z); root.updateMatrixWorld(true);
      env.shadowDirty = true;
      return A;
    },
    // true once every tile the arena needs is streamed in (L0 around the fight)
    get ready() { return city.busy === 0 && city.queue.length === 0; },
    // ground height under a game-space point, in game units relative to the arena floor
    groundOffset(x, z) {
      const w = root.localToWorld(new THREE.Vector3(x, 0, z));
      return (city.heightAt(w.x, w.z) - root.position.y) / U;
    },
  };
  return env;
}

// ---------------------------------------------------------------- the fighters' world API, backed by the city
const _w = new THREE.Vector3(), _d = new THREE.Vector3();
export class YangmeiWorld {
  constructor(env, fx) {
    this.env = env; this.fx = fx; this.root = env.root; this.boom = env.boom;
    this.onImpact = null; this.onPropHitFighter = null;
    this.walkT = [0, 0];
  }
  toW(p) { return this.root.localToWorld(_w.set(p.x, p.y ?? 0, p.z)); }
  dirW(v) { if (!v) return null; _d.set(v.x, 0, v.z); if (_d.lengthSq() < 1e-4) return null; return _d.normalize().clone(); }
  // building hits: anything a kaiju punches, kicks, stomps or burns at street level collapses
  _hit(p, rUnits, power, vel, maxArea = Infinity) {
    if ((p.y ?? 0) > 22) return 0;                      // ~100 m up: above every roof in town
    const w = this.toW(p), n = this.boom.hit(w.x, w.z, rUnits * U, power, this.dirW(vel), maxArea);
    if (n) {
      this.env.shadowDirty = true; this.onImpact?.(p, Math.min(1.2, 0.25 + n * 0.15)); this.fx.dust?.(new THREE.Vector3(p.x, 0.5, p.z), Math.min(8, 3 + n * 2), 2, 2.2);
      this._maybeExplode(p, n, vel);
    }
    return n;
  }
  // collapsing buildings sometimes blow up (gas / transformer): fireball, flash, shake, may take the neighbour with it
  _maybeExplode(p, n, vel) {
    const now = performance.now();
    if (now < (this.nextBoom || 0) || Math.random() > Math.min(0.5, 0.18 * n)) return;
    this.nextBoom = now + 450 + Math.random() * 500;
    const a = Math.random() * Math.PI * 2, d = Math.random() * 1.5;
    const c = new THREE.Vector3(p.x + Math.cos(a) * d, 0.8 + Math.random() * 2.2, p.z + Math.sin(a) * d), s = 2.2 + Math.random() * 1.2;
    this.fx.explosion(c, s); this.fx.explosion(new THREE.Vector3(c.x, c.y + 1.5 * s, c.z), s * 0.6);   // fireball + rising second burst
    this.fx.flash(c, 0xff8a30, 0.18 * s);
    for (let k = 0; k < 6; k++) this.fx.flame(new THREE.Vector3(c.x + (Math.random() - 0.5) * 3, 0.3, c.z + (Math.random() - 0.5) * 3), 1.6);
    sfx.explode(); this.onImpact?.(c, Math.min(1.2, 0.4 * s));
    if (Math.random() < 0.45) {                       // chain reaction: the blast knocks the next house over
      const w = this.toW(c), m = this.boom.hit(w.x, w.z, (1.2 + s * 0.6) * U, 1.5 + s * 0.6, this.dirW(vel), 2500);
      if (m) this.env.shadowDirty = true;
    }
  }
  damage(center, radius, dmg, impulse, opt = {}) {
    if (dmg < 30 && !opt.fire) return 0;
    if (opt.fire && Math.random() > Math.min(1, dmg / 40)) return 0;   // fire eats buildings gradually
    return this._hit(center, radius, THREE.MathUtils.clamp(dmg / 70, 0.6, 3), impulse, opt.fire ? 2500 : Infinity);
  }
  stomp(pos, radius, power) { return this._hit(pos, radius * 0.9, THREE.MathUtils.clamp(power / 60, 0.7, 2.5), null); }
  crater(x, z, r) { this._hit({ x, y: 0, z }, r * 0.8, 1.6, null); }
  decal() {}
  fireCone(origin, dir, len, dps, dt) {
    // sample a few points along the flame; each burns what is under it with a probability (no instant flattening)
    for (let s = 4; s < len; s += 5) {
      if (Math.random() > dps * dt / 60) continue;
      const p = { x: origin.x + dir.x * s, y: origin.y + dir.y * s, z: origin.z + dir.z * s };
      if (p.y < 14) this._hit(p, 1.2, 1.2, dir, 2500);
    }
  }
  // fighters: keep them in the arena; walking through town knocks small houses over (factories need a hit)
  collideFighter(f, dt) {
    const p = f.pos, d = Math.hypot(p.x, p.z);
    if (d > ARENA_R) { p.x *= ARENA_R / d; p.z *= ARENA_R / d; }
    const sp = Math.hypot(f.vel.x, f.vel.z), i = f.index ?? 0;
    this.walkT[i] = (this.walkT[i] || 0) - dt;
    if (p.y < 3 && sp > 1 && this.walkT[i] <= 0) {
      this.walkT[i] = 0.12;
      const crashing = (f.state === 'launched' || f.state === 'roll' || f.state === 'airkick') && sp > 8;
      const w = this.toW(p), n = this.boom.hit(w.x, w.z, crashing ? 30 : 13, crashing ? 1.8 : 0.7, this.dirW(f.vel), crashing ? Infinity : 700);
      if (n) { this.env.shadowDirty = true; if (crashing) this.onImpact?.(p, 0.6); }
    }
    return 0;
  }
  update() {}
  reset() {}
  setTimeOfDay(name) { this.env.setTime(name); }
  destructionPct() { return Math.min(100, Math.round(this.boom.count * 0.25)); }
}

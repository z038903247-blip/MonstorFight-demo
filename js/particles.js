// GPU point-sprite particle pools + high level effect helpers
import * as THREE from 'three';

const VS = /* glsl */`
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying vec3 vC; varying float vA; uniform float uScale;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.5, -mv.z);
  vC = aColor; vA = aAlpha;
}`;
const FS = /* glsl */`
varying vec3 vC; varying float vA; uniform float uSoft;
void main(){
  vec2 d = gl_PointCoord - 0.5; float r = length(d) * 2.0;
  if (r > 1.0) discard;
  float a = mix(smoothstep(1.0, 0.55, r), (1.0 - r) * (1.0 - r), uSoft);
  gl_FragColor = vec4(vC, vA * a);
}`;

const STRIDE = 20; // px py pz vx vy vz life max s0 s1 r0 g0 b0 r1 g1 b1 a0 drag grav fadeIn
class Pool {
  constructor(scene, max, additive, soft) {
    this.max = max; this.d = new Float32Array(max * STRIDE); this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.size = new Float32Array(max); this.alpha = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uScale: { value: 600 }, uSoft: { value: soft } },
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = additive ? 3 : 2;
    this.geo = g; scene.add(this.pts);
  }
  spawn(px, py, pz, vx, vy, vz, life, s0, s1, r0, g0, b0, r1, g1, b1, a0 = 1, drag = 0, grav = 0, fadeIn = 0) {
    if (this.n >= this.max) { // overwrite random old particle
      const k = (Math.random() * this.max) | 0; this.write(k * STRIDE, arguments); return;
    }
    this.write(this.n * STRIDE, arguments); this.n++;
  }
  write(o, a) {
    const d = this.d;
    d[o] = a[0]; d[o + 1] = a[1]; d[o + 2] = a[2]; d[o + 3] = a[3]; d[o + 4] = a[4]; d[o + 5] = a[5];
    d[o + 6] = 0; d[o + 7] = a[6]; d[o + 8] = a[7]; d[o + 9] = a[8];
    d[o + 10] = a[9]; d[o + 11] = a[10]; d[o + 12] = a[11]; d[o + 13] = a[12]; d[o + 14] = a[13]; d[o + 15] = a[14];
    d[o + 16] = a[15] ?? 1; d[o + 17] = a[16] ?? 0; d[o + 18] = a[17] ?? 0; d[o + 19] = a[18] ?? 0;
  }
  update(dt) {
    const d = this.d; let w = 0;
    for (let i = 0; i < this.n; i++) {
      const o = i * STRIDE;
      d[o + 6] += dt; const t = d[o + 6] / d[o + 7];
      if (t >= 1) continue;
      const dr = Math.exp(-d[o + 17] * dt);
      d[o + 3] *= dr; d[o + 4] = d[o + 4] * dr + d[o + 18] * dt; d[o + 5] *= dr;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      if (w !== i) d.copyWithin(w * STRIDE, o, o + STRIDE);
      const q = w * STRIDE, p3 = w * 3;
      this.pos[p3] = d[q]; this.pos[p3 + 1] = d[q + 1]; this.pos[p3 + 2] = d[q + 2];
      this.col[p3] = d[q + 10] + (d[q + 13] - d[q + 10]) * t; this.col[p3 + 1] = d[q + 11] + (d[q + 14] - d[q + 11]) * t; this.col[p3 + 2] = d[q + 12] + (d[q + 15] - d[q + 12]) * t;
      this.size[w] = d[q + 8] + (d[q + 9] - d[q + 8]) * t;
      const fi = d[q + 19] > 0 ? Math.min(1, t / d[q + 19]) : 1;
      this.alpha[w] = d[q + 16] * (1 - t) * fi;
      w++;
    }
    this.n = w;
    const g = this.geo; g.setDrawRange(0, w);
    for (const k of ['position', 'aColor', 'aSize', 'aAlpha']) g.attributes[k].needsUpdate = true;
  }
}

const rnd = (a, b) => a + Math.random() * (b - a);

// ---- fighting-game impact sprites: camera-facing quads drawn by a procedural shader
//  kind 0 = spiky starburst flash, 1 = shockwave ring, 2 = radial speed lines (集中線), 3 = soft glow disc
const IMP_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const IMP_FS = /* glsl */`
varying vec2 vUv; uniform float uT, uKind, uSeed, uA; uniform vec3 uCol;
float h1(float n){ return fract(sin(n * 91.7 + uSeed * 13.1) * 43758.5); }
void main(){
  vec2 d = vUv * 2.0 - 1.0; float r = length(d), a = atan(d.y, d.x), v = 0.0; vec3 col = uCol;
  if (uKind < 0.5) {
    float sp = pow(abs(cos(a * 2.0 + uSeed)), 40.0) * 0.85 + 0.2;           // clean 4-point sparkle
    float rad = sp * (1.0 - uT * 0.3);
    v = smoothstep(rad, rad * 0.5, r) + smoothstep(0.3, 0.0, r);
    col = mix(uCol, vec3(3.0), smoothstep(0.3, 0.0, r));
    v *= 1.0 - uT * uT;
  } else if (uKind < 1.5) {
    float R = 0.2 + uT * 0.75, w = 0.1 * (1.0 - uT) + 0.015;
    v = smoothstep(w, 0.0, abs(r - R)) * (1.0 - uT) * 1.4;
  } else if (uKind < 2.5) {
    float N = 40.0, id = floor((a + 3.14159) / 6.28318 * N), hh = h1(id);
    float ang = (id + 0.5) / N * 6.28318 - 3.14159, da = abs(a - ang) * r;
    float inner = 0.25 + uT * 0.55 + hh * 0.15, outer = inner + 0.15 + hh * 0.35;
    v = step(0.45, hh) * smoothstep(0.006 + 0.012 * hh * (1.0 - r), 0.0, da) * smoothstep(inner, inner + 0.04, r) * smoothstep(outer, outer - 0.12, r) * (1.0 - uT);
    col = mix(uCol, vec3(2.5), 0.5);
  } else if (uKind < 3.5) {
    v = pow(max(0.0, 1.0 - r), 2.0) * (1.0 - uT);
    col = mix(uCol, vec3(3.0), smoothstep(0.6, 0.0, r));
  } else {
    // hit-spark shard: a sharp sliver flying out from the impact point (quad spans x 0..1 from the centre outward)
    float x = vUv.x, y = abs(vUv.y * 2.0 - 1.0);
    float tail = uT * uT * 0.9, head = min(1.0, 0.35 + uT * 2.5);       // shoots out, then the inner end chases the tip
    float s = clamp((x - tail) / max(0.001, head - tail), 0.0, 1.0);
    float w = (x < tail || x > head) ? 0.0 : pow(sin(3.14159 * s), 0.7) * (1.0 - 0.6 * s);
    v = smoothstep(w, w * 0.25, y) * step(0.001, w);
    col = mix(uCol, vec3(3.2), smoothstep(w * 0.5, 0.0, y));
    v *= 1.0 - uT * uT;
  }
  if (v < 0.003) discard;
  gl_FragColor = vec4(col, clamp(v, 0.0, 1.0) * uA);
}`;
const IMP_GEO = new THREE.PlaneGeometry(2, 2), SHARD_GEO = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
class Impacts {
  constructor(scene, n = 64) {
    this.list = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(IMP_GEO, new THREE.ShaderMaterial({ vertexShader: IMP_VS, fragmentShader: IMP_FS, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
        uniforms: { uT: { value: 0 }, uKind: { value: 0 }, uSeed: { value: 0 }, uA: { value: 1 }, uCol: { value: new THREE.Color() } } }));
      m.visible = false; m.frustumCulled = false; m.renderOrder = 9; scene.add(m);
      this.list.push({ m, t: 1, life: 1, s0: 1, s1: 1, rot: 0 });
    }
    this.i = 0;
  }
  spawn(kind, p, s0, s1, life, col, a = 1, rot = Math.random() * 6.28, w = 0) {
    const o = this.list[this.i = (this.i + 1) % this.list.length], u = o.m.material.uniforms;
    o.m.position.copy(p); o.t = 0; o.life = life; o.s0 = s0; o.s1 = s1; o.rot = rot; o.w = w; o.m.visible = true;
    o.m.geometry = kind === 4 ? SHARD_GEO : IMP_GEO;
    u.uKind.value = kind; u.uSeed.value = Math.random() * 6.28; u.uA.value = a; u.uCol.value.setRGB(col[0], col[1], col[2]); u.uT.value = 0;
  }
  // screen-plane angle of a world direction (for aiming sparks along the blow)
  screenAngle(dir) { if (!this.cam || !dir) return null; _a.copy(dir).applyQuaternion(_q.copy(this.cam.quaternion).invert()); return Math.atan2(_a.y, _a.x); }
  update(dt, camera) {
    if (camera) this.cam = camera;
    for (const o of this.list) {
      if (!o.m.visible) continue;
      o.t += dt; const k = o.t / o.life;
      if (k >= 1) { o.m.visible = false; continue; }
      const e = 1 - Math.pow(1 - k, 3);
      const L = o.s0 + (o.s1 - o.s0) * e; o.m.scale.set(L, o.w || L, 1);
      if (camera) { o.m.quaternion.copy(camera.quaternion); o.m.rotateZ(o.rot); }
      o.m.material.uniforms.uT.value = k;
    }
  }
}
const _q = new THREE.Quaternion();
const IMP_COL = { hit: [2.8, 2.5, 1.7], heavy: [3.0, 2.3, 1.2], block: [0.9, 1.6, 3.2], cat: [0.9, 1.7, 3.4], mouse: [3.4, 2.0, 0.6] };
const _v = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3();

export class FX {
  constructor(scene) {
    this.add = new Pool(scene, 9000, true, 1);
    this.norm = new Pool(scene, 6000, false, 0.6);
    this.flashLight = new THREE.PointLight(0xffa040, 0, 60, 1.6); scene.add(this.flashLight);
    this.flashT = 0;
    this.imp = new Impacts(scene);
  }
  // real-time update (keeps playing through the hit-stop freeze, like a fighting game's hit spark)
  updateImpacts(dt, camera) { this.imp.update(dt, camera); }
  setViewport(h, fov) { const s = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2)); this.add.mat.uniforms.uScale.value = s; this.norm.mat.uniforms.uScale.value = s; }
  update(dt) {
    this.add.update(dt); this.norm.update(dt);
    if (this.flashT > 0) { this.flashT -= dt; this.flashLight.intensity = Math.max(0, this.flashT) * 900; } else this.flashLight.intensity = 0;
  }
  flash(p, color = 0xffa040, t = 0.25) { this.flashLight.position.copy(p); this.flashLight.color.set(color); this.flashT = Math.max(this.flashT, t); }

  // fire stream particles. style: 'cat' (blue flame, white-blue core) or 'mouse' (golden)
  fire(o, dir, style, dt, spread = 0.12) {
    const n = Math.ceil(60 * dt);
    for (let i = 0; i < n; i++) {
      _v.set(dir.x + rnd(-spread, spread), dir.y + rnd(-spread, spread) * 0.8, dir.z + rnd(-spread, spread)).normalize();
      const sp = rnd(26, 33), life = rnd(0.42, 0.58);
      const j = rnd(0, 0.6);
      const px = o.x + dir.x * j, py = o.y + dir.y * j, pz = o.z + dir.z * j;
      if (style === 'cat') {
        this.add.spawn(px, py, pz, _v.x * sp, _v.y * sp, _v.z * sp, life, 0.8, 4.8, 0.12, 0.42, 2.0, 0.02, 0.08, 0.95, 0.6, 0.6, 1.5, 0.05);
        if (Math.random() < 0.5) this.add.spawn(px, py, pz, _v.x * sp * 1.05, _v.y * sp, _v.z * sp * 1.05, life * 0.6, 0.5, 1.6, 0.6, 1.1, 2.2, 0.1, 0.3, 1.4, 0.6, 0.4, 0);
      } else {
        this.add.spawn(px, py, pz, _v.x * sp, _v.y * sp, _v.z * sp, life, 0.8, 4.4, 1.4, 1.05, 0.3, 0.95, 0.22, 0.02, 0.5, 0.6, 1.5, 0.05);
      }
    }
    if (Math.random() < dt * 25) {
      const j = rnd(8, 14);
      this.norm.spawn(o.x + dir.x * j, o.y + dir.y * j + 1, o.z + dir.z * j, dir.x * 6 + rnd(-1, 1), rnd(2, 4), dir.z * 6 + rnd(-1, 1), rnd(1.4, 2.2), 3, 9, 0.12, 0.11, 0.1, 0.3, 0.28, 0.27, 0.45, 0.8, 1.5, 0.15);
    }
  }
  // fighting-game impact: starburst + shockwave ring (+ speed lines on heavy) on top of the spark burst
  impact(p, kind, style, dir) {
    const I = this.imp;
    if (kind === 'block') { I.spawn(1, p, 1, 6, 0.18, IMP_COL.block); I.spawn(3, p, 3, 4, 0.12, IMP_COL.block, 0.8); return; }
    if (kind === 'grab') { I.spawn(3, p, 2, 4.5, 0.12, [2.6, 2.5, 2.2]); I.spawn(1, p, 1.5, 9, 0.2, [2.6, 2.5, 2.2], 0.8); return; }
    if (kind === 'escape') { I.spawn(3, p, 2, 5, 0.12, IMP_COL.block); I.spawn(1, p, 2, 12, 0.25, IMP_COL.block); return; }
    if (kind === 'erupt') { const c = IMP_COL[style] || IMP_COL.heavy; I.spawn(0, p, 6, 16, 0.22, c); I.spawn(1, p, 4, 30, 0.4, c); I.spawn(1, p, 2, 20, 0.3, c, 0.7); I.spawn(3, p, 14, 22, 0.35, c, 0.6); return; }
    // fighting-game hit spark: a hot core flash + sharp slivers bursting out along the blow (heavy: more, longer, + a quick ring)
    const heavy = kind === 'heavy', c = heavy ? IMP_COL.heavy : IMP_COL.hit;
    const base = I.screenAngle(dir), n = heavy ? 11 : 7;
    I.spawn(3, p, heavy ? 3 : 2, heavy ? 5 : 3.2, heavy ? 0.1 : 0.07, c);
    for (let i = 0; i < n; i++) {
      const aimed = base !== null && i < n * 0.7, ang = aimed ? base + rnd(-0.8, 0.8) : rnd(0, 6.28);
      const len = (aimed ? 1 : 0.6) * (heavy ? rnd(6, 11) : rnd(3.5, 6.5));
      I.spawn(4, p, len * 0.3, len, heavy ? rnd(0.13, 0.18) : rnd(0.09, 0.13), c, 1, ang, (heavy ? rnd(0.9, 1.5) : rnd(0.6, 1.0)));
    }
    if (heavy) I.spawn(1, p, 2, 10, 0.16, c, 0.7);
  }
  // spark burst on hits; dir (optional) = hit direction, sparks spray mostly that way
  hit(p, heavy, blocked, dir) {
    this.impact(p, blocked ? 'block' : heavy ? 'heavy' : 'hit', null, dir);
    const n = heavy ? 26 : 14;
    for (let i = 0; i < n; i++) {
      _v.set(rnd(-1, 1), rnd(-0.6, 1), rnd(-1, 1)).normalize();
      if (dir && Math.random() < 0.65) _v.addScaledVector(dir, 1.6).normalize();
      _v.multiplyScalar(rnd(8, heavy ? 30 : 20));
      if (blocked) this.add.spawn(p.x, p.y, p.z, _v.x, _v.y, _v.z, rnd(0.15, 0.35), 0.5, 0.1, 1.2, 1.8, 3, 0.3, 0.5, 1.2, 1, 3, -20);
      else this.add.spawn(p.x, p.y, p.z, _v.x, _v.y, _v.z, rnd(0.1, 0.25), 0.5, 0.1, 2.6, 2.6, 2.4, 1.0, 0.95, 0.8, 1, 4, -20);   // white impact sparks (not embers)
    }
    for (let i = 0; i < (heavy ? 10 : 4); i++) this.norm.spawn(p.x, p.y, p.z, rnd(-3, 3), rnd(0, 3), rnd(-3, 3), rnd(0.5, 0.9), 1.5, 4, 0.8, 0.78, 0.72, 0.6, 0.58, 0.55, 0.5, 2);
  }
  dust(p, n = 10, spread = 2, size = 3, col = [0.55, 0.5, 0.44]) {
    for (let i = 0; i < n; i++) {
      this.norm.spawn(p.x + rnd(-spread, spread), p.y + rnd(0, spread * 0.5), p.z + rnd(-spread, spread), rnd(-3, 3), rnd(0.5, 4), rnd(-3, 3),
        rnd(1.0, 2.2), size, size * 2.6, col[0], col[1], col[2], col[0] * 0.8, col[1] * 0.8, col[2] * 0.8, 0.55, 1.2, 0.4, 0.1);
    }
  }
  dustRing(p, radius, n = 36) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rnd(0, 0.2);
      _v.set(Math.cos(a), 0, Math.sin(a));
      this.norm.spawn(p.x + _v.x * radius * 0.3, p.y + 0.4, p.z + _v.z * radius * 0.3, _v.x * radius * 2.4, rnd(0.5, 2.5), _v.z * radius * 2.4,
        rnd(0.9, 1.5), 2.5, 7, 0.6, 0.55, 0.48, 0.5, 0.46, 0.42, 0.6, 2.5, 0, 0.05);
    }
  }
  explosion(p, s = 1) {
    for (let i = 0; i < 40 * s; i++) {
      _v.set(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(3, 11) * s);
      this.add.spawn(p.x, p.y, p.z, _v.x, _v.y, _v.z, rnd(0.4, 0.8), 2 * s, 6 * s, 2.5, 1.6, 0.6, 1.2, 0.2, 0.02, 1, 2.5, 2);
    }
    for (let i = 0; i < 22 * s; i++) {
      _v.set(rnd(-1, 1), rnd(0, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(1.5, 5) * s);
      this.norm.spawn(p.x, p.y + 0.5, p.z, _v.x, _v.y + 2, _v.z, rnd(1.6, 3), 3 * s, 10 * s, 0.1, 0.09, 0.08, 0.35, 0.33, 0.32, 0.7, 1.2, 1, 0.1);
    }
    for (let i = 0; i < 25 * s; i++) {
      _v.set(rnd(-1, 1), rnd(0.2, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(10, 24));
      this.add.spawn(p.x, p.y, p.z, _v.x, _v.y, _v.z, rnd(0.4, 0.9), 0.4, 0.1, 3, 2, 0.8, 1, 0.3, 0.05, 1, 0.8, -25);
    }
    this.flash(p, 0xff8a30, 0.35 * s);
  }
  flameBlue(p, s = 1) {
    this.add.spawn(p.x + rnd(-0.5, 0.5) * s, p.y, p.z + rnd(-0.5, 0.5) * s, rnd(-0.5, 0.5), rnd(2, 4.5), rnd(-0.5, 0.5), rnd(0.5, 0.9), 1.4 * s, 0.3, 0.5, 0.9, 2.2, 0.05, 0.2, 1.1, 0.9, 0.5, 1);
  }
  flame(p, s = 1) {
    this.add.spawn(p.x + rnd(-0.5, 0.5) * s, p.y, p.z + rnd(-0.5, 0.5) * s, rnd(-0.5, 0.5), rnd(2, 4.5), rnd(-0.5, 0.5), rnd(0.5, 0.9), 1.4 * s, 0.3, 2.2, 1.2, 0.35, 1.2, 0.2, 0.02, 0.9, 0.5, 1);
    if (Math.random() < 0.25) this.norm.spawn(p.x, p.y + 1.5, p.z, rnd(-0.5, 0.5), rnd(2, 3.5), rnd(-0.5, 0.5), rnd(2, 3.2), 2 * s, 6 * s, 0.12, 0.11, 0.1, 0.32, 0.3, 0.3, 0.4, 0.4, 0.6, 0.15);
  }
  // slow, billowing collapse cloud that lingers and spreads along the ground
  bigDust(p, spread = 6, n = 14, col = [0.6, 0.57, 0.52]) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, 6.28), r = rnd(0, spread);
      this.norm.spawn(p.x + Math.cos(a) * r, p.y + rnd(0, spread * 0.4), p.z + Math.sin(a) * r, Math.cos(a) * rnd(2, 7), rnd(0.5, 3), Math.sin(a) * rnd(2, 7),
        rnd(4, 7.5), rnd(5, 9), rnd(16, 26), col[0], col[1], col[2], col[0] * 0.85, col[1] * 0.85, col[2] * 0.85, 0.5, 0.9, 0.15, 0.08);
    }
  }
  glass(p, n = 6) {
    for (let i = 0; i < n; i++) this.add.spawn(p.x, p.y, p.z, rnd(-5, 5), rnd(0, 6), rnd(-5, 5), rnd(0.5, 1.1), 0.35, 0.2, 1.2, 1.6, 2.0, 0.4, 0.6, 0.8, 1, 0.5, -22);
  }
  splash(p, s = 1) {
    for (let i = 0; i < 26 * s; i++) this.norm.spawn(p.x + rnd(-1, 1), p.y, p.z + rnd(-1, 1), rnd(-3, 3) * s, rnd(5, 13) * s, rnd(-3, 3) * s, rnd(0.6, 1.2), 1, 2.5, 0.85, 0.92, 0.95, 0.7, 0.8, 0.85, 0.8, 0.3, -24);
  }
  chargeGlow(p, style) {
    const c = style === 'cat' ? [0.6, 1.2, 3] : [3, 2.2, 0.6];
    _v.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(1.5, 2.5));
    this.add.spawn(p.x + _v.x, p.y + _v.y, p.z + _v.z, -_v.x * 4, -_v.y * 4, -_v.z * 4, 0.25, 0.6, 0.1, c[0], c[1], c[2], c[0], c[1], c[2], 1);
  }
  // pre-eruption ground glow for the super's fire pillar (k: 0..1 build-up)
  glow(p, style, k) { if (Math.random() < 0.35) this.imp.spawn(3, _v.set(p.x, p.y + 0.6, p.z), 3 + 6 * k, 5 + 8 * k, 0.25, IMP_COL[style] || IMP_COL.heavy, 0.25 + 0.4 * k); }
  // fire landing on a body: a burst of flames clinging to the hit point (style-coloured), no punch sparkle
  fireHit(p, style, s = 1) {
    for (let i = 0; i < 14 * s; i++) (style === 'cat' ? this.flameBlue : this.flame).call(this, _v.set(p.x + rnd(-1.5, 1.5) * s, p.y + rnd(-1.5, 1.5) * s, p.z + rnd(-1.5, 1.5) * s), 1.6 * s);
    this.flash(p, style === 'cat' ? 0x6aa8ff : 0xff8a30, 0.12 * s);
  }
  steam(p) { this.norm.spawn(p.x + rnd(-1, 1), p.y, p.z + rnd(-1, 1), rnd(-1, 1), rnd(2, 4), rnd(-1, 1), rnd(1.5, 2.5), 2, 6, 0.9, 0.9, 0.92, 0.8, 0.8, 0.82, 0.4, 0.5, 0.5, 0.1); }
}

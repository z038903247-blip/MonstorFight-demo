// Destructible harbour-city arena (inspired by the 環境 reference images: waterfront road, quay with
// bollards, container yard + gantry crane, red lattice port tower, ferris wheel, mid/high-rise blocks).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import * as TX from './textures.js';
import { sfx } from './audio.js';

export const ARENA = { minX: -118, maxX: 118, minZ: -62, maxZ: 35.2, seaZ: 37.5, waterY: -1.6 };
const CH = 1.5;
const GRAV = -30;
const rnd = (a, b) => a + Math.random() * (b - a);
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _c = new THREE.Color();
const _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
const LAMP_MAT = new THREE.MeshStandardMaterial({ color: 0xffe6b0, emissive: 0xffc070, emissiveIntensity: 2.5 });
// street signage (Taiwanese shop signs), one cached material per sign
const SIGNS = [['自助餐', '#f4f1e8', '#b01818'], ['牛肉麵', '#b8261e', '#fff3d6'], ['檳榔', '#1f8a3a', '#ffffff'], ['機車行', '#1e3c8a', '#ffffff'], ['早餐店', '#f2c21b', '#7a1a10'],
  ['藥局', '#1f6a3a', '#ffffff'], ['便當', '#e8e2d2', '#c01a1a'], ['珍珠奶茶', '#2a1a10', '#f5d08a'], ['鹹酥雞', '#d81e1e', '#ffe680'], ['診所', '#ffffff', '#1a5ab8'],
  ['當舖', '#7a1414', '#f5e6a0'], ['五金行', '#2c5a8c', '#ffffff'], ['旅社', '#5a2a6a', '#ffe0f0'], ['麵店', '#f2efe6', '#222'], ['火鍋', '#c81e1e', '#fff'],
  ['網咖', '#101820', '#3af0ff'], ['眼鏡', '#ffffff', '#202020'], ['果汁', '#ff8a1a', '#ffffff'], ['海產', '#1a4a8a', '#ffe680'], ['補習班', '#ffef3a', '#1a2a8a']];
const SIGN_MATS = new Map();
function signMat(txt, bg, fg) {
  const k = txt + bg + fg; if (SIGN_MATS.has(k)) return SIGN_MATS.get(k);
  const t = TX.makeSign(txt, bg, fg), m = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0.25, roughness: 0.5 });
  SIGN_MATS.set(k, m); return m;
}
const groundAt = (x, z) => (z > ARENA.seaZ ? -6 : 0);

// ================================================================ instanced chunk storage
class ChunkMesh {
  constructor(geo, mat) { this.geo = geo; this.mat = mat; this.list = []; this.mesh = null; }
  finalize(scene) {
    const n = Math.max(1, this.list.length);
    if (this.geo.userData.tiled) {
      const a = new Float32Array(n * 2); this.list.forEach((c, i) => { a[i * 2] = c.tile ? c.tile[0] : 0; a[i * 2 + 1] = c.tile ? c.tile[1] : 0; });
      this.geo.setAttribute('aTile', new THREE.InstancedBufferAttribute(a, 2));
      const e = new Float32Array(n), d = new Float32Array(n); this.list.forEach((c, i) => { e[i] = c.ext ?? 63; d[i] = 0; });
      this.geo.setAttribute('aExt', new THREE.InstancedBufferAttribute(e, 1));
      this.dmg = new THREE.InstancedBufferAttribute(d, 1); this.dmg.setUsage(THREE.DynamicDrawUsage); this.geo.setAttribute('aDmg', this.dmg);
    }
    const m = new THREE.InstancedMesh(this.geo, this.mat, n);
    m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
    this.list.forEach((c, i) => { c.ii = i; if (c.buried) m.setMatrixAt(i, ZERO_M); else { _m.compose(c.pos, c.quat, c.size); m.setMatrixAt(i, _m); } m.setColorAt(i, c.color); });
    if (!this.list.length) m.setMatrixAt(0, ZERO_M);
    m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    this.mesh = m; scene.add(m);
  }
  hide(c) { this.mesh.setMatrixAt(c.ii, ZERO_M); this.mesh.instanceMatrix.needsUpdate = true; }
  show(c) { _m.compose(c.pos, c.quat, c.size); this.mesh.setMatrixAt(c.ii, _m); this.mesh.instanceMatrix.needsUpdate = true; }
  setDmg(c, v) { if (this.dmg) { this.dmg.array[c.ii] = v; this.dmg.needsUpdate = true; } }
  tint(c, col) { this.mesh.setColorAt(c.ii, col); this.mesh.instanceColor.needsUpdate = true; }
}

// ================================================================ Blender-rendered facade atlases (see blender/facade_kit.py)
// 2048x1024 atlas: 4x2 tiles; row 0 = upper floors (4 variants), row 1 = ground floors (3) + roof tile (col 3)
const _tl = new THREE.TextureLoader(), _atlasMats = {};
function atlasTex(file, srgb) {
  const t = _tl.load(`assets/${file}`); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8; t.generateMipmaps = true; return t;
}
// shared by every facade material: time of day (0 day .. 1 night)
export const FACADE_U = { uNight: { value: 0.3 } };
function atlasBox() {
  const g = new THREE.BoxGeometry(1, 1, 1), uv = g.attributes.uv, n = uv.count, top = new Float32Array(n), face = new Float32Array(n);
  for (let i = 0; i < n; i++) { const f = (i / 4) | 0; face[i] = f; if (f === 2 || f === 3) top[i] = 1; uv.setXY(i, 0.004 + uv.getX(i) * 0.992, 0.004 + uv.getY(i) * 0.992); }
  g.setAttribute('aTop', new THREE.BufferAttribute(top, 1)); g.setAttribute('aFace', new THREE.BufferAttribute(face, 1)); g.userData.tiled = true;
  return g;
}
// Facade: Blender PBR atlas on exterior faces; windows (normal-map alpha) are interior-mapped rooms (parallax);
// faces that were inside the building (exposed once a neighbour breaks) show a cut-away of rooms + slabs; cracks grow with damage.
function atlasMat(style) {
  if (_atlasMats[style]) return _atlasMats[style];
  const orm = atlasTex(`${style}_orm.png`, false);
  const m = new THREE.MeshStandardMaterial({
    map: atlasTex(`${style}_alb.png`, true), normalMap: atlasTex(`${style}_nrm.png`, false), normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: orm, metalnessMap: orm, aoMap: orm, aoMapIntensity: 0.7, roughness: 1, metalness: 1,
    emissiveMap: atlasTex(`${style}_emi.png`, true), emissive: 0xffffff, emissiveIntensity: 1.0, envMapIntensity: 1.0,
  });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = FACADE_U.uNight;
    sh.vertexShader = sh.vertexShader.replace('#include <uv_pars_vertex>', `#include <uv_pars_vertex>
attribute vec2 aTile; attribute float aTop; attribute float aFace; attribute float aExt; attribute float aDmg;
varying vec3 vLP; varying vec3 vLC; varying vec3 vFN; varying vec2 vFUv; varying float vExtF; varying float vDmg; varying vec3 vSeed;`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>
        vec2 tOff = aTop > 0.5 ? vec2(3.0, 0.0) : vec2(aTile.x, 1.0 - aTile.y);
        vec2 tuv = (tOff + uv) * vec2(0.25, 0.5);
        #ifdef USE_MAP
          vMapUv = tuv;
        #endif
        #ifdef USE_NORMALMAP
          vNormalMapUv = tuv;
        #endif
        #ifdef USE_ROUGHNESSMAP
          vRoughnessMapUv = tuv;
        #endif
        #ifdef USE_METALNESSMAP
          vMetalnessMapUv = tuv;
        #endif
        #ifdef USE_AOMAP
          vAoMapUv = tuv;
        #endif
        #ifdef USE_EMISSIVEMAP
          vEmissiveMapUv = tuv;
        #endif
        vLP = position; vFN = normal; vFUv = uv; vDmg = aDmg;
        vExtF = mod(floor(aExt / exp2(aFace) + 0.001), 2.0);
        #ifdef USE_INSTANCING
          mat4 _im = modelMatrix * instanceMatrix;
        #else
          mat4 _im = modelMatrix;
        #endif
        vSeed = _im[3].xyz;
        vLC = (inverse(_im) * vec4(cameraPosition, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uNight;
varying vec3 vLP; varying vec3 vLC; varying vec3 vFN; varying vec2 vFUv; varying float vExtF; varying float vDmg; varying vec3 vSeed;
float h13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h13(vec3(i, 1.0)), h13(vec3(i + vec2(1, 0), 1.0)), f.x), mix(h13(vec3(i + vec2(0, 1), 1.0)), h13(vec3(i + vec2(1, 1), 1.0)), f.x), f.y); }
float crackLines(vec2 p) {  // distance to voronoi cell borders
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y); vec2 o = vec2(h13(vec3(i + g, 3.0)), h13(vec3(i + g, 7.0)));
    float d = length(g + o - f); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
  return d2 - d1; }
// interior mapping: rooms are 0.5 local units (= one floor x one bay); returns room colour, lit = room light on
vec3 roomAt(vec3 p, vec3 d, vec3 n, out float lit, out float depth) {
  vec3 P = p * 2.0 + 1.0 - n * 0.002, D = d + vec3(1e-5);
  vec3 cell = floor(P);
  vec3 t = (cell + step(0.0, D) - P) / D;
  float tm = min(min(t.x, t.y), t.z); vec3 hp = P + D * tm, f = fract(hp);
  float rh = h13(cell * 1.7 + floor(vSeed * 0.67)), rh2 = h13(cell.zxy * 3.1 + floor(vSeed * 0.67) + 11.0);
  lit = step(1.0 - mix(0.1, 0.36, uNight), rh2);
  vec3 wallC = mix(vec3(0.62, 0.6, 0.55), vec3(0.5, 0.56, 0.6), step(0.5, rh)) * mix(0.75, 1.05, fract(rh * 7.0));
  if (rh > 0.85) wallC = vec3(0.55, 0.62, 0.5);
  vec3 c;
  if (tm == t.y) {
    if (D.y < 0.0) { c = mix(vec3(0.32, 0.22, 0.14), vec3(0.38, 0.38, 0.36), step(0.6, rh)) * (0.85 + 0.15 * step(0.5, fract(f.x * 6.0 + step(0.5, fract(f.z * 2.0)) * 0.5))); }
    else { c = vec3(0.82, 0.82, 0.8); float lp = max(abs(f.x - 0.5), abs(f.z - 0.5)); c += lit * vec3(1.3, 1.2, 1.0) * (1.0 - smoothstep(0.08, 0.13, lp)); }
  } else {
    c = wallC; vec3 an = abs(n);
    bool back = (tm == t.x && an.x > 0.5) || (tm == t.z && an.z > 0.5);
    float u = tm == t.x ? f.z : f.x, v = f.y;
    if (back) {
      if (rh > 0.3 && v < 0.32 && abs(u - 0.5) < 0.3) c = mix(vec3(0.08, 0.07, 0.06), vec3(0.25, 0.12, 0.08), step(0.6, rh2)); // sofa / desk
      if (rh < 0.3 && v > 0.15 && v < 0.75 && u > 0.08 && u < 0.32) c = vec3(0.3, 0.2, 0.12);                                   // shelf / door
      if (v > 0.45 && v < 0.7 && abs(u - 0.62) < 0.12 && rh > 0.55) c = vec3(0.18, 0.3, 0.38);                                   // picture / tv
    }
  }
  depth = tm;
  c *= mix(1.0, 0.55, clamp(tm * 1.4, 0.0, 1.0));
  return c;
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 _n = normalize(vFN), _d = normalize(vLP - vLC);
      float _lit = 0.0, _dep = 0.0, winMask = 0.0, cut = 1.0 - vExtF;
      vec3 _room = vec3(0.0);
      #ifdef USE_NORMALMAP
        winMask = texture2D(normalMap, vNormalMapUv).a * vExtF;
      #endif
      bool sideFace = abs(_n.y) < 0.5;
      if (cut > 0.5) {
        if (sideFace) {
          _room = roomAt(vLP, _d, _n, _lit, _dep);
          vec3 P = vLP * 2.0 + 1.0; float fy = fract(P.y), fu = abs(_n.x) > 0.5 ? fract(P.z) : fract(P.x);
          float slab = 1.0 - step(0.07, fy) * step(fy, 0.97), wallE = 1.0 - step(0.035, fu) * step(fu, 0.965);
          float rough = vn(vFUv * 23.0 + vSeed.xz);
          vec3 conc = vec3(0.46, 0.45, 0.43) * (0.7 + 0.4 * rough);
          diffuseColor.rgb = mix(_room * 0.6, conc, max(slab, wallE * 0.85));
          winMask = 0.0; _lit *= 1.0 - max(slab, wallE);
        } else {
          float rough = vn(vFUv * 17.0 + vSeed.xz);
          diffuseColor.rgb = (_n.y > 0.0 ? vec3(0.42, 0.41, 0.39) : vec3(0.7, 0.7, 0.68)) * (0.65 + 0.5 * rough);
        }
      } else if (winMask > 0.02 && sideFace) {
        _room = roomAt(vLP, _d, _n, _lit, _dep);
        float fres = pow(1.0 - abs(dot(_d, _n)), 3.0);
        diffuseColor.rgb = mix(diffuseColor.rgb, _room * 0.35 + diffuseColor.rgb * 0.25, winMask * (1.0 - fres * 0.6));
      }
      // cracks grow with damage
      if (vDmg > 0.05) {
        vec2 cp = (abs(_n.x) > 0.5 ? vLP.zy : abs(_n.y) > 0.5 ? vLP.xz : vLP.xy) * 4.0 + vSeed.xz * 0.37;
        float e = crackLines(cp), e2 = crackLines(cp * 2.3 + 5.0);
        float cr = (1.0 - smoothstep(0.0, 0.05 + 0.04 * vDmg, e)) * step(0.35, vDmg) + (1.0 - smoothstep(0.0, 0.035, e2)) * smoothstep(0.1, 0.5, vDmg) * 0.7;
        diffuseColor.rgb *= 1.0 - clamp(cr, 0.0, 1.0) * 0.75;
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.8, 0.78, 0.76), smoothstep(0.3, 1.0, vDmg) * vn(vLP.xy * 9.0 + vSeed.zx));
      }`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      if (cut > 0.5) { roughnessFactor = 0.92; metalnessFactor = 0.0; }
      else if (winMask > 0.02) { roughnessFactor = mix(roughnessFactor, 0.06, winMask); metalnessFactor = mix(metalnessFactor, 0.15, winMask); }`)
      .replace('#include <normal_fragment_maps>', `vec3 _nBase = normal;
      #include <normal_fragment_maps>
      if (cut > 0.5) normal = _nBase;`)
      .replace('#include <emissivemap_fragment>', `
      #ifdef USE_EMISSIVEMAP
        vec3 _em = texture2D(emissiveMap, vEmissiveMapUv).rgb;
        totalEmissiveRadiance *= _em * (1.0 - winMask) * (0.15 + 1.6 * uNight) * vExtF;   // signs / shop lights
      #endif
      vec3 lampC = mix(vec3(1.0, 0.78, 0.5), vec3(0.8, 0.88, 1.0), step(0.7, fract(_dep * 13.0 + vSeed.y)));
      totalEmissiveRadiance += _room * lampC * _lit * (0.04 + 0.6 * uNight) * max(winMask, cut * (sideFace ? 1.0 : 0.0));
      totalEmissiveRadiance += _room * (0.06 + 0.1 * (1.0 - uNight)) * winMask;`);
  };
  m.customProgramCacheKey = () => 'facade-atlas-v2';
  return (_atlasMats[style] = m);
}

// ================================================================ debris (instanced broken-concrete rubble with simple physics)
function rubbleGeo() {
  // a chunky irregular lump: jittered low-poly icosphere squashed towards a slab, fits roughly in a unit box
  const g = new THREE.IcosahedronGeometry(0.62, 1), p = g.attributes.position, r = rng01(11);
  const seen = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!seen.has(k)) seen.set(k, [0.72 + r() * 0.5, (r() - 0.5) * 0.12]);
    const [s, o] = seen.get(k);
    p.setXYZ(i, Math.max(-0.5, Math.min(0.5, p.getX(i) * s + o)), Math.max(-0.5, Math.min(0.5, p.getY(i) * s * 0.85)), Math.max(-0.5, Math.min(0.5, p.getZ(i) * s - o)));
  }
  g.computeVertexNormals(); return g;
}
function rng01(seed) { let x = seed >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296); }
class Debris {
  constructor(scene, max = 3600) {
    this.max = max;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.02, flatShading: true });
    this.mesh = new THREE.InstancedMesh(rubbleGeo(), mat, max);
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    for (let i = 0; i < max; i++) { this.mesh.setMatrixAt(i, ZERO_M); this.mesh.setColorAt(i, _c.set(0x888888)); }
    scene.add(this.mesh);
    this.items = []; this.free = []; for (let i = max - 1; i >= 0; i--) this.free.push(i);
  }
  spawn(pos, size, color, vel, ang, life = rnd(7, 12)) {
    let idx;
    if (this.free.length) idx = this.free.pop();
    else { const old = this.items.shift(); idx = old.i; }
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(0, 3), rnd(0, 3), rnd(0, 3)));
    this.items.push({ i: idx, p: pos.clone(), v: vel.clone(), q, w: ang || new THREE.Vector3(rnd(-6, 6), rnd(-6, 6), rnd(-6, 6)), s: size.clone(), life, t: 0, rest: false, splashed: false });
    this.mesh.setColorAt(idx, _c.set(color)); this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt, fx) {
    const keep = [];
    for (const d of this.items) {
      d.t += dt;
      if (d.t > d.life) { this.mesh.setMatrixAt(d.i, ZERO_M); this.free.push(d.i); continue; }
      if (!d.rest) {
        d.v.y += GRAV * dt; d.p.addScaledVector(d.v, dt);
        const w = d.w, a = w.length();
        if (a > 1e-4) { _q.setFromAxisAngle(_v.copy(w).divideScalar(a), a * dt); d.q.premultiply(_q); }
        const g = groundAt(d.p.x, d.p.z), h = Math.min(d.s.x, d.s.y, d.s.z) * 0.5;
        if (d.p.z > ARENA.seaZ && d.p.y < ARENA.waterY && !d.splashed) { d.splashed = true; if (Math.random() < 0.3) fx.splash(_v.set(d.p.x, ARENA.waterY, d.p.z), 0.4); d.v.multiplyScalar(0.2); }
        if (d.p.y - h < g) {
          d.p.y = g + h;
          if (d.v.y < -3) { d.v.y *= -0.3; d.v.x *= 0.6; d.v.z *= 0.6; d.w.multiplyScalar(0.5); }
          else { d.v.set(0, 0, 0); d.rest = true; }
        }
      }
      const shrink = d.t > d.life - 1 ? Math.max(0.01, d.life - d.t) : 1;
      _v2.copy(d.s).multiplyScalar(shrink);
      _m.compose(d.p, d.q, _v2); this.mesh.setMatrixAt(d.i, _m);
      keep.push(d);
    }
    this.items = keep;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const d of this.items) { this.mesh.setMatrixAt(d.i, ZERO_M); this.free.push(d.i); } this.items = []; this.mesh.instanceMatrix.needsUpdate = true; }
}

// ================================================================ falling building sections (a cut-off block tips over as one piece, then shatters)
const RUBBLE_COLS = [0x8c8882, 0x6e6a64, 0x5a5650, 0x9a8f80];
class FallingSection {
  constructor(world, chunks, dir) {
    this.w = world; this.chunks = chunks; this.t = 0; this.checkT = 0; this.done = false; this.hitF = new Set();
    const box = new THREE.Box3();
    for (const c of chunks) { box.expandByPoint(_v.copy(c.pos).sub(c.half)); box.expandByPoint(_v.copy(c.pos).add(c.half)); }
    const ctr = box.getCenter(new THREE.Vector3()), ext = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    this.dir = dir.clone().setY(0).normalize();
    this.pivot = new THREE.Vector3(ctr.x + this.dir.x * ext.x, box.min.y, ctr.z + this.dir.z * ext.z);
    this.axis = new THREE.Vector3(0, 1, 0).cross(this.dir).normalize();
    this.height = ext.y * 2;
    this.group = new THREE.Group(); this.group.position.copy(this.pivot); world.scene.add(this.group);
    this.ang = 0; this.angV = rnd(0.1, 0.3); this.vy = 0; this.slide = rnd(0.5, 2.0);
    // toppling over a tall narrow block vs. pancaking a wide one
    this.tip = Math.min(1, this.height / Math.max(2, Math.max(ext.x, ext.z) * 2) * 0.9 + rnd(0, 0.3));
    const byCm = new Map();
    for (const c of chunks) { if (!byCm.has(c.cm)) byCm.set(c.cm, []); byCm.get(c.cm).push(c); }
    this.meshes = [];
    for (const [cm, list] of byCm) {
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(cm.geo.attributes)) if (!a.isInstancedBufferAttribute) g.setAttribute(k, a);
      g.setIndex(cm.geo.index); g.groups = cm.geo.groups;
      if (cm.geo.userData.tiled) {
        const n = list.length, a = new Float32Array(n * 2), e = new Float32Array(n), d = new Float32Array(n);
        list.forEach((c, i) => { a[i * 2] = c.tile ? c.tile[0] : 0; a[i * 2 + 1] = c.tile ? c.tile[1] : 0; e[i] = c.ext ?? 63; d[i] = Math.min(1, 0.35 + (1 - c.hp / c.maxHp)); });
        g.setAttribute('aTile', new THREE.InstancedBufferAttribute(a, 2)); g.setAttribute('aExt', new THREE.InstancedBufferAttribute(e, 1)); g.setAttribute('aDmg', new THREE.InstancedBufferAttribute(d, 1));
      }
      const m = new THREE.InstancedMesh(g, cm.mat, list.length);
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      list.forEach((c, i) => { _m.compose(_v.copy(c.pos).sub(this.pivot), c.quat, c.size); m.setMatrixAt(i, _m); m.setColorAt(i, c.color); });
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      this.group.add(m); this.meshes.push(m);
    }
  }
  worldPos(c, out) { return out.copy(c.pos).sub(this.pivot).applyQuaternion(this.group.quaternion).add(this.group.position); }
  update(dt, fighters) {
    if (this.done) return false;
    this.t += dt;
    const torque = this.tip * (0.5 + 2.6 * Math.sin(Math.min(this.ang + 0.15, 1.5)));
    this.angV += dt * torque; this.ang = Math.min(this.ang + this.angV * dt, 1.65);
    if (this.t > 0.25) this.vy += GRAV * (0.55 + 0.4 * (1 - this.tip)) * dt;
    this.group.position.y += this.vy * dt;
    this.group.position.addScaledVector(this.dir, this.slide * dt);
    this.group.quaternion.setFromAxisAngle(this.axis, this.ang);
    // dust trailing from the broken base while it goes
    if (Math.random() < dt * 8) { const c = this.chunks[(Math.random() * this.chunks.length) | 0]; this.w.fx.dust(this.worldPos(c, _v), 2, 2, 3); }
    this.checkT -= dt;
    if (this.checkT > 0) return true;
    this.checkT = 0.06;
    const speed = Math.abs(this.vy) + this.angV * this.height * 0.5;
    let hitGround = false, crushed = 0;
    const sample = this.chunks.length > 40 ? 40 : this.chunks.length;
    for (let s = 0; s < sample; s++) {
      const c = this.chunks[sample === this.chunks.length ? s : (Math.random() * this.chunks.length) | 0];
      const p = this.worldPos(c, _v3);
      if (p.y < c.half.y * 0.7) hitGround = true;
      // crush whatever is below / in the way (chain collapses)
      if (speed > 3 && s % 3 === 0) crushed += this.w.damage(p, 1.4, 60 + speed * 12, _v4.copy(this.dir).multiplyScalar(speed * 0.4).setY(-speed * 0.3), { skipProps: false, noSections: true });
      for (const f of fighters) {
        if (this.hitF.has(f) || f.state === 'ko') continue;
        if (Math.hypot(f.pos.x - p.x, f.pos.z - p.z) < 3.2 && p.y > f.pos.y && p.y < f.pos.y + f.height + 1) {
          this.hitF.add(f); this.w.onPropHitFighter?.({ vel: _v4.copy(this.dir).multiplyScalar(speed).setY(-speed), mass: 3, kind: 'rubble' }, f, Math.max(10, speed));
        }
      }
    }
    if (crushed > 4) { this.vy *= 0.6; this.angV *= 0.85; }
    if (hitGround || this.t > 6) { this.shatter(speed); return false; }
    return true;
  }
  shatter(speed) {
    this.done = true;
    const W = this.w, vel = _v4.copy(this.dir).multiplyScalar(Math.min(12, speed * 0.35));
    let i = 0; const box = new THREE.Box3();
    for (const c of this.chunks) {
      const p = this.worldPos(c, new THREE.Vector3()); box.expandByPoint(p);
      const n = this.chunks.length > 200 ? 1 : 2;
      for (let k = 0; k < n; k++) {
        const sz = _v2.copy(c.size).multiplyScalar(rnd(0.22, 0.75)); sz.y *= rnd(0.35, 0.9);
        W.debris.spawn(_v.copy(p).add(_v3.set(rnd(-0.5, 0.5), rnd(-0.5, 0.5), rnd(-0.5, 0.5))), sz, k ? RUBBLE_COLS[(Math.random() * 4) | 0] : (Math.random() < 0.35 ? RUBBLE_COLS[(Math.random() * 4) | 0] : c.debris),
          _v3.copy(vel).add(new THREE.Vector3(rnd(-4, 4), rnd(0, 5), rnd(-4, 4))), null, rnd(25, 45));
      }
      if (c.glass && (i++ % 4) === 0) W.fx.glass(p, 4);
    }
    const ctr = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
    const span = Math.max(sz.x, sz.z) * 0.5 + 2;
    for (let k = 0; k < 4; k++) W.fx.bigDust(_v.set(ctr.x + rnd(-span, span) * 0.5, 0.5, ctr.z + rnd(-span, span) * 0.5), span * 0.6, 8);
    W.crater(ctr.x, ctr.z, Math.min(9, 2.5 + span * 0.35), Math.min(0.7, 0.25 + this.chunks.length * 0.002), true);
    W.damage(_v.set(ctr.x, 1, ctr.z), span, 220, _v3.set(0, 6, 0), { noSections: true });
    sfx.crash(Math.min(2, 0.6 + this.chunks.length / 60)); W.onImpact?.(ctr, Math.min(1.6, 0.4 + this.chunks.length / 80));
    this.w.scene.remove(this.group);
  }
}

// ================================================================ structures (chunk graphs with support)
class Structure {
  constructor(name, maxSpan, cm) { this.name = name; this.maxSpan = maxSpan; this.cm = cm; this.chunks = []; this.box = new THREE.Box3(); this.dirty = false; this.alive = 0; this.burnable = true; }
  add(pos, size, color, opt = {}) {
    const c = { s: this, cm: opt.cm || this.cm, pos: pos.clone(), size: size.clone(), quat: opt.quat ? opt.quat.clone() : new THREE.Quaternion(),
      color: new THREE.Color(color), base: new THREE.Color(color), hp: opt.hp ?? 40, maxHp: opt.hp ?? 40, alive: true, adj: [], burn: 0,
      grounded: pos.y - size.y / 2 < 0.05, rad: opt.rad ?? Math.max(size.x, size.y, size.z) * 0.5, debris: opt.debris ?? color, glass: !!opt.glass };
    c.half = opt.half || new THREE.Vector3(size.x / 2, size.y / 2, size.z / 2);
    c.cm.list.push(c); this.chunks.push(c); this.alive++;
    this.box.expandByPoint(_v.copy(pos).sub(c.half)); this.box.expandByPoint(_v.copy(pos).add(c.half));
    return c;
  }
  link(a, b, cost) { if (!a || !b) return; a.adj.push([b, cost]); b.adj.push([a, cost]); }
  autoLink(tol = 0.12) {
    const cs = this.chunks;
    for (let i = 0; i < cs.length; i++) for (let k = i + 1; k < cs.length; k++) {
      const a = cs[i], b = cs[k];
      const dx = Math.abs(a.pos.x - b.pos.x) - a.half.x - b.half.x, dy = Math.abs(a.pos.y - b.pos.y) - a.half.y - b.half.y, dz = Math.abs(a.pos.z - b.pos.z) - a.half.z - b.half.z;
      if (dx < tol && dy < tol && dz < tol) this.link(a, b, (dx < -0.1 && dz < -0.1) ? 0 : 1);
    }
  }
}

// ================================================================ props (merged vertex-coloured meshes, rigid-body-ish)
const propMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
const charMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, color: 0x2a2420 });
function part(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.clone(); g.applyMatrix4(_m.compose(_v.set(x, y, z), _q.setFromEuler(new THREE.Euler(rx, ry, rz)), _v2.set(sx, sy, sz)));
  const col = new THREE.Color(color), n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  const ng = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'color'].includes(k)) ng.deleteAttribute(k);
  return { g: ng, color, c: new THREE.Vector3(x, y, z), s: new THREE.Vector3(sx, sy, sz) };
}
const BOX = new THREE.BoxGeometry(1, 1, 1), CYL = new THREE.CylinderGeometry(1, 1, 1, 10), SPHG = new THREE.SphereGeometry(1, 10, 8), CONE = new THREE.ConeGeometry(1, 1, 8);

// ---- Blender prop kit (blender/props_kit.py -> assets/props.bin): real-scale cars, bus, truck, trees, lamps
const KIT = {};
export async function preloadProps() {
  try {
    const buf = await (await fetch('assets/props.bin')).arrayBuffer();
    const hl = new Uint32Array(buf, 0, 1)[0], hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl)));
    const base = 4 + hl;
    for (const [name, e] of Object.entries(hdr)) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, base + e.pos, e.count * 3), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(buf, base + e.nrm, e.count * 3), 3));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(buf, base + e.col, e.count * 3), 3));
      KIT[name] = { g, min: new THREE.Vector3(...e.min), max: new THREE.Vector3(...e.max) };
    }
  } catch (e) { console.warn('prop kit missing', e); }
}
// a Prop part from a kit model; vertex colour (1,0,1) is replaced by the paint colour
function kitPart(name, paint = 0xffffff, ry = 0, s = 1) {
  const k = KIT[name], g = k.g.clone();
  const col = g.attributes.color.array.slice(); const pc = new THREE.Color(paint);
  for (let i = 0; i < col.length; i += 3) if (col[i] > 0.9 && col[i + 1] < 0.1 && col[i + 2] > 0.9) { col[i] = pc.r; col[i + 1] = pc.g; col[i + 2] = pc.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (ry) g.rotateY(ry); if (s !== 1) g.scale(s, s, s);
  const sz = k.max.clone().sub(k.min).multiplyScalar(s);
  return { g, color: paint, c: new THREE.Vector3(0, sz.y / 2, 0), s: sz };
}
export const hasKit = () => !!KIT.sedan;

class Prop {
  constructor(world, kind, parts, opt = {}) {
    this.kind = kind; this.world = world;
    const geo = mergeGeometries(parts.map((p) => p.g));
    const ps = opt.scale ?? 1;
    if (ps !== 1) {
      geo.scale(ps, ps, ps);
      parts = parts.map((p) => ({ ...p, c: p.c.clone().multiplyScalar(ps), s: p.s.clone().multiplyScalar(ps) }));
      if (opt.extra) for (const e of opt.extra) { e.position.multiplyScalar(ps); e.scale.multiplyScalar(ps); }
    }
    geo.computeBoundingBox();
    this.mesh = new THREE.Mesh(geo, propMat); this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    this.group = new THREE.Group(); this.group.add(this.mesh);
    if (opt.extra) for (const e of opt.extra) this.group.add(e);
    this.parts = parts.map((p) => ({ c: p.c, color: p.color, s: p.s }));
    const bb = geo.boundingBox; this.local = bb.clone();
    this.corners = []; for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) this.corners.push(new THREE.Vector3(x, y, z));
    this.height = bb.max.y; this.radius = opt.radius ?? Math.max(bb.max.x - bb.min.x, bb.max.z - bb.min.z) * 0.5;
    this.hp = opt.hp ?? 30; this.mass = opt.mass ?? 1; this.burnable = opt.burnable ?? true; this.explosive = !!opt.explosive; this.heavy = !!opt.heavy;
    this.dynamic = false; this.vel = new THREE.Vector3(); this.ang = new THREE.Vector3(); this.alive = true; this.burn = 0; this.charred = false;
    this.restT = 0; this.owner = null; this.ownerT = 0; this.traffic = null; this.anchor = null; this.crushed = false; this.hitCooldown = 0;
    world.scene.add(this.group); world.props.push(this);
  }
  get pos() { return this.group.position; }
  center(out) { return out.set(this.group.position.x, this.group.position.y + this.height * 0.5, this.group.position.z); }
}

// ================================================================ world
export class World {
  constructor(scene, fx, renderer) {
    this.scene = scene; this.fx = fx; this.renderer = renderer;
    this.root = new THREE.Group(); scene.add(this.root);
    this.onPropHitFighter = null;
    this.buildStatic();
    this.build();
  }

  // ---------------------------------------------------------- static scenery (never destroyed)
  buildStatic() {
    const s = this.scene;
    const gt = TX.makeGround();
    const { x0, x1, z0, z1 } = TX.GROUND;
    // ground is a fine grid so impacts can dent it; a low-res damage canvas multiplies cracks / scorch into the albedo
    const GS = 0.75, nx = Math.round((x1 - x0) / GS), nz = Math.round((z1 - z0) / GS);
    const gGeo = new THREE.PlaneGeometry(x1 - x0, z1 - z0, nx, nz); gGeo.rotateX(-Math.PI / 2);
    this.groundGeo = gGeo; this.groundGrid = { x0, z0, nx, nz, dx: (x1 - x0) / nx, dz: (z1 - z0) / nz };
    this.groundBase = gGeo.attributes.position.array.slice();
    const DPU = 5, dc = document.createElement('canvas'); dc.width = Math.round((x1 - x0) * DPU); dc.height = Math.round((z1 - z0) * DPU);
    this.dmgCtx = dc.getContext('2d'); this.dmgCtx.fillStyle = '#fff'; this.dmgCtx.fillRect(0, 0, dc.width, dc.height); this.dmgPU = DPU;
    this.dmgTex = new THREE.CanvasTexture(dc); this.dmgTex.colorSpace = THREE.NoColorSpace;
    const gMat = new THREE.MeshStandardMaterial({ map: gt.map, roughnessMap: gt.rough, roughness: 1, metalness: 0.05, envMapIntensity: 1.2 });
    gMat.onBeforeCompile = (sh) => {
      sh.uniforms.uDmg = { value: this.dmgTex };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDmg;')
        .replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb *= texture2D(uDmg, vMapUv).rgb;');
    };
    const ground = new THREE.Mesh(gGeo, gMat);
    ground.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); ground.receiveShadow = true; s.add(ground);
    // outer ground (north & sides)
    const og = new THREE.Mesh(new THREE.PlaneGeometry(1400, 700).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x77726a, roughness: 0.8 }));
    og.position.set(0, -0.03, ARENA.seaZ - 350); og.receiveShadow = true; s.add(og);
    // seawall face
    const sw = new THREE.Mesh(new THREE.BoxGeometry(1400, 8, 1), new THREE.MeshStandardMaterial({ color: 0x8b877f, roughness: 0.9 }));
    sw.position.set(0, -4, ARENA.seaZ + 0.5); sw.receiveShadow = true; s.add(sw);
    // water
    this.waterNormal = TX.makeWaterNormal(); this.waterNormal.repeat.set(60, 30);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(2400, 1200).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x1d5563, roughness: 0.07, metalness: 0.1, normalMap: this.waterNormal, normalScale: new THREE.Vector2(0.35, 0.35), envMapIntensity: 1.4 }));
    water.position.set(0, ARENA.waterY, ARENA.seaZ + 600); s.add(water);
    // mountains (polar ridge band behind the city)
    const AN = 160, RN = 26, pos = [], col = [], idx = [];
    const ridge = (a, r) => { let h = 0, amp = 1, f = 1; for (let o = 0; o < 5; o++) { h += amp * (1 - Math.abs(Math.sin(a * 7 * f + o * 1.7 + r * 0.004 * f) * Math.cos(a * 3.3 * f - r * 0.006 * f + o))); amp *= 0.5; f *= 2.1; } return h; };
    for (let i = 0; i <= AN; i++) for (let k = 0; k <= RN; k++) {
      const a = -2.1 + 4.2 * i / AN, r = 260 + k * 22;
      const env = Math.sin(Math.min(1, (r - 260) / 300) * Math.PI) * (0.85 + 0.15 * Math.cos(a * 2));
      const h = 140 * ridge(a, r) * env * (Math.abs(a) > 1.6 ? 0.6 : 1);
      pos.push(Math.sin(a) * r, h - 2, -Math.cos(a) * r + 20);
      const t = Math.min(1, h / 120); col.push(0.16 + t * 0.1, 0.26 + t * 0.08, 0.17 + t * 0.06);
    }
    for (let i = 0; i < AN; i++) for (let k = 0; k < RN; k++) { const a = i * (RN + 1) + k, b = a + RN + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); mg.setIndex(idx); mg.computeVertexNormals();
    s.add(new THREE.Mesh(mg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: false })));
    // distant skyline (instanced boxes, non-interactive)
    const farTex = TX.makeFarWindows(); this.farMat = new THREE.MeshStandardMaterial({ map: farTex, emissiveMap: farTex, emissive: 0xffd8a0, emissiveIntensity: 0, roughness: 0.7 });
    const far = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), this.farMat, 520);
    let n = 0;
    for (let i = 0; i < 2000 && n < 520; i++) {
      const a = rnd(-1.5, 1.5), r = rnd(85, 300); const x = Math.sin(a) * r, z = -Math.cos(a) * r + 10;
      if (z > -66 || (Math.abs(x) < 135 && z > -72)) continue;
      const tall = Math.random() < 0.12 && r < 170;
      const h = tall ? rnd(30, 62) : rnd(5, 22) * (1 - (r - 70) / 400);
      const w = rnd(5, 12), d = rnd(5, 12);
      _m.compose(_v.set(x, ridge(a, r) * 0 + Math.max(0, (r - 230) * 0.5), z), _q.setFromEuler(new THREE.Euler(0, rnd(-0.3, 0.3), 0)), _v2.set(w, h, d));
      far.setMatrixAt(n, _m); far.setColorAt(n, _c.setHSL(rnd(0.05, 0.12), rnd(0.05, 0.2), rnd(0.55, 0.8))); n++;
    }
    far.count = n; far.castShadow = false; far.receiveShadow = true; s.add(far);
    // breakwater + lighthouse + distant cranes
    const bw = new THREE.Mesh(new THREE.BoxGeometry(260, 2, 6), new THREE.MeshStandardMaterial({ color: 0x9a978f, roughness: 0.9 })); bw.position.set(60, -0.6, 240); s.add(bw);
    const lh = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2, 12, 12), new THREE.MeshStandardMaterial({ color: 0xf2f0ea })); lh.position.set(185, 5, 240); s.add(lh);
    for (const [cx, cz] of [[170, 70], [190, 85], [150, 95]]) {
      const cm = new THREE.MeshStandardMaterial({ color: 0xb8442c, roughness: 0.6 });
      for (const lx of [-3, 3]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 22, 0.8), cm); leg.position.set(cx + lx, 11, cz); s.add(leg); }
      const bm = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 34), cm); bm.position.set(cx, 22, cz - 6); bm.rotation.x = 0.05; s.add(bm);
    }
    // clouds
    for (let i = 0; i < 46; i++) {
      const tex = TX.makeCloud(i + 1), a = rnd(0, Math.PI * 2), r = rnd(380, 820);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: rnd(0.55, 0.9) }));
      const warm = Math.max(0, Math.cos(a - 2.3));
      sp.material.color.setRGB(0.78 + warm * 0.3, 0.72 + warm * 0.12, 0.74 - warm * 0.1); sp.userData.warm = warm; (this.clouds || (this.clouds = [])).push(sp);
      sp.position.set(Math.cos(a) * r, rnd(110, 260), Math.sin(a) * r); const sc = rnd(180, 360); sp.scale.set(sc, sc * 0.45, 1); s.add(sp);
    }
    // light pools under street lamps (night)
    const poolTex = TX.makeRadial('glow');
    this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: poolTex, color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), 400);
    this.pools.count = 0; this.pools.renderOrder = 2; this.pools.frustumCulled = false; s.add(this.pools);
    // decal pool
    this.decalTex = { scorch: TX.makeRadial('scorch'), crack: TX.makeRadial('crack') };
    this.decals = []; this.decalI = 0;
    for (let i = 0; i < 70; i++) {
      const dm = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: this.decalTex.scorch, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
      dm.visible = false; dm.renderOrder = 1; dm.receiveShadow = true; s.add(dm); this.decals.push(dm);
    }
  }
  decal(kind, x, y, z, size) {
    if (z > ARENA.seaZ) return;
    const d = this.decals[this.decalI++ % this.decals.length];
    d.material.map = this.decalTex[kind]; d.material.needsUpdate = true;
    d.position.set(x, y + 0.03 + (this.decalI % 7) * 0.002, z); d.rotation.y = rnd(0, 6.28); d.scale.set(size, 1, size); d.visible = true;
  }

  // ---------------------------------------------------------- destructible content
  build() {
    const s = this.scene;
    for (const sec of this.sections || []) this.scene.remove(sec.group);
    this.sections = [];
    this.resetGround?.();
    this.props = []; this.lamps = []; this.structures = []; this.anchors = new Map(); this.burning = new Set(); this.dirty = new Set();
    this.debris = this.debris || new Debris(s);
    this.debris.clear();
    // chunk meshes
    const boxUV = () => {
      const g = new THREE.BoxGeometry(1, 1, 1), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) { const face = (i / 4) | 0; if (face === 2 || face === 3) uv.setXY(i, 0.94, 0.5); else uv.setX(i, uv.getX(i) * TX.FACADE_U); }
      return g;
    };
    this.cms = {};
    for (const st of TX.FACADE_STYLES) this.cms[st] = new ChunkMesh(atlasBox(), atlasMat(st));
    this.cms.solid = new ChunkMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.25 }));
    this.cms.container = new ChunkMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ map: TX.makeContainerTex(), roughness: 0.6, metalness: 0.3 }));

    this.buildBuildings();
    this.buildPort();
    this.buildTower();
    this.buildFerris();
    this.buildStreetProps();

    for (const cm of Object.values(this.cms)) { if (cm.mesh) { s.remove(cm.mesh); cm.mesh.dispose(); } cm.finalize(s); }
    this.cars = this.props.filter((p) => p.kind === 'car');
    this.totalChunks = this.structures.reduce((a, st) => a + st.chunks.length, 0);
    this.totalProps = this.props.length; this.destroyed = 0;
  }
  clearDynamic() {
    for (const p of this.props) this.scene.remove(p.group);
    if (this.wheel) this.scene.remove(this.wheel.group);
    for (const cm of Object.values(this.cms || {})) { if (cm.mesh) { this.scene.remove(cm.mesh); cm.mesh.dispose(); cm.mesh = null; } cm.list = []; }
    for (const d of this.decals) d.visible = false;
  }
  reset() { this.clearDynamic(); this.build(); }
  destructionPct() {
    const deadC = this.structures.reduce((a, st) => a + (st.chunks.length - st.alive), 0);
    const deadP = this.props.filter((p) => !p.alive || p.dynamic).length;
    return Math.min(100, Math.round(((deadC / Math.max(1, this.totalChunks)) * 0.75 + (deadP / Math.max(1, this.totalProps)) * 0.25) * 100 * 2.2));
  }

  addGridBuilding(x0, z0, nx, nz, ny, style, opt = {}) {
    const st = new Structure('bldg', opt.span ?? 2, this.cms[style]); this.structures.push(st); st.style = style;
    const grid = {}; const key = (i, k, j) => i + ',' + k + ',' + j;
    const tint = opt.tint ?? 1;
    const deb = TX.facadeDebrisColor(style);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      if (opt.setback && j >= opt.setback.from && (i < opt.setback.n || i >= nx - opt.setback.n || k < opt.setback.n)) continue;
      if (opt.mask && !opt.mask(i, k, j)) continue;
      const p = new THREE.Vector3(x0 + (i + 0.5) * CH, (j + 0.5) * CH, z0 + (k + 0.5) * CH);
      const col = _c.setRGB(tint * rnd(0.92, 1.0), tint * rnd(0.92, 1.0), tint * rnd(0.92, 1.0)).clone();
      const ch = grid[key(i, k, j)] = st.add(p, new THREE.Vector3(CH, CH, CH), col, { hp: 40, debris: deb, glass: style === 'glass' });
      ch.tile = j === 0 ? [(Math.random() * 3) | 0, 1] : [(Math.random() * 4) | 0, 0];
    }
    for (const kk in grid) {
      const [i, k, j] = kk.split(',').map(Number), c = grid[kk];
      st.link(c, grid[key(i + 1, k, j)], 1); st.link(c, grid[key(i, k + 1, j)], 1); st.link(c, grid[key(i, k, j + 1)], 0);
    }
    // chunks enclosed on 4 sides + above are invisible: skip drawing them until a neighbour breaks
    for (const kk in grid) {
      const [i, k, j] = kk.split(',').map(Number), c = grid[kk];
      const nb = [grid[key(i + 1, k, j)], grid[key(i - 1, k, j)], grid[key(i, k + 1, j)], grid[key(i, k - 1, j)], grid[key(i, k, j + 1)]];
      const nbAll = [grid[key(i + 1, k, j)], grid[key(i - 1, k, j)], grid[key(i, k, j + 1)], grid[key(i, k, j - 1)], grid[key(i, k + 1, j)], grid[key(i, k - 1, j)]];
      c.ext = nbAll.reduce((m, q, f) => m | (q ? 0 : 1 << f), 0) | (j === 0 ? 8 : 0);
      if (nb.every(Boolean)) { c.buried = true; c.cover = nb; }
      for (const n of nb) if (n) (n.hides || (n.hides = [])).push(c);
    }
    st.grid = grid; st.nx = nx; st.nz = nz; st.ny = ny; st.x0 = x0; st.z0 = z0;
    return st;
  }

  buildBuildings() {
    const pick = (a) => a[(Math.random() * a.length) | 0];
    // a row of city blocks between x0..x1, front face at zf (buildings extend to -z)
    const row = (x0, x1, zf, wR, dR, hR, styles, opt = {}) => {
      let x = x0 + (Math.random() < 0.5 ? 0 : CH);
      while (true) {
        const w = (rnd(wR[0], wR[1] + 0.99) | 0), nz = (rnd(dR[0], dR[1] + 0.99) | 0), ny = (rnd(hR[0], hR[1] + 0.99) | 0);
        if (x + w * CH > x1) break;
        const b = this.addGridBuilding(x, zf - nz * CH, w, nz, ny, pick(styles), { setback: opt.setback && Math.random() < 0.5 ? { from: ny - (3 + ((Math.random() * 4) | 0)), n: 1 } : null });
        if (opt.shops && Math.random() < 0.75) this.addShopFront(b);
        if (Math.random() < (opt.roof ?? 0.5)) this.addRoofProps(b);
        x += w * CH + CH * (Math.random() < 0.5 ? 1 : 2);
      }
    };
    // Kaohsiung-like mix: tiled walk-ups with iron window cages along the street, 90s office blocks behind, glass towers at the back
    const A = ['tw_apart', 'tw_apart', 'tw_old', 'tw_old', 'tw_office', 'apart', 'brick'], Bs = ['tw_office', 'tw_apart', 'office', 'glass', 'tw_office', 'dark'], Cs = ['glass', 'glass', 'tw_office', 'dark', 'office'];
    // row A: shops along the boulevard (face z -12); cross streets at x -22 / 24
    for (const [x0, x1] of [[-118, -84], [-45, -25], [-19, 21], [27, 45], [46, 56], [74, 118]]) row(x0, x1, -12, [4, 7], [4, 6], [5, 15], A, { shops: true, roof: 0.6 });
    // row B: taller towers (face z -24)
    for (const [x0, x1] of [[-118, -84], [-44, -25], [-19, 21], [27, 45], [74, 118]]) row(x0, x1, -24, [4, 6], [4, 5], [13, 24], Bs, { setback: true });
    this.buildSkyTower(-9, -62);
    // row C: the high-rise district behind the second avenue (face z -40)
    for (const [x0, x1] of [[-118, -60], [-56, -25], [-19, 21], [27, 62], [66, 118]]) row(x0, x1, -40, [4, 7], [4, 6], [18, 32], Cs, { setback: true, roof: 0.4 });
  }
  // Kaohsiung-style landmark: two legs with an open gap that join into one tower, stepped crown + spire (~310 m)
  buildSkyTower(x0, z0) {
    const nx = 12, nz = 6, ny = 44;
    const mask = (i, k, j) => j < 18 ? (i < 4 || i >= 8) : j < 26 ? true : j < 34 ? (i >= 2 && i < 10) : j < 40 ? (i >= 3 && i < 9 && k >= 1 && k < 5) : (i >= 4 && i < 8 && k >= 1 && k < 5);
    const b = this.addGridBuilding(x0, z0, nx, nz, ny, 'glass', { mask, span: 3 });
    const top = b.grid[`5,2,${ny - 1}`];
    let prev = top;
    for (let s = 0; s < 8; s++) {
      const c = b.add(new THREE.Vector3(x0 + 6 * CH, (ny + 0.5) * CH + s * 1.5, z0 + 3 * CH), new THREE.Vector3(0.35 - s * 0.03, 1.5, 0.35 - s * 0.03), 0xd8dde2, { cm: this.cms.solid, hp: 30, rad: 0.8 });
      b.link(prev, c, 0); prev = c;
    }
    return b;
  }
  addShopFront(b) {
    const tw = b.style.startsWith('tw_');
    const zf = b.z0 + b.nz * CH;
    // vertical signboards sticking out of the facade, stacked up the building like a Taiwanese street
    const n = tw ? 2 + ((Math.random() * 3) | 0) : 1;
    const used = new Set();
    for (let s = 0; s < n; s++) {
      const i = (Math.random() * b.nx) | 0, j = 1 + ((Math.random() * Math.min(5, b.ny - 1)) | 0);
      if (used.has(i) || !b.grid[`${i},${b.nz - 1},${j}`]) continue; used.add(i);
      const [txt, bg, fg] = SIGNS[(Math.random() * SIGNS.length) | 0];
      const signMesh = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45 * txt.length + 0.2, 0.12), signMat(txt, bg, fg));
      signMesh.castShadow = true;
      const sp = new Prop(this, 'sign', [part(BOX, 0x333333, 0, 0, -0.35, 0, 0, 0, 0.08, 0.08, 0.7)], { scale: 0.6, hp: 8, mass: 0.3, extra: [signMesh] });
      sp.pos.set(b.x0 + (i + rnd(0.2, 0.8)) * CH, (j + 0.5) * CH + 0.3, zf + 0.5); sp.group.rotation.y = Math.PI / 2;
      this.anchorProp(sp, b.grid[`${i},${b.nz - 1},${j}`]);
    }
  }
  addRoofProps(b) {
    const topY = b.ny * CH;
    const ix = (rnd(0, b.nx - 1.01) | 0), iz = (rnd(0, b.nz - 1.01) | 0);
    const c = b.grid[`${ix},${iz},${b.ny - 1}`]; if (!c) return;
    const r = Math.random();
    let p;
    if (r < 0.4) p = new Prop(this, 'tank', [part(CYL, 0xd8d4cc, 0, 0.9, 0, 0, 0, 0, 0.7, 1.2, 0.7), part(BOX, 0x666666, 0, 0.15, 0, 0, 0, 0, 1.3, 0.3, 1.3)], { scale: 0.6, hp: 15, mass: 0.6 });
    else if (r < 0.75) p = new Prop(this, 'ac', [part(BOX, 0xc8c8c0, 0, 0.35, 0, 0, 0, 0, 1.2, 0.7, 0.8), part(CYL, 0x555555, 0, 0.72, 0, 0, 0, 0, 0.3, 0.05, 0.3)], { scale: 0.5, hp: 10, mass: 0.4 });
    else p = new Prop(this, 'antenna', [part(CYL, 0xd0d0d0, 0, 2, 0, 0, 0, 0, 0.06, 4, 0.06), part(BOX, 0xb83020, 0, 4.05, 0, 0, 0, 0, 0.2, 0.2, 0.2)], { scale: 0.7, hp: 6, mass: 0.2 });
    p.pos.set(c.pos.x, topY, c.pos.z);
    this.anchorProp(p, c);
  }
  anchorProp(p, c) { p.anchor = c; if (!this.anchors.has(c)) this.anchors.set(c, []); this.anchors.get(c).push(p); }

  buildPort() {
    const cols = [0xb8452f, 0x2e5d8a, 0x3b7a4a, 0xd28a2a, 0x8a3a2a, 0x4a6aa8, 0xcfc8b8, 0x2a7a7a];
    const pick = () => cols[(Math.random() * cols.length) | 0];
    const CW = 3.0, CHh = 1.35, CD = 1.25;
    const stack = (x0, z0, nx, nz) => {
      const st = new Structure('containers', 0, this.cms.container); this.structures.push(st);
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
        const h = (rnd(1, 4.99) | 0);
        for (let j = 0; j < h; j++) st.add(new THREE.Vector3(x0 + (i + 0.5) * CW, (j + 0.5) * CHh, z0 + (k + 0.5) * CD), new THREE.Vector3(CW - 0.06, CHh - 0.02, CD - 0.08), pick(), { hp: 55 });
      }
      st.autoLink(0.1); st.burnable = false;
    };
    stack(-78, -31, 3, 4); stack(-78, -24, 3, 4); stack(-68, -31, 2, 4); stack(-78, -10, 3, 6); stack(-77, 6, 2, 5);
    // loose containers as props
    for (const [x, z, ry] of [[-60, -20, 0.2], [-52, 4, 1.4], [-70, 18, 0.5], [-58, -32, 0], [-50, -14, 1.2]]) {
      const c = new Prop(this, 'container', [part(BOX, pick(), 0, CHh / 2, 0, 0, 0, 0, CW, CHh, CD)], { hp: 60, mass: 3, burnable: false });
      c.pos.set(x, 0, z); c.group.rotation.y = ry;
    }
    // gantry crane (red/white) straddling the quay, boom over the water
    const st = new Structure('crane', 16, this.cms.solid); this.structures.push(st);
    const red = 0xc4462f, white = 0xe8e4dc;
    const legX = [-64.6, -55.4], legZ = [25, 33], LH = 1.6, NL = 11;
    for (const lx of legX) for (const lz of legZ) for (let j = 0; j < NL; j++) st.add(new THREE.Vector3(lx, (j + 0.5) * LH, lz), new THREE.Vector3(0.9, LH, 0.9), j % 4 === 3 ? white : red, { hp: 70 });
    const topY = NL * LH;
    for (const lx of legX) for (let z = 8; z <= 50; z += 1.5) st.add(new THREE.Vector3(lx, topY + 0.6, z), new THREE.Vector3(0.9, 1.2, 1.5), (((z - 8) / 3) | 0) % 2 ? white : red, { hp: 70 });
    for (const lz of [25, 33, 8.75, 49.25]) for (let x = legX[0] + 1.2; x < legX[1] - 0.6; x += 1.5) st.add(new THREE.Vector3(x, topY + 0.6, lz), new THREE.Vector3(1.5, 1.2, 0.9), red, { hp: 70 });
    for (const lz of legZ) for (let x = legX[0] + 1.2; x < legX[1] - 0.6; x += 1.5) st.add(new THREE.Vector3(x, 7.5 * LH / 1.6 + 0.4, lz), new THREE.Vector3(1.5, 0.8, 0.8), red, { hp: 60 });
    for (let x = -63.5; x <= -56.5; x += 1.75) for (let j = 0; j < 2; j++) st.add(new THREE.Vector3(x, topY + 1.2 + (j + 0.5) * 1.25, 26.5), new THREE.Vector3(1.75, 1.25, 3), white, { hp: 60 });
    for (const lx of legX) for (let j = 0; j < 5; j++) st.add(new THREE.Vector3(lx, topY + 1.2 + (j + 0.5) * 1.6, 23), new THREE.Vector3(0.8, 1.6, 0.8), red, { hp: 60 });
    st.autoLink(0.12); st.burnable = false;
  }

  buildTower() {
    // red hyperboloid lattice port tower (ring chunks with twisted posts)
    const st = new Structure('tower', 3, this.cms.solid); this.structures.push(st); st.burnable = false;
    const cx = 62, cz = 22, N = 12, LH = 1.45, L = 21;
    const rad = (y) => 1.5 + 3.2 * ((y - 20) / 20) ** 2;
    const levels = [];
    for (let j = 0; j < L; j++) {
      const y = (j + 0.5) * LH, r = rad(y), lvl = [];
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2 + j * 0.1;
        const p = new THREE.Vector3(cx + Math.cos(a) * r, y, cz + Math.sin(a) * r);
        const tang = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
        const dir = new THREE.Vector3(0, 1, 0).addScaledVector(tang, 0.35).normalize();
        const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        lvl.push(st.add(p, new THREE.Vector3(0.32, LH * 1.06, 0.32), 0xc8282a, { quat: q, hp: 35, half: new THREE.Vector3(0.4, LH / 2, 0.4), rad: 0.8 }));
      }
      levels.push(lvl);
    }
    // observation deck (white) + top
    const deckY0 = L * LH;
    for (let j = 0; j < 3; j++) {
      const lvl = [], r = j === 1 ? 3.0 : 2.4;
      for (let k = 0; k < N; k++) {
        const a = (k / N) * Math.PI * 2;
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a);
        lvl.push(st.add(new THREE.Vector3(cx + Math.cos(a) * r, deckY0 + (j + 0.5) * 1.2, cz + Math.sin(a) * r), new THREE.Vector3(0.7, 1.2, r * 0.55), j === 1 ? 0xf0ece4 : 0xc8282a, { quat: q, hp: 35, half: new THREE.Vector3(0.9, 0.6, 0.9), rad: 1 }));
      }
      levels.push(lvl);
    }
    const ant = [];
    for (let j = 0; j < 4; j++) ant.push(st.add(new THREE.Vector3(cx, deckY0 + 3.6 + (j + 0.5) * 1.2, cz), new THREE.Vector3(0.35 - j * 0.05, 1.2, 0.35 - j * 0.05), j % 2 ? 0xf0ece4 : 0xc8282a, { hp: 20 }));
    for (let j = 0; j < levels.length; j++) for (let k = 0; k < N; k++) {
      const c = levels[j][k];
      st.link(c, levels[j][(k + 1) % N], 1);
      if (j > 0) { st.link(c, levels[j - 1][k], 0); st.link(c, levels[j - 1][(k + 1) % N], 0); }
    }
    const top = levels[levels.length - 1];
    st.link(ant[0], top[0], 0); st.link(ant[0], top[N / 2], 0); for (let j = 1; j < 4; j++) st.link(ant[j], ant[j - 1], 0);
  }

  buildFerris() {
    // legs (destructible chunks) + wheel (rolls away when broken!)
    const st = new Structure('ferris', 1, this.cms.solid); this.structures.push(st); st.burnable = false;
    const cx = 64, cz = -22, hubY = 12;
    const hub = new THREE.Vector3(cx, hubY, cz);
    const legChains = [];
    for (const dz of [-2.2, 2.2]) for (const dx of [-6, 6]) {
      const F = new THREE.Vector3(cx + dx, 0, cz + dz * 1.5), H = new THREE.Vector3(cx, hubY - 0.4, cz + dz * 0.55);
      const len = F.distanceTo(H), n = Math.ceil(len / 1.5), dir = _v.copy(H).sub(F).normalize().clone();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const chain = [];
      for (let k = 0; k < n; k++) {
        const p = F.clone().lerp(H, (k + 0.5) / n);
        const c = st.add(p, new THREE.Vector3(0.55, len / n * 1.04, 0.55), 0xeeeae2, { quat: q, hp: 45, half: new THREE.Vector3(0.6, 0.75, 0.6), rad: 0.8 });
        if (k === 0) c.grounded = true;
        if (chain.length) st.link(c, chain[chain.length - 1], 0);
        chain.push(c);
      }
      legChains.push(chain);
    }
    const hubC = st.add(hub.clone(), new THREE.Vector3(1.2, 1.2, 5.2), 0xd8d4cc, { hp: 120 });
    for (const ch of legChains) st.link(hubC, ch[ch.length - 1], 0);
    // wheel
    const R = 10.5, parts = [];
    const rim = new THREE.TorusGeometry(R, 0.22, 6, 72);
    for (const z of [-1, 1]) parts.push(part(rim, 0xf2f0ea, 0, 0, z));
    const NS = 28;
    for (let i = 0; i < NS; i++) {
      const a = (i / NS) * Math.PI * 2;
      for (const z of [-1, 1]) parts.push(part(BOX, 0xe0ddd4, Math.cos(a) * R / 2, Math.sin(a) * R / 2, z * 0.6, 0, 0, a, R, 0.1, 0.1));
      const gc = [0xd23a3a, 0x3a7ad2, 0xe0b030, 0x3aa060, 0xe07030, 0x9a4ad0][i % 6];
      parts.push(part(BOX, gc, Math.cos(a) * (R + 0.2), Math.sin(a) * (R + 0.2) - 0.6, 0, 0, 0, 0, 0.9, 1.0, 1.3));
      parts.push(part(BOX, 0xd8d0c0, Math.cos(a) * R, Math.sin(a) * R, 0, 0, 0, 0, 0.12, 0.12, 2.0));
    }
    parts.push(part(CYL, 0x999999, 0, 0, 0, Math.PI / 2, 0, 0, 0.8, 3, 0.8));
    const geo = mergeGeometries(parts.map((p) => p.g));
    const wm = new THREE.Mesh(geo, propMat); wm.castShadow = true; wm.receiveShadow = true;
    const lights = []; for (let i = 0; i < 56; i++) { const a = (i / 56) * Math.PI * 2; lights.push(part(SPHG, 0xffffff, Math.cos(a) * (R + 0.3), Math.sin(a) * (R + 0.3), 1.1, 0, 0, 0, 0.14, 0.14, 0.14).g); }
    const lm = new THREE.Mesh(mergeGeometries(lights), new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffd080, emissiveIntensity: 2.2 }));
    const spin = new THREE.Group(); spin.add(wm); spin.add(lm);
    const group = new THREE.Group(); group.add(spin); group.position.copy(hub); this.scene.add(group);
    this.wheel = { group, spin, R, hubC, hp: 260, state: 'mounted', vx: 0, vy: 0, tilt: 0, t: 0, parts };
  }

  buildStreetProps() {
    const P = this;
    const kitCar = (x, z, dir, moving) => {
      const r = Math.random(), model = r < 0.42 ? 'sedan' : r < 0.66 ? 'kei' : r < 0.8 ? 'van' : r < 0.9 ? 'truck' : 'bus';
      const paints = model === 'bus' ? [0x2f7a5a, 0x2a4f8a, 0xd8d4c8] : model === 'truck' ? [0xe6e4de, 0x3a5a8a, 0x2e6a3e] : [0xe8e8e8, 0x1c1c20, 0x8a1c1c, 0x1e3a6a, 0xd8d2c0, 0x7c7e84, 0x2a4a3a, 0xc8c8cc];
      const paint = paints[(Math.random() * paints.length) | 0];
      const k = KIT[model], L = k.max.x - k.min.x;
      const big = model === 'bus' || model === 'truck';
      const c = new Prop(P, 'car', [kitPart(model, paint)], { hp: big ? 50 : 26, mass: big ? 2.2 : 0.7, explosive: true, radius: L * 0.5 });
      c.pos.set(x, 0, z); c.group.rotation.y = dir > 0 ? 0 : Math.PI;
      if (moving) c.traffic = { dir, speed: rnd(3.5, 5.5), base: rnd(3.5, 5.5) };
      return c;
    };
    const car = (x, z, dir, moving) => {
      if (KIT.sedan) return kitCar(x, z, dir, moving);
      const col = [0xd8d8d8, 0x2a2a2e, 0xb02a2a, 0x2a4a8a, 0xe8e4d8, 0x8a8a90, 0x3a6a4a][(Math.random() * 7) | 0];
      const isBus = Math.random() < 0.08, L = isBus ? 4.2 : 1.9, H = isBus ? 1.4 : 0.55;
      const parts = [part(BOX, isBus ? 0x3a8a6a : col, 0, 0.25 + H / 2, 0, 0, 0, 0, L, H, 0.95)];
      if (!isBus) parts.push(part(BOX, col, -0.1, 0.95, 0, 0, 0, 0, 1.05, 0.42, 0.88), part(BOX, 0x22303a, -0.1, 0.96, 0, 0, 0, 0, 1.08, 0.3, 0.9));
      else parts.push(part(BOX, 0x22303a, 0, 1.25, 0, 0, 0, 0, L * 0.92, 0.45, 0.98));
      for (const wx of [-L * 0.32, L * 0.32]) for (const wz of [-0.45, 0.45]) parts.push(part(CYL, 0x111111, wx, 0.25, wz, Math.PI / 2, 0, 0, 0.25, 0.18, 0.25));
      parts.push(part(BOX, 0xfff2c0, L / 2, 0.55, 0.3, 0, 0, 0, 0.04, 0.1, 0.18), part(BOX, 0xfff2c0, L / 2, 0.55, -0.3, 0, 0, 0, 0.04, 0.1, 0.18));
      const c = new Prop(P, 'car', parts, { hp: isBus ? 50 : 28, mass: isBus ? 2.5 : 1, explosive: true, radius: L * 0.5 });
      c.pos.set(x, 0, z); c.group.rotation.y = dir > 0 ? 0 : Math.PI;
      if (moving) c.traffic = { dir, speed: rnd(3.5, 5.5), base: rnd(3.5, 5.5) };
      return c;
    };
    // traffic: lanes (dir +x on north half, -x on south half)
    for (const [lz, dir] of [[-8.1, 1], [-7.1, 1], [-6.1, 1], [-5.1, 1], [-2.5, -1], [-1.5, -1], [-0.5, -1], [0.5, -1]]) for (let x = -116; x < 116; x += rnd(6, 15)) car(x, lz, dir, true);
    for (const [lz, dir] of [[-34.6, 1], [-35.6, 1], [-36.9, -1], [-37.9, -1]]) for (let x = -116; x < 116; x += rnd(9, 20)) if (x > -46 || x < -80) car(x, lz, dir, true);

    const lamp = (x, z, face) => {
      if (KIT.lamp) {
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.02, 0.05), LAMP_MAT);
        head.position.set(0, 1.8, face * 0.37);
        const p = new Prop(P, 'lamp', [kitPart('lamp', 0, face > 0 ? -Math.PI / 2 : Math.PI / 2)], { hp: 8, mass: 0.25, radius: 0.15, burnable: false, extra: [head] });
        p.pos.set(x, 0, z); p.lampOff = new THREE.Vector3(0, 0, face * 0.37); P.lamps.push(p); return;
      }
      const p = new Prop(P, 'lamp', [part(CYL, 0x3a3a3c, 0, 1.4, 0, 0, 0, 0, 0.07, 2.8, 0.07), part(BOX, 0x3a3a3c, 0, 2.8, face * 0.3, 0, 0, 0, 0.08, 0.08, 0.7), part(CYL, 0x3a3a3c, 0, 0.1, 0, 0, 0, 0, 0.16, 0.2, 0.16)],
        { hp: 10, mass: 0.35, radius: 0.35, burnable: false, extra: [(() => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.1, 0.4), new THREE.MeshStandardMaterial({ color: 0xffe6b0, emissive: 0xffc070, emissiveIntensity: 2.5 })); m.position.set(0, 2.72, face * 0.6); return m; })()] });
      p.pos.set(x, 0, z);
    };
    const tree = (x, z, s = 1) => {
      if (KIT.tree0) { const t = new Prop(P, 'tree', [kitPart('tree' + ((Math.random() * 3) | 0), 0, Math.random() * 6.28, s * rnd(0.85, 1.1))], { hp: 12, mass: 0.4, radius: 0.45 * s }); t.pos.set(x, 0, z); return; }
      const parts = [part(CYL, 0x5a4030, 0, 0.9, 0, 0, 0, 0, 0.14, 1.8, 0.14)];
      for (let i = 0; i < 4; i++) parts.push(part(SPHG, [0x4f7a32, 0x5f8a3a, 0x3f6a2a][i % 3], rnd(-0.5, 0.5), 2.2 + rnd(0, 0.7), rnd(-0.5, 0.5), 0, 0, 0, rnd(0.75, 1.05), rnd(0.65, 0.9), rnd(0.75, 1.05)));
      const t = new Prop(P, 'tree', parts, { hp: 14, mass: 0.5, radius: 0.6 }); t.pos.set(x, 0, z);
    };
    const bench = (x, z) => { const b = new Prop(P, 'bench', [part(BOX, 0x8a5a32, 0, 0.42, 0, 0, 0, 0, 1.6, 0.08, 0.5), part(BOX, 0x8a5a32, 0, 0.75, -0.22, 0.2, 0, 0, 1.6, 0.4, 0.06), part(BOX, 0x333333, -0.65, 0.2, 0, 0, 0, 0, 0.08, 0.4, 0.45), part(BOX, 0x333333, 0.65, 0.2, 0, 0, 0, 0, 0.08, 0.4, 0.45)], { scale: 0.5, hp: 8, mass: 0.3 }); b.pos.set(x, 0, z); };
    const planter = (x, z) => {
      const parts = [part(BOX, 0x8a8278, 0, 0.3, 0, 0, 0, 0, 1.6, 0.6, 0.8)];
      for (let i = 0; i < 7; i++) parts.push(part(SPHG, [0x6a7ad8, 0x9a6ad0, 0x5a8ae0, 0xd890c0][i % 4], rnd(-0.6, 0.6), 0.75, rnd(-0.25, 0.25), 0, 0, 0, 0.3, 0.25, 0.3));
      const p = new Prop(P, 'planter', parts, { scale: 0.55, hp: 12, mass: 0.8 }); p.pos.set(x, 0, z);
    };
    const bollard = (x, z) => { const b = new Prop(P, 'bollard', [part(CYL, 0x5a3a28, 0, 0.35, 0, 0, 0, 0, 0.32, 0.7, 0.32), part(CYL, 0x5a3a28, 0, 0.75, 0, 0, 0, 0, 0.45, 0.15, 0.45)], { scale: 0.55, hp: 45, mass: 3, heavy: true, burnable: false, radius: 0.45 }); b.pos.set(x, 0, z); };
    const rail = (x, z) => { const r = new Prop(P, 'rail', [part(BOX, 0x2e2e30, 0, 0.9, 0, 0, 0, 0, 3, 0.07, 0.07), part(BOX, 0x2e2e30, 0, 0.5, 0, 0, 0, 0, 3, 0.05, 0.05), part(BOX, 0x2e2e30, -1.45, 0.45, 0, 0, 0, 0, 0.08, 0.9, 0.08), part(BOX, 0x2e2e30, 0, 0.45, 0, 0, 0, 0, 0.06, 0.9, 0.06)], { scale: 0.6, hp: 6, mass: 0.25, burnable: false, radius: 0.5 }); r.pos.set(x, 0, z); };
    const tlight = (x, z, face) => {
      const p = new Prop(P, 'tlight', [part(CYL, 0x707274, 0, 1.6, 0, 0, 0, 0, 0.08, 3.2, 0.08), part(BOX, 0x707274, 0, 3.1, face * 1.0, 0, 0, 0, 0.08, 0.08, 2.0), part(BOX, 0x30302e, 0, 3.0, face * 1.9, 0, 0, 0, 0.3, 0.3, 0.95)],
        { hp: 10, mass: 0.4, burnable: false, radius: 0.3, extra: [(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), new THREE.MeshStandardMaterial({ color: 0x40ff90, emissive: 0x30ff80, emissiveIntensity: 2.5 })); m.position.set(0.16, 3.0, face * 1.6); return m; })()] });
      p.pos.set(x, 0, z);
    };
    const busStop = (x, z) => { const p = new Prop(P, 'busstop', [part(BOX, 0x5a6a6a, 0, 2.2, 0, 0, 0, 0, 3, 0.1, 1.3), part(BOX, 0x9ab8c0, 0, 1.2, -0.6, 0, 0, 0, 3, 1.8, 0.05), part(BOX, 0x5a6a6a, -1.45, 1.1, -0.5, 0, 0, 0, 0.08, 2.2, 0.08), part(BOX, 0x5a6a6a, 1.45, 1.1, -0.5, 0, 0, 0, 0.08, 2.2, 0.08), part(BOX, 0xe8e2d0, 1.7, 1.2, 0, 0, 0, 0, 0.1, 1.4, 0.7)], { scale: 0.55, scale: 0.6, hp: 18, mass: 0.8, radius: 1.5 }); p.pos.set(x, 0, z); };
    const vending = (x, z) => { const p = new Prop(P, 'vend', [part(BOX, [0xc8302a, 0x2a5ac8, 0xe8e4dc][(Math.random() * 3) | 0], 0, 0.95, 0, 0, 0, 0, 0.9, 1.9, 0.7)], { scale: 0.45, hp: 14, mass: 1.0, extra: [(() => { const m = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.0), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 1.2 })); m.position.set(0, 1.2, 0.36); return m; })()] }); p.pos.set(x, 0, z); };

    for (let x = -116; x <= 116; x += 8) if (Math.abs(x - 62) > 9 && (x > -46 || x < -82)) { lamp(x, -9.1, 1); tree(x + 4, -10.4); }
    for (let x = -116; x <= 116; x += 10) if (x > -46 || x < -82) { lamp(x, -33.0, -1); lamp(x + 5, -39.4, 1); }
    for (let x = -116; x <= 116; x += 9) lamp(x, 1.6, -1);
    for (let x = -116; x <= 116; x += 4.5) if (Math.abs(x + 22) > 3 && Math.abs(x - 24) > 3) tree(x, -3.8, 0.55);
    for (let x = -116; x <= 114; x += 6) if (Math.abs(x - 62) > 10 && (x > -46 || x < -82)) tree(x + 3, 15.8);
    for (let x = -44; x <= 44; x += 14) { bench(x, 30); planter(x + 6, 30.5); }
    for (let x = -40; x <= 40; x += 16) lamp(x + 8, 35.8, 1);
    for (let x = -118; x <= 118; x += 6) bollard(x, 36.6);
    for (let x = -46; x <= 118; x += 3) rail(x + 1.5, 37.25);
    for (let x = -118; x <= -82; x += 3) rail(x + 1.5, 37.25);
    for (const cx of [-22, 24]) { tlight(cx - 3.2, -9.0, 1); tlight(cx + 3.2, 1.6, -1); }
    busStop(8, 2.4); busStop(-34, 2.4);
    for (let x = -116; x < 116; x += rnd(9, 16)) if (x > -44 || x < -84) vending(x, -11.4);
    for (const cx of [-22, 24]) { tlight(cx - 3.2, -33.2, 1); tlight(cx + 3.2, -39.2, -1); }
    for (let i = 0; i < 6; i++) tree(54 + rnd(0, 16), 30 + rnd(-3, 4));
  }

  // ---------------------------------------------------------- damage API
  // Generic damage sphere. Returns number of things hit.
  damage(center, radius, dmg, impulse, opt = {}) {
    let hits = 0;
    center = center.clone(); if (impulse) impulse = impulse.clone();
    const hitSet = opt.hitSet;
    for (const st of this.structures) {
      if (st.alive === 0) continue;
      if (st.box.distanceToPoint(center) > radius + 1) continue;
      for (const c of st.chunks) {
        if (!c.alive) continue;
        const d = c.pos.distanceTo(center) - c.rad;
        if (d > radius) continue;
        if (hitSet) { if (hitSet.has(c)) continue; hitSet.add(c); }
        const f = 1 - Math.max(0, d) / radius * 0.5;
        c.hp -= dmg * f; hits++;
        if (opt.fire && st.burnable && !c.burn) { c.burn = rnd(3, 6); this.burning.add(c); }
        if (c.hp <= 0) {
          if (impulse && impulse.lengthSq() > 1) { this.lastHitDir = (this.lastHitDir || new THREE.Vector3()).copy(impulse).setY(0).normalize(); this.lastHitT = 1.5; }
          _v.copy(c.pos).sub(center).normalize().multiplyScalar(Math.min(14, dmg * 0.06 + 3));
          if (impulse) _v.addScaledVector(impulse, 0.6);
          this.killChunk(c, _v);
        } else {
          const k = Math.max(0.35, c.hp / c.maxHp);
          _c.copy(c.base).multiplyScalar(c.burn ? k * 0.55 : 0.75 + 0.25 * k); c.color.copy(_c); c.cm.tint(c, _c); c.cm.setDmg(c, 1 - c.hp / c.maxHp);
        }
      }
    }
    if (!opt.skipProps) for (const p of this.props) {
      if (!p.alive) continue;
      p.center(_v2);
      const d = _v2.distanceTo(center) - p.radius - p.height * 0.3;
      if (d > radius) continue;
      if (hitSet) { if (hitSet.has(p)) continue; hitSet.add(p); }
      hits++;
      p.hp -= dmg * (opt.fire ? 0.6 : 1);
      if (opt.fire && p.burnable && !p.burn) { p.burn = rnd(3, 5); this.char(p); }
      if (impulse && impulse.lengthSq() > 0.01 && !opt.fire) {
        _v.copy(_v2).sub(center); _v.y = Math.max(0.3, _v.y); _v.normalize().multiplyScalar(impulse.length() * 0.5).add(impulse);
        _v.y = Math.max(_v.y, impulse.length() * 0.35);
        this.launchProp(p, _v, opt.owner);
      }
      if (p.hp <= 0) this.breakProp(p);
    }
    const w = this.wheel;
    if (w && w.state !== 'gone') {
      const d = w.group.position.distanceTo(center);
      if (d < w.R + radius + 1 && Math.abs(center.z - w.group.position.z) < radius + 3) {
        if (!hitSet || !hitSet.has(w)) {
          hitSet?.add(w); w.hp -= dmg * (opt.fire ? 0.3 : 1); hits++;
          if (w.hp <= 0 && w.state === 'mounted') this.releaseWheel(impulse ? Math.sign(impulse.x) || -1 : -1);
          else if (w.state === 'rolling' && impulse && !opt.fire) w.vx += impulse.x * 0.3;
        }
      }
    }
    return hits;
  }
  fireCone(origin, dir, len, dps, dt, owner) {
    for (let s = 2; s <= len; s += 2.2) {
      _v.copy(origin).addScaledVector(dir, s);
      this.damage(_v, 0.8 + s * 0.16, dps * dt * 0.45, null, { fire: true, owner });
      if (_v.y < 1.2 && Math.random() < dt * 6) this.decal('scorch', _v.x, 0, _v.z, rnd(3, 5));
      if (_v.z > ARENA.seaZ && _v.y < 1 && Math.random() < dt * 20) this.fx.steam(_v.setY(ARENA.waterY + 0.3));
    }
  }

  killChunk(c, vel, falling = false, silent = false) {
    if (!c.alive) return;
    vel = vel ? vel.clone() : null;
    c.alive = false; c.s.alive--; c.cm.hide(c);
    if (c.hides) for (const n of c.hides) if (n.buried && n.alive) { n.buried = false; n.cm.show(n); } this.dirty.add(c.s); this.burning.delete(c);
    this.destroyed++;
    if (silent) { const anc = this.anchors.get(c); if (anc) { for (const p of anc) if (p.alive && !p.dynamic) this.launchProp(p, new THREE.Vector3(rnd(-1, 1), 1, rnd(-1, 1)), null); this.anchors.delete(c); } return; }
    const col = _c.set(c.debris);
    if (c.burn) col.multiplyScalar(0.35);
    const n = falling ? 1 : (Math.random() < 0.5 ? 2 : 3);
    for (let i = 0; i < n; i++) {
      const sz = falling ? _v2.copy(c.size).multiplyScalar(rnd(0.55, 0.85)) : _v2.copy(c.size).multiplyScalar(rnd(0.3, 0.6));
      const p = _v.copy(c.pos).add(new THREE.Vector3(rnd(-0.4, 0.4), rnd(-0.4, 0.4), rnd(-0.4, 0.4)));
      const v = vel ? vel.clone().add(new THREE.Vector3(rnd(-3, 3), rnd(0, 4), rnd(-3, 3))) : new THREE.Vector3(rnd(-1, 1), rnd(-1, 0), rnd(-1, 1));
      this.debris.spawn(p, sz, col.getHex(), v, falling ? new THREE.Vector3(rnd(-1.5, 1.5), 0, rnd(-1.5, 1.5)) : null);
    }
    if (Math.random() < (falling ? 0.25 : 0.6)) this.fx.dust(c.pos, 2, 1, 2.2);
    if (c.glass && Math.random() < 0.6) this.fx.glass(c.pos, 5);
    const anc = this.anchors.get(c);
    if (anc) { for (const p of anc) if (p.alive && !p.dynamic) this.launchProp(p, new THREE.Vector3(rnd(-1, 1), 1, rnd(-1, 1)), null); this.anchors.delete(c); }
    if (this.wheel && c === this.wheel.hubC && this.wheel.state === 'mounted') this.releaseWheel(-1);
  }
  supportPass(st) {
    // 0-1 BFS from grounded chunks: vertical edges cost 0, lateral edges cost 1; collapse anything beyond maxSpan
    const INF = 1e9; const dist = new Map(); const dq = [];
    for (const c of st.chunks) if (c.alive && c.grounded) { dist.set(c, 0); dq.push(c); }
    let head = 0; const front = [];
    while (head < dq.length || front.length) {
      const c = front.length ? front.pop() : dq[head++];
      const dc = dist.get(c);
      for (const [n, w] of c.adj) {
        if (!n.alive) continue;
        const nd = dc + w; if (nd > st.maxSpan) continue;
        if (nd < (dist.get(n) ?? INF)) { dist.set(n, nd); if (w === 0) front.push(n); else dq.push(n); }
      }
    }
    const loose = st.chunks.filter((c) => c.alive && !dist.has(c));
    if (!loose.length) return 0;
    // split the unsupported chunks into connected pieces; big pieces fall as one rigid block
    const set = new Set(loose), seen = new Set();
    for (const c0 of loose) {
      if (seen.has(c0)) continue;
      const comp = [c0]; seen.add(c0);
      for (let i = 0; i < comp.length; i++) for (const [n] of comp[i].adj) if (set.has(n) && !seen.has(n)) { seen.add(n); comp.push(n); }
      if (comp.length >= 6 && this.sections.length < 8 && st.name === 'bldg') this.startSection(st, comp);
      else { for (const c of comp) this.killChunk(c, null, true); if (comp.length > 6) { sfx.crash(Math.min(2, comp.length / 30)); this.collapseDust(st); } }
    }
    return loose.length;
  }
  startSection(st, comp) {
    const cc = new THREE.Vector3(); for (const c of comp) cc.add(c.pos); cc.divideScalar(comp.length);
    const rest = new THREE.Vector3(); let n = 0;
    for (const c of st.chunks) if (c.alive && !comp.includes(c)) { rest.add(c.pos); n++; }
    const dir = n ? cc.clone().sub(rest.divideScalar(n)).setY(0) : new THREE.Vector3();
    if (this.lastHitDir && this.lastHitT > 0) dir.addScaledVector(this.lastHitDir, 3);
    if (dir.lengthSq() < 0.01) dir.set(rnd(-1, 1), 0, rnd(-1, 1));
    dir.normalize().add(new THREE.Vector3(rnd(-0.35, 0.35), 0, rnd(-0.35, 0.35))).normalize();
    for (const c of comp) this.killChunk(c, null, true, true);
    this.sections.push(new FallingSection(this, comp, dir));
    sfx.crash(0.8);
  }
  collapseDust(st) { const c = st.box.getCenter(_v); for (let i = 0; i < 4; i++) this.fx.dust(_v2.set(c.x + rnd(-4, 4), rnd(0.5, 4), c.z + rnd(-4, 4)), 4, 3, 4); }

  char(p) { if (!p.charred && p.burnable) { p.charred = true; p.mesh.material = charMat; } }
  launchProp(p, vel, owner) {
    if (!p.alive) return;
    if (p.anchor) { const l = this.anchors.get(p.anchor); if (l) { const i = l.indexOf(p); if (i >= 0) l.splice(i, 1); } p.anchor = null; }
    p.traffic = null;
    const m = p.heavy ? 0.25 : 1 / p.mass;
    p.vel.addScaledVector(vel, m);
    p.ang.add(new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(vel.length() * m * 0.6));
    p.dynamic = true; p.restT = 0; p.owner = owner; p.ownerT = 0.5;
    if (p.heavy && vel.length() < 14) { p.dynamic = false; p.vel.set(0, 0, 0); p.ang.set(0, 0, 0); }
  }
  breakProp(p) {
    if (!p.alive) return;
    p.alive = false; this.scene.remove(p.group); this.destroyed++;
    const m = p.group.matrixWorld; p.group.updateMatrixWorld();
    for (const pt of p.parts) {
      const wp = pt.c.clone().applyMatrix4(p.group.matrixWorld);
      const n = Math.min(3, 1 + ((pt.s.x * pt.s.y * pt.s.z) | 0));
      for (let i = 0; i < n; i++) {
        const sz = new THREE.Vector3(Math.min(pt.s.x, 1.2) * rnd(0.3, 0.7), Math.min(pt.s.y, 1.2) * rnd(0.3, 0.7), Math.min(pt.s.z, 1.2) * rnd(0.3, 0.7)).max(new THREE.Vector3(0.08, 0.08, 0.08));
        this.debris.spawn(wp, sz, p.charred ? 0x2a2622 : pt.color, p.vel.clone().multiplyScalar(0.5).add(new THREE.Vector3(rnd(-4, 4), rnd(2, 7), rnd(-4, 4))));
      }
    }
    p.center(_v);
    if (p.explosive) { this.fx.explosion(_v, p.kind === 'car' ? 1 : 0.7); sfx.explode(); this.decal('scorch', _v.x, 0, _v.z, 4.5); this.crater(_v.x, _v.z, 1.6, 0.25, false); this.damage(_v, 3.2, 25, new THREE.Vector3(0, 6, 0), {}); this.explodedAt = _v.clone(); }
    else { this.fx.dust(_v, 4, 0.8, 1.5); if (p.kind === 'vend' || p.kind === 'busstop') this.fx.glass(_v, 8); }
  }
  releaseWheel(dir) {
    const w = this.wheel; if (w.state !== 'mounted') return;
    w.state = 'rolling'; w.vx = 11 * (dir || -1); w.vy = 0; w.t = 0; sfx.crash(1.5);
    if (w.hubC.alive) this.killChunk(w.hubC, new THREE.Vector3(0, 2, 0));
    this.fx.dust(w.group.position, 8, 2, 3);
  }

  // ---------------------------------------------------------- fighter <-> world
  // Resolves the fighter against chunks/props; returns floor height under the fighter.
  collideFighter(f, dt, intentMove) {
    const R = f.radius, H = f.height, p = f.pos;
    p.x = THREE.MathUtils.clamp(p.x, ARENA.minX, ARENA.maxX);
    p.z = THREE.MathUtils.clamp(p.z, ARENA.minZ, ARENA.maxZ);
    let floor = 0, crashPt = null;
    const speed = Math.hypot(f.vel.x, f.vel.z);
    const crashing = (f.state === 'launched' || f.state === 'roll' || f.state === 'airkick') && speed > 8;
    for (const st of this.structures) {
      if (!st.alive) continue;
      const b = st.box;
      if (p.x < b.min.x - R || p.x > b.max.x + R || p.z < b.min.z - R || p.z > b.max.z + R || p.y > b.max.y + 0.5) continue;
      for (const c of st.chunks) {
        if (!c.alive) continue;
        const hx = c.half.x, hz = c.half.z, top = c.pos.y + c.half.y, bot = c.pos.y - c.half.y;
        if (bot > p.y + H || top < p.y - 0.01) continue;
        const qx = THREE.MathUtils.clamp(p.x, c.pos.x - hx, c.pos.x + hx), qz = THREE.MathUtils.clamp(p.z, c.pos.z - hz, c.pos.z + hz);
        let dx = p.x - qx, dz = p.z - qz; const d2 = dx * dx + dz * dz;
        if (d2 >= R * R) continue;
        // standing on top?
        if (top <= p.y + 0.9 && f.vel.y <= 0.5) {
          const inside = Math.abs(p.x - c.pos.x) < hx + R * 0.45 && Math.abs(p.z - c.pos.z) < hz + R * 0.45;
          if (inside) { floor = Math.max(floor, top); continue; }
        }
        if (crashing) { if (!crashPt) crashPt = new THREE.Vector3(qx, Math.max(c.pos.y, p.y + 2), qz); continue; }
        let d = Math.sqrt(d2);
        if (d < 1e-4) { // centre inside box: push out along the shallowest axis
          const ox = hx + R - Math.abs(p.x - c.pos.x), oz = hz + R - Math.abs(p.z - c.pos.z);
          if (ox < oz) p.x += Math.sign(p.x - c.pos.x || 1) * ox; else p.z += Math.sign(p.z - c.pos.z || 1) * oz;
        } else { const push = R - d; p.x += dx / d * push; p.z += dz / d * push; }
        // shoving into a wall slowly crumbles it
        if (intentMove && intentMove.lengthSq() > 0.1 && f.onGround) {
          c.hp -= 26 * dt;
          if (c.hp <= 0) this.killChunk(c, _v.copy(intentMove).multiplyScalar(5)); else if (Math.random() < dt * 3) this.fx.dust(_v.set(qx, p.y + 1, qz), 1, 0.5, 1.5);
        }
      }
    }
    // props
    for (const pr of this.props) {
      if (!pr.alive) continue;
      const pp = pr.group.position;
      const dx = pp.x - p.x, dz = pp.z - p.z, rr = R + pr.radius;
      if (dx * dx + dz * dz > rr * rr) continue;
      if (pp.y + pr.height < p.y + 0.3 || pp.y > p.y + H) continue;
      if (pr.dynamic && pr.vel.lengthSq() > 4) continue;
      const d = Math.hypot(dx, dz) || 0.01;
      const fs = Math.max(speed, intentMove ? intentMove.length() * 6 : 0);
      if (pr.heavy && !crashing) { const push = rr - d; p.x -= dx / d * push; p.z -= dz / d * push; continue; }
      if (fs > 3 || crashing) {
        const k = crashing ? 1.2 : 0.75;
        _v.set(dx / d * fs * k, 3 + fs * 0.35, dz / d * fs * k);
        pr.hp -= crashing ? 30 : 8;
        this.launchProp(pr, _v, f);
        if (pr.hp <= 0) this.breakProp(pr); else sfx.thud();
      }
    }
    if (crashPt) {
      const n = this.damage(crashPt, 3.6, 140, f.vel.clone().multiplyScalar(0.6), { owner: f });
      if (n) { f.onCrash?.(speed, crashPt); f.vel.x *= 0.55; f.vel.z *= 0.55; }
    }
    return floor;
  }
  // stomp/landing: crush props under the feet, damage roofs
  stomp(pos, radius, power, owner) {
    for (const pr of this.props) {
      if (!pr.alive) continue;
      const pp = pr.group.position, d = Math.hypot(pp.x - pos.x, pp.z - pos.z);
      if (d > radius + pr.radius || Math.abs(pp.y - pos.y) > 2.5) continue;
      if (d < radius * 0.6 && pr.height < 2.5) {
        pr.hp -= power; if (!pr.crushed) { pr.crushed = true; pr.group.scale.y = 0.35; }
        if (pr.hp <= 0) this.breakProp(pr);
      } else {
        _v.set(pp.x - pos.x, 0, pp.z - pos.z).normalize().multiplyScalar(power * 0.15).setY(power * 0.2);
        this.launchProp(pr, _v, owner);
      }
    }
    if (pos.y > 0.5 || power > 40) this.damage(_v.set(pos.x, pos.y - 0.5, pos.z), radius * 0.6, power, new THREE.Vector3(0, -2, 0), { owner });
  }

  // ---------------------------------------------------------- per-frame
  resetGround() {
    if (!this.groundGeo) return;
    this.groundGeo.attributes.position.array.set(this.groundBase); this.groundGeo.attributes.position.needsUpdate = true; this.groundGeo.computeVertexNormals();
    const c = this.dmgCtx.canvas; this.dmgCtx.fillStyle = '#fff'; this.dmgCtx.fillRect(0, 0, c.width, c.height); this.dmgTex.needsUpdate = true;
  }
  groundY(x, z) {
    const G = this.groundGrid; if (!G) return 0;
    const i = Math.round((x - G.x0) / G.dx), j = Math.round((z - G.z0) / G.dz);
    if (i < 0 || j < 0 || i > G.nx || j > G.nz) return 0;
    return this.groundGeo.attributes.position.array[(j * (G.nx + 1) + i) * 3 + 1];
  }
  // dent the ground, paint radial cracks + dark impact centre, throw up broken paving slabs
  crater(x, z, r, depth, slabs = true) {
    const G = this.groundGrid; if (!G || z > ARENA.seaZ - 0.5) return;
    const pos = this.groundGeo.attributes.position.array, R = r * 1.45;
    const i0 = Math.max(0, Math.floor((x - R - G.x0) / G.dx)), i1 = Math.min(G.nx, Math.ceil((x + R - G.x0) / G.dx));
    const j0 = Math.max(0, Math.floor((z - R - G.z0) / G.dz)), j1 = Math.min(G.nz, Math.ceil((z + R - G.z0) / G.dz));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = G.x0 + i * G.dx, pz = G.z0 + j * G.dz, d = Math.hypot(px - x, pz - z) / r;
      if (d > 1.45) continue;
      const k = (j * (G.nx + 1) + i) * 3 + 1;
      const jag = 0.85 + 0.3 * Math.sin(px * 3.1 + pz * 2.3) * Math.cos(pz * 2.7 - px * 1.3);
      const h = d < 1 ? -depth * (1 - d * d) * jag : depth * 0.22 * Math.sin((d - 1) / 0.45 * Math.PI) * jag;
      pos[k] = Math.max(-1.6, Math.min(0.5, d < 1 ? Math.min(pos[k], pos[k] * 0.4 + h) : pos[k] + h * 0.5));
    }
    // cracks into the damage canvas
    const g = this.dmgCtx, U = this.dmgPU, cx = (x - G.x0) * U, cy = (z - G.z0) * U;
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r * U * 0.9);
    grd.addColorStop(0, 'rgba(50,45,40,0.55)'); grd.addColorStop(0.55, 'rgba(90,82,72,0.22)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, r * U * 0.9, 0, 6.3); g.fill();
    g.strokeStyle = 'rgba(25,22,20,0.9)'; g.lineCap = 'round';
    const arms = 7 + ((r * 2) | 0);
    for (let a = 0; a < arms; a++) {
      let px = cx, py = cy, ang = (a / arms) * 6.283 + rnd(-0.3, 0.3), w = Math.max(1.5, r * 0.9);
      const len = r * U * rnd(1.2, 2.4) / 10;
      for (let s = 0; s < 10; s++) {
        g.lineWidth = w; g.beginPath(); g.moveTo(px, py);
        ang += rnd(-0.5, 0.5); px += Math.cos(ang) * len; py += Math.sin(ang) * len; g.lineTo(px, py); g.stroke(); w *= 0.82;
        if (Math.random() < 0.18) { const b = ang + rnd(-1.2, 1.2); g.lineWidth = w * 0.6; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(b) * len * 2, py + Math.sin(b) * len * 2); g.stroke(); }
      }
    }
    this.groundDirty = true;
    if (slabs) {
      const road = (z > -8.6 && z < 1.0) || (z > -38.6 && z < -33.8) || (Math.abs(x + 22) < 2.6 && z < -9 && z > -33.5) || (Math.abs(x - 24) < 2.6 && z < -9 && z > -33.5);
      const col = road ? 0x3c3d3f : 0x9a948a, n = Math.min(14, 3 + (r * 1.6) | 0);
      for (let k = 0; k < n; k++) {
        const a = rnd(0, 6.28), rr = rnd(0.3, 1.0) * r;
        this.debris.spawn(_v3.set(x + Math.cos(a) * rr, 0.15, z + Math.sin(a) * rr), _v4.set(rnd(0.6, 1.4) * r * 0.3, rnd(0.12, 0.25), rnd(0.5, 1.2) * r * 0.3), col,
          new THREE.Vector3(Math.cos(a) * rnd(1, 4), rnd(3, 3 + depth * 10), Math.sin(a) * rnd(1, 4)), new THREE.Vector3(rnd(-3, 3), rnd(-1, 1), rnd(-3, 3)), rnd(20, 35));
      }
      this.fx.dust(_v3.set(x, 0.3, z), 6 + (r | 0), r * 0.6, 3);
    }
  }
  setTimeOfDay(name, night) {
    this.night = night; FACADE_U.uNight.value = night;
    LAMP_MAT.emissiveIntensity = 0.6 + night * 5;
    for (const m of SIGN_MATS.values()) m.emissiveIntensity = 0.12 + night * 1.4;
    if (this.farMat) this.farMat.emissiveIntensity = night * 0.55;
    for (const sp of this.clouds || []) {
      const w = sp.userData.warm;
      if (name === 'day') sp.material.color.setRGB(0.95, 0.96, 1.0);
      else if (name === 'night') sp.material.color.setRGB(0.1 + w * 0.06, 0.11 + w * 0.04, 0.16);
      else sp.material.color.setRGB(0.78 + w * 0.3, 0.72 + w * 0.12, 0.74 - w * 0.1);
    }
    this.pools.material.opacity = Math.max(0, night - 0.2) * 0.55;
    this.poolT = 0;
  }
  updatePools() {
    if (!this.pools || this.pools.material.opacity <= 0) { if (this.pools) this.pools.count = 0; return; }
    let n = 0;
    for (const p of this.lamps) {
      if (!p.alive || p.dynamic || p.crushed || n >= 400) continue;
      _v.copy(p.lampOff).applyQuaternion(p.group.quaternion).add(p.group.position);
      _m.compose(_v.setY(0.05), _q.identity(), _v2.set(5.5, 1, 5.5)); this.pools.setMatrixAt(n++, _m);
    }
    this.pools.count = n; this.pools.instanceMatrix.needsUpdate = true;
  }
  update(dt, fighters, t) {
    this.poolT = (this.poolT ?? 0) - dt; if (this.poolT <= 0) { this.poolT = 0.4; this.updatePools(); }
    if (this.lastHitT > 0) this.lastHitT -= dt;
    if (this.sections.length) this.sections = this.sections.filter((sec) => sec.update(dt, fighters));
    this.groundT = (this.groundT ?? 0) - dt;
    if (this.groundDirty && this.groundT <= 0) { this.groundT = 0.25; this.groundDirty = false; this.dmgTex.needsUpdate = true; this.groundGeo.attributes.position.needsUpdate = true; this.groundGeo.computeVertexNormals(); }
    this.waterNormal.offset.set(t * 0.004, t * 0.006);
    // burning chunks/props
    for (const c of this.burning) {
      if (!c.alive) { this.burning.delete(c); continue; }
      c.burn -= dt; c.hp -= 7 * dt;
      if (Math.random() < dt * 5) this.fx.flame(_v.copy(c.pos).add(_v2.set(rnd(-0.6, 0.6), 0.4, rnd(-0.6, 0.6))), 1.1);
      if (c.hp <= 0) this.killChunk(c, new THREE.Vector3(0, 1, 0));
      else if (c.burn <= 0) { this.burning.delete(c); c.burn = 0.001; }
    }
    // props physics
    for (const p of this.props) {
      if (!p.alive) continue;
      if (p.burn > 0) {
        p.burn -= dt; p.hp -= 5 * dt;
        if (Math.random() < dt * 8) this.fx.flame(p.center(_v), p.kind === 'tree' ? 1.4 : 1);
        if (p.hp <= 0) { this.breakProp(p); continue; }
      }
      if (p.traffic) this.drive(p, dt, fighters);
      if (!p.dynamic) continue;
      p.ownerT -= dt;
      p.vel.y += GRAV * dt;
      p.group.position.addScaledVector(p.vel, dt);
      const a = p.ang.length();
      if (a > 1e-3) { _q.setFromAxisAngle(_v.copy(p.ang).divideScalar(a), a * dt); p.group.quaternion.premultiply(_q); }
      let minY = Infinity;
      for (const c of p.corners) { _v.copy(c).multiply(p.group.scale).applyQuaternion(p.group.quaternion); minY = Math.min(minY, _v.y); }
      const g = groundAt(p.group.position.x, p.group.position.z);
      if (p.group.position.z > ARENA.seaZ && p.group.position.y < ARENA.waterY && !p.splashed) { p.splashed = true; this.fx.splash(_v.set(p.group.position.x, ARENA.waterY, p.group.position.z), 1); sfx.splash(); p.vel.multiplyScalar(0.25); p.ang.multiplyScalar(0.3); }
      if (p.group.position.y + minY < g) {
        p.group.position.y = g - minY;
        const impact = -p.vel.y;
        if (impact > 13) { p.hp -= impact * 1.6; if (p.hp <= 0) { this.breakProp(p); continue; } sfx.thud(); this.fx.dust(p.group.position, 2, 0.6, 1.5); }
        p.vel.y = impact > 3 ? impact * 0.3 : 0;
        p.vel.x *= 0.7; p.vel.z *= 0.7; p.ang.multiplyScalar(0.7);
        if (p.vel.lengthSq() < 0.6) { p.restT += dt; if (p.restT > 0.4) { p.dynamic = false; p.vel.set(0, 0, 0); p.ang.set(0, 0, 0); } }
      }
      if (p.group.position.y < -12) { p.alive = false; this.scene.remove(p.group); continue; }
      // flying props hit fighters & buildings
      const sp = p.vel.length();
      if (sp > 8) {
        p.center(_v);
        for (const f of fighters) {
          if (p.owner === f && p.ownerT > 0) continue;
          const dx = f.pos.x - _v.x, dz = f.pos.z - _v.z;
          if (dx * dx + dz * dz < (f.radius + p.radius) ** 2 && _v.y > f.pos.y - 0.5 && _v.y < f.pos.y + f.height) {
            this.onPropHitFighter?.(p, f, sp);
            p.vel.multiplyScalar(-0.3); p.hp -= 15; if (p.hp <= 0) { this.breakProp(p); break; }
          }
        }
        if (p.alive && sp > 10 && Math.random() < 0.5) {
          const n = this.damage(_v, p.radius + 0.6, sp * 3 * p.mass, _v2.copy(p.vel).multiplyScalar(0.3), { hitSet: p.hitSetCache || (p.hitSetCache = new Set()), skipProps: true });
          if (n) { p.vel.multiplyScalar(0.6); }
        }
      }
    }
    this.updateWheel(dt, fighters);
    // support recompute
    for (const st of this.dirty) this.supportPass(st);
    this.dirty.clear();
    this.debris.update(dt, this.fx);
  }
  drive(p, dt, fighters) {
    const tr = p.traffic, pos = p.group.position;
    let blocked = false;
    for (const f of fighters) { const ahead = (f.pos.x - pos.x) * tr.dir; if (ahead > 0 && ahead < 12 && Math.abs(f.pos.z - pos.z) < 6) blocked = true; }
    if (!blocked) for (const o of (this.cars || this.props)) { if (o === p || !o.alive || o.kind !== 'car' || Math.abs(o.group.position.z - pos.z) > 1) continue; const ahead = (o.group.position.x - pos.x) * tr.dir; if (ahead > 0 && ahead < 3.6) { blocked = true; break; } }
    tr.speed += ((blocked ? 0 : tr.base) - tr.speed) * Math.min(1, dt * 3);
    pos.x += tr.dir * tr.speed * dt;
    if (pos.x > 122) pos.x = -122; if (pos.x < -122) pos.x = 122;
  }
  updateWheel(dt, fighters) {
    const w = this.wheel; if (!w || w.state === 'gone') return;
    w.t += dt;
    if (w.state === 'mounted') { w.spin.rotation.z += dt * 0.08; return; }
    const g = w.group;
    if (w.state === 'rolling') {
      w.vy += GRAV * dt; g.position.y += w.vy * dt;
      if (g.position.y < w.R) { g.position.y = w.R; w.vy = Math.abs(w.vy) > 4 ? -w.vy * 0.25 : 0; }
      g.position.x += w.vx * dt; w.spin.rotation.z -= w.vx / w.R * dt;
      w.vx *= Math.exp(-0.05 * dt);
      // crush everything at the contact patch
      _v.set(g.position.x + Math.sign(w.vx) * 2, 1.5, g.position.z);
      this.damage(_v, 3.5, 200 * dt * 6, new THREE.Vector3(w.vx, 6, 0), {});
      if (Math.random() < dt * 10) this.fx.dust(_v.set(g.position.x, 0.3, g.position.z), 2, 1.5, 2.5);
      for (const f of fighters) {
        if (Math.abs(f.pos.z - g.position.z) < f.radius + 2 && Math.abs(f.pos.x - g.position.x) < 4 && f.pos.y < 6 && (w.hitT ?? 0) <= 0) {
          this.onPropHitFighter?.({ vel: new THREE.Vector3(w.vx, 8, 0), mass: 6, owner: null, kind: 'wheel' }, f, 20); w.hitT = 0.8;
        }
      }
      w.hitT = (w.hitT ?? 0) - dt;
      if (Math.abs(w.vx) < 2.5 || g.position.x < ARENA.minX + 4 || g.position.x > ARENA.maxX + 2 || w.t > 9) { w.state = 'toppling'; w.t = 0; sfx.crash(2); }
    } else if (w.state === 'toppling') {
      g.rotation.x = Math.min(Math.PI / 2, w.t * w.t * 2.5);
      g.position.y = Math.max(1, w.R * Math.cos(g.rotation.x));
      if (g.rotation.x >= Math.PI / 2 - 0.01) {
        w.state = 'gone'; this.scene.remove(g); sfx.explode();
        for (let i = 0; i < 90; i++) {
          const a = rnd(0, 6.28), r = rnd(0, w.R);
          this.debris.spawn(new THREE.Vector3(g.position.x + Math.cos(a) * r, 1, g.position.z + Math.sin(a) * r), new THREE.Vector3(rnd(0.2, 1.4), rnd(0.15, 0.6), rnd(0.2, 1.4)), [0xf2f0ea, 0xd23a3a, 0x3a7ad2, 0xe0b030][i % 4], new THREE.Vector3(rnd(-6, 6), rnd(3, 12), rnd(-6, 6)));
        }
        this.fx.dustRing(new THREE.Vector3(g.position.x, 0, g.position.z), 8, 50);
        this.damage(new THREE.Vector3(g.position.x, 1, g.position.z), 9, 120, new THREE.Vector3(0, 8, 0), {});
        this.destroyed += 30;
      }
    }
  }
}

// SDF "plush" body builder: smooth-union of ellipsoids / round cones attached to bones,
// polygonised with Surface Nets, then skinned (soft weights from primitive distances),
// vertex-coloured by region tags and given baked SDF ambient occlusion.
import * as THREE from 'three';

const smin = (a, b, k) => {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return (a < b ? a : b) - h * h * k * 0.25;
};

export class Blob {
  constructor() { this.prims = []; }
  // c, r in bone-local space; opt: { k, rot:[x,y,z], tag, w }
  ellipsoid(bone, c, r, opt = {}) { this.prims.push({ type: 0, bone, lc: new THREE.Vector3(...c), r: new THREE.Vector3(...r), opt }); return this; }
  cone(bone, a, b, r1, r2, opt = {}) { this.prims.push({ type: 1, bone, la: new THREE.Vector3(...a), lb: new THREE.Vector3(...b), r1, r2, opt }); return this; }

  prepare() {
    const q = new THREE.Quaternion(), m = new THREE.Matrix4();
    for (const p of this.prims) {
      p.bone.updateWorldMatrix(true, false);
      const bw = p.bone.matrixWorld;
      p.k = p.opt.k ?? 0.3;
      if (p.type === 0) {
        p.c = p.lc.clone().applyMatrix4(bw);
        bw.decompose(new THREE.Vector3(), q, new THREE.Vector3());
        if (p.opt.rot) q.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(...p.opt.rot)));
        m.makeRotationFromQuaternion(q).invert(); p.inv = m.elements.slice();
        const R = Math.max(p.r.x, p.r.y, p.r.z);
        p.min = p.c.clone().subScalar(R); p.max = p.c.clone().addScalar(R);
      } else {
        p.a = p.la.clone().applyMatrix4(bw); p.b = p.lb.clone().applyMatrix4(bw);
        const R = Math.max(p.r1, p.r2);
        p.min = p.a.clone().min(p.b).subScalar(R); p.max = p.a.clone().max(p.b).addScalar(R);
        const ba = p.b.clone().sub(p.a); p.ba = ba; p.l2 = ba.dot(ba); p.rr = p.r1 - p.r2; p.a2 = p.l2 - p.rr * p.rr; p.il2 = 1 / p.l2;
      }
    }
  }
  dist(p, x, y, z) {
    if (p.type === 0) {
      const dx = x - p.c.x, dy = y - p.c.y, dz = z - p.c.z, e = p.inv;
      const lx = (e[0] * dx + e[4] * dy + e[8] * dz) / p.r.x, ly = (e[1] * dx + e[5] * dy + e[9] * dz) / p.r.y, lz = (e[2] * dx + e[6] * dy + e[10] * dz) / p.r.z;
      const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
      const k1 = Math.sqrt((lx * lx) / (p.r.x * p.r.x) + (ly * ly) / (p.r.y * p.r.y) + (lz * lz) / (p.r.z * p.r.z));
      if (k1 < 1e-6) return -Math.min(p.r.x, p.r.y, p.r.z);
      return (k0 * (k0 - 1)) / k1;
    }
    // iq round cone
    const pax = x - p.a.x, pay = y - p.a.y, paz = z - p.a.z, ba = p.ba;
    const yy = pax * ba.x + pay * ba.y + paz * ba.z, zz = yy - p.l2;
    const qx = pax * p.l2 - ba.x * yy, qy = pay * p.l2 - ba.y * yy, qz = paz * p.l2 - ba.z * yy;
    const x2 = qx * qx + qy * qy + qz * qz, y2 = yy * yy * p.l2, z2 = zz * zz * p.l2;
    const k = Math.sign(p.rr) * p.rr * p.rr * x2;
    if (Math.sign(zz) * p.a2 * z2 > k) return Math.sqrt(x2 + z2) * p.il2 - p.r2;
    if (Math.sign(yy) * p.a2 * y2 < k) return Math.sqrt(x2 + y2) * p.il2 - p.r1;
    return (Math.sqrt(x2 * p.a2 * p.il2) + yy * p.rr) * p.il2 - p.r1;
  }
  field(x, y, z) {
    let d = 1e3;
    for (const p of this.prims) d = smin(d, this.dist(p, x, y, z), p.k);
    return d;
  }

  // bones: skeleton bone list; colors: { base, tags:{tag: Color} }
  build(bones, { h = 0.13, base = new THREE.Color(1, 1, 1), tags = {}, ao = true } = {}) {
    this.prepare();
    const prims = this.prims;
    const min = new THREE.Vector3(1e9, 1e9, 1e9), max = new THREE.Vector3(-1e9, -1e9, -1e9);
    for (const p of prims) { min.min(p.min); max.max(p.max); }
    min.subScalar(0.5); max.addScalar(0.5);
    const nx = Math.ceil((max.x - min.x) / h) + 1, ny = Math.ceil((max.y - min.y) / h) + 1, nz = Math.ceil((max.z - min.z) / h) + 1;
    const F = new Float32Array(nx * ny * nz).fill(1e3);
    const I = (i, j, k) => i + nx * (j + ny * k);
    for (const p of prims) {
      const pad = p.k + 2 * h;
      const i0 = Math.max(0, Math.floor((p.min.x - pad - min.x) / h)), i1 = Math.min(nx - 1, Math.ceil((p.max.x + pad - min.x) / h));
      const j0 = Math.max(0, Math.floor((p.min.y - pad - min.y) / h)), j1 = Math.min(ny - 1, Math.ceil((p.max.y + pad - min.y) / h));
      const k0 = Math.max(0, Math.floor((p.min.z - pad - min.z) / h)), k1 = Math.min(nz - 1, Math.ceil((p.max.z + pad - min.z) / h));
      for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const idx = I(i, j, k);
        F[idx] = smin(F[idx], this.dist(p, min.x + i * h, min.y + j * h, min.z + k * h), p.k);
      }
    }
    // --- surface nets
    const cellV = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1);
    const C = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k);
    const pos = [];
    const corner = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    const v = new Float32Array(8);
    for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      let mask = 0;
      for (let c = 0; c < 8; c++) { const o = corner[c]; v[c] = F[I(i + o[0], j + o[1], k + o[2])]; if (v[c] < 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of edges) {
        if ((v[a] < 0) === (v[b] < 0)) continue;
        const t = v[a] / (v[a] - v[b]), oa = corner[a], ob = corner[b];
        sx += oa[0] + (ob[0] - oa[0]) * t; sy += oa[1] + (ob[1] - oa[1]) * t; sz += oa[2] + (ob[2] - oa[2]) * t; n++;
      }
      cellV[C(i, j, k)] = pos.length / 3;
      pos.push(min.x + (i + sx / n) * h, min.y + (j + sy / n) * h, min.z + (k + sz / n) * h);
    }
    const idx = [];
    const quad = (a, b, c, d, flip) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d); };
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const f0 = F[I(i, j, k)] < 0;
      if (f0 !== (F[I(i + 1, j, k)] < 0)) quad(cellV[C(i, j - 1, k - 1)], cellV[C(i, j, k - 1)], cellV[C(i, j, k)], cellV[C(i, j - 1, k)], f0);
      if (f0 !== (F[I(i, j + 1, k)] < 0)) quad(cellV[C(i - 1, j, k - 1)], cellV[C(i - 1, j, k)], cellV[C(i, j, k)], cellV[C(i, j, k - 1)], f0);
      if (f0 !== (F[I(i, j, k + 1)] < 0)) quad(cellV[C(i - 1, j - 1, k)], cellV[C(i, j - 1, k)], cellV[C(i, j, k)], cellV[C(i - 1, j, k)], f0);
    }
    return this.attributes(pos, idx, bones, { base, tags, ao });
  }
  // high-res surface precomputed offline (Blender): positions + triangle indices in rest/model space
  fromMesh(mesh, bones, opts = {}) { this.prepare(); return this.attributes(Array.from(mesh.pos), Array.from(mesh.idx), bones, { base: new THREE.Color(1, 1, 1), tags: {}, ao: true, ...opts }); }
  attributes(pos, idx, bones, { base, tags, ao }) {
    const prims = this.prims, h = 0.13;
    const nv = pos.length / 3;
    // --- normals from field gradient
    const nrm = new Float32Array(nv * 3), e = h * 0.5;
    for (let q = 0; q < nv; q++) {
      const x = pos[q * 3], y = pos[q * 3 + 1], z = pos[q * 3 + 2];
      let gx = this.field(x + e, y, z) - this.field(x - e, y, z), gy = this.field(x, y + e, z) - this.field(x, y - e, z), gz = this.field(x, y, z + e) - this.field(x, y, z - e);
      const l = Math.hypot(gx, gy, gz) || 1; nrm[q * 3] = gx / l; nrm[q * 3 + 1] = gy / l; nrm[q * 3 + 2] = gz / l;
    }
    // per-triangle winding fix against gradient normals
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
      const cx = uy * wz - uz * wy, cy = uz * wx - ux * wz, cz = ux * wy - uy * wx;
      const nx_ = nrm[a] + nrm[b] + nrm[c], ny_ = nrm[a + 1] + nrm[b + 1] + nrm[c + 1], nz_ = nrm[a + 2] + nrm[b + 2] + nrm[c + 2];
      if (cx * nx_ + cy * ny_ + cz * nz_ < 0) { const s2 = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = s2; }
    }
    // --- skin weights, colours, ring coordinate, AO
    const boneIndex = new Map(bones.map((b, i) => [b, i]));
    const sIdx = new Uint16Array(nv * 4), sW = new Float32Array(nv * 4), col = new Float32Array(nv * 3), ring = new Float32Array(nv);
    const acc = new Map(), tmp = new THREE.Color();
    for (let q = 0; q < nv; q++) {
      const x = pos[q * 3], y = pos[q * 3 + 1], z = pos[q * 3 + 2];
      acc.clear();
      tmp.copy(base);
      let ringBest = 1e9, ringV = 0;
      for (const p of prims) {
        if (x < p.min.x - 1.5 || x > p.max.x + 1.5 || y < p.min.y - 1.5 || y > p.max.y + 1.5 || z < p.min.z - 1.5 || z > p.max.z + 1.5) continue;
        const d = this.dist(p, x, y, z);
        const w = Math.exp(-Math.max(d + 0.03, 0) * 7) * (p.opt.w ?? 1);
        const bi = boneIndex.get(p.bone); acc.set(bi, (acc.get(bi) || 0) + w);
        const tag = p.opt.tag;
        if (tag && tags[tag]) { const f = THREE.MathUtils.smoothstep(-d, -0.2, 0.06); if (f > 0) tmp.lerp(tags[tag], f); }
        if (p.opt.ring !== undefined && p.type === 1 && d < ringBest) {
          ringBest = d; const t = ((x - p.a.x) * p.ba.x + (y - p.a.y) * p.ba.y + (z - p.a.z) * p.ba.z) / p.l2;
          ringV = p.opt.ring + THREE.MathUtils.clamp(t, 0, 1);
        }
      }
      const top = [...acc.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((s, a) => s + a[1], 0) || 1;
      top.forEach(([bi, w], o) => { sIdx[q * 4 + o] = bi; sW[q * 4 + o] = w / sum; });
      if (ringBest < 0.25) ring[q] = ringV + 0.001;
      // baked AO: march along normal
      let occ = 0;
      if (ao) {
        const nx_ = nrm[q * 3], ny_ = nrm[q * 3 + 1], nz_ = nrm[q * 3 + 2];
        for (let s = 1; s <= 4; s++) { const dd = s * 0.28; occ += (dd - Math.max(0, this.field(x + nx_ * dd, y + ny_ * dd, z + nz_ * dd))) / Math.pow(2, s); }
      }
      const a = THREE.MathUtils.clamp(1 - occ * 1.4, 0.35, 1);
      col[q * 3] = tmp.r * a; col[q * 3 + 1] = tmp.g * a; col[q * 3 + 2] = tmp.b * a;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nv * 2), 2));
    g.setAttribute('aRing', new THREE.BufferAttribute(ring, 1));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sW, 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}

// Fur material with object-space triplanar fur texture (works on skinned + rigid meshes)
export function furMaterial(map, { color = 0xffffff, sheen = 0xffffff, vertexColors = false, triScale = 0.42 } = {}) {
  const m = new THREE.MeshPhysicalMaterial({ color, map, vertexColors, roughness: 0.93, sheen: 1, sheenColor: new THREE.Color(sheen), sheenRoughness: 0.5 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTri = { value: triScale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRing;\nvarying vec3 vTriP; varying vec3 vTriN; varying float vRing;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTriP = position; vTriN = normal; vRing = aRing;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTriP; varying vec3 vTriN; varying float vRing; uniform float uTri;')
      .replace('#include <map_fragment>', `
        vec3 tw = pow(abs(normalize(vTriN)), vec3(4.0)); tw /= (tw.x + tw.y + tw.z);
        vec3 tp = vTriP * uTri;
        vec4 tc = texture2D(map, tp.zy) * tw.x + texture2D(map, tp.xz) * tw.y + texture2D(map, tp.xy) * tw.z;
        diffuseColor.rgb *= tc.rgb * 1.25;
        if (vRing > 0.0) { float rr = abs(fract(vRing * 2.4) - 0.5); diffuseColor.rgb *= mix(0.7, 1.04, smoothstep(0.04, 0.18, rr)); }
      `);
  };
  m.customProgramCacheKey = () => 'fur-tri';
  return m;
}

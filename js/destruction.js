// 楊梅城市破壞：所有建築都可以倒
//   構件透天厝：同一棟的構件實例變成碎塊（牆、樓板、窗、冷氣…）
//   其他建築（Codex 量體、主街透天、工廠、中華汽車廠房）：依外框切成方塊碎塊，牆色 / 屋頂色
//   兩者都會在區塊網格裡壓平（L0 / L1 / L2 / 陰影一致），已毀記錄跨區塊重載
// 用法：const D = new Destruction(city); D.hit(x, z, r, power, dir) 每幀 D.update(dt)
import * as THREE from 'three';

const G = 9.8 * 2.2;          // 遊戲比例：落下快一點才有重量感
const MAX_CHUNKS = 480;       // 一棟一般建築最多切幾塊（外殼 + 屋頂層）

// 碎塊原型：不規則的破混凝土塊（3 種），大小約 1×1×1，顏色 alpha 0 = 用實例色槽 0（每塊自己的顏色）
function shardProto(kind) {
  let rnd = 1234 + kind * 977; const R = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  let g;
  if (kind === 0) g = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);                                   // 歪掉的方塊
  else if (kind === 1) g = new THREE.CylinderGeometry(0.62, 0.62, 1, 3, 1).rotateZ(Math.PI / 2);   // 楔形（三角柱）
  else g = new THREE.CylinderGeometry(0.58, 0.66, 1, 5, 1).rotateX(Math.PI / 2);                  // 五角厚片
  g = g.toNonIndexed();
  const P = g.attributes.position, jit = new Map();
  for (let k = 0; k < P.count; k++) {                                                             // 同一個角用同一個偏移，面不會裂開
    const key = P.getX(k).toFixed(3) + ',' + P.getY(k).toFixed(3) + ',' + P.getZ(k).toFixed(3);
    let j = jit.get(key); if (!j) jit.set(key, j = [(R() - 0.5) * 0.32, (R() - 0.5) * 0.32, (R() - 0.5) * 0.32]);
    P.setXYZ(k, P.getX(k) * (1 + j[0]), P.getY(k) * (1 + j[1]), P.getZ(k) * (1 + j[2]));
  }
  const n = P.count, c = new Uint8Array(n * 4); for (let k = 0; k < n; k++) c.set([255, 255, 255, 0], k * 4);
  g.setAttribute('color', new THREE.BufferAttribute(c, 4, true)); g.deleteAttribute('normal'); g.deleteAttribute('uv'); return g;
}

export class Destruction {
  constructor(city) {
    this.city = city; this.destroyed = new Set(); this.debris = {}; this.dust = new Dust(city.group);
    this.shardGeo = [0, 1, 2].map(shardProto); this.chunkGeo = this.shardGeo[0]; this.count = 0;
    city.onInstLoad = (t) => this._index(t);
  }

  // 區塊實例載入時：建房屋索引，已毀的直接藏起來
  _index(t) {
    const H = new Map();
    for (const g of t.instData) {
      if (!g.hid) continue;
      for (let q = 0; q < g.n; q++) {
        const id = g.hid[q], d = q * 16;
        if (this.destroyed.has(id)) { g.m16.fill(0, d, d + 16); continue; }
        let h = H.get(id);
        if (!h) H.set(id, h = { id, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, y0: 1e9, y1: -1e9, refs: [] });
        const x = g.m16[d + 12], y = g.m16[d + 13], z = g.m16[d + 14];
        h.x0 = Math.min(h.x0, x); h.x1 = Math.max(h.x1, x); h.z0 = Math.min(h.z0, z); h.z1 = Math.max(h.z1, z);
        h.y0 = Math.min(h.y0, y); h.y1 = Math.max(h.y1, y);
        h.refs.push([g, q]);
      }
    }
    for (const h of H.values()) { h.x0 -= 1.5; h.z0 -= 1.5; h.x1 += 1.5; h.z1 += 1.5; }   // 構件原點在角落，外擴一點
    t.houses = H;
  }

  // 範圍打擊：圓心 (x, z)（three 座標）、半徑 r。power 決定碎塊飛多遠，dir = 推的方向（可省略 = 向外炸開）
  // maxArea：只打倒佔地小於這個的建築（走路撞不倒工廠，要踩或揍）
  hit(x, z, r, power = 1, dir = null, maxArea = Infinity) {
    let n = 0;
    for (const b of this.city.buildingsNear(x, -z, r)) {
      if (b.area > maxArea) continue;
      this.collapse(b, x, z, power, dir); n++;
    }
    return n;
  }

  collapse(b, hx, hz, power, dir) {
    const C = this.city, gy = C.heightAt(b.cx, -b.cy);
    C.killBuilding(b, Math.max(gy, b.z0) + 0.4);          // 網格壓平到地基
    this.count++;
    if (b.kit) {
      this.destroyed.add(b.hid);
      for (const t of C.tiles) { const h = t.houses && t.houses.get(b.hid); if (h) this._collapse(t, h, hx, hz, power, dir); }
    } else this._chunks(b, gy, hx, hz, power, dir);
  }

  // 一般建築：外牆碎成貼著立面的牆板（再折成 1~3 片不規則塊）、屋頂與樓板碎成厚片，加一堆小瓦礫；
  //   每塊都有隨機的旋轉 / 大小 / 位置偏移，不會看到整齊的方格
  _chunks(b, gy, hx, hz, power, dir) {
    const L = 2 * b.hx, W = 2 * b.hy, H = Math.max(b.z1 - gy, 3);
    let s = Math.max(2.6, Math.cbrt(L * W * H / 900)), nL, nW, nH;
    for (;;) {
      nL = Math.max(1, Math.round(L / s)); nW = Math.max(1, Math.round(W / s)); nH = Math.max(1, Math.round(H / Math.min(s, 3.4)));
      const cells = nL * nW + nH * (2 * nL + 2 * nW);
      if (cells * 1.9 <= MAX_CHUNKS) break; s *= 1.15;
    }
    const su = L / nL, sv = W / nW, sh = H / nH, ca = Math.cos(b.ang), sa = Math.sin(b.ang);
    const pools = this.shardGeo.map((g, i) => this._pool('chunk' + (i || ''), g));
    const m = new THREE.Matrix4(), qb = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.ang), q = new THREE.Quaternion(), e = new THREE.Euler();
    const col = new Uint8Array(16), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const conc = [150, 146, 138];
    // u, v：建築本地座標（沿長、沿寬），y：高度；dims：本地 (u 向, 高, v 向) 尺寸
    const piece = (u, v, y, du, dh, dv, c, hgt, tilt = 0.14) => {
      const bx = b.cx + u * ca - v * sa, by = b.cy + u * sa + v * ca;
      p.set(bx, y, -by);
      e.set((Math.random() - 0.5) * tilt * 2, (Math.random() - 0.5) * tilt * 2, (Math.random() - 0.5) * tilt * 2); q.setFromEuler(e).premultiply(qb);
      const r = 0.8 + Math.random() * 0.22;
      sc.set(Math.max(0.25, du * r), Math.max(0.2, dh * (0.85 + Math.random() * 0.2)), Math.max(0.25, dv * r));
      m.compose(p, q, sc);
      const f = 0.8 + Math.random() * 0.3;
      col.set([Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f), 255]);
      let ox = p.x - hx, oz = p.z - hz; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
      const sp = power * (1.5 + 6 * hgt) * (0.5 + Math.random() * 0.8);
      const vx = (dir ? dir.x * 0.6 + ox * 0.4 : ox) * sp + (Math.random() - 0.5) * 2.5;
      const vz = (dir ? dir.z * 0.6 + oz * 0.4 : oz) * sp + (Math.random() - 0.5) * 2.5;
      pools[(Math.random() * 3) | 0].add(m.elements, col, vx, power * Math.random() * 3 * hgt, vz, power * 0.6);
    };
    // 一片牆板折成 1~3 塊（沿水平或垂直方向不等分）
    const panel = (u, v, y, du, dh, dv, alongU, c, hgt) => {
      const n = 1 + ((Math.random() * 3) | 0), vert = Math.random() < 0.5;
      let acc = 0; const cuts = []; for (let i = 0; i < n; i++) { const w = 0.6 + Math.random(); cuts.push(w); acc += w; }
      let o = -0.5;
      for (const w0 of cuts) {
        const w = w0 / acc, mid = o + w / 2; o += w;
        if (vert) piece(u, v, y + mid * dh, du, dh * w, dv, c, hgt);
        else if (alongU) piece(u + mid * du, v, y, du * w, dh, dv, c, hgt);
        else piece(u, v + mid * dv, y, du, dh, dv * w, c, hgt);
      }
    };
    const tw = 0.35 + Math.random() * 0.25;                       // 牆厚
    for (let k = 0; k < nH; k++) {
      const y = gy + (k + 0.5) * sh, hgt = (k + 0.5) / nH;
      for (let i = 0; i < nL; i++) {                                // 前後兩面（v = ±hy）
        const u = -b.hx + (i + 0.5) * su;
        panel(u, -b.hy + tw / 2, y, su, sh, tw, true, b.wall, hgt);
        panel(u, b.hy - tw / 2, y, su, sh, tw, true, b.wall, hgt);
      }
      for (let j = 0; j < nW; j++) {                                // 左右兩面（u = ±hx）
        const v = -b.hy + (j + 0.5) * sv;
        panel(-b.hx + tw / 2, v, y, tw, sh, sv, false, b.wall, hgt);
        panel(b.hx - tw / 2, v, y, tw, sh, sv, false, b.wall, hgt);
      }
      // 內部樓板：每層隨機掉幾片
      if (k > 0) for (let i = 0; i < nL; i++) for (let j = 0; j < nW; j++) {
        if (Math.random() > 0.22) continue;
        piece(-b.hx + (i + 0.5) * su, -b.hy + (j + 0.5) * sv, gy + k * sh, su * 0.9, 0.45, sv * 0.9, conc, hgt, 0.3);
      }
    }
    for (let i = 0; i < nL; i++) for (let j = 0; j < nW; j++)        // 屋頂厚片
      piece(-b.hx + (i + 0.5) * su, -b.hy + (j + 0.5) * sv, gy + H - 0.3, su, 0.5, sv, b.roof, 1, 0.2);
    // 地基上的小瓦礫堆
    const nr = Math.min(90, 12 + (L * W / 25) | 0);
    for (let k = 0; k < nr; k++) {
      const z = 0.5 + Math.random() * 1.4;
      piece((Math.random() - 0.5) * L, (Math.random() - 0.5) * W, gy + Math.random() * Math.min(H, 6), z, z * (0.5 + Math.random() * 0.6), z, Math.random() < 0.5 ? conc : b.wall, 0.1, 1.2);
    }
    // 揚塵：大樓多一點
    const nd = Math.min(45, 6 + (L * W) / 70 | 0);
    for (let k = 0; k < nd; k++) {
      const u = (Math.random() - 0.5) * L, v = (Math.random() - 0.5) * W;
      this.dust.puff(b.cx + u * ca - v * sa, gy + Math.random() * H * 0.5, -(b.cy + u * sa + v * ca), 3 + Math.random() * Math.min(6, H * 0.3));
    }
  }

  _collapse(t, h, hx, hz, power, dir) {
    t.houses.delete(h.id);
    const cx = (h.x0 + h.x1) / 2, cz = (h.z0 + h.z1) / 2, H = Math.max(h.y1 - h.y0, 3);
    for (const [g, q] of h.refs) {
      const d = q * 16, m = g.m16.slice(d, d + 16);
      // 從合併池拿掉（矩陣歸零 = 不畫），來源資料也歸零（區塊重新加入池時保持已毀）
      g.m16.fill(0, d, d + 16);
      const P = this.city.pools[g.pid], seg = P && P.segs.get(t);
      if (seg) P.zero(seg.s + q);
      // 碎塊：位置越高掉越久；被推的方向 + 向外散開
      const px = m[12], py = m[13], pz = m[14], hgt = (py - h.y0) / H;
      let ox = px - hx, oz = pz - hz; const ol = Math.hypot(ox, oz) || 1; ox /= ol; oz /= ol;
      const sp = power * (3 + 9 * hgt) * (0.6 + Math.random() * 0.8);
      const vx = (dir ? dir.x * 0.7 + ox * 0.3 : ox) * sp + (Math.random() - 0.5) * 3;
      const vz = (dir ? dir.z * 0.7 + oz * 0.3 : oz) * sp + (Math.random() - 0.5) * 3;
      const vy = power * (2 + Math.random() * 5) * (0.3 + hgt);
      this._pool(g.pid).add(m, g.col ? g.col.subarray(q * 16, q * 16 + 16) : null, vx, vy, vz, power);
    }
    // 揚塵：沿房子外框底部
    const nd = Math.min(20, 5 + ((h.x1 - h.x0) * (h.z1 - h.z0)) / 20 | 0);
    for (let k = 0; k < nd; k++) this.dust.puff(h.x0 + Math.random() * (h.x1 - h.x0), h.y0 + Math.random() * H * 0.6, h.z0 + Math.random() * (h.z1 - h.z0), 2.5 + Math.random() * 3.5);
  }

  _pool(pid, geo = null) { return this.debris[pid] || (this.debris[pid] = new DebrisPool(geo || this.city.protos[pid], this.city.kitMat, this.city.group, this.city)); }

  update(dt) {
    for (const p of Object.values(this.debris)) p.update(dt);
    this.dust.update(dt);
  }
  get active() { let n = 0; for (const p of Object.values(this.debris)) n += p.live; return n; }
}

// 同一種構件的碎塊（動態 InstancedMesh，落地靜止後留在原地當瓦礫）
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
class DebrisPool {
  constructor(proto, mat, group, city) {
    Object.assign(this, { proto, mat, group, city, n: 0, cap: 0, mesh: null, ib: null, st: [], live: 0 });
  }
  _grow() {
    const cap = Math.max(256, Math.ceil(this.cap * 1.6));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.proto.attributes.position); geo.setAttribute('color', this.proto.attributes.color); if (this.proto.index) geo.setIndex(this.proto.index);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const im = new THREE.InstancedMesh(geo, this.mat, cap); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const ib = new THREE.InstancedInterleavedBuffer(new Uint8Array(cap * 16), 16, 1); ib.setUsage(THREE.DynamicDrawUsage);
    for (let s = 0; s < 4; s++) geo.setAttribute('ic' + s, new THREE.InterleavedBufferAttribute(ib, 4, s * 4, true));
    if (this.mesh) {
      im.instanceMatrix.array.set(this.mesh.instanceMatrix.array.subarray(0, this.n * 16)); ib.array.set(this.ib.array.subarray(0, this.n * 16));
      const g = this.mesh.geometry; this.group.remove(this.mesh); g.deleteAttribute('position'); g.deleteAttribute('color'); g.setIndex(null); g.dispose(); this.mesh.dispose();
    }
    im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true; im.count = this.n;
    this.group.add(im); Object.assign(this, { mesh: im, ib, cap });
  }
  add(m16, col, vx, vy, vz, power) {
    if (this.n >= this.cap) this._grow();
    const k = this.n++;
    this.mesh.instanceMatrix.array.set(m16, k * 16); if (col) this.ib.array.set(col, k * 16);
    _m.fromArray(m16); _m.decompose(_p, _q, _s);
    const w = 1.2 * power;
    this.st[k] = { p: _p.clone(), q: _q.clone(), s: _s.clone(), v: new THREE.Vector3(vx, vy, vz),
                   w: new THREE.Vector3((Math.random() - 0.5) * w, (Math.random() - 0.5) * w, (Math.random() - 0.5) * w), rest: 0, live: true };
    this.live++;
    this.mesh.count = this.n; this.ib.needsUpdate = true; this.mesh.instanceMatrix.needsUpdate = true;
  }
  update(dt) {
    if (!this.live) return;
    const a = this.mesh.instanceMatrix.array; let lo = 1e9, hi = -1;
    for (let k = 0; k < this.n; k++) {
      const S = this.st[k]; if (!S.live) continue;
      S.v.y -= G * dt; S.p.addScaledVector(S.v, dt);
      const gy = this.city.heightAt(S.p.x, S.p.z) + 0.2;
      if (S.p.y < gy) {                       // 落地：反彈一點、摩擦、轉動衰減
        S.p.y = gy; if (S.v.y < 0) S.v.y *= -0.18;
        S.v.x *= 0.55; S.v.z *= 0.55; S.w.multiplyScalar(0.5);
        if (S.v.lengthSq() < 0.6) { S.rest += dt; if (S.rest > 0.25) { S.live = false; this.live--; } }
      }
      _e.set(S.w.x * dt, S.w.y * dt, S.w.z * dt); _q2.setFromEuler(_e); S.q.premultiply(_q2);
      _m.compose(S.p, S.q, S.s); _m.toArray(a, k * 16);
      lo = Math.min(lo, k); hi = k;
    }
    if (hi >= 0) { const im = this.mesh.instanceMatrix; im.addUpdateRange(lo * 16, (hi - lo + 1) * 16); im.needsUpdate = true; }
  }
}

// 揚塵：灰色柔邊點精靈，變大、上升、淡出
class Dust {
  constructor(group) {
    this.max = 3000; this.n = 0; this.head = 0;
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(200,190,175,0.9)'); gr.addColorStop(1, 'rgba(200,190,175,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.pos = new Float32Array(this.max * 3); this.size = new Float32Array(this.max); this.alpha = new Float32Array(this.max);
    this.age = new Float32Array(this.max).fill(99); this.vel = new Float32Array(this.max * 3); this.s0 = new Float32Array(this.max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: new THREE.CanvasTexture(cv) }, scale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; varying float vA; uniform float scale;
        void main(){ vA = alpha; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D map; varying float vA; void main(){ vec4 c = texture2D(map, gl_PointCoord); gl_FragColor = vec4(c.rgb, c.a * vA); }`,
      transparent: true, depthWrite: false });
    this.pts = new THREE.Points(geo, mat); this.pts.frustumCulled = false; group.add(this.pts);
  }
  puff(x, y, z, s) {
    const k = this.head; this.head = (this.head + 1) % this.max; this.n = Math.min(this.n + 1, this.max);
    this.pos.set([x, y, z], k * 3); this.vel.set([(Math.random() - 0.5) * 4, 1.5 + Math.random() * 3, (Math.random() - 0.5) * 4], k * 3);
    this.age[k] = 0; this.s0[k] = s;
  }
  update(dt) {
    for (let k = 0; k < this.n; k++) {
      const a = (this.age[k] += dt);
      if (a > 4) { this.alpha[k] = 0; continue; }
      for (let c = 0; c < 3; c++) { this.pos[k * 3 + c] += this.vel[k * 3 + c] * dt; this.vel[k * 3 + c] *= 0.97; }
      this.size[k] = this.s0[k] * (1 + a * 0.7); this.alpha[k] = Math.min(1, a * 4) * (1 - a / 4) * 0.6;
    }
    const at = this.pts.geometry.attributes; at.position.needsUpdate = at.size.needsUpdate = at.alpha.needsUpdate = true;
  }
}

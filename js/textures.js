// Procedural canvas textures (fur, facades, ground, water, clouds, decals, signs)
import * as THREE from 'three';

export function rng(seed = 1) {
  let s = (Math.imul(seed | 0, 2654435761) >>> 0) || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
function cv(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function toTex(c, { srgb = true, wrap = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

// ---------------------------------------------------------------- fur
export function makeFur(seed = 1) {
  const S = 512, [c, g] = cv(S, S), r = rng(seed);
  g.fillStyle = '#a4a4a4'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 32000; i++) {
    const x = r() * S, y = r() * S, len = 3 + r() * 10, a = Math.PI / 2 + (r() - 0.5) * 1.1;
    const v = (110 + r() * 145) | 0;
    g.strokeStyle = `rgba(${v},${v},${v},${0.25 + r() * 0.5})`;
    g.lineWidth = 0.5 + r() * 1.3;
    const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
    const edge = x < 14 || y < 14 || x > S - 14 || y > S - 14;
    const offs = edge ? [-S, 0, S] : [0];
    for (const ox of offs) for (const oy of offs) {
      g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + dx, y + oy + dy); g.stroke();
    }
  }
  return { map: toTex(c), bump: toTex(c, { srgb: false }) };
}

export function makeTailRings() {
  const S = 256, [c, g] = cv(S, S), r = rng(7);
  g.fillStyle = '#e8e0dc'; g.fillRect(0, 0, S, S);
  for (let y = 0; y < S; y += 12) {
    g.fillStyle = 'rgba(120,70,70,0.45)'; g.fillRect(0, y, S, 2);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(0, y + 3, S, 2);
  }
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.06})`; g.fillRect(r() * S, r() * S, 2, 2); }
  return { map: toTex(c), bump: toTex(c, { srgb: false }) };
}

// ---------------------------------------------------------------- building facades (2x2 windows per 1.5u cube face)
export const FACADE_U = 224 / 256;
const STYLES = {
  office: { wall: '#bdb7ad', win: '#3f5363', frame: '#ece8e0', roof: '#77736d', lit: 0.3, litC: '#ffc27a', debris: 0xa9a39a },
  apart:  { wall: '#e2d4bb', win: '#4f5b66', frame: '#f4efe6', roof: '#857d72', lit: 0.42, litC: '#ffb86a', debris: 0xcabda6 },
  glass:  { wall: '#4d6b7d', win: '#6e93a8', frame: '#2b3c47', roof: '#58626a', lit: 0.22, litC: '#d6ecff', debris: 0x6a8a9c },
  brick:  { wall: '#8f4330', win: '#38434c', frame: '#efe6d6', roof: '#5a463d', lit: 0.45, litC: '#ffb066', debris: 0x8a4a38 },
  dark:   { wall: '#6a6c70', win: '#2c3740', frame: '#9a9ea3', roof: '#48494b', lit: 0.35, litC: '#ffd28e', debris: 0x66686c },
  tw_apart:  { wall: '#b8a68c', win: '#3f4a52', frame: '#d8d8d4', roof: '#6c6a64', lit: 0.4, litC: '#ffc27a', debris: 0xb3a38c },
  tw_old:    { wall: '#9c9a94', win: '#3a4248', frame: '#5a7060', roof: '#5c5a55', lit: 0.45, litC: '#ffb86a', debris: 0x9a958c },
  tw_office: { wall: '#c8c6c0', win: '#2f4a44', frame: '#28403a', roof: '#6a6a66', lit: 0.35, litC: '#e0f0ff', debris: 0xb8b6ae },
};
export const FACADE_STYLES = Object.keys(STYLES);
export function facadeDebrisColor(style) { return STYLES[style].debris; }

export function makeFacade(style, seed = 3) {
  const W = 256, F = 224, st = STYLES[style], r = rng(seed);
  const [c, g] = cv(W, W), [ce, ge] = cv(W, W), [cr, gr] = cv(W, W);
  g.fillStyle = st.wall; g.fillRect(0, 0, W, W);
  ge.fillStyle = '#000'; ge.fillRect(0, 0, W, W);
  gr.fillStyle = '#d8d8d8'; gr.fillRect(0, 0, W, W);
  if (style === 'brick') {
    for (let y = 0; y < W; y += 8) for (let x = ((y / 8) % 2) * 9; x < F; x += 18) {
      const v = r() * 30 - 15; g.fillStyle = `rgba(${150 + v},${70 + v * 0.5},${50},0.55)`; g.fillRect(x, y, 16, 6);
    }
  }
  for (let i = 0; i < 2500; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.07})`; g.fillRect(r() * F, r() * W, 1 + r() * 3, 1 + r() * 6); }
  const cw = F / 2, chh = W / 2;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const x0 = i * cw, y0 = j * chh;
    let wx, wy, ww, wh;
    if (style === 'glass') { wx = x0 + 4; wy = y0 + 6; ww = cw - 8; wh = chh - 12; }
    else if (style === 'dark') { wx = x0 + 22; wy = y0 + 10; ww = cw - 44; wh = chh - 24; }
    else if (style === 'brick') { wx = x0 + 26; wy = y0 + 26; ww = cw - 52; wh = chh - 44; }
    else { wx = x0 + 14; wy = y0 + 24; ww = cw - 28; wh = chh - 50; }
    const lit = r() < st.lit;
    g.fillStyle = st.frame; g.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
    const grd = g.createLinearGradient(0, wy, 0, wy + wh);
    grd.addColorStop(0, lit ? st.litC : '#9fb4c4'); grd.addColorStop(1, lit ? '#c98a4a' : st.win);
    g.fillStyle = grd; g.fillRect(wx, wy, ww, wh);
    if (style === 'brick') { g.beginPath(); g.fillStyle = st.frame; g.arc(wx + ww / 2, wy, ww / 2 + 4, Math.PI, 0); g.fill();
      g.beginPath(); g.fillStyle = lit ? st.litC : '#9fb4c4'; g.arc(wx + ww / 2, wy, ww / 2, Math.PI, 0); g.fill(); }
    g.fillStyle = st.frame; g.fillRect(wx + ww / 2 - 2, wy, 4, wh);
    if (style === 'glass') g.fillRect(wx, wy + wh / 2 - 1, ww, 2);
    if (style === 'apart') { g.fillStyle = 'rgba(60,60,60,0.8)'; for (let k = 0; k <= 8; k++) g.fillRect(wx - 6 + k * (ww + 12) / 8, wy + wh * 0.62, 2, wh * 0.4);
      g.fillRect(wx - 8, wy + wh * 0.6, ww + 16, 3); g.fillRect(wx - 8, wy + wh + 2, ww + 16, 4); }
    if (style === 'office') { g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x0, y0 + chh - 10, cw, 6); }
    if (lit) { ge.fillStyle = st.litC; ge.fillRect(wx, wy, ww, wh); ge.fillStyle = 'rgba(0,0,0,0.5)'; ge.fillRect(wx + ww * r() * 0.6, wy, ww * 0.25, wh); }
    gr.fillStyle = '#262626'; gr.fillRect(wx, wy, ww, wh);
  }
  g.fillStyle = st.roof; g.fillRect(F, 0, W - F, W);
  gr.fillStyle = '#eeeeee'; gr.fillRect(F, 0, W - F, W);
  const map = toTex(c, { wrap: false }), emissiveMap = toTex(ce, { wrap: false }), roughnessMap = toTex(cr, { srgb: false, wrap: false });
  return { map, emissiveMap, roughnessMap };
}

export function makeContainerTex() {
  const [c, g] = cv(256, 128), r = rng(11);
  g.fillStyle = '#d4d4d4'; g.fillRect(0, 0, 256, 128);
  for (let x = 0; x < 256; x += 8) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, 0, 3, 128); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x + 4, 0, 2, 128); }
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(0, 0, 256, 6); g.fillRect(0, 122, 256, 6); g.fillRect(0, 0, 5, 128); g.fillRect(251, 0, 5, 128);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(90,50,20,${r() * 0.12})`; g.fillRect(r() * 256, r() * 128, 2 + r() * 5, 1 + r() * 3); }
  return toTex(c, { wrap: false });
}

// ---------------------------------------------------------------- ground (x -80..80, z -40..37.5)
export const GROUND = { x0: -120, x1: 120, z0: -64, z1: 37.5, ppu: 12.8 };
export function makeGround() {
  const { x0, x1, z0, z1, ppu } = GROUND;
  const W = Math.round((x1 - x0) * ppu), H = Math.round((z1 - z0) * ppu);
  const [c, g] = cv(W, H), r = rng(5);
  const X = (x) => (x - x0) * ppu, Z = (z) => (z - z0) * ppu, L = (u) => u * ppu;
  const rect = (col, xa, za, xb, zb) => { g.fillStyle = col; g.fillRect(X(xa), Z(za), L(xb - xa), L(zb - za)); };
  const tiles = (xa, za, xb, zb, s, base, line) => {
    rect(base, xa, za, xb, zb);
    g.fillStyle = line;
    for (let x = xa; x <= xb; x += s) g.fillRect(X(x), Z(za), 1.5, L(zb - za));
    for (let z = za; z <= zb; z += s) g.fillRect(X(xa), Z(z), L(xb - xa), 1.5);
    for (let i = 0; i < (xb - xa) * (zb - za) * 0.25; i++) { const t = r() * 0.08; g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${t})`;
      g.fillRect(X(xa + r() * (xb - xa)), Z(za + r() * (zb - za)), L(s) - 2, L(s) - 2); }
  };
  // north sidewalk
  tiles(-120, -64, 120, -9, 1.5, '#9a958b', 'rgba(60,55,50,0.35)');
  // second avenue (2 x 2 lanes) between row B and the high-rise row C + cross streets
  rect('#3a3b3d', -120, -38.6, 120, -33.8);
  for (let i = 0; i < 30000; i++) { const v = r(); g.fillStyle = `rgba(${v < 0.5 ? '0,0,0' : '210,210,210'},${0.04 + r() * 0.08})`; g.fillRect(X(-120 + r() * 240), Z(-38.6 + r() * 4.8), 2, 2); }
  rect('#cfc8bb', -120, -33.8, 120, -33.5); rect('#cfc8bb', -120, -38.9, 120, -38.6);
  rect('#d2ac2c', -120, -36.3, 120, -36.18);
  for (const lz of [-35.1, -37.4]) for (let x = -120; x < 120; x += 3.6) rect('#dcd9cf', x, lz - 0.04, x + 1.4, lz + 0.04);
  for (const cx of [-22, 24]) {
    rect('#3a3b3d', cx - 2.6, -33.5, cx + 2.6, -9.0);
    for (let z = -33; z < -9.5; z += 3.6) rect('#dcd9cf', cx - 0.04, z, cx + 0.04, z + 1.4);
    for (let x = cx - 2.4; x < cx + 2.4; x += 0.5) rect('#efece4', x, -38.5, x + 0.28, -33.9);
  }
  rect('#cfc8bb', -120, -9, 120, -8.6);
  // tactile strip
  rect('#d4ad35', -120, -10.4, 120, -10.0);
  // boulevard: 2 x 4 lanes (1 u ~ 4.7 m lanes) with a planted median, then a granite plaza (the arena floor)
  rect('#3a3b3d', -120, -8.6, 120, 1.0);
  for (let i = 0; i < 70000; i++) { const v = r(); g.fillStyle = `rgba(${v < 0.5 ? '0,0,0' : '210,210,210'},${0.04 + r() * 0.08})`; g.fillRect(X(-120 + r() * 240), Z(-8.6 + r() * 9.6), 2, 2); }
  // tyre tracks + patch repairs
  for (const lz of [-8.1, -7.1, -6.1, -5.1, -2.5, -1.5, -0.5, 0.5]) for (const o of [-0.22, 0.22]) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(X(-120), Z(lz + o - 0.06), L(240), L(0.12)); }
  for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(20,20,22,${0.25 + r() * 0.3})`; g.fillRect(X(-78 + r() * 156), Z(-8.4 + r() * 9), L(0.6 + r() * 2), L(0.3 + r() * 0.8)); }
  for (const lz of [-7.6, -6.6, -5.6, -2.0, -1.0, 0.0]) for (let x = -120; x < 120; x += 3.6) rect('#dcd9cf', x, lz - 0.04, x + 1.4, lz + 0.04);
  rect('#dcd9cf', -120, -8.45, 120, -8.37); rect('#dcd9cf', -120, 0.82, 120, 0.9);
  rect('#d2ac2c', -120, -4.72, 120, -4.64); rect('#d2ac2c', -120, -2.96, 120, -2.88);
  // median: curb + planting
  rect('#b9b3a8', -120, -4.6, 120, -3.0); rect('#3f5a2c', -120, -4.45, 120, -3.15);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '20,40,10' : '90,120,50'},${0.2 + r() * 0.3})`; g.fillRect(X(-120 + r() * 240), Z(-4.45 + r() * 1.3), 2, 2); }
  for (const cx of [-22, 24]) {
    rect('#3a3b3d', cx - 2.2, -4.6, cx + 2.2, -3.0);
    for (let x = cx - 2; x < cx + 2; x += 0.5) rect('#efece4', x, -8.5, x + 0.28, 0.95);
    rect('#efece4', cx - 2.5, -8.5, cx - 2.42, 0.95); rect('#efece4', cx + 2.42, -8.5, cx + 2.5, 0.95);
    for (const zz of [-8.1, -7.1, -6.1, -5.1, -2.5, -1.5, -0.5, 0.5]) rect('#efece4', zz < -4 ? cx - 2.9 : cx + 2.6, zz - 0.35, zz < -4 ? cx - 2.6 : cx + 2.9, zz + 0.35);
  }
  // south curb + granite plaza (arena floor)
  rect('#cfc8bb', -120, 1.0, 120, 1.3);
  tiles(-120, 1.3, 120, 12.6, 0.5, '#9d978d', 'rgba(55,50,45,0.22)');
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(40,38,34,${0.08 + r() * 0.12})`; const px = -118 + r() * 236, pz = 2 + r() * 10; g.beginPath(); g.ellipse(X(px), Z(pz), L(0.5 + r() * 1.5), L(0.3 + r()), r() * 3, 0, 6.3); g.fill(); }
  // promenade + quay
  rect('#cfc8bb', -120, 12.6, 120, 13.0);
  tiles(-120, 13, 120, 37.5, 2.4, '#a9a193', 'rgba(70,62,55,0.3)');
  rect('#d4ad35', -120, 14.6, 120, 15.0);
  for (let x = -120; x < 120; x += 1.2) rect(((x / 1.2) | 0) % 2 ? '#d9b52b' : '#2b2b2b', x, 36.9, x + 1.2, 37.5);
  // west port zone
  rect('#8b8c88', -80, -33.5, -46, 37.5);
  for (let i = 0; i < 30000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.08})`; g.fillRect(X(-80 + r() * 34), Z(-33.5 + r() * 71), 3, 3); }
  for (let z = -32; z < 37; z += 8) rect('#d8b231', -78, z, -48, z + 0.15);
  rect('#d8b231', -49, -33.5, -48.8, 37.5);
  for (const rx of [-64.6, -55.4]) rect('#4a4a48', rx - 0.15, -33.5, rx + 0.15, 37.5);
  for (let x = -80; x < -46; x += 1.2) rect(((x / 1.2) | 0) % 2 ? '#d9b52b' : '#2b2b2b', x, 36.9, x + 1.2, 37.5);
  // east park lawn around tower
  g.fillStyle = '#5e7c3e'; g.beginPath(); g.ellipse(X(62), Z(24), L(11), L(8), 0, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '30,50,20' : '140,170,90'},0.2)`; const a = r() * 6.28, rr = Math.sqrt(r());
    g.fillRect(X(62 + Math.cos(a) * rr * 10.5), Z(24 + Math.sin(a) * rr * 7.5), 3, 3); }
  // road arrows
  g.fillStyle = '#e9e6dc';
  for (const [ax, az, dir] of [[-40, -7.1, 1], [-40, -5.1, 1], [10, -1.5, -1], [10, 0.5, -1], [50, -6.1, 1], [50, -0.5, -1]]) {
    g.save(); g.translate(X(ax), Z(az)); g.scale(dir, 1); g.fillRect(0, -L(0.05), L(1.3), L(0.1));
    g.beginPath(); g.moveTo(L(1.7), 0); g.lineTo(L(1.3), -L(0.25)); g.lineTo(L(1.3), L(0.25)); g.fill(); g.restore();
  }
  // wet roughness map (half res)
  const [cr, gr] = cv(W >> 1, H >> 1);
  const XR = (x) => X(x) / 2, ZR = (z) => Z(z) / 2;
  gr.fillStyle = '#a0a0a0'; gr.fillRect(0, 0, W, H);
  gr.fillStyle = '#707070'; gr.fillRect(0, ZR(-8.6), W, (ZR(12.6) - ZR(-8.6)));
  for (let i = 0; i < 260; i++) {
    const x = r() * W / 2, y = r() * H / 2, rr = 10 + r() * 60;
    const grd = gr.createRadialGradient(x, y, 0, x, y, rr); grd.addColorStop(0, 'rgba(20,20,20,0.85)'); grd.addColorStop(1, 'rgba(20,20,20,0)');
    gr.fillStyle = grd; gr.beginPath(); gr.ellipse(x, y, rr * (1 + r()), rr, r() * 3, 0, Math.PI * 2); gr.fill();
  }
  return { map: toTex(c, { wrap: false }), rough: toTex(cr, { srgb: false, wrap: false }) };
}

export function makeWaterNormal() {
  const S = 256, [c, g] = cv(S, S), img = g.createImageData(S, S);
  const waves = []; const r = rng(9);
  for (let i = 0; i < 14; i++) waves.push([((r() * 9) | 0) - 4 || 1, ((r() * 9) | 0) - 4, r() * 6.28, 0.3 + r() * 0.7]);
  const h = (x, y) => { let v = 0; for (const [kx, ky, p, a] of waves) v += a * Math.sin(6.2832 * (kx * x + ky * y) / S + p) / Math.hypot(kx, ky); return v; };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = h(x + 1, y) - h(x - 1, y), dy = h(x, y + 1) - h(x, y - 1);
    let nx = -dx * 3, ny = -dy * 3, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const i = (y * S + x) * 4; img.data[i] = (nx * 0.5 + 0.5) * 255; img.data[i + 1] = (ny * 0.5 + 0.5) * 255; img.data[i + 2] = (nz * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return toTex(c, { srgb: false });
}

export function makeCloud(seed) {
  const [c, g] = cv(256, 128), r = rng(seed);
  for (let i = 0; i < 26; i++) {
    const x = 40 + r() * 176, y = 50 + r() * 40 - Math.abs(x - 128) * 0.12, rr = 16 + r() * 34;
    const grd = g.createRadialGradient(x, y, 0, x, y, rr);
    grd.addColorStop(0, 'rgba(255,255,255,0.55)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 128);
  }
  return toTex(c, { wrap: false });
}

export function makeRadial(kind) {
  const S = 128, [c, g] = cv(S, S), r = rng(kind === 'crack' ? 4 : 2);
  if (kind === 'glow') {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.35, 'rgba(255,255,255,0.45)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, S, S); return toTex(c, { wrap: false });
  }
  if (kind === 'scorch') {
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(10,8,6,0.95)'); grd.addColorStop(0.55, 'rgba(25,18,12,0.7)'); grd.addColorStop(1, 'rgba(30,20,10,0)');
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
  } else {
    g.strokeStyle = 'rgba(15,12,10,0.9)'; g.lineCap = 'round';
    for (let k = 0; k < 9; k++) {
      let x = 64, y = 64, a = (k / 9) * 6.28 + r() * 0.5; g.lineWidth = 3.5;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 8; s++) { a += (r() - 0.5) * 0.9; x += Math.cos(a) * 8; y += Math.sin(a) * 8; g.lineTo(x, y); g.lineWidth *= 0.8; }
      g.stroke();
    }
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 30); grd.addColorStop(0, 'rgba(30,25,20,0.7)'); grd.addColorStop(1, 'rgba(30,25,20,0)');
    g.fillStyle = grd; g.fillRect(0, 0, S, S);
  }
  return toTex(c, { wrap: false });
}

export function makeSign(text, bg, fg) {
  const [c, g] = cv(64, 64 * text.length + 16);
  g.fillStyle = bg; g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(4, 4, c.width - 8, c.height - 8);
  g.fillStyle = fg; g.font = 'bold 46px "Microsoft JhengHei", "Noto Sans CJK TC", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  [...text].forEach((ch, i) => g.fillText(ch, 32, 40 + i * 64));
  return toTex(c, { wrap: false });
}

export function makeFarWindows() {
  const [c, g] = cv(64, 128), r = rng(21);
  g.fillStyle = '#8d8a86'; g.fillRect(0, 0, 64, 128);
  for (let y = 4; y < 128; y += 8) for (let x = 4; x < 64; x += 8) {
    g.fillStyle = r() < 0.25 ? '#e9c58f' : (r() < 0.5 ? '#55626d' : '#6f7c86'); g.fillRect(x, y, 5, 5);
  }
  const t = toTex(c); return t;
}

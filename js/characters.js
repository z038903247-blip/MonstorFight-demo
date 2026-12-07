// Kaiju built from the turnaround sheets as ONE smooth skinned plush body (SDF smooth-union),
// plus rigid details (eyes, claws, spines, wings...) parented to the bones.
//  - 貓吉拉 CatZilla: chubby grey cat, pale belly, angry yellow eyes, 3 rows of blue-grey crystal spines, long thick tail
//  - 王者鼠多拉 Mousedorah: three merged mouse heads, cream belly, tan bat wings, tan back studs, pink ringed tail
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeFur } from './textures.js';
import { Blob, furMaterial } from './blob.js';

export const PIV = 4.0;
export const HIP_Y = 2.0;

const SPH = new THREE.SphereGeometry(1, 32, 22);
const SPH_LO = new THREE.SphereGeometry(1, 18, 12);
const LID = new THREE.SphereGeometry(1, 28, 14, 0, Math.PI * 2, 0, Math.PI * 0.52);
const CLAW = new THREE.ConeGeometry(0.1, 0.42, 8);
const WHISK = new THREE.CylinderGeometry(0.016, 0.01, 1.8, 4);
const geoCache = {};
export const blobCache = {};
export const bodyMeshes = {};   // precomputed high-res body surfaces from blender/char_build.py
let furTex = null;

function M(geo, mat, parent, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
  const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); m.scale.set(...s);
  m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
function G(parent, p = [0, 0, 0], r = [0, 0, 0]) { const g = new THREE.Group(); g.position.set(...p); g.rotation.set(...r); parent.add(g); return g; }

function crystalGeo() {
  const a = new THREE.ConeGeometry(0.42, 1.35, 5); a.translate(0, 0.62, 0);
  const b = new THREE.ConeGeometry(0.24, 0.85, 5); b.translate(0, 0.4, 0); b.rotateZ(0.5); b.translate(0.24, 0, 0.05);
  const c = new THREE.ConeGeometry(0.22, 0.75, 5); c.translate(0, 0.35, 0); c.rotateZ(-0.55); c.rotateY(1.1); c.translate(-0.2, 0, 0.12);
  const d = new THREE.ConeGeometry(0.18, 0.6, 5); d.translate(0, 0.3, 0); d.rotateX(0.6); d.translate(0, 0, -0.22);
  return mergeGeometries([a, b, c, d]);
}

function baseRig() {
  const bones = [];
  const B = (parent, p = [0, 0, 0], r = [0, 0, 0]) => { const b = new THREE.Bone(); b.position.set(...p); b.rotation.set(...r); parent.add(b); bones.push(b); return b; };
  const root = new THREE.Group();
  const yawG = G(root);
  const spinner = G(yawG, [0, PIV, 0]);
  const model = G(spinner, [0, -PIV, 0]);
  const hips = B(model, [0, HIP_Y, 0]);
  const torso = B(hips);
  return { root, yawG, spinner, model, hips, torso, bones, B };
}
function limbBones(R, shoulderY) {
  const { B, torso, hips } = R;
  const arm = (s) => { const sh = B(torso, [s * 2.5, shoulderY, 0.35]); const el = B(sh, [0, -1.3, 0]); const hand = B(el, [0, -1.12, 0.12]); return { sh, el, hand }; };
  const leg = (s) => { const hp = B(hips, [s * 1.32, 0, 0.25]); const kn = B(hp, [0, -0.9, 0]); const foot = B(kn, [0, -0.66, 0.35]); return { hp, kn, foot }; };
  return { armL: arm(1), armR: arm(-1), legL: leg(1), legR: leg(-1) };
}
function limbPrims(blob, L) {
  for (const a of [L.armL, L.armR]) {
    blob.cone(a.sh, [0, 0.2, 0], [0, -1.3, 0], 0.72, 0.6, { k: 0.45 });
    blob.cone(a.el, [0, 0, 0], [0, -1.0, 0.1], 0.6, 0.54, { k: 0.25 });
    blob.ellipsoid(a.hand, [0, -0.05, 0.06], [0.62, 0.54, 0.64], { k: 0.25 });
  }
  for (const l of [L.legL, L.legR]) {
    blob.cone(l.hp, [0, 0.5, 0], [0, -0.9, 0], 1.22, 1.02, { k: 0.7 });
    blob.cone(l.kn, [0, 0, 0], [0, -0.5, 0.1], 1.02, 0.96, { k: 0.35 });
    blob.ellipsoid(l.foot, [0, 0.02, 0.15], [1.06, 0.5, 1.42], { k: 0.35 });
  }
}
function limbClaws(L, clawMat) {
  for (const a of [L.armL, L.armR]) for (let k = -1; k <= 1; k++) M(CLAW, clawMat, a.hand, [k * 0.22, -0.36, 0.44], [-2.25, 0, 0]);
  for (const l of [L.legL, L.legR]) for (let k = 0; k < 4; k++) M(CLAW, clawMat, l.foot, [(k - 1.5) * 0.42, -0.18, 1.5], [-1.75, 0, 0], [1.25, 1, 1.25]);
}
function tailBones(R, start, n, len, rest) {
  const segs = []; let p = R.torso;
  for (let i = 0; i < n; i++) { const b = R.B(p, i === 0 ? start : [0, 0, -len], [rest[i], 0, 0]); segs.push(b); p = b; }
  return segs;
}
function eyes(head, lidMat, eyeMat, x, y, z, r) {
  const pupil = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 0.15 });
  const shine = new THREE.MeshBasicMaterial({ color: 0xffffff });
  for (const s of [1, -1]) {
    M(SPH, eyeMat, head, [s * x, y, z], [0, s * 0.2, 0], [r, r * 0.92, r * 0.62]);
    M(SPH_LO, pupil, head, [s * x, y - r * 0.02, z + r * 0.55], [0, 0, 0], [r * 0.22, r * 0.74, r * 0.12]);
    M(SPH_LO, shine, head, [s * (x - r * 0.25), y + r * 0.35, z + r * 0.58], [0, 0, 0], [r * 0.12, r * 0.12, r * 0.05]);
    M(LID, lidMat, head, [s * x, y + r * 0.1, z - r * 0.06], [0.28, s * 0.2, s * 0.45], [r * 1.2, r * 1.08, r * 0.9]);
  }
}
function whiskers(head, mat, x, y, z, s = 1) {
  for (const side of [1, -1]) for (let k = 0; k < 3; k++)
    M(WHISK, mat, head, [side * x, y + (k - 1) * 0.13, z], [0, side * -0.32, Math.PI / 2 + side * (k - 1) * -0.12], [s, s, s]);
}
function bindSkin(R, geo, mat) {
  R.root.updateMatrixWorld(true);
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.castShadow = true; mesh.receiveShadow = true; mesh.frustumCulled = false;
  R.model.add(mesh); mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(R.bones));
  return mesh;
}
function getFurTex() { if (!furTex) { furTex = makeFur(1).map; } return furTex; }

// ================================================================ CatZilla
export function buildCat() {
  const R = baseRig(), { torso, hips, B } = R;
  const head = B(torso, [0, 5.45, 0.35]);
  const L = limbBones(R, 4.0);
  const tRest = [-0.25, -0.12, -0.05, 0.04, 0.08, 0.12, 0.18, 0.28, 0.4];
  const tR = [1.25, 1.12, 1.0, 0.9, 0.78, 0.66, 0.55, 0.44, 0.34, 0.24], tLen = 1.25;
  const tail = tailBones(R, [0, 0.9, -1.95], 9, tLen, tRest);

  const furC = new THREE.Color(0x676c75), bellyC = new THREE.Color(0xaeb2b9), lightC = new THREE.Color(0x9ea3ac);
  if (!geoCache.cat) {
    const b = new Blob();
    b.ellipsoid(torso, [0, 2.35, -0.05], [2.75, 3.15, 2.6], { k: 0 });
    b.ellipsoid(torso, [0, 1.9, 1.12], [2.2, 2.6, 1.72], { k: 0.6, tag: 'belly' });
    b.ellipsoid(hips, [0, 0.25, -0.5], [2.45, 1.55, 2.2], { k: 0.8 });
    b.ellipsoid(head, [0, 0, 0], [2.1, 1.82, 1.9], { k: 0.9 });
    for (const s of [1, -1]) {
      b.ellipsoid(head, [s * 1.2, -0.45, 0.5], [1.15, 0.95, 1.1], { k: 0.5 });
      b.ellipsoid(head, [s * 0.36, -0.55, 1.5], [0.52, 0.4, 0.42], { k: 0.2, tag: 'light' });
      b.cone(head, [s * 1.0, 1.0, -0.15], [s * 1.4, 2.3, -0.25], 0.82, 0.2, { k: 0.3 });
    }
    b.ellipsoid(head, [0, -0.95, 1.38], [0.45, 0.28, 0.36], { k: 0.2, tag: 'light' });
    limbPrims(b, L);
    tail.forEach((seg, i) => b.cone(seg, [0, 0, 0], [0, 0, -tLen], tR[i], tR[i + 1], { k: i === 0 ? 0.8 : 0.55 }));
    blobCache.cat = { b, bones: R.bones };
    geoCache.cat = bodyMeshes.cat ? b.fromMesh(bodyMeshes.cat, R.bones, { base: furC, tags: { belly: bellyC, light: lightC } }) : b.build(R.bones, { base: furC, tags: { belly: bellyC, light: lightC } });
  }
  const skinMat = furMaterial(getFurTex(), { vertexColors: true, sheen: 0xb8bfcc });
  const rigidFur = furMaterial(getFurTex(), { color: furC, sheen: 0xb8bfcc });
  bindSkin(R, geoCache.cat, skinMat);

  const claw = new THREE.MeshStandardMaterial({ color: 0xe9e1cd, roughness: 0.3 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xc98e90, roughness: 0.55 });
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0xf0ac1c, emissive: 0xf0a010, emissiveIntensity: 0.2, roughness: 0.08, clearcoat: 1 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x4a1010, roughness: 0.6, emissive: 0xff5a10, emissiveIntensity: 0 });
  const whiskMat = new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4 });
  const spineMat = new THREE.MeshPhysicalMaterial({ color: 0x566c8e, roughness: 0.32, metalness: 0.1, clearcoat: 0.6, flatShading: true, emissive: 0x3fa6ff, emissiveIntensity: 0 });

  for (const s of [1, -1]) {
    const a = new THREE.Vector3(s * 1.0, 1.0, -0.15), bb = new THREE.Vector3(s * 1.4, 2.3, -0.25);
    const m = M(new THREE.ConeGeometry(0.42, 1.05, 16), pink, head); m.position.copy(a).lerp(bb, 0.45).add(new THREE.Vector3(-s * 0.02, -0.05, 0.42));
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), bb.clone().sub(a).normalize()); m.scale.set(1, 1, 0.3);
  }
  eyes(head, rigidFur, eyeMat, 0.76, 0.2, 1.6, 0.46);
  M(SPH_LO, pink, head, [0, -0.24, 1.93], [0, 0, 0], [0.22, 0.14, 0.12]);
  const mouth = M(SPH_LO, mouthMat, head, [0, -0.86, 1.7], [0, 0, 0], [0.42, 0.05, 0.26]);
  whiskers(head, whiskMat, 1.1, -0.52, 1.55);
  const firePt = G(head, [0, -0.75, 2.2]);
  limbClaws(L, claw);
  // spines
  const cg = crystalGeo();
  const addSpine = (parent, pos, nrm, s) => { const m = M(cg, spineMat, parent, [pos.x, pos.y, pos.z]); m.scale.setScalar(s); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm); };
  const rows = [[0, 10, 0.45, 2.35, 1.0], [1.15, 7, 0.7, 2.15, 0.72], [-1.15, 7, 0.7, 2.15, 0.72]];
  for (const [xo, n, a0, a1, sc] of rows) {
    const k = Math.sqrt(Math.max(0.05, 1 - (xo / 2.75) ** 2));
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1), phi = a0 + (a1 - a0) * f;
      const y = 2.35 + 3.15 * Math.cos(phi) * k, z = -0.05 - 2.6 * Math.sin(phi) * k;
      const nrm = new THREE.Vector3(xo / 2.75 ** 2 * 1.6, (y - 2.35) / 3.15 ** 2, z / 2.6 ** 2).normalize(); nrm.z -= 0.25; nrm.normalize();
      addSpine(torso, new THREE.Vector3(xo, y, z).addScaledVector(nrm, -0.2), nrm, sc * (0.75 + Math.sin(f * Math.PI) * 0.75));
    }
  }
  tail.forEach((seg, i) => {
    if (i > 7) return;
    const r = tR[i];
    addSpine(seg, new THREE.Vector3(0, r * 0.8, -0.6), new THREE.Vector3(0, 1, -0.35).normalize(), 0.95 - i * 0.09);
    if (i < 5) for (const s of [1, -1]) addSpine(seg, new THREE.Vector3(s * r * 0.58, r * 0.55, -0.5), new THREE.Vector3(s * 0.7, 0.8, -0.3).normalize(), 0.55 - i * 0.06);
  });
  return {
    ...R, kind: 'cat',
    j: { hips, torso, head, heads: [head], ...L, tail, tailRest: tRest, wingL: null, wingR: null, mouths: [mouth], firePts: [firePt] },
    chargeMats: [spineMat], mouthMat, eyeMat,
  };
}

// ================================================================ Mousedorah
function makeWing(parent, side, mat, boneMat) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(0.5, 2.4); s.quadraticCurveTo(1.3, 3.3, 2.2, 3.45); s.lineTo(3.9, 3.1);
  s.quadraticCurveTo(3.05, 2.05, 3.35, 0.75);
  s.quadraticCurveTo(2.45, 1.45, 1.95, 0.5);
  s.quadraticCurveTo(1.25, 0.95, 0.75, -0.3);
  s.quadraticCurveTo(0.45, 0.3, 0, 0);
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3, curveSegments: 16 });
  geo.translate(0, 0, -0.04);
  const pivot = G(parent, [side * 1.05, 4.55, -1.75]);
  const w = G(pivot); w.scale.x = side;
  M(geo, mat, w).scale.set(1.15, 1.15, 1);
  const bone = (x, y) => { const len = Math.hypot(x, y) * 1.15; const b = M(new THREE.CylinderGeometry(0.06, 0.11, len, 8), boneMat, w, [x * 0.575, y * 0.575, 0.08]); b.rotation.z = Math.atan2(-x, y); };
  bone(0.5, 2.4); bone(3.9, 3.1); bone(3.35, 0.75); bone(1.95, 0.5);
  M(SPH_LO, boneMat, w, [0, 0, 0.06], [0, 0, 0], [0.28, 0.28, 0.2]);
  return pivot;
}
export function buildMouse() {
  const R = baseRig(), { torso, hips, B } = R;
  const headRig = B(torso, [0, 5.25, 0.3]);
  const HS = [[[0, 0.4, 0.05], 0, 1], [[1.95, -0.55, 0.1], 0.38, 0.76], [[-1.95, -0.55, 0.1], -0.38, 0.76]];
  const heads = HS.map(([p, ry]) => B(headRig, p, [0, ry, 0]));
  const L = limbBones(R, 3.9);
  const tRest = [-0.25, -0.12, -0.05, 0.03, 0.07, 0.1, 0.14, 0.2, 0.3, 0.42];
  const tR = [1.08, 0.97, 0.88, 0.79, 0.7, 0.62, 0.54, 0.46, 0.38, 0.3, 0.2], tLen = 1.15;
  const tail = tailBones(R, [0, 0.8, -2.0], 10, tLen, tRest);

  const furC = new THREE.Color(0x86634e), bellyC = new THREE.Color(0xd6c3a5), lightC = new THREE.Color(0xa58670), pinkC = new THREE.Color(0xd8a096);
  if (!geoCache.mouse) {
    const b = new Blob();
    b.ellipsoid(torso, [0, 2.35, -0.05], [2.8, 3.1, 2.65], { k: 0 });
    b.ellipsoid(torso, [0, 1.9, 1.15], [2.25, 2.65, 1.72], { k: 0.6, tag: 'belly' });
    b.ellipsoid(hips, [0, 0.25, -0.5], [2.5, 1.55, 2.25], { k: 0.8 });
    heads.forEach((h, i) => {
      const s = HS[i][2];
      b.ellipsoid(h, [0, 0, 0], [1.75 * s, 1.6 * s, 1.62 * s], { k: 0.75 });
      for (const k of [1, -1]) {
        b.ellipsoid(h, [k * 0.95 * s, -0.45 * s, 0.55 * s], [0.95 * s, 0.85 * s, 0.95 * s], { k: 0.45 });
        b.ellipsoid(h, [k * 1.12 * s, 1.32 * s, -0.25 * s], [0.98 * s, 0.98 * s, 0.3 * s], { k: 0.25, rot: [0, 0, -k * 0.3] });
      }
      b.ellipsoid(h, [0, -0.45 * s, 1.15 * s], [0.86 * s, 0.62 * s, 0.72 * s], { k: 0.3, tag: 'light' });
    });
    limbPrims(b, L);
    tail.forEach((seg, i) => b.cone(seg, [0, 0, 0], [0, 0, -tLen], tR[i], tR[i + 1], { k: i === 0 ? 0.7 : 0.5, tag: i === 0 ? undefined : 'tail', ring: i * 1.0 }));
    blobCache.mouse = { b, bones: R.bones };
    const opts = { base: furC, tags: { belly: bellyC, light: lightC, tail: pinkC } };
    geoCache.mouse = bodyMeshes.mouse ? b.fromMesh(bodyMeshes.mouse, R.bones, opts) : b.build(R.bones, opts);
  }
  const skinMat = furMaterial(getFurTex(), { vertexColors: true, sheen: 0xe0bfa4 });
  const rigidFur = furMaterial(getFurTex(), { color: furC, sheen: 0xe0bfa4 });
  bindSkin(R, geoCache.mouse, skinMat);

  const claw = new THREE.MeshStandardMaterial({ color: 0xece2c9, roughness: 0.3 });
  const pink = new THREE.MeshStandardMaterial({ color: 0xdc9c9a, roughness: 0.5 });
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: 0xf2b42a, emissive: 0xf2a010, emissiveIntensity: 0.2, roughness: 0.08, clearcoat: 1 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x4a1010, roughness: 0.6, emissive: 0xffa020, emissiveIntensity: 0 });
  const whiskMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 });
  const toothMat = new THREE.MeshPhysicalMaterial({ color: 0xf6eedb, roughness: 0.25, clearcoat: 0.5 });
  const wingMat = new THREE.MeshPhysicalMaterial({ color: 0xc8925a, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xffd39a), side: THREE.DoubleSide, emissive: 0xffa030, emissiveIntensity: 0 });
  const boneMat = new THREE.MeshStandardMaterial({ color: 0xaa7840, roughness: 0.55 });
  const studMat = new THREE.MeshPhysicalMaterial({ color: 0xbb975c, roughness: 0.4, clearcoat: 0.4, flatShading: true, emissive: 0xffb030, emissiveIntensity: 0 });

  const mouths = [], firePts = [];
  heads.forEach((h, i) => {
    const s = HS[i][2], S = (a) => a.map((v) => v * s);
    for (const k of [1, -1]) M(SPH, pink, h, S([k * 1.13, 1.32, -0.08]), [0, 0, -k * 0.3], S([0.68, 0.68, 0.12]));
    eyes(h, rigidFur, eyeMat, 0.62 * s, 0.28 * s, 1.36 * s, 0.35 * s);
    M(SPH_LO, pink, h, S([0, -0.18, 1.84]), [0, 0, 0], S([0.2, 0.15, 0.15]));
    for (const k of [1, -1]) M(new THREE.BoxGeometry(0.17, 0.36, 0.08, 1, 1, 1), toothMat, h, S([k * 0.1, -0.98, 1.6]), [0.12, 0, 0], [s, s, s]);
    mouths.push(M(SPH_LO, mouthMat, h, S([0, -0.82, 1.58]), [0, 0, 0], S([0.4, 0.05, 0.25])));
    whiskers(h, whiskMat, 0.95 * s, -0.42 * s, 1.5 * s, 0.85 * s);
    firePts.push(G(h, S([0, -0.75, 2.1])));
  });
  limbClaws(L, claw);
  const wingL = makeWing(torso, 1, wingMat, boneMat), wingR = makeWing(torso, -1, wingMat, boneMat);
  const oct = new THREE.OctahedronGeometry(0.5);
  for (let i = 0; i < 5; i++) {
    const phi = 1.05 + i * 0.27, y = 2.35 + 3.1 * Math.cos(phi), z = -0.05 - 2.65 * Math.sin(phi);
    const m = M(oct, studMat, torso, [0, y, z - 0.02], [0, 0, 0], [1, 1.35, 1]); m.rotation.x = -phi + Math.PI / 2;
  }
  for (let i = 0; i < 3; i++) M(oct, studMat, tail[i], [0, tR[i] * 0.85, -0.55], [0.4, 0, 0], [0.8 - i * 0.15, 1.1 - i * 0.2, 0.8 - i * 0.15]);
  return {
    ...R, kind: 'mouse',
    j: { hips, torso, head: headRig, heads, ...L, tail, tailRest: tRest, wingL, wingR, mouths, firePts },
    chargeMats: [studMat, wingMat], mouthMat, eyeMat,
  };
}

// export the prepared SDF primitives (rest pose, model space) for the Blender body builder
export function dumpBlob(kind) {
  const { b } = blobCache[kind]; b.prepare();
  const tag = (t) => t || null, v = (x) => x ? [x.x, x.y, x.z] : null;
  return JSON.stringify({ kind, prims: b.prims.map((p) => ({ type: p.type, k: p.k, tag: tag(p.opt.tag),
    c: v(p.c), r: v(p.r), inv: p.inv ? [p.inv[0], p.inv[1], p.inv[2], p.inv[4], p.inv[5], p.inv[6], p.inv[8], p.inv[9], p.inv[10]] : null,
    a: v(p.a), b: v(p.b), r1: p.r1 ?? null, r2: p.r2 ?? null })) });
}
// load precomputed body meshes (binary: int32 nv, int32 ni, float32 pos[nv*3], uint32 idx[ni])
export async function preloadBodies() {
  for (const kind of ['cat', 'mouse']) {
    try {
      const r = await fetch(`assets/${kind}_body.bin`); if (!r.ok) continue;
      const buf = await r.arrayBuffer(), h = new Int32Array(buf, 0, 2);
      bodyMeshes[kind] = { pos: new Float32Array(buf, 8, h[0] * 3), idx: new Uint32Array(buf, 8 + h[0] * 12, h[1]) };
    } catch (e) { /* fall back to runtime surface nets */ }
  }
}
// ================================================================ characters exported from MODEL/角色/Release (blender/char_export.py)
// catzilla.bin = CatZilla_v26_LightCoat (morphs: roar, hit), rodora.bin = King_Rodora_v17_Roar_Hit (morphs: hit, mouthC/L/R)
export const catZilla = { d: null, tex: null };
export const rodora = { d: null, tex: null };
async function loadChar(name, slot) {
  try {
    const r = await fetch(`assets/${name}.bin`); if (!r.ok) return;
    const buf = await r.arrayBuffer(), hl = new Uint32Array(buf, 0, 1)[0];
    const hdr = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, hl))), base = 4 + hl;
    const get = (n, T) => { const e = hdr.buffers[n]; return e ? new T(buf, base + e[0], e[1] / T.BYTES_PER_ELEMENT) : null; };
    slot.d = { hdr, pos: get('pos', Float32Array), nrm: get('nrm', Float32Array), uv: get('uv', Float32Array), tint: get('tint', Float32Array),
      morph: Object.fromEntries((hdr.morphs || []).map((m) => [m, get('d_' + m, Float32Array)])),
      si: get('skinIndex', Uint16Array), sw: get('skinWeight', Float32Array), idx: get('index', Uint32Array) };
    if (!hdr.morphs) slot.d.morph = { roar: get('droar', Float32Array), exp: get('dexp', Float32Array) };   // old catzilla.bin
    const t = await new THREE.TextureLoader().loadAsync(`assets/${name}_alb.png`);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; slot.tex = t;
  } catch (e) { console.warn(name + ' model not loaded', e); slot.d = null; }
}
export async function preloadCatZilla() { await Promise.all([loadChar('catzilla', catZilla), loadChar('rodora', rodora)]); }

// skinned geometry (cached) with game bone indices + named morph targets; hair cards get a per-vertex tint
function charGeometry(key, D, remap) {
  if (geoCache[key]) return geoCache[key];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(D.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(D.nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(D.uv, 2));
  if (D.tint) { const c = new Float32Array(D.tint.length * 3); for (let i = 0; i < D.tint.length; i++) c[i * 3] = c[i * 3 + 1] = c[i * 3 + 2] = D.tint[i]; g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
  const si = new Uint16Array(D.si.length); for (let i = 0; i < si.length; i++) si[i] = remap[D.si[i]];
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(D.sw, 4));
  const names = Object.keys(D.morph).filter((m) => D.morph[m]);
  g.morphAttributes.position = names.map((m) => new THREE.BufferAttribute(D.morph[m], 3));
  g.morphTargetsRelative = true;
  g.userData.morphIndex = Object.fromEntries(names.map((m, i) => [m, i]));
  g.setIndex(new THREE.BufferAttribute(D.idx, 1));
  for (const [start, count, m] of D.hdr.groups) g.addGroup(start, count, m);
  g.computeBoundingSphere();
  return (geoCache[key] = g);
}
// ---- fur rim light (Fresnel): a soft glow along the silhouette, tinted by the fur colour, so the monsters
//      read against a dark city at night. Shared uniforms; setRimForTime() follows the time of day.
export const RIM = { color: { value: new THREE.Color(0xdfe8ff) }, strength: { value: 0.35 }, power: { value: 2.6 }, fill: { value: 0 } };
// [rim colour, rim strength, rim tightness, fill]: fill lifts the model's own colour a little so it is not a black cut-out at night
const RIM_TIMES = { day: [0xfff1dc, 0.16, 3.4, 0], dusk: [0xffc890, 0.28, 3.4, 0.04], night: [0xb4d0ff, 0.26, 4.0, 0.16] };
export function setRimForTime(name) {
  const t = RIM_TIMES[name] || RIM_TIMES.day; RIM.color.value.set(t[0]); RIM.strength.value = t[1]; RIM.power.value = t[2]; RIM.fill.value = t[3];
}
function addRim(mat, k = 1, fillK = 1) {   // fillK: per-model night self-lift (light-furred Rodora needs less)
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey();
  mat.userData.hitFlash = { value: 0 }; mat.userData.burn = { value: new THREE.Color(0, 0, 0) };
  mat.onBeforeCompile = (sh, r) => {
    prev.call(mat, sh, r);
    sh.uniforms.uHitFlash = mat.userData.hitFlash; sh.uniforms.uBurn = mat.userData.burn;
    sh.uniforms.uRimCol = RIM.color; sh.uniforms.uRimStr = RIM.strength; sh.uniforms.uRimPow = RIM.power; sh.uniforms.uRimFill = RIM.fill;
    sh.fragmentShader = 'uniform float uHitFlash; uniform vec3 uBurn; uniform vec3 uRimCol; uniform float uRimStr; uniform float uRimPow; uniform float uRimFill;\n' + sh.fragmentShader.replace('#include <lights_fragment_begin>', `
      {
        float rimF = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), uRimPow);
        vec3 furTint = mix(vec3(1.0), diffuseColor.rgb * 2.4 + 0.12, 0.75);              // fur-coloured, not a flat white outline
        totalEmissiveRadiance += uRimCol * furTint * rimF * uRimStr * ${k.toFixed(2)};
        totalEmissiveRadiance += diffuseColor.rgb * uRimFill * ${(k * fillK).toFixed(2)};          // soft self-lift (night)
        totalEmissiveRadiance += vec3(1.0, 0.92, 0.8) * uHitFlash * (0.9 + 1.6 * rimF);          // hit flash
        totalEmissiveRadiance += uBurn * (0.06 + 1.1 * rimF * rimF);                                     // on fire
      }
      #include <lights_fragment_begin>`);
  };
  mat.customProgramCacheKey = () => prevKey + '|rim' + k + '|' + fillK;
  return mat;
}
function hairMaterial(map) {
  return addRim(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }), 0.8);
}
function bindChar(R, geo, mats) {
  R.root.updateMatrixWorld(true);
  const body = new THREE.SkinnedMesh(geo, mats);
  body.castShadow = true; body.receiveShadow = true; body.frustumCulled = false;
  R.model.add(body); body.updateMatrixWorld(true); body.bind(new THREE.Skeleton(R.bones));
  const mi = geo.userData.morphIndex;
  body.setMorph = (name, v) => { const i = mi[name]; if (i !== undefined) body.morphTargetInfluences[i] = v; };
  return body;
}

function buildCatZilla() {
  const D = catZilla.d, J = D.hdr.joints;
  const R = baseRig(), { B, hips, torso } = R;
  const jp = (n) => new THREE.Vector3(...J[n]);
  const at = (parent, name, pname) => B(parent, jp(name).sub(jp(pname)).toArray());
  hips.position.copy(jp('Pelvis')); R.hipY = hips.position.y;
  torso.position.copy(jp('Spine').sub(jp('Pelvis')));
  const head = at(torso, 'Head', 'Spine');
  const jaw = at(head, 'Jaw', 'Head');
  const arm = (s) => { const sh = at(torso, 'UpperArm.' + s, 'Spine'); const el = at(sh, 'Forearm.' + s, 'UpperArm.' + s); const hand = at(el, 'Hand.' + s, 'Forearm.' + s); return { sh, el, hand }; };
  const leg = (s) => { const hp = at(hips, 'Thigh.' + s, 'Pelvis'); const kn = at(hp, 'Shin.' + s, 'Thigh.' + s); const foot = at(kn, 'Foot.' + s, 'Shin.' + s); return { hp, kn, foot }; };
  const L = { armL: arm('L'), armR: arm('R'), legL: leg('L'), legR: leg('R') };
  const tail = []; let prev = hips, pn = 'Pelvis';
  for (let i = 0; J['Tail.0' + i]; i++) { const b = at(prev, 'Tail.0' + i, pn); tail.push(b); prev = b; pn = 'Tail.0' + i; }
  const tRest = tail.map(() => 0);
  // blender bone -> game bone
  const map = { Root: hips, Pelvis: hips, Spine: torso, Chest: torso, Head: head, 'Eye.L': head, 'Eye.R': head, BreathSocket: head, Jaw: jaw };
  for (const s of ['L', 'R']) { const a = L['arm' + s], l = L['leg' + s]; Object.assign(map, { ['UpperArm.' + s]: a.sh, ['Forearm.' + s]: a.el, ['Hand.' + s]: a.hand, ['Thigh.' + s]: l.hp, ['Shin.' + s]: l.kn, ['Foot.' + s]: l.foot }); }
  tail.forEach((b, i) => { map['Tail.0' + i] = b; });
  const remap = D.hdr.bones.map((n) => R.bones.indexOf(map[n] || hips));
  const geo = charGeometry('catzilla', D, remap);
  const map0 = catZilla.tex;
  const bodyMat = new THREE.MeshPhysicalMaterial({ map: map0, roughness: 0.86, sheen: 0.7, sheenColor: new THREE.Color(0x8d939e), sheenRoughness: 0.45 });
  const spineMat = new THREE.MeshPhysicalMaterial({ map: map0, roughness: 0.32, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.25, emissive: 0x2a78d0, emissiveIntensity: 0 });
  spineMat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance *= 0.35 + 0.65 * smoothstep(0.02, 0.12, diffuseColor.b);'); };
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: map0, roughness: 0.08, clearcoat: 1, emissive: 0xf0a010, emissiveIntensity: 0.15 });
  const mouthMat = new THREE.MeshStandardMaterial({ map: map0, roughness: 0.55, emissive: 0xff5a10, emissiveIntensity: 0 });
  addRim(bodyMat); addRim(spineMat, 0.7);
  const body = bindChar(R, geo, [bodyMat, spineMat, eyeMat, mouthMat, hairMaterial(map0)]);
  const firePt = G(head, jp('BreathSocket').sub(jp('Head')).add(new THREE.Vector3(0, -0.15, 0.5)).toArray());
  const old = !D.hdr.morphs;
  return {
    ...R, kind: 'cat', body,
    setMouth(v) {
      const a = v * 0.72; jaw.rotation.x = a;
      body.setMorph('roar', Math.min(1, a / 0.75)); if (old) body.setMorph('exp', Math.min(1, a / 0.55));
    },
    setPain(v) { body.setMorph('hit', v); },
    j: { hips, torso, head, jaw, heads: [head], ...L, tail, tailRest: tRest, wingL: null, wingR: null, mouths: [], firePts: [firePt] },
    chargeMats: [spineMat], mouthMat, eyeMat,
  };
}

function buildRodora() {
  const D = rodora.d, J = D.hdr.joints;
  const R = baseRig(), { B, hips, torso } = R;
  const jp = (n) => new THREE.Vector3(...J[n]);
  const rel = (parent, name, pname) => B(parent, jp(name).sub(jp(pname)).toArray());
  hips.position.copy(jp('Body')); R.hipY = hips.position.y;
  const headRig = rel(torso, 'Head.C', 'Body');
  const hC = B(headRig), hR = rel(headRig, 'Head.R', 'Head.C'), hL = rel(headRig, 'Head.L', 'Head.C');   // blender .R is game +x
  const heads = [hC, hR, hL], hn = { C: hC, R: hR, L: hL };
  // blender "*.1" = +x = game left side (fighter armL / legL)
  const arm = (s) => { const sh = rel(torso, 'Arm.' + s, 'Body'); const el = rel(sh, 'Forearm.' + s, 'Arm.' + s); const hand = rel(el, 'Hand.' + s, 'Forearm.' + s); return { sh, el, hand }; };
  const leg = (s) => {
    const f = J['Foot.' + s] ? jp('Foot.' + s) : new THREE.Vector3(Number(s) * 1.4, 1, 0.4);
    const hp = B(hips, [f.x - hips.position.x, f.y + 1.2 - hips.position.y, f.z - hips.position.z]);
    const kn = B(hp, [0, -0.6, 0]); const foot = B(kn, [0, -0.6, 0]); return { hp, kn, foot };
  };
  const L = { armL: arm('1'), armR: arm('-1'), legL: leg('1'), legR: leg('-1') };
  const chain = (s) => { const out = []; let prev = hips, pn = 'Body'; for (let i = 0; J[`Tail.${s}.${i}`]; i++) { const b = rel(prev, `Tail.${s}.${i}`, pn); out.push(b); prev = b; pn = `Tail.${s}.${i}`; } return out; };
  const tailA = chain('1'), tailB = chain('-1');
  const wingA = rel(torso, 'Wing.1', 'Body'), wingB = rel(torso, 'Wing.-1', 'Body');
  const map = { Body: torso, 'Wing.1': wingA, 'Wing.-1': wingB, 'Foot.1': L.legL.foot, 'Foot.-1': L.legR.foot };
  for (const s of ['1', '-1']) { const a = L[s === '1' ? 'armL' : 'armR']; Object.assign(map, { ['Arm.' + s]: a.sh, ['Forearm.' + s]: a.el, ['Hand.' + s]: a.hand }); }
  for (const k of ['C', 'L', 'R']) for (const n of [`Head.${k}`, `Eye.${k}-1`, `Eye.${k}1`, `Jaw hinge.${k}`, `Jaw.${k}`]) map[n] = hn[k];
  tailA.forEach((b, i) => { map[`Tail.1.${i}`] = b; }); tailB.forEach((b, i) => { map[`Tail.-1.${i}`] = b; });
  const remap = D.hdr.bones.map((n) => R.bones.indexOf(map[n] || torso));
  const geo = charGeometry('rodora', D, remap);
  const map0 = rodora.tex;
  const bodyMat = new THREE.MeshPhysicalMaterial({ map: map0, roughness: 0.85, sheen: 0.8, sheenColor: new THREE.Color(0xe0bfa4), sheenRoughness: 0.5 });
  const wingMat = new THREE.MeshPhysicalMaterial({ map: map0, roughness: 0.5, sheen: 0.6, sheenColor: new THREE.Color(0xffd39a), side: THREE.DoubleSide, emissive: 0xffa030, emissiveIntensity: 0 });
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: map0, roughness: 0.08, clearcoat: 1, emissive: 0xf2a010, emissiveIntensity: 0.15 });
  const mouthMat = new THREE.MeshStandardMaterial({ map: map0, roughness: 0.55, emissive: 0xffa020, emissiveIntensity: 0 });
  addRim(bodyMat, 0.75, 0.35); addRim(wingMat, 0.5, 0.35);
  const body = bindChar(R, geo, [bodyMat, wingMat, eyeMat, mouthMat, hairMaterial(map0)]);
  const firePts = heads.map((h, i) => { const k = ['C', 'R', 'L'][i]; return G(h, jp(`Jaw.${k}`).sub(jp(`Head.${k}`)).add(new THREE.Vector3(0, 0.1, 0.7)).toArray()); });
  return {
    ...R, kind: 'mouse', body,
    setMouth(v) { body.setMorph('mouthC', v); body.setMorph('mouthL', Math.min(1, v * 1.1)); body.setMorph('mouthR', Math.min(1, v * 0.9)); },
    setPain(v) { body.setMorph('hit', v); },
    afterPose(c, t) {
      // second tail mirrors the first; wings flap about the body's forward axis
      tailB.forEach((b, i) => { const a = tailA[i]; if (a) { b.rotation.x = a.rotation.x; b.rotation.y = -a.rotation.y; } });
      wingA.rotation.set(0, 0, -c.wing * 0.55); wingB.rotation.set(0, 0, c.wing * 0.55);
    },
    j: { hips, torso, head: headRig, heads, ...L, tail: tailA, tailRest: tailA.map(() => 0), wingL: wingA, wingR: wingB, mouths: [], firePts },
    chargeMats: [wingMat], mouthMat, eyeMat,
  };
}
export function buildRig(kind) {
  if (kind === 'cat') return catZilla.d ? buildCatZilla() : buildCat();
  return rodora.d ? buildRodora() : buildMouse();
}

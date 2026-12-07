// 樹林：由航照找出的樹林區（blender/yangmei_forest.py → forest.bin.gz），高密度撒樹
// 做法跟一般開放世界遊戲一樣：大量「面向鏡頭的樹冠公告板」（每棵 2 個三角形）+ 在 shader 裡做球形打光，
// 依 250 m 分塊（看不到的整塊不畫），遠處自動減半密度、加大樹冠；建築上的點用高度場濾掉。
import * as THREE from 'three';
import { AO } from './citystream.js';

async function fetchGz(url) {
  const buf = await (await fetch(url)).arrayBuffer();
  const u = new Uint8Array(buf, 0, 2);
  if (u[0] !== 0x1f || u[1] !== 0x8b) return buf;
  return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

const VERT = `
attribute vec3 iPos; attribute float iS; attribute vec3 iCol;
varying vec2 vUv; varying vec3 vCol; varying vec3 vRight; varying vec3 vFwd; varying vec3 vW; varying float vSeed;
uniform mat4 shadowMat; uniform vec3 sunDirW; varying vec4 vSC; varying float vDist; varying vec3 vUp; varying float vTile; varying float vTop;
#include <fog_pars_vertex>
void main() {
  vec3 toCam = cameraPosition - iPos; float d = length(toCam.xz);
  float h_ = fract(sin(dot(iPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
  float sc = iS * 1.15 * mix(1.0, 1.45, smoothstep(450.0, 800.0, d));              // 遠處：樹冠放大補覆蓋率
  if (d > 2300.0 || (d > 600.0 && h_ < 0.5) || (d > 1300.0 && h_ < 0.7)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }   // 遠處減半
  // 完全面向鏡頭（球形公告板）：繞樹冠中心轉，俯視時是圓形樹冠，不會像只繞垂直軸轉那樣變成放射狀的長條
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 fwd = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec3 wp = iPos + vec3(0.0, 0.58 * 2.5 * sc, 0.0) + right * (position.x * sc) + up * ((position.y - 0.58) * 2.5 * sc);
  vUv = position.xy; vCol = iCol; vRight = right; vFwd = fwd; vUp = up; vW = wp; vSeed = h_; vDist = d;
  float tile_ = floor(fract(h_ * 7.31) * 8.0);                                // 圖集 8 格：2 棵照片樹 × 4 個方向，隨機取
  vTile = tile_;
  vTop = smoothstep(0.6, 0.88, normalize(cameraPosition - (iPos + vec3(0.0, 1.45 * sc, 0.0))).y);   // 越往下看越用俯視圖
  vSC = shadowMat * vec4(wp + normalize(sunDirW) * sc * 1.3, 1.0);           // 往太陽推出自己的樹冠，避免自己遮自己
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FRAG = `
uniform vec3 sunDirW, sunCol, ambSky, ambGnd; uniform sampler2D cloudTex; uniform vec2 cloudOff; uniform float cloudShadow;
varying vec2 vUv; varying vec3 vCol; varying vec3 vRight; varying vec3 vFwd; varying vec3 vW; varying float vSeed;
uniform sampler2D shadowTex; uniform float shadowOn; varying vec4 vSC; varying float vDist; varying vec3 vUp; varying float vTile; varying float vTop;
uniform sampler2D treeAlb, treeNrm; uniform vec3 treeGain; uniform float ambK; uniform vec3 ambTint;
#include <packing>
#include <fog_pars_fragment>
void main() {
  // 圖集（Blender 拍的 impostor，blender/yangmei_tree_atlas.py）：8 欄＝4 種 × 2 變化；下半＝側視、上半＝俯視
  vec2 tu = vec2((vTile + vUv.x * 0.5 + 0.5) / 8.0, vUv.y * 0.5);
  vec4 al = texture2D(treeAlb, tu);
  if (vTop > 0.0) al = mix(al, texture2D(treeAlb, tu + vec2(0.0, 0.5)), vTop);
  if (al.a < 0.3) discard;                                                     // 先丟透明，再讀法線
  vec3 n3 = vec3(0.0, 0.3, 1.0);
  if (vDist < 300.0) {                                                          // 300 m 外不讀法線圖（太小看不出來）
    vec4 nm = texture2D(treeNrm, tu); if (vTop > 0.0) nm = mix(nm, texture2D(treeNrm, tu + vec2(0.0, 0.5)), vTop);
    n3 = mix(nm.xyz * 2.0 - 1.0, n3, smoothstep(200.0, 300.0, vDist));
  }
  vec3 Na = normalize(vRight * n3.x + vUp * n3.y + vFwd * max(n3.z, 0.05));
  // 樹冠當成一顆球打光：向陽面亮、背陽面與下緣暗 → 每棵樹都有自己的體積，林冠才有層次
  vec2 q = vec2(vUv.x, (vUv.y - 0.58) * 2.4); float qz = sqrt(max(1.0 - dot(q, q), 0.0));
  vec3 Ns = normalize(vRight * q.x + vUp * q.y + vFwd * (qz + 0.15));
  vec3 N = normalize(mix(Ns, Na, vDist < 300.0 ? 0.45 : 0.0));
  float cao = mix(0.5, 1.0, smoothstep(-1.0, 0.35, q.y)) * mix(0.72, 1.0, qz);   // 樹冠下緣、外緣的自遮蔽
  float lum = dot(al.rgb, vec3(0.2126, 0.7152, 0.0722));
  float leaf = smoothstep(0.95, 1.2, al.g / max(al.r, 1e-3));                   // 葉子 vs 樹幹（樹幹偏紅褐，不染航照色）
  // 每棵樹自己的色相與明暗：深綠、偏藍綠（樟樹、榕樹）、少數黃綠（相思樹、新葉）；整體往藍綠修（照片葉偏黃）
  float hv = fract(vSeed * 91.37), bv = fract(vSeed * 53.11);
  vec3 var3 = mix(vec3(0.86, 1.0, 1.1), vec3(1.1, 1.0, 0.86), hv);   // 每棵樹的色相小偏移（以航照色為中心）
  vec3 tint = pow(vCol, vec3(2.2)) * treeGain * var3 * mix(0.7, 1.3, bv);
  vec3 base = mix(al.rgb * 0.7, tint * (lum / 0.214) * mix(vec3(1.0), al.rgb / max(lum, 1e-3) * 0.6, 0.08), leaf);   // 航照決定底色，貼圖給明暗與葉叢
  float sh = 1.0;
  if (cloudShadow > 0.0 && sunDirW.y > 0.05) { vec2 cp = vW.xz + sunDirW.xz / sunDirW.y * (1200.0 - vW.y) + cloudOff; sh = 1.0 - smoothstep(0.45, 0.75, texture2D(cloudTex, cp / 2600.0).r) * cloudShadow; }
  // 接收陰影（依距離 LOD）：250 m 內 4 點 PCF，250–400 m 淡出，再遠不取樣（也超出陰影圖範圍）
  if (shadowOn > 0.5 && vDist < 400.0) {
    vec3 sc = vSC.xyz / vSC.w;
    if (all(greaterThan(sc, vec3(0.0))) && all(lessThan(sc, vec3(1.0)))) {
      float t = 0.0; const float px = 1.0 / 2048.0;
      t += step(sc.z - 0.002, unpackRGBAToDepth(texture2D(shadowTex, sc.xy + vec2(-px, -px))));
      t += step(sc.z - 0.002, unpackRGBAToDepth(texture2D(shadowTex, sc.xy + vec2(px, -px))));
      t += step(sc.z - 0.002, unpackRGBAToDepth(texture2D(shadowTex, sc.xy + vec2(-px, px))));
      t += step(sc.z - 0.002, unpackRGBAToDepth(texture2D(shadowTex, sc.xy + vec2(px, px))));
      sh *= mix(t * 0.25, 1.0, smoothstep(250.0, 400.0, vDist));
    }
  }
  float ndl = dot(N, normalize(sunDirW));
  float back_ = max(-ndl, 0.0) * leaf;                                         // 背光：葉子透光（逆光時樹冠邊緣、薄處發亮）
  vec3 Ls = sunCol * (max(ndl, 0.0) * 0.9 + back_ * (0.3 + 0.35 * (1.0 - qz))) * sh * 0.3183;   // 太陽 ÷π（與建築 MeshStandard 相同）
  vec3 La = mix(ambGnd, ambSky, N.y * 0.5 + 0.5) * ambK * ambTint;                         // 環境光：建築的 envMap 不除 π → 這裡也不能全部除
  vec3 L = (Ls + La) * mix(1.0, cao, leaf) * 1.12;
  gl_FragColor = vec4(base * L, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export async function loadForest(city, scene, url) {
  const buf = await fetchGz(url), dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x31464d59) throw new Error('forest: bad file');
  const n = dv.getUint32(4, true), A = city.aoA, CH = 250;
  const chunks = new Map();
  for (let k = 0; k < n; k++) {
    const o = 8 + k * 12, x = dv.getFloat32(o, true), y = dv.getFloat32(o + 4, true);
    let gzv = null;
    if (A) {
      const c = Math.round((x - A.x0) / A.step), r = Math.round((A.y1 - y) / A.step);
      if (c < 0 || r < 0 || c >= A.nx || r >= A.ny) continue;
      const i = r * A.nx + c; gzv = A.gz[i];
      if (A.dsm && A.dsm[i] - gzv > 1.0) continue;                          // 在建築上 → 不種
    } else continue;
    const key = Math.floor(x / CH) * 10000 + Math.floor(y / CH);
    let ch = chunks.get(key); if (!ch) chunks.set(key, ch = { P: [], S: [], C: [] });
    ch.P.push(x, gzv - 0.3, -y); const hs_ = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;   // 大小差異：多數 0.8–1.25 倍，約 7% 是冒出林冠的大樹
    ch.S.push(dv.getUint8(o + 8) / 10 * (hs_ < 0.07 ? 1.55 : 0.8 + 0.45 * (hs_ / 0.93))); ch.C.push(dv.getUint8(o + 9), dv.getUint8(o + 10), dv.getUint8(o + 11));
  }
  const u = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { sunCol: { value: new THREE.Color(1, 1, 1) }, ambSky: { value: new THREE.Color(0.3, 0.35, 0.4) }, ambGnd: { value: new THREE.Color(0.15, 0.13, 0.1) }, shadowTex: { value: null }, shadowOn: { value: 0 } }]);
  u.shadowMat = { value: new THREE.Matrix4() };
  const tl = new THREE.TextureLoader();
  const [ta, tn] = await Promise.all([tl.loadAsync('assets/tex/trees_alb.png'), tl.loadAsync('assets/tex/trees_nrm.png')]);
  ta.colorSpace = THREE.SRGBColorSpace; tn.colorSpace = THREE.NoColorSpace; ta.anisotropy = tn.anisotropy = 4;
  u.treeAlb = { value: ta }; u.treeNrm = { value: tn }; u.treeGain = { value: new THREE.Vector3(0.78, 1.12, 1.45) }; u.ambK = { value: 1.5 }; u.ambTint = { value: new THREE.Vector3(1.0, 0.95, 0.72) };   // 抵銷暖色太陽，讓樹冠接近航照的青綠
  Object.assign(u, { sunDirW: AO.sunDirW, cloudTex: AO.cloudTex, cloudOff: AO.cloudOff, cloudShadow: AO.cloudShadow });
  const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, fog: true, side: THREE.DoubleSide });
  const quad = new THREE.BufferGeometry();
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); quad.setIndex([0, 1, 2, 0, 2, 3]);
  // 陰影：跟遊戲一樣只有近處（太陽陰影圖涵蓋的 ±220 m）投影；陰影 pass 裡公告板改成「面向太陽」，遠處整塊不進陰影圖
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { sunDirW: AO.sunDirW, treeAlb: u.treeAlb });
    sh.vertexShader = 'attribute vec3 iPos; attribute float iS; uniform vec3 sunDirW; varying vec2 vUv2; varying float vTile2;\n' + sh.vertexShader.replace('#include <project_vertex>', `
      float h_ = fract(sin(dot(iPos.xz, vec2(12.9898, 78.233))) * 43758.5453);
      float tile_ = floor(fract(h_ * 7.31) * 8.0);                                // 圖集 8 格：2 棵照片樹 × 4 個方向，隨機取
      vTile2 = tile_;
      vec3 fwd = normalize(vec3(sunDirW.x, 0.0, sunDirW.z) + vec3(1e-4, 0.0, 0.0));
      vec3 right = vec3(fwd.z, 0.0, -fwd.x);
      vec3 wp = iPos + right * (position.x * iS * 1.15) + vec3(0.0, position.y * iS * 2.875, 0.0);
      vUv2 = position.xy;
      vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
      gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = 'uniform sampler2D treeAlb; varying vec2 vUv2; varying float vTile2;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `
      if (texture2D(treeAlb, vec2((vTile2 + vUv2.x * 0.5 + 0.5) / 8.0, vUv2.y * 0.5)).a < 0.3) discard;
      #include <clipping_planes_fragment>`);
  };
  const group = new THREE.Group(); group.name = 'forest'; let total = 0;
  const makeMesh = (ch) => {
    const m = ch.S.length;
    const g = new THREE.InstancedBufferGeometry(); g.index = quad.index; g.setAttribute('position', quad.attributes.position);
    g.setAttribute('iPos', new THREE.InstancedBufferAttribute(new Float32Array(ch.P), 3));
    g.setAttribute('iS', new THREE.InstancedBufferAttribute(new Float32Array(ch.S), 1));
    g.setAttribute('iCol', new THREE.InstancedBufferAttribute(new Uint8Array(ch.C), 3, true));
    g.instanceCount = m;
    const bb = new THREE.Box3(); for (let i = 0; i < ch.P.length; i += 3) bb.expandByPoint(new THREE.Vector3(ch.P[i], ch.P[i + 1], ch.P[i + 2]));
    bb.max.y += 16; bb.min.x -= 6; bb.max.x += 6; bb.min.z -= 6; bb.max.z += 6;
    g.boundingBox = bb; g.boundingSphere = bb.getBoundingSphere(new THREE.Sphere());
    const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = true; mesh.matrixAutoUpdate = false;
    mesh.castShadow = true; mesh.customDepthMaterial = depth;
    group.add(mesh); return mesh;
  };
  for (const ch of chunks.values()) { makeMesh(ch); total += ch.S.length; }
  scene.add(group);
  // 街道 / 公園的樹（區塊串流的樹點）也用同一套照片樹公告板；回傳的 mesh 由呼叫端在卸載時 remove
  const addTrees = (P, S, C) => { const mesh = makeMesh({ P, S, C }); mesh.userData.forest = true; return mesh; };
  return { group, uniforms: u, count: total, addTrees };
}

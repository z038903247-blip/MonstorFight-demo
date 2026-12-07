// 楊梅城市串流：250 m 區塊、三層 LOD、地形高度圖、樹 instancing。
// 資料由 blender/yangmei_export.py + yangmei_export_tex.py 產生（assets/city/yangmei/）。
// 座標：1 單位 = 1 m；three X = blender x，Y = 高度，Z = -blender y。
import * as THREE from 'three';

const LOD_DIST = [330, 1000, 1900];          // 區塊中心距離：< 330 m 用 L0、< 1000 m 用 L1、< 1900 m 用 L2（再遠交給霧 + 全圖遠景）
const TERRAIN_STEP = [1, 4, 10];             // 對應的地形取樣間隔（格數，1 格 = 2.5 m）
const TREE_DIST = 1700;                       // 樹的總可見距離
const TREE_MESH_DIST = 420;                   // 這以內用立體樹，以外用公告板貼圖
const HYST = 40;                              // 切換緩衝，避免在邊界來回閃
const NEAR_DIST = 200;                        // 近景層（路上雜物、標線、電線、汽機車、冷氣）：焦點到區塊邊界 < 200 m 才載入 / 顯示
const ALIVE = -1e4;
// 構件透天厝的距離 LOD（2026-12-07，Intel UHD 實測：市中心斜俯視 GPU 39.8 → 26.9 ms）：
// 每棟以「整棟中心」判斷，鏡頭 KIT_FAR 內畫構件實例，外面改畫 L1 外殼（L0 區塊本來就載了 L1 當陰影替身，共用幾何）。
// 兩邊用同一個鏡頭位置（KITCAM = 上次實例剔除時的鏡頭）判斷，交界不漏、不重疊。
const KIT_FAR = 140;                       // 2026-12-07 內顯：180 → 140
const KITCAM = { value: new THREE.Vector3(1e9, 0, 0) };
const KITFAR = ` { int b4_ = int(bid + 0.5); vec4 kf_ = texelFetch(kitTex, ivec2(b4_ % 256, b4_ / 256), 0);
   if (bid < 0.5 || kf_.r < 0.5 || distance(kf_.gba, kitCam) < ${KIT_FAR.toFixed(1)}) transformed = vec3(0.0); }
#include <project_vertex>`;
function withKitFar(m, kitU) {
  const prev = m.onBeforeCompile, base = m.customProgramCacheKey();
  m.onBeforeCompile = (sh, r) => {
    prev(sh, r); sh.uniforms.kitTex = kitU; sh.uniforms.kitCam = KITCAM;
    sh.vertexShader = 'uniform highp sampler2D kitTex;\nuniform vec3 kitCam;\n' + sh.vertexShader.replace('#include <project_vertex>', KITFAR);
  };
  m.customProgramCacheKey = () => 'kitfar-' + base;
  return m;
}                           // 已毀貼圖：ALIVE = 完好，其他值 = 壓平高度（世界 y）

// 倒塌壓平：頂點屬性 bid = 區塊內建築編號，查區塊的已毀貼圖，已毀就把高於地基的頂點壓到地基高度
// （區塊網格只有平移 + 縮放，所以直接用 modelMatrix 的 y 分量換算）
const FLATTEN_PARS = 'attribute float bid;\nuniform highp sampler2D deadTex;\n';
const FLATTEN = `#include <begin_vertex>
 if (bid > 0.5) { int b_ = int(bid + 0.5); float cap = texelFetch(deadTex, ivec2(b_ % 256, b_ / 256), 0).r;
   if (cap > -9000.0) { float wy = modelMatrix[1][1] * transformed.y + modelMatrix[3][1];
     if (wy > cap) transformed.y = (cap - modelMatrix[3][1]) / modelMatrix[1][1]; } }`;
function withFlatten(m, dead) {
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.deadTex = dead;
    sh.vertexShader = FLATTEN_PARS + sh.vertexShader.replace('#include <begin_vertex>', FLATTEN);
  };
  m.customProgramCacheKey = () => 'flatten-' + m.type;
  return m;
}
// 城市材質（所有城市材質共用，依世界座標）：
//   1. 細節貼圖 detail4.png（ambientCG CC0：Tiles010 / Plaster007 / Concrete036 / Asphalt031 的明度，RGBA 各一）
//      牆 → 二丁掛磁磚或舊粉刷 + 垂直髒污；屋頂 → 舊混凝土；地面 → 柏油；再疊一層大尺度明暗變化
//   2. 環境遮蔽場（匯出時由地形 + 建築高度算好，2.5 m 格）：R = 地面遮蔽、G = 街谷高度 → 只壓間接光
//   3. 玻璃：低粗糙度反射天空；夜間依窗格亂數亮燈。建築外牆（區塊網格）夜間另畫程序窗光
//   4. 雲影：雲層貼圖沿太陽方向投到地面，壓直射光
export const AO = {
  aoTex: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([255, 0, 0, 0]), 1, 1, THREE.RGFormat); t.needsUpdate = true; return t; })() },
  aoGz: { value: (() => { const t = new THREE.DataTexture(new Float32Array([-1e4]), 1, 1, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; })() },
  aoRect: { value: new THREE.Vector4(0, 0, 1, 1) },      // x0（three x）、z0（three z）、格距、—
  aoInv: { value: new THREE.Vector2(1, 1) },
  aoStrength: { value: 0.7 },
  aoDsm: { value: (() => { const t = new THREE.DataTexture(new Float32Array([-1e4]), 1, 1, THREE.RedFormat, THREE.FloatType); t.needsUpdate = true; return t; })() },   // 建築頂高（世界 y）
  cityDetail: { value: null },
  detailGain: { value: 1.0 },
  nightK: { value: 0.0 },                                 // 0 = 白天、1 = 夜晚（窗光）
  cloudTex: { value: null },
  cloudShadow: { value: 0.0 },                            // 雲影強度
  cloudOff: { value: new THREE.Vector2() },               // 雲飄移（世界 m）
  sunDirW: { value: new THREE.Vector3(0, 1, 0) },
  lampTex: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat); t.needsUpdate = true; return t; })() },
  lampCol: { value: new THREE.Color(1.0, 0.78, 0.52) },  // 路燈光色（線性）
  lampGain: { value: 0.8 },
  // 遠景省效能材質（Lambert，無 PBR、無環境貼圖取樣）：用這兩個值補回 PBR 的環境漫射光與玻璃天空反射
  ambFar: { value: new THREE.Color(0.3, 0.32, 0.36) },    // 由 yangmei_stage 依時段設定（校準到與近景 PBR 同亮度）
  skyRefl: { value: new THREE.Color(0.5, 0.6, 0.75) },    // 玻璃的假反射色（天空 / 地平線）
};
const AO_VERT_PARS = '#ifdef CITY_CULL\nuniform vec3 cullCam;\n#endif\nvarying vec3 vAOW;\nvarying float vGlass;\nvarying float vBld;\nvarying float vInstR;\nvarying vec3 vRoofI;\nvarying float vBidH;\n';
const AO_VERT = `#include <project_vertex>
 { vec4 aw_ = vec4(transformed, 1.0);
 #ifdef USE_INSTANCING
   aw_ = instanceMatrix * aw_;
 #endif
   vAOW = (modelMatrix * aw_).xyz; }
 #ifdef CITY_CULL
   if (distance(vAOW, cullCam) > float(CITY_CULL)) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // 遠處小物件：丟到畫面外（不光柵化）
 #endif
 vInstR = -1.0;
 #if defined(USE_INSTANCING) && defined(CITY_KIT)
   vInstR = fract(sin(dot(instanceMatrix[3].xyz, vec3(12.9898, 78.233, 37.719))) * 43758.5453);   // 每個構件實例一個亂數（整片窗一起亮）
 #endif
 #if !defined(CITY_KIT) && !defined(CITY_TILE)
   vGlass = 0.0;
 #endif
 #ifndef CITY_TILE
   vBld = 0.0; vRoofI = vec3(0.0); vBidH = -1.0;
 #endif
 #if defined(USE_INSTANCING) && defined(CITY_KIT)
   vRoofI = vec3(normalize(instanceMatrix[0].xz + vec2(1e-5, 0.0)), 0.0);     // 構件屋：沿房子方向
 #endif`;
const AO_FRAG_PARS = `varying vec3 vAOW;\nvarying float vGlass;\nvarying float vBld;\nvarying float vInstR;\nvarying vec3 vRoofI;\nvarying float vBidH;
uniform sampler2D aoTex;\nuniform sampler2D aoGz;\nuniform sampler2D aoDsm;\nuniform vec4 aoRect;\nuniform vec2 aoInv;\nuniform float aoStrength;
uniform sampler2D cityDetail;\nuniform float detailGain;\nuniform float nightK;
uniform vec3 ambFar;\nuniform vec3 skyRefl;\nuniform sampler2D lampTex;\nuniform vec3 lampCol;\nuniform float lampGain;\nuniform sampler2D cloudTex;\nuniform float cloudShadow;\nuniform vec2 cloudOff;\nuniform vec3 sunDirW;
float cityHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 cityUV(vec2 p) { return ((p - aoRect.xy) / aoRect.z + 0.5) * aoInv; }
vec3 cityN; float cityH; vec3 cityEmit; float cityWin; float cityWinFar; vec2 cityWinId;
vec4 cityTexNT(vec2 x) {                                     // 無接縫亂數貼圖：低頻雜訊選兩組亂數位移，依內容混合（看不出重複）
  float k = texture(cloudTex, x * 0.031).r * 8.0;
  float ia = floor(k), f = fract(k);
  vec2 oa = sin(vec2(3.0, 7.0) * ia), ob = sin(vec2(3.0, 7.0) * (ia + 1.0));
  vec2 gx = dFdx(x), gy = dFdy(x);
  vec4 ca = textureGrad(cityDetail, x + oa, gx, gy), cb = textureGrad(cityDetail, x + ob, gx, gy);
  return mix(ca, cb, smoothstep(0.2, 0.8, f - 0.1 * dot(ca - cb, vec4(1.0))));
}
`;
const CITY_COLOR = `#include <color_fragment>
 { cityN = normalize(cross(dFdx(vAOW), dFdy(vAOW))); cityEmit = vec3(0.0); cityWin = 0.0; cityWinFar = 0.0; cityWinId = vec2(0.0);
   vec2 u0_ = cityUV(vAOW.xz); cityH = 200.0;
   if (all(greaterThan(u0_, vec2(0.0))) && all(lessThan(u0_, vec2(1.0)))) cityH = vAOW.y - texture(aoGz, u0_).r;
   vec3 base_ = diffuseColor.rgb; bool keep_ = vGlass > 0.5;
 #ifdef CITY_EMIT
   cityEmit += nightK * base_ * float(CITY_EMIT); keep_ = true;                       // 招牌、燈管
 #endif
 #ifdef USE_COLOR_ALPHA
   if (vColor.a > 0.72 && vColor.a < 0.85) { cityEmit += nightK * base_ * 0.8; keep_ = true; }   // 區塊網格裡的招牌（匯出 alpha 200）
 #endif
 #ifdef CITY_DETAIL
   float dist_ = length(vAOW - cameraPosition), fade_ = (1.0 - smoothstep(80.0, 250.0, dist_)) * detailGain;   // 內顯：磁磚、粉刷、屋頂細節 80–250 m 淡出（原 180–600）
   vec3 c_ = diffuseColor.rgb; bool green_ = c_.g > c_.r * 1.08 && c_.g > c_.b;
   if (!keep_ && !green_ && cityH > 1.2) {                                            // 建築：降飽和、偏暖灰（台灣街屋多是灰白磁磚、舊水泥，粉彩色太假）
     float l_ = dot(c_, vec3(0.299, 0.587, 0.114));
     float hs_ = cityHash(floor(vAOW.xz / 9.0) + 3.7);
     diffuseColor.rgb = mix(vec3(l_) * vec3(1.03, 1.0, 0.94), c_, 0.55) * mix(0.68, 0.9, hs_);
     c_ = diffuseColor.rgb;
   }
   float d_ = 1.0;
   if (!green_ && cityN.y > 0.5 && cityH < 1.5 && dot(c_, vec3(0.333)) < 0.12) diffuseColor.rgb = diffuseColor.rgb * 1.5 + vec3(0.008, 0.009, 0.011);   // 舊柏油：曬白、偏灰
   if (fade_ > 0.001) {                                                               // 遠處整段跳過（省貼圖取樣）
     if (abs(cityN.y) < 0.5) {
       vec2 t_ = normalize(vec2(-cityN.z, cityN.x)); float u_ = dot(vAOW.xz, t_);
       vec2 cell_ = floor(vAOW.xz / 11.0); float pick_ = cityHash(cell_);
       vec2 uv_ = vec2(u_, vAOW.y) / 1.3;
       if (pick_ < 0.55) {                                                            // 二丁掛磁磚（程序產生，22.7 × 6 cm，交丁貼）：磚縫依像素大小反鋸齒，遠了自動淡成平均色
         vec2 bp_ = vec2(u_ / 0.24 + cityHash(cell_ + 1.3) * 7.0, vAOW.y / 0.066);
         float row_ = floor(bp_.y); bp_.x += mod(row_, 2.0) * 0.5;
         vec2 f_ = fract(bp_), w_ = fwidth(bp_);
         float far_ = smoothstep(0.25, 0.7, max(w_.x, w_.y));                       // 一塊磚小於幾個像素 → 不畫磚縫、不畫個別深淺（避免雜訊）
         float m_ = smoothstep(0.045 - w_.x, 0.045 + w_.x, f_.x) * smoothstep(0.955 + w_.x, 0.955 - w_.x, f_.x)
                  * smoothstep(0.09 - w_.y, 0.09 + w_.y, f_.y);
         float bv_ = cityHash(vec2(floor(bp_.x), row_) + cell_ * 7.1);
         float tile_ = mix(0.72, 0.9 + 0.2 * bv_, m_);                               // 磚縫較暗，每塊磚亂數深淺
         d_ = mix(tile_, 0.95, far_) * (1.0 + (texture(cityDetail, uv_ * 0.37).g * 1.992 - 1.0) * 0.5);
         diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(1.0), vec3(1.05, 1.0, 0.92), fract(bv_ * 7.3)), 1.0 - far_);
       } else d_ = 1.0 + (cityTexNT(uv_).g * 1.992 - 1.0) * 1.1;                     // 粉刷：無接縫亂數
       float st_ = texture(cityDetail, vec2(u_ * 0.11, vAOW.y * 0.018)).g * 1.992;   // 雨痕
       d_ *= mix(1.0, st_, 0.45) * mix(0.9, 1.0, smoothstep(0.0, 3.0, cityH));
     } else if (cityN.y > 0.5 && (cityH < 1.5 || green_)) {
       vec4 a_ = cityTexNT(vAOW.xz / 5.0);                                           // 地面：無接縫亂數
       d_ = green_ ? 1.0 + (a_.g * 1.992 - 1.0) * 1.2 : 1.0 + (a_.a * 1.992 - 1.0) * 0.9;
     } else if (cityN.y > 0.5) {                                                      // 屋頂：貼圖跟著建築方向
       vec2 ax_ = dot(vRoofI.xy, vRoofI.xy) > 0.25 ? normalize(vRoofI.xy) : vec2(1.0, 0.0);
       vec2 ruv_ = vec2(dot(vAOW.xz, ax_), dot(vAOW.xz, vec2(-ax_.y, ax_.x)));     // x 沿長邊、y 橫向
       float st_ = cityTexNT(ruv_ / 13.0).g * 1.992;                                 // 大片水漬、髒污
       if (vRoofI.z > 650.0) {                                                        // 大建築（廠房、倉庫）：浪板鐵皮，浪沿長邊；每 9 m 一條採光罩
         float k_ = ruv_.y / 0.2, wk_ = fwidth(k_);
         float rib_ = mix(0.5 + 0.5 * cos(k_ * 6.2832), 0.5, smoothstep(0.3, 0.9, wk_));
         float sk_ = abs(fract(ruv_.x / 9.0 + 0.5) - 0.5) * 9.0, ws_ = fwidth(ruv_.x);   // 到最近採光罩中線的距離（m）
         float sky_ = 1.0 - smoothstep(0.45 - ws_, 0.45 + ws_, sk_);
         d_ = (0.9 + 0.16 * rib_) * mix(1.0, st_, 0.35) * mix(1.0, 1.25, sky_);
       } else {                                                                       // 一般平頂：水泥、防水漆補丁
         vec4 a_ = cityTexNT(ruv_ / 3.5);
         d_ = (1.0 + (a_.g * 1.992 - 1.0) * 0.9) * mix(1.0, st_, 0.3);
       }
     }
   }
   float lv_ = texture(cityDetail, vAOW.xz / 173.0).g * 1.992;                        // 大尺度明暗，遠看不會一片平
   diffuseColor.rgb *= clamp(mix(1.0, d_, fade_), 0.3, 1.6) * mix(1.0, lv_, 0.22);
   if (!keep_ && !green_ && abs(cityN.y) < 0.5 && cityH > 0.2 && dist_ < 500.0) {      // 500 m 外不算（內顯省貼圖取樣）；台灣外牆的髒：每一道都有「源頭」——屋頂女兒牆往下的雨水垂流、每層窗台 / 冷氣下的流痕（部分是鏽水）
     vec2 t2_ = normalize(vec2(-cityN.z, cityN.x)); float u2_ = dot(vAOW.xz, t2_);
     float h0_ = vBidH >= 0.0 ? vBidH : cityHash(floor(vAOW.xz / 13.0) + 5.1);     // 每棟一組亂數
     float h1_ = fract(h0_ * 7.13 + 0.31), h2_ = fract(h0_ * 13.7 + 0.57), h3_ = fract(h0_ * 23.3 + 0.11), h4_ = fract(h0_ * 41.9 + 0.83), h5_ = fract(h0_ * 67.1 + 0.29);
     float amt_ = h0_ < 0.25 ? 0.1 + h0_ * 0.6 : 0.25 + 0.6 * pow(h1_, 2.0);          // 1/4 近乎乾淨，多數輕～中度，少數很髒
     float top_ = max(texture(aoDsm, cityUV(vAOW.xz - cityN.xz * 1.4)).r, texture(aoDsm, cityUV(vAOW.xz - cityN.xz * 3.6)).r) - vAOW.y;   // 離屋頂多遠
     top_ = top_ < 0.05 ? 1e3 : top_;                                              // 查不到這棟的屋頂（高度場沒蓋到）→ 當作很遠，不畫頂端垂流
     bool near_ = dist_ < 200.0;                                                       // 200 m 外只算屋頂垂流（省貼圖取樣）
     float fine_ = near_ ? texture(cityDetail, vec2(u2_ * 0.35, vAOW.y * 0.012) + h1_ * 3.0).b * 1.992 : 1.0;
     // A. 屋頂垂流：從頂端開始（上緣清楚），每一條長短不同（有的到地、有的一兩公尺就停）
     float cA_ = texture(cloudTex, vec2(u2_ / mix(3.0, 14.0, h2_), h0_ * 7.0 + 0.5)).r;
     float lenA_ = mix(1.5, 32.0, pow(cA_, 1.5)) * mix(0.4, 1.6, h3_);
     float thA_ = mix(0.22, 0.6, h4_);                                                // 門檻低 → 整面都流；高 → 只剩幾條
     float runoff_ = smoothstep(thA_, thA_ + 0.22, cA_) * (1.0 - smoothstep(0.0, lenA_, top_)) * (0.55 + 0.45 * fine_);
     runoff_ += (1.0 - smoothstep(0.0, mix(0.35, 1.4, h1_), top_)) * 0.3;           // 女兒牆下緣最黑的一圈
     // B. 窗台、冷氣下的流痕：上緣就在樓板 / 窗台線，往下長短亂數
     float drip_ = 0.0, rust_ = 0.0, sheet_ = 0.0;
     if (near_) {
     float nf_ = 1.0 - smoothstep(140.0, 200.0, dist_);                                // 漸隱，不跳
     float fl_ = fract((cityH - 0.6) / 3.2), lvl_ = floor((cityH - 0.6) / 3.2), below_ = (1.0 - fl_) * 3.2;
     vec2 seg_ = vec2(floor(u2_ / mix(0.8, 1.8, h3_)), lvl_);
     float sr_ = cityHash(seg_ + h0_ * 17.0), dc_ = mix(0.35, 0.85, h5_);
     float dl_ = mix(0.4, 4.5, cityHash(seg_ + 3.3) * cityHash(seg_ + 5.9) * 1.6);
     float wob_ = texture(cloudTex, vec2(u2_ * 1.7, lvl_ * 0.31)).r;                 // 流痕左右邊緣不規則
     drip_ = step(dc_, sr_) * smoothstep(0.35, 0.55, wob_) * exp(-below_ / dl_) * (0.6 + 0.4 * fine_) * step(1.0, top_);
     drip_ *= nf_;
     rust_ = drip_ * step(0.62, cityHash(seg_ + 8.1));                         // 約 4 成是鐵窗 / 冷氣架的鏽水
     sheet_ = step(0.72, h2_) * smoothstep(0.5, 0.72, texture(cloudTex, vec2(u2_ / 31.0, vAOW.y / 55.0) + h4_ * 9.0).r) * nf_;   // 少數樓的大片水漬（漏水）
     }
     float base2_ = (1.0 - smoothstep(0.0, mix(0.6, 2.2, h4_), cityH)) * mix(0.25, 0.6, h5_);   // 牆腳潑濺
     float dirt_ = clamp(amt_ * (runoff_ + (drip_ - rust_) + sheet_ * 0.45) + base2_, 0.0, 1.0) * (1.0 - smoothstep(350.0, 500.0, dist_));
     vec3 grime_ = mix(vec3(0.30, 0.29, 0.25), vec3(0.33, 0.38, 0.27), step(0.75, cityHash(floor(vAOW.xz / 7.0) + 9.3)) * (1.0 - smoothstep(2.0, 8.0, cityH)));   // 低處偶爾帶青苔綠
     diffuseColor.rgb *= mix(vec3(1.0), grime_, dirt_ * 0.75);
     diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.75, 0.5, 0.32), clamp(rust_ * amt_ * 0.9, 0.0, 0.6));   // 鏽水：在原色上染橘褐（不蓋掉）   // 鏽水：橘褐
     // C. 斑駁脫落：油漆 / 磁磚掉落，露出底下的水泥（偶爾是鏽）；邊緣一圈翹起的漆緣較暗（近處才算）
     if (dist_ < 100.0 && h3_ > 0.45 && cityHash(floor(vAOW.xz / 11.0)) >= 0.55) {    // 只在粉刷牆（磁磚牆不掉漆，避免和磚紋疊成雜點）；約一半的樓有
       vec2 pp_ = vec2(u2_, vAOW.y);
       float pn_ = texture(cloudTex, pp_ / 3.2 + h5_ * 11.0).r * 0.72 + texture(cloudTex, pp_ / 0.7 + 0.3).r * 0.23 + texture(cloudTex, pp_ / 0.16 + 0.7).r * 0.05;
       float pth_ = mix(0.84, 0.66, h1_ * h4_) - 0.08 * (1.0 - smoothstep(0.0, 2.5, cityH)) - 0.05 * (1.0 - smoothstep(0.0, 2.0, top_));   // 牆腳、頂端較容易掉
       float pw_ = fwidth(pn_) + 1e-4;
       float peel_ = smoothstep(pth_ - pw_, pth_ + pw_, pn_);
       float lip_ = smoothstep(pth_ - 0.035 - pw_, pth_ - 0.035 + pw_, pn_) - peel_;   // 掉漆邊緣
       vec3 under2_ = diffuseColor.rgb * mix(vec3(0.78, 0.77, 0.74), vec3(0.62, 0.5, 0.4), step(0.85, h2_));   // 底層：同色系但較暗、較灰（舊水泥）
       diffuseColor.rgb = mix(diffuseColor.rgb, under2_, peel_ * (1.0 - smoothstep(60.0, 100.0, dist_)));
       diffuseColor.rgb *= 1.0 - lip_ * 0.22 * (1.0 - smoothstep(60.0, 100.0, dist_));
     }
   }
 #endif
 #ifdef USE_COLOR_ALPHA
   if (abs(vColor.a * 255.0 - 128.0) < 0.5 && abs(cityN.y) < 0.5 && cityH > 3.0) {   // 外殼量體（沒有窗戶模型）：白天也畫同一組窗格，晚上才會在同位置亮燈
     vec2 t_ = normalize(vec2(-cityN.z, cityN.x)); vec2 w_ = vec2(dot(vAOW.xz, t_) / 3.0, (cityH - 0.6) / 3.2); vec2 f_ = fract(w_), fw_ = fwidth(w_);
     vec2 a_ = smoothstep(vec2(0.2, 0.28) - fw_, vec2(0.2, 0.28) + fw_, f_) * smoothstep(vec2(0.8, 0.78) + fw_, vec2(0.8, 0.78) - fw_, f_);
     float far_ = smoothstep(0.2, 0.5, max(fw_.x, fw_.y));                             // 窗小於幾個像素 → 淡成平均（不閃）
     cityWin = mix(a_.x * a_.y, 0.3, far_); cityWinId = floor(w_); cityWinFar = far_;
     diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.042, 0.05) + diffuseColor.rgb * 0.08, cityWin * 0.85);
   }
 #endif
   if (vGlass > 0.5) {                                                                // 構件玻璃：夜間亂數亮燈
     float r_ = vInstR >= 0.0 ? vInstR : cityHash(floor(vAOW.xz / 2.7) + floor(vAOW.y / 3.2) * 7.13), on_ = step(0.45, r_);
     cityEmit += nightK * on_ * mix(vec3(1.0, 0.66, 0.36), vec3(0.85, 0.92, 1.0), step(0.8, r_)) * (0.55 + 0.45 * fract(r_ * 13.7));
   }
   if (nightK > 0.01 && cityWin > 0.0) {                                              // 外殼的窗格：白天畫的同一格，亂數亮燈（遠處平均成約 4 成亮）
     float r_ = cityHash(cityWinId + floor(vAOW.xz / 40.0) * 3.1), on_ = mix(step(0.55, r_), 0.45, cityWinFar);
     cityEmit += nightK * cityWin * on_ * mix(vec3(1.0, 0.68, 0.38), vec3(0.85, 0.92, 1.0), step(0.82, r_)) * (0.45 + 0.4 * fract(r_ * 11.3));
   } }`;
const CITY_ROUGH = `#include <roughnessmap_fragment>
 roughnessFactor = mix(roughnessFactor, 0.08, vGlass);`;
const AO_FRAG = `#include <aomap_fragment>
 #ifdef CITY_CHEAP
   reflectedLight.indirectDiffuse += ambFar * diffuseColor.rgb;                     // 補回 PBR 從環境貼圖拿到的漫射光
   if (vGlass > 0.5) {                                                               // 玻璃：菲涅耳假反射（取代環境貼圖鏡面反射）
     float fr_ = pow(1.0 - clamp(abs(dot(normal, normalize(vViewPosition))), 0.0, 1.0), 3.0);
     reflectedLight.directDiffuse *= 0.35; reflectedLight.indirectDiffuse *= 0.35;
     totalEmissiveRadiance += skyRefl * (0.18 + 0.7 * fr_) * (1.0 - 0.85 * nightK);
   }
 #endif
 { vec3 wn_ = cityN;
   vec2 p_ = vAOW.xz + wn_.xz * 1.6;
   vec2 uv_ = cityUV(p_);
   if (all(greaterThan(uv_, vec2(0.0))) && all(lessThan(uv_, vec2(1.0)))) {
     vec2 s_ = texture(aoTex, uv_).rg; float h_ = vAOW.y - texture(aoGz, uv_).r;
     float ao_ = mix(s_.r, 1.0, smoothstep(0.0, max(s_.g * 63.75, 3.0) * 1.1, h_));
     if (abs(wn_.y) < 0.5) ao_ *= mix(0.7, 1.0, smoothstep(0.0, 1.5, h_ + 0.2));     // 牆腳接地
     else if (wn_.y < -0.5) ao_ *= 0.75;                                                // 騎樓天花、陽台底
     ao_ = mix(1.0, clamp(ao_, 0.0, 1.0), aoStrength);
     reflectedLight.indirectDiffuse *= ao_; reflectedLight.indirectSpecular *= ao_;
     reflectedLight.directDiffuse *= mix(1.0, ao_, 0.35);
   }
   if (cloudShadow > 0.0 && sunDirW.y > 0.05) {                                       // 雲影：雲層高 1200 m
     vec2 cp_ = vAOW.xz + sunDirW.xz / sunDirW.y * (1200.0 - vAOW.y) + cloudOff;
     float cl_ = smoothstep(0.45, 0.75, texture(cloudTex, cp_ / 2600.0).r);
     reflectedLight.directDiffuse *= 1.0 - cl_ * cloudShadow; reflectedLight.directSpecular *= 1.0 - cl_ * cloudShadow;
   }
   if (nightK > 0.01) {                                                               // 路燈光暈（燈高約 8.5 m，照地面與一樓）
     vec2 lu_ = cityUV(vAOW.xz + wn_.xz * 0.8);
     if (all(greaterThan(lu_, vec2(0.0))) && all(lessThan(lu_, vec2(1.0)))) {
       float L_ = texture(lampTex, lu_).r * 1.5 * (1.0 - smoothstep(1.0, 10.0, cityH));
       L_ *= wn_.y > 0.5 ? 1.0 : wn_.y < -0.5 ? 0.25 : 0.7;
       totalEmissiveRadiance += diffuseColor.rgb * lampCol * (L_ * nightK * lampGain);
     }
   }
   totalEmissiveRadiance += cityEmit; }`;
export function withAO(m, detail = true) {
  const prev = m.onBeforeCompile;
  const own = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey') ? m.customProgramCacheKey : null;
  const base = own ? own() : String(prev);               // 先記下原本的 key（之後 onBeforeCompile 會被換掉）
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, AO); sh.uniforms.cullCam = KITCAM;   // 遠處小物件的距離剔除也用穩定鏡頭位置（震動不會讓燈管 / 招牌在邊界閃）
    sh.vertexShader = AO_VERT_PARS + sh.vertexShader.replace('#include <project_vertex>', AO_VERT)
      // 城市網格沒有法線屬性（flat shading 不需要）→ 陰影的法線偏移會 normalize(0) = NaN，整片收不到陰影；改用朝上
      .replace('#include <shadowmap_vertex>', 'if (dot(transformedNormal, transformedNormal) < 1e-8) transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);\n#include <shadowmap_vertex>');
    sh.fragmentShader = (detail ? '#define CITY_DETAIL\n' : '') + (m.isMeshLambertMaterial ? '#define CITY_CHEAP\n' : '') + AO_FRAG_PARS + sh.fragmentShader
      .replace('#include <color_fragment>', CITY_COLOR).replace('#include <roughnessmap_fragment>', CITY_ROUGH)
      .replace('#include <aomap_fragment>', AO_FRAG);
  };
  m.customProgramCacheKey = () => 'city3-' + detail + base;
  return m;
}
const NO_DEAD = { value: (() => { const d = new Float32Array(1024); for (let k = 0; k < 256; k++) d[k * 4] = ALIVE; const t = new THREE.DataTexture(d, 256, 1, THREE.RGBAFormat, THREE.FloatType); t.needsUpdate = true; return t; })() };
// 頂點色以 sRGB 存（Uint8），在 shader 內轉線性
// cheap = 遠景版本（L1 / L2 區塊）：Lambert 漫射 + 補光 + 玻璃假反射；同一套程序細節、夜間窗光、遮蔽、雲影
function vcolMaterial(opts = {}, dead = NO_DEAD, cheap = false) {
  const m = cheap ? new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...opts })
    : new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.0, ...opts });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = '#define CITY_TILE\n' + sh.vertexShader.replace('#include <color_vertex>',
      '#include <color_vertex>\n#ifdef USE_COLOR\n vColor.rgb = pow(vColor.rgb, vec3(2.2));\n#endif\n vBld = bid > 0.5 ? 1.0 : 0.0;\n' +
      ' { float ta_ = floor(color.a * 255.0 + 0.5); vGlass = (abs(ta_ - 230.0) < 0.5 || abs(ta_ - 136.0) < 0.5) ? 1.0 : 0.0; }\n' +   // 230 = 區塊網格玻璃，136 = 透天厝 L1 窗帶
      ' vRoofI = vec3(0.0); vBidH = -1.0; if (bid > 0.5) { int b2_ = int(bid + 0.5); vec4 bi_ = texelFetch(deadTex, ivec2(b2_ % 256, b2_ / 256), 0);\n' +
      '   vBidH = fract(sin(bi_.g * 12.9898 + bi_.b * 78.233 + bi_.a * 37.719) * 43758.5453);\n' +   // 每棟一個亂數（跨區塊也一致）
      '   vec2 ax_ = vec2(cos(bi_.g), -sin(bi_.g)); vRoofI = vec3(bi_.b >= bi_.a ? ax_ : vec2(ax_.y, -ax_.x), 4.0 * bi_.b * bi_.a); }');   // 建築長軸方向（three xz）、面積
  };
  return withAO(withFlatten(m, dead));
}

// 實例用：顏色 alpha 0..3 = 取這個實例的第 k 個色槽（外牆、窗框、玻璃…每棟不同），4..7 = 同色槽且為玻璃，254 = 固定色玻璃，255 = 固定色
function kitMaterial(emit = 0, cull = 0) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.85, metalness: 0.0 });
  m.defines = {};
  if (emit) m.defines.CITY_EMIT = emit.toFixed(2);          // 夜間自發光倍數（defines 會進 program key）
  if (cull) m.defines.CITY_CULL = cull.toFixed(1);          // 超過這個距離不畫（小物件、車）
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = '#define CITY_KIT\nattribute vec4 ic0;\nattribute vec4 ic1;\nattribute vec4 ic2;\nattribute vec4 ic3;\n' + sh.vertexShader.replace('#include <color_vertex>',
      `#include <color_vertex>
#ifdef USE_COLOR
 { float sl = floor(color.a * 255.0 + 0.5); vGlass = 0.0;
   if (sl > 3.5 && sl < 7.5) { sl -= 4.0; vGlass = 1.0; }
   if (sl > 253.5 && sl < 254.5) vGlass = 1.0;
   if (sl < 3.5) vColor = vec4((sl < 0.5 ? ic0 : sl < 1.5 ? ic1 : sl < 2.5 ? ic2 : ic3).rgb, 1.0); }
 vColor.rgb = pow(vColor.rgb, vec3(2.2));
#endif`);
  };
  return withAO(m);
}

// 讀檔：.gz 用瀏覽器內建 DecompressionStream 解（伺服器若已自動解壓就直接用）
async function fetchBin(url, stats) {
  const buf = await (await fetch(url)).arrayBuffer();
  if (stats) { stats.bytes += buf.byteLength; stats.loads++; }
  const u = new Uint8Array(buf, 0, 2);
  if (u[0] !== 0x1f || u[1] !== 0x8b) return buf;
  return await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// 遠景樹：十字交叉兩片貼圖（4 三角面），貼圖用 canvas 現畫，不需要外部檔案
function treeCardTexture() {
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#3b2a1a'; g.fillRect(S * 0.46, S * 0.6, S * 0.08, S * 0.4);
  const blob = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); };
  const rnd = (() => { let a = 7; return () => (a = (a * 16807) % 2147483647) / 2147483647; })();
  blob(S * 0.5, S * 0.45, S * 0.36, '#2b4a1c');
  for (let k = 0; k < 26; k++) {
    const a = rnd() * 6.283, d = rnd() * S * 0.3;
    blob(S * 0.5 + Math.cos(a) * d, S * 0.42 + Math.sin(a) * d * 0.8, S * (0.07 + rnd() * 0.08), rnd() < 0.5 ? '#3d6326' : '#4f7a30');
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; return t;
}
function treeCardGeometry() {
  // 高 1、半寬 1（與立體樹同一套縮放：s = (r, h, r)）
  const q = (ax) => { const g = new THREE.PlaneGeometry(2, 1).translate(0, 0.5, 0); if (ax) g.rotateY(Math.PI / 2); return g; };
  const a = q(false), b = q(true), g = new THREE.BufferGeometry();
  const pos = [...a.attributes.position.array, ...b.attributes.position.array];
  const uv = [...a.attributes.uv.array, ...b.attributes.uv.array];
  const idx = [...a.index.array, ...Array.from(b.index.array, (v) => v + 4)];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals(); return g;
}

function treeGeometry() {
  // 高 1、冠幅半徑 1 的單位樹：樹幹 + 兩層低面數樹冠（約 60 三角面）
  const trunk = new THREE.CylinderGeometry(0.05, 0.07, 0.45, 5).translate(0, 0.225, 0);
  const c1 = new THREE.IcosahedronGeometry(1, 0).scale(1, 0.45, 1).translate(0, 0.6, 0);
  const c2 = new THREE.IcosahedronGeometry(0.7, 0).scale(1, 0.5, 1).translate(0.15, 0.82, -0.1);
  const parts = [[trunk, [0.24, 0.17, 0.11]], [c1, [0.16, 0.27, 0.09]], [c2, [0.2, 0.32, 0.11]]];
  const pos = [], col = [];
  for (const [g, c] of parts) {
    const gi = g.toNonIndexed(); const p = gi.attributes.position.array;
    for (let i = 0; i < p.length; i += 3) { pos.push(p[i], p[i + 1], p[i + 2]); col.push(...c); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); return g;
}

export class CityStream {
  constructor(scene, base = 'assets/city/yangmei/') {
    this.scene = scene; this.base = base; this.tiles = []; this.queue = []; this.busy = 0; this.maxBusy = 4;
    this.group = new THREE.Group(); this.group.name = 'Yangmei'; scene.add(this.group);
    this.mat = vcolMaterial();
    this.kitMat = kitMaterial(); this.pools = [];
    this.emitMats = { 'k:sign_h': kitMaterial(0.8), 'k:sign_v': kitMaterial(0.8, 320), 'k:arcade_light': kitMaterial(3.0, 220) };   // 招牌、騎樓燈管夜間發光
    this.cullVeh = kitMaterial(0, 200); this.cullProp = kitMaterial(0, 280);       // 內顯省效能：車輛 200 m、小構件 280 m 外不畫
    this.cullDist = (nm) => nm.startsWith('m:') ? 200 : ['k:ac', 'k:cage', 'k:water_tank', 'k:water_tank_blue', 'k:counter', 'k:shed', 'k:arcade_light'].includes(nm) ? 280 : Infinity;
    this._fr = new THREE.Frustum(); this._pm = new THREE.Matrix4(); this._planes = new Float32Array(24); this._cullCam = null; this._cullN = 0;
    this.matFor = (nm) => this.emitMats[nm] || this.emitMats[nm.replace(/\d+$/, '')] || (nm.startsWith('m:') ? this.cullVeh
      : ['k:ac', 'k:cage', 'k:water_tank', 'k:water_tank_blue', 'k:counter', 'k:shed'].includes(nm) ? this.cullProp : this.kitMat);
    this.shadowMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });   // 只投影、不上畫面
    this.treeGeo = treeGeometry();
    this.treeMat = withAO(new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9 }), false);
    this.cardGeo = treeCardGeometry();
    this.cardMat = new THREE.MeshLambertMaterial({ map: treeCardTexture(), alphaTest: 0.5, side: THREE.DoubleSide });
    this.texLoader = new THREE.TextureLoader();
    this.stats = { loads: 0, bytes: 0 };
  }

  async init() {
    this.man = await (await fetch(this.base + 'manifest.json')).json();
    const M = this.man;
    await this._backdrop();
    // 原型（構件、汽機車、電線桿）：只載一次，各區塊用 InstancedMesh 擺放
    this.protos = parseProtos(await fetchBin(this.base + M.protos, this.stats));
    if (M.ao) await this._ao(M.ao);
    AO.cityDetail.value = await new THREE.TextureLoader().loadAsync('assets/tex/detail4.png');      // 線性資料（不是 sRGB）
    AO.cityDetail.value.wrapS = AO.cityDetail.value.wrapT = THREE.RepeatWrapping; AO.cityDetail.value.anisotropy = 4;
    if (M.buildings) this._buildings(await fetchBin(this.base + M.buildings, this.stats));
    this.dead = new Map();                      // 全域建築編號 → 壓平高度
    for (const t of M.tiles) {
      this.tiles.push({ ...t, x: t.cx, z: -t.cy, want: -1, have: -1, terrStep: 0, obj: null, terr: null, trees: null, H: null, tex: null, loading: false });
    }
    const [sx, sy, sz] = M.start;               // start = [blender x, 高度, blender y]
    this.start = new THREE.Vector3(sx, sy, -sz);
    return this;
  }

  // ---------------------------------------------------------------- 建築清單（可破壞）：外框、高度、顏色；50 m 格網查詢
  _buildings(buf) {
    const dv = new DataView(buf), n = dv.getUint32(4, true), B = [];
    const grid = new Map(), C = 50;
    for (let k = 0; k < n; k++) {
      const o = 8 + k * 40, f = (q) => dv.getFloat32(o + q * 4, true), u = (q) => dv.getUint8(o + 28 + q);
      const b = { gid: k + 1, cx: f(0), cy: f(1), hx: f(2), hy: f(3), ang: f(4), z0: f(5), z1: f(6),
                  wall: [u(0), u(1), u(2)], roof: [u(3), u(4), u(5)], kit: u(6) === 1, hid: dv.getInt32(o + 36, true) };
      b.area = 4 * b.hx * b.hy; B.push(b);
      const r = Math.hypot(b.hx, b.hy);
      for (let gx = Math.floor((b.cx - r) / C); gx <= Math.floor((b.cx + r) / C); gx++)
        for (let gy = Math.floor((b.cy - r) / C); gy <= Math.floor((b.cy + r) / C); gy++) {
          const key = gx * 100000 + gy; (grid.get(key) || grid.set(key, []).get(key)).push(b);
        }
    }
    this.blds = B; this.bgrid = grid; this.bgridC = C;
    this.kitGid = new Map(); for (const b of B) if (b.kit) this.kitGid.set(b.hid, b);
    if (this.aoA) {
      const A = this.aoA; A.dsm = A.gz.slice(); for (const b of B) this._aoStamp(b, b.z1, false);
      A.dsmTex = new THREE.DataTexture(A.dsm, A.nx, A.ny, THREE.RedFormat, THREE.FloatType); A.dsmTex.needsUpdate = true;   // 最近點取樣（牆內側＝這棟的屋頂高）
      AO.aoDsm.value = A.dsmTex;
    }
  }
  // ---------------------------------------------------------------- 環境遮蔽場：倒塌後就地重算（與匯出端同一套地平線算法）
  _aoCells(b, fn) {
    const A = this.aoA, r = Math.hypot(b.hx, b.hy) + A.step, c = Math.cos(b.ang), s = Math.sin(b.ang);
    const c0 = Math.max(0, Math.floor((b.cx - r - A.x0) / A.step)), c1 = Math.min(A.nx - 1, Math.ceil((b.cx + r - A.x0) / A.step));
    const r0 = Math.max(0, Math.floor((A.y1 - b.cy - r) / A.step)), r1 = Math.min(A.ny - 1, Math.ceil((A.y1 - b.cy + r) / A.step));
    for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) {
      const X = A.x0 + cc * A.step - b.cx, Y = A.y1 - rr * A.step - b.cy;
      if (Math.abs(X * c + Y * s) <= b.hx && Math.abs(-X * s + Y * c) <= b.hy) fn(rr * A.nx + cc);
    }
    return [c0, c1, r0, r1];
  }
  _aoStamp(b, z, lower) {
    const A = this.aoA;
    return this._aoCells(b, (k) => { A.dsm[k] = lower ? Math.min(A.dsm[k], z ?? A.gz[k] + 0.8) : Math.max(A.dsm[k], z); });
  }
  // 倒塌只先把地基格降成廢墟高度，AO 重算排隊，每幀用固定時間預算慢慢算（光束一次掃倒幾十棟也不卡）
  _aoKill(b) {
    const A = this.aoA; if (!A || !A.dsm) return;
    const [c0, c1, r0, r1] = this._aoCells(b, (k) => { A.dsm[k] = A.gz[k] + 0.8; });   // 廢墟約 0.8 m 高
    const R = 37;                                                                      // 26 格 × √2 ≈ 37 格內的地平線都可能變
    this._aoDirty(r0, r1, true);
    const job = { r0: Math.max(0, r0 - R), r1: Math.min(A.ny - 1, r1 + R), c0: Math.max(0, c0 - R), c1: Math.min(A.nx - 1, c1 + R) };
    const Q = (this.aoQ ||= []);
    for (const q of Q) {                                       // 與排隊中的區塊重疊就合併（還沒算到的列從頭算）
      if (job.r0 <= q.r1 && job.r1 >= q.r0 && job.c0 <= q.c1 && job.c1 >= q.c0 && (Math.max(q.r1, job.r1) - Math.min(q.r0, job.r0)) < 400 && (Math.max(q.c1, job.c1) - Math.min(q.c0, job.c0)) < 400) {
        q.r0 = Math.min(q.r0, job.r0); q.r1 = Math.max(q.r1, job.r1); q.c0 = Math.min(q.c0, job.c0); q.c1 = Math.max(q.c1, job.c1); q.row = q.r0; return;
      }
    }
    job.row = job.r0; Q.push(job);
  }
  _aoDirty(r0, r1, dsm) {
    const A = this.aoA, key = dsm ? 'dsmD' : 'rgD';
    const d = A[key]; A[key] = d ? [Math.min(d[0], r0), Math.max(d[1], r1)] : [r0, r1];
  }
  _aoFlush(budgetMs = 3) {
    const A = this.aoA, Q = this.aoQ;
    if (A && Q && Q.length) {
      const t0 = performance.now(), KS = [1, 2, 3, 4, 6, 8, 11, 15, 20, 26];
      const D = [[0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0], [-1, 1]];
      while (Q.length && performance.now() - t0 < budgetMs) {
        const q = Q[0], rr = q.row;
        for (let cc = q.c0; cc <= q.c1; cc++) {
          const k = rr * A.nx + cc, g = A.gz[k];
          if (A.dsm[k] > g + 1.0) continue;                     // 建築內部：保留
          const base = g + 0.5; let occ = 0, can = 0;
          for (const [dr, dc] of D) {
            const L = Math.hypot(dr, dc) * A.step; let tm = 0, hm = 0;
            for (const s of KS) {
              const r2 = Math.min(A.ny - 1, Math.max(0, rr + dr * s)), c2 = Math.min(A.nx - 1, Math.max(0, cc + dc * s)), S = A.dsm[r2 * A.nx + c2];
              tm = Math.max(tm, (S - base) / (s * L)); if (s * L <= 40) hm = Math.max(hm, S - g);
            }
            occ += Math.sin(Math.atan(tm)); can += hm;
          }
          A.rg[k * 2] = Math.max(0, Math.min(255, Math.round((1 - occ / 8) * 255))); A.rg[k * 2 + 1] = Math.max(0, Math.min(255, Math.round(can / 8 * 4)));
        }
        this._aoDirty(rr, rr, false);
        if (++q.row > q.r1) Q.shift();
      }
    }
    if (A && A.rgD && !(Q && Q.length && performance.now() - (this.aoUpT || 0) < 250)) { this._aoUpload(A.tex, A.rgD, 2); A.rgD = null; this.aoUpT = performance.now(); }
    if (A && A.dsmD && A.dsmTex) { this._aoUpload(A.dsmTex, A.dsmD, 1); A.dsmD = null; }
  }
  // 只上傳改到的那幾列（整張 1101×1301 重傳一次要上百 ms）
  _aoUpload(tex, [r0, r1], ch) {
    const R = this.renderer, A = this.aoA, prop = R && R.properties.get(tex);
    if (!prop || !prop.__webglTexture || tex.version !== prop.__version) { tex.needsUpdate = true; return; }
    const gl = R.getContext(), rows = r1 - r0 + 1, float = tex.type === THREE.FloatType;
    R.state.activeTexture(gl.TEXTURE0 + 15); R.state.bindTexture(gl.TEXTURE_2D, prop.__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    const data = tex.image.data.subarray(r0 * A.nx * ch, (r1 + 1) * A.nx * ch);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, r0, A.nx, rows, ch === 2 ? gl.RG : gl.RED, float ? gl.FLOAT : gl.UNSIGNED_BYTE, data);
    R.state.unbindTexture();
  }
  // blender 座標 (x, y) 半徑 r 內的建築（外框距離）
  buildingsNear(x, y, r) {
    const C = this.bgridC, out = new Set();
    for (let gx = Math.floor((x - r) / C); gx <= Math.floor((x + r) / C); gx++)
      for (let gy = Math.floor((y - r) / C); gy <= Math.floor((y + r) / C); gy++)
        for (const b of this.bgrid.get(gx * 100000 + gy) || []) {
          if (out.has(b) || this.dead.has(b.gid)) continue;
          const dx = x - b.cx, dy = y - b.cy, c = Math.cos(b.ang), s = Math.sin(b.ang);
          const u = Math.max(Math.abs(dx * c + dy * s) - b.hx, 0), v = Math.max(Math.abs(-dx * s + dy * c) - b.hy, 0);
          if (u * u + v * v <= r * r) out.add(b);
        }
    return [...out];
  }
  // 標記倒塌：所有載入中的區塊更新已毀貼圖
  killBuilding(b, cap) {
    this.dead.set(b.gid, cap); this._aoKill(b);
    for (const t of this.tiles) if (t.bmap && t.bmap.has(b.gid)) { const k = t.bmap.get(b.gid); t.deadTex.image.data[k * 4] = cap; t.deadTex.needsUpdate = true; }
  }
  async _loadBld(t) {
    const ids = t.bld ? new Uint32Array(await fetchBin(this.base + t.bld, this.stats)) : new Uint32Array(0);
    const n = ids.length + 1, h = Math.ceil(n / 256), data = new Float32Array(256 * h * 4);   // RGBA：壓平高度、方向角、半長、半寬
    const kd = new Float32Array(256 * h * 4);                                                  // RGBA：是否構件透天厝、棟中心（three xyz）
    for (let k = 0; k < 256 * h; k++) data[k * 4] = ALIVE;
    t.bmap = new Map();
    ids.forEach((g, k) => {
      t.bmap.set(g, k + 1); if (this.dead.has(g)) data[(k + 1) * 4] = this.dead.get(g);
      const b = this.blds && this.blds[g - 1]; if (b) { data[(k + 1) * 4 + 1] = b.ang; data[(k + 1) * 4 + 2] = b.hx; data[(k + 1) * 4 + 3] = b.hy; }
      if (b && b.kit) { const o = (k + 1) * 4; kd[o] = 1; kd[o + 1] = b.cx; kd[o + 2] = (b.z0 + b.z1) / 2; kd[o + 3] = -b.cy; }
    });
    t.kitTex = new THREE.DataTexture(kd, 256, h, THREE.RGBAFormat, THREE.FloatType); t.kitTex.needsUpdate = true;
    t.deadTex = new THREE.DataTexture(data, 256, h, THREE.RGBAFormat, THREE.FloatType); t.deadTex.needsUpdate = true;
    const u = { value: t.deadTex };
    t.mat = vcolMaterial({}, u);
    t.matFar = vcolMaterial({}, u, true);                  // 材質 LOD：L1 / L2 用便宜版
    t.matKitFar = withKitFar(vcolMaterial({}, u, true), { value: t.kitTex });   // L0 區塊：KIT_FAR 外的構件透天厝改畫 L1 外殼
    t.depthMat = withFlatten(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), u);
  }

  // ---------------------------------------------------------------- 全圖遠景（固定載入）
  async _ao(a) {
    const rg = new Uint8Array(await fetchBin(this.base + a.rg, this.stats));
    const h16 = new Uint16Array(await fetchBin(this.base + a.gz, this.stats));
    const t1 = new THREE.DataTexture(rg, a.nx, a.ny, THREE.RGFormat); t1.magFilter = t1.minFilter = THREE.LinearFilter; t1.unpackAlignment = 2; t1.needsUpdate = true;
    const gz = new Float32Array(h16.length); for (let k = 0; k < h16.length; k++) gz[k] = THREE.DataUtils.fromHalfFloat(h16[k]);
    const t2 = new THREE.DataTexture(gz, a.nx, a.ny, THREE.RedFormat, THREE.FloatType); t2.magFilter = t2.minFilter = THREE.LinearFilter; t2.needsUpdate = true;   // 地面高度 f32
    AO.aoTex.value = t1; AO.aoGz.value = t2;
    this.aoA = { nx: a.nx, ny: a.ny, x0: a.x0, y1: a.y1, step: a.step, rg, gz, tex: t1, dsm: null };
    AO.aoRect.value.set(a.x0, -a.y1, a.step, 0); AO.aoInv.value.set(1 / a.nx, 1 / a.ny);
  }

  async _backdrop() {
    const { n, size } = this.man.backdrop;
    const H = new Float32Array(await fetchBin(this.base + 'backdrop.h.bin.gz'));
    this.backH = H; this.backN = n; this.backSize = size;
    const g = new THREE.PlaneGeometry(size, size, n - 1, n - 1); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position.array;
    for (let i = 0; i < n * n; i++) p[i * 3 + 1] = H[i] - 2.0;   // 壓低 2 m，近處區塊地形蓋在上面
    g.computeVertexNormals();
    const tex = await this.texLoader.loadAsync(this.base + 'backdrop.jpg'); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = new THREE.MeshLambertMaterial({ map: tex });     // 全圖遠景：一律便宜材質（只在 1.9 km 外看得到）
    m.onBeforeCompile = (sh) => { sh.uniforms.ambFar = AO.ambFar;
      sh.fragmentShader = 'uniform vec3 ambFar;\n' + sh.fragmentShader.replace('#include <aomap_fragment>', '#include <aomap_fragment>\n reflectedLight.indirectDiffuse += ambFar * diffuseColor.rgb;'); };
    m.customProgramCacheKey = () => 'backdrop-cheap';
    this.backdrop = new THREE.Mesh(g, m); this.backdrop.receiveShadow = true; this.backdrop.name = 'backdrop';
    this.group.add(this.backdrop);
  }

  // ---------------------------------------------------------------- 高度查詢（角色站地、碎石落地都用這個）
  // 路燈：[x, y, dx, dy]（Blender 座標，燈臂方向）→ 地面光暈場（同遮蔽格）＋ 回傳燈頭 [x, y, z, dx, dy]（three 座標）
  setLamps(L, armLen = 1.6, poleH = 8.5, R = 15) {
    const A = this.aoA; if (!A) return [];
    const f = new Float32Array(A.nx * A.ny), heads = [], rc = Math.ceil(R / A.step), h2 = poleH * poleH;
    for (const [x, y, dx, dy] of L) {
      const hx = x + dx * armLen, hy = y + dy * armLen;
      const cc = Math.round((hx - A.x0) / A.step), rr = Math.round((A.y1 - hy) / A.step);
      if (cc < 0 || rr < 0 || cc >= A.nx || rr >= A.ny) continue;
      heads.push([hx, A.gz[rr * A.nx + cc] + poleH, -hy, dx, dy]);
      for (let r = Math.max(0, rr - rc); r <= Math.min(A.ny - 1, rr + rc); r++) for (let c = Math.max(0, cc - rc); c <= Math.min(A.nx - 1, cc + rc); c++) {
        const X = A.x0 + c * A.step - hx, Y = A.y1 - r * A.step - hy, q = X * X + Y * Y, d2 = q / (R * R);
        if (d2 < 1) { const w = h2 / (h2 + q); f[r * A.nx + c] += (1 - d2) * (1 - d2) * w * Math.sqrt(w); }
      }
    }
    const u8 = new Uint8Array(f.length); for (let k = 0; k < f.length; k++) u8[k] = Math.min(255, Math.round(f[k] / 1.5 * 255));
    const t = new THREE.DataTexture(u8, A.nx, A.ny, THREE.RedFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    AO.lampTex.value = t; return heads;
  }

  // 每幀呼叫：鏡頭移動 / 轉向超過門檻，或池內容變了，才重新剔除（最多每 2 幀一次）
  cullInstances(camera) {
    this._cullN++;
    const e = camera.matrixWorld.elements, c = this._cullCam;
    const moved = !c || Math.hypot(e[12] - c[12], e[13] - c[13], e[14] - c[14]) > 2 || e[8] * c[8] + e[9] * c[9] + e[10] * c[10] < 0.9995;
    const dirty = this.pools.some((P) => P && P.dirty);
    if (!(moved || dirty) || this._cullN % 2) return;
    this._pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this._fr.setFromProjectionMatrix(this._pm);
    this._fr.planes.forEach((pl, i) => { this._planes[i * 4] = pl.normal.x; this._planes[i * 4 + 1] = pl.normal.y; this._planes[i * 4 + 2] = pl.normal.z; this._planes[i * 4 + 3] = pl.constant; });
    // 構件 / L1 外殼的交界點：只在鏡頭真的移動 > 12 m 時才跟上（打擊震動 ±4 m 不會讓 140 m 邊界上的房子來回切換 → 夜間窗光閃爍）
    const K = KITCAM.value; if (Math.hypot(e[12] - K.x, e[13] - K.y, e[14] - K.z) > 12) K.set(e[12], e[13], e[14]);
    let vis = 0, tot = 0;
    for (const P of this.pools) if (P) { vis += P.cull(this._planes, e[12], e[13], e[14], K); tot += P.used; }
    this.cullStat = [vis, tot]; this._cullCam = e.slice();
  }

  // 地面 / 屋頂高度（three 座標，m）：遮蔽格 2.5 m，全區都有（不必等區塊載入）。top > ground + 1 → 該格有建築
  surfaceAt(x, z) {
    const A = this.aoA; if (!A) return null;
    const c = Math.round((x - A.x0) / A.step), r = Math.round((z + A.y1) / A.step);
    if (c < 0 || r < 0 || c >= A.nx || r >= A.ny) return null;
    const k = r * A.nx + c, g = A.gz[k];
    return { ground: g, top: A.dsm ? Math.max(g, A.dsm[k]) : g };
  }
  heightAt(x, z) {
    const T = this.man.tile, O = this.man.origin;
    const bx = x, by = -z;
    const i = Math.floor((bx - O) / T), j = Math.floor((by - O) / T);
    const t = this.tiles.find((q) => q.i === i && q.j === j && q.H);
    if (t) {
      const N = this.man.hn, step = T / (N - 1);
      const c = (bx - (t.cx - T / 2)) / step, r = ((t.cy + T / 2) - by) / step;
      return bilerp(t.H, N, c, r);
    }
    const N = this.backN, step = this.backSize / (N - 1);
    return bilerp(this.backH, N, (bx + 3000) / step, (3000 - by) / step) - 2.0;
  }

  // ---------------------------------------------------------------- 每幀：依焦點決定各區塊 LOD
  update(focus) {
    this._aoFlush();
    for (const t of this.tiles) {
      const d = Math.hypot(t.x - focus.x, t.z - focus.z);
      const cur = t.have;
      let want = -1;
      for (let k = 0; k < 3; k++) {
        const lim = LOD_DIST[k] + (cur >= 0 && k >= cur ? HYST : 0);   // 已在較細的層級就多留一點距離
        if (d < lim) { want = k; break; }
      }
      t.dist = d;
      const de = Math.hypot(Math.max(Math.abs(t.x - focus.x) - 125, 0), Math.max(Math.abs(t.z - focus.z) - 125, 0));
      const near = t.have === 0 && de < (t.near ? NEAR_DIST + 40 : NEAR_DIST);
      if (near !== t.near) { t.near = near; this._setNear(t); }
      if (want !== t.want) { t.want = want; if (!t.loading) this.queue.push(t); }
      if (t.trees && t.cards) { t.trees.visible = d < TREE_MESH_DIST; t.cards.visible = d >= TREE_MESH_DIST && d < TREE_DIST; }
    }
    // 近的先載
    this.queue.sort((a, b) => a.dist - b.dist);
    while (this.busy < this.maxBusy && this.queue.length) {
      const t = this.queue.shift();
      if (t.want === t.have || t.loading) continue;
      this._load(t);
    }
  }

  async _load(t) {
    t.loading = true; this.busy++;
    const want = t.want;
    try {
      if (want < 0) { this._drop(t); return; }
      if (!t.bmap) await this._loadBld(t);
      if (!t.H) {
        const [hb, tex] = await Promise.all([
          fetchBin(`${this.base}t_${t.i}_${t.j}.h.bin.gz`),
          this.texLoader.loadAsync(`${this.base}t_${t.i}_${t.j}.jpg`)]);
        t.H = new Float32Array(hb); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; t.tex = tex;
        t.terrMat = withAO(new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 }), false);
        t.terrMatFar = withAO(new THREE.MeshLambertMaterial({ map: tex }), false);
      }
      // 地形
      const step = TERRAIN_STEP[want];
      if (t.terrStep !== step) {
        const m = new THREE.Mesh(this._terrainGeo(t.H, step), t.terrMat);
        m.position.set(t.x, 0, t.z); m.receiveShadow = true;
        if (t.terr) { this.group.remove(t.terr); t.terr.geometry.dispose(); }
        t.terr = m; t.terrStep = step; this.group.add(m);
      }
      t.terr.material = want === 0 ? t.terrMat : t.terrMatFar;
      // 幾何
      const fn = t.lods[want];
      let mesh = null;
      if (fn) {
        mesh = tileMesh(await fetchBin(this.base + fn, this.stats), want === 0 ? t.mat : t.matFar, t);
        mesh.castShadow = false; mesh.receiveShadow = true;
      }
      // 實例（只在 L0）
      if (want === 0 && t.inst && !t.instData) { t.instData = await this._loadInst(t); if (this.onInstLoad) this.onInstLoad(t); this._pool(t, false, true); }
      if (want !== 0) { this._dropNear(t); if (t.instData) { this._pool(t, false, false); t.instData = null; t.houses = null; } }
      if (t.obj) { this.group.remove(t.obj); t.obj.geometry.dispose(); }
      t.obj = mesh; if (mesh) this.group.add(mesh);
      // 陰影替身：L0 區塊改用 L1 外殼投影（L0 細節進陰影圖會讓陰影 pass 多畫一整座城）
      if (t.kitFar) { this.group.remove(t.kitFar); t.kitFar = null; }
      if (t.shadow) { this.group.remove(t.shadow); t.shadow.geometry.dispose(); t.shadow = null; }
      const sfn = want === 0 ? (t.lods[1] || t.lods[0]) : null;
      if (sfn) {
        const sm = tileMesh(await fetchBin(this.base + sfn, this.stats), this.shadowMat, t); sm.customDepthMaterial = t.depthMat;
        sm.castShadow = true; sm.receiveShadow = false; t.shadow = sm; this.group.add(sm);
        if (want === 0) { const km = new THREE.Mesh(sm.geometry, t.matKitFar); km.matrixAutoUpdate = false; km.matrix.copy(sm.matrix); km.matrixWorldNeedsUpdate = true; km.receiveShadow = true; t.kitFar = km; this.group.add(km); }
      }
      // 樹（只載一次）
      if (!t.trees && this._treeCount(t) > 0) await this._loadTrees(t);
      t.have = want;
    } catch (e) { console.warn('tile', t.i, t.j, e); }
    finally { t.loading = false; this.busy--; if (t.want !== t.have) this.queue.push(t); }
  }
  // 近景層：烘焙的雜物（L3 檔）+ 近景實例群組
  async _setNear(t) {
    if (t.instData && t.nearIn !== t.near) { this._pool(t, true, t.near); t.nearIn = t.near; }
    if (t.near && !t.nearObj && !t.nearLoading && t.lods[3]) {
      t.nearLoading = true;
      try {
        const m = tileMesh(await fetchBin(this.base + t.lods[3], this.stats), t.mat, t);
        if (t.have !== 0) m.geometry.dispose();            // 載入途中已離開 L0
        else { m.receiveShadow = true; t.nearObj = m; this.group.add(m); }
      }
      finally { t.nearLoading = false; }
    }
    if (t.nearObj) t.nearObj.visible = t.near;
  }
  _dropNear(t) {
    if (t.instData && t.nearIn) { this._pool(t, true, false); t.nearIn = false; }
    if (t.nearObj) { this.group.remove(t.nearObj); t.nearObj.geometry.dispose(); t.nearObj = null; }
    t.near = false;
  }
  // 實例檔 → 每組 {pid, n, near, m16（世界座標 4×4）, col}
  async _loadInst(t) {
    const buf = await fetchBin(this.base + t.inst, this.stats), dv = new DataView(buf), out = [];
    let o = 8; const ng = dv.getUint32(4, true);
    for (let k = 0; k < ng; k++) {
      const pid = dv.getUint32(o, true), n = dv.getUint32(o + 4, true), fl = dv.getUint32(o + 8, true); o += 12;
      const m12 = new Float32Array(buf, o, n * 12); o += n * 48;
      const m16 = new Float32Array(n * 16);
      for (let q = 0; q < n; q++) {
        const s = q * 12, d = q * 16;
        m16[d] = m12[s]; m16[d + 1] = m12[s + 1]; m16[d + 2] = m12[s + 2];
        m16[d + 4] = m12[s + 3]; m16[d + 5] = m12[s + 4]; m16[d + 6] = m12[s + 5];
        m16[d + 8] = m12[s + 6]; m16[d + 9] = m12[s + 7]; m16[d + 10] = m12[s + 8];
        m16[d + 12] = m12[s + 9] + t.x; m16[d + 13] = m12[s + 10]; m16[d + 14] = m12[s + 11] + t.z; m16[d + 15] = 1;
      }
      let col = null;
      if (fl & 1) { col = new Uint8Array(buf, o, n * 16); o += n * 16; }
      let hid = null;
      if (fl & 4) { hid = new Int32Array(buf, o, n); o += n * 4; }
      out.push({ pid, n, near: !!(fl & 2), m16, col, hid });
    }
    return out;
  }
  // 合併池：所有 L0 區塊的同一種構件共用一個 InstancedMesh（draw call = 構件種類數，不再乘上區塊數）
  _pool(t, near, on) {
    for (const g of t.instData) {
      if (g.near !== near) continue;
      const P = this.pools[g.pid] || (this.pools[g.pid] = new InstPool(this.protos[g.pid], this.matFor(this.man.protoNames[g.pid]), this.group, !!g.col, this.cullDist(this.man.protoNames[g.pid])));
      let cp = null;
      if (on && g.hid) {                                          // 構件透天厝：剔除距離用整棟中心（和 L1 外殼同一個點）
        cp = new Float32Array(g.n * 3).fill(NaN);
        for (let q = 0; q < g.n; q++) { const b = this.kitGid.get(g.hid[q]); if (b) { cp[q * 3] = b.cx; cp[q * 3 + 1] = (b.z0 + b.z1) / 2; cp[q * 3 + 2] = -b.cy; } }
      }
      if (on) P.add(t, g.m16, g.col, g.n, cp); else P.remove(t);
    }
  }
  _orthoPixels() {                                                 // backdrop.jpg 讀進 CPU（只做一次）
    return this._orthoP || (this._orthoP = new Promise((res) => {
      const im = new Image(); im.onload = () => {
        const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
        res({ w: im.width, h: im.height, d: g.getImageData(0, 0, im.width, im.height).data });
      };
      im.onerror = () => res(null); im.src = this.base + 'backdrop.jpg';
    }));
  }
  _orthoAt(O, bx, by) {
    if (!O) return [60, 80, 60];
    const S = this.backSize || 6000, cx = Math.round((bx + S / 2) / S * O.w), cy = Math.round((S / 2 - by) / S * O.h);
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const u = Math.min(O.w - 1, Math.max(0, cx + dx)), v = Math.min(O.h - 1, Math.max(0, cy + dy)), o = (v * O.w + u) * 4;
      r += O.d[o]; g += O.d[o + 1]; b += O.d[o + 2]; n++;
    }
    r /= n; g /= n; b /= n;
    const k = Math.min(1, Math.max(0, (6 - (g - Math.max(r, b))) / 10)) * 0.75;   // 取到路面 / 屋頂（不綠）→ 往一般樹色拉
    return [r + (58 - r) * k, g + (78 - g) * k, b + (62 - b) * k].map(Math.round);
  }
  _treeCount(t) { return typeof t.treesN === 'number' ? t.treesN : (t.treesN = this.man.tiles.find((q) => q.i === t.i && q.j === t.j).trees || 0); }
  async _loadTrees(t) {
    if (this.forestAdd) {                                         // 有照片樹系統：改用公告板（同一套材質、陰影），不再用低面數樹
      if (t._treeBusy) return; t._treeBusy = true;
      const a = new Float32Array(await fetchBin(`${this.base}t_${t.i}_${t.j}.trees.bin.gz`));
      const n = a.length / 6, P = [], S = [], C = [];
      const O = await this._orthoPixels();                         // 顏色取自航照（樹所在位置 3×3 平均）
      for (let k = 0; k < n; k++) {
        const x = t.x + a[k * 6], z = t.z + a[k * 6 + 2];
        P.push(x, a[k * 6 + 1] - 0.3, z);
        S.push(Math.max(a[k * 6 + 4], a[k * 6 + 3] / 2.9) / 1.15);
        C.push(...this._orthoAt(O, x, -z));
      }
      t.trees = this.forestAdd(P, S, C); t.cards = null; t._treeBusy = false;
      return;
    }
    if (this.waitForest) return;                                  // 照片樹還在載入：先不建舊樹（下次 update 再試）
    const a = new Float32Array(await fetchBin(`${this.base}t_${t.i}_${t.j}.trees.bin.gz`));
    const n = a.length / 6, im = new THREE.InstancedMesh(this.treeGeo, this.treeMat, n);
    const cards = new THREE.InstancedMesh(this.cardGeo, this.cardMat, n);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < n; k++) {
      const x = a[k * 6], y = a[k * 6 + 1], z = a[k * 6 + 2], h = a[k * 6 + 3], r = a[k * 6 + 4];
      q.setFromAxisAngle(up, (k * 2.399) % 6.283); p.set(x, y - 0.3, z); s.set(r, h, r);
      m.compose(p, q, s); im.setMatrixAt(k, m); cards.setMatrixAt(k, m);
    }
    im.position.set(t.x, 0, t.z); im.castShadow = true; im.receiveShadow = true;
    cards.position.set(t.x, 0, t.z); cards.visible = false;
    t.trees = im; t.cards = cards; this.group.add(im); this.group.add(cards);
  }
  _drop(t) {
    this._dropNear(t);
    if (t.instData) { this._pool(t, false, false); t.instData = null; t.houses = null; }
    if (t.trees && t.trees.userData.forest) { t.trees.parent.remove(t.trees); t.trees.geometry.dispose(); t.trees = null; }
    if (t.kitFar) { this.group.remove(t.kitFar); t.kitFar = null; }
    for (const k of ['obj', 'terr', 'trees', 'cards', 'shadow']) if (t[k]) { this.group.remove(t[k]); if (k !== 'trees' && k !== 'cards') t[k].geometry.dispose(); else t[k].dispose(); t[k] = null; }
    t.terrStep = 0; t.have = -1;
  }

  _terrainGeo(H, step) {
    // 區塊地形（含 3 m 裙邊遮住不同 LOD 之間的接縫）
    const N = this.man.hn, T = this.man.tile, n = Math.floor((N - 1) / step) + 1, cell = T / (N - 1) * step;
    const pos = [], uv = [], idx = [];
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
      pos.push(-T / 2 + c * cell, H[(r * step) * N + c * step], -T / 2 + r * cell); uv.push(c / (n - 1), 1 - r / (n - 1));
    }
    for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) {
      const a = r * n + c; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    const edge = (list) => {                    // 裙邊
      const base = pos.length / 3;
      for (const v of list) { pos.push(pos[v * 3], pos[v * 3 + 1] - 3, pos[v * 3 + 2]); uv.push(uv[v * 2], uv[v * 2 + 1]); }
      for (let k = 0; k < list.length - 1; k++) idx.push(list[k], base + k, list[k + 1], list[k + 1], base + k, base + k + 1);
    };
    const top = [], bot = [], lef = [], rig = [];
    for (let c = 0; c < n; c++) { top.push(c); bot.push((n - 1) * n + c); }
    for (let r = 0; r < n; r++) { lef.push(r * n); rig.push(r * n + n - 1); }
    edge(top.reverse()); edge(bot); edge(lef); edge(rig.reverse());
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx); g.computeVertexNormals(); return g;
  }

  counts() {
    const c = [0, 0, 0]; for (const t of this.tiles) if (t.have >= 0) c[t.have]++;
    return c;
  }
}

function bilerp(H, N, c, r) {
  c = Math.max(0, Math.min(N - 1.001, c)); r = Math.max(0, Math.min(N - 1.001, r));
  const c0 = Math.floor(c), r0 = Math.floor(r), fc = c - c0, fr = r - r0;
  const h00 = H[r0 * N + c0], h01 = H[r0 * N + c0 + 1], h10 = H[(r0 + 1) * N + c0], h11 = H[(r0 + 1) * N + c0 + 1];
  return (h00 * (1 - fc) + h01 * fc) * (1 - fr) + (h10 * (1 - fc) + h11 * fc) * fr;
}

// YMT2 / YMT3：位置 uint16 正規化（區塊外框 lo + ext），用 mesh 的位置 / 縮放還原；YMT3 多每頂點建築編號 u16
function tileMesh(buf, mat, t) {
  const dv = new DataView(buf), tag = dv.getUint32(0, true);
  if (tag !== 0x32544d59 && tag !== 0x33544d59) { const m = new THREE.Mesh(parseTile(buf), mat); m.position.set(t.x, 0, t.z); m.matrixAutoUpdate = false; m.updateMatrix(); return m; }
  const nv = dv.getUint32(4, true), ni = dv.getUint32(8, true);
  const lo = new Float32Array(buf, 12, 3), ext = new Float32Array(buf, 24, 3);
  let o = 36;
  const pos = new Uint16Array(buf, o, nv * 3); o += nv * 6; o += (4 - (o % 4)) % 4;
  const col = new Uint8Array(buf, o, nv * 4); o += nv * 4;
  let bid = null;
  if (tag === 0x33544d59) { bid = new Uint16Array(buf, o, nv); o += nv * 2; o += (4 - (o % 4)) % 4; }
  const idx = nv < 65536 ? new Uint16Array(buf, o, ni) : new Uint32Array(buf, o, ni);
  const g = new THREE.BufferGeometry();
  if (bid) g.setAttribute('bid', new THREE.BufferAttribute(bid, 1));
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.position.set(t.x + lo[0], lo[1], t.z + lo[2]); m.scale.set(ext[0], ext[1], ext[2]);
  m.matrixAutoUpdate = false; m.updateMatrix();
  return m;
}

// 合併實例池：同一原型的所有實例。CPU 端保留完整清單（MA / CA），每次鏡頭移動後只把「看得到的」複製到 GPU 緩衝
// （攝影機視錐剔除 + 距離剔除）→ 內顯的頂點著色器只跑畫面內的構件
class InstPool {
  constructor(proto, mat, group, slots, maxDist = Infinity) {
    proto.computeBoundingSphere();
    Object.assign(this, { P: proto, mat, group, slots, maxDist, cap: 0, used: 0, segs: new Map(), mesh: null, ib: null, MA: null, CA: null, CP: null, dirty: true,
      r0: proto.boundingSphere.radius + proto.boundingSphere.center.length() });
  }
  _grow(need) {
    let cap = Math.max(512, this.cap); while (cap < need) cap = Math.ceil(cap * 1.5);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.P.attributes.position); geo.setAttribute('color', this.P.attributes.color); if (this.P.index) geo.setIndex(this.P.index);
    const im = new THREE.InstancedMesh(geo, this.mat, cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    let ib = null;
    if (this.slots) {
      ib = new THREE.InstancedInterleavedBuffer(new Uint8Array(cap * 16), 16, 1); ib.setUsage(THREE.DynamicDrawUsage);
      for (let s = 0; s < 4; s++) geo.setAttribute('ic' + s, new THREE.InterleavedBufferAttribute(ib, 4, s * 4, true));
    }
    const MA = new Float32Array(cap * 16), CA = new Uint8Array(cap * 16), CP = new Float32Array(cap * 3).fill(NaN);
    if (this.MA) { MA.set(this.MA.subarray(0, this.used * 16)); CA.set(this.CA.subarray(0, this.used * 16)); CP.set(this.CP.subarray(0, this.used * 3)); this._dispose(); }
    im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true; im.matrixAutoUpdate = false;
    im.count = 0; this.group.add(im);
    Object.assign(this, { mesh: im, ib, cap, MA, CA, CP, dirty: true });
  }
  _dispose() {
    const g = this.mesh.geometry; this.group.remove(this.mesh);
    g.deleteAttribute('position'); g.deleteAttribute('color'); g.setIndex(null); g.dispose(); this.mesh.dispose();      // 原型緩衝保留
  }
  add(key, m16, col, n, cp = null) {
    if (this.segs.has(key)) return;
    if (this.used + n > this.cap) this._grow(this.used + n);
    const s = this.used;
    this.MA.set(m16, s * 16);
    if (col) this.CA.set(col, s * 16);
    if (cp) this.CP.set(cp, s * 3); else this.CP.fill(NaN, s * 3, (s + n) * 3);
    this.segs.set(key, { s, n }); this.used += n; this.dirty = true;
  }
  remove(key) {
    const g = this.segs.get(key); if (!g) return;
    const e = g.s + g.n;
    this.MA.copyWithin(g.s * 16, e * 16, this.used * 16); this.CA.copyWithin(g.s * 16, e * 16, this.used * 16); this.CP.copyWithin(g.s * 3, e * 3, this.used * 3);
    for (const v of this.segs.values()) if (v.s > g.s) v.s -= g.n;
    this.segs.delete(key); this.used -= g.n; this.dirty = true;
  }
  zero(i) { this.MA.fill(0, i * 16, i * 16 + 16); this.dirty = true; }       // 倒塌：拿掉一個實例
  // planes：6 個視錐平面 [nx, ny, nz, d]；cx, cy, cz：鏡頭位置
  cull(planes, cx, cy, cz, kc = { x: cx, y: cy, z: cz }) {   // kc：KIT_FAR 判斷用的穩定鏡頭位置（與 shader 的 kitCam 相同）
    if (!this.mesh) return 0;
    const kx = kc.x, ky = kc.y, kz = kc.z;
    const M = this.MA, C = this.CA, P = this.CP, D = this.mesh.instanceMatrix.array, DC = this.ib ? this.ib.array : null, r0 = this.r0, md2 = this.maxDist * this.maxDist, kf2 = KIT_FAR * KIT_FAR;
    let k = 0;
    for (let i = 0, n = this.used; i < n; i++) {
      const o = i * 16; if (M[o + 15] === 0) continue;                        // 已毀（矩陣歸零）
      const x = M[o + 12], y = M[o + 13], z = M[o + 14];
      const dx = x - kx, dy = y - ky, dz = z - kz; if (dx * dx + dy * dy + dz * dz > md2) continue;   // 最遠距離也用穩定鏡頭位置（震動時遠處路燈不會在邊界忽隱忽現）
      const px = P[i * 3]; if (px === px) { const ex = px - kx, ey = P[i * 3 + 1] - ky, ez = P[i * 3 + 2] - kz; if (ex * ex + ey * ey + ez * ez >= kf2) continue; }   // 構件透天厝：整棟在 KIT_FAR 外 → 交給 L1 外殼
      const sc = Math.sqrt(Math.max(M[o] * M[o] + M[o + 1] * M[o + 1] + M[o + 2] * M[o + 2], M[o + 4] * M[o + 4] + M[o + 5] * M[o + 5] + M[o + 6] * M[o + 6], M[o + 8] * M[o + 8] + M[o + 9] * M[o + 9] + M[o + 10] * M[o + 10]));
      const r = r0 * sc + 12;                                                  // 12 m 緩衝：鏡頭在兩次剔除之間轉一點也不會穿幫
      let vis = true;
      for (let q = 0; q < 24; q += 4) if (planes[q] * x + planes[q + 1] * y + planes[q + 2] * z + planes[q + 3] < -r) { vis = false; break; }
      if (!vis) continue;
      const d = k * 16; for (let j = 0; j < 16; j++) D[d + j] = M[o + j];
      if (DC) for (let j = 0; j < 16; j++) DC[d + j] = C[o + j];
      k++;
    }
    const im = this.mesh.instanceMatrix; im.clearUpdateRanges(); if (k) { im.addUpdateRange(0, k * 16); im.needsUpdate = true; }
    if (this.ib && k) { this.ib.clearUpdateRanges(); this.ib.addUpdateRange(0, k * 16); this.ib.needsUpdate = true; }
    this.mesh.count = k; this.mesh.visible = k > 0; this.dirty = false;
    return k;
  }
}

function parseProtos(buf) {
  const dv = new DataView(buf), n = dv.getUint32(4, true), out = [];
  let o = 8;
  for (let k = 0; k < n; k++) {
    const nv = dv.getUint32(o, true); o += 4;
    const pos = new Float32Array(buf.slice(o, o + nv * 12)); o += nv * 12;
    const col = new Uint8Array(buf, o, nv * 4); o += nv * 4;
    // 共用頂點（同位置＋同顏色）→ 索引幾何：內顯的頂點著色器少跑一半以上（flat shading 用導數算法線，不需要拆開）
    const map = new Map(), P = [], Cc = [], I = new Uint32Array(nv);
    for (let v = 0; v < nv; v++) {
      const key = `${pos[v * 3].toFixed(4)},${pos[v * 3 + 1].toFixed(4)},${pos[v * 3 + 2].toFixed(4)},${col[v * 4]},${col[v * 4 + 1]},${col[v * 4 + 2]},${col[v * 4 + 3]}`;
      let id = map.get(key);
      if (id === undefined) { id = P.length / 3; map.set(key, id); P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); Cc.push(col[v * 4], col[v * 4 + 1], col[v * 4 + 2], col[v * 4 + 3]); }
      I[v] = id;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(Cc), 4, true));
    g.setIndex(new THREE.BufferAttribute(P.length / 3 < 65536 ? new Uint16Array(I) : I, 1));
    g.computeBoundingSphere(); out.push(g);
  }
  return out;
}

function parseTile(buf) {
  const dv = new DataView(buf);
  const nv = dv.getUint32(4, true), ni = dv.getUint32(8, true);
  let o = 12;
  const pos = new Float32Array(buf, o, nv * 3); o += nv * 12;
  const col = new Uint8Array(buf, o, nv * 4); o += nv * 4;
  const idx = new Uint32Array(buf, o, ni);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

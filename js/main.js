import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { FX } from './particles.js';
import { World, ARENA, preloadProps } from './world.js';
import { Fighter, STATS, ROAM_MAX } from './fighter.js';
import { Input, MAP1, MAP2, makeIntent } from './input.js';
import { AI } from './ai.js';
import { initAudio, sfx } from './audio.js';
import { SuperFX } from './supers.js';
import { preloadBodies, preloadCatZilla, setRimForTime } from './characters.js';
import { createYangmei, YangmeiWorld, U as YM_U, TIMES as YM_TIMES, AREAS } from './yangmei_stage.js';

// stage: 楊梅 (streamed real-town map from MODEL/環境/楊梅/RELEASE, default) or the original harbour city
const STAGE = new URLSearchParams(location.search).get('stage') || localStorage.getItem('mf_stage') || 'yangmei';

// ------------------------------------------------------------------ renderer / scene
// antialias: false — everything goes through the EffectComposer, so canvas MSAA never touches the 3D image (it only cost a resolve).
// Edges are smoothed by the FXAA pass below instead.
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
let shadowTick = 0;  // the city-wide shadow map is the most expensive pass: refresh it every other frame
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.85;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xc8b6a6, 0.0021);
const camera = new THREE.PerspectiveCamera(48, innerWidth / innerHeight, 0.3, 3000);

// ------------------------------------------------------------------ time of day: round 1 day, round 2 dusk, round 3 night
const sunDir = new THREE.Vector3(-0.62, 0.2, 0.76).normalize();
function makeSky() { const s = new Sky(); s.scale.setScalar(1500); return s; }
const sky = makeSky(); scene.add(sky);
const pmrem = new THREE.PMREMGenerator(renderer);
const envSky = makeSky(), envScene = new THREE.Scene(); envScene.add(envSky);
// night dome: deep blue gradient, city glow on the horizon, stars
const nightDome = new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 16), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `varying vec3 vD;
    float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
    void main(){
      float y = max(vD.y, 0.0);
      vec3 c = mix(vec3(0.10, 0.08, 0.10), vec3(0.012, 0.02, 0.05), pow(y, 0.45));
      c += vec3(0.16, 0.09, 0.05) * exp(-y * 14.0);                         // sodium glow of the city on the horizon
      vec3 q = floor(vD * 420.0); float s = h(q);
      c += vec3(0.9, 0.92, 1.0) * step(0.9975, s) * smoothstep(0.05, 0.3, y) * (0.4 + 0.6 * h(q + 3.0));
      vec3 md = normalize(vec3(0.35, 0.55, -0.75)); float m = dot(vD, md);
      c += vec3(0.85, 0.88, 0.95) * smoothstep(0.9993, 0.9996, m) + vec3(0.08, 0.1, 0.16) * pow(max(m, 0.0), 40.0);   // moon + halo
      gl_FragColor = vec4(c, 1.0);
    }`,
}));
nightDome.visible = false; scene.add(nightDome);
const envNight = new THREE.Scene(); envNight.add(nightDome.clone());
envNight.children[0].visible = true;

const sun = new THREE.DirectionalLight(0xffd2a0, 3.2);
sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 110, bottom: -110, near: 10, far: 420 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xa8bedc, 0x6b5a48, 0.75); scene.add(hemi);

const TOD = {
  day: { name: '白天', sun: [-0.35, 0.82, 0.45], sunCol: 0xfff3e2, sunI: 3.4, sky: [3.0, 1.1, 0.004, 0.8], hemi: [0xbdd3ee, 0x70685a, 0.95],
    fog: [0xbfcfdc, 0.0015], exp: 0.68, env: 0.65, bloom: 0.18, night: 0 },
  dusk: { name: '黃昏', sun: [-0.62, 0.2, 0.76], sunCol: 0xffc590, sunI: 3.2, sky: [6, 1.6, 0.006, 0.85], hemi: [0xa8bedc, 0x6b5a48, 0.75],
    fog: [0xc8b6a6, 0.0021], exp: 0.85, env: 0.55, bloom: 0.45, night: 0.3 },
  night: { name: '夜晚', sun: [0.35, 0.55, -0.75], sunCol: 0x9bb2e6, sunI: 0.5, sky: null, hemi: [0x36435e, 0x1c1814, 0.32],
    fog: [0x121824, 0.0024], exp: 1.05, env: 0.3, bloom: 0.9, night: 1 },
};
const envCache = {};
let todName = null;
function setTimeOfDay(name) {
  if (todName === name) return; todName = name;
  setRimForTime(name);
  if (env) { env.setTime(name); return; }
  const T = TOD[name];
  sunDir.set(...T.sun).normalize();
  sun.position.copy(sunDir).multiplyScalar(160); sun.color.set(T.sunCol); sun.intensity = T.sunI;
  hemi.color.set(T.hemi[0]); hemi.groundColor.set(T.hemi[1]); hemi.intensity = T.hemi[2];
  scene.fog.color.set(T.fog[0]); scene.fog.density = T.fog[1];
  renderer.toneMappingExposure = T.exp; scene.environmentIntensity = T.env;
  bloom.strength = T.bloom;
  sky.visible = !!T.sky; nightDome.visible = !T.sky;
  for (const s of [sky, envSky]) if (T.sky) { const u = s.material.uniforms; [u.turbidity.value, u.rayleigh.value, u.mieCoefficient.value, u.mieDirectionalG.value] = T.sky; u.sunPosition.value.copy(sunDir); }
  if (!envCache[name]) envCache[name] = pmrem.fromScene(T.sky ? envScene : envNight, 0.02).texture;
  scene.environment = envCache[name];
  world.setTimeOfDay(name, T.night);
}

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.45, 0.92);
{ const ss = bloom.setSize.bind(bloom); bloom.setSize = (w, h) => ss(w * 0.5, h * 0.5); }   // glow is a blur anyway: build its mip chain at half the size (≈ half the cost)
composer.addPass(bloom); composer.addPass(new OutputPass());
// FXAA on the tone-mapped image (before the grade so the film grain isn't smoothed away)
const fxaa = new ShaderPass(FXAAShader);
function fxaaSize() { const pr = renderer.getPixelRatio(); fxaa.material.uniforms.resolution.value.set(1 / (innerWidth * pr), 1 / (innerHeight * pr)); }
fxaaSize(); composer.addPass(fxaa);
// photographic grade: mild S-curve, teal shadows / warm highlights, vignette, film grain
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAmt: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime; uniform float uAmt; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 g = mix(c, smoothstep(0.0, 1.0, c), 0.35);                       // contrast
      g += mix(vec3(-0.012, 0.004, 0.022), vec3(0.03, 0.012, -0.022), smoothstep(0.15, 0.75, l)); // split tone
      g = mix(vec3(dot(g, vec3(0.2126, 0.7152, 0.0722))), g, 0.92);         // slight desaturation
      vec2 d = vUv - 0.5; g *= 1.0 - dot(d, d) * 0.55;                       // vignette
      g += (h(vUv * 1000.0 + uTime) - 0.5) * 0.025;                          // grain
      gl_FragColor = vec4(mix(c, g, uAmt), 1.0);
    }`,
});
composer.addPass(grade);

let env = null, gscene = scene;
if (STAGE === 'yangmei') {
  scene.remove(sky, nightDome, sun, sun.target, hemi);
  const ld = document.getElementById('loading'); if (ld) ld.textContent = '建造楊梅市區中…';
  env = await createYangmei(renderer, scene, bloom, (m) => { if (ld) ld.textContent = m; });
  gscene = env.root;                                     // all gameplay objects live in the scaled arena group
  camera.near = 1; camera.far = 4000; camera.updateProjectionMatrix();
  grade.uniforms.uAmt.value = 0.6;
  env.setArea(+(localStorage.getItem('mf_area') || 0));
  // start-area row in the menu (only for the 楊梅 map)
  const row = document.createElement('div'); row.className = 'opt';
  row.innerHTML = '<span>開始區域</span>' + AREAS.map((a, k) => `<button class="tg" data-g="area" data-v="${k}" title="${a.sub}">${a.name}</button>`).join('');
  document.querySelector('[data-stage]').parentElement.after(row);
}
const UNIT = env ? YM_U : 1;
const fx = new FX(gscene);
if (!env) await preloadProps();
const world = env ? new YangmeiWorld(env, fx) : new World(scene, fx, renderer);
const superFX = new SuperFX(gscene, fx, world);
setTimeOfDay('dusk');
const input = new Input();
const $ = (id) => document.getElementById(id);

function onResize() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight); fxaaSize();
  fx.setViewport(innerHeight * renderer.getPixelRatio() * UNIT, camera.fov);
}
addEventListener('resize', onResize); onResize();

// ------------------------------------------------------------------ game state
const game = {
  phase: 'menu', mode: 'cpu', p1: 'cat', p2: 'mouse', diff: 'normal', area: String(env ? env.area : 0),
  fighters: [], ais: [null, null], round: 1, wins: [0, 0], timer: 99, hitstopT: 0, shakeA: 0, timeScale: 1, phaseT: 0, paused: false,
  hitstop(t) { this.hitstopT = Math.max(this.hitstopT, t); },
  shake(a) { this.shakeA = Math.min(1.6, this.shakeA + a); },
  zoomP: 0, punch(a) { this.zoomP = Math.max(this.zoomP, a); },   // quick camera push-in on big hits
  escape(f) { announce('掙脫!', 0.6); },
  onHit(att, def, dmg) {
    if (def.comboCount >= 2) showCombo(att.index, def.comboCount);
    if (game.mode === 'train' && att.index === 0) { if (def.comboCount <= 1 || !train.live) { train.hits = 0; train.dmg = 0; } train.live = true; train.hits = Math.max(train.hits + 1, def.comboCount); train.dmg += dmg || 0; }
  },
  superFX, freezeT: 0, freezeWho: null, cine: null,
  superStart(f, name, freeze = 0.6) {
    this.freezeT = freeze; this.freezeWho = f;
    const n = $('superName'); n.textContent = name; n.style.setProperty('--sc', f.kind === 'cat' ? '#4aa0ff' : '#ffaa20');
    n.classList.add('on'); $('superFlash').classList.add('on');
    clearTimeout(this._sn); this._sn = setTimeout(() => { n.classList.remove('on'); $('superFlash').classList.remove('on'); }, Math.max(900, freeze * 1000 + 500));
    fx.flash(new THREE.Vector3(f.pos.x, f.pos.y + 8, f.pos.z), f.kind === 'cat' ? 0x80c0ff : 0xffc060, 0.25);
  },
};
superFX.onPillarHit = (p, f, dt) => {
  if (f.state === 'ko' || f.state === 'grabbed') return;
  const blocking = f.state === 'block' || f.state === 'blockstun';
  const d = p.dps * dt * (blocking ? 0.3 : 1) * (p.owner.st?.power || 1);
  f.hp = Math.max(0, f.hp - d); f.ignite(1.2, p.style); p.owner.gainSp?.(0);
  if (!p.hit.has(f)) {
    p.hit.add(f); f.invuln = 0;
    f.receive({ dmg: 40, dir: new THREE.Vector3(f.pos.x - p.g.position.x, 0, f.pos.z - p.g.position.z).normalize(), kb: 3, up: 26, launch: true }, ctxs[f.index]);
    f.comboCount++; game.onHit(p.owner, f, 40);
    fx.hit(new THREE.Vector3(f.pos.x, f.pos.y + 3, f.pos.z), true); sfx.hit(true); game.shake(0.8); game.hitstop(0.08);
  }
};
const ctxs = [null, null];

world.onImpact = (pos, power) => game.shake(power);
world.onPropHitFighter = (p, f, sp) => {
  if (game.phase !== 'fight' || f.invuln > 0 || f.state === 'ko' || f.state === 'grabbed') return;
  const dir = new THREE.Vector3(p.vel.x, 0, p.vel.z); if (dir.lengthSq() < 0.01) dir.set(1, 0, 0); dir.normalize();
  const dmg = p.kind === 'wheel' ? 140 : Math.min(120, sp * (p.mass || 1) * 3.2);
  f.receive({ dmg, dir, kb: p.kind === 'wheel' ? 18 : 8, up: 8, launch: sp > 13 || p.kind === 'wheel', stun: 0.4 }, ctxs[f.index]);
  fx.hit(new THREE.Vector3(f.pos.x, f.pos.y + 4, f.pos.z), true); sfx.hit(true); game.shake(0.5); game.hitstop(0.06);
};

// ------------------------------------------------------------------ practice mode (練習模式)
// P2 is a training dummy; 1–5 switch its behaviour, R resets positions. HP refills, gauges stay full, no timer / KO.
const DUMMY_MODES = ['站著不動', '自動防禦（高低都擋）', '只會站防（練下段）', '一直跳（練對空）', '電腦對打'];
class Dummy {
  constructor() { this.mode = 0; this.I = makeIntent(); this.I.ai = true; this.ai = new AI('normal'); this.jt = 0; }
  update(dt, me, opp) {
    if (this.mode === 4) return this.ai.update(dt, me, opp);
    const I = this.I;
    for (const k of ['jump', 'punch', 'kick', 'tail', 'throw', 'roll', 'rush', 'super', 'fire', 'dash']) I[k] = false;
    I.move.set(0, 0, 0); I.block = this.mode === 1 || this.mode === 2; I.standOnly = this.mode === 2; I.jumpHeld = false;
    if (this.mode === 3 && me.onGround && (this.jt -= dt) <= 0) { I.jump = true; this.jt = 0.5; }
    if (me.state === 'grabbed' && this.mode === 1) I.throw = true;   // the guarding dummy also techs throws
    return I;
  }
}
const train = { hits: 0, dmg: 0, live: false, hpT: [0, 0], hpPrev: [1000, 1000] };
const ARW = ['', '↙', '↓', '↘', '←', '・', '→', '↖', '↑', '↗'];
// button → P1 key (A 輕拳 S 重拳 D 輕腳 F 重腳)
const KEYN = { A: 'A', B: 'D', C: 'S', D: 'F' }, keyName = (b) => b.replace(/[ABCD]/g, (c) => KEYN[c]);
const ACT_NAME = { A: 'A 輕拳', B: 'D 輕腳', C: 'S 重拳', D: 'F 重腳', '2A': '↓A', '2B': '↓D（下段）', '2C': '↓S 對空上勾拳', '2D': '↓F 尾掃（下段）',
  CD: 'S+F 吹飛攻擊', AB6: 'A+D 前滾', AB4: '後+A+D 後滾', fireA: '↓↘→+A 噴火（短）', fireC: '↓↘→+S 噴火（長）', dpA: '→↓↘+A 昇龍拳', dpC: '→↓↘+S 昇龍拳（強）',
  spinB: '↓↙←+D 迴旋尾', spinD: '↓↙←+F 迴旋尾（強）', dm: '↓↘→↓↘→+拳 亂舞技', sdm: '↓↘→↓↘→+腳 火柱大招',
  thFC: '前+S 投', thFD: '前+F 投', thBC: '後+S 背後投', thBD: '後+F 背後投' };
function trainTick() {
  const fs = game.fighters; game.timer = 99;
  for (let i = 0; i < 2; i++) {
    const f = fs[i];
    if (f.hp < train.hpPrev[i]) train.hpT[i] = T;
    if (f.hp < 1) f.hp = 1;                                                      // no KO in practice
    if (T - train.hpT[i] > 1.5 && FREE_STATES.has(f.state)) f.hp = f.maxHp;      // refill once the combo is over
    train.hpPrev[i] = f.hp; f.fire = 100;
  }
  fs[0].sp = 200;
  if (train.live && FREE_STATES.has(fs[1].state) && fs[1].comboCount === 0) train.live = false;
}
const FREE_STATES = new Set(['idle', 'walk', 'block', 'crouch']);
function updateTrain() {
  if (game.mode !== 'train' || !game.fighters.length) return;
  const a = game.fighters[0], C = a.cmd;
  $('train').style.opacity = a.roam ? 0.25 : '';   // far apart: fade the panel so both monsters stay visible
  const log = (a.inLog || []).slice(-14).reverse().map((e) => `<div>${ARW[e.d]}${e.b ? ' <b>' + keyName(e.b) + '</b>' : ''}</div>`).join('');
  $('trLog').innerHTML = log;
  $('trAct').textContent = a.lastAct && performance.now() / 1000 - a.lastAct.t < 2.5 ? ACT_NAME[a.lastAct.b] || a.lastAct.b : '';
  $('trDummy').textContent = DUMMY_MODES[game.ais[1]?.mode ?? 0];
  $('trCombo').textContent = train.hits ? `${train.hits} HIT・${Math.round(train.dmg)} 傷害` : '';
  for (const el of document.querySelectorAll('#trDummyBtns span')) el.classList.toggle('on', +el.dataset.m === (game.ais[1]?.mode ?? 0));
}
function trainReset() {
  const [a, b] = game.fighters; if (!a) return;
  const cx = (a.pos.x + b.pos.x) / 2, cz = (a.pos.z + b.pos.z) / 2;
  a.reset(new THREE.Vector3(cx - 8, 0, cz), Math.PI / 2); b.reset(new THREE.Vector3(cx + 8, 0, cz), -Math.PI / 2);
  train.hits = 0; train.dmg = 0; train.live = false;
}

function spawnFighters() {
  for (const f of game.fighters) f.dispose(gscene);
  game.fighters = [new Fighter(game.p1, gscene, 0), new Fighter(game.p2, gscene, 1)];
  if (env) for (const f of game.fighters) { f.light.distance *= UNIT; f.light.decay = 1; }
  const [a, b] = game.fighters;
  ctxs[0] = { opp: b, world, fx, game }; ctxs[1] = { opp: a, world, fx, game };
  game.ais = [game.mode === 'demo' ? new AI(game.diff) : null, game.mode === '2p' ? null : game.mode === 'train' ? new Dummy() : new AI(game.diff)];
  $('train').classList.toggle('hide', game.mode !== 'train');
  $('n1').textContent = a.name; $('n2').textContent = b.name;
}
let starting = false;
async function startMatch() {
  // the 楊梅 city cannot be un-destroyed in place: a rematch reloads the page and starts again straight away
  if (env && world.boom.count > 0) { sessionStorage.setItem('mf_auto', JSON.stringify({ p1: game.p1, p2: game.p2, mode: game.mode, diff: game.diff })); location.reload(); return; }
  if (starting) return;
  if (env && !env.ready) {            // the chosen start area is still streaming in: wait (max 20 s) instead of fighting on bare ground
    starting = true; const b = $('start'), old = b.textContent; b.textContent = `前往${AREAS[env.area].name}…`;
    const t0 = performance.now(); while (!env.ready && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 200));
    b.textContent = old; starting = false;
  }
  initAudio();
  world.reset(); spawnFighters();
  game.round = 1; game.wins = [0, 0];
  $('menu').classList.add('hide'); $('hud').classList.remove('hide'); $('over').classList.add('hide');
  startRound();
}
function startRound() {
  const [a, b] = game.fighters;
  // round 1 starts at the area centre; later rounds pick up where the last one ended (city damage stays)
  let cx = 0, cz = -4.5;
  if (game.round > 1 && a.pos && b.pos) {
    cx = THREE.MathUtils.clamp((a.pos.x + b.pos.x) / 2, ARENA.minX + 14, ARENA.maxX - 14);
    cz = THREE.MathUtils.clamp((a.pos.z + b.pos.z) / 2, ARENA.minZ + 6, ARENA.maxZ - 6);
  }
  a.reset(new THREE.Vector3(cx - 10, 0, cz), Math.PI / 2); b.reset(new THREE.Vector3(cx + 10, 0, cz), -Math.PI / 2);  setTimeOfDay(['day', 'dusk', 'night'][(game.round - 1) % 3]);
  game.timer = 99; game.phase = 'intro'; game.phaseT = 0; game.timeScale = 1; game.freezeT = 0; game.cine = null; superFX.clear();
  camYaw = 0; camDist = 26; spot = null; specLook = null;
  announce(`ROUND ${game.round} · ${(env ? YM_TIMES : TOD)[todName].name}`, 1.3);
  setTimeout(() => { if (game.phase === 'intro') { announce('FIGHT!', 0.9); sfx.roar(); } }, 1300);
  updateWins();
}
function endRound(winner, reason) {
  game.phase = 'ko'; game.phaseT = 0; game.koWinner = winner;
  game.timeScale = 0.3;
  announce(reason === 'time' ? 'TIME UP' : 'K.O.!', 1.6); sfx.bell();
  if (winner >= 0) game.wins[winner]++;
  updateWins();
}
function announce(text, dur) {
  const el = $('announce'); el.textContent = text; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(announce.t); announce.t = setTimeout(() => el.classList.remove('show'), dur * 1000);
}
function showCombo(i, n) { const el = $(i === 0 ? 'combo1' : 'combo2'); el.textContent = `${n} HITS!`; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
function updateWins() { for (let i = 0; i < 2; i++) $(`w${i + 1}`).innerHTML = [0, 1].map((k) => `<span class="dot ${game.wins[i] > k ? 'on' : ''}"></span>`).join(''); }

// ------------------------------------------------------------------ camera
let camYaw = 0, camDist = 26, vicT = 0;
const camPos = new THREE.Vector3(0, 12, 40), camLook = new THREE.Vector3(0, 4, 0), camRight = new THREE.Vector3(1, 0, 0), camFwd = new THREE.Vector3(0, 0, -1);
// hard distance limit (knock-backs, jumps): never let the two drift further apart than the camera can frame
function leash(a, b) {
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), lim = ROAM_MAX + 6;
  if (d <= lim) return;
  const k = (d - lim) / d * 0.5;
  a.pos.x += dx * k; a.pos.z += dz * k; b.pos.x -= dx * k; b.pos.z -= dz * k;
  for (const [f, s] of [[a, 1], [b, -1]]) { const out = -(f.vel.x * dx + f.vel.z * dz) * s / d; if (out > 0) { f.vel.x += dx / d * out * s; f.vel.z += dz / d * out * s; } }
}
function updateCamera(dt, t) {
  const fs = game.fighters;
  const ov = window.__camOverride;
  if (ov) { camera.position.set(...ov.pos); camera.lookAt(...ov.look); return; }
  let mid, sep = 10, axisYaw = camYaw;
  if (game.phase === 'menu' || !fs.length) {
    const a = t * 0.06;
    camPos.set(Math.sin(a) * 70, 24 + Math.sin(t * 0.1) * 6, Math.cos(a) * 55 + 5); camLook.set(0, 8, -8);
    camera.position.copy(camPos); camera.lookAt(camLook); return;
  }
  const [a, b] = fs;
  mid = new THREE.Vector3().addVectors(a.pos, b.pos).multiplyScalar(0.5);
  const d = new THREE.Vector3(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z); sep = d.length();
  if (sep > 0.5) {
    // perpendicular to the fighters' axis; choose the side that keeps continuity and looks out of the arena centre
    const ax = d.normalize(), cands = [Math.atan2(-ax.z, ax.x), Math.atan2(ax.z, -ax.x)];
    const toC = new THREE.Vector3(-mid.x, 0, -mid.z + 4); const tl = toC.length(); if (tl > 0) toC.divideScalar(tl);
    let best = camYaw, bs = -1e9;
    for (const c of cands) {
      const dir = new THREE.Vector3(Math.sin(c), 0, Math.cos(c));
      const sc = Math.cos(c - camYaw) * 1.0 + dir.dot(toC) * Math.min(1, tl / 30) * 0.9 + dir.z * 0.25;
      if (sc > bs) { bs = sc; best = c; }
    }
    axisYaw = best;
  }
  let diff = axisYaw - camYaw; while (diff > Math.PI) diff -= Math.PI * 2; while (diff < -Math.PI) diff += Math.PI * 2;
  if (!((game.phase === 'ko' && game.phaseT > 2.4 || game.phase === 'over') && game.koWinner >= 0)) camYaw += diff * Math.min(1, dt * 2.2);   // victory orbit owns the yaw
  let dist = THREE.MathUtils.clamp(sep * 0.8 + 20 + Math.max(0, sep - 22) * 1.1, 27, 95);   // far apart (roaming) the camera pulls out so both monsters stay in shot
  let lookY = Math.max(a.pos.y, b.pos.y) * 0.5 + 4.5;
  // super cinematics: pull in during the freeze / rush, pull out wide for the beam
  if (game.freezeT > 0 && game.freezeWho) { const w = game.freezeWho; mid.lerp(w.pos, 0.6); dist = 19; lookY = w.pos.y + 6.5; }
  else if (game.cine) { dist = 21; camYaw += dt * 0.35; lookY += 1.5; }
  else if (fs.some((f) => f.state === 'superBeam')) { dist = Math.max(dist, 44); lookY += 3; }
  if (game.phase === 'intro') { const k = Math.min(1, game.phaseT / 2.4); camYaw += (1 - k) * dt * 1.2; dist += (1 - k) * 14; }
  const victory = (game.phase === 'ko' && game.phaseT > 2.4 || game.phase === 'over') && game.koWinner >= 0;
  if (victory) {
    // victory: orbit the winner once (~6.6 s a turn), low hero angle looking up, slowly pushing in
    const w = fs[game.koWinner]; vicT += dt; mid.copy(w.pos);
    dist = 30 - 8 * Math.min(1, vicT / 5); lookY = w.pos.y + 7; camYaw += dt * 0.95;   // ≈ one full turn during the KO phase
    const tgt = new THREE.Vector3(mid.x + Math.sin(camYaw) * dist, w.pos.y + 3.5 + Math.sin(vicT * 0.6) * 1.5, mid.z + Math.cos(camYaw) * dist);
    camDist = dist; camPos.lerp(tgt, Math.min(1, dt * 4)); camLook.lerp(new THREE.Vector3(mid.x, lookY, mid.z), Math.min(1, dt * 5));
    camera.position.copy(camPos); camera.lookAt(camLook);
    camera.getWorldDirection(camFwd); camFwd.y = 0; camFwd.normalize(); camRight.set(-camFwd.z, 0, camFwd.x);
    return;
  }
  vicT = 0;
  camDist += (dist - camDist) * Math.min(1, dt * 3);
  const target = new THREE.Vector3(mid.x + Math.sin(camYaw) * camDist, lookY + 3 + camDist * 0.3, mid.z + Math.cos(camYaw) * camDist);
  target.y = Math.max(3, target.y);
  camPos.lerp(target, Math.min(1, dt * 5));
  camLook.lerp(new THREE.Vector3(mid.x, lookY, mid.z), Math.min(1, dt * 7));
  camera.position.copy(camPos);
  // heavy-impact shake: a low, mostly vertical jolt that bounces and settles (not white-noise jitter)
  if (game.shakeA > 0.01) { const s = game.shakeA, w = T * 26; camera.position.y += (0.35 - Math.abs(Math.sin(w))) * s * 1.1; camera.position.x += Math.sin(w * 0.71 + 1.3) * s * 0.3; camera.position.z += Math.cos(w * 0.57) * s * 0.3; camLook.y -= Math.sin(w) * s * 0.25; }
  game.shakeA *= Math.exp(-dt * 5.5);
  camera.lookAt(camLook);
  camera.getWorldDirection(camFwd); camFwd.y = 0; camFwd.normalize();
  camRight.set(-camFwd.z, 0, camFwd.x);
}

// ------------------------------------------------------------------ spectator cameras (C to cycle)
// 0 標準 · 1 路人視角（街上 1.7 m 的人，抬頭看怪獸）· 2 屋頂視角（附近樓頂的人）· 3 新聞直升機
const CAM_MODES = ['標準視角', '路人視角', '屋頂視角', '新聞直升機'];
let camMode = 0, spot = null, spotBad = 0, specLook = null, heliA = 0;
const _v = new THREE.Vector3();
function setCamMode(m) {
  camMode = (m + CAM_MODES.length) % CAM_MODES.length; spot = null; specLook = null;
  const el = $('camMode'); el.textContent = '🎥 ' + CAM_MODES[camMode] + (camMode ? '　（C 切換）' : ''); el.classList.toggle('on', camMode > 0);
  clearTimeout(setCamMode.t); if (!camMode) setCamMode.t = setTimeout(() => el.classList.remove('on'), 1200);
}
// line of sight from eye to target over the roof-height grid: fraction of samples blocked
function losBlocked(e, t) {
  const n = Math.max(4, Math.ceil(e.distanceTo(t) / 5)); let b = 0;
  for (let i = 1; i < n; i++) {
    const k = i / n, x = e.x + (t.x - e.x) * k, y = e.y + (t.y - e.y) * k, z = e.z + (t.z - e.z) * k, q = env.city.surfaceAt(x, z);
    if (q && q.top > y) b++;
  }
  return b / n;
}
// trees (photo billboards, not in the roof grid): gather the ones near the fight once per search → [x, y, z, r, h]
function treesNear(c, R) {
  const out = [], fg = env.forest && env.forest.group; if (!fg) return out;
  const R2 = R * R;
  fg.traverse((m) => {
    const g = m.geometry; if (!m.isMesh || !g || !g.attributes.iPos) return;
    const bb = g.boundingBox; if (bb && (c.x < bb.min.x - R || c.x > bb.max.x + R || c.z < bb.min.z - R || c.z > bb.max.z + R)) return;
    const P = g.attributes.iPos.array, S = g.attributes.iS.array;
    for (let i = 0, n = S.length; i < n; i++) { const x = P[i * 3], z = P[i * 3 + 2], dx = x - c.x, dz = z - c.z; if (dx * dx + dz * dz < R2) out.push([x, P[i * 3 + 1], z, S[i] * 1.0, S[i] * 2.875]); }
  });
  return out;
}
// does a tree within 90 m of the eye cover the view toward the target?
function treeBlocked(e, t, trees) {
  const dx = t.x - e.x, dy = t.y - e.y, dz = t.z - e.z, L2 = dx * dx + dz * dz;
  for (const [x, y, z, r, h] of trees) {
    const ex = x - e.x, ez = z - e.z; if (ex * ex + ez * ez > 8100) continue;
    const k = Math.max(0, Math.min(1, (ex * dx + ez * dz) / L2)), px = e.x + dx * k - x, pz = e.z + dz * k - z;
    if (px * px + pz * pz > (r + 0.6) ** 2) continue;
    const ry = e.y + dy * k; if (ry > y - 0.5 && ry < y + h) return true;
  }
  return false;
}
function findSpot(mode, focus, axis) {
  const city = env.city; let best = null, bs = Infinity;
  const trees = treesNear(focus, (mode === 1 ? 175 : 230) + 90);
  const [r0, r1] = mode === 1 ? [95, 175] : [120, 230];
  for (let a = 0; a < 32; a++) for (let rr = 0; rr < 4; rr++) {
    const ang = a / 32 * Math.PI * 2, r = r0 + (r1 - r0) * rr / 3;
    const x = focus.x + Math.sin(ang) * r, z = focus.z + Math.cos(ang) * r, q = city.surfaceAt(x, z); if (!q) continue;
    let eyeY;
    if (mode === 1) {                                     // on the street: this cell and its neighbours must be open ground
      let open = true; for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]]) { const q2 = city.surfaceAt(x + dx, z + dz); if (!q2 || q2.top > q2.ground + 1) open = false; }
      if (!open || q.top > q.ground + 1) continue; eyeY = q.ground + 1.7;
    } else {                                              // on a rooftop at least 3 floors up
      if (q.top < q.ground + 9) continue; eyeY = q.top + 1.7;
    }
    const eye = new THREE.Vector3(x, eyeY, z), bl = losBlocked(eye, focus) + (treeBlocked(eye, focus, trees) ? 0.5 : 0);
    const side = Math.abs(Math.sin(ang) * axis.z - Math.cos(ang) * axis.x);   // 1 = looking across the fighters' axis (both visible)
    const sc = bl * 4 + (1 - side) * 0.6 + Math.abs(r - (r0 + r1) / 2) / 400 + Math.random() * 0.15;
    if (sc < bs) { bs = sc; best = eye; }
  }
  return best;
}
function spectatorCamera(dt) {
  if (!camMode || !env || !game.fighters.length) return false;
  const [a, b] = game.fighters;
  const mid = _v.addVectors(a.pos, b.pos).multiplyScalar(0.5); mid.y = Math.max(a.pos.y, b.pos.y) * 0.5 + 6;   // chest height (game units)
  const focus = env.root.localToWorld(mid.clone());
  const axis = new THREE.Vector3(b.pos.x - a.pos.x, 0, b.pos.z - a.pos.z).normalize();
  if (camMode === 3) {                                    // news helicopter: wide slow orbit, gentle bob
    heliA += dt * 0.09; const R = 260;
    camera.position.set(focus.x + Math.sin(heliA) * R, focus.y + 110 + Math.sin(heliA * 3.1) * 6, focus.z + Math.cos(heliA) * R);
    specLook = specLook ? specLook.lerp(focus, Math.min(1, dt * 2)) : focus.clone(); camera.lookAt(specLook); return true;
  }
  if (spot) {                                             // re-pick when the fight walks away / too close / view blocked for 2 s
    const d = Math.hypot(spot.x - focus.x, spot.z - focus.z), lim = camMode === 1 ? [60, 260] : [80, 330];
    spotBad = losBlocked(spot, focus) > 0.25 ? spotBad + dt : 0;
    if (d < lim[0] || d > lim[1] || spotBad > 2) spot = null;
  }
  if (!spot) { spot = findSpot(camMode, focus, axis); spotBad = 0; specLook = null; if (!spot) return false; }
  // a person: slight breathing sway, flinches with the impacts
  const T2 = performance.now() / 1000, sh = game.shakeA * 0.35;
  camera.position.set(spot.x + Math.sin(T2 * 0.7) * 0.04 + (Math.random() - 0.5) * sh, spot.y + Math.sin(T2 * 1.3) * 0.03 + (Math.random() - 0.5) * sh, spot.z + (Math.random() - 0.5) * sh);
  specLook = specLook ? specLook.lerp(focus, Math.min(1, dt * 3)) : focus.clone();
  camera.lookAt(specLook); return true;
}

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock(); let T = 0;
// ---- steady frame rate: the loop is locked to 60 or 30 FPS (vsync multiples, so every frame lasts exactly the same time)
// and the render resolution is what gives way. The GPU time of each frame is read back with a timer query
// (EXT_disjoint_timer_query_webgl2); without it, late frames are counted instead.
// Every resolution change re-allocates all render targets (a hitch): fixed steps, 2 s windows, 4 s cool-down.
const basePR = renderer.getPixelRatio(); const RES_STEPS = [0.7, 0.8, 0.9, 1.0];
let resI = RES_STEPS.length - 1, resCool = 3, capFps = 60, capCool = 0;
function setRes(k) { renderer.setPixelRatio(basePR * k); composer.setPixelRatio(basePR * k); fxaaSize(); fx.setViewport(innerHeight * basePR * k * UNIT, camera.fov); }
// start where the last session settled (no 10 s of stepping down after every load)
const savePerf = () => localStorage.setItem('mf_perf', JSON.stringify({ capFps, resI }));
if (env) { try { const sp = JSON.parse(localStorage.getItem('mf_perf') || 'null'); if (sp && (sp.capFps === 30 || sp.capFps === 60) && RES_STEPS[sp.resI]) { capFps = sp.capFps; resI = sp.resI; capCool = 20; setRes(RES_STEPS[resI]); } } catch (e) { /* ignore */ } }
const gl = renderer.getContext(), tq = gl.getExtension('EXT_disjoint_timer_query_webgl2');
let tqQ = null; const gpuMs = [], cpuMs = []; let lateN = 0, frameN = 0, winT = 0;
function gpuBegin() { if (!tq || tqQ) return false; tqQ = gl.createQuery(); gl.beginQuery(tq.TIME_ELAPSED_EXT, tqQ); return true; }
function gpuEnd(started) { if (started) gl.endQuery(tq.TIME_ELAPSED_EXT); }
function gpuPoll() {
  if (!tqQ || !gl.getQueryParameter(tqQ, gl.QUERY_RESULT_AVAILABLE)) return;
  if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) gpuMs.push(gl.getQueryParameter(tqQ, gl.QUERY_RESULT) / 1e6);
  gl.deleteQuery(tqQ); tqQ = null;
}
const median = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; };
function regulate(dt) {
  if (dt > 0.25) { winT = 0; lateN = 0; frameN = 0; gpuMs.length = 0; cpuMs.length = 0; return; }   // tab switch / long hitch: start a fresh window
  resCool -= dt; capCool -= dt; winT += dt;
  if (winT < 2) return;
  const budget = 1000 / capFps, late = lateN / Math.max(1, frameN), g = gpuMs.length > 8 ? median(gpuMs) : null, c = median(cpuMs.length ? cpuMs : [0]);
  winT = 0; lateN = 0; frameN = 0; gpuMs.length = 0; cpuMs.length = 0;
  if (env && env.city.busy > 0) return;                 // streaming: not representative
  savePerf();
  const k = RES_STEPS[resI], cost = g !== null ? g + c * 0.3 : null;
  const tooSlow = cost !== null ? cost > budget * 0.92 : late > 0.03;
  if (tooSlow && resCool <= 0) {
    if (resI > 0) { resI--; resCool = 4; setRes(RES_STEPS[resI]); }
    else if (capFps === 60) { capFps = 30; capCool = 20; resI = RES_STEPS.length - 1; resCool = 4; setRes(1); }   // 60 can't hold even at the floor → lock 30, full res again
    return;
  }
  if (resCool > 0 || resI === RES_STEPS.length - 1 && capFps === 30 && capCool > 0) return;
  if (cost !== null) {
    const up = RES_STEPS[resI + 1];
    if (up && cost * (up / k) ** 2 < budget * 0.8) { resI++; resCool = 4; setRes(up); return; }
    // back to 60 only with plenty of headroom at the 60-FPS floor resolution
    if (capFps === 30 && capCool <= 0 && cost * (RES_STEPS[0] / k) ** 2 < 1000 / 60 * 0.75) { capFps = 60; capCool = 20; resI = 0; resCool = 4; setRes(RES_STEPS[0]); }
  } else if (late === 0 && resI < RES_STEPS.length - 1) { resI++; resCool = 8; setRes(RES_STEPS[resI]); }
}
// FPS readout (F to toggle): frames in each wall-clock second, with the min / max of the last 10 s
let fpsSec = 0, fpsCnt = 0; const fpsHist = [];
function fpsCount(now) {
  fpsCnt++;
  if (now - fpsSec >= 1000) {
    fpsHist.push(fpsCnt); if (fpsHist.length > 10) fpsHist.shift();
    const el = $('fpsBox');
    if (el && !el.classList.contains('hide')) el.textContent = `${fpsCnt} FPS（10 秒內 ${Math.min(...fpsHist)}–${Math.max(...fpsHist)}）· 鎖 ${capFps} · 解析度 ${Math.round(RES_STEPS[resI] * 100)}%`;
    fpsCnt = 0; fpsSec = now;
  }
}
let nextT = 0, lastT = 0;
function tick(now) {
  requestAnimationFrame(tick);
  const iv = 1000 / capFps;
  if (nextT && now < nextT - 3) return;                // not this vsync
  if (lastT) { frameN++; if (now - lastT > iv * 1.45) lateN++; }
  lastT = now; nextT = now - nextT > iv || !nextT ? now + iv : nextT + iv;
  fpsCount(now);
  const c0 = performance.now(); frame(); cpuMs.push(performance.now() - c0);
}
const HELD_STATES = new Set(['grabbed', 'rushed']);
function separate(a, b) {
  if (HELD_STATES.has(a.state) || HELD_STATES.has(b.state)) return;   // held by a grab or a rush: the holder places the victim
  const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz), min = a.radius + b.radius - 0.6;
  if (d >= min || Math.abs(a.pos.y - b.pos.y) > 8) return;
  const nx = d > 0.01 ? dx / d : 1, nz = d > 0.01 ? dz / d : 0, push = (min - d) * 0.5;
  a.pos.x -= nx * push; a.pos.z -= nz * push; b.pos.x += nx * push; b.pos.z += nz * push;
}
function frame(manual) {
  const rawDt = clock.getDelta(), dt = Math.min(rawDt, 1 / 25); T += dt;
  if (manual !== true && env) regulate(rawDt);
  gpuPoll();
  let sim = 0;
  if (!game.paused) { if (game.hitstopT > 0) game.hitstopT -= dt; else sim = dt * game.timeScale; }
  const frozen = !game.paused && game.freezeT > 0; if (frozen) game.freezeT -= dt;
  if (game.cine && !game.paused) { game.cine.t += dt; if (game.cine.t > game.cine.dur || game.cine.who.state !== 'rush') game.cine = null; }
  if (game.phase !== 'menu' && !game.paused) {
    game.phaseT += dt;
    const fs = game.fighters;
    const live = game.phase === 'fight';
    for (let i = 0; i < 2; i++) {
      const f = fs[i];
      let intent = null;
      if (live) {
        if (game.ais[i]) intent = game.ais[i].update(sim, f, fs[1 - i]);
        else {
          intent = input.read(i, game.mode === '2p' ? (i === 0 ? MAP1 : MAP2) : MAP1, camRight, camFwd, game.mode === '2p' ? i : 0);
          f.feed(intent, performance.now() / 1000, fs[1 - i], camRight);   // KOF command reader runs every frame (also through hit-stop)
        }
      }
      if (frozen) { if (f === game.freezeWho) f.update(dt, intent, ctxs[i]); else f.animate(0); }
      else if (sim > 0) f.update(sim, intent, ctxs[i]);
    }
    if (sim > 0 && !frozen) { separate(fs[0], fs[1]); leash(fs[0], fs[1]); world.update(sim, fs, T); fx.update(sim); superFX.update(sim, fs); }
    else if (frozen) { fx.update(dt * 0.15); superFX.update(0, fs); }
    if (env) for (const f of fs) f.rig.yawG.position.y = env.groundOffset(f.pos.x, f.pos.z);   // feet follow the real terrain
    let firing = fs.some((f) => f.state === 'fire'); sfx.setFire(firing ? 1 : 0);
    if (game.phase === 'intro' && game.phaseT > 2.2) { game.phase = 'fight'; game.phaseT = 0; }
    if (live && game.mode === 'train') trainTick();
    else if (live) {
      game.timer -= dt;
      const dead = fs.map((f) => f.hp <= 0);
      if (dead[0] || dead[1]) endRound(dead[0] && dead[1] ? -1 : dead[0] ? 1 : 0, 'ko');
      else if (game.timer <= 0) { game.timer = 0; const w = fs[0].hp === fs[1].hp ? -1 : fs[0].hp > fs[1].hp ? 0 : 1; endRound(w, 'time'); }
    }
    if (game.phase === 'ko') {
      if (game.phaseT > 1.4) game.timeScale = 1;
      if (game.phaseT > 2.4 && game.koWinner >= 0 && fs[game.koWinner].state !== 'victory' && fs[game.koWinner].onGround) {
        const w = fs[game.koWinner]; w.enter('victory'); sfx.roar(); announce(`${w.name} 勝利!`, 2.4);
      }
      if (game.phaseT > 9) {
        if (game.wins[0] >= 2 || game.wins[1] >= 2) {
          game.phase = 'over';
          const wi = game.wins[0] >= 2 ? 0 : 1;
          $('overTitle').textContent = `${fs[wi].name} 獲勝!`;
          $('overStats').textContent = `城市破壞度 ${world.destructionPct()}%`;
          $('over').classList.remove('hide');
        } else { game.round++; startRound(); }
      }
    }
    if (game.phase === 'over') { /* keep animating victory */ }
  } else if (game.phase === 'menu') { world.update(dt, [], T); fx.update(dt); }
  updateCamera(dt, T);
  if (env) {
    // the camera was placed in game units around the arena: scale it out into the city (no rotation in between)
    camera.position.multiplyScalar(UNIT).add(env.root.position);
    const gh = env.city.heightAt(camera.position.x, camera.position.z) + 3; if (camera.position.y < gh) camera.position.y = gh;
    spectatorCamera(dt);
    const fs = game.fighters, focus = env.root.position.clone();
    if (fs.length === 2) focus.add(new THREE.Vector3().addVectors(fs[0].pos, fs[1].pos).multiplyScalar(0.5 * UNIT)).setY(env.root.position.y);
    env.update(dt, focus, camera);
  }
  // impact punch-in: narrow the FOV for an instant, ease back (real time, plays through hit-stop)
  const fov = 48 * (1 - game.zoomP * 0.07); if (Math.abs(camera.fov - fov) > 1e-3) { camera.fov = fov; camera.updateProjectionMatrix(); }
  game.zoomP = Math.max(0, game.zoomP - dt * 4.5);
  fx.updateImpacts(dt, camera); for (const f of game.fighters) f.tickFlash(dt);
  updateHUD(); updateTrain();
  grade.uniforms.uTime.value = (T * 60) % 100; renderer.shadowMap.needsUpdate = (shadowTick++ & 1) === 0;
  const gq = gpuBegin(); composer.render(); gpuEnd(gq);
  input.endFrame();
}

function updateHUD() {
  const fs = game.fighters; if (!fs.length || game.phase === 'menu') return;
  for (let i = 0; i < 2; i++) {
    const f = fs[i], k = i + 1;
    const pct = Math.max(0, f.hp / f.maxHp) * 100;
    $(`hp${k}`).style.width = pct + '%';
    const lag = $(`lag${k}`); const lw = parseFloat(lag.style.width || '100');
    lag.style.width = (lw > pct ? lw - (lw - pct) * 0.04 : pct) + '%';
    $(`fire${k}`).style.width = f.fire + '%';
    $(`fire${k}`).classList.toggle('ready', f.fire >= 20);
    const sp = $(`sp${k}`); sp.style.width = (f.sp / 2) + '%'; sp.classList.toggle('one', f.sp >= 100 && f.sp < 200); sp.classList.toggle('two', f.sp >= 200);
    $(`spl${k}`).textContent = f.sp >= 200 ? 'MAX' : f.sp >= 100 ? '1' : '';
  }
  $('timer').textContent = Math.ceil(game.timer);
  $('destr').textContent = world.destructionPct() + '%';
}

// ------------------------------------------------------------------ menu wiring
function selectBtn(group, val) { document.querySelectorAll(`[data-g="${group}"]`).forEach((b) => b.classList.toggle('sel', b.dataset.v === val)); }
document.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => {
  const g = b.dataset.g, v = b.dataset.v; game[g] = v; selectBtn(g, v);
  if (g === 'p1' && game.p2 === v) { game.p2 = v === 'cat' ? 'mouse' : 'cat'; selectBtn('p2', game.p2); }
  if (g === 'area' && env) {
    localStorage.setItem('mf_area', v);
    // a destroyed city can't be moved in place: reload straight into the new area
    if (world.boom.count > 0) { location.reload(); return; }
    env.setArea(+v);
  }
}));
selectBtn('p1', game.p1); selectBtn('p2', game.p2); selectBtn('mode', game.mode); selectBtn('diff', game.diff); selectBtn('area', game.area);
$('start').addEventListener('click', startMatch);
$('rematch').addEventListener('click', startMatch);
$('toMenu').addEventListener('click', toMenu);
$('pResume').addEventListener('click', () => setPause(false));
$('pRestart').addEventListener('click', () => { setPause(false); startMatch(); });
$('pRebuild').addEventListener('click', () => { if (env) { location.reload(); return; } world.reset(); setPause(false); });
document.querySelectorAll('[data-stage]').forEach((b) => {
  b.classList.toggle('sel', b.dataset.stage === STAGE);
  b.addEventListener('click', () => { if (b.dataset.stage === STAGE) return; localStorage.setItem('mf_stage', b.dataset.stage); location.href = location.pathname + '?stage=' + b.dataset.stage; });
});
$('pMenu').addEventListener('click', () => { setPause(false); toMenu(); });
function toMenu() {
  game.phase = 'menu'; setTimeOfDay('dusk'); superFX.clear(); for (const f of game.fighters) f.dispose(gscene); game.fighters = [];
  $('menu').classList.remove('hide'); $('hud').classList.add('hide'); $('over').classList.add('hide'); sfx.setFire(0);
}
function setPause(p) { if (game.phase === 'menu') return; game.paused = p; $('pause').classList.toggle('hide', !p); }
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') setPause(!game.paused);
  if (e.code === 'KeyH' && game.phase !== 'menu') $('help').classList.toggle('hide');
  if (e.code === 'Enter' && game.phase === 'menu') startMatch();
  if (e.code === 'KeyC' && env && game.phase !== 'menu') setCamMode(camMode + 1);
  if (e.code === 'Backquote') $('fpsBox').classList.toggle('hide');
  if (game.mode === 'train' && game.phase === 'fight') {
    const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5'].indexOf(e.code);
    if (k >= 0 && game.ais[1]) game.ais[1].mode = k;
    if (e.code === 'KeyR') trainReset();
  }
});

await preloadBodies();
await preloadCatZilla();
$('loading').remove();
requestAnimationFrame(tick);
{ const a = sessionStorage.getItem('mf_auto'); if (a) { sessionStorage.removeItem('mf_auto'); const o = JSON.parse(a); for (const k of ['p1', 'p2', 'mode', 'diff']) { game[k] = o[k]; selectBtn(k, o[k]); } startMatch(); } }
// debug handle
window.__game = { env, STAGE, setTimeOfDay, grade, step: () => frame(true), game, world, fx, camera, renderer, composer, scene, sun, bloom, superFX };

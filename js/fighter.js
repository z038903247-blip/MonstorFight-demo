// Fighter: input-driven state machine, combat, and procedural animation for the kaiju rigs
import * as THREE from 'three';
import { buildRig, PIV, HIP_Y } from './characters.js';
import { sfx } from './audio.js';
import { SUPER_NAMES } from './supers.js';

const GRAV = -42, TAU = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const wrap = (a) => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };
const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export const STATS = {
  cat: { name: '貓吉拉', r: 3.1, guard: { aLx: -0.7, aRx: -0.7, aLy: -1, aRy: 1, aLz: -0.6, aRz: 0.6, eL: -1.4, eR: -1.4, headX: 0.35, lean: 0.2, armS: 1.9 }, walk: 7.0, jump: 17.5, power: 1.1, fire: { len: 11, ang: 0.16, dps: 95 }, glide: false, color: '#7fb6ff' },
  mouse: { name: '王者鼠多拉', r: 3.9, guard: { aLx: -1.3, aRx: -1.3, aLy: -0.5, aRy: 0.5, aLz: -0.3, aRz: 0.3, eL: -1, eR: -1, headX: 0.3, lean: 0.2, armS: 2.1 }, walk: 7.6, jump: 18.5, power: 0.95, fire: { len: 9, ang: 0.24, dps: 85 }, glide: true, doubleJump: true, color: '#ffc061' },
};

const REST = {
  lean: 0.08, twist: 0, side: 0, bob: 0, headX: 0, headY: 0, headZ: 0,
  aLx: -0.5, aLy: 0, aLz: 0.28, eL: -0.8, aRx: -0.5, aRy: 0, aRz: -0.28, eR: -0.8, armS: 1,
  lLx: 0, kL: 0, lRx: 0, kR: 0, tailX: 0, tailWag: 0.25, wing: 0, wingZ: 0, mouth: 0, pain: 0, spinX: 0, yOff: 0, glow: 0,
};
const P = {
  block: { aLx: -1.55, aRx: -1.55, aLz: -0.45, aRz: 0.45, eL: -1.9, eR: -1.9, lean: 0.3, headX: 0.35, bob: -0.4, kL: 0.4, kR: 0.4, lLx: -0.35, lRx: -0.35 },
  hurt: { lean: -0.45, headX: -0.45, aLx: 0.3, aRx: 0.3, aLz: 1.0, aRz: -1.0, eL: -0.3, eR: -0.3, bob: -0.2, tailX: 0.4, mouth: 0.5, pain: 1 },
  charge: { headX: -0.5, lean: -0.3, aLz: 0.85, aRz: -0.85, aLx: -0.25, aRx: -0.25, eL: -0.5, eR: -0.5, mouth: 0.35, bob: 0.25, tailX: 0.4, wing: 0.6 },
  fire: { headX: 0.12, lean: 0.32, aLz: 0.7, aRz: -0.7, aLx: -0.6, aRx: -0.6, eL: -0.4, eR: -0.4, mouth: 1, tailX: 0.25, wing: -0.3, kL: 0.3, kR: 0.3, lLx: -0.25, lRx: -0.25 },
  jumpUp: { lLx: -0.8, kL: 1.3, lRx: -0.4, kR: 0.9, aLx: -2.3, aRx: -2.3, aLz: 0.5, aRz: -0.5, eL: -0.3, eR: -0.3, tailX: -0.3 },
  jumpDown: { lLx: -0.3, kL: 0.4, lRx: -0.2, kR: 0.3, aLx: -1.0, aRx: -1.0, aLz: 1.2, aRz: -1.2, eL: -0.3, eR: -0.3, tailX: 0.3 },
  curl: { lean: 0.7, aLx: -3.0, aRx: -3.0, eL: -0.4, eR: -0.4, lLx: -1.1, kL: 1.5, lRx: -1.1, kR: 1.5, tailX: 0.7, headX: 0.3 },
  slam: { lean: 0.5, aLx: -0.4, aRx: -0.4, aLz: 0.4, aRz: -0.4, eL: -0.2, eR: -0.2, lLx: -0.2, kL: 0.2, lRx: -0.2, kR: 0.2, tailX: 0.6, mouth: 0.8 },
  airkick: { lean: 0.55, lRx: -1.5, kR: 0, lLx: 0.4, kL: 1.4, aLx: 0.6, aRx: 0.6, aLz: 0.9, aRz: -0.9, eL: -0.2, eR: -0.2, tailX: 0.5, headX: 0.2 },
  land: { bob: -0.9, kL: 0.8, kR: 0.8, lLx: -0.45, lRx: -0.45, lean: 0.35, aLz: 0.8, aRz: -0.8 },
  down: { spinX: -1.5, yOff: -1.35, aLz: 1.3, aRz: -1.3, aLx: -0.3, aRx: -0.3, eL: -0.2, eR: -0.2, lLx: -0.6, lRx: -0.6, kL: 0.2, kR: 0.2, headX: -0.3, tailX: -0.4, mouth: 0.4, pain: 1 },
  tuck: { lean: 0.95, headX: 0.6, aLx: -1.3, eL: -2.1, aRx: -1.3, eR: -2.1, aLz: 0, aRz: 0, lLx: -1.5, kL: 1.7, lRx: -1.5, kR: 1.7, tailX: 0.9, yOff: -1.1, bob: 0.2 },
  grab: { aLx: -1.55, aRx: -1.55, aLz: -0.05, aRz: 0.05, eL: -0.25, eR: -0.25, lean: 0.4 },
  lift: { aLx: -3.0, aRx: -3.0, aLz: 0.25, aRz: -0.25, eL: -0.25, eR: -0.25, lean: -0.25, bob: 0.25, headX: -0.3, mouth: 0.6 },
  swing: { aLx: -1.0, aRx: -1.0, aLz: 0.2, aRz: -0.2, eL: -0.1, eR: -0.1, lean: 0.65, bob: -0.2 },
  victory: { aLx: -2.8, aRx: -2.8, aLz: 0.65, aRz: -0.65, eL: -0.35, eR: -0.35, headX: -0.55, lean: -0.22, mouth: 1, tailX: 0.5, tailWag: 0.8, wing: 0.8 },
};

const MOVES = {
  jab: { t0: 0.09, t1: 0.18, t2: 0.36, dmg: 42, kb: 5, up: 0, stun: 0.34, anchor: 'handL', r: 1.7, next: 'cross', lunge: 6, wdmg: 70,
    wind: { aLx: -0.3, eL: -1.5, twist: 0.25 }, strike: { aLx: -1.7, eL: -0.05, aLz: 0.1, twist: -0.4, lean: 0.32, headY: -0.1 } },
  cross: { t0: 0.1, t1: 0.2, t2: 0.4, dmg: 52, kb: 6, up: 0, stun: 0.38, anchor: 'handR', r: 1.8, next: 'upper', lunge: 7, wdmg: 80,
    wind: { aRx: -0.3, eR: -1.5, twist: -0.3 }, strike: { aRx: -1.75, eR: -0.05, aRz: -0.1, twist: 0.45, lean: 0.35, headY: 0.1 } },
  upper: { t0: 0.17, t1: 0.3, t2: 0.64, dmg: 88, kb: 8, up: 16, launch: true, heavy: true, anchor: 'handL', r: 2.0, lunge: 4, wdmg: 110,
    wind: { aLx: 0.3, eL: -1.7, lean: 0.4, bob: -0.6, twist: 0.35 }, strike: { aLx: -2.9, eL: -0.3, lean: -0.25, bob: 0.6, twist: -0.25, headX: -0.3 } },
  kick: { t0: 0.17, t1: 0.3, t2: 0.6, dmg: 80, kb: 16, up: 6, launch: true, heavy: true, anchor: 'footR', r: 2.0, lunge: 3, wdmg: 120,
    wind: { lRx: -0.6, kR: 1.3, lean: -0.1, aLz: 0.6, aRz: -0.6 }, strike: { lRx: -1.6, kR: 0, lean: -0.5, aLz: 0.95, aRz: -0.95, bob: 0.35, tailX: 0.35 } },
  tail: { t0: 0.2, t1: 0.52, t2: 0.82, dmg: 95, kb: 15, up: 8, launch: true, heavy: true, anchor: 'tail', r: 2.1, lunge: 0, wdmg: 130,
    wind: { twist: 0.6, lean: 0.25, tailX: 0.1 }, strike: { tailX: 0.45, tailWag: 0, lean: 0.35, aLz: 0.95, aRz: -0.95, twist: -0.2 } },
  airkick: { t0: 0.06, t1: 9, t2: 9, dmg: 90, kb: 14, up: 8, launch: true, heavy: true, high: true, anchor: 'footR', r: 2.2, wdmg: 120 },
};
// KOF additions (built from the base poses)
MOVES.tail.spin = true; MOVES.jab.next = 'cross'; MOVES.cross.next = null;
MOVES.strong = { t0: 0.13, t1: 0.24, t2: 0.5, dmg: 72, kb: 9, up: 0, stun: 0.45, heavy: true, anchor: 'handR', r: 1.9, lunge: 8, wdmg: 100,
  wind: { aRx: -0.2, eR: -1.6, twist: -0.45, bob: -0.15 }, strike: { aRx: -1.8, eR: 0, aRz: -0.1, twist: 0.6, lean: 0.5, headY: 0.1 } };          // C 重拳
MOVES.lkick = { t0: 0.08, t1: 0.17, t2: 0.34, dmg: 38, kb: 4, up: 0, stun: 0.3, anchor: 'footR', r: 1.8, lunge: 4, wdmg: 60,
  wind: { lRx: -0.4, kR: 1.0, aLz: 0.3, aRz: -0.3 }, strike: { lRx: -1.15, kR: 0.1, lean: -0.2, aLz: 0.5, aRz: -0.5 } };                         // B 輕腳
MOVES.cjab = { ...MOVES.jab, crouch: true, next: null, dmg: 34, lunge: 3 };                                                                     // 2A
MOVES.ckick = { ...MOVES.lkick, crouch: true, low: true, dmg: 32, r: 1.7, strike: { lRx: -1.3, kR: 0.05, lean: 0.1 } };                          // 2B (low)
MOVES.upper.crouch = true;                                                                                                                      // 2C anti-air
MOVES.sweep = { ...MOVES.tail, low: true, up: 6, kb: 10, crouch: true, dmg: 80 };                                                               // 2D 尾掃 (low, knockdown)
MOVES.blow = { t0: 0.2, t1: 0.32, t2: 0.72, dmg: 85, kb: 28, up: 7, launch: true, heavy: true, anchor: 'handR', r: 2.2, lunge: 12, wdmg: 220,
  wind: { aRx: 0.25, eR: -1.7, twist: -0.65, lean: -0.15, bob: -0.3 }, strike: { aRx: -1.85, eR: 0, twist: 0.75, lean: 0.6, headY: 0.1 } };       // CD 吹飛
MOVES.dpA = { ...MOVES.upper, crouch: false, rise: 11, dmg: 80, lunge: 5, inv: 0.12 };                                                          // 623A 昇龍
MOVES.dpC = { ...MOVES.upper, crouch: false, rise: 16, dmg: 110, up: 20, lunge: 7, inv: 0.18, t2: 0.75 };                                       // 623C
MOVES.spinB = { ...MOVES.tail, lunge: 8, dmg: 70 };                                                                                             // 214B 迴旋尾
MOVES.spinD = { ...MOVES.tail, lunge: 13, dmg: 95, kb: 18 };                                                                                    // 214D
const SPECIAL = new Set(['dm', 'sdm', 'dpA', 'dpC', 'spinB', 'spinD', 'fireA', 'fireC']);
const ATTACKING = new Set(['atk', 'airkick', 'pound', 'rushDash', 'fire', 'fireCharge', 'superBeam', 'superCharge', 'grab']);
const FREE = new Set(['idle', 'walk', 'block', 'crouch']);
const LOW = new Set(['down', 'ko', 'roll', 'getup', 'launched', 'grabbed', 'rushed']);
const HELD = new Set(['grabbed', 'rushed']);
export const ROAM_MAX = 45;   // max separation while roaming (game units, ≈210 m)
const LIFT = 0.45, TECH_T = 0.3;   // throw: lift phase, KOF throw-escape window (press C or D)
export const SP_MAX = 200, SP_RUSH = 100;

export class Fighter {
  constructor(kind, scene, index) {
    this.kind = kind; this.index = index; this.st = STATS[kind]; this.name = this.st.name;
    this.rig = buildRig(kind); scene.add(this.rig.root); this.space = scene;
    // positions in the fighters' own (game-unit) space - the stage may scale/offset that space
    this.rig.root.traverse((o) => { o.gp = (v) => scene.worldToLocal(o.getWorldPosition(v)); });
    this.pos = this.rig.root.position; this.vel = new THREE.Vector3(); this.facing = 0;
    this.radius = this.st.r ?? 2.7; this.height = 9.8;
    this.guardPose = { ...P.block, ...(this.st.guard || {}) };   // boxing guard: fists in front of the face (fitted per model)
    this.light = new THREE.PointLight(kind === 'cat' ? 0x8ac0ff : 0xffb040, 0, 45, 1.4); scene.add(this.light);
    this.cur = { ...REST }; this.tp = { ...REST };
    this.reset(new THREE.Vector3(), 0);
  }
  dispose(scene) { scene.remove(this.rig.root); scene.remove(this.light); }
  reset(pos, facing) {
    this.pos.copy(pos); this.vel.set(0, 0, 0); this.facing = facing; this.hp = 1000; this.maxHp = 1000; this.fire = 100; this.sp = this.sp ?? 0; this.rushVictim = null; this.beamKeys = []; this.finalPillar = false;
    this.state = 'idle'; this.stateT = 0; this.t = Math.random() * 10; this.onGround = true; this.invuln = 0; this.buf = null;
    this.comboCount = 0; this.stun = 0; this.victim = null; this.grabber = null; this.burnT = 0; this.walkPhase = 0; this.gmul = 1; this.yaw = 0;
    this.hitSet = new Set(); this.fireFlinch = 0; this.moveIntent = null; this.landT = 0.15;
    Object.assign(this.cur, REST);
  }
  get fwd() { return _v3.set(Math.sin(this.facing), 0, Math.cos(this.facing)); }
  enter(s) {
    if (!FREE.has(s)) this.running = false;
    if (this.state === 'rush' && s !== 'rush' && this.rushVictim) { const v = this.rushVictim; this.rushVictim = null; v.grabber = null; if (v.state === 'rushed') { v.enter('launched'); v.onGround = false; v.vel.set(0, 6, 0); } }
    if (this.state === 'superBeam' && s !== 'superBeam') this.endBeams();
    if (this.state === 'throwing' && s !== 'throwing' && this.victim) { this.victim.grabber = null; if (this.victim.state === 'grabbed') { this.victim.enter('launched'); this.victim.vel.set(0, 4, 0); } this.victim = null; }
    this.state = s; this.stateT = 0; this.hitDone = false; this.hitSet = new Set(); this.grabChecked = false; this.released = false;
    if (FREE.has(s)) this.comboCount = 0;
  }
  turnTo(a, rate, dt) { this.facing = wrap(this.facing + clamp(wrap(a - this.facing), -rate * dt, rate * dt)); }
  walkTo(m, dt, k = 1) {
    const sp = this.st.walk * k, a = Math.min(1, dt * (m ? 5 : 7));   // heavy body: slow to get going and to stop
    this.vel.x += ((m ? m.x * sp : 0) - this.vel.x) * a; this.vel.z += ((m ? m.z * sp : 0) - this.vel.z) * a;
  }
  // a foot plants every half stride: ground thump, dust under that foot, a little camera jolt
  footstep(prev, k = 1) {
    if (Math.floor(prev / Math.PI) === Math.floor(this.walkPhase / Math.PI) || !this.onGround || !this.ctx) return;
    const side = Math.floor(this.walkPhase / Math.PI) % 2 ? 1 : -1, f = this.fwd, r = this.radius * 0.45;
    this.ctx.fx.dust(_v2.set(this.pos.x + f.z * r * side, this.pos.y + 0.2, this.pos.z - f.x * r * side), 3 + 2 * k, 1.2 + k, 1.8);
    this.ctx.game.shake(0.07 * k); sfx.step?.(0.5 * k);
    this.stepDip = 1;
  }
  breakFree(g, ctx) {
    const d = new THREE.Vector3(this.pos.x - g.pos.x, 0, this.pos.z - g.pos.z); if (d.lengthSq() < 1e-4) d.copy(g.fwd); d.normalize();
    const mid = new THREE.Vector3((this.pos.x + g.pos.x) / 2, g.pos.y + 5, (this.pos.z + g.pos.z) / 2);
    g.victim = null; g.released = true; this.grabber = null; this.mash = 0;
    const gap = g.radius + this.radius + 0.6;
    this.pos.set(g.pos.x + d.x * gap, g.pos.y, g.pos.z + d.z * gap); this.vel.set(0, 0, 0); this.onGround = true;
    this.facing = Math.atan2(-d.x, -d.z); this.stepDir = d.clone(); this.enter('step'); this.invuln = 0.35;
    g.enter('blockstun'); g.stun = 0.4; g.vel.set(-d.x * 9, 0, -d.z * 9);
    ctx.fx.impact(mid, 'escape'); sfx.block(); ctx.game.hitstop(0.07); ctx.game.shake(0.35); ctx.game.escape?.(this);
  }
  // set on fire by an opponent's flame (style = whose fire: cat burns blue, Rodora gold)
  ignite(t, style) { this.burnT = Math.max(this.burnT, t); this.burnStyle = style; }
  // flames cling to the body: spawn at the actual joints so the fire follows the limbs and rises off them
  burnBody(dt, fx) {
    const j = this.rig.j;
    if (!this.burnPts) this.burnPts = [j.head, j.torso, j.hips, j.armL.el, j.armR.el, j.armL.hand, j.armR.hand, j.legL.kn, j.legR.kn, j.tail[2], j.tail[Math.min(5, j.tail.length - 1)]].filter(Boolean);
    const k = Math.min(1, this.burnT / 0.8), n = Math.ceil(dt * 110 * k), fl = this.burnStyle === 'cat' ? fx.flameBlue : fx.flame;
    for (let i = 0; i < n; i++) {
      this.burnPts[(Math.random() * this.burnPts.length) | 0].gp(_v3);
      fl.call(fx, _v3.set(_v3.x + (Math.random() - 0.5) * 1.6, _v3.y + (Math.random() - 0.3) * 1.2, _v3.z + (Math.random() - 0.5) * 1.6), 1.8 + Math.random() * 1.2);
    }
    if (Math.random() < dt * 6) fx.steam?.(_v3.set(this.pos.x, this.pos.y + this.height * 0.8, this.pos.z));
  }
  // white hit-flash on the body (decays in real time, so it shows through the hit-stop freeze)
  flash(k = 1) { this.flashV = Math.max(this.flashV || 0, k); }
  tickFlash(dt) {
    if (!this.flashU) { this.flashU = []; this.rig.root.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) if (m.userData.hitFlash) this.flashU.push(m.userData.hitFlash); }); }
    const v = this.flashV = Math.max(0, (this.flashV || 0) - dt * 7);
    for (const u of this.flashU) u.value = v * v;
    // burning: body glows in the fire's colour from the rim, flickering
    if (!this.burnU) { this.burnU = []; this.rig.root.traverse((o) => { if (o.material) for (const m of [].concat(o.material)) if (m.userData.burn) this.burnU.push(m.userData.burn); }); }
    const b = this.burnT > 0 ? Math.min(1, this.burnT / 0.6) * (0.75 + 0.25 * Math.sin(this.t * 31) * Math.sin(this.t * 17)) : 0;
    for (const u of this.burnU) if (this.burnStyle === 'cat') u.value.setRGB(0.15 * b, 0.45 * b, 1.4 * b); else u.value.setRGB(1.5 * b, 0.55 * b, 0.08 * b);
  }
  isCrouched() { return this.crouching && ['crouch', 'block', 'blockstun'].includes(this.state) || (this.state === 'atk' && MOVES[this.move]?.crouch && this.stateT < (MOVES[this.move].t1 || 0)); }
  lowThreat() { return this.state === 'atk' && !!MOVES[this.move]?.low; }

  // ---- KOF command input (humans): numpad directions relative to the opponent + 4 buttons, fed every frame in real time
  feed(I, now, opp, camRight) {
    const C = this.cmd || (this.cmd = { hist: [], dir: 5, upT: -9, rel6: -9, rel4: -9, rel2: -9, pend: [], ev: null, side: 1, shortHop: -9, move: new THREE.Vector3(), camR: new THREE.Vector3(1, 0, 0) });
    C.move.copy(I.move); C.camR.copy(camRight);
    const sc = (opp.pos.x - this.pos.x) * camRight.x + (opp.pos.z - this.pos.z) * camRight.z;
    if (Math.abs(sc) > 0.4) C.side = sc > 0 ? 1 : -1;
    const x = Math.abs(I.sx) > 0.5 ? Math.sign(I.sx) * C.side : 0, y = Math.abs(I.sy) > 0.5 ? Math.sign(I.sy) : 0, d = 5 + x + 3 * y;
    if (d !== C.dir) {
      if (d === 6 && C.dir === 5 && now - C.rel6 < 0.25) C.ev = { e: 'run', t: now };          // 66 run
      if (d === 4 && C.dir === 5 && now - C.rel4 < 0.25) C.ev = { e: 'back', t: now };         // 44 backstep
      if (d === 2 && C.dir === 5 && now - C.rel2 < 0.25) C.ev = { e: 'sideOut', t: now };      // 22 sidestep out of the screen
      if (C.dir === 6) C.rel6 = now; if (C.dir === 4) C.rel4 = now; if (C.dir === 2) C.rel2 = now;
      if (d >= 7 && C.dir < 7) C.ev = { e: 'sideIn', t: now };                                  // up: sidestep into the screen (hold = keep circling)
      C.hist.push({ d, t: now }); if (C.hist.length > 24) C.hist.shift();
      C.dir = d;
    }
    // Space jump: direction from the held left/right; tap = short hop; down-then-jump = hyper hop
    if (I.jump) { C.ev = { e: 'jump', t: now, jx: x, hyper: d <= 3 || C.hist.some((h) => h.d <= 3 && now - h.t < 0.16) }; C.upT = now; C.spaceJ = true; }
    if (C.spaceJ && !I.jumpHeld) { C.spaceJ = false; if (now - C.upT < 0.1) C.shortHop = now; }
    C.upHeld = !!I.jumpHeld;
    for (const b of ['A', 'B', 'C', 'D']) if (I[b]) C.pend.push({ b, t: now, d });
    // input log for the practice-mode display: one line per direction change / button press
    const pb = ['A', 'B', 'C', 'D'].filter((b) => I[b]).join('+') + (I.jump ? (I.A || I.B || I.C || I.D ? '+' : '') + '跳' : '');
    if (pb || d !== C.logD) { (this.inLog || (this.inLog = [])).push({ d, b: pb }); if (this.inLog.length > 30) this.inLog.shift(); C.logD = d; }
    // presses resolve after a 2-frame grace window so A+B / C+D register together (using the direction held at the press)
    if (C.pend.length && now - C.pend[0].t >= 0.034) {
      const set = new Set(C.pend.map((q) => q.b)), t0 = C.pend[0].t, d0 = C.pend[0].d; C.pend.length = 0;
      this.buf = { b: this.resolve(set, t0, d0), t: 0.25 };
    }
  }
  motion(pat, win, now) {
    const H = this.cmd.hist; let i = pat.length - 1;
    for (let k = H.length - 1; k >= 0 && i >= 0; k--) { if (now - H[k].t > win) break; if (H[k].d === pat[i]) i--; }
    return i < 0;
  }
  resolve(set, now, d = this.cmd.dir) {
    const P = set.has('A') || set.has('C'), K = set.has('B') || set.has('D');
    if (this.motion([2, 3, 6, 2, 3, 6], 1.0, now)) { if (P) return 'dm'; if (K) return 'sdm'; }      // 236236+P 亂舞 / +K 超必殺
    if (set.has('C') && set.has('D')) return 'CD';                                                  // 吹飛攻擊
    if (set.has('A') && set.has('B')) return d === 4 || d === 7 || d === 1 ? 'AB4' : 'AB6';         // 前/後翻滾
    if (P && this.motion([6, 2, 3], 0.45, now)) return set.has('C') ? 'dpC' : 'dpA';
    if (K && this.motion([2, 1, 4], 0.45, now)) return set.has('D') ? 'spinD' : 'spinB';
    if (P && this.motion([2, 3, 6], 0.45, now)) return set.has('C') ? 'fireC' : 'fireA';
    const hv = set.has('C') ? 'C' : set.has('D') ? 'D' : null;
    if (hv && (d === 6 || d === 4)) return (d === 6 ? 'thF' : 'thB') + hv;                         // 6/4 + C/D near = throw
    const b = hv || (set.has('A') ? 'A' : 'B');
    return (d <= 3 ? '2' : '') + b;
  }
  aiActions(I, toOpp) {
    if (I.super) return 'sdm'; if (I.rush) return 'dm'; if (I.throw) return 'thFC';
    if (I.punch) return this.state === 'atk' || Math.random() < 0.6 ? 'A' : 'C';
    if (I.kick) return Math.random() < 0.4 ? 'B' : 'D';
    if (I.tail) return Math.random() < 0.5 ? '2D' : 'spinD';
    if (I.roll) return I.move.dot(toOpp) < -0.2 ? 'AB4' : 'AB6';
    const fe = I.fire && !this.aiFire; this.aiFire = I.fire; if (fe) return 'fireC';
    return null;
  }
  act(b, ctx, oppAng, dist) {
    const ok = this.act0(b, ctx, oppAng, dist);
    if (ok) this.lastAct = { b: b.startsWith('th') && this.state !== 'throwing' ? b[3] : b, t: performance.now() / 1000 };
    return ok;
  }
  act0(b, ctx, oppAng, dist) {
    const toOpp = new THREE.Vector3(Math.sin(oppAng), 0, Math.cos(oppAng));
    switch (b) {
      case 'sdm': if (this.sp < SP_MAX) return false;
        this.sp -= SP_MAX; this.enter('superCharge'); this.invuln = 1.2; this.facing = oppAng; ctx.game.superStart?.(this, SUPER_NAMES[this.kind].super, 1.1); sfx.roar(); return true;
      case 'dm': if (this.sp < SP_RUSH) return false;
        this.sp -= SP_RUSH; this.enter('rushDash'); this.facing = oppAng; ctx.game.superStart?.(this, SUPER_NAMES[this.kind].rush, 0.35); sfx.roar(); return true;
      case 'CD': this.startMove('blow', oppAng); return true;
      case 'AB6': case 'AB4': this.rollDir = b === 'AB6' ? toOpp : toOpp.negate(); this.enter('roll'); this.invuln = 0.42; sfx.whoosh(); return true;
      case 'dpA': case 'dpC': case 'spinB': case 'spinD': this.startMove(b, oppAng); if (MOVES[b].inv) this.invuln = MOVES[b].inv; return true;
      case 'fireA': case 'fireC': if (this.fire < 20) return false; this.fireDur = b === 'fireC' ? 0.75 : 0.42; this.enter('fireCharge'); this.facing = oppAng; sfx.roar(); return true;
      case 'thFC': case 'thFD': case 'thBC': case 'thBD':
        if (this.tryThrow(ctx, dist, oppAng, b[2] === 'B')) return true;
        this.startMove(b[3] === 'C' ? 'strong' : 'kick', oppAng); return true;
      case 'A': this.startMove('jab', oppAng); return true;
      case 'B': this.startMove('lkick', oppAng); return true;
      case 'C': this.startMove('strong', oppAng); return true;
      case 'D': this.startMove('kick', oppAng); return true;
      case '2A': this.startMove('cjab', oppAng); return true;
      case '2B': this.startMove('ckick', oppAng); return true;
      case '2C': this.startMove('upper', oppAng); return true;
      case '2D': this.startMove('sweep', oppAng); return true;
    }
    return false;
  }
  tryThrow(ctx, dist, oppAng, back) {
    const opp = ctx.opp;
    if (!(dist < this.radius + opp.radius + 2.4 && opp.onGround && opp.invuln <= 0 && !['launched', 'down', 'getup', 'grabbed', 'ko', 'roll', 'rushed', 'hitstun', 'blockstun'].includes(opp.state))) return false;
    this.facing = oppAng; this.victim = opp; opp.enter('grabbed'); opp.grabber = this; opp.comboCount = 0;
    this.enter('throwing'); this.victim = opp; this.throwBack = back; this.flipped = false; sfx.roar();
    const gp = new THREE.Vector3(opp.pos.x - (opp.pos.x - this.pos.x) * 0.35, this.pos.y + 5, opp.pos.z - (opp.pos.z - this.pos.z) * 0.35);
    ctx.fx.impact(gp, 'grab'); opp.flash(0.6); sfx.block(); ctx.game.hitstop(0.08); ctx.game.shake(0.4); ctx.game.punch?.(0.3);
    return true;
  }
  doJump(jx, hyper, toOpp) {
    this.enter('jump'); this.onGround = false; this.pos.y += 0.05; this.hopCut = false;
    this.vel.y = this.st.jump * (hyper ? 0.8 : 1);
    const sp = this.st.walk * 1.15 * (hyper ? 1.9 : 1);
    this.vel.x = toOpp.x * jx * sp; this.vel.z = toOpp.z * jx * sp;
  }
  hurtTest(p, r) {
    if (HELD.has(this.state)) return false;
    const h = LOW.has(this.state) ? 5 : this.isCrouched() ? 6.2 : this.height;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    return dx * dx + dz * dz < (r + this.radius) ** 2 && p.y > this.pos.y - r && p.y < this.pos.y + h + r;
  }
  anchorPts(anchor, r) {
    const j = this.rig.j;
    if (anchor === 'tail') return [3, 5, 7, 8].map((i) => ({ p: j.tail[Math.min(i, j.tail.length - 1)].gp(new THREE.Vector3()), r: r }));
    const o = anchor === 'handL' ? j.armL.hand : anchor === 'handR' ? j.armR.hand : anchor === 'footR' ? j.legR.foot : j.legL.foot;
    return [{ p: o.gp(new THREE.Vector3()), r }];
  }

  // ------------------------------------------------------------------ main update
  update(dt, intent, ctx) {
    this.ctx = ctx;
    const { opp, world, fx } = ctx;
    this.t += dt; this.stateT += dt; this.invuln -= dt; this.flapT = (this.flapT || 0) - dt;
    if (this.onGround) this.airJumped = false; this.fireFlinch -= dt; this.burnT -= dt;
    if (!['fire', 'fireCharge'].includes(this.state)) this.fire = Math.min(100, this.fire + 9 * dt);
    if (intent?.ai) { const a = this.aiActions(intent, _v.set(opp.pos.x - this.pos.x, 0, opp.pos.z - this.pos.z).normalize()); if (a) this.buf = { b: a, t: 0.2 }; }
    if (this.buf && (this.buf.t -= dt) <= 0) this.buf = null;
    const dx = opp.pos.x - this.pos.x, dz = opp.pos.z - this.pos.z, dist = Math.hypot(dx, dz), oppAng = Math.atan2(dx, dz);
    const m = intent ? intent.move : _v.set(0, 0, 0);
    this.moveIntent = null; this.yaw = 0;
    const s = this.state, T = this.stateT;
    if (FREE.has(s) && !this.onGround) this.enter('jump');

    switch (this.state) {
      case 'idle': case 'walk': case 'block': case 'crouch': {
        const C = this.cmd, ai = !!intent?.ai, now = performance.now() / 1000;
        const toOpp = new THREE.Vector3(Math.sin(oppAng), 0, Math.cos(oppAng));
        // held direction (KOF numpad, 6 = toward the opponent): 4/1 guard, 1/2/3 crouch
        let x = 0, crouch = false, guard = false;
        if (ai) { const f = m.x * toOpp.x + m.z * toOpp.z; x = Math.abs(f) > 0.3 ? Math.sign(f) : 0; guard = !!intent.block; crouch = guard && opp.lowThreat() && !intent.standOnly; if (guard) x = Math.min(0, x); }
        // far apart = free roam through the city (arrows move relative to the screen); close = KOF fighting controls
        const roam = !ai && !!C && (this.roam = dist > (this.roam ? 20 : 25));
        if (!roam) this.turnTo(oppAng, 10, dt);
        let sideIn = null, upHeld = false;
        if (!ai && C && !roam) {
          const d = C.dir; x = d % 3 === 0 ? 1 : d % 3 === 1 ? -1 : 0; crouch = d <= 3; guard = d === 4 || d === 1; upHeld = d >= 7;
          // "into the screen", perpendicular to the line between the two
          sideIn = new THREE.Vector3(toOpp.z, 0, -toOpp.x); if (sideIn.x * C.camR.z - sideIn.z * C.camR.x < 0) sideIn.negate();
        }
        this.guard = guard; this.crouching = crouch;
        const b = this.buf?.b;
        if (b) { this.buf = null; if (this.act(b, ctx, oppAng, dist)) break; }
        // events: jump (Space), 66 run, 44 backstep, up = sidestep in, 22 = sidestep out
        let ev = null;
        if (ai) { if (intent.jump) ev = { e: 'jump', jx: x, hyper: false }; else if (intent.dash && x > 0) ev = { e: 'run' }; }
        else if (C?.ev && now - C.ev.t < 0.15) { ev = C.ev; C.ev = null; }
        if (ev?.e === 'jump') {
          this.doJump(ev.jx, ev.hyper, toOpp);
          if (roam && C.move.lengthSq() > 0.04) { const sp = this.st.walk * 2.0; this.vel.x = C.move.x * sp; this.vel.z = C.move.z * sp; }
          sfx.whoosh(); break;
        }
        if (roam) {   // free movement: run where the arrows point, face the way you're going
          let mv = C.move.lengthSq() > 0.04 ? C.move.clone().setY(0) : null;
          // leash: can't run further away than ROAM_MAX (the camera has to keep both monsters in shot)
          if (mv && dist > ROAM_MAX - 4) { const out = -(mv.x * toOpp.x + mv.z * toOpp.z); if (out > 0) { mv.addScaledVector(toOpp, out * Math.min(1, (dist - ROAM_MAX + 4) / 4)); if (mv.lengthSq() < 0.01) mv = null; } }
          this.walkTo(mv, dt, 2.1);
          if (mv) {
            this.turnTo(Math.atan2(mv.x, mv.z), 7, dt); this.moveIntent = mv; this.running = true;
            const wp = this.walkPhase; this.walkPhase += Math.hypot(this.vel.x, this.vel.z) * dt * 1.05; this.footstep(wp, 2);
            if (Math.random() < dt * 6) fx.dust(_v2.set(this.pos.x, this.pos.y + 0.3, this.pos.z), 2, 1, 1.5);
          } else this.running = false;
          const ns = mv ? 'walk' : 'idle'; if (this.state !== ns) { this.state = ns; this.comboCount = 0; }
          break;
        }
        if (ev?.e === 'back') { this.stepDir = toOpp.clone().negate(); this.running = false; this.enter('step'); sfx.whoosh(); break; }
        if (sideIn && (ev?.e === 'sideIn' || ev?.e === 'sideOut')) { this.stepDir = ev.e === 'sideIn' ? sideIn.clone() : sideIn.clone().negate(); this.running = false; this.enter('step'); sfx.whoosh(); break; }
        if (ev?.e === 'run') this.running = true;
        if (x <= 0 || crouch) this.running = false;
        // KOF guard: holding back while the opponent is attacking = guard (stand, or crouch with down-back); otherwise just walk back
        const threat = ATTACKING.has(opp.state) && dist < (['fire', 'fireCharge', 'superBeam', 'superCharge'].includes(opp.state) ? 32 : 16);
        if (guard && threat) { if (this.state !== 'block') this.enter('block'); this.walkTo(null, dt); break; }
        if (crouch) { if (this.state !== 'crouch') { this.state = 'crouch'; this.stateT = 0; } this.walkTo(null, dt); break; }
        // holding up = keep circling around the opponent (sidewalk), can be mixed with forward / back
        const mv = x || upHeld ? toOpp.multiplyScalar(x) : null;
        if (mv && upHeld) mv.addScaledVector(sideIn, 1).normalize();
        this.walkTo(mv, dt, this.running ? 2.3 : upHeld ? 0.85 : x < 0 ? 0.8 : 1);
        if (this.running && Math.random() < dt * 6) fx.dust(_v2.set(this.pos.x, this.pos.y + 0.3, this.pos.z), 2, 1, 1.5);
        if (mv) { this.moveIntent = mv; const wp = this.walkPhase; this.walkPhase += Math.hypot(this.vel.x, this.vel.z) * dt * 1.05; this.footstep(wp, this.running ? 2 : 1); }
        const ns = mv ? 'walk' : 'idle'; if (this.state !== ns) { this.state = ns; this.comboCount = 0; }
        break;
      }
      case 'jump': {
        this.turnTo(oppAng, 5, dt);
        const C = this.cmd, ai = !!intent?.ai;
        if (ai) {   // the CPU keeps a little air control; players get KOF's fixed arcs
          this.vel.x += (m.x * this.st.walk - this.vel.x) * Math.min(1, dt * 2.5);
          this.vel.z += (m.z * this.st.walk - this.vel.z) * Math.min(1, dt * 2.5);
        }
        if (C && !this.hopCut && C.shortHop > C.upT && this.vel.y > 0 && T < 0.2) { this.hopCut = true; this.vel.y *= 0.6; }   // short hop
        const b = this.buf?.b;
        const P = b && /^2?[AC]$/.test(b), K = b && /^2?[BD]$/.test(b);
        const again = ai ? intent.jump : (C?.ev?.e === 'jump' && performance.now() / 1000 - C.ev.t < 0.15);
        if (P && this.pos.y > 2) { this.buf = null; this.enter('pound'); sfx.whoosh(); break; }
        if (again && this.st.doubleJump && !this.airJumped && T > 0.12) {   // King Rodora: wing-beat double jump (jump again in the air)
          if (C) C.ev = null;
          this.airJumped = true; this.flapT = 1.3; this.stateT = 0;
          this.vel.y = this.st.jump * 0.9; this.gmul = 1; sfx.whoosh();
          for (let i = 0; i < 2; i++) fx.dust(_v2.set(this.pos.x, Math.max(0.3, this.pos.y - 1), this.pos.z), 5, 3, 2);
          break;
        }
        if (K) { this.buf = null; this.enter('airkick'); this.facing = oppAng; const f = this.fwd; this.vel.set(f.x * 19, Math.min(this.vel.y, 3), f.z * 19); sfx.whoosh(); break; }
        const upHeld = ai ? intent.jumpHeld : !!C?.upHeld;
        if (this.flapT > 0 && this.airJumped && this.vel.y < 3) {   // hover on wing beats after the double jump
          this.gmul = 0.12; this.vel.y = Math.max(this.vel.y, -1.2);
          if ((this.flapT % 0.21) < dt && this.pos.y < 9) fx.dust(_v2.set(this.pos.x, 0.4, this.pos.z), 3, 2.5, 1.8);   // downdraft on the ground
        } else if (this.st.glide && upHeld && this.vel.y < 0) { this.gmul = 0.3; this.vel.y = Math.max(this.vel.y, -6); }
        break;
      }
      case 'atk': {
        const mv = MOVES[this.move];
        this.walkTo(null, dt);
        if (T < mv.t0 + 0.05 && mv.lunge) { const f = this.fwd; this.vel.x = f.x * mv.lunge; this.vel.z = f.z * mv.lunge; }
        if (mv.spin) this.yaw = TAU * ease((T - mv.t0 + 0.06) / (mv.t1 - mv.t0 + 0.06));
        if (mv.rise && !this.rose && T >= mv.t0 - 0.04) { this.rose = true; this.onGround = false; this.pos.y += 0.05; this.vel.y = mv.rise; }
        if (T >= mv.t0 && T <= mv.t1) this.activeHit(mv, ctx);
        if (mv.next && this.buf?.b === 'A' && T >= mv.t0 + 0.04) { this.buf = null; this.startMove(mv.next, oppAng); break; }
        // KOF cancel: a normal that connected can be cancelled into a special / super
        if (this.hitDone && this.buf && SPECIAL.has(this.buf.b) && T < mv.t2) { const b = this.buf.b; this.buf = null; if (this.act(b, ctx, oppAng, dist)) break; }
        if (T >= mv.t2) this.enter('idle');
        break;
      }
      case 'airkick': {
        if (T > MOVES.airkick.t0) this.activeHit(MOVES.airkick, ctx);
        this.gmul = 1.25;
        break;
      }
      case 'pound': {
        if (T < 0.16) { this.vel.set(this.vel.x * 0.5, 3, this.vel.z * 0.5); }
        else {
          this.vel.y = -38;
          const feet = _v2.set(this.pos.x, this.pos.y + 0.5, this.pos.z);
          if (!this.hitDone && opp.hurtTest(feet, 1.8)) { this.hitDone = true; this.strike(opp, { dmg: 115, kb: 7, up: 10, launch: true, heavy: true, high: true }, feet); }
        }
        break;
      }
      case 'fireCharge': {
        this.walkTo(null, dt); this.turnTo(oppAng, 6, dt);
        if (Math.random() < 0.8) for (const fp of this.rig.j.firePts) fx.chargeGlow(fp.gp(_v2), this.kind);
        if (T >= 0.22) this.enter('fire');
        break;
      }
      case 'fire': {
        this.walkTo(null, dt); this.turnTo(oppAng, 1.3, dt);
        this.fire -= 34 * dt;
        this.breathe(dt, ctx);
        if (T > (this.fireDur || 0.6) || this.fire <= 0) this.enter('fireEnd');
        break;
      }
      case 'fireEnd': this.walkTo(null, dt); if (T > 0.3) this.enter('idle'); break;
      case 'step': {                                   // quick dash back / sideways (no roll, stays facing the opponent)
        this.turnTo(oppAng, 10, dt);
        const k = T / 0.32, sp = 24 * (1 - k) + 4;
        this.vel.x = this.stepDir.x * sp; this.vel.z = this.stepDir.z * sp;
        if (T < 0.06 && Math.random() < 0.6) fx.dust(_v2.set(this.pos.x, this.pos.y + 0.3, this.pos.z), 3, 1.5, 1.6);
        if (T >= 0.32) this.enter('idle');
        break;
      }
      case 'roll': {
        const k = T / 0.55, sp = 22 * (1 - k) + 6;
        this.vel.x = this.rollDir.x * sp; this.vel.z = this.rollDir.z * sp;
        if (T >= 0.55) this.enter('idle');
        break;
      }
      case 'grab': {
        this.walkTo(null, dt);
        if (T >= 0.12 && !this.grabChecked) {
          this.grabChecked = true;
          const front = Math.cos(wrap(oppAng - this.facing)) > 0.4;
          if (dist < this.radius + opp.radius + 1.2 && front && opp.onGround && opp.invuln <= 0 && !['launched', 'down', 'getup', 'grabbed', 'ko', 'roll'].includes(opp.state)) {
            this.victim = opp; opp.enter('grabbed'); opp.grabber = this; opp.comboCount = 0; opp.mash = 0; this.enter('throwing'); this.victim = opp; sfx.roar();
            this.facing = oppAng;
            // the grab itself is the impact moment: grip flash where the hands clamp on, short freeze
            const gp = new THREE.Vector3(opp.pos.x - (opp.pos.x - this.pos.x) * 0.35, this.pos.y + 5, opp.pos.z - (opp.pos.z - this.pos.z) * 0.35);
            fx.impact(gp, 'grab'); opp.flash(0.6); sfx.block(); ctx.game.hitstop(0.08); ctx.game.shake(0.4); ctx.game.punch?.(0.3);
            break;
          }
        }
        if (T > 0.5) this.enter('idle');
        break;
      }
      case 'throwing': {
        this.walkTo(null, dt);
        const v = this.victim, f = this.fwd.clone();
        if (v && !this.released) {
          // 6+C/D throws them forward; 4+C/D swings them over your head and slams them down BEHIND you (you keep facing forward)
          const back = this.throwBack ? -1 : 1, lift = ease(T / LIFT), sw = ease((T - LIFT) / 0.17);
          v.pos.copy(this.pos).addScaledVector(f, 1.2 - lift * 1.4 + back * sw * 4.5).addScaledVector(UP, 2 + lift * 8 - sw * 3);
          v.vel.set(0, 0, 0); v.facing = this.facing + Math.PI;
          if (T >= LIFT + 0.17) {
            this.released = true; v.grabber = null; this.victim = null; v.flash(1); ctx.game.punch?.(0.8);
            const d = f.clone().multiplyScalar(back);
            v.pos.copy(this.pos).addScaledVector(d, 4.5).setY(this.pos.y + 6);
            v.invuln = 0;
            v.receive({ dmg: 115 * this.st.power, dir: d, kb: back > 0 ? 27 : 16, up: 10, launch: true }, ctx);
            this.comboCount++;
            sfx.whoosh(); ctx.game.shake(0.3); ctx.game.onHit(this, v, 115);   // no hit spark: the throw lands when they hit the ground
          }
        }
        if (T > LIFT + 0.55) this.enter('idle');
        break;
      }
      case 'grabbed': {
        // KOF throw escape: press C or D right as you're grabbed
        const g = this.grabber;
        if (g && g.state === 'throwing' && !g.released && g.stateT < TECH_T) {
          const tech = intent?.ai ? intent.throw : (this.buf && /[CD]$/.test(this.buf.b));
          if (tech) { this.buf = null; this.breakFree(g, ctx); }
        }
        break;
      }
      case 'rushed': break;
      case 'rushDash': {
        const f = this.fwd; const sp = T < 0.08 ? 0 : 30;
        this.vel.x = f.x * sp; this.vel.z = f.z * sp; this.turnTo(oppAng, 4, dt);
        if (T > 0.08 && Math.random() < 0.7) fx.dust(_v2.set(this.pos.x, this.pos.y + 0.3, this.pos.z), 2, 1, 1.5);
        const hand = this.rig.j.armR.hand.gp(new THREE.Vector3());
        if (!this.hitDone && T > 0.08 && opp.hurtTest(hand, 2.6) && opp.invuln <= 0 && !['ko', 'grabbed', 'rushed'].includes(opp.state)) {
          this.hitDone = true;
          const blocking = (opp.state === 'block' || opp.state === 'blockstun');
          if (blocking) { this.strike(opp, { dmg: 60, kb: 14 }, hand); this.enter('fireEnd'); break; }
          opp.enter('rushed'); opp.grabber = this; opp.vel.set(0, 0, 0); opp.comboCount = 0;
          this.enter('rush'); this.rushVictim = opp; this.facing = oppAng; this.rushN = 0; this.hitDone2 = false;
          ctx.game.hitstop(0.12); ctx.game.shake(0.8); fx.hit(hand, true); sfx.hit(true);
          ctx.game.cine = { t: 0, dur: 3.1, who: this };
          break;
        }
        if (T > 0.55) this.enter('fireEnd');
        break;
      }
      case 'rush': {
        const v = this.rushVictim, f = this.fwd.clone();
        const HITS = 12, iv = 0.14, upT = HITS * iv + 0.1, endT = upT + 1.0;
        if (v && T < upT) {
          // drive forward through the whole flurry: steady march + a shove on every blow (heavier every 4th)
          const since = T - (this.rushN * iv + 0.05 - iv), shove = since >= 0 && since < 0.09 ? (this.rushN % 4 === 0 ? 9 : 5) * (1 - since / 0.09) : 0;
          const sp = this.st.walk * 0.85 + shove;
          this.vel.x = f.x * sp; this.vel.z = f.z * sp;
          this.moveIntent = f; const wp = this.walkPhase; this.walkPhase += sp * dt * 1.05; this.footstep(wp, 1.6);
          if (Math.random() < dt * 10) fx.dust(_v2.set(this.pos.x - f.x * 1.5, this.pos.y + 0.3, this.pos.z - f.z * 1.5), 2, 1.2, 1.6);
          // plough the path in front of the victim (continuous, not only on hits)
          if ((this.rushPlough = (this.rushPlough || 0) - dt) <= 0) {
            this.rushPlough = 0.1;
            const ph = v.radius + 1.5;
            world.damage(new THREE.Vector3(this.pos.x + f.x * (this.radius + v.radius + ph), this.pos.y + 4, this.pos.z + f.z * (this.radius + v.radius + ph)), v.radius + 2, 160, f.clone().multiplyScalar(14).addScaledVector(UP, 3), { owner: this });
            world.stomp(this.pos, this.radius + 0.5, 15, this);
          }
        } else this.walkTo(null, dt);
        if (v) {
          const hold = this.radius + v.radius - 0.7;
          const vx = THREE.MathUtils.clamp(this.pos.x + f.x * hold, -118, 118), vz = THREE.MathUtils.clamp(this.pos.z + f.z * hold, -62, 35.2);
          v.pos.set(vx, Math.max(v.pos.y, this.pos.y), vz); v.facing = this.facing + Math.PI; v.vel.set(0, 0, 0);
          // stop marching if the victim is pinned at the arena edge
          if (Math.hypot(v.pos.x - this.pos.x, v.pos.z - this.pos.z) < hold - 0.5) { this.vel.x = 0; this.vel.z = 0; this.pos.x = v.pos.x - f.x * hold; this.pos.z = v.pos.z - f.z * hold; }
          if (this.rushN < HITS && T >= this.rushN * iv + 0.05) {
            this.rushN++;
            const k = this.rushN, hp = (k % 2 ? this.rig.j.armL.hand : this.rig.j.armR.hand).gp(new THREE.Vector3());
            const pt = new THREE.Vector3(v.pos.x, v.pos.y + 3 + Math.random() * 4, v.pos.z).lerp(hp, 0.4);
            const d = 14 * this.st.power;
            v.hp = Math.max(1, v.hp - d); v.comboCount = k; ctx.game.onHit(this, v, d); this.gainSp(d * 0.05);
            fx.hit(pt, k % 4 === 0, false, f); sfx.hit(k % 4 === 0); v.flash(k % 4 === 0 ? 1 : 0.6); if (k % 4 === 0) ctx.game.punch?.(0.35); ctx.game.hitstop(k % 4 === 0 ? 0.09 : 0.045); ctx.game.shake(k % 4 === 0 ? 0.7 : 0.38);
            world.damage(new THREE.Vector3(v.pos.x + f.x * 3, v.pos.y + 4, v.pos.z + f.z * 3), 4, 90, f.clone().multiplyScalar(10), { owner: this });
          }
          if (this.rushN >= HITS && T >= upT) {
            this.rushVictim = null; v.grabber = null; v.enter('hitstun'); v.invuln = 0;
            v.receive({ dmg: 70 * this.st.power, dir: f, kb: 6, up: 24, launch: true }, ctx); v.comboCount = HITS + 1;
            ctx.game.onHit(this, v, 70); fx.hit(new THREE.Vector3(v.pos.x, v.pos.y + 5, v.pos.z), true, false, f); v.flash(1); ctx.game.punch?.(1); sfx.hit(true); ctx.game.hitstop(0.22); ctx.game.shake(1.4);
          }
        }
        if (T > upT + 0.15 && T < endT - 0.15) {
          // fire-blast finisher aimed at the airborne opponent
          this.turnTo(oppAng, 8, dt);
          for (const fp of this.rig.j.firePts) {
            const o = fp.gp(new THREE.Vector3());
            const d = new THREE.Vector3(opp.pos.x, opp.pos.y + 4, opp.pos.z).sub(o).normalize();
            fx.fire(o, d, this.kind, dt * 1.6, 0.18);
            world.fireCone(o, d, 16, 120, dt, this);
            if (opp.state === 'launched' && !this.hitDone2 && opp.pos.distanceTo(o) < 22) {
              this.hitDone2 = true; opp.hp = Math.max(0, opp.hp - 65 * this.st.power); opp.ignite(2, this.kind); opp.comboCount++; ctx.game.onHit(this, opp, 65);
              opp.vel.x += d.x * 10; opp.vel.z += d.z * 10; fx.explosion(new THREE.Vector3(opp.pos.x, opp.pos.y + 4, opp.pos.z), 1.4); sfx.explode(); ctx.game.shake(0.9);
            }
          }
          this.light.intensity = 140;
        }
        if (T >= endT) this.enter('idle');
        break;
      }
      case 'superCharge': {
        this.walkTo(null, dt); this.turnTo(oppAng, 4, dt); this.invuln = Math.max(this.invuln, 0.2);
        for (const fp of this.rig.j.firePts) for (let i = 0; i < 2; i++) fx.chargeGlow(fp.gp(_v2), this.kind);
        if (Math.random() < 0.5) (this.kind === 'cat' ? fx.flameBlue : fx.flame).call(fx, _v2.set(this.pos.x + (Math.random() - 0.5) * 6, this.pos.y + 0.3, this.pos.z + (Math.random() - 0.5) * 6), 1.6);
        this.light.position.set(this.pos.x, this.pos.y + 8, this.pos.z); this.light.intensity = 30 + T * 50;
        if (T >= 1.1) { this.enter('superBeam'); this.invuln = 0.4; this.pillarT = 0.2; this.beamHitT = 0; this.finalPillar = false; ctx.game.shake(1.4); sfx.explode(); }
        break;
      }
      case 'superBeam': {
        this.walkTo(null, dt); this.turnTo(oppAng, 0.9, dt);
        this.beam(dt, ctx, T);
        if (T >= 2.4) this.enter('fireEnd');
        break;
      }
      case 'hitstun': case 'blockstun':
        this.stun -= dt; this.vel.x *= Math.exp(-4.5 * dt); this.vel.z *= Math.exp(-4.5 * dt);
        if (this.onGround && Math.hypot(this.vel.x, this.vel.z) > 4 && Math.random() < dt * 30) fx.dust(_v2.set(this.pos.x, this.pos.y + 0.2, this.pos.z), 3, 1.5, 1.8);   // feet ploughing the ground
        if (this.stun <= 0) this.enter('idle');
        break;
      case 'launched': if (this.onGround && T > 0.1) this.enter(this.hp <= 0 ? 'ko' : 'down'); break;
      case 'down': this.vel.x *= Math.exp(-5 * dt); this.vel.z *= Math.exp(-5 * dt); if (Math.hypot(this.vel.x, this.vel.z) > 3 && Math.random() < dt * 25) fx.dust(_v2.set(this.pos.x, this.pos.y + 0.3, this.pos.z), 4, 2, 2); if (T > 0.75) { this.enter('getup'); this.invuln = 0.55; } break;
      case 'getup': if (T > 0.45) this.enter('idle'); break;
      case 'land': this.walkTo(null, dt); if (T > this.landT) this.enter('idle'); break;
      case 'ko': this.vel.x *= Math.exp(-4 * dt); this.vel.z *= Math.exp(-4 * dt); break;
      case 'victory':
        this.walkTo(null, dt);
        if ((this.t % 3) < 1.2) { const fp = this.rig.j.firePts; for (let i = 0; i < fp.length; i++) { fp[i].gp(_v2); fx.fire(_v2, _v.set(Math.sin(this.facing) * 0.25 + (i - 1) * (fp.length > 1 ? 0.25 : 0), 1, Math.cos(this.facing) * 0.25).normalize(), this.kind, dt * 0.7); } }
        break;
    }

    // ---- physics
    if (!HELD.has(this.state)) {
      if (!this.onGround) this.vel.y += GRAV * this.gmul * dt;
      this.gmul = 1;
      this.pos.addScaledVector(this.vel, dt);
      const floor = world.collideFighter(this, dt, this.moveIntent);
      if (this.pos.y <= floor) {
        const vy = this.vel.y; this.pos.y = floor;
        if (!this.onGround) { this.onGround = true; this.vel.y = 0; this.onLand(vy, ctx); } else this.vel.y = 0;
      } else if (this.pos.y > floor + 0.25) this.onGround = false;
      if (this.onGround && !FREE.has(this.state) && !['roll', 'step', 'atk', 'hitstun', 'blockstun', 'down', 'ko'].includes(this.state)) { this.vel.x *= Math.exp(-8 * dt); this.vel.z *= Math.exp(-8 * dt); }
    }
    if (this.burnT > 0) this.burnBody(dt, fx);
    this.animate(dt);
  }

  doAction(b, m, dist, oppAng) {
    switch (b) {
      case 'punch': this.startMove('jab', oppAng); return true;
      case 'kick': this.startMove('kick', oppAng); return true;
      case 'tail': this.startMove('tail', oppAng); sfx.whoosh(); return true;
      case 'throw': this.enter('grab'); this.facing = oppAng; return true;
      case 'roll': {
        // always a sidestep (perpendicular to the line to the opponent) - the camera looks from the side, so a roll
        // along the stick would only ever go forward/back. Up/down input picks the side, otherwise alternate.
        // held direction decides the roll; no direction = sidestep roll, alternating sides
        const side = new THREE.Vector3(Math.cos(oppAng), 0, -Math.sin(oppAng));
        const d = m.lengthSq() > 0.04 ? m.clone().setY(0).normalize() : side.multiplyScalar(this.rollSide = -(this.rollSide || 1));
        this.rollDir = d; this.enter('roll'); this.invuln = 0.42; sfx.whoosh(); return true;
      }
      case 'jump':
        this.enter('jump'); this.onGround = false; this.vel.y = this.st.jump; this.pos.y += 0.05;
        this.vel.x = m.x * this.st.walk * 1.1; this.vel.z = m.z * this.st.walk * 1.1; return true;
    }
    return false;
  }
  startMove(name, oppAng) { this.enter('atk'); this.move = name; this.rose = false; if (oppAng !== undefined) this.facing = oppAng; if (!MOVES[name].spin) sfx.whoosh(); }

  activeHit(mv, ctx) {
    const { opp, world } = ctx;
    const f = this.fwd;
    const pts = this.anchorPts(mv.anchor, mv.r);
    // reach point just past the body's leading edge: the imported models have short limbs on wide bodies,
    // so a punch/kick that lands in contact range must connect even if the hand swings out to the side
    if (mv.anchor !== 'tail') {
      const y = Math.min(Math.max(pts[0].p.y, this.pos.y + 1.5), this.pos.y + 8.5);
      pts.push({ p: new THREE.Vector3(this.pos.x + f.x * (this.radius + 1.0), y, this.pos.z + f.z * (this.radius + 1.0)), r: mv.r, reach: true });
    }
    for (const h of pts) {
      if (h.reach && this.hitDone) continue;
      if (!this.hitDone && opp.hurtTest(h.p, h.r)) {
        this.hitDone = true;
        this.strike(opp, { dmg: mv.dmg * this.st.power, kb: mv.kb, up: mv.up, stun: mv.stun, launch: mv.launch, heavy: mv.heavy, low: mv.low, high: mv.high }, h.p);
      }
      const imp = _v2.copy(f).multiplyScalar(mv.kb * 0.9).addScaledVector(UP, 4);
      const n = world.damage(h.p, h.r + 0.5, mv.wdmg, imp, { hitSet: this.hitSet, owner: this });
      if (n && !this.worldFx) { this.worldFx = true; ctx.game.shake(0.2); sfx.crash(0.5); }
    }
    this.worldFx = false;
  }

  strike(opp, h, point) {
    const ctx = this.ctx;
    if (opp.invuln > 0 || opp.state === 'ko' || opp.state === 'grabbed') return false;
    const dir = new THREE.Vector3(opp.pos.x - this.pos.x, 0, opp.pos.z - this.pos.z);
    if (dir.lengthSq() < 1e-4) dir.copy(this.fwd); dir.normalize();
    // KOF guard: holding back blocks; lows (2B / 2D) must be crouch-guarded, jump attacks stand-guarded
    const guarding = opp.state === 'block' || opp.state === 'blockstun' || (FREE.has(opp.state) && opp.guard);
    const height = !(h.low && !opp.crouching) && !(h.high && opp.crouching);
    const blocking = guarding && height && !h.unblockable && Math.cos(wrap(opp.facing - Math.atan2(-dir.x, -dir.z))) > 0.2;
    if (blocking) {
      opp.hp = Math.max(1, opp.hp - h.dmg * 0.12); opp.enter('blockstun'); opp.stun = 0.22; opp.gainSp(h.dmg * 0.08); this.gainSp(h.dmg * 0.05);
      opp.vel.x = dir.x * h.kb * 0.6; opp.vel.z = dir.z * h.kb * 0.6;
      ctx.fx.hit(point, false, true); sfx.block(); ctx.game.hitstop(0.05); ctx.game.shake(0.15);
      return true;
    }
    const scale = Math.pow(0.88, opp.comboCount);
    const dmg = h.dmg * scale;
    opp.receive({ dmg, dir, kb: h.kb, up: h.up, stun: h.stun || 0.35, launch: h.launch }, ctx);
    opp.comboCount++;
    this.fire = Math.min(100, this.fire + 6); this.gainSp(dmg * 0.2); opp.gainSp(dmg * 0.13);
    ctx.fx.hit(point, h.heavy, false, dir); sfx.hit(h.heavy); opp.flash(h.heavy ? 1 : 0.75); if (h.heavy) ctx.game.punch?.(0.7);
    ctx.game.hitstop(h.heavy ? 0.17 : 0.095); ctx.game.shake(h.heavy ? 0.95 : 0.42); ctx.game.onHit(this, opp, dmg);
    return true;
  }
  receive(h, ctx) {
    if (this.state === 'ko') return;
    if (this.victim) this.enter('hitstun');
    this.hp = Math.max(0, this.hp - h.dmg);
    if (h.dir && h.dir.lengthSq() > 0) this.facing = Math.atan2(-h.dir.x, -h.dir.z);
    if (this.hp <= 0 || h.launch || !this.onGround) {
      this.enter('launched'); this.onGround = false; this.pos.y += 0.1;
      this.vel.set(h.dir.x * h.kb, Math.max(h.up || 0, 8), h.dir.z * h.kb);
    } else {
      this.enter('hitstun'); this.stun = h.stun || 0.3;
      this.vel.x = h.dir.x * h.kb; this.vel.z = h.dir.z * h.kb;
    }
  }
  onCrash(speed, pt) {
    const ctx = this.ctx; if (!ctx) return;
    if ((this.crashCd ?? 0) > this.t) return; this.crashCd = this.t + 0.25;
    if (this.state === 'launched') this.hp = Math.max(this.hp > 0 ? 1 : 0, this.hp - 20);
    ctx.fx.dust(pt, 8, 2, 3); sfx.crash(1.2); ctx.game.shake(0.8); ctx.game.hitstop(0.05);
  }
  onLand(vy, ctx) {
    const { world, fx, opp } = ctx;
    const feet = this.pos;
    if (this.state === 'pound') {
      if (!this.hitDone && Math.hypot(opp.pos.x - feet.x, opp.pos.z - feet.z) < 8 && opp.pos.y < feet.y + 3 && opp.onGround) {
        this.hitDone = true; this.strike(opp, { dmg: 90 * this.st.power, kb: 12, up: 12, launch: true, heavy: true }, _v2.copy(opp.pos).setY(opp.pos.y + 1));
      }
      world.stomp(feet, 7.5, 130, this);
      world.damage(_v.set(feet.x, feet.y + 1.2, feet.z), 6, 150, new THREE.Vector3(0, 9, 0), { owner: this });
      if (feet.y < 0.6) world.crater(feet.x, feet.z, 5.5, 0.75); else world.decal('crack', feet.x, feet.y, feet.z, 13);
      fx.dustRing(feet, 8, 44); fx.flash(_v.set(feet.x, feet.y + 2, feet.z), 0xffc080, 0.2);
      sfx.crash(1.4); ctx.game.shake(1.1); ctx.game.hitstop(0.06);
      this.enter('land'); this.landT = 0.45; return;
    }
    if (this.state === 'launched') {
      world.stomp(feet, 5, 60, this); fx.dust(feet, 14, 3.5, 3); fx.dustRing?.(feet, 5, 26); sfx.thud(1.4); sfx.crash(0.6); ctx.game.shake(1.0); ctx.game.hitstop(0.05);
      if (feet.y < 0.6) world.crater(feet.x, feet.z, 3.2, 0.4); else world.decal('crack', feet.x, feet.y, feet.z, 7);
      return; // state switches to down/ko in update
    }
    if (this.state === 'airkick') { this.enter('land'); this.landT = 0.3; world.stomp(feet, 3.5, 40, this); fx.dust(feet, 6, 2, 3); sfx.thud(); return; }
    if (this.state === 'jump') {
      const hard = vy < -17;
      world.stomp(feet, hard ? 4.5 : 3, hard ? 55 : 25, this);
      fx.dust(feet, hard ? 12 : 7, 2, 3); sfx.thud(hard ? 1.3 : 0.9); ctx.game.shake(hard ? 0.3 : 0.18); if (hard) { ctx.game.shake(0.4); if (feet.y < 0.6) world.crater(feet.x, feet.z, 2.2, 0.2, false); }
      this.enter('land'); this.landT = hard ? 0.3 : 0.18;
    }
  }
  breathe(dt, ctx) {
    const { opp, world, fx } = ctx;
    const pts = this.rig.j.firePts, f = this.fwd, st = this.st.fire, n = pts.length;
    const pitch = 0.09;
    let any = false, heads = 0;
    for (let i = 0; i < n; i++) {
      const o = pts[i].gp(new THREE.Vector3());
      const yawOff = n > 1 ? [0, 0.24, -0.24][i] : 0;
      const a = this.facing + yawOff;
      const dir = new THREE.Vector3(Math.sin(a) * Math.cos(pitch), -Math.sin(pitch), Math.cos(a) * Math.cos(pitch));
      fx.fire(o, dir, this.kind, dt, this.kind === 'cat' ? 0.09 : 0.13);
      world.fireCone(o, dir, st.len, st.dps / n * (n > 1 ? 1.4 : 1), dt, this);
      // opponent in this flame? (capsule along the flame, as wide as the opponent's body; counts from point-blank)
      _v.set(opp.pos.x, opp.pos.y + 4.5, opp.pos.z).sub(o);
      const tt = _v.dot(dir);
      if (tt > -opp.radius && tt < st.len + 2) {
        const perp = _v.addScaledVector(dir, -Math.max(0, tt)).length();
        if (perp < Math.max(0, tt) * Math.tan(st.ang) + opp.radius + 0.8) heads++;
      }
      if (i === 0) { this.light.position.copy(o).addScaledVector(dir, 3); }
    }
    this.light.intensity = 140;
    // damage once per frame: full dps if any flame touches, extra heads add a bonus (three-headed breath ~1.25x)
    if (heads > 0 && opp.invuln <= 0 && opp.state !== 'ko' && opp.state !== 'grabbed') {
      any = true;
      const blocking = opp.state === 'block' || opp.state === 'blockstun';
      const d = st.dps * (1 + 0.125 * (heads - 1)) * dt * (blocking ? 0.2 : 1);
      opp.hp = Math.max(0, opp.hp - d); opp.ignite(0.8, this.kind); this.gainSp(d * 0.15); opp.gainSp(d * 0.1);
      ctx.game.onFireDmg?.(this, opp, d);
    }
    if (any) {
      const dir = new THREE.Vector3(opp.pos.x - this.pos.x, 0, opp.pos.z - this.pos.z).normalize();
      if (opp.hp <= 0) { opp.receive({ dmg: 0, dir, kb: 9, up: 9, launch: true }, ctx); ctx.game.onHit(this, opp, 0); }
      else if (this.fireFlinch <= 0 && !(opp.state === 'block' || opp.state === 'blockstun') && (FREE.has(opp.state) || opp.state === 'hitstun')) {
        this.fireFlinch = 0.55; opp.receive({ dmg: 0, dir, kb: 4, stun: 0.32 }, ctx); opp.comboCount++;
      }
    }
  }

  gainSp(v) { if (v > 0) this.sp = Math.min(SP_MAX, this.sp + v); }
  endBeams() { const S = this.ctx?.game?.superFX; if (S) for (const k of this.beamKeys) S.endBeam(k); this.beamKeys = []; }
  beam(dt, ctx, T) {
    const { opp, world, fx, game } = ctx, S = game.superFX; if (!S) return;
    const pts = this.rig.j.firePts, n = pts.length;
    const grow = Math.min(1, T / 0.2), fade = T > 2.1 ? Math.max(0, 1 - (T - 2.1) / 0.3) : 1, alpha = grow * fade;
    const tgt = new THREE.Vector3(opp.pos.x, opp.pos.y + 4, opp.pos.z);
    this.beamHitT -= dt; this.pillarT -= dt;
    let hitOpp = false, groundPt = null;
    this.beamKeys = [];
    for (let i = 0; i < n; i++) {
      const o = pts[i].gp(new THREE.Vector3());
      const a = this.facing + (n > 1 ? [0, 0.1, -0.1][i] : 0) + Math.sin(T * 3 + i) * 0.05;
      // pitch aimed at the opponent's chest, continuing on to the ground behind them
      const flat = Math.hypot(tgt.x - o.x, tgt.z - o.z);
      const pitch = Math.max(Math.atan2(o.y - tgt.y, Math.max(6, flat)), 0.12);
      const dir = new THREE.Vector3(Math.sin(a) * Math.cos(pitch), -Math.sin(pitch), Math.cos(a) * Math.cos(pitch));
      let len = 90; if (dir.y < -1e-3) len = Math.min(90, o.y / -dir.y);
      const r = (n > 1 ? 2.0 : 2.9) * (0.7 + 0.3 * grow) * (1 + Math.sin(T * 40 + i) * 0.05);
      const key = this.index + ':' + i; this.beamKeys.push(key);
      S.setBeam(key, o, dir, len * grow, r, this.kind, alpha);
      if (fade < 0.05) continue;
      // carve the world along the beam
      for (let s = 3; s < len * grow; s += 4) world.damage(o.clone().addScaledVector(dir, s), r + 0.8, 520 * dt, dir.clone().multiplyScalar(12).setY(6), { fire: true, owner: this });
      if (Math.random() < 0.6) fx.fire(o, dir, this.kind, dt * 0.6, 0.06);
      const end = o.clone().addScaledVector(dir, len * grow);
      if (grow >= 1 && end.y < 1.5) { groundPt = end; if (Math.random() < 0.8) (this.kind === 'cat' ? fx.flameBlue(end, 3) : fx.flame(end, 3)); }
      // opponent overlap: point-to-segment distance
      const rel = new THREE.Vector3(opp.pos.x, opp.pos.y + 4.5, opp.pos.z).sub(o);
      const tt = clamp(rel.dot(dir), 0, len * grow);
      if (rel.addScaledVector(dir, -tt).length() < r + opp.radius + 0.5) hitOpp = true;
    }
    // ground under the beam's end just scorches and burns; the pillar is saved for the finale
    if (groundPt && this.pillarT <= 0) { this.pillarT = 0.3; world.decal('scorch', groundPt.x, 0, groundPt.z, 5); }
    if (hitOpp && opp.state !== 'ko' && opp.state !== 'grabbed' && alpha > 0.1) {
      const blocking = opp.state === 'block' || opp.state === 'blockstun';
      const d = 75 * this.st.power * dt * (blocking ? 0.3 : 1);
      opp.hp = Math.max(0, opp.hp - d); opp.ignite(1.2, this.kind);
      const dir = new THREE.Vector3(opp.pos.x - this.pos.x, 0, opp.pos.z - this.pos.z).normalize();
      if (this.beamHitT <= 0) {
        this.beamHitT = 0.2; fx.fireHit(new THREE.Vector3(opp.pos.x, opp.pos.y + 4.5, opp.pos.z), this.kind, 1.3); sfx.hit(false);
        if (!blocking && opp.state !== 'launched') { opp.invuln = 0; opp.receive({ dmg: 0, dir, kb: 3, stun: 0.3 }, ctx); opp.comboCount++; game.onHit(this, opp, 0); }
      }
      if (opp.hp <= 0 && opp.state !== 'launched') opp.receive({ dmg: 0, dir, kb: 10, up: 14, launch: true }, ctx);
    }
    // finale: as the beam burns out, the ground under the opponent cracks, glows, rumbles... then a vertical pillar erupts
    const ERUPT = 2.0;
    if (T < ERUPT - 0.08 || !this.pillarAt) this.pillarAt = new THREE.Vector3(opp.pos.x, opp.onGround ? opp.pos.y : 0, opp.pos.z);   // tracks until just before
    if (T >= 1.25 && !this.finalPillar) {
      const k = (T - 1.25) / (ERUPT - 1.25), P = this.pillarAt;
      game.shake(dt * (0.6 + k * 3));                                                     // rising rumble
      if (Math.random() < 0.5 + k) (this.kind === 'cat' ? fx.flameBlue : fx.flame).call(fx, _v2.set(P.x + (Math.random() - 0.5) * 7 * k, P.y + 0.3, P.z + (Math.random() - 0.5) * 7 * k), 1 + k * 1.5);
      if (Math.random() < dt * 14) fx.dust(_v2.set(P.x, P.y + 0.3, P.z), 4, 3 + 3 * k, 2);
      if ((this.crackT = (this.crackT || 0) - dt) <= 0) { this.crackT = 0.18; world.decal('crack', P.x + (Math.random() - 0.5) * 3, P.y, P.z + (Math.random() - 0.5) * 3, 4 + 6 * k); }
      fx.glow?.(P, this.kind, k);
    }
    if (T >= ERUPT && !this.finalPillar) {
      this.finalPillar = true; const P = this.pillarAt;
      S.pillar(P.clone(), this.kind, this, { r: 4.6, h: 72, life: 1.9, dps: 90 });
      fx.explosion(_v2.set(P.x, P.y + 1, P.z), 2); fx.dustRing(P, 12, 60); fx.impact?.(_v2.set(P.x, P.y + 6, P.z), 'erupt', this.kind);
      fx.flash(_v2.set(P.x, P.y + 4, P.z), this.kind === 'cat' ? 0x80c0ff : 0xffc060, 0.5);
      game.shake(1.6); game.hitstop(0.1); game.punch?.(1);
      if (opp.state !== 'ko' && opp.invuln <= 0 && Math.hypot(opp.pos.x - P.x, opp.pos.z - P.z) < 4.6 + opp.radius) {
        opp.invuln = 0; opp.receive({ dmg: 60 * this.st.power, dir: new THREE.Vector3(opp.pos.x - this.pos.x, 0, opp.pos.z - this.pos.z).normalize(), kb: 4, up: 26, launch: true }, ctx);
        opp.flash?.(1); game.onHit(this, opp, 60);
      }
    }
    this.light.position.copy(pts[0].gp(_v2)); this.light.intensity = 60 * alpha;
  }

  // ------------------------------------------------------------------ animation
  animate(dt) {
    const p = Object.assign(this.tp, REST), t = this.t, s = this.stateT, st = this.state;
    const blend = (tgt, f) => { if (f <= 0) return; for (const k in tgt) p[k] += (tgt[k] - p[k]) * f; };
    let rate = 14;
    switch (st) {
      case 'idle': {
        const b = Math.sin(t * 2.4);
        p.bob = b * 0.08; p.aLx += b * 0.07 - 0.1; p.aRx += Math.sin(t * 2.4 + 0.5) * 0.07 - 0.1; p.eL -= 0.15; p.eR -= 0.15;
        p.headY = Math.sin(t * 0.8) * 0.08; p.tailWag = 0.4; p.wing = Math.sin(t * 1.6) * 0.12; break;
      }
      case 'walk': {
        const w = this.walkPhase;
        p.lLx = Math.sin(w) * 0.65; p.lRx = -Math.sin(w) * 0.65;
        p.kL = Math.max(0, Math.sin(w + 1.5)) * 0.8; p.kR = Math.max(0, -Math.sin(w + 1.5)) * 0.8;
        p.bob = Math.abs(Math.cos(w)) * 0.3 - 0.14 - (this.stepDip || 0) * 0.12; p.side = Math.sin(w) * 0.08; p.twist = Math.sin(w) * 0.1;
        p.aLx -= Math.sin(w) * 0.3; p.aRx += Math.sin(w) * 0.3; p.tailWag = 0.6; p.wing = Math.sin(w * 2) * 0.15;
        if (this.running) {   // run: longer stride, forward lean, pumping arms
          p.lLx *= 1.5; p.lRx *= 1.5; p.kL *= 1.4; p.kR *= 1.4; p.lean += 0.32; p.bob *= 1.6;
          p.aLx -= Math.sin(w) * 0.5; p.aRx += Math.sin(w) * 0.5; p.eL -= 0.6; p.eR -= 0.6; p.wing = Math.sin(w * 2) * 0.35;
        }
        break;
      }
      case 'block': blend(this.guardPose, 1); if (this.crouching) { p.bob -= 1.2; p.kL += 1.3; p.kR += 1.3; p.lLx -= 0.8; p.lRx -= 0.8; } rate = 22; break;
      case 'crouch': p.bob = -1.25; p.kL = 1.35; p.kR = 1.35; p.lLx = -0.85; p.lRx = -0.85; p.lean += 0.35; p.aLx -= 0.5; p.aRx -= 0.5; p.eL -= 0.4; p.eR -= 0.4; p.tailWag = 0.3; rate = 18; break;
      case 'step': {
        // lean away from the step, low stance, arms kept up
        const f = this.fwd, d = this.stepDir || f, back = -(d.x * f.x + d.z * f.z), sideK = d.x * f.z - d.z * f.x;
        p.lean -= 0.3 * back; p.side += 0.25 * sideK; p.bob = -0.45; p.kL = 0.7; p.kR = 0.7; p.lLx = -0.3; p.lRx = 0.25;
        p.aLx = -1.1; p.aRx = -1.1; p.eL = -1.2; p.eR = -1.2; rate = 26; break;
      }
      case 'blockstun': blend(this.guardPose, 1); p.lean -= 0.2; p.pain = 0.35; if (this.crouching) { p.bob -= 1.2; p.kL += 1.3; p.kR += 1.3; p.lLx -= 0.8; p.lRx -= 0.8; } rate = 22; break;
      case 'atk': {
        const mv = MOVES[this.move]; rate = 30;
        if (s < mv.t0) blend(mv.wind, ease(s / mv.t0));
        else { const k = s < mv.t1 ? 1 : 1 - ease((s - mv.t1) / (mv.t2 - mv.t1)); blend(mv.wind, k); blend(mv.strike, k); }
        if (mv.crouch && !(mv === MOVES.upper && s > mv.t0)) { p.bob -= 1.1; p.kL += 1.2; p.kR += 1.2; p.lLx -= 0.7; p.lRx -= 0.7; }
        break;
      }
      case 'fireCharge': blend(P.charge, ease(s / 0.3)); p.glow = (s / 0.32) * 2.5; rate = 16; break;
      case 'fire': blend(P.fire, 1); p.glow = 2.4 + Math.sin(t * 40) * 0.5; p.bob += Math.sin(t * 45) * 0.04; p.wing += Math.sin(t * 20) * 0.1; rate = 20; break;
      case 'fireEnd': blend(P.fire, 1 - ease(s / 0.3)); p.glow = 2 * (1 - s / 0.3); break;
      case 'jump': {
        blend(this.vel.y > 0 ? P.jumpUp : P.jumpDown, 1);
        if (this.st.glide && this.vel.y < 0 && this.gmulPrev) p.wing = Math.sin(t * 22) * 0.9; else p.wing = Math.sin(t * 7) * 0.4;
        if (this.flapT > 0) { const k = Math.min(1, this.flapT / 0.7); p.wing = Math.sin(t * 26) * (0.9 + 0.6 * k); p.lean -= 0.15 * k; p.kL += 0.4 * k; p.kR += 0.4 * k; }   // strong beats on the double jump
        break;
      }
      case 'pound': if (s < 0.16) blend(P.curl, 1); else { blend(P.slam, 1); } rate = 25; break;
      case 'airkick': blend(P.airkick, 1); rate = 25; break;
      case 'land': blend(P.land, 1 - ease(s / Math.max(0.1, this.landT))); rate = 25; break;
      case 'hitstun': blend(P.hurt, 1); p.aLx += Math.sin(t * 25) * 0.3; rate = 25; break;
      case 'launched': blend(P.hurt, 1); p.spinX = -Math.min(1.45, s * 2.8); p.aLx += Math.sin(t * 18) * 0.6; p.aRx += Math.cos(t * 17) * 0.6; rate = 12; break;
      case 'down': case 'ko': blend(P.down, 1); if (st === 'ko') p.mouth = 0.6; rate = 10; break;
      case 'getup': blend(P.down, 1 - ease(s / 0.45)); rate = 20; break;
      case 'roll': blend(P.tuck, 1); rate = 30; break;
      case 'grab': blend(P.grab, s < 0.15 ? ease(s / 0.12) : 1 - ease((s - 0.15) / 0.35)); rate = 28; break;
      case 'throwing': { const L = LIFT; if (s < L) blend(P.lift, ease(s / 0.3)); else if (s < L + 0.25) { blend(P.lift, 1 - ease((s - L) / 0.15)); blend(P.swing, ease((s - L) / 0.15)); } else blend(P.swing, 1 - ease((s - L - 0.25) / 0.3)); rate = 24; break; }
      case 'grabbed': blend(P.hurt, 1); p.spinX = -1.5; p.aLx += Math.sin(t * 20) * 0.5; p.aRx += Math.cos(t * 19) * 0.5; p.lLx = Math.sin(t * 16) * 0.5; break;
      case 'rushDash': blend(MOVES.cross.wind, 1); p.lean += 0.35; p.lLx = -0.5; p.lRx = 0.4; rate = 25; break;
      case 'rush': {
        rate = 40;
        const k = this.rushN || 0, ph = (s - (k - 1) * 0.14 - 0.05) / 0.14;
        if (s < 1.78) {
          const mv = MOVES[k % 3 === 2 ? 'kick' : k % 2 ? 'jab' : 'cross'];
          blend(mv.strike, ph < 0.5 ? 1 : 1 - ease((ph - 0.5) * 2) * 0.7);
          p.headX += Math.sin(t * 30) * 0.08; p.mouth = 0.6; p.lean += 0.25;
          if (mv !== MOVES.kick) { const w = this.walkPhase; p.lLx = Math.sin(w) * 0.6; p.lRx = -Math.sin(w) * 0.6; p.kL = Math.max(0, Math.sin(w + 1.5)) * 0.7; p.kR = Math.max(0, -Math.sin(w + 1.5)) * 0.7; p.bob = Math.abs(Math.cos(w)) * 0.25 - 0.2; }
        } else if (s < 2.0) blend(MOVES.upper.strike, 1);
        else { blend(P.fire, 1); p.headX = -0.35; p.glow = 2.6; p.mouth = 1; }
        break;
      }
      case 'rushed': blend(P.hurt, 1); p.aLx += Math.sin(t * 31) * 0.5; p.aRx += Math.cos(t * 29) * 0.5; p.lean += Math.sin(t * 27) * 0.12; p.headX += Math.sin(t * 23) * 0.2; rate = 30; break;
      case 'superCharge': blend(P.charge, 1); p.headX = -0.7; p.lean = -0.4; p.aLz = 1.3; p.aRz = -1.3; p.glow = 1 + s * 3; p.bob += Math.sin(t * 60) * 0.05 * s; p.wing = 0.9; p.mouth = 0.8; rate = 10; break;
      case 'superBeam': blend(P.fire, 1); p.headX = 0.05; p.lean = 0.2; p.glow = 3.5 + Math.sin(t * 50) * 0.5; p.bob += Math.sin(t * 55) * 0.06; p.wing = -0.5 + Math.sin(t * 25) * 0.2; p.kL = 0.6; p.kR = 0.6; p.lLx = -0.5; p.lRx = -0.5; rate = 20; break;
      case 'victory': blend(P.victory, 1); p.bob = Math.abs(Math.sin(t * 3)) * 0.3; p.wing = Math.sin(t * 10) * 0.7; p.glow = (this.t % 3) < 1.2 ? 2 : 0; break;
    }
    this.stepDip = Math.max(0, (this.stepDip || 0) - dt * 6);
    this.gmulPrev = this.st.glide && this.state === 'jump' && this.vel.y > -6.5 && this.vel.y < -5;
    const c = this.cur, a = 1 - Math.exp(-rate * dt);
    for (const k in p) c[k] += (p[k] - c[k]) * a;
    if (st === 'launched' || st === 'grabbed') { c.spinX = p.spinX; }
    this.applyPose(c);
  }
  applyPose(c) {
    const R = this.rig, j = R.j;
    R.root.rotation.y = this.facing;
    R.yawG.rotation.y = this.yaw;
    j.hips.position.y = (R.hipY ?? HIP_Y) + c.bob;
    j.torso.rotation.set(c.lean, c.twist, c.side);
    j.head.rotation.set(c.headX, c.headY, c.headZ);
    j.armL.sh.rotation.set(c.aLx, c.aLy, c.aLz); j.armL.el.rotation.x = c.eL;
    j.armL.sh.scale.setScalar(c.armS ?? 1); j.armR.sh.scale.setScalar(c.armS ?? 1);   // cartoon arm stretch (guard: short arms reach past the big head)
    j.armR.sh.rotation.set(c.aRx, c.aRy, c.aRz); j.armR.el.rotation.x = c.eR;
    j.legL.hp.rotation.set(c.lLx, 0, 0.05); j.legL.kn.rotation.x = c.kL; j.legL.foot.rotation.x = -(c.lLx + c.kL) * 0.6;
    j.legR.hp.rotation.set(c.lRx, 0, -0.05); j.legR.kn.rotation.x = c.kR; j.legR.foot.rotation.x = -(c.lRx + c.kR) * 0.6;
    const t = this.t;
    j.tail.forEach((seg, i) => {
      seg.rotation.x = j.tailRest[i] + c.tailX * (i < 4 ? 0.3 : 0.12);
      seg.rotation.y = Math.sin(t * 2.6 - i * 0.6) * c.tailWag * (0.22 + i * 0.05);
    });
    if (j.wingL) {
      j.wingL.rotation.set(0, 0.45 + c.wing * 0.6, 0.15 + c.wing * 0.25);
      j.wingR.rotation.set(0, -(0.45 + c.wing * 0.6), -(0.15 + c.wing * 0.25));
      j.heads[1].rotation.z = Math.sin(t * 1.7) * 0.08; j.heads[2].rotation.z = Math.sin(t * 1.9 + 1) * 0.08;
    }
    if (R.setMouth) R.setMouth(c.mouth);
    if (R.setPain) R.setPain(c.pain);
    if (R.afterPose) R.afterPose(c, t);
    for (const m of j.mouths) { m.scale.y = 0.05 + c.mouth * 0.32; m.position.y = -0.82 - c.mouth * 0.12; }
    for (const mat of R.chargeMats) mat.emissiveIntensity = Math.max(0, c.glow);
    R.mouthMat.emissiveIntensity = c.glow * 0.8;
    if (this.state === 'roll') {
      const ang = TAU * ease(this.stateT / 0.55), d = this.rollDir, f = this.facing;
      const lx = d.x * Math.cos(f) - d.z * Math.sin(f), lz = d.x * Math.sin(f) + d.z * Math.cos(f);
      R.spinner.quaternion.setFromAxisAngle(_v.set(lz, 0, -lx).normalize(), ang);
    } else R.spinner.quaternion.setFromEuler(new THREE.Euler(c.spinX, 0, 0));
    R.spinner.position.y = PIV + c.yOff;
    if (!['fire', 'superCharge', 'superBeam', 'rush'].includes(this.state)) this.light.intensity *= 0.8;
  }
}

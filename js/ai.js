// CPU opponent: reactive state-machine brain that outputs the same intent object as a human player
import * as THREE from 'three';
import { makeIntent } from './input.js';

const CFG = {
  easy: { react: 0.38, block: 0.15, aggro: 0.45, fire: 0.12, combo: 1 },
  normal: { react: 0.22, block: 0.42, aggro: 0.65, fire: 0.22, combo: 2 },
  hard: { react: 0.11, block: 0.68, aggro: 0.85, fire: 0.32, combo: 2 },
};
const ACT = new Set(['idle', 'walk', 'block', 'crouch']);

export class AI {
  constructor(level = 'normal') {
    this.c = CFG[level]; this.I = makeIntent(); this.I.ai = true; this.think = 0.6; this.wish = new THREE.Vector3();
    this.blockT = 0; this.fireT = 0; this.comboLeft = 0; this.air = null; this.airT = 0; this.strafe = Math.random() < 0.5 ? 1 : -1;
  }
  update(dt, me, opp) {
    const I = this.I, c = this.c;
    for (const k of ['jump', 'punch', 'kick', 'tail', 'throw', 'roll', 'rush', 'super']) I[k] = false;
    this.think -= dt;
    const to = new THREE.Vector3(opp.pos.x - me.pos.x, 0, opp.pos.z - me.pos.z), dist = to.length();
    const dir = dist > 0.01 ? to.clone().divideScalar(dist) : new THREE.Vector3(1, 0, 0);
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    I.block = (this.blockT -= dt) > 0;
    I.fire = (this.fireT -= dt) > 0 && me.fire > 2;
    I.jumpHeld = me.state === 'jump';
    if (this.comboLeft > 0 && me.state === 'atk' && me.stateT > 0.13 && !me.hitBuffered) { I.punch = true; this.comboLeft--; }
    if (this.air && me.state === 'jump') { this.airT -= dt; if (this.airT <= 0) { I[this.air] = true; this.air = null; } }
    // keep away from walls: nudge wish toward arena centre when cornered
    I.move.copy(this.wish);
    if (me.state === 'grabbed') {   // KOF throw escape: press C/D right as you're grabbed (chance by difficulty)
      if (this.techRoll === undefined) this.techRoll = Math.random() < c.block * 0.7;
      if (this.techRoll && me.grabber && me.grabber.stateT > 0.08) I.throw = true;
      return I;
    } else this.techRoll = undefined;
    if (this.think > 0) return I;
    this.think = c.react * (0.6 + Math.random() * 0.8);
    this.wish.set(0, 0, 0);
    if (!ACT.has(me.state)) return I;
    const r = Math.random();
    const oppAtk = ['atk', 'airkick', 'pound', 'grab'].includes(opp.state);
    const oppFire = opp.state === 'fire' || opp.state === 'fireCharge';
    if (opp.state === 'ko') return I;
    // supers: beam from mid range when the meter is full, rush when close
    if (me.sp >= 200 && dist > 8 && dist < 30 && r < c.fire + 0.15) { I.super = true; return I; }
    if (me.sp >= 100 && dist < 11 && !['block', 'blockstun', 'roll'].includes(opp.state) && r < c.aggro * 0.35) { I.rush = true; return I; }
    if (oppAtk && dist < 9) {
      if (r < c.block) { this.blockT = 0.45; return I; }
      if (r < c.block + 0.15) { this.wish.copy(side).multiplyScalar(this.strafe); I.roll = true; return I; }
    }
    if (oppFire && dist < 20) {
      if (r < 0.45) { I.move.copy(side).multiplyScalar(this.strafe); I.roll = true; this.strafe *= -1; return I; }
      if (r < 0.45 + c.block * 0.6) { this.blockT = 0.9; return I; }
      I.move.copy(dir); I.jump = true; this.air = 'kick'; this.airT = 0.3; return I;
    }
    if (opp.state === 'down' || opp.state === 'getup') { this.wish.copy(dir).multiplyScalar(dist > me.radius + opp.radius + 1.2 ? 0.8 : 0); return I; }
    if (dist > 13) {
      if (me.fire > 55 && r < c.fire * 1.5 && dist < 19) { this.fireT = 0.7 + Math.random() * 0.8; return I; }
      if (r < 0.12) { I.move.copy(dir); I.jump = true; this.air = Math.random() < 0.5 ? 'kick' : 'punch'; this.airT = 0.45; return I; }
      if (r < 0.2) { I.move.copy(dir); I.roll = true; return I; }
      this.wish.copy(dir).addScaledVector(side, this.strafe * 0.35).normalize();
      if (Math.random() < 0.1) this.strafe *= -1;
      return I;
    }
    if (dist > me.radius + opp.radius + 0.6) {
      if (me.fire > 40 && r < c.fire) { this.fireT = 0.6 + Math.random() * 0.6; return I; }
      if (r < 0.15) { I.move.copy(dir); I.jump = true; this.air = 'kick'; this.airT = 0.28; return I; }
      this.wish.copy(dir);
      return I;
    }
    // close range
    if (r < c.aggro) {
      const q = Math.random();
      const oppBlocks = opp.state === 'block' || opp.state === 'blockstun';
      if (oppBlocks && q < 0.45) { I.throw = true; return I; }
      if (q < 0.45) { I.punch = true; this.comboLeft = Math.random() < 0.7 ? c.combo : 0; }
      else if (q < 0.65) I.kick = true;
      else if (q < 0.8) I.tail = true;
      else if (q < 0.92) I.throw = true;
      else { I.jump = true; this.air = 'punch'; this.airT = 0.35; }
      return I;
    }
    const q = Math.random();
    if (q < 0.35) this.wish.copy(dir).multiplyScalar(-1);
    else if (q < 0.65) this.wish.copy(side).multiplyScalar(this.strafe);
    else this.blockT = 0.4;
    return I;
  }
}

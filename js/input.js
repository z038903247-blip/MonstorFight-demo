// Keyboard + gamepad → per-player intent objects
import * as THREE from 'three';

export function makeIntent() {
  return { move: new THREE.Vector3(), sx: 0, sy: 0, A: false, B: false, C: false, D: false,
    jump: false, punch: false, kick: false, tail: false, throw: false, roll: false, fire: false, block: false, jumpHeld: false, rush: false, super: false, dash: false };
}
// KOF-style buttons: A 輕拳 / B 輕腳 / C 重拳 / D 重腳. Arrows move (up = sidestep into the screen, down = crouch, back = guard), Space = jump.
// P1: arrows + A(輕拳) S(重拳) D(輕腳) F(重腳). P2: I/J/K/L + numpad 7(輕拳) 8(重拳) 4(輕腳) 5(重腳), numpad 0 jump (a gamepad is easier)
export const MAP1 = { up: ['ArrowUp'], down: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], jump: ['Space'], A: ['KeyA'], C: ['KeyS'], B: ['KeyD'], D: ['KeyF'] };
export const MAP2 = { up: ['KeyI'], down: ['KeyK'], left: ['KeyJ'], right: ['KeyL'], jump: ['Numpad0'], A: ['Numpad7'], C: ['Numpad8'], B: ['Numpad4'], D: ['Numpad5'] };
const GAME_KEYS = new Set([...Object.values(MAP1).flat(), ...Object.values(MAP2).flat()]);
// standard gamepad: X = A 輕拳, Y = C 重拳, A = B 輕腳, B = D 重腳, LB / RB = jump
const PAD = { A: 2, B: 0, C: 3, D: 1, jump: 5, jump2: 4 };

export class Input {
  constructor() {
    this.down = new Set(); this.pressed = new Set(); this.padPrev = [{}, {}];
    addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.code) && !(e.target instanceof HTMLInputElement)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code); this.down.add(e.code);
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    this.intents = [makeIntent(), makeIntent()];
  }
  any(codes, set) { return !!codes && codes.some((c) => set.has(c)); }
  // camRight/camFwd: flattened camera basis in world space
  read(player, map, camRight, camFwd, padIndex) {
    const I = this.intents[player], d = this.down, p = this.pressed;
    let x = (this.any(map.right, d) ? 1 : 0) - (this.any(map.left, d) ? 1 : 0);
    let y = (this.any(map.up, d) ? 1 : 0) - (this.any(map.down, d) ? 1 : 0);
    for (const k of ['A', 'B', 'C', 'D']) I[k] = this.any(map[k], p);
    I.jump = this.any(map.jump, p); I.jumpHeld = this.any(map.jump, d);
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = padIndex != null ? pads[padIndex] : null;
    if (gp) {
      const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
      if (Math.hypot(ax, ay) > 0.25) { x = ax; y = -ay; }
      if (gp.buttons[14]?.pressed) x = -1; if (gp.buttons[15]?.pressed) x = 1; if (gp.buttons[12]?.pressed) y = 1; if (gp.buttons[13]?.pressed) y = -1;
      const prev = this.padPrev[player];
      for (const k in PAD) {
        const on = !!gp.buttons[PAD[k]]?.pressed, key = k === 'jump2' ? 'jump' : k;
        if (on && !prev[k]) I[key] = true;
        if (key === 'jump') I.jumpHeld = I.jumpHeld || on;
        prev[k] = on;
      }
    }
    I.sx = x; I.sy = y;   // raw stick in screen space; the fighter turns it into KOF numpad directions (6 = toward the opponent)
    I.move.set(0, 0, 0).addScaledVector(camRight, x).addScaledVector(camFwd, y);
    if (I.move.lengthSq() > 1) I.move.normalize();
    return I;
  }
  endFrame() { this.pressed.clear(); }
}

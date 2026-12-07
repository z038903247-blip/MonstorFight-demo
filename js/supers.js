// Super-move visuals + damage: giant fire beams and erupting fire pillars (火柱)
import * as THREE from 'three';
import { sfx } from './audio.js';

const VS = /* glsl */`
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`;
const FS = /* glsl */`
uniform float uTime; uniform float uAlpha; uniform float uRep; uniform vec3 uCol; uniform float uPow; uniform float uGain;
varying vec2 vUv; varying vec3 vN; varying vec3 vV;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
void main(){
  float fr = abs(dot(normalize(vN), normalize(vV)));
  float n = n2(vec2(vUv.x * 9.0, vUv.y * uRep - uTime * 7.0)) * 0.6 + n2(vec2(vUv.x * 21.0, vUv.y * uRep * 2.3 - uTime * 12.0)) * 0.4;
  float a = pow(fr, uPow) * (0.25 + 0.75 * n) * uAlpha;
  float tip = smoothstep(0.0, 0.04, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
  gl_FragColor = vec4(uCol * (0.45 + 0.6 * n) * uGain, min(1.0, a * tip * 0.55 * uGain));
}`;
const STYLE = {
  cat: { core: new THREE.Color(0.55, 0.8, 1.2), glow: new THREE.Color(0.08, 0.2, 0.6), pillar: new THREE.Color(0.12, 0.3, 0.8), light: 0x6ab0ff },
  mouse: { core: new THREE.Color(1.2, 0.9, 0.35), glow: new THREE.Color(0.6, 0.22, 0.03), pillar: new THREE.Color(0.75, 0.3, 0.05), light: 0xffb040 },
};
const CYL = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true).translate(0, 0.5, 0);
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();

function mat(col, pow, gain = 1) {
  return new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 }, uRep: { value: 4 }, uCol: { value: col.clone() }, uPow: { value: pow }, uGain: { value: gain } },
  });
}

export class SuperFX {
  constructor(scene, fx, world) {
    this.scene = scene; this.fx = fx; this.world = world; this.beams = new Map(); this.pillars = []; this.t = 0;
    this.onPillarHit = null;
    // fixed light pool: adding/removing lights changes the scene's light count, which makes three.js
    // recompile every material (hundreds of ms in the city) - so the lights always exist and are only borrowed
    this.lights = Array.from({ length: 4 }, () => { const l = new THREE.PointLight(0xffffff, 0, 90, 1.2); l.busy = false; scene.add(l); return l; });
    // invisible warm-up mesh so the beam/pillar shader compiles during loading, not mid-super
    const warm = new THREE.Mesh(CYL, mat(STYLE.cat.core, 0.6)); warm.material.uniforms.uAlpha.value = 0; warm.scale.setScalar(1e-3); warm.frustumCulled = false; scene.add(warm);
  }
  _takeLight(color, dist, decay) {
    const l = this.lights.find((x) => !x.busy); if (!l) return null;
    l.busy = true; l.color.set(color); l.distance = dist; l.decay = decay; l.intensity = 0; return l;
  }
  _freeLight(l) { if (l) { l.busy = false; l.intensity = 0; } }
  setBeam(key, origin, dir, len, r, style, alpha) {
    let b = this.beams.get(key);
    const S = STYLE[style];
    if (!b) {
      const g = new THREE.Group();
      const core = new THREE.Mesh(CYL, mat(S.core, 0.6)), glow = new THREE.Mesh(CYL, mat(S.glow, 1.6));
      core.renderOrder = 5; glow.renderOrder = 4; g.add(glow, core);
      const light = key.endsWith(':0') ? this._takeLight(S.light, 90, 1.2) : null;   // one light per fighter's beams
      this.scene.add(g); b = { g, core, glow, light }; this.beams.set(key, b);
    }
    b.g.position.copy(origin); b.g.quaternion.setFromUnitVectors(UP, dir);
    b.core.scale.set(r * 0.42, len, r * 0.42); b.glow.scale.set(r, len, r);
    for (const m of [b.core, b.glow]) { m.material.uniforms.uAlpha.value = alpha; m.material.uniforms.uRep.value = len / 5; }
    if (b.light) { b.light.position.copy(origin).addScaledVector(dir, Math.min(len, 12)); b.light.intensity = 50 * alpha; }
  }
  endBeam(key) { const b = this.beams.get(key); if (b) { this._freeLight(b.light); this.scene.remove(b.g); b.core.material.dispose(); b.glow.material.dispose(); this.beams.delete(key); } }
  clear() { for (const k of [...this.beams.keys()]) this.endBeam(k); for (const p of this.pillars) { this._freeLight(p.light); this.scene.remove(p.g); } this.pillars = []; }

  pillar(pos, style, owner, { r = 2.6, h = 42, life = 2.2, dps = 150 } = {}) {
    const S = STYLE[style];
    const g = new THREE.Group(); g.position.set(pos.x, Math.max(0, pos.y), pos.z);
    const core = new THREE.Mesh(CYL, mat(S.core, 0.4, 2.2)), glow = new THREE.Mesh(CYL, mat(S.pillar, 1.0, 2.6));
    core.renderOrder = 5; glow.renderOrder = 4; g.add(glow, core);
    const light = this._takeLight(S.light, 50, 1.3); if (light) { light.position.set(g.position.x, g.position.y + 5, g.position.z); light.intensity = 50; }
    this.scene.add(g);
    this.pillars.push({ g, core, glow, light, r, h, life, t: 0, owner, style, dps, hit: new Set(), wset: new Set() });
    this.world.decal('scorch', pos.x, Math.max(0, pos.y), pos.z, r * 3);
    if (pos.y < 0.6) this.world.crater(pos.x, pos.z, r * 1.1, Math.min(0.8, 0.25 + r * 0.1));
    this.fx.dustRing(g.position, r * 1.5, 30); sfx.explode();
  }
  update(dt, fighters) {
    this.t += dt;
    for (const b of this.beams.values()) for (const m of [b.core, b.glow]) m.material.uniforms.uTime.value = this.t;
    const keep = [];
    for (const p of this.pillars) {
      p.t += dt;
      const k = p.t / p.life;
      if (k >= 1) { this._freeLight(p.light); this.scene.remove(p.g); p.core.material.dispose(); p.glow.material.dispose(); continue; }
      const grow = 1 - Math.pow(1 - Math.min(1, p.t / 0.14), 3), fade = k > 0.75 ? 1 - (k - 0.75) / 0.25 : 1, wob = 1 + Math.sin(this.t * 37 + p.r) * 0.06;
      const h = p.h * grow, r = p.r * (p.t < 0.3 ? 1.5 - 0.5 * p.t / 0.3 : 1) * wob;   // erupts wide, then settles
      p.core.scale.set(r * 0.45, h, r * 0.45); p.glow.scale.set(r, h, r);
      for (const m of [p.core, p.glow]) { m.material.uniforms.uTime.value = this.t * 1.3; m.material.uniforms.uAlpha.value = fade; m.material.uniforms.uRep.value = h / 6; }
      if (p.light) p.light.intensity = 50 * fade;
      // embers + flames
      const base = p.g.position;
      if (Math.random() < 0.9) this.fx.flame(_v.set(base.x + (Math.random() - 0.5) * r * 1.6, base.y + 0.3, base.z + (Math.random() - 0.5) * r * 1.6), 2.2);
      if (Math.random() < 0.6) this.fx.flame(_v.set(base.x + (Math.random() - 0.5) * r, base.y + Math.random() * h, base.z + (Math.random() - 0.5) * r), 1.6);
      // world damage: carve a vertical column
      if (k < 0.8) for (let y = 1; y < h; y += 3) this.world.damage(_v.set(base.x, base.y + y, base.z), r + 0.6, p.dps * dt * 2.2, new THREE.Vector3(0, 10, 0), { fire: true, owner: p.owner });
      for (const f of fighters) {
        if (f === p.owner) continue;
        const dx = f.pos.x - base.x, dz = f.pos.z - base.z;
        if (dx * dx + dz * dz < (r + f.radius * 0.8) ** 2 && f.pos.y < base.y + h) this.onPillarHit?.(p, f, dt);
      }
      keep.push(p);
    }
    this.pillars = keep;
  }
}
export const SUPER_NAMES = {
  cat: { super: '超必殺・蒼焰火柱', rush: '亂舞・貓爪百裂拳' },
  mouse: { super: '超必殺・三頭黃金火柱', rush: '亂舞・三頭狂咬連擊' },
};

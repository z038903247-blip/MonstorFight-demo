// Tiny synthesized sound effects (WebAudio, no asset files)
let ctx = null, master = null, noiseBuf = null, fireGain = null;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // continuous fire roar loop
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 600; bp.Q.value = 0.6;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
  fireGain = ctx.createGain(); fireGain.gain.value = 0;
  src.connect(bp); bp.connect(lp); lp.connect(fireGain); fireGain.connect(master); src.start();
}

function noise(dur, freq, q, gain, type = 'lowpass', sweepTo) {
  if (!ctx) return;
  const t = ctx.currentTime, s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random()); s.stop(t + dur + 0.05);
}
function tone(f0, f1, dur, gain, type = 'sine') {
  if (!ctx) return;
  const t = ctx.currentTime, o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

export const sfx = {
  hit(heavy) { noise(heavy ? 0.35 : 0.18, heavy ? 900 : 1600, 0.7, heavy ? 0.9 : 0.6); tone(heavy ? 140 : 200, 40, heavy ? 0.35 : 0.2, heavy ? 0.9 : 0.6); },
  block() { noise(0.12, 3000, 2, 0.4, 'bandpass'); tone(700, 400, 0.08, 0.15, 'square'); },
  whoosh() { noise(0.18, 400, 1.2, 0.25, 'bandpass', 2400); },
  crash(s = 1) { noise(0.7 * s, 700, 0.5, 0.7 * Math.min(1.4, s)); tone(90, 30, 0.6, 0.6 * Math.min(1, s)); },
  explode() { noise(1.2, 500, 0.4, 1.0); tone(70, 25, 1.0, 1.0); },
  thud(s = 1) { tone(110, 35, 0.35, 0.8 * s); noise(0.25, 300, 0.5, 0.4 * s); },
  step(s = 0.5) { tone(70, 28, 0.22, 0.55 * s); noise(0.12, 180, 0.4, 0.25 * s); },
  roar() { tone(160, 70, 0.9, 0.35, 'sawtooth'); noise(0.9, 500, 0.8, 0.3, 'bandpass', 250); },
  splash() { noise(0.6, 1800, 0.5, 0.4, 'highpass', 600); },
  glass() { noise(0.3, 5000, 1, 0.25, 'highpass'); },
  bell() { tone(880, 860, 1.2, 0.3, 'triangle'); tone(1320, 1300, 0.9, 0.15, 'sine'); },
  setFire(level) { if (fireGain) fireGain.gain.setTargetAtTime(level * 0.6, ctx.currentTime, 0.05); },
};

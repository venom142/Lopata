/** Procedural sound effects (WebAudio) — no audio files needed. */
let ctx: AudioContext | null = null;
let enabled = true;
try { enabled = localStorage.getItem('sc_sound') !== '0'; } catch { /* ignore */ }

export const isSoundOn = () => enabled;
export function setSound(on: boolean) { enabled = on; try { localStorage.setItem('sc_sound', on ? '1' : '0'); } catch { /* ignore */ } }

/** Must be called from a user gesture (browsers keep audio locked until then). */
export function unlockAudio() {
  try {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch { /* no audio */ }
}

function noise(dur: number): AudioBufferSourceNode | null {
  if (!ctx) return null;
  const buf = ctx.createBuffer(1, Math.max(1, Math.floor(ctx.sampleRate * dur)), ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource(); s.buffer = buf; return s;
}
function tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + dur + 0.02);
}
function swish(dur: number, f0: number, f1: number, vol: number, delay = 0) {
  if (!ctx) return;
  const s = noise(dur); if (!s) return;
  const t = ctx.currentTime + delay;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(ctx.destination); s.start(t);
}

export const sfx = {
  strike(fallMs: number) { if (enabled) swish(fallMs / 1000, 2600, 500, 0.25); },
  hit() { if (!enabled) return; tone('sine', 150, 45, 0.22, 0.7); tone('triangle', 780, 1250, 0.16, 0.25, 0.02); swish(0.12, 3500, 900, 0.2); },
  miss() { if (!enabled) return; tone('sine', 95, 38, 0.2, 0.55); swish(0.16, 700, 160, 0.3); },
  dash() { if (enabled) swish(0.16, 5000, 1800, 0.07); },
  pause() { if (enabled) tone('square', 330, 250, 0.07, 0.06); },
  achievement() { if (!enabled) return; [660, 880, 1320].forEach((f, i) => tone('triangle', f, f * 1.01, 0.22, 0.2, i * 0.09)); },
};


let eventHitAudio: HTMLAudioElement | null = null;
export function playEventHit() {
  if (!enabled) return;
  try {
    if (!eventHitAudio) { eventHitAudio = new Audio('/goldaaa.mp3'); eventHitAudio.preload = 'auto'; }
    eventHitAudio.currentTime = 0;
    void eventHitAudio.play().catch(() => {});
  } catch { /* browser audio may be unavailable */ }
}

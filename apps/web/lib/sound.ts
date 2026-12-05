'use client';

const MUTE_KEY = 'ludo:muted';

let ctx: AudioContext | null = null;
let muted: boolean | null = null;
const listeners = new Set<(muted: boolean) => void>();

export function isMuted(): boolean {
  if (muted === null) muted = typeof window !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  return muted;
}

export function setMuted(value: boolean) {
  muted = value;
  localStorage.setItem(MUTE_KEY, value ? '1' : '0');
  listeners.forEach((l) => l(value));
}

export function onMutedChange(listener: (muted: boolean) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || isMuted()) return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, duration: number, { type = 'sine', gain = 0.12, delay = 0, slideTo }: {
  type?: OscillatorType;
  gain?: number;
  delay?: number;
  slideTo?: number;
} = {}) {
  const ac = audio();
  if (!ac) return;
  const start = ac.currentTime + delay;
  const osc = ac.createOscillator();
  const amp = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, start + duration);
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(amp).connect(ac.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

/** Short filtered noise burst: knocks, thumps and crunches. */
function noise(duration: number, { gain = 0.1, delay = 0, freq = 1200, q = 1 }: { gain?: number; delay?: number; freq?: number; q?: number } = {}) {
  const ac = audio();
  if (!ac) return;
  const start = ac.currentTime + delay;
  const length = Math.max(1, Math.floor(ac.sampleRate * duration));
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length);
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = q;
  const amp = ac.createGain();
  amp.gain.setValueAtTime(gain, start);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  src.connect(filter).connect(amp).connect(ac.destination);
  src.start(start);
  src.stop(start + duration + 0.02);
}

function vibrate(pattern: number | number[]) {
  if (!isMuted() && typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(pattern);
}

export const sfx = {
  /** Calao takes off: a rising whoosh. */
  calaoTakeOff() {
    noise(0.5, { gain: 0.08, freq: 700, q: 0.7 });
    tone(220, 0.5, { type: 'sine', gain: 0.07, slideTo: 660 });
  },
  /** Calao cash-out: a bright coin chime. */
  calaoCashOut() {
    tone(988, 0.12, { type: 'triangle', gain: 0.1 });
    tone(1319, 0.22, { type: 'triangle', gain: 0.1, delay: 0.08 });
    vibrate(40);
  },
  /** The hornbill flies off: a falling call. */
  calaoFlyAway() {
    tone(740, 0.35, { type: 'sawtooth', gain: 0.04, slideTo: 180 });
    noise(0.25, { gain: 0.05, freq: 500, q: 1 });
  },
  roll() {
    for (let i = 0; i < 5; i++) tone(180 + Math.random() * 220, 0.05, { type: 'square', gain: 0.05, delay: i * 0.07 });
    vibrate(30);
  },
  /** A pawn hops one square; `index` climbs the pitch along the way, like a little run-up. */
  step(index = 0) {
    const f = 520 * Math.pow(1.06, Math.min(index, 12));
    tone(f, 0.07, { type: 'triangle', gain: 0.09, slideTo: f * 1.5 });
    noise(0.03, { gain: 0.05, freq: 2400, q: 2 });
  },
  /** A pawn gets knocked out: thump, a falling "boing" and a cheeky little fanfare. */
  capture() {
    sfx.knock();
    sfx.cheer(0.38);
    vibrate([60, 40, 90]);
  },
  /** Thump and falling "boing" of a piece taken; `index` raises the pitch in a multiple capture. */
  knock(index = 0) {
    const up = Math.pow(1.12, Math.min(index, 8));
    noise(0.14, { gain: 0.22, freq: 300 * up, q: 0.8 });
    tone(140 * up, 0.16, { type: 'sine', gain: 0.25, slideTo: 60 * up });
    tone(880 * up, 0.3, { type: 'square', gain: 0.05, delay: 0.04, slideTo: 110 * up });
    vibrate(40);
  },
  /** Cheeky two-note "ta-daa" after a capture. */
  cheer(delay = 0) {
    tone(330, 0.12, { type: 'triangle', gain: 0.1, delay, slideTo: 495 });
    tone(660, 0.18, { type: 'triangle', gain: 0.1, delay: delay + 0.1, slideTo: 990 });
  },
  /** A draughts piece slides to a square: a soft wooden clack. */
  slide() {
    noise(0.05, { gain: 0.12, freq: 900, q: 3 });
    tone(260, 0.06, { type: 'triangle', gain: 0.08, slideTo: 200 });
  },
  /** A draughts man is crowned. */
  promote() {
    [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.16, { type: 'triangle', gain: 0.09, delay: i * 0.07 }));
    vibrate(60);
  },
  /** One seed dropped in a pit. */
  seed(index = 0) {
    tone(1300 + ((index * 137) % 500), 0.04, { type: 'sine', gain: 0.07 });
    noise(0.025, { gain: 0.04, freq: 3200, q: 4 });
  },
  /** Seeds scooped up: a quick cascade of chimes, more seeds, longer cascade. */
  harvest(seeds: number) {
    const n = Math.min(Math.max(seeds, 2), 10);
    noise(0.12, { gain: 0.12, freq: 600, q: 0.8 });
    for (let i = 0; i < n; i++) tone(988 + i * 90, 0.12, { type: 'triangle', gain: 0.07, delay: 0.06 + i * 0.05 });
    tone(1976, 0.3, { type: 'sine', gain: 0.06, delay: 0.1 + n * 0.05 });
    vibrate([40, 30, 60]);
  },
  finish() {
    [523, 659, 784].forEach((f, i) => tone(f, 0.18, { type: 'triangle', delay: i * 0.09 }));
    vibrate(80);
  },
  yourTurn() {
    tone(880, 0.12, { gain: 0.08 });
    tone(1175, 0.16, { gain: 0.08, delay: 0.1 });
    vibrate(40);
  },
  reaction() {
    tone(660, 0.08, { gain: 0.06, slideTo: 990 });
  },
  win() {
    [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.22, { type: 'triangle', delay: i * 0.13 }));
    vibrate([100, 50, 100, 50, 200]);
  },
};

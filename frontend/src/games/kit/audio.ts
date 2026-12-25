/** The poker table's sound, carried over from the approved mockup (.superpowers/brainstorm/poker-motor/
 * audio.js): the recorded cards and chips (Kenney's Casino Audio, CC0, in public/sfx, played through
 * the app's `sample`) and small synthesized effects (a card's slam, a coin's tick, the riser, the
 * heartbeat, the gong, the flame, the lens, the sand). It plays on the app's shared AudioContext at
 * the player's volume, and stays silent until a gesture has unlocked it. */

import { audioContext, currentVolume, sample as playSample, type Sample } from '../../audio/sfx'

export interface Bus { ctx: AudioContext; master: GainNode; noise: AudioBuffer }
let bus: Bus | null = null

function ensure(): Bus | null {
  const ctx = audioContext()
  if (!ctx) return null
  if (ctx.state === 'suspended') void ctx.resume()
  if (!bus || bus.ctx !== ctx) {
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2
    const master = ctx.createGain()
    master.connect(comp); comp.connect(ctx.destination)
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    bus = { ctx, master, noise }
  }
  bus.master.gain.value = currentVolume()
  return bus
}

function env(g: GainNode, t: number, a: number, peak: number, dec: number, end = 0.0001): void {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t + a)
  g.gain.exponentialRampToValueAtTime(end, t + a + dec)
}

export function tone(B: Bus, freq: number, t: number, dur: number, peak: number, type: OscillatorType = 'sine', dest: AudioNode = B.master, glideTo: number | null = null): void {
  const o = B.ctx.createOscillator(), g = B.ctx.createGain()
  o.type = type; o.frequency.setValueAtTime(freq, t)
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur)
  env(g, t, 0.004, peak, dur)
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05)
}

export function noise(B: Bus, t: number, dur: number, peak: number, type: BiquadFilterType, f: number, q = 1, dest: AudioNode = B.master, fTo: number | null = null, attack = 0.003): void {
  const s = B.ctx.createBufferSource()
  s.buffer = B.noise; s.playbackRate.value = 0.8 + Math.random() * 0.4
  const fl = B.ctx.createBiquadFilter()
  fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q
  if (fTo) fl.frequency.exponentialRampToValueAtTime(fTo, t + dur)
  const g = B.ctx.createGain()
  env(g, t, attack, peak, dur)
  s.connect(fl); fl.connect(g); g.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05)
}

const SOUNDS = {
  knock: (B: Bus, t: number, n = 2) => { for (let i = 0; i < n; i++) { const s = t + i * 0.13; tone(B, 170, s, 0.09, 0.35, 'sine', B.master, 90); noise(B, s, 0.04, 0.25, 'bandpass', 900, 2); } },
  clack: (B: Bus, t: number, big = 1) => { noise(B, t, 0.05, 0.5 * big, 'highpass', 2400, 0.7); tone(B, 1400, t, 0.06, 0.08 * big, 'triangle', B.master, 700); tone(B, 220, t, 0.12, 0.2 * big, 'sine', B.master, 110); },
  thud: (B: Bus, t: number, k = 1) => { tone(B, 110 - k * 6, t, 0.2, 0.32 + k * 0.08, 'sine', B.master, 50); noise(B, t, 0.08, 0.15 + k * 0.05, 'lowpass', 600); },
  stamp: (B: Bus, t: number, big = 1) => { tone(B, 92, t, 0.24 * big, 0.5, 'sine', B.master, 50); noise(B, t, 0.08, 0.28, 'lowpass', 1300); tone(B, 1900 + Math.random() * 400, t + 0.01, 0.5, 0.025 * big, 'triangle'); },
  boom: (B: Bus, t: number, peak = 0.6) => { tone(B, 70, t, 0.9, peak, 'sine', B.master, 30); noise(B, t, 0.5, peak * 0.5, 'lowpass', 380); },
  tick: (B: Bus, t: number, i = 0) => { tone(B, 880 * Math.pow(1.122, i), t, 0.12, 0.07, 'triangle'); },
  ping: (B: Bus, t: number, i = 0) => { tone(B, 660 * Math.pow(1.1225, i), t, 0.5, 0.06, 'sine'); tone(B, 1320 * Math.pow(1.1225, i), t, 0.3, 0.02, 'triangle'); },
  chord: (B: Bus, t: number) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(B, f, t + i * 0.03, 1.4, 0.055, 'triangle')); },
  fanfare: (B: Bus, t: number) => {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { const s = t + i * 0.11; tone(B, f, s, 0.9, 0.06, 'sawtooth'); tone(B, f * 2, s, 0.6, 0.018, 'square'); });
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach(f => tone(B, f, t + 0.5, 1.6, 0.045, 'sawtooth')); noise(B, t + 0.5, 0.3, 0.1, 'highpass', 6000);
  },
  heartbeat: (B: Bus, t: number) => { [0, 0.2].forEach((d, i) => { tone(B, 58, t + d, 0.16, 0.7 - i * 0.2, 'sine', B.master, 38); noise(B, t + d, 0.06, 0.12, 'lowpass', 180); }); },
  whoosh: (B: Bus, t: number, dur = 0.5, lo = 300, hi = 1400, peak = 0.16) => { noise(B, t, dur, peak, 'bandpass', lo, 1.4, B.master, hi, dur * 0.4); },
  sparkle: (B: Bus, t: number, n = 6) => { for (let i = 0; i < n; i++) tone(B, 4600 + Math.random() * 3400, t + i * 0.035, 0.22, 0.022); },
  leaf: (B: Bus, t: number) => { for (let i = 0; i < 10; i++) noise(B, t + Math.random() * 0.9, 0.06, 0.03, 'highpass', 5200 + Math.random() * 2000, 1.5); },
  flame: (B: Bus, t: number, dur = 1.2) => { noise(B, t, dur, 0.22, 'bandpass', 700, 0.8, B.master, 2600, 0.15); for (let i = 0; i < dur * 22; i++) noise(B, t + Math.random() * dur, 0.015, 0.06, 'bandpass', 1200 + Math.random() * 3000, 2); },
  snap: (B: Bus, t: number) => { noise(B, t, 0.03, 0.6, 'highpass', 3000, 0.8); tone(B, 2600, t, 0.05, 0.08, 'square', B.master, 1200); tone(B, 140, t, 0.1, 0.25, 'sine', B.master, 70); },
  lens: (B: Bus, t: number) => { [1800, 2400, 3150].forEach((f, i) => tone(B, f, t + i * 0.05, 0.9, 0.025)); noise(B, t, 0.5, 0.05, 'highpass', 6000, 0.7); },
  swell: (B: Bus, t: number, up = true) => { tone(B, up ? 80 : 160, t, 1.6, 0.25, 'sine', B.master, up ? 160 : 60); noise(B, t, 1.6, 0.08, 'lowpass', 300, 0.6, B.master, up ? 1200 : 200, 0.8); },
  sand: (B: Bus, t: number, dur = 0.3) => { noise(B, t, dur, 0.04, 'bandpass', 3200, 1.2, B.master, 2400, 0.05); },
  bell: (B: Bus, t: number) => { [988, 1480, 2220].forEach((f, i) => tone(B, f, t, 1.0 - i * 0.2, 0.05 / (i + 1))); },
  warn: (B: Bus, t: number) => { tone(B, 1240, t, 0.07, 0.07, 'square'); },
  cool: (B: Bus, t: number) => { tone(B, 220, t, 2.4, 0.12, 'sine', B.master, 98); tone(B, 330, t, 2.0, 0.05, 'sine', B.master, 147); noise(B, t, 2.0, 0.05, 'lowpass', 500, 0.5, B.master, 150, 0.4); },
  gong: (B: Bus, t: number) => { tone(B, 98, t, 3.0, 0.4, 'sine', B.master, 92); [196, 293, 392, 523].forEach((f, i) => tone(B, f * (1 + Math.random() * 0.01), t, 2.6 - i * 0.4, 0.06 / (i + 1), 'sine')); },
  click: (B: Bus, t: number) => { tone(B, 1800, t, 0.03, 0.04, 'square'); },
  // a card slapped onto the felt: a dull body and a paper snap
  slam: (B: Bus, t: number, k = 1) => { tone(B, 120, t, 0.16, 0.22 * k, 'sine', B.master, 55); noise(B, t, 0.05, 0.22 * k, 'bandpass', 1800, 1.1); noise(B, t, 0.12, 0.1 * k, 'lowpass', 500); },
  // the count of a win: a bright coin tick that climbs with the count
  coin: (B: Bus, t: number, i = 0) => { const f = 1500 * Math.pow(1.03, Math.min(i, 40)); tone(B, f, t, 0.07, 0.035, 'triangle'); tone(B, f * 2.01, t, 0.05, 0.012, 'sine'); },
  // tension before the hands open: a low swell that climbs and a breath of noise
  riser: (B: Bus, t: number, dur = 1.4) => { tone(B, 65, t, dur, 0.16, 'sine', B.master, 130); tone(B, 98, t, dur, 0.05, 'triangle', B.master, 196); noise(B, t, dur, 0.07, 'bandpass', 400, 0.9, B.master, 3200, dur * 0.8); },
  // a win streak: an arpeggio that climbs a step with each win in a row
  streak: (B: Bus, t: number, n = 2) => { const base = 392 * Math.pow(1.122, Math.min(n, 8)); [1, 1.26, 1.5, 2].forEach((m, i) => { tone(B, base * m, t + i * 0.07, 0.6, 0.05, 'triangle'); tone(B, base * m * 2, t + i * 0.07, 0.3, 0.015, 'square'); }); },
}

export type TableSound = keyof typeof SOUNDS
type Args<K extends TableSound> = (typeof SOUNDS)[K] extends (B: Bus, t: number, ...a: infer A) => void ? A : never

/** Runs a synthesized effect now, at the player's volume (nothing before a gesture has unlocked the audio). */
export function synth(effect: (B: Bus, t: number) => void): void {
  const B = ensure()
  if (!B || currentVolume() === 0) return
  effect(B, B.ctx.currentTime + 0.005)
}

export function sound<K extends TableSound>(name: K, ...args: Args<K>): void {
  synth((B, t) => (SOUNDS[name] as unknown as (B: Bus, t: number, ...a: Args<K>) => void)(B, t, ...args))
}

/** The mockup's recorded families, by its names. */
const SAMPLE_OF: Record<string, Sample> = {
  'card-slide': 'slide', 'card-place': 'place', 'card-shove': 'shove', 'card-fan': 'fan', 'card-shuffle': 'shuffle',
  'chip-lay': 'lay', 'chips-collide': 'collide', 'chips-handle': 'handle', 'chips-stack': 'stack',
}
export type SampleName = keyof typeof SAMPLE_OF

/** One take of a recorded family. */
export function sample(name: string, vol = 0.8): void {
  const kind = SAMPLE_OF[name]
  if (kind) playSample(kind, vol)
}

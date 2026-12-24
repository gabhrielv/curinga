/** The chess table's synthesized sound, carried over from the approved mockup
 * (.superpowers/brainstorm/xadrez-motor/audio.js): crystal rings and obsidian clacks, the clock's
 * blow, the pen, glass breaking, fire, ice, fog, the heartbeat of the mate. It plays on the app's
 * shared AudioContext at the player's volume, and stays silent until a gesture has unlocked it. */

import { audioContext, currentVolume } from '../../audio/sfx'

interface Bus { ctx: AudioContext; master: GainNode; noise: AudioBuffer }
let bus: Bus | null = null

function ensure(): Bus | null {
  const ctx = audioContext()
  if (!ctx) return null
  if (ctx.state === 'suspended') void ctx.resume()
  if (!bus || bus.ctx !== ctx) {
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2
    const master = ctx.createGain()
    master.connect(comp); comp.connect(ctx.destination)
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = noise.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    bus = { ctx, master, noise }
  }
  bus.master.gain.value = 0.55 * currentVolume()
  return bus
}

function env(g: GainNode, t: number, a: number, peak: number, dec: number, end = 0.0001): void {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t + a)
  g.gain.exponentialRampToValueAtTime(end, t + a + dec)
}

function tone(b: Bus, freq: number, t: number, dur: number, peak: number, type: OscillatorType = 'sine', glideTo: number | null = null): void {
  const o = b.ctx.createOscillator(), g = b.ctx.createGain()
  o.type = type; o.frequency.setValueAtTime(freq, t)
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur)
  env(g, t, 0.004, peak, dur)
  o.connect(g); g.connect(b.master); o.start(t); o.stop(t + dur + 0.05)
}

function noise(b: Bus, t: number, dur: number, peak: number, type: BiquadFilterType, f: number, q = 1, fTo: number | null = null, attack = 0.003): void {
  const s = b.ctx.createBufferSource(); s.buffer = b.noise
  s.playbackRate.value = 0.8 + Math.random() * 0.4
  const fl = b.ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); fl.Q.value = q
  if (fTo) fl.frequency.exponentialRampToValueAtTime(fTo, t + dur)
  const g = b.ctx.createGain(); env(g, t, attack, peak, dur)
  s.connect(fl); fl.connect(g); g.connect(b.master)
  s.start(t, Math.random() * 1.5); s.stop(t + dur + 0.05)
}

function play<A extends unknown[]>(fn: (b: Bus, t: number, ...args: A) => void): (...args: A) => void {
  return (...args: A) => {
    const b = ensure()
    if (!b || currentVolume() === 0) return
    fn(b, b.ctx.currentTime + 0.005, ...args)
  }
}

/** mat: 0 crystal (white), 1 obsidian (black). */
export const SFX = {
  /** A piece set down on the board. */
  land: play((b, t, mat: number, hard: number = 1) => {
    if (mat === 0) { // crystal: a clear, inharmonic ring
      ;[2380, 3610, 5240, 7020].forEach((f, i) => tone(b, f * (0.98 + Math.random() * 0.04), t, 0.5 - i * 0.08, (0.10 * hard) / (i + 1)))
      noise(b, t, 0.03, 0.18 * hard, 'highpass', 3000)
    } else { // obsidian: a dense glassy clack
      tone(b, 980, t, 0.16, 0.12 * hard, 'triangle'); tone(b, 1620, t, 0.10, 0.06 * hard)
      noise(b, t, 0.05, 0.22 * hard, 'bandpass', 2200, 1.2)
    }
    tone(b, 150, t, 0.10, 0.22 * hard, 'sine', 70) // weight on the board
  }),
  lift: play((b, t) => { noise(b, t, 0.08, 0.05, 'bandpass', 1800, 0.8) }),
  clock: play((b, t) => { noise(b, t, 0.025, 0.25, 'bandpass', 2600, 3); tone(b, 1900, t, 0.04, 0.05, 'square'); tone(b, 120, t + 0.01, 0.06, 0.12) }),
  pen: play((b, t, n: number = 4) => { for (let i = 0; i < n; i++) noise(b, t + i * 0.07 + Math.random() * 0.03, 0.05, 0.025, 'bandpass', 4200 + Math.random() * 1500, 2) }),
  shatter: play((b, t, mat: number, big: number = 1) => {
    if (mat === 0) {
      noise(b, t, 0.45 * big, 0.5, 'highpass', 2600); noise(b, t, 0.12, 0.35, 'bandpass', 5200, 0.7)
      for (let i = 0; i < 16 * big; i++) tone(b, 3000 + Math.random() * 6500, t + Math.random() * 0.35 * big, 0.08 + Math.random() * 0.3, 0.035)
    } else {
      noise(b, t, 0.35 * big, 0.55, 'bandpass', 1300, 0.6); tone(b, 110, t, 0.25, 0.4, 'sine', 50)
      for (let i = 0; i < 9 * big; i++) tone(b, 1400 + Math.random() * 3000, t + Math.random() * 0.25 * big, 0.06 + Math.random() * 0.15, 0.03, 'triangle')
    }
  }),
  whoosh: play((b, t, dur: number = 0.5, lo: number = 300, hi: number = 1400, peak: number = 0.18) => { noise(b, t, dur, peak, 'bandpass', lo, 1.4, hi, dur * 0.4) }),
  boom: play((b, t, peak: number = 0.6) => { tone(b, 72, t, 0.8, peak, 'sine', 32); noise(b, t, 0.5, peak * 0.5, 'lowpass', 400) }),
  check: play((b, t) => {
    tone(b, 64, t, 0.7, 0.55, 'sine', 34)
    ;[420, 1134, 1786, 2510].forEach((f, i) => tone(b, f, t, 1.1 - i * 0.2, 0.09 / (i * 0.6 + 1), 'sine'))
    noise(b, t, 0.2, 0.25, 'lowpass', 900)
  }),
  stamp: play((b, t) => { tone(b, 95, t, 0.18, 0.45, 'sine', 55); noise(b, t, 0.06, 0.2, 'lowpass', 1200) }),
  tick: play((b, t, i: number = 0) => { tone(b, 880 * Math.pow(1.122, i), t, 0.12, 0.08, 'triangle') }),
  chord: play((b, t) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(b, f, t + i * 0.03, 1.4, 0.06, 'triangle')) }),
  fanfare: play((b, t) => {
    ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) => { const s = t + i * 0.11; tone(b, f, s, 0.9, 0.07, 'sawtooth'); tone(b, f * 2, s, 0.6, 0.02, 'square') })
    ;[523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f) => tone(b, f, t + 0.5, 1.6, 0.05, 'sawtooth'))
    noise(b, t + 0.5, 0.3, 0.12, 'highpass', 6000)
  }),
  rumble: play((b, t, dur: number = 1.2) => { noise(b, t, dur, 0.4, 'lowpass', 140, 0.7, 60, dur * 0.4) }),
  crackle: play((b, t, dur: number = 1.5, dens: number = 26) => {
    for (let i = 0; i < dur * dens; i++) noise(b, t + Math.random() * dur, 0.012 + Math.random() * 0.02, 0.06 + Math.random() * 0.1, 'bandpass', 900 + Math.random() * 3500, 2)
  }),
  hiss: play((b, t, dur: number = 0.7) => { noise(b, t, dur, 0.22, 'highpass', 3500, 0.7, 6000, 0.02) }),
  freeze: play((b, t) => {
    for (let i = 0; i < 18; i++) noise(b, t + Math.random() * 0.8, 0.02, 0.08, 'highpass', 5000 + Math.random() * 3000, 3)
    for (let i = 0; i < 7; i++) tone(b, 4000 + Math.random() * 3500, t + Math.random() * 0.8, 0.25, 0.025)
    noise(b, t, 0.9, 0.06, 'bandpass', 7000, 0.8)
  }),
  slide: play((b, t, dur: number = 0.45) => { noise(b, t, dur, 0.16, 'bandpass', 2800, 1.6, 1200, 0.03); tone(b, 3200, t, dur, 0.015, 'sine', 2400) }),
  fog: play((b, t) => { noise(b, t, 2.0, 0.22, 'lowpass', 220, 0.8, 800, 0.9); noise(b, t + 0.2, 1.6, 0.05, 'bandpass', 1200, 0.5, 400, 0.8) }),
  heartbeat: play((b, t) => {
    ;[0, 0.2].forEach((d, i) => { tone(b, 58, t + d, 0.16, 0.7 - i * 0.2, 'sine', 38); noise(b, t + d, 0.06, 0.12, 'lowpass', 180) })
  }),
  creak: play((b, t, dur: number = 1.0) => {
    const o = b.ctx.createOscillator(), g = b.ctx.createGain(), f = b.ctx.createBiquadFilter()
    o.type = 'sawtooth'; o.frequency.setValueAtTime(70, t)
    for (let i = 0; i < 10; i++) o.frequency.linearRampToValueAtTime(60 + Math.random() * 60, t + (dur * (i + 1)) / 10)
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 6
    env(g, t, 0.15, 0.13, dur)
    o.connect(f); f.connect(g); g.connect(b.master); o.start(t); o.stop(t + dur + 0.2)
    for (let i = 0; i < 10; i++) noise(b, t + Math.random() * dur, 0.02, 0.06, 'highpass', 4000, 2)
  }),
  /** Brass plates closing round a piece, or one of them cracking. */
  metal: play((b, t, hard: number = 1) => {
    ;[612, 1103, 1741, 2590].forEach((f, i) => tone(b, f * (0.97 + Math.random() * 0.06), t + i * 0.012, 0.42 - i * 0.07, (0.085 * hard) / (i * 0.5 + 1), 'triangle'))
    noise(b, t, 0.05, 0.20 * hard, 'bandpass', 3100, 1.6); tone(b, 180, t, 0.09, 0.16 * hard, 'sine', 90)
  }),
  /** A block of stone grinding up out of the board, and its last thud. */
  stone: play((b, t, dur: number = 0.55) => {
    noise(b, t, dur, 0.34, 'lowpass', 420, 1.1, 190, 0.05); noise(b, t, dur, 0.10, 'bandpass', 1500, 2.2, 800, 0.05)
    tone(b, 64, t + dur * 0.92, 0.30, 0.5, 'sine', 34); noise(b, t + dur * 0.92, 0.10, 0.28, 'lowpass', 700)
  }),
  thud: play((b, t, i: number = 0) => { tone(b, 120 - i * 4, t, 0.16, 0.3, 'sine', 60); noise(b, t, 0.05, 0.12, 'bandpass', 700, 1.5) }),
  /** Sand running out of a crumbling piece: a soft low hiss that thins as it ends. */
  sand: play((b, t, dur: number = 1.3) => { noise(b, t, dur, 0.10, 'bandpass', 1100, 0.7, 420, 0.12); noise(b, t + 0.05, dur * 0.7, 0.05, 'highpass', 4200, 0.6, 2600, 0.08) }),
  pop: play((b, t) => { noise(b, t, 0.08, 0.3, 'highpass', 1500); tone(b, 600, t, 0.05, 0.05, 'square', 300) }),
  sparkle: play((b, t) => { for (let i = 0; i < 6; i++) tone(b, 5000 + Math.random() * 3000, t + i * 0.04, 0.2, 0.025) }),
}

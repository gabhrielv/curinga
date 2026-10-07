/** Small synthesized sound effects (no assets). CC0 samples replace them in F6. */
export type Sfx = 'card' | 'chips' | 'chaos' | 'win' | 'lose' | 'click' | 'fold'

let ctx: AudioContext | null = null
let volume = 0.6

export function setVolume(value: number): void {
  volume = Math.max(0, Math.min(1, value))
}

/**
 * Call from a user gesture (tap, click, key). Browsers, iOS Safari in particular, only let a
 * context start inside a gesture, so it is created and resumed here rather than on first play.
 */
export function unlockAudio(): void {
  if (typeof AudioContext === 'undefined') return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
}

function tone(audio: AudioContext, freq: number, start: number, duration: number, type: OscillatorType, gain: number): void {
  const at = audio.currentTime + start
  const osc = audio.createOscillator()
  const amp = audio.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, at)
  amp.gain.setValueAtTime(gain * volume, at)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + duration)
  osc.connect(amp).connect(audio.destination)
  osc.start(at)
  osc.stop(at + duration)
}

export function play(sfx: Sfx): void {
  if (!ctx || volume === 0) return
  const audio = ctx
  switch (sfx) {
    case 'card': tone(audio, 900, 0, 0.05, 'triangle', 0.25); break
    case 'click': tone(audio, 600, 0, 0.04, 'square', 0.12); break
    case 'chips': [0, 0.05, 0.1].forEach((t, i) => tone(audio, 1800 + i * 200, t, 0.06, 'square', 0.1)); break
    case 'chaos': [0, 0.08, 0.16, 0.24].forEach((t, i) => tone(audio, 220 * 2 ** (i / 2), t, 0.2, 'sawtooth', 0.15)); break
    case 'win': [523, 659, 784].forEach((freq, i) => tone(audio, freq, i * 0.1, 0.25, 'triangle', 0.25)); break
    case 'lose': tone(audio, 180, 0, 0.35, 'sawtooth', 0.2); break
    case 'fold': tone(audio, 330, 0, 0.12, 'sine', 0.08); break // soft: cards slid away
  }
}

/** One step of a balance count: the pitch climbs with the count (spec §5.3). */
export function tick(step: number, total: number): void {
  if (!ctx || volume === 0) return
  tone(ctx, 520 * 2 ** ((step / Math.max(1, total)) * 1.4), 0, 0.07, 'triangle', 0.12)
}

/** A rising major chord for tier 2 and 3 wins. */
export function chord(): void {
  if (!ctx || volume === 0) return
  const audio = ctx
  ;[523, 659, 784, 1046].forEach((freq, i) => tone(audio, freq, i * 0.07, 0.5, 'triangle', 0.14))
}

/** Two clay chips touching: my bet landing. */
export function clink(): void {
  if (!ctx || volume === 0) return
  const audio = ctx
  ;[2400, 3100].forEach((freq, i) => tone(audio, freq, i * 0.03, 0.04, 'square', 0.06))
}

function glide(audio: AudioContext, from: number, to: number, start: number, duration: number, type: OscillatorType, gain: number): void {
  const at = audio.currentTime + start
  const osc = audio.createOscillator()
  const amp = audio.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(from, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + duration)
  amp.gain.setValueAtTime(gain * volume, at)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + duration)
  osc.connect(amp).connect(audio.destination)
  osc.start(at)
  osc.stop(at + duration)
}

/** A low hit: a hand's name stamping down, each blow of a trips, an all-in. */
export function thump(strength = 1): void {
  if (!ctx || volume === 0) return
  glide(ctx, 110, 50, 0, 0.22, 'sine', 0.5 * strength)
}

/** A firework: a low burst and a crackle. */
export function boom(): void {
  if (!ctx || volume === 0) return
  const audio = ctx
  glide(audio, 160, 40, 0, 0.4, 'sawtooth', 0.1)
  ;[0.12, 0.18, 0.25].forEach((t) => tone(audio, 3000 + Math.random() * 1500, t, 0.03, 'square', 0.03))
}

/** Four rising notes: the full house's gold ribbon. */
export function fanfare(): void {
  if (!ctx || volume === 0) return
  const audio = ctx
  ;[523, 659, 784, 1046].forEach((freq, i) => tone(audio, freq, i * 0.11, 0.5, 'triangle', 0.12))
}

/** The fan's sweep behind the board. */
export function sweep(): void {
  if (!ctx || volume === 0) return
  glide(ctx, 220, 1400, 0, 0.5, 'sawtooth', 0.05)
}

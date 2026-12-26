/**
 * Sound effects: recorded cards and chips (Kenney's Casino Audio, CC0, in public/sfx) and small
 * synthesized cues for the rest (ticks, chords, thumps).
 */
import { asset } from '../app/asset'

export type Sfx = 'card' | 'chips' | 'chaos' | 'win' | 'lose' | 'click' | 'fold'

let ctx: AudioContext | null = null
let volume = 0.6

export function setVolume(value: number): void {
  volume = Math.max(0, Math.min(1, value))
}

/** The shared context once a gesture has unlocked it (the chess table synthesizes on it too). */
export function audioContext(): AudioContext | null {
  return ctx
}

/** The player's volume, 0 to 1. */
export function currentVolume(): number {
  return volume
}

/**
 * Call from a user gesture (tap, click, key). Browsers, iOS Safari in particular, only let a
 * context start inside a gesture, so it is created and resumed here rather than on first play.
 */
export function unlockAudio(): void {
  if (typeof AudioContext === 'undefined') return
  ctx ??= new AudioContext()
  if (ctx.state === 'suspended') void ctx.resume()
  void loadSamples()
}

/** The recorded families; each has a few takes, one drawn at random every time. */
export type Sample = 'shuffle' | 'slide' | 'place' | 'shove' | 'fan' | 'lay' | 'collide' | 'stack' | 'handle'

const takes = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}-${i + 1}`)
const SAMPLES: Record<Sample, string[]> = {
  shuffle: ['card-shuffle'],
  slide: takes('card-slide', 8),
  place: takes('card-place', 4),
  shove: takes('card-shove', 4),
  fan: takes('card-fan', 2),
  lay: takes('chip-lay', 3),
  collide: takes('chips-collide', 4),
  stack: takes('chips-stack', 6),
  handle: takes('chips-handle', 6),
}
const buffers = new Map<Sample, AudioBuffer[]>()
const lastPlayed = new Map<Sample, number>()
let loading: Promise<void> | null = null

/** Fetches and decodes every take once; unlockAudio starts it inside the first gesture. */
export function loadSamples(): Promise<void> {
  if (loading) return loading
  if (!ctx) return Promise.resolve()
  const audio = ctx
  loading = Promise.all((Object.entries(SAMPLES) as [Sample, string[]][]).map(async ([kind, files]) => {
    const decoded = await Promise.all(files.map(async (file) => {
      try {
        const response = await fetch(asset(`sfx/${file}.mp3`))
        return await audio.decodeAudioData(await response.arrayBuffer())
      } catch {
        return null // a missing take only makes its family smaller
      }
    }))
    buffers.set(kind, decoded.filter((b): b is AudioBuffer => b !== null))
  })).then(() => undefined)
  return loading
}

/** One take of a family, its speed varied by up to 6% so repeats never sound mechanical; a family plays at most once every 38 ms. */
export function sample(kind: Sample, gain = 0.8): void {
  if (!ctx || volume === 0) return
  const list = buffers.get(kind)
  if (!list || list.length === 0) return
  const now = ctx.currentTime
  if (now - (lastPlayed.get(kind) ?? -Infinity) < 0.038) return
  lastPlayed.set(kind, now)
  const source = ctx.createBufferSource()
  source.buffer = list[Math.floor(Math.random() * list.length)]!
  source.playbackRate.value = 0.94 + Math.random() * 0.12
  const amp = ctx.createGain()
  amp.gain.value = gain * volume
  source.connect(amp).connect(ctx.destination)
  source.start()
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

/** A knuckle on the felt (a check): a short burst of low noise and a dull thud. */
export function knock(): void {
  if (!ctx || volume === 0) return
  const audio = ctx
  const length = Math.floor(audio.sampleRate * 0.07)
  const buffer = audio.createBuffer(1, length, audio.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3
  const source = audio.createBufferSource()
  source.buffer = buffer
  const filter = audio.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.value = 850
  const amp = audio.createGain()
  amp.gain.value = 1.1 * volume
  source.connect(filter).connect(amp).connect(audio.destination)
  source.start()
  glide(audio, 150, 60, 0, 0.1, 'sine', 0.4)
}

/** The last seconds of a decision clock, once a second. */
export function tock(): void {
  if (!ctx || volume === 0) return
  tone(ctx, 1250, 0, 0.05, 'square', 0.035)
}

/** The fan's sweep behind the board. */
export function sweep(): void {
  if (!ctx || volume === 0) return
  glide(ctx, 220, 1400, 0, 0.5, 'sawtooth', 0.05)
}

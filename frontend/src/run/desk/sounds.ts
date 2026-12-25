/** The desk's own sounds, synthesized: the nib, paper, a rubber stamp, a mark that climbs a scale,
 * the ledger falling shut (.superpowers/brainstorm/run-motor/audio.js). The rest is the table kit's. */

import { type Bus, noise, sample, sound, synth, type TableSound, tone } from '../../games/kit/audio'

const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 19]

const SOUNDS = {
  /** The nib on paper, for as long as it writes. */
  pen: (B: Bus, t: number, long = 0.4) => {
    const strokes = Math.max(2, Math.round(long / 0.07))
    for (let i = 0; i < strokes; i++) {
      noise(B, t + (i * long) / strokes + Math.random() * 0.02, 0.05, 0.05, 'bandpass', 4200 + Math.random() * 1500, 2)
    }
  },
  paper: (B: Bus, t: number, k = 1) => {
    noise(B, t, 0.3, 0.13 * k, 'bandpass', 1500, 0.7, B.master, 4200, 0.07)
    noise(B, t + 0.2, 0.16, 0.07 * k, 'highpass', 3200, 0.7)
  },
  press: (B: Bus, t: number) => {
    tone(B, 92, t, 0.24, 0.5, 'sine', B.master, 50)
    noise(B, t, 0.08, 0.28, 'lowpass', 1300)
  },
  /** The n-th mark of the ruler or line of the rules: each a note higher. */
  mark: (B: Bus, t: number, n = 1) => {
    tone(B, 150, t, 0.1, 0.26, 'sine', B.master, 74)
    noise(B, t, 0.04, 0.16, 'lowpass', 1500)
    tone(B, 523 * 1.0595 ** SCALE[Math.max(0, Math.min(n, SCALE.length) - 1)]!, t + 0.01, 0.34, 0.06, 'triangle')
  },
  /** A drop of wax. */
  drip: (B: Bus, t: number) => {
    tone(B, 300 + Math.random() * 70, t, 0.09, 0.13, 'sine', B.master, 130)
    noise(B, t, 0.05, 0.05, 'lowpass', 900)
  },
  tear: (B: Bus, t: number) => {
    for (let i = 0; i < 16; i++) noise(B, t + i * 0.021, 0.03, 0.16, 'bandpass', 1800 + i * 160 + Math.random() * 900, 1.3)
  },
  /** A big rubber stamp, by its whole weight. */
  slam: (B: Bus, t: number, k = 1) => {
    tone(B, 84, t, 0.5, 0.7 * k, 'sine', B.master, 34)
    tone(B, 190, t, 0.1, 0.3 * k, 'triangle', B.master, 80)
    noise(B, t, 0.12, 0.5 * k, 'lowpass', 1100)
    noise(B, t + 0.02, 0.3, 0.1 * k, 'bandpass', 420, 0.8)
  },
  /** Casino plaques put down together. */
  plaque: (B: Bus, t: number) => {
    [0, 0.07, 0.12].forEach((later, i) => {
      tone(B, 1150 - i * 130, t + later, 0.16, 0.1 - i * 0.02, 'triangle', B.master, 820)
      tone(B, 2700 - i * 200, t + later, 0.08, 0.035, 'sine')
      noise(B, t + later, 0.03, 0.22 - i * 0.05, 'highpass', 2600)
    })
  },
  book: (B: Bus, t: number) => {
    tone(B, 62, t, 0.8, 0.8, 'sine', B.master, 28)
    noise(B, t, 0.2, 0.6, 'lowpass', 700)
    noise(B, t + 0.02, 0.6, 0.16, 'bandpass', 1300, 0.6, B.master, 300)
  },
}

type Args<K extends keyof typeof SOUNDS> = (typeof SOUNDS)[K] extends (B: Bus, t: number, ...a: infer A) => void ? A : never

let hushed = false
/** While a staging is hurried to its end, what is left of it makes no sound. */
export const hush = (still: boolean) => { hushed = still }

/** Plays one of the desk's sounds. */
export function ink<K extends keyof typeof SOUNDS>(name: K, ...args: Args<K>): void {
  if (hushed) return
  synth((B, t) => (SOUNDS[name] as unknown as (B: Bus, t: number, ...a: Args<K>) => void)(B, t, ...args))
}

/** One of the table kit's, on the desk. */
export const ring = (name: TableSound) => { if (!hushed) (sound as (name: TableSound) => void)(name) }

/** A recorded card on leather: a paper leaving. */
export const slide = () => { if (!hushed) sample('card-slide', 0.3) }
/** Fichas changing hands. */
export const chips = () => { if (!hushed) sample('chips-handle', 0.7) }

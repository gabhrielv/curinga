/** Small synthesized sound effects (no assets). CC0 samples replace them in F6. */
export type Sfx = 'card' | 'chips' | 'chaos' | 'win' | 'lose' | 'click'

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

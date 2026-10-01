import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Minimal Web Audio stand-in that records what the module asks for. */
class FakeAudioContext {
  static created = 0
  static gains: number[] = []
  currentTime = 0
  destination = {}
  state: AudioContextState = 'suspended'
  constructor() {
    FakeAudioContext.created += 1
  }
  resume() {
    this.state = 'running'
    return Promise.resolve()
  }
  createOscillator() {
    return { type: 'sine', frequency: { setValueAtTime: () => {} }, connect: (node: unknown) => node, start: () => {}, stop: () => {} }
  }
  createGain() {
    return {
      gain: { setValueAtTime: (value: number) => FakeAudioContext.gains.push(value), exponentialRampToValueAtTime: () => {} },
      connect: (node: unknown) => node,
    }
  }
}

async function freshSfx() {
  vi.resetModules()
  return import('./sfx')
}

describe('sfx', () => {
  beforeEach(() => {
    FakeAudioContext.created = 0
    FakeAudioContext.gains = []
    vi.stubGlobal('AudioContext', FakeAudioContext)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('stays silent before the first user gesture', async () => {
    const { play } = await freshSfx()
    play('card')
    expect(FakeAudioContext.created).toBe(0)
    expect(FakeAudioContext.gains).toEqual([])
  })

  it('creates and resumes one context inside the gesture, then reuses it', async () => {
    const { play, unlockAudio } = await freshSfx()
    unlockAudio()
    expect(FakeAudioContext.created).toBe(1)
    play('card')
    play('chips')
    expect(FakeAudioContext.created).toBe(1)
    expect(FakeAudioContext.gains.length).toBe(4) // card: 1 tone, chips: 3 tones
  })

  it('is silent when muted and clamps the volume to 0..1', async () => {
    const { play, setVolume, unlockAudio } = await freshSfx()
    unlockAudio()
    setVolume(0)
    play('win')
    expect(FakeAudioContext.gains).toEqual([])
    setVolume(5)
    play('card')
    expect(FakeAudioContext.gains).toEqual([0.25]) // card gain 0.25 x volume 1
  })

  it('does nothing where Web Audio does not exist', async () => {
    vi.stubGlobal('AudioContext', undefined)
    const { play, unlockAudio } = await freshSfx()
    expect(() => {
      unlockAudio()
      play('chaos')
    }).not.toThrow()
  })
})

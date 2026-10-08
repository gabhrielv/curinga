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

describe('sfx samples (recorded cards and chips)', () => {
  const started: { rate: number; gain: number }[] = []
  let now = 0
  let gain = 1

  /** A Web Audio stand-in that also decodes and plays buffers; `now` is its clock, `gain` the last gain set. */
  class SampleContext {
    destination = {}
    state: AudioContextState = 'suspended'
    sampleRate = 8000
    get currentTime() {
      return now
    }
    resume() {
      this.state = 'running'
      return Promise.resolve()
    }
    createOscillator() {
      return { type: 'sine', frequency: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: (node: unknown) => node, start: () => {}, stop: () => {} }
    }
    createGain() {
      return {
        gain: { set value(v: number) { gain = v }, get value() { return gain }, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} },
        connect: (node: unknown) => node,
      }
    }
    createBiquadFilter() {
      return { type: 'lowpass', frequency: { value: 0 }, connect: (node: unknown) => node }
    }
    createBuffer(_channels: number, length: number) {
      return { getChannelData: () => new Float32Array(length) }
    }
    decodeAudioData() {
      return Promise.resolve({} as AudioBuffer)
    }
    createBufferSource() {
      const source = { buffer: null as unknown, playbackRate: { value: 1 }, connect: (node: unknown) => node,
        start: () => started.push({ rate: source.playbackRate.value, gain }) }
      return source
    }
  }

  beforeEach(() => {
    started.length = 0
    now = 0
    gain = 1
    vi.stubGlobal('AudioContext', SampleContext)
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('loads every sample once, after the first gesture, and plays one of the family', async () => {
    const { loadSamples, sample, unlockAudio } = await freshSfx()
    sample('slide')
    expect(started).toEqual([]) // nothing before a gesture
    unlockAudio()
    await loadSamples()
    await loadSamples()
    expect(fetch).toHaveBeenCalledWith('/sfx/card-slide-1.mp3')
    expect(fetch).toHaveBeenCalledTimes(38)
    sample('slide')
    expect(started).toHaveLength(1)
    expect(started[0]!.rate).toBeGreaterThanOrEqual(0.94)
    expect(started[0]!.rate).toBeLessThanOrEqual(1.06)
  })

  it('plays a family at most once every 38 ms and follows the volume', async () => {
    const { loadSamples, sample, setVolume, unlockAudio } = await freshSfx()
    unlockAudio()
    await loadSamples()
    sample('lay')
    sample('lay')
    expect(started).toHaveLength(1)
    now = 0.05
    setVolume(0.5)
    sample('lay', 0.8)
    expect(started).toHaveLength(2)
    expect(started[1]!.gain).toBeCloseTo(0.4)
    setVolume(0)
    now = 1
    sample('lay')
    expect(started).toHaveLength(2)
  })

  it('knocks on the table with a short burst of noise', async () => {
    const { knock, unlockAudio } = await freshSfx()
    unlockAudio()
    knock()
    expect(started).toHaveLength(1)
  })
})

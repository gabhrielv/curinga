import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { frameOf } from './build'
import { attachGestures } from './gestures'
import { makeTable, SCENARIOS, type ScenarioName } from './harness'

const sound = vi.hoisted(() => vi.fn())
vi.mock('../../kit/audio', async (orig) => ({ ...(await orig<typeof import('../../kit/audio')>()), sound }))

let now = 0
beforeEach(() => {
  vi.useFakeTimers()
  gsap.ticker.remove(gsap.updateRoot)
  now = 10_000
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  sound.mockClear()
})
afterEach(() => {
  vi.restoreAllMocks()
  gsap.globalTimeline.clear()
  gsap.ticker.add(gsap.updateRoot)
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const ALL = ['hit', 'stand', 'double', 'split']
/** My table at rest on a view, its canvas listening, with what the server lets me do now. */
async function signals(name: ScenarioName, i: number, legal: string[] = ALL) {
  const t = makeTable({ seat: SCENARIOS[name].seat })
  await t.feed([SCENARIOS[name].views.at(i)!])
  const canvas = document.createElement('canvas')
  document.body.append(canvas)
  const acts: string[] = [], labels: (string | null)[] = []
  let allowed = legal
  const detach = attachGestures(canvas, t.scene, { legal: () => allowed, act: (k) => acts.push(k), label: (text) => labels.push(text) })
  const fire = (target: EventTarget, type: string, [x, y]: readonly number[], id: number) => {
    const e = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y })
    Object.defineProperty(e, 'pointerId', { value: id })
    target.dispatchEvent(e)
  }
  const down = (at: readonly number[], id = 1) => fire(canvas, 'pointerdown', at, id)
  const move = (at: readonly number[], id = 1) => fire(window, 'pointermove', at, id)
  const up = (at: readonly number[], id = 1) => fire(window, 'pointerup', at, id)
  const cancel = (at: readonly number[], id = 1) => fire(window, 'pointercancel', at, id)
  /** A tap: down, `ms` later up, `by` px further. */
  const tap = (at: readonly number[], ms = 80, by = 0) => { down(at); now += ms; up([at[0]! + by, at[1]!]) }
  const centre = (r: DOMRect | null): [number, number] => [r!.x + r!.width / 2, r!.y + r!.height / 2]
  const ring = centre(t.scene.screenRect({ kind: 'circle' }))
  const hand = (h = 0) => centre(t.scene.screenRect({ kind: 'myCards', hand: h }))
  // the felt between the crupiê and me: neither my circle nor my cards
  const felt: [number, number] = [195, 330]
  /** Chips drawn up in the air, over the piles at rest: my pile under the finger. */
  const lifted = () => frameOf(t.scene.world, t.scene.table!, t.scene.renderer.camera).draws
    .filter((d) => d.mesh === 'chip').flatMap((d) => d.items).filter((it) => it.p[1] > 0.11).length
  expect(t.scene.overCircle(...felt)).toBe(false)
  expect(t.scene.overMyHand(...felt)).toBe(false)
  return { t, canvas, acts, labels, detach, down, move, up, cancel, tap, ring, hand, felt, lifted, allow: (l: string[]) => { allowed = l } }
}

describe('two quick taps on the felt: Pedir', () => {
  it('two taps within 340 ms and 44 px, each shorter than 320 ms and 14 px, ask for a card with a knock', async () => {
    const g = await signals('hit_stand_win', 8)
    g.tap(g.felt)
    now += 200
    g.tap([g.felt[0] + 30, g.felt[1] + 20])
    expect(g.acts).toEqual(['hit'])
    expect(sound).toHaveBeenCalledWith('knock', 2)
    // a third tap starts a new pair, even within 340 ms of the first: one more is not another card
    now += 2000
    g.tap(g.felt)
    now += 40
    g.tap(g.felt)
    now += 40
    g.tap(g.felt)
    expect(g.acts).toEqual(['hit', 'hit'])
  })

  it('taps too far apart in time or space, a long press or a tap that slides are not a double tap', async () => {
    const g = await signals('hit_stand_win', 8)
    const pair = (second: () => void) => { now += 2000; g.tap(g.felt); second() }
    pair(() => { now += 280; g.tap(g.felt) }) // lifted 360 ms after the first
    pair(() => { now += 100; g.tap([g.felt[0] + 50, g.felt[1]]) }) // 50 px away
    pair(() => { now += 100; g.tap(g.felt, 80, 16) }) // the second slid 16 px
    now += 2000
    g.tap(g.felt, 330) // the first held 330 ms
    now += 40
    g.tap(g.felt)
    expect(g.acts).toEqual([])
    // and over my own cards two taps still ask
    now += 2000
    g.tap(g.hand())
    now += 150
    g.tap(g.hand())
    expect(g.acts).toEqual(['hit'])
  })
})

describe('a sideways swipe over my hand: Parar', () => {
  it('past 55 px sideways and under 45 px up or down, starting on my cards, stands with a whoosh', async () => {
    const g = await signals('hit_stand_win', 8)
    const [x, y] = g.hand()
    g.down([x, y])
    g.move([x + 40, y + 10])
    expect(g.acts).toEqual([])
    g.move([x - 60, y + 30])
    expect(g.acts).toEqual(['stand'])
    expect(sound).toHaveBeenCalledWith('whoosh', 0.25, 800, 2600, 0.1)
    g.move([x - 120, y + 30])
    g.up([x - 120, y + 30])
    expect(g.acts).toEqual(['stand'])
  })

  it('a swipe that starts off my cards, or goes too far up or down, does nothing', async () => {
    const g = await signals('hit_stand_win', 8)
    g.down(g.felt)
    g.move([g.felt[0] + 80, g.felt[1]])
    g.up([g.felt[0] + 80, g.felt[1]])
    const [x, y] = g.hand()
    g.down([x, y])
    g.move([x + 70, y - 50])
    g.up([x + 70, y - 50])
    expect(g.acts).toEqual([])
  })
})

describe('my pile dragged off the circle: Dobrar or Dividir', () => {
  it('dropped on my pair it splits, dropped elsewhere it doubles; the label says which, and my bet follows the finger', async () => {
    const g = await signals('split_both_win', 8) // 8-8, double and split legal
    expect(g.lifted()).toBe(0)
    g.down(g.ring)
    expect(g.labels.at(-1)).toBe('Dividir ou dobrar')
    expect(g.t.scene.world.dragChips).not.toBeNull()
    expect(g.t.scene.table!.offer).toBe(50) // what the double or the split puts in: my hand's bet
    g.move(g.hand())
    expect(g.labels.at(-1)).toBe('Dividir')
    expect(g.lifted()).toBeGreaterThan(0)
    g.up(g.hand())
    expect(g.acts).toEqual(['split'])
    expect(g.labels.at(-1)).toBeNull()
    expect([g.t.scene.world.dragChips, g.t.scene.table!.offer, g.lifted()]).toEqual([null, 0, 0])
    g.down(g.ring)
    g.move(g.felt)
    expect(g.labels.at(-1)).toBe('Dobrar')
    g.up(g.felt)
    expect(g.acts).toEqual(['split', 'double'])
  })

  it('a drag let go within 40 px of where it started, or cancelled, does nothing', async () => {
    const g = await signals('split_both_win', 8)
    g.down(g.ring)
    g.move([g.ring[0] + 30, g.ring[1]])
    g.up([g.ring[0] + 30, g.ring[1]])
    g.down(g.ring)
    g.move(g.felt)
    g.cancel(g.felt)
    expect(g.acts).toEqual([])
    expect(g.labels.at(-1)).toBeNull()
    expect(g.t.scene.world.dragChips).toBeNull()
  })

  it('with only one of them legal the label says it, and the drop does it anywhere', async () => {
    const d = await signals('hit_stand_win', 8, ['hit', 'stand', 'double']) // 9-3: no pair
    d.down(d.ring)
    expect(d.labels.at(-1)).toBe('Dobrar')
    d.move(d.hand())
    expect(d.labels.at(-1)).toBe('Dobrar')
    d.up(d.hand())
    expect(d.acts).toEqual(['double'])
    const s = await signals('split_both_win', 8, ['hit', 'stand', 'split'])
    s.down(s.ring)
    expect(s.labels.at(-1)).toBe('Dividir')
    s.move(s.felt)
    expect(s.labels.at(-1)).toBe('Dividir')
    s.up(s.felt)
    expect(s.acts).toEqual(['split'])
  })
})

describe('only on my turn, and only what is legal', () => {
  it('off my turn nothing fires and no drag starts', async () => {
    const g = await signals('split_both_win', 8, [])
    g.tap(g.felt)
    now += 100
    g.tap(g.felt)
    const [x, y] = g.hand()
    g.down([x, y])
    g.move([x + 80, y])
    g.up([x + 80, y])
    g.down(g.ring)
    g.move(g.felt)
    g.up(g.felt)
    expect([g.acts, g.labels, g.t.scene.world.dragChips]).toEqual([[], [], null])
  })

  it('a gesture whose action is not in legal does nothing: no double or split, no Pedir, no Parar', async () => {
    const g = await signals('hit_stand_win', 9, ['hit', 'stand']) // three cards
    g.down(g.ring)
    g.move(g.felt)
    g.up(g.felt)
    expect(g.labels).toEqual([])
    g.allow(['stand'])
    g.tap(g.felt)
    now += 100
    g.tap(g.felt)
    g.allow(['hit'])
    const [x, y] = g.hand()
    g.down([x, y])
    g.move([x + 80, y])
    g.up([x + 80, y])
    expect(g.acts).toEqual([])
  })

  it('a gesture begun while the table was still staging counts for nothing once my turn opens', async () => {
    const g = await signals('split_both_win', 8, [])
    g.tap(g.felt) // this tap finishes the staging; my turn opens
    g.allow(ALL)
    now += 100
    g.tap(g.felt)
    const [x, y] = g.hand()
    g.allow([])
    g.down([x, y]) // a finger resting on my cards as my turn opens
    g.allow(ALL)
    g.move([x + 80, y])
    g.up([x + 80, y])
    expect(g.acts).toEqual([])
  })

  it('a turn that ends under the finger: the pile drops, the swipe and the second tap ask for nothing', async () => {
    const g = await signals('split_both_win', 8)
    g.down(g.ring)
    g.allow([]) // the server's clock stood me
    g.move(g.felt)
    expect([g.labels.at(-1), g.t.scene.world.dragChips, g.lifted()]).toEqual([null, null, 0])
    g.up(g.felt)
    g.allow(ALL)
    g.down(g.ring)
    g.allow(['hit', 'stand'])
    g.up(g.felt) // let go far off, with no move between
    const [x, y] = g.hand()
    g.allow(ALL)
    g.down([x, y])
    g.allow([])
    g.move([x + 80, y])
    g.up([x + 80, y])
    g.allow(ALL)
    now += 2000
    g.tap(g.felt)
    now += 40
    g.down(g.felt)
    g.allow([])
    now += 40
    g.up(g.felt)
    expect(g.acts).toEqual([])
  })

  it('a second finger does not take over a drag under way', async () => {
    const g = await signals('split_both_win', 8)
    g.down(g.ring, 1)
    g.down(g.hand(), 2)
    g.move([g.hand()[0] + 80, g.hand()[1]], 2)
    g.up([g.hand()[0] + 80, g.hand()[1]], 2)
    g.move(g.felt, 1)
    g.up(g.felt, 1)
    expect(g.acts).toEqual(['double'])
  })

  it('after my split the swipe reads the hand in turn', async () => {
    const g = await signals('split_both_win', 10, ['hit', 'stand', 'double']) // my second hand's turn
    const [x0, y0] = g.hand(0), [x1, y1] = g.hand(1)
    expect(g.t.scene.overMyHand(x0, y0)).toBe(false)
    g.down([x0, y0])
    g.move([x0 + 80, y0])
    g.up([x0 + 80, y0])
    expect(g.acts).toEqual([])
    g.down([x1, y1])
    g.move([x1 - 80, y1])
    expect(g.acts).toEqual(['stand'])
  })

  it('once detached the canvas listens no more, and a drag under way is let go', async () => {
    const g = await signals('split_both_win', 8)
    g.down(g.ring)
    g.detach()
    expect(g.labels.at(-1)).toBeNull()
    expect(g.t.scene.world.dragChips).toBeNull()
    g.up(g.felt)
    g.tap(g.felt)
    now += 100
    g.tap(g.felt)
    expect(g.acts).toEqual([])
  })
})

describe('Bandeira branca: a tap on the flag, or the casino line drawn behind my bet', () => {
  // flag_me at my decision: two cards, the white flag standing by my circle
  const FLAG = ['hit', 'stand', 'double', 'surrender'], NO_FLAG = ['hit', 'stand', 'double']
  const flagMe = () => signals('flag_me', 8, FLAG)

  it('a tap within 30 px of the flag surrenders, only while it is legal, and starts no pair of taps', async () => {
    const g = await flagMe()
    const at = g.t.scene.flagPoint()!
    expect(at).not.toBeNull()
    g.tap([at[0] + 20, at[1] + 10])
    expect(g.acts).toEqual(['surrender'])
    // 40 px off it is the felt; with surrender not legal the flag is only felt
    const near: [number, number] = [at[0] - 40, at[1] - 10]
    expect(g.t.scene.overCircle(...near) || g.t.scene.overMyHand(...near)).toBe(false)
    now += 2000
    g.tap(near)
    g.allow(NO_FLAG)
    now += 2000
    g.tap(at)
    expect(g.acts).toEqual(['surrender'])
    // a tap on the flag, then one on the felt beside it: no Pedir
    g.allow(FLAG)
    now += 2000
    const beside: [number, number] = [at[0] - 35, at[1]]
    expect(g.t.scene.overFlag(...beside) || g.t.scene.overCircle(...beside) || g.t.scene.overMyHand(...beside)).toBe(false)
    g.tap(at)
    now += 100
    g.tap(beside)
    expect(g.acts).toEqual(['surrender', 'surrender'])
    // two such taps on the felt are a Pedir
    now += 2000
    g.tap(g.felt)
    now += 100
    g.tap([g.felt[0] - 35, g.felt[1]])
    expect(g.acts).toEqual(['surrender', 'surrender', 'hit'])
  })

  it('no flag on the table, no flag to tap', async () => {
    const g = await signals('hit_stand_win', 8, FLAG)
    expect(g.t.scene.flagPoint()).toBeNull()
    expect(g.t.scene.overFlag(...g.felt)).toBe(false)
  })

  it('my pile drawn sideways from my circle, past 50 px and under 18 px up or down, surrenders: the label says Render and no chip rides', async () => {
    const g = await flagMe()
    g.down(g.ring)
    expect(g.labels.at(-1)).toBe('Dobrar')
    g.move([g.ring[0] - 60, g.ring[1] + 6])
    expect(g.labels.at(-1)).toBe('Render')
    expect(g.lifted()).toBe(0)
    g.up([g.ring[0] - 62, g.ring[1] + 6])
    expect(g.acts).toEqual(['surrender'])
    expect(sound).toHaveBeenCalledWith('whoosh', 0.25, 700, 2000, 0.1)
  })

  it('a line too steep or too short is the double it was; a line begun before surrender was legal does not count', async () => {
    const g = await flagMe()
    g.down(g.ring); g.move([g.ring[0] - 60, g.ring[1] - 30]); g.up([g.ring[0] - 60, g.ring[1] - 30])
    g.down(g.ring); g.move([g.ring[0] - 45, g.ring[1]]); g.up([g.ring[0] - 45, g.ring[1]])
    expect(g.acts).toEqual(['double', 'double'])
    g.allow(NO_FLAG)
    g.down(g.ring)
    g.allow(FLAG)
    g.move([g.ring[0] - 60, g.ring[1]])
    expect(g.labels.at(-1)).toBe('Dobrar')
    expect(g.lifted()).toBeGreaterThan(0)
    g.up([g.ring[0] - 60, g.ring[1]])
    expect(g.acts).toEqual(['double', 'double', 'double'])
  })

  it('with only surrender legal my pile still answers the line, and nothing else', async () => {
    const g = await flagMe()
    g.allow(['hit', 'stand', 'surrender'])
    g.down(g.ring)
    expect(g.labels.at(-1)).toBe('Render')
    // a steep drag first, then the line: the drag stays, and the line counts
    g.move([g.ring[0] - 10, g.ring[1] - 30])
    expect(g.labels.at(-1)).toBe('Render')
    g.move([g.ring[0] - 70, g.ring[1] + 4])
    g.up([g.ring[0] - 70, g.ring[1] + 4])
    expect(g.acts).toEqual(['surrender'])
    // a drag that ends steep asks for nothing
    g.down(g.ring); g.move([g.ring[0] - 60, g.ring[1] - 40]); g.up([g.ring[0] - 60, g.ring[1] - 40])
    expect(g.acts).toEqual(['surrender'])
  })

  it('off my turn neither the flag nor the line fires', async () => {
    const g = await flagMe()
    g.allow([])
    g.tap(g.t.scene.flagPoint()!)
    g.down(g.ring); g.move([g.ring[0] - 60, g.ring[1]]); g.up([g.ring[0] - 60, g.ring[1]])
    expect(g.acts).toEqual([])
  })
})

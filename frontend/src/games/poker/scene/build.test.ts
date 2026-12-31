import { afterEach, describe, expect, it } from 'vitest'
import { frameOf } from './build'
import { makeTable, type Table } from './harness'

let t: Table | null = null
afterEach(() => { t?.ctl.dispose(); t = null })

describe('the brass words in the frame', () => {
  it('a word carries its mint and its strike to its instance; a plain word carries neither', () => {
    t = makeTable()
    t.stage.stamp('Par de reis', { at: [0, 0.3, 0], strike: 0.5 })
    t.stage.stamp('Dois pares', { at: [0, 0.3, 1], mint: 1 })
    t.stage.stamp('Flush', { at: [0, 0.3, 2] })
    for (const s of t.scene.world.stamps) s.alpha = 1
    const words = frameOf(t.scene.world, t.scene.renderer.camera, { w: 1440, h: 900 }).draws.filter((d) => d.mesh === 'stamp')
    expect(words.map((d) => d.items[0]!.a!.slice(0, 2))).toEqual([[0, 0.5], [1, 0], [0, 0]])
  })
})

describe('the wave 1 objects in the frame (DESIGN.md §10)', () => {
  it('the ribbon, the nets and the steps are drawn where they stand, growing with how far they are in', () => {
    t = makeTable()
    const w = t.scene.world
    const draw = () => frameOf(w, t!.scene.renderer.camera, { w: 1440, h: 900 }).draws
    // nothing on the felt: none of the three is drawn
    expect(draw().filter((d) => ['ribbon', 'net', 'step'].includes(d.mesh))).toEqual([])
    Object.assign(w.ribbon, { p: [0, 0, -0.8], s: 1.35, vis: 0.5 })
    w.objects = [
      { kind: 'net', place: 0, p: [-1, 0.004, -1.6], q: [0, 0, 0, 1], s: 1.15, vis: 1 },
      { kind: 'step', place: 0, p: [1.6, 0.004, -2], q: [0, 0, 0, 1], s: 1.45, vis: 1 },
      { kind: 'step', place: 1, p: [2, 0.004, 0], q: [0, 0, 0, 1], s: 0.95, vis: 0 },
    ]
    const d = draw()
    const of = (mesh: string) => d.filter((x) => x.mesh === mesh).flatMap((x) => x.items)
    expect(of('ribbon').map((i) => [i.p, i.s])).toEqual([[[0, 0, -0.8], 0.675]])
    expect(of('net').map((i) => [i.p, i.s])).toEqual([[[-1, 0.004, -1.6], 1.15]])
    // a step that has left (vis 0) is not drawn
    expect(of('step').map((i) => [i.p, i.s])).toEqual([[[1.6, 0.004, -2], 1.45]])
  })
})

describe('the hourglass in the frame', () => {
  it('its sand runs in small steps, so that a table which only waits is not a new picture 60 times a second', () => {
    t = makeTable()
    const w = t.scene.world
    Object.assign(w.hg, { vis: 1, c: [0, 0.3, 0] })
    const sand = (level: number) => {
      w.hg.level = level
      const draws = frameOf(w, t!.scene.renderer.camera, { w: 390, h: 664 }).draws
      return JSON.stringify(draws.filter((d) => d.mesh === 'sandPile' || d.mesh === 'sandFunnel').map((d) => d.items))
    }
    // a turn of 30 s at 60 frames a second
    const pictures = new Set(Array.from({ length: 1801 }, (_, i) => sand(1 - i / 1800)))
    expect(pictures.size).toBeLessThanOrEqual(30 * 10)
    expect(pictures.size).toBeGreaterThanOrEqual(30 * 5) // and still seems to run
  })
})

describe('the scene\'s clock', () => {
  it('a first frame stamped before the loop began does not run it backwards', () => {
    // the browser stamps a frame with its start, which a long load leaves seconds behind performance.now()
    t = makeTable()
    const w = t.scene.world
    Object.assign(w.lamp, { tx: 1, ti: 0.5 })
    const before = { time: w.time, x: w.lamp.x, i: w.lamp.i }
    t.scene.step(-1.7)
    expect({ time: w.time, x: w.lamp.x, i: w.lamp.i }).toEqual(before)
  })
})

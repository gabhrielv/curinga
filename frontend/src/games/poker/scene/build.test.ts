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

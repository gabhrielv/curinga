import type { TFunction } from 'i18next'
import { describe, expect, it, vi } from 'vitest'
import { ATLAS, paintArt } from '../kit/render/art'
import { ATLAS_COLS, CHAOS_CARDS, cardFaces, cellOf, pokerArt, RUN_ATLAS_COLS } from './faces'

vi.mock('../kit/render/art', async (real) => ({ ...(await real<typeof import('../kit/render/art')>()), paintArt: vi.fn() }))

const t = ((key: string) => key) as unknown as TFunction

describe("the poker's chaos faces", () => {
  it('each chaos card has its face, in the atlas order, with its figure and its words', () => {
    const faces = cardFaces(t)
    expect(faces.map((f) => f.id)).toEqual([...CHAOS_CARDS])
    expect(faces.map((f) => f.figure)).toEqual(['spy', 'wild', 'inv', 'three', 'swap', 'burn', 'gag', 'xray', 'net', 'step'])
    expect(faces.slice(4).map((f) => f.id)).toEqual(['poker.swap', 'poker.burn', 'poker.gag', 'poker.xray', 'poker.safety_net', 'poker.step_up'])
    expect(faces[9]).toMatchObject({ name: 'poker.table.face.step_up.name', desc: ['poker.table.face.step_up.line1', 'poker.table.face.step_up.line2'] })
    expect(faces[0]).toMatchObject({ name: 'poker.table.face.spy_card.name', desc: ['poker.table.face.spy_card.line1', 'poker.table.face.spy_card.line2'] })
  })

  it('each chaos card has its cell after the chaos back: the first four keep 55 to 58, the wave takes 59 to 64', () => {
    expect(CHAOS_CARDS.map(cellOf)).toEqual([55, 56, 57, 58, 59, 60, 61, 62, 63, 64])
    expect(cellOf('AS')).toBe(48)
    expect(cellOf('chaosBack')).toBe(54)
  })

  it('the poker paints its atlas 9 cells across, so its ten faces fit: 9 x 320 px wide', async () => {
    expect(ATLAS_COLS).toBe(9)
    expect(ATLAS_COLS * ATLAS.cw).toBe(2880)
    expect(ATLAS_COLS * ATLAS.rows).toBeGreaterThan(cellOf('poker.step_up'))
    await pokerArt(t)
    expect(paintArt).toHaveBeenCalledWith(cardFaces(t), { cols: 9 })
  })

  it("a run's atlas is 11 cells across and has the improved cards", async () => {
    expect(RUN_ATLAS_COLS * ATLAS.rows).toBeGreaterThan(cellOf('poker.step_up+'))
    expect(cardFaces(t)[4]!.up).toEqual(['poker.table.face.swap.up1', 'poker.table.face.swap.up2'])
    await pokerArt(t, true)
    expect(paintArt).toHaveBeenLastCalledWith(cardFaces(t), { cols: 11, plus: true })
  })
})

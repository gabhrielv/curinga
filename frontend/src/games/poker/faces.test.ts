import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { CHAOS_CARDS, cardFaces, cellOf } from './faces'

const t = ((key: string) => key) as unknown as TFunction

describe("the poker's chaos faces", () => {
  it('each chaos card has its face, in the atlas order, with its figure and its words', () => {
    const faces = cardFaces(t)
    expect(faces.map((f) => f.id)).toEqual([...CHAOS_CARDS])
    expect(faces.map((f) => f.figure)).toEqual(['spy', 'wild', 'inv', 'three'])
    expect(faces[0]).toMatchObject({ name: 'poker.table.face.spy_card.name', desc: ['poker.table.face.spy_card.line1', 'poker.table.face.spy_card.line2'] })
  })

  it('each chaos card keeps the cell it had: 55 to 58, after the chaos back', () => {
    expect(CHAOS_CARDS.map(cellOf)).toEqual([55, 56, 57, 58])
    expect(cellOf('AS')).toBe(48)
    expect(cellOf('chaosBack')).toBe(54)
  })
})

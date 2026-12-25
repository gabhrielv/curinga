import { afterEach, describe, expect, it, vi } from 'vitest'
import { ATLAS, cardCell, CHIP_ATLAS, CHIP_CELL, type ChaosFace, type ChaosFigure, JOKER_CELL, jokerCell, MAX_CHAOS, paintArt, TOKEN_CELL } from './art'

const GAME = ['game.first', 'game.second', 'game.third', 'game.fourth']

describe('the card atlas', () => {
  it("every card, the joker, the back and a game's chaos cards have their own cell in the atlas", () => {
    const codes = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'].flatMap((r) => ['S', 'H', 'D', 'C'].map((s) => r + s))
    const all = [...codes, 'joker', 'back', 'chaosBack', ...GAME]
    const cells = all.map((code) => cardCell(code, GAME))
    expect(new Set(cells).size).toBe(all.length)
    for (const c of cells) {
      expect(Number.isInteger(c)).toBe(true)
      expect(c).toBeGreaterThanOrEqual(0)
      expect(c).toBeLessThan(ATLAS.cols * ATLAS.rows)
    }
  })

  it("a game's chaos cards take the cells after the chaos back, in the game's order", () => {
    expect(GAME.map((id) => cardCell(id, GAME))).toEqual([55, 56, 57, 58])
  })

  it('a chaos card the game did not name is no card', () => {
    expect(() => cardCell('poker.spy_card')).toThrow()
    expect(() => cardCell('poker.spy_card', GAME)).toThrow()
  })

  it('an improved card has a cell of its own past every other, and so has its back', () => {
    const plus = GAME.map((id) => cardCell(`${id}+`, GAME))
    expect(cardCell('chaosBack+')).toBe(jokerCell(11) + 1)
    expect(plus).toEqual([77, 78, 79, 80])
    expect(() => cardCell('poker.spy_card+', GAME)).toThrow()
  })

  it('refuses a card code it does not know', () => {
    expect(() => cardCell('1X')).toThrow()
  })
})

/* ---------- what the art paints: jsdom has no 2D canvas, so a stand-in writes down every call and every
   property set, per canvas; the pixels are the GPU pixel diff's (scripts/kit-pixel-diff.mjs) ---------- */
const logs = new WeakMap<HTMLCanvasElement, string[]>()
function recorder(cv: HTMLCanvasElement): CanvasRenderingContext2D {
  const log = logs.get(cv) ?? []
  logs.set(cv, log)
  const state: Record<string, unknown> = { font: '10px sans-serif' }
  const px = () => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  return new Proxy(state, {
    set(t, key: string, value) { t[key] = value; log.push(`${key}=${String(value)}`); return true },
    get(t, key: string) {
      if (key in t) return t[key]
      if (key === 'measureText') return (text: string) => ({ width: text.length * px() * 0.5 })   // a query: not a drawing
      if (key === 'getImageData') return (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) })
      if (key === 'createRadialGradient') {
        return (...a: number[]) => { log.push(`createRadialGradient(${a.join(',')})`); return { addColorStop: (...s: unknown[]) => { log.push(`addColorStop(${s.join(',')})`) } } }
      }
      return (...a: unknown[]) => { log.push(`${key}(${a.map((v) => (typeof v === 'object' ? 'o' : String(v))).join(',')})`) }
    },
  }) as unknown as CanvasRenderingContext2D
}
/** A short digest of a list of calls (cyrb53), for the fixtures: the calls of the code before a change. */
function digest(calls: readonly string[]): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (const call of calls) {
    for (let i = 0; i <= call.length; i++) {
      const ch = i < call.length ? call.charCodeAt(i) : 10
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677)
    }
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `${calls.length}:${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`
}
/** The calls painted inside one atlas cell: from the translate to the cell (its corner, or its centre) to its restore.
 * `clip`: the card atlas clips each cell right after moving to it (a card's own drawing also moves by a card's size). */
function cellCalls(log: readonly string[], at: string, clip = false): string[] {
  const from = log.findIndex((c, i) => c === `translate(${at})` && (!clip || log[i + 2] === `rect(0,0,${ATLAS.cw},${ATLAS.ch})`))
  if (from < 0) return []
  let depth = 1
  for (let i = from + 1; i < log.length; i++) {
    if (log[i] === 'save()') depth++
    if (log[i] === 'restore()' && --depth === 0) return log.slice(from, i + 1)
  }
  return log.slice(from)
}
async function painted(chaos: readonly ChaosFace[], opts?: Parameters<typeof paintArt>[1]) {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) { return recorder(this) } as never)
  const art = await paintArt(chaos, opts)
  return { cards: logs.get(art.cards as HTMLCanvasElement)!, chips: logs.get(art.chips as HTMLCanvasElement)!, chipSheet: art.chips as HTMLCanvasElement, chipRows: art.chipRows, sheet: art.cards as HTMLCanvasElement, cardCols: art.cardCols }
}
const corner = (cell: number) => `${(cell % ATLAS.cols) * ATLAS.cw},${Math.floor(cell / ATLAS.cols) * ATLAS.ch}`
const chipCentre = (cell: number) => `${(cell % CHIP_ATLAS.cols) * CHIP_ATLAS.cs + CHIP_ATLAS.cs / 2},${Math.floor(cell / CHIP_ATLAS.cols) * CHIP_ATLAS.cs + CHIP_ATLAS.cs / 2}`

const POKER: ChaosFace[] = [
  { id: 'game.first', figure: 'spy', name: 'First', desc: ['one', 'two'], up: ['even', 'better'] },
  { id: 'game.second', figure: 'wild', name: 'Second card', desc: ['one', 'two'], up: ['even', 'better'] },
  { id: 'game.third', figure: 'inv', name: 'Third', desc: ['one', 'two'], up: ['even', 'better'] },
  { id: 'game.fourth', figure: 'three', name: 'Fourth', desc: ['one', 'two'], up: ['even', 'better'] },
]
const BJ21: ChaosFace[] = [
  { id: 'blackjack.moving_target', figure: 'moving', name: 'Limite móvel', desc: ['O alvo vira', '19 ou 25'], up: ['even', 'better'] },
  { id: 'blackjack.cursed_card', figure: 'cursed', name: 'Amaldiçoada', desc: ['A carta marcada', 'custa uma aposta'], up: ['even', 'better'] },
  { id: 'blackjack.drunk_dealer', figure: 'drunk', name: 'Dealer bêbado', desc: ['Pede até 18', 'ou para no 15'], up: ['even', 'better'] },
  { id: 'blackjack.bust_insurance', figure: 'insure', name: 'Seguro', desc: ['Devolve a última', 'carta, uma vez'], up: ['even', 'better'] },
]
const WAVE: ChaosFace[] = [
  ...BJ21,
  { id: 'blackjack.gala_round', figure: 'coupe', name: 'Rodada de gala', desc: ['Toda vitória', 'paga 2 para 1'], up: ['even', 'better'] },
  { id: 'blackjack.white_flag', figure: 'flag', name: 'Bandeira branca', desc: ['Render-se devolve', 'meia aposta'], up: ['even', 'better'] },
  { id: 'blackjack.free_split', figure: 'blade', name: 'Divisão livre', desc: ['Divide quaisquer', 'duas, até 4 mãos'], up: ['even', 'better'] },
  { id: 'blackjack.face_up', figure: 'mirror', name: 'Carta virada', desc: ['A carta escondida', 'vem aberta'], up: ['even', 'better'] },
  { id: 'blackjack.five_card_rule', figure: 'fan', name: 'Regra dos cinco', desc: ['5 cartas sem', 'estourar vencem'], up: ['even', 'better'] },
  { id: 'blackjack.joker', figure: 'jester', name: 'Curinga', desc: ['A 1ª carta vale', 'de 1 a 11'], up: ['even', 'better'] },
]
// the 21 writes a long name on two lines: its first word alone on the first
const firstLine = (c: ChaosFace) => (c.name.length > 11 && c.name.includes(' ') ? c.name.split(' ')[0]! : c.name)
// the calls of the art as it was before the 21's look came in (PR #117), taken with this recorder
const CLASSIC_CARDS = '17318:beaf370fa88969a7'
const POKER_CHIPS = '363:129e7cb6af6fa9b9'
const SB_DISC = '20:b487ab7ab7d38493'

describe('what the art paints', () => {
  afterEach(() => { vi.restoreAllMocks() })

  it('the classic deck is unchanged', async () => {
    const { cards } = await painted(POKER)
    expect(digest(cards)).toBe(CLASSIC_CARDS)
    // and classic is what a game gets when it does not ask
    vi.restoreAllMocks()
    expect(digest((await painted(POKER, { cardStyle: 'classic' })).cards)).toBe(CLASSIC_CARDS)
  })

  it('the jumbo deck has its own cell for each card, the four 21 chaos cards and the SEGURO token', async () => {
    const ids = BJ21.map((c) => c.id)
    const codes = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'].flatMap((r) => ['S', 'H', 'D', 'C'].map((s) => r + s))
    const cells = [...codes, 'joker', 'back', 'chaosBack', ...ids].map((code) => cardCell(code, ids))
    expect(new Set(cells).size).toBe(cells.length)
    expect(ids.map((id) => cardCell(id, ids))).toEqual([55, 56, 57, 58])
    const { cards, chips } = await painted(BJ21, { cardStyle: 'jumbo', tokens: true })
    // every face carries the jumbo index (the rank a third of the card), twice, and none the classic one
    for (const code of codes) {
      const calls = cellCalls(cards, corner(cardCell(code)), true)
      const rank = code[0] === 'T' ? '10' : code[0]!
      expect(calls.filter((c) => c === `fillText(${rank},74,138)`), code).toHaveLength(2)
      expect(calls, code).toContain(`font=700 ${rank === '10' ? 112 : 140}px 'Josefin Sans', 'Trebuchet MS', sans-serif`)
      expect(calls, code).not.toContain(`fillText(${rank},44,72)`)
    }
    // the backs are the house's own, whatever the deck
    expect(cellCalls(cards, corner(52), true)).toEqual(cellCalls((await painted(POKER)).cards, corner(52), true))
    // the 21's four chaos cards, each with its name on its own cell
    BJ21.forEach((c, i) => expect(cellCalls(cards, corner(55 + i), true).some((call) => call.startsWith(`fillText(${firstLine(c)},`)), c.id).toBe(true))
    // each figure is its own drawing
    expect(new Set(BJ21.map((_, i) => digest(cellCalls(cards, corner(55 + i), true).filter((c) => !c.startsWith('fillText')))).values()).size).toBe(4)
    // the token: a cell of the chip atlas that no chip and no disc has
    expect(TOKEN_CELL.seguro).toBeGreaterThan(Math.max(CHIP_CELL.D, CHIP_CELL.SB, CHIP_CELL.BB))
    expect(TOKEN_CELL.seguro).toBeLessThan(CHIP_ATLAS.cols * CHIP_ATLAS.rowsWithTokens)
    expect(cellCalls(chips, chipCentre(TOKEN_CELL.seguro))).toContain('fillText(SEGURO,0,62)')
  })

  it("the 21's wide atlas holds its ten chaos cards and the joker worth 1 to 11", async () => {
    const ids = WAVE.map((c) => c.id)
    expect(ids.map((id) => cardCell(id, ids))).toEqual([55, 56, 57, 58, 59, 60, 61, 62, 63, 64])
    expect([JOKER_CELL, jokerCell(1), jokerCell(7), jokerCell(11)]).toEqual([65, 65, 71, 75])
    expect([jokerCell(0), jokerCell(14)]).toEqual([65, 75])   // a value out of range reads its end
    const { cards, sheet, cardCols } = await painted(WAVE, { cardStyle: 'jumbo', tokens: true, cols: 12, jokers: true })
    expect([sheet.width, sheet.height, cardCols]).toEqual([12 * ATLAS.cw, ATLAS.rows * ATLAS.ch, 12])
    const at = (cell: number) => cellCalls(cards, `${(cell % 12) * ATLAS.cw},${Math.floor(cell / 12) * ATLAS.ch}`, true)
    WAVE.forEach((c, i) => expect(at(55 + i).some((call) => call.startsWith(`fillText(${firstLine(c)},`)), c.id).toBe(true))
    // each of the ten figures is its own drawing
    const figures = WAVE.map((_, i) => digest(at(55 + i).filter((c) => !c.startsWith('fillText'))))
    expect(new Set(figures).size).toBe(10)
    // the joker's value is its jumbo index, in both corners, in mint
    for (let v = 1; v <= 11; v++) {
      const calls = at(jokerCell(v))
      expect(calls.filter((c) => c === `fillText(${v},74,138)`), String(v)).toHaveLength(2)
      expect(calls, String(v)).toContain('fillStyle=#3cffd0')
    }
    // the deck's cells keep their places in the wider grid
    expect(at(cardCell('AS')).filter((c) => c === 'fillText(A,74,138)')).toHaveLength(2)
  })

  it('a game paints at most ten chaos cards, and the poker keeps its 8 x 8 atlas', async () => {
    const eleven = Array.from({ length: MAX_CHAOS + 1 }, (_, i) => ({ ...POKER[0]!, id: `game.c${i}` }))
    await expect(painted(eleven)).rejects.toThrow()
    vi.restoreAllMocks()
    // the joker by value needs the wide grid
    await expect(painted(BJ21, { cardStyle: 'jumbo', jokers: true })).rejects.toThrow()
    vi.restoreAllMocks()
    const { sheet, cardCols } = await painted(POKER)
    expect([sheet.width, sheet.height, cardCols]).toEqual([ATLAS.cols * ATLAS.cw, ATLAS.rows * ATLAS.ch, 8])
  })

  it("the poker's ten chaos cards in its 9-wide atlas, each figure its own drawing", async () => {
    const figures: ChaosFigure[] = ['spy', 'wild', 'inv', 'three', 'swap', 'burn', 'gag', 'xray', 'net', 'step']
    const faces: ChaosFace[] = figures.map((figure, i) => ({ id: `poker.c${i}`, figure, name: `Card ${i}`, desc: ['one', 'two'], up: ['even', 'better'] }))
    const ids = faces.map((c) => c.id)
    expect(ids.map((id) => cardCell(id, ids))).toEqual([55, 56, 57, 58, 59, 60, 61, 62, 63, 64])
    const { cards, sheet, cardCols } = await painted(faces, { cols: 9 })
    expect([sheet.width, sheet.height, cardCols]).toEqual([9 * ATLAS.cw, ATLAS.rows * ATLAS.ch, 9])
    const at = (cell: number) => cellCalls(cards, `${(cell % 9) * ATLAS.cw},${Math.floor(cell / 9) * ATLAS.ch}`, true)
    faces.forEach((c, i) => expect(at(55 + i).some((call) => call.startsWith(`fillText(${c.name},`)), c.figure).toBe(true))
    // the drawing only: not the move to its cell (each cell's own) nor its words
    const drawn = faces.map((_, i) => digest(at(55 + i).slice(1).filter((c) => !c.startsWith('fillText'))))
    expect(new Set(drawn).size).toBe(10)
  })

  it.each([['classic', 11, false], ['jumbo', 12, true]] as const)("a run's %s atlas adds the improved cards: gold rims, a \"+\" by the name, what the improvement says", async (cardStyle, cols, jokers) => {
    const { cards, sheet } = await painted(WAVE, { cardStyle, cols, jokers, plus: true })
    expect(sheet.width).toBe(cols * ATLAS.cw)
    const at = (cell: number) => cellCalls(cards, `${(cell % cols) * ATLAS.cw},${Math.floor(cell / cols) * ATLAS.ch}`, true)
    const says = (calls: string[], text: string) => calls.some((c) => c.startsWith(`fillText(${text},`))
    const ids = WAVE.map((c) => c.id), gold = 'strokeStyle=#e7c96a'
    WAVE.forEach((face, i) => {
      const plain = at(55 + i), better = at(cardCell(`${face.id}+`, ids))
      expect([says(plain, 'one'), says(plain, 'even'), says(plain, '+'), plain.includes(gold)], face.id).toEqual([false, false, false, false])
      expect([says(better, face.desc[0]), says(better, 'even'), says(better, 'better'), says(better, '+'), better.includes(gold)], face.id).toEqual([false, true, true, true, true])
    })
    const back = at(cardCell('chaosBack+'))
    expect(back.filter((c) => c.startsWith('fillText(+,'))).toHaveLength(2)
    expect(back).toContain(gold)
    // a room's atlas has none of it, cell by cell the same as before
    vi.restoreAllMocks()
    const room = (await painted(WAVE, { cardStyle, cols, jokers })).cards
    expect(room).toEqual(cards.slice(0, room.length))
    expect(room.some((c) => c.startsWith('fillText(+,'))).toBe(false)
  })

  it("the atlas must hold a run's cells", async () => {
    await expect(painted(WAVE, { cols: 9, plus: true })).rejects.toThrow()
  })

  it('a long chaos card name shrinks to fit its card', async () => {
    const long: ChaosFace[] = [{ id: 'game.long', figure: 'moving', name: 'An unreasonably long name', desc: ['one', 'two'], up: ['even', 'better'] }]
    const calls = cellCalls((await painted(long)).cards, corner(55), true)
    const at = calls.findIndex((c) => c.startsWith('fillText(An unreasonably long name,'))
    const font = calls.slice(0, at).findLast((c) => c.startsWith('font='))!
    const size = Number(/(\d+)px/.exec(font)![1])
    // the recorder's letters are half their size wide: the name fits the card's width less its margins, or stops at 28
    expect(size).toBeLessThan(40)
    expect(size === 28 || 'An unreasonably long name'.length * size * 0.5 <= ATLAS.cw - 44).toBe(true)
  })

  it('the jumbo deck reads from a phone: a two-line name and a rule as large as its lines fit', async () => {
    const { cards } = await painted(WAVE, { cardStyle: 'jumbo', tokens: true, cols: 12, jokers: true })
    WAVE.forEach((face, i) => {
      const cell = 55 + i
      const calls = cellCalls(cards, `${(cell % 12) * ATLAS.cw},${Math.floor(cell / 12) * ATLAS.ch}`, true)
      const written: { text: string; size: number; y: number }[] = []
      let size = 0
      for (const call of calls) {
        size = Number(/^font=\d+ (\d+)px/.exec(call)?.[1] ?? size)
        const said = /^fillText\((.+),([\d.-]+),([\d.-]+)\)$/.exec(call)
        if (said) written.push({ text: said[1]!, size, y: Number(said[3]) })
      }
      const rule = written.filter((w) => face.desc.includes(w.text))
      expect(rule.map((w) => w.text), face.id).toEqual([...face.desc])
      const name = written.filter((w) => face.name.split(' ').some((word) => w.text.includes(word)) && !face.desc.includes(w.text))
      expect(name.map((w) => w.text).join(' '), face.id).toBe(face.name)
      expect(name.length, face.id).toBe(face.name.length > 11 && face.name.includes(' ') ? 2 : 1)
      // the recorder's letters are half their size wide: every line stays inside the card's frame, and none is tiny
      for (const line of [...name, ...rule]) {
        expect(line.text.length * line.size * 0.5, line.text).toBeLessThanOrEqual(ATLAS.cw - 48)
        expect(line.y, line.text).toBeLessThan(ATLAS.ch - 24)
      }
      expect(Math.min(...rule.map((w) => w.size)), face.id).toBeGreaterThanOrEqual(30)
      expect(Math.min(...name.map((w) => w.size)), face.id).toBeGreaterThanOrEqual(38)
    })
  })

  it('the SEGURO token leaves the SB disc\'s cell as it was', async () => {
    const { chips, chipSheet, chipRows } = await painted(BJ21, { cardStyle: 'jumbo', tokens: true })
    const token = chips.indexOf(`translate(${chipCentre(TOKEN_CELL.seguro)})`)
    expect(token).toBeGreaterThan(0)
    // every chip and disc the poker has is painted as before, in the same cells; the token comes after them
    expect(digest(chips.slice(0, token - 1))).toBe(POKER_CHIPS)
    expect(digest(cellCalls(chips, chipCentre(CHIP_CELL.SB)))).toBe(SB_DISC)
    expect(cellCalls(chips, chipCentre(CHIP_CELL.SB))).toContain('fillText(SB,0,6)')
    // the sheet has the room for it, its cells the same size, and says how many rows it has
    expect([chipSheet.width, chipSheet.height]).toEqual([CHIP_ATLAS.cols * CHIP_ATLAS.cs, CHIP_ATLAS.rowsWithTokens * CHIP_ATLAS.cs])
    expect(chipRows).toBe(CHIP_ATLAS.rowsWithTokens)
    // a game without tokens keeps the sheet it had: the same size, the same calls, no token
    vi.restoreAllMocks()
    const poker = await painted(POKER)
    expect([poker.chipSheet.width, poker.chipSheet.height]).toEqual([CHIP_ATLAS.cols * CHIP_ATLAS.cs, CHIP_ATLAS.rows * CHIP_ATLAS.cs])
    expect(poker.chipRows).toBe(CHIP_ATLAS.rows)
    expect(digest(poker.chips)).toBe(POKER_CHIPS)
  })
})

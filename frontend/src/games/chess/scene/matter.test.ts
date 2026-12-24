import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChessView } from '../../../net/protocol'
import { SFX } from '../audio'
import { HEIGHT } from '../render/models'
import { boardOf, CARD_SCENARIOS, type CardScenario, makeTable, piecesOf, type Table } from './harness'
import { GROUND, KIND_TYPE } from './state'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

const EVERY = Object.keys(CARD_SCENARIOS) as CardScenario[]
const viewsOf = (name: CardScenario): ChessView[] => CARD_SCENARIOS[name].views
const at = (name: CardScenario, index: number) => viewsOf(name)[index]!
const LIGHT = [0, 0.36, 0.66, 1]
const live = (view: ChessView, id: string) => view.cards.filter((card) => card.live && card.id === `chess.${id}`)

/** What the server's view says there is on the board, read from its rules' own fields (never from how a card
 * is staged). */
function wanted(view: ChessView) {
  const [white, black] = [view.terrain.promotion_ranks.white, view.terrain.promotion_ranks.black]
  const crowns = view.cards.find((card) => card.id === 'chess.coronation'), haste = live(view, 'haste')[0]
  const next = (id: string) => view.cards.filter((card) => !card.live && card.id === `chess.${id}`).flatMap((card) => card.squares)
  const ground: Record<string, number> = {}
  const cover = (squares: string[], type: number) => { for (const sq of squares) ground[sq] = type }
  cover(view.terrain.lava, GROUND.lava); cover(view.terrain.ice, GROUND.ice)
  cover(live(view, 'wall').flatMap((card) => card.squares), GROUND.stone)
  cover(next('lava'), GROUND.lavaNext); cover(next('ice'), GROUND.iceNext); cover(next('wall'), GROUND.wallNext)
  return {
    walls: Object.fromEntries(live(view, 'wall').flatMap((card) => card.squares.map((sq) => [sq, card.turns]))),
    ground,
    armored: Object.fromEntries(live(view, 'shield').flatMap((card) => card.pieces.map((p) => [p.square, { left: card.turns, cracked: card.turns === 1 }]))),
    changed: Object.fromEntries(view.cards.flatMap((card) => card.pieces.filter((p) => p.back).map((p) => [p.square, { back: KIND_TYPE[p.back!], left: card.turns }]))),
    crowns: crowns ? { ranks: crowns.live ? [white, black] : crowns.upgraded ? [5, 4] : [6, 3], lit: crowns.live ? LIGHT[crowns.turns!] : 0 } : null,
    // the wave comes from the side of whoever played the card
    colours: haste ? (view.colors[haste.owner!] === view.you!.color ? 1 : -1) : 0,
  }
}

function shown(t: Table): ReturnType<typeof wanted> {
  const { st } = t.scene, name = (o: { f: number; r: number }) => t.scene.realName(o.f, o.r)
  const pieces = st.pieces.filter((p) => p.state === 'board')
  return {
    walls: Object.fromEntries(st.props.filter((p) => p.state === 'board' && p.type === 'wall' && p.rise === 1).map((p) => [name(p), p.left])),
    ground: Object.fromEntries(st.terrain.filter((x) => x.p === 1).map((x) => [name(x), x.type])),
    armored: Object.fromEntries(pieces.filter((p) => p.armor?.k === 1).map((p) => [name(p), { left: p.armor!.left, cracked: p.armor!.split !== null }])),
    changed: Object.fromEntries(pieces.filter((p) => p.temp).map((p) => [name(p), { back: p.temp!.back, left: p.temp!.left }])),
    crowns: st.crown.cut === 1 ? { ranks: st.crown.ranks.map((r) => t.scene.V(0, r)[1] + 1), lit: st.crown.lit } : null,
    colours: st.hue.k === 1 && st.hue.front > 8 ? st.hue.dir : 0,
  }
}

/** The squares nothing may enter, whichever card holds them, that show nothing on the table: no ground and no light. */
function unseen(t: Table, view: ChessView): string[] {
  const { st } = t.scene, name = (o: { f: number; r: number }) => t.scene.realName(o.f, o.r)
  const seen = new Set([...st.terrain.filter((x) => x.p === 1), ...st.lights.filter((x) => x.k === 1 && !x.dying)].map(name))
  return view.terrain.walls.filter((sq) => !seen.has(sq))
}

/** Nothing of a card that is over stays behind: half risen, half faded, or a crack in the air. */
function clean(t: Table): void {
  const { st } = t.scene
  expect(st.props.every((p) => p.state === 'board' && p.rise === 1)).toBe(true)
  expect(st.terrain.every((x) => x.p === 1 && !x.dying)).toBe(true)
  if (st.crown.cut !== 1) expect([st.crown.cut, st.crown.lit]).toEqual([0, 0])
  if (st.hue.front <= 8) expect(st.hue.k).toBe(0)
  const cracked = new Set([...st.props, ...st.pieces.map((p) => p.armor?.split)])
  expect(st.cracks.every((c) => cracked.has(c.p as never))).toBe(true)
}

describe.each([
  ['told', {}, () => undefined],
  ['told with reduced motion', { reduced: true }, () => undefined],
  ['told, the other side\'s card skipped', {}, (t: Table) => { t.ctl.skip() }],
] as const)('every scenario of the cards, %s', (_how, opts, during) => {
  it.each(EVERY)('%s: after every view the table stands as the view says', (name) => {
    const t = makeTable(opts)
    for (const view of viewsOf(name)) {
      t.ctl.apply(view, null)
      vi.advanceTimersByTime(300)
      during(t)
      t.settle()
      expect(piecesOf(t.scene)).toEqual(boardOf(t.ctl.view!, t.scene.me))
      expect(shown(t)).toEqual(wanted(view))
      expect(unseen(t, view)).toEqual([])
      clean(t)
    }
  })
})

describe('every scenario of the cards, opened on any of its views', () => {
  it.each(EVERY)('%s: at once as the view says, with no sound', (name) => {
    const stone = vi.spyOn(SFX, 'stone'), metal = vi.spyOn(SFX, 'metal'), chord = vi.spyOn(SFX, 'chord')
    for (const view of viewsOf(name)) {
      const t = makeTable()
      t.ctl.apply(view, null)
      expect(shown(t)).toEqual(wanted(view)) // before any animation had time to run
      clean(t)
    }
    for (const sound of [stone, metal, chord]) expect(sound).not.toHaveBeenCalled()
  })
})

describe('the walls', () => {
  it('crack a little more each turn, and crumble when their turns are over', () => {
    const t = makeTable()
    const lines = () => t.scene.st.cracks.reduce((n, c) => n + c.lines.length, 0)
    t.feed(viewsOf('walls_two_turns').slice(0, 2))
    expect(lines()).toBe(0)
    t.feed(viewsOf('walls_two_turns').slice(2))
    const two = lines()
    expect(two).toBeGreaterThan(0)
    const now = at('walls_two_turns', 3), wall = now.cards[0]!
    t.feed([{ ...now, cards: [{ ...wall, turns: 1 }] }])
    expect(lines()).toBeGreaterThan(two)
    const breaks = vi.spyOn(t.scene, 'shatter')
    t.feed([{ ...now, cards: [], terrain: { ...now.terrain, walls: [] } }])
    expect(breaks).toHaveBeenCalledTimes(2)
    expect(t.scene.st.props).toEqual([])
    expect(t.scene.st.cracks).toEqual([])
  })

  it('stand where the table opens in the middle of their time, already cracked', () => {
    const t = makeTable(), now = at('walls_two_turns', 3)
    t.ctl.apply({ ...now, cards: [{ ...now.cards[0]!, turns: 1 }] }, null)
    expect(t.scene.st.cracks.length).toBeGreaterThan(0)
    expect(t.scene.st.cracks.every((c) => c.prog >= 1)).toBe(true)
  })
})

describe('the armour', () => {
  it('cracks when one reply is left, and bursts when the piece gives check', () => {
    const t = makeTable()
    t.feed(viewsOf('shield_breaks').slice(0, 3))
    const knight = t.scene.st.pieces.find((p) => p.armor)!
    expect(knight.armor).toMatchObject({ left: 2, split: null })
    t.feed([at('shield_breaks', 3)])
    expect(knight.armor?.split).not.toBeNull()
    const breaks = vi.spyOn(t.scene, 'shatter')
    t.feed([at('shield_breaks', 4)])
    expect(knight.armor).toBeNull()
    expect(breaks.mock.calls.map(([body]) => body.type).sort()).toEqual(['armorB', 'armorF']) // the plates, never the piece
    expect(knight.state).toBe('board')
  })

  it('closes and bursts at once round the piece whose very first move gives check', () => {
    const t = makeTable()
    t.feed(viewsOf('shield_breaks').slice(0, 2))
    const cover = vi.spyOn(SFX, 'metal'), breaks = vi.spyOn(t.scene, 'shatter')
    // the same card, over with the move it was played for
    t.feed([{ ...at('shield_breaks', 2), cards: [], terrain: { ...at('shield_breaks', 2).terrain, shielded: [] } }])
    expect(cover).toHaveBeenCalledTimes(2)
    expect(breaks.mock.calls.filter(([body]) => body.type !== 'pawn')).toHaveLength(2)
    expect(t.scene.st.pieces.some((p) => p.armor)).toBe(false)
  })

  it('goes with the piece the Fog hides, with no blow', () => {
    const t = makeTable(), view = at('shield_two', 2)
    const theirs = { ...view, cards: [{ ...view.cards[0]!, owner: 1, pieces: [{ square: 'f6' as const, back: null }] }] }
    t.feed([theirs])
    expect(t.scene.st.pieces.find((p) => p.armor)?.color).toBe('b')
    const breaks = vi.spyOn(t.scene, 'shatter')
    t.feed([{ ...theirs, board: theirs.board.slice(0, 21) + '.' + theirs.board.slice(22), cards: [{ ...theirs.cards[0]!, pieces: [] }] }])
    expect(breaks).not.toHaveBeenCalled()
  })
})

describe('a changed piece', () => {
  it('counts its turns down in mint, and goes back in front of me', () => {
    const t = makeTable()
    const left: (number | null)[] = []
    t.feed(viewsOf('swap_ends'), () => { left.push(t.scene.at(2, 2)?.temp?.left ?? null) })
    expect(left).toEqual([null, null, null, 3, 3, 2, 2, 1, 1, null])
    expect(t.scene.at(2, 2)).toMatchObject({ type: 'knight', temp: null })
  })

  it('is the same piece in another form: none is made up', () => {
    const t = makeTable()
    t.feed(viewsOf('swap_ends').slice(0, 1))
    const made = vi.spyOn(t.scene, 'makePiece')
    t.feed(viewsOf('swap_ends').slice(1))
    expect(made).not.toHaveBeenCalled()
  })

  it('is asked about at a tap, mine or theirs; choosing squares or moving there is no question', () => {
    const t = makeTable()
    t.feed(viewsOf('new_pieces').slice(0, 9))
    const at = (sq: string) => { t.ctl.tap(t.scene.drawn(sq)) }
    at('b3'); at('d6'); at('c3'); at('e5')
    expect(t.touched).toEqual(['b3', 'd6', 'c3'])
    at('b3'); at('c5') // the Chanceler goes there: a move, though a pawn could stand on it
    expect(t.touched).toEqual(['b3', 'd6', 'c3', 'b3'])
    expect(t.sent).toEqual([{ kind: 'move', from: 'b3', to: 'c5' }])
  })

  it('lies on the table as what it was when it is taken', () => {
    const t = makeTable()
    t.feed(viewsOf('swap_ends').slice(0, 4))
    const now = at('swap_ends', 3), prev = now.history.at(-1)!
    // black's rook on f8 is a knight for now; my bishop takes it
    const board = now.board.slice(0, 5) + 'B' + now.board.slice(6, 49) + '.' + now.board.slice(50)
    t.feed([{
      ...now, board, history: [...now.history, { ...prev, color: 'white', piece: 'b', from: 'b2', to: 'f8', lands: 'f8', capture: 'r' }],
      captured: [[{ piece: 'r', burned: false }], []], cards: [{ ...now.cards[0]!, pieces: [{ square: 'c3', back: 'n' }] }],
    } as ChessView])
    expect(t.scene.st.lying).toMatchObject([{ type: 'rook', color: 'b', count: 1 }])
  })
})

describe('a legendary card\'s colours', () => {
  it('sweep in from my side when I play it, from the other side when they do', () => {
    for (const [name, index, dir] of [['haste_second', 1, 1], ['haste_by_the_other', 2, -1]] as const) {
      const t = makeTable()
      t.feed(viewsOf(name).slice(0, index))
      const { hue } = t.scene.st, waves = () => gsap.getTweensOf(hue)
      t.ctl.apply(at(name, index), null)
      t.ctl.skip() // the other side's card has stood its time
      gsap.globalTimeline.getChildren(false, true, true).forEach((k) => { if (!waves().includes(k as gsap.core.Tween)) k.progress(1) })
      expect(waves()).toHaveLength(2)
      waves().forEach((k) => k.time(0.3, false))
      expect(hue).toMatchObject({ dir, k: 1 })
      expect(hue.front).toBeGreaterThan(-0.6)
      expect(hue.front).toBeLessThan(6)
      t.settle()
    }
  })

  it('are gone after the turn, also when the second move is left out', () => {
    for (const name of ['haste_over', 'haste_left_out', 'haste_by_the_other'] as const) {
      const t = makeTable()
      t.feed(viewsOf(name))
      expect(t.scene.st.hue.k).toBe(0)
    }
  })
})

describe('a mate a card still saves me from', () => {
  it.each(['walls_save_mate', 'walls_after_save'] as const)('%s: my king stands, and the end is never played', (name) => {
    const t = makeTable()
    const creak = vi.spyOn(SFX, 'creak'), breaks = vi.spyOn(t.scene, 'shatter')
    t.feed(viewsOf(name).slice(0, 2))
    expect(at(name, 1).you!.saving).toBe(true)
    expect(t.staging).toEqual([])
    expect(t.scene.st.result).toBeNull()
    expect(t.scene.st.cere.v).toBe(0)
    expect(t.scene.kingOf('w')?.state).toBe('board')
    expect(t.scene.st.check).not.toBeNull()
    expect(creak).not.toHaveBeenCalled()
    expect(breaks).not.toHaveBeenCalled()
  })
})

describe('the pieces that come with a card', () => {
  it('an Amazona is crowned when the pawn becomes one', () => {
    const t = makeTable()
    t.feed(viewsOf('mutation_promotes').slice(0, 2))
    const fanfare = vi.spyOn(SFX, 'fanfare')
    t.feed(viewsOf('mutation_promotes').slice(2))
    expect(t.scene.at(0, 7)).toMatchObject({ type: 'amazon', color: 'w' })
    expect(fanfare).toHaveBeenCalledTimes(1)
  })
})

describe('the models that come with a card, baked after the table opens', () => {
  const models = Object.keys(HEIGHT).filter((t) => ['chancellor', 'archbishop', 'amazon', 'wall', 'armorF', 'armorB'].includes(t))
  /** A table whose card models are not there yet, and what puts them there. */
  function early(): { t: Table; arrive: () => void } {
    const t = makeTable(), { spr } = t.scene.st, late: typeof spr = {}
    for (const k of Object.keys(spr)) if (models.includes(k.split(':')[0]!)) { late[k] = spr[k]!; delete spr[k] }
    return { t, arrive: () => t.scene.addModels(spr, late) }
  }

  it.each(EVERY)('%s: told before they arrive, the table stands as the view says once they have', (name) => {
    const { t, arrive } = early()
    t.feed(viewsOf(name))
    arrive()
    expect(piecesOf(t.scene)).toEqual(boardOf(t.ctl.view!, t.scene.me))
    expect(shown(t)).toEqual(wanted(viewsOf(name).at(-1)!))
    clean(t)
  })

  it('draws a piece as the one it resembles until then, and never a wall that has no model', () => {
    const { t, arrive } = early()
    t.feed(viewsOf('new_pieces').slice(0, 9))
    const chancellor = t.scene.at(1, 2)!, own = () => t.scene.pieceSprite(chancellor)
    expect(chancellor.type).toBe('chancellor')
    expect(own()).toBe(t.scene.st.spr['rook:stand'])
    arrive()
    expect(own()).toBe(t.scene.st.spr['chancellor:stand'])
    const walls = early()
    walls.t.feed(viewsOf('walls_two_turns'))
    expect(walls.t.scene.bodySprite(walls.t.scene.st.props[0]!)).toBeUndefined()
    expect(walls.t.scene.st.cracks).toEqual([])
    walls.arrive()
    expect(walls.t.scene.st.cracks).toHaveLength(2)
  })
})

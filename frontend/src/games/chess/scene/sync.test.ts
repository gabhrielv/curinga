import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ChessView } from '../../../net/protocol'
import { SFX } from '../audio'
import { boardOf, CARD_SCENARIOS, type CardScenario, makeTable, piecesOf, SCENARIOS, type Scenario } from './harness'
import { furniture } from './Scene'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const ALL = { ...SCENARIOS, ...CARD_SCENARIOS }
const scenario = (name: Scenario | CardScenario) => ALL[name]
const last = (name: Scenario) => scenario(name).views[scenario(name).views.length - 1]!
const MATES: Scenario[] = ['checkmate', 'checkmated_as_black']

describe('every kind of move, chaos effect and ending, told from the server views', () => {
  it.each(Object.keys(SCENARIOS).filter((n) => !MATES.includes(n as Scenario)) as Scenario[])(
    '%s: after every view the table stands as the view says',
    (name) => {
      const t = makeTable()
      t.feed(scenario(name).views, () => {
        const view = t.ctl.view!
        expect(piecesOf(t.scene)).toEqual(boardOf(view, t.scene.me))
      })
    },
  )

  // Found in review (18/10/2026): the army to turn to sand was counted before the mating move
  // played, so the pawn it took heaped sand under the winning queen.
  it('no sand heaps where the mating move took a piece', () => {
    const t = makeTable()
    t.feed(scenario('checkmate').views) // ... Qxf7#
    const onF7 = t.scene.st.piles.filter((p) => Math.abs(p.x - 5.5) < 0.01 && Math.abs(p.z - 6.5) < 0.01)
    expect(onF7).toEqual([])
    expect(t.scene.at(5, 6)).toMatchObject({ type: 'queen', color: 'w', dust: 0 })
  })

  it.each(MATES)('%s: the mate breaks the beaten king and turns its army to sand', (name) => {
    const t = makeTable()
    const views = scenario(name).views
    t.feed(views.slice(0, -1), () => expect(piecesOf(t.scene)).toEqual(boardOf(t.ctl.view!, t.scene.me)))
    t.feed(views.slice(-1))
    const standing = [...piecesOf(t.scene).values()]
    expect(standing.every((p) => p.color === 'w')).toBe(true) // white mated black
    expect(t.scene.st.piles.length).toBeGreaterThan(0)
    expect(t.scene.st.result?.score).toBe('1-0')
    expect(t.staging).toEqual([true, false]) // the victory screen waited for the scene
  })
})

// Found in review (18/10/2026): with the moves' animations gutted, the tests still passed, because
// the board is made to match each view at the end. These check the moves are played, not repainted.
describe('every move is played by the piece that made it', () => {
  // only a takeback and the Fog lifting put pieces on the table that no move brought
  const REPAINTED: (Scenario | CardScenario)[] = ['takeback', 'fog_on_me', 'fog_entered', 'plus_fog_theirs']
  it.each((Object.keys(ALL) as (Scenario | CardScenario)[]).filter((n) => !REPAINTED.includes(n)))('%s: no piece is made up after the first view', (name) => {
    const t = makeTable()
    const views = scenario(name).views
    t.feed(views.slice(0, 1))
    const made = vi.spyOn(t.scene, 'makePiece')
    t.feed(views.slice(1))
    expect(made).not.toHaveBeenCalled()
  })

  const at = (t: ReturnType<typeof makeTable>, f: number, r: number) => t.scene.at(f, r)

  it('castling: the king and the rook themselves cross', () => {
    const t = makeTable()
    const [before, after] = scenario('castle_short').views
    t.feed([before!])
    const king = at(t, 4, 0), rook = at(t, 7, 0)
    t.feed([after!])
    expect(at(t, 6, 0)).toBe(king)
    expect(at(t, 5, 0)).toBe(rook)
  })

  it('a capture: the capturing piece itself lands, the victim goes to the tray, and it is said', () => {
    const t = makeTable()
    const views = scenario('capture').views // e4 d5 exd5 Qxd5
    t.feed(views.slice(0, 3))
    const pawn = at(t, 4, 3)
    t.feed(views.slice(3, 4))
    expect(at(t, 3, 4)).toBe(pawn)
    expect(t.hud.announce).toHaveBeenCalledWith('capture')
    expect(t.scene.st.lying).toMatchObject([{ color: 'b', type: 'pawn', count: 1 }])
  })

  it('en passant: the pawn passes and the one beside it is taken', () => {
    const t = makeTable()
    const views = scenario('en_passant').views // e4 a6 e5 d5 exd6
    t.feed(views.slice(0, -1))
    const pawn = at(t, 4, 4), victim = at(t, 3, 4)
    t.feed(views.slice(-1))
    expect(at(t, 3, 5)).toBe(pawn)
    expect(victim?.state).not.toBe('board')
    expect(t.scene.st.lying).toMatchObject([{ color: 'b', type: 'pawn', count: 1 }])
    expect(t.hud.announce).toHaveBeenCalledWith('capture')
  })

  it('a promotion: the same pawn becomes the piece, and it is said', () => {
    const t = makeTable()
    const [before, after] = scenario('promotion_queen').views
    t.feed([before!])
    const pawn = at(t, 0, 6)
    t.feed([after!])
    expect(at(t, 0, 7)).toBe(pawn)
    expect(pawn).toMatchObject({ type: 'queen' })
    expect(t.hud.announce).toHaveBeenCalledWith('promoted')
  })

  it('a slide on the Ice: the rook itself slides on and knocks the knight out, and it is said', () => {
    const t = makeTable()
    const views = scenario('ice_knocks_out').views
    t.feed(views.slice(0, -1))
    const rook = at(t, 0, 0)
    t.feed(views.slice(-1))
    expect(at(t, 0, 4)).toBe(rook) // a1-a4 slid to a5, where the knight stood
    expect(t.hud.announce).toHaveBeenCalledWith('slid')
    expect(t.scene.st.lying).toMatchObject([{ color: 'b', type: 'knight', count: 1 }])
  })
})

describe('moves', () => {
  it('writes the score book in Portuguese notation', () => {
    const t = makeTable()
    t.feed(scenario('opening').views)
    expect(t.scene.st.moves).toEqual([['e4', 'e5'], ['Cf3', 'Cc6']])
    expect(t.scene.st.last).toEqual([[1, 7], [2, 5]]) // b8 -> c6, drawn for white
  })

  it('lays captured pieces on the table by colour and kind', () => {
    const t = makeTable()
    t.feed(scenario('capture').views)
    const lying = t.scene.st.lying.map((l) => `${l.color}${l.type}x${l.count}`).sort()
    expect(lying).toEqual(['bpawnx1', 'wpawnx1'])
    expect(t.scene.st.moves).toEqual([['e4', 'd5'], ['exd5', 'Dxd5']])
  })

  it('takes the pawn that passed in en passant', () => {
    const t = makeTable()
    t.feed(scenario('en_passant').views)
    expect(t.scene.at(3, 4)).toBeUndefined() // d5 is empty
    expect(t.scene.st.lying).toMatchObject([{ color: 'b', type: 'pawn', count: 1 }])
  })

  it.each([['castle_short', 'O-O', [5, 0]], ['castle_long', 'O-O-O', [3, 0]]] as const)('%s: the rook crosses behind the king', (name, text, rook) => {
    const t = makeTable()
    t.feed(scenario(name).views)
    expect(t.scene.st.moves[0]![0]).toBe(text)
    expect(t.scene.at(rook[0], rook[1])?.type).toBe('rook')
  })

  it.each([['promotion_queen', 'queen', 'a8=D+'], ['promotion_knight', 'knight', 'a8=C']] as const)('%s: the pawn becomes the piece played', (name, type, text) => {
    const t = makeTable()
    t.feed(scenario(name).views)
    expect(t.scene.at(0, 7)?.type).toBe(type)
    expect(t.scene.st.moves[0]![0]).toBe(text)
  })

  it('turns the board for black', () => {
    const t = makeTable()
    t.feed(scenario('as_black').views)
    expect(t.scene.me).toBe('b')
    expect(t.scene.at(4, 4)).toMatchObject({ type: 'pawn', color: 'w' }) // d4 seen from black
    expect(t.scene.realName(4, 4)).toBe('d4')
  })

  it('marks the check on the king in danger', () => {
    const t = makeTable()
    t.feed(scenario('check').views.slice(0, -1))
    t.ctl.apply(last('check'), null)
    t.settle()
    expect(t.hud.announce).toHaveBeenCalledWith('Xeque')
    expect(t.scene.st.check).toMatchObject({ f: 4, r: 7 }) // e8
  })

  it('takes a move back as a jump to the earlier position, the book included', () => {
    const t = makeTable()
    t.feed(scenario('takeback').views)
    expect(t.scene.st.moves).toEqual([])
    expect(piecesOf(t.scene)).toEqual(boardOf(last('takeback'), 'w'))
  })
})

describe('endings', () => {
  it.each([
    ['stalemate', 'stalemate:draw'],
    ['insufficient_material', 'material:draw'],
    ['resign', 'resign:won'],
    ['time', 'time:won'],
    ['draw_agreement', 'agreement:draw'],
    ['repetition', 'repetition:draw'],
    ['fifty', 'fifty:draw'],
    ['time_vs_material', 'time_vs_material:draw'],
    ['forfeit', 'forfeit:won'],
  ] as const)('%s: the result is inked in the book and stamped over the table', (name, why) => {
    const t = makeTable()
    t.feed(scenario(name).views)
    expect(t.scene.st.result?.why).toBe(why)
    expect(t.staging).toEqual([true, false])
  })

  // Found in review (18/10/2026): the final view sent again (any broadcast after the end) brought
  // the beaten army back, standing on its sand.
  it.each(['checkmate', 'resign'] as const)('%s: the final view sent again changes nothing', (name) => {
    const t = makeTable()
    const views = scenario(name).views
    t.feed(views)
    const standing = piecesOf(t.scene), result = t.scene.st.result
    t.feed([views[views.length - 1]!, views[views.length - 1]!])
    expect(piecesOf(t.scene)).toEqual(standing)
    expect(t.scene.st.result).toBe(result)
    expect(t.staging).toEqual([true, false])
  })

  // Found in review (18/10/2026): an end that arrived in a backlog was snapped without its scene,
  // and the victory screen, held for that scene, never showed.
  it('an end snapped in a backlog lets the victory screen show', () => {
    const t = makeTable()
    const views = scenario('checkmate').views
    t.feed(views.slice(0, 1))
    for (const v of views.slice(1)) t.ctl.apply(v, null) // a slow tab: they arrive together
    t.settle()
    expect(t.scene.st.result?.score).toBe('1-0')
    expect(t.staging.at(-1)).toBe(false)
  })

  it('a match that is already over when the table opens is shown, not played again', () => {
    const t = makeTable()
    t.feed([last('resign')])
    expect(t.scene.st.result?.why).toBe('resign:won')
    expect(t.staging).not.toContain(true) // nothing holds the victory screen
  })
})

describe('the chaos', () => {
  it('the Ice opens where it was announced and the slide ends one square on', () => {
    const t = makeTable()
    const views = scenario('ice_slides').views
    t.feed(views.slice(0, 2))
    expect(t.scene.st.terrain.filter((x) => x.type === 4)).toHaveLength(4) // announced
    t.feed(views.slice(2))
    expect(t.scene.st.terrain.filter((x) => x.type === 2)).toHaveLength(4) // open
    expect(t.scene.at(0, 4)?.type).toBe('rook') // a5
    expect(t.scene.st.last).toEqual([[0, 0], [0, 4]])
  })

  it('a slide that meets an enemy piece knocks it out to the tray', () => {
    const t = makeTable()
    t.feed(scenario('ice_knocks_out').views)
    expect(t.scene.at(0, 4)).toMatchObject({ type: 'rook', color: 'w' })
    expect(t.scene.st.lying).toMatchObject([{ color: 'b', type: 'knight', count: 1 }])
    expect(t.scene.st.moves.at(-1)![0]).toBe('Txa5')
  })

  it('the Ice holds the piece that stops on it until it melts', () => {
    const t = makeTable()
    const views = scenario('ice_melts').views // ... Rd4 onto the Ice, and four turns
    t.feed(views.slice(0, 5))
    expect(t.scene.at(3, 3)?.frozen).toBe(true) // d4
    t.feed(views.slice(5))
    expect(t.scene.at(3, 3)?.frozen).toBe(false)
    expect(t.scene.st.terrain.filter((x) => x.type === 2 && !x.dying)).toHaveLength(0)
  })

  it('a piece left on the Lava burns and lies on the other side\'s tray, marked', () => {
    const t = makeTable()
    t.feed(scenario('lava_burns').views)
    expect(t.scene.at(0, 3)).toBeUndefined()
    expect(t.scene.st.lying).toMatchObject([{ color: 'w', type: 'rook', count: 1, mint: true }])
    expect(t.hud.announce).toHaveBeenCalledWith('burned')
  })

  // Found in review (18/10/2026): a burning piece that left the view was taken for a burnt one. Black's
  // rook on a8 also burns here; white's rook on a4 is the one the Lava takes.
  const burnsWith = (change: (before: ChessView, after: ChessView) => void) => {
    const t = makeTable()
    const views = structuredClone(scenario('lava_burns').views)
    views[4]!.burning.unshift('a8') // listed first
    change(views[4]!, views[5]!)
    views[5]!.board = '.' + views[5]!.board.slice(1) // a8 is empty in the new view
    t.feed(views.slice(0, -1))
    const black = t.scene.at(0, 7)!, white = t.scene.at(0, 3)!
    t.feed(views.slice(-1))
    expect(black.burn).toBeLessThan(1)
    expect(white.burn).toBeGreaterThan(1)
    expect(t.hud.announce.mock.calls.filter(([what]) => what === 'burned')).toHaveLength(1)
  }

  it('a piece the Lava takes inside the Fog burns out of sight', () => {
    burnsWith((_, after) => {
      after.fog = { seats: [0], since: after.history.length }
      after.captured[0]!.push({ piece: 'r', burned: true }) // black's rook burnt too, on its fogged half
    })
  })

  it('a burning piece gone with no burnt entry of its colour is not taken for a burnt one', () => {
    burnsWith(() => undefined)
  })

  it('…nor when it is listed after the one that burns', () => {
    burnsWith((before) => { before.burning.reverse() })
  })

  // Found in review (18/10/2026): the pieces to burn were looked up before the turn's moves played,
  // so a piece leaving the Lava on the turn another burnt there could burn on screen.
  it.each([false, true])('a piece that leaves the Lava as another burns is saved (burning listed in reverse: %s)', (reversed) => {
    const t = makeTable()
    const views = structuredClone(scenario('lava_crossed').views) // a Pressa: Rh3, onto the Lava, and Rg3 as black's a4 burns
    expect(views.at(-2)!.burning).toEqual(['a4', 'h3'])
    if (reversed) views.at(-2)!.burning.reverse()
    t.feed(views.slice(0, -1))
    const escaping = t.scene.at(7, 2) // h3
    t.feed(views.slice(-1))
    expect(t.scene.at(6, 2)).toBe(escaping) // safe on g3
    expect(escaping?.smolder).toBe(false)
    expect(t.scene.st.lying).toMatchObject([{ color: 'b', type: 'rook', count: 1, mint: true }])
    expect(t.hud.announce.mock.calls.filter(([what]) => what === 'burned')).toHaveLength(1)
  })

  // Found in review (18/10/2026): the smoulder went out when the move was read, before the piece left.
  it('a piece leaving the Lava smoulders until it is on its way', () => {
    const t = makeTable()
    const views = scenario('lava_crossed').views
    t.feed(views.slice(0, -1))
    const rook = t.scene.at(7, 2)!
    expect(rook.smolder).toBe(true)
    t.ctl.apply(views.at(-1)!, null)
    expect(rook.smolder).toBe(true) // the move is read, the rook has not moved yet
    t.settle()
    expect(rook).toMatchObject({ smolder: false, f: 6, r: 2 })
  })

  it('the Fog hides the other half and its hidden moves show once it lifts', () => {
    const t = makeTable()
    const views = scenario('fog_on_me').views
    let hiddenSeen = false
    t.feed(views, () => { if (t.scene.st.moves.flat().includes('…')) hiddenSeen = true })
    expect(hiddenSeen).toBe(true)
    expect(t.scene.st.moves.flat()).not.toContain('…')
    expect(t.scene.st.fog.v).toBe(0)
  })

  it("in the Fog: the other half empties but for my knight there, and comes back with what my knight took", () => {
    const t = makeTable()
    const views = scenario('fog_entered').views // Ne5, black's Fog and a hidden move, Nxf7: it lifts
    const inTheirHalf = (color: 'w' | 'b') => [...piecesOf(t.scene)].filter(([k, p]) => p.color === color && Number(k.split(':')[1]) >= 4)
    t.feed(views.slice(0, 2))
    const knight = t.scene.at(4, 4), before = inTheirHalf('b').length
    t.feed(views.slice(2, 4))
    expect(t.scene.st.fog.v).toBe(1)
    expect(inTheirHalf('b')).toEqual([])
    expect(t.scene.at(4, 4)).toBe(knight) // e5
    t.feed(views.slice(4))
    expect(t.scene.st.fog.v).toBe(0)
    expect(t.scene.at(5, 6)).toBe(knight) // f7
    expect(t.scene.st.lying).toMatchObject([{ color: 'b', type: 'pawn', count: 1 }])
    expect(inTheirHalf('b')).toHaveLength(before - 1)
    expect(t.scene.st.moves.flat()).not.toContain('…')
  })

  it('a Fog I played blinds only the other side', () => {
    const t = makeTable()
    t.feed(scenario('fog_mine').views.slice(0, 3), () => {
      expect(t.scene.st.fog.v).toBe(0)
      expect(piecesOf(t.scene)).toEqual(boardOf(t.ctl.view!, 'w'))
    })
    expect(t.scene.st.events).toMatchObject([{ text: 'chess.fog', who: '0' }])
  })

  it("a card starts at its owner's next turn: black's too", () => {
    const t = makeTable()
    const views = scenario('ice_holds').views // Kd1; the Ice, by black; Ke7; Rd4
    const ice = (type: number) => t.scene.st.terrain.filter((x) => x.type === type)
    t.feed(views.slice(0, 4))
    expect(ice(4)).toHaveLength(4) // black has moved: still announced
    expect(ice(2)).toHaveLength(0)
    t.feed(views.slice(4, 5))
    expect(ice(2)).toHaveLength(4)
  })

  it('a pause stops the running clock where it stood, and the resume runs it on', () => {
    const t = makeTable()
    const now = Date.now()
    t.feed([scenario('time').views[0]!])
    t.ctl.apply(scenario('time').views[1]!, now + 42_000); t.settle() // black to move, 42 s left
    t.ctl.setPaused(now)
    expect(t.scene.st.clock.b).toBeCloseTo(42)
    expect(t.scene.st.running).toBeNull()
    t.ctl.setPaused(null)
    expect(t.scene.st.running).toBe('b')
  })

  // Found while looking at a run's fight (25/12/2026): it stood there at 0:00,0, also in a room "sem relógio".
  it('no clock is on the table when the match has none, and nothing is struck after a move', () => {
    expect(furniture(false, true)).toEqual(['book', 'clock', 'button'])
    expect(furniture(false, false)).toEqual(['book'])
    expect(furniture(true, true)).toEqual([]) // the phone keeps its clocks on the plates
    const struck = vi.spyOn(SFX, 'clock')
    for (const [clock, times] of [[true, 2], [false, 0]] as const) {
      struck.mockClear()
      const t = makeTable({ clock })
      t.feed(scenario('no_clock').views.slice(0, 3))
      expect(struck).toHaveBeenCalledTimes(times)
      expect(t.scene.st.lamp.lean).toBe(3.5) // the lamp still leans to whoever plays
    }
    struck.mockRestore()
  })

  it('the clock stands when the match has none', () => {
    const t = makeTable()
    t.feed(scenario('no_clock').views)
    expect(t.scene.st.running).toBeNull()
  })
})

describe('playing my moves', () => {
  const myTurn = () => scenario('opening').views[0]! // white to move, seat 0

  it('a tap lifts my piece and shows its moves; a tap on a destination sends the move', () => {
    const t = makeTable()
    t.feed([myTurn()])
    t.ctl.tap([4, 1]) // e2
    expect(t.scene.st.sel?.type).toBe('pawn')
    expect(t.scene.st.legal.map((m) => m.to).sort()).toEqual(['e3', 'e4'])
    t.ctl.tap([4, 3]) // e4
    expect(t.sent).toEqual([{ kind: 'move', from: 'e2', to: 'e4' }])
  })

  it('a second tap on the lifted piece puts it down; the other side\'s pieces never lift', () => {
    const t = makeTable()
    t.feed([myTurn()])
    t.ctl.tap([4, 1]); t.ctl.tap([4, 1])
    expect(t.scene.st.sel).toBeNull()
    t.ctl.tap([4, 6]) // e7, black's
    expect(t.scene.st.sel).toBeNull()
  })

  it('waits for the server after sending a move', () => {
    const t = makeTable()
    t.feed([myTurn()])
    t.ctl.tap([4, 1]); t.ctl.tap([4, 3])
    t.ctl.tap([3, 1])
    expect(t.scene.st.sel).toBeNull()
    expect(t.ctl.canPlay).toBe(false)
  })

  it('nothing lifts while the table is paused or on the other side\'s turn', () => {
    const t = makeTable()
    t.feed([myTurn()])
    t.ctl.setPaused(Date.now())
    t.ctl.tap([4, 1])
    expect(t.scene.st.sel).toBeNull()
    const black = makeTable()
    black.feed([scenario('as_black').views[0]!]) // white to move, I am black
    black.ctl.tap([4, 6])
    expect(black.scene.st.sel).toBeNull()
  })

  it('asks which piece a pawn becomes and sends it', async () => {
    const t = makeTable()
    t.feed([scenario('promotion_knight').views[0]!])
    t.promotion.answer = 'n'
    t.ctl.tap([0, 6]); t.ctl.tap([0, 7])
    await Promise.resolve()
    expect(t.promotion.options.sort()).toEqual(['b', 'n', 'q', 'r'])
    expect(t.sent).toEqual([{ kind: 'move', from: 'a7', to: 'a8', promotion: 'n' }])
  })

  it('a promotion I cancel sends nothing', async () => {
    const t = makeTable()
    t.feed([scenario('promotion_knight').views[0]!])
    t.promotion.answer = null
    t.ctl.tap([0, 6]); t.ctl.tap([0, 7])
    await Promise.resolve()
    expect(t.sent).toEqual([])
  })

  // Found in review (18/10/2026): a promotion picked after the table paused was still sent.
  it('a pause puts down the piece I had lifted', () => {
    const t = makeTable()
    t.feed([myTurn()])
    t.ctl.tap([4, 1])
    expect(t.scene.st.sel).not.toBeNull()
    t.ctl.setPaused(Date.now())
    expect(t.scene.st.sel).toBeNull()
  })

  it('a promotion picked after the table paused is not sent', async () => {
    const t = makeTable()
    t.feed([scenario('promotion_knight').views[0]!])
    t.promotion.answer = 'n'
    t.ctl.tap([0, 6]); t.ctl.tap([0, 7]) // the sheet opens
    t.ctl.setPaused(Date.now())
    await Promise.resolve(); await Promise.resolve()
    expect(t.sent).toEqual([])
  })

  it('a piece the Ice holds shudders instead of lifting', () => {
    const t = makeTable()
    t.feed(scenario('ice_holds').views.slice(0, 6)) // the rook stopped on the Ice of d4; white to move
    t.ctl.tap([3, 3])
    expect(t.scene.st.sel).toBeNull()
    expect(t.hud.announce).toHaveBeenLastCalledWith('held')
  })

  // Found in review (18/10/2026): a piece dragged onto its square stayed drawn there when the
  // promotion was cancelled or the server refused the move; its square never changed.
  it('a dragged piece goes back when its promotion is cancelled', async () => {
    const t = makeTable()
    t.feed([scenario('promotion_knight').views[0]!])
    t.promotion.answer = null
    t.ctl.tap([0, 6])
    const pawn = t.scene.at(0, 6)!
    pawn.x = 0.5; pawn.z = 7.5 // dropped on a8, as the scene draws a drop
    t.ctl.drop(pawn, [0, 7])
    await Promise.resolve(); t.settle()
    expect(t.sent).toEqual([])
    expect(pawn).toMatchObject({ x: 0.5, z: 6.5 })
  })

  it('a dragged piece goes back when the server refuses the move, and I may play again', () => {
    const t = makeTable()
    t.feed([myTurn()])
    t.ctl.tap([4, 1])
    const pawn = t.scene.at(4, 1)!
    pawn.x = 4.5; pawn.z = 3.5 // dropped on e4
    t.ctl.drop(pawn, [4, 3])
    expect(t.sent).toEqual([{ kind: 'move', from: 'e2', to: 'e4' }])
    t.ctl.release(); t.settle()
    expect(pawn).toMatchObject({ x: 4.5, z: 1.5 })
    expect(t.ctl.canPlay).toBe(true)
  })

  // Found in review (18/10/2026): any view (the check's stamp ending, a pause, someone joining)
  // cleared the wait for the server, and the same move could be sent twice.
  it('sends my move once, whatever else lands before the server answers', () => {
    const t = makeTable()
    const views = scenario('checked_as_black').views // e4 f6 Qh5+, seen by black
    t.feed(views.slice(0, -1))
    t.ctl.apply(views[views.length - 1]!, null)
    const tl = (t.ctl as unknown as { tl: gsap.core.Timeline }).tl
    for (let i = 0; i < 200 && !t.ctl.canPlay; i++) tl.progress(Math.min(1, tl.progress() + 0.005))
    t.ctl.tap([1, 1]); t.ctl.tap([1, 2]) // g7-g6 while the check still plays
    expect(t.sent).toEqual([{ kind: 'move', from: 'g7', to: 'g6' }])
    t.settle() // the check's stamp ends
    expect(t.ctl.canPlay).toBe(false)
    t.feed([views[views.length - 1]!]) // the same view again
    expect(t.ctl.canPlay).toBe(false)
    t.ctl.tap([1, 1]); t.ctl.tap([1, 2])
    expect(t.sent).toHaveLength(1)
    t.ctl.release() // the server refused it: mine to play again
    expect(t.ctl.canPlay).toBe(true)
  })

  it('plays again once the server has my move', () => {
    const t = makeTable()
    const views = scenario('opening').views // e4 e5 Nf3 Nc6, white
    t.feed([views[0]!])
    t.ctl.tap([4, 1]); t.ctl.tap([4, 3])
    t.feed(views.slice(1, 3)) // e4 lands, e5 answers
    expect(t.ctl.canPlay).toBe(true)
  })

  // Bug found while playing (18/10/2026): in check, the plate said "Sua vez" but every tap was
  // ignored until the check's stamp had finished.
  it('my pieces lift as soon as the move that checked me has landed, while the check still plays', () => {
    const t = makeTable()
    const views = scenario('checked_as_black').views // e4 f6 Qh5+, seen by black
    t.feed(views.slice(0, -1))
    t.ctl.apply(views[views.length - 1]!, null)
    const tl = (t.ctl as unknown as { tl: gsap.core.Timeline }).tl
    for (let i = 0; i < 200 && !t.ctl.canPlay; i++) tl.progress(Math.min(1, tl.progress() + 0.005))
    expect(t.ctl.canPlay).toBe(true)
    expect(tl.progress()).toBeLessThan(1) // the check still plays
    t.ctl.tap([1, 1]) // g7, seen from black: the pawn that blocks on g6
    expect(t.scene.st.sel).toMatchObject({ type: 'pawn', color: 'b' })
    expect(t.scene.st.legal.map((m) => m.to)).toEqual(['g6'])
  })
})

// Found in review (18/10/2026): a shock wave that ended after the table was set up again removed
// another wave (splice(-1, 1) takes the last one).
it('a wave that ends after the table was set again leaves the new waves alone', () => {
  const t = makeTable()
  t.feed([scenario('opening').views[0]!])
  t.scene.shock(4, 0.5, 4, 1, 0.3, 400) // a short wave
  const old = t.scene.st.waves[0]!
  t.scene.st.waves = [] // a new setup
  t.scene.shock(2, 0.5, 2, 1, 5, 400) // a long one
  const fresh = t.scene.st.waves[0]
  gsap.getTweensOf(old).forEach((tw) => tw.progress(1)) // the short one ends
  expect(t.scene.st.waves).toEqual([fresh])
})

// Found in review (18/10/2026): leaving the table mid-animation left timers that still played sounds,
// the scene's nodes on the overlay (doubled by StrictMode) and tweens running.
describe('leaving the table', () => {
  it('nothing the scene scheduled plays after it is gone', () => {
    const t = makeTable()
    const later = vi.fn()
    t.scene.later(later, 100)
    t.scene.dispose()
    vi.advanceTimersByTime(1000)
    expect(later).not.toHaveBeenCalled()
  })

  it('every delay in the scene goes through its own timers', () => {
    const files = import.meta.glob(['./*.ts', '!./*.test.ts', '!./harness.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    const raw = Object.entries(files).flatMap(([name, src]) => [...src.matchAll(/window\.setTimeout/g)].map(() => name))
    expect(raw).toEqual(['./Scene.ts']) // the one inside later()
  })

  it('takes its nodes off the overlay', () => {
    const t = makeTable()
    expect(t.hud.overlay.children.length).toBeGreaterThan(0)
    t.scene.dispose()
    expect(t.hud.overlay.children.length).toBe(0)
  })

  it('stops the tweens on the pieces, the tray and the terrain mid-move', () => {
    const t = makeTable()
    const views = scenario('capture').views
    t.feed(views.slice(0, 3))
    t.ctl.apply(views[3]!, null)
    const tl = (t.ctl as unknown as { tl: gsap.core.Timeline }).tl
    tl.progress(0.5)
    const st = t.scene.st
    const live = () => gsap.getTweensOf([...st.pieces, ...st.lying, ...st.terrain]).filter((tw) => tw.isActive() || tw.progress() < 1)
    t.scene.st.pieces.forEach((p) => gsap.to(p, { lift: 0.1, duration: 5 })) // and any tween started loose on them
    expect(live().length).toBeGreaterThan(0)
    t.ctl.dispose(); t.scene.dispose()
    expect(live()).toEqual([])
  })
})


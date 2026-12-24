import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../../i18n'
import { bookMoves, chaosNotes, endWords, noteBy, noteWords, score, type Side } from './book'
import { CARD_SCENARIOS, makeTable, SCENARIOS, WORDS, type CardScenario, type Scenario } from './scene/harness'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const NAMES = Object.keys(SCENARIOS) as Scenario[]

describe('the book read from the views alone (the flat board) says what the table inks', () => {
  it.each(NAMES)('%s: the same moves and hidden moves, and no chaos', (name) => {
    const t = makeTable()
    t.feed(SCENARIOS[name].views, () => {
      const book = bookMoves(t.ctl.view!, 'pt-BR')
      expect(book.rows).toEqual(t.scene.st.moves)
      expect(book.hidden).toEqual(t.scene.st.hidden)
    })
    expect(t.scene.st.events).toEqual([])
  })
})

describe('the chaos of a match, read from the cards played', () => {
  const pt = i18n.getFixedT('pt-BR'), en = i18n.getFixedT('en')
  const last = (name: CardScenario) => CARD_SCENARIOS[name].views.at(-1)!
  const notes = (name: CardScenario) => chaosNotes(last(name)).map(({ play, after }) => { const { text, who } = noteWords(pt, last(name), play); return [text, noteBy(pt, { text, who, after })] })

  it.each(Object.keys(CARD_SCENARIOS) as CardScenario[])('%s: the table inks the same notes, view after view', (name) => {
    const t = makeTable()
    t.feed(CARD_SCENARIOS[name].views, () => {
      const view = t.ctl.view!
      expect(t.scene.st.events).toEqual(chaosNotes(view).map(({ play, after }) => ({ after, ...WORDS.note(play) })))
      const book = bookMoves(view, 'pt-BR')
      expect(book.rows).toEqual(t.scene.st.moves)
      expect(book.hidden).toEqual(t.scene.st.hidden)
    })
  })

  it('says whose card it was, with the move it was played at', () => {
    expect(notes('shield_two')).toEqual([['Escudo', 'Brancas · lance 1']])
    expect(notes('new_pieces')).toEqual([['Metamorfose', 'Brancas · lance 1'], ['Metamorfose', 'Pretas · lance 2']])
    expect(notes('two_plays_one_turn')).toEqual([['Muralha', 'Pretas · lance 1'], ['Escudo', 'Pretas · lance 1']])
    expect(notes('drawn_by_the_table')).toEqual([['Muralha', 'Mesa · lance 2']]) // the move it came before, not made yet
  })

  it('counts the rows as the moves are written: the two of a Pressa take two', () => {
    const view = last('haste_over'), black = 1 - CARD_SCENARIOS.haste_over.seat
    const plays = [...view.plays, { ...view.plays[0]!, id: 'chess.shield', seat: black, ply: view.history.length }]
    expect(chaosNotes({ ...view, plays }).map(({ after }) => after)).toEqual([0, 1])
  })

  it('writes an upgraded card and one the table drew, in both languages', () => {
    const view = last('shield_two'), play = { ...view.plays[0]!, id: 'chess.shield+' }
    expect(noteWords(pt, view, play)).toEqual({ text: 'Escudo+', who: 'Brancas' })
    expect(noteWords(en, view, { ...play, seat: null })).toEqual({ text: 'Shield+', who: 'Table' })
  })
})

describe('the end in words', () => {
  const pt = i18n.getFixedT('pt-BR'), en = i18n.getFixedT('en')
  const ENDINGS = NAMES.filter((n) => SCENARIOS[n].views.at(-1)!.result)

  it.each(ENDINGS)('%s: a stamp and a line in both languages', (name) => {
    const { views, seat } = SCENARIOS[name]
    const view = views.at(-1)!
    const me: Side = view.colors[seat] === 'white' ? 'w' : 'b'
    const s = score(view)!
    for (const t of [pt, en]) {
      const words = endWords(t, view.result!.reason, s.winner, me, Math.ceil(view.history.length / 2))
      expect(words.stamp).not.toMatch(/^chess\./)
      expect(words.why).not.toMatch(/^chess\.|\{\{/)
    }
  })

  it('says who resigned, left or ran out of time', () => {
    expect(endWords(pt, 'resign', 'w', 'w', 1).why).toBe('o adversário abandonou')
    expect(endWords(pt, 'resign', 'b', 'w', 1).why).toBe('você abandonou')
    expect(endWords(pt, 'forfeit', 'b', 'w', 1).why).toBe('você saiu da mesa')
    expect(endWords(pt, 'time', 'w', 'w', 1).why).toBe('tempo do adversário esgotado')
    expect(endWords(pt, 'checkmate', 'w', 'w', 4).why).toBe('xeque-mate no 4º lance')
  })

  it('scores the match from white\'s side', () => {
    expect(score(SCENARIOS.checkmate.views.at(-1)!)).toEqual({ score: '1-0', winner: 'w' })
    expect(score(SCENARIOS.resign.views.at(-1)!)).toEqual({ score: '1-0', winner: 'w' }) // black resigned
    expect(score(SCENARIOS.stalemate.views.at(-1)!)).toEqual({ score: '½-½', winner: null })
    expect(score(SCENARIOS.opening.views.at(-1)!)).toBeNull()
  })
})

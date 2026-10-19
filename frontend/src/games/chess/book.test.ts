import gsap from 'gsap'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '../../i18n'
import { bookEvents, bookMoves, endWords, eventWords, openingEvents, score, type Side } from './book'
import { makeTable, SCENARIOS, WORDS, type Scenario } from './scene/harness'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  gsap.globalTimeline.clear()
  gsap.globalTimeline.timeScale(1)
  vi.useRealTimers()
  document.body.innerHTML = ''
})

const NAMES = Object.keys(SCENARIOS) as Scenario[]

/** The flat board's book, kept view after view the way ChessTable keeps it. */
function flatLog(views: (typeof SCENARIOS)[Scenario]['views']) {
  const log: { after: number; text: string }[] = []
  views.forEach((v, i) => {
    const rows = bookMoves(v, 'pt-BR').rows.length
    const evs = i === 0 ? openingEvents(v) : bookEvents(views[i - 1]!, v)
    for (const e of evs) log.push({ after: Math.max(0, rows - 1), text: WORDS.event(e.kind, e.how) })
  })
  return log
}

describe('the book read from the views alone (the flat board) says what the table inks', () => {
  it.each(NAMES)('%s: the same moves, hidden moves and chaos notes', (name) => {
    const t = makeTable()
    const views = SCENARIOS[name].views
    t.feed(views, () => {
      const book = bookMoves(t.ctl.view!, 'pt-BR')
      expect(book.rows).toEqual(t.scene.st.moves)
      expect(book.hidden).toEqual(t.scene.st.hidden)
    })
    expect(flatLog(views)).toEqual(t.scene.st.events)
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

  it('words every chaos note', () => {
    expect(eventWords(pt, 'ice', 'card')).not.toMatch(/^chess\./)
    expect(eventWords(pt, 'fog', 'mine')).not.toMatch(/^chess\./)
    for (const kind of ['lava', 'ice', 'fog'] as const) expect(eventWords(en, kind, 'opened')).not.toMatch(/^chess\./)
  })
})

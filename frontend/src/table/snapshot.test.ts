import { describe, expect, it } from 'vitest'
import { type BetSnap, type CardSnap, diffSnaps, type Snap, snapshot } from './snapshot'

const node = {} as Element
const rect = (x = 0, y = 0) => ({ x, y, w: 40, h: 56 })
const card = (face: string, place = ''): CardSnap => ({ face, place, node, rect: rect() })
const bet = (amount: number, chips: number): BetSnap => ({ amount, chips, node, rect: rect() })
const snap = (over: Partial<Snap> = {}): Snap => ({ hand: '12', cards: new Map(), bets: new Map(), pile: 0, dealer: null, ...over })

describe('diffSnaps', () => {
  it('sees cards dealt, gone, turned over and moved', () => {
    const prev = snap({ cards: new Map([['12:board-0', card('back')], ['12:seat-1-0', card('back')], ['12:me-0', card('AS', 'bar')]]) })
    const next = snap({ cards: new Map([['12:board-0', card('KS')], ['12:board-1', card('7D')], ['12:me-0', card('AS', 'felt')]]) })
    expect(diffSnaps(prev, next)).toEqual([
      { kind: 'turned', key: '12:board-0', up: true },
      { kind: 'dealt', key: '12:board-1' },
      { kind: 'moved', key: '12:me-0', from: rect() },
      { kind: 'gone', key: '12:seat-1-0', card: card('back') },
    ])
  })

  it('sees a new hand first, so the planner can collect and deal', () => {
    expect(diffSnaps(snap({ hand: '12' }), snap({ hand: '13' }))[0]).toEqual({ kind: 'hand' })
    expect(diffSnaps(snap({ hand: null }), snap({ hand: '13' }))).toEqual([])
  })

  it('sees bets grow, chip by chip, and leave the felt', () => {
    const prev = snap({ bets: new Map([['1', bet(20, 4)], ['2', bet(40, 5)]]) })
    const next = snap({ bets: new Map([['1', bet(80, 7)], ['3', bet(10, 2)]]), pile: 13 })
    expect(diffSnaps(prev, next)).toEqual([
      { kind: 'chips', key: '1', from: 4, to: 7, amount: 80, added: 60 },
      { kind: 'chips', key: '3', from: 0, to: 2, amount: 10, added: 10 },
      { kind: 'gathered', key: '2', bet: bet(40, 5) },
      { kind: 'pile', from: 0, to: 13 },
    ])
  })

  it('sees the dealer disc move, not a page that scrolled', () => {
    expect(diffSnaps(snap({ dealer: rect(100, 100) }), snap({ dealer: rect(102, 101) }))).toEqual([])
    expect(diffSnaps(snap({ dealer: rect(100, 100) }), snap({ dealer: rect(300, 100) }))).toEqual([{ kind: 'dealer', from: rect(100, 100) }])
  })
})

describe('snapshot', () => {
  it('reads the cards, bets, pile and disc from their data hooks', () => {
    const root = document.createElement('div')
    root.setAttribute('data-hand', '7')
    root.innerHTML = `
      <div data-place="felt"><span data-card-key="7:me-0" data-face="AS"></span></div>
      <span data-card-key="7:board-0" data-face="back"></span>
      <span data-bet-key="2" data-amount="80"><i data-chip="0"></i><i data-chip="1"></i></span>
      <div data-reward="pot"><span data-reward="pile"><i data-chip="0"></i></span></div>
      <span data-reward="dealer"></span>`
    document.body.appendChild(root)
    const s = snapshot(root)
    expect(s.hand).toBe('7')
    expect([...s.cards.keys()]).toEqual(['7:me-0', '7:board-0'])
    expect(s.cards.get('7:me-0')).toMatchObject({ face: 'AS', place: 'felt' })
    expect(s.bets.get('2')).toMatchObject({ amount: 80, chips: 2 })
    expect(s.pile).toBe(1)
    expect(s.dealer).not.toBeNull()
    root.remove()
  })
})

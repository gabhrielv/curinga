import { describe, expect, it } from 'vitest'
import type { TableAction } from './actions'
import { plan } from './plan'

const act = (over: Partial<TableAction>): TableAction => ({ seat: 1, kind: 'call', amount: 40, added: 40, heavy: false, timedOut: false, ...over })

describe('plan, callouts', () => {
  it('puts what each seat did over it, at once, in order', () => {
    const steps = plan([], [act({ seat: 1, kind: 'call' }), act({ seat: 2, kind: 'fold', added: 0 })], { me: 0 })
    expect(steps).toEqual([
      { at: 0, fx: 'tag', act: act({ seat: 1, kind: 'call' }) },
      { at: 60, fx: 'tag', act: act({ seat: 2, kind: 'fold', added: 0 }) },
    ])
  })

  it('leaves an all-in to its own stamp', () => {
    expect(plan([], [act({ kind: 'all_in' })], { me: 0 })).toEqual([])
  })
})

const card = { face: 'back', place: '', node: {} as Element, rect: { x: 0, y: 0, w: 40, h: 56 } }

describe('plan, my cards when a hand is staged', () => {
  it('slides my live cards from the bar to my plate instead of throwing them as a fold', () => {
    const bar = (i: number) => ({ ...card, face: 'KH', rect: { x: 100 + i * 50, y: 600, w: 40, h: 56 } })
    const steps = plan([
      { kind: 'gone', key: '12:me-0', card: bar(0) }, { kind: 'gone', key: '12:me-1', card: bar(1) },
      { kind: 'dealt', key: '12:seat-0-0' }, { kind: 'dealt', key: '12:seat-0-1' },
    ], [], { me: 0, staging: true })
    expect(steps.filter((s) => s.fx === 'throw' || s.fx === 'deal')).toEqual([])
    expect(steps.filter((s) => s.fx === 'move')).toEqual([
      { at: 0, fx: 'move', key: '12:seat-0-0', from: bar(0).rect },
      { at: 0, fx: 'move', key: '12:seat-0-1', from: bar(1).rect },
    ])
  })
})

describe('plan, actions', () => {
  it('flies a call’s chips plainly and a raise’s higher, a pot-sized one hardest', () => {
    const chips = (key: string) => ({ kind: 'chips' as const, key, from: 0, to: 4, amount: 80, added: 80 })
    const flight = (a: TableAction) => plan([chips('1')], [a], { me: 0 }).find((s) => s.fx === 'chips')
    expect(flight(act({ seat: 1, kind: 'call' }))).toEqual({ at: 0, fx: 'chips', key: '1', from: 0, to: 4, seat: 1, power: 'call', amount: 80 })
    expect(flight(act({ seat: 1, kind: 'raise' }))).toMatchObject({ power: 'raise' })
    expect(flight(act({ seat: 1, kind: 'bet', heavy: true }))).toMatchObject({ power: 'heavy' })
  })

  it('leaves my all-in’s chips to the all-in effect, but flies another’s', () => {
    const chips = (key: string) => ({ kind: 'chips' as const, key, from: 0, to: 9, amount: 1000, added: 1000 })
    expect(plan([chips('0')], [act({ seat: 0, kind: 'all_in' })], { me: 0 })).toEqual([])
    expect(plan([chips('2')], [act({ seat: 2, kind: 'all_in' })], { me: 0 })).toEqual([
      { at: 0, fx: 'chips', key: '2', from: 0, to: 9, seat: 2, power: 'raise', amount: 1000 },
    ])
  })

  it('knocks for a check and throws the cards of a fold, one after the other', () => {
    const steps = plan([
      { kind: 'gone', key: '12:seat-2-0', card },
      { kind: 'gone', key: '12:seat-2-1', card },
    ], [act({ seat: 1, kind: 'check', added: 0 }), act({ seat: 2, kind: 'fold', added: 0 })], { me: 0 })
    expect(steps.filter((s) => s.fx !== 'tag')).toEqual([
      { at: 0, fx: 'knock', seat: 1 },
      { at: 0, fx: 'throw', key: '12:seat-2-0', card, seat: 2, order: 0, mine: false },
      { at: 60, fx: 'throw', key: '12:seat-2-1', card, seat: 2, order: 1, mine: false },
    ])
  })

  it('throws my own cards face down first', () => {
    const steps = plan([{ kind: 'gone', key: '12:me-0', card: { ...card, face: 'AS' } }], [], { me: 0 })
    expect(steps).toEqual([{ at: 0, fx: 'throw', key: '12:me-0', card: { ...card, face: 'AS' }, seat: 0, order: 0, mine: true }])
  })
})

describe('plan, streets and hands', () => {
  const ctx = { me: 0, sb: 1, seats: 3, staging: false }
  const bet = (amount: number) => ({ amount, chips: 4, node: {} as Element, rect: { x: 0, y: 0, w: 0, h: 0 } })

  it('gathers the bets once the last chips land, grows the pile, then deals the flop', () => {
    const steps = plan([
      { kind: 'gathered', key: '1', bet: bet(80) },
      { kind: 'gathered', key: '2', bet: bet(80) },
      { kind: 'pile', from: 0, to: 13 },
      { kind: 'dealt', key: '12:board-0' }, { kind: 'dealt', key: '12:board-1' }, { kind: 'dealt', key: '12:board-2' },
    ], [], ctx)
    expect(steps.map((s) => [s.at, s.fx])).toEqual([[150, 'gather'], [220, 'gather'], [840, 'pile'], [1040, 'flop']])
    expect(steps.at(-1)).toMatchObject({ keys: ['12:board-0', '12:board-1', '12:board-2'] })
    expect(steps.find((s) => s.fx === 'pile')).toMatchObject({ counted: 160 }) // the pot counts the 160 the street brings in
  })

  it('feeds the closing call into its stack before the street is gathered', () => {
    const steps = plan([{ kind: 'gathered', key: '2', bet: bet(40) }], [act({ seat: 2, kind: 'call', amount: 80, added: 40 })], ctx)
    expect(steps.filter((s) => s.fx !== 'tag').map((s) => [s.at, s.fx])).toEqual([[0, 'feed'], [650, 'gather']])
  })

  it('makes the river wait, live only', () => {
    expect(plan([{ kind: 'dealt', key: '12:board-4' }], [], ctx)).toEqual([{ at: 0, fx: 'street', key: '12:board-4', suspense: true }])
    expect(plan([{ kind: 'dealt', key: '12:board-3' }], [], ctx)).toEqual([{ at: 0, fx: 'street', key: '12:board-3', suspense: false }])
    expect(plan([{ kind: 'dealt', key: '12:board-4' }], [], { ...ctx, staging: true })).toEqual([{ at: 0, fx: 'street', key: '12:board-4', suspense: false }])
  })

  it('turns staged cards over, lifting the seats’ and not the board’s', () => {
    expect(plan([{ kind: 'turned', key: '12:seat-1-0', up: true }, { kind: 'turned', key: '12:board-3', up: true }], [], ctx)).toEqual([
      { at: 0, fx: 'flip', key: '12:seat-1-0', up: true, lift: true },
      { at: 0, fx: 'flip', key: '12:board-3', up: true, lift: false },
    ])
  })

  it('opens a new hand: collect, the disc, the shuffle, the blinds, then the deal from the small blind round, mine turning last', () => {
    const steps = plan([
      { kind: 'hand' },
      { kind: 'gone', key: '12:board-0', card },
      { kind: 'dealer', from: { x: 1, y: 2, w: 32, h: 32 } },
      { kind: 'chips', key: '1', from: 0, to: 2, amount: 10, added: 10 },
      { kind: 'chips', key: '2', from: 0, to: 4, amount: 20, added: 20 },
      ...['13:me-0', '13:me-1', '13:seat-1-0', '13:seat-1-1', '13:seat-2-0', '13:seat-2-1'].map((key) => ({ kind: 'dealt' as const, key })),
    ], [], ctx)
    expect(steps.map((s) => [s.at, s.fx, 'key' in s ? s.key : ''])).toEqual([
      [0, 'collect', ''], [0, 'dealer', ''], [350, 'shuffle', ''],
      [1050, 'chips', '1'], [1100, 'deal', '13:seat-1-0'], [1192, 'deal', '13:seat-2-0'], [1200, 'chips', '2'],
      [1284, 'deal', '13:me-0'], [1376, 'deal', '13:seat-1-1'], [1468, 'deal', '13:seat-2-1'], [1560, 'deal', '13:me-1'],
      [2072, 'flip', '13:me-0'], [2222, 'flip', '13:me-1'],
    ])
    expect(steps.find((s) => s.fx === 'deal' && s.key === '13:me-0')).toMatchObject({ down: true })
  })

  it('slides my live cards from the bar to the felt instead of dealing them again', () => {
    const steps = plan([{ kind: 'hand' }, { kind: 'moved', key: '13:me-0', from: { x: 5, y: 5, w: 40, h: 56 } }], [], ctx)
    expect(steps).toEqual([{ at: 350, fx: 'shuffle' }, { at: 1100, fx: 'move', key: '13:me-0', from: { x: 5, y: 5, w: 40, h: 56 } }])
  })
})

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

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

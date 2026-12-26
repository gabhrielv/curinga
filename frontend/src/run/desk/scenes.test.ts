import { describe, expect, it } from 'vitest'
import type { RunView, Settled } from '../../net/protocol'
import { type Story, story, views } from '../dev/stories'
import { scenesOf } from './scenes'

const kinds = (page: RunView, view: RunView, fought?: boolean) => scenesOf(page, view, fought).map((scene) => scene.kind)
const last = (name: Story) => story(name).slice(-2) as [RunView, RunView]

describe('what is told between two views', () => {
  it.each<[Story, string[]]>([
    ['signed', ['signed']], ['lucky', ['signed']], ['full', ['signed']], ['bought', ['signed']],
    ['win', ['account']], ['elite', ['account']], ['lose', ['account']], ['saved', ['account']],
    ['collected', ['account', 'collected', 'shut']], ['boss_lost', ['collected', 'shut']],
    ['paid', ['paid']], ['freed', ['paid', 'freed', 'shut']], ['dice', ['told']], ['inspector', ['told']],
  ])('%s: %j', (name, expected) => {
    expect(kinds(...last(name))).toEqual(expected)
  })

  it('nothing while a contract is negotiated, or for a view sent again', () => {
    const told = story('signed')
    expect(kinds(told[0]!, told[1]!)).toEqual([])
    expect(kinds(told[1]!, told[2]!)).toEqual([])
    for (const view of Object.values(views)) expect(kinds(view, structuredClone(view))).toEqual([])
  })

  it('nothing for a deal signed in another window before I had chosen it here', () => {
    const told = story('signed')
    expect(kinds(told[0]!, told[3]!)).toEqual([])
  })

  it('a stop one floor up is walked to', () => {
    const map = views.map!
    expect(scenesOf(map, { ...map, path: ['1-0'] } as RunView)).toEqual([{ kind: 'walk', to: '1-0' }])
  })

  it('a defeat accepted, when it could be played again, gives its account', () => {
    const [before, after] = last('lose')
    const asked = { ...before, phase: 'lost_fight', paper: { debt: after.debt, over: false } } as RunView
    expect(kinds(before, asked)).toEqual([])
    expect(kinds(asked, after)).toEqual(['account'])
    expect(kinds(asked, before)).toEqual([])
  })

  it('a second draw with the same boss is told too', () => {
    const drawn: Settled = { stop: 'boss', result: 'draw', asked: 1, steps: 4, debt: 0, after: 0, fichas: 0, lines: [] }
    const view = { ...views.fight!, settled: drawn } as RunView
    expect(kinds(view, view)).toEqual([])
    expect(kinds(view, view, true)).toEqual(['account'])
  })

  it('a run given up is collected on the page it was at', () => {
    const map = views.map!
    expect(kinds(map, { ...map, phase: 'over', paper: {}, settled: {} } as RunView)).toEqual(['collected', 'shut'])
  })

  it('nothing of the fight before when a defeat may be played again', () => {
    const [before, after] = last('lose')
    const asked = { ...after, phase: 'lost_fight', paper: { debt: after.debt, over: false } } as RunView
    expect(kinds({ ...after, phase: before.phase } as RunView, asked, true)).toEqual([])
  })
})

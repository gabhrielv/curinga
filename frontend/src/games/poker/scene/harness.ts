/** Test harness for the poker table without WebGL: a scene over a stand-in renderer that has only
 * the camera's math, the server's own views (fixtures/views.json, written by
 * backend/scripts/poker_view_fixtures.py), and the table read back as plain data. */

import gsap from 'gsap'
import { vi } from 'vitest'
import type { HandRank, PokerView } from '../../../net/protocol'
import fixtures from '../fixtures/views.json'
import { baseId } from '../../kit/cardId'
import { Q } from '../../kit/render/math'
import { StubRenderer } from '../../kit/scene/standin'
import { CHAOS_CARDS } from '../faces'
import { PokerScene } from './PokerScene'
import { type LiveEvent, Stage, type Words } from './stage'
import { type ControllerOpts, TableController } from './sync'
import { type Beat, placeOfSeat } from '../../kit/scene/world'

export interface Scenario { about: string; seat: number | null; steps: string[]; views: PokerView[] }
export type ScenarioName = keyof typeof fixtures
export const SCENARIOS = fixtures as unknown as Record<ScenarioName, Scenario>

/** The chaos card ids anywhere in a scenario's views ("poker.burn", "poker.gag+"). */
export const chaosIdsOf = (scenario: Scenario): Set<string> =>
  new Set(JSON.stringify(scenario.views).match(/"poker\.[a-z_]+\+?"/g)?.map((id) => id.slice(1, -1)) ?? [])

/** The scenarios whose every chaos card the table paints (its atlas holds the poker's CHAOS_CARDS);
 * the wave 1 cards' scenarios join once the kit paints their faces. */
export const paintedScenarios = (): [ScenarioName, Scenario][] =>
  (Object.entries(SCENARIOS) as [ScenarioName, Scenario][]).filter(([, s]) =>
    [...chaosIdsOf(s)].every((id) => (CHAOS_CARDS as readonly string[]).includes(baseId(id))))

/** A scene on the stand-in renderer, laid out for a stage of this size (desktop 1440 x 900, phone 390 x 844 by default). */
export function makeScene(o: { phone?: boolean; size?: [number, number]; reduced?: boolean; clock?: boolean } = {}): PokerScene & { renderer: StubRenderer } {
  const renderer = new StubRenderer()
  const phone = o.phone ?? false
  const [w, h] = o.size ?? (phone ? [390, 844] : [1440, 900])
  const scene = new PokerScene({ renderer, phone, reduced: o.reduced ?? false, clock: o.clock ?? true, format: (n) => new Intl.NumberFormat('pt-BR').format(n) })
  scene.resize(w, h, 1, { top: 0, right: 0, bottom: 0, left: 0 })
  return scene as PokerScene & { renderer: StubRenderer }
}

/** What a seat shows on the table. */
export interface SeatSnapshot { seat: number; cards: (string | null)[]; bet: number; discs: ('D' | 'SB' | 'BB')[]; wilds: string[]; chaosBacks: number }
/** `burned`: the Queima's singed cards in the pile; `halfOut`: the cards still half out of the box, a Raio-X's
 * (their faces for the one who played it, backs for the others) or the two of a Três cartas+ to keep one of; `ribbon`: the Mordaça's ribbon on the
 * pot; `objects`: the Rede's nets and the Degrau's steps on the felt, as "net@<seat>". */
export interface TableSnapshot { seats: SeatSnapshot[]; board: string[]; inverted: boolean; pot: number; fan: number; burned: number; halfOut: (string | null)[]; ribbon: boolean; objects: string[] }

const turned = (q: [number, number, number, number]) => Q.rot(q, [1, 0, 0])[0] < 0

/** The table as the scene draws it now, read back as data. */
export function tableOf(scene: PokerScene): TableSnapshot {
  const w = scene.world
  const visible = (prefix: string) => [...w.cards.values()].filter((c) => c.vis && c.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))
  const seats = Array.from({ length: w.N }, (_, seat): SeatSnapshot => {
    const place = placeOfSeat(w, seat)
    const discs: ('D' | 'SB' | 'BB')[] = []
    if (w.discs.dealer.vis && w.discs.dealer.seat === seat) discs.push('D')
    if (w.discs.sb.vis && w.discs.sb.seat === seat) discs.push('SB')
    if (w.discs.bb.vis && w.discs.bb.seat === seat) discs.push('BB')
    const mine = w.me !== null && seat === w.me
    return {
      seat,
      cards: visible(`s${seat}:`).map((c) => c.code),
      bet: w.piles.bet[place]?.shown ?? 0,
      discs,
      wilds: w.wildOf[seat] ?? [],
      chaosBacks: mine ? visible('h').length : (w.signs[place]?.chaos ?? 0),
    }
  })
  const board = visible('b')
  return {
    seats,
    board: board.map((c) => c.code ?? '?'),
    inverted: board.length ? turned(board[0]!.q) : w.fx.up > 0,
    pot: w.piles.pot.shown,
    fan: visible('x').length,
    burned: visible('pile').filter((c) => c.burn < 0).length,
    halfOut: visible('ray').map((c) => c.code),
    ribbon: w.ribbon.vis > 0.5,
    objects: w.objects.filter((o) => o.vis > 0.5).map((o) => `${o.kind}@${Array.from({ length: w.N }, (_, s) => s).find((s) => placeOfSeat(w, s) === o.place)}`),
  }
}

/** The table a view asks for, read straight from the view. */
export function expected(view: PokerView): TableSnapshot {
  const me = view.you?.seat ?? null
  const over = view.phase === 'over'
  const spied = view.you?.spied ?? null
  return {
    seats: view.seats.map((s): SeatSnapshot => {
      const mine = me !== null && s.seat === me
      let cards: (string | null)[] = []
      if (s.in_hand) {
        cards = mine ? [...view.you!.hole] : Array.from({ length: s.cards }, () => null)
        if (!mine && spied?.seat === s.seat) cards = spied.both ? cards.map((_, k) => spied.cards[k] ?? null) : cards.with(spied.index, spied.card)
      }
      const discs: ('D' | 'SB' | 'BB')[] = []
      if (!over && view.button === s.seat) discs.push('D')
      const preflop = !over && view.street === 'preflop'
      if (preflop && view.small_blind === s.seat) discs.push('SB')
      if (preflop && view.big_blind === s.seat) discs.push('BB')
      return { seat: s.seat, cards, bet: s.bet, discs, wilds: [s.wild, s.wild2].filter((c) => c !== null), chaosBacks: s.eliminated ? 0 : mine ? view.you!.chaos_hand.length : s.chaos_hand_size }
    }),
    board: [...view.board],
    inverted: view.inverted,
    pot: view.pot - view.seats.reduce((t, s) => t + s.bet, 0),
    fan: view.events.active.length,
    ...cardsMoved(view),
    // the ribbon holds while the cap does; the objects stand through the hand, in play order
    ribbon: view.cap !== null && !over,
    objects: over ? [] : view.events.active.flatMap((p) => {
      const kind = { 'poker.safety_net': 'net', 'poker.step_up': 'step' }[p.id]
      return kind ? [`${kind}@${p.owner}`] : []
    }),
  }
}

/** The Queima's burns this hand, and the cards half out of the box: the two of my Três cartas+ while I
 * choose; a Raio-X's still to come, mine as the server showed them to me; another's while the deck has not
 * given them (the hand replayed card by card: every street and every play that draws takes the next one). */
function cardsMoved(view: PokerView): Pick<TableSnapshot, 'burned' | 'halfOut'> {
  const plays = view.events.active
  const me = view.you?.seat ?? null
  const burned = plays.filter((p) => p.id === 'poker.burn').reduce((n, p) => n + (p.upgraded ? 2 : 1), 0)
  if (view.phase === 'over') return { burned, halfOut: [] }
  let given = 0, seen = 0
  const three = new Set<number | null>()
  for (const [street, size] of [['preflop', 0], ['flop', 3], ['turn', 4], ['river', 5]] as const) {
    if (size > view.board.length) break
    given += size - { preflop: 0, flop: 0, turn: 3, river: 4 }[street]
    for (const p of plays.filter((x) => x.street === street)) {
      if (p.id === 'poker.xray' && p.owner !== me) seen = Math.max(seen, given + (p.upgraded ? 2 : 1))
      if (p.id === 'poker.swap') given += p.upgraded ? (three.has(p.owner) ? 3 : 2) : 1
      if (p.id === 'poker.burn' || p.id === 'poker.three_cards') given += p.upgraded ? 2 : 1
      if (p.id === 'poker.three_cards') three.add(p.owner)
    }
  }
  const mine = view.you?.pick.length ? view.you.pick : (view.you?.xray ?? []).filter((x) => x.coming).map((x) => x.card)
  return { burned, halfOut: Array.from({ length: Math.max(mine.length, seen - given) }, (_, k) => mine[k] ?? null) }
}

/** Plain words for the tests: what each says is checkable. */
export const WORDS: Words = {
  act: (kind, amount) => `${kind} ${amount}`,
  fold: 'fold', timeOut: 'time out', check: 'check', allIn: 'All-in',
  wildOn: (...cards) => `wild ${cards.join(' ')}`, swapped: (all) => (all ? 'swapped all' : 'swapped'), locked: (hand) => (hand ? 'locked the hand' : 'locked'),
  netBack: (amount) => `net +${amount}`, stepped: (real, up) => `${real} > ${up}`,
  hand: (rank: HandRank) => rank,
  card: (id) => id,
  plus: (amount) => `+${amount}`,
  doubled: 'Doubled!',
  knocked: (seats) => `knocked ${seats.join(',')}`,
  victory: 'Victory',
  out: (place) => `out ${place}`,
  finished: (place) => `finished ${place}`,
  live: (e: LiveEvent) => JSON.stringify(e),
}

export interface Table {
  scene: PokerScene & { renderer: StubRenderer }
  stage: Stage
  ctl: TableController
  staging: boolean[]
  live: string[]
  balances: [number, number][]
  /** Every beat of the wins and ceremonies, in order, with the balance and the staging's end among them. */
  ladderLog: Beat[]
  /** Plays everything staged to its end (timelines, flights, leaves) until the table is idle. */
  settle(): Promise<void>
  /** Each view applied and settled in turn (`each` after each one). */
  feed(views: PokerView[], each?: (i: number) => void): Promise<void>
}

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

/** A whole table on the stand-in renderer: scene, stage and controller, with a fixed clock. */
export function makeTable(o: { phone?: boolean; reduced?: boolean; clock?: boolean; names?: string[]; words?: Partial<Words> } & Partial<Pick<ControllerOpts, 'told' | 'onResult' | 'onBalance' | 'onRefund'>> = {}): Table {
  const scene = makeScene({ phone: o.phone ?? false, reduced: o.reduced ?? false, clock: o.clock })
  const format = (n: number) => new Intl.NumberFormat('pt-BR').format(n)
  const stage = new Stage(scene, { ...WORDS, ...o.words }, format)
  const staging: boolean[] = [], live: string[] = [], balances: [number, number][] = [], ladderLog: Beat[] = []
  scene.world.trace = ladderLog
  const names = o.names ?? ['Ana', 'A Rocha', 'O Maníaco', 'O Pescador', 'Bia', 'Caio']
  const ctl = new TableController({
    scene, stage, names: () => names,
    staging: (b) => { staging.push(b); ladderLog.push({ step: `staging ${b}` }) },
    onLive: (t) => live.push(t),
    onBalance: (a, b, ms, kind) => { balances.push([a, b]); ladderLog.push({ step: 'balance' }); o.onBalance?.(a, b, ms, kind) },
    now: () => 0,
    ...(o.told ? { told: o.told } : {}),
    ...(o.onResult ? { onResult: o.onResult } : {}),
    ...(o.onRefund ? { onRefund: o.onRefund } : {}),
  })
  const settle = async () => {
    for (let i = 0; i < 300; i++) {
      await flush()
      const kids = gsap.globalTimeline.getChildren(false, true, true)
      for (const k of kids) k.progress(1)
      scene.step(10)
      vi.runOnlyPendingTimers()
      await flush()
      if (!ctl.busy && !kids.length && !scene.world.flyers.length) break
    }
  }
  return {
    scene, stage, ctl, staging, live, balances, ladderLog, settle,
    async feed(views, each) {
      for (const [i, v] of views.entries()) { ctl.apply(v, {}); await settle(); each?.(i) }
    },
  }
}

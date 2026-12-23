/** Test harness for the 21's table without WebGL: a scene over a stand-in renderer, the server's own
 * views (fixtures/views.json, written by backend/scripts/blackjack_view_fixtures.py), a hand-built
 * view for the cases no fixture has, and the table read back as plain data. */

import gsap from 'gsap'
import { vi } from 'vitest'
import type { BlackjackView, ChaosEventView, HandView, SeatView } from '../../../net/protocol'
import { StubRenderer } from '../../kit/scene/standin'
import type { Beat } from '../../kit/scene/world'
import ownTurn from '../fixtures/own-turn.json'
import fixtures from '../fixtures/views.json'
import { BlackjackScene } from './BlackjackScene'
import { LABEL, type Words } from './labels'
import { TRAY_DENS } from './layout'
import { EVENT, rulesOf, type SeatInfo } from './model'
import { dealerKey, faceDown, JOKER, jokerValueOf, secondPile, STAKE_KEY } from './place'
import { HOUSE_RULES, type PrintLines, printLines } from './print'
import { Stage } from './stage'
import { type CartoucheState, TableController } from './sync'

export type { SeatInfo }
export interface Scenario { about: string; seat: number | null; steps: string[]; views: BlackjackView[] }
export type ScenarioName = keyof typeof fixtures
export const SCENARIOS = fixtures as unknown as Record<ScenarioName, Scenario>
/** The own-turn rules' views (rules version 10). */
export type OwnScenarioName = keyof typeof ownTurn
export const OWN_SCENARIOS = ownTurn as unknown as Record<OwnScenarioName, Scenario>

export const NAMES: SeatInfo[] = [
  { name: 'Davi', style: null }, { name: 'A Rocha', style: 'rock' }, { name: 'Ana', style: null },
  { name: 'Bia', style: null }, { name: 'O Maníaco', style: 'maniac' }, { name: 'O Pescador', style: 'fisher' },
]

const format = (n: number) => new Intl.NumberFormat('pt-BR').format(n)
/** Plain words for the tests: what each says is checkable. */
export const WORDS: Words = {
  print: {
    natural: 'BLACKJACK PAGA 3 PARA 2',
    naturalGala: 'BLACKJACK PAGA 3 PARA 1',
    twoCards: (target) => `${target} EM DUAS PAGA 3 PARA 2`,
    twoCardsGala: (target) => `${target} EM DUAS PAGA 3 PARA 1`,
    noNatural: (target) => `ALVO ${target} · SEM BLACKJACK`,
    limit: (target) => `LIMITE ${target} · SEM BLACKJACK`,
    stands: (n) => `O DEALER PARA EM ${n}`,
    drunkHits: (n) => `O DEALER PEDE ATÉ ${n}`,
    drunkStands: (n) => `O DEALER PARA NO ${n}`,
    extra: {
      gala: ['VITÓRIA PAGA 2 PARA 1', 'VITÓRIA 2 PARA 1'], surrender: ['RENDIÇÃO: METADE DE VOLTA', 'RENDIÇÃO'],
      freeSplit: ['DIVIDE QUAISQUER DUAS · ATÉ 4 MÃOS', 'DIVISÃO LIVRE'], five: ['5 CARTAS SEM ESTOURAR VENCEM', '5 CARTAS VENCEM'],
    },
    box: 'CRUPIÊ',
  },
  house: 'Crupiê',
  bet: (amount) => `bet ${amount}`,
  bust: (total) => `bust ${total}`,
  hands: (totals) => `hands ${totals.join(' ')}`,
  five: (total) => `five ${total}`,
  hand: (n) => `Mão ${n}`,
  handOf: (n, of, total) => `Mão ${n} de ${of} · ${total}`,
  out: 'out',
  myBet: (amount, min) => (min ? `Aposta ${amount} · mín. ${min}` : `Aposta ${amount}`),
  myTotal: (total) => `Você tem ${total}`,
  myOut: 'Fora da mesa',
  format,
  act: (kind, total) => `${kind} ${total}`,
  natural: 'Blackjack',
  dealerStands: (total) => `stands ${total}`,
  result: (delta, chips, blackjack) => `${blackjack ? 'bj ' : ''}${delta > 0 ? '+' : ''}${delta} · ${format(chips)}`,
  plays: (id) => `plays ${id}`,
  card: (id, params) => `${id}${params.target ?? params.threshold ?? ''}`,
  short: (id, params, by = null) => `short ${id}${params.target ?? params.threshold ?? ''}${by ? ` ${by}` : ''}`,
  tiny: (id, params) => [`tiny ${id}${params.target ?? params.threshold ?? ''}`, `line ${id}`],
  next: (id, _params, by, queued) => `next ${id} · ${by ?? '-'} · ${queued}`,
  you: 'you',
  me: 'me',
  calm: ['calm', 'house rules'],
  round: (n, total) => `round ${n}/${total}`,
  ruling: (id, params, left, by) => [`rule ${id}${params.target ?? params.threshold ?? ''}`, `for all, ${by}${id === EVENT.cursed ? `, ${left} left` : ''}`],
  rulingShort: (id, params) => `tiny ${id}${params.target ?? params.threshold ?? ''}`,
  rulings: (by) => `by ${by.join(', ')}`,
  playedBy: (name, id) => `${name} plays ${id}`,
  does: (id) => `does ${id}`,
  falls: (total) => `falls ${total}`,
  myFalls: (total) => `my falls ${total}`,
  newCard: (id) => `new ${id}`,
  marked: (who) => `marked ${who ?? 'me'}`,
  insured: 'insured',
  discarded: (id) => `discarded ${id}`,
  drag: { double: 'Dobrar', split: 'Dividir', either: 'Dividir ou dobrar', surrender: 'Render' },
  draft: (id) => `draft ${id}`,
  toll: (n) => `toll ${n}`,
  peek: 'peek',
  dealerTurn: 'dealer turn',
  turnOf: (name) => `turn ${name}`,
  busted: 'Estourou',
  push: 'Empate',
  doubled: 'Dobrou!',
  plus: (amount) => `+${amount}`,
  both: 'As duas!',
  streak: (n) => `${n} seguidas`,
  fiveStamp: '5 cartas',
  surrender: { act: 'rende', done: (refund) => `rendeu ${refund}`, mine: 'Rendeu', message: (refund) => `msg rendeu ${refund}` },
  live: (e) => JSON.stringify(e),
}

/** A scene on the stand-in renderer, for a phone of this size (390 x 844 by default). */
export function makeScene(o: { size?: readonly [number, number]; reduced?: boolean } = {}): BlackjackScene & { renderer: StubRenderer } {
  const renderer = new StubRenderer()
  const [w, h] = o.size ?? [390, 844]
  const scene = new BlackjackScene({ renderer, words: WORDS, reduced: o.reduced ?? false })
  scene.resize(w, h, 1)
  return scene as BlackjackScene & { renderer: StubRenderer }
}

/** What a seat shows on the table. */
export interface SeatSnapshot {
  seat: number
  /** Each hand's cards, in order. */
  hands: string[][]
  /** The scorched cards, as "hand:index". */
  scorched: string[]
  /** The line under its name ('' for the seat at the foot, which has no tag). */
  plate: string
  token: boolean
  /** Chaos backs engraved on its tag (the seat at the foot: its chaos cards on the felt). */
  chaos: number
  /** Own-turn rules: the cards whose figures its medallion carries (the last one shows). */
  marks: string[]
}
export interface TableSnapshot {
  /** The crupiê's cards: a face, or null for a back. */
  dealer: (string | null)[]
  /** Carta virada: the hole card open with its mint edge, or frosted for my eyes only (null: neither). */
  hole: 'mint' | 'frost' | null
  /** Each joker on the table and the value its index shows: "s2:0:0=7". */
  jokers: string[]
  dealerPlate: string
  seats: SeatSnapshot[]
  print: PrintLines
  glass: boolean
  /** The dial's number while the crupiê's medallion is the dial. */
  dial: string | null
  smoke: boolean
  stake: string | null
  /** My chaos cards: open as a fan, and face up. */
  fan: { open: boolean; faces: boolean }
  /** My chips: the stack in my circle, the second one beside it (a double's, a split's second hand),
   * then the three small circles of a free split's hands 2 to 4. */
  piles: number[]
  /** The plates of my hands (null: none drawn): both of a split, or the waiting ones of three or four. */
  myPlates: (string | null)[]
  /** The values standing in the tray. */
  tray: number[]
  /** The seat the table lights. */
  turn: number | null
  /** What stands on the felt for a card of the foot's (the mirror and the blade: for any, by the older rules). */
  objects: { coupe: boolean; mirror: boolean; blade: boolean }
}

/** The table as the scene draws it now, read back as data. */
export function tableOf(scene: BlackjackScene): TableSnapshot {
  const w = scene.world, t = scene.table!, c = t.layout
  const cards = (prefix: string) => [...w.cards.values()].filter((x) => x.vis && x.key.startsWith(prefix)).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))
  const face = (x: { code: string | null; q: [number, number, number, number] }) => (faceDown(x.q) ? null : x.code)
  const seats = Array.from({ length: w.N }, (_, seat): SeatSnapshot => {
    const place = c.placeOf(seat)
    const hands: string[][] = []
    const scorched: string[] = []
    for (const card of cards(`s${seat}:`)) {
      const [h, k] = card.key.split(':').slice(1).map(Number) as [number, number]
      ;(hands[h] ??= [])[k] = face(card) ?? '?'
      if (card.burn < 0) scorched.push(`${h}:${k}`)
    }
    const chaos = cards('x')
    return {
      seat, hands, scorched,
      plate: place === 0 ? '' : (w.signs[place]?.sub ?? ''),
      token: t.tokens.some((tk) => tk.place === place),
      chaos: place === 0 ? chaos.length : (w.signs[place]?.chaos ?? 0),
      marks: [...(t.marks[place] ?? [])],
    }
  })
  const lit = w.signs.findIndex((sg, i) => i > 0 && i < LABEL.house && sg !== null && sg.on > 0)
  const mine = cards('x')
  const stake = w.cards.get(STAKE_KEY)
  const hc = w.cards.get(dealerKey(1))
  return {
    dealer: cards('d:').map(face),
    hole: !hc?.vis ? null : faceDown(hc.q) ? (hc.burn > 0 ? 'frost' : null) : hc.mint >= 0.9 ? 'mint' : null,
    jokers: cards('s').filter((x) => x.code === JOKER).map((x) => `${x.key}=${jokerValueOf(x.cell)}`),
    dealerPlate: w.signs[LABEL.house]?.sub ?? '',
    seats,
    print: scene.print!.lines,
    glass: t.glass > 0,
    dial: t.dial.on ? t.dial.text : null,
    smoke: t.curse,
    stake: stake?.vis ? face(stake) : null,
    fan: { open: mine.length > 0 && mine.every((x) => x.s > 0.7), faces: mine.length > 0 && mine.every((x) => !faceDown(x.q)) },
    piles: [0, secondPile(w), w.N + 1, w.N + 2, w.N + 3].map((i) => w.piles.bet[i]?.shown ?? 0),
    myPlates: [0, 1, 2, 3].map((h) => { const sg = w.signs[LABEL.myHand + h]; return sg ? `${sg.name} · ${sg.sub}` : null }),
    tray: t.tray.filter((tr) => tr.n > 0).map((tr) => tr.den),
    turn: lit > 0 ? (c.me + lit) % w.N : w.lamp.tz < -1 ? c.me : null,
    objects: { coupe: t.objects.coupe > 0, mirror: t.objects.mirror > 0, blade: t.objects.blade > 0 },
  }
}

/** The table a view asks for, read straight from the view. */
export function expected(view: BlackjackView, seat: number | null): TableSnapshot {
  const me = seat ?? 0
  const you = seat === null ? null : view.you
  // once the match is over its last round has been settled and swept
  if (view.phase === 'over' || view.phase === 'discarding') {
    view = { ...view, dealer: { ...view.dealer, cards: [], hidden: 0, total: null }, seats: view.seats.map((s) => ({ ...s, bet: null, hands: [] })), ...(view.plays ? { plays: [] } : {}) }
  }
  // the own-turn rules: who played what this round; an individual card is its player's alone
  const own = view.plays !== undefined
  const played = (owner: number, id: string) => view.plays?.some((p) => p.owner === owner && p.id === id) ?? false
  const LASTS: string[] = [EVENT.gala, EVENT.free, EVENT.faceUp, EVENT.five, EVENT.joker]
  const free = own ? played(me, EVENT.free) : view.events.active.some((e) => e.id === EVENT.free)
  const active = (id: string) => view.events.active.find((e) => e.id === id)
  const label = (h: HandView) => (h.soft && h.total !== view.target ? `${h.total}/${h.total - 10}` : String(h.total))
  const plate = (s: SeatView): string => {
    if (s.seat === me) return ''
    if (s.eliminated) return 'out'
    const [a, b] = s.hands
    if (!a) return s.bet !== null ? `bet ${format(s.bet)}` : format(s.chips)
    if (b) return `hands ${s.hands.map((h) => h.total).join(' ')}`
    return a.busted ? `bust ${a.total}` : a.surrendered ? `rendeu ${format(a.refund)}` : a.five_card ? `five ${a.total}` : `${label(a)} · ${format(s.chips)}`
  }
  const mine = view.seats[me]!
  const [a, b] = mine.hands
  const d = view.dealer
  // my hand in play: my turn's, else the first not yet done, else the last
  const open1 = mine.hands.findIndex((h) => !h.stood && !h.busted && !h.surrendered)
  const playing = view.turn?.seat === me ? view.turn.hand : open1 >= 0 ? open1 : mine.hands.length - 1
  const handPlate = (h: HandView, i: number) => `Mão ${i + 1} · ${h.busted ? `bust ${h.total}` : h.five_card ? `five ${h.total}` : label(h)}`
  const myPlates = mine.hands.length === 2 ? [handPlate(a!, 0), handPlate(b!, 1), null, null]
    : [0, 1, 2, 3].map((i) => (mine.hands.length > 2 && i !== playing && mine.hands[i] ? handPlate(mine.hands[i]!, i) : null))
  const bare = (h: HandView | undefined) => (!h || h.busted || h.surrendered ? 0 : h.bet)
  // a busted hand's chips went to the house at the bust (spec §5.7); once the match is over the last round is
  // settled. Under the Divisão livre each hand after the first has its small circle.
  const piles = view.phase === 'over' || view.phase === 'discarding' ? [0, 0, 0, 0, 0]
    : !a ? [mine.bet ?? 0, 0, 0, 0, 0]
    : b && free ? [bare(a), 0, bare(b), bare(mine.hands[2]), bare(mine.hands[3])]
    : b ? [bare(a), bare(b), 0, 0, 0]
    : a.busted || a.surrendered ? [0, 0, 0, 0, 0] : a.doubled ? [a.bet / 2, a.bet / 2, 0, 0, 0] : [a.bet, 0, 0, 0, 0]
  const drunk = active(EVENT.drunk)?.params.variant as 'hit_to_18' | 'stand_on_15' | undefined
  const chaos = you?.chaos_hand ?? []
  const open = (view.phase === 'betting' && !mine.hands.length && !mine.eliminated) || view.phase === 'discarding'
  // Carta virada for my eyes only: the hole card lies face down, frosted
  const shown = view.phase === 'playing' && d.cards.length >= 2 ? d.hole_shown : null
  return {
    dealer: [...d.cards, ...Array.from({ length: d.hidden }, () => null)].map((x, k) => (k === 1 && shown === 'you' ? null : x)),
    hole: shown === 'all' ? 'mint' : shown === 'you' ? 'frost' : null,
    jokers: view.seats.flatMap((s) => s.hands.flatMap((h, hi) => {
      if (h.surrendered) return []
      let j = 0
      return h.cards.flatMap((x, k) => (x === '**' ? [`s${s.seat}:${hi}:${k}=${h.joker_values[j++] ?? 11}`] : []))
    })).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
    dealerPlate: !d.cards.length || d.total === null ? '' : d.hidden === 0 && d.total > view.target ? `bust ${d.total}` : String(d.total),
    seats: view.seats.map((s): SeatSnapshot => ({
      seat: s.seat,
      // a surrendered hand's cards went to the crupiê
      hands: s.hands.filter((h) => !h.surrendered).map((h) => [...h.cards]),
      scorched: s.hands.flatMap((h, hi) => (h.cursed_at === null ? [] : [`${hi}:${h.cursed_at}`])),
      plate: plate(s),
      token: !s.eliminated && s.insurance_uses > 0,
      chaos: s.eliminated ? 0 : s.seat === me ? chaos.length : s.chaos_hand_size,
      marks: s.seat === me ? [] : (view.plays ?? []).filter((p) => p.owner === s.seat && LASTS.includes(p.id) && (p.id !== EVENT.joker || s.hands.some((h) => h.jokers_due))).map((p) => p.id),
    })),
    print: printLines(view.target, view.dealer_threshold, drunk ?? null, own ? HOUSE_RULES : rulesOf(view, me), WORDS.print, own),
    glass: Boolean(active(EVENT.drunk)),
    dial: active(EVENT.moving) ? String(view.target) : null,
    smoke: Boolean(active(EVENT.cursed)),
    // once the match is over the Draft's card has gone to whoever took it
    stake: view.phase === 'over' || view.phase === 'discarding' ? null : view.draft.stake,
    // under the own-turn rules my cards always lie face up, at a size to read
    fan: { open: chaos.length > 0 && (own || open), faces: chaos.length > 0 && (own || view.phase === 'discarding') },
    piles,
    myPlates: view.phase === 'over' || view.phase === 'discarding' ? [null, null, null, null] : myPlates,
    tray: view.phase === 'betting' && you?.legal.includes('bet') ? TRAY_DENS.filter((den) => mine.chips >= den) : [],
    turn: view.phase === 'playing' && view.turn ? view.turn.seat : null,
    objects: {
      coupe: own && mine.hands.some((h) => (h.gala ?? 1) > 1),
      mirror: own ? played(me, EVENT.faceUp) : Boolean(active(EVENT.faceUp)), blade: free,
    },
  }
}

/* ---------- a hand-built view, for the tables no fixture has ---------- */
export function hand(cards: string[], total: number, o: Partial<HandView> = {}): HandView {
  return { cards, bet: 50, total, soft: false, doubled: false, stood: false, busted: false, cursed: false, cursed_at: null, bust_pending: false, surrendered: false, refund: 0, joker_values: [], five_card: false, ...o }
}

export interface TableSpec {
  seats?: number
  me?: number
  phase?: BlackjackView['phase']
  hands?: Record<number, HandView[]>
  bets?: (number | null)[]
  chips?: number[]
  dealer?: string[]
  hidden?: number
  target?: number
  threshold?: number
  active?: ChaosEventView[]
  pending?: ChaosEventView[]
  /** My chaos hand, and how many cards each other seat holds. */
  chaos?: string[]
  chaosCounts?: number[]
  stake?: string | null
  insurance?: number[]
  turn?: { seat: number; hand: number } | null
}

/** A view of a table as a test describes it (a round in play unless it says otherwise). The totals
 * are the test's own: nothing here evaluates a hand. */
export function tableView(o: TableSpec): BlackjackView {
  const n = o.seats ?? 6, me = o.me ?? 2, phase = o.phase ?? 'playing'
  const seats = Array.from({ length: n }, (_, seat): SeatView => ({
    seat, chips: o.chips?.[seat] ?? 1000, eliminated: false, bet: o.bets?.[seat] ?? (phase === 'playing' ? 50 : null),
    hands: o.hands?.[seat] ?? [], insurance_uses: o.insurance?.[seat] ?? 0,
    chaos_hand_size: seat === me ? (o.chaos?.length ?? 0) : (o.chaosCounts?.[seat] ?? 0), chaos_hand: null, pending_discard: false,
  }))
  const dealer = o.dealer ?? []
  return {
    game: 'blackjack', phase, round: 3, total_rounds: 10, target: o.target ?? 21, dealer_threshold: o.threshold ?? 17, min_bet: 10,
    dealer: { cards: dealer, hidden: o.hidden ?? 0, total: dealer.length ? 10 : null, peeked: false, hole_shown: null },
    seats, turn: phase === 'playing' ? (o.turn ?? null) : null,
    events: { active: o.active ?? [], pending: o.pending ?? [] },
    draft: { enabled: o.stake !== undefined, stake: o.stake ?? null },
    shoe_remaining: 200, last_round: null,
    you: { seat: me, chaos_hand: o.chaos ?? [], legal: phase === 'betting' ? ['bet'] : phase === 'discarding' ? ['discard_card'] : [], playable_cards: [], bet_limits: { min: 10, max: seats[me]!.chips }, card_choices: [] },
  }
}

/* ---------- a whole table: the scene, the stage and the controller ---------- */
export interface Table {
  scene: BlackjackScene & { renderer: StubRenderer }
  stage: Stage
  ctl: TableController
  staging: boolean[]
  live: string[]
  balances: [number, number][]
  /** How long each balance run takes, in ms. */
  balanceMs: number[]
  /** Each "+N" or "−N" beside my balance. */
  gains: number[]
  /** The steps of my ladder and of the match's end, in order. */
  ladderLog: Beat[]
  cartouches: CartoucheState[]
  pills: (string | null)[]
  /** Every moment staged, in order (the world's trace). */
  beats: Beat[]
  /** Finishes every timeline, flight and timer until the table is idle. */
  playAll(): Promise<void>
  /** Each view applied and played to its end in turn (`each` after each one). */
  feed(views: BlackjackView[], each?: (i: number) => void): Promise<void>
  /** Real time passing: the timers, the timelines and the world move on together by `sec`. */
  tick(sec: number): Promise<void>
}

const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }

/** A table on the stand-in renderer for a seat (null: a spectator), with plain words. The cartouche
 * lies across the top of the screen. */
export function makeTable(o: { seat?: number | null; reduced?: boolean; size?: readonly [number, number]; names?: SeatInfo[] } = {}): Table {
  const scene = makeScene({ ...(o.size ? { size: o.size } : {}), reduced: o.reduced ?? false })
  const stage = new Stage(scene)
  const staging: boolean[] = [], live: string[] = [], balances: [number, number][] = [], cartouches: CartoucheState[] = [], pills: (string | null)[] = [], beats: Beat[] = []
  const balanceMs: number[] = [], gains: number[] = [], ladderLog: Beat[] = []
  scene.world.trace = beats
  stage.ladderLog = ladderLog
  const ctl = new TableController({
    scene, stage, seat: o.seat === undefined ? 2 : o.seat, seats: () => o.names ?? NAMES,
    staging: (b) => staging.push(b),
    onBalance: (a, b, ms) => { balances.push([a, b]); balanceMs.push(ms) },
    onGain: (v) => gains.push(v),
    onLive: (text) => live.push(text),
    onCartouche: (c) => cartouches.push(c),
    onPill: (text) => pills.push(text),
    cartoucheRect: () => new DOMRect(40, 8, 250, 54),
  })
  let clock = gsap.globalTimeline.rawTime()
  const playAll = async () => {
    for (let i = 0; i < 600; i++) {
      await flush()
      const kids = gsap.globalTimeline.getChildren(false, true, true)
      for (const k of kids) k.progress(1)
      scene.step(10)
      vi.runOnlyPendingTimers()
      await flush()
      if (!ctl.busy && !kids.length && !scene.world.flyers.length) break
    }
  }
  const tick = async (sec: number) => {
    const dt = 1 / 60
    for (let t = 0; t < sec - 1e-9; t += dt) {
      vi.advanceTimersByTime(1000 * dt)
      clock += dt
      gsap.updateRoot(clock)
      scene.step(dt)
      await flush()
    }
  }
  return {
    scene, stage, ctl, staging, live, balances, balanceMs, gains, ladderLog, cartouches, pills, beats, playAll, tick,
    async feed(views, each) {
      for (const [i, v] of views.entries()) { ctl.apply(v, {}); await playAll(); each?.(i) }
    },
  }
}

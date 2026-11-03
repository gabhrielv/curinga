/** The server's views, told on the table. Each new view is compared with the last one: the actions
 * since (its history), the chaos cards played (in the order they were played among the actions), the
 * streets dealt; a hand that ended (detectPoker's finished hands): its last action, the run-out, the
 * showdown, the pots, the eliminations; then the new hand: the button, the blinds, the deal. After
 * each view the table is made to match it exactly. Views that arrive during a staging wait their
 * turn; a backlog is snapped; my turn never waits more than 1.5 s behind a staging. The table never
 * decides a rule: every result comes from the server. */

import type { PokerView } from '../../../net/protocol'
import { detectPoker } from '../../../rewards/pokerDetect'
import { chaosEnd, dealExtra, invertBoard, reveal, spyOn, wildReveal } from './chaos'
import { modelOf } from './model'
import type { PokerScene } from './PokerScene'
import type { Stage } from './stage'
import { placeOfSeat } from './world'

/** A decision's whole time, in seconds (the server's turn clock). */
export const TURN_SECONDS = 30
/** My turn never waits longer than this behind a staging. */
export const MY_TURN_WAIT_MS = 1500

export interface ControllerOpts {
  scene: PokerScene
  stage: Stage
  /** The seats' names, by seat. */
  names(): string[]
  /** True while a staging plays (the room's victory screen waits for it). */
  staging(busy: boolean): void
  /** My balance runs from one sum to another over ms (a pot coming to me). */
  onBalance(from: number, to: number, ms: number): void
  /** Says a moment once for screen readers. */
  onLive(text: string): void
  /** Epoch ms now (the deadlines are epoch ms). */
  now?: () => number
}

interface Step { view: PokerView; deadlines: Record<string, number> }

const STREET_SIZE: Record<string, number> = { preflop: 0, flop: 3, turn: 4, river: 5 }

export class TableController {
  private readonly o: ControllerOpts
  private readonly s: PokerScene
  private readonly st: Stage
  private prev: PokerView | null = null
  private deadlines: Record<string, number> = {}
  private readonly queue: Step[] = []
  private running = false
  private paused = false
  private resume: (() => void) | null = null
  private hurryTimer: ReturnType<typeof setTimeout> | null = null
  private turnKey = ''
  private disposed = false

  constructor(o: ControllerOpts) {
    this.o = o
    this.s = o.scene
    this.st = o.stage
  }

  /** A new view from the server, with each seat's deadline (epoch ms). */
  apply(view: PokerView, deadlines: Record<string, number>): void {
    this.queue.push({ view, deadlines })
    // my decision waits behind a staging: what plays before it lands at once after 1.5 s, and a
    // backlog in front of it plays four times as fast
    if (this.asksMe(view)) this.hurry(this.queue.length > 1)
    void this.pump()
  }

  /** The last view told (what the table shows). */
  get view(): PokerView | null { return this.prev }

  /** A staging plays, or views wait their turn. */
  get busy(): boolean { return this.running || this.queue.length > 0 }

  /** The table waits on my decision now (nothing left to tell before it). */
  get myDecision(): boolean { return !this.busy && this.prev !== null && this.asksMe(this.prev) }

  /** A tap on the table while the decision is not mine: whatever plays lands at once. */
  skip(): void {
    if (!this.busy || this.myDecision) return
    this.st.skip()
  }

  /** The match paused at this epoch ms (null: playing): the hourglass and every timeline stand still. */
  setPaused(at: number | null): void {
    const on = at !== null
    if (on === this.paused) return
    this.paused = on
    this.st.pause(on)
    if (!on) { const r = this.resume; this.resume = null; r?.() }
  }

  dispose(): void {
    this.disposed = true
    if (this.hurryTimer) clearTimeout(this.hurryTimer)
    this.st.kill()
  }

  private asksMe(v: PokerView): boolean {
    const me = v.you?.seat
    if (me === undefined || v.phase === 'over') return false
    return v.to_act === me || v.seats[me]?.choosing === true
  }

  private hurry(backlog: boolean): void {
    if (backlog) this.st.speedK = 4
    if (this.hurryTimer) return
    this.hurryTimer = setTimeout(() => {
      this.hurryTimer = null
      if (this.busy) this.st.skip()
    }, MY_TURN_WAIT_MS)
  }

  private async pump(): Promise<void> {
    if (this.running || this.disposed) return
    this.running = true
    this.o.staging(true)
    try {
      while (this.queue.length && !this.disposed) {
        if (this.paused) await new Promise<void>((r) => { this.resume = r })
        // a backlog (a slow tab, a reconnection) is snapped to the newest view
        if (!this.prev || this.queue.length > 2) {
          const last = this.queue.splice(0).pop()!
          this.snap(last)
          continue
        }
        const step = this.queue.shift()!
        try {
          await this.tell(this.prev, step.view)
        } catch {
          // a staging that went wrong never leaves the table wrong: the view is placed as it is
        }
        // a skip in progress: what is still flying lands now
        for (let i = 0; this.st.fast && this.st.busy && i < 20; i++) this.st.skip()
        this.reconcile(step)
      }
    } finally {
      this.running = false
      this.st.speedK = 1
      this.st.release()
      if (this.hurryTimer) { clearTimeout(this.hurryTimer); this.hurryTimer = null }
      if (!this.disposed) this.o.staging(false)
    }
  }

  /** The table placed straight from a view (no staging), and the newest result said. */
  private snap(step: Step): void {
    const v = step.view
    const last = v.last_hand
    if (this.prev && last && last.hand !== this.prev.last_hand?.hand) this.sayWon(last)
    this.s.snap(v, this.o.names())
    this.prev = v
    this.deadlines = step.deadlines
    this.turnKey = ''
    this.turn()
  }

  /** The table made to match the view exactly, keeping what the staging left on the plates this hand. */
  private reconcile(step: Step): void {
    const w = this.s.world
    const prev = this.prev
    const sameHand = prev?.hand === step.view.hand
    const says = w.signs.map((sg) => sg?.say ?? null)
    const lamp = { x: w.lamp.x, z: w.lamp.z, i: w.lamp.i }
    const hg = { ...w.hg }
    this.s.placeModel(modelOf(step.view, this.o.names()))
    // the lamp keeps easing to its target; the hourglass keeps its sand
    Object.assign(w.lamp, lamp)
    Object.assign(w.hg, { level: hg.level, q: hg.q, warn: hg.warn, ...(hg.c && w.hg.c ? { c: hg.c } : {}) })
    if (sameHand) w.signs.forEach((sg, p) => { if (sg && says[p]) sg.say = says[p]! })
    this.s.drawLabels()
    this.prev = step.view
    this.deadlines = step.deadlines
    this.turn()
  }

  /** The lamp, the plate and the hourglass for whoever decides now, with the server's time left. */
  private turn(): void {
    const v = this.prev
    if (!v) return
    const chooser = v.seats.find((x) => x.choosing)?.seat ?? null
    const decider = v.phase === 'over' ? null : (v.to_act ?? chooser)
    const deadline = decider === null ? null : this.deadlines[String(decider)] ?? null
    const key = `${v.hand}|${decider}|${deadline}`
    if (key === this.turnKey) return
    this.turnKey = key
    const place = decider === null ? null : placeOfSeat(this.s.world, decider)
    const now = this.o.now?.() ?? Date.now()
    const left = deadline === null ? TURN_SECONDS : Math.max(0, (deadline - now) / 1000)
    this.st.turn(place, left)
    if (place !== null) this.s.world.hg.level = Math.min(1, left / TURN_SECONDS)
  }

  private place(seat: number): number { return placeOfSeat(this.s.world, seat) }

  private sayWon(last: NonNullable<PokerView['last_hand']>): void {
    const winners = [...new Set(last.pots.flatMap((p) => p.winners))]
    const amount = last.pots.reduce((t, p) => t + p.amount, 0)
    const mine = last.shown.find((s) => winners.includes(s.seat))
    this.o.onLive(this.st.words.live({ kind: 'won', seats: winners, amount, rank: mine?.rank ?? null }))
  }

  /* ---------------------------------------------------------------- telling a view */
  private async tell(prev: PokerView, next: PokerView): Promise<void> {
    const me = next.you?.seat ?? null
    const hands = detectPoker(prev, next, me).filter((e) => e.kind === 'hand')
    if (hands.length > 1 || (next.hand !== prev.hand && hands.length === 0)) {
      // two hands ended in one view (or one we cannot tell): the newest is said, the table snapped
      this.snap({ view: next, deadlines: this.deadlines })
      return
    }
    const ended = hands[0]
    if (ended && ended.kind === 'hand') {
      await this.tellEnd(prev, next, ended.last, ended.dealt)
      if (next.phase !== 'over') await this.tellNewHand(next)
      return
    }
    await this.tellHand(prev, next)
  }

  /** Within one hand: the actions and the chaos cards in the order they came, the streets dealt. */
  private async tellHand(prev: PokerView, next: PokerView): Promise<void> {
    const w = this.s.world
    const me = next.you?.seat ?? null
    const fresh = next.history.slice(prev.history.length)
    const plays = next.events.active.slice(prev.events.active.length)
    const bets = prev.seats.map((x) => x.bet)
    let street = prev.street
    let dealt = prev.board.length
    let pot = prev.pot
    let max = Math.max(0, ...bets)
    const revealed = new Set<number>()
    const playAt = async (at: number) => {
      for (const [i, play] of plays.entries()) {
        if (play.at !== at || revealed.has(i)) continue
        revealed.add(i)
        await this.tellPlay(prev, next, play.id, play.owner ?? null, prev.events.active.length + i, dealt)
      }
    }
    for (const [i, h] of fresh.entries()) {
      await playAt(prev.history.length + i)
      if (h.street !== street) {
        // the round closed: the next street's cards come first
        const n = STREET_SIZE[h.street] ?? dealt
        if (n > dealt) await this.st.street(next.board.slice(dealt, n), dealt, next.inverted, false)
        dealt = Math.max(dealt, n)
        street = h.street
        bets.fill(0)
        max = 0
      }
      const put = Math.max(0, h.amount - (bets[h.seat] ?? 0))
      const opening = max === 0
      if (h.kind !== 'fold' && h.kind !== 'check') { bets[h.seat] = h.amount; max = Math.max(max, h.amount); pot += put }
      const place = this.place(h.seat)
      const cards = [...w.cards.values()].filter((c) => c.vis && c.key.startsWith(`s${h.seat}:`))
      await this.st.act(place, { kind: h.kind, put, to: h.amount, allIn: h.kind === 'all_in', timedOut: h.timed_out, potNow: pot, bb: next.blinds.big, cards, opening })
      this.o.onLive(this.st.words.live({ kind: 'act', seat: h.seat, action: h.kind, amount: h.amount }))
    }
    await playAt(next.history.length)
    for (const [i, play] of plays.entries()) if (!revealed.has(i)) await this.tellPlay(prev, next, play.id, play.owner ?? null, prev.events.active.length + i, dealt)
    if (next.board.length > dealt) {
      await this.st.street(next.board.slice(dealt), dealt, next.inverted, false)
      dealt = next.board.length
    }
    // a Coringa chosen later (at the flop, or played before it): the card is marked when its owner chooses
    for (const s of next.seats) {
      const before = prev.seats[s.seat]?.wild ?? null
      if (s.wild && s.wild !== before && !plays.some((p) => p.owner === s.seat && p.id === 'poker.wild_card' && next.board.includes(s.wild!))) {
        await wildReveal(this.st, next.board.indexOf(s.wild), s.seat === me, this.place(s.seat), s.wild)
      }
    }
  }

  /** A chaos card played: it lands in the fan, then acts. */
  private async tellPlay(prev: PokerView, next: PokerView, id: string, owner: number | null, slot: number, dealt: number): Promise<void> {
    const me = next.you?.seat ?? null
    const place = owner === null ? null : this.place(owner)
    await reveal(this.st, id, place, slot)
    this.o.onLive(this.st.words.live({ kind: 'chaos', card: id, by: owner ?? -1 }))
    if (owner === null) return
    if (id === 'poker.inverted_hand') await invertBoard(this.st, dealt)
    else if (id === 'poker.wild_card') {
      const wild = next.seats[owner]?.wild
      if (wild && next.board.includes(wild)) await wildReveal(this.st, next.board.indexOf(wild), owner === me, place, wild)
    } else if (id === 'poker.three_cards') {
      const seat = next.seats[owner]
      if (seat && seat.cards === 3) {
        const faces = owner === me ? [...(next.you?.hole ?? [])] : [null, null, null]
        await dealExtra(this.st, place!, owner, faces, owner === me)
      }
    } else if (id === 'poker.spy_card') {
      const mark = next.spies.find((x) => x.spy === owner && !prev.spies.some((y) => y.spy === owner))
      if (mark) {
        const mine = owner === me
        const spied = mine ? next.you?.spied ?? null : null
        await spyOn(this.st, this.place(mark.target), mark.target, spied?.index ?? 0, next.seats[mark.target]?.cards ?? 2, spied?.card ?? null)
        this.o.onLive(this.st.words.live({ kind: 'spy', spy: owner, target: mark.target }))
      }
    }
  }

  /** A hand that ended: its last action, the run-out, the showdown, the pots, the eliminations. */
  private async tellEnd(prev: PokerView, next: PokerView, last: NonNullable<PokerView['last_hand']>, dealt: number): Promise<void> {
    const w = this.s.world
    const me = next.you?.seat ?? prev.you?.seat ?? null
    const sameHand = prev.hand === last.hand
    // the hand's last action is in no history: the seat that was to act made it
    const actor = sameHand ? prev.to_act : null
    if (actor !== null) {
      const s = prev.seats[actor]!
      const place = this.place(actor)
      const cards = [...w.cards.values()].filter((c) => c.vis && c.key.startsWith(`s${actor}:`))
      if (last.shown.length === 0) await this.st.act(place, { kind: 'fold', put: 0, to: 0, allIn: false, timedOut: false, potNow: prev.pot, bb: prev.blinds.big, cards, opening: false })
      else {
        const owe = Math.max(0, Math.min(prev.current_bet - s.bet, s.chips))
        const allIn = owe > 0 && owe >= s.chips
        await this.st.act(place, { kind: owe > 0 ? (allIn ? 'all_in' : 'call') : 'check', put: owe, to: s.bet + owe, allIn, timedOut: false, potNow: prev.pot, bb: prev.blinds.big, cards, opening: false })
      }
    }
    // the rest of the board runs out card by card (an all-in)
    if (last.board.length > dealt) {
      const groups: { codes: string[]; start: number }[] = []
      let k = dealt
      for (const n of [3, 4, 5]) { if (n > k && n <= last.board.length) { groups.push({ codes: last.board.slice(k, n), start: k }); k = n } }
      await this.st.runout(groups, last.inverted)
    } else await this.st.gather()
    // the showdown: the hands open one by one
    if (last.shown.length) {
      const hands = last.shown.map((h) => ({ place: this.place(h.seat), seat: h.seat, cards: h.cards }))
      await this.st.showdown(hands, me !== null && last.shown.some((h) => h.seat === me))
      for (const h of last.shown) if (h.seat !== me) this.st.handLabel(this.place(h.seat), this.st.words.hand(h.rank))
    }
    // the pots, each to its winners; my balance rolls once, with the first pot that comes to me
    let rolled = false
    for (const pot of last.pots) {
      for (const [i, seat] of pot.winners.entries()) {
        const share = pot.shares[i] ?? 0
        if (seat === me) {
          if (!rolled) {
            rolled = true
            const now = next.seats[me]!
            const after = now.chips + (next.hand === last.hand ? 0 : now.bet)
            this.o.onBalance(after - (last.deltas[me] ?? 0), after, 900)
          }
          await this.st.potToMe(share)
        } else await this.st.otherWins(this.place(seat), share)
      }
    }
    this.sayWon(last)
    for (const seat of last.eliminated) await this.st.eliminate(this.place(seat))
    chaosEnd(this.st)
  }

  /** The new hand: the cards back to the box, the button, the blinds, the deal, any actions already taken. */
  private async tellNewHand(next: PokerView): Promise<void> {
    const w = this.s.world
    const me = next.you?.seat ?? null
    const model = modelOf(next, this.o.names())
    await this.st.newHand(next.button === null ? null : this.place(next.button), model.seats.map((s) => (s.eliminated ? 1 : 0)))
    const blinds = next.history.filter((h) => h.kind === 'small_blind' || h.kind === 'big_blind')
    for (const h of blinds) await this.st.postBlind(this.place(h.seat), h.amount, h.kind === 'small_blind' ? 'sb' : 'bb')
    // the deal: from the small blind round the table
    const first = next.small_blind ?? next.button ?? 0
    const order = model.seats.filter((s) => s.cards.length).sort((a, b) => ((a.seat - first + model.n) % model.n) - ((b.seat - first + model.n) % model.n))
    await this.st.deal(order.map((s) => ({ place: s.place, seat: s.seat, cards: s.cards, mine: s.seat === me })))
    w.wildOf = model.seats.map(() => null)
    // actions already taken in the new hand (a bot before me), as one view told them
    const rest = next.history.filter((h) => h.kind !== 'small_blind' && h.kind !== 'big_blind')
    if (rest.length) {
      const base: PokerView = { ...next, history: next.history.filter((h) => h.kind === 'small_blind' || h.kind === 'big_blind'), seats: next.seats.map((s) => ({ ...s, bet: blinds.find((b) => b.seat === s.seat)?.amount ?? 0 })) }
      await this.tellHand(base, next)
    }
  }
}

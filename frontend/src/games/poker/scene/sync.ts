/** The server's views, told on the table. Each new view is compared with the last one: the actions
 * since (its history), the chaos cards played (in the order they were played among the actions), the
 * streets dealt; a hand that ended (detectPoker's finished hands): its last action, the run-out, the
 * showdown, the pots, the eliminations; then the new hand: the button, the blinds, the deal. After
 * each view the table is made to match it exactly. Views that arrive during a staging wait their
 * turn; a backlog is snapped; my turn never waits more than 1.5 s behind a staging. The table never
 * decides a rule: every result comes from the server. */

import type { HandRank, LastHand, PokerChaosPlay, PokerView } from '../../../net/protocol'
import { detectPoker, type PokerRewardEvent } from '../../../rewards/pokerDetect'
import { defeat, victory } from './ceremony'
import { burnNext, chaosEnd, dealChaos, dealExtra, gagOff, gagTie, invertBoard, netPay, peekAt, pickGlow, reveal, spyOn, standObject, stepUp, swapCards, wildReveal, xrayPeek } from './chaos'
import { handName, ladder } from './ladder'
import { hasPicked, modelOf, STREET_SIZE, wildsOf } from './model'
import type { PokerScene } from './PokerScene'
import type { Stage } from './stage'
import { playedId } from '../../kit/cardId'
import { placeOfSeat } from '../../kit/scene/world'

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
  /** My balance runs from one sum to another over ms: a pot I won, or an uncalled bet coming back. */
  onBalance(from: number, to: number, ms: number, kind: 'win' | 'back'): void
  /** The view the table now shows (the HUD follows it, not the newest view, which may be hands ahead). */
  told?(view: PokerView): void
  /** My hand's name at the result (spec §7.11: only then), and null when the next hand is dealt. */
  onResult?(rank: HandRank | null): void
  /** What my Rede gave back at the showdown, and null once the table shows the next hand. */
  onRefund?(amount: number | null): void
  /** Says a moment once for screen readers. */
  onLive(text: string): void
  /** Epoch ms now (the deadlines are epoch ms). */
  now?: () => number
}

interface Step { view: PokerView; deadlines: Record<string, number> }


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
  private wonInARow = 0
  /** The end of a hand I played to the end is playing: the cap on my turn waits for it. */
  private holding = false
  private hurryLater = false
  private resultShown = false
  /** The hand whose Rede paid me (the pill stays solid mint until the table shows another hand). */
  private refundHand: number | null = null
  private glowing: string[] = []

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

  /** Hands I won in a row (a hand I put nothing into leaves it as it is). */
  get streak(): number { return this.wonInARow }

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
    return v.to_act === me
  }

  private hurry(backlog: boolean): void {
    if (backlog) this.st.speedK = 4
    if (this.hurryTimer) return
    this.hurryTimer = setTimeout(() => {
      this.hurryTimer = null
      if (!this.busy) return
      // the end of a hand I played to the end (my showdown, my win) plays in full; what comes after lands at once
      if (this.holding) this.hurryLater = true
      else this.st.skip()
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
    // my streak counts every hand it skips; a first view counts the hands it carries, so a reload keeps it
    const me = v.you?.seat ?? null
    if (me !== null) {
      const told = this.prev ? detectPoker(this.prev, v, me).flatMap((e) => (e.kind === 'hand' ? [e.last] : [])) : v.recent_hands.length ? v.recent_hands : v.last_hand ? [v.last_hand] : []
      for (const h of told) this.count(takeOf(h, me), h.deltas[me] ?? 0)
    }
    this.s.snap(v, this.o.names())
    this.wildPlates(v)
    this.s.drawLabels()
    this.prev = v
    this.deadlines = step.deadlines
    this.turnKey = ''
    this.turn()
    if (this.resultShown) { this.resultShown = false; this.o.onResult?.(null) }
    this.refundDone(v)
    this.o.told?.(v)
  }

  /** The table made to match the view exactly, keeping what the staging left on the plates this hand. */
  private reconcile(step: Step): void {
    const w = this.s.world
    const prev = this.prev
    const sameHand = prev?.hand === step.view.hand
    const says = w.signs.map((sg) => sg?.say ?? null)
    // the lamp keeps easing to its target (once the match is over, the ceremony's light stays); the hourglass keeps its sand
    const lamp = { x: w.lamp.x, z: w.lamp.z, i: w.lamp.i, ...(step.view.phase === 'over' ? { ti: w.lamp.ti } : {}) }
    const hg = { ...w.hg }
    this.s.placeModel(modelOf(step.view, this.o.names()))
    Object.assign(w.lamp, lamp)
    Object.assign(w.hg, { level: hg.level, q: hg.q, warn: hg.warn, ...(hg.c && w.hg.c ? { c: hg.c } : {}) })
    if (sameHand) w.signs.forEach((sg, p) => { if (sg && says[p]) sg.say = says[p]! })
    this.wildPlates(step.view)
    this.s.drawLabels()
    this.prev = step.view
    this.deadlines = step.deadlines
    this.turn()
    this.refundDone(step.view)
    this.o.told?.(step.view)
  }

  /** My Rede's pill leaves once the table shows another hand (said with that hand's view, so it never
   * flashes what the net would have given). */
  private refundDone(v: PokerView): void {
    if (this.refundHand !== null && v.hand !== this.refundHand) { this.refundHand = null; this.o.onRefund?.(null) }
  }

  /** Each other seat's Coringa stays on its plate for the hand ("Curinga 7♦"), under the moments' words. */
  private wildPlates(v: PokerView): void {
    const w = this.s.world
    for (const s of v.seats) {
      const wilds = wildsOf(s)
      if (s.seat === v.you?.seat || !wilds.length || s.folded || s.eliminated) continue
      const sg = w.signs[placeOfSeat(w, s.seat)]
      if (sg) sg.rest = this.st.words.wildOn(...wilds)
    }
  }

  /** The options of the choice I am making light in mint on the table (none: the choice closed). */
  glow(keys: string[]): void {
    pickGlow(this.st, this.glowing.filter((k) => !keys.includes(k)), false)
    pickGlow(this.st, keys.filter((k) => !this.glowing.includes(k)), true)
    this.glowing = keys
  }

  /** The lamp, the plate and the hourglass for whoever decides now, with the server's time left. */
  private turn(): void {
    const v = this.prev
    if (!v) return
    const decider = v.phase === 'over' ? null : v.to_act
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
    this.o.onLive(this.st.words.live({ kind: 'won', seats: winners, amount, rank: mine ? handName(mine) : null }))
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
      await this.tellEnd(prev, next, ended)
      if (next.phase !== 'over') await this.tellNewHand(prev, next)
      return
    }
    await this.tellHand(prev, next)
  }

  /** Within one hand: the actions and the chaos cards in the order they came, the streets dealt. */
  private async tellHand(prev: PokerView, next: PokerView): Promise<void> {
    const w = this.s.world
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
        await this.tellPlay(prev, next, play, prev.events.active.length + i, dealt)
      }
    }
    await this.tellPicks(prev, next)
    for (const [i, h] of fresh.entries()) {
      await playAt(prev.history.length + i)
      if (h.street !== street) {
        // the round closed: the Mordaça's ribbon slips off (a Mordaça+'s holds the hand), the next street's cards come
        if (!next.cap?.hand) await gagOff(this.st)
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
    for (const [i, play] of plays.entries()) if (!revealed.has(i)) await this.tellPlay(prev, next, play, prev.events.active.length + i, dealt)
    if (!next.cap) await gagOff(this.st)
    if (next.board.length > dealt) {
      await this.st.street(next.board.slice(dealt), dealt, next.inverted, false)
      dealt = next.board.length
    }
    await this.tellDealt(prev, next, plays.map((play) => play.owner ?? null))
  }

  /** The chaos cards that came since the last view: one I kept of the house's, one a boss got for my ask,
   * a new hand's. `spent`: who played one meanwhile. */
  private async tellDealt(prev: PokerView, next: PokerView, spent: (number | null)[]): Promise<void> {
    const me = next.you?.seat ?? null
    const held = (v: PokerView, seat: number) => (seat === me ? v.you?.chaos_hand.length ?? 0 : v.seats[seat]!.chaos_hand_size)
    const deals = next.seats.flatMap(({ seat, eliminated }) => {
      const now = held(next, seat), fresh = now - held(prev, seat) + spent.filter((by) => by === seat).length
      if (eliminated || fresh <= 0) return []
      const faces = seat === me ? next.you!.chaos_hand.slice(-fresh) : Array<null>(fresh).fill(null)
      return [{ place: this.place(seat), from: now - fresh, faces, mine: seat === me }]
    })
    if (deals.length) await dealChaos(this.st, deals)
  }

  /** A chaos card played: it lands in the fan, then acts. */
  private async tellPlay(prev: PokerView, next: PokerView, play: PokerChaosPlay, slot: number, dealt: number): Promise<void> {
    const { id, upgraded } = play, owner = play.owner ?? null, card = playedId(play)
    const me = next.you?.seat ?? null
    const place = owner === null ? null : this.place(owner)
    await reveal(this.st, card, place, slot)
    this.o.onLive(this.st.words.live({ kind: 'chaos', card, by: owner ?? -1 }))
    if (owner === null) return
    if (id === 'poker.inverted_hand') await invertBoard(this.st, dealt)
    else if (id === 'poker.wild_card') {
      const wilds = wildsOf(next.seats[owner]!).filter((code) => next.board.includes(code))
      if (wilds.length) await wildReveal(this.st, wilds.map((code) => next.board.indexOf(code)), owner === me, place, wilds)
    } else if (id === 'poker.three_cards') {
      const pick = owner === me ? next.you?.pick ?? [] : []
      // a Três cartas+: mine come half out of the box for me to choose; whoever chose already took one
      if (pick.length) await xrayPeek(this.st, pick, true)
      else if (next.seats[owner]?.cards === 3) await this.tellThird(prev, next, owner, upgraded)
    } else if (id === 'poker.spy_card') {
      const mark = next.spies.find((x) => x.spy === owner && !prev.spies.some((y) => y.spy === owner))
      if (mark) {
        const mine = owner === me
        const target = modelOf(next, this.o.names()).seats.find((s) => s.seat === mark.target)!
        const seen = mine ? target.cards.flatMap((code, k) => (code ? [k] : [])) : mark.both ? target.cards.map((_, k) => k) : [0]
        await spyOn(this.st, target.place, mark.target, seen, target.cards)
        this.o.onLive(this.st.words.live({ kind: 'spy', spy: owner, target: mark.target }))
      }
    } else if (id === 'poker.swap') {
      const seat = next.seats[owner]
      if (!seat?.in_hand) return
      let out: number[]
      let fresh: (string | null)[]
      if (owner === me) {
        // mine: the cards the server changed in my hand
        const before = prev.you?.hole ?? [], after = next.you?.hole ?? []
        out = after.flatMap((code, k) => (code !== before[k] ? [k] : []))
        fresh = out.map((k) => after[k] ?? null)
      } else {
        // another's: which of its cards went is its secret (a Troca+ changes them all)
        out = upgraded ? Array.from({ length: seat.cards }, (_, k) => k) : [Math.floor(this.s.world.rng() * seat.cards)]
        fresh = out.map(() => null)
      }
      if (out.length) await swapCards(this.st, place!, owner, out, fresh, owner === me)
    } else if (id === 'poker.burn') await burnNext(this.st, upgraded ? 2 : 1)
    else if (id === 'poker.gag') await gagTie(this.st, place, owner === me, upgraded)
    else if (id === 'poker.safety_net') await standObject(this.st, 'net', place!)
    else if (id === 'poker.step_up') await standObject(this.st, 'step', place!)
    else if (id === 'poker.xray') {
      // mine: the cards the server showed me, while they are still to come; another's: backs
      const faces = owner === me ? (next.you?.xray ?? []).filter((x) => x.coming).map((x) => x.card) : upgraded ? [null, null] : [null]
      if (faces.length) await xrayPeek(this.st, faces, owner === me)
    }
  }

  /** A seat's third card, from its Três cartas; `left`: a Três cartas+, whose other card goes to the pile. */
  private async tellThird(prev: PokerView, next: PokerView, seat: number, left: boolean): Promise<void> {
    const mine = seat === next.you?.seat
    const faces = mine ? [...next.you!.hole] : [null, null, null]
    const kept = mine ? Math.max(0, prev.you?.pick.indexOf(faces[2]!) ?? 0) : 0
    await dealExtra(this.st, this.place(seat), seat, faces, mine, { kept, left })
  }

  /** The Três cartas+ played before whose owner has now chosen the card to keep. */
  private async tellPicks(prev: PokerView, next: PokerView): Promise<void> {
    for (const { id, upgraded, owner } of prev.events.active) {
      if (id === 'poker.three_cards' && upgraded && !hasPicked(prev, owner) && next.seats[owner!]!.cards === 3) await this.tellThird(prev, next, owner!, true)
    }
  }

  /** A hand that ended: its last action, the run-out, the showdown, the pots (the others' first, my
   * take last, on my ladder), the eliminations, and the end of the match if it came. */
  private async tellEnd(prev: PokerView, next: PokerView, ended: Extract<PokerRewardEvent, { kind: 'hand' }>): Promise<void> {
    const me = next.you?.seat ?? prev.you?.seat ?? null
    this.holding = me !== null && (ended.last.shown.some((h) => h.seat === me) || takeOf(ended.last, me) > 0)
    try {
      await this.tellEndOf(prev, next, ended, me)
    } finally {
      this.holding = false
      if (this.hurryLater) { this.hurryLater = false; this.st.skip() }
    }
  }

  private async tellEndOf(prev: PokerView, next: PokerView, ended: Extract<PokerRewardEvent, { kind: 'hand' }>, me: number | null): Promise<void> {
    const { last, dealt } = ended
    const w = this.s.world
    const sameHand = prev.hand === last.hand
    // the hand's last action is in no history: the seat that was to act made it, a fold when its hand
    // is not shown (even with two all-in hands left to a showdown), otherwise a call or a check
    const actor = sameHand ? prev.to_act : null
    let actorPut = 0
    if (actor !== null) {
      const s = prev.seats[actor]!
      const place = this.place(actor)
      const cards = [...w.cards.values()].filter((c) => c.vis && c.key.startsWith(`s${actor}:`))
      if (!last.shown.some((h) => h.seat === actor)) await this.st.act(place, { kind: 'fold', put: 0, to: 0, allIn: false, timedOut: false, potNow: prev.pot, bb: prev.blinds.big, cards, opening: false })
      else {
        const owe = Math.max(0, Math.min(prev.current_bet - s.bet, s.chips))
        actorPut = owe
        const allIn = owe > 0 && owe >= s.chips
        await this.st.act(place, { kind: owe > 0 ? (allIn ? 'all_in' : 'call') : 'check', put: owe, to: s.bet + owe, allIn, timedOut: false, potNow: prev.pot, bb: prev.blinds.big, cards, opening: false })
      }
    }
    // the betting is over: the Mordaça's ribbon slips off the pot
    await gagOff(this.st)
    // the rest of the board runs out card by card (an all-in)
    if (last.board.length > dealt) {
      const groups: { codes: string[]; start: number }[] = []
      let k = dealt
      for (const n of [3, 4, 5]) { if (n > k && n <= last.board.length) { groups.push({ codes: last.board.slice(k, n), start: k }); k = n } }
      await this.st.runout(groups, last.inverted)
    } else await this.st.gather()
    const take = me === null ? 0 : takeOf(last, me)
    const mineNow = me === null ? null : next.seats[me]!
    // my stack once the hand is over (the next hand's blind sits in `bet`)
    const after = mineNow ? mineNow.chips + (next.hand === last.hand ? 0 : mineNow.bet) : 0
    // what the Rede gave back came out of the pot before the division (and is no uncalled bet)
    const refunds = last.refunds ?? []
    const myRefund = refunds.find((r) => r.seat === me)?.amount ?? 0
    // an uncalled bet goes back to its owner: what the pot held beyond the pots it pays and the refunds
    if (sameHand) {
      const back = prev.pot + actorPut - last.pots.reduce((t, p) => t + p.amount, 0) - refunds.reduce((t, r) => t + r.amount, 0)
      if (back > 0) {
        const bets = prev.seats.map((s) => s.bet + (s.seat === actor ? actorPut : 0))
        const owner = bets.indexOf(Math.max(...bets))
        if (owner === me) this.o.onBalance(after - take - myRefund - back, after - take - myRefund, 600, 'back')
        await this.st.giveBack(this.place(owner), back)
      }
    }
    // the showdown: the hands open one by one
    if (last.shown.length) {
      const hands = last.shown.map((h) => ({ place: this.place(h.seat), seat: h.seat, cards: h.cards }))
      await this.st.showdown(hands, me !== null && last.shown.some((h) => h.seat === me))
      for (const h of last.shown) if (h.seat !== me) this.st.handLabel(this.place(h.seat), this.st.words.hand(h.rank))
      // the Degrau's steps, before the division: each hand counts one up, or sinks under a real one
      for (const h of last.shown) {
        if (h.stepped_rank) await stepUp(this.st, this.place(h.seat), h.rank, h.stepped_rank, h.step_sank, h.best, h.seat === me)
      }
      const mine = last.shown.find((h) => h.seat === me)
      if (mine) { this.resultShown = true; this.o.onResult?.(handName(mine)) }
      // the result is read; then the camera eases back
      await this.st.sleep(0.9)
      this.st.zoomTo(0, 0.8)
    }
    // the Rede pays whoever lost the showdown with one: half of what it put in, out of the pot, before the pots
    for (const r of refunds) {
      if (r.seat === me) {
        this.refundHand = last.hand
        this.o.onRefund?.(r.amount)
        this.o.onBalance(after - take - myRefund, after - take, 600, 'back')
      }
      await netPay(this.st, this.place(r.seat), r.amount, r.seat === me)
    }
    // the others' pots first, each to its winners
    for (const pot of last.pots) {
      for (const [i, seat] of pot.winners.entries()) if (seat !== me) await this.st.otherWins(this.place(seat), pot.shares[i] ?? 0)
    }
    if (me !== null) this.count(take, ended.delta)
    this.sayWon(last)
    // my take last, on my ladder: my balance counts up once, from what I had before it to what I have now
    if (me !== null && take > 0) {
      const knocked = last.eliminated.filter((out) => last.pots.some((p) => p.winners.includes(me) && p.eligible.includes(out)))
      await this.st.done(ladder(this.st, {
        last, seat: me, rank: ended.rank, amount: take, potBB: take / prev.blinds.big,
        doubled: ended.before > 0 && ended.delta >= ended.before, knocked, streak: this.wonInARow, before: ended.before, delta: ended.delta,
        onRun: (sec) => this.o.onBalance(after - take, after, sec * 1000, 'win'),
      }))
      await this.st.flown()
    }
    for (const seat of last.eliminated) await this.st.eliminate(this.place(seat))
    chaosEnd(this.st)
    if (me !== null) await this.tellMatchEnd(next, last, me)
  }

  /** Knocked out ("Fora em Nº"), or the match over: the victory, or my place when the hands ran out. */
  private async tellMatchEnd(next: PokerView, last: LastHand, me: number): Promise<void> {
    const others = next.seats.filter((s) => s.seat !== me)
    const over = next.phase === 'over'
    if (last.eliminated.includes(me)) {
      // seats knocked out in the same hand share the place
      const place = 1 + others.filter((s) => !s.eliminated).length
      await this.st.done(defeat(this.st, this.st.words.out(place), over))
    } else if (over && !next.seats[me]!.eliminated) {
      const mine = next.seats[me]!.chips
      const place = 1 + others.filter((s) => !s.eliminated && s.chips > mine).length
      await this.st.done(place === 1 ? victory(this.st) : defeat(this.st, this.st.words.finished(place), true))
    }
  }

  /** My streak: a take adds one, a hand that cost me chips ends it, a hand I put nothing into leaves it. */
  private count(take: number, delta: number): void {
    if (take > 0) this.wonInARow++
    else if (delta < 0) this.wonInARow = 0
  }

  /** The new hand: the cards back to the box, the button, the blinds, the deal, any actions already taken. */
  private async tellNewHand(prev: PokerView, next: PokerView): Promise<void> {
    const w = this.s.world
    const me = next.you?.seat ?? null
    const model = modelOf(next, this.o.names())
    await this.st.newHand(next.button === null ? null : this.place(next.button), model.seats.map((s) => (s.eliminated ? 1 : 0)))
    const blinds = next.history.filter((h) => h.kind === 'small_blind' || h.kind === 'big_blind')
    for (const h of blinds) await this.st.postBlind(this.place(h.seat), h.amount, h.kind === 'small_blind' ? 'sb' : 'bb')
    // the deal: from the small blind round the table
    const first = next.small_blind ?? next.button ?? 0
    // my last hand's name leaves the HUD as the new hand is dealt
    if (this.resultShown) { this.resultShown = false; this.o.onResult?.(null) }
    const order = model.seats.filter((s) => s.cards.length).sort((a, b) => ((a.seat - first + model.n) % model.n) - ((b.seat - first + model.n) % model.n))
    await this.st.deal(order.map((s) => ({ place: s.place, seat: s.seat, cards: s.cards, mine: s.seat === me })))
    w.wildOf = model.seats.map(() => [])
    // a Mão invertida+ of the last hand holds in this one
    if (next.inverted && !next.events.active.some((play) => play.id === 'poker.inverted_hand')) await invertBoard(this.st, 0)
    // what a bot already played in this hand was dealt first
    const spent = next.events.active.map((play) => play.owner ?? null)
    await this.tellDealt(prev, next, spent)
    const { peeked } = model, boss = model.seats.find((s) => s.seat !== me)
    if (peeked !== null && boss) await peekAt(this.st, boss.place, peeked, model.seats[0]!.cards.length)
    // actions already taken in the new hand (a bot before me), as one view told them
    const rest = next.history.filter((h) => h.kind !== 'small_blind' && h.kind !== 'big_blind')
    if (rest.length) {
      const base: PokerView = { ...next, history: next.history.filter((h) => h.kind === 'small_blind' || h.kind === 'big_blind'), events: { active: [] }, seats: next.seats.map((s) => ({ ...s, bet: blinds.find((b) => b.seat === s.seat)?.amount ?? 0, chaos_hand_size: s.chaos_hand_size + spent.filter((by) => by === s.seat).length })) }
      await this.tellHand(base, next)
    }
  }
}

/** My take of a finished hand: my shares of every pot. */
function takeOf(last: LastHand, me: number): number {
  return last.pots.reduce((t, p) => t + p.winners.reduce((u, x, i) => u + (x === me ? p.shares[i] ?? 0 : 0), 0), 0)
}

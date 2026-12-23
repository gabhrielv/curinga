/** The server's views, told on the 21's table (plan decision 6). Each new view is compared with the
 * last one: a seat's bet or a played card while bets are open; the deal and the peek when the round
 * starts; a seat's action in a round (a hit, a double, a split, a bust, the insurance, a stand); and
 * when a round ends (a new `last_round`), the last action, the hole card, the crupiê's draws, the
 * others' results, mine, the sweep and the boundary. After each view the table is made to match it
 * exactly. Views that arrive during a staging wait their turn; a backlog is snapped; my turn never
 * waits more than 1.5 s behind a staging, except for the deal and the peek; the bet and the discard
 * never cut a round's end. The table never decides a rule: every result comes from the server. */

import gsap from 'gsap'
import type { BlackjackPlayView, BlackjackView, HandView } from '../../../net/protocol'
import type { Vec3 } from '../../kit/render/math'
import type { BlackjackScene } from './BlackjackScene'
import { endMatch } from './ceremony'
import { boundary, discarded, played } from './chaos'
import { myRound, playMine } from './ladder'
import type { Words } from './labels'
import { cloneModel, EVENT, handModel, type HandModel, holeLook, type HoleLook, modelOf, type SeatInfo } from './model'
import { handKey } from './place'
import { newCards } from './newcards'
import { handsAfter, newPlays, outcomeHand, stagePlay } from './plays'
import { Stage } from './stage'

/** My turn never waits longer than this behind a staging. */
export const MY_TURN_WAIT_MS = 1500
/** How long a short message holds the cartouche's second line. */
export const MESSAGE_MS = 2800

/** What the cartouche on top says (spec §5.9, §5.12). */
export interface CartoucheState {
  /** An event is active (the cartouche is lit). */
  on: boolean
  /** The active event's name, or two joined ("Bêbado 18 + Alvo 19"); the calm words with none. */
  name: string
  /** One line of what changes. */
  desc: string
  /** The "Na próxima" pill: the event announced for the next round, who played it, how many wait. */
  next: string | null
  /** A short message that takes the second line for a while. */
  message: string | null
  /** Own-turn rules, with no rule of the table on: it says the round, and the corner hides its own. */
  round?: boolean
  /** Counts each time the cartouche lights: an event enters, a card lands in it. */
  fire: number
}

const upper = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s)

/** The cartouche of a view: what is active, and what is announced for the next round. */
export function cartoucheOf(v: BlackjackView, words: Words, names: readonly SeatInfo[], me: number | null): Omit<CartoucheState, 'message' | 'fire'> {
  const a = v.events.active
  const by = (owner: number | null) => (owner === null ? null : owner === me ? (v.plays ? words.me : words.you) : names[owner]?.name ?? `#${owner + 1}`)
  if (v.plays) {
    // the own-turn rules: the collective cards in play and who played them, else the round
    const who = [...new Set(a.map((e) => by(e.owner) ?? ''))]
    const [e] = a
    const [name, desc] = !e ? [words.round(v.round, v.total_rounds), words.calm[1]]
      : a.length === 1 ? words.ruling(e.id, e.params, e.remaining, who[0]!)
      : [a.map((x) => words.rulingShort(x.id, x.params)).join(' + '), words.rulings(who)]
    return { on: a.length > 0, round: a.length === 0, name, desc, next: null }
  }
  let name: string, desc: string
  if (!a.length) [name, desc] = words.calm
  else if (a.length === 1) {
    const e = a[0]!
    name = words.card(e.id, e.params)
    desc = words.short(e.id, e.params, e.owner === null ? null : e.owner === me ? 'me' : 'other')
  }
  else {
    const tiny = a.map((e) => words.tiny(e.id, e.params))
    name = tiny.map((x) => x[0]).join(' + ')
    desc = upper(tiny.map((x) => x[1]).join(' · '))
  }
  const p = v.events.pending[0]
  return { on: a.length > 0, name, desc, next: p ? words.next(p.id, p.params, by(p.owner), v.events.pending.length - 1) : null }
}

export interface ControllerOpts {
  scene: BlackjackScene
  /** The stage (a fresh one over the scene by default). */
  stage?: Stage
  /** My seat (null: a spectator). */
  seat: number | null
  /** The seats' names and bot styles, by seat. */
  seats(): readonly SeatInfo[]
  /** True while a staging plays (the room's victory screen waits for it). */
  staging(busy: boolean): void
  /** My balance runs from one sum to another over ms (my round settled). */
  onBalance(from: number, to: number, ms: number): void
  /** The "+N" or "−N" beside my balance for a moment. */
  onGain?(amount: number): void
  /** Says a moment once for screen readers. */
  onLive(text: string): void
  onCartouche(state: CartoucheState): void
  /** The turn pill's words for a moment the table stages, or whose turn it is (null: the HUD's own). */
  onPill?(text: string | null): void
  /** Where the cartouche is on the screen, in CSS px: a played card flies to it. */
  cartoucheRect(): DOMRect | null
  /** The view the table now shows. */
  told?(view: BlackjackView): void
}

interface Step { view: BlackjackView; deadlines: Record<string, number> }

const sameHands = (a: readonly HandView[], b: readonly HandView[]) =>
  a.length === b.length && a.every((h, i) => h.cards.join() === b[i]!.cards.join() && h.stood === b[i]!.stood && h.busted === b[i]!.busted && h.doubled === b[i]!.doubled && h.surrendered === b[i]!.surrendered)
/** The hands the view's changes are told from: a limit played with it already told what it did to each
 * hand on the felt. */
const toldBy = (plays: readonly BlackjackPlayView[], before: HandView[], after: readonly HandView[]): HandView[] =>
  (plays.some((p) => p.id === EVENT.moving) ? before.map((h, i) => (after[i] && h.cards.join() === after[i].cards.join() ? after[i] : h)) : before)

/** The hole card a Carta virada shows at the deal: open for the table, or frosted for my eyes only. */
const holeOf = (shown: BlackjackView['dealer']['hole_shown'], code: string | undefined): { code: string; look: HoleLook } | null => {
  const look = holeLook(shown)
  return look && code ? { code, look } : null
}

export class TableController {
  readonly stage: Stage
  private readonly o: ControllerOpts
  private readonly s: BlackjackScene
  private readonly st: Stage
  private prev: BlackjackView | null = null
  private deadlines: Record<string, number> = {}
  private readonly queue: Step[] = []
  private running = false
  private paused = false
  private resume: (() => void) | null = null
  private hurryTimer: ReturnType<typeof setTimeout> | null = null
  private msgTimer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  /** The deal and the peek, a card played, or a round's end, play: a hurry waits for them. */
  private holding = false
  private hurryLater = false
  /** The view that asks me, which the hurry brings to the table. */
  private hurryFor: BlackjackView | null = null
  private wonInARow = 0
  /** The view the cartouche describes, its message, how often it lit, and what was last sent. */
  private cartView: BlackjackView | null = null
  private message: string | null = null
  private fires = 0
  private sent = ''
  private pillText: string | null | undefined = undefined

  constructor(o: ControllerOpts) {
    this.o = o
    this.s = o.scene
    this.st = o.stage ?? new Stage(o.scene)
    this.stage = this.st
    this.st.waiting = () => this.queue.length > 0
    this.st.hooks = {
      message: (text) => this.say(text),
      pill: (text) => this.pill(text),
      live: (e) => this.o.onLive(this.words.live(e)),
      balance: (from, to, ms) => this.o.onBalance(from, to, ms),
      gain: (amount) => this.o.onGain?.(amount),
      cartouche: () => this.cartoucheAt(),
      fire: () => { this.fires++; this.emitCartouche() },
      rule: (e) => {
        const v = this.cartView
        if (v) this.cartView = { ...v, events: { ...v.events, active: [...v.events.active, e] } }
      },
    }
  }

  private get words(): Words { return this.s.words }
  private get me(): number | null { return this.o.seat }

  /** A new view from the server, with each seat's deadline (epoch ms). */
  apply(view: BlackjackView, deadlines: Record<string, number>): void {
    this.queue.push({ view, deadlines })
    this.st.haste()
    // my turn waits behind a staging: what plays before it lands at once after 1.5 s, and a backlog in
    // front of it plays four times as fast
    if (this.asksMe(view)) { this.hurryFor = view; this.hurry(this.queue.length > 1) }
    void this.pump()
  }

  /** The last view told (what the table shows). */
  get view(): BlackjackView | null { return this.prev }

  /** A staging plays, or views wait their turn. */
  get busy(): boolean { return this.running || this.queue.length > 0 }

  /** Rounds I won in a row (a push leaves it as it is, a loss ends it). */
  get streak(): number { return this.wonInARow }

  /** The table waits on a decision of mine now (nothing left to tell before it). */
  get myDecision(): boolean {
    return !this.busy && this.prev !== null && (this.prev.you?.legal.some((a) => a !== 'play_card') ?? false)
  }

  /** A tap on the table while the decision is not mine: whatever plays lands at once. */
  skip(): void {
    if (!this.busy || this.myDecision) return
    this.st.skip()
  }

  /** The room paused at this epoch ms (null: playing): every timeline stands still. */
  setPaused(at: number | null): void {
    const on = at !== null
    if (on === this.paused) return
    this.paused = on
    this.st.pause(on)
    if (!on) {
      const r = this.resume
      this.resume = null
      r?.()
      if (this.hurryLater && !this.holding) { this.hurryLater = false; if (this.busy) this.st.skip() }
    }
  }

  dispose(): void {
    this.disposed = true
    if (this.hurryTimer) clearTimeout(this.hurryTimer)
    if (this.msgTimer) clearTimeout(this.msgTimer)
    this.st.kill()
  }

  private asksMe(v: BlackjackView): boolean {
    const me = this.me
    return me !== null && v.phase === 'playing' && v.turn?.seat === me
  }

  private hurry(backlog: boolean): void {
    if (backlog) this.st.speedK = 4
    if (this.hurryTimer) return
    this.hurryTimer = setTimeout(() => {
      this.hurryTimer = null
      if (!this.busy) return
      if (this.holding || this.paused) this.hurryLater = true
      else this.st.skip()
    }, MY_TURN_WAIT_MS)
  }

  /** The view that asked me is on the table: nothing is hurried any more. */
  private unhurry(): void {
    this.hurryFor = null
    this.hurryLater = false
    this.st.speedK = 1
    this.st.release()
    if (this.hurryTimer) { clearTimeout(this.hurryTimer); this.hurryTimer = null }
  }

  /** The deal and the peek, a card played, or a round's end, play in full: a hurry that comes meanwhile cuts what follows. */
  private async hold<T>(fn: () => Promise<T>): Promise<T> {
    const was = this.holding
    this.holding = true
    try { return await fn() } finally {
      this.holding = was
      if (!was && this.hurryLater && !this.paused) { this.hurryLater = false; this.st.skip() }
    }
  }

  private async pump(): Promise<void> {
    if (this.running || this.disposed) return
    this.running = true
    this.o.staging(true)
    try {
      // views that arrive together are queued before the first one is told (a card whose view already
      // waits behind it flies straight to its column)
      await Promise.resolve()
      while (this.queue.length && !this.disposed) {
        // a paused table stands still, but the first view is placed on it
        if (this.paused && this.prev) await new Promise<void>((r) => { this.resume = r })
        // a backlog (a slow tab, a reconnection) is snapped to the newest view
        if (!this.prev || this.queue.length > 2) {
          const last = this.queue.splice(0).pop()!
          this.snap(last)
          continue
        }
        const step = this.queue.shift()!
        try {
          await this.tell(this.prev, step.view)
        } catch (e) {
          // a staging that went wrong never leaves the table wrong: the view is placed as it is
          this.st.beat('error', { text: String(e) })
        }
        // a skip in progress: what is still flying lands now
        for (let i = 0; this.st.fast && this.st.busy && i < 20; i++) this.st.skip()
        this.reconcile(step)
        if (step.view === this.hurryFor) this.unhurry()
      }
    } finally {
      this.running = false
      this.st.speedK = 1
      this.st.release()
      this.hurryLater = false
      if (this.hurryTimer) { clearTimeout(this.hurryTimer); this.hurryTimer = null }
      if (!this.disposed) this.o.staging(false)
    }
  }

  /** The table placed straight from a view (no staging), and the newest result said. */
  private snap(step: Step): void {
    const v = step.view, last = v.last_round, me = this.me
    if (this.prev && last && last.round !== this.prev.last_round?.round && me !== null) {
      const mine = last.seats.find((s) => s.seat === me)
      if (mine?.hands.length) {
        this.o.onLive(this.words.live({ kind: 'result', seat: me, delta: mine.delta, blackjack: mine.hands.some((h) => h.outcome === 'blackjack') }))
        // the streak from then on: what this round says
        this.wonInARow = mine.delta > 0 ? 1 : 0
      }
    }
    this.st.beat('snap')
    this.st.kill()
    this.place(step, false)
    this.unhurry()
  }

  /** The table made to match the view exactly, keeping the lamp's easing and, within a round, the
   * words the staging left on the plates. */
  private reconcile(step: Step): void {
    this.place(step, this.prev !== null && this.prev.round === step.view.round)
  }

  private place(step: Step, keepWords: boolean): void {
    const w = this.s.world, v = step.view
    const says = w.signs.map((sg) => sg?.say ?? null)
    const lamp = { x: w.lamp.x, z: w.lamp.z, col: [...w.lamp.col] as typeof w.lamp.col }
    this.st.land()
    for (const c of w.cards.values()) { gsap.killTweensOf(c); gsap.killTweensOf(c.p) }
    const t0 = this.s.table
    if (t0) for (const o of [t0, t0.dial, t0.lights.shoe, t0.lights.glass, t0.lights.stake, t0.lights.hand, t0.objects]) gsap.killTweensOf(o)
    this.st.onStage.clear()
    this.st.m = null
    this.s.snap(v, this.me, this.o.seats())
    Object.assign(w.lamp, lamp)
    const t = this.s.table!
    if (keepWords) w.signs.forEach((sg, i) => { if (sg && says[i] && !sg.say) { sg.say = says[i]; t.dirty.add(i) } })
    this.s.drawLabels()
    this.prev = v
    this.deadlines = step.deadlines
    this.cartView = v
    this.emitCartouche()
    this.pill(null)
    this.o.told?.(v)
  }

  /* ---------- the HUD's words ---------- */
  private emitCartouche(): void {
    const v = this.cartView
    if (!v) return
    const state: CartoucheState = { ...cartoucheOf(v, this.words, this.o.seats(), this.me), message: this.message, fire: this.fires }
    const key = JSON.stringify(state)
    if (key === this.sent) return
    this.sent = key
    this.o.onCartouche(state)
  }

  private say(text: string): void {
    this.message = text
    this.emitCartouche()
    if (this.msgTimer) clearTimeout(this.msgTimer)
    this.msgTimer = setTimeout(() => { this.msgTimer = null; this.message = null; this.emitCartouche() }, MESSAGE_MS)
  }

  /** The turn pill: a moment's words while it plays, else whose turn it is when it is not mine. */
  private pill(text: string | null): void {
    let out = text
    const v = this.prev
    if (out === null && v && v.phase === 'playing' && v.turn && v.turn.seat !== this.me && !this.st.m) {
      out = this.words.turnOf(this.o.seats()[v.turn.seat]?.name ?? `#${v.turn.seat + 1}`)
    }
    if (out === this.pillText) return
    this.pillText = out
    this.o.onPill?.(out)
  }

  private cartoucheAt(): Vec3 | null {
    const r = this.o.cartoucheRect()
    if (!r) return null
    return this.s.renderer.toWorld(r.x + r.width / 2, r.y + r.height / 2, 0.6)
  }

  /* ---------- telling a view ---------- */
  private async tell(prev: BlackjackView, next: BlackjackView): Promise<void> {
    const pr = prev.last_round?.round ?? 0, nr = next.last_round?.round ?? 0
    const ended = next.last_round !== null && nr !== pr
    // two rounds in one view (the round that ended is not the one in play), or a round we cannot tell:
    // the newest is said, the table snapped
    if ((ended && next.last_round!.round !== prev.round) || (!ended && next.round !== prev.round)) {
      this.snap({ view: next, deadlines: this.deadlines })
      return
    }
    this.st.m = cloneModel(this.s.model!)
    if (ended) { await this.hold(() => this.tellEnd(prev, next)); return }
    if (prev.phase === 'betting' && next.phase === 'betting') { await this.tellBets(prev, next); return }
    if (prev.phase === 'betting' && next.phase === 'playing') {
      await this.tellBets(prev, next)
      await this.hold(() => this.tellDeal(next))
      return
    }
    if (prev.phase === 'playing' && next.phase === 'playing') {
      // a card played shows in full with what it does, as the deal does
      if (newPlays(prev, next).length) await this.hold(() => this.tellPlay(prev, next))
      else await this.tellPlay(prev, next)
    }
    // my discard, at the match's end
    if (prev.phase === 'discarding') await discarded(this.st, prev, next)
  }

  /** While bets are open: the others' bets knock on their plates; played cards fly to the cartouche. */
  private async tellBets(prev: BlackjackView, next: BlackjackView): Promise<void> {
    const c = this.s.layout!
    for (const s of next.seats) {
      if (s.bet === null || prev.seats[s.seat]?.bet !== null) continue
      if (s.seat === this.me) this.st.myBet(s.bet)
      else this.st.bet(c.placeOf(s.seat))
    }
    await played(this.st, prev, next, this.me)
  }

  /** The round starts: the deal in play order, the cursed card if it came out, the naturals, the peek. */
  private async tellDeal(next: BlackjackView): Promise<void> {
    const hands = next.seats.filter((s) => s.hands.length).map((s) => ({ seat: s.seat, cards: s.hands[0]!.cards.slice(0, 2), final: handModel(s.hands[0]!) }))
    await this.st.deal(hands, next.dealer.cards[0] ?? '?', next.dealer.total, holeOf(next.dealer.hole_shown, next.dealer.cards[1]))
    await this.cursedAtDeal(next.seats.map((s) => ({ seat: s.seat, hands: s.hands })))
    this.st.naturals()
    if (next.dealer.peeked) await this.st.peek(false, null)
    const turn = next.turn
    this.st.turn(turn ? this.s.layout!.placeOf(turn.seat) : null, turn?.hand ?? 0)
  }

  private async cursedAtDeal(seats: { seat: number; hands: readonly HandView[] }[]): Promise<void> {
    const c = this.s.layout!
    for (const s of seats) {
      const at = s.hands[0]?.cursed_at
      if (at === null || at === undefined || at > 1) continue
      const card = this.s.world.cards.get(handKey(s.seat, 0, at))
      if (card) await this.st.curse(card, c.placeOf(s.seat))
    }
  }

  /** Within a round: a card played, then each seat whose hands changed, its action. */
  private async tellPlay(prev: BlackjackView, next: BlackjackView): Promise<void> {
    const plays = newPlays(prev, next)
    for (const p of plays) await stagePlay(this.st, p, prev, next)
    for (const ns of next.seats) {
      const ps = prev.seats[ns.seat]
      if (!ps) continue
      const before = toldBy(plays, ps.hands, ns.hands)
      if (!sameHands(before, ns.hands)) await this.tellSeat(ns.seat, before, ns.hands, prev.turn?.seat === ns.seat ? prev.turn.hand : null)
    }
    // my turn moved on to my next hand of three or four: it slides down, the one done goes up
    const me = this.me, turn = next.turn
    if (me !== null && turn?.seat === me && prev.turn?.seat === me && turn.hand !== prev.turn.hand && (next.seats[me]?.hands.length ?? 0) > 2) await this.st.myTurnTo(turn.hand)
  }

  /** A seat's action, from its hands before and after. */
  private async tellSeat(seat: number, before: readonly HandView[], after: readonly HandView[], turnHand: number | null): Promise<void> {
    const st = this.st, place = this.s.layout!.placeOf(seat)
    if (after.length === before.length + 1) {
      // the hand that split is the one that was in play (else the first that changed)
      const changed = before.findIndex((ph, j) => ph.cards.join() !== after[j]?.cards.join())
      await st.split(place, turnHand ?? Math.max(0, changed), after.map(handModel), (h) => after[h]!.cursed_at === 1)
      return
    }
    for (const [h, nh] of after.entries()) {
      const ph = before[h]
      if (!ph) continue
      const next: HandModel = handModel(nh)
      if (nh.surrendered && !ph.surrendered) await st.surrender(place, h, next)
      else if (nh.cards.length > ph.cards.length) {
        const cursed = nh.cursed_at === nh.cards.length - 1 && ph.cursed_at !== nh.cursed_at
        if (nh.doubled && !ph.doubled) await st.double(place, h, next, cursed)
        else await st.hit(place, h, next, { cursed })
      } else if (nh.cards.length < ph.cards.length) await st.insurance(place, h, next)
      else if (nh.busted && !ph.busted) {
        if (place === 0) await st.myBust(h)
        else await st.stand(place, h, next)
      } else if (nh.stood && !ph.stood) await st.stand(place, h, next)
    }
    st.engrave()
  }

  /** A round ended: its last action (or its deal, when it ended there), the hole card, the crupiê's
   * draws, the others' results, mine, the sweep and the boundary. */
  private async tellEnd(prev: BlackjackView, next: BlackjackView): Promise<void> {
    const st = this.st, last = next.last_round!, me = this.me, c = this.s.layout!
    let peekedNatural = false
    // the card that ended the round, if one did
    const plays = newPlays(prev, next)
    for (const p of plays) await stagePlay(st, p, prev, next)
    if (prev.phase === 'playing') {
      // the seat that was to act made the round's last action (a stand, a hit, a double...); any other
      // seat whose hands differ is told too
      const after = handsAfter(prev, next)
      for (const o of last.seats) {
        const ps = prev.seats[o.seat]
        if (!ps || !o.hands.length) continue
        const hands = after[o.seat]!, before = toldBy(plays, ps.hands, hands)
        const acted = prev.turn?.seat === o.seat
        if (acted || !sameHands(before.map((h) => ({ ...h, stood: true })), hands)) await this.tellSeat(o.seat, before, hands, acted ? prev.turn!.hand : null)
      }
    } else {
      // it ended at the deal: the last bet, then the deal from last_round
      await this.tellBets(prev, next)
      const dealt = last.seats.filter((s) => s.hands.length)
      await st.deal(dealt.map((s) => ({ seat: s.seat, cards: s.hands[0]!.cards.slice(0, 2), final: handModel(outcomeHand(s.hands[0]!)) })), last.dealer.cards[0] ?? '?', null, holeOf(prev.dealer.hole_shown, last.dealer.cards[1]))
      await this.cursedAtDeal(dealt.map((s) => ({ seat: s.seat, hands: s.hands.map((h) => outcomeHand(h)) })))
      if (last.dealer.peeked) { await st.peek(last.dealer.natural, last.dealer.cards[1] ?? null); peekedNatural = last.dealer.natural }
    }
    // the crupiê: the hole card turns (it already did on a natural), then its draws one by one
    await st.dealerTurn()
    if (!peekedNatural) await st.revealHole(last.dealer.cards[1] ?? null, false)
    for (const code of last.dealer.cards.slice(2)) await st.dealerDraw(code)
    await st.dealerEnd(last.dealer.total, last.dealer.busted, last.dealer.natural)
    // the others' results, in play order
    for (const o of last.seats) {
      if (o.seat === me || !o.hands.length) continue
      const blackjack = o.hands.some((h) => h.outcome === 'blackjack')
      const toll = o.hands.reduce((t, h) => t + h.toll, 0)
      await st.otherResult(c.placeOf(o.seat), o.delta, next.seats[o.seat]?.chips ?? 0, blackjack, toll)
    }
    // mine: the ladder (a round with a positive balance adds to the streak, a loss ends it, a push leaves it)
    const mine = me === null ? null : last.seats.find((s) => s.seat === me)
    if (mine?.hands.length && me !== null) {
      // a surrendered hand's refund came back to my balance when it gave up
      const bets = mine.hands.reduce((t, h) => t + h.bet - h.refund, 0)
      const streak = mine.delta > 0 ? this.wonInARow + 1 : mine.delta < 0 ? 0 : this.wonInARow
      const round = myRound(last, me, { target: last.target ?? prev.target, streak, from: prev.seats[me]!.chips - bets, to: next.seats[me]!.chips })
      if (round) await playMine(st, round)
      this.st.hooks.live({ kind: 'result', seat: me, delta: mine.delta, blackjack: mine.hands.some((h) => h.outcome === 'blackjack') })
      this.wonInARow = streak
    }
    // the cards go back to the crupiê (the match's last round too: the fan of a discard opens there)
    await st.sweep()
    await boundary(st, prev, next, plays)
    if (next.phase === 'over' || next.phase === 'discarding') await this.tellMatchEnd(prev, next)
    else await newCards(st, prev, next, plays)
  }

  /** The match is over: my victory or my defeat, then the Draft's card flies to each seat that took it
   * (the seats whose chaos hand grew). The winners are the seats with the most chips, as the engine's. */
  private async tellMatchEnd(prev: BlackjackView, next: BlackjackView): Promise<void> {
    const me = this.me, c = this.s.layout!
    const best = Math.max(...next.seats.map((s) => s.chips))
    const won = me === null ? null : next.seats[me]!.chips === best
    const stakeTo = next.draft.stake === null ? [] : next.seats
      .filter((s) => s.chaos_hand_size > (prev.seats[s.seat]?.chaos_hand_size ?? s.chaos_hand_size))
      .map((s) => c.placeOf(s.seat))
      .sort((a, b) => a - b)
    await endMatch(this.st, { won, stakeTo, next: modelOf(next, me, this.o.seats()) })
  }
}

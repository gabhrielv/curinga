/** The ladder of my wins (spec §5.8, DESIGN.md §12), from the approved mockup (`21-motor/play21.js`
 * `myWin`, `myLose`, `myPush`, `curseToll`, `bothHands`, `streakLayer`). The common win is already
 * rich; the rarer ones add bigger, different layers. Every win pays into my circle (the chips leave
 * the house) and then runs to my balance. The light stays calm: no screen flash, the bloom only a
 * glint. Nothing here decides a rule: each hand's outcome, delta and toll come from `last_round`. */

import gsap from 'gsap'
import type { LastRound, Outcome } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import type { Vec3 } from '../../kit/render/math'
import { arcTrail, burst, flyChips, hitstop, leafBurst, leafRain, ringRise, shake } from '../../kit/scene/effects'
import type { Beat, CardObj } from '../../kit/scene/world'
import { handKey, handPiles, type Pose, stackTop } from './place'
import type { Stage } from './stage'

/** One of my hands, settled. */
export interface MyHand {
  outcome: Outcome
  cards: string[]
  total: number
  /** What the hand bet (a double's whole bet). */
  bet: number
  doubled: boolean
  cursedAt: number | null
  /** What the hand made, the cursed card's toll already taken. */
  delta: number
  /** The extra bet the cursed card takes (0 or the hand's bet). */
  toll: number
  /** Rodada de gala: this hand's win was paid this many times over (1 without it); the pay then comes
   * in that many stacks. */
  mult: number
}

/** My round, settled: what the ladder plays. */
export interface MyRound {
  hands: MyHand[]
  /** The round's target: a 21 in three or more cards reads it. */
  target: number
  dealerBust: boolean
  /** What my hands made in the round (the server's, clamped to my stack). */
  delta: number
  /** The extra bet my Carta amaldiçoada+ won, the crupiê holding the marked card (0 without it). */
  bonus: number
  /** Rounds won in a row, this one included (a push leaves it as it was). */
  streak: number
  /** My balance before the settlement (my chips less my bets in play), and after it (the view's chips). */
  from: number
  to: number
}

/** My round from the server's `last_round`. */
export function myRound(last: LastRound, seat: number, o: { target: number; streak: number; from: number; to: number }): MyRound | null {
  const s = last.seats.find((x) => x.seat === seat)
  if (!s?.hands.length) return null
  return {
    hands: s.hands.map((h) => ({ outcome: h.outcome, cards: [...h.cards], total: h.total, bet: h.bet, doubled: h.doubled, cursedAt: h.cursed_at, delta: h.delta, toll: h.toll, mult: h.multiplier })),
    target: o.target, dealerBust: last.dealer.busted, delta: s.delta - s.bonus, bonus: s.bonus, streak: o.streak, from: o.from, to: o.to,
  }
}

export type Rung = 'lose' | 'push' | 'bust' | 'surrender' | 'win' | 'dealer_bust' | 'double' | 'twenty_one' | 'blackjack'

/** The rung a hand plays: the first that fits, in the mockup's order (blackjack, the double, 21 in
 * three or more cards, the common win with or without the crupiê's bust). */
export function rungOf(h: MyHand, target: number, dealerBust: boolean): Rung {
  if (h.outcome === 'lose' || h.outcome === 'push' || h.outcome === 'bust' || h.outcome === 'surrender' || h.outcome === 'blackjack') return h.outcome
  if (h.doubled) return 'double'
  if (h.total === target && h.cards.length >= 3) return 'twenty_one'
  return dealerBust ? 'dealer_bust' : 'win'
}

/** My round on the table: each hand's rung, the cursed card's toll after it, the extra bet of my Carta
 * amaldiçoada+, both hands of a split, the streak; my balance ends on the view's chips. */
export async function playMine(st: Stage, r: MyRound): Promise<void> {
  const L = new Ladder(st, r)
  await L.play()
}

interface PayOptions { max?: number; minN?: number; arc?: number; stagger?: number; sparks?: boolean; quiet?: boolean }

class Ladder {
  private readonly st: Stage
  private readonly r: MyRound
  /** My balance as the HUD shows it now. */
  private shown: number
  private readonly collects: Promise<void>[] = []

  constructor(st: Stage, r: MyRound) {
    this.st = st
    this.r = r
    this.shown = r.from
  }

  private get w() { return this.st.w }
  private get c() { return this.st.c }
  private get reduced(): boolean { return this.w.reduced }
  private get split(): boolean { return this.r.hands.length > 1 }

  /** A step of the ladder, for the tests (and the order the motion plays in). */
  private log(step: string, o: Omit<Beat, 'step'> = {}): void { this.st.ladderLog?.push({ step, ...o }) }
  /** An effect that only moves (none in reduced motion), logged when it plays. */
  private fx(step: string, fn: () => void, text?: string): void {
    if (this.reduced) return
    fn()
    this.log(step, text === undefined ? {} : { text })
  }
  private sfx(fn: () => void): void { if (!this.st.fast) fn() }

  private balance(sum: number, sec: number): void {
    // a cursed loss can take more than is left: the balance stops at zero (the server clamps the same way)
    const to = Math.max(0, sum)
    if (to === this.shown) return
    const from = this.shown
    this.shown = to
    this.st.hooks.balance(from, to, this.st.fast ? 0 : sec * 1000)
    this.log('balance')
  }
  private gain(v: number): void {
    this.st.hooks.gain(v)
    this.log('gain', { text: String(v) })
  }

  async play(): Promise<void> {
    const st = this.st, r = this.r
    for (const [h, hd] of r.hands.entries()) {
      const rung = rungOf(hd, r.target, r.dealerBust)
      // a bust's chips and a surrender's went when it happened: no rung
      const gone = rung === 'bust' || rung === 'surrender'
      // three or four hands: the one settling comes down large into my band
      if (!gone && r.hands.length > 2) { this.log('focus', { text: String(h) }); await st.focus(h) }
      if (!gone) this.log('rung', { text: rung })
      if (rung === 'push') await this.push(h)
      else if (rung === 'lose') await this.lose(h)
      else if (!gone) await this.win(h, hd, rung)
      if (hd.toll > 0) await this.toll(hd.toll)
      st.beat('mine', { text: hd.outcome, sig: !this.w.instant })
    }
    if (r.bonus > 0) await this.bonus(r.bonus)
    if (r.hands.length === 2 && r.hands.every((hd) => hd.delta + hd.toll > 0)) await this.both()
    if (r.delta > 0 && r.streak >= 3) await this.streak(r.streak)
    // a cursed loss can cost more than my stack: the balance lands on what the server says
    this.balance(r.to, 0.4)
  }

  /* ---------- where things are ---------- */
  private cards(h: number): CardObj[] {
    const s = st0(this.st)
    const hd = this.r.hands[h]!
    return hd.cards.map((_, k) => this.w.cards.get(handKey(s, h, k))).filter((o): o is CardObj => Boolean(o))
  }
  private piles(h: number): number[] { return handPiles(this.w, this.st.model, h) }
  private pileTop(p: number): Vec3 { return stackTop(this.w.piles.bet[p]!.shown, this.w.geo[p]!.bet) }
  private stampAt(y = 0.5): Vec3 { return [this.c.myStamp[0], y, this.c.myStamp[1] + (this.split ? 0.4 : 0)] }
  private stamp(text: string, o: { y?: number; size: number; hold: number; wave?: boolean; rot?: number; quiet?: boolean; cere?: boolean }): void {
    this.st.stamp(text, { at: this.stampAt(o.y), size: o.size, hold: o.hold, ...(o.wave ? { wave: true } : {}), ...(o.rot ? { rot: o.rot } : {}), ...(o.quiet ? { quiet: true } : {}), ...(o.cere ? { cere: true } : {}) })
    this.log('stamp', { text })
    if (o.wave && !this.reduced) this.log('wave')
  }
  /** The mockup's shower: a throw of leaf from over my cards and a fall over the felt. */
  private leaf(n: number): void {
    this.fx('leaf', () => {
      const at = this.stampAt(0.45)
      leafBurst(this.w, at, Math.round(n * 0.6), { up0: 1.6, up1: 3.4, sp0: 2.0, sp1: 3.6, flat: 1.0, zk: 1.9 })
      leafRain(this.w, Math.round(n * 0.5), 1.4)
      sound('leaf')
    })
  }
  private shake(k: number): void { this.fx('shake', () => shake(this.w, k)) }

  /** A card rises off the felt and turns gold (seen from above, height reads as size). */
  private rise(tl: gsap.core.Timeline, o: CardObj, t: number, y: number, j: number, homes: Map<CardObj, Pose>): void {
    const home: Pose = { p: [...o.p], q: [...o.q], s: o.s, light: o.light }
    homes.set(o, home)
    tl.call(() => this.log('rise'), undefined, t)
    tl.add(this.st.moveCard(o, { ...home, p: [home.p[0], y, home.p[2]], light: home.light + 0.3 }, { dur: 0.32, arc: 0, ease: 'back.out(2)', onStart: () => this.sfx(() => sound('tick', j)) }), t)
    tl.to(o, { gold: 1.05, duration: 0.3 }, t + 0.05)
  }

  /** The house pays into my circle, then my circle runs into my balance, counting up. The gala pays in
   * a stack per time over: the house's, then each other as big from the bank with mint light (a split of
   * the view's pay for the eye; the server decided the sum). */
  private payAndCollect(tl: gsap.core.Timeline, t: number, h: number, pay: number, o: PayOptions = {}): number {
    const w = this.w, bet = this.r.hands[h]!.bet
    const piles = this.piles(h)
    const more = Math.max(0, this.r.hands[h]!.mult - 1), each = Math.floor(pay / (more + 1)), first = pay - more * each
    const paid: Promise<void>[] = []
    tl.call(() => {
      this.sfx(() => sample('chips-handle', 0.55))
      paid.push(flyChips(w, null, { kind: 'bet', place: piles[0]! }, first, { p0: this.st.bankTop(), p1: this.pileTop(piles[0]!), max: o.max ?? 10, minN: o.minN ?? 8, arc: o.arc ?? 1.0, stagger: o.stagger ?? 0.035, spread: 0.7, collide: true, sparks: Boolean(o.sparks) && !this.reduced }))
      this.log('pay', { text: String(first) })
    }, undefined, t)
    for (let i = 0; i < more; i++) {
      tl.call(() => {
        this.sfx(() => sample('chips-handle', 0.6))
        const at = w.geo[piles[0]!]!.bet
        this.fx('galaSparks', () => { gsap.delayedCall(0.35, () => { this.sfx(() => sound('clack', 1.1)); burst(w, [at[0], 0.12, at[1]], 14, 'mint', { sp0: 0.3, sp1: 1.1 }) }) })
        paid.push(flyChips(w, null, { kind: 'bet', place: piles[0]! }, each, { p0: this.st.bankTop(), p1: this.pileTop(piles[0]!), max: o.max ?? 10, minN: o.minN ?? 8, arc: (o.arc ?? 1.0) * 1.2, stagger: 0.03, spread: 0.7, collide: true, sparks: !this.reduced }))
        this.log('galaPay', { text: String(each) })
      }, undefined, t + 0.55)
      t += 0.6
    }
    if (!o.quiet) tl.call(() => this.gain(pay), undefined, t + 0.7)
    // the circle runs to the balance once the house's chips are in it
    tl.call(() => {
      this.collects.push(Promise.all(paid).then(() => {
        const amount = piles.reduce((n, p) => n + w.piles.bet[p]!.shown, 0)
        this.log('collect', { text: String(amount) })
        const flights = piles.map((p) => flyChips(w, { kind: 'bet', place: p }, null, w.piles.bet[p]!.shown, { p0: this.pileTop(p), p1: this.st.balanceTop(), max: 12, arc: 0.7, stagger: 0.025 }))
        this.balance(this.shown + bet + pay, 1.0)
        return Promise.all(flights).then(() => undefined)
      }))
    }, undefined, t + 1.25)
    return t + 2.2
  }

  private async win(h: number, hd: MyHand, rung: Rung): Promise<void> {
    const st = this.st, w = this.w
    const pay = hd.delta + hd.toll
    const cards = this.cards(h), n = cards.length
    const tl = gsap.timeline()
    const homes = new Map<CardObj, Pose>()
    let t = 0
    w.lamp.ti = 1.08
    if (rung === 'blackjack') {
      // the biggest common layer: the room dims, the two rise and light, gold bridges them, cast brass slams, leaf flies
      tl.call(() => this.log('dim'), undefined, 0)
      tl.to(w.fx, { dim: 0.3, duration: 0.5 }, 0)
      cards.forEach((o, j) => this.rise(tl, o, 0.1 + j * 0.14, 0.34, j, homes))
      tl.call(() => {
        const [a, b] = [cards[0], cards[1]]
        if (a && b) this.fx('arc', () => { const tw = arcTrail(w, edge(a), edge(b), 0.9, 0.5, undefined, 2); if (tw) st.track(tw); this.sfx(() => sound('whoosh', 0.45, 600, 2200, 0.12)) })
      }, undefined, 0.5)
      tl.call(() => {
        this.stamp(st.words.natural, { size: 0.92, hold: 1.7, wave: true })
        this.fx('hitstop', () => hitstop(w, 80))
        this.shake(0.32)
        this.sfx(() => sound('fanfare'))
        this.log('fanfare')
        this.leaf(80)
      }, undefined, 1.0)
      t = this.payAndCollect(tl, 1.7, h, pay, { max: 26, minN: 22, arc: 1.3, stagger: 0.022, sparks: true })
    } else if (rung === 'double') {
      // the double: the sideways card rises and lights, rings climb from it in three notes, a bigger rain of chips
      const o = cards[n - 1]
      if (o) this.rise(tl, o, 0.1, 0.3, 0, homes)
      tl.call(() => { if (o) this.fx('rings', () => ringRise(w, topOf(o, 0.1), 3)); this.note(0) }, undefined, 0.3)
      tl.call(() => this.note(2), undefined, 0.46)
      tl.call(() => this.note(4), undefined, 0.62)
      tl.call(() => { this.stamp(st.words.doubled, { size: 0.78, hold: 1.2, wave: true, rot: -0.08 }); this.shake(0.18); this.leaf(30) }, undefined, 0.75)
      t = this.payAndCollect(tl, 1.3, h, pay, { max: 16, minN: 14, sparks: true })
    } else if (rung === 'twenty_one') {
      // twenty-one in three or more: rings rise from each card in turn on a climbing note, then the number in brass
      cards.forEach((o, j) => tl.call(() => {
        o.gold = 1
        this.fx('rings', () => { ringRise(w, topOf(o, 0.1), 2); burst(w, topOf(o, 0.06), 8, 'glint', { sp0: 0.1, sp1: 0.6 }) })
        this.note(j)
      }, undefined, 0.1 + j * 0.17))
      const t1 = 0.2 + n * 0.17
      tl.call(() => { this.stamp(String(this.r.target), { size: 1.0, hold: 1.2, wave: true }); this.sfx(() => sound('chord')); this.log('chord'); this.shake(0.2); this.leaf(36) }, undefined, t1)
      t = this.payAndCollect(tl, t1 + 0.6, h, pay, { max: 12, minN: 10, sparks: true })
    } else {
      // the common win, already rich: each card catches the light in turn, the sum in brass, the chips with a clack
      cards.forEach((o, j) => {
        tl.call(() => { st.sheen(o, 0.9); this.sfx(() => sound('tick', j)); this.log('light') }, undefined, 0.05 + j * 0.12)
        tl.to(o, { gold: 1.25, duration: 0.12 }, 0.05 + j * 0.12)
        tl.to(o, { gold: 0.7, duration: 0.4 }, 0.2 + j * 0.12)
      })
      const t1 = 0.15 + n * 0.1
      const bust = rung === 'dealer_bust'
      if (bust) {
        tl.call(() => this.fx('sparks', () => {
          for (const d of w.cards.values()) if (d.vis && d.key.startsWith('d:')) burst(w, topOf(d, 0.03), 6, 'spark', { sp0: 0.4, sp1: 1.4 })
          this.sfx(() => sound('clack', 1))
        }), undefined, t1)
      }
      tl.call(() => this.stamp(st.words.plus(st.words.format(pay)), { size: 0.62, hold: 1.0, wave: bust }), undefined, t1 + 0.5)
      t = this.payAndCollect(tl, t1, h, pay, { sparks: bust, quiet: true })
    }
    tl.call(() => {
      for (const o of cards) {
        st.track(gsap.to(o, { gold: 0, duration: 0.5 }))
        const home = homes.get(o)
        if (home) st.moveCard(o, home, { dur: 0.35, arc: 0, ease: 'power2.inOut' })
      }
      st.track(gsap.to(w.fx, { dim: 0, duration: 0.6 }))
      w.lamp.ti = 1
    }, undefined, t)
    tl.to({}, { duration: 0.4 }, t)
    await st.done(tl)
    await Promise.all(this.collects.splice(0))
  }

  private note(i: number): void {
    this.sfx(() => sound('ping', i))
    this.log('note')
  }

  private async lose(h: number): Promise<void> {
    const st = this.st, w = this.w
    for (const o of this.cards(h)) st.track(gsap.to(o, { light: -0.35, duration: st.fast ? 0.001 : 0.4 }))
    this.log('dark')
    this.sfx(() => sound('thud', 0.5))
    this.log('thud')
    const piles = this.piles(h)
    const amount = piles.reduce((n, p) => n + w.piles.bet[p]!.shown, 0)
    const flights = piles.map((p) => flyChips(w, { kind: 'bet', place: p }, null, w.piles.bet[p]!.shown, { p0: this.pileTop(p), p1: st.bankTop(), max: 8, arc: 0.6, stagger: 0.035 }))
    this.log('toBank', { text: String(amount) })
    this.gain(-this.r.hands[h]!.bet)
    await Promise.all(flights)
    await st.sleep(0.4)
  }

  private async push(h: number): Promise<void> {
    const st = this.st, w = this.w
    this.stamp(st.words.push, { y: 0.4, size: 0.5, hold: 0.9, quiet: true })
    this.sfx(() => sound('click'))
    await st.sleep(0.5)
    const piles = this.piles(h)
    const amount = piles.reduce((n, p) => n + w.piles.bet[p]!.shown, 0)
    const flights = piles.map((p) => flyChips(w, { kind: 'bet', place: p }, null, w.piles.bet[p]!.shown, { p0: this.pileTop(p), p1: st.balanceTop(), max: 8, arc: 0.6, stagger: 0.03 }))
    this.log('back', { text: String(amount) })
    this.balance(this.shown + this.r.hands[h]!.bet, 0.6)
    await Promise.all(flights)
    await st.sleep(0.3)
  }

  /** The cursed card's toll: one chip floats from my balance to the house, and the cartouche says it. */
  private async toll(amount: number): Promise<void> {
    const st = this.st, w = this.w
    st.hooks.message(st.words.toll(amount))
    this.log('toll', { text: String(amount) })
    if (!this.reduced) burst(w, st.balanceTop(), 10, 'mint', { sp0: 0.2, sp1: 0.8 })
    this.log('chip')
    await flyChips(w, null, null, amount, { p0: st.balanceTop(), p1: st.bankTop(), max: 1, dur: 1.2, arc: 1.3 })
    this.balance(this.shown - amount, 0.5)
    this.gain(-amount)
    await st.sleep(0.3)
  }

  /** My Carta amaldiçoada+ caught the crupiê: the house pays me one more bet, straight to my balance. */
  private async bonus(amount: number): Promise<void> {
    const st = this.st, w = this.w
    st.hooks.message(st.words.bonus(null, amount))
    this.log('bonus', { text: String(amount) })
    this.sfx(() => { sample('chips-handle', 0.5); sound('ping', 4) })
    if (!this.reduced) burst(w, st.bankTop(), 14, 'mint', { sp0: 0.2, sp1: 1.0 })
    await flyChips(w, null, null, amount, { p0: st.bankTop(), p1: st.balanceTop(), max: 6, dur: 0.9, arc: 1.1, stagger: 0.05 })
    this.balance(this.shown + amount, 0.5)
    this.gain(amount)
    await st.sleep(0.4)
  }

  /** Both hands of a split won. */
  private async both(): Promise<void> {
    this.log('both')
    this.stamp(this.st.words.both, { size: 0.8, hold: 1.2, wave: true })
    this.sfx(() => sound('streak', 2))
    this.leaf(40)
    this.shake(0.15)
    await this.st.sleep(1.2)
  }

  /** A streak adds its own layer: a climbing arpeggio, more gold, the camera leaning in; five in a row
   * darkens the room under a spotlight on my cards. */
  private async streak(k: number): Promise<void> {
    const st = this.st, w = this.w, big = k >= 5
    this.log('streak', { text: String(k) })
    this.sfx(() => sound('streak', Math.min(k, 8)))
    this.log('arpeggio')
    this.leaf(30 + Math.min(k, 6) * 22)
    this.shake(0.12 + Math.min(k, 6) * 0.04)
    const tl = gsap.timeline()
    if (!this.reduced) {
      tl.to(w.fx, { zoom: 0.02 + Math.min(k, 6) * 0.008, duration: 0.3, ease: 'power2.out' }, 0).to(w.fx, { zoom: 0, duration: 0.8, ease: 'power2.inOut' }, 0.3)
      this.log('zoom')
    }
    this.stamp(st.words.streak(k), { size: big ? 0.86 : 0.7, hold: 1.3, wave: true, cere: big })
    if (big) {
      const [cx, cz] = this.c.my.cards
      w.fx.spot = [cx, cz + 0.3, 2.2]
      w.fx.spotK = 0
      tl.to(w.fx, { dim: 0.45, spotK: 0.7, duration: 0.6 }, 0).to(w.fx, { dim: 0, spotK: 0, duration: 0.8 }, 1.8)
      tl.call(() => { w.fx.spot = null }, undefined, 2.6)
      this.log('dim')
      this.log('spot')
      this.sfx(() => sound('gong'))
      this.log('gong')
      this.fx('rain', () => leafRain(w, 120, 2.2))
    }
    tl.to({}, { duration: big ? 2.6 : 1.4 }, 0)
    await st.done(tl)
  }
}

const st0 = (st: Stage): number => st.model.seats[0]!.seat
const topOf = (o: CardObj, y = 0.06): Vec3 => [o.p[0], o.p[1] + y, o.p[2]]
const edge = (o: CardObj): Vec3 => [o.p[0], o.p[1] + 0.05, o.p[2] + 0.42 * o.s]

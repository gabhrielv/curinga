/** Every moment of a round of 21 as motion on the table (spec §5.7), from the approved mockup
 * (`21-motor/play21.js`): the deal from the shoe, the crupiê's peek, each seat's action (a bot's card
 * large on the middle stage first, the double's card sideways, the split pair sliding apart, the
 * bust, the insurance's card back to the shoe), the crupiê's play, the results on the plates, my
 * settlement and the sweep. Each call returns when the table may go on; `skip` finishes whatever
 * plays. The stage decides no rule: the controller tells it what happened, from the server's views.
 *
 * The stage keeps `m`, the table as it has told it so far, and lays every card where that model puts
 * it (place.ts `allPoses`), as the mockup's `relayout` did. */

import gsap from 'gsap'
import type { ChaosEventView } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import { clamp, lerp, Q, type Vec3 } from '../../kit/render/math'
import { jokerCell } from '../../kit/render/art'
import { arcTrail, burst, flyChips, hitstop, rnd, shake, stamp, type StampOptions, updateFlyers } from '../../kit/scene/effects'
import type { Beat, CardObj, Sign, World } from '../../kit/scene/world'
import type { BlackjackScene } from './BlackjackScene'
import { type ActKind, handLabel, houseLine, LABEL, type LiveEvent, seatLine, type Words } from './labels'
import { CARD_W, type Layout, pileBases } from './layout'
import { EVENT, type HandModel, type HoleLook, marksLeft, marksOf, type TableModel } from './model'
import { allPoses, BLADE_YAW, cardOf, clearArc, dealerKey, downQ, faceCell, FIVE_MINT, FLAG_UP, handKey, handPile, handPiles, holeLooks, JOKER, JOKER_MINT, jokerValueOf, myPlateSign, myPlateSpots, PEEK_BEND, peekPose, type Pose, secondPile, shoeTop, stackTop, stagePose, type Table21 } from './place'

const PI = Math.PI
type Anim = gsap.core.Animation

interface MoveOptions { dur?: number; arc?: number; spin?: number; ease?: string; delay?: number; turnEase?: string; onStart?: () => void; onComplete?: () => void }

/** What the stage tells the room's HUD while it plays (the controller fills them in). */
export interface StageHooks {
  /** A short message on the cartouche's second line. */
  message(text: string): void
  /** The turn pill says a moment (null: back to the view's). */
  pill(text: string | null): void
  live(e: LiveEvent): void
  /** My balance runs from one sum to another over ms. */
  balance(from: number, to: number, ms: number): void
  /** The "+N" or "−N" beside my balance for a moment. */
  gain(amount: number): void
  /** Where a card flies to reach the cartouche, on the felt (null: the top of the screen). */
  cartouche(): Vec3 | null
  /** The cartouche lights: an event enters, a played card lands in it. */
  fire(): void
  /** Own-turn rules: a collective card enters in the middle of the round, and the cartouche names it at once. */
  rule(e: ChaosEventView): void
}

const NO_HOOKS: StageHooks = { message: () => {}, pill: () => {}, live: () => {}, balance: () => {}, gain: () => {}, cartouche: () => null, fire: () => {}, rule: () => {} }

export class Stage {
  readonly scene: BlackjackScene
  hooks: StageHooks = NO_HOOKS
  /** The table as the staging has told it so far (the view before, changed moment by moment). */
  m: TableModel | null = null
  /** Cards shown large on the middle stage now (key to sideways). */
  readonly onStage = new Map<string, boolean>()
  /** True while a view waits its turn behind the staging: a bot's card skips the stage, a hold ends. */
  waiting: () => boolean = () => false
  /** How fast what is staged from now plays (a backlog in front of my turn plays four times as fast). */
  speedK = 1
  /** The steps of my ladder and of the match's end, in order (the tests read them; null: not kept). */
  ladderLog: Beat[] | null = null
  private readonly live = new Set<Anim>()
  private holdTl: Anim | null = null
  private paused = false
  private serial = 0

  constructor(scene: BlackjackScene) {
    this.scene = scene
  }

  get w(): World { return this.scene.world }
  get t(): Table21 { return this.scene.table! }
  get c(): Layout { return this.scene.layout! }
  get words(): Words { return this.scene.words }
  /** The model being told (the scene's until a tell starts). */
  get model(): TableModel { return this.m ?? this.scene.model! }

  /* ---------- timelines ---------- */
  track<T extends Anim>(tl: T): T {
    this.live.add(tl)
    if (this.speedK !== 1) tl.timeScale(this.speedK)
    if (this.paused) tl.pause()
    const prev = tl.eventCallback('onComplete')
    tl.eventCallback('onComplete', (...a: unknown[]) => { this.live.delete(tl); if (prev) (prev as (...x: unknown[]) => void)(...a) })
    return tl
  }

  /** Resolves when the animation ends (at once in reduced motion or a skip). */
  done(tl: Anim | null): Promise<void> {
    if (!tl) return Promise.resolve()
    if (this.fast) { tl.progress(1); return Promise.resolve() }
    return new Promise((resolve) => {
      const prev = tl.eventCallback('onComplete')
      tl.eventCallback('onComplete', (...a: unknown[]) => { this.live.delete(tl); if (prev) (prev as (...x: unknown[]) => void)(...a); resolve() })
      this.track(tl)
      if (tl.progress() >= 1) resolve()
    })
  }

  sleep(s: number): Promise<void> {
    if (this.fast || s <= 0) return Promise.resolve()
    return this.done(gsap.timeline().to({}, { duration: s }))
  }

  /** A card's moment on the stage: it ends early when a view arrives behind it. */
  async hold(s: number): Promise<void> {
    if (this.fast || this.waiting()) return
    const tl = gsap.timeline().to({}, { duration: s })
    this.holdTl = tl
    await this.done(tl)
    this.holdTl = null
  }

  /** A view arrived: a hold on the stage ends now. */
  haste(): void { this.holdTl?.progress(1) }

  /** No time passes: reduced motion, or a skip in progress. */
  get fast(): boolean { return this.w.reduced || this.w.instant }

  /** Finishes whatever plays now, and everything staged until `release`. */
  skip(): void {
    this.w.instant = true
    for (let i = 0; i < 20 && this.live.size; i++) for (const tl of [...this.live]) tl.progress(1)
    this.land()
  }

  /** Every chip in the air lands now. */
  land(): void {
    for (const f of this.w.flyers) f.t = Math.max(f.t, f.dur)
    updateFlyers(this.w, 0)
  }

  /** Staging takes its time again. */
  release(): void { this.w.instant = false }

  kill(): void {
    for (const tl of [...this.live]) tl.kill()
    this.live.clear()
  }

  /** Paused: every staging timeline and the world's motion stand still. */
  pause(on: boolean): void {
    this.paused = on
    for (const tl of this.live) { if (on) tl.pause(); else tl.resume() }
    this.w.timeScale = on ? 0 : 1
  }

  get busy(): boolean { return this.live.size > 0 || this.w.flyers.length > 0 }

  /** Records a moment (the tests read the world's trace). */
  beat(step: string, o: { text?: string; cards?: string[]; at?: Vec3; sig?: boolean } = {}): void {
    this.w.trace?.push({ step, ...o })
  }

  /* ---------- cards ---------- */
  /** Where every card of the told model lies now. */
  spots(): Map<string, Pose> {
    const m = this.model
    const chars = this.words.format(m.seats[0]?.chips ?? 0).length
    return new Map(allPoses(this.c, m, chars, this.onStage, this.t).map((sp) => [sp.key, sp.pose]))
  }

  /** A card along an arc, turning from its pose to another; seen from above, height reads as size. The
   * arc rises as much as the turn needs for no corner to pass through the felt (`clearArc`). */
  moveCard(c: CardObj, to: Pose, o: MoveOptions = {}): gsap.core.Tween {
    let from = { p: [...c.p] as Vec3, q: [...c.q] as typeof c.q, s: c.s, light: c.light }
    const st = { u: 0 }
    const spin = o.spin ?? 0
    let arc = o.arc ?? 0.3
    const turnEase = o.turnEase ? gsap.parseEase(o.turnEase) : null
    const tw = gsap.to(st, {
      u: 1, duration: this.fast ? 0.001 : (o.dur ?? 0.32), ease: o.ease ?? 'power2.out', delay: o.delay ?? 0,
      onStart: () => {
        from = { p: [...c.p] as Vec3, q: [...c.q] as typeof c.q, s: c.s, light: c.light }
        arc = Math.max(o.arc ?? 0.3, clearArc(from, to, turnEase ?? undefined))
        c.vis = true
        o.onStart?.()
      },
      onUpdate: () => {
        const u = st.u
        c.p = [lerp(from.p[0], to.p[0], u), lerp(from.p[1], to.p[1], u) + Math.sin(u * PI) * arc, lerp(from.p[2], to.p[2], u)]
        let q = Q.slerp(from.q, to.q, turnEase ? turnEase(u) : u)
        if (spin) q = Q.mul(Q.axis(0, 1, 0, spin * (1 - u)), q)
        c.q = q
        c.s = lerp(from.s, to.s, u)
        c.light = lerp(from.light, to.light, u)
      },
      ...(o.onComplete ? { onComplete: o.onComplete } : {}),
    })
    c.moves.push(tw)
    if (c.moves.length > 12) c.moves = c.moves.filter((t) => t.isActive())
    return this.track(tw)
  }

  /** Every card slides to where the told model now wants it (a hand grew, a pair split, the turn moved on). */
  relayout(dur = 0.28, except: ReadonlySet<string> = new Set()): void {
    for (const [key, pose] of this.spots()) {
      const o = this.w.cards.get(key)
      if (!o || except.has(key)) continue
      const d = Math.hypot(o.p[0] - pose.p[0], o.p[1] - pose.p[1], o.p[2] - pose.p[2]) + Math.abs(o.s - pose.s) + (1 - Math.abs(o.q[0] * pose.q[0] + o.q[1] * pose.q[1] + o.q[2] * pose.q[2] + o.q[3] * pose.q[3])) * 4 + Math.abs(o.light - pose.light) * 0.2
      // one at its place already stays, unless an earlier move is about to take it elsewhere
      if (d < 0.003 && !o.moves.some((mv) => mv.progress() < 1)) continue
      this.moveCard(o, pose, { dur, arc: 0, ease: 'power2.inOut' })
    }
  }

  /** A card's face once it is known. */
  setFace(c: CardObj, code: string | null): void {
    c.code = code
    c.cell = code === null ? c.back : faceCell(code)
  }

  /** A card from the shoe to its place in the told model (the model already holds it). */
  give(key: string, code: string | null, o: MoveOptions = {}): Promise<CardObj> {
    const c = cardOf(this.w, key, code)
    const pose = this.spots().get(key)
    c.p = shoeTop(this.c); c.q = downQ(-0.32); c.s = 0.85; c.light = 0; c.vis = true
    this.relayout(0.25, new Set([key]))
    if (!pose) return Promise.resolve(c)
    // the Curinga's joker leaves the shoe slower and higher, in mint, and the bell on the shoe rings
    const jk = code === JOKER
    if (jk) this.jokerLeaves(c, pose)
    const k = jk ? 1.4 : 1
    return this.done(this.moveCard(c, pose, { dur: (o.dur ?? 0.34) * k, arc: (o.arc ?? 0.45) * (jk ? 1.5 : 1), ease: 'power2.out', spin: o.spin ?? 0, onStart: () => { c.vis = true; sample('card-slide', 0.5); o.onStart?.() } })).then(() => {
      if (!this.fast) sample('card-place', 0.45)
      if (jk) { if (this.fast) c.mint = JOKER_MINT; else this.track(gsap.to(c, { mint: JOKER_MINT, duration: 0.6 })) }
      return c
    })
  }

  /** The joker's flight: a mint trail from the shoe and the bell's ring. */
  private jokerLeaves(c: CardObj, pose: Pose): void {
    c.mint = this.fast ? JOKER_MINT : 0.6
    if (this.fast) return
    sound('bell')
    this.track(gsap.fromTo(this.t.objects, { bellSwing: 1 }, { bellSwing: 0, duration: 0.9, ease: 'power2.out' }))
    arcTrail(this.w, shoeTop(this.c), [pose.p[0], 0.1, pose.p[2]], 0.7, 0.45, [0.4, 2.6, 2.0], 1.4)
  }

  /** The jokers of a hand: each index clicks a value at a time, 0.06 s a step, to what the joker counts
   * now (as the told model says), like the Limite móvel's dial; a mint puff when it gets there. */
  async jokerSync(place: number, h: number): Promise<void> {
    const s = this.model.seats[place], hd = s?.hands[h]
    if (!s || !hd) return
    let j = 0
    for (const [k, code] of hd.cards.entries()) {
      if (code !== JOKER) continue
      const v = hd.jokers[j++] ?? 11, o = this.w.cards.get(handKey(s.seat, h, k))
      if (!o) continue
      const from = jokerValueOf(o.cell)
      if (v === from) continue
      const dir = v > from ? 1 : -1, base = o.light
      for (let x = from + dir; dir > 0 ? x <= v : x >= v; x += dir) {
        o.cell = jokerCell(x)
        if (!this.fast) {
          sound('click'); sound('tick', Math.abs(x - from))
          this.track(gsap.fromTo(o, { light: base + 0.35 }, { light: base, duration: 0.2 }))
        }
        await this.sleep(0.06)
      }
      if (!this.fast) burst(this.w, [o.p[0], o.p[1] + 0.04, o.p[2]], 8, 'mint', { sp0: 0.15, sp1: 0.7 })
      this.beat('joker', { text: `s${s.seat}:${v}` })
    }
  }

  /** The peek mirror catches the light (a glint and the lens's chime) while it stands by the box. */
  private mirrorGlint(): void {
    if (this.t.objects.mirror < 0.5 || this.fast) return
    const [x, z] = this.c.objects.mirror
    burst(this.w, [x, 0.12, z], 6, 'glint', { sp0: 0.05, sp1: 0.4 })
    sound('lens')
  }

  /** A quick glint along a card. */
  sheen(o: CardObj, k = 1): void {
    if (this.w.reduced) return
    const base = o.light
    this.track(gsap.timeline().to(o, { light: base + 0.9 * k, duration: 0.07 }).to(o, { light: base, duration: 0.45, ease: 'power2.out' }))
    burst(this.w, [o.p[0], o.p[1] + 0.08, o.p[2] + 0.4 * o.s], Math.round(5 + 5 * k), 'glint', { sp0: 0.2, sp1: 0.9 })
  }

  stamp(text: string, o: StampOptions): gsap.core.Timeline {
    const R = this.scene.renderer
    return this.track(stamp(this.w, (t) => R.stampTexture(t), (x, y, z) => R.toScreen(x, y, z), text, o))
  }

  /* ---------- the plates, the turn ---------- */
  private sign(place: number): Sign | null { return this.w.signs[place] ?? null }
  private seatOf(place: number): number { return this.model.seats[place]?.seat ?? place }

  /** A word engraved on a seat's plate (place 7: the crupiê's) for a while, or until the round is told (`hold`), with a knock of brass. */
  plateSay(place: number, text: string | null, k = 0.3, hold = true): void {
    const sg = this.sign(place)
    if (!sg) return
    sg.say = text
    this.t.dirty.add(place)
    this.scene.drawLabels()
    if (text === null) return
    this.beat('say', { text: `${place === LABEL.house ? 'd' : `s${this.seatOf(place)}`}:${text}` })
    if (this.w.reduced) return
    this.track(gsap.fromTo(sg, { pop: 0.08 + k * 0.12 }, { pop: 0, duration: 0.5, ease: 'back.out(3)' }))
    sound('stamp', clamp(0.45 + k, 0.45, 1.2))
    if (!hold) gsap.delayedCall(1.6, () => { if (sg.say === text) { sg.say = null; this.t.dirty.add(place); this.scene.drawLabels() } })
  }

  /** A seat's medallion shows the figures of its cards that last (none for the seat at the foot). */
  markSeat(place: number, marks: string[]): void {
    const s = this.model.seats[place], t = this.t
    if (!s || place === 0) return
    s.marks = marks
    if ((t.marks[place] ?? []).join() === marks.join()) return
    t.marks[place] = [...marks]
    t.dirty.add(place)
    this.scene.drawLabels()
  }

  /** The lamp leans to whoever acts ('d': the crupiê), its plate and medallion light; nothing lights the felt. */
  lean(who: number | 'd' | null): void {
    const L = this.w.lamp, c = this.c
    if (who === 0) { L.tx = 0; L.tz = -2.4 }
    else if (who === 'd') { L.tx = c.dealer.cards[0] * 0.3; L.tz = c.dealer.cards[1] * 0.3 }
    else if (who !== null && c.places[who]) { L.tx = c.places[who]!.tag[0] * 0.3; L.tz = c.places[who]!.tag[1] * 0.3 }
    else { L.tx = 0; L.tz = 0.3 }
    this.w.signs.forEach((sg, i) => { if (sg && i < LABEL.myHand) sg.on = (who === 'd' ? i === LABEL.house : i === who && i !== 0) ? 0.75 : 0 })
  }

  /** The plates say what the told model holds: each seat's line, the crupiê's total. */
  engrave(): void {
    const m = this.model, w = this.w, t = this.t
    m.seats.forEach((s, place) => {
      const sg = w.signs[place]
      if (!place || !sg) return
      const sub = seatLine(s, m.target, this.words)
      if (sub !== sg.sub) { sg.sub = sub; t.dirty.add(place) }
    })
    const house = w.signs[LABEL.house]
    const line = houseLine(m, this.words)
    if (house && line !== house.sub) { house.sub = line; t.dirty.add(LABEL.house) }
    this.myPlates()
  }

  /** My hands' plates as the told model has them: a split's two, or the waiting ones of three or four. */
  myPlates(): void {
    const m = this.model, w = this.w, t = this.t
    const plates = new Set(myPlateSpots(this.c, m).map((sp) => sp.h))
    for (let h = 0; h < 4; h++) {
      const i = LABEL.myHand + h, old = w.signs[i]
      if (!plates.has(h)) { w.signs[i] = null; continue }
      const sg = myPlateSign(m, h, this.words)
      if (!old || old.name !== sg.name || old.sub !== sg.sub) t.dirty.add(i)
      w.signs[i] = sg
    }
    this.scene.drawLabels()
  }

  /** The settlement shows my hand h large in my band while its rung plays (three or four hands). */
  async focus(h: number): Promise<void> {
    this.model.focus = h
    this.relayout(0.35)
    this.myPlates()
    await this.sleep(0.3)
  }

  /** My turn moved on to my next hand (three or four): it slides down large, the one done goes up small. */
  async myTurnTo(h: number): Promise<void> {
    this.turn(0, h)
    this.relayout(0.4)
    this.myPlates()
    await this.sleep(0.4)
  }

  /** My bet is in: its stack stands in my circle, the tray leaves my rail. */
  myBet(amount: number): void {
    const m = this.model, w = this.w
    const me = m.seats[0]
    if (!me || m.spectator) return
    me.bet = amount
    m.betting = false
    w.piles.bet[0]!.shown = amount
    w.geo[0]!.bet = pileBases(this.c, false)[0]
    this.t.tray = []
  }

  /** The turn moves: to a seat's hand, to the crupiê, or to nobody. */
  turn(place: number | null, hand = 0): void {
    const m = this.model
    m.turn = place === null ? null : { place, hand }
    this.lean(place)
  }

  /* ---------- the deal ---------- */
  /** The cards leave the shoe one by one in play order, two rounds, the crupiê's hole card face down;
   * then mine catch the light. `hands`: each seat's two cards, by seat; `up` the crupiê's upcard; `hole`
   * the hole card a Carta virada shows (open for the table, or frosted for my eyes only). A joker's
   * index clicks to what it counts once the cards are down. */
  async deal(hands: { seat: number; cards: string[]; final: HandModel }[], up: string, upTotal: number | null, hole: { code: string; look: HoleLook } | null = null): Promise<void> {
    const m = this.model, c = this.c
    const placeOf = (seat: number) => c.placeOf(seat)
    for (const s of m.seats) s.hands = []
    m.dealer = { cards: [], total: null, hole: null }
    m.betting = false
    m.phase = 'playing'
    this.t.tray = []
    const order = [...hands].sort((a, b) => a.seat - b.seat)
    const flights: Promise<CardObj>[] = []
    const dealt: string[] = []
    this.hooks.live({ kind: 'deal', round: m.round })
    for (let r = 0; r < 2; r++) {
      for (const h of order) {
        const s = m.seats[placeOf(h.seat)]
        if (!s) continue
        if (!s.hands[0]) s.hands[0] = blankHand(s.bet ?? 0)
        const code = h.cards[r]!
        s.hands[0].cards.push(code)
        dealt.push(code)
        const card = this.give(handKey(h.seat, 0, r), code, { dur: 0.3, arc: 0.35 })
        // the five-card rule's dots light with my cards as they land
        flights.push(placeOf(h.seat) === 0 ? card.then((o) => { this.marks(); return o }) : card)
        await this.sleep(0.1)
      }
      const code = r === 0 ? up : (hole?.code ?? null)
      m.dealer.cards.push(code)
      if (r === 1) m.dealer.hole = hole?.look ?? null
      dealt.push(code !== null && !(r === 1 && hole?.look === 'frost') ? code : '?')
      flights.push(this.give(dealerKey(r), code, { dur: 0.3, arc: 0.35 }))
      if (r === 1) holeLooks(this.w.cards.get(dealerKey(1))!, m.dealer.hole)
      await this.sleep(0.1)
    }
    await Promise.all(flights)
    for (const h of order) { const hd = m.seats[placeOf(h.seat)]?.hands[0]; if (hd) Object.assign(hd, { ...h.final, cards: [...hd.cards] }) }
    m.dealer.total = upTotal
    this.engrave()
    for (const h of order) await this.jokerSync(placeOf(h.seat), 0)
    // the Carta virada: the open hole card shines; the frosted one puffs, and the cartouche says only I see it
    const hc = this.w.cards.get(dealerKey(1))
    if (hc && m.dealer.hole) {
      if (!this.fast) {
        if (m.dealer.hole === 'mint') this.sheen(hc, 0.8)
        burst(this.w, [hc.p[0], hc.p[1] + 0.04, hc.p[2]], m.dealer.hole === 'mint' ? 10 : 8, 'mint', { sp0: m.dealer.hole === 'mint' ? 0.2 : 0.15, sp1: m.dealer.hole === 'mint' ? 0.8 : 0.6 })
      }
      this.mirrorGlint()
      if (m.dealer.hole === 'frost') this.hooks.message(this.words.short(EVENT.faceUp, {}, 'me'))
      this.beat('mirror', { text: 'glint' })
    }
    const mine = m.seats[0]?.hands[0]
    if (mine && !m.spectator) mine.cards.forEach((_, k) => {
      const o = this.w.cards.get(handKey(m.seats[0]!.seat, 0, k))
      if (!o || this.w.reduced) return
      gsap.delayedCall(0.05 + k * 0.1, () => this.sheen(o, 0.6))
      this.track(gsap.fromTo(o, { gold: 0.8 }, { gold: 0, duration: 0.8 }))
    })
    this.beat('deal', { cards: dealt, sig: !this.w.instant })
  }

  /** The hands the deal already settled (a natural): a bot's plate says so and its cards shine. */
  naturals(): void {
    const m = this.model
    m.seats.forEach((s, place) => {
      const hd = s.hands[0]
      if (!hd || s.hands.length !== 1 || hd.cards.length !== 2 || !hd.stood || hd.total !== m.target) return
      if (place !== 0) this.plateSay(place, this.words.natural, 0.6)
      for (const [k] of hd.cards.entries()) { const o = this.w.cards.get(handKey(s.seat, 0, k)); if (o) this.sheen(o, place ? 0.8 : 1) }
    })
  }

  /* ---------- the crupiê ---------- */
  /** The peek: the hole card's corner lifts, the house looks, and it lies back (no heartbeat). With a
   * natural the hole card turns at once, and the crupiê's plate says it with a knock. */
  async peek(natural: boolean, hole: string | null): Promise<void> {
    const c = this.w.cards.get(dealerKey(1))
    if (!c) return
    if (this.model.dealer.hole === 'mint') {
      // the Carta virada laid it open: no peek; a natural shows at once
      if (!natural) return
      this.model.dealer.hole = null
      if (this.fast) c.mint = 0; else this.track(gsap.to(c, { mint: 0, duration: 0.6 }))
      this.housePop(0.18)
      sound('stamp', 1.1)
      shake(this.w, 0.2)
      this.beat('peek', { text: 'natural', sig: !this.w.instant })
      return
    }
    this.lean('d')
    this.hooks.pill(this.words.peek)
    const base = this.spots().get(dealerKey(1))!
    const tl = gsap.timeline()
    tl.to(c, { bend: PEEK_BEND, duration: 0.32, ease: 'power2.out' }, 0.15)
    tl.add(this.moveCard(c, peekPose(base), { dur: 0.34, arc: 0 }), 0.15)
    tl.call(() => sample('card-slide', 0.22), undefined, 0.16)
    tl.to({}, { duration: 0.6 })
    await this.done(tl)
    if (!natural) {
      const t2 = gsap.timeline()
      t2.to(c, { bend: 0, duration: 0.28 }, 0)
      t2.add(this.moveCard(c, base, { dur: 0.28, arc: 0 }), 0)
      t2.call(() => sample('card-place', 0.3))
      await this.done(t2)
      c.bend = 0
    } else {
      c.bend = 0
      await this.revealHole(hole, true)
      this.housePop(0.18)
      sound('stamp', 1.1)
      shake(this.w, 0.2)
    }
    this.hooks.pill(null)
    this.beat('peek', { text: natural ? 'natural' : 'none', sig: !this.w.instant })
  }

  private housePop(k: number): void {
    const sg = this.sign(LABEL.house)
    if (sg && !this.w.reduced) this.track(gsap.fromTo(sg, { pop: k }, { pop: 0, duration: 0.6, ease: 'back.out(3)' }))
  }

  /** The hole card turns: slowly on the crupiê's turn, fast on its natural. */
  async revealHole(code: string | null, fast = false): Promise<void> {
    const m = this.model, c = this.w.cards.get(dealerKey(1))
    if (!c || !code) return
    if (m.dealer.hole === 'mint') {
      // the Carta virada laid it open: it only lights
      m.dealer.hole = null
      this.sheen(c, 0.9)
      if (this.fast) c.mint = 0; else { this.track(gsap.to(c, { mint: 0, duration: 0.6 })); sound('chord') }
      await this.sleep(0.45)
      this.beat('hole', { cards: [code], text: 'lit', sig: !this.w.instant })
      return
    }
    // frosted for my eyes only: the glass clears first, then it turns for everyone
    if (m.dealer.hole === 'frost') {
      m.dealer.hole = null
      await this.done(gsap.timeline().to(c, { burn: 0, mint: 0, duration: 0.35, ease: 'power2.in' }))
      c.burn = 0; c.mint = 0
      if (!this.fast) sound('lens')
    }
    m.dealer.cards[1] = code
    this.setFace(c, code)
    const pose = this.spots().get(dealerKey(1))!, d = fast ? 0.5 : 1.05
    const tl = gsap.timeline()
    tl.to(c, { bend: 0.5, duration: 0.25 }, 0)
    tl.add(this.moveCard(c, pose, { dur: d, arc: 0.4, ease: 'power2.inOut', turnEase: 'power3.inOut', onStart: () => sample('card-slide', 0.4) }), 0.08)
    tl.to(c, { bend: 0, duration: 0.3 }, d - 0.15)
    tl.call(() => sample('card-place', 0.55), undefined, d + 0.08)
    await this.done(tl)
    c.bend = 0
    this.beat('hole', { cards: [code], text: fast ? 'fast' : 'slow', sig: !this.w.instant })
  }

  /** The crupiê's turn: its plate lights, the pill says so. */
  async dealerTurn(): Promise<void> {
    this.turn(null)
    this.lean('d')
    this.hooks.pill(this.words.dealerTurn)
    await this.sleep(0.35)
  }

  /** The crupiê draws a card (the drunk dealer's land askew, with a shove). */
  async dealerDraw(code: string): Promise<void> {
    const m = this.model
    await this.sleep(m.drunk ? 0.6 : 0.45)
    m.dealer.cards.push(code)
    const c = await this.give(dealerKey(m.dealer.cards.length - 1), code, { arc: 0.5 })
    if (m.drunk && !this.w.reduced) { sample('card-shove', 0.3); this.track(gsap.fromTo(c, { light: 0.5 }, { light: 0.1, duration: 0.5 })) }
    this.beat('dealer', { cards: [code] })
  }

  /** The crupiê's play ends: its total on the plate, or its bust in brass over its cards. */
  async dealerEnd(total: number, busted: boolean, natural: boolean): Promise<void> {
    const m = this.model, w = this.w, c = this.c
    m.dealer.total = total
    this.hooks.live({ kind: 'dealer', total, busted, natural })
    if (busted) {
      this.plateSay(LABEL.house, this.words.bust(total), 0.6)
      this.relayout(0.4)
      for (const o of m.dealer.cards.map((_, k) => w.cards.get(dealerKey(k)))) {
        if (!o || w.reduced) continue
        burst(w, [o.p[0], o.p[1] + 0.02, o.p[2]], 7, 'dust', { sp0: 0.2, sp1: 0.9, l0: 0.4, l1: 0.8, s0: 0.03, s1: 0.07 })
        this.track(gsap.fromTo(o.p, { 0: o.p[0] + 0.05 }, { 0: o.p[0], duration: 0.35, ease: 'elastic.out(1, 0.25)' }))
      }
      if (!w.reduced) { sound('thud', 1.2); shake(w, 0.22) }
      this.stamp(this.words.busted, { at: [c.dealer.cards[0], 0.45, c.dealer.cards[1]], size: 0.6, hold: 0.9, danger: true })
      this.housePop(0.16)
      this.beat('dealerBust', { text: String(total) })
      await this.sleep(1.0)
    } else {
      this.plateSay(LABEL.house, natural ? this.words.natural : this.words.dealerStands(total), 0.4)
      if (!w.reduced) sound('knock', 1)
      this.beat('dealerStands', { text: String(total) })
      await this.sleep(0.3)
    }
    this.hooks.pill(null)
    this.lean(null)
  }

  /* ---------- a seat's action ---------- */
  private hand(place: number, h: number): HandModel { return this.model.seats[place]!.hands[h]! }
  private label(hd: Pick<HandModel, 'total' | 'soft'>): string { return handLabel(hd, this.model.target) }
  private say(place: number, kind: ActKind, total: string, k: number): void {
    this.plateSay(place, this.words.act(kind, total), k, false)
    this.hooks.live({ kind: 'act', seat: this.seatOf(place), act: kind, total })
  }

  /** A card to a hand: a bot's shows large on the stage first (unless a view waits behind it), mine
   * lands in my hand. `next` is the hand as the view gives it after the card. */
  async hit(place: number, h: number, next: HandModel, o: { sideways?: boolean; cursed?: boolean } = {}): Promise<void> {
    const m = this.model, w = this.w
    const s = m.seats[place]!, hd = this.hand(place, h)
    const code = next.cards[next.cards.length - 1]!
    const k = hd.cards.length
    const key = handKey(s.seat, h, k)
    const me = place === 0, wasFive = hd.five
    const staged = !me && s.hands.length === 1 && !this.waiting() && !this.fast
    Object.assign(hd, { ...next, cards: [...next.cards] })
    if (staged) this.onStage.set(key, Boolean(o.sideways))
    const c = await this.give(key, code, { arc: me ? 0.45 : 0.6 })
    if (o.cursed) await this.curse(c, place)
    await this.jokerSync(place, h)
    // the Curinga it was owed is out: its figure goes
    this.markSeat(place, marksLeft(s.marks, s.hands))
    const bust = next.busted || (!me && next.total > m.target)
    if (!me) {
      this.say(place, bust ? 'bust' : o.sideways ? 'double' : 'hit', bust ? String(next.total) : this.label(next), bust ? 0.7 : 0.35)
      if (bust && !w.reduced) {
        this.track(gsap.to(c, { light: -0.35, duration: 0.3 }))
        burst(w, [c.p[0], c.p[1] + 0.02, c.p[2]], 8, 'dust', { sp0: 0.2, sp1: 0.9, l0: 0.4, l1: 0.8, s0: 0.03, s1: 0.07 })
        sound('thud', 0.7); shake(w, 0.08)
      }
      if (staged) {
        this.beat('onStage', { cards: [code], text: `s${s.seat}${o.sideways ? ' sideways' : ''}`, at: [...c.p] })
        await this.hold(bust ? 0.8 : 0.62)
        this.onStage.delete(key)
        this.relayout(0.34)
        await this.sleep(0.22)
      }
      this.beat('column', { cards: [code] })
      return
    }
    // mine: the five-card rule's dots light with my cards
    this.marks()
    if (next.busted) await this.myBust(h)
    else if (next.total === m.target) {
      hd.cards.forEach((_, j) => { const o2 = w.cards.get(handKey(s.seat, h, j)); if (o2) gsap.delayedCall(j * 0.08, () => this.sheen(o2, 0.7)) })
      if (!w.reduced) sound('chord')
    } else if (next.five && !wasFive) await this.fiveCards(s.seat, h)
    this.hooks.live({ kind: 'act', seat: s.seat, act: 'hit', total: this.label(next) })
  }

  /** My circle's marks follow my hands as the staging tells them: a dot of the five-card rule lit per card. */
  marks(): void {
    const m = this.model, sc = this.scene
    m.marks = marksOf(m.rules, m.seats[0], m.turn)
    if (sc.print) sc.setPrint(sc.print.lines, false, m.rules, m.marks)
  }

  /** My circle's marks again, a free split's small circle burning into the felt (or out of it). */
  async burnMarks(dur = 0.9): Promise<void> {
    const m = this.model, sc = this.scene, R = sc.renderer
    m.marks = marksOf(m.rules, m.seats[0], m.turn)
    if (!sc.print || !sc.setPrint(sc.print.lines, true, m.rules, m.marks)) return
    if (this.fast) { R.printMix = 1; return }
    R.printMix = 0
    sound('flame', 0.8)
    await this.done(gsap.timeline().to(R, { printMix: 1, duration: dur, ease: 'power1.inOut' }))
    R.printMix = 1
  }

  /** The Regra dos cinco: my hand opens into a fan, each card shines mint on a rising tick, and
   * "5 cartas" lands in brass with a chord. The hand wins at the settlement. */
  private async fiveCards(seat: number, h: number): Promise<void> {
    const w = this.w, c = this.c, text = this.words.fiveStamp, one = this.model.seats[0]!.hands.length === 1
    const cards = this.hand(0, h).cards.map((_, j) => w.cards.get(handKey(seat, h, j))).filter((o): o is CardObj => o !== undefined)
    // only a hand alone opens into the fan and keeps its faint mint
    this.relayout(0.45)
    this.beat('five', { text })
    const tl = gsap.timeline()
    cards.forEach((o, j) => {
      const at = 0.1 + j * 0.07
      tl.call(() => { this.sheen(o, 0.7); if (!this.fast) sound('tick', j + 2) }, undefined, at)
      tl.fromTo(o, { mint: 0.9 }, { mint: one ? FIVE_MINT : 0, duration: 0.7 }, at)
    })
    tl.call(() => { this.stamp(text, { at: [c.myStamp[0], 0.5, c.myStamp[1] + (one ? 0 : 0.4)], size: 0.7, hold: 1.1, wave: true }); if (!this.fast) sound('chord') }, undefined, 0.5)
    tl.to({}, { duration: 1.3 }, 0)
    await this.done(tl)
  }

  /** The double: a second stack joins the bet, and the card comes sideways. */
  async double(place: number, h: number, next: HandModel, cursed: boolean): Promise<void> {
    const m = this.model, s = m.seats[place]!, hd = this.hand(place, h)
    const base = hd.bet
    hd.doubled = true
    hd.bet = next.bet
    if (place === 0 && !m.spectator) {
      // the second stack stands beside the first (a split's hand doubles its own stack)
      const w = this.w, into = s.hands.length > 1 ? handPile(w, m, h) : secondPile(w)
      if (s.hands.length === 1) w.geo[0]!.bet = pileBases(this.c, true)[0]
      sample('chips-handle', 0.4)
      await flyChips(w, null, { kind: 'bet', place: into }, base, { p0: this.balanceTop(), p1: stackTop(w.piles.bet[into]!.shown, w.geo[into]!.bet), max: 8, stagger: 0.06 })
    } else if (!this.w.reduced) sample('chips-stack', 0.4)
    this.relayout(0.3)
    await this.hit(place, h, next, { sideways: true, cursed })
    const card = this.w.cards.get(handKey(s.seat, h, next.cards.length - 1))
    this.beat('double', { cards: card?.code ? [card.code] : [] })
  }

  /** Whether a seat may split any two cards: the table's Divisão livre, or its own card's. */
  private freeSplit(place: number): boolean {
    const m = this.model
    return m.ownTurn && place !== 0 ? m.seats[place]!.marks.includes(EVENT.free) : m.rules.freeSplit
  }

  /** The split of hand h: its pair slides apart (the second card becomes the first of hand h + 1, the
   * hands after it move one on), a stack joins for the new hand, and the two take their second cards.
   * Under the Divisão livre the blade parts my two cards first (a mint spark when only the event lets
   * them split), the new hand's small circle burns into the felt, the later hands' stacks slide one
   * circle on and the new hand's goes into the circle they left. The cursed card stays with its hand. */
  async split(place: number, h: number, next: HandModel[], cursed: (h: number) => boolean): Promise<void> {
    const m = this.model, w = this.w, s = m.seats[place]!, hd = s.hands[h]
    if (!hd || next.length !== s.hands.length + 1) return
    const [first, second] = hd.cards
    if (!first || !second) return
    const free = this.freeSplit(place), act: ActKind = free && first[0] !== second[0] ? 'freeSplit' : 'split'
    const rekey = (from: string, to: string) => { const o = w.cards.get(from); if (o) { w.cards.delete(from); o.key = to; w.cards.set(to, o) } }
    // from the last, so no key is taken while it moves
    for (let j = s.hands.length - 1; j > h; j--) s.hands[j]!.cards.forEach((_, k) => rekey(handKey(s.seat, j, k), handKey(s.seat, j + 1, k)))
    const a = w.cards.get(handKey(s.seat, h, 0)), b = w.cards.get(handKey(s.seat, h, 1))
    rekey(handKey(s.seat, h, 1), handKey(s.seat, h + 1, 0))
    s.hands.splice(h, 1, { ...hd, cards: [first], cursedAt: hd.cursedAt === 0 ? 0 : null }, { ...hd, cards: [second], cursedAt: hd.cursedAt === 1 ? 0 : null })
    if (place === 0 && !m.spectator) {
      if (free && a && b && this.t.objects.blade > 0.5 && !this.fast) await this.bladeParts(a, b, act === 'freeSplit')
      sample('card-shove', 0.5)
      this.relayout(0.5)
      const bet = next[h + 1]!.bet, into = handPile(w, m, h + 1)
      if (free) {
        // the new small circle burns in while the later hands' stacks slide one circle on
        const burning = this.burnMarks()
        const slides: Promise<void>[] = []
        for (let j = s.hands.length - 1; j > h + 1; j--) {
          const from = handPile(w, m, j - 1), to = handPile(w, m, j)
          slides.push(flyChips(w, { kind: 'bet', place: from }, { kind: 'bet', place: to }, w.piles.bet[from]!.shown, { p0: stackTop(w.piles.bet[from]!.shown, w.geo[from]!.bet), p1: stackTop(0, w.geo[to]!.bet), max: 4, arc: 0.12, stagger: 0.04 }))
        }
        await Promise.all(slides)
        await flyChips(w, null, { kind: 'bet', place: into }, bet, { p0: this.balanceTop(), p1: stackTop(bet, w.geo[into]!.bet), max: 8, stagger: 0.06 })
        await burning
      } else {
        const [b0, b1] = pileBases(this.c, true)
        w.geo[0]!.bet = b0
        await flyChips(w, null, { kind: 'bet', place: into }, bet, { p0: this.balanceTop(), p1: stackTop(bet, b1), max: 8, stagger: 0.06 })
      }
    } else {
      this.say(place, act, this.label(hd), 0.5)
      this.relayout(0.45)
    }
    await this.sleep(0.35)
    for (const j of [h, h + 1]) {
      const nh = next[j]!, mine = s.hands[j]!
      const code = nh.cards[1]
      if (code) mine.cards.push(code)
      Object.assign(mine, { ...nh, cards: [...mine.cards] })
      if (!code) continue
      const c = await this.give(handKey(s.seat, j, 1), code, { arc: 0.4 })
      if (cursed(j) && nh.cursedAt === 1) await this.curse(c, place)
      await this.jokerSync(place, j)
    }
    if (place === 0) { this.marks(); this.myPlates() }
    const scorched = s.hands.flatMap((x, j) => (x.cursedAt === null ? [] : [handKey(s.seat, j, x.cursedAt)]))
    this.beat('split', { text: `s${s.seat}`, cards: scorched })
    this.hooks.live({ kind: 'act', seat: s.seat, act, total: '' })
  }

  /** The Divisão livre's blade: from its place by my circle into the gap between my two cards, a shove
   * and a clack (a mint spark when only the event lets them split), then home again a moment later. */
  private async bladeParts(a: CardObj, b: CardObj, spark: boolean): Promise<void> {
    const O = this.t.objects, w = this.w, [hx, hz] = this.c.objects.blade
    const mid: Vec3 = [(a.p[0] + b.p[0]) / 2, 0.06, (a.p[2] + b.p[2]) / 2 - 0.3]
    const at = { p: [hx, 0.004, hz] as Vec3, yaw: BLADE_YAW }
    O.bladeAt = at
    const go = { u: 0 }, back = { u: 0 }
    const tl = gsap.timeline()
    tl.to(go, { u: 1, duration: 0.42, ease: 'power2.inOut', onUpdate: () => { at.p = [lerp(hx, mid[0], go.u), 0.004 + Math.sin(go.u * Math.PI) * 0.25, lerp(hz, mid[2], go.u)]; at.yaw = lerp(BLADE_YAW, Math.PI / 2, go.u) } })
    tl.call(() => {
      sample('card-shove', 0.55)
      sound('clack', 0.6)
      if (spark && !w.reduced) {
        const p: Vec3 = [mid[0], 0.1, mid[2] + 0.3]
        burst(w, p, 16, 'mint', { sp0: 0.4, sp1: 1.4 })
        burst(w, p, 8, 'spark', { sp0: 0.4, sp1: 1.2, col: [0.6, 2.6, 2.0] })
        sound('sparkle', 4)
      }
      this.beat('blade', { text: spark ? 'spark' : 'part' })
    })
    await this.done(tl)
    // home again, while the split goes on
    this.track(gsap.to(back, {
      u: 1, duration: 0.45, delay: 0.5, ease: 'power2.inOut',
      onUpdate: () => { at.p = [lerp(mid[0], hx, back.u), 0.004 + Math.sin(back.u * Math.PI) * 0.2, lerp(mid[2], hz, back.u)]; at.yaw = lerp(Math.PI / 2, BLADE_YAW, back.u) },
      onComplete: () => { if (O.bladeAt === at) O.bladeAt = null },
    }))
  }

  /** A stand: a bot's plate says its total; mine knocks. */
  async stand(place: number, h: number, next: HandModel): Promise<void> {
    Object.assign(this.hand(place, h), next, { cards: [...this.hand(place, h).cards] })
    if (place !== 0) this.say(place, 'stand', this.label(next), 0.25)
    else if (!this.w.reduced) sound('knock', 1)
    this.beat('stand', { text: `s${this.seatOf(place)}` })
    await this.sleep(0.3)
  }

  /** My bust: "Estourou" in bordeaux brass over my cards, a wobble, and my chips go to the house. */
  async myBust(h: number): Promise<void> {
    const m = this.model, w = this.w, c = this.c, s = m.seats[0]!
    const hd = s.hands[h]!
    hd.busted = true
    this.relayout(0.35)
    for (const [k] of hd.cards.entries()) {
      const o = w.cards.get(handKey(s.seat, h, k))
      if (o && !w.reduced) this.track(gsap.fromTo(o.p, { 0: o.p[0] + 0.06 }, { 0: o.p[0], duration: 0.4, ease: 'elastic.out(1, 0.22)' }))
    }
    if (!w.reduced) { sound('thud', 1.1); shake(w, 0.2) }
    this.stamp(this.words.busted, { at: [c.myStamp[0], 0.45, c.myStamp[1]], size: 0.72, hold: 0.9, danger: true })
    this.beat('bust', { text: `s${s.seat}` })
    await this.sleep(0.35)
    if (!m.spectator) {
      const piles = handPiles(w, m, h)
      await Promise.all(piles.map((p) => flyChips(w, { kind: 'bet', place: p }, null, w.piles.bet[p]!.shown, { p0: stackTop(w.piles.bet[p]!.shown, w.geo[p]!.bet), p1: this.bankTop(), max: 8, arc: 0.7, stagger: 0.03 })))
    }
    await this.sleep(0.3)
  }

  /** The insurance: the hand's last card flies back into the shoe, and the brass token after it (from
   * where it lay at rest, or struck over that card by the Seguro played on it). */
  async insurance(place: number, h: number, next: HandModel): Promise<void> {
    const m = this.model, w = this.w, t = this.t, c = this.c, s = m.seats[place]!, hd = this.hand(place, h)
    const k = hd.cards.length - 1
    const key = handKey(s.seat, h, k)
    const card = w.cards.get(key)
    const code = hd.cards[k] ?? '?'
    hd.cards.pop()
    Object.assign(hd, next, { cards: [...hd.cards] })
    s.insurance = Math.max(0, s.insurance - 1)
    const token = t.tokens.find((tk) => tk.place === place)
    t.tokens = t.tokens.filter((tk) => tk !== token)
    const from: Vec3 = token ? [...token.p] : m.ownTurn && card ? [card.p[0], 0.3, card.p[2]] : [c.shoe[0], 0.02, c.shoe[1]]
    const f = { p: from, s: token?.s ?? (m.ownTurn && place === 0 ? 1.5 : 1.1), spin: 0, flip: 0, a: 1 }
    t.tokenFly.push(f)
    if (!w.reduced) { burst(w, [from[0], 0.1, from[2]], 14, 'mint', { sp0: 0.3, sp1: 1.2 }); sound('lens'); sound('whoosh', 0.5, 400, 1800, 0.12) }
    const to = shoeTop(c), tl = gsap.timeline()
    if (card) {
      w.cards.delete(key)
      w.cards.set(`gone:${key}`, card)
      card.key = `gone:${key}`
      tl.add(this.moveCard(card, { p: to, q: downQ(-0.32), s: 0.8, light: 0 }, { dur: 0.55, arc: 0.9, spin: -3, ease: 'power2.inOut' }), 0)
      tl.call(() => { card.vis = false; w.cards.delete(card.key); burst(w, to, 10, 'mint', { sp0: 0.2, sp1: 1.0 }); sample('card-shove', 0.4) }, undefined, 0.56)
    }
    const st = { u: 0 }
    tl.to(st, { u: 1, duration: 0.6, ease: 'power2.inOut', onUpdate: () => { f.p = [lerp(from[0], to[0], st.u), Math.sin(st.u * PI) * 0.9, lerp(from[2], to[2], st.u)]; f.spin = st.u * 9; f.flip = Math.sin(st.u * PI) * 0.6; f.a = 1 - clamp((st.u - 0.75) / 0.25, 0, 1) } }, 0.12)
    tl.call(() => { t.tokenFly = t.tokenFly.filter((x) => x !== f); if (!w.reduced) sound('sparkle', 5) }, undefined, 0.75)
    await this.done(tl)
    if (card) w.cards.delete(card.key)
    t.tokenFly = t.tokenFly.filter((x) => x !== f)
    this.beat('insurance', { text: `s${s.seat}`, cards: [code] })
    if (place !== 0) this.say(place, 'insurance', this.label(next), 0.5)
    else this.hooks.message(this.words.insured)
    this.relayout(0.3)
    await this.jokerSync(place, h)
  }

  /** The cursed card's face burns with a mint rim, in the hand of whoever got it. */
  async curse(c: CardObj, place: number): Promise<void> {
    const w = this.w, s = this.model.seats[place]!
    const tl = gsap.timeline()
    tl.to(c, { burn: -1, duration: 0.9, ease: 'power2.out' }, 0)
    tl.call(() => {
      if (w.reduced) return
      burst(w, [c.p[0], c.p[1] + 0.04, c.p[2]], 18, 'ember', { sp1: 1.2, up1: 1.0, s0: 0.012, s1: 0.026 })
      burst(w, [c.p[0], c.p[1] + 0.04, c.p[2]], 10, 'mint', { sp0: 0.2, sp1: 0.9 })
      sound('flame', 0.9)
    }, undefined, 0)
    await this.done(tl)
    c.burn = -1
    this.beat('curse', { text: `s${s.seat}`, cards: c.code ? [c.code] : [] })
    this.hooks.message(this.words.marked(place === 0 && !this.model.spectator ? null : s.name))
  }

  /* ---------- the settlement ---------- */
  bankTop(): Vec3 { return [this.c.bank[0], 0.25, this.c.bank[1]] }

  /** Bandeira branca: a hand gives up (the mockup's `surrender`). The flag lifts and waves; the cards
   * turn down and slide to the box's near corner, clear of the crupiê's, and fade. A bot shows its two
   * cards on the middle stage first ("Rende" on its tag), then says what came back; mine: "Rendeu" in
   * quiet brass, half my bet to the house and the refund back to my balance. The refund is the view's. */
  async surrender(place: number, h: number, next: HandModel): Promise<void> {
    const m = this.model, w = this.w, c = this.c, s = m.seats[place]!, hd = this.hand(place, h)
    const me = place === 0, refund = next.refund, lose = hd.bet - refund
    // my balance as the HUD shows it, before: my chips less what my hands have in play
    const shown = s.chips - s.hands.reduce((t, x) => t + (x.surrendered ? x.bet - x.refund : x.bet), 0)
    // the flag rises and waves (it stands still in reduced motion)
    const O = this.t.objects
    if (!w.reduced) {
      if (O.flag > 0.1 || (me && m.ownTurn)) { O.flagUp = FLAG_UP; O.flagWave = 1.8 }
      sound('whoosh', 0.4, 500, 1600, 0.16)
    }
    // the cards leave the hand: the felt closes over where they lay, they go on their own way
    const cards = hd.cards.map((_, k) => {
      const key = handKey(s.seat, h, k), o = w.cards.get(key)
      if (o) { w.cards.delete(key); o.key = `gone:${key}`; w.cards.set(o.key, o) }
      return o
    }).filter((o): o is CardObj => Boolean(o))
    Object.assign(hd, { ...next, cards: [...next.cards] })
    const staged = !me && !this.waiting() && !this.fast
    const to: Vec3 = [c.box[0] + 0.45, 0.05, c.box[1] + 0.32]
    const tl = gsap.timeline()
    if (!me) this.plateSay(place, this.words.surrender.act, 0.5)
    // where each card turns down: on the stage, side by side (a card never rests on another), or where it lies
    const sp = stagePose(c), gap = CARD_W * sp.s + 0.08
    const spots: Pose[] = cards.map((o, k) => (staged ? { ...sp, p: [sp.p[0] + (k - (cards.length - 1) / 2) * gap, sp.p[1], sp.p[2]] } : { p: [...o.p], q: [...o.q], s: o.s, light: o.light }))
    if (staged) {
      cards.forEach((o, k) => tl.add(this.moveCard(o, spots[k]!, { dur: 0.4, arc: 0.4 }), k * 0.08))
      tl.call(() => this.beat('onStage', { cards: cards.map((o) => o.code ?? '?'), text: `s${s.seat} surrender` }), undefined, 0.48)
      tl.to({}, { duration: 0.45 })
    }
    // a bot's cards turn down once they have been seen a moment (0.45 s after the second lands)
    const t0 = staged ? 0.93 : 0.1
    cards.forEach((o, k) => tl.add(this.moveCard(o, { ...spots[k]!, q: downQ(0.05 * k) }, { dur: 0.32, arc: 0.12, turnEase: 'power2.inOut', onStart: () => { if (!this.fast) sample('card-slide', 0.35) } }), t0 + k * 0.07))
    cards.forEach((o, k) => {
      tl.add(this.moveCard(o, { p: to, q: downQ(0.1), s: 0.9, light: -0.2 }, { dur: 0.45, arc: 0.3 }), t0 + 0.5 + k * 0.05)
      tl.to(o, { alpha: 0, duration: 0.2 }, t0 + 0.85 + k * 0.05)
    })
    tl.call(() => { if (!this.fast) sample('card-shove', 0.45) }, undefined, t0 + 0.55)
    this.relayout(0.3)
    await this.done(tl)
    for (const o of cards) { o.vis = false; w.cards.delete(o.key) }
    if (!me) {
      this.plateSay(place, this.words.surrender.done(this.words.format(refund)), 0.3)
      const g = c.places[place]
      if (g && !this.fast) {
        const tag: Vec3 = [g.tag[0], 0.1, g.tag[1]]
        void flyChips(w, null, null, refund, { p0: tag, p1: [g.medal[0], 0.1, g.medal[1]], max: 2, arc: 0.5 })
        void flyChips(w, null, null, lose, { p0: tag, p1: this.bankTop(), max: 2, arc: 0.8 })
      }
      this.beat('surrender', { text: `s${s.seat}` })
      this.hooks.live({ kind: 'surrender', seat: s.seat, refund })
      await this.sleep(0.7)
      this.relayout(0.3)
      return
    }
    this.stamp(this.words.surrender.mine, { at: [c.myStamp[0], 0.4, c.myStamp[1]], size: 0.55, hold: 0.9, quiet: true })
    this.beat('surrender', { text: `s${s.seat}` })
    if (!m.spectator) {
      const pile = s.hands.length > 1 ? handPile(w, m, h) : 0
      const top = () => stackTop(w.piles.bet[pile]!.shown, w.geo[pile]!.bet)
      const flights = [flyChips(w, { kind: 'bet', place: pile }, null, lose, { p0: top(), p1: this.bankTop(), max: 5, arc: 0.7, stagger: 0.04 })]
      await this.sleep(0.25)
      flights.push(flyChips(w, { kind: 'bet', place: pile }, null, refund, { p0: top(), p1: this.balanceTop(), max: 5, arc: 0.6, stagger: 0.04 }))
      this.hooks.balance(shown, shown + refund, this.fast ? 0 : 600)
      this.hooks.gain(-lose)
      await Promise.all(flights)
      this.hooks.message(this.words.surrender.message(this.words.format(refund)))
    }
    // the flag I played goes with the hand; the table's settles back by itself
    if (m.ownTurn && O.flag > 0) await this.done(gsap.to(O, { flag: 0, duration: 0.35, ease: 'power2.in' }))
    this.hooks.live({ kind: 'surrender', seat: s.seat, refund })
    // my circle's dots go out with my cards
    this.marks()
    this.relayout(0.3)
  }

  balanceTop(): Vec3 { return [this.c.balance[0], 0.15, this.c.balance[1]] }

  /** Another seat's result, engraved on its plate: chips from the house for a win, its cards dimmed
   * for a loss, the cursed card's toll floating to the house. */
  async otherResult(place: number, delta: number, chips: number, blackjack: boolean, toll: number): Promise<void> {
    const w = this.w, g = this.c.places[place], s = this.model.seats[place]
    if (!g || !s) return
    this.plateSay(place, this.words.result(delta, chips, blackjack), delta > 0 ? 0.3 : 0.15)
    const medal: Vec3 = [g.medal[0], 0.1, g.medal[1]]
    if (delta > 0) void flyChips(w, null, null, delta, { p0: this.bankTop(), p1: medal, max: 4, arc: 0.7, stagger: 0.05 })
    if (toll > 0) gsap.delayedCall(this.fast ? 0 : 0.2, () => void flyChips(w, null, null, toll, { p0: medal, p1: this.bankTop(), max: 1, dur: 1.1, arc: 1.0 }))
    if (delta < 0) {
      const sg = this.sign(place)
      if (sg) sg.dim = 0.25
      s.hands.forEach((hd, h) => hd.cards.forEach((_, k) => { const o = w.cards.get(handKey(s.seat, h, k)); if (o) this.track(gsap.to(o, { light: -0.35, duration: 0.4 })) }))
    }
    this.beat('result', { text: `s${s.seat}:${delta}` })
    this.hooks.live({ kind: 'result', seat: s.seat, delta, blackjack })
    await this.sleep(0.14)
  }

  /** The round's cards slide back toward the crupiê as they lie, face up, and fade (as a dealer gathers
   * a hand); what is left of the bets goes home. */
  async sweep(): Promise<void> {
    const w = this.w, c = this.c, m = this.model
    const to: Vec3 = [c.dealer.cards[0] - 0.6, 0.2, c.dealer.cards[1] + 0.2]
    const tl = gsap.timeline()
    let k = 0
    const gone: CardObj[] = []
    for (const o of w.cards.values()) {
      if (!o.vis || o.key.startsWith('x') || o.key === 'stake') continue
      gone.push(o)
      tl.add(this.moveCard(o, { p: to, q: [...o.q], s: 0.9, light: 0 }, { dur: 0.34, arc: 0.25 }), 0.08 + k * 0.02)
      tl.to(o, { alpha: 0, duration: 0.18 }, 0.3 + k * 0.02)
      k++
    }
    if (k) tl.call(() => sample('card-shove', 0.5), undefined, 0.05)
    await this.done(tl)
    for (const o of gone) w.cards.delete(o.key)
    for (const p of w.piles.bet) p.shown = 0
    for (const s of m.seats) s.hands = []
    m.dealer = { cards: [], total: null, hole: null }
    m.focus = null
    this.onStage.clear()
    this.myPlates()
    // a free split's small circles burn away with the round
    if (m.ownTurn) await this.playsGone()
    else if (m.marks.extraHands > 0) await this.burnMarks()
    this.beat('sweep', { sig: !w.instant })
  }

  /** The round's own-turn cards end with it: the figures leave the medallions, my coupe, mirror and
   * blade shrink away, and what my circle printed burns out. */
  private async playsGone(): Promise<void> {
    const m = this.model, O = this.t.objects
    m.seats.forEach((_, place) => this.markSeat(place, []))
    const printed = m.rules.gala || m.rules.five || m.rules.freeSplit
    m.rules = { ...m.rules, gala: false, five: false, freeSplit: false, mirror: false }
    O.bladeAt = null
    const up = (['coupe', 'mirror', 'blade'] as const).filter((k) => O[k] > 0)
    const gone = up.length ? this.done(gsap.to(O, { ...Object.fromEntries(up.map((k) => [k, 0])), duration: 0.5, ease: 'power2.in' })) : null
    await Promise.all([gone, printed ? this.burnMarks() : null])
  }

  /* ---------- the bets ---------- */
  /** Another seat's bet goes in: its plate knocks. */
  bet(place: number): void {
    const sg = this.sign(place)
    if (!sg || this.w.reduced) return
    this.track(gsap.fromTo(sg, { pop: 0.12 }, { pop: 0, duration: 0.5, ease: 'back.out(3)' }))
    sample('chips-stack', 0.3)
  }

  /** A fresh object for a card that is not one of the view's (a played card in flight). */
  temp(code: string): CardObj {
    const c = cardOf(this.w, `fly:${++this.serial}`, code, true)
    c.vis = false
    return c
  }

  /** A random number from the world's seeded stream. */
  rnd(a: number, b: number): number { return rnd(this.w, a, b) }

  /** A freeze of a few frames on an impact (not in reduced motion). */
  hitstop(ms: number): void { hitstop(this.w, ms) }
}

/** A hand with no cards yet (the deal fills it). */
function blankHand(bet: number): HandModel {
  return { cards: [], bet, total: 0, soft: false, doubled: false, stood: false, busted: false, cursedAt: null, five: false, surrendered: false, refund: 0, jokers: [], gala: 1, fiveOn: false, jokersDue: 0 }
}


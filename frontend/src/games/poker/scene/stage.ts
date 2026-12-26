/** Every moment of a hand as motion on the table (spec F2 §7.4, §7.7), from the mockup's staging:
 * the deal, the blinds, each action with its chips and its word in brass, the hourglass and the
 * lamp leaning to whoever acts, the streets (the flop turns in place card by card), the run-out of
 * an all-in, the showdown's suspense, the pots paid. Each call returns when the table may go on;
 * `skip` finishes whatever plays. The stage decides no rule: the controller tells it what happened. */

import gsap from 'gsap'
import type { HandRank } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import { clamp, lerp, Q, type Vec3 } from '../../kit/render/math'
import { burst, flyChips, hitstop, punch, rnd, shake, stamp, type StampOptions, updateFlyers } from '../../kit/scene/effects'
import { freeSpot, seatSpot } from './fit'
import { boardPose, cardObj, claim, discPose, downQ, hourglassSpot, leanTo, type Pose, seatCardPose, setFace, yawQ } from './place'
import type { PokerScene } from './PokerScene'
import { type CardObj, liftZ, type World } from '../../kit/scene/world'

const PI = Math.PI

/** What the live region says (the scene's words are i18n'd by the table). */
export type LiveEvent =
  | { kind: 'act'; seat: number; action: string; amount: number }
  | { kind: 'street'; street: 'flop' | 'turn' | 'river'; cards: string[] }
  | { kind: 'won'; seats: number[]; amount: number; rank: HandRank | null }
  | { kind: 'chaos'; card: string; by: number }
  | { kind: 'spy'; spy: number; target: number }

export interface Words {
  /** A call, a bet or a raise as its plate says it ("Paga 60", "Aposta 40", "Aumenta para 180"). */
  act(kind: 'call' | 'bet' | 'raise', amount: string): string
  fold: string
  timeOut: string
  check: string
  allIn: string
  /** Another seat's wild, on its plate ("Curinga 7♦"), or its two ("Curingas 7♦ 2♠"). */
  wildOn(...cards: string[]): string
  /** Another seat's Troca, on its plate ("Trocou"; its whole hand, "Trocou todas"). */
  swapped(all: boolean): string
  /** Another seat's Mordaça, on its plate ("Travou"; until the hand ends, "Travou a mão"). */
  locked(hand: boolean): string
  /** What another seat's Rede gave back, on its plate ("Rede +30"). */
  netBack(amount: string): string
  /** Another seat's Degrau at the showdown, on its plate ("Par › Dois pares"). */
  stepped(real: HandRank, up: HandRank): string
  hand(rank: HandRank): string
  /** A chaos card's short name. */
  card(id: string): string
  /** A win's sum ("+1.200"). */
  plus(amount: string): string
  /** The layers of my win: my stack doubled, seats I knocked out ("Eliminou A Rocha"). */
  doubled: string
  knocked(seats: number[]): string
  /** The ends of the match: the victory, knocked out in a place, or a place when the hands ran out. */
  victory: string
  out(place: number): string
  finished(place: number): string
  live(e: LiveEvent): string
}

type Anim = gsap.core.Animation

interface MoveOptions { dur?: number; arc?: number; spin?: number; ease?: string; delay?: number; turnEase?: string; onStart?: () => void; onComplete?: () => void }

export class Stage {
  readonly scene: PokerScene
  words: Words
  /** Formats chips in the player's locale. */
  format: (n: number) => string
  private readonly live = new Set<Anim>()
  private hgTl: gsap.core.Timeline | null = null
  private burnN = 0

  constructor(scene: PokerScene, words: Words, format: (n: number) => string) {
    this.scene = scene
    this.words = words
    this.format = format
  }

  get w(): World { return this.scene.world }

  /* ---------- timelines ---------- */
  track<T extends Anim>(tl: T): T {
    this.live.add(tl)
    if (this.speedK !== 1) tl.timeScale(this.speedK)
    const prev = tl.eventCallback('onComplete')
    tl.eventCallback('onComplete', (...a: unknown[]) => { this.live.delete(tl); if (prev) (prev as (...x: unknown[]) => void)(...a) })
    return tl
  }

  /** Resolves when the animation ends (at once in reduced motion). */
  done(tl: Anim | null): Promise<void> {
    if (!tl) return Promise.resolve()
    if (this.fast) { tl.progress(1); return Promise.resolve() }
    return new Promise((resolve) => {
      const prev = tl.eventCallback('onComplete')
      tl.eventCallback('onComplete', (...a: unknown[]) => { this.live.delete(tl); if (prev) (prev as (...x: unknown[]) => void)(...a); resolve() })
      this.live.add(tl)
      if (tl.progress() >= 1) resolve()
    })
  }

  sleep(s: number): Promise<void> {
    if (this.fast || s <= 0) return Promise.resolve()
    return this.done(gsap.timeline().to({}, { duration: s }))
  }

  /** No time passes: reduced motion, or a skip in progress. */
  get fast(): boolean { return this.w.reduced || this.w.instant }

  /** Finishes whatever plays now, and everything staged until `release`: every timeline to its end, every chip landed. */
  skip(): void {
    this.w.instant = true
    for (let i = 0; i < 20 && this.live.size; i++) for (const tl of [...this.live]) tl.progress(1)
    for (const f of this.w.flyers) f.t = Math.max(f.t, f.dur)
    updateFlyers(this.w, 0)
  }

  /** Staging takes its time again. */
  release(): void { this.w.instant = false }

  /** How fast what is staged from now plays (a backlog in front of my turn plays four times as fast). */
  speedK = 1

  kill(): void {
    for (const tl of [...this.live]) tl.kill()
    this.live.clear()
    this.hgTl?.kill()
  }

  get busy(): boolean { return this.live.size > 0 || this.w.flyers.length > 0 }

  /* ---------- cards ---------- */
  card(key: string): CardObj { return cardObj(this.w, key) }
  private boxTop(): Vec3 { return [this.w.fixed.box[0], 0.24 + this.w.fixed.boxY, this.w.fixed.box[1]] }

  /** A card along an arc, turning from its pose to another. */
  moveCard(c: CardObj, to: Pose, o: MoveOptions = {}): gsap.core.Tween {
    let from = { p: [...c.p] as Vec3, q: [...c.q] as typeof c.q, s: c.s }
    const st = { u: 0 }
    const arc = o.arc ?? 0.35, spin = o.spin ?? 0
    const turnEase = o.turnEase ? gsap.parseEase(o.turnEase) : null
    const tw = gsap.to(st, {
      u: 1, duration: this.fast ? 0.001 : (o.dur ?? 0.34), ease: o.ease ?? 'power2.out', delay: o.delay ?? 0,
      onStart: () => { from = { p: [...c.p] as Vec3, q: [...c.q] as typeof c.q, s: c.s }; c.vis = true; o.onStart?.() },
      onUpdate: () => {
        const u = st.u
        c.p = [lerp(from.p[0], to.p[0], u), lerp(from.p[1], to.p[1], u) + Math.sin(u * PI) * arc, lerp(from.p[2], to.p[2], u)]
        let q = Q.slerp(from.q, to.q, turnEase ? turnEase(u) : u)
        if (spin) q = Q.mul(Q.axis(0, 1, 0, spin * (1 - u)), q)
        c.q = q
        c.s = lerp(from.s, to.s, u)
        if (to.light !== undefined) c.light = to.light
      },
      ...(o.onComplete ? { onComplete: o.onComplete } : {}),
    })
    c.moves.push(tw)
    if (c.moves.length > 12) c.moves = c.moves.filter((t) => t.isActive())
    return this.track(tw)
  }

  /** A card slapped onto the felt: a quick squash, dust, a thud. */
  slamCard(c: CardObj, k = 1): void {
    if (this.w.reduced) return
    sound('slam', k)
    shake(this.w, 0.05 + k * 0.06)
    gsap.fromTo(c, { s: c.s * 1.06 }, { s: c.s, duration: 0.22, ease: 'back.out(3)' })
    burst(this.w, [c.p[0], 0.02, c.p[2]], Math.round(5 + k * 6), 'dust', { sp0: 0.2, sp1: 0.9, l0: 0.4, l1: 0.8, s0: 0.03, s1: 0.07 })
  }

  /** Chips that land with weight: a thud scaled by the hit, a dent ring in the nap, dust. */
  impact(at: Vec3, k = 0.5): void {
    const w = this.w
    if (w.reduced) return
    sound('thud', 0.6 + k)
    shake(w, 0.04 + k * 0.22)
    const m = { x: at[0], z: at[2], r: 0.15, kind: 3, k: 0.4 + k * 0.4 }
    w.marks.push(m)
    gsap.to(m, { r: 0.55 + k * 0.5, k: 0, duration: 0.55, ease: 'power2.out', onComplete: () => { w.marks = w.marks.filter((x) => x !== m) } })
    burst(w, [at[0], 0.04, at[2]], Math.round(4 + k * 10), 'dust', { sp0: 0.3, sp1: 1.1 + k, l0: 0.4, l1: 0.9, s0: 0.03, s1: 0.08 })
    if (k > 0.5) burst(w, [at[0], 0.15, at[2]], Math.round(k * 12), 'spark', { sp0: 0.6, sp1: 2.2 })
  }

  stamp(text: string, o: StampOptions): gsap.core.Timeline {
    const R = this.scene.renderer
    return this.track(stamp(this.w, (t) => R.stampTexture(t), (x, y, z) => R.toScreen(x, y, z), text, o))
  }

  /** How wide a word lands on the felt (half), and how tall. */
  wordHalf(text: string, size: number): { hw: number; hh: number } {
    // as wide and as tall as the fit test measures a word (fit.ts `footprints`)
    return { hw: size * Math.max(1, text.length * 0.6) * 0.46, hh: size * 0.36 }
  }

  /* ---------- the plates ---------- */
  /** A word engraved on a seat's plate for a while (or until the hand ends: `hold`), with a knock of brass. */
  plateSay(place: number, text: string | null, hold = false, k = 0.3): void {
    const sg = this.w.signs[place]
    if (!sg) return
    sg.say = text
    this.scene.drawLabels()
    if (text === null) return
    gsap.fromTo(sg, { pop: 0.12 + k * 0.1 }, { pop: 0, duration: 0.5, ease: 'back.out(3)' })
    if (!hold) gsap.delayedCall(0.9 + k * 0.5, () => { if (sg.say === text) { sg.say = null; this.scene.drawLabels() } })
  }

  /** A seat's word: a bot's on its plate, mine in brass on free felt over my bet. */
  callStamp(place: number, text: string, k: number, o: Partial<StampOptions> = {}): void {
    const w = this.w
    if (place !== 0 && w.signs[place]) {
      this.plateSay(place, text, false, k)
      sound('stamp', clamp(0.5 + k, 0.5, 1.4))
      if (k > 0.6) shake(w, 0.12 + k * 0.1)
      return
    }
    const g = w.geo[place]
    if (!g) return
    const size = 0.36 + 0.5 * k
    const { hw, hh } = this.wordHalf(text, size)
    const scale = this.scene.renderer.camera.scale
    const sp = place === 0
      ? freeSpot(w, scale, w.phone ? [[0, -1.62], [0, -1.5], [0, -1.75]] : [[g.bet[0], g.bet[1] + 0.1], [g.bet[0] + 0.3, g.bet[1] - 0.55], [g.bet[0] - 0.8, g.bet[1] + 0.1]], hw, hh, 0.4, null, true)
      : seatSpot(w, scale, place, hw, hh, 0.3)
    const y = place === 0 ? 0.4 : 0.3
    this.stamp(text, { at: [sp.at[0], y, sp.at[1]], size: size * sp.scale, rot: o.rot ?? (k > 0.6 ? -0.12 : 0), hold: 0.75 + k * 0.4, quiet: k < 0.2, wave: k > 0.7, ...(o.danger ? { danger: true } : {}) })
  }

  /* ---------- a new hand ---------- */
  /** Last hand's cards back into the box, the dealer disc to the new button, the plates lit again. */
  async newHand(button: number | null, dims: number[]): Promise<void> {
    const w = this.w
    const tl = gsap.timeline()
    let k = 0
    for (const c of w.cards.values()) {
      if (!c.vis || c.key.startsWith('h')) continue
      tl.add(this.moveCard(c, { p: this.boxTop(), q: downQ(0.12), s: 1 }, { dur: 0.3, arc: 0.3, onComplete: () => { c.vis = false; c.gold = 0; c.mint = 0; c.burn = 0 } }), k * 0.025)
      k++
    }
    if (k) tl.call(() => sample('card-shove', 0.5), undefined, 0)
    if (button !== null) tl.add(this.slideDisc('dealer', button), 0.15)
    tl.call(() => sample('card-shuffle', 0.6), undefined, 0.4)
    w.signs.forEach((sg, p) => { if (sg) { sg.on = 0; sg.dim = dims[p] ?? 0; sg.say = null; sg.rest = null } })
    this.scene.drawLabels()
    w.marks = w.marks.filter((m) => m.keep)
    w.fx.up = 0
    w.lamp.ti = 1
    this.burnN = 0
    await this.done(tl)
  }

  private slideDisc(which: 'dealer' | 'sb' | 'bb', place: number, dur = 0.5): Anim {
    const w = this.w, d = w.discs[which]
    const to = discPose(w, which, place)
    d.seat = (place + (w.me ?? 0)) % w.N
    if (!d.vis) { d.p = to; d.vis = 1; return gsap.timeline() }
    const from: Vec3 = [...d.p]
    const st = { u: 0 }
    return gsap.to(st, {
      u: 1, duration: w.reduced ? 0.001 : dur, ease: 'power3.inOut',
      onUpdate: () => { d.p = [lerp(from[0], to[0], st.u), Math.sin(st.u * PI) * 0.05, lerp(from[2], to[2], st.u)] },
      onComplete: () => sample('chip-lay', 0.4),
    })
  }

  async postBlind(place: number, amount: number, which: 'sb' | 'bb'): Promise<void> {
    const d = this.w.discs[which]
    d.onBet = this.w.phone
    const tl = gsap.timeline()
    tl.add(this.slideDisc(which, place, 0.45), 0)
    await Promise.all([this.done(tl), flyChips(this.w, { kind: 'stack', place }, { kind: 'bet', place }, amount, { max: 4 })])
  }

  /** The cards fly from the box to each seat in turn, mine last turning up with a gold shine. */
  async deal(seats: { place: number; seat: number; cards: (string | null)[]; mine: boolean }[]): Promise<void> {
    const tl = gsap.timeline()
    let n = 0
    const rounds = Math.max(0, ...seats.map((s) => s.cards.length))
    for (let round = 0; round < rounds; round++) {
      for (const s of seats) {
        if (round >= s.cards.length) continue
        const c = claim(this.card(`s${s.seat}:${round}`))
        setFace(c, s.cards[round] ?? null)
        if (round === 2) { c.mint = 0.55; gsap.to(c, { mint: 0, duration: 1.2, delay: 1.6 }) } // the extra card arrives lit in mint
        c.p = this.boxTop(); c.q = downQ(0.1); c.s = 1; c.alpha = 1; c.vis = false
        const pose = seatCardPose(this.w, s.place, round, s.cards.length, false, s.mine)
        const down = s.mine ? { ...pose, q: Q.mul(pose.q, Q.axis(0, 0, 1, PI)) } : pose
        tl.add(this.moveCard(c, down, { dur: 0.3, arc: 0.28, spin: 2.2 + this.w.rng(), onStart: () => sample('card-slide', 0.5) }), n * 0.092)
        tl.call(() => { c.vis = true }, undefined, n * 0.092)
        n++
      }
    }
    const mine = seats.find((s) => s.mine)
    mine?.cards.forEach((_, k) => {
      const c = this.card(`s${mine.seat}:${k}`)
      const pose = seatCardPose(this.w, mine.place, k, mine.cards.length, false, true)
      tl.add(this.moveCard(c, pose, { dur: 0.42, arc: 0.18, ease: 'back.out(1.6)', onStart: () => sample('card-place', 0.5) }), n * 0.092 + 0.12 + k * 0.12)
      tl.fromTo(c, { gold: 0.9 }, { gold: 0, duration: 0.8 }, n * 0.092 + 0.3 + k * 0.12)
    })
    await this.done(tl)
  }

  /* ---------- the turn: the lamp, the plate, the hourglass ---------- */
  /** The lamp leans to whoever acts, its plate lights, the hourglass turns over beside it (desktop;
   * on the phone only on my turn) and runs for `seconds`. */
  turn(place: number | null, seconds: number): void {
    const w = this.w
    const [lx, lz] = leanTo(w, place)
    w.lamp.tx = lx; w.lamp.tz = lz
    w.signs.forEach((sg, k) => { if (sg) sg.on = k === place ? 1 : 0 })
    const hg = w.hg
    this.hgTl?.kill()
    const to = place === null ? null : hourglassSpot(w, place)
    if (!to) {
      if (hg.vis) gsap.to(hg, { vis: 0, duration: 0.2 })
      hg.place = null
      return
    }
    hg.place = place
    const tl = gsap.timeline()
    if (!hg.vis || !hg.c || w.reduced) { hg.c = to; hg.vis = 1; hg.q = Q.id(); hg.level = 1 }
    else {
      const from: Vec3 = [...hg.c]
      const st = { u: 0 }
      tl.to(st, {
        u: 1, duration: 0.42, ease: 'power2.inOut',
        onUpdate: () => { hg.c = [lerp(from[0], to[0], st.u), lerp(from[1], to[1], st.u) + Math.sin(st.u * PI) * 0.55, lerp(from[2], to[2], st.u)]; hg.q = Q.axis(1, 0, 0.2, st.u * PI); hg.level = lerp(hg.level, 1, st.u * 0.2) },
        onComplete: () => { hg.q = Q.id(); hg.level = 1; sample('chip-lay', 0.35); sound('sand', 0.4) },
      })
    }
    tl.to(hg, { level: 0, duration: Math.max(0.1, seconds), ease: 'none' })
    hg.warn = 0
    this.hgTl = tl
  }

  /** The last seconds: the hourglass shivers and a tick warns. */
  turnWarn(): void {
    const hg = this.w.hg
    if (!hg.c || hg.warn) return
    hg.warn = 1
    sound('warn')
    gsap.fromTo(hg.c, { 0: hg.c[0] + 0.02 }, { 0: hg.c[0], duration: 0.18, ease: 'elastic.out(1, 0.2)' })
  }

  /** Paused: the sand stands still. */
  pauseTurn(on: boolean): void {
    if (!this.hgTl) return
    if (on) this.hgTl.pause()
    else this.hgTl.resume()
  }

  /* ---------- actions ---------- */
  /** A seat's action: chips fly from its stack to its bet with a word in brass, sized by the bet; a fold
   * tosses the cards a little forward; a check knocks twice on the felt. */
  async act(place: number, a: { kind: string; put: number; to: number; allIn: boolean; timedOut: boolean; potNow: number; bb: number; cards: CardObj[]; opening: boolean }): Promise<void> {
    const w = this.w, g = w.geo[place]
    if (!g) return
    if (a.kind === 'fold') {
      const tl = gsap.timeline()
      if (place === 0) a.cards.forEach((c, k) => tl.add(this.moveCard(c, { p: [c.p[0], c.p[1] + 0.02, c.p[2]], q: Q.mul(c.q, Q.axis(0, 0, 1, PI)), s: c.s }, { dur: 0.22, arc: 0.12 }), k * 0.05))
      tl.add(this.tossAway(a.cards, place === 0 ? 0.24 : 0), 0)
      if (w.signs[place]) w.signs[place]!.dim = 0.55
      this.track(tl)
      this.callStamp(place, a.timedOut ? this.words.timeOut : this.words.fold, a.timedOut ? 0.3 : 0.08, { danger: a.timedOut })
      await this.sleep(0.2)
      return
    }
    if (a.kind === 'check') {
      sound('knock', 2)
      // two knocks on the felt: rings that dent the nap
      for (let r = 0; r < 2; r++) {
        gsap.delayedCall(r * 0.13, () => {
          const m = { x: g.bet[0], z: g.bet[1], r: 0.2, kind: 3, k: 0.7 }
          w.marks.push(m)
          gsap.to(m, { r: 0.75, k: 0, duration: 0.6, ease: 'power2.out', onComplete: () => { w.marks = w.marks.filter((x) => x !== m) } })
        })
      }
      const sg = w.signs[place]
      if (sg) gsap.fromTo(sg, { pop: -0.06 }, { pop: 0, duration: 0.3, ease: 'back.out(3)' })
      this.callStamp(place, this.words.check, 0.02)
      await this.sleep(0.3)
      return
    }
    const k = clamp(a.put / Math.max(a.potNow, a.bb * 3), 0, 1.2)
    const big = a.kind === 'raise' && a.put >= a.potNow * 0.9
    const label = a.allIn ? this.words.allIn : a.kind === 'call' ? this.words.act('call', this.format(a.put)) : this.words.act(a.opening ? 'bet' : 'raise', this.format(a.to))
    const fly = flyChips(w, { kind: 'stack', place }, { kind: 'bet', place }, a.put, { arc: a.kind === 'call' ? 0.3 : 0.6, max: a.kind === 'call' ? 4 : 9, sparks: a.kind !== 'call' })
    if (a.allIn) {
      if (place === 0) {
        const sz = w.phone ? 0.88 : 0.95, wy = w.phone ? 0.6 : 0.3
        const { hw, hh } = this.wordHalf(this.words.allIn, sz)
        const cands: [number, number][] = w.phone ? [[0, -1.62], [0, -1.5], [1.3, (w.phoneZ?.myZ ?? 0) + 1.3]] : [[g.stack[0] - 0.1, g.stack[1] - 0.85], [g.stack[0] - 0.25, g.stack[1] - 0.7], [g.stack[0] + 0.1, g.stack[1] - 0.7]]
        const sp = freeSpot(w, this.scene.renderer.camera.scale, cands, hw, hh, wy, null, true)
        this.stamp(this.words.allIn, { at: [sp.at[0], wy, sp.at[1]], size: sz * sp.scale, rot: -0.12, hold: 1.2, wave: true })
        shake(w, 0.55)
        sound('boom', 0.5)
      } else {
        this.callStamp(place, this.words.allIn, 0.85, { rot: -0.1 })
        burst(w, [g.bet[0], 0.2, g.bet[1]], 18, 'spark')
      }
    } else this.callStamp(place, label, a.kind === 'call' ? 0.12 : clamp(0.35 + k * 0.5, 0.35, 0.95))
    if (big && !a.allIn) { punch(w, 0.035); shake(w, 0.35); sound('boom', 0.35) }
    const sg = w.signs[place]
    if (sg && a.kind !== 'call') gsap.fromTo(sg, { pop: 0.1 }, { pop: 0, duration: 0.5, ease: 'back.out(3)' })
    if (a.allIn && !w.reduced) {
      // all-in: the camera leans in, a deep swell under the chips
      this.track(gsap.timeline().to(w.fx, { zoom: 0.05, duration: 0.35, ease: 'power2.out' }).to(w.fx, { zoom: 0, duration: 0.7, ease: 'power2.inOut' }, '+=0.6'))
      sound('swell', true)
    }
    await fly
    // the chips land with weight: a thud, a dent in the felt, dust; bigger bets hit harder
    this.impact([g.bet[0], 0, g.bet[1]], a.allIn ? 1 : a.kind === 'call' ? 0.25 : clamp(0.35 + k * 0.6, 0.35, 0.9))
    if (a.allIn) hitstop(w, 70)
    await this.sleep(0.04)
  }

  /** The cards tossed a little forward, toward the middle, fading as they slide. */
  tossAway(cs: CardObj[], delay = 0): gsap.core.Timeline {
    const w = this.w
    const tl = gsap.timeline({ delay })
    const gens = cs.map((c) => c.gen)
    cs.forEach((c, k) => {
      const dx = -c.p[0], dz = w.fixed.pot[1] - c.p[2], d = Math.hypot(dx, dz) || 1
      const to: Pose = { p: [c.p[0] + (dx / d) * 0.6 + rnd(w, -0.06, 0.06), Math.max(0.006, c.p[1] * 0.4), c.p[2] + (dz / d) * 0.6 + rnd(w, -0.06, 0.06)], q: Q.mul(c.q, Q.axis(0, 1, 0, rnd(w, -0.5, 0.5))), s: c.s }
      tl.add(this.moveCard(c, to, { dur: 0.32, arc: 0.12, ease: 'power2.out', ...(k === 0 ? { onStart: () => sample('card-shove', 0.5) } : {}) }), k * 0.05)
      tl.to(c, { alpha: 0, duration: 0.28 }, 0.1 + k * 0.05)
    })
    // a card put back into play since (a new hand dealt it) is left alone
    tl.call(() => cs.forEach((c, k) => { if (c.gen !== gens[k]) return; c.vis = false; c.alpha = 1; c.mint = 0; c.burn = 0; c.gold = 0 }))
    for (const c of cs) c.moves.push(tl)
    return this.track(tl)
  }

  /* ---------- streets ---------- */
  /** This street's bets fly into the pot; the blinds' discs leave. */
  async gather(): Promise<void> {
    const w = this.w
    const fl: Promise<void>[] = []
    w.geo.forEach((_, place) => { const shown = w.piles.bet[place]?.shown ?? 0; if (shown > 0) fl.push(flyChips(w, { kind: 'bet', place }, { kind: 'pot', place: 0 }, shown, { max: 6, arc: 0.25, stagger: 0.03 })) })
    if (fl.length) { sample('chips-handle', 0.5); await Promise.all(fl); await this.sleep(0.1) }
    for (const k of ['sb', 'bb'] as const) if (w.discs[k].vis) this.track(gsap.to(w.discs[k], { vis: 0, duration: 0.3 }))
  }

  /** A card off the deck onto the burn pile (staging only: the engine burns nothing). */
  async burnCard(): Promise<void> {
    const w = this.w
    const c = claim(this.card(`burn${this.burnN}`))
    setFace(c, null)
    c.p = this.boxTop(); c.q = downQ(0); c.vis = true; c.s = 1
    const b = w.fixed.burn
    if (w.phone) {
      // the phone has no felt to spare for a burn pile: the card slides off the deck and is tucked back under the box
      await this.done(this.moveCard(c, { p: [b[0] + 0.45, 0.3, b[1] - 0.1], q: downQ(0.3), s: 0.92 }, { dur: 0.22, arc: 0.15, onStart: () => sample('card-slide', 0.4) }))
      await this.done(gsap.to(c, { alpha: 0, duration: 0.25, onComplete: () => { c.vis = false; c.alpha = 1 } }))
      return
    }
    await this.done(this.moveCard(c, { p: [b[0] + rnd(w, -0.04, 0.04), 0.006 + this.burnN++ * 0.003, b[1] + rnd(w, -0.04, 0.04)], q: downQ(rnd(w, -0.15, 0.15)), s: 0.92 }, { dur: 0.28, arc: 0.2, onStart: () => sample('card-slide', 0.4) }))
  }

  /** The street's next card leaves the deck at `at`: off the box, or, while the Raio-X has cards half out
   * of it, the first of them, the very card seen, its glass or its mint rim fading as it goes (so no
   * second card comes). */
  private offDeck(c: CardObj, tl: gsap.core.Timeline, at: number): void {
    const ray = [...this.w.cards.values()].filter((x) => x.vis && x.key.startsWith('ray')).sort((a, b) => a.key.localeCompare(b.key, 'en', { numeric: true }))[0]
    if (!ray) {
      c.p = this.boxTop(); c.q = downQ(0); c.vis = false
      tl.call(() => { c.vis = true }, undefined, at)
      return
    }
    claim(ray)
    Object.assign(c, { p: [...ray.p], q: [...ray.q], s: ray.s, vis: true, alpha: 1, burn: ray.burn, mint: ray.mint })
    ray.vis = false
    // the frost thins to a plain back (a burn in (0, 1] would be another card's light), then the face shows as it turns
    if (c.burn > 1) { tl.to(c, { burn: 1.001, duration: 0.3 }, at); tl.set(c, { burn: 0 }, at + 0.3) }
    tl.to(c, { mint: 0, duration: 0.4 }, at)
  }

  /** The board's new cards: the flop lands as a stack, fans out and turns in place card by card,
   * each slamming onto the felt; the turn and the river turn with weight (the river with my hand
   * alive: a lean, two heartbeats, a peek). */
  async street(codes: string[], start: number, inverted: boolean, drama = false): Promise<void> {
    await this.gather()
    await this.burnCard()
    const w = this.w
    const tl = gsap.timeline()
    const down = downQ(inverted ? PI : 0)
    if (codes.length === 3) {
      const p0 = boardPose(w, start, inverted)
      codes.forEach((code, k) => {
        const c = claim(this.card(`b${start + k}`))
        setFace(c, code)
        this.offDeck(c, tl, k * 0.06)
        tl.add(this.moveCard(c, { p: [p0.p[0], 0.006 + k * 0.004, p0.p[2]], q: down, s: p0.s }, { dur: 0.3, arc: 0.3, onStart: () => sample('card-slide', 0.5) }), k * 0.06)
      })
      codes.forEach((_, k) => { const c = this.card(`b${start + k}`), p = boardPose(w, start + k, inverted); tl.add(this.moveCard(c, { p: p.p, q: down, s: p.s }, { dur: 0.28, arc: 0.02, ease: 'power3.out' }), 0.5 + k * 0.03) })
      tl.call(() => sample('card-fan', 0.5), undefined, 0.5)
      codes.forEach((_, k) => {
        const c = this.card(`b${start + k}`), p = boardPose(w, start + k, inverted)
        tl.add(this.flipUp(c, p, inverted, true), 0.9 + k * 0.3)
        tl.call(() => this.slamCard(c, 0.7 + k * 0.15), undefined, 0.9 + k * 0.3 + 0.4)
      })
    } else {
      for (const [k, code] of codes.entries()) {
        const c = claim(this.card(`b${start + k}`)), p = boardPose(w, start + k, inverted)
        setFace(c, code)
        this.offDeck(c, tl, k * 0.4)
        tl.add(this.moveCard(c, { p: p.p, q: down, s: p.s }, { dur: 0.32, arc: 0.3, onStart: () => sample('card-slide', 0.5) }), k * 0.4)
        if (drama && !w.reduced && codes.length === 1) {
          tl.to(w.fx, { zoom: 0.07, duration: 0.6, ease: 'power2.inOut' }, 0.3)
          tl.call(() => sound('heartbeat'), undefined, 0.5)
          tl.call(() => sound('heartbeat'), undefined, 1.2)
          const st = { u: 0 }
          tl.to(st, { u: 1, duration: 0.35, onUpdate: () => { c.q = Q.mul(down, Q.axis(0, 0, 1, -st.u * 0.6)); c.p[1] = 0.006 + st.u * 0.05 } }, 1.5)
          tl.to({}, { duration: 0.35 }, 1.85)
          tl.add(this.flipUp(c, p, inverted), 2.1)
          tl.to(w.fx, { zoom: 0, duration: 0.6, ease: 'power2.inOut' }, 2.6)
        } else {
          tl.add(this.flipUp(c, p, inverted, true), 0.65 + k * 0.4)
          tl.call(() => this.slamCard(c, 1), undefined, 0.65 + k * 0.4 + 0.4)
        }
      }
    }
    await this.done(tl)
  }

  /** A card turns face up where it lies (under the inverted hand, end over end so its pip lands upside down). */
  flipUp(c: CardObj, pose: Pose, inverted: boolean, heavy = false): gsap.core.Timeline {
    const tl = gsap.timeline()
    tl.add(this.moveCard(c, pose, {
      dur: inverted ? 0.6 : heavy ? 0.4 : 0.36, arc: inverted ? 0.5 : heavy ? 0.42 : 0.22, spin: inverted ? PI * 2 : 0, ease: heavy ? 'power3.in' : 'power2.inOut',
      onStart: () => { sample('card-place', 0.45); if (inverted) sound('whoosh', 0.4, 500, 1500, 0.1) },
    }))
    tl.fromTo(c, { gold: 0.7 }, { gold: 0, duration: 0.6 }, 0.25)
    return tl
  }

  /** An all-in: the hands are open; each missing card lands face down, rocks under a heartbeat, then turns. */
  async runout(streets: { codes: string[]; start: number }[], inverted: boolean): Promise<void> {
    const w = this.w
    for (const st of streets) {
      await this.gather()
      await this.burnCard()
      const tl = gsap.timeline()
      const down = downQ(inverted ? PI : 0)
      st.codes.forEach((code, k) => {
        const c = claim(this.card(`b${st.start + k}`)), p = boardPose(w, st.start + k, inverted)
        setFace(c, code)
        c.p = this.boxTop(); c.q = downQ(0); c.vis = false
        tl.call(() => { c.vis = true }, undefined, k * 0.12)
        tl.add(this.moveCard(c, { p: p.p, q: down, s: p.s }, { dur: 0.3, arc: 0.3, onStart: () => sample('card-slide', 0.5) }), k * 0.12)
      })
      const rock = st.codes.length === 1 ? (st.start === 4 ? 1.44 : 0.64) : 0.3
      if (!w.reduced && st.codes.length === 1) {
        tl.to(w.fx, { zoom: 0.05, duration: 0.4 }, 0.3)
        tl.call(() => sound('heartbeat'), undefined, 0.4)
        if (rock > 1) tl.call(() => sound('heartbeat'), undefined, 0.95)
        const c = this.card(`b${st.start}`)
        const s = { u: 0 }
        tl.to(s, { u: 1, duration: rock, onUpdate: () => { c.q = Q.mul(down, Q.axis(0, 0, 1, Math.sin(s.u * PI * 6) * 0.06 * (1 - s.u))) } }, 0.35)
        tl.to(w.fx, { zoom: 0, duration: 0.4 }, 0.4 + rock)
      }
      st.codes.forEach((_, k) => tl.add(this.flipUp(this.card(`b${st.start + k}`), boardPose(w, st.start + k, inverted), inverted), 0.4 + rock + k * 0.2))
      await this.done(tl)
    }
  }

  /* ---------- the showdown ---------- */
  /** The camera leans in, a riser; each hand opens in turn card by card, slamming; if mine is alive the
   * last hand waits two heartbeats; a beat of silence, then the result. */
  async showdown(hands: { place: number; seat: number; cards: string[] }[], mineLive: boolean): Promise<void> {
    const w = this.w
    const tl = gsap.timeline()
    const opp = hands.filter((h) => h.place !== 0 || w.me === null)
    // nobody acts at the showdown: the hourglass leaves the table
    if (w.hg.vis) { this.hgTl?.kill(); tl.to(w.hg, { vis: 0, duration: 0.25 }, 0) }
    if (!w.reduced) { tl.to(w.fx, { zoom: w.phone ? 0.015 : 0.05, duration: 0.8, ease: 'power2.inOut' }, 0); tl.call(() => sound('riser', 1.2 + opp.length * 0.5), undefined, 0) }
    let t = 0.4
    opp.forEach((h, n) => {
      if (mineLive && n === opp.length - 1 && !w.reduced) { tl.call(() => sound('heartbeat'), undefined, t); tl.call(() => sound('heartbeat'), undefined, t + 0.55); t += 1.0 }
      h.cards.forEach((code, k) => {
        const c = this.card(`s${h.seat}:${k}`)
        tl.call(() => { setFace(c, code) }, undefined, t + k * 0.17)
        tl.add(this.moveCard(c, seatCardPose(w, h.place, k, h.cards.length, true, false), { dur: 0.34, arc: 0.4, ease: 'power3.in', onStart: () => sample('card-place', 0.5) }), t + k * 0.17)
        tl.call(() => this.slamCard(c, 0.55), undefined, t + k * 0.17 + 0.34)
      })
      t += h.cards.length * 0.17 + 0.45
    })
    tl.to({}, { duration: 0.35 }, t)
    await this.done(tl)
  }

  /** The camera eases back after a lean. */
  zoomTo(z = 0, dur = 0.6): void { gsap.to(this.w.fx, { zoom: z, duration: this.w.reduced ? 0.01 : dur, ease: 'power2.inOut' }) }

  /** A bot's hand, engraved on its plate until the next hand. */
  handLabel(place: number, name: string): void {
    if (place === 0 && this.w.me !== null) return // mine is told by the HUD and the ladder
    this.plateSay(place, name, true, 0.6)
    sound('stamp', 0.7)
  }

  /** Another seat takes a pot: the chips run to its stack, "+N" lands by its seat. */
  async otherWins(place: number, amount: number): Promise<void> {
    const w = this.w
    const sg = w.signs[place]
    if (sg) gsap.fromTo(sg, { pop: 0.14 }, { pop: 0, duration: 0.6, ease: 'back.out(3)' })
    await flyChips(w, { kind: 'pot', place: 0 }, { kind: 'stack', place }, amount, { max: 10, arc: 0.6, stagger: 0.035, spread: 1.4 })
    const text = this.words.plus(this.format(amount))
    const { hw, hh } = this.wordHalf(text, 0.55)
    const sp = seatSpot(w, this.scene.renderer.camera.scale, place, hw, hh, 0.3)
    this.stamp(text, { at: [sp.at[0], 0.3, sp.at[1]], size: 0.55 * sp.scale, hold: 1.1 })
    await this.sleep(0.4)
  }

  /** An uncalled bet goes back to its owner's stack (no word: it was never won). */
  async giveBack(place: number, amount: number): Promise<void> {
    sample('chips-handle', 0.45)
    await flyChips(this.w, { kind: 'pot', place: 0 }, { kind: 'stack', place }, amount, { max: 10, arc: 0.5, stagger: 0.03, spread: 1.2 })
    await this.sleep(0.15)
  }

  /** Resolves when no chip is left in the air (a fountain may still be landing when its timeline ends). */
  async flown(): Promise<void> {
    for (let i = 0; i < 100 && this.w.flyers.length && !this.fast; i++) await this.sleep(0.1)
  }

  /** Paused: every staging timeline and the hourglass stand still. */
  pause(on: boolean): void {
    for (const tl of this.live) { if (on) tl.pause(); else tl.resume() }
    this.pauseTurn(on)
  }

  /** A seat is knocked out: its plate dims for good. */
  async eliminate(place: number): Promise<void> {
    const sg = this.w.signs[place]
    if (sg) this.track(gsap.to(sg, { dim: 1, duration: 1.2 }))
    await this.sleep(0.3)
  }

  /** The height a word floats at shows this much further back on the felt. */
  lift(y: number): number { return liftZ(this.w, y) }
}

export { yawQ }

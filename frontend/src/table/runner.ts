import { gsap } from 'gsap'
import { knock as knockSound, sample, thump } from '../audio/sfx'
import { prefersReducedMotion } from '../design/motion'
import { Timeline } from '../rewards/effects'
import { vignette } from '../rewards/ladder'
import type { TableAction } from './actions'
import { callout, camera, coins, feltFlash, flareRing, ghost, type Point, puff, quake, type Rect, ripple, slam, spawn, sparks, type TagTone } from './fx'
import { flip } from './flip'
import { DENOMINATIONS, type Denomination } from './pile'
import type { Step } from './plan'

export interface Texts {
  /** The pill's words and tone for an action ("Aumentou para 80", gold). */
  tag: (act: TableAction) => { text: string; tone: TagTone }
  /** An amount in the player's language ("1.020"). */
  amount: (n: number) => string
}

type StepOf<F extends Step['fx']> = Extract<Step, { fx: F }>

/** How long each step keeps the table busy (ms). */
const LENGTH: Record<Step['fx'], number> = {
  tag: 0, chips: 900, feed: 600, knock: 350, throw: 900, collect: 600, dealer: 700, shuffle: 700,
  deal: 400, flip: 400, move: 500, gather: 700, pile: 500, flop: 1700, street: 2600,
}
/** Steps that rebuild the table (a street, a hand): a new one more than a second behind cuts them short. */
const STRUCTURAL = new Set<Step['fx']>(['collect', 'gather', 'flop', 'street', 'deal', 'pile'])
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
/** The value a chip on the felt carries (data-value), for the chip flown to it. */
const valueOf = (chip: Element | undefined): Denomination | undefined => {
  const v = Number(chip?.getAttribute('data-value'))
  return DENOMINATIONS.includes(v as Denomination) ? (v as Denomination) : undefined
}
const center = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/**
 * Plays the planner's steps on one table (spec §4.3). Steps start as soon as their view arrives
 * and may overlap. When a street or a hand arrives while the last one still has more than a second
 * to go, what is left of it is dropped and everything it hid shows at once; cancel() does the same.
 */
export class TableMotion {
  private tl = new Timeline()
  /** Bumped by cancel(): a GSAP callback of an older play finds it changed and does nothing. */
  private era = 0
  private hidden = new Set<HTMLElement>()
  /** Cards a later move keeps where they were until their turn. */
  private held = new Set<HTMLElement>()
  private structuralUntil = 0
  private texts: Texts = { tag: () => ({ text: '', tone: 'plain' }), amount: String }
  private me: number | null = null
  /** Each seat's pill: a new action replaces the last one at once. */
  private tags = new Map<number, HTMLElement>()
  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  /** `texts` come with every play, so a change of language or names is never stale. */
  play(steps: Step[], texts: Texts, me: number | null): void {
    this.texts = texts
    this.me = me
    const reduced = prefersReducedMotion()
    const structural = steps.some((s) => STRUCTURAL.has(s.fx))
    if (structural && this.structuralUntil - Date.now() > 1000) this.cancel()
    for (const step of steps) {
      if (!reduced) this.prepare(step)
      this.tl.at(step.at, () => this.perform(step, reduced))
      if (STRUCTURAL.has(step.fx)) this.structuralUntil = Math.max(this.structuralUntil, Date.now() + step.at + LENGTH[step.fx])
    }
  }

  cancel(): void {
    this.era += 1
    this.tl.cancel()
    this.tl = new Timeline()
    for (const el of this.hidden) {
      gsap.killTweensOf(el)
      gsap.set(el, { clearProps: 'transform' })
      el.style.removeProperty('opacity')
    }
    this.hidden.clear()
    this.held.clear()
    this.structuralUntil = 0
    // A dropped flip or camera return would leave a card face down, or the table zoomed: every card
    // goes back to the face React draws, and the stage to rest.
    for (const card of this.root.querySelectorAll<HTMLElement>('[data-card-key]')) {
      const inner = card.querySelector('.tc-in')
      gsap.killTweensOf([card, inner])
      gsap.set(card, { clearProps: 'transform' })
      if (inner) gsap.set(inner, { clearProps: 'transform' })
      card.classList.toggle('tc-down', card.getAttribute('data-face') === 'back')
    }
    const stage = this.root.querySelector('[data-reward="stage"]')
    if (stage) {
      gsap.killTweensOf(stage)
      gsap.set(stage, { clearProps: 'transform' })
    }
  }

  private hide(el: HTMLElement | null): void {
    if (!el) return
    el.style.opacity = '0'
    this.hidden.add(el)
  }

  private show(el: HTMLElement): void {
    el.style.removeProperty('opacity')
    this.hidden.delete(el)
  }

  /** Before the first paint: what a step brings in waits hidden until its turn, and a card that
   * moves later waits where it was (my live hand in the bar while a new hand is shuffled). */
  private prepare(step: Step): void {
    switch (step.fx) {
      case 'move': if (step.at > 0) this.hold(step); break
      case 'chips': this.chipsOf(step.key, step.from, step.to).forEach((chip) => this.hide(chip)); break
      case 'deal': case 'street': this.hide(this.card(step.key)); break
      case 'flop': step.keys.forEach((key) => this.hide(this.card(key))); break
      case 'pile': this.pileChips(step.from, step.to).forEach((chip) => this.hide(chip)); break
      default: break
    }
  }

  private perform(step: Step, reduced: boolean): void {
    if (reduced) {
      this.still(step)
      return
    }
    switch (step.fx) {
      case 'tag': this.tag(step, false); break
      case 'chips': this.chips(step); break
      case 'feed': this.feed(step); break
      case 'knock': this.knock(step.seat, false); break
      case 'throw': this.throwCard(step); break
      case 'collect': this.collect(step); break
      case 'dealer': this.dealer(step.from); break
      case 'shuffle': this.shuffle(); break
      case 'deal': this.deal(step); break
      case 'flip': this.turn(step); break
      case 'move': this.move(step); break
      case 'gather': this.gather(step); break
      case 'pile': this.pile(step); break
      case 'flop': this.flop(step.keys); break
      case 'street': this.street(step); break
    }
  }

  /** Reduced motion: the table already shows the end; only what is said and heard remains. */
  private still(step: Step): void {
    if (step.fx === 'tag') this.tag(step, true)
    else if (step.fx === 'knock') this.knock(step.seat, true)
    else if (step.fx === 'chips') sample('collide', 0.6)
    else if (step.fx === 'deal' || step.fx === 'flip') sample('place', 0.5)
  }

  // ------------------------------------------------------------ where things are
  private card(key: string): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(`[data-card-key="${key}"]`)
  }

  private chipsOf(key: string, from: number, to: number): HTMLElement[] {
    const stack = this.root.querySelector(`[data-bet-key="${key}"]`)
    return stack ? [...stack.querySelectorAll<HTMLElement>('[data-chip]')].slice(from, to) : []
  }

  private pileChips(from: number, to: number): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('[data-reward="pile"] [data-chip]')].slice(from, to)
  }

  private plate(seat: number): Element | null {
    if (seat === this.me) return this.root.querySelector('[data-reward="balance"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    return this.root.querySelector(`[data-seat="${seat}"] button`) ?? this.root.querySelector(`[data-seat="${seat}"]`)
  }

  /** The deck (the desktop table), or the board on a phone, which has none. */
  private deck(): Point {
    const deck = this.root.querySelector('[data-reward="deck"]')
    if (deck) {
      const r = deck.getBoundingClientRect()
      return { x: r.left, y: r.top }
    }
    return center(this.root.querySelector('[data-reward="board"]') ?? this.root)
  }

  /** The pot: the foot of the desktop pile, or the phone's pot plaque. */
  private pot(): Point {
    const pot = this.root.querySelector('[data-reward="pot"]')
    if (!pot) return center(this.root.querySelector('[data-reward="board"]') ?? this.root)
    const r = pot.getBoundingClientRect()
    return r.width === 0 ? { x: r.left, y: r.top - 10 } : center(pot)
  }

  private abs(rel: Rect): Rect {
    const o = this.root.getBoundingClientRect()
    return { ...rel, x: rel.x + o.left, y: rel.y + o.top }
  }

  /** The middle of the table, just above the board: where thrown cards land. */
  private muck(order: number): Point {
    const board = this.root.querySelector('[data-reward="board"]')
    const r = (board ?? this.root).getBoundingClientRect()
    return { x: r.left + r.width / 2 + rnd(-60, 60) + order * 18, y: r.top - 40 + rnd(-8, 8) }
  }

  // ------------------------------------------------------------ actions
  private tag(step: StepOf<'tag'>, still: boolean): void {
    const { text, tone } = this.texts.tag(step.act)
    const was = this.tags.get(step.act.seat)
    if (was) {
      gsap.killTweensOf(was)
      was.remove()
    }
    this.tags.set(step.act.seat, callout(this.tl, this.tagPoint(step.act.seat), text, tone, step.act.kind === 'fold' ? 1000 : 1400, still))
  }

  /** Over a seat's plate (its cards included); for me, under my cards on the felt or over them in the bar. */
  private tagPoint(seat: number): Point {
    const plate = this.root.querySelector(`[data-seat="${seat}"]`)
    if (plate) {
      const r = plate.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top - 6 }
    }
    const mine = this.root.querySelector('[data-reward="my-seat"][data-place="felt"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    const r = (mine ?? this.root).getBoundingClientRect()
    const below = mine?.getAttribute('data-place') === 'felt'
    return { x: r.left + r.width / 2, y: below ? r.bottom + 22 : r.top - 16 }
  }

  private flight(power: StepOf<'chips'>['power']) {
    const strong = power !== 'call'
    const heavy = power === 'heavy'
    return { strong, heavy, arc: heavy ? 135 : strong ? 88 : 50, ms: heavy ? 600 : 500, stagger: strong ? 45 : 75, count: heavy ? 6 : strong ? 4 : 2 }
  }

  private chips(step: StepOf<'chips'>): void {
    const stack = this.root.querySelector<HTMLElement>(`[data-bet-key="${step.key}"]`)
    const from = this.plate(step.seat)
    if (!stack || !from) return
    const chips = this.chipsOf(step.key, step.from, step.to)
    // A stack is anchored at its foot (a 0 x 0 box); a phone's pill is a box of its own.
    const r = stack.getBoundingClientRect()
    const to = chips.length > 0 ? { x: r.left, y: r.top - 5 } : center(stack)
    const f = this.flight(step.power)
    // Spec §4.1: 2 to 4 chips fly for a call, 4 to 12 for a bet or raise; each one lands its share of the stack's new chips.
    const [fewest, most] = f.strong ? [4, 12] : [2, 4]
    const flown = chips.length > 0 ? Math.min(most, Math.max(fewest, chips.length)) : f.count
    sample('handle', 0.45)
    const end = coins(this.tl, center(from), to, flown, {
      arc: f.arc, ms: f.ms, stagger: f.stagger,
      values: Array.from({ length: flown }, (_, i) => valueOf(chips[Math.floor((i * chips.length) / flown)])),
      land: (i) => {
        for (const chip of chips.slice(Math.floor((i * chips.length) / flown), Math.floor(((i + 1) * chips.length) / flown))) {
          this.show(chip)
          gsap.fromTo(chip, { y: -16 }, { y: 0, duration: 0.32, ease: 'bounce.out' })
        }
        gsap.fromTo(stack, { scale: 1.12 }, { scale: 1, duration: 0.22, ease: 'back.out(3)', overwrite: 'auto' })
        sample(i === 0 ? 'collide' : 'lay', 0.75)
      },
    })
    this.tl.at(end, () => {
      const pill = stack.querySelector('.rounded-full') ?? stack
      gsap.fromTo(pill, { scale: f.heavy ? 2.2 : f.strong ? 1.7 : 1.3 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' })
      if (!f.strong) {
        feltFlash(this.tl, to, 0.55)
        return
      }
      slam(this.tl, { x: to.x, y: to.y - 58 }, this.texts.amount(step.amount), f.heavy ? 76 : 54, f.heavy ? 450 : 250)
      ripple(this.tl, to, f.heavy ? 5.5 : 3.6, true)
      feltFlash(this.tl, to, f.heavy ? 1.7 : 1)
      sparks(this.tl, { x: to.x, y: to.y - 14 }, f.heavy ? 32 : 14, f.heavy ? 1.35 : 1)
      flareRing(from)
      sample('stack')
      thump(f.heavy ? 1.6 : 0.7)
      if (f.heavy) {
        const stage = this.root.querySelector<HTMLElement>('[data-reward="stage"]')
        if (stage) {
          camera(stage, to, 1.04, 100, 'power2.out')
          this.tl.at(120, () => camera(stage, to, 1, 550, 'power3.out'))
          quake(stage, 7, 420)
        }
        vignette(this.tl, 1000)
      }
    })
  }

  /** The call that closed a street, into its stack's last place, just before the street is gathered. */
  private feed(step: StepOf<'feed'>): void {
    const from = this.plate(step.seat)
    if (!from) return
    const to = this.abs(step.bet.rect)
    const f = this.flight(step.power)
    sample('handle', 0.45)
    const values = [...step.bet.node.querySelectorAll('[data-chip]')].reverse().map(valueOf)
    coins(this.tl, center(from), { x: to.x, y: to.y - 5 }, f.count, { arc: f.arc, ms: f.ms, stagger: f.stagger, values, land: (i) => sample(i === 0 ? 'collide' : 'lay', 0.75) })
  }

  private knock(seat: number, still: boolean): void {
    const plate = this.plate(seat)
    const oval = this.root.querySelector('[data-reward="oval"]')
    for (const delay of [0, 175]) {
      this.tl.at(delay, () => {
        knockSound()
        if (still || !plate) return
        gsap.fromTo(plate, { y: 0 }, { y: 3, duration: 0.06, yoyo: true, repeat: 1 })
        const p = center(plate), c = oval ? center(oval) : p
        ripple(this.tl, { x: p.x + (c.x - p.x) * 0.35, y: p.y + (c.y - p.y) * 0.35 })
      })
    }
  }

  private throwCard(step: StepOf<'throw'>): void {
    const rect = this.abs(step.card.rect)
    const holder = ghost(this.tl, step.card.node, rect, 1900)
    const land = this.muck(step.order)
    const mid = { x: (rect.x + land.x) / 2 + rnd(-30, 30), y: (rect.y + land.y) / 2 - 34 }
    const scale = step.mine ? 0.48 : 1
    if (step.mine) flip(step.card.node, { toUp: false, ms: 200 })
    sample('shove')
    const era = this.era
    gsap.timeline({ delay: step.mine ? 0.2 : 0 })
      .to(holder, { scale: step.mine ? 1.04 : 1.3, y: rect.y - 12, duration: 0.09, ease: 'power2.out' })
      .to(holder, { motionPath: { path: [{ x: rect.x, y: rect.y - 12 }, mid, land], curviness: 1 }, rotation: (step.order ? -1 : 1) * rnd(260, 420), scale, duration: 0.5, ease: 'power3.out' })
      .fromTo(holder, { filter: 'blur(1.6px)' }, { filter: 'blur(0px)', duration: 0.32, ease: 'power1.in' }, '<')
      .add(() => {
        if (era !== this.era) return // the table moved on (a cancel, an unmount): no dust, no sound
        sample('place', 0.35)
        puff(this.tl, { x: land.x, y: land.y + 10 }, 7)
      })
      .to(holder, { x: `+=${rnd(10, 28) * (land.x < rect.x ? -1 : 1)}`, y: `+=${rnd(-6, 8)}`, rotation: `+=${rnd(-18, 18)}`, duration: 0.34, ease: 'power2.out' })
      .to(holder, { opacity: 0, scale: scale * 0.9, duration: 0.5, delay: 0.55, ease: 'power1.in' })
  }

  // ------------------------------------------------------------ hands and streets
  private collect(step: StepOf<'collect'>): void {
    const holder = ghost(this.tl, step.card.node, this.abs(step.card.rect), 650)
    const deck = this.deck()
    if (step.order === 0) sample('slide')
    gsap.to(holder, { x: deck.x, y: deck.y, rotation: 0, scale: 0.6, opacity: 0, duration: 0.45, delay: step.order * 0.015, ease: 'power2.in' })
  }

  private dealer(from: Rect): void {
    const disc = this.root.querySelector('[data-reward="dealer"]')
    if (!disc) return
    const was = this.abs(from), now = center(disc)
    sample('lay', 0.5)
    gsap.from(disc, { x: was.x - now.x, y: was.y - now.y, rotation: -360, duration: 0.7, ease: 'power3.inOut' })
  }

  private shuffle(): void {
    const layers = [...this.root.querySelectorAll('[data-reward="deck"] [data-layer]')]
    if (layers.length === 0) return
    sample('shuffle')
    const tl = gsap.timeline()
    for (let rep = 0; rep < 2; rep++) {
      tl.to(layers, { x: (i: number) => (i % 2 ? 30 : -30), rotation: (i: number) => (i % 2 ? 9 : -9), duration: 0.16, ease: 'power2.out', stagger: 0.015 })
        .to(layers, { x: 0, rotation: 0, duration: 0.18, ease: 'power2.in', stagger: { each: 0.022, from: 'end' } })
    }
  }

  /** A card from the deck to where the table already draws it, spinning half a turn. */
  private fly(card: HTMLElement, down: boolean, delay = 0, scale0 = 0.6): gsap.core.Tween {
    this.show(card)
    if (down) card.classList.add('tc-down')
    const deck = this.deck(), at = center(card)
    return gsap.fromTo(card, { x: deck.x - at.x, y: deck.y - at.y, rotation: -170, scale: scale0 },
      { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.36, delay, ease: 'power3.out', clearProps: 'transform',
        // It settles with a little wobble (spec §4.1).
        onComplete: () => { gsap.fromTo(card, { rotation: rnd(-5, 5) }, { rotation: 0, duration: 0.45, ease: 'elastic.out(1, 0.4)', clearProps: 'transform' }) } })
  }

  private deal(step: StepOf<'deal'>): void {
    const card = this.card(step.key)
    if (!card) return
    sample('slide', 0.7)
    this.fly(card, step.down)
  }

  private shine(card: Element, delay = 0.18): void {
    const light = card.querySelector('.tc-shine > i')
    if (light) gsap.fromTo(light, { xPercent: 0 }, { xPercent: 200, duration: 0.55, delay, ease: 'power2.inOut' })
  }

  private turn(step: StepOf<'flip'>): void {
    const card = this.card(step.key)
    if (!card) return
    flip(card, { toUp: step.up, lift: step.lift ? 1.3 : 1.08 })
    if (step.up) this.shine(card)
    this.tl.at(200, () => sample('place'))
  }

  private hold(step: StepOf<'move'>): void {
    const card = this.card(step.key)
    if (!card) return
    const was = this.abs(step.from), now = center(card)
    // Hidden where it was drawn, at that size (under the bar): it rises from there when its turn comes.
    const width = card.offsetWidth
    gsap.set(card, { x: was.x - now.x, y: was.y - now.y, scale: width > 0 ? step.from.w / width : 1 })
    this.hide(card)
    this.held.add(card)
    // My hand's name stands beside my cards on the felt: it waits for them.
    if (card.closest('[data-place="felt"]')) this.hide(this.root.querySelector<HTMLElement>('[data-reward="my-rank"]'))
  }

  private move(step: StepOf<'move'>): void {
    const card = this.card(step.key)
    if (!card) return
    sample('slide', 0.6)
    if (this.held.delete(card)) {
      const name = this.root.querySelector<HTMLElement>('[data-reward="my-rank"]')
      this.show(card)
      gsap.to(card, {
        x: 0, y: 0, scale: 1, duration: 0.5, ease: 'power3.inOut',
        onComplete: () => {
          if (!name || !this.hidden.has(name)) return
          this.show(name)
          gsap.from(name, { opacity: 0, duration: 0.25 })
        },
      })
      return
    }
    const was = this.abs(step.from), now = center(card)
    gsap.from(card, { x: was.x - now.x, y: was.y - now.y, duration: 0.5, ease: 'power3.inOut' })
  }

  private gather(step: StepOf<'gather'>): void {
    const rect = this.abs(step.bet.rect)
    const holder = ghost(this.tl, step.bet.node, rect, 760)
    const pot = this.pot()
    const a = Math.atan2(rect.y - pot.y, rect.x - pot.x) + Math.PI / 2
    const swirl = { x: pot.x + Math.cos(a) * 90, y: pot.y + Math.sin(a) * 40 }
    if (step.order === 0) sample('handle', 0.7)
    const label = holder.querySelector('.rounded-full')
    if (label) gsap.to(label, { opacity: 0, duration: 0.15 })
    gsap.to(holder, { motionPath: { path: [{ x: rect.x, y: rect.y }, swirl, pot], curviness: 1.5 }, scale: 0.85, duration: 0.62, ease: 'power2.inOut' })
    this.tl.at(620, () => sample('collide', 0.6))
  }

  private pile(step: StepOf<'pile'>): void {
    this.pileChips(step.from, step.to).forEach((chip, j) => {
      this.show(chip)
      gsap.fromTo(chip, { y: -18 }, { y: 0, duration: 0.3, delay: j * 0.022, ease: 'bounce.out' })
    })
    const label = this.root.querySelector('[data-reward="pot"] p')
    if (label) gsap.fromTo(label, { scale: 1.25 }, { scale: 1, duration: 0.4, ease: 'back.out(3)' })
    this.countPot(step.counted)
  }

  /** The pot's amount counts up from the middle to the total as a street lands in it (spec §4.1). */
  private countPot(counted: number): void {
    const pot = this.root.querySelector('[data-reward="pot"]')
    const text = pot?.querySelector('p')?.firstChild
    const total = Number(pot?.getAttribute('data-amount'))
    if (!text || text.nodeType !== Node.TEXT_NODE || counted <= 0 || !(total > counted)) return
    const said = text.nodeValue ?? '', final = this.texts.amount(total)
    if (!said.includes(final)) return
    let wrote = ''
    const value = { n: total - counted }
    const write = () => {
      wrote = said.replace(final, this.texts.amount(Math.round(value.n)))
      text.nodeValue = wrote
    }
    write()
    const count = gsap.to(value, {
      n: total, duration: 0.5, ease: 'power1.out',
      // React may draw a new amount meanwhile (another bet): it wins, and the count stops.
      onUpdate: () => (text.nodeValue === wrote ? write() : count.kill()),
      onComplete: () => {
        if (text.nodeValue === wrote) text.nodeValue = said
      },
    })
  }

  /** A burned card slides off the deck and stays beside it a while. */
  private burn(): void {
    if (!this.root.querySelector('[data-reward="deck"]')) return
    const deck = this.deck()
    const card = spawn(this.tl, 'tm-burn card-back', deck, 9000)
    sample('slide', 0.45)
    gsap.to(card, { x: deck.x + 10, y: deck.y + 14, rotation: rnd(-12, 12), duration: 0.3, ease: 'power3.out' })
  }

  private flop(keys: string[]): void {
    const cards = keys.map((key) => this.card(key)).filter((c): c is HTMLElement => c !== null)
    if (cards.length === 0) return
    this.burn()
    const first = center(cards[0]!)
    const deck = this.deck()
    cards.forEach((card, i) => {
      const at = center(card)
      this.tl.at(300 + i * 60, () => {
        this.show(card)
        card.classList.add('tc-down')
      })
      gsap.timeline({ delay: 0.3 + i * 0.06 })
        .fromTo(card, { x: deck.x - at.x, y: deck.y - at.y, scale: 0.66, rotation: -20 }, { x: first.x - at.x, y: first.y - at.y - i * 1.5, scale: 1, rotation: 0, duration: 0.38, ease: 'power3.out' })
        .to(card, { x: 0, y: 0, duration: 0.34, delay: 0.24 - i * 0.06, ease: 'power3.out', clearProps: 'transform' })
      // A card the staging still hides (an all-in run-out) stays face down: the staging turns it.
      if (card.getAttribute('data-face') === 'back') return
      this.tl.at(1300 + i * 150, () => {
        flip(card, { toUp: true })
        this.shine(card)
        sample('place')
      })
    })
    this.tl.at(300, () => sample('slide'))
    this.tl.at(820, () => puff(this.tl, { x: first.x, y: first.y + 46 }, 10))
    this.tl.at(920, () => sample('fan'))
  }

  private street(step: StepOf<'street'>): void {
    const card = this.card(step.key)
    if (!card) return
    this.burn()
    this.tl.at(300, () => {
      sample('slide')
      this.fly(card, true, 0, 0.66)
    })
    // A card the staging still hides (an all-in run-out) arrives face down and stays so: the staging turns it.
    if (card.getAttribute('data-face') === 'back') return
    const turnAt = step.suspense ? 2000 : 750
    if (step.suspense) {
      const stage = this.root.querySelector<HTMLElement>('[data-reward="stage"]')
      this.tl.at(700, () => {
        if (stage) camera(stage, center(card), 1.07, 800)
        vignette(this.tl, 2100)
      })
      for (const [at, strength] of [[700, 1.2], [880, 0.8], [1500, 1.2], [1680, 0.8]] as const) this.tl.at(at, () => thump(strength))
      this.tl.at(1400, () => {
        const inner = card.querySelector('.tc-in')
        if (inner) gsap.fromTo(inner, { rotationY: 0 }, { rotationY: 28, transformPerspective: 800, duration: 0.24, yoyo: true, repeat: 1, ease: 'sine.inOut' })
      })
      this.tl.at(turnAt + 340, () => {
        const at = center(card)
        feltFlash(this.tl, at, 1.8)
        sparks(this.tl, { x: at.x, y: at.y - 30 }, 18, 1)
        ripple(this.tl, { x: at.x, y: at.y + 40 }, 3.4, true)
        thump(1.4)
        if (stage) camera(stage, at, 1, 700, 'power3.out')
      })
    }
    this.tl.at(turnAt, () => {
      flip(card, { toUp: true, lift: step.suspense ? 1.12 : 1.08 })
      this.shine(card)
      sample('place')
    })
  }
}

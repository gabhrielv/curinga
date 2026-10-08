import { gsap } from 'gsap'
import { knock as knockSound, sample, thump } from '../audio/sfx'
import { prefersReducedMotion } from '../design/motion'
import { Timeline } from '../rewards/effects'
import { vignette } from '../rewards/ladder'
import type { TableAction } from './actions'
import { callout, camera, coins, feltFlash, flareRing, ghost, type Point, puff, quake, type Rect, ripple, slam, sparks, type TagTone } from './fx'
import { flip } from './flip'
import type { Step } from './plan'

export interface Texts {
  /** The pill's words and tone for an action ("Aumentou para 80", gold). */
  tag: (act: TableAction) => { text: string; tone: TagTone }
  /** An amount in the player's language ("1.020"). */
  amount: (n: number) => string
}

/** How long each step keeps the table busy (ms), for the "more than a second behind" rule. */
const LENGTH: Record<Step['fx'], number> = { tag: 0, chips: 900, knock: 350, throw: 900 }
const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const center = (el: Element): Point => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

/**
 * Plays the planner's steps on one table (spec §4.3). Steps start as soon as their view arrives
 * and may overlap. A table more than a second behind drops what is left and starts again from
 * what it shows; cancel() brings back anything a step hid and stops every pending step.
 */
export class TableMotion {
  private tl = new Timeline()
  private hidden = new Set<HTMLElement>()
  private until = 0
  private texts: Texts = { tag: () => ({ text: '', tone: 'plain' }), amount: String }
  private me: number | null = null
  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  /** `texts` come with every play, so a change of language or names is never stale. */
  play(steps: Step[], texts: Texts, me: number | null): void {
    this.texts = texts
    this.me = me
    const reduced = prefersReducedMotion()
    if (this.until - Date.now() > 1000) this.cancel()
    for (const step of steps) {
      if (!reduced) this.prepare(step)
      this.tl.at(step.at, () => this.perform(step, reduced))
      this.until = Math.max(this.until, Date.now() + step.at + LENGTH[step.fx])
    }
  }

  cancel(): void {
    this.tl.cancel()
    this.tl = new Timeline()
    this.hidden.forEach((el) => this.show(el))
    this.until = 0
  }

  private hide(el: HTMLElement): void {
    el.style.opacity = '0'
    this.hidden.add(el)
  }

  private show(el: HTMLElement): void {
    el.style.removeProperty('opacity')
    this.hidden.delete(el)
  }

  /** Before the first paint: what a step will bring in waits hidden until its turn. */
  private prepare(step: Step): void {
    if (step.fx === 'chips') this.chipsOf(step.key, step.from, step.to).forEach((chip) => this.hide(chip))
  }

  private perform(step: Step, reduced: boolean): void {
    switch (step.fx) {
      case 'tag': {
        const { text, tone } = this.texts.tag(step.act)
        callout(this.tl, this.tagPoint(step.act.seat), text, tone, step.act.kind === 'fold' ? 1000 : 1400, reduced)
        break
      }
      case 'chips':
        if (reduced) sample('collide', 0.6)
        else this.chips(step)
        break
      case 'knock':
        this.knock(step.seat, reduced)
        break
      case 'throw':
        if (!reduced) this.throwCard(step)
        break
    }
  }

  private chipsOf(key: string, from: number, to: number): HTMLElement[] {
    const stack = this.root.querySelector(`[data-bet-key="${key}"]`)
    return stack ? [...stack.querySelectorAll<HTMLElement>('[data-chip]')].slice(from, to) : []
  }

  private plate(seat: number): Element | null {
    if (seat === this.me) return this.root.querySelector('[data-reward="balance"]') ?? this.root.querySelector('[data-reward="my-seat"]')
    return this.root.querySelector(`[data-seat="${seat}"] button`) ?? this.root.querySelector(`[data-seat="${seat}"]`)
  }

  private chips(step: Extract<Step, { fx: 'chips' }>): void {
    const stack = this.root.querySelector<HTMLElement>(`[data-bet-key="${step.key}"]`)
    const from = this.plate(step.seat)
    if (!stack || !from) return
    const chips = this.chipsOf(step.key, step.from, step.to)
    // A stack is anchored at its foot (a 0 x 0 box); a phone's pill is a box of its own.
    const r = stack.getBoundingClientRect()
    const to = chips.length > 0 ? { x: r.left, y: r.top - 5 } : center(stack)
    const strong = step.power !== 'call'
    const heavy = step.power === 'heavy'
    const count = chips.length || (heavy ? 6 : strong ? 4 : 2)
    sample('handle', 0.45)
    const end = coins(this.tl, center(from), to, count, {
      arc: heavy ? 135 : strong ? 88 : 50, ms: heavy ? 600 : 500, stagger: strong ? 45 : 75,
      land: (i) => {
        const chip = chips[i]
        if (chip) {
          this.show(chip)
          gsap.fromTo(chip, { y: -16 }, { y: 0, duration: 0.32, ease: 'bounce.out' })
        }
        gsap.fromTo(stack, { scale: 1.12 }, { scale: 1, duration: 0.22, ease: 'back.out(3)', overwrite: 'auto' })
        sample(i === 0 ? 'collide' : 'lay', 0.75)
      },
    })
    this.tl.at(end, () => {
      const pill = stack.querySelector('.rounded-full') ?? stack
      gsap.fromTo(pill, { scale: heavy ? 2.2 : strong ? 1.7 : 1.3 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' })
      if (!strong) {
        feltFlash(this.tl, to, 0.55)
        return
      }
      slam(this.tl, { x: to.x, y: to.y - 58 }, this.texts.amount(step.amount), heavy ? 76 : 54, heavy ? 450 : 250)
      ripple(this.tl, to, heavy ? 5.5 : 3.6, true)
      feltFlash(this.tl, to, heavy ? 1.7 : 1)
      sparks(this.tl, { x: to.x, y: to.y - 14 }, heavy ? 32 : 14, heavy ? 1.35 : 1)
      flareRing(from)
      sample('stack')
      thump(heavy ? 1.6 : 0.7)
      if (heavy) {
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

  private knock(seat: number, reduced: boolean): void {
    const plate = this.plate(seat)
    const oval = this.root.querySelector('[data-reward="oval"]')
    for (const delay of [0, 175]) {
      this.tl.at(delay, () => {
        knockSound()
        if (reduced || !plate) return
        gsap.fromTo(plate, { y: 0 }, { y: 3, duration: 0.06, yoyo: true, repeat: 1 })
        const p = center(plate), c = oval ? center(oval) : p
        ripple(this.tl, { x: p.x + (c.x - p.x) * 0.35, y: p.y + (c.y - p.y) * 0.35 })
      })
    }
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

  private throwCard(step: Extract<Step, { fx: 'throw' }>): void {
    const rect = this.abs(step.card.rect)
    const holder = ghost(this.tl, step.card.node, rect, 1900)
    const land = this.muck(step.order)
    const mid = { x: (rect.x + land.x) / 2 + rnd(-30, 30), y: (rect.y + land.y) / 2 - 34 }
    const scale = step.mine ? 0.48 : 1
    if (step.mine) flip(step.card.node, { toUp: false, ms: 200 })
    sample('shove')
    gsap.timeline({ delay: step.mine ? 0.2 : 0 })
      .to(holder, { scale: step.mine ? 1.04 : 1.3, y: rect.y - 12, duration: 0.09, ease: 'power2.out' })
      .to(holder, { motionPath: { path: [{ x: rect.x, y: rect.y - 12 }, mid, land], curviness: 1 }, rotation: (step.order ? -1 : 1) * rnd(260, 420), scale, duration: 0.5, ease: 'power3.out' })
      .fromTo(holder, { filter: 'blur(1.6px)' }, { filter: 'blur(0px)', duration: 0.32, ease: 'power1.in' }, '<')
      .add(() => {
        sample('place', 0.35)
        puff(this.tl, { x: land.x, y: land.y + 10 }, 7)
      })
      .to(holder, { x: `+=${rnd(10, 28) * (land.x < rect.x ? -1 : 1)}`, y: `+=${rnd(-6, 8)}`, rotation: `+=${rnd(-18, 18)}`, duration: 0.34, ease: 'power2.out' })
      .to(holder, { opacity: 0, scale: scale * 0.9, duration: 0.5, delay: 0.55, ease: 'power1.in' })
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
}

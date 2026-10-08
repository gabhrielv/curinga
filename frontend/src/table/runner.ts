import { prefersReducedMotion } from '../design/motion'
import { Timeline } from '../rewards/effects'
import type { TableAction } from './actions'
import { callout, type Point, type TagTone } from './fx'
import type { Step } from './plan'

export interface Texts {
  /** The pill's words and tone for an action ("Aumentou para 80", gold). */
  tag: (act: TableAction) => { text: string; tone: TagTone }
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
  private texts: Texts = { tag: () => ({ text: '', tone: 'plain' }) }

  private readonly root: HTMLElement

  constructor(root: HTMLElement) {
    this.root = root
  }

  /** `texts` come with every play, so a change of language or names is never stale. */
  play(steps: Step[], texts: Texts): void {
    this.texts = texts
    const reduced = prefersReducedMotion()
    if (this.until - Date.now() > 1000) this.cancel()
    for (const step of steps) {
      this.tl.at(step.at, () => this.perform(step, reduced))
      this.until = Math.max(this.until, Date.now() + step.at)
    }
  }

  cancel(): void {
    this.tl.cancel()
    this.tl = new Timeline()
    this.hidden.forEach((el) => el.style.removeProperty('opacity'))
    this.hidden.clear()
    this.until = 0
  }

  private perform(step: Step, reduced: boolean): void {
    switch (step.fx) {
      case 'tag': {
        const { text, tone } = this.texts.tag(step.act)
        callout(this.tl, this.tagPoint(step.act.seat), text, tone, step.act.kind === 'fold' ? 1000 : 1400, reduced)
        break
      }
    }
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

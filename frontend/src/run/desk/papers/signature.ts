/** Signing a contract: the pen writes my name, wax drips, and the die leaves the seal in it. */

import { gsap } from 'gsap'
import { prefersReducedMotion } from '../../../design/motion'
import { deskTimeline, shake, type Stager } from '../motion'
import { ink } from '../sounds'

/** Drawn in a box of 192 × 60, one unit a px. */
export const NAME = 'M4 40C14 8 30 2 28 20 26 40 8 58 14 40 20 24 40 22 42 34 43 42 34 44 36 36 40 26 52 26 52 36 52 43 58 40 62 32 66 24 72 26 70 34 69 42 78 40 82 32 88 18 96 6 92 22 88 40 84 46 92 38 100 30 108 28 106 36 105 43 114 40 120 32 128 22 132 26 130 34 129 41 140 40 150 34 164 26 176 28 188 20M30 50C70 44 120 46 172 40'
/** Where that box lies on the signature's line (desk.css, .desk-sign svg). */
const LEFT = 14, TOP = -4

/** Everything lies in the signature's line, and is placed in its px. */
export interface Signing { name: SVGPathElement; pen: HTMLElement; wax: HTMLElement; blob: HTMLElement; seal: HTMLElement; die: HTMLElement }

export async function signAndSeal(on: Stager, { name, pen, wax, blob, seal, die }: Signing): Promise<void> {
  gsap.set(name, { opacity: 1 })
  if (prefersReducedMotion()) { gsap.set(seal, { opacity: 1 }); return }

  const long = name.getTotalLength(), written = { at: 0 }
  const put = () => {
    const nib = name.getPointAtLength(long * written.at)
    name.style.strokeDashoffset = String(long * (1 - written.at))
    gsap.set(pen, { x: LEFT + nib.x, y: TOP + nib.y, rotation: 34 + Math.sin(written.at * 26) * 4 })
  }
  name.style.strokeDasharray = name.style.strokeDashoffset = String(long)
  await on.play(deskTimeline().fromTo(pen, { x: 330, y: -70, rotation: 20, opacity: 1 }, { x: LEFT + 4, y: TOP + 40, rotation: 34, duration: 0.35, ease: 'power2.out' }))
  ink('pen', 0.95)
  await on.play(deskTimeline().to(written, { at: 1, duration: 1, ease: 'power1.inOut', onUpdate: put }))
  void on.play(deskTimeline().to(pen, { x: 400, y: 90, opacity: 0, duration: 0.4, ease: 'power2.in' }))

  const drop = () => ink('drip')
  await on.play(deskTimeline()
    .set(blob, { opacity: 1, scale: 0 })
    .call(drop).to(blob, { scale: 0.34, duration: 0.12, ease: 'power2.out' })
    .call(drop, undefined, '+=0.1').to(blob, { scale: 0.66, x: 2, duration: 0.14, ease: 'power2.out' })
    .call(drop, undefined, '+=0.09').to(blob, { scale: 0.98, x: 0, duration: 0.24, ease: 'back.out(1.6)' }))

  const x = wax.offsetLeft + wax.offsetWidth / 2, y = wax.offsetTop + wax.offsetHeight / 2
  await on.play(deskTimeline()
    .set(die, { xPercent: -50, yPercent: -50, x: x + 130, y: y - 190, scale: 1.5, opacity: 1 })
    .to(die, { x, y, scale: 1.3, duration: 0.34, ease: 'power2.out' })
    .to(die, { scale: 1, duration: 0.1, ease: 'power4.in' }, '+=0.1')
    .call(() => { ink('press'); shake(wax.closest('.desk-stage')!, 7); gsap.set(blob, { opacity: 0 }); gsap.set(seal, { opacity: 1 }) })
    .to(die, { duration: 0.16 })
    .to(die, { scale: 1.45, x: x + 40, y: y - 60, duration: 0.24, ease: 'power2.out' })
    .to(die, { x: x + 300, y: y - 260, opacity: 0, duration: 0.28, ease: 'power2.in' }))
}

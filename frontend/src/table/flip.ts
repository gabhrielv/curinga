import { gsap } from 'gsap'

/**
 * Turns a table card (TableCard) over in 3D. The face shown follows the angle (spec decision 7):
 * past edge-on the card gets or loses `tc-down`, so a browser that flattens the 3D still shows the
 * back, never a mirrored front. At the end the inline transform goes and the stylesheet rules again.
 */
export function flip(card: Element, opts: { toUp: boolean; ms?: number; delay?: number; lift?: number }): gsap.core.Timeline {
  const inner = card.querySelector('.tc-in')
  const from = opts.toUp ? 180 : 0
  const to = opts.toUp ? 0 : 180
  const lift = opts.lift ?? 1.08
  const s = (opts.ms ?? 340) / 1000
  const face = () => {
    const angle = ((Number(gsap.getProperty(inner, 'rotationY')) % 360) + 360) % 360
    card.classList.toggle('tc-down', angle > 90 && angle < 270)
  }
  gsap.set(inner, { rotationY: from, transformPerspective: 800 })
  face()
  return gsap.timeline({ delay: (opts.delay ?? 0) / 1000 })
    .to(inner, { rotationY: to, duration: s, ease: 'power2.inOut', onUpdate: face }, 0)
    .to(card, { scale: lift, duration: s / 2, yoyo: true, repeat: 1, ease: 'sine.out' }, 0)
    .add(() => {
      gsap.set(inner, { clearProps: 'transform' })
      card.classList.toggle('tc-down', !opts.toUp)
    })
}

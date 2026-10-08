import { gsap } from 'gsap'
import { type RefObject, useEffect } from 'react'
import { prefersReducedMotion, usePrefersReducedMotion } from '../design/motion'
import { useMedia } from '../design/useMedia'
import { Timeline } from '../rewards/effects'
import { type Point, spawn } from './fx'

/** Somewhere that can catch the light: a chip of the pot or of a bet, the dealer's disc, or a point of the rim. */
function twinkleSpot(root: Element): Point | null {
  const chips = [...root.querySelectorAll('[data-reward="pile"] [data-chip], [data-bet-key] [data-chip]')]
  const disc = root.querySelector('[data-reward="dealer"]')
  const felt = root.querySelector('[data-reward="oval"]')
  const roll = Math.random()
  const pick = roll < 0.5 && chips.length > 0 ? chips[Math.floor(Math.random() * chips.length)]! : roll < 0.65 ? disc : null
  if (pick) {
    const r = pick.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  }
  if (!felt) return null
  const r = felt.getBoundingClientRect(), a = Math.random() * Math.PI * 2
  return { x: r.left + r.width / 2 + Math.cos(a) * r.width / 2, y: r.top + r.height / 2 + Math.sin(a) * r.height / 2 }
}

/**
 * Reduced motion right now, followed live: the profile's setting (through the app's MotionConfig),
 * the system's (through its media query), or either at this instant.
 */
export function useStill(): boolean {
  const system = useMedia('(prefers-reduced-motion: reduce)')
  return usePrefersReducedMotion() || system || prefersReducedMotion()
}

/**
 * The live table at rest (spec §5): a star twinkles every 1.1 to 2.5 s on a chip, the disc or the
 * rim, and on the desktop my cards tilt toward the mouse with a gloss. Nothing under reduced motion.
 */
export function useTableAmbient(rootRef: RefObject<HTMLElement | null>, opts: { desk: boolean; enabled: boolean }): void {
  const { desk, enabled } = opts
  // Read on every render: turning reduced motion on mid-game (the profile or the system) stops both loops.
  const still = useStill()
  // Both effects follow `desk`: crossing the breakpoint draws another table, with another root.
  useEffect(() => {
    const root = rootRef.current
    if (!enabled || !root || still) return
    const tl = new Timeline()
    const next = () => tl.at(1100 + Math.random() * 1400, () => {
      // A hidden tab twinkles nothing (spec §5); the lamp, the rim and the dust stop on their own there.
      const at = document.hidden ? null : twinkleSpot(root)
      if (at) {
        const star = spawn(tl, 'tm-twinkle', { x: at.x + Math.random() * 8 - 4, y: at.y + Math.random() * 8 - 4 }, 700)
        gsap.fromTo(star, { scale: 0, rotation: 0 }, { scale: 0.7 + Math.random() * 0.45, rotation: 45, duration: 0.32, yoyo: true, repeat: 1, ease: 'sine.inOut' })
      }
      next()
    })
    next()
    return () => tl.cancel()
  }, [rootRef, desk, enabled, still])

  useEffect(() => {
    const root = rootRef.current
    if (!enabled || !desk || !root || still) return
    const mine = () => [...root.querySelectorAll<HTMLElement>('[data-place="felt"] [data-card-key]')]
    const move = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      for (const card of mine()) {
        const r = card.getBoundingClientRect()
        const dx = (e.clientX - (r.left + r.width / 2)) / 240, dy = (e.clientY - (r.top + r.height / 2)) / 170
        const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v))
        gsap.to(card, { rotationY: clamp(dx * 18, 18), rotationX: clamp(-dy * 15, 15), transformPerspective: 700, duration: 0.5, ease: 'power3.out', overwrite: 'auto' })
        card.style.setProperty('--go', '1')
        card.style.setProperty('--gx', `${50 + clamp(dx * 45, 45)}%`)
      }
    }
    const leave = () => {
      for (const card of mine()) {
        gsap.to(card, { rotationX: 0, rotationY: 0, duration: 0.5, overwrite: 'auto' })
        card.style.removeProperty('--go')
      }
    }
    root.addEventListener('pointermove', move)
    root.addEventListener('pointerleave', leave)
    return () => {
      root.removeEventListener('pointermove', move)
      root.removeEventListener('pointerleave', leave)
      // Leaving the tilt (reduced motion turned on, the phone's table) lays my cards flat at once.
      for (const card of mine()) {
        gsap.killTweensOf(card, 'rotationX,rotationY')
        gsap.set(card, { rotationX: 0, rotationY: 0 })
        card.style.removeProperty('--go')
      }
    }
  }, [rootRef, desk, enabled, still])
}

import { MotionConfigContext, useReducedMotion, type Transition } from 'motion/react'
import { useContext } from 'react'

/** Shared springs (DESIGN.md §6). */
export const springs = {
  /** Cards landing, chips settling. */
  snap: { type: 'spring', stiffness: 420, damping: 22 },
  /** Number bumps. */
  pop: { type: 'spring', stiffness: 600, damping: 15 },
} satisfies Record<string, Transition>

export const EASE_OUT: [number, number, number, number] = [0.16, 1, 0.3, 1]

let userReducedMotion: boolean | null = null

/**
 * The account preference (null = follow the system). Components read it through MotionConfig;
 * CSS animations through <html data-reduced-motion> (index.css); particles through this module.
 */
export function setUserReducedMotion(value: boolean | null): void {
  userReducedMotion = value
  if (typeof document !== 'undefined') document.documentElement.toggleAttribute('data-reduced-motion', value === true)
}

/** For imperative effects outside React (particles): account preference first, then the system. */
export function prefersReducedMotion(): boolean {
  if (userReducedMotion !== null) return userReducedMotion
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
}

/**
 * For components: true when the system asks for reduced motion, or when the account setting
 * does (the app shell mounts MotionConfig reducedMotion="always"). A provider can add calm but
 * never take it away: Motion's own useReducedMotionConfig() returns false by default, even
 * when the system asks for reduced motion.
 */
export function usePrefersReducedMotion(): boolean {
  const system = useReducedMotion()
  const { reducedMotion } = useContext(MotionConfigContext)
  return system === true || reducedMotion === 'always'
}

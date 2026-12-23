import type { PointerEvent as ReactPointerEvent } from 'react'
import type { TrayDen } from '../scene/layout'

/** What a target does: a tray chip into my circle, my circle (its pile can be dragged off; a key takes
 * the bet back), one of my chaos cards lifted, all of them opened to read, a hand of mine chosen for the
 * card I play, a card in play read (a marked player's, or the Draft's stake); null only marks where
 * something lies (my cards). */
export type KeyAction = { kind: 'tray'; den: TrayDen } | { kind: 'circle' } | { kind: 'chaos'; index: number }
  | { kind: 'chaosHand' } | { kind: 'hand'; hand: number } | { kind: 'seat'; seat: number } | { kind: 'stake' }

/** Something on the canvas that takes a tap or a key now, where the scene drew it (CSS px over the stage). */
export interface KeyTarget {
  id: string
  rect: DOMRect
  label: string
  does: KeyAction | null
}

/**
 * Transparent buttons over what can be tapped on the table (spec §5.12): the chip tray, my circle, my
 * cards, my chaos cards. They are the touch's way in, and the keyboard's: a key press does what a tap
 * does (`keyed`). One that does nothing lets the touch through to the canvas (my cards, for the
 * table's signals). Every one is at least 44 px a side (the scene's `screenRect`).
 */
export function KeyTargets({ targets, onTap, onPress }: {
  targets: KeyTarget[]
  onTap: (target: KeyTarget, keyed: boolean) => void
  onPress: (target: KeyTarget, e: ReactPointerEvent<HTMLButtonElement>) => void
}) {
  return (
    <>
      {targets.map((k) => {
        const passive = k.does === null
        return (
          <button key={k.id} type="button" className="bj-key" data-testid={`key-target-${k.id}`}
            data-passive={passive ? '' : undefined} aria-hidden={passive || undefined} tabIndex={passive ? -1 : undefined}
            aria-label={passive ? undefined : k.label} title={passive ? undefined : k.label}
            style={{ left: k.rect.x, top: k.rect.y, width: k.rect.width, height: k.rect.height }}
            onClick={(e) => { if (!passive) onTap(k, e.detail === 0) }} onPointerDown={(e) => { if (!passive) onPress(k, e) }} />
        )
      })}
    </>
  )
}

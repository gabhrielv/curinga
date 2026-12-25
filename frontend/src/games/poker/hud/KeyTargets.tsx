import type { Option } from './choice'

/** Something on the canvas that takes a tap now, where the scene drew it (CSS px over the stage). */
export interface KeyTarget {
  id: string
  rect: DOMRect
  label: string
  /** What the tap does: an option of the open choice (it pulses in mint), opens one of my chaos cards,
   * says why one of them waits (my Coringa before the flop), or nothing (my hand: it marks where my
   * cards lie and lets the touch through to the canvas's gestures). */
  does: { kind: 'option'; option: Option } | { kind: 'card'; index: number } | { kind: 'say'; text: string } | { kind: 'passive' }
}

/**
 * Transparent buttons over what can be tapped on the table: the board cards in a Coringa choice,
 * the seats in an Espiã choice, the cards half out of the box to keep one of, my chaos cards on the felt. They are the touch's way in; the
 * keyboard and the screen readers reach the same actions through the choice panel and the plates,
 * so these stay out of the tab order and the accessibility tree.
 */
export function KeyTargets({ targets, onTap }: { targets: KeyTarget[]; onTap: (target: KeyTarget) => void }) {
  return (
    <>
      {targets.map((k) => (
        <button key={k.id} type="button" className="pk-key" data-testid={`key-target-${k.id}`}
          data-passive={k.does.kind === 'passive' ? '' : undefined} data-says={k.does.kind === 'say' ? '' : undefined}
          aria-hidden tabIndex={-1} title={k.label}
          style={{ left: k.rect.x, top: k.rect.y, width: k.rect.width, height: k.rect.height }} onClick={() => onTap(k)} />
      ))}
    </>
  )
}

/**
 * CRT scanlines over the room, under the plates: above the swirl (-z-10) and below all content,
 * so they never sit on text and the verified contrast table holds (DESIGN.md §2, §5).
 */
export function CrtOverlay({ enabled }: { enabled: boolean }) {
  if (!enabled) return null
  return (
    <div
      aria-hidden
      data-testid="crt-overlay"
      className="pointer-events-none fixed inset-0 -z-[5] mix-blend-multiply"
      style={{ background: 'repeating-linear-gradient(0deg, rgb(0 0 0 / 0.22) 0 1px, transparent 1px 3px)' }}
    />
  )
}

/** Subtle CRT film over everything: scanlines plus a soft edge vignette. Never takes input. */
export function CrtOverlay({ enabled }: { enabled: boolean }) {
  if (!enabled) return null
  return (
    <div
      aria-hidden
      data-testid="crt-overlay"
      className="pointer-events-none fixed inset-0 z-[60] mix-blend-multiply"
      style={{
        background: [
          'repeating-linear-gradient(0deg, rgb(0 0 0 / 0.14) 0 1px, transparent 1px 3px)',
          'radial-gradient(ellipse at center, transparent 62%, rgb(0 0 0 / 0.35))',
        ].join(', '),
      }}
    />
  )
}

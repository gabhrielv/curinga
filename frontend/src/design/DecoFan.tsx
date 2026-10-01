/**
 * Gold rays in a half circle, rising from the bottom edge of the parent, as tall as it (240 px at most): the art deco fan behind
 * the dealer. Still at rest; the reward layer adds `go` to the sweep to run light across it.
 * The rays fade toward the hub so the cards and labels over it keep their contrast.
 */
export function DecoFan() {
  return (
    <div data-reward="fan" aria-hidden
      className="pointer-events-none absolute bottom-0 left-1/2 aspect-[2/1] h-full max-h-[240px] -translate-x-1/2 overflow-hidden">
      <div className="absolute inset-x-0 top-0 aspect-square rounded-full bg-[repeating-conic-gradient(from_270deg_at_50%_50%,transparent_0deg,rgb(212_175_55/0.4)_0.35deg_0.9deg,transparent_1.25deg_7.5deg)] [mask:radial-gradient(circle_at_50%_50%,transparent_0_24%,#000_58%,#000_70%,transparent_71%)]" />
      <div data-reward="fan-sweep" className="fan-sweep absolute inset-0 overflow-hidden rounded-t-full" />
    </div>
  )
}

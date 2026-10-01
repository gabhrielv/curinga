const CHIP_COLORS = { ivory: '#f3ebd9', bordeaux: '#6b1020', green: '#14583c' } as const

export type ChipColor = keyof typeof CHIP_COLORS

const STACK_ORDER: ChipColor[] = ['ivory', 'bordeaux', 'green']

/** A clay chip seen from above: body, edge spots and an inlay ring, drawn with gradients. */
export function Chip({ color = 'bordeaux', size = 30 }: { color?: ChipColor; size?: number }) {
  const c = CHIP_COLORS[color]
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full shadow-[0_3px_0_rgb(0_0_0/0.35)]"
      style={{
        width: size,
        height: size,
        background: `radial-gradient(circle, ${c} 0 37%, #fff 38% 41%, ${c} 42% 62%, transparent 63%), repeating-conic-gradient(${c} 0 22deg, #f6f1e4 22deg 34deg)`,
      }}
    />
  )
}

/** A short stack of chips seen from the side; the reward layer flies chips onto it. */
export function ChipStack({ count }: { count: number }) {
  const chips = Math.max(1, Math.min(8, count))
  return (
    <span aria-hidden data-reward="stack" className="relative inline-block h-16 w-[34px] shrink-0">
      {Array.from({ length: chips }, (_, i) => (
        <i
          key={i}
          className="absolute left-0 h-2.5 w-[34px] rounded-[50%] shadow-[inset_0_-3px_0_rgb(0_0_0/0.25),0_1px_0_rgb(0_0_0/0.4)]"
          style={{
            bottom: i * 7,
            backgroundColor: CHIP_COLORS[STACK_ORDER[i % STACK_ORDER.length]!],
            backgroundImage: 'repeating-linear-gradient(90deg, transparent 0 5px, rgb(255 255 255 / 0.75) 5px 8px)',
          }}
        />
      ))}
    </span>
  )
}

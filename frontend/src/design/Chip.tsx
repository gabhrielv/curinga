import type { CSSProperties } from 'react'
import { DENOMINATIONS, type Denomination } from '../table/pile'
import { CHIP_ART, chipSymbol, inserts, LITE_BELOW } from './chipArt'

function Face({ value, lite }: { value: Denomination; lite: boolean }) {
  const art = CHIP_ART[value]
  return (
    <>
      <circle r={48} fill={art.body} />
      <path d={inserts(6, 33, 48, lite ? 24 : 18)} fill={art.insert} />
      <circle r={32} fill={art.inlay} />
      <circle r={28.5} fill="none" stroke={art.ink} strokeWidth={1.5} strokeDasharray={lite ? undefined : '2.2 2.6'} opacity={0.55} />
      {lite ? <circle r={9} fill={art.ink} /> : (
        <>
          <text y={-8} textAnchor="middle" fontFamily="Georgia, serif" fontSize={13} fill={art.ink}>{art.suit}</text>
          <text y={16} textAnchor="middle" fontFamily="Limelight, Georgia, serif" fontSize={value >= 100 ? 21 : 25} fill={art.ink}>{value}</text>
        </>
      )}
    </>
  )
}

/** Every value's drawing, once per page; each chip points to it (DESIGN.md "Chips"). */
export function ChipSprite() {
  return (
    <svg aria-hidden width={0} height={0} className="absolute">
      <defs>
        {DENOMINATIONS.flatMap((value) => [false, true].map((lite) => (
          <symbol key={chipSymbol(value, lite)} id={chipSymbol(value, lite)} viewBox="-50 -50 100 100" overflow="visible">
            <Face value={value} lite={lite} />
          </symbol>
        )))}
      </defs>
    </svg>
  )
}

/**
 * A "Valor" chip seen from above: its flat shadow and rim stay put (the light comes from above) and
 * only the face turns. Extra props (data-chip, style, class) land on the <svg>.
 */
export function Chip({ value = 25, size = 30, rotation = 0, style, ...rest }: {
  value?: Denomination; size?: number; rotation?: number; style?: CSSProperties; className?: string; 'data-chip'?: number; 'data-value'?: number
}) {
  return (
    <svg viewBox="-50 -50 100 100" width={size} height={size} aria-hidden overflow="visible" style={style} {...rest}>
      <circle cy={6} r={48} fill="rgb(0 0 0 / 0.42)" />
      <circle cy={3.5} r={48} fill={CHIP_ART[value].edge} />
      <g transform={`rotate(${rotation})`}>
        <use href={`#${chipSymbol(value, size < LITE_BELOW)}`} x={-50} y={-50} width={100} height={100} />
      </g>
    </svg>
  )
}

const STACK_ORDER: Denomination[] = [500, 100, 25, 5]

/** A short tower of chips beside a balance (1 to 8), 3 px a chip; the reward layer flies chips onto it. */
export function ChipStack({ count }: { count: number }) {
  const chips = Math.max(1, Math.min(8, count))
  return (
    <span aria-hidden data-reward="stack" className="relative inline-block h-[52px] w-[30px] shrink-0">
      {Array.from({ length: chips }, (_, i) => (
        <Chip key={i} value={STACK_ORDER[Math.floor((i * STACK_ORDER.length) / chips)]!} size={30} rotation={(i * 47) % 360}
          className="absolute left-0" style={{ bottom: i * 3 }} />
      ))}
    </span>
  )
}

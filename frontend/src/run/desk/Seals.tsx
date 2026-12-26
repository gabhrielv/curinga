import { useLayoutEffect, useRef } from 'react'
import type { RunDeal, RunView } from '../../net/protocol'
import { sealOf } from '../art'
import { type Layout, placeSeals, type SealPlace } from './geometry'
import { land, staged } from './motion'
import { useWords } from './words'

const placed = ({ left, top, size, turn }: SealPlace) => ({ left, top, width: size, height: size, rotate: `${turn}deg` })

/** A seal just pressed, still over the contract. */
export interface Landing { uid: number; from: DOMRect }

interface Props {
  view: RunView
  layout: Layout
  onPick: (deal: RunDeal) => void
  landing: Landing | null
  onLanded: () => void
}

/** My deals, as wax on the desk: a row at its foot, a hollow for each slot still free. */
export function Seals({ view, layout, onPick, landing, onLanded }: Props) {
  const { t } = useWords()
  const row = useRef<HTMLDivElement>(null)
  const landed = useRef(onLanded)
  useLayoutEffect(() => { landed.current = onLanded })
  useLayoutEffect(() => {
    if (!landing) return
    const seal = row.current!.querySelector<HTMLElement>(`[data-deal="${landing.uid}"]`)
    return staged(async (on) => {
      if (seal) await on.play(land(seal, landing.from))
      landed.current()
    })
  }, [landing])
  const { seals, slots } = placeSeals(view, layout)
  return (
    <div className="desk-seals" ref={row} data-over={view.phase === 'over' || undefined} style={{ height: layout.band }}>
      {slots.map((slot) => <span key={`${slot.left} ${slot.top}`} className="desk-slot" style={placed(slot)} />)}
      {view.deals.map((deal, i) => (
        <button key={deal.uid} type="button" className="desk-seal" data-deal={deal.uid} data-off={deal.off || undefined}
          style={{ ...placed(seals[i]!), backgroundImage: `url(${sealOf(deal)})` }}
          aria-label={t('run.desk.seal', { name: t(`run.benefits.${deal.benefit}.name`) })} onClick={() => onPick(deal)} />
      ))}
    </div>
  )
}

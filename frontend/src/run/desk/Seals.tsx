import type { RunDeal, RunView } from '../../net/protocol'
import { sealOf } from '../art'
import { type Layout, placeSeals, type SealPlace } from './geometry'
import { useWords } from './words'

const placed = ({ left, top, size, turn }: SealPlace) => ({ left, top, width: size, height: size, rotate: `${turn}deg` })

/** My deals, as wax on the desk: a row at its foot, a hollow for each slot still free. */
export function Seals({ view, layout, onPick }: { view: RunView; layout: Layout; onPick: (deal: RunDeal) => void }) {
  const { t } = useWords()
  const { seals, slots } = placeSeals(view, layout)
  return (
    <div className="desk-seals" style={{ height: layout.band }}>
      {slots.map((slot) => <span key={`${slot.left} ${slot.top}`} className="desk-slot" style={placed(slot)} />)}
      {view.deals.map((deal, i) => (
        <button key={deal.uid} type="button" className="desk-seal" data-off={deal.off || undefined}
          style={{ ...placed(seals[i]!), backgroundImage: `url(${sealOf(deal)})` }}
          aria-label={t('run.desk.seal', { name: t(`run.benefits.${deal.benefit}.name`) })} onClick={() => onPick(deal)} />
      ))}
    </div>
  )
}

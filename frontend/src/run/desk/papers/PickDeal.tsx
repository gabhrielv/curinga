import type { RunDeal } from '../../../net/protocol'
import { useLeave } from '../leaving'
import { Paper, Scroll } from '../Paper'
import { DealTerm } from '../Term'

interface Props {
  title: string
  deals: RunDeal[]
  /** What matters about each of them here. */
  about: (deal: RunDeal) => string
  onPick: (deal: RunDeal) => void
  onBack: () => void
}

/** Which of my deals it is about, over the paper that asks. */
export function PickDeal({ title, deals, about, onPick, onBack }: Props) {
  return (
    <Paper title={title} over onBack={onBack}>
      <Scroll><Mine deals={deals} about={about} onPick={onPick} /></Scroll>
    </Paper>
  )
}

function Mine({ deals, about, onPick }: Pick<Props, 'deals' | 'about' | 'onPick'>) {
  const leave = useLeave()
  return deals.map((deal) => <DealTerm key={deal.uid} benefit={deal.benefit} text={about(deal)} onPick={() => leave(() => onPick(deal))} />)
}

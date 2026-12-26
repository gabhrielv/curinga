import { asset } from '../../../app/asset'
import { useId, useState } from 'react'
import type { RunAction, RunView, ShopPaper } from '../../../net/protocol'
import { FIGURES, rarityOf, WAX } from '../../art'
import { Paper, Scroll } from '../Paper'
import { chips, ink } from '../sounds'
import { useWords } from '../words'
import { Pay } from './Pay'
import { PickDeal } from './PickDeal'

interface Props { view: RunView; paper: ShopPaper; onAct: (action: RunAction) => void; onLeave: () => void }

/** Deals for sale, whole or for less with something in return; one of mine cleaned; the debt paid off. */
export function Shop({ view, paper, onAct, onLeave }: Props) {
  const { t, money } = useWords()
  const [cleaning, setCleaning] = useState(false)
  const asking = view.deals.filter((deal) => view.legal.some((action) => action.kind === 'strip' && action.deal === deal.uid))
  const some = view.deals.some((deal) => deal.price)
  return (
    <>
      <Paper title={t('run.desk.shop.title')} no={{ label: t('run.desk.shop.leave'), onPress: onLeave }}>
        <Scroll>
          <p className="desk-soft">
            {t('run.desk.shop.have', { amount: money(view.fichas) })}
            {paper.stock.some((offer) => offer.less) && <> {t('run.desk.shop.haggle')}</>}
          </p>
          <ul>
            {paper.stock.map((offer, index) => (
              <Offer key={offer.benefit} offer={offer} can={view.legal.some((action) => action.kind === 'buy' && action.index === index)}
                onBuy={() => { chips(); onAct({ kind: 'buy', index }) }} />
            ))}
          </ul>
          <div className="desk-term buy">
            <i style={{ '--figure': `url(${asset('run/ink-feather.webp')})` } as React.CSSProperties} />
            <span><b>{t('run.desk.shop.strip')}</b> <span>{t(some || paper.stripped ? 'run.desk.shop.stripText' : 'run.desk.shop.stripNone')}</span></span>
            <button type="button" className="desk-plate" aria-label={t('run.desk.shop.stripBuy', { amount: money(paper.strip_cost) })} disabled={asking.length === 0}
              onClick={() => setCleaning(true)}>{paper.stripped ? t('run.desk.shop.stripped') : money(paper.strip_cost)}</button>
          </div>
          <Pay view={view} onAct={onAct} />
        </Scroll>
      </Paper>
      {cleaning && (
        <PickDeal title={t('run.desk.shop.which')} deals={asking} about={(deal) => t(`run.prices.${deal.price}`)} onBack={() => setCleaning(false)}
          onPick={(deal) => { setCleaning(false); ink('pen', 0.3); onAct({ kind: 'strip', deal: deal.uid }) }} />
      )}
    </>
  )
}

function Offer({ offer, can, onBuy }: { offer: ShopPaper['stock'][number]; can: boolean; onBuy: () => void }) {
  const { t, money } = useWords()
  const id = useId()
  const name = t(`run.benefits.${offer.benefit}.name`)
  return (
    <li className="desk-term buy" data-state={offer.sold ? 'off' : undefined}>
      <i data-wax={WAX[rarityOf(offer.benefit)]} style={{ '--figure': `url(${asset(`run/ink-${FIGURES[offer.benefit]}.webp`)})` } as React.CSSProperties} />
      <span><b>{name}</b> <span>{t(`run.benefits.${offer.benefit}.text`)}</span>{offer.less === null && <> <em>{t('run.desk.shop.free')}</em></>}</span>
      {offer.sold ? <b className="desk-sold">{t('run.desk.shop.sold')}</b> : (
        <button type="button" className="desk-plate" aria-label={t('run.desk.shop.buy', { name, amount: money(offer.cost) })}
          aria-describedby={offer.less ? id : undefined} disabled={!can} onClick={onBuy}>
          {money(offer.cost)}{offer.less && <small id={id}>{t('run.desk.shop.or', { amount: money(offer.less) })}</small>}
        </button>
      )}
    </li>
  )
}

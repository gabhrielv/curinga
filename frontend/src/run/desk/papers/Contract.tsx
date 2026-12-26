import { asset } from '../../../app/asset'
import { type RefObject, useLayoutEffect, useRef, useState } from 'react'
import type { ContractPaper, RunAction, RunDeal, RunView } from '../../../net/protocol'
import { blobOf, rarityOf, sealOf } from '../../art'
import { stopOf } from '../geometry'
import { play, staged, strikeOut } from '../motion'
import { LeaveFor, Paper, Scroll } from '../Paper'
import { ink, ring } from '../sounds'
import { DealTerm, Term } from '../Term'
import { lower, useWords } from '../words'
import { NAME, signAndSeal } from './signature'

interface Props {
  view: RunView
  paper: ContractPaper
  pen: string
  /** What it became, once the server has my name on it: the signature is told, and the seal flies. */
  signed?: RunDeal
  onAct: (action: RunAction) => void
  onRefuse: () => void
  /** The seal is done and leaves from here. */
  onSealed: (from: DOMRect) => void
}

/** The whole sum and nothing in return: a line of the shop's contract that is no price. */
const WHOLE = 'whole'
const stay = () => {}

/** A deal negotiated on one paper: what I get, what it asks, my name. */
export function Contract({ view, paper, pen, signed, onAct, onRefuse, onSealed }: Props) {
  const { t, money } = useWords()
  const [whole, setWhole] = useState(false)
  const [out, setOut] = useState<RunDeal | null>(null)
  const [luck, setLuck] = useState(false)
  const [flown, setFlown] = useState(false)

  const offers = paper.offers ?? [], prices = paper.prices ?? []
  const atShop = paper.cost > 0, haggling = atShop && typeof paper.less === 'number'
  const lines = haggling ? [WHOLE, ...prices] : prices
  const [offerList, benefit] = useKept(offers, paper.benefit)
  const [priceList, price] = useKept(lines, paper.price ?? (whole ? WHOLE : null))
  const agreed = benefit !== null && (lines.length === 0 || price !== null)

  const signs = view.legal.filter((action) => action.kind === 'sign')
  const full = signs.length ? signs.every((action) => action.deal !== undefined)
    : paper.gives === null && view.slots !== null && view.used >= view.slots
  const cost = haggling && paper.price ? paper.less! : paper.cost
  const why = t(`run.desk.why.${view.fichas < cost ? 'fichas' : 'limit'}`)
  const ready = agreed && (!full || out !== null)
  const given = view.deals.find(({ uid }) => uid === paper.gives)

  const sealed = (from: DOMRect) => { setFlown(true); onSealed(from) }
  // signed from another window while I was still deciding here: there is no signature to watch
  const elsewhere = useRef(sealed)
  useLayoutEffect(() => { elsewhere.current = sealed })
  const missed = signed !== undefined && !ready
  useLayoutEffect(() => { if (missed) elsewhere.current(offerList.current!.getBoundingClientRect()) }, [missed, offerList])

  const title = useTitle(view, paper)
  const refuse = atShop ? { onBack: onRefuse } : { no: { label: t('run.desk.contract.refuse'), onPress: onRefuse } }
  const sign = () => onAct(out ? { kind: 'sign', deal: out.uid } : { kind: 'sign' })
  return (
    <Paper title={title} asks staging={signed !== undefined} {...(luck ? {} : refuse)}
      yes={ready && !luck ? { label: t('run.desk.contract.sign'), stays: true, disabled: signs.length === 0, onPress: sign } : undefined}>
      <LeaveFor then={flown ? stay : null} way="side" />
      <h3>{t('run.desk.contract.win')}</h3>
      <div ref={offerList}>
        {offers.map((id, index) => (benefit === null || id === benefit) && (
          <DealTerm key={id} benefit={id} state={id === paper.benefit ? 'chosen' : undefined} onPick={() => onAct({ kind: 'benefit', index })} />
        ))}
      </div>
      {benefit !== null && (
        <section className="desk-appear">
          {atShop && <h3>{t('run.desk.contract.pay')}</h3>}
          {atShop && !haggling && <p>{t(lines.length ? 'run.desk.contract.amount' : 'run.desk.contract.whole', { amount: money(paper.cost) })}</p>}
          {!haggling && !(atShop && lines.length === 0) && <h3>{t('run.desk.contract.for')}</h3>}
          {!atShop && lines.length === 0 && <p>{t('run.desk.contract.nothing')}</p>}
          <div ref={priceList} data-struck={signed?.style === 'clean' && luck ? '' : undefined}>
            {lines.map((id) => {
              if (price !== null && id !== price) return null
              const chosen = id === paper.price || (id === WHOLE && whole)
              if (id === WHOLE) {
                return <Term key={id} name={t('run.desk.contract.amount', { amount: money(paper.cost) })} text={t('run.desk.contract.bare')}
                  state={chosen ? 'chosen' : view.fichas < paper.cost ? 'off' : undefined} onPick={() => { ink('pen', 0.18); setWhole(true) }} />
              }
              const asks = t(`run.prices.${id}`)
              return (
                <Term key={id} {...(haggling ? { name: t('run.desk.contract.amount', { amount: money(paper.less!) }), text: t('run.desk.deals.price', { price: lower(asks) }) } : { text: asks })}
                  state={chosen ? 'chosen' : haggling && view.fichas < paper.less! ? 'off' : undefined}
                  onPick={() => { ink('pen', 0.18); onAct({ kind: 'price', index: prices.indexOf(id) }) }} />
              )
            })}
          </div>
        </section>
      )}
      {agreed && full && !out && (
        <section className="desk-appear desk-full">
          <h3>{t('run.desk.contract.full')}</h3>
          <Scroll>
            {view.deals.filter((mine) => mine.style !== 'aside').map((mine) => {
              const can = signs.some((action) => action.deal === mine.uid)
              return (
                <DealTerm key={mine.uid} benefit={mine.benefit} state={can ? undefined : 'off'} onPick={() => setOut(mine)}
                  note={can ? mine.break_cost > 0 && t('run.desk.contract.breakCost', { amount: money(mine.break_cost) })
                    : t(`run.desk.why.${view.fichas < cost + mine.break_cost ? 'fichas' : 'limit'}`)} />
              )
            })}
          </Scroll>
        </section>
      )}
      {ready && (
        <>
          {given && <p className="desk-soft">{t('run.desk.contract.gives', { name: t(`run.benefits.${given.benefit}.name`) })}</p>}
          {out && <p className="desk-soft">{t('run.desk.contract.breaks', { name: t(`run.benefits.${out.benefit}.name`) })}</p>}
          {paper.debt > 0 && <p className="desk-red">{t('run.desk.contract.adds', { amount: money(paper.debt) })}</p>}
          {signs.length === 0 && <p className="desk-red">{why}</p>}
          <Signature benefit={benefit!} pen={pen} signed={signed} flown={flown} onStyle={() => setLuck(true)} onSealed={sealed} />
        </>
      )}
      {luck && signed && (
        <div className="desk-luck desk-appear" role="status">
          <h3>{t(`run.styles.${signed.style}.name`)}</h3>
          <p>{signed.style === 'clean' ? t('run.desk.contract.cleared') : t(`run.styles.${signed.style}.text`)}</p>
        </div>
      )}
    </Paper>
  )
}

interface SignatureProps {
  benefit: string
  pen: string
  signed?: RunDeal
  flown: boolean
  /** It came in a style: say which. */
  onStyle: () => void
  onSealed: (from: DOMRect) => void
}

/** Where my name goes, and the wax beside it. Once signed, it is told there. */
function Signature({ benefit, pen, signed, flown, onStyle, onSealed }: SignatureProps) {
  const { t } = useWords()
  const name = useRef<SVGPathElement>(null), nib = useRef<HTMLDivElement>(null), wax = useRef<HTMLDivElement>(null)
  const blob = useRef<HTMLImageElement>(null), seal = useRef<HTMLImageElement>(null), die = useRef<HTMLImageElement>(null)
  const say = useRef({ onStyle, onSealed })
  useLayoutEffect(() => { say.current = { onStyle, onSealed } })
  useLayoutEffect(() => {
    if (!signed) return
    const at = { name: name.current!, pen: nib.current!, wax: wax.current!, blob: blob.current!, seal: seal.current!, die: die.current! }
    return staged(async (on) => {
      await signAndSeal(on, at)
      if (signed.style) {
        ring('sparkle')
        ring('chord')
        say.current.onStyle()
        await on.read(1.7)
      } else await on.wait(0.5)
      say.current.onSealed(at.seal.getBoundingClientRect())
    })
  }, [signed])
  return (
    <div className="desk-sign">
      <svg viewBox="0 0 192 60" aria-hidden="true"><path ref={name} d={NAME} /></svg>
      <small>{t('run.desk.contract.signature')}</small>
      <div className="desk-wax" ref={wax} style={flown ? { visibility: 'hidden' } : undefined}>
        <img ref={blob} src={blobOf(rarityOf(benefit))} alt="" /><img ref={seal} src={sealOf(signed ?? { benefit, style: null })} alt="" />
      </div>
      <img className="desk-die" ref={die} src={asset('run/die.webp')} alt="" />
      <div className="desk-pen" ref={nib} aria-hidden="true"><img src={pen} alt="" /></div>
    </div>
  )
}

/** Whose contract it is: the elite's, the boss's, an event's, the shop's, or the creditor's courtesy. */
function useTitle(view: RunView, paper: ContractPaper): string {
  const { t } = useWords()
  const here = stopOf(view, view.path.at(-1))
  if (paper.cost > 0) return t('run.desk.contract.buy')
  if (!here) return t('run.desk.contract.gift')
  if (here.kind === 'elite' || here.kind === 'boss') return t(`run.desk.contract.${here.kind}`)
  if (here.kind === 'event' && here.event) return t(`run.events.${here.event}.name`)
  return t('run.desk.contract.title', { creditor: lower(t(`run.creditors.${view.creditor}.name`)) })
}

/** The line chosen among these, once the pen has struck out the others and they have left the paper. */
function useKept(ids: string[], chosen: string | null): [RefObject<HTMLDivElement | null>, string | null] {
  const list = useRef<HTMLDivElement>(null)
  const [kept, setKept] = useState(chosen)
  const others = ids.map((id) => id !== chosen)
  const struck = useRef(others)
  useLayoutEffect(() => { struck.current = others })
  useLayoutEffect(() => {
    if (chosen === null || chosen === kept) return
    let here = true
    const lines = [...list.current!.children].filter((_, i) => struck.current[i]) as HTMLElement[]
    void play(strikeOut(lines)).then(() => { if (here) setKept(chosen) })
    return () => { here = false }
  }, [chosen, kept])
  return [list, kept]
}

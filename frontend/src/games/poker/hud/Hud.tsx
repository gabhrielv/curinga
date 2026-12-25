import { forwardRef } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { useSecondsLeft } from '../../../design/useSecondsLeft'
import type { HandRank, PokerView } from '../../../net/protocol'
import { baseId, isUpgraded, playedId } from '../../kit/cardId'
import { named } from '../../kit/cardWords'

/** What the hand after a Mão invertida+ is played under. */
const LASTING = 'poker.inverted_hand+'

/**
 * The chaos cartouche (spec F2 §7.11): with chaos on and nothing active it says how the cards work;
 * with cards active, their names and whose they are ("Coringa (você, A Rocha)"); with chaos off,
 * "Caos desligado · Poker clássico". It follows the view the table shows. While a Mordaça's cap
 * holds, its line says the cap: for the round, or to the end of the hand (Mordaça+).
 */
export const Cartouche = forwardRef<HTMLDivElement, { view: PokerView | null; names: string[]; chaos: boolean; fire: boolean; note: string | null; format: (n: number) => string }>(
  function Cartouche({ view, names, chaos, fire, note, format }, ref) {
    const { t } = useTranslation()
    const active = view?.events.active ?? []
    const me = view?.you?.seat ?? null
    let name: string, desc: string
    // the Mão invertida+ of the last hand holds in this one, with no card on the table
    const lasting = view !== null && view.inverted && !active.some((a) => a.id === baseId(LASTING))
    if (active.length || lasting) {
      const ids = [...new Set(active.map(playedId))]
      const cardOf = (id: string) => named(t(`events.${baseId(id)}.name`), id)
      const owners = (id: string) => active.filter((a) => playedId(a) === id).map((a) => (a.owner === me ? t('poker.table.hud.youShort') : names[a.owner ?? -1] ?? '…')).join(', ')
      const cap = view?.cap
      const cards = ids.map((id) => t('poker.table.hud.whose', { card: cardOf(id), owners: owners(id) }))
      const rules = ids.map((id) => baseId(id) === 'poker.gag' && cap
        ? t(cap.hand ? 'poker.table.chaos.capHand' : 'poker.table.chaos.capRound', { amount: format(cap.amount) })
        : t(`events.${baseId(id)}.${isUpgraded(id) ? 'rule_plus' : 'rule'}`))
      if (lasting) { cards.unshift(cardOf(LASTING)); rules.unshift(t(`events.${baseId(LASTING)}.rule`)) }
      name = cards.join('  ·  ')
      desc = rules.join('. ')
    } else if (chaos) {
      name = t('poker.table.hud.chaosNone')
      desc = t('poker.table.hud.chaosNoneDesc')
    } else {
      name = t('poker.table.hud.chaosOff')
      desc = t('poker.table.hud.chaosOffDesc')
    }
    return (
      <div ref={ref} className="pk-hud pk-chaos-wrap">
        <div className={`pk-chaos${fire ? ' fire' : ''}`} data-state={active.length || lasting ? 'on' : 'off'} role="status" aria-label={t('poker.table.hud.chaos')}>
          <div className="pk-chaos-name">{name}</div>
          <div className="pk-chaos-desc">{desc}</div>
        </div>
        {note && <div className="pk-toast" role="status">{note}</div>}
      </div>
    )
  },
)

/**
 * My balance (counting up while a pot comes to me), my hand's name only at the result, the streak,
 * the "+N" of a win on the phone, my Rede's pill, and the pot and the blinds.
 */
export function MeLine({ view, balance, result, streak, gain, netPaid = null, format }: {
  view: PokerView
  /** The balance shown now (a count in progress, or my chips). */
  balance: number
  result: HandRank | null
  streak: number
  gain: { text: string; key: number } | null
  /** What my Rede gave back at the showdown (solid mint), until the next deal. */
  netPaid?: number | null
  format: (n: number) => string
}) {
  const { t } = useTranslation()
  const me = view.you ? view.seats[view.you.seat] : undefined
  const word = me?.eliminated ? t('poker.table.hud.out') : me?.folded ? t('poker.folded') : result ? t(`poker.hands.${result}`) : ''
  return (
    <div className="pk-me">
      <div className="pk-me-row">
        <span className="pk-bal" aria-label={t('poker.table.hud.balance')}>{format(balance)}</span>
        {word && <span className={`pk-hand-name${result && view.inverted ? ' inv' : ''}`} data-testid="hand-name">{word}</span>}
        {streak >= 2 && <span className="pk-streak"><Trans i18nKey="poker.table.hud.streak" count={streak} components={{ b: <b /> }} /></span>}
        {gain && <span key={gain.key} className="pk-gain" aria-hidden>{gain.text}</span>}
        <NetPill net={view.you?.net ?? 0} paid={netPaid} format={format} />
      </div>
      <div className="pk-pot-line">
        {t('poker.table.hud.potLine', { pot: format(view.pot), small: format(view.blinds.small), big: format(view.blinds.big) })}
      </div>
    </div>
  )
}

/**
 * My Rede, by my balance: what would come back if I lost the showdown now ("Rede · 30"), popping as
 * it grows; solid mint with what came back. Hidden while nothing would.
 */
export function NetPill({ net, paid, format }: { net: number; paid: number | null; format: (n: number) => string }) {
  const amount = paid ?? net
  if (amount <= 0) return null
  return (
    <span key={amount} id="pk-net" className={`pk-net${paid !== null ? ' paid' : ''}`} data-testid="net-pill">
      <Trans i18nKey="poker.table.hud.net" values={{ amount: format(amount) }} components={{ b: <b /> }} />
    </span>
  )
}

/** "Sua vez" with the server's seconds left; the last five in red. */
export function TurnPill({ deadline }: { deadline: number | undefined }) {
  const { t } = useTranslation()
  const left = useSecondsLeft(deadline)
  return (
    <div className="pk-turn" data-late={left !== null && left <= 5 ? '' : undefined} role="timer">
      {t('poker.table.hud.yourTurn')} <b>{left ?? ''}</b>
    </div>
  )
}

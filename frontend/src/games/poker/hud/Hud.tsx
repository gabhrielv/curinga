import { forwardRef } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { useSecondsLeft } from '../../../design/useSecondsLeft'
import type { HandRank, PokerView } from '../../../net/protocol'

/**
 * The chaos cartouche (spec F2 §7.11): with chaos on and nothing active it says how the cards work;
 * with cards active, their names and whose they are ("Coringa (você, A Rocha)"); with chaos off,
 * "Caos desligado · Poker clássico". It follows the view the table shows.
 */
export const Cartouche = forwardRef<HTMLDivElement, { view: PokerView | null; names: string[]; chaos: boolean; fire: boolean; note: string | null }>(
  function Cartouche({ view, names, chaos, fire, note }, ref) {
    const { t } = useTranslation()
    const active = view?.events.active ?? []
    const me = view?.you?.seat ?? null
    let name: string, desc: string
    if (active.length) {
      const ids = [...new Set(active.map((a) => a.id))]
      const owners = (id: string) => active.filter((a) => a.id === id).map((a) => (a.owner === me ? t('poker.table.hud.youShort') : names[a.owner ?? -1] ?? '…')).join(', ')
      name = ids.map((id) => t('poker.table.hud.whose', { card: t(`events.${id}.name`), owners: owners(id) })).join('  ·  ')
      desc = ids.map((id) => t(`events.${id}.rule`)).join('. ')
    } else if (chaos) {
      name = t('poker.table.hud.chaosNone')
      desc = t('poker.table.hud.chaosNoneDesc')
    } else {
      name = t('poker.table.hud.chaosOff')
      desc = t('poker.table.hud.chaosOffDesc')
    }
    return (
      <div ref={ref} className="pk-hud pk-chaos-wrap">
        <div className={`pk-chaos${fire ? ' fire' : ''}`} data-state={active.length ? 'on' : 'off'} role="status" aria-label={t('poker.table.hud.chaos')}>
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
 * the "+N" of a win on the phone, and the pot and the blinds.
 */
export function MeLine({ view, balance, result, streak, gain, format }: {
  view: PokerView
  /** The balance shown now (a count in progress, or my chips). */
  balance: number
  result: HandRank | null
  streak: number
  gain: { text: string; key: number } | null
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
      </div>
      <div className="pk-pot-line">
        {t('poker.table.hud.potLine', { pot: format(view.pot), small: format(view.blinds.small), big: format(view.blinds.big) })}
      </div>
    </div>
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

import { useTranslation } from 'react-i18next'
import { cardName } from '../../../design/cards'
import type { PokerView } from '../../../net/protocol'

/** The table in words for screen readers: each seat, the board and my cards, as the table shows them. */
export function SrTable({ view, names, format, peek = null }: {
  view: PokerView; names: string[]; format: (n: number) => string
  /** Which card of mine a boss sees. */
  peek?: string | null
}) {
  const { t, i18n } = useTranslation()
  const me = view.you?.seat ?? null
  const seatLine = (seat: PokerView['seats'][number]) => {
    const name = seat.seat === me ? t('poker.table.hud.you') : names[seat.seat] ?? `#${seat.seat + 1}`
    const state = seat.eliminated ? t('poker.out') : seat.folded ? t('poker.folded') : seat.all_in ? t('poker.allIn') : t('poker.table.hud.srSeat', { name, chips: format(seat.chips) })
    const parts = [seat.eliminated || seat.folded || seat.all_in ? `${name}: ${state}` : state]
    if (seat.bet > 0) parts.push(t('poker.table.hud.srBet', { amount: format(seat.bet) }))
    if (view.to_act === seat.seat) parts.push(t('poker.table.hud.srTurn'))
    return parts.join(', ')
  }
  const hole = view.you?.hole ?? []
  const spied = view.you?.spied
  const coming = (view.you?.xray ?? []).filter((x) => x.coming).map((x) => x.card)
  const list = (cards: string[]) => new Intl.ListFormat(i18n.language).format(cards.map((c) => cardName(t, c)))
  const spiedName = spied ? names[spied.seat] ?? `#${spied.seat + 1}` : ''
  return (
    <div className="sr-only">
      <h2>{t('poker.table.hud.seats')}</h2>
      <ul>{view.seats.map((s) => <li key={s.seat}>{seatLine(s)}</li>)}</ul>
      <p>{view.board.length ? t('poker.table.hud.srBoard', { cards: view.board.map((c) => cardName(t, c)).join(', ') }) : t('poker.table.hud.srBoardEmpty')}</p>
      {coming.length > 0 && <p>{t('poker.table.hud.srComing', { count: coming.length, cards: list(coming) })}</p>}
      {hole.length > 0 && <p>{t('poker.table.hud.srMine', { cards: hole.map((c) => cardName(t, c)).join(', ') })}</p>}
      {peek && <p>{peek}</p>}
      {spied && (
        <p>{spied.both
          ? t('poker.table.hud.srSpiedAll', { name: spiedName, cards: list(spied.cards) })
          : t('poker.table.hud.srSpied', { count: spied.index + 1, ordinal: true, name: spiedName, card: cardName(t, spied.card) })}</p>
      )}
    </div>
  )
}

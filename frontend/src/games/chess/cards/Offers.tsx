import { useTranslation } from 'react-i18next'
import type { ChessOffer } from '../../../net/protocol'

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The transformations a card offers, one of which must be taken: each says its piece, what it becomes and
 * for how long. A tap shows the new piece where it stands; Confirmar takes it. */
export function Offers({ offers, looking, clock, onLook, onConfirm }: {
  offers: ChessOffer[]
  /** The offer being looked at. */
  looking: number | null
  /** My time left: on the phone the three plaques take my plate's place. */
  clock: string | null
  onLook: (index: number) => void
  onConfirm: () => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <div className="chess-offers" role="radiogroup" aria-label={t('chess.offers.label')}>
        {offers.map((offer, i) => (
          <button key={offer.square + offer.to} type="button" role="radio" className="chess-offer" aria-checked={looking === i} onClick={() => onLook(i)}>
            <span>{t('chess.offers.becomes', { piece: capital(t(`chess.kind.${offer.from}`)), square: offer.square })}</span>{' '}
            <b>{capital(t(`chess.kind.${offer.to}`))}</b>{' '}
            <i>{offer.turns === null ? t('chess.offers.forever') : t('chess.offers.turns', { count: offer.turns })}</i>
          </button>
        ))}
      </div>
      <div className="chess-pickbar">
        {clock !== null && <span className="chess-pick-clock" aria-hidden>{clock}</span>}
        {looking === null && <span>{t('chess.offers.one')}</span>}
        <button type="button" className="chess-btn primary" aria-disabled={looking === null} onClick={() => { if (looking !== null) onConfirm() }}>
          {t('chess.choose.confirm')}
        </button>
      </div>
    </>
  )
}

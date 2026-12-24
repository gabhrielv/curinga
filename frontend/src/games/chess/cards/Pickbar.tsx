import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Square } from '../../../net/protocol'
import { pieceOn } from '../squares'
import type { TableView } from '../tableView'
import { usePanelFocus } from '../usePanelFocus'
import { type Pick, ready } from './chooser'

/** The row under the board while a card's squares are chosen: what is marked, Confirmar, Cancelar. */
export function Pickbar({ name, pick, view, onConfirm, onCancel }: {
  /** The card's name. */
  name: string
  pick: Pick
  view: TableView
  onConfirm: () => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const confirm = useRef<HTMLButtonElement>(null)
  // pieces are said by name, mine first; plain squares are counted
  const pieces = pick.options.every((sq) => pieceOn(view, sq) !== null)
  const named = (sq: Square | undefined) => (sq === undefined ? '…' : `${t(`chess.kind.${pieceOn(view, sq)?.kind}`)} ${sq}`)
  const theirs = (sq: Square) => Number(pieceOn(view, sq)?.white !== (view.you?.color === 'white'))
  const marked = pieces ? Array.from({ length: pick.count }, (_, i) => named([...pick.chosen].sort((a, b) => theirs(a) - theirs(b))[i])).join(t('chess.choose.and'))
    : t('chess.choose.count', { n: pick.chosen.length, count: pick.count })
  usePanelFocus(confirm, onCancel)
  return (
    <div className="chess-pickbar" data-pieces={pieces || undefined} role="group" aria-label={t('chess.choose.label', { card: name })}>
      <b>{name}</b>
      <span>{marked}</span>
      <button ref={confirm} type="button" className="chess-btn primary" aria-disabled={!ready(pick)} onClick={() => { if (ready(pick)) onConfirm() }}>
        {t('chess.choose.confirm')}
      </button>
      <button type="button" className="chess-btn" onClick={onCancel}>{t('chess.choose.cancel')}</button>
    </div>
  )
}

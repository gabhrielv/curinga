/** The table's sheets: the score book in full screen (the phone) and the promotion choice. Both
 * take the focus when they open, close on Escape and give the focus back when they close. */

import { type ReactNode, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { PieceGlyph } from './PieceGlyph'
import { drawPieceIcon } from './pieceIcon'
import type { Sprite } from './render/Renderer'
import { KIND_TYPE, type Color } from './scene/state'
import { usePanelFocus } from './usePanelFocus'

/** The score book in full screen (the phone): both clocks in the corners; no play while it is open. Its page
 * is text that scrolls, so every move of a long match can be read and the way out never leaves the screen. */
export function BookSheet({ onClose, clocks, oppName, children }: {
  onClose: () => void; oppName: string
  /** Null in a match with no clock. */
  clocks: { mine: string; theirs: string } | null
  /** The book's page (BookText). */
  children: ReactNode
}) {
  const { t } = useTranslation()
  const close = useRef<HTMLButtonElement>(null)
  usePanelFocus(close, onClose)
  return (
    <div className="chess-sheet" role="dialog" aria-modal="true" aria-label={t('chess.book.label')}>
      {clocks && (
        <div className="chess-sheet-clocks">
          <div className="chess-sc">{oppName} <b>{clocks.theirs}</b></div>
          <div className="chess-sc">{t('chess.you')} <b>{clocks.mine}</b></div>
        </div>
      )}
      {children}
      <button ref={close} type="button" className="chess-btn primary" onClick={onClose}>{t('chess.actions.closeSheet')}</button>
    </div>
  )
}

/** The promotion's piece as it stands on the table (its baked sprite), or a glyph without WebGL. */
function PieceIcon({ kind, color, sprite }: { kind: string; color: Color; sprite?: Sprite }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { if (ref.current && sprite) drawPieceIcon(ref.current, sprite, color) }, [sprite, color])
  if (!sprite) {
    return <PieceGlyph kind={kind} white={color === 'w'} />
  }
  return <canvas ref={ref} aria-hidden />
}

/** Which piece the pawn becomes (spec F3 §8.4): Queen, Rook, Bishop, Knight, after what a card added. */
export function PromotionSheet({ options, color, sprites, onPick }: { options: string[]; color: Color; sprites?: Record<string, Sprite>; onPick: (p: string | null) => void }) {
  const { t } = useTranslation()
  const first = useRef<HTMLButtonElement>(null)
  usePanelFocus(first, () => onPick(null))
  const usual = ['q', 'r', 'b', 'n'], order = [...options.filter((p) => !usual.includes(p)), ...usual.filter((p) => options.includes(p))]
  return (
    <div className="chess-panel" role="dialog" aria-modal="true" aria-labelledby="chess-promote-title">
      <div className="chess-panel-box">
        <h2 id="chess-promote-title">{t('chess.promote.title')}</h2>
        <div className="chess-promos">
          {order.map((p, i) => (
            <button key={p} ref={i === 0 ? first : undefined} type="button" className="chess-promo" data-card={usual.includes(p) ? undefined : ''} onClick={() => onPick(p)}>
              <PieceIcon kind={p} color={color} sprite={sprites?.[(KIND_TYPE[p] ?? 'queen') + ':stand']} />
              <span>{t(`chess.promote.${p}`, { defaultValue: KIND_TYPE[p] ?? p })}</span>
            </button>
          ))}
        </div>
        <div className="chess-panel-actions">
          <button type="button" className="chess-btn" onClick={() => onPick(null)}>{t('chess.promote.cancel')}</button>
        </div>
      </div>
    </div>
  )
}

import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { baseId } from '../../kit/cardId'
import { improvement, named } from '../../kit/cardWords'

/** A chaos card of mine, tapped: "Jogar a carta" or "Guardar" (spec F2 §7.4). Escape keeps it. An improved one
 * says after its rule what it does better. */
export function ChaosCardSheet({ card, onPlay, onKeep }: { card: string; onPlay: () => void; onKeep: () => void }) {
  const { t } = useTranslation()
  const playRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { playRef.current?.focus() }, [])
  const base = baseId(card), better = improvement(t, card)
  const name = named(t(`events.${base}.name`), card)
  return (
    <div className="pk-modal" onKeyDown={(e) => { if (e.key === 'Escape') onKeep() }}>
      <div className="pk-modal-box" role="dialog" aria-modal="true" aria-label={name}>
        <h3>{name}</h3>
        <p>{t(`events.${base}.desc`)} {better && <b className="pk-up">{better} </b>}{t('poker.table.hud.now')}</p>
        <div className="pk-modal-actions">
          <button type="button" className="pk-btn" onClick={onKeep}>{t('poker.table.hud.keep')}</button>
          <button ref={playRef} type="button" className="pk-btn mint" onClick={onPlay}>{t('poker.table.hud.play')}</button>
        </div>
      </div>
    </div>
  )
}

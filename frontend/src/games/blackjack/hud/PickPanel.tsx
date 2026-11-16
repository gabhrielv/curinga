import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * The mint panel under a chaos card lifted to the stage (spec §5.10): its name, what it does, and
 * Guardar and Jogar; a card that cannot be played now shows no Jogar and says why. At a discard it
 * asks Voltar or Descartar.
 */
export function PickPanel({ name, desc, why, top, discard, onPlay, onKeep }: {
  name: string
  desc: string
  why: string | null
  /** Where the panel's top sits on the stage, in CSS px (under the lifted card). */
  top: number | null
  discard: boolean
  /** Omitted: the card cannot be played now. */
  onPlay?: () => void
  onKeep: () => void
}) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.querySelector<HTMLButtonElement>('button:last-child')?.focus() }, [name])
  return (
    <div ref={box} className="bj-pick" role="dialog" aria-label={name} style={top === null ? undefined : { top }}>
      <p className="bj-pick-name">{name}</p>
      <p className="bj-pick-desc">{desc}</p>
      {why && <p className="bj-pick-why">{why}</p>}
      <div className="bj-pick-row">
        <button type="button" className="bj-btn" onClick={onKeep}>{t(discard ? 'blackjack.table.hud.back' : 'blackjack.table.hud.keep')}</button>
        {onPlay && (
          <button type="button" className="bj-btn mint" onClick={onPlay}>{t(discard ? 'blackjack.table.hud.discard' : 'blackjack.table.hud.play')}</button>
        )}
      </div>
    </div>
  )
}

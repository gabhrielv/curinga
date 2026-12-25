import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { type Choice, type Option, optionsOf } from './choice'

/**
 * One mint panel for the choices (spec F2 §7.4): the Coringa (which board card, from the flop on),
 * the Espiã (whom), the Troca (which of my cards goes) and a Três cartas+ (which one I keep). The time left
 * is the bar's "Sua vez"; the matching objects on the table light in mint and take a tap too.
 */
export function ChoicePanel({ choice, name, onPick, onBack }: {
  choice: Choice
  name: (seat: number) => string
  onPick: (option: Option) => void
  /** A choice opened from my hand may be put back; one already played may not. */
  onBack?: () => void
}) {
  const { t } = useTranslation()
  const { title, options } = optionsOf(t, choice, name)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => { first.current?.focus() }, [title])
  return (
    <div className="pk-hud pk-choice" role="dialog" aria-label={title}>
      <div className="pk-choice-title">{title}</div>
      <div className="pk-choice-opts">
        {options.map((o, i) => (
          <button key={o.key} ref={i === 0 ? first : undefined} type="button" className={`pk-btn mint small${o.red ? ' red' : ''}`} aria-label={o.label} onClick={() => onPick(o)}>
            {o.text}
          </button>
        ))}
        {onBack && <button type="button" className="pk-btn small" onClick={onBack}>{t('poker.table.hud.back')}</button>}
      </div>
    </div>
  )
}

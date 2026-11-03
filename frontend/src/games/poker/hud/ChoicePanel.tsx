import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useSecondsLeft } from '../../../design/useSecondsLeft'
import type { ActionPayload } from '../../../net/protocol'
import { type Choice, optionsOf } from './choice'

/**
 * One mint panel for the three choices (spec F2 §7.4): the Coringa on my turn (which board card),
 * the Coringa played before the flop (which of the flop's cards) and the Espiã (whom). It counts down
 * the server's deadline for my decision; the matching objects on the table pulse and take a tap too.
 */
export function ChoicePanel({ choice, name, deadline, onPick, onBack }: {
  choice: Choice
  name: (seat: number) => string
  deadline: number | undefined
  onPick: (action: ActionPayload) => void
  /** A choice opened from my hand may be put back; the preflop one must be made. */
  onBack?: () => void
}) {
  const { t } = useTranslation()
  const left = useSecondsLeft(deadline)
  const { title, options } = optionsOf(t, choice, name)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => { first.current?.focus() }, [choice.kind])
  return (
    <div className="pk-hud pk-choice" role="dialog" aria-label={title}>
      <div className="pk-choice-title">{title}</div>
      {left !== null && <div className="pk-choice-left" role="timer">{left}</div>}
      <div className="pk-choice-opts">
        {options.map((o, i) => (
          <button key={o.key} ref={i === 0 ? first : undefined} type="button" className={`pk-btn mint small${o.red ? ' red' : ''}`} aria-label={o.label} onClick={() => onPick(o.action)}>
            {o.text}
          </button>
        ))}
        {onBack && <button type="button" className="pk-btn small" onClick={onBack}>{t('poker.table.hud.back')}</button>}
      </div>
    </div>
  )
}

import { forwardRef, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../../audio/sfx'
import type { ActionPayload, PokerView } from '../../../net/protocol'
import { presets } from '../raise'

/** The padlock engraved on Aumentar under a Mordaça's cap (the mockup's). */
function Lock() {
  return (
    <svg className="lock" viewBox="0 0 16 18" aria-hidden="true">
      <path d="M4 8V5.5a4 4 0 0 1 8 0V8" fill="none" stroke="currentColor" strokeWidth="2" />
      <rect x="2" y="8" width="12" height="9" rx="1.6" fill="currentColor" />
      <circle cx="8" cy="12" r="1.5" fill="#3a2a0a" />
    </svg>
  )
}

/**
 * My actions as brass and lacquer plates (spec F2 §7.4): Desistir, Passar or Pagar X, ½ pote, Pote,
 * All-in, the slider and Aumentar. All in already, the bar says "All-in" and offers no size or raise.
 * What I may do is the server's (`you.legal`, `you.raise`, `you.to_call`); the plates only send it,
 * and only while the decision is mine on the table (`enabled`).
 * A Mordaça's cap at the bet locks Aumentar (dim gold, a padlock) with the sizes; a Mordaça+ cap
 * still above it says "teto X" on the plate. My Mordaça armed, Pagar and Aumentar say "e travar"
 * (the table adds the card to what they send).
 */
export const ActionPlates = forwardRef<HTMLDivElement, {
  view: PokerView
  enabled: boolean
  onAction?: (action: ActionPayload) => void
  /** My chaos cards, at the start of the row. */
  chaos?: ReactNode
  /** The balance and "Sua vez", left of the plates. */
  children?: ReactNode
  /** Once the match is over, what takes the plates' place (the rematch, the way back to the room). */
  ended?: ReactNode
  /** My Mordaça goes with my call or raise. */
  armed?: boolean
}>(function ActionPlates({ view, enabled, onAction, chaos, children, ended, armed = false }, ref) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const you = view.you
  const me = you ? view.seats[you.seat] : undefined
  // the size the raise plate offers, kept inside the server's range; a new decision starts at its minimum
  const moment = `${view.hand}:${view.history.length}`
  const [chosen, setChosen] = useState<{ moment: string; amount: number } | null>(null)
  if (ended) return <div ref={ref} className="pk-bar">{children}<div className="pk-acts">{ended}</div></div>
  if (!you || !me) return <div ref={ref} className="pk-bar">{children}</div>
  const legal = new Set(you.legal)
  // the plates stay on the table between my turns, dimmed; they act only while the decision is mine
  const on = (kind: string) => enabled && legal.has(kind as never)
  const target = Math.max(you.raise.min, Math.min(you.raise.max, chosen?.moment === moment ? chosen.amount : you.raise.min))
  const steps = presets(view, you)
  // a cap at the bet: no raise for anyone, the plate stays on the bar, locked
  const locked = view.cap !== null && view.current_bet >= view.cap.amount
  const capAbove = view.cap !== null && !locked ? view.cap.amount : null
  const canRaise = legal.has('raise') || legal.has('all_in') || locked
  const lock = armed ? <> <span className="lk">{t('poker.table.hud.andLock')}</span></> : null
  const andLock = (label: string) => armed ? `${label} ${t('poker.table.hud.andLock')}` : label
  const send = (action: ActionPayload) => { play('click'); onAction?.(action) }
  const setAmount = (amount: number) => setChosen({ moment, amount })
  const spent = me.all_in && !me.eliminated
  // the top of the range is all-in only when it is my whole stack (a Mordaça+ cap may stop it lower)
  const allInTarget = target >= you.raise.max && you.raise.max >= me.bet + me.chips
  const raiseLabel = allInTarget
    ? t('poker.allInAction', { amount: format(target) })
    : view.current_bet === 0 ? t('poker.table.hud.bet', { amount: format(target) }) : t('poker.raise', { amount: format(target) })
  const call = you.legal.includes('check') || you.to_call === 0
    ? <button type="button" className="pk-btn" disabled={!on('check')} onClick={() => send({ kind: 'check' })}>{t('poker.check')}</button>
    : you.to_call >= me.chips ? (
      // paying takes everything I have: the plate says so (the server's call puts my chips in)
      <button type="button" className={`pk-btn${armed ? ' armed' : ''}`} disabled={!on('call')} aria-label={andLock(t('poker.allInAction', { amount: format(me.chips) }))}
        onClick={() => { play('chips'); send({ kind: 'call' }) }}>
        {t('poker.allIn')} <b>{format(me.chips)}</b>{lock}
      </button>
    ) : (
      <button type="button" className={`pk-btn${armed ? ' armed' : ''}`} disabled={!on('call')} aria-label={andLock(t('poker.call', { amount: format(you.to_call) }))}
        onClick={() => { play('chips'); send({ kind: 'call' }) }}>
        {t('poker.callShort')} <b>{format(you.to_call)}</b>{lock}
      </button>
    )
  return (
    <div ref={ref} className="pk-bar" data-mine={enabled ? '' : undefined}>
      {children}
      <div className="pk-acts" role="group" aria-label={t('poker.table.hud.actions')}>
        {chaos}
        {spent ? (
          <span className="pk-spent">{t('poker.allIn')}</span>
        ) : (
          <>
            <button type="button" className="pk-btn danger" disabled={!on('fold')} onClick={() => send({ kind: 'fold' })}>{t('poker.fold')}</button>
            {call}
            {canRaise && (
              <div className="pk-sizing">
                {(legal.has('raise') || locked) && (
                  <>
                    <button type="button" className="pk-btn small" disabled={!enabled || locked} onClick={() => setAmount(steps.half)}>{t('poker.halfPot')}</button>
                    <button type="button" className="pk-btn small" disabled={!enabled || locked} onClick={() => setAmount(steps.pot)}>{t('poker.fullPot')}</button>
                  </>
                )}
                <button type="button" className="pk-btn small" disabled={!enabled || locked} onClick={() => setAmount(steps.max)}>{t('poker.allIn')}</button>
                {(legal.has('raise') || locked) && (
                  <input className="pk-range" type="range" aria-label={t('poker.amount')} min={you.raise.min} max={Math.max(you.raise.min, you.raise.max)} step={view.blinds.small}
                    disabled={!enabled || locked} value={target} onChange={(e) => setAmount(Number(e.target.value))} />
                )}
              </div>
            )}
            {canRaise && (locked ? (
              <button type="button" className="pk-btn primary locked" aria-label={t('poker.table.hud.lockedBy', { amount: format(view.cap!.amount) })} disabled>
                <Lock />{t('poker.table.hud.raiseShort')}
              </button>
            ) : (
              <button type="button" className={`pk-btn primary${armed ? ' armed' : ''}`} aria-label={andLock(raiseLabel)} disabled={!enabled}
                onClick={() => { play('chips'); send(allInTarget && legal.has('all_in') ? { kind: 'all_in' } : { kind: 'raise', amount: target }) }}>
                {armed && !allInTarget && view.current_bet > 0
                  ? <>{t('poker.table.hud.raiseShort')} <b>{format(target)}</b></>
                  : allInTarget || view.current_bet === 0 ? raiseLabel : <><span className="long">{t('poker.table.hud.raiseTo')} </span><span className="short">{t('poker.table.hud.raiseShort')} </span><b>{format(target)}</b></>}
                {lock}
                {capAbove !== null && <span className="cap"><Lock />{t('poker.table.hud.capAt', { amount: format(capAbove) })}</span>}
              </button>
            ))}
          </>
        )}
      </div>
    </div>
  )
})

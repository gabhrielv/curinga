import { forwardRef, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../../audio/sfx'
import type { ActionPayload, PokerView } from '../../../net/protocol'
import { presets } from '../raise'

/**
 * My actions as brass and lacquer plates (spec F2 §7.4): Desistir, Passar or Pagar X, ½ pote, Pote,
 * All-in, the slider and Aumentar. All in already, the bar says "All-in" and offers no size or raise.
 * What I may do is the server's (`you.legal`, `you.raise`, `you.to_call`); the plates only send it,
 * and only while the decision is mine on the table (`enabled`).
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
}>(function ActionPlates({ view, enabled, onAction, chaos, children, ended }, ref) {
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
  const canRaise = legal.has('raise') || legal.has('all_in')
  const send = (action: ActionPayload) => { play('click'); onAction?.(action) }
  const setAmount = (amount: number) => setChosen({ moment, amount })
  const spent = me.all_in && !me.eliminated
  const allInTarget = target >= you.raise.max
  const raiseLabel = allInTarget
    ? t('poker.allInAction', { amount: format(target) })
    : view.current_bet === 0 ? t('poker.table.hud.bet', { amount: format(target) }) : t('poker.raise', { amount: format(target) })
  const call = you.legal.includes('check') || you.to_call === 0
    ? <button type="button" className="pk-btn" disabled={!on('check')} onClick={() => send({ kind: 'check' })}>{t('poker.check')}</button>
    : you.to_call >= me.chips ? (
      // paying takes everything I have: the plate says so (the server's call puts my chips in)
      <button type="button" className="pk-btn" disabled={!on('call')} aria-label={t('poker.allInAction', { amount: format(me.chips) })}
        onClick={() => { play('chips'); send({ kind: 'call' }) }}>
        {t('poker.allIn')} <b>{format(me.chips)}</b>
      </button>
    ) : (
      <button type="button" className="pk-btn" disabled={!on('call')} aria-label={t('poker.call', { amount: format(you.to_call) })}
        onClick={() => { play('chips'); send({ kind: 'call' }) }}>
        {t('poker.callShort')} <b>{format(you.to_call)}</b>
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
                {legal.has('raise') && (
                  <>
                    <button type="button" className="pk-btn small" disabled={!enabled} onClick={() => setAmount(steps.half)}>{t('poker.halfPot')}</button>
                    <button type="button" className="pk-btn small" disabled={!enabled} onClick={() => setAmount(steps.pot)}>{t('poker.fullPot')}</button>
                  </>
                )}
                <button type="button" className="pk-btn small" disabled={!enabled} onClick={() => setAmount(steps.max)}>{t('poker.allIn')}</button>
                {legal.has('raise') && (
                  <input className="pk-range" type="range" aria-label={t('poker.amount')} min={you.raise.min} max={you.raise.max} step={view.blinds.small}
                    disabled={!enabled} value={target} onChange={(e) => setAmount(Number(e.target.value))} />
                )}
              </div>
            )}
            {canRaise && (
              <button type="button" className="pk-btn primary" aria-label={raiseLabel} disabled={!enabled}
                onClick={() => { play('chips'); send(allInTarget && legal.has('all_in') ? { kind: 'all_in' } : { kind: 'raise', amount: target }) }}>
                {allInTarget ? raiseLabel : view.current_bet === 0 ? raiseLabel : <><span className="long">{t('poker.table.hud.raiseTo')} </span><span className="short">{t('poker.table.hud.raiseShort')} </span><b>{format(target)}</b></>}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
})

import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../audio/sfx'
import { BevelButton } from '../../design/BevelButton'
import { cx } from '../../design/cx'
import { CONTROL } from '../../design/fields'
import type { ActionPayload, PokerView } from '../../net/protocol'
import { presets } from './raise'

type You = NonNullable<PokerView['you']>

/**
 * Fold, check or call, and a raise the bar keeps at or above the minimum (spec F2 §7.1).
 * On a phone, Desistir, Pagar and Aumentar share one row; Aumentar opens the sizing (presets,
 * slider and "Aumentar para X"), so a raise takes two taps. From lg everything is shown at once.
 */
export function ActionBar({ view, you, onAction }: { view: PokerView; you: You; onAction: (action: ActionPayload) => void }) {
  const { t, i18n } = useTranslation()
  const sizingId = useId()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const legal = new Set(you.legal)
  const [amount, setAmount] = useState(you.raise.min)
  const [sizing, setSizing] = useState(false)
  const target = Math.max(you.raise.min, Math.min(you.raise.max, amount))
  const steps = presets(view, you)
  const canRaise = legal.has('raise') || legal.has('all_in')
  const send = (action: ActionPayload) => {
    play('click')
    onAction(action)
  }
  const raise = () => {
    play('chips')
    send(target >= you.raise.max && legal.has('all_in') ? { kind: 'all_in' } : { kind: 'raise', amount: target })
  }

  if (!legal.has('fold')) return null
  return (
    <div className="flex flex-col gap-2">
      <div className={cx('grid gap-1.5', canRaise ? 'grid-cols-3 lg:grid-cols-2' : 'grid-cols-2', sizing && 'max-lg:hidden')}>
        <BevelButton size="tight" variant="danger" onClick={() => send({ kind: 'fold' })}>{t('poker.fold')}</BevelButton>
        {legal.has('check') ? (
          <BevelButton size="tight" variant="secondary" onClick={() => send({ kind: 'check' })}>{t('poker.check')}</BevelButton>
        ) : (
          // The amount sits under the verb on a phone, so a five-digit call still fits a third of the row.
          <BevelButton size="tight" variant="secondary" data-reward="call" aria-label={t('poker.call', { amount: format(you.to_call) })}
            onClick={() => { play('chips'); send({ kind: 'call' }) }}>
            <span className="flex flex-col items-center leading-tight lg:flex-row lg:gap-1">
              <span>{t('poker.callShort')}</span>
              <span className="text-xs tabular-nums lg:text-sm">{format(you.to_call)}</span>
            </span>
          </BevelButton>
        )}
        {canRaise && (
          <BevelButton size="tight" className="lg:hidden" aria-expanded={sizing} aria-controls={sizingId} onClick={() => setSizing(true)}>
            {t('poker.raiseOpen')}
          </BevelButton>
        )}
      </div>
      {canRaise && (
        <div id={sizingId} className={cx('flex-col gap-2', sizing ? 'flex' : 'hidden lg:flex')}>
          <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-1.5">
            {legal.has('raise') && (
              <>
                <BevelButton size="sm" variant="secondary" onClick={() => setAmount(steps.half)}>{t('poker.halfPot')}</BevelButton>
                <BevelButton size="sm" variant="secondary" onClick={() => setAmount(steps.pot)}>{t('poker.fullPot')}</BevelButton>
              </>
            )}
            <BevelButton size="sm" variant="secondary" className={legal.has('raise') ? '' : 'col-span-3'} onClick={() => setAmount(steps.max)}>
              {t('poker.allIn')}
            </BevelButton>
            <output aria-label={t('poker.amount')} className="grid min-w-16 place-items-center rounded-full bg-ivory px-3 font-bold text-room tabular-nums">
              {format(target)}
            </output>
          </div>
          {legal.has('raise') && (
            <input aria-label={t('poker.amount')} type="range" min={you.raise.min} max={you.raise.max} step={view.blinds.big}
              value={target} onChange={(e) => setAmount(Number(e.target.value))} className={`w-full ${CONTROL}`} />
          )}
          <div className="grid grid-cols-[auto_1fr] gap-1.5 lg:grid-cols-1">
            <BevelButton size="sm" variant="secondary" className="lg:hidden" onClick={() => setSizing(false)}>{t('common.back')}</BevelButton>
            <BevelButton size="tight" className="lg:px-6 lg:text-base" onClick={raise}>
              {target >= you.raise.max ? t('poker.allInAction', { amount: format(target) }) : t('poker.raise', { amount: format(target) })}
            </BevelButton>
          </div>
        </div>
      )}
    </div>
  )
}

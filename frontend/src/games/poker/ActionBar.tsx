import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../audio/sfx'
import { BevelButton } from '../../design/BevelButton'
import { CONTROL } from '../../design/fields'
import type { ActionPayload, PokerView } from '../../net/protocol'
import { presets } from './raise'

type You = NonNullable<PokerView['you']>

/** Fold, check or call, and a raise the bar keeps at or above the minimum (spec F2 §7.1). */
export function ActionBar({ view, you, onAction }: { view: PokerView; you: You; onAction: (action: ActionPayload) => void }) {
  const { t, i18n } = useTranslation()
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const legal = new Set(you.legal)
  const [amount, setAmount] = useState(you.raise.min)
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
      {canRaise && (
        <>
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
        </>
      )}
      <div className="grid grid-cols-3 gap-1.5">
        <BevelButton variant="danger" onClick={() => send({ kind: 'fold' })}>{t('poker.fold')}</BevelButton>
        {legal.has('check') ? (
          <BevelButton variant="secondary" onClick={() => send({ kind: 'check' })}>{t('poker.check')}</BevelButton>
        ) : (
          <BevelButton variant="secondary" onClick={() => { play('chips'); send({ kind: 'call' }) }}>
            {t('poker.call', { amount: format(you.to_call) })}
          </BevelButton>
        )}
        {canRaise && (
          <BevelButton onClick={raise}>
            {target >= you.raise.max ? t('poker.allInAction', { amount: format(target) }) : t('poker.raise', { amount: format(target) })}
          </BevelButton>
        )}
      </div>
    </div>
  )
}

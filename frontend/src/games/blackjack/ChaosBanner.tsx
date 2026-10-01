import { AnimatePresence, motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import type { ChaosEventView } from '../../net/protocol'

function describe(t: (k: string, o?: Record<string, unknown>) => string, event: ChaosEventView): string {
  const params = event.params as { target?: number; threshold?: number }
  return t(`events.${event.id}.desc`, {
    target: params.target, stand: params.target !== undefined ? params.target - 4 : undefined, threshold: params.threshold,
  })
}

/** Chaos lives in neon (mint + ultraviolet) — the only place those colors appear. */
export function ChaosBanner({ active, pending, names }: {
  active: ChaosEventView[]
  pending: ChaosEventView[]
  names: string[]
}) {
  const { t } = useTranslation()
  if (active.length === 0 && pending.length === 0) return null
  const row = (event: ChaosEventView, kind: 'active' | 'next') => (
    <motion.li key={`${kind}-${event.id}`} layout initial={{ scaleX: 0.2, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }}
      exit={{ opacity: 0 }}
      className={kind === 'active'
        ? 'relative rounded-lg border-2 border-chaos-mint bg-chaos-uv/40 px-3 py-2 neon-glow'
        : 'rounded-lg border-2 border-dashed border-chaos-mint/70 bg-black/50 px-3 py-2'}>
      <span className="font-display text-chaos-mint">
        {kind === 'active' ? `⚡ ${t('events.active')}` : `⏳ ${t('events.next')}`}: {t(`events.${event.id}.name`)}
      </span>
      <span className="block text-sm text-ivory">{describe(t, event)}</span>
      {event.owner !== null && names[event.owner] && (
        <span className="text-xs text-ivory-dim">{t('events.by', { name: names[event.owner] })}</span>
      )}
    </motion.li>
  )
  return (
    <ul aria-live="polite" aria-label={t('events.title')} className="flex flex-col gap-2">
      <AnimatePresence>
        {active.map((e) => row(e, 'active'))}
        {pending.map((e) => row(e, 'next'))}
      </AnimatePresence>
    </ul>
  )
}

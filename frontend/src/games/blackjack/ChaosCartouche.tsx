import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChaosEventView } from '../../net/protocol'
import { makeWords } from './words'

// An elongated hexagon with 16 px points; nesting it three times draws the double mint rule.
const SHAPE = '[clip-path:polygon(16px_0,calc(100%-16px)_0,100%_50%,calc(100%-16px)_100%,16px_100%,0_50%)]'

function describe(t: (k: string, o?: Record<string, unknown>) => string, event: ChaosEventView): string {
  const params = event.params as { target?: number; threshold?: number }
  return t(`events.${event.id}.desc`, {
    target: params.target, stand: params.target !== undefined ? params.target - 4 : undefined, threshold: params.threshold,
  })
}

/** Chaos in the Salle Privée: a mint double-ruled cartouche; mint and ultraviolet appear nowhere else. */
export function ChaosCartouche({ active, pending, names, me }: {
  active: ChaosEventView[]
  pending: ChaosEventView[]
  names: string[]
  /** Own-turn rules: my seat (null: watching). The rules read as the phone's cartouche says them. */
  me?: number | null
}) {
  const { t } = useTranslation()
  const words = useMemo(() => makeWords(t, String), [t])
  const say = (e: ChaosEventView): [string, string, string | null] => {
    const who = e.owner === null ? null : names[e.owner]
    if (me === undefined) return [t(`events.${e.id}.name`), describe(t, e), who ? t('events.by', { name: who }) : null]
    const [name, line] = words.ruling(e.id, e.params, e.remaining, e.owner === me ? words.me : who ?? '?'), does = words.does(e.id, e.params)
    return line.startsWith(does) ? [name, line, null] : [name, does, line]
  }
  if (active.length === 0 && pending.length === 0) return null
  return (
    <section aria-label={t('events.title')} aria-live="polite" data-reward="chaos" className="flex flex-col items-center gap-2">
      {active.map((event) => [event, say(event)] as const).map(([event, [name, desc, by]]) => (
        <div key={`a-${event.id}-${event.owner}`} className={`w-full max-w-[340px] bg-chaos-mint p-[2px] ${SHAPE}`}>
          <div className={`bg-chaos-ink p-[3px] ${SHAPE}`}>
            <div className={`bg-chaos-mint p-px ${SHAPE}`}>
              <div className={`flex min-h-11 flex-col items-center justify-center gap-0.5 bg-[linear-gradient(#1d0a55,var(--color-chaos-ink))] px-7 py-1.5 text-center ${SHAPE}`}>
                <span className="font-display text-base text-chaos-mint">{name}</span>
                <span className="text-xs font-semibold text-chaos-text">{desc}</span>
                {by && <span className="text-xs text-chaos-text">{by}</span>}
              </div>
            </div>
          </div>
        </div>
      ))}
      {pending.map((event) => (
        <p key={`p-${event.id}-${event.owner}`}
          className="rounded-full border border-chaos-mint bg-chaos-ink px-4 py-1 text-center text-xs font-semibold text-chaos-text">
          {t('events.nextLabel')} <b className="text-chaos-mint">{t(`events.${event.id}.name`)}</b>
        </p>
      ))}
    </section>
  )
}

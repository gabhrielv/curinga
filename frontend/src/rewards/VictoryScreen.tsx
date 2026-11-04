import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { chord } from '../audio/sfx'
import { BevelButton } from '../design/BevelButton'
import { cx } from '../design/cx'
import { burstVictory, rainDrop } from '../design/effects'
import { prefersReducedMotion } from '../design/motion'
import type { MatchResult } from '../net/protocol'
import { countUp, shake, Timeline } from './effects'

const index = (i: number) => ({ '--i': i }) as CSSProperties

/** The ceremony's crown, drawn: five stepped points with their jewels over a banded rim. */
function Crown() {
  return (
    <svg data-testid="victory-crown" aria-hidden viewBox="0 0 64 50" className="victory-crown h-14 w-auto text-ceremony" fill="currentColor">
      <path d="M8 36V18l6 10 6-14 6 14 6-18 6 18 6-14 6 14 6-10v18Z" />
      <circle cx="8" cy="15" r="2.6" /><circle cx="20" cy="11" r="2.6" /><circle cx="32" cy="6.5" r="3.2" /><circle cx="44" cy="11" r="2.6" /><circle cx="56" cy="15" r="2.6" />
      <rect x="6" y="38" width="52" height="8" rx="1.5" />
      <rect x="10" y="41" width="44" height="2" fill="#000" opacity="0.35" />
    </svg>
  )
}

/**
 * The match victory (spec §5.4): black and ceremony gold over the room. The crown drops, "Vitória"
 * bounces in letter by letter under a confetti rain, the final total counts up with the fire aura,
 * then the podium slides in. After a table in the matter and light kit (poker, DESIGN.md §6) the
 * table has already rained its gold leaf: no confetti and no fire aura. A modal dialog: focus starts
 * on its first button and stays inside, Escape closes it.
 */
export function VictoryScreen({ result, me, names, isHost, kit = false, onRematch, onClose }: {
  result: MatchResult
  me: number
  names: string[]
  isHost: boolean
  /** The match ended on a table in the kit, whose ceremony already played. */
  kit?: boolean
  onRematch: () => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const format = useMemo(() => new Intl.NumberFormat(i18n.language), [i18n.language])
  const [reduced] = useState(prefersReducedMotion)
  const dialog = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const total = useRef<HTMLSpanElement>(null)
  const aura = useRef<HTMLSpanElement>(null)
  const mine = result.scores[String(me)] ?? 0
  const podium = Object.entries(result.scores)
    .map(([seat, chips]) => ({ seat: Number(seat), chips }))
    .sort((a, b) => b.chips - a.chips)
  const title = t('victory.title')

  useEffect(() => {
    dialog.current?.querySelector('button')?.focus()
    const tl = new Timeline()
    tl.at(0, chord)
    if (!kit) for (let at = 0; at < 2600; at += 50) tl.at(at, rainDrop)
    countUp(tl, total.current, {
      from: 0, to: mine, ms: 2200, intensity: 4, delay: 1000, format: (n) => format.format(n), aura: aura.current,
      done: () => {
        if (!kit) burstVictory()
        shake(tl, panel.current, 6, 420)
      },
    })
    return () => tl.cancel()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one sequence per mount
  }, [])

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // Tab and Shift+Tab cycle through the dialog's own controls.
  const trap = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Tab') return
    const controls = [...(dialog.current?.querySelectorAll<HTMLElement>('button, a[href]') ?? [])]
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (!first || !last) return
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return (
    <div ref={dialog} role="dialog" aria-modal="true" aria-label={title} onKeyDown={trap}
      className="victory-in fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overscroll-contain bg-[radial-gradient(70%_50%_at_50%_40%,rgb(32_22_0/0.98),rgb(0_0_0/0.99))] p-6">
      <div ref={panel} className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
        <Crown />
        <h2 aria-hidden className="font-display text-5xl leading-tight text-ceremony sm:text-6xl">
          {[...title].map((letter, i) => <span key={i} className="victory-letter" style={index(i)}>{letter}</span>)}
        </h2>
        <div className="flex flex-col items-center gap-1">
          <span className="text-sm font-semibold text-ivory-dim">{t('victory.total')}</span>
          <span className="relative font-display text-5xl text-gold-light tabular-nums">
            {!kit && <span ref={aura} aria-hidden data-testid="victory-aura"
              className="pointer-events-none absolute -inset-x-8 -inset-y-6 rounded-full bg-[radial-gradient(closest-side,rgb(255_170_40/0.85),rgb(255_90_10/0.4)_55%,transparent)] opacity-0 blur-[6px]" />}
            <span className="sr-only">{format.format(mine)}</span>
            <span ref={total} data-testid="victory-total" aria-hidden className="relative">{format.format(reduced ? mine : 0)}</span>
          </span>
        </div>
        <ol className="flex w-full flex-col gap-1.5">
          {podium.map(({ seat, chips }, i) => (
            <li key={seat} style={index(i)}
              className={cx('victory-row flex items-center justify-between gap-3 rounded-full border px-4 py-1.5 font-bold',
                seat === me ? 'border-ceremony bg-ceremony text-boss' : 'border-gold/40 text-ivory')}>
              <span className="min-w-0 truncate">{`${i + 1}. `}<span>{names[seat] ?? result.seats[seat]}</span></span>
              {' '}<span className="shrink-0 tabular-nums">{format.format(chips)}</span>
            </li>
          ))}
        </ol>
        <div className="flex w-full flex-col gap-2 sm:flex-row">
          {isHost && (
            <BevelButton variant="ceremony" className="victory-pulse flex-1" onClick={onRematch}>{t('room.rematch')}</BevelButton>
          )}
          <BevelButton variant="secondary" className="flex-1" onClick={onClose}>{t('victory.continue')}</BevelButton>
        </div>
      </div>
    </div>
  )
}

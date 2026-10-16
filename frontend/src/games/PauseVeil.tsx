import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BevelButton } from '../design/BevelButton'
import { useSecondsLeft } from '../design/useSecondsLeft'

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/**
 * A paused table (spec §6, Pausa): a veil over the table says who paused it and, with friends, when
 * it resumes on its own; anyone seated resumes it. It sits outside the frozen clock, so its own
 * countdown runs.
 */
export function PauseVeil({ name, mine, resumeIn, onResume }: {
  name: string; mine: boolean; resumeIn: number | null; onResume?: () => void
}) {
  const { t } = useTranslation()
  const heading = useId()
  const [resumeAt] = useState(() => (resumeIn === null ? undefined : Date.now() + resumeIn * 1000))
  const left = useSecondsLeft(resumeAt)
  const resume = useRef<HTMLDivElement>(null)
  useEffect(() => resume.current?.querySelector('button')?.focus(), [])
  return (
    <div role="dialog" aria-labelledby={heading}
      className="absolute inset-0 z-40 grid place-items-center rounded-[28px] bg-[radial-gradient(60%_60%_at_50%_45%,rgb(12_22_18/0.4),rgb(12_22_18/0.86))]">
      <div className="grid max-w-[min(26rem,calc(100%-2rem))] justify-items-center gap-3 rounded-2xl border border-gold bg-[linear-gradient(180deg,var(--color-room-raised),var(--color-room))] px-7 py-5 text-center shadow-[0_20px_40px_-20px_#000]">
        <h2 id={heading} className="font-display text-4xl tracking-wide text-gold-light">{t('room.pause.title')}</h2>
        <p className="text-sm text-ivory-dim">
          {mine ? t('room.pause.mine') : t('room.pause.theirs', { name })}
          {left !== null && <> {t('room.pause.resumesIn', { time: clock(left) })}</>}
        </p>
        {onResume && <div ref={resume}><BevelButton onClick={onResume}>{t('room.pause.resume')}</BevelButton></div>}
      </div>
    </div>
  )
}

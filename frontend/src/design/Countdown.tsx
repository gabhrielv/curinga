import { useEffect, useState } from 'react'
import { cx } from './cx'

function useSecondsLeft(deadline: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (deadline === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [deadline])
  return deadline === undefined ? null : Math.max(0, Math.ceil((deadline - now) / 1000))
}

/** Seconds left on a decision (visual only: the server decides when time is up). */
export function Countdown({ deadline, className }: { deadline: number | undefined; className?: string }) {
  const seconds = useSecondsLeft(deadline)
  if (seconds === null) return null
  return (
    <span role="timer" aria-label={`${seconds}s`}
      className={cx('inline-block rounded-full border px-2.5 font-body text-sm font-bold tabular-nums',
        seconds <= 5 ? 'border-danger text-danger' : 'border-gold text-gold-light', className)}>
      {seconds}s
    </span>
  )
}

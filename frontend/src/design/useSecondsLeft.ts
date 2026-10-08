import { useEffect, useState } from 'react'

/** Seconds left until `deadline`, ticking four times a second; null without one. */
export function useSecondsLeft(deadline: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (deadline === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [deadline])
  return deadline === undefined ? null : Math.max(0, Math.ceil((deadline - now) / 1000))
}

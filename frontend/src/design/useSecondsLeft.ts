import { createContext, useContext, useEffect, useState } from 'react'

/** While a table is paused, its clocks read the time from this moment (epoch ms) and stand still. */
export const FrozenClock = createContext<number | null>(null)

/** Seconds left until `deadline`, ticking four times a second; null without one; still while frozen. */
export function useSecondsLeft(deadline: number | undefined): number | null {
  const frozen = useContext(FrozenClock)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (deadline === undefined || frozen !== null) return
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick, 0) // straight after a pause: never a stale time
    const timer = setInterval(tick, 250)
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [deadline, frozen])
  const at = frozen ?? now
  return deadline === undefined ? null : Math.max(0, Math.ceil((deadline - at) / 1000))
}

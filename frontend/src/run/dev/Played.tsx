import { useState } from 'react'
import type { RunAction, RunView } from '../../net/protocol'
import { Desk } from '../desk/Desk'

interface Props extends Partial<Omit<Parameters<typeof Desk>[0], 'view' | 'busy' | 'from'>> {
  /** One after the other: each decision brings the next. */
  views: RunView[]
  /** How long the server thinks, in ms. */
  delay?: number
}

/** The desk on views told in order, as the server would answer each decision. A story that begins in
 * a fight begins at its end: the table is not here. */
export function Played({ views, delay = 0, onAct, ...props }: Props) {
  const fought = views[0]!.phase === 'fight'
  const [at, setAt] = useState(fought ? 1 : 0)
  const [busy, setBusy] = useState(false)
  const act = (action: RunAction) => {
    onAct?.(action)
    setBusy(true)
    setTimeout(() => { setBusy(false); setAt((was) => Math.min(was + 1, views.length - 1)) }, delay)
  }
  return <Desk {...props} view={views[at]!} from={fought ? views[0] : undefined} busy={busy} onAct={act} />
}

import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { PokerView } from '../net/protocol'
import { blindActions, newActions, type TableAction } from './actions'
import type { TagTone } from './fx'
import { plan } from './plan'
import { TableMotion } from './runner'
import { diffSnaps, type Snap, snapshot } from './snapshot'

/**
 * The live poker table's motion layer (spec §8): after every render it reads what the table shows,
 * compares it with the last read and plays the difference, and says each action once for screen
 * readers in `liveRef`, the table's polite live region (written directly: no render per action).
 * Off without the reward layer (a bare table).
 */
export function useTableMotion(rootRef: RefObject<HTMLElement | null>, liveRef: RefObject<HTMLElement | null>, view: PokerView,
  opts: { enabled: boolean; staging: boolean; names: string[] }): void {
  const { t, i18n } = useTranslation()
  const last = useRef<Snap | null>(null)
  const lastRoot = useRef<HTMLElement | null>(null)
  const lastView = useRef<PokerView | null>(null)
  const motion = useRef<TableMotion | null>(null)
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const name = (seat: number) => opts.names[seat] ?? `#${seat + 1}`
  const amountOf = (act: TableAction) => format(act.kind === 'call' ? act.added : act.amount)

  const tag = (act: TableAction): { text: string; tone: TagTone } => {
    if (act.timedOut) return { text: t(act.kind === 'check' ? 'poker.said.timeoutCheck' : 'poker.said.timeout'), tone: 'danger' }
    const tone: TagTone = act.kind === 'bet' || act.kind === 'raise' ? 'gold' : act.kind === 'fold' ? 'dim'
      : act.kind === 'small_blind' || act.kind === 'big_blind' ? 'small' : 'plain'
    return { text: t(`poker.said.${act.kind}`, { amount: amountOf(act) }), tone }
  }
  const told = (act: TableAction) => act.timedOut
    ? t(act.kind === 'check' ? 'poker.told.timeoutCheck' : 'poker.told.timeout', { name: name(act.seat) })
    : t(`poker.told.${act.kind}`, { name: name(act.seat), amount: amountOf(act) })

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!opts.enabled || !root) return
    if (root !== lastRoot.current) {
      // Another layout (the window crossed the desktop breakpoint) is another table: nothing to animate.
      motion.current?.cancel()
      motion.current = null
      last.current = null
      lastRoot.current = root
    }
    const next = snapshot(root)
    const prev = last.current
    // A view that finishes a hand is drawn for one render before the reward layer stages that hand:
    // the motion skips it and goes on from what was shown before, into the staging.
    const finished = !opts.staging && lastView.current !== null && (view.last_hand?.hand ?? 0) > (lastView.current.last_hand?.hand ?? 0)
    // While a finished hand is staged the live hand plays on unseen: its actions get no pill on the
    // table, but screen readers still hear each one, once.
    const said = newActions(lastView.current, view)
    const acts = opts.staging || finished ? [] : [...said]
    lastView.current = view
    if ((opts.staging || finished) && said.length > 0 && liveRef.current) liveRef.current.textContent = said.map(told).join('. ')
    if (finished && prev) return
    last.current = next
    if (!prev) return
    const changes = diffSnaps(prev, next)
    if (changes.length === 0 && acts.length === 0) return
    // A new hand on the table: its blinds are told as the deal starts.
    if (!opts.staging && changes.some((c) => c.kind === 'hand')) acts.push(...blindActions(view))
    motion.current ??= new TableMotion(root)
    const me = view.you?.seat ?? null
    motion.current.play(plan(changes, acts, { me, sb: view.small_blind, seats: view.seats.length, staging: opts.staging }), { tag, amount: format }, me)
    if (acts.length > 0 && liveRef.current) liveRef.current.textContent = acts.map(told).join('. ')
  })
  useEffect(() => () => motion.current?.cancel(), [])
}

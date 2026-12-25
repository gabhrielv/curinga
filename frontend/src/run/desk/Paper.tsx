/** A paper laid on the desk: a modal dialog. It slides in, keeps the focus while it lies on top and
 * gives it back when it leaves; Escape steps back. One brass plate says yes, ink steps back. */

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { type Leave, Leaving, useLeave, type Way } from './leaving'
import { useWords } from './words'
import { slideIn, slideOut } from './motion'

/** The papers on the desk, the top one last: only it hears Escape. */
const pile: object[] = []

export interface PaperProps {
  title: string
  kind?: 'sheet' | 'slip' | 'folder'
  /** Laid at the desk's foot, so what is above stays in sight. */
  low?: boolean
  /** Lies over another paper, and leaves to the side of it. */
  over?: boolean
  /** Without it the paper has to be answered. */
  onBack?: () => void
  backLabel?: string
  /** The paper's own lines are what there is to choose: going back is not the main thing on it. */
  asks?: boolean
  /** `bad`: what cannot be undone is red ink, and stepping back takes the plate. `stays`: the paper
   * is still needed after it. */
  yes?: { label: string; onPress: () => void; disabled?: boolean; bad?: boolean; stays?: boolean }
  /** Turning the paper down, or walking out of it: a decision, so Escape does not take it. */
  no?: { label: string; onPress: () => void }
  /** Something is being told on it: nothing to press meanwhile. */
  staging?: boolean
  children?: ReactNode
}

const CONTROLS = 'button:not(:disabled), input:not(:disabled), a[href]'

export function Paper({ title, kind = 'sheet', low = false, over = false, onBack, backLabel, asks = false, yes, no, staging = false, children }: PaperProps) {
  const { t } = useWords()
  const id = useId()
  const paper = useRef<HTMLDivElement>(null)
  const [opener] = useState(() => document.activeElement)
  const [leaving, setLeaving] = useState(false)
  const gone = useRef(false)
  const tall = () => paper.current?.parentElement?.clientHeight || window.innerHeight

  const leave: Leave = (then, way = over ? 'side' : 'down') => {
    if (gone.current) return
    gone.current = true
    setLeaving(true)
    void slideOut(paper.current!, tall(), way).then(then)
  }
  const back = useRef<() => void>(() => {})
  useLayoutEffect(() => { back.current = () => { if (onBack && !staging) leave(onBack) } })
  // what I pressed may be gone or off by now: the paper keeps the keyboard
  useLayoutEffect(() => {
    const on = document.activeElement
    if (!on || on === document.body || (on instanceof HTMLButtonElement && on.disabled && paper.current?.contains(on))) paper.current?.focus({ preventScroll: true })
  })

  useLayoutEffect(() => { void slideIn(paper.current!, tall(), kind === 'folder' ? 0 : low ? -0.4 : 0.5) }, [kind, low])

  useEffect(() => {
    const me = {}
    pile.push(me)
    paper.current?.focus({ preventScroll: true })
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || pile.at(-1) !== me) return
      event.preventDefault()
      back.current()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      pile.splice(pile.indexOf(me), 1)
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [opener])

  const keepFocus = (event: React.KeyboardEvent) => {
    if (event.key !== 'Tab') return
    const all = [...paper.current!.querySelectorAll<HTMLElement>(CONTROLS)]
    const first = all[0], last = all.at(-1), on = document.activeElement
    if (!first || !last) { event.preventDefault(); return }
    if (event.shiftKey ? on === first || on === paper.current : on === last) {
      event.preventDefault()
      ;(event.shiftKey ? last : first).focus()
    }
  }

  const sayYes = yes && (
    <button key="yes" type="button" className={yes.bad ? 'desk-quiet bad' : 'desk-plate'} disabled={yes.disabled}
      onClick={() => { if (yes.stays) yes.onPress(); else leave(yes.onPress) }}>{yes.label}</button>
  )
  const sayNo = no && <button key="no" type="button" className="desk-quiet" onClick={() => leave(no.onPress)}>{no.label}</button>
  const stepBack = onBack && (
    <button key="back" type="button" className={asks || (yes && !yes.bad) ? 'desk-quiet' : 'desk-plate'} onClick={() => back.current()}>{backLabel ?? t('run.desk.back')}</button>
  )
  // the plate comes last; on the boss's folder it stands on top
  const row = (yes?.bad || kind === 'folder' ? [sayYes, sayNo, stepBack] : [sayNo, stepBack, sayYes]).filter(Boolean)

  return (
    <Leaving value={leave}>
      <div ref={paper} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onKeyDown={keepFocus}
        className={`desk-paper ${kind}${low ? ' low' : ''}`} data-leaving={leaving || undefined}>
        <h2 id={id}>{title}</h2>
        {children}
        {row.length > 0 && <div className="desk-row" style={staging ? { visibility: 'hidden' } : undefined}>{row}</div>}
      </div>
    </Leaving>
  )
}

/** Inside a paper: takes it off the desk as soon as there is something to do after it. */
export function LeaveFor({ then, way }: { then: (() => void) | null; way?: Way }) {
  const leave = useLeave()
  useEffect(() => { if (then) leave(then, way) }, [leave, then, way])
  return null
}

/** A long list scrolls inside its paper, and fades at its foot while there is more. */
export function Scroll({ children, toEnd = false }: { children: ReactNode; toEnd?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const look = () => { const b = box.current; if (b) setMore(b.scrollHeight - b.scrollTop - b.clientHeight > 8) }
  useLayoutEffect(() => { if (toEnd && box.current) box.current.scrollTop = box.current.scrollHeight; look() }, [children, toEnd])
  return <div ref={box} className={`desk-scroll${more ? ' more' : ''}`} onScroll={look}>{children}</div>
}

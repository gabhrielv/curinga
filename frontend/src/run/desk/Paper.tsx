/** A paper laid on the desk: a modal dialog. It slides in, keeps the focus while it lies on top and
 * gives it back when it leaves; Escape steps back. One brass plate says yes, ink steps back. */

import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { type Leave, Leaving } from './leaving'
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
  /** `bad`: what cannot be undone is red ink, and stepping back takes the plate. */
  yes?: { label: string; onPress: () => void; disabled?: boolean; bad?: boolean }
  children?: ReactNode
}

const CONTROLS = 'button:not(:disabled), input:not(:disabled), a[href]'

export function Paper({ title, kind = 'sheet', low = false, over = false, onBack, backLabel, yes, children }: PaperProps) {
  const { t } = useWords()
  const id = useId()
  const paper = useRef<HTMLDivElement>(null)
  const [opener] = useState(() => document.activeElement)
  const [leaving, setLeaving] = useState(false)
  const gone = useRef(false)
  const tall = () => paper.current?.parentElement?.clientHeight || window.innerHeight

  const leave: Leave = (then) => {
    if (gone.current) return
    gone.current = true
    setLeaving(true)
    void slideOut(paper.current!, tall(), over ? 'side' : 'down').then(then)
  }
  const back = useRef<() => void>(() => {})
  useLayoutEffect(() => { back.current = () => { if (onBack) leave(onBack) } })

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

  return (
    <Leaving value={leave}>
      <div ref={paper} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} onKeyDown={keepFocus}
        className={`desk-paper ${kind}${low ? ' low' : ''}`} data-leaving={leaving || undefined}>
        <h2 id={id}>{title}</h2>
        {children}
        {(onBack || yes) && (
          <div className="desk-row">
            {yes?.bad && <button type="button" className="desk-quiet bad" onClick={() => leave(yes.onPress)}>{yes.label}</button>}
            {onBack && <button type="button" className={yes && !yes.bad ? 'desk-quiet' : 'desk-plate'} onClick={() => back.current()}>{backLabel ?? t('run.desk.back')}</button>}
            {yes && !yes.bad && <button type="button" className="desk-plate" disabled={yes.disabled} onClick={() => leave(yes.onPress)}>{yes.label}</button>}
          </div>
        )}
      </div>
    </Leaving>
  )
}

/** A long list scrolls inside its paper, and fades at its foot while there is more. */
export function Scroll({ children, toEnd = false }: { children: ReactNode; toEnd?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  const look = () => { const b = box.current; if (b) setMore(b.scrollHeight - b.scrollTop - b.clientHeight > 8) }
  useLayoutEffect(() => { if (toEnd && box.current) box.current.scrollTop = box.current.scrollHeight; look() }, [children, toEnd])
  return <div ref={box} className={`desk-scroll${more ? ' more' : ''}`} onScroll={look}>{children}</div>
}

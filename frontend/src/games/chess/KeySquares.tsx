import { memo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { ChessView } from '../../net/protocol'
import type { Choice } from './cards/chooser'
import { choiceMark, squareLabel } from './squares'

const FILES = 'abcdefgh'

/** A drawn square of the 3D board and where it sits on screen. */
export interface KeySquare { f: number; r: number; x: number; y: number; w: number; h: number }

export interface KeySquaresProps {
  squares: KeySquare[]
  view: ChessView
  /** The lifted piece's drawn square and its moves ("f:r"). */
  selection: { sq: string; dests: Set<string> } | null
  /** What is being chosen on the board. */
  choice?: Choice | null
  onTap: (square: [number, number]) => void
}

/**
 * The 3D board for the keyboard and screen readers: an invisible button over each drawn square,
 * named from the server's view (not from the scene, which may still be moving), one stop in the tab
 * order and the arrows between squares (up is towards the other side).
 */
export const KeySquares = memo(function KeySquares({ squares, view, selection, choice = null, onTap }: KeySquaresProps) {
  const { t } = useTranslation()
  const black = view.you?.color === 'black'
  const real = (f: number, r: number) => (black ? FILES[7 - f]! + (8 - r) : FILES[f]! + (r + 1))
  const [focus, setFocus] = useState(black ? '3:0' : '4:0') // my king's square
  const group = useRef<HTMLDivElement>(null)

  const key = (e: React.KeyboardEvent, f: number, r: number) => {
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
    const d = step[e.key]
    if (!d) return
    e.preventDefault()
    const nf = Math.max(0, Math.min(7, f + d[0])), nr = Math.max(0, Math.min(7, r + d[1]))
    setFocus(nf + ':' + nr)
    group.current?.querySelector<HTMLButtonElement>(`.chess-sq[data-f="${nf}"][data-r="${nr}"]`)?.focus()
  }

  return (
    <div ref={group} className="chess-squares" role="group" aria-label={t('chess.squares')}>
      {squares.map((s) => {
        const k = s.f + ':' + s.r
        const mark = choice ? choiceMark(choice, real(s.f, s.r)) : selection?.sq === k ? 'selected' : selection?.dests.has(k) ? 'dest' : undefined
        return (
          <button key={k} type="button" className="chess-sq" data-f={s.f} data-r={s.r} tabIndex={k === focus ? 0 : -1}
            aria-label={squareLabel(view, real(s.f, s.r), t, mark)}
            style={{ left: s.x, top: s.y, width: s.w, height: s.h }}
            onClick={() => { setFocus(k); onTap([s.f, s.r]) }}
            onKeyDown={(e) => key(e, s.f, s.r)} />
        )
      })}
    </div>
  )
})

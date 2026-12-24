import { memo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { stagingFor } from './cards'
import type { Choice } from './cards/chooser'
import type { Rgb } from './cards/common'
import { PieceGlyph } from './PieceGlyph'
import { cardMarks, choiceMark, inTheFog, pieceOn, promotesHere, squareLabel } from './squares'
import type { TableView } from './tableView'

const FILES = 'abcdefgh'

export interface FlatBoardProps {
  view: TableView
  onMove: (from: string, to: string) => void
  /** Nothing lifts or moves: the table is paused, or my move waits for the server. */
  disabled?: boolean
  /** What is being chosen on the board: a tap goes to `onChoose` and no piece moves. */
  choice?: Choice | null
  onChoose?: (square: string) => void
  /** A tap on the piece of this square, that moves nothing there. */
  onTouch?: (square: string) => void
}

const css = (c: Rgb) => `color(srgb-linear ${c.join(' ')})`

/**
 * The chess board without WebGL (spec F3 §8.1): the same position, terrain, Fog and legal moves on
 * a flat board, with what each chaos card leaves on it, playable by tap and by keyboard (one stop in the tab order, arrows between squares).
 * My side is at the bottom.
 */
export const FlatBoard = memo(function FlatBoard({ view, onMove, disabled = false, choice = null, onChoose, onTouch }: FlatBoardProps) {
  const { t } = useTranslation()
  const [sel, setSel] = useState<string | null>(null)
  const black = view.you?.color === 'black'
  const moves = disabled || choice ? [] : view.you?.moves ?? []
  const dests = new Set(moves.filter((m) => m.from === sel).map((m) => m.to))
  const lava = new Set(view.terrain.lava), ice = new Set(view.terrain.ice), walls = new Set(view.terrain.walls)
  const colors = view.cards.map((card) => (card.live ? stagingFor(card.id).colors : null)).find(Boolean)
  const held = new Set(view.terrain.locked), burning = new Set(view.marks.burning.map((b) => b.square))
  const last = new Set(view.last_move ?? [])
  const rows = Array.from({ length: 8 }, (_, i) => (black ? i : 7 - i)) // rank index 0 = rank 1
  const cols = Array.from({ length: 8 }, (_, i) => (black ? 7 - i : i))
  const [focus, setFocus] = useState(black ? 'e8' : 'e1')
  const grid = useRef<HTMLDivElement>(null)

  if ((disabled || choice) && sel !== null) setSel(null) // nothing stays lifted while the board waits

  const tap = (name: string) => {
    setFocus(name)
    if (disabled) return
    if (choice) { onChoose?.(name); return }
    if (sel && dests.has(name)) {
      onMove(sel, name)
      setSel(null)
      return
    }
    if (pieceOn(view, name)) onTouch?.(name)
    setSel(moves.some((m) => m.from === name) && sel !== name ? name : null)
  }

  const key = (e: React.KeyboardEvent, row: number, col: number) => {
    const step: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    const d = step[e.key]
    if (!d) return
    e.preventDefault()
    const r = Math.max(0, Math.min(7, row + d[0])), c = Math.max(0, Math.min(7, col + d[1]))
    const name = FILES[cols[c]!]! + (rows[r]! + 1)
    setFocus(name)
    grid.current?.querySelector<HTMLButtonElement>(`[data-square="${name}"]`)?.focus()
  }

  return (
    <div ref={grid} className="chess-flat" role="grid" aria-label={t('chess.squares')}
      style={colors ? { '--sq-dark': css(colors.dark), '--sq-light': css(colors.light) } as React.CSSProperties : undefined}>
      {rows.map((r, row) => (
        <div key={r} role="row" className="chess-flat-row">
          {cols.map((f, col) => {
            const name = FILES[f]! + (r + 1)
            const piece = pieceOn(view, name), mark = choice ? choiceMark(choice, name) : sel === name ? 'selected' : dests.has(name) ? 'dest' : undefined
            const kind = piece && choice?.look?.square === name ? choice.look.kind : piece?.kind
            const light = (f + r) % 2 === 1
            const cards = cardMarks(view, name), live = cards.filter((c) => c.live), turns = live.find((c) => c.turns !== null)?.turns
            const crowned = promotesHere(view, name)
            const cls = [light ? 'light' : 'dark', sel === name && 'sel', dests.has(name) && 'dest', lava.has(name) && 'lava', ice.has(name) && 'ice', walls.has(name) && 'wall',
              live.length > 0 && 'marked', live[0]?.on === 'piece' && 'worn', cards.length > live.length && 'ann', crowned && 'crowned', !piece && inTheFog(view, name) && 'fog', held.has(name) && 'held', burning.has(name) && 'burning',
              choice && (mark ?? 'shut')].filter(Boolean).join(' ')
            return (
              <button key={name} type="button" role="gridcell" className={cls} data-square={name} tabIndex={name === focus ? 0 : -1}
                aria-label={squareLabel(view, name, t, mark)}
                aria-selected={sel === name} aria-disabled={disabled || undefined}
                data-last={last.has(name) || undefined} data-check={view.check === name || undefined}
                onClick={() => tap(name)} onKeyDown={(e) => key(e, row, col)}>
                {piece && <PieceGlyph kind={kind!} white={piece.white} />}
                {turns ? <b className="turns" aria-hidden>{turns}</b> : null}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
})

/** The table's sheets: the score book in full screen (the phone) and the promotion choice. Both
 * take the focus when they open, close on Escape and give the focus back when they close. */

import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { drawPieceIcon } from './pieceIcon'
import type { Sprite } from './render/Renderer'
import type { ChessScene } from './scene/Scene'
import { KIND_TYPE, type Color } from './scene/state'

/** A modal sheet's focus: on its first control when it opens, Escape closes it, and the control
 * that opened it gets the focus back. */
function useSheetFocus(first: React.RefObject<HTMLElement | null>, onClose: () => void): void {
  const closeRef = useRef(onClose)
  useLayoutEffect(() => { closeRef.current = onClose })
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    first.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); closeRef.current() } }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); if (opener?.isConnected) opener.focus() }
  }, [first])
}

/** The score book in full screen (the phone): both clocks in the corners; no play while it is open. */
export function BookSheet({ scene, onClose, myClock, oppClock, oppName, children }: {
  scene: ChessScene | null; onClose: () => void; myClock: string; oppClock: string; oppName: string
  /** The book as text: shown on the flat board, read by screen readers under the 3D page. */
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const page = useRef<HTMLCanvasElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  useSheetFocus(close, onClose)
  // the page is drawn when it opens and again only when the book changes (a move landed, the end,
  // the review): drawn on every clock tick, its paper grain shimmered
  useEffect(() => {
    const cv = page.current
    if (!cv || !scene) return
    let drawn = ''
    const draw = () => {
      const sig = bookSignature(scene.st)
      if (sig !== drawn) { drawn = sig; drawSheet(cv, scene, t) }
    }
    draw()
    const id = window.setInterval(draw, 250)
    return () => window.clearInterval(id)
  }, [scene, t])
  return (
    <div className="chess-sheet" role="dialog" aria-modal="true" aria-label={t('chess.book.label')}>
      <div className="chess-sheet-clocks">
        <div className="chess-sc">{oppName} <b>{oppClock}</b></div>
        <div className="chess-sc">{t('chess.you')} <b>{myClock}</b></div>
      </div>
      {scene ? <><canvas ref={page} aria-hidden /><div className="sr-only">{children}</div></> : children}
      <button ref={close} type="button" className="chess-btn primary" onClick={onClose}>{t('chess.actions.closeSheet')}</button>
    </div>
  )
}

function bookSignature(st: ChessScene['st']): string {
  const review = st.review === null ? 'none' : st.review === 'pending' ? 'pending' : st.review.lines.join('/')
  return [st.moves.map((m) => m.join(',')).join(';'), [...st.hidden].join(','), st.events.length, st.opening, st.result?.why ?? '', st.verified, review].join('|')
}

function drawSheet(cv: HTMLCanvasElement, scene: ChessScene, t: (k: string, v?: Record<string, unknown>) => string): void {
  const st = scene.st, box = cv.getBoundingClientRect(), k = Math.min(window.devicePixelRatio || 1, 2)
  if (!box.width) return
  cv.width = Math.round(box.width * k); cv.height = Math.round(box.height * k)
  const g = cv.getContext('2d')
  if (!g) return
  const W = cv.width, H = cv.height
  // paper with fibre, the curve of the open spine on the left
  g.fillStyle = '#efe6cd'; g.fillRect(0, 0, W, H)
  const img = g.getImageData(0, 0, W, H)
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 9; img.data[i]! += n; img.data[i + 1]! += n; img.data[i + 2]! += n * 0.8 }
  g.putImageData(img, 0, 0)
  const sp = g.createLinearGradient(0, 0, W * 0.16, 0)
  sp.addColorStop(0, 'rgba(60,40,18,0.42)'); sp.addColorStop(0.35, 'rgba(80,55,25,0.14)'); sp.addColorStop(1, 'rgba(80,55,25,0)')
  g.fillStyle = sp; g.fillRect(0, 0, W * 0.16, H)
  const INK = '#2a1a10', FAINT = 'rgba(42,26,16,0.68)', u = W / 360
  g.textBaseline = 'alphabetic'
  g.fillStyle = INK; g.font = `${34 * u}px Limelight, serif`; g.fillText(t('chess.book.match'), 30 * u, 56 * u)
  g.fillStyle = FAINT; g.font = `700 ${15 * u}px "Josefin Sans", sans-serif`; g.fillText(t('chess.book.opening') + ' ' + (st.opening || '—'), 30 * u, 80 * u)
  g.fillText(t('chess.book.white'), 82 * u, 114 * u); g.fillText(t('chess.book.black'), 210 * u, 114 * u)
  g.strokeStyle = 'rgba(42,26,16,0.22)'; g.lineWidth = 1.2 * u
  const top = 124 * u, rowH = 34 * u, rowsAll = Math.floor((H * 0.62 - top) / rowH), rows = st.result ? rowsAll - 1 : rowsAll
  for (let i = 0; i <= rowsAll; i++) { g.beginPath(); g.moveTo(26 * u, top + i * rowH); g.lineTo(W - 20 * u, top + i * rowH); g.stroke() }
  const first = Math.max(0, st.moves.length - rows)
  for (let i = first; i < st.moves.length; i++) {
    const y = top + (i - first + 1) * rowH - 10 * u
    g.fillStyle = FAINT; g.font = `700 ${16 * u}px "Josefin Sans", sans-serif`; g.fillText(i + 1 + '.', 30 * u, y)
    g.fillStyle = INK; g.font = `700 ${20 * u}px "Josefin Sans", sans-serif`
    if (st.moves[i]![0]) g.fillText(scene.moveText(i, 0), 82 * u, y)
    if (st.moves[i]![1]) g.fillText(scene.moveText(i, 1), 210 * u, y)
  }
  if (st.result) {
    const yr = top + Math.min(st.moves.length - first + 1, rowsAll) * rowH - 8 * u
    g.fillStyle = INK; g.font = `${26 * u}px Limelight, serif`; g.fillText(st.result.score, 30 * u, yr)
    const sw = g.measureText(st.result.score).width
    g.fillStyle = FAINT; g.font = `700 ${15 * u}px "Josefin Sans", sans-serif`; g.fillText(st.result.why, 30 * u + sw + 12 * u, yr - 2 * u)
  }
  let y = top + rowsAll * rowH + 40 * u
  if (st.result && st.verified !== null) {
    g.fillStyle = st.verified ? '#1d6b3a' : '#8a1c1c'; g.font = `700 ${15 * u}px "Josefin Sans", sans-serif`
    g.fillText((st.verified ? '✓ ' : '✗ ') + t(st.verified ? 'chess.book.verified' : 'chess.book.notVerified'), 30 * u, y - 18 * u)
  }
  if (st.result && st.review) {
    g.fillStyle = INK; g.font = `${26 * u}px Limelight, serif`; g.fillText(t('chess.book.review'), 30 * u, y)
    const lines = st.review === 'pending' ? [t('chess.book.analysing')] : st.review.lines
    g.fillStyle = INK; g.font = `700 ${15 * u}px "Josefin Sans", sans-serif`
    lines.slice(0, 4).forEach((line, i) => g.fillText(line, 30 * u, y + 34 * u + i * 26 * u))
    return
  }
  g.fillStyle = INK; g.font = `${26 * u}px Limelight, serif`; g.fillText(t('chess.book.chaos'), 30 * u, y)
  y += 16 * u
  const evs = st.events.slice(-4)
  if (!evs.length) { g.fillStyle = 'rgba(42,26,16,0.72)'; g.font = `700 ${16 * u}px "Josefin Sans", sans-serif`; g.fillText(t('chess.book.noEvents').replace('\n', ' '), 30 * u, y + 24 * u) }
  evs.forEach((e, i) => {
    const yy = y + 34 * u + i * 44 * u
    g.save(); g.translate(36 * u, yy); g.rotate(-0.02)
    g.font = `${20 * u}px Limelight, serif`
    const tw = g.measureText(e.text).width
    g.strokeStyle = '#0a7d68'; g.lineWidth = 2 * u; g.strokeRect(-8 * u, -22 * u, tw + 16 * u, 30 * u)
    g.fillStyle = '#0a7d68'; g.fillText(e.text, 0, 0); g.restore()
    g.fillStyle = FAINT; g.font = `700 ${13 * u}px "Josefin Sans", sans-serif`; g.fillText(t('chess.book.after', { n: e.after + 1 }), 50 * u + tw, yy)
  })
}

const GLYPH: Record<string, string> = { q: '♛', r: '♜', b: '♝', n: '♞', c: '♜', a: '♝' }

/** The promotion's piece as it stands on the table (its baked sprite), or a glyph without WebGL. */
function PieceIcon({ kind, color, sprite }: { kind: string; color: Color; sprite?: Sprite }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => { if (ref.current && sprite) drawPieceIcon(ref.current, sprite, color) }, [sprite, color])
  if (!sprite) {
    return <span aria-hidden style={{ fontSize: '2.6rem', color: color === 'w' ? '#fdfbf6' : '#0b0b0e', textShadow: color === 'w' ? '0 1px 0 #000' : '0 0 2px #f3dd92' }}>{GLYPH[kind] ?? '♛'}</span>
  }
  return <canvas ref={ref} aria-hidden />
}

/** Which piece the pawn becomes (spec F3 §8.4): Queen, Rook, Bishop, Knight. */
export function PromotionSheet({ options, color, sprites, onPick }: { options: string[]; color: Color; sprites?: Record<string, Sprite>; onPick: (p: string | null) => void }) {
  const { t } = useTranslation()
  const first = useRef<HTMLButtonElement>(null)
  useSheetFocus(first, () => onPick(null))
  const order = ['q', 'r', 'b', 'n'].filter((p) => options.includes(p)).concat(options.filter((p) => !['q', 'r', 'b', 'n'].includes(p)))
  return (
    <div className="chess-panel" role="dialog" aria-modal="true" aria-labelledby="chess-promote-title">
      <div className="chess-panel-box">
        <h2 id="chess-promote-title">{t('chess.promote.title')}</h2>
        <div className="chess-promos">
          {order.map((p, i) => (
            <button key={p} ref={i === 0 ? first : undefined} type="button" className="chess-promo" onClick={() => onPick(p)}>
              <PieceIcon kind={p} color={color} sprite={sprites?.[(KIND_TYPE[p] ?? 'queen') + ':stand']} />
              <span>{t(`chess.promote.${p}`, { defaultValue: KIND_TYPE[p] ?? p })}</span>
            </button>
          ))}
        </div>
        <div className="chess-panel-actions">
          <button type="button" className="chess-btn" onClick={() => onPick(null)}>{t('chess.promote.cancel')}</button>
        </div>
      </div>
    </div>
  )
}

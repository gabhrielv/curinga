import { type CSSProperties, forwardRef, type ReactNode, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useSecondsLeft } from '../../../design/useSecondsLeft'
import type { BlackjackActionKind } from '../../../net/protocol'
import { sound } from '../../kit/audio'
import { balanceScale } from '../scene/layout'

/** What the bar offers (the mockup's `updateBar`): bets open; my decision; a bust waiting on the
 * insurance; nothing of mine (the plates dim); the match over (a rematch and back to the room). */
export type BarMode = 'bet' | 'play' | 'insure' | 'wait' | 'over'

/** The plate at the end of a run's fight. */
export interface Leave { label: string; onLeave: () => void }

export interface BarProps {
  mode: BarMode
  /** My chips in the circle, the table's minimum, and whether Repetir has a bet to redo. */
  circle: number
  min: number
  canRepeat: boolean
  onRepeat(): void
  onClear(): void
  onBet(): void
  /** What the server lets me do now (`you.legal`) and whether my hand holds two cards. */
  legal: readonly BlackjackActionKind[]
  twoCards: boolean
  onAction(kind: BlackjackActionKind): void
  /** Usar seguro: the Seguro I hold, played (or the second use of a Seguro+). */
  onInsure(): void
  onRematch?: () => void
  onLobby?: () => void
  /** The only way on after a run's fight. */
  leave?: Leave
  format(n: number): string
  /** My balance and its lines, and the pill, laid out over the plates. */
  children?: ReactNode
}

/**
 * The bar of brass and lacquer plates at the foot (spec §5.5, §5.6). Bets open: Repetir while my
 * circle is empty (unlit with no bet before), Limpar in bordeaux once it holds chips, Apostar N lit
 * from the minimum. My decision: Pedir, Parar, Dobrar on two cards only (unlit when not legal),
 * Dividir only when legal. A bust waiting: Usar seguro and Deixar. Every plate follows `you.legal`; the
 * table never decides a rule.
 */
export const Bar = forwardRef<HTMLDivElement, BarProps>(function Bar(p, ref) {
  const { t } = useTranslation()
  const k = (key: string) => t(`blackjack.${key}`)
  const has = (a: BlackjackActionKind) => p.legal.includes(a)
  const plates: ReactNode[] = []
  const plate = (key: string, label: ReactNode, onClick: () => void, o: { tone?: string; disabled?: boolean } = {}) =>
    plates.push(<button key={key} type="button" className={`bj-btn${o.tone ? ` ${o.tone}` : ''}`} disabled={o.disabled} onClick={onClick}>{label}</button>)
  const act = (a: BlackjackActionKind) => () => p.onAction(a)
  if (p.mode === 'bet') {
    if (p.circle === 0) plate('repeat', k('table.hud.repeat'), p.onRepeat, { disabled: !p.canRepeat })
    else plate('clear', k('table.hud.clear'), p.onClear, { tone: 'danger' })
    plate('bet', <>{k('table.hud.bet')}{p.circle > 0 && <> <b>{p.format(p.circle)}</b></>}</>, p.onBet, { tone: 'primary', disabled: p.circle < p.min })
  } else if (p.mode === 'insure') {
    plate('skip', k('table.hud.skip'), act('accept_bust'), { tone: 'danger' })
    plate('use', k('table.hud.useInsurance'), p.onInsure, { tone: 'mint' })
  } else if (p.mode === 'play') {
    if (has('split')) plate('split', k('split'), act('split'))
    if (p.twoCards) plate('double', k('double'), act('double'), { disabled: !has('double') })
    plate('stand', k('stand'), act('stand'), { disabled: !has('stand') })
    plate('hit', k('hit'), act('hit'), { tone: 'primary', disabled: !has('hit') })
  } else if (p.mode === 'over') {
    if (p.leave) plate('leave', p.leave.label, p.leave.onLeave, { tone: 'primary' })
    if (p.onRematch) plate('rematch', k('table.hud.rematch'), p.onRematch, { tone: 'primary' })
    if (p.onLobby) plate('lobby', k('table.hud.lobby'), p.onLobby)
  } else {
    plate('double', k('double'), () => {}, { disabled: true })
    plate('stand', k('stand'), () => {}, { disabled: true })
    plate('hit', k('hit'), () => {}, { tone: 'primary', disabled: true })
  }
  return (
    <div ref={ref} className="bj-bar" data-mode={p.mode} style={{ '--n': plates.length } as CSSProperties}>
      {p.children}
      <div className="bj-acts" role="group" aria-label={t('blackjack.table.hud.actions')}>{plates}</div>
    </div>
  )
})

/** A line of mine with its numbers in the display face ("Aposta <b>50</b> · mín. <b>10</b>"). */
function Numbers({ text }: { text: string }) {
  const parts = text.split(/(\d[\d.,/]*)/)
  return <>{parts.map((s, i) => (i % 2 ? <b key={i}>{s}</b> : s))}</>
}

/** My balance over the bar (counting while chips come to me), the "+N" or "−N" of a moment, and my
 * lines: the bet and the minimum while bets are open, the bet and my total, or a line per hand. */
export function MeLine({ balance, gain, lines, format }: {
  balance: number
  gain: { v: number; key: number } | null
  lines: string[]
  format: (n: number) => string
}) {
  const { t } = useTranslation()
  const said = format(balance), scale = balanceScale(said.length)
  return (
    <div className="bj-me">
      <div className="bj-me-row">
        <span className="bj-bal" aria-label={t('blackjack.table.hud.balance')} style={scale < 1 ? { fontSize: `${1.5 * scale}rem` } : undefined}>{said}</span>
        {gain && <span key={gain.key} className={`bj-gain${gain.v < 0 ? ' neg' : ''}`} aria-hidden>{gain.v > 0 ? `+${format(gain.v)}` : `−${format(-gain.v)}`}</span>}
      </div>
      {lines.length > 0 && <div className="bj-pot">{lines.map((l, i) => <span key={i}><Numbers text={l} /></span>)}</div>}
    </div>
  )
}

/** The pill of whose turn it is, right over my cards (spec §5.6): its words and the server's seconds
 * left (the last five in red, with a tick on my decision), whose turn it is, or a moment the table stages. */
export function TurnPill({ label, strong, deadline, bottom, right, warn }: {
  label: string
  /** The words that stand out after the label ("Vez de <b>Bia</b>"), instead of the seconds. */
  strong?: string
  deadline?: number
  bottom: number
  /** Its right edge, in px, when something on the felt lies under its place (a free split's cards). */
  right?: number
  warn: boolean
}) {
  const left = useSecondsLeft(deadline)
  const late = left !== null && left <= 5
  useEffect(() => { if (warn && left !== null && left > 0 && left <= 5) sound('warn') }, [warn, left])
  return (
    <div className="bj-turn" role="timer" data-late={late ? '' : undefined} style={right === undefined ? { bottom } : { bottom, right }}>
      {label} <b>{strong ?? (deadline === undefined ? '' : left ?? '')}</b>
    </div>
  )
}

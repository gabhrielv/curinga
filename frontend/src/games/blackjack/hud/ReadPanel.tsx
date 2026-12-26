import { type CSSProperties, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

/** One of the plates a card asks for: a number it takes, or a hand of mine. */
export interface Answer {
  value: number
  label: string
  /** What the plate shows, when there is no room for its label. */
  short?: string
}

/**
 * A chaos card read at full size (DESIGN §12 "The cards on my own turn"): beside the card, its name and
 * its whole rule, why it cannot be played now, and what I may do: Jogar over Guardar, a plate per number
 * it takes over Guardar, or only Voltar. Asking which hand it is for, it stands over my hands with a
 * plate for each that can take it.
 */
export function ReadPanel({ name, rule, better = null, why, owner, choices, hands, at, busy = false, discard = false, onPlay, onClose }: {
  name: string
  rule: string
  /** What a run's improvement adds to it. */
  better?: string | null
  /** Why it cannot be played now; null when it can (or when it is only being read). */
  why: string | null
  /** Who played it, for a card in play. */
  owner?: string
  /** The numbers it takes: a plate each, instead of Jogar. */
  choices?: Answer[]
  /** The hands of mine that can take it: the panel asks which. */
  hands?: Answer[]
  /** Where it stands on the stage, in CSS px (the scene's `readPanel`). */
  at: { left?: number; top?: number; bottom?: number } | null
  /** What I may do waits (the table is still telling something). */
  busy?: boolean
  /** The match's end asks me to give a card up. */
  discard?: boolean
  /** Omitted: nothing to play. */
  onPlay?: (answer?: number) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const asking = hands !== undefined
  useEffect(() => { box.current?.focus({ preventScroll: true }) }, [name, asking])
  const plates = hands ?? choices
  const playable = onPlay !== undefined
  return (
    <div ref={box} tabIndex={-1} className="bj-read" role="dialog" aria-label={asking ? t('blackjack.table.hud.whichHand') : name}
      data-ask={asking ? '' : undefined} style={(at ?? undefined) as CSSProperties | undefined}>
      <p className="bj-read-name">{asking ? t('blackjack.table.hud.whichHand') : name}</p>
      <p className="bj-read-rule">{asking ? name : rule}{!asking && better && <> <b className="bj-read-up">{better}</b></>}</p>
      {(why ?? owner) && <p className="bj-read-why">{why ?? owner}</p>}
      <div className="bj-read-row" data-plates={playable && plates ? plates.length : undefined}>
        {playable && plates?.map((c) => (
          <button key={c.value} type="button" className="bj-btn mint" aria-label={c.short && c.label} disabled={busy} onClick={() => onPlay(c.value)}>{c.short ?? c.label}</button>
        ))}
        {playable && !plates && (
          <button type="button" className="bj-btn mint" disabled={busy} onClick={() => onPlay()}>{t(discard ? 'blackjack.table.hud.discard' : 'blackjack.table.hud.play')}</button>
        )}
        <button type="button" className="bj-btn bj-read-close" onClick={onClose}>{t(playable && !asking && !discard ? 'blackjack.table.hud.keep' : 'blackjack.table.hud.back')}</button>
      </div>
    </div>
  )
}

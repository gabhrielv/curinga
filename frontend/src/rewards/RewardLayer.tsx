import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { chord, clink, play } from '../audio/sfx'
import { burstChaos } from '../design/effects'
import { prefersReducedMotion } from '../design/motion'
import type { BlackjackView } from '../net/protocol'
import { detect, type RewardEvent } from './detect'
import { burst, countUp, flash, flashClass, flyChips, pop, shake, Timeline } from './effects'
import { dealerDoneMs, signed, type RevealStep } from './reveal'
import { RoundReveal } from './RoundReveal'
import { useRewardStore } from './store'

type RoundEvent = Extract<RewardEvent, { kind: 'round' }>

const CHIPS = [0, 2, 7, 12] as const
const COUNT_MS = [520, 520, 1000, 1400] as const
const POP_SIZE = [34, 34, 44, 54] as const

/**
 * Turns view changes into staged rewards (spec §5): it diffs each new view against the previous
 * one, queues the events and plays them one at a time over the stage. Mount it once per match.
 */
export function RewardLayer({ view, seat, names }: { view: BlackjackView; seat: number | null; names: string[] }) {
  const { t, i18n } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const prev = useRef<BlackjackView | null>(null)
  const queue = useRef<RewardEvent[]>([])
  const current = useRef<{ timeline: Timeline; finish: () => void } | null>(null)
  const [reveal, setReveal] = useState<{ event: RoundEvent; step: RevealStep } | null>(null)
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)

  // The next queued round decides what the plaque holds once this one ends.
  const nextHeld = () => {
    const next = queue.current.find((e): e is RoundEvent => e.kind === 'round' && !!e.mine && e.mine.delta !== 0)
    return next && !prefersReducedMotion() ? next.before : null
  }

  const playRound = (tl: Timeline, event: RoundEvent, finish: () => void) => {
    const reduced = prefersReducedMotion()
    const n = event.last.dealer.cards.length
    const done = reduced ? 0 : dealerDoneMs(n)
    setReveal({ event, step: reduced ? { shown: n, flipped: true, results: true } : { shown: Math.min(2, n), flipped: false, results: false } })
    if (!reduced) {
      tl.at(300, () => { play('card'); setReveal((r) => r && { ...r, step: { ...r.step, flipped: true } }) })
      for (let i = 2; i < n; i++) {
        tl.at(300 + 350 * (i - 1), () => { play('card'); setReveal((r) => r && { ...r, step: { ...r.step, shown: i + 1 } }) })
      }
      tl.at(done, () => setReveal((r) => r && { ...r, step: { ...r.step, results: true } }))
    }
    const { mine, tier, blackjack, before } = event
    const stage = root.current?.closest('[data-reward="stage"]') ?? root.current
    const balance = document.querySelector<HTMLElement>('[data-reward="balance-value"]')
    const stack = document.querySelector('[data-reward="stack"]')
    const release = () => useRewardStore.getState().setHeld(nextHeld())
    let end = done + 1600
    if (mine && tier > 0) {
      const start = reduced ? 0 : done + 250
      const reveal = () => root.current?.querySelector('[data-reward="reveal"]') ?? null
      tl.at(start, () => {
        const host = reveal()?.querySelector('[data-reward="pops"]') ?? root.current
        if (!host) return
        // The band is 80 px tall: "Blackjack" over the amount, or the amount alone, centered.
        if (blackjack) pop(tl, host, 'Blackjack', { top: 0, size: 36 })
        pop(tl, host, signed(mine.delta, format), { top: blackjack ? 38 : (80 - POP_SIZE[tier]) / 2, size: POP_SIZE[tier], delay: blackjack ? 260 : 0 })
        reveal()?.querySelectorAll('[data-reward="my-hand"]').forEach((hand) => flashClass(tl, hand, 'reward-cheer', 700))
        if (tier >= 2) flashClass(tl, reveal()?.querySelector('[data-reward="fan-sweep"]') ?? null, 'go', 1100)
        if (tier === 3) {
          shake(tl, stage, 7, 520)
          flash(tl, reveal() ?? root.current!)
        }
        flyChips(tl, reveal()?.querySelector('[data-reward="my-hands"]') ?? null, stack, CHIPS[tier], 200)
      })
      if (tier >= 2) tl.at(start + 150, chord)
      countUp(tl, balance, {
        from: before, to: before + mine.delta, ms: COUNT_MS[tier], intensity: tier, delay: start + 450, format,
        aura: document.querySelector<HTMLElement>('[data-reward="aura"]'),
        done: () => {
          release()
          if (tier >= 2) burst(tl, tier, stack, 0)
        },
      })
      end = Math.max(start + (blackjack ? 260 : 0) + 1500, start + 450 + COUNT_MS[tier] + 400) + 300
    } else if (mine && mine.delta < 0) {
      // a hand that gave up got half back: no loss sound for it
      if (!mine.hands.every((h) => h.outcome === 'surrender')) tl.at(done, () => play('lose'))
      countUp(tl, balance, { from: before, to: before + mine.delta, ms: 520, intensity: 0, delay: done + 300, format, done: release })
    } else {
      tl.at(0, release)
    }
    tl.at(end, finish)
  }

  /** Bets, cards and busts answer the table as it is now, so they never wait behind a staging. */
  const instant = (event: RewardEvent): boolean => {
    switch (event.kind) {
      case 'bet': clink(); break
      case 'deal': play('card'); break
      case 'bust':
        play('lose')
        shake(new Timeline(), root.current?.closest('[data-reward="stage"]')?.querySelector('[data-reward="my-seat"]') ?? null, 3, 250)
        break
      default: return false
    }
    useRewardStore.getState().markPlayed(event.kind)
    return true
  }

  const start = (event: RewardEvent, tl: Timeline, finish: () => void) => {
    const stage = root.current?.closest('[data-reward="stage"]') ?? root.current
    switch (event.kind) {
      case 'round': return playRound(tl, event, finish)
      case 'bet': case 'deal': case 'bust': return tl.at(0, finish) // played by instant()
      case 'chaos':
        play('chaos')
        burstChaos()
        flashClass(tl, stage?.querySelector('[data-reward="chaos"]') ?? null, 'reward-gleam', 700)
        return tl.at(700, finish)
      case 'card_won':
        play('win')
        if (root.current) pop(tl, root.current, t(`events.${event.id}.name`), { top: 120, size: 32 })
        return tl.at(1600, finish)
    }
  }

  const next = () => {
    if (current.current) return
    const event = queue.current.shift()
    useRewardStore.getState().setBusy(event !== undefined)
    if (!event) return
    const timeline = new Timeline()
    const finish = () => {
      if (current.current?.timeline !== timeline) return
      timeline.cancel()
      current.current = null
      if (event.kind === 'round') {
        setReveal(null)
        useRewardStore.getState().setHeld(nextHeld())
      }
      useRewardStore.getState().markPlayed(event.kind)
      next()
    }
    current.current = { timeline, finish }
    start(event, timeline, finish)
  }

  useEffect(() => {
    const events = detect(prev.current, view, seat)
    prev.current = view
    if (events.length === 0) return
    const store = useRewardStore.getState()
    // Hold the old balance from the moment the new view lands, so the plaque never shows the result early.
    const round = events.find((e): e is RoundEvent => e.kind === 'round')
    if (round?.mine && round.mine.delta !== 0 && store.held === null && !prefersReducedMotion()) store.setHeld(round.before)
    queue.current.push(...events.filter((event) => !instant(event)))
    next()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the queue reads the latest closures through refs
  }, [view, seat])

  useEffect(() => () => {
    current.current?.timeline.cancel()
    current.current = null
    queue.current = []
    useRewardStore.getState().reset()
  }, [])

  return (
    <div ref={root} className="pointer-events-none absolute inset-0 z-30">
      {reveal && (
        <RoundReveal last={reveal.event.last} seat={seat} names={names} step={reveal.step} onSkip={() => current.current?.finish()} />
      )}
    </div>
  )
}

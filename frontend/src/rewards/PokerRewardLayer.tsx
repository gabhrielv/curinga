import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { boom, chord, play, sample, thump } from '../audio/sfx'
import { SUITS, suitOf } from '../design/cards'
import { burstChaos } from '../design/effects'
import { prefersReducedMotion } from '../design/motion'
import type { LastHand, PokerView } from '../net/protocol'
import { countUp, flashClass, flyChips, pop, Timeline } from './effects'
import { potLines } from './handLines'
import {
  bannerPop, cardFan, cascade, celebrate, centerOf, CHIPS, confetti, COUNT_MS, fanSweep, flashScreen, heartbeat, heroFor, INTENSITY,
  ladderSpots, letterName, NAME_SIZE, ribbonName, rimFlare, ring, scoreFive, shakeEl, slams, sparks, stampName, stampOn, stampOver, valuePop, vignette,
} from './ladder'
import { detectPoker, type Banner, type PokerRewardEvent } from './pokerDetect'
import { signed } from './reveal'
import { useRewardStore } from './store'
import { callout, coins, feltFlash, type Point, quake, ripple, slam, sparks as goldSparks } from '../table/fx'

type HandEvent = Extract<PokerRewardEvent, { kind: 'hand' }>

const CARD_MS = 350
// Effects stay until the staging ends; finishing it (or "Pular") removes them.
const UNTIL_END = 60_000

/** The cards of my hand that pair up (a trips, two pairs), the wild card counting as one of them. */
function matching(last: LastHand, best: string[]): string[] {
  const wild = last.wild_index === null ? null : last.board[last.wild_index]
  const count = new Map<string, number>()
  for (const code of best) count.set(code[0]!, (count.get(code[0]!) ?? 0) + 1)
  const hits = best.filter((code) => (count.get(code[0]!) ?? 0) >= 2 || code === wild)
  return hits.length >= 2 ? hits : best.slice(0, 3)
}

/**
 * Crossing the desktop breakpoint draws another table, so the layer inside its stage unmounts and a
 * new one mounts in the same commit: the old one leaves its work here (the last view, the hand being
 * staged and the queue) and the new one stages that hand again on the table now shown. Unclaimed by
 * the end of the commit (the table went away), it is dropped and the store reset.
 */
let handoff: { view: PokerView | null; pending: PokerRewardEvent[] } | null = null

/**
 * The poker reward layer (spec F2 §7.2, DESIGN.md §6 and §10): it diffs each view against the
 * previous one, answers bets, folds and all-ins at once, and stages the end of every hand on the
 * table itself (the run-out, the cards turning on the seats, the winners lit), then plays my win's
 * rung of the ladder. Mount it inside the table's stage; a layout change hands its work on (above).
 */
export function PokerRewardLayer({ view, seat, names }: { view: PokerView; seat: number | null; names: string[] }) {
  const { t, i18n } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const nameHost = useRef<HTMLDivElement>(null)
  const valueHost = useRef<HTMLDivElement>(null)
  const prev = useRef<PokerView | null>(null)
  const queue = useRef<PokerRewardEvent[]>([])
  const current = useRef<{ timeline: Timeline; finish: () => void; event: PokerRewardEvent } | null>(null)
  // Instant effects (an all-in) never wait behind a staging; they have a timeline of their own.
  const instants = useRef(new Timeline())
  const [status, setStatus] = useState<string | null>(null)
  const [skippable, setSkippable] = useState(false)
  const format = (n: number) => new Intl.NumberFormat(i18n.language).format(n)
  const store = useRewardStore.getState

  // Where won chips land: the chip stack, or the balance itself when the stack is hidden (a phone).
  const target = () => {
    const stack = document.querySelector('[data-reward="stack"]')
    return stack && stack.getClientRects().length > 0 ? stack : document.querySelector('[data-reward="balance"]')
  }

  const nextHeld = () => {
    const next = queue.current.find((e): e is HandEvent => e.kind === 'hand' && e.delta !== 0)
    return next && !prefersReducedMotion() ? next.before : null
  }
  const bannerText = (banner: Banner) => banner.kind === 'doubled'
    ? t('rewards.doubled')
    : t('rewards.knockout', { names: banner.seats.map((s) => names[s] ?? `#${s + 1}`).join(', ') })

  const playHand = (tl: Timeline, event: HandEvent, finish: () => void) => {
    const reduced = prefersReducedMotion()
    const { last, rung, delta, before, rank, banner } = event
    const total = last.board.length
    const showdown = last.shown.length > 0
    const lines = [...potLines(t, last, names, format), ...(seat === null ? [] : [signed(delta, format)])]
    store().setReveal({ last, board: reduced ? total : event.dealt, flipped: reduced, results: reduced })
    if (reduced) {
      setStatus(lines.join('. '))
      store().setHeld(null)
      tl.at(2500, finish)
      return
    }
    setSkippable(true)
    let resultsAt: number
    if (event.runOut && showdown) {
      // An all-in: the hands turn up at once, then each missing card lands face down, rocks and turns,
      // to a heartbeat that quickens for the river (DESIGN.md §10, "All-in").
      tl.at(300, () => store().stepReveal({ flipped: true }))
      const oval = () => root.current?.closest('[data-reward="stage"]')?.querySelector('[data-reward="oval"]') ?? null
      let at = 900
      const riverAt = at + (total - event.dealt - 1) * (320 + 640 + 200)
      for (let index = event.dealt; index < total; index++) {
        const wait = index === total - 1 ? 1440 : 640
        tl.at(at, () => store().stepReveal({ pending: index }))
        tl.at(at + 320 + wait, () => { thump(); store().stepReveal({ board: index + 1, pending: null }) })
        at += 320 + wait + 200
      }
      tl.at(900, () => vignette(tl, at - 900 + 500))
      heartbeat(tl, oval(), 900, at - 200, (beat) => (beat >= riverAt ? 420 : 650))
      resultsAt = at + 300
    } else {
      const runOut = Math.max(0, total - event.dealt)
      for (let i = 1; i <= runOut; i++) tl.at(CARD_MS * i, () => store().stepReveal({ board: event.dealt + i }))
      const flipAt = CARD_MS * runOut + 300
      resultsAt = flipAt + (showdown ? 600 : 0)
      tl.at(flipAt, () => store().stepReveal({ flipped: true }))
    }
    tl.at(resultsAt, () => { store().stepReveal({ results: true }); setStatus(lines.join('. ')) })
    // The pots that went to others fly to their plates (mine plays the ladder below); the staging waits for them.
    const others = new Set(last.pots.flatMap((p) => p.winners).filter((w) => w !== seat)).size
    tl.at(resultsAt + 150, () => payOthers(tl, last))

    const balance = document.querySelector<HTMLElement>('[data-reward="balance-value"]')
    const stack = target()
    const release = () => store().setHeld(nextHeld())
    let end = resultsAt + 1600
    if (rung > 0) {
      // Everything is measured once the results are on the table.
      let t0 = resultsAt + 200
      const stage = () => root.current?.closest('[data-reward="stage"]') ?? null
      const table = () => root.current?.closest('[data-reward="table"]') ?? null
      // Around the board on a phone, above it and larger on the desktop (spec §6), measured when needed.
      const spots = () => {
        const board = stage()?.querySelector('[data-reward="board"]')?.getBoundingClientRect()
        const wide = table()?.getAttribute('data-layout') === 'wide'
        return board ? ladderSpots(board, wide)
          : { hero: { x: window.innerWidth / 2, y: window.innerHeight / 2 }, nameTop: 0, valueTop: 0, scale: 1, spacing: ladderSpots({ left: 0, right: 0, top: 0, bottom: 0 }, false).spacing }
      }
      const center = () => ({ ...spots().hero, w: 0, h: 0 })
      // Cards of the staged hand: the board, the plates and my felt; the live hand in my bar is the next one.
      const shown = () => [...(table()?.querySelectorAll('[data-card]') ?? [])].filter((el) => !el.closest('[data-place="bar"]'))
      const cards = (codes: string[]) => codes.map((code) => shown().find((el) => el.getAttribute('data-card') === code) ?? null).filter((el): el is Element => el !== null)
      const others = (codes: string[]) => shown().filter((el) => !codes.includes(el.getAttribute('data-card')!))
      const best = last.shown.find((s) => s.seat === seat)?.best ?? []
      const name = rank ? t(`poker.hands.${rank}`) : ''
      const hosts = () => ({ name: nameHost.current!, value: valueHost.current! })
      const place = () => {
        const r = root.current?.getBoundingClientRect()
        if (!r || !nameHost.current || !valueHost.current) return
        const s = spots()
        nameHost.current.style.top = `${s.nameTop - r.top}px`
        valueHost.current.style.top = `${s.valueTop - r.top}px`
      }
      tl.at(resultsAt + 150, place)
      if (rung >= 6) tl.at(t0, () => vignette(tl, 7400))
      const hero = heroFor(rank)
      if (hero === 'score') {
        tl.at(t0, () => {
          const end2 = scoreFive(tl, cards(best), others(best), 0)
          tl.at(end2, () => stampName(tl, hosts().name, name, NAME_SIZE[rung] || 44, rung, UNTIL_END))
        })
        t0 += 250 + 5 * 150 + 80 + 420
      } else if (hero === 'slams') {
        const heroes = matching(last, best)
        const blows = 250 + (heroes.length - 1) * 400 + 420
        tl.at(t0, () => {
          slams(tl, cards(heroes), others(heroes), center(), stage(), 0, UNTIL_END, spots().scale, spots().spacing)
          if (rung >= 4) tl.at(blows - 300, () => fanSweep(tl, center()))
          tl.at(blows, () => rung >= 4 ? letterName(tl, hosts().name, name, 50, stage(), UNTIL_END) : stampName(tl, hosts().name, name, 52, rung, UNTIL_END))
        })
        t0 += blows + (rung >= 4 ? name.length * 70 + 420 : 460)
      } else if (hero === 'cascade') {
        const glyph = rank === 'flush' ? SUITS[suitOf(best[0] ?? 'AS')].glyph : null
        const run = 250 + 4 * 110 + 340 + 150
        tl.at(t0, () => {
          cascade(tl, cards(best), others(best), center(), glyph, 0, UNTIL_END, spots().scale, spots().spacing)
          tl.at(run, () => letterName(tl, hosts().name, name, 54, stage(), UNTIL_END))
        })
        t0 += run + name.length * 70 + 420
      } else if (hero === 'fan') {
        const top = rung >= 6
        const spread = 250 + 4 * 90 + 420 + 220
        const nameDone = spread + (top ? 380 + name.length * 140 + 300 : 700)
        tl.at(t0, () => {
          cardFan(tl, cards(best), others(best), center(), stage(), top, 0, UNTIL_END, spots().scale, spots().spacing)
          tl.at(spread, () => ribbonName(tl, hosts().name, name, top, stage(), UNTIL_END))
          tl.at(nameDone - 200, () => { shakeEl(stage(), top ? 10 : 8, 560); flashScreen(tl, top ? 0.75 : 0.6) })
        })
        celebrate(tl, rung, t0 + nameDone - 100)
        t0 += nameDone
      }
      // The tail every win plays: the pot bursts into chips that fly to my balance, the amount jumps, the count rises.
      const tail = t0
      tl.at(tail, () => { const c = center(); ring(tl, c, 1.5); sparks(tl, c, 12, 56) })
      // The chips leave the pot's pile on the desktop table (it fades as they go), the board on a phone.
      tl.at(tail, () => {
        const pile = stage()?.querySelector<HTMLElement>('[data-reward="pile"]') ?? null
        // The fade holds until the staging ends; the same pile shows the next hand's pot.
        const fade = pile?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 500, delay: 200, fill: 'forwards' })
        if (fade) tl.onCancel(() => fade.cancel())
        flyChips(tl, pile ?? stage()?.querySelector('[data-reward="board"]') ?? null, stack, CHIPS[rung], 90)
      })
      tl.at(tail + 260, () => valuePop(tl, hosts().value, signed(delta, format), rung, UNTIL_END))
      countUp(tl, balance, {
        from: before, to: before + delta, ms: COUNT_MS[rung], intensity: INTENSITY[rung], delay: tail + 700, format,
        aura: rung >= 5 ? document.querySelector<HTMLElement>('[data-reward="aura"]') : null, done: release,
      })
      const counted = tail + 700 + COUNT_MS[rung]
      confetti(tl, rung, stack, counted)
      if (rung >= 5) tl.at(counted, chord)
      if (banner) tl.at(counted + 120, () => bannerPop(tl, hosts().value, bannerText(banner), stage(), UNTIL_END))
      end = counted + (banner ? 1500 : 1000)
    } else if (delta < 0) {
      tl.at(resultsAt, () => play('lose'))
      countUp(tl, balance, { from: before, to: before + delta, ms: 520, intensity: 0, delay: resultsAt + 300, format, done: release })
    } else {
      tl.at(0, release)
    }
    if (others > 0 && !reduced) end = Math.max(end, resultsAt + 150 + (others - 1) * 250 + 890 + 1400)
    tl.at(end, finish)
  }

  /**
   * The pots another seat won fly from the pile to its plate (spec §4.1): the plate lights up, two
   * rings and sparks, "+X" slams over it and "Ganhou X" stays a moment. Nothing under reduced motion.
   */
  const payOthers = (tl: Timeline, last: LastHand) => {
    if (prefersReducedMotion()) return
    const table = root.current?.closest('[data-reward="table"]')
    if (!table) return
    const won = new Map<number, number>()
    // What each took, as the engine paid it (odd chips included).
    for (const pot of last.pots) pot.winners.forEach((w, k) => won.set(w, (won.get(w) ?? 0) + (pot.shares[k] ?? 0)))
    won.delete(seat ?? -1)
    if (won.size === 0) return
    const potEl = table.querySelector('[data-reward="pot"]') ?? table.querySelector('[data-reward="board"]')
    const r = potEl?.getBoundingClientRect()
    const from: Point = r ? (r.width === 0 ? { x: r.left, y: r.top - 10 } : { x: r.left + r.width / 2, y: r.top + r.height / 2 }) : { x: 0, y: 0 }
    const pile = table.querySelector<HTMLElement>('[data-reward="pile"]')
    const fade = pile?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 400, delay: 300, fill: 'forwards' })
    if (fade) tl.onCancel(() => fade.cancel())
    const stage = root.current?.closest('[data-reward="stage"]')
    sample('handle')
    let i = 0
    for (const [w, amount] of won) {
      const plate = table.querySelector(`[data-seat="${w}"]`)
      if (!plate) continue
      const pr = plate.getBoundingClientRect()
      const to = { x: pr.left + pr.width / 2, y: pr.top + pr.height / 2 }
      const landed = coins(tl, from, to, 10, { arc: 90, ms: 620, stagger: 30, delay: i * 250, land: (k) => { if (k % 3 === 0) sample('lay', 0.55) } })
      tl.at(landed, () => {
        goldSparks(tl, { x: to.x, y: to.y - 10 }, 44, 1.6)
        ripple(tl, to, 3.6, true)
        ripple(tl, to, 6, true)
        feltFlash(tl, to, 1.4)
        slam(tl, { x: to.x, y: to.y - 92 }, `+${format(amount)}`, 50, 900)
        callout(tl, { x: to.x, y: to.y + 84 }, t('poker.said.won', { amount: format(amount) }), 'gold', 2600)
        chord()
        if (stage) quake(stage, 4, 300)
      })
      i += 1
    }
  }

  /** Going all in (DESIGN.md §10): my stack slides to the felt under a big stamp; another's plate gets a small one. */
  const allIn = (who: number) => {
    if (prefersReducedMotion()) return
    const tl = instants.current
    const stage = root.current?.closest('[data-reward="stage"]') ?? null
    const table = root.current?.closest('[data-reward="table"]') ?? document
    if (who === seat) {
      const oval = stage?.querySelector('[data-reward="oval"]') ?? null
      const at = oval ? centerOf(oval) : { x: window.innerWidth / 2, y: window.innerHeight / 2 }
      flyChips(tl, target(), table.querySelector('[data-reward="my-bet"]'), 14, 0)
      stampOver(tl, at, t('poker.allIn'), 64, 1500)
      rimFlare(oval)
      ring(tl, at, 4.6, 5)
      sparks(tl, at, 36, 170)
      shakeEl(stage, 8, 400)
      flashScreen(tl, 0.3)
      vignette(tl, 1300)
      boom()
      thump(1.6)
      return
    }
    const plate = table.querySelector(`[data-seat="${who}"]`)
    if (!plate) return
    const at = centerOf(plate)
    stampOn(tl, plate, t('poker.allIn'), 1300)
    ring(tl, at, 2.8, 3)
    sparks(tl, at, 22, 95)
    shakeEl(stage, 3, 220)
    thump(1.2)
    plate.querySelector('[data-reward="bet"]')?.animate?.([{ scale: '1' }, { scale: '1.25' }, { scale: '1' }], { duration: 260 })
    if (seat !== null && view.to_act === seat) {
      table.querySelector('[data-reward="call"]')?.animate?.([{ scale: '1' }, { scale: '1.08' }, { scale: '1' }], { duration: 420, iterations: 2 })
    }
  }

  /** Chips, folds and all-ins answer the table as it is now; they never wait behind a staging. */
  const instant = (event: PokerRewardEvent): boolean => {
    switch (event.kind) {
      case 'chips': case 'fold': break // the table's motion layer moves them, with their sounds
      case 'all_in': chord(); allIn(event.seat); break
      default: return false
    }
    store().markPlayed(event.kind)
    return true
  }

  const start = (event: PokerRewardEvent, tl: Timeline, finish: () => void) => {
    const stage = root.current?.closest('[data-reward="stage"]') ?? root.current
    switch (event.kind) {
      case 'hand': return playHand(tl, event, finish)
      case 'chips': case 'fold': case 'all_in': return tl.at(0, finish) // played by instant()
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
    store().setBusy(event !== undefined)
    if (!event) return
    const timeline = new Timeline()
    const finish = () => {
      if (current.current?.timeline !== timeline) return
      timeline.cancel()
      current.current = null
      if (event.kind === 'hand') {
        store().setReveal(null)
        setStatus(null)
        setSkippable(false)
        store().setHeld(nextHeld())
      }
      store().markPlayed(event.kind)
      next()
    }
    current.current = { timeline, finish, event }
    start(event, timeline, finish)
  }

  // Before the paint: a finished hand is staged in the same frame the view that ends it arrives, so
  // the next hand never flashes on the table first (and the table's motion goes straight into the staging).
  // A layer that unmounted in this same commit (a layout change) handed its work over: take it up
  // before the first view is read, so the new layer goes on from where the old one was.
  useLayoutEffect(() => {
    if (!handoff) return
    const { view: seen, pending } = handoff
    handoff = null
    prev.current = seen
    queue.current.push(...pending)
    next()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at mount
  }, [])

  useLayoutEffect(() => {
    const events = detectPoker(prev.current, view, seat)
    prev.current = view
    if (events.length === 0) return
    // Hold the old balance from the moment the new view lands, so the plaque never shows the result early.
    const hand = events.find((e): e is HandEvent => e.kind === 'hand')
    if (hand && hand.delta !== 0 && store().held === null && !prefersReducedMotion()) store().setHeld(hand.before)
    queue.current.push(...events.filter((event) => !instant(event)))
    next()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the queue reads the latest closures through refs
  }, [view, seat])

  // A layout cleanup: it runs before the next layer's layout effects in the same commit.
  useLayoutEffect(() => () => {
    instants.current.cancel()
    current.current?.timeline.cancel()
    handoff = { view: prev.current, pending: [...(current.current ? [current.current.event] : []), ...queue.current] }
    current.current = null
    queue.current = []
    queueMicrotask(() => {
      if (!handoff) return
      handoff = null
      useRewardStore.getState().reset()
    })
  }, [])

  return (
    // Clipped to the table: a pop that starts large, or a long ribbon, never widens the page (RF-5).
    <div ref={root} className="pointer-events-none absolute inset-0 z-30 overflow-hidden">
      {status && <p role="status" className="sr-only">{status}</p>}
      <div ref={nameHost} data-reward="name" className="absolute inset-x-0 h-16" />
      <div ref={valueHost} data-reward="value" className="absolute inset-x-0 h-20" />
      {skippable && (
        <button type="button" onClick={() => current.current?.finish()}
          className="pointer-events-auto absolute inset-0 flex cursor-pointer items-end justify-end p-3 text-xs font-semibold text-ivory-dim focus-visible:outline-offset-[-4px]">
          {t('rewards.skip')}
        </button>
      )}
    </div>
  )
}

/** The house at a game's table, in a run's fight: a seal in the corner, the pause under it, the strip at
 * each step and the cards it offers. A table gives it my account and draws what it hands back. */

import { type ReactNode, useEffect, useState } from 'react'
import type { ErrorInfo } from '../../net/errors'
import type { ActionPayload, Game, HouseView, RunView } from '../../net/protocol'
import { loadPause } from '../art'
import { ink } from '../desk/sounds'
import { useWords } from '../desk/words'
import '../desk/desk.css'
import type { HouseCards } from './cards'
import { Offer } from './Offer'
import { Pause, type Signed } from './Pause'
import './pause.css'
import { Strip } from './Strip'

/** What a table needs of the run its fight belongs to. */
export interface FightRun {
  view: RunView
  /** Out of the fight, which waits as it is. */
  onLeave: () => void
}

export interface HouseOpts {
  game: Game
  /** My account in the view the table has told, and in the last one the server sent. The same object
   * when the table is not behind; both undefined away from a run. */
  told: HouseView | undefined
  newest: HouseView | undefined
  run: FightRun | undefined
  cards: HouseCards
  /** The chaos cards I hold. */
  hand: readonly string[]
  onAction?: (action: ActionPayload) => void
  refused?: ErrorInfo | null
  /** A card of mine is open: Escape closes it first, and the offer waits. */
  reading?: boolean
  /** I may act, but have not seen my cards yet. */
  early?: boolean
  /** The fight is over: nothing more to ask, and the table shows its own way out. */
  ended?: boolean
}

export interface Housed {
  /** When I stopped the table (epoch ms), or null. */
  pausedAt: number | null
  /** For the table's corner. */
  seal: ReactNode
  /** Over the whole table. */
  over: ReactNode
}

type Sent = { kind: 'ask'; asked: number } | { kind: 'take'; index: number } | { kind: 'swap' }
interface Offered { house: HouseView; taken: number | null }

export function useHouse({ game, told, newest, run, cards, hand, onAction, refused = null, reading = false, early = false, ended = false }: HouseOpts): Housed {
  const { t, owed } = useWords()
  const [pausedAt, setPausedAt] = useState<number | null>(null)
  const [sent, setSent] = useState<Sent | null>(null)
  const [signed, setSigned] = useState<Signed | null>(null)
  const [strip, setStrip] = useState<{ was: HouseView | null; house: HouseView } | null>(null)
  const [offered, setOffered] = useState<Offered | null>(null)
  const [known, setKnown] = useState<{ told?: HouseView; newest?: HouseView; refused: ErrorInfo | null }>({ refused })

  if (known.told !== told || known.newest !== newest || known.refused !== refused) {
    setKnown({ told, newest, refused })
    if (known.newest !== newest) {
      // my ask is in: the slip writes it before the table goes on
      if (sent?.kind === 'ask' && known.newest && newest && newest.asked > sent.asked && pausedAt !== null) setSigned({ from: known.newest, to: newest })
      if (sent?.kind === 'take' && newest && !newest.offer.length) setOffered((was) => was && { ...was, taken: sent.index })
    }
    setSent(null)
    if (told && told !== known.told) {
      if (!known.told || told.steps > known.told.steps) setStrip({ was: known.told ?? null, house: told })
      if (told.offer.length) setOffered({ house: told, taken: null })
      else setOffered((was) => (was && was.taken === null ? null : was))
    }
  }

  const on = run !== undefined && newest !== undefined && !ended
  const creditor = run?.view.creditor
  useEffect(() => { if (creditor) void loadPause(creditor) }, [creditor])

  const offering = Boolean(newest?.offer.length)
  const canOpen = on && !offering && pausedAt === null
  const open = () => { ink('press'); setStrip(null); setPausedAt(Date.now()) }
  useEffect(() => {
    if (!canOpen || reading) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.repeat) return
      event.preventDefault()
      setStrip(null)
      setPausedAt(Date.now())
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [canOpen, reading])

  if (!run || !newest) return { pausedAt: null, seal: null, over: null }

  const send = (what: Sent, action: ActionPayload) => {
    if (sent || !onAction) return
    setSent(what)
    onAction(action)
  }
  const house = told ?? newest
  // the table is still telling what came before: it is not my turn on it yet
  const why = house !== newest || !onAction ? 'turn' : house.why_not === 'turn' && early ? 'early' : house.why_not
  return {
    pausedAt,
    seal: on && <button type="button" className="house-seal" aria-label={t('run.fight.seal')} style={canOpen || pausedAt !== null ? undefined : { visibility: 'hidden' }} onClick={open} />,
    over: (
      <>
        <p className="sr-only" role="status" aria-label={t('run.fight.strip.name')}>
          {strip?.was && t('run.fight.strip.said', { n: strip.house.steps, debt: owed(strip.house.debt) })}
        </p>
        {strip && <Strip key={strip.house.steps} was={strip.was} house={strip.house} onGone={() => setStrip(null)} />}
        {offered && (
          <Offer key={offered.house.offer.map((card) => card.card_id).join()} house={offered.house} taken={offered.taken} cards={cards} hidden={reading} sent={sent !== null}
            onTake={(index) => send({ kind: 'take', index }, { kind: 'take_card', index })} onSwap={() => send({ kind: 'swap' }, { kind: 'swap_cards' })}
            onGone={() => setOffered(null)} />
        )}
        {pausedAt !== null && (
          <Pause game={game} house={signed?.from ?? house} signed={signed} why={signed ? null : why} sent={sent !== null} run={run.view} cards={cards} hand={hand}
            onAsk={(pay) => send({ kind: 'ask', asked: newest.asked }, { kind: 'ask_card', pay })}
            onClose={() => { setPausedAt(null); setSigned(null) }} onLeave={run.onLeave} />
        )}
      </>
    ),
  }
}

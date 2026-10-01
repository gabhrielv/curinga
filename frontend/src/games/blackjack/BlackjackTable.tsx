import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../audio/sfx'
import { BalancePlaque } from '../../design/BalancePlaque'
import { BevelButton } from '../../design/BevelButton'
import { cx } from '../../design/cx'
import { DecoFan } from '../../design/DecoFan'
import { burstChaos } from '../../design/effects'
import { CONTROL } from '../../design/fields'
import { PlayingCard } from '../../design/PlayingCard'
import type { ActionPayload, BlackjackActionKind, BlackjackView, SeatView } from '../../net/protocol'
import { ChaosCartouche } from './ChaosCartouche'

const ACTION_KEYS: Partial<Record<BlackjackActionKind, string>> = {
  hit: 'blackjack.hit', stand: 'blackjack.stand', double: 'blackjack.double', split: 'blackjack.split',
  use_insurance: 'blackjack.useInsurance', accept_bust: 'blackjack.acceptBust',
}
const ACTION_ORDER: BlackjackActionKind[] = ['hit', 'stand', 'double', 'split', 'use_insurance', 'accept_bust']

export interface BlackjackTableProps {
  view: BlackjackView
  names: string[]
  onAction?: (action: ActionPayload) => void // omitted = read-only (spectator/replay)
  deadlines?: Record<string, number> // seat -> epoch ms
  held?: number | null // the balance shown while a reward plays (the reward layer counts it up)
}

function useSecondsLeft(deadline: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (deadline === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [deadline])
  return deadline === undefined ? null : Math.max(0, Math.ceil((deadline - now) / 1000))
}

function Countdown({ deadline }: { deadline: number | undefined }) {
  const seconds = useSecondsLeft(deadline)
  if (seconds === null) return null
  return (
    <span role="timer" aria-label={`${seconds}s`}
      className={cx('ml-2 inline-block rounded-full border px-2.5 font-body text-sm font-bold tabular-nums', seconds <= 5 ? 'border-danger text-danger' : 'border-gold text-gold-light')}>
      {seconds}s
    </span>
  )
}

function SeatBox({ seat, name, isTurn, isYou, target }: {
  seat: SeatView; name: string; isTurn: boolean; isYou: boolean; target: number
}) {
  const { t } = useTranslation()
  return (
    <section aria-label={name} className={cx('rounded-xl border bg-felt-edge/75 p-2',
      isTurn ? 'border-gold-light shadow-[inset_0_0_0_1px_var(--color-gold-light)]' : 'border-gold/30', seat.eliminated && 'opacity-40')}>
      <header className="flex items-center justify-between gap-2 text-sm font-bold">
        <span className="min-w-0 truncate">{isYou ? `${name} (${t('common.you')})` : name}</span>
        <span className="shrink-0 text-gold-light tabular-nums">{t('room.chips', { count: seat.chips })}</span>
      </header>
      {seat.eliminated && <p className="text-xs text-danger">{t('blackjack.eliminated')}</p>}
      {seat.bet !== null && seat.hands.length === 0 && <p className="text-xs">{t('blackjack.bet')}: {seat.bet}</p>}
      <div className="mt-1 flex flex-wrap gap-3">
        {seat.hands.map((hand, i) => (
          <div key={i} className="flex flex-col gap-1">
            <div className="flex -space-x-6">
              {hand.cards.map((card, j) => <PlayingCard key={`${card}-${j}`} card={card} size="sm" cursed={hand.cursed && j === hand.cards.length - 1} />)}
            </div>
            <span className="text-xs">
              {hand.total}{hand.soft ? '*' : ''} · {hand.bet}
              {hand.busted && ` · ${t('blackjack.bust')}`}
              {hand.cards.length === 2 && hand.total === target && !hand.busted && ` · ${t('blackjack.natural')}`}
              {hand.cursed && ` · ${t('blackjack.cursed')}`}
            </span>
          </div>
        ))}
      </div>
      {seat.insurance_uses > 0 && <p className="text-xs text-chaos-mint">{t('blackjack.insurance', { count: seat.insurance_uses })}</p>}
      {/* Only the size of someone else's chaos hand is public (decision 3). */}
      {!isYou && seat.chaos_hand_size > 0 && (
        <p className="text-xs text-chaos-mint">{t('blackjack.chaosCards', { count: seat.chaos_hand_size })}</p>
      )}
    </section>
  )
}

function BetControl({ min, max, onBet }: { min: number; max: number; onBet: (amount: number) => void }) {
  const { t } = useTranslation()
  const [amount, setAmount] = useState(min)
  const clamp = (value: number) => Math.max(min, Math.min(max, value))
  return (
    <div className="flex flex-wrap items-center gap-2">
      {[min, clamp(50), clamp(100), max].filter((v, i, a) => a.indexOf(v) === i).map((value) => (
        <BevelButton key={value} size="sm" variant={value === amount ? 'primary' : 'secondary'} aria-pressed={value === amount}
          onClick={() => setAmount(value)}>
          {value}
        </BevelButton>
      ))}
      <input aria-label={t('blackjack.bet')} type="range" min={min} max={max} step={10} value={amount}
        onChange={(e) => setAmount(clamp(Number(e.target.value)))} className={`min-w-32 flex-1 ${CONTROL}`} />
      <BevelButton onClick={() => { play('chips'); onBet(amount) }}>{t('blackjack.bet')} {amount}</BevelButton>
    </div>
  )
}

export function BlackjackTable({ view, names, onAction, deadlines = {}, held = null }: BlackjackTableProps) {
  const { t } = useTranslation()
  const you = view.you
  const mySeat = you ? view.seats[you.seat] : undefined
  const legal = new Set(you?.legal ?? [])
  const announced = view.events.pending.map((e) => e.id).join()
  const lastAnnounced = useRef(announced)

  useEffect(() => {
    if (announced && announced !== lastAnnounced.current) {
      play('chaos')
      burstChaos()
    }
    lastAnnounced.current = announced
  }, [announced])

  // One soft "card" tick whenever new cards land on the table (deal, hit, dealer draws).
  const cardsOnTable = view.dealer.cards.length + view.dealer.hidden
    + view.seats.reduce((sum, seat) => sum + seat.hands.reduce((n, hand) => n + hand.cards.length, 0), 0)
  const lastCards = useRef(cardsOnTable)
  useEffect(() => {
    if (cardsOnTable > lastCards.current) play('card')
    lastCards.current = cardsOnTable
  }, [cardsOnTable])

  const turnName = view.turn ? names[view.turn.seat] ?? '?' : null
  const dealerCards = [...view.dealer.cards, ...Array<null>(view.dealer.hidden).fill(null)]
  const send = (action: ActionPayload) => {
    play('click')
    onAction?.(action)
  }

  return (
    <div className="flex flex-col gap-3">
      <div data-reward="stage"
        className="relative flex flex-col gap-3 overflow-hidden rounded-[28px] border border-gold bg-[radial-gradient(90%_70%_at_50%_0%,var(--color-felt),var(--color-felt-edge)_80%)] p-3 shadow-[inset_0_0_0_4px_var(--color-felt-edge),inset_0_0_0_5px_rgb(212_175_55/0.3)] sm:p-5">
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 px-1 text-xs font-semibold sm:flex sm:justify-between sm:text-sm">
          <span>{t('blackjack.round', { round: view.round, total: view.total_rounds })}</span>
          <span className={cx('text-right', view.target !== 21 && 'text-chaos-mint')}>{t('blackjack.target', { target: view.target })}</span>
          <span className="text-ivory-dim">{t('blackjack.dealerStands', { n: view.dealer_threshold })}</span>
          <span className="text-right text-ivory-dim">{t('blackjack.shoe', { count: view.shoe_remaining })}</span>
        </div>

        <ChaosCartouche active={view.events.active} pending={view.events.pending} names={names} />
        {view.draft.stake && (
          <p className="self-center rounded-full border border-chaos-mint bg-chaos-ink px-4 py-1 text-center text-xs font-semibold text-chaos-text">
            {t('blackjack.draftStake')}: <b className="text-chaos-mint">{t(`events.${view.draft.stake}.name`)}</b>
          </p>
        )}

        <section aria-label={t('blackjack.dealer')} className="relative isolate flex min-h-40 flex-col items-center justify-end gap-2 pt-6">
          <DecoFan />
          <div className="relative flex -space-x-4">
            {dealerCards.map((card, i) => <PlayingCard key={i} card={card} />)}
          </div>
          <h2 className="relative font-display text-ivory">{t('blackjack.dealer')} {view.dealer.total !== null && `· ${view.dealer.total}`}</h2>
        </section>

        <p aria-live="polite" className="min-h-6 text-center font-display text-gold-light">
          {view.turn && you && view.turn.seat === you.seat ? t('blackjack.yourTurn') : turnName ? t('blackjack.waitingFor', { name: turnName }) : ''}
          <Countdown deadline={you ? deadlines[String(you.seat)] : view.turn ? deadlines[String(view.turn.seat)] : undefined} />
        </p>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {view.seats.map((seat) => (
            <SeatBox key={seat.seat} seat={seat} name={names[seat.seat] ?? `#${seat.seat + 1}`} target={view.target}
              isTurn={view.turn?.seat === seat.seat} isYou={you?.seat === seat.seat} />
          ))}
        </div>
      </div>

      {you && onAction && (
        // Sticks above the room's gold frame (DESIGN.md §5), not over it. The balance rides with it,
        // so the reward layer always has it on screen.
        <div className="sticky bottom-5 z-10 flex flex-col gap-3 rounded-2xl border border-gold/45 bg-room p-3 sm:bottom-7 sm:flex-row sm:items-center">
          {mySeat && (
            <div className="-mb-1 flex justify-end sm:order-last sm:mb-0">
              <BalancePlaque value={mySeat.chips} held={held} />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {legal.has('bet') && <BetControl min={you.bet_limits.min} max={you.bet_limits.max} onBet={(amount) => send({ kind: 'bet', amount })} />}
            <div className="flex flex-wrap gap-2">
              {ACTION_ORDER.filter((kind) => legal.has(kind)).map((kind) => (
                <BevelButton key={kind} className="flex-1" variant={kind === 'hit' ? 'primary' : kind === 'accept_bust' ? 'danger' : 'secondary'}
                  onClick={() => send({ kind })}>
                  {t(ACTION_KEYS[kind]!)}
                </BevelButton>
              ))}
            </div>
            {you.chaos_hand.length > 0 && (
              <div>
                <h3 className="text-sm font-bold">
                  {legal.has('discard_card') ? t('blackjack.discardTitle') : t('blackjack.chaosHand')}
                </h3>
                <ul className="mt-1 flex flex-wrap gap-2">
                  {you.chaos_hand.map((card, index) => {
                    const canPlay = legal.has('play_card') && you.playable_cards.includes(index)
                    const canDiscard = legal.has('discard_card') && index < you.chaos_hand.length - 1
                    return (
                      <li key={`${card}-${index}`} className="flex items-center gap-2 rounded-lg border border-chaos-mint bg-chaos-ink px-2 py-1">
                        <span className="text-sm font-semibold text-chaos-text">{t(`events.${card}.name`)}</span>
                        {canPlay && <BevelButton size="sm" onClick={() => send({ kind: 'play_card', index })}>{t('blackjack.playCard')}</BevelButton>}
                        {canDiscard && <BevelButton size="sm" variant="danger" onClick={() => send({ kind: 'discard_card', index })}>{t('blackjack.discard')}</BevelButton>}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

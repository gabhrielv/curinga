import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../audio/sfx'
import { BevelButton } from '../../design/BevelButton'
import { cx } from '../../design/cx'
import { burstChaos } from '../../design/effects'
import { PlayingCard } from '../../design/PlayingCard'
import type { ActionPayload, BlackjackActionKind, BlackjackView, SeatView } from '../../net/protocol'
import { ChaosBanner } from './ChaosBanner'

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
      className={cx('ml-2 rounded-full border-2 px-2 font-display text-sm tabular-nums', seconds <= 5 ? 'border-danger text-danger' : 'border-gold text-gold-light')}>
      ⏱ {seconds}s
    </span>
  )
}

function SeatBox({ seat, name, isTurn, isYou, target }: {
  seat: SeatView; name: string; isTurn: boolean; isYou: boolean; target: number
}) {
  const { t } = useTranslation()
  return (
    <section aria-label={name} className={cx('rounded-xl border-2 bg-felt-edge/80 p-2',
      isTurn ? 'border-gold' : 'border-black/50', seat.eliminated && 'opacity-40')}>
      <header className="flex items-center justify-between gap-2 text-sm">
        <span className="min-w-0 truncate font-display">{isYou ? `${name} (${t('common.you')})` : name}</span>
        <span className="shrink-0 font-display text-gold-light tabular-nums">{t('room.chips', { count: seat.chips })}</span>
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
        <BevelButton key={value} size="sm" variant={value === amount ? 'primary' : 'secondary'} onClick={() => setAmount(value)}>
          {value}
        </BevelButton>
      ))}
      <input aria-label={t('blackjack.bet')} type="range" min={min} max={max} step={10} value={amount}
        onChange={(e) => setAmount(clamp(Number(e.target.value)))} className="min-w-32 flex-1" />
      <BevelButton onClick={() => { play('chips'); onBet(amount) }}>{t('blackjack.bet')} {amount}</BevelButton>
    </div>
  )
}

export function BlackjackTable({ view, names, onAction, deadlines = {} }: BlackjackTableProps) {
  const { t } = useTranslation()
  const you = view.you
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
      <div className="flex flex-wrap items-center justify-between gap-2 font-display text-sm">
        <span>{t('blackjack.round', { round: view.round, total: view.total_rounds })}</span>
        <span className={cx(view.target !== 21 && 'text-chaos-mint')}>{t('blackjack.target', { target: view.target })}</span>
        <span className="text-ivory-dim">{t('blackjack.dealerStands', { n: view.dealer_threshold })}</span>
        <span className="text-ivory-dim">{t('blackjack.shoe', { count: view.shoe_remaining })}</span>
      </div>

      <ChaosBanner active={view.events.active} pending={view.events.pending} names={names} />
      {view.draft.stake && (
        <p className="rounded-lg border-2 border-chaos-mint px-3 py-1 text-sm">
          🎴 {t('blackjack.draftStake')}: <strong>{t(`events.${view.draft.stake}.name`)}</strong>
        </p>
      )}

      <section aria-label={t('blackjack.dealer')} className="rounded-2xl border-4 border-black bg-felt p-3 shadow-hard">
        <h2 className="font-display">{t('blackjack.dealer')} {view.dealer.total !== null && `· ${view.dealer.total}`}</h2>
        <div className="mt-2 flex -space-x-4">
          {dealerCards.map((card, i) => <PlayingCard key={i} card={card} />)}
        </div>
      </section>

      <p aria-live="polite" className="font-display text-gold-light-light">
        {view.turn && you && view.turn.seat === you.seat ? t('blackjack.yourTurn') : turnName ? t('blackjack.waitingFor', { name: turnName }) : ''}
        <Countdown deadline={you ? deadlines[String(you.seat)] : view.turn ? deadlines[String(view.turn.seat)] : undefined} />
      </p>

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {view.seats.map((seat) => (
          <SeatBox key={seat.seat} seat={seat} name={names[seat.seat] ?? `#${seat.seat + 1}`} target={view.target}
            isTurn={view.turn?.seat === seat.seat} isYou={you?.seat === seat.seat} />
        ))}
      </div>

      {you && onAction && (
        <div className="sticky bottom-0 flex flex-col gap-3 rounded-t-2xl border-t-4 border-black bg-room/95 p-3">
          {legal.has('bet') && <BetControl min={you.bet_limits.min} max={you.bet_limits.max} onBet={(amount) => send({ kind: 'bet', amount })} />}
          <div className="flex flex-wrap gap-2">
            {ACTION_ORDER.filter((kind) => legal.has(kind)).map((kind) => (
              <BevelButton key={kind} variant={kind === 'hit' ? 'primary' : kind === 'accept_bust' ? 'danger' : 'secondary'}
                onClick={() => send({ kind })}>
                {t(ACTION_KEYS[kind]!)}
              </BevelButton>
            ))}
          </div>
          {you.chaos_hand.length > 0 && (
            <div>
              <h3 className="font-display text-sm">
                {legal.has('discard_card') ? t('blackjack.discardTitle') : t('blackjack.chaosHand')}
              </h3>
              <ul className="mt-1 flex flex-wrap gap-2">
                {you.chaos_hand.map((card, index) => {
                  const canPlay = legal.has('play_card') && you.playable_cards.includes(index)
                  const canDiscard = legal.has('discard_card') && index < you.chaos_hand.length - 1
                  return (
                    <li key={`${card}-${index}`} className="flex items-center gap-2 rounded-lg border-2 border-chaos-mint bg-chaos-uv/30 px-2 py-1">
                      <span className="text-sm">{t(`events.${card}.name`)}</span>
                      {canPlay && <BevelButton size="sm" onClick={() => send({ kind: 'play_card', index })}>{t('blackjack.playCard')}</BevelButton>}
                      {canDiscard && <BevelButton size="sm" variant="danger" onClick={() => send({ kind: 'discard_card', index })}>{t('blackjack.discard')}</BevelButton>}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

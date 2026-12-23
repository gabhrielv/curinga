import { type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { play } from '../../audio/sfx'
import { BalancePlaque } from '../../design/BalancePlaque'
import { BevelButton } from '../../design/BevelButton'
import { cx } from '../../design/cx'
import { DecoFan } from '../../design/DecoFan'
import { Countdown } from '../../design/Countdown'
import { CONTROL } from '../../design/fields'
import { JOKER_CODE, PlayingCard } from '../../design/PlayingCard'
import type { ActionPayload, BlackjackActionKind, BlackjackView, HandView, SeatView } from '../../net/protocol'
import { RewardLayer } from '../../rewards/RewardLayer'
import { useRewardStore } from '../../rewards/store'
import { ChaosCartouche } from './ChaosCartouche'
import { ChaosHand } from './ChaosHand'
import { RoundPlays } from './RoundPlays'
import { EVENT } from './scene/model'
import { baseId } from './scene/why'

const ACTION_KEYS: Partial<Record<BlackjackActionKind, string>> = {
  hit: 'blackjack.hit', stand: 'blackjack.stand', double: 'blackjack.double', split: 'blackjack.split',
  surrender: 'blackjack.surrender', use_insurance: 'blackjack.useInsurance', accept_bust: 'blackjack.acceptBust',
}
const ACTION_ORDER: BlackjackActionKind[] = ['hit', 'stand', 'double', 'split', 'surrender', 'use_insurance', 'accept_bust']

/** What each card of a hand shows: the Curinga's joker with what it counts (`joker_values`, in order). */
function handCards(hand: HandView): { card: string; joker: number | undefined }[] {
  let j = 0
  return hand.cards.map((card) => ({ card, joker: card === JOKER_CODE ? (hand.joker_values[j++] ?? 11) : undefined }))
}

export interface BlackjackTableProps {
  view: BlackjackView
  names: string[]
  onAction?: (action: ActionPayload) => void // omitted = read-only (the match is over)
  deadlines?: Record<string, number> // seat -> epoch ms
  held?: number | null // overrides the balance the reward layer holds (tests)
  rewards?: boolean // stage outcomes, wins and sounds (the room's table); off, the table is bare
  /** Controls for the table's header (the pause), right of its numbers. */
  toolbar?: ReactNode
}

function SeatBox({ seat, name, isTurn, isYou, natural }: {
  /** `natural`: what two cards must count to be a blackjack (null: a Limite móvel took it away). */
  seat: SeatView; name: string; isTurn: boolean; isYou: boolean; natural: number | null
}) {
  const { t } = useTranslation()
  return (
    <section aria-label={name} data-reward={isYou ? 'my-seat' : undefined} className={cx('rounded-xl border bg-felt-edge/75 p-2',
      isTurn ? 'border-gold-light shadow-[inset_0_0_0_1px_var(--color-gold-light)]' : 'border-gold/30', seat.eliminated && 'opacity-40')}>
      <header className="flex items-center justify-between gap-2 text-sm font-bold">
        <span className="min-w-0 truncate">{isYou ? `${name} (${t('common.you')})` : name}</span>
        <span className="shrink-0 text-gold-light tabular-nums">{t('room.chips', { count: seat.chips })}</span>
      </header>
      {seat.eliminated && <p className="text-xs text-danger">{t('blackjack.eliminated')}</p>}
      {seat.bet !== null && seat.hands.length === 0 && <p className="text-xs">{t('blackjack.bet')}: {seat.bet}</p>}
      <div className="mt-1 flex flex-wrap gap-3">
        {seat.hands.map((hand, i) => (
          <div key={i} role="group" aria-label={t('blackjack.table.hand', { n: i + 1 })} className="flex flex-col gap-1">
            <div className="flex -space-x-6">
              {handCards(hand).map(({ card, joker }, j) => (
                <PlayingCard key={`${card}-${j}`} card={card} size="sm" cursed={hand.cursed_at === j} {...(joker === undefined ? {} : { jokerValue: joker })} />
              ))}
            </div>
            <span className="text-xs">
              {hand.total}{hand.soft ? '*' : ''} · {hand.bet}
              {hand.busted && ` · ${t('blackjack.bust')}`}
              {hand.cards.length === 2 && hand.total === natural && !hand.busted && !hand.surrendered && ` · ${t('blackjack.natural')}`}
              {hand.surrendered && ` · ${t('rewards.outcome.surrender')}`}
              {hand.five_card && ` · ${t('rewards.outcome.five_card')}`}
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

export function BlackjackTable({ view, names, onAction, deadlines = {}, held = null, rewards = false, toolbar = null }: BlackjackTableProps) {
  const { t } = useTranslation()
  const you = view.you
  const mySeat = you ? view.seats[you.seat] : undefined
  const legal = new Set(you?.legal ?? [])
  const heldByRewards = useRewardStore((s) => s.held)

  // the own-turn rules: a card busted my hand, and the Seguro I hold may take it back
  const saver = view.plays && legal.has('accept_bust') ? you!.playable_cards.find((i) => baseId(you!.chaos_hand[i] ?? '') === EVENT.insurance) : undefined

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
          {toolbar && <span className="col-span-2 justify-self-end sm:col-span-1">{toolbar}</span>}
        </div>

        <ChaosCartouche active={view.events.active} pending={view.events.pending} names={names} me={view.plays ? you?.seat ?? null : undefined} />
        <RoundPlays view={view} names={names} />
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
          {/* Carta virada for my eyes only: the view shows me the hole card; the others still see its back */}
          {view.dealer.hole_shown === 'you' && view.dealer.cards.length >= 2 && (
            <p className="relative text-xs font-semibold text-chaos-mint">{t('blackjack.table.event.face_up.shortMine')}</p>
          )}
        </section>

        <p aria-live="polite" className="min-h-6 text-center font-display text-gold-light">
          {view.turn && you && view.turn.seat === you.seat ? t('blackjack.yourTurn') : turnName ? t('blackjack.waitingFor', { name: turnName }) : ''}
          <Countdown className="ml-2" deadline={you ? deadlines[String(you.seat)] : view.turn ? deadlines[String(view.turn.seat)] : undefined} />
        </p>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {view.seats.map((seat) => (
            <SeatBox key={seat.seat} seat={seat} name={names[seat.seat] ?? `#${seat.seat + 1}`} natural={view.plays && view.target !== 21 ? null : view.target}
              isTurn={view.turn?.seat === seat.seat} isYou={you?.seat === seat.seat} />
          ))}
        </div>
        {rewards && <RewardLayer view={view} seat={you?.seat ?? null} names={names} />}
      </div>

      {you && onAction && (
        // Sticks above the room's gold frame (DESIGN.md §5), not over it. The balance rides with it,
        // so the reward layer always has it on screen.
        <div className="sticky bottom-5 z-10 flex flex-col gap-3 rounded-2xl border border-gold/45 bg-room p-3 sm:bottom-7 sm:flex-row sm:items-center">
          {mySeat && (
            <div className="-mb-1 flex justify-end sm:order-last sm:mb-0">
              <BalancePlaque value={mySeat.chips} held={held ?? heldByRewards} />
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-3">
            {legal.has('bet') && <BetControl min={you.bet_limits.min} max={you.bet_limits.max} onBet={(amount) => send({ kind: 'bet', amount })} />}
            <div className="flex flex-wrap gap-2">
              {saver !== undefined && (
                <BevelButton className="flex-1" onClick={() => send({ kind: 'play_card', index: saver })}>{t('blackjack.useInsurance')}</BevelButton>
              )}
              {ACTION_ORDER.filter((kind) => legal.has(kind)).map((kind) => (
                <BevelButton key={kind} className="flex-1" variant={kind === 'hit' ? 'primary' : kind === 'accept_bust' ? 'danger' : 'secondary'}
                  onClick={() => send({ kind })}>
                  {t(ACTION_KEYS[kind]!)}
                </BevelButton>
              ))}
            </div>
            {you.chaos_hand.length > 0 && (view.plays ? <ChaosHand view={view} send={send} /> : (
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
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

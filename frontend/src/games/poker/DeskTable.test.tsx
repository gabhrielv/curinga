import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LastHand } from '../../net/protocol'
import { DESKTOP } from '../../design/useMedia'
import { useRewardStore } from '../../rewards/store'
import { pokerSeat, pokerView, served } from './fixtures'
import { PokerTable } from './PokerTable'

const NAMES = ['ana', 'A Rocha', 'bia']
const desktop = () => vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === DESKTOP, addEventListener: () => {}, removeEventListener: () => {} })))
const keys = () => [...document.querySelectorAll('[data-card-key]')].map((el) => el.getAttribute('data-card-key'))

describe('PokerTable on the desktop (layout A)', () => {
  beforeEach(desktop)
  afterEach(() => {
    vi.unstubAllGlobals()
    useRewardStore.getState().reset()
  })

  it('lays the bets on the felt as stacks, not as pills on the plates', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    expect(document.querySelector('[data-layout="wide"]')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'A Rocha' })).queryByText('80')).toBeNull()
    const stack = document.querySelector('[data-bet-key="1"]')!
    expect(stack).toHaveAttribute('data-amount', '80')
    // Valor chips that add up to the bet, and the pot as a pile that adds up to what is in the middle.
    const worth = (el: Element) => [...el.querySelectorAll('[data-chip]')].reduce((s, c) => s + Number(c.getAttribute('data-value')), 0)
    expect(worth(stack)).toBe(80)
    expect(worth(document.querySelector('[data-reward="pile"]')!)).toBe(240 - pokerView().seats.reduce((s, x) => s + x.bet, 0))
    expect(stack).toHaveTextContent('80')
    expect(screen.getByText('Pote 240')).toBeInTheDocument()
    expect(document.querySelector('[data-reward="deck"]')).toBeInTheDocument()
    expect(document.querySelector('[data-reward="dealer"]')).toBeInTheDocument()
  })

  it('puts my cards and my hand on the felt and every action on one bar, a raise in one tap', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(mine.getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument()
    expect(mine.getByTestId('hand-name')).toHaveTextContent('Par')
    expect(mine.getByText('Sua vez')).toBeInTheDocument()
    expect(mine.getByRole('button', { name: 'Pagar 80' })).toBeInTheDocument()
    expect(mine.getByRole('button', { name: 'Aumentar para 160' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Aumentar' })).toBeNull() // no two-tap sizing on the desktop
    expect(screen.queryByRole('region', { name: 'ana' })).toBeNull() // no plate of my own
  })

  it('asks which board card is my wild beside my cards on the felt', async () => {
    const onAction = vi.fn()
    const you = {
      ...pokerView().you!, legal: ['fold' as const, 'call' as const, 'play_card' as const],
      chaos_hand: ['poker.wild_card'], needs: [{ card: ['KS', '7D', 'QH'] }], playable_cards: [0],
    }
    render(<PokerTable view={pokerView({ you })} names={NAMES} onAction={onAction} />)
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    await userEvent.click(mine.getByRole('button', { name: 'Jogar' }))
    await userEvent.click(mine.getByRole('button', { name: '7 de ouros vira o seu curinga' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, card: '7D' })
  })

  it('names every card spot for the motion layer, with the hand in the key', () => {
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    expect(keys()).toEqual(expect.arrayContaining(['12:board-0', '12:board-2', '12:me-0', '12:me-1', '12:seat-1-0', '12:seat-1-1']))
  })

  it('stages a finished hand on the felt and keeps the live hand in the bar', () => {
    const last: LastHand = {
      hand: 11, board: ['KS', '7D', 'QH', '2C', '9S'], inverted: false,
      shown: [{ seat: 0, cards: ['QC', 'QD'], rank: 'three_of_a_kind', best: ['QC', 'QD', 'QH', 'KS', '9S'], wild: null, wild_as: null }],
      pots: [{ amount: 600, winners: [0], eligible: [0, 1], shares: [600] }], deltas: [300, -300, 0], eliminated: [],
    }
    useRewardStore.getState().setReveal({ last, board: 5, flipped: true, results: false })
    render(<PokerTable view={pokerView()} names={NAMES} onAction={() => {}} />)
    expect(keys()).toEqual(expect.arrayContaining(['11:me-0', '11:board-4', '12:me-0']))
    const mine = within(screen.getByRole('region', { name: 'Seu lugar' }))
    expect(mine.getByRole('img', { name: 'dama de paus' })).toBeInTheDocument() // the staged hand, on the felt
    expect(mine.getByRole('img', { name: 'ás de espadas' })).toBeInTheDocument() // the live one, in the bar
    expect(mine.getByTestId('hand-name')).toHaveTextContent('Par')
    expect(document.querySelector('[data-bet-key]')).toBeNull() // no bets of the next hand during the staging
    expect(screen.getByText('Pote 600')).toBeInTheDocument()
  })

  it('fans my three hole cards on the felt around the middle one', () => {
    render(<PokerTable view={served('three_cards_mine', '1:play_card:poker.three_cards')} names={NAMES} onAction={() => {}} />) // me: seat 1
    const felt = document.querySelector('[data-reward="my-seat"][data-place="felt"]')!
    const tilts = [...felt.querySelectorAll('[data-card-key]')].map((card) => card.parentElement!.className)
    expect(tilts).toHaveLength(3)
    expect(tilts[0]).toMatch(/-rotate-6/)
    expect(tilts[1]).not.toMatch(/rotate/)
    expect(tilts[2]).toMatch(/(^|\s)rotate-6/)
  })

  it('fans my three live cards in the bar while a finished hand is staged on the felt', () => {
    useRewardStore.getState().setReveal({ last: served('showdown_two_wilds').last_hand!, board: 5, flipped: true, results: false })
    render(<PokerTable view={served('three_cards_mine', '1:play_card:poker.three_cards')} names={NAMES} onAction={() => {}} />) // me: seat 1
    const bar = document.querySelector('[data-reward="my-seat"][data-place="bar"]')!
    const tilts = [...bar.querySelectorAll('[data-card-key]')].map((card) => card.parentElement!.className)
    expect(tilts).toHaveLength(3)
    expect(tilts[0]).toMatch(/-rotate-6/)
    expect(tilts[1]).not.toMatch(/rotate/)
    expect(tilts[2]).toMatch(/(^|\s)rotate-/)
  })

  it('tells me beside my cards who spied on me', () => {
    render(<PokerTable view={served('spy_multiway_target', '1:play_card:poker.spy_card')} names={NAMES} onAction={() => {}} />) // me: seat 2
    expect(screen.getByRole('region', { name: 'Seu lugar' })).toHaveTextContent('A Rocha espiou você')
    expect(screen.getByRole('region', { name: 'A Rocha' })).not.toHaveTextContent('espiou')
  })

  it('marks each seat’s wild on the felt board with its owner, mine as "seu curinga"', () => {
    render(<PokerTable view={served('wild_preflop_mine')} names={NAMES} onAction={() => {}} />) // me: seat 1 on QC; seat 2 on 5H
    const board = within(screen.getByRole('group', { name: 'Mesa' }))
    expect(board.getByRole('img', { name: 'dama de paus, curinga' }).closest('[data-board-card]')).toHaveTextContent('seu curinga')
    expect(board.getByRole('img', { name: '5 de copas, curinga' }).closest('[data-board-card]')).toHaveTextContent('bia')
  })

  it('gives a spectator a plate for every seat, the bottom one included', () => {
    render(<PokerTable view={pokerView({ you: null, seats: [pokerSeat(0, { chips: 1020, bet: 40 }), pokerView().seats[1]!, pokerView().seats[2]!] })} names={NAMES} />)
    expect(screen.getByRole('region', { name: 'ana' })).toHaveTextContent('1.020')
    expect(document.querySelector('[data-bet-key="0"]')).toHaveAttribute('data-amount', '40')
    expect(screen.queryByRole('region', { name: 'Seu lugar' })).toBeNull()
  })
})

import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import { BevelButton } from './BevelButton'
import { BalancePlaque } from './BalancePlaque'
import { Panel } from './Panel'
import { PlayingCard } from './PlayingCard'
import { SalleRoom } from './SalleRoom'

describe('design components', () => {
  describe('in English', () => {
    beforeEach(async () => {
      await i18n.changeLanguage('en')
    })
    afterEach(async () => {
      await i18n.changeLanguage('pt-BR')
    })

    it('renders cards with accessible names and face-down backs', () => {
      render(<><PlayingCard card="TH" /><PlayingCard card={null} /></>)
      expect(screen.getByRole('img', { name: '10 of hearts' })).toBeInTheDocument()
      expect(screen.getByRole('img', { name: 'face-down card' })).toBeInTheDocument()
    })

    it('says a card is cursed in its name, not only with color', () => {
      render(<PlayingCard card="QS" cursed />)
      expect(screen.getByRole('img', { name: 'queen of spades, cursed' })).toBeInTheDocument()
    })
  })

  it('names cards in Portuguese by default', () => {
    render(<><PlayingCard card="AD" /><PlayingCard card="7C" size="sm" /><PlayingCard card={null} /></>)
    expect(screen.getByRole('img', { name: 'ás de ouros' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '7 de paus' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'carta virada para baixo' })).toBeInTheDocument()
  })

  it("draws the Curinga's joker with what it counts, in its name too", () => {
    render(<><PlayingCard card="**" jokerValue={7} size="sm" /><PlayingCard card="**" /></>)
    const seven = screen.getByRole('img', { name: 'Curinga, vale 7' })
    expect(seven).toHaveTextContent('7')
    // dealt and not yet counted, it is worth 11
    expect(screen.getByRole('img', { name: 'Curinga, vale 11' })).toBeInTheDocument()
  })

  it('keeps touch targets at least 44px (min-h-11 min-w-11)', () => {
    render(<BevelButton>Pedir</BevelButton>)
    expect(screen.getByRole('button', { name: 'Pedir' }).className).toMatch(/min-h-11/)
  })

  it('never submits a form unless asked to', () => {
    render(<form><BevelButton>Pedir</BevelButton><BevelButton type="submit">Entrar</BevelButton></form>)
    expect(screen.getByRole('button', { name: 'Pedir' })).toHaveAttribute('type', 'button')
    expect(screen.getByRole('button', { name: 'Entrar' })).toHaveAttribute('type', 'submit')
  })

  it('exposes the panel tone so chaos and boss surfaces stay scoped', () => {
    render(<><Panel>menu</Panel><Panel tone="chaos">caos</Panel></>)
    expect(screen.getByText('menu')).toHaveAttribute('data-tone', 'room')
    expect(screen.getByText('caos')).toHaveAttribute('data-tone', 'chaos')
  })

  it('draws the room under everything, without catching taps', () => {
    render(<SalleRoom />)
    const room = screen.getByTestId('salle-room')
    expect(room.className).toMatch(/(^|\s)fixed(\s|$)/)
    expect(room.className).toMatch(/pointer-events-none/)
  })

  it('shows the held balance while a reward plays, then the real one', () => {
    const { rerender } = render(<BalancePlaque value={1150} held={1000} />)
    expect(screen.getByTestId('balance-value')).toHaveTextContent('1.000')
    rerender(<BalancePlaque value={1150} held={null} />)
    expect(screen.getByTestId('balance-value')).toHaveTextContent('1.150')
  })

  it('offers the four button variants of the Salle Privée', () => {
    render(<>
      <BevelButton>Pedir</BevelButton>
      <BevelButton variant="secondary">Parar</BevelButton>
      <BevelButton variant="danger">Sair</BevelButton>
      <BevelButton variant="ceremony">Revanche</BevelButton>
    </>)
    expect(screen.getByRole('button', { name: 'Pedir' }).className).toMatch(/text-room/)
    expect(screen.getByRole('button', { name: 'Parar' }).className).toMatch(/text-gold-light/)
    expect(screen.getByRole('button', { name: 'Sair' }).className).toMatch(/text-bordeaux-light/)
    expect(screen.getByRole('button', { name: 'Revanche' }).className).toMatch(/bg-ceremony/)
  })
})

import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PokerView } from '../../net/protocol'
import { setUserReducedMotion } from '../../design/motion'
import { useRewardStore } from '../../rewards/store'
import { story } from '../../run/dev/stories'
import fixtures from './fixtures/views.json'
import { PokerTable } from './PokerTable'

// The table's engine is mocked: these tests are about the HUD over it, the intents it sends and
// what it hands the controller. The scene's own behaviour has its tests in scene/.
interface Ctl {
  o: Record<string, (...a: never[]) => void>
  view: PokerView | null
  busy: boolean
  apply: ReturnType<typeof vi.fn>
  setPaused: ReturnType<typeof vi.fn>
  glow: ReturnType<typeof vi.fn>
}
const h = vi.hoisted(() => ({ ctl: null as Ctl | null, noGL: false, rects: new Map<string, DOMRect>() }))

vi.mock('../kit/render/Renderer', () => ({
  TableRenderer: class {
    camera = { cx: 0, cy: 0, scale: 100, roll: 0, shakeX: 0, shakeY: 0, elev: 45 }
    light = false
    software = false
    size = { w: 1, h: 1, dpr: 1 }
    onRestored = null
    constructor() { if (h.noGL) throw new Error('no WebGL 2') }
    init() { return Promise.resolve() }
    resize() {}
    setTable() {}
    setLight() {}
    frame() {}
    dispose() {}
    toScreen() { return [0, 0] }
    toWorld() { return [0, 0, 0] }
    stampTexture() { return { aspect: 1, dispose() {} } }
    drawPlate() {}
    drawMedal() {}
  },
}))
vi.mock('../kit/render/art', async (real) => ({ ...(await real<typeof import('../kit/render/art')>()), paintArt: () => Promise.resolve({}) }))
vi.mock('./faces', async (real) => ({ ...(await real<typeof import('./faces')>()), cardFaces: () => [] }))
vi.mock('./scene/stage', () => ({ Stage: class {} }))
vi.mock('./scene/PokerScene', () => ({
  PokerScene: class {
    o: unknown
    constructor(o: unknown) { this.o = o }
    moving = false
    world = { cards: new Map(), dragChips: null }
    renderer = { camera: { scale: 100 }, toScreen: () => [0, 0], toWorld: () => [0, 0, 0] }
    resize() {}
    step() {}
    render() {}
    dispose() {}
    screenRect(t: unknown) { return h.rects.get(JSON.stringify(t)) ?? null }
  },
}))
vi.mock('./scene/sync', () => ({
  TableController: class {
    o: Record<string, (...a: never[]) => void>
    view: PokerView | null = null
    busy = false
    streak = 0
    apply = vi.fn((v: PokerView) => { this.view = v; this.o.told?.(v as never) })
    setPaused = vi.fn()
    glow = vi.fn()
    skip = vi.fn()
    dispose = vi.fn()
    constructor(o: Record<string, (...a: never[]) => void>) { this.o = o; h.ctl = this as unknown as Ctl }
    get myDecision() {
      const v = this.view
      const me = v?.you?.seat
      return !this.busy && v !== null && me !== undefined && v.phase !== 'over' && v.to_act === me
    }
  },
}))

const SCENARIOS = fixtures as unknown as Record<string, { seat: number | null; steps: string[]; views: PokerView[] }>
const at = (name: string, i: number) => SCENARIOS[name]!.views[i]!
const NAMES = ['ana', 'A Rocha', 'bia', 'O Pescador', 'Bia', 'Caio']

beforeEach(() => { h.ctl = null; h.noGL = false; h.rects.clear() })
afterEach(() => { useRewardStore.getState().setBusy(false); vi.unstubAllGlobals() })

/** The table with its engine ready and the view on it. */
async function table(view: PokerView, props: Partial<Parameters<typeof PokerTable>[0]> = {}) {
  const onAction = vi.fn()
  const r = render(<PokerTable view={view} names={NAMES} onAction={onAction} {...props} />)
  await screen.findByRole('region', { name: 'Mesa de poker' })
  await vi.waitFor(() => expect(h.ctl?.apply).toHaveBeenCalled())
  return { ...r, onAction }
}

describe('PokerTable', () => {
  it('the cartouche says each state in the spec\'s words', async () => {
    const { rerender } = await table(at('six_seats', 0))
    const cartouche = screen.getByRole('status', { name: 'Caos' })
    expect(cartouche).toHaveTextContent('Sem caos ativo')
    expect(cartouche).toHaveTextContent('Cada jogador tem suas cartas de caos e pode jogá-las na sua vez')
    // wild_on_the_flop: I (seat 2) play a Coringa, then ana (seat 0) plays hers
    const both = at('wild_on_the_flop', 6)
    rerender(<PokerTable view={both} names={NAMES} onAction={() => {}} />)
    await vi.waitFor(() => expect(cartouche).toHaveTextContent('Coringa (você, ana)'))
    // the card's rule in the mockup's short line, whole on the phone too
    expect(cartouche).toHaveTextContent(/^Coringa \(você, ana\)Uma carta da mesa vira curinga só para quem jogou$/)
    rerender(<PokerTable view={at('six_seats', 0)} names={NAMES} onAction={() => {}} chaos={false} />)
    await vi.waitFor(() => expect(cartouche).toHaveTextContent('Caos desligado'))
    expect(cartouche).toHaveTextContent('Poker clássico')
  })

  it('never names my hand before the result', async () => {
    const view = at('showdown_pair', 7) // the river: the server knows my pair (you.hand_rank)
    expect(view.you!.hand_rank).toBe('pair')
    await table(view)
    expect(screen.queryByText('Par')).toBeNull()
    act(() => h.ctl!.o.onResult!('pair' as never))
    expect(screen.getByText('Par')).toBeInTheDocument()
    act(() => h.ctl!.o.onResult!(null as never))
    expect(screen.queryByText('Par')).toBeNull()
  })

  it('the plates offer Desistir, Passar or Pagar X, ½ pote, Pote, All-in, the slider and Aumentar; all in, the bar says All-in without a size or Aumentar', async () => {
    const { onAction, rerender } = await table(at('fold_to_me', 0)) // my turn, 20 to call
    const plates = within(screen.getByRole('group', { name: 'Suas ações' }))
    for (const name of ['Desistir', 'Pagar 20', '½ pote', 'Pote', 'All-in']) expect(plates.getByRole('button', { name })).toBeEnabled()
    expect(plates.getByRole('slider', { name: 'Valor do aumento' })).toBeInTheDocument()
    const raise = plates.getByRole('button', { name: /^Aumentar para [\d.]+$/ })
    // each action waits for the table's answer (here the same decision, told again)
    const again = () => rerender(<PokerTable view={structuredClone(at('fold_to_me', 0))} names={NAMES} onAction={onAction} />)
    await userEvent.click(plates.getByRole('button', { name: 'Pagar 20' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'call' })
    again()
    await userEvent.click(plates.getByRole('button', { name: 'Pote' }))
    await userEvent.click(raise)
    expect(onAction.mock.calls.at(-1)![0]).toMatchObject({ kind: 'raise' })
    again()
    await userEvent.click(plates.getByRole('button', { name: 'Desistir' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'fold' })
    // nothing to pay: Passar
    rerender(<PokerTable view={at('inverted_hand', 6)} names={NAMES} onAction={onAction} />)
    await userEvent.click(await plates.findByRole('button', { name: 'Passar' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'check' })
    // paying takes all my chips: the plate says All-in with what I have, and still calls
    rerender(<PokerTable view={at('knockout_doubled', 1)} names={NAMES} onAction={onAction} />)
    await userEvent.click(await plates.findByRole('button', { name: 'All-in 990' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'call' })
    // all in: the bar says so, with no size and no raise
    rerender(<PokerTable view={at('all_in_runout', 1)} names={NAMES} onAction={onAction} />)
    await vi.waitFor(() => expect(screen.getByRole('group', { name: 'Suas ações' })).toHaveTextContent('All-in'))
    expect(screen.queryByRole('button', { name: /^Aumentar/ })).toBeNull()
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('one tap per decision: a second tap before the table answers sends nothing', async () => {
    const { onAction, rerender } = await table(at('fold_to_me', 0)) // my turn, 20 to call
    const plates = within(screen.getByRole('group', { name: 'Suas ações' }))
    await userEvent.click(plates.getByRole('button', { name: 'Pagar 20' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    // the table has not answered yet: the plates wait for it (the server would refuse a second as stale)
    expect(plates.getByRole('button', { name: 'Pagar 20' })).toBeDisabled()
    await userEvent.click(plates.getByRole('button', { name: 'Desistir' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    // refused, the action never landed: I may act again
    const refused = { code: 'ILLEGAL_ACTION', message: 'no' }
    rerender(<PokerTable view={at('fold_to_me', 0)} names={NAMES} onAction={onAction} refused={refused} />)
    await userEvent.click(plates.getByRole('button', { name: 'Desistir' }))
    expect(onAction).toHaveBeenCalledTimes(2)
    expect(plates.getByRole('button', { name: 'Desistir' })).toBeDisabled()
    // the table answered with a view: the plates are mine again
    rerender(<PokerTable view={structuredClone(at('fold_to_me', 0))} names={NAMES} onAction={onAction} refused={refused} />)
    await userEvent.click(plates.getByRole('button', { name: 'Pagar 20' }))
    expect(onAction).toHaveBeenCalledTimes(3)
  })

  it('a chaos card played waits for the table too', async () => {
    const { onAction, rerender } = await table(at('three_cards_mine', 0))
    const mine = within(screen.getByRole('group', { name: 'Suas cartas de caos' }))
    await userEvent.click(mine.getByRole('button', { name: 'Três cartas' }))
    await userEvent.click(screen.getByRole('button', { name: 'Jogar a carta' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(mine.getByRole('button', { name: 'Três cartas' })).toBeDisabled()
    expect(within(screen.getByRole('group', { name: 'Suas ações' })).getByRole('button', { name: 'Desistir' })).toBeDisabled()
    rerender(<PokerTable view={structuredClone(at('three_cards_mine', 0))} names={NAMES} onAction={onAction} />)
    expect(mine.getByRole('button', { name: 'Três cartas' })).toBeEnabled()
  })

  it('a chaos card asks Jogar a carta or Guardar', async () => {
    const { onAction } = await table(at('three_cards_mine', 0))
    await userEvent.click(within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Três cartas' }))
    const sheet = screen.getByRole('dialog', { name: 'Três cartas' })
    await userEvent.click(within(sheet).getByRole('button', { name: 'Guardar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(onAction).not.toHaveBeenCalled()
    await userEvent.click(within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Três cartas' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Três cartas' })).getByRole('button', { name: 'Jogar a carta' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0 })
  })

  it('one choice panel serves the Coringa and the Espiã, counting down the server\'s deadline', async () => {
    const now = Date.now()
    // the Coringa on my turn (seat 2): which board card
    const wild = at('wild_on_the_flop', 3)
    const { onAction, rerender } = await table(wild, { deadlines: { 2: now + 20_000 } })
    await userEvent.click(within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Coringa' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Coringa' })).getByRole('button', { name: 'Jogar a carta' }))
    const panel = screen.getByRole('dialog', { name: 'Qual carta da mesa vira o seu curinga?' })
    // the time left is the bar's "Sua vez", not a second count in the panel
    expect(within(panel).queryByRole('timer')).toBeNull()
    expect(screen.getByRole('timer')).toHaveTextContent(/^Sua vez (19|20)$/)
    await userEvent.click(within(panel).getByRole('button', { name: '7 de espadas vira o seu curinga' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, card: '7S' })
    // the table takes a tap on the board card itself, through a key target over it (another view: a play waits for one)
    rerender(<PokerTable view={structuredClone(wild)} names={NAMES} onAction={onAction} deadlines={{ 2: now + 20_000 }} />)
    h.rects.set(JSON.stringify({ kind: 'board', k: 0 }), new DOMRect(100, 100, 40, 60))
    await userEvent.click(within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Coringa' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Coringa' })).getByRole('button', { name: 'Jogar a carta' }))
    const target = await screen.findByTestId('key-target-board-0')
    await userEvent.click(target)
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, card: wild.board[0] })

    // the Espiã facing two opponents (seat 1): whom to spy
    rerender(<PokerTable view={at('spy_multiway', 0)} names={NAMES} onAction={onAction} deadlines={{ 1: now + 25_000 }} />)
    await userEvent.click(within(await screen.findByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Carta espiã' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Carta espiã' })).getByRole('button', { name: 'Jogar a carta' }))
    const spy = screen.getByRole('dialog', { name: 'Quem você quer espiar?' })
    await userEvent.click(within(spy).getByRole('button', { name: 'Espiar bia' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, target: 2 })
  })

  it('while I choose, the options light in mint on the table and their touch targets draw nothing', async () => {
    h.rects.set(JSON.stringify({ kind: 'seat', seat: 0 }), new DOMRect(100, 100, 80, 60))
    await table(at('spy_multiway', 0)) // I (seat 1) may spy on seats 0 and 2
    await userEvent.click(within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Carta espiã' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Carta espiã' })).getByRole('button', { name: 'Jogar a carta' }))
    expect(h.ctl!.glow).toHaveBeenLastCalledWith(['s0:0', 's0:1', 's2:0', 's2:1'])
    const target = screen.getByTestId('key-target-seat-0')
    expect(target).not.toHaveAttribute('data-choice')
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Quem você quer espiar?' })).getByRole('button', { name: 'Voltar' }))
    expect(h.ctl!.glow).toHaveBeenLastCalledWith([])
  })

  it('a Coringa before the flop is dim and says it needs the board', async () => {
    const onAction = vi.fn()
    h.rects.set(JSON.stringify({ kind: 'chaos', j: 0 }), new DOMRect(100, 300, 40, 60))
    await table(at('wild_preflop', 0), { onAction }) // preflop, my turn, a Coringa in my hand
    const plate = within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Coringa' })
    expect(plate).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(plate)
    expect(await screen.findByText('O Coringa só vale com cartas na mesa', { selector: '.pk-toast' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Coringa' })).toBeNull()
    // the card on the felt says the same (its target is marked as one that only says something)
    expect(screen.getByTestId('key-target-chaos-0')).toHaveAttribute('data-says')
    await userEvent.click(screen.getByTestId('key-target-chaos-0'))
    expect(screen.queryByRole('dialog', { name: 'Coringa' })).toBeNull()
    expect(onAction).not.toHaveBeenCalled()
  })

  it('the Coringa lights once the flop is out', async () => {
    const view = at('wild_preflop', SCENARIOS.wild_preflop!.views.length - 2) // the flop, my turn, before I play it
    await table(view)
    expect(view.board).toHaveLength(3)
    const plate = within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Coringa' })
    expect(plate).not.toHaveAttribute('aria-disabled')
    expect(plate).toBeEnabled()
  })

  describe('the wave 1 cards on the bar', () => {
    const last = (name: string) => at(name, SCENARIOS[name]!.views.length - 1)
    const chaosRow = () => within(screen.getByRole('group', { name: 'Suas cartas de caos' }))

    it('arming the Mordaça turns Pagar into "Pagar 40 e travar" and sends gag', async () => {
      const { onAction } = await table(last('gag_armable')) // my turn (seat 0), a Mordaça, 40 to call
      const gag = chaosRow().getByRole('button', { name: 'Mordaça' })
      expect(gag).toHaveAttribute('aria-pressed', 'false')
      expect(gag).toBeEnabled()
      await userEvent.click(gag)
      expect(gag).toHaveAttribute('aria-pressed', 'true')
      expect(screen.queryByRole('dialog')).toBeNull() // no "Jogar a carta": it goes with the bet
      const call = screen.getByRole('button', { name: 'Pagar 40 e travar' })
      expect(call).toHaveClass('armed')
      expect(call).toHaveTextContent(/^Pagar 40 e travar$/)
      const raise = screen.getByRole('button', { name: 'Aumentar para 100 e travar' })
      expect(raise).toHaveClass('armed')
      await userEvent.click(call)
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'call', gag: 0 })
    })

    it('armed, a raise and an all-in carry the Mordaça too', async () => {
      const { onAction } = await table(last('gag_armable'))
      await userEvent.click(chaosRow().getByRole('button', { name: 'Mordaça' }))
      await userEvent.click(screen.getByRole('button', { name: 'Aumentar para 100 e travar' }))
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'raise', amount: 100, gag: 0 })
    })

    it('a second tap disarms it', async () => {
      const { onAction } = await table(last('gag_armable'))
      const gag = chaosRow().getByRole('button', { name: 'Mordaça' })
      await userEvent.click(gag)
      await userEvent.click(gag)
      expect(gag).toHaveAttribute('aria-pressed', 'false')
      const call = screen.getByRole('button', { name: 'Pagar 40' })
      expect(call).not.toHaveClass('armed')
      await userEvent.click(call)
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'call' })
    })

    it('the arm resets on a new decision', async () => {
      const view = last('gag_armable')
      const { rerender, onAction } = await table(view)
      await userEvent.click(chaosRow().getByRole('button', { name: 'Mordaça' }))
      expect(screen.getByRole('button', { name: 'Pagar 40 e travar' })).toBeInTheDocument()
      const next: PokerView = { ...view, history: [...view.history, { ...view.history.at(-1)! }] }
      rerender(<PokerTable view={next} names={NAMES} onAction={onAction} />)
      await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Pagar 40' })).toBeInTheDocument())
      expect(chaosRow().getByRole('button', { name: 'Mordaça' })).toHaveAttribute('aria-pressed', 'false')
    })

    it('a Mordaça that cannot go now says when it goes, and the felt toggles it too', async () => {
      const view = last('gag_armable')
      h.rects.set(JSON.stringify({ kind: 'chaos', j: 0 }), new DOMRect(100, 300, 40, 60))
      const { rerender, onAction } = await table({ ...view, you: { ...view.you!, gag: null } })
      await userEvent.click(chaosRow().getByRole('button', { name: 'Mordaça' }))
      expect(await screen.findByText('A Mordaça vai junto com a sua aposta, na sua vez', { selector: '.pk-toast' })).toBeInTheDocument()
      expect(screen.getByTestId('key-target-chaos-0')).toHaveAttribute('data-says')
      // with the Mordaça armable, its card on the felt arms it and lights it in mint
      rerender(<PokerTable view={view} names={NAMES} onAction={onAction} />)
      await vi.waitFor(() => expect(screen.getByTestId('key-target-chaos-0')).not.toHaveAttribute('data-says'))
      await userEvent.click(screen.getByTestId('key-target-chaos-0'))
      expect(chaosRow().getByRole('button', { name: 'Mordaça' })).toHaveAttribute('aria-pressed', 'true')
      expect(h.ctl!.glow).toHaveBeenLastCalledWith(['h0'])
      expect(onAction).not.toHaveBeenCalled()
    })

    it('under a cap Aumentar is locked with its label', async () => {
      await table(last('gag_bot')) // A Rocha (seat 1) raised to 60 with a Mordaça; my turn under its cap
      const raise = screen.getByRole('button', { name: 'Aumentar: travado pela Mordaça em 60' })
      expect(raise).toBeDisabled()
      expect(raise).toHaveClass('locked')
      expect(raise.querySelector('svg.lock')).not.toBeNull()
      for (const name of ['½ pote', 'Pote', 'All-in']) expect(screen.getByRole('button', { name })).toBeDisabled()
      expect(screen.getByRole('slider')).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Pagar 40' })).toBeEnabled()
    })

    it('a Mordaça+ cap above the bet lets a raise reach it, and says so', async () => {
      const view = last('gag_bot')
      const capped: PokerView = {
        ...view, cap: { owner: 1, amount: 200, hand: true },
        you: { ...view.you!, legal: ['fold', 'call', 'raise'], raise: { min: 100, max: 200 } },
      }
      const { onAction } = await table(capped)
      const raise = screen.getByRole('button', { name: 'Aumentar para 100' })
      expect(raise).toBeEnabled()
      expect(raise).toHaveTextContent('teto 200')
      expect(screen.getByRole('slider')).toHaveAttribute('max', '200')
      // the cap is the top of the range, not my stack: at the top the plate still raises, it is no all-in
      fireEvent.change(screen.getByRole('slider'), { target: { value: '200' } })
      await userEvent.click(screen.getByRole('button', { name: 'Aumentar para 200' }))
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'raise', amount: 200 })
    })

    it('the Troca opens "Escolha a carta que sai" and sends the card', async () => {
      const { onAction } = await table(at('swap_mine', 0)) // my turn (seat 1) before the flop, a Troca, 7♠ 2♦
      await userEvent.click(chaosRow().getByRole('button', { name: 'Troca' }))
      await userEvent.click(within(screen.getByRole('dialog', { name: 'Troca' })).getByRole('button', { name: 'Jogar a carta' }))
      const panel = screen.getByRole('dialog', { name: 'Escolha a carta que sai' })
      // my two cards light in mint on the table
      expect(h.ctl!.glow).toHaveBeenLastCalledWith(['s1:0', 's1:1'])
      await userEvent.click(within(panel).getByRole('button', { name: '2 de ouros sai' }))
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, card: '2D' })
    })

    it('my cards on the table take the Troca\'s tap', async () => {
      h.rects.set(JSON.stringify({ kind: 'hole', i: 0 }), new DOMRect(100, 400, 40, 60))
      const { onAction } = await table(at('swap_mine', 0))
      await userEvent.click(chaosRow().getByRole('button', { name: 'Troca' }))
      await userEvent.click(within(screen.getByRole('dialog', { name: 'Troca' })).getByRole('button', { name: 'Jogar a carta' }))
      await userEvent.click(await screen.findByTestId('key-target-hole-0'))
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, card: '7S' })
    })

    it('the net pill shows what comes back', async () => {
      const { rerender } = await table(at('net_mine', 1)) // my Rede is played, nothing put in yet
      expect(screen.queryByTestId('net-pill')).toBeNull()
      rerender(<PokerTable view={at('net_mine', 2)} names={NAMES} onAction={() => {}} />) // I raised to 60
      expect(await screen.findByTestId('net-pill')).toHaveTextContent('Rede · 30')
    })

    it('the cartouche says the cap', async () => {
      const view = last('gag_bot')
      const { rerender } = await table(view)
      const cartouche = screen.getByRole('status', { name: 'Caos' })
      expect(cartouche).toHaveTextContent('Mordaça (A Rocha)')
      expect(cartouche).toHaveTextContent('Teto 60: ninguém aumenta nesta rodada')
      rerender(<PokerTable view={{ ...view, cap: { owner: 1, amount: 60, hand: true } }} names={NAMES} onAction={() => {}} />)
      await vi.waitFor(() => expect(cartouche).toHaveTextContent('Teto 60 até o fim da mão: ninguém aposta acima dele'))
    })

    it('the cartouche has a line for each of the six cards', async () => {
      for (const [name, line] of [
        ['swap_bot', 'Quem jogou trocou uma carta da mão pela do baralho'],
        ['burn_then_turn', 'A próxima carta da mesa foi queimada fechada'],
        ['xray_other', 'Quem jogou viu a próxima carta da mesa'],
        ['net_mine', 'Se perder o showdown, metade do que pôs volta'],
        ['step_mine', 'No showdown, a mão de quem jogou sobe uma categoria'],
      ] as const) {
        const view = SCENARIOS[name]!.views.find((v) => v.events.active.length > 0)!
        const r = await table(view)
        expect(screen.getByRole('status', { name: 'Caos' }), name).toHaveTextContent(line)
        r.unmount()
      }
    })
  })

  describe("a run's improved cards on the bar", () => {
    const chaosRow = () => within(screen.getByRole('group', { name: 'Suas cartas de caos' }))
    /** Taps a card of mine and says yes to playing it. */
    const play = async (name: string) => {
      await userEvent.click(chaosRow().getByRole('button', { name }))
      await userEvent.click(within(screen.getByRole('dialog', { name })).getByRole('button', { name: 'Jogar a carta' }))
    }

    it('its name has the "+" and its sheet says what it does better', async () => {
      const { onAction } = await table(at('plus_swap_mine', 0))
      await userEvent.click(chaosRow().getByRole('button', { name: 'Troca+' }))
      const sheet = screen.getByRole('dialog', { name: 'Troca+' })
      expect(sheet).toHaveTextContent('Melhorada: troca as duas.')
      // it changes them both: nothing to choose
      await userEvent.click(within(sheet).getByRole('button', { name: 'Jogar a carta' }))
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0 })
    })

    it('the Coringa+ asks for a card, then for another one, and the way back is to the first', async () => {
      for (const k of [0, 1, 2]) h.rects.set(JSON.stringify({ kind: 'board', k }), new DOMRect(100 + 50 * k, 100, 40, 60))
      const { onAction } = await table(at('plus_wild_mine', 5)) // the flop: Q♣ 5♥ 2♠
      await play('Coringa+')
      const first = () => screen.getByRole('dialog', { name: 'Qual carta da mesa vira o seu curinga?' })
      await userEvent.click(within(first()).getByRole('button', { name: '5 de copas vira o seu curinga' }))
      expect(onAction).not.toHaveBeenCalled()
      const second = screen.getByRole('dialog', { name: 'Com 5 de copas, qual mais?' })
      expect(within(second).queryByRole('button', { name: /5 de copas/ })).toBeNull()
      expect(h.ctl!.glow).toHaveBeenLastCalledWith(['b0', 'b2'])
      await userEvent.click(within(second).getByRole('button', { name: 'Voltar' }))
      // on the table itself too: one tap for each
      expect(first()).toBeInTheDocument()
      await userEvent.click(screen.getByTestId('key-target-board-1'))
      await userEvent.click(screen.getByTestId('key-target-board-2'))
      expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'play_card', index: 0, card: '5H', card2: '2S' })
    })

    it('the Três cartas+ asks which of the two I keep, with no way back, on the bar or on the card', async () => {
      h.rects.set(JSON.stringify({ kind: 'ray', k: 0 }), new DOMRect(300, 100, 40, 60))
      const view = at('plus_three_mine', 1) // it showed me 4♠ and Q♠
      const { onAction, rerender } = await table(view)
      const panel = await screen.findByRole('dialog', { name: 'Qual das duas você fica?' })
      expect(within(panel).queryByRole('button', { name: 'Voltar' })).toBeNull()
      expect(h.ctl!.glow).toHaveBeenLastCalledWith(['ray0', 'ray1'])
      await userEvent.click(within(panel).getByRole('button', { name: 'Ficar com dama de espadas' }))
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'pick_card', index: 1 })
      // it waits for the answer
      expect(screen.queryByRole('dialog')).toBeNull()
      rerender(<PokerTable view={structuredClone(view)} names={NAMES} onAction={onAction} />)
      await userEvent.click(await screen.findByTestId('key-target-ray-0'))
      expect(onAction).toHaveBeenLastCalledWith({ kind: 'pick_card', index: 0 })
    })

    it('the cartouche says the improved rule, and a second hand upside down', async () => {
      const { rerender } = await table(at('plus_burn_bot', 6))
      const cartouche = screen.getByRole('status', { name: 'Caos' })
      expect(cartouche).toHaveTextContent('Queima+ (A Rocha)As 2 próximas cartas da mesa foram queimadas fechadas')
      rerender(<PokerTable view={at('plus_inverted_mine', 13)} names={NAMES} onAction={() => {}} />) // the hand after it
      await vi.waitFor(() => expect(cartouche).toHaveTextContent('Mão invertida+Nesta mão, cada pote vai para a mão mais fraca'))
    })

    it('tells the screen readers both cards of an Espiã+', async () => {
      await table(at('plus_spy_mine', 1))
      expect(screen.getByText('As cartas de bia são 9 de paus e 9 de ouros')).toBeInTheDocument()
    })

    it("tells the screen readers the cards a Raio-X shows, while they are still to come", async () => {
      const { rerender } = await table(at('plus_xray_mine', 6))
      expect(screen.getByText('As próximas cartas da mesa são valete de copas e 6 de espadas')).toBeInTheDocument()
      rerender(<PokerTable view={at('plus_xray_mine', 7)} names={NAMES} onAction={() => {}} />)
      // the turn gave the first one
      expect(await screen.findByText('A próxima carta da mesa é 6 de espadas')).toBeInTheDocument()
    })

    it('no view of an improved card shows a raw key', async () => {
      for (const [name, { views }] of Object.entries(SCENARIOS).filter(([n]) => n.startsWith('plus_'))) {
        for (const i of new Set(views.map((v) => v.events.active.length + 2 * (v.you?.chaos_hand.length ?? 0))).values()) {
          const view = views.find((v) => v.events.active.length + 2 * (v.you?.chaos_hand.length ?? 0) === i)!
          const r = await table(view)
          expect(document.body.textContent, name).not.toMatch(/events\.|poker\.|\{\{/)
          r.unmount()
        }
      }
    })
  })

  it('says the table cannot be drawn without WebGL 2, with a reload button', async () => {
    h.noGL = true
    render(<PokerTable view={at('six_seats', 0)} names={NAMES} onAction={() => {}} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Este navegador não consegue desenhar a mesa (WebGL 2 desligado)')
    expect(screen.getByRole('button', { name: 'Recarregar' })).toBeInTheDocument()
  })

  it('the victory screen waits for the ceremony on the table', async () => {
    await table(at('match_won', 2))
    act(() => h.ctl!.o.staging!(true as never))
    expect(useRewardStore.getState().busy).toBe(true)
    act(() => h.ctl!.o.staging!(false as never))
    expect(useRewardStore.getState().busy).toBe(false)
  })

  it('after the match the table offers the rematch to the host and the way back to the room', async () => {
    const onRematch = vi.fn(), onLobby = vi.fn()
    const { rerender } = await table(at('match_won', 1))
    expect(screen.queryByRole('button', { name: 'Voltar à sala' })).toBeNull()
    rerender(<PokerTable view={at('match_won', 2)} names={NAMES} onRematch={onRematch} onLobby={onLobby} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Revanche' }))
    expect(onRematch).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Voltar à sala' }))
    expect(onLobby).toHaveBeenCalled()
  })

  it('a tap on the felt while the decision is not mine finishes the staging; a tap on the HUD does not', async () => {
    await table(at('six_seats', 2)) // I called: seat 1 decides
    const skip = (h.ctl as unknown as { skip: ReturnType<typeof vi.fn> }).skip
    fireEvent.pointerDown(screen.getByRole('status', { name: 'Caos' }))
    expect(skip).not.toHaveBeenCalled()
    fireEvent.pointerDown(document.querySelector('.poker-table canvas')!)
    expect(skip).toHaveBeenCalledTimes(1)
  })

  it('the gestures are on the table: my balance dragged up raises, with its word under my finger', async () => {
    const { onAction } = await table(at('fold_to_me', 0)) // my turn, raising legal
    const balance = screen.getByLabelText('Seu saldo')
    const move = (type: string, y: number, el: Element | Window = window) => {
      const e = new MouseEvent(type, { clientX: 300, clientY: y, bubbles: true })
      Object.defineProperty(e, 'pointerId', { value: 1 })
      act(() => { el.dispatchEvent(e) })
    }
    move('pointerdown', 600, balance)
    move('pointermove', 400) // two world units up the table
    expect(screen.getByTestId('drag-label')).toHaveTextContent(/^Aumentar para [\d.]+$/)
    move('pointerup', 400)
    expect(screen.queryByTestId('drag-label')).toBeNull()
    expect(onAction.mock.calls.at(-1)![0]).toMatchObject({ kind: 'raise' })
  })

  /** Frames on the clock `performance.now` reads, as a browser's are (jsdom's run on another origin). */
  const frames = () => {
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 8) as unknown as number)
    vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id))
  }

  it('my balance holds what the table counted until the table tells its view', async () => {
    frames()
    const deadlines = {} // the room's, the same object until it changes (each new one tells the view again)
    const { rerender } = await table(at('net_lost', 12), { deadlines }) // the river: 940; my Rede gives 30 back at the showdown
    const balance = screen.getByLabelText('Seu saldo')
    expect(balance).toHaveTextContent('940')
    act(() => { h.ctl!.o.onBalance!(940 as never, 970 as never, 30 as never, 'back' as never) })
    // the count is over, the staging not yet: it stays at what the table counted
    await new Promise((r) => setTimeout(r, 150))
    expect(balance).toHaveTextContent('970')
    // the next hand's view: its own number (the 20 of its big blind is out)
    rerender(<PokerTable view={at('net_lost', 13)} names={NAMES} onAction={() => {}} deadlines={deadlines} />)
    expect(balance).toHaveTextContent('950')
  })

  it('a view told while my balance counts takes over once the count ends', async () => {
    frames()
    const deadlines = {}
    const { rerender } = await table(at('net_lost', 12), { deadlines })
    const balance = screen.getByLabelText('Seu saldo')
    act(() => { h.ctl!.o.onBalance!(940 as never, 970 as never, 80 as never, 'back' as never) })
    rerender(<PokerTable view={at('net_lost', 13)} names={NAMES} onAction={() => {}} deadlines={deadlines} />)
    await new Promise((r) => setTimeout(r, 200))
    expect(balance).toHaveTextContent('950')
  })

  it('marks where my hand lies on the canvas, letting the touch through to it', async () => {
    h.rects.set(JSON.stringify({ kind: 'seat', seat: 2 }), new DOMRect(500, 600, 120, 90))
    await table(at('fold_to_me', 0)) // I sit at seat 2
    const hand = screen.getByTestId('key-target-hand')
    expect(hand).toHaveStyle({ left: '500px', top: '600px', width: '120px', height: '90px' })
    expect(hand).toHaveAttribute('data-passive')
  })

  it('tells the screen readers the card I spied and which of the target\'s cards it is', async () => {
    await table(at('spy_multiway', 1)) // I (seat 1) spied bia's second card: the 9 of diamonds
    expect(screen.getByText('A 2ª carta de bia é 9 de ouros')).toBeInTheDocument()
  })

  it('pausing stops the hourglass', async () => {
    const view = at('six_seats', 0)
    const { rerender } = await table(view, { pausedAt: 123 })
    expect(h.ctl!.setPaused).toHaveBeenLastCalledWith(123)
    rerender(<PokerTable view={view} names={NAMES} onAction={() => {}} pausedAt={null} />)
    expect(h.ctl!.setPaused).toHaveBeenLastCalledWith(null)
  })
})

describe("PokerTable: a run's fight", () => {
  const run = { view: story('elite')[0]!, onLeave: vi.fn() }
  const DUEL = ['Você', 'A Rocha', 'O Pescador']
  beforeEach(() => setUserReducedMotion(true))
  afterEach(() => setUserReducedMotion(null))
  const client = new QueryClient()
  const fight = async (view: PokerView, props: Partial<Parameters<typeof PokerTable>[0]> = {}) => {
    const onAction = vi.fn()
    const node = (v: PokerView) => <QueryClientProvider client={client}><PokerTable view={v} names={DUEL} onAction={onAction} run={run} {...props} /></QueryClientProvider>
    const r = render(node(view))
    await screen.findByRole('region', { name: 'Mesa de poker' })
    await vi.waitFor(() => expect(h.ctl?.apply).toHaveBeenCalled())
    return { onAction, again: (v: PokerView) => r.rerender(node(v)) }
  }
  const seal = () => screen.findByRole('button', { name: 'Pausar e ver a conta' })
  const slip = () => screen.findByRole('dialog', { name: 'Você deve à Casa' })
  const plates = () => within(screen.getByRole('group', { name: 'Suas ações' }))
  const offer = () => screen.findByRole('region', { name: 'A casa oferece' })

  it('has the seal in the corner and no clock; a table of a room has neither seal nor strip', async () => {
    await fight(at('duel', 0))
    expect((await seal()).closest('.pk-corner')).not.toBeNull()
    expect(h.ctl!.o.scene).toMatchObject({ o: { clock: false } })
  })

  it('a room keeps its clock and never shows the house', async () => {
    await table(at('fold_to_me', 0))
    expect(screen.queryByRole('button', { name: 'Pausar e ver a conta' })).toBeNull()
    expect(document.querySelector('.house-strip')).toBeNull()
    expect(h.ctl!.o.scene).toMatchObject({ o: { clock: true } })
  })

  it('the seal stops the table, and Continuar gives it back', async () => {
    const { onAction } = await fight(at('duel', 0))
    fireEvent.click(await seal())
    const paper = await slip()
    expect(document.querySelector('.pk-bar')!.closest('[inert]')).not.toBeNull()
    expect(h.ctl!.setPaused.mock.lastCall![0]).toEqual(expect.any(Number))
    fireEvent.click(within(paper).getByRole('button', { name: 'Continuar' }))
    await vi.waitFor(() => expect(document.querySelector('.pk-bar')!.closest('[inert]')).toBeNull())
    expect(h.ctl!.setPaused).toHaveBeenLastCalledWith(null)
    fireEvent.click(plates().getByRole('button', { name: 'Desistir' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'fold' })
  })

  it('asks from the slip, and the bar steps back until I keep one of the cards', async () => {
    const { onAction, again } = await fight(at('duel', 0))
    fireEvent.click(await seal())
    fireEvent.click(within(await slip()).getByRole('button', { name: 'Pedir carta 1.000' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'ask_card', pay: 'debt' })
    again(at('duel', 1))
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const cards = await offer()
    expect(cards).toHaveTextContent('Receba uma terceira carta nesta mão.')
    for (const name of ['Desistir', 'Pagar 10']) expect(plates().getByRole('button', { name })).toBeDisabled()
    fireEvent.click(within(cards).getByRole('button', { name: 'Ficar com Três cartas' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'take_card', index: 1 })
    again(at('duel', 2))
    await vi.waitFor(() => expect(screen.queryByRole('region', { name: 'A casa oferece' })).toBeNull())
    expect(within(screen.getByRole('group', { name: 'Suas cartas de caos' })).getByRole('button', { name: 'Três cartas' })).toBeEnabled()
  })

  it('nothing on the table takes a gesture while the house waits for my choice', async () => {
    const { onAction } = await fight(at('duel', 1))
    await offer()
    const stage = document.querySelector('.pk-stage')!
    fireEvent.doubleClick(stage)
    fireEvent.keyDown(window, { key: 'Enter' })
    expect(onAction).not.toHaveBeenCalled()
  })

  it('the offer steps aside with a tap, so that I read the table, and comes back', async () => {
    const { onAction } = await fight(at('duel', 1))
    const cards = await offer()
    fireEvent.click(within(cards).getByRole('button', { name: 'Ver a mesa' }))
    expect(within(cards).queryByRole('button', { name: /^Ficar com/ })).toBeNull()
    fireEvent.click(within(cards).getByRole('button', { name: 'Voltar às cartas' }))
    fireEvent.click(within(cards).getByRole('button', { name: 'Ficar com Carta espiã' }))
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'take_card', index: 0 })
  })

  it('says which card of mine A Cartomante sees, when she looks and to the screen readers for the whole hand', async () => {
    const { again } = await fight(at('duel_peek', 0), { names: ['Você', 'A Cartomante'] })
    expect(screen.queryByText(/A Cartomante vê/)).toBeNull()
    const view = at('duel_peek', 1)
    again(view)
    const said = await screen.findAllByText(/^A Cartomante vê uma carta sua: .+ de .+$/)
    expect(said.length).toBeGreaterThanOrEqual(2) // the note under the cartouche, and the table in words
    expect(said.some((x) => x.closest('.pk-toast'))).toBe(true)
  })

  it('at the end the bar is the way back to the account, and the seal is gone', async () => {
    const onLeave = vi.fn()
    await fight(at('duel_won', -1 + SCENARIOS.duel_won!.views.length), { leave: { label: 'Ver a conta', onLeave } })
    fireEvent.click(await screen.findByRole('button', { name: 'Ver a conta' }))
    expect(onLeave).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: 'Pausar e ver a conta' })).toBeNull()
  })
})

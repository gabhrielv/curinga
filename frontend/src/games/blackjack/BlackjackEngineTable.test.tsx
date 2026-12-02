import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlackjackView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { BlackjackEngineTable } from './BlackjackEngineTable'
import { BlackjackScene } from './scene/BlackjackScene'
import { hand, SCENARIOS, type ScenarioName, tableView } from './scene/harness'
import { chaosKey, pickPose } from './scene/place'
import { TableController } from './scene/sync'

// The table on the kit's stand-in renderer: the real scene and controller, nothing drawn. These tests
// are about the HUD over the canvas, what the table sends, and what it asks of the scene.
const h = vi.hoisted(() => ({ noGL: false, reduced: true }))
vi.mock('../kit/render/Renderer', async () => {
  const { StubRenderer } = await import('../kit/scene/standin')
  return {
    TableRenderer: class extends StubRenderer {
      constructor() { super(); if (h.noGL) throw new Error('no WebGL 2') }
      init() { return Promise.resolve() }
      setLight() {}
    },
  }
})
vi.mock('../../design/motion', async (orig) => ({ ...(await orig<typeof import('../../design/motion')>()), usePrefersReducedMotion: () => h.reduced }))

const NAMES = ['Davi', 'A Rocha', 'Ana', 'Bia', 'O Maníaco', 'O Pescador']
const at = (name: ScenarioName, i: number): BlackjackView => structuredClone(SCENARIOS[name].views.at(i)!)
/** A view with its own `you` (what I may do), for the tables no fixture has. */
const withYou = (v: BlackjackView, you: Partial<NonNullable<BlackjackView['you']>>): BlackjackView => ({ ...v, you: { ...v.you!, ...you } })

let resize: ReturnType<typeof vi.spyOn>
/** The scene the table made (the last one). */
const sceneOf = () => resize.mock.contexts.at(-1) as BlackjackScene | undefined

beforeEach(() => {
  h.noGL = false
  h.reduced = true
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true })
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true })
  resize = vi.spyOn(BlackjackScene.prototype, 'resize')
})
afterEach(() => {
  resize.mockRestore()
  useRewardStore.getState().setBusy(false)
})

type Props = Partial<Parameters<typeof BlackjackEngineTable>[0]>
/** The table with its engine ready and the view on it. */
async function table(view: BlackjackView, props: Props = {}) {
  const onAction = vi.fn()
  const r = render(<BlackjackEngineTable view={view} names={NAMES} onAction={onAction} {...props} />)
  await screen.findByRole('region', { name: 'Mesa de 21' })
  await vi.waitFor(() => expect(sceneOf()?.table).toBeTruthy())
  const rerender = (v: BlackjackView, p: Props = {}) => r.rerender(<BlackjackEngineTable view={v} names={NAMES} onAction={onAction} {...props} {...p} />)
  return { ...r, onAction, rerender }
}
const bar = () => within(screen.getByRole('group', { name: 'Suas ações' }))
const balance = () => screen.getByLabelText('Seu saldo')
const cartouche = () => screen.getByRole('status', { name: 'Caos' })
// A key target mounts once the scene lays its piece out, after the table: wait for it.
const target = (id: string) => screen.findByTestId(`key-target-${id}`)
const targetNow = (id: string) => screen.getByTestId(`key-target-${id}`)
const circle = () => sceneOf()!.world.piles.bet[0]!.shown

describe('BlackjackEngineTable: choosing the table', () => {
  it('with events off the cartouche says Caos desligado · 21 clássico', async () => {
    const { rerender } = await table(at('events_off', 0), { chaos: false })
    expect(cartouche()).toHaveTextContent(/^Caos desligado21 clássico$/)
    rerender(at('events_off', 0), { chaos: true })
    await vi.waitFor(() => expect(cartouche()).toHaveTextContent(/^Sem eventoA mesa joga as regras da casa$/))
  })

  it('while paused the table stands still under the veil', async () => {
    const view = at('hit_stand_win', 13)
    const { rerender, onAction } = await table(view, { pausedAt: Date.now(), veil: <div role="dialog" aria-label="Pausado" />, deadlines: { '2': Date.now() + 1600 } })
    expect(screen.getByRole('dialog', { name: 'Pausado' })).toBeInTheDocument()
    // the HUD under the veil takes no taps
    expect(screen.getByRole('group', { name: 'Suas ações' }).closest('[inert]')).not.toBeNull()
    await userEvent.click(await target('tray-25'))
    expect(circle()).toBe(0)
    // a view that comes meanwhile waits: the table still shows round 2
    const next = at('hit_stand_win', 13)
    next.round = 3
    rerender(next)
    await new Promise((r) => setTimeout(r, 200))
    expect(screen.getByText('Rodada 2 de 10')).toBeInTheDocument()
    rerender(next, { pausedAt: null, veil: null })
    await vi.waitFor(() => expect(screen.getByText('Rodada 3 de 10')).toBeInTheDocument())
    expect(onAction).not.toHaveBeenCalled()
  })
})

describe('BlackjackEngineTable: betting', () => {
  it('a tap on a tray chip adds it to the circle and takes it off the shown balance', async () => {
    await table(at('hit_stand_win', 0))
    expect(balance()).toHaveTextContent('1.000')
    await userEvent.click(await target('tray-25'))
    await userEvent.click(await target('tray-5'))
    expect(balance()).toHaveTextContent('970')
    expect(screen.getByText(/^Aposta\s/)).toHaveTextContent('Aposta 30 · mín. 10')
    await vi.waitFor(() => expect(circle()).toBe(30))
  })

  it('a chip over my chips stays and the cartouche says so', async () => {
    const view = tableView({ phase: 'betting', chips: [1000, 1000, 30, 1000, 1000, 1000] })
    await table(view)
    await userEvent.click(await target('tray-25'))
    await userEvent.click(await target('tray-25'))
    expect(balance()).toHaveTextContent('5')
    expect(cartouche()).toHaveTextContent('Saldo curto para essa ficha')
    await vi.waitFor(() => expect(circle()).toBe(25))
  })

  it('Apostar is lit only from the minimum and sends bet with the circle\'s amount, 600 included', async () => {
    const { onAction } = await table(at('hit_stand_win', 0))
    expect(bar().getByRole('button', { name: 'Apostar' })).toBeDisabled()
    await userEvent.click(await target('tray-5'))
    expect(bar().getByRole('button', { name: 'Apostar 5' })).toBeDisabled()
    await userEvent.click(await target('tray-5'))
    expect(bar().getByRole('button', { name: 'Apostar 10' })).toBeEnabled()
    await userEvent.click(bar().getByRole('button', { name: 'Limpar' }))
    await userEvent.click(await target('tray-500'))
    await userEvent.click(await target('tray-100'))
    await userEvent.click(bar().getByRole('button', { name: 'Apostar 600' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'bet', amount: 600 })
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  it('Limpar shows while the circle has chips and empties it; Repetir shows while it is empty and refills last round\'s bet', async () => {
    const { rerender } = await table(at('hit_stand_win', 0))
    // no bet before: Repetir is there, unlit
    expect(bar().getByRole('button', { name: 'Repetir' })).toBeDisabled()
    expect(bar().queryByRole('button', { name: 'Limpar' })).toBeNull()
    rerender(at('hit_stand_win', 13)) // round 2: my last bet was 50
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Repetir' })).toBeEnabled())
    expect(balance()).toHaveTextContent('1.050')
    await userEvent.click(bar().getByRole('button', { name: 'Repetir' }))
    expect(bar().getByRole('button', { name: 'Apostar 50' })).toBeEnabled()
    expect(bar().queryByRole('button', { name: 'Repetir' })).toBeNull()
    expect(balance()).toHaveTextContent('1.000')
    await vi.waitFor(() => expect(circle()).toBe(50))
    await userEvent.click(bar().getByRole('button', { name: 'Limpar' }))
    expect(bar().queryByRole('button', { name: 'Limpar' })).toBeNull()
    expect(bar().getByRole('button', { name: 'Repetir' })).toBeEnabled()
    await vi.waitFor(() => expect(balance()).toHaveTextContent('1.050'))
    await vi.waitFor(() => expect(circle()).toBe(0))
  })

  it('dragging the pile off the circle takes the bet back', async () => {
    await table(at('hit_stand_win', 0))
    await userEvent.click(await target('tray-100'))
    await vi.waitFor(() => expect(circle()).toBe(100))
    const ring = await target('circle')
    const [cx, cy] = [Number.parseFloat(ring.style.left) + Number.parseFloat(ring.style.width) / 2, Number.parseFloat(ring.style.top) + Number.parseFloat(ring.style.height) / 2]
    const pointer = (type: string, x: number, y: number, el: Element | Window = window) => fireEvent(el, new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
    // dropped back on the circle: the bet stays
    pointer('pointerdown', cx, cy, await target('circle'))
    pointer('pointermove', cx + 10, cy)
    expect(screen.getByTestId('drag-label')).toHaveTextContent('Tirar a aposta')
    pointer('pointerup', cx + 10, cy)
    expect(circle()).toBe(100)
    expect(balance()).toHaveTextContent('900')
    // dropped off it: the chips go back to the balance
    pointer('pointerdown', cx, cy, await target('circle'))
    pointer('pointermove', cx - 160, cy - 200)
    expect(screen.getByTestId('drag-label')).toHaveTextContent('Solte para tirar')
    pointer('pointerup', cx - 160, cy - 200)
    expect(screen.queryByTestId('drag-label')).toBeNull()
    await vi.waitFor(() => expect(balance()).toHaveTextContent('1.000'))
    await vi.waitFor(() => expect(circle()).toBe(0))
    expect(bar().getByRole('button', { name: 'Apostar' })).toBeDisabled()
  })

  it('sends the bet in the circle 1.5 s before the bet deadline, nothing under the minimum, and nothing while paused', async () => {
    const view = at('hit_stand_win', 0)
    const first = await table(view, { deadlines: { '2': Date.now() + 1800 } })
    await userEvent.click(await target('tray-25'))
    await vi.waitFor(() => expect(first.onAction).toHaveBeenCalledWith({ kind: 'bet', amount: 25 }), { timeout: 1500 })
    expect(first.onAction).toHaveBeenCalledTimes(1)
    first.unmount()
    // under the minimum: the server's own timeout bets for me
    const under = await table(view, { deadlines: { '2': Date.now() + 1700 } })
    await userEvent.click(await target('tray-5'))
    await new Promise((r) => setTimeout(r, 500))
    expect(under.onAction).not.toHaveBeenCalled()
    under.unmount()
    // paused: nothing goes, and after the pause the new deadline counts (2 s to tap and pause before the
    // bet would go: a busy machine takes more than 200 ms for that)
    const paused = await table(view, { deadlines: { '2': Date.now() + 3500 } })
    await userEvent.click(await target('tray-25'))
    paused.rerender(view, { pausedAt: Date.now(), deadlines: { '2': Date.now() + 1700 } })
    await new Promise((r) => setTimeout(r, 500))
    expect(paused.onAction).not.toHaveBeenCalled()
    paused.rerender(view, { pausedAt: null, deadlines: { '2': Date.now() + 1800 } })
    await vi.waitFor(() => expect(paused.onAction).toHaveBeenCalledWith({ kind: 'bet', amount: 25 }), { timeout: 1500 })
  })
})

describe('BlackjackEngineTable: playing', () => {
  it('the bar shows only what you.legal allows', async () => {
    const { rerender, onAction } = await table(at('hit_stand_win', 8)) // 9-3, hit stand double
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Pedir' })).toBeEnabled())
    expect(bar().getByRole('button', { name: 'Parar' })).toBeEnabled()
    expect(bar().getByRole('button', { name: 'Dobrar' })).toBeEnabled()
    expect(bar().queryByRole('button', { name: 'Dividir' })).toBeNull()
    expect(bar().queryByRole('button', { name: 'Seguro' })).toBeNull()
    await userEvent.click(bar().getByRole('button', { name: 'Pedir' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'hit' })
    // three cards: no Dobrar
    rerender(at('hit_stand_win', 9))
    await vi.waitFor(() => expect(bar().queryByRole('button', { name: 'Dobrar' })).toBeNull())
    // two cards and the double not legal: Dobrar there, unlit
    rerender(withYou(at('hit_stand_win', 8), { legal: ['hit', 'stand'] }))
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Pedir' })).toBeEnabled())
    expect(bar().getByRole('button', { name: 'Dobrar' })).toBeDisabled()
    // my pair: Dividir
    rerender(at('split_both_win', 8))
    await userEvent.click(await bar().findByRole('button', { name: 'Dividir' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'split' })
    // a bust insurance with three cards: Seguro
    rerender(at('insurance_voluntary', 9))
    await userEvent.click(await bar().findByRole('button', { name: 'Seguro' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'use_insurance' })
    // a bust waiting for my decision: Usar seguro and Deixar only
    rerender(at('insurance_on_bust', 9))
    await vi.waitFor(() => expect(bar().getAllByRole('button').map((b) => b.textContent)).toEqual(['Deixar', 'Usar seguro']))
    await userEvent.click(bar().getByRole('button', { name: 'Deixar' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'accept_bust' })
    // what I sent waits for its view: the plates dim until then
    expect(bar().queryByRole('button', { name: 'Usar seguro' })).toBeNull()
    rerender(at('insurance_on_bust', 9))
    await userEvent.click(await bar().findByRole('button', { name: 'Usar seguro' }))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'use_insurance' })
  })

  it('the casino signals on the felt act as the plates do, with the drag\'s label, and only while the decision is mine', async () => {
    const { rerender, onAction } = await table(at('split_both_win', 8)) // 8-8: hit, stand, double, split
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Pedir' })).toBeEnabled())
    const cv = document.querySelector('.bj-stage canvas')!
    const pointer = (type: string, [x, y]: readonly number[], el: Element | Window = window) => fireEvent(el, new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
    const tap = (p: readonly number[]) => { pointer('pointerdown', p, cv); pointer('pointerup', p) }
    const centre = (r: DOMRect | null) => [r!.x + r!.width / 2, r!.y + r!.height / 2] as const
    const felt = [195, 330]
    tap(felt)
    tap(felt)
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ kind: 'hit' })
    // what I sent waits for its view: two more taps send nothing, and my pile does not lift
    const ring = centre(sceneOf()!.screenRect({ kind: 'circle' })), pair = centre(sceneOf()!.screenRect({ kind: 'myCards', hand: 0 }))
    tap(felt)
    tap(felt)
    pointer('pointerdown', ring, cv)
    expect(screen.queryByTestId('drag-label')).toBeNull()
    pointer('pointerup', ring)
    expect(onAction).toHaveBeenCalledTimes(1)
    rerender(at('split_both_win', 8))
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Pedir' })).toBeEnabled())
    // my pile dragged off the circle and let go on my pair
    pointer('pointerdown', ring, cv)
    expect(screen.getByTestId('drag-label')).toHaveTextContent('Dividir ou dobrar')
    pointer('pointermove', pair)
    expect(screen.getByTestId('drag-label')).toHaveTextContent(/^Dividir$/)
    pointer('pointerup', pair)
    expect(screen.queryByTestId('drag-label')).toBeNull()
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'split' })
    // the bust waiting on the insurance: no signal decides it
    rerender(at('insurance_on_bust', 9))
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Deixar' })).toBeEnabled())
    tap(felt)
    tap(felt)
    expect(onAction).toHaveBeenCalledTimes(2)
  })

  it('on my decision H asks for a card, S stands and D doubles, only for what you.legal allows (P stays the room\'s pause)', async () => {
    const { rerender, onAction } = await table(at('hit_stand_win', 8)) // 9-3: hit, stand, double
    const pedir = () => bar().getByRole('button', { name: 'Pedir' })
    await vi.waitFor(() => expect(pedir()).toBeEnabled())
    await userEvent.keyboard('h')
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'hit' })
    // what I sent waits for its view
    await userEvent.keyboard('s')
    expect(onAction).toHaveBeenCalledTimes(1)
    for (const [key, kind] of [['S', 'stand'], ['d', 'double']] as const) {
      rerender(at('hit_stand_win', 8))
      await vi.waitFor(() => expect(pedir()).toBeEnabled())
      await userEvent.keyboard(key)
      expect(onAction).toHaveBeenLastCalledWith({ kind })
    }
    // the double not legal, P (the room's pause), a held key and a key with Ctrl: nothing
    rerender(withYou(at('hit_stand_win', 8), { legal: ['hit', 'stand'] }))
    await vi.waitFor(() => expect(pedir()).toBeEnabled())
    await userEvent.keyboard('d')
    await userEvent.keyboard('p')
    await userEvent.keyboard('{Control>}h{/Control}')
    fireEvent.keyDown(window, { key: 'h', repeat: true })
    expect(onAction).toHaveBeenCalledTimes(3)
    // off my turn
    rerender(at('hit_stand_win', 10))
    await vi.waitFor(() => expect(pedir()).toBeDisabled())
    await userEvent.keyboard('h')
    expect(onAction).toHaveBeenCalledTimes(3)
  })

  it('the drag\'s label stays whole on the screen, over the finger as near as it can', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(170) // "Dividir ou dobrar"
    await table(at('split_both_win', 8))
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Pedir' })).toBeEnabled())
    const cv = document.querySelector('.bj-stage canvas')!
    const r = sceneOf()!.screenRect({ kind: 'circle' })!
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2]
    expect(x + 85).toBeGreaterThan(390) // my circle lies by the screen's right edge
    fireEvent(cv, new MouseEvent('pointerdown', { bubbles: true, clientX: x, clientY: y }))
    const left = () => parseFloat(screen.getByTestId('drag-label').style.left)
    expect(left()).toBe(390 - 85 - 8)
    fireEvent(window, new MouseEvent('pointermove', { bubbles: true, clientX: 195, clientY: 330 }))
    expect(left()).toBe(195)
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true, clientX: 195, clientY: 330 }))
    vi.restoreAllMocks()
  })

  it('the insure mode counts the server\'s 30 s and never sends accept_bust on its own', async () => {
    const view = at('insurance_on_bust', 9)
    const { onAction, rerender } = await table(view, { deadlines: { '2': Date.now() + 30_000 } })
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('Seguro? 30'))
    rerender(view, { deadlines: { '2': Date.now() + 600 } })
    await new Promise((r) => setTimeout(r, 1200))
    expect(onAction).not.toHaveBeenCalled()
  })

  it('a soft hand reads 18/8, and a soft total equal to the target reads 21', async () => {
    const soft = (cards: string[], total: number) => withYou(tableView({ hands: { 2: [hand(cards, total, { soft: true })] }, turn: { seat: 2, hand: 0 } }), { legal: ['hit', 'stand'] })
    const { rerender } = await table(soft(['AS', '7D'], 18))
    expect(screen.getByText(/Você tem/)).toHaveTextContent('Você tem 18/8')
    rerender(soft(['AS', '5D', '5C'], 21))
    await vi.waitFor(() => expect(screen.getByText(/Você tem/)).toHaveTextContent(/^Você tem 21$/))
  })

  it('Render shows in ivory only while surrender is legal, and sends it; the pill steps left while the flag stands', async () => {
    const { rerender, onAction } = await table(at('flag_me', 8), { deadlines: { '2': Date.now() + 25_000 } })
    const plate = await bar().findByRole('button', { name: 'Render' })
    expect(plate).toHaveClass('ivory')
    // between Dobrar and Parar, as in the mockup
    expect(bar().getAllByRole('button').map((b) => b.textContent)).toEqual(['Dobrar', 'Render', 'Parar', 'Pedir'])
    expect(screen.getByRole('timer').style.right).toBe('86px')
    expect(balance()).toHaveTextContent('950')
    await userEvent.click(plate)
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'surrender' })
    // my surrender told: half my bet is back in my balance while the round goes on
    rerender(at('flag_me', 9))
    await vi.waitFor(() => expect(balance()).toHaveTextContent('975'))
    expect(bar().queryByRole('button', { name: 'Render' })).toBeNull()
    // the flag stands but surrender is not legal: no plate
    rerender(withYou(at('flag_me', 8), { legal: ['hit', 'stand', 'double'] }))
    await vi.waitFor(() => expect(bar().getByRole('button', { name: 'Pedir' })).toBeEnabled())
    expect(bar().queryByRole('button', { name: 'Render' })).toBeNull()
    // no flag on the table: the pill at its place
    rerender(at('hit_stand_win', 8))
    await vi.waitFor(() => expect(screen.getByRole('timer').style.right).toBe(''))
  })

  it('under the Divisão livre the pill rises above my small circles, and my balance line names the hand in play', async () => {
    const { rerender } = await table(at('free_split_differ', 9), { deadlines: { '2': Date.now() + 25_000 } })
    await vi.waitFor(() => expect(screen.getByRole('timer').style.bottom).toBe(`${sceneOf()!.layout!.turnMini}px`))
    // a step in from the right, clear of the right side's last cards
    expect(screen.getByRole('timer').style.right).toBe('86px')
    // four hands, the second in play: the pill over the row's plates
    rerender(at('free_split_four', 12))
    await vi.waitFor(() => expect(document.querySelector('.bj-pot')).toHaveTextContent(/^Mão 2 de 4 · 18$/))
    await vi.waitFor(() => expect(screen.getByRole('timer').style.bottom).toBe(`${sceneOf()!.layout!.turnRow}px`))
  })

  it('the turn pill counts my seconds and sits over my cards', async () => {
    const { rerender } = await table(at('hit_stand_win', 8), { deadlines: { '2': Date.now() + 25_000 } })
    const pill = await screen.findByRole('timer')
    expect(pill).toHaveTextContent('Sua vez 25')
    expect(pill.style.bottom).toBe(`${sceneOf()!.layout!.turnBottom}px`)
    // another seat's turn: its name stands out
    rerender(at('hit_stand_win', 10))
    await vi.waitFor(() => expect(screen.getByRole('timer')).toHaveTextContent('Vez de Bia'))
    expect(within(screen.getByRole('timer')).getByText('Bia').tagName).toBe('B')
  })

  it('the round corner says Rodada N de M and holds the room\'s pause', async () => {
    await table(at('hit_stand_win', 8), { toolbar: <button type="button">Pausar</button> })
    const corner = screen.getByText('Rodada 1 de 10').parentElement!
    expect(within(corner).getByRole('button', { name: 'Pausar' })).toBeInTheDocument()
  })
})

describe('BlackjackEngineTable: my chaos cards', () => {
  it('my chaos cards fan out while bets are open; a tap lifts one to the stage with Guardar and Jogar; Jogar sends play_card', async () => {
    const { onAction } = await table(at('play_card_me', 0)) // Limite móvel, Dealer bêbado
    const s = sceneOf()!
    await userEvent.click(await target('chaos-1'))
    const panel = await screen.findByRole('dialog', { name: 'Dealer bêbado' })
    expect(panel).toHaveTextContent('Pede até 18 ou para no 15. Vale a partir da próxima rodada.')
    const lifted = pickPose(s.layout!)
    await vi.waitFor(() => expect(s.world.cards.get(chaosKey(1))!.p[2]).toBeCloseTo(lifted.p[2], 2))
    await userEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await userEvent.click(await target('chaos-0'))
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Limite móvel' })).getByRole('button', { name: 'Jogar' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0 })
  })

  it('a card outside playable_cards opens without Jogar and says why', async () => {
    const last = withYou({ ...at('play_card_me', 0), round: 10 }, { playable_cards: [] })
    const { rerender } = await table(last)
    await userEvent.click(await target('chaos-0'))
    let panel = await screen.findByRole('dialog', { name: 'Limite móvel' })
    expect(panel).toHaveTextContent('Na última rodada uma carta não chega a valer')
    expect(within(panel).queryByRole('button', { name: 'Jogar' })).toBeNull()
    await userEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
    rerender(at('events_off', 0), { chaos: false })
    await userEvent.click(await screen.findByTestId('key-target-chaos-0'))
    panel = await screen.findByRole('dialog', { name: 'Limite móvel' })
    expect(panel).toHaveTextContent('Caos desligado: as cartas ficam na mão')
    await userEvent.click(within(panel).getByRole('button', { name: 'Guardar' }))
    rerender(withYou(at('play_card_me', 0), { playable_cards: [0] }), { chaos: true })
    await userEvent.click(await screen.findByTestId('key-target-chaos-1'))
    panel = await screen.findByRole('dialog', { name: 'Dealer bêbado' })
    expect(panel).toHaveTextContent('Não pode ser jogada agora')
    expect(within(panel).queryByRole('button', { name: 'Jogar' })).toBeNull()
  })

  it('in discarding the fan turns face up, the new card cannot be picked, and Descartar sends discard_card', async () => {
    const { onAction } = await table(at('draft_won_fourth_card', 24))
    const s = sceneOf()!
    // face up: the card's face looks at the camera (not turned over)
    for (let k = 0; k < 4; k++) expect(Math.abs(s.world.cards.get(chaosKey(k))!.q[0])).toBeLessThan(0.5)
    expect(screen.getByRole('timer')).toHaveTextContent('Mão cheia: descarte uma')
    await userEvent.click(await target('chaos-3'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(cartouche()).toHaveTextContent('A nova entra; descarte uma das antigas')
    await userEvent.click(await target('chaos-0'))
    const panel = await screen.findByRole('dialog', { name: 'Limite móvel' })
    await userEvent.click(within(panel).getByRole('button', { name: 'Descartar' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'discard_card', index: 0 })
  })
})

describe('BlackjackEngineTable: keys and staging', () => {
  it('key targets sit over the tray, the circle, my cards and my chaos cards, and a key press acts like a tap', async () => {
    const { rerender } = await table(at('play_card_me', 0))
    const s = sceneOf()!
    const rect = (el: HTMLElement) => [el.style.left, el.style.top, el.style.width, el.style.height].map((x) => Math.round(Number.parseFloat(x)))
    const of = (r: DOMRect | null) => [r!.x, r!.y, r!.width, r!.height].map(Math.round)
    for (const den of [5, 25, 100, 500] as const) expect(rect(await target(`tray-${den}`))).toEqual(of(s.screenRect({ kind: 'tray', den })))
    expect(rect(await target('circle'))).toEqual(of(s.screenRect({ kind: 'circle' })))
    expect(rect(await target('chaos-1'))).toEqual(of(s.screenRect({ kind: 'chaos', index: 1 })))
    // a key press on a chip tosses it, on a chaos card lifts it
    const tray = await target('tray-100')
    tray.focus()
    await userEvent.keyboard('{Enter}')
    expect(balance()).toHaveTextContent('900')
    const card = await target('chaos-0')
    card.focus()
    await userEvent.keyboard('{Enter}')
    expect(await screen.findByRole('dialog', { name: 'Limite móvel' })).toBeInTheDocument()
    // my turn: my cards
    rerender(at('hit_stand_win', 8))
    await vi.waitFor(() => expect(rect(targetNow('hand-0'))).toEqual(of(sceneOf()!.screenRect({ kind: 'myCards', hand: 0 }))))
  })

  it('staging holds the room\'s victory screen until the ceremony ends', async () => {
    const { rerender, unmount } = await table(at('match_won', 11))
    expect(useRewardStore.getState().busy).toBe(false)
    rerender(at('match_won', 12))
    expect(useRewardStore.getState().busy).toBe(true)
    await vi.waitFor(() => expect(useRewardStore.getState().busy).toBe(false), { timeout: 8000 })
    unmount()
    // the hold starts with the view that ends the match, before its staging does
    const apply = vi.spyOn(TableController.prototype, 'apply')
    try {
      const again = await table(at('match_won', 11))
      apply.mockImplementation(() => {})
      again.rerender(at('match_won', 12))
      expect(useRewardStore.getState().busy).toBe(true)
    } finally { apply.mockRestore() }
  })
})

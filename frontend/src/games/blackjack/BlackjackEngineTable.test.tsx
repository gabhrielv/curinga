import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BlackjackView } from '../../net/protocol'
import { useRewardStore } from '../../rewards/store'
import { BlackjackEngineTable } from './BlackjackEngineTable'
import { BlackjackScene } from './scene/BlackjackScene'
import { hand, OWN_SCENARIOS, type OwnScenarioName, SCENARIOS, type ScenarioName, tableView } from './scene/harness'
import { chaosKey, pickPose, READ_KEY } from './scene/place'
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
/** A view under the own-turn rules (rules version 10). */
const own = (name: OwnScenarioName, i: number): BlackjackView => structuredClone(OWN_SCENARIOS[name].views.at(i)!)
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

describe('BlackjackEngineTable: my chaos cards on my own turn', () => {
  /** My cards opened, and the one at `index` read. */
  const read = async (index: number, name: string) => {
    await userEvent.click(await target('chaos-hand'))
    await userEvent.click(await target(`chaos-${index}`))
    return screen.findByRole('dialog', { name })
  }
  const button = (panel: HTMLElement, name: string) => within(panel).getByRole('button', { name })

  it('open to read off my turn, with the whole rule and only Voltar; Jogar comes in place when my turn does', async () => {
    const { rerender, onAction } = await table(own('gala_win', 6))
    const panel = await read(0, 'Rodada de gala')
    expect(panel).toHaveTextContent('Se a mão escolhida vencer, paga 2 para 1.')
    expect(panel).toHaveTextContent('Jogue na sua vez.')
    expect(within(panel).getAllByRole('button').map((b) => b.textContent)).toEqual(['Voltar'])
    rerender(own('gala_win', 8))
    await userEvent.click(await screen.findByRole('button', { name: 'Jogar' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('a tap finds my cards where they come to lie, not where they left from', async () => {
    await table(own('play_two_types', 8))
    const s = sceneOf()!
    /** How far the target's middle is from the middle of what it stands for, in CSS px. */
    const off = (id: string, k: number) => {
      const { left, top, width, height } = targetNow(id).style, p = s.world.cards.get(chaosKey(k))!.p
      const [x, y] = s.renderer.toScreen(p[0], 0, p[2])
      return Math.hypot(Number.parseFloat(left) + Number.parseFloat(width) / 2 - x, Number.parseFloat(top) + Number.parseFloat(height) / 2 - y)
    }
    await userEvent.click(await target('chaos-hand'))
    await target('chaos-1')
    await vi.waitFor(() => { for (const k of [0, 1]) expect(off(`chaos-${k}`, k)).toBeLessThan(4) })
    // and back on the felt, the two under one target
    fireEvent.pointerDown(document.querySelector('canvas')!)
    await target('chaos-hand')
    await vi.waitFor(() => expect(off('chaos-hand', 0) + off('chaos-hand', 1)).toBeLessThan(40))
  })

  it('Guardar puts the card back among the open ones, a tap on the felt closes them', async () => {
    await table(own('play_two_types', 8))
    const panel = await read(1, 'Rodada de gala')
    await userEvent.click(button(panel, 'Guardar'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(sceneOf()!.table).toMatchObject({ open: true, picked: null })
    await target('chaos-0')
    fireEvent.pointerDown(document.querySelector('canvas')!)
    expect(sceneOf()!.table!.open).toBe(false)
    await target('chaos-hand')
    expect(screen.queryByTestId('key-target-chaos-0')).toBeNull()
  })

  it('a card that takes a number shows a plate for each, and sends the one I tap', async () => {
    const { onAction } = await table(own('limit_19_table', 7))
    const panel = await read(0, 'Limite móvel')
    expect(within(panel).getAllByRole('button').map((b) => b.textContent)).toEqual(['Limite 19', 'Limite 25', 'Guardar'])
    await userEvent.click(button(panel, 'Limite 19'))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0, choice: 19 })
  })

  it('the drunk dealer\'s plates say what each number does', async () => {
    const { onAction } = await table(own('drunk_15', 8))
    const panel = await read(0, 'Dealer bêbado')
    expect(within(panel).getAllByRole('button').map((b) => b.textContent)).toEqual(['Pede até 18', 'Para no 15', 'Guardar'])
    await userEvent.click(button(panel, 'Para no 15'))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0, choice: 15 })
  })

  it('with two hands that can take it, it asks which: a plate or the hand on the felt answers', async () => {
    const view = own('gala_split_choice', 10), totals = view.seats[2]!.hands.map((x) => x.total)
    const first = await table(view)
    await userEvent.click(button(await read(0, 'Rodada de gala'), 'Jogar'))
    const ask = await screen.findByRole('dialog', { name: 'Para qual mão?' })
    expect(first.onAction).not.toHaveBeenCalled()
    expect(within(ask).getAllByRole('button').map((b) => b.textContent)).toEqual([`Mão 1 · ${totals[0]}`, `Mão 2 · ${totals[1]}`, 'Voltar'])
    await userEvent.click(button(ask, `Mão 2 · ${totals[1]}`))
    expect(first.onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, hand: 1 })
    first.unmount()
    // the same question, answered on the felt
    const { onAction } = await table(view)
    await userEvent.click(button(await read(0, 'Rodada de gala'), 'Jogar'))
    await screen.findByRole('dialog', { name: 'Para qual mão?' })
    await userEvent.click(targetNow('hand-0'))
    expect(onAction).toHaveBeenLastCalledWith({ kind: 'play_card', index: 0, hand: 0 })
  })

  it('a bust offers Deixar and Usar seguro, which plays the card; no Render plate', async () => {
    const { onAction } = await table(own('insurance_bust', 9))
    expect(bar().getAllByRole('button').map((b) => b.textContent)).toEqual(['Deixar', 'Usar seguro'])
    await userEvent.click(bar().getByRole('button', { name: 'Usar seguro' }))
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0 })
  })

  it('the bar has no Render: the finger\'s line from my circle plays the Bandeira branca I hold', async () => {
    const { onAction } = await table(own('flag_mine_last', 11))
    expect(bar().queryByRole('button', { name: 'Render' })).toBeNull()
    const s = sceneOf()!, cv = document.querySelector('canvas')!, c = s.layout!
    const [x, y] = s.renderer.toScreen(c.my.circle[0], 0, c.my.circle[1])
    fireEvent.pointerDown(cv, { pointerId: 1, clientX: x, clientY: y })
    fireEvent.pointerMove(window, { pointerId: 1, clientX: x - 80, clientY: y + 2 })
    expect(screen.getByTestId('drag-label')).toHaveTextContent('Render')
    fireEvent.pointerUp(window, { pointerId: 1, clientX: x - 80, clientY: y + 2 })
    expect(onAction).toHaveBeenCalledWith({ kind: 'play_card', index: 0 })
  })

  it('a refusal brings the card and the plates back, and my turn\'s end closes what I was reading', async () => {
    const view = own('gala_win', 8)
    const { onAction, rerender } = await table(view)
    await userEvent.click(button(await read(0, 'Rodada de gala'), 'Jogar'))
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(sceneOf()!.table!.picked).toBe(0)
    rerender(view, { refused: { code: 'ILLEGAL_ACTION', message: 'no' } })
    await vi.waitFor(() => expect(sceneOf()!.table).toMatchObject({ open: false, picked: null }))
    expect(bar().getByRole('button', { name: 'Pedir' })).toBeEnabled()
    await read(0, 'Rodada de gala')
    // the server played for me
    const later = own('gala_win', 8)
    later.turn = { seat: 3, hand: 0 }
    later.you = { ...later.you!, legal: [], playable_cards: [] }
    later.seats[2]!.hands[0]!.stood = true
    rerender(later)
    await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sceneOf()!.table).toMatchObject({ open: false, picked: null })
  })

  it('while I read, two taps on the felt ask for no card, and Escape steps back', async () => {
    const { onAction } = await table(own('gala_win', 8))
    await read(0, 'Rodada de gala')
    const cv = document.querySelector('canvas')!
    for (let k = 0; k < 2; k++) { fireEvent.pointerDown(cv, { pointerId: 1, clientX: 60, clientY: 400 }); fireEvent.pointerUp(window, { pointerId: 1, clientX: 60, clientY: 400 }) }
    expect(onAction).not.toHaveBeenCalled()
    expect(sceneOf()!.table).toMatchObject({ open: false, picked: null })
    await read(0, 'Rodada de gala')
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(sceneOf()!.table!.open).toBe(true)
    await userEvent.keyboard('{Escape}')
    expect(sceneOf()!.table!.open).toBe(false)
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

describe('BlackjackEngineTable: the cards in play under the own-turn rules', () => {
  const panel = () => screen.queryByRole('dialog')

  it('with no rule of the table on, the cartouche says the round and the corner hides it', async () => {
    const { rerender } = await table(own('gala_win', 8))
    await vi.waitFor(() => expect(cartouche()).toHaveTextContent(/^Rodada 3 de 10A mesa joga as regras da casa$/))
    expect(document.querySelector('.bj-round')).toHaveAttribute('hidden')
    // a rule takes the cartouche: the corner says the round
    rerender(own('drunk_bot', 7))
    await vi.waitFor(() => expect(cartouche()).toHaveTextContent(/^Dealer bêbado/))
    expect(document.querySelector('.bj-round')).not.toHaveAttribute('hidden')
    expect(document.querySelector('.bj-round')).toHaveTextContent('Rodada 3 de 10')
  })

  it('says "você" for a rule I played, and fits three rules of the table on its line', async () => {
    const { rerender } = await table(own('two_collective', 11))
    await vi.waitFor(() => expect(cartouche()).toHaveTextContent('Bêbado 15 + Limite 25Quem jogou: A Rocha, você'))
    expect(cartouche()).not.toHaveAttribute('data-long')
    const all = own('two_collective', 11)
    all.events.active.push({ ...all.events.active[0]!, id: 'blackjack.cursed_card', params: {}, remaining: 2, owner: 3 })
    rerender(all)
    await vi.waitFor(() => expect(cartouche()).toHaveTextContent('Bêbado 15 + Limite 25 + Maldição'))
    expect(cartouche()).toHaveAttribute('data-long')
  })

  it('names the rule in play and who played it', async () => {
    await table(own('drunk_bot', 9))
    await vi.waitFor(() => expect(cartouche()).toHaveTextContent('Dealer bêbadoO dealer para no 15 · Davi'))
  })

  it('a tap on the cartouche reads its rules in turn, with who played each; Voltar closes', async () => {
    await table(own('two_collective', 11))
    const read = await screen.findByRole('button', { name: 'Ler a regra em jogo' })
    await userEvent.click(read)
    expect(panel()).toHaveAccessibleName('Dealer bêbado')
    expect(panel()).toHaveTextContent('Quem jogou: A Rocha')
    expect(within(panel()!).queryByRole('button', { name: 'Jogar' })).toBeNull()
    expect(sceneOf()!.world.cards.get(READ_KEY)?.code).toBe('blackjack.drunk_dealer')
    await userEvent.click(read)
    expect(panel()).toHaveAccessibleName('Limite móvel')
    expect(panel()).toHaveTextContent('Você jogou')
    await userEvent.click(within(panel()!).getByRole('button', { name: 'Voltar' }))
    expect(panel()).toBeNull()
    expect(sceneOf()!.world.cards.has(READ_KEY)).toBe(false)
  })

  it('with none on, there is no rule to read', async () => {
    await table(own('gala_win', 8))
    expect(screen.queryByRole('button', { name: 'Ler a regra em jogo' })).toBeNull()
  })

  it("a tap on a marked player's tag reads the card that left the mark", async () => {
    await table(own('gala_bot', 9))
    await userEvent.click(await target('seat-1'))
    expect(panel()).toHaveAccessibleName('Rodada de gala')
    expect(panel()).toHaveTextContent('Quem jogou: A Rocha')
    // no other seat has one to read
    expect(screen.queryByTestId('key-target-seat-3')).toBeNull()
  })

  it("a tap on the Draft's stake reads it", async () => {
    const view = own('gala_win', 8)
    view.draft = { enabled: true, stake: 'blackjack.joker' }
    await table(view)
    await userEvent.click(await target('stake'))
    expect(panel()).toHaveAccessibleName('Curinga')
    expect(panel()).toHaveTextContent('Prêmio do Draft: vai para quem vencer a partida')
  })

  it('stays up through a view, and gives way to my own cards', async () => {
    const { rerender } = await table(own('two_collective', 9))
    await userEvent.click(await screen.findByRole('button', { name: 'Ler a regra em jogo' }))
    expect(panel()).toHaveAccessibleName('Dealer bêbado')
    const next = own('two_collective', 9)
    next.seats[4]!.chips -= 1
    rerender(next)
    await new Promise((r) => setTimeout(r, 60))
    expect(panel()).toHaveAccessibleName('Dealer bêbado')
    await userEvent.click(await target('chaos-hand'))
    expect(panel()).toBeNull()
    expect(sceneOf()!.table!.open).toBe(true)
  })

  it('Escape or a tap on the felt closes it, and a finger on the felt asks for nothing meanwhile', async () => {
    const { onAction } = await table(own('two_collective', 9))
    const read = await screen.findByRole('button', { name: 'Ler a regra em jogo' })
    await userEvent.click(read)
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(panel()).toBeNull()
    await userEvent.click(read)
    fireEvent.pointerDown(document.querySelector('canvas')!, { pointerId: 1, clientX: 60, clientY: 400 })
    fireEvent.pointerUp(window, { pointerId: 1, clientX: 60, clientY: 400 })
    expect(panel()).toBeNull()
    expect(onAction).not.toHaveBeenCalled()
  })

  it('a card dealt to me while my cards are open closes them', async () => {
    const { rerender } = await table(own('deal_round_2', 11))
    await userEvent.click(await target('chaos-hand'))
    expect(await target('chaos-0')).toBeInTheDocument()
    rerender(own('deal_round_2', 12))
    await vi.waitFor(() => expect(screen.getByTestId('key-target-chaos-hand')).toBeInTheDocument())
  })
})

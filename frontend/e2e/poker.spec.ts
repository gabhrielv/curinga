import { expect, test, type Locator, type Page } from '@playwright/test'
import { createRoom, expectNoSideScroll, newPlayer, playPokerUntilPodium, signInAsGuest, winners } from './fixtures'

interface ChaosPlay { hand: string; card: string; choice: string | null }

const amount = (text: string) => Number(text.replace(/\D/g, ''))
const ready = async (locator: Locator) =>
  (await locator.isVisible().catch(() => false)) && (await locator.isEnabled().catch(() => false))

// The poker table is one WebGL canvas: these matches run on this machine's GPU (PW_GPU=1).
test.skip(!process.env.PW_GPU, 'the poker table draws on the GPU: PW_GPU=1')

/**
 * Plays my poker seat to the podium. On my turn I first play every chaos card I may play, at its first
 * chance, taking the first choice offered (an Espiã's first opponent; a Coringa's first board card,
 * should one ever be played after the flop), then check, call no more than the big blind, or fold to
 * any raise. A card's first chance is my first turn of the hand, before the flop, so a Coringa waits
 * for the flop's chooser; to get there I call raises of up to 10 big blinds in that hand only (the
 * bots raise most hands), and the chooser takes the first flop card. Each card played must show in
 * the cartouche as mine.
 */
async function playChaosUntilPodium(page: Page): Promise<ChaosPlay[]> {
  const podium = page.getByRole('heading', { name: 'Pódio' })
  const plates = page.getByRole('group', { name: 'Suas ações' })
  const cartouche = page.getByRole('status', { name: 'Caos' })
  const mine = (card: string) => expect(cartouche).toHaveText(new RegExp(`${card} \\([^)]*você`))
  const chooser = page.getByRole('dialog', { name: 'Escolha a carta que vira o seu curinga' })
  const choice = page.getByRole('dialog', { name: /^(Quem você quer espiar\?|Qual carta da mesa vira o seu curinga\?)$/ })
  // my chaos cards: the plates' buttons on the desktop; on the phone they stand on the felt, and a tap there opens them
  const phone = page.viewportSize()!.width <= 500
  const playable = phone
    ? page.locator('[data-testid^="key-target-chaos-"]').first()
    : page.getByRole('group', { name: 'Suas cartas de caos' }).locator('button:not([disabled])').first()
  const fold = plates.getByRole('button', { name: 'Desistir', exact: true })
  const check = plates.getByRole('button', { name: 'Passar', exact: true })
  const call = plates.getByRole('button', { name: /^Pagar [\d.]+$/ })
  const hand = async () => (await page.getByText(/^Mão \d+ de 30$/).textContent())!
  // RF-5: an open choice must fit a 360 px phone too.
  const noSideScroll = async () => { if (page.viewportSize()!.width <= 400) await expectNoSideScroll(page) }
  const plays: ChaosPlay[] = []
  let wildWaits: string | null = null // the hand in which my preflop Coringa waits for the flop

  while (!(await podium.isVisible().catch(() => false))) {
    await expect(page.getByRole('alert')).toHaveCount(0)
    if (await chooser.isVisible().catch(() => false)) {
      // My preflop Coringa: the flop is out and the hand waits for me to pick my wild among its cards.
      const now = await hand()
      await mine('Coringa')
      await noSideScroll()
      const first = chooser.getByRole('button').first()
      const picked = await first.getAttribute('aria-label')
      await first.click()
      await expect(chooser).toBeHidden()
      plays.push({ hand: now, card: 'Coringa (escolha no flop)', choice: picked })
      wildWaits = null
      continue
    }
    if (!(await ready(fold))) {
      await page.waitForTimeout(200)
      continue
    }
    const now = await hand()
    if (await ready(playable)) {
      const card = phone ? (await playable.getAttribute('title'))! : (await playable.textContent())!.trim()
      await playable.click()
      await page.getByRole('dialog', { name: card }).getByRole('button', { name: 'Jogar a carta' }).click()
      let picked: string | null = null
      if (await choice.isVisible({ timeout: 1_000 }).catch(() => false)) {
        await noSideScroll()
        const first = choice.getByRole('button', { name: /^Espiar |vira o seu curinga$/ }).first()
        picked = await first.getAttribute('aria-label')
        await first.click()
      }
      await mine(card)
      if (card === 'Coringa' && !picked) wildWaits = now
      plays.push({ hand: now, card, choice: picked })
      continue
    }
    const big = amount((await page.getByText(/· Blinds [\d.]+\/[\d.]+$/).textContent())!.split('/')[1]!)
    const limit = wildWaits === now ? 10 * big : big
    if (await ready(check)) await check.click().catch(() => {})
    else if ((await ready(call)) && amount((await call.getAttribute('aria-label')) ?? (await call.textContent())!) <= limit) {
      await call.click().catch(() => {})
    } else await fold.click().catch(() => {})
    await page.waitForTimeout(200)
  }
  await page.getByRole('button', { name: 'Pular' }).waitFor({ state: 'detached', timeout: 15_000 }).catch(() => {})
  await page.getByRole('dialog', { name: 'Vitória' }).getByRole('button', { name: 'Continuar' })
    .click({ timeout: 8_000 }).catch(() => {})
  return plays
}

test('two friends and four bots play poker on the engine table to the podium, and the seed verifies', async ({ page, browser }, testInfo) => {
  test.setTimeout(1_800_000) // up to 30 hands at six seats, each staged in real time on two tables sharing the GPU
  await signInAsGuest(page)
  // Six seats: the fullest table must fit a 360 px phone without side scroll.
  const roomPath = await createRoom(page, { game: 'Poker', seats: 6, mode: 'Aleatórias' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()

  const friendContext = await newPlayer(browser, testInfo)
  const friend = await friendContext.newPage()
  const friendName = await signInAsGuest(friend)
  await friend.goto(roomPath)
  await friend.getByRole('button', { name: 'Sentar' }).first().click()
  await expect(page.getByText(friendName)).toBeVisible()

  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText('Mão 1 de 30')).toBeVisible()
  await expect(friend.getByText('Mão 1 de 30')).toBeVisible()
  // The bot seat carries its personality's name, and each player sees their own two cards.
  await expect(page.getByText(/^A Rocha: /)).toHaveCount(1)
  await expect(page.getByText(/^Suas cartas: .+, .+$/)).toHaveCount(1)
  await expectNoSideScroll(page)

  const [host, guest] = await Promise.all([playPokerUntilPodium(page), playPokerUntilPodium(friend)])
  expect(host.actions + guest.actions).toBeGreaterThan(0)
  if (testInfo.project.name === 'phone') expect(host.sideScrollChecks).toBeGreaterThan(0)
  expect((await winners(page)).length).toBeGreaterThan(0)

  // The seed is revealed at the end and both players' browsers check it against the commitment.
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
  await expect(friend.getByText('✓ Partida verificada')).toBeVisible()
  await friendContext.close()
})

test('a match with chaos on plays every card it is dealt to the podium', async ({ page }, testInfo) => {
  test.setTimeout(900_000) // the table stages every hand in real time
  // Every error envelope the server sends this browser, whether or not a toast shows it.
  const errors: string[] = []
  page.on('websocket', (socket) => socket.on('framereceived', ({ payload }) => {
    const text = typeof payload === 'string' ? payload : payload.toString()
    try {
      if ((JSON.parse(text) as { type?: string }).type === 'error') errors.push(text)
    } catch { /* not JSON */ }
  }))
  await signInAsGuest(page)
  // Three seats against two bots: an Espiã asks whom to spy while both are in the hand.
  await createRoom(page, { game: 'Poker', seats: 3, mode: 'Aleatórias', chips: 2000, hands: 30 })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await expect(page.getByText('Mão 1 de 30')).toBeVisible()

  // Folding to any raise keeps me in the match to hand 3, where the first chaos cards are dealt.
  const plays = await playChaosUntilPodium(page)
  testInfo.annotations.push({ type: 'chaos plays', description: JSON.stringify(plays) })
  console.log(`[${testInfo.project.name}] chaos plays: ${JSON.stringify(plays)}`)
  expect(plays.length).toBeGreaterThan(0)
  expect(errors).toEqual([])
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect((await winners(page)).length).toBeGreaterThan(0)
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
})

import { expect, test, type Page } from '@playwright/test'
import { expectNoSideScroll, GONE, recordIntents, signInAsGuest } from './fixtures'
import {
  accountSeal, expectStill, expectWhole, giveUpChess, goTo, GPU, ledger, openRunAt, openStops, paper, play21, playFight, playPoker,
} from './run-fixtures'

// The solo run on its own page, through the real server (spec F4 §13). Each test puts a new guest's run at the moment it is
// about; the last one plays a run from its first page until it ends.

test.setTimeout(180_000)

const sum = (page: Page) => page.getByTestId('sum')

test('a run begins on the hub, is put away and goes on', async ({ page }) => {
  await signInAsGuest(page)
  await page.getByRole('link', { name: 'Nova run' }).click()
  // a creditor's terms, and back to the House's
  await page.getByRole('button', { name: 'Próximo credor' }).click()
  await expect(page.getByRole('heading', { name: 'O Banco' })).toBeVisible()
  await page.getByRole('button', { name: 'Credor anterior' }).click()
  await expect(page.getByRole('heading', { name: 'A Casa' })).toBeVisible()
  await expectStill(page)
  await page.getByRole('button', { name: 'Abrir a conta' }).click()
  await expect(paper(page, 'Para começar')).toBeVisible()
  await expectStill(page)
  await expectWhole(page)
  await paper(page).getByRole('button', { name: /Crédito maior/ }).click()
  await expect(paper(page, 'Esta run fica neste navegador')).toBeVisible()
  await expectWhole(page)
  await paper(page).getByRole('button', { name: 'Agora não' }).click()
  await expect(paper(page)).toHaveCount(0)
  await expect(page.getByText('55.000')).toBeVisible()
  await expectStill(page)

  await page.getByRole('button', { name: 'Pausa da run' }).click()
  await paper(page).getByRole('button', { name: 'Guardar e sair' }).click()
  await expect(page.getByRole('region', { name: 'Run solo' })).toContainText('Você deve nada à Casa, de 55.000.')
  await expectNoSideScroll(page)
  await page.getByRole('link', { name: 'Continuar a run' }).click()
  await expect(ledger(page)).toBeAttached()
  await expect(openStops(page).first()).toBeVisible()
})

test('a fight of the 21: the cards that arrive, one asked of the house, and the account after it', async ({ page }) => {
  test.skip(GPU && page.viewportSize()!.width < 700, 'the phone with a GPU plays the engine table: e2e/run-pause.spec.ts')
  const intents = recordIntents(page)
  await openRunAt(page, 'blackjack')
  await goTo(page, openStops(page, /21/).first())
  // asked once I have seen my cards, and kept
  await page.getByRole('button', { name: /^Apostar \d+$/ }).click()
  await expect(accountSeal(page)).toBeVisible()
  await expect.poll(async () => {
    if (!(await paper(page).count())) await accountSeal(page).click(GONE).catch(() => {})
    const ask = paper(page).getByRole('button', { name: /^Pedir carta/ })
    if (await ask.isEnabled(GONE).catch(() => false)) return true
    // a natural, or a round already over: the next one
    await page.keyboard.press('Escape')
    await play21(page)
    return false
  }, { timeout: 90_000, intervals: [300] }).toBe(true)
  await paper(page).getByRole('button', { name: /^Pedir carta/ }).click()
  await page.getByRole('region', { name: 'A casa oferece' }).getByRole('button', { name: /^Ficar com/ }).first().click()
  await expect.poll(() => intents).toEqual(expect.arrayContaining(['ask_card', 'take_card']))

  await playFight(page, play21)
  await expect(paper(page, /^(Você venceu|Você perdeu|Empate)$/)).toBeVisible()
  await expect(paper(page)).toContainText('1 carta pedida')
  await expectStill(page)
  await expectWhole(page)
  await paper(page).getByRole('button', { name: 'Voltar ao livro' }).click()
  await expect(ledger(page).getByRole('button', { name: /você está aqui/ })).toBeVisible()
})

test('a fight of the chess given up is written in the debt', async ({ page }) => {
  await openRunAt(page, 'chess')
  await goTo(page, openStops(page, /xadrez/).first())
  await giveUpChess(page)
  await page.getByRole('button', { name: 'Ver a conta', exact: true }).click()
  await expect(paper(page, 'Você perdeu')).toBeVisible()
  await expect(paper(page)).toContainText('Sem pedir carta')
  await expect(sum(page)).toHaveText('15.000')
  await expectWhole(page)
  await paper(page).getByRole('button', { name: 'Voltar ao livro' }).click()
  await expect(paper(page)).toHaveCount(0)
  await expect(openStops(page).first()).toBeVisible()
  await expectStill(page)
})

test('a fight of the poker, to the last chip', async ({ page }) => {
  test.skip(!GPU, 'the poker table draws on the GPU: PW_GPU=1')
  await openRunAt(page, 'poker')
  await goTo(page, openStops(page, /poker/).first())
  await playFight(page, playPoker)
  await expect(paper(page, /^(Você venceu|Você perdeu)$/)).toBeVisible()
  await paper(page).getByRole('button', { name: 'Voltar ao livro' }).click()
  await expect(openStops(page).first()).toBeVisible()
})

test('a deal is chosen, signed and stamped among my seals', async ({ page }) => {
  await openRunAt(page, 'deal')
  await expect(paper(page, 'A elite paga em acordo')).toBeVisible()
  const seals = page.getByRole('button', { name: /^Acordo: / }), had = await seals.count()
  await expectWhole(page)
  await paper(page).locator('.desk-term').first().click()
  await expect(paper(page).getByRole('heading', { name: 'Em troca' })).toBeVisible()
  const price = paper(page).locator('.desk-appear .desk-term:not([data-state])').first()
  if (await price.isVisible().catch(() => false)) await price.click()
  await expectWhole(page)
  await paper(page).getByRole('button', { name: 'Assinar' }).click()
  await expect(seals).toHaveCount(had + 1)
  await expect(paper(page)).toHaveCount(0)
  await expectStill(page)
})

test('the shop sells for less in exchange for something, and takes what I owe', async ({ page }) => {
  await openRunAt(page, 'shop')
  await expect(paper(page, 'A loja')).toBeVisible()
  await expectWhole(page)
  await paper(page).getByRole('button', { name: /^Pagar 12\.000$/ }).click()
  await expect(page.getByText('nada', { exact: true })).toBeVisible()
  await paper(page).getByRole('button', { name: /^Comprar / }).first().click()
  await expect(paper(page, 'Comprar o acordo')).toBeVisible()
  await expectWhole(page)
  await expectStill(page)
  await paper(page, 'Comprar o acordo').getByRole('button', { name: 'Voltar' }).click()
  await paper(page, 'A loja').getByRole('button', { name: 'Sair da loja' }).click()
  await expect(openStops(page).first()).toBeVisible()
})

test('a night of rest takes from the debt', async ({ page }) => {
  await openRunAt(page, 'rest')
  await expect(paper(page, 'Descanso')).toBeVisible()
  await expectWhole(page)
  await paper(page).getByRole('button', { name: /^Dormir/ }).click()
  await paper(page).getByRole('button', { name: 'Seguir' }).click()
  await expect(paper(page)).toHaveCount(0)
  await expect(page.locator('.desk-debt')).not.toHaveText('21.000')
  await expectStill(page)
})

test('an envelope is opened, answered and left', async ({ page }) => {
  await openRunAt(page, 'event')
  await expect(paper(page)).toBeVisible()
  await expectWhole(page)
  await expectStill(page)
  await paper(page).locator('.desk-choices .desk-term:not([data-state])').last().click()
  await expect.poll(async () => {
    const go = paper(page).getByRole('button', { name: 'Seguir' })
    if (await go.isVisible().catch(() => false)) await go.click(GONE).catch(() => {})
    return paper(page).count()
  }).toBe(0)
  await expect(openStops(page).first()).toBeVisible()
})

test('a debt past the limit ends the run, with its seed checked here, and another begins', async ({ page }) => {
  await openRunAt(page, 'debt')
  await goTo(page, openStops(page, /xadrez/).first())
  await giveUpChess(page)
  await page.getByRole('button', { name: 'Ver a conta', exact: true }).click()
  // the account says how, then the ledger closes
  await expect(paper(page, 'Você perdeu')).toBeVisible()
  await expect(sum(page)).toHaveText('70.000')
  await paper(page).getByRole('button', { name: 'Voltar ao livro' }).click()
  await expect(page.getByRole('heading', { name: 'Cobrado' })).toBeVisible()
  await expect(page.getByText(/^A dívida passou do limite no andar 1\.$/)).toBeVisible()
  await expect(page.getByText('Run conferida no seu navegador')).toBeVisible()
  await expectStill(page)
  const again = page.getByRole('button', { name: 'Dever de novo' })
  await expect(again).toBeInViewport({ ratio: 1 })
  await again.click()
  await expect(page.getByRole('button', { name: 'Abrir a conta' })).toBeEnabled()
  await page.getByRole('button', { name: 'Voltar ao início' }).click()
  await expect(page.getByRole('link', { name: 'Nova run' })).toBeVisible()
})

test('losing to a boss ends the run, whatever I owe', async ({ page }) => {
  await openRunAt(page, 'boss')
  await goTo(page, openStops(page, /Boss/).first())
  await giveUpChess(page)
  await page.getByRole('button', { name: 'Ver a conta', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Cobrado' })).toBeVisible()
  await expect(page.getByText(/ficou com a sua conta/)).toBeVisible()
  await expectStill(page)
})

test('a boss beaten pays, and the next act opens', async ({ page }) => {
  await openRunAt(page, 'share')
  await expect(paper(page, 'A sua parte')).toBeVisible()
  await expectWhole(page)
  await paper(page).locator('.desk-plate.part').first().click()
  await expect(paper(page, 'O acordo do boss')).toBeVisible()
  await paper(page).getByRole('button', { name: 'Recusar' }).click()
  await expect(page.getByRole('list', { name: 'Mapa do ato 2' })).toBeAttached()
  await expectStill(page)
})

/** One step of whatever is in front of me on the desk or on a table. What it was, or null when nothing was ready. */
async function step(page: Page): Promise<string | null> {
  const click = async (name: string | RegExp) => {
    const button = page.getByRole('button', { name, exact: typeof name === 'string' }).first()
    if (!(await button.isVisible().catch(() => false)) || !(await button.isEnabled(GONE).catch(() => false))) return false
    return button.click(GONE).then(() => true, () => false)
  }
  if (await click('Ver a conta')) return 'account'
  if (await page.locator('.chess-table').isVisible()) return (await click('Desistir da luta')) || (await click('Perder a luta?')) ? 'chess' : null
  if (await page.locator('.pk-stage').isVisible()) return (await playPoker(page)) ? 'poker' : null
  if (await accountSeal(page).isVisible()) return (await play21(page)) ? '21' : null
  if (await paper(page).count()) {
    const title = (await paper(page).last().getByRole('heading').first().textContent(GONE).catch(() => '')) ?? ''
    if (title === 'Descanso' && (await click(/^Dormir/))) return title
    if (title === 'A loja' && (await click(/^Pagar [\d.]+$/))) return title
    if (title === 'A sua parte') return (await page.locator('.desk-plate.part').first().click(GONE).then(() => true, () => false)) ? title : null
    for (const name of ['Voltar ao livro', 'Aceitar a derrota', 'Seguir', 'Recusar', 'Sair da loja', 'Agora não', /^(Jogar|Entrar|Abrir|Apostar a vida)$/, /Crédito maior/]) if (await click(name)) return title
    return (await page.locator('.desk-choices .desk-term:not([data-state])').last().click(GONE).then(() => true, () => false)) ? title : null
  }
  // what heals first; a poker fight only when nothing else is open
  for (const kind of [/Descanso/, /Loja/, /Evento/, /21/, /xadrez/, /./]) {
    const stop = openStops(page, kind).first()
    if (await stop.isVisible().catch(() => false)) return (await stop.click(GONE).then(() => true, () => false)) ? 'map' : null
  }
  return null
}

test('a run is played until it ends, and nothing on the way holds it up', async ({ page }) => {
  test.skip(!GPU || page.viewportSize()!.width < 700, 'its poker draws on the GPU, and a phone with one plays the 21 by hand: PW_GPU=1 on the desktop')
  test.setTimeout(900_000)
  await signInAsGuest(page)
  await page.goto('/run')
  await page.getByRole('button', { name: 'Abrir a conta' }).click()
  const ended = page.getByRole('heading', { name: /^(Cobrado|A conta fechou)$/ }), seen: string[] = []
  let still = Date.now()
  while (!(await ended.isVisible().catch(() => false))) {
    const did = await step(page)
    if (did) { seen.push(did); still = Date.now() }
    expect(Date.now() - still, `nothing to do after ${seen.slice(-5).join(', ')}`).toBeLessThan(90_000)
    if (did === 'map') await expectStill(page)
    await page.waitForTimeout(200)
  }
  expect(seen).toContain('account')
  await expect(page.getByText('Run conferida no seu navegador')).toBeVisible()
})

import { expect, test, type Page } from '@playwright/test'
import { expectNoSideScroll, newPlayer, signInAsGuest } from './fixtures'

async function createChessRoom(page: Page, opts: { chaos: boolean; level?: 'Iniciante' | 'Clube' | 'Forte' }): Promise<string> {
  await page.getByRole('button', { name: 'Criar sala' }).click()
  await page.getByRole('button', { name: 'Xadrez', exact: true }).click()
  await page.getByRole('button', { name: opts.chaos ? 'Aleatórias' : 'Desligadas', exact: true }).click()
  if (opts.level) await page.getByRole('combobox', { name: 'Nível da IA' }).selectOption({ label: opts.level })
  await page.getByRole('button', { name: 'Criar sala' }).last().click()
  await expect(page).toHaveURL(/\/r\/[A-Za-z0-9_-]{43}$/)
  return new URL(page.url()).pathname
}

/** PW_GPU=1: Chrome draws on the GPU and the 3D table plays; without it, the flat board. */
const GPU = Boolean(process.env.PW_GPU)

/** The table is up, on the board this run is meant to test: the 3D one (its pieces baked) or the flat one. */
async function tableReady(page: Page): Promise<void> {
  await expect(page.locator('.chess-table')).toBeVisible()
  await expect(page.locator('.chess-loading')).toHaveCount(0, { timeout: 120_000 })
  await expect(page.locator(GPU ? '.chess-squares' : '.chess-flat')).toBeAttached()
}

const book = (page: Page) => page.getByRole('region', { name: 'Caderno com as jogadas e os eventos de caos' })
/** The moves the score book holds (white's and black's cells). */
const plies = async (page: Page) => (await book(page).getByRole('cell').allTextContents()).filter(Boolean).length

const squares = (page: Page) => page.locator('.chess-sq, .chess-flat [role="gridcell"]')

/** Nothing on the table covers anything else (plates, cartouche, actions, corner, board, book), leaves the
 * screen, or is cut. */
async function expectHudClear(page: Page): Promise<void> {
  const boxes = await page.locator('.chess-chaos, .chess-next, .chess-opp, .chess-me, .chess-actions, .chess-corner, .chess-flat, .chess-flat-book, .chess-plaque')
    .evaluateAll((els) => els.filter((e) => e.getClientRects().length > 0).map((e) => {
      const r = e.getBoundingClientRect()
      return { name: e.className, x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }
    }))
  // Bugs found while testing (24/12/2026): with the pause button beside it the phone's cartouche cut the card's
  // name, a third card's name left its plaque, and the flat board's row of cards went under the screen.
  const { width, height } = page.viewportSize()!
  for (const box of boxes) expect(box.x0 >= -1 && box.y0 >= -1 && box.x1 <= width + 1 && box.y1 <= height + 1, `${box.name} leaves the screen`).toBe(true)
  const cut = await page.locator('.chess-chaos-name > span:last-child, .chess-plaque-read span').evaluateAll((els) => els.filter((e) => {
    const line = e.getBoundingClientRect(), frame = e.closest('.chess-chaos, .chess-plaque')!.getBoundingClientRect()
    return line.left < frame.left || line.right > frame.right || line.top < frame.top || line.bottom > frame.bottom
  }).map((e) => e.textContent))
  expect(cut, 'names cut').toEqual([])
  // Bug found while testing (24/12/2026): "Branco · bot do…" on the phone, once the other side held cards.
  // What has no room there is left out, never cut.
  const short = await page.locator('.chess-opp .what').evaluateAll((els) => els.filter((e) => {
    const text = document.createRange(), box = e.getBoundingClientRect()
    text.selectNodeContents(e)
    return [...text.getClientRects()].some((r) => r.width > 0 && r.top < box.bottom - 1 && r.right > box.right + 1)
  }).map((e) => e.textContent))
  expect(short, 'the other side\'s plate is cut').toEqual([])
  // Bug found while testing (24/12/2026): two cards at work beside a name pushed the phone's clock past the edge, and
  // the table could be scrolled to it, sideways.
  const out = await page.locator('.chess-opp > *, .chess-me > *').evaluateAll((els) => els.filter((e) => {
    const box = e.getBoundingClientRect()
    return box.width > 1 && (box.right > innerWidth - 8 || box.left < 0)
  }).map((e) => e.className))
  expect(out, 'past the edge of its plate').toEqual([])
  expect(await page.locator('.chess-stage').evaluate((el) => { el.scrollLeft = 50; return el.scrollLeft }), 'the table scrolls sideways').toBe(0)
  /** Two parts of one thing: the cartouche and its tab, the row and the plaques in it. */
  const joined = (a: string, b: string) => /chess-(chaos|next)/.test(a) && /chess-(chaos|next)/.test(b) || /chess-actions/.test(a + b) && /chess-plaque/.test(a + b)
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!, b = boxes[j]!
    if (joined(a.name, b.name)) continue
    const overlap = a.x0 < b.x1 - 1 && b.x0 < a.x1 - 1 && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1
    expect(overlap, `${a.name} covers ${b.name}`).toBe(false)
  }
  // Bug found while testing (18/10/2026): the flat board's empty ranks were squashed.
  const heights = await page.locator('.chess-flat [role="gridcell"]').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))
  if (heights.length) expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(1)
}

/** Bug found while testing (24/12/2026): with four cards at work the cartouche's line took two rows, and its tab went
 * over the other side's name. No match can be counted on to have that many, so their line is written in. */
async function expectManyCardsClear(page: Page): Promise<void> {
  const line = page.locator('.chess-chaos-desc'), was = await line.textContent(), five = 'E Coroação 3, Muralha 3, Lava 4, Gelo 4, Troca 3'
  const write = (text: string) => line.evaluate((el, words) => { el.textContent = words }, text)
  await write(`${five}, Muralha 2, Lava 1`)
  await expectHudClear(page)
  await write(five)
  await expectHudClear(page)
  // and what the line says is whole, whatever name is over it
  await expect.poll(() => line.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), { message: 'the line is whole' }).toBe(true)
  await write(was!)
  // three personal cards at work on each side's plate, and a piece or two up
  await page.locator('.chess-opp, .chess-me').evaluateAll((plates) => plates.forEach((plate) => {
    const marks = document.createElement('span')
    marks.className = 'chess-marks extra'
    marks.innerHTML = '<button class="chess-mark"><img alt="" src="/cards/chess/shield.webp" width="22" height="22"><b>3</b></button>'.repeat(3 - plate.querySelectorAll('.chess-mark').length)
    plate.querySelector('.adv')!.before(marks)
  }))
  await expectHudClear(page)
  await page.locator('.chess-marks.extra').evaluateAll((els) => els.forEach((el) => el.remove()))
}

/** Plays one legal move of my side by keyboard on the squares (the table's accessible way) and
 * waits until the server has it (the book holds one move more). The knights go first, then the board
 * in order: pawn moves let the AI mate in a few moves (1.f3 e5 2.g4 Qh4#). */
async function playOneMove(page: Page): Promise<void> {
  await expect(page.locator('.chess-me .status')).toHaveText('Sua vez')
  const before = await plies(page)
  const mine = (await page.locator('.chess-me .what').textContent())?.trim() === 'Branco' ? /branc[oa]/ : /pret[oa]/
  for (let attempt = 0; attempt < 40; attempt++) {
    const all = await squares(page).all()
    const labels = await Promise.all(all.map((s) => s.getAttribute('aria-label')))
    const own = all.map((sq, i) => ({ sq, label: labels[i] ?? '' })).filter((x) => mine.test(x.label))
    const order = [...own.filter((x) => /cavalo/.test(x.label)), ...own.filter((x) => !/cavalo/.test(x.label))]
    for (const { sq } of order) {
      await sq.focus()
      await page.keyboard.press('Enter')
      await page.waitForTimeout(80)
      const dest = page.locator('.chess-sq[aria-label*="lance possível"], .chess-flat [role="gridcell"][aria-label*="lance possível"]')
      if (await dest.count()) {
        await dest.first().focus()
        await page.keyboard.press('Enter')
        // Bug found while testing (24/12/2026): with the Coroação a pawn may promote on its first steps, and
        // the table waits for the piece.
        const promote = page.getByRole('dialog', { name: 'Promover o peão a' }).getByRole('button', { name: 'Dama', exact: true })
        await expect.poll(async () => {
          if (await promote.count()) await promote.click()
          return plies(page)
        }).toBeGreaterThan(before)
        return
      }
    }
    await page.waitForTimeout(300) // the last move may still be landing
  }
  throw new Error('no legal move found')
}

/** Plays the first chaos card of mine that can be played now, and says which. The desktop's plaque has its
 * own Jogar; the phone's opens the rule, where Jogar is. A card that asks for squares comes with a
 * suggestion: one of its squares is changed by hand before confirming, as a player would. */
async function playACard(page: Page): Promise<string | null> {
  await expect(page.locator('.chess-me .status')).toHaveText('Sua vez')
  const card = page.locator('.chess-plaque:not(.idle)').first()
  if (!(await card.count())) return null
  const hand = await page.locator('.chess-plaque').count()
  const read = card.locator('.chess-plaque-read')
  const name = (await read.getAttribute('aria-label'))!.replace('Ler a carta ', '')
  if (await card.locator('.chess-key').count()) await card.locator('.chess-key').click()
  else {
    await read.click()
    await page.getByRole('dialog', { name, exact: true }).getByRole('button', { name: 'Jogar', exact: true }).click()
  }
  const picking = page.getByRole('group', { name: `Escolher onde jogar ${name}` })
  const offers = page.getByRole('radiogroup', { name: 'Transformações oferecidas' })
  const noted = book(page).getByRole('listitem').filter({ hasText: name })
  await expect(picking.or(offers).or(noted).first()).toBeAttached()
  if (await picking.count()) {
    const confirm = picking.getByRole('button', { name: 'Confirmar' })
    const count = /^(\d) de \1$/.exec((await picking.locator('span').textContent())!)?.[1]
    if (count) { // plain squares, counted: Lava, Gelo, Muralha
      const chosen = page.locator('[aria-label$=", escolhida"]')
      await expect(chosen).toHaveCount(Number(count))
      await chosen.first().focus()
      await page.keyboard.press('Enter')
      await expect(picking).toContainText(`${Number(count) - 1} de ${count}`)
      await expect(confirm).toHaveAttribute('aria-disabled', 'true')
      await page.locator('[aria-label$=", pode ser escolhida"]').last().focus()
      await page.keyboard.press('Enter')
      await expect(picking).toContainText(`${count} de ${count}`)
    }
    await confirm.click()
    await expect(picking).toHaveCount(0)
  }
  await expect(offers.or(noted).first()).toBeAttached()
  if (await offers.count()) {
    await offers.getByRole('radio').first().click()
    await page.getByRole('button', { name: 'Confirmar' }).click()
    await expect(offers).toHaveCount(0)
  }
  await expect(noted.first()).toBeAttached()
  await expect(page.locator('.chess-plaque')).toHaveCount(hand - 1)
  return name
}

test('a match against the AI with chaos: moves on the table, a resignation, the seed verified', async ({ page }, testInfo) => {
  await signInAsGuest(page)
  await createChessRoom(page, { chaos: true, level: 'Iniciante' })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await tableReady(page)
  await expect(page.locator('.chess-opp .who')).toHaveText('Bot Iniciante')
  const phone = testInfo.project.name === 'phone'
  await expectHudClear(page)
  // two cards each at the start, the AI's face down
  await expect(page.locator('.chess-me .status')).toHaveText('Sua vez')
  await expect(page.locator('.chess-plaque')).toHaveCount(2)
  await expect(page.locator('.chess-opp .chess-backs, .chess-opp .chess-marks').first()).toBeVisible()
  for (let n = 0; n < 4; n++) { // few: played with no care, the AI once gave mate on the seventh
    await playACard(page)
    await playOneMove(page)
    await expectHudClear(page)
    if (phone) {
      await expectNoSideScroll(page)
      // Bug found while playing (18/10/2026): on the phone, the corner's buttons covered the cartouche.
      const chaos = (await page.locator('.chess-chaos').boundingBox())!
      const corner = (await page.locator('.chess-corner').boundingBox())!
      expect(chaos.x + chaos.width).toBeLessThanOrEqual(corner.x)
    }
  }
  // the score book has my moves (desktop: on the table; phone: full screen from "Jogadas")
  if (phone) {
    await expect(page.locator('.chess-me .status')).toHaveText('Sua vez') // no move lands while it is open
    await page.getByRole('button', { name: 'Jogadas' }).click()
    const sheet = page.getByRole('dialog', { name: 'Caderno com as jogadas e os eventos de caos' })
    await expect(sheet).toBeVisible()
    // Bug found while testing (18/10/2026): the 3D table's page was drawn again on every clock tick,
    // its paper grain shimmering. It is drawn when it opens and when a move lands, not in between.
    const page3d = sheet.locator('canvas')
    await expect(page3d).toHaveCount(GPU ? 1 : 0) // the flat board writes the book as text instead
    if (GPU) {
      // once a landing move is inked, the page stands still for over a second (clock ticks included)
      await expect.poll(async () => {
        const a = await page3d.screenshot()
        await page.waitForTimeout(1200)
        return Buffer.compare(a, await page3d.screenshot())
      }, { timeout: 15_000 }).toBe(0)
    }
    await page.getByRole('button', { name: 'Fechar e jogar' }).click()
  }
  await expect(page.locator('.chess-me .status')).toHaveText('Sua vez')
  // Found in review (18/10/2026): a pause put my running clock back to the turn's start. It stands
  // where it was until the table plays again.
  await page.getByRole('button', { name: 'Pausar' }).click()
  await expect(page.getByRole('dialog', { name: 'Pausado' })).toBeVisible()
  // once the last move's animation lands, the clock shows the server's frozen time and holds it
  const clock = page.locator('.chess-me .chess-ph-clock')
  await expect.poll(async () => {
    const held = await clock.textContent()
    await page.waitForTimeout(2200)
    return held === await clock.textContent()
  }, { timeout: 20_000 }).toBe(true)
  await page.getByRole('button', { name: 'Continuar' }).click()
  await expect(page.locator('.chess-me .status')).toHaveText('Sua vez')
  // a move taken back against the AI: its reply and mine come off the book (a Pressa makes either two)
  const before = await plies(page)
  await page.getByRole('button', { name: 'Voltar lance' }).click()
  await expect.poll(() => plies(page)).toBeLessThanOrEqual(before - 2)
  await expect(page.locator('.chess-me .status')).toHaveText('Sua vez')
  await expectHudClear(page)
  await page.getByRole('button', { name: 'Abandonar' }).click()
  await page.getByRole('button', { name: 'Abandonar' }).click()
  await expect(page.locator('.chess-me .status')).toHaveText('Derrota')
  await page.getByRole('button', { name: 'Voltar à sala' }).click()
  await expect(page.getByRole('heading', { name: 'Pódio' })).toBeVisible()
  await expect(page.getByText('✓ Partida verificada')).toBeVisible()
})

test('two friends play without chaos and agree a draw', async ({ page, browser }, testInfo) => {
  await signInAsGuest(page)
  const roomPath = await createChessRoom(page, { chaos: false })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  const friendContext = await newPlayer(browser, testInfo)
  const friend = await friendContext.newPage()
  const friendName = await signInAsGuest(friend)
  await friend.goto(roomPath)
  await friend.getByRole('button', { name: 'Sentar' }).first().click()
  await expect(page.getByText(friendName)).toBeVisible()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await Promise.all([tableReady(page), tableReady(friend)])
  await expect(page.getByText('Xadrez puro')).toBeVisible()
  const white = (await page.locator('.chess-me .what').textContent())?.trim() === 'Branco' ? page : friend
  const black = white === page ? friend : page
  await playOneMove(white)
  await expect(black.locator('.chess-me .status')).toHaveText('Sua vez')
  await black.getByRole('button', { name: 'Propor empate' }).click()
  await white.getByRole('button', { name: 'Aceitar empate' }).click()
  await expect(page.locator('.chess-me .status')).toHaveText('Empate')
  await expect(friend.locator('.chess-me .status')).toHaveText('Empate')
  await friendContext.close()
})

test('two friends play the chaos cards they are dealt, and read them on the other\'s turn', async ({ page, browser }, testInfo) => {
  await signInAsGuest(page)
  const roomPath = await createChessRoom(page, { chaos: true })
  await page.getByRole('button', { name: 'Sentar' }).first().click()
  const friendContext = await newPlayer(browser, testInfo)
  const friend = await friendContext.newPage()
  const friendName = await signInAsGuest(friend)
  await friend.goto(roomPath)
  await friend.getByRole('button', { name: 'Sentar' }).first().click()
  await expect(page.getByText(friendName)).toBeVisible()
  await page.getByRole('button', { name: 'Começar', exact: true }).click()
  await Promise.all([tableReady(page), tableReady(friend)])
  const white = (await page.locator('.chess-me .what').textContent())?.trim() === 'Branco' ? page : friend
  const black = white === page ? friend : page
  await expect(white.locator('.chess-plaque')).toHaveCount(2)
  await expect(black.locator('.chess-plaque')).toHaveCount(2)
  // black reads a card while white thinks: the whole rule, and why it waits
  await black.locator('.chess-plaque-read').first().click()
  const rule = black.getByRole('dialog')
  await expect(rule).toContainText('A carta entra na sua vez, antes do lance')
  await expect(rule.getByRole('button', { name: 'Jogar', exact: true })).toHaveCount(0)
  await rule.getByRole('button', { name: 'Fechar' }).click()
  // Bug found while testing (24/12/2026): on a narrow phone the two buttons of a card that can be played were wider
  // than its rule, which scrolled sideways.
  await white.locator('.chess-plaque:not(.idle) .chess-plaque-read').first().click()
  await expect(white.getByRole('dialog').getByRole('button', { name: 'Jogar', exact: true })).toBeVisible()
  expect(await white.getByRole('dialog').evaluate((el) => el.scrollWidth - el.clientWidth), 'the rule is too wide').toBe(0)
  await white.getByRole('dialog').getByRole('button', { name: 'Fechar' }).click()
  const played: string[] = []
  for (let n = 0; n < 6; n++) for (const side of [white, black]) {
    for (let card = await playACard(side); card !== null; card = await playACard(side)) {
      played.push(card)
      // the other side sees whose card it was, and its book has it too
      await expect(book(side === white ? black : white).getByRole('listitem').filter({ hasText: card }).first()).toBeAttached()
    }
    await playOneMove(side)
    // a Pressa asks for a second move, unless the first gave check: it is left out here
    const other = side === white ? black : white, stop = side.getByRole('button', { name: 'Encerrar a vez' })
    await expect(async () => {
      if (await stop.count()) await stop.click()
      await expect(other.locator('.chess-me .status')).toHaveText('Sua vez', { timeout: 500 })
    }).toPass()
    // Bug found while testing (24/12/2026): on the phone, the name of whoever played a card pushed the
    // cartouche over the corner's buttons.
    await expectHudClear(side)
    await expectHudClear(other)
  }
  // most of the six dealt; a ground waits for another to go, and a card for the one announced
  expect(played.length, played.join(', ')).toBeGreaterThanOrEqual(3)
  await expectManyCardsClear(white)
  await expectManyCardsClear(black)
  testInfo.annotations.push({ type: 'cards', description: played.join(', ') })
  await friendContext.close()
})

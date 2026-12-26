import { execFileSync, execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, type Locator, type Page } from '@playwright/test'
import { GONE, signInAsGuest } from './fixtures'

const REPO = fileURLToPath(new URL('../..', import.meta.url))
/** PW_GPU=1: the tables are drawn on the GPU. Without it the 21 and the chess are flat, and the poker cannot be played. */
export const GPU = Boolean(process.env.PW_GPU)

export type Scene = 'blackjack' | 'poker' | 'chess' | 'deal' | 'shop' | 'rest' | 'event' | 'debt' | 'boss' | 'share'

/** Puts a new guest's run at one of its moments (app/scripts/stage_run.py) and opens it. The script runs in the
 * compose stack's API; E2E_STAGE names another way to run it, for servers of one's own ("<command> <name> <scene>"). */
export async function openRunAt(page: Page, scene: Scene): Promise<string> {
  const name = await signInAsGuest(page)
  if (process.env.E2E_STAGE) execSync(`${process.env.E2E_STAGE} ${name} ${scene}`, { stdio: 'pipe' })
  else execFileSync('docker', ['compose', 'exec', '-T', 'api', '/app/.venv/bin/python', '-m', 'app.scripts.stage_run', name, scene], { cwd: REPO, stdio: 'pipe' })
  await page.goto('/run')
  await expect(ledger(page)).toBeAttached()
  return name
}

/** Restarts the API under the page: the compose service, or whatever E2E_RESTART_CMD does. */
export function restartApi(): void {
  if (process.env.E2E_RESTART_CMD) execSync(process.env.E2E_RESTART_CMD, { stdio: 'ignore' })
  else execFileSync('docker', ['compose', 'restart', 'api'], { cwd: REPO, stdio: 'ignore' })
}

export const ledger = (page: Page) => page.getByRole('list', { name: /^Mapa do ato \d$/ })
export const paper = (page: Page, name?: string | RegExp) => page.getByRole('dialog', name === undefined ? {} : { name })
export const accountSeal = (page: Page) => page.getByRole('button', { name: 'Pausar e ver a conta' })
/** The stops that I can go to now, of a kind. */
export const openStops = (page: Page, kind: string | RegExp = '') =>
  ledger(page).getByRole('button', { name: /dá para ir/ }).filter({ has: page.locator(':scope') }).and(page.getByRole('button', { name: kind }))

/** The desk is one screen: whatever is laid on it, neither the page nor the desk can be scrolled. */
export async function expectStill(page: Page): Promise<void> {
  const moved = await page.evaluate(() => {
    const out: string[] = []
    for (const el of [document.scrollingElement!, ...document.querySelectorAll('main, .desk')]) {
      el.scrollTo(40, 40)
      if (el.scrollTop > 0 || el.scrollLeft > 0) out.push(`${el.tagName}.${el.className} ${el.scrollLeft},${el.scrollTop}`)
      el.scrollTo(0, 0)
    }
    return out
  })
  expect(moved, 'the desk scrolls').toEqual([])
}

/** Every button of the paper on top is whole on the screen. */
export async function expectWhole(page: Page): Promise<void> {
  const top = paper(page).last()
  for (const button of await top.getByRole('button').all()) {
    if (await button.evaluate((el) => !el.closest('.desk-scroll'))) await expect(button).toBeInViewport({ ratio: 0.99 })
  }
}

/** Taps a stop of the map, and goes in by its paper. */
export async function goTo(page: Page, stop: Locator): Promise<void> {
  await stop.click()
  await expectWhole(page)
  await paper(page).getByRole('button', { name: /^(Jogar|Entrar|Abrir|Apostar a vida)$/ }).click()
}

/** Gives a chess fight up: asked twice, as the table does. */
export async function giveUpChess(page: Page): Promise<void> {
  await expect(page.locator('.chess-loading')).toHaveCount(0, { timeout: 120_000 })
  await page.getByRole('button', { name: 'Desistir da luta' }).click()
  await page.getByRole('button', { name: 'Perder a luta?' }).click()
}

const ready = async (button: Locator) => (await button.isVisible().catch(() => false)) && (await button.isEnabled(GONE).catch(() => false))

/** Plays one step of the 21's flat table, if there is one to play. Whether it did. */
export async function play21(page: Page): Promise<boolean> {
  for (const name of [/^Apostar \d+$/, 'Descartar', 'Usar seguro de estouro', 'Parar']) {
    const button = page.getByRole('button', { name, exact: typeof name === 'string' }).first()
    if (await ready(button)) {
      await button.click(GONE).catch(() => {})
      return true
    }
  }
  return false
}

/** Plays one step of the poker table: everything I have, or a call, or a check. */
export async function playPoker(page: Page): Promise<boolean> {
  for (const name of [/^All-in [\d.]+$/, 'All-in', 'Aumentar', /^Pagar [\d.]+$/, 'Passar']) {
    const button = page.getByRole('button', { name, exact: typeof name === 'string' }).first()
    if (await ready(button)) {
      await button.click(GONE).catch(() => {})
      return true
    }
  }
  return false
}

/** Plays a fight already on the table until its end, and goes back to the desk. */
export async function playFight(page: Page, step: (page: Page) => Promise<boolean>): Promise<void> {
  const out = page.getByRole('button', { name: 'Ver a conta', exact: true })
  while (!(await ready(out))) {
    await step(page)
    await page.waitForTimeout(150)
  }
  await out.click()
}

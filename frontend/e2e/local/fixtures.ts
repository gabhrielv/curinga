import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, test as base, type Page } from '@playwright/test'
import { ledger, type Scene } from '../run-fixtures'

const BACKEND = fileURLToPath(new URL('../../../backend', import.meta.url))

/** Without WebGL the tables are flat, and played by their buttons: quick here, where nothing draws on a GPU. The poker has
 * no flat table: its test turns `webgl` on. */
export const test = base.extend<{ webgl: boolean }>({
  webgl: [false, { option: true }],
  context: async ({ context, webgl }, run) => {
    if (!webgl) await context.addInitScript(() => {
      const getContext = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        return kind.startsWith('webgl') ? null : (getContext as (...args: unknown[]) => unknown).call(this, kind, ...rest)
      } as typeof getContext
    })
    await run(context)
  },
})

/** Writes the browser's save as src/local/save.ts does, on a page of the site that does not run the game. */
export async function putSave(page: Page, document: string): Promise<void> {
  await page.goto('./favicon.svg')
  await page.evaluate(
    (text) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open('curinga', 1)
        request.onupgradeneeded = () => request.result.createObjectStore('save')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const transaction = request.result.transaction('save', 'readwrite')
          transaction.objectStore('save').put(text, 'game')
          transaction.oncomplete = () => {
            request.result.close()
            resolve()
          }
        }
      }),
    document,
  )
}

/** The save of a run at one of its moments (app/scripts/stage_save.py). */
export const saveAt = (scene: Scene): string =>
  execFileSync('uv', ['run', '--no-sync', 'python', '-m', 'app.scripts.stage_save', scene], { cwd: BACKEND, encoding: 'utf8' })

export async function openRunAt(page: Page, scene: Scene): Promise<void> {
  await putSave(page, saveAt(scene))
  await page.goto('./run')
  await expect(ledger(page)).toBeAttached({ timeout: 60_000 })
}

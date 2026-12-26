import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openSave } from './save'

beforeEach(() => vi.stubGlobal('indexedDB', new IDBFactory()))
afterEach(() => vi.unstubAllGlobals())

describe('the save', () => {
  it('is empty the first time', async () => {
    expect(await (await openSave()).read()).toBeNull()
  })

  it('gives back the last document written, the next time it opens too', async () => {
    const save = await openSave()
    await save.write('{"n":1}')
    await save.write('{"n":"é"}')
    expect(await save.read()).toBe('{"n":"é"}')
    expect(await (await openSave()).read()).toBe('{"n":"é"}')
  })

  it('keeps the one before when a write does not finish', async () => {
    const save = await openSave()
    await save.write('before')
    const put = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore, ...args) {
      const request = put.apply(this, args)
      this.transaction.abort() // the tab closed, or there was no room left
      return request
    })
    await expect(save.write('after')).rejects.toBeDefined()
    expect(await save.read()).toBe('before')
    await save.write('later')
    expect(await save.read()).toBe('later')
  })

  it('fails to open where there is no IndexedDB, or where it says no', async () => {
    vi.stubGlobal('indexedDB', undefined)
    await expect(openSave()).rejects.toBeDefined()
    vi.stubGlobal('indexedDB', {
      open: () => {
        const request = { error: new DOMException('no', 'SecurityError') } as unknown as IDBOpenDBRequest
        queueMicrotask(() => request.onerror?.(new Event('error')))
        return request
      },
    })
    await expect(openSave()).rejects.toMatchObject({ name: 'SecurityError' })
  })
})

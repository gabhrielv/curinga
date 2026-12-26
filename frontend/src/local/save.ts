/** The save of the game with no server: one document, in this browser. */
export interface Save {
  read(): Promise<string | null>
  /** Resolves once it is on the disk. It replaces the last one whole, or not at all. */
  write(document: string): Promise<void>
}

const NAME = 'curinga'
const STORE = 'save'
const KEY = 'game'

export async function openSave(): Promise<Save> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  return {
    read: () =>
      new Promise((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(KEY)
        request.onsuccess = () => resolve((request.result as string | undefined) ?? null)
        request.onerror = () => reject(request.error)
      }),
    write: (document) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' })
        transaction.oncomplete = () => resolve()
        transaction.onabort = () => reject(transaction.error ?? new DOMException('not written', 'AbortError'))
        transaction.objectStore(STORE).put(document, KEY)
      }),
  }
}

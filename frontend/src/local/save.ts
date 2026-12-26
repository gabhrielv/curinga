/** The save of the game with no server: one document, in this browser. Whoever opened it last is the
 * one that writes: a tab that slept while another took the game finds out as it tries. */
export interface Save {
  read(): Promise<string | null>
  /** Resolves once it is on the disk. It replaces the last one whole, or not at all. */
  write(document: string): Promise<void>
}

const NAME = 'curinga'
const STORE = 'save'
const KEY = 'game'
const WRITER = 'writer'

export async function openSave(): Promise<Save> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  /** One transaction: all of it is on the disk when it resolves, or none is. */
  const change = (work: (store: IDBObjectStore, transaction: IDBTransaction) => void) =>
    new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' })
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error ?? new DOMException('not written', 'AbortError'))
      work(transaction.objectStore(STORE), transaction)
    })
  const me = `${Date.now()}-${Math.random()}` // crypto.randomUUID is not there on http
  await change((store) => void store.put(me, WRITER))
  return {
    read: () =>
      new Promise((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(KEY)
        request.onsuccess = () => resolve((request.result as string | undefined) ?? null)
        request.onerror = () => reject(request.error)
      }),
    write: (document) =>
      change((store, transaction) => {
        const writer = store.get(WRITER)
        writer.onsuccess = () => {
          if (writer.result === me) store.put(document, KEY)
          else transaction.abort()
        }
      }),
  }
}

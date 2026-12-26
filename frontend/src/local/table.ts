/** The last match table opened here: with no link to come back by, the hub offers it. */
const KEY = 'curinga.table'

export function rememberTable(token: string): void {
  try {
    localStorage.setItem(KEY, token)
  } catch {
    // a browser that keeps nothing: the hub offers nothing
  }
}

export function lastTable(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

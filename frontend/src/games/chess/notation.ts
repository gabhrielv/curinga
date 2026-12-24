/** Algebraic notation for the score book, in the reader's language (spec F3 §5.5): the server
 * sends the structured move, the client writes it. A slide on the Ice is written where the piece
 * ends, with the capture it made (on the square played or knocked out at the end). */

import type { ChessPly } from '../../net/protocol'

const LETTERS: Record<string, Record<string, string>> = {
  'pt-BR': { k: 'R', q: 'D', r: 'T', b: 'B', n: 'C', c: 'Ch', a: 'Ar', z: 'Am', p: '' },
  en: { k: 'K', q: 'Q', r: 'R', b: 'B', n: 'N', c: 'C', a: 'A', z: 'Am', p: '' },
}

export function letters(locale: string): Record<string, string> {
  return LETTERS[locale.startsWith('pt') ? 'pt-BR' : 'en']!
}

/** The move as the book writes it, or '…' when the Fog hides it. */
export function san(ply: ChessPly, locale: string): string {
  if (ply.hidden) return '…'
  const L = letters(locale)
  const cap = Boolean(ply.capture || ply.knocked)
  let s: string
  if (ply.castle) s = ply.castle
  else if (ply.piece === 'p') s = (cap ? ply.from[0] + 'x' : '') + ply.lands + (ply.promotion ? '=' + (L[ply.promotion] ?? ply.promotion.toUpperCase()) : '')
  else s = (L[ply.piece] ?? ply.piece.toUpperCase()) + ply.hint + (cap ? 'x' : '') + ply.lands
  return s + (ply.mate ? '#' : ply.check ? '+' : '')
}

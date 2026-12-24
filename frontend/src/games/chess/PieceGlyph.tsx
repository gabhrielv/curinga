/** A piece as a character, where there is no baked sprite to draw. The three that come with a card are a
 * knight's head with the top of the other piece, as their models are. */

const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
const TOP: Record<string, string> = { c: 'r', a: 'b', z: 'q' }

export function PieceGlyph({ kind, white }: { kind: string; white: boolean }) {
  const top = TOP[kind]
  return (
    <span className={`piece ${white ? 'w' : 'b'}${top ? ' topped' : ''}`} aria-hidden>
      {top && <i>{GLYPH[top]}</i>}{GLYPH[top ? 'n' : kind]}
    </span>
  )
}

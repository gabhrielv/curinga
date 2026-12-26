import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

// Reads the @theme color tokens straight from index.css, so a token edit that breaks
// WCAG AA or drifts from the approved palette fails here (see DESIGN.md §2).
const tokens: Record<string, string> = Object.fromEntries(
  [...css.matchAll(/--color-([\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)].map((m) => [m[1]!, m[2]!.toLowerCase()]),
)

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number]
  return (hi + 0.05) / (lo + 0.05)
}

// [text token, background token]: every pairing DESIGN.md allows for text.
const TEXT_PAIRS: [string, string][] = [
  ['ivory', 'room'],
  ['ivory', 'room-raised'],
  ['ivory', 'felt'],
  ['ivory', 'felt-edge'],
  ['ivory', 'bordeaux'],
  ['ivory-dim', 'room'],
  ['ivory-dim', 'room-raised'],
  ['ivory-dim', 'felt'],
  ['ivory-dim', 'felt-edge'],
  ['gold-light', 'room'],
  ['gold-light', 'felt'],
  ['gold-light', 'felt-edge'],
  ['gold', 'room'],
  ['room', 'gold-light'],
  ['room', 'gold-deep'],
  ['bordeaux-light', 'room'],
  ['danger', 'room'],
  ['danger', 'felt-edge'],
  ['chaos-mint', 'chaos-ink'],
  ['chaos-text', 'chaos-ink'],
  ['chaos-mint', 'felt'],
  ['ceremony', 'boss'],
  ['boss', 'ceremony'],
  ['card-red', 'card'],
  ['card-black', 'card'],
  // A run's desk (§13): each paper token is the darkest patch text may lie on, each cover its lightest.
  ['ink', 'paper'],
  ['ink-soft', 'paper'],
  ['ink-line', 'paper'],
  ['blood', 'paper'],
  ['ink', 'paper-worn'],
  ['ink-soft', 'paper-worn'],
  ['ink-line', 'paper-worn'],
  ['blood-worn', 'paper-worn'],
  ['leather-text', 'cover-casa'],
  ['leather-text', 'cover-banco'],
  ['leather-text', 'cover-sociedade'],
  ['leather-text', 'cover-agiota'],
  ['cover-brass', 'cover-casa'],
  ['cover-silver', 'cover-banco'],
  ['cover-silver', 'cover-sociedade'],
  ['cover-brass', 'cover-agiota'],
]

describe('design tokens', () => {
  it.each(TEXT_PAIRS)('%s text on %s passes WCAG AA (4.5:1)', (text, background) => {
    expect(tokens[text], `--color-${text}`).toBeDefined()
    expect(tokens[background], `--color-${background}`).toBeDefined()
    expect(contrast(tokens[text]!, tokens[background]!)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps the colors approved in the Salle Privée spec (§3.2)', () => {
    expect(tokens).toMatchObject({
      room: '#0c1612',
      felt: '#14583c',
      'felt-edge': '#0a3524',
      gold: '#d4af37',
      'gold-light': '#f3dd92',
      ivory: '#f6efdc',
      bordeaux: '#6b1020',
      'chaos-mint': '#3cffd0',
      'chaos-uv': '#5200ff',
      boss: '#000000',
      ceremony: '#ffc000',
    })
  })

  it('has no tokens left from the swirl room', () => {
    for (const old of ['night', 'orange', 'blue', 'swirl-a']) expect(tokens[old], old).toBeUndefined()
  })
})

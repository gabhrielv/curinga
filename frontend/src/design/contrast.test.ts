import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'
import { MAX_SWIRL_LUMINANCE } from './swirl'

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
  ['ink', 'night'],
  ['ink', 'night-raised'],
  ['ink', 'felt'],
  ['ink-dim', 'night'],
  ['ink-dim', 'night-raised'],
  ['ink-dim', 'felt'],
  ['night', 'orange'],
  ['night', 'red'],
  ['night', 'blue'],
  ['boss', 'gold'],
  ['gold', 'boss'],
  ['danger', 'night'],
  ['danger', 'night-raised'],
  ['danger', 'felt-dark'],
  ['chaos-mint', 'night'],
  ['ink', 'chaos-uv'],
  ['card-red', 'card'],
  ['card-black', 'card'],
]

describe('design tokens', () => {
  it.each(TEXT_PAIRS)('%s text on %s passes WCAG AA (4.5:1)', (text, background) => {
    expect(tokens[text], `--color-${text}`).toBeDefined()
    expect(tokens[background], `--color-${background}`).toBeDefined()
    expect(contrast(tokens[text]!, tokens[background]!)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps Chalk text readable on the brightest swirl pixel', () => {
    // Only Chalk may sit on the swirl (DESIGN.md §2). The CRT film is drawn under the plates
    // and only darkens the swirl, so the shader's luminance cap is the worst case.
    const chalk = luminance(tokens.ink!)
    expect((chalk + 0.05) / (MAX_SWIRL_LUMINANCE + 0.05)).toBeGreaterThanOrEqual(4.5)
  })

  it('keeps the colors approved in the spec (§12)', () => {
    expect(tokens).toMatchObject({
      'swirl-a': '#2a0f3d',
      'swirl-b': '#0e3b2e',
      felt: '#0f5c3a',
      red: '#e0403a',
      blue: '#2f7de1',
      orange: '#f39c28',
      boss: '#000000',
      gold: '#ffc000',
      'chaos-mint': '#3cffd0',
      'chaos-uv': '#5200ff',
    })
  })
})

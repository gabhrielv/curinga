import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { FIGURES, rarityOf, sealOf, stopOf, WAX } from './art'
import fixtures from './dev/fixtures.json'

type Tree = { [key: string]: string | Tree }

const { catalog } = fixtures
const LOCALES: [string, Tree][] = [['pt-BR', ptBR.run], ['en', en.run]]

function at(tree: Tree, path: string): unknown {
  return path.split('.').reduce<unknown>((node, key) => (node as Tree | undefined)?.[key], tree)
}

function leaves(tree: Tree): string[] {
  return Object.values(tree).flatMap((v) => (typeof v === 'string' ? [v] : leaves(v)))
}

const FILES = new Set(Object.keys(import.meta.glob('../../public/run/*.webp')).map((path) => path.replace('../../public', '')))
const file = (url: string) => FILES.has(url)

// Everything the engine can put on the desk, from its own lists: a new deal, event, boss or rule
// without its words fails here.
const NEEDED = [
  ...catalog.creditors.flatMap(({ id }) => [`creditors.${id}.name`, `creditors.${id}.to`, `creditors.${id}.line`]),
  ...catalog.benefits.flatMap(({ id }) => [`benefits.${id}.name`, `benefits.${id}.text`]),
  ...catalog.prices.map((id) => `prices.${id}`),
  ...catalog.styles.flatMap((id) => [`styles.${id}.name`, `styles.${id}.text`]),
  ...catalog.waiting.map((id) => `waiting.${id}`),
  ...Object.entries(catalog.events).flatMap(([id, choices]) => [
    `events.${id}.name`, `events.${id}.text`,
    ...choices.flatMap((choice) => [`events.${id}.choices.${choice}.name`, `events.${id}.choices.${choice}.text`]),
  ]),
  ...catalog.bosses.flatMap(({ id }) => [`bosses.${id}.name`, `bosses.${id}.rule`]),
  ...Object.entries(catalog.foes).flatMap(([game, names]) => names.flatMap((id) => [`foes.${game}.${id}.name`, `foes.${game}.${id}.how`])),
  ...catalog.ascension.map((id) => `ascension.${id}`),
  ...catalog.complications.map((id) => `complications.${id}`),
]

describe.each(LOCALES)('the words of a run in %s', (_, tree) => {
  it.each(NEEDED)('%s', (path) => {
    expect(at(tree, path)).toEqual(expect.stringMatching(/\S/))
  })

  it.each(catalog.bosses)('the rule of $id is told with the numbers the engine sends', ({ id, numbers }) => {
    const asked = [...String(at(tree, `bosses.${id}.rule`)).matchAll(/{{(\w+)}}/g)].map((found) => found[1])
    expect(asked).toEqual(Object.keys(numbers))
  })

  it('never says "cláusula" and has no em dash', () => {
    for (const text of leaves(tree)) expect(text).not.toMatch(/cl[áa]usula|clause|—/i)
  })
})

it('says the same numbers in both languages', () => {
  const numbers = (text: unknown) => (String(text).replace(/(\d)[.,](\d{3})/g, '$1$2').match(/\d+/g) ?? []).sort()
  for (const path of NEEDED) expect(numbers(at(en.run, path)), path).toEqual(numbers(at(ptBR.run, path)))
})

describe('the art of a run', () => {
  it('has the figure of every deal, as ink and as a seal in each matter', () => {
    for (const { id, rarity } of catalog.benefits) {
      expect(FIGURES[id], id).toBeDefined()
      expect(file(`/run/ink-${FIGURES[id]}.webp`), id).toBe(true)
      for (const style of [null, ...catalog.styles]) expect(file(sealOf({ benefit: id, style })), `${id} ${style}`).toBe(true)
      expect(file(`/run/seal-blob-${WAX[rarity as keyof typeof WAX]}.webp`), id).toBe(true)
    }
  })

  it('knows how rare each deal is', () => {
    for (const { id, rarity } of catalog.benefits) expect(rarityOf(id), id).toBe(rarity)
  })

  it('gives each deal a figure of its own', () => {
    expect(new Set(Object.values(FIGURES)).size).toBe(catalog.benefits.length)
  })

  it('has the figure of every stop: a fight shows its game, the others what they are', () => {
    const stops = Object.values(fixtures.views).flatMap((view) => view.map)
    for (const stop of new Set(stops.map(({ kind, game }) => (kind === 'boss' ? kind : game ?? kind)))) expect(file(stopOf(stop)), stop).toBe(true)
  })

  it('has the desk of every creditor', () => {
    for (const { id } of catalog.creditors) {
      for (const part of ['desk', 'deskw', 'book', 'bookl', 'cover', 'emblem', 'pen']) expect(file(`/run/${part}-${id}.webp`), `${part} ${id}`).toBe(true)
    }
  })
})

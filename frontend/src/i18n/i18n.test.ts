import { afterEach, describe, expect, it, vi } from 'vitest'
import en from './en.json'
import { detectLocale, i18n } from './index'
import ptBR from './pt-BR.json'

type Tree = { [key: string]: string | Tree }

/** Flattens a resource tree into "a.b.c" → text. */
function leaves(tree: Tree, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof value === 'string') out.set(path, value)
    else for (const [k, v] of leaves(value, path)) out.set(k, v)
  }
  return out
}

const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort()

// Mirrors backend/app/core/messages.py, plus the client-only NETWORK code.
const ERROR_CODES = [
  'UNAUTHENTICATED', 'FORBIDDEN', 'VALIDATION_ERROR', 'BAD_REQUEST', 'RATE_LIMITED', 'NOT_FOUND',
  'METHOD_NOT_ALLOWED', 'USERNAME_TAKEN', 'INVALID_CREDENTIALS', 'NOT_A_GUEST', 'ROOM_NOT_FOUND',
  'ROOM_FULL', 'ROOM_CLOSED', 'NOT_HOST', 'MATCH_NOT_FOUND', 'MATCH_IN_PROGRESS', 'NOT_ENOUGH_PLAYERS',
  'SEAT_TAKEN', 'NOT_YOUR_TURN', 'ILLEGAL_ACTION', 'STALE_ACTION', 'RUN_ACTIVE', 'RUN_NOT_FOUND', 'ASCENSION_LOCKED', 'CARD_NOT_PLAYABLE',
  'INTERNAL_ERROR', 'NETWORK',
]

describe('detectLocale', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('honours an explicit supported preference', () => {
    expect(detectLocale('en')).toBe('en')
    expect(detectLocale('pt-BR')).toBe('pt-BR')
  })

  it('falls back to the browser language, defaulting to PT-BR', () => {
    vi.stubGlobal('navigator', { language: 'en-US' })
    expect(detectLocale(null)).toBe('en')
    expect(detectLocale('fr')).toBe('en')
    vi.stubGlobal('navigator', { language: 'es-AR' })
    expect(detectLocale(undefined)).toBe('pt-BR')
  })
})

describe('translations', () => {
  const pt = leaves(ptBR)
  const eng = leaves(en)

  // Wave 1 (spec 2026-11-24): every card of the three games has a name, a rule and its upgrade.
  const WAVE1: Record<string, string[]> = {
    blackjack: ['moving_target', 'cursed_card', 'drunk_dealer', 'bust_insurance', 'gala_round', 'white_flag', 'free_split', 'face_up', 'five_card_rule', 'joker'],
    poker: ['wild_card', 'inverted_hand', 'spy_card', 'three_cards', 'swap', 'burn', 'gag', 'xray', 'safety_net', 'step_up'],
    chess: ['lava', 'ice', 'fog', 'role_swap', 'mutation', 'metamorphosis', 'wall', 'shield', 'coronation', 'haste'],
  }

  it('has the words of every wave 1 card in both languages', () => {
    for (const [game, cards] of Object.entries(WAVE1)) {
      for (const card of cards) {
        for (const part of ['name', 'desc', 'up']) {
          const key = `events.${game}.${card}.${part}`
          expect({ key, pt: Boolean(pt.get(key)), en: Boolean(eng.get(key)) }).toEqual({ key, pt: true, en: true })
        }
      }
    }
  })

  it('has the same keys in PT-BR and EN', () => {
    expect([...eng.keys()].sort()).toEqual([...pt.keys()].sort())
  })

  it('uses the same interpolation placeholders in both languages', () => {
    for (const [key, text] of pt) {
      expect({ key, vars: placeholders(eng.get(key) ?? '') }).toEqual({ key, vars: placeholders(text) })
    }
  })

  it('translates every error code the server can send', () => {
    for (const code of ERROR_CODES) {
      expect(pt.get(`errors.${code}`), `pt-BR errors.${code}`).toBeTruthy()
      expect(eng.get(`errors.${code}`), `en errors.${code}`).toBeTruthy()
    }
  })

  it('keeps <html lang> in sync for screen readers', async () => {
    await i18n.changeLanguage('en')
    expect(document.documentElement.lang).toBe('en')
    await i18n.changeLanguage('pt-BR')
    expect(document.documentElement.lang).toBe('pt-BR')
  })

  it('resolves keys through the shared i18next instance', async () => {
    await i18n.changeLanguage('en')
    expect(i18n.t('errors.ROOM_FULL')).toBe('The room is full.')
    await i18n.changeLanguage('pt-BR')
    expect(i18n.t('errors.ROOM_FULL')).toBe('A sala está cheia.')
  })
})

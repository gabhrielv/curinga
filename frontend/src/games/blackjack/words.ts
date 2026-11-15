import type { TFunction } from 'i18next'
import type { ChaosFace, ChaosFigure } from '../kit/render/art'
import type { Words } from './scene/labels'
import { CHAOS_IDS } from './scene/model'

const FIGURES: ChaosFigure[] = ['moving', 'cursed', 'drunk', 'insure']

/** What each of the 21's chaos cards shows and says on its painted face, in the player's language. */
export function cardFaces(t: TFunction): ChaosFace[] {
  return CHAOS_IDS.map((id, i) => {
    const key = `blackjack.table.face.${id.replace('blackjack.', '')}`
    return { id, figure: FIGURES[i]!, name: t(`${key}.name`), desc: [t(`${key}.line1`), t(`${key}.line2`)] }
  })
}

/** The words the 21's scene draws, in the player's language. */
export function makeWords(t: TFunction, format: (n: number) => string): Words {
  const k = (key: string, o?: Record<string, unknown>) => t(`blackjack.table.${key}`, o)
  return {
    print: {
      natural: k('print.natural'),
      twoCards: (target) => k('print.twoCards', { target }),
      noNatural: (target) => k('print.noNatural', { target }),
      stands: (n) => k('print.stands', { n }),
      drunkHits: (n) => k('print.drunkHits', { n }),
      drunkStands: (n) => k('print.drunkStands', { n }),
      box: k('print.box'),
    },
    house: k('house'),
    bet: (amount) => k('bet', { amount }),
    bust: (total) => k('bust', { total }),
    hands: (a, b) => k('hands', { a, b }),
    hand: (n) => k('hand', { n }),
    out: k('out'),
    myBet: (amount, min) => (min === null ? k('myBet', { amount }) : k('myBetMin', { amount, min })),
    myTotal: (total) => k('myTotal', { total }),
    myOut: k('myOut'),
    format,
  }
}

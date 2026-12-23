import type { TFunction } from 'i18next'
import type { ChaosFace, ChaosFigure } from '../kit/render/art'
import type { LiveEvent, Words } from './scene/labels'
import { CHAOS_IDS } from './scene/model'
import { baseId } from './scene/why'

const FIGURES: ChaosFigure[] = ['moving', 'cursed', 'drunk', 'insure', 'coupe', 'flag', 'blade', 'mirror', 'fan', 'jester']

/** What each of the 21's chaos cards shows and says on its painted face, in the player's language. */
export function cardFaces(t: TFunction): ChaosFace[] {
  return CHAOS_IDS.map((id, i) => {
    const key = `blackjack.table.face.${id.replace('blackjack.', '')}`
    return { id, figure: FIGURES[i]!, name: t(`${key}.name`), desc: [t(`${key}.line1`), t(`${key}.line2`)] }
  })
}

/** Where a chaos card's words are: its painted face's, or its whole rule. */
export const cardKey = (group: 'face' | 'rule', id: string) => `blackjack.table.${group}.${baseId(id).replace('blackjack.', '')}`

type Params = Record<string, unknown>
const short = (id: string) => id.replace('blackjack.', '')

/** The words the 21's scene draws, in the player's language; `nameOf` names a seat (the live region's). */
export function makeWords(t: TFunction, format: (n: number) => string, nameOf: (seat: number) => string = (seat) => `#${seat + 1}`): Words {
  const k = (key: string, o?: Record<string, unknown>) => t(`blackjack.table.${key}`, o)
  const ev = (id: string, key: string, o?: Record<string, unknown>) => k(`event.${short(id)}.${key}`, o)
  const num = (p: Params, key: string) => Number(p[key] ?? 0)
  const card = (id: string, p: Params) => ev(id, 'name', { target: p.target, threshold: p.threshold })
  const hits = (p: Params) => p.variant === 'hit_to_18'
  const live = (e: LiveEvent): string => {
    switch (e.kind) {
      case 'deal': return k('live.deal', { round: e.round })
      case 'act': return k(`live.act.${e.act}`, { name: nameOf(e.seat), total: e.total })
      case 'surrender': return k('live.surrender', { name: nameOf(e.seat), refund: format(e.refund) })
      case 'dealer': return e.natural ? k('live.dealerNatural') : k(e.busted ? 'live.dealerBust' : 'live.dealer', { total: e.total })
      case 'result': return e.delta > 0 ? k('live.won', { name: nameOf(e.seat), amount: format(e.delta) }) : e.delta < 0 ? k('live.lost', { name: nameOf(e.seat), amount: format(-e.delta) }) : k('live.push', { name: nameOf(e.seat) })
      case 'event': return k(e.on ? 'live.eventOn' : 'live.eventOff', { name: card(e.id, e.params) })
      case 'played': return k('live.played', { name: nameOf(e.seat), card: ev(e.id, 'name', {}) })
      case 'stake': return k('live.stake', { card: t(`blackjack.table.face.${short(e.id)}.name`) })
    }
  }
  return {
    print: {
      natural: k('print.natural'),
      naturalGala: k('print.naturalGala'),
      twoCards: (target) => k('print.twoCards', { target }),
      twoCardsGala: (target) => k('print.twoCardsGala', { target }),
      noNatural: (target) => k('print.noNatural', { target }),
      limit: (target) => k('print.limit', { target }),
      stands: (n) => k('print.stands', { n }),
      drunkHits: (n) => k('print.drunkHits', { n }),
      drunkStands: (n) => k('print.drunkStands', { n }),
      extra: {
        gala: [k('print.gala'), k('print.galaShort')], surrender: [k('print.surrender'), k('print.surrenderShort')],
        freeSplit: [k('print.freeSplit'), k('print.freeSplitShort')], five: [k('print.five'), k('print.fiveShort')],
      },
      box: k('print.box'),
    },
    house: k('house'),
    bet: (amount) => k('bet', { amount }),
    bust: (total) => k('bust', { total }),
    hands: (totals) => k('hands', { a: totals.slice(0, -1).join(', '), b: totals.at(-1) }),
    five: (total) => k('five', { total }),
    hand: (n) => k('hand', { n }),
    handOf: (n, of, total) => k('handOf', { n, of, total }),
    out: k('out'),
    myBet: (amount, min) => (min === null ? k('myBet', { amount }) : k('myBetMin', { amount, min })),
    myTotal: (total) => k('myTotal', { total }),
    myOut: k('myOut'),
    format,
    act: (kind, total) => k(`act.${kind}`, { total }),
    natural: k('natural'),
    dealerStands: (total) => k('dealerStands', { total }),
    result: (delta, chips, blackjack) => {
      const amount = format(Math.abs(delta)), left = format(chips)
      if (delta > 0) return k(blackjack ? 'result.blackjack' : 'result.win', { amount, chips: left })
      return k(delta < 0 ? 'result.lose' : 'result.push', { amount, chips: left })
    },
    plays: (id) => k('plays', { name: t(`blackjack.table.face.${short(id)}.name`) }),
    card,
    short: (id, p, by = null) => {
      // a card played from a hand serves its owner only: these two say whom
      if (by !== null && (id === 'blackjack.face_up' || id === 'blackjack.joker')) return ev(id, by === 'me' ? 'shortMine' : 'shortOther')
      if (id === 'blackjack.moving_target') return ev(id, num(p, 'target') > 21 ? 'shortHigh' : 'shortLow', { target: p.target, stand: num(p, 'target') - 4 })
      if (id === 'blackjack.drunk_dealer') return ev(id, hits(p) ? 'shortHits' : 'shortStands', { threshold: p.threshold })
      return ev(id, 'short')
    },
    tiny: (id, p) => {
      if (id === 'blackjack.moving_target') return [ev(id, 'tiny', { target: p.target }), ev(id, num(p, 'target') > 21 ? 'lineHigh' : 'lineLow', { target: p.target })]
      if (id === 'blackjack.drunk_dealer') return [ev(id, 'tiny', { threshold: p.threshold }), ev(id, hits(p) ? 'lineHits' : 'lineStands', { threshold: p.threshold })]
      return [ev(id, 'tiny'), ev(id, 'line')]
    },
    next: (id, p, by, queued) => k(by === null ? 'next' : 'nextBy', { name: card(id, p), by }) + (queued > 0 ? k('nextQueued', { n: queued }) : ''),
    you: k('you'),
    me: k('own.you'),
    calm: [k('calm.name'), k('calm.desc')],
    round: (n, total) => k('own.round', { n, total }),
    ruling: (id, p, left, by) => {
      if (id === 'blackjack.moving_target') return [k('own.limit', { n: p.target }), k('own.limitFor', { by })]
      if (id === 'blackjack.drunk_dealer') return [k('own.drunk'), k(hits(p) ? 'own.hits' : 'own.stands', { n: p.threshold, by })]
      return [k('own.cursed'), left > 1 ? k('own.cursedLeft', { n: left, by }) : k('own.cursedLast', { by })]
    },
    rulingShort: (id, p) => (id === 'blackjack.moving_target' ? k('own.limit', { n: p.target }) : id === 'blackjack.drunk_dealer' ? k('own.drunkShort', { n: p.threshold }) : k('own.cursedShort')),
    rulings: (by) => k('own.by', { names: by.join(', ') }),
    playedBy: (name, id) => k('live.played', { name, card: t(`blackjack.table.face.${short(id)}.name`) }),
    does: (id, p) => {
      if (id === 'blackjack.drunk_dealer') return k(hits(p) ? 'own.does.drunk_hits' : 'own.does.drunk_stands', { n: p.threshold })
      return k(`own.does.${short(id)}`, { n: p.target })
    },
    falls: (total) => k('own.falls', { total }),
    myFalls: (total) => k('own.myFalls', { total }),
    newCard: (id) => k('own.newCard', { name: t(`blackjack.table.face.${short(id)}.name`) }),
    marked: (who) => (who === null ? k('markedMe') : k('marked', { name: who })),
    insured: k('insured'),
    discarded: (id) => k('discarded', { name: t(`blackjack.table.face.${short(id)}.name`) }),
    drag: { double: t('blackjack.double'), split: t('blackjack.split'), either: k('hud.splitOrDouble'), surrender: t('blackjack.surrender') },
    draft: (id) => k('draft', { name: t(`blackjack.table.face.${short(id)}.name`) }),
    toll: (n) => k('toll', { amount: format(n) }),
    peek: k('peek'),
    dealerTurn: k('dealerTurn'),
    turnOf: (name) => k('turnOf', { name }),
    busted: k('busted'),
    push: k('ladder.push'),
    doubled: k('ladder.doubled'),
    plus: (amount) => k('ladder.plus', { amount }),
    both: k('ladder.both'),
    streak: (n) => k('ladder.streak', { n }),
    fiveStamp: k('ladder.five'),
    surrender: { act: k('surrender.act'), done: (refund) => k('surrender.done', { refund }), mine: k('surrender.mine'), message: (refund) => k('surrender.message', { refund }) },
    live,
  }
}

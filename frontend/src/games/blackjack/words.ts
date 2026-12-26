import type { TFunction } from 'i18next'
import { cardName } from '../../design/cards'
import { baseId, isUpgraded } from '../kit/cardId'
import { named } from '../kit/cardWords'
import type { ChaosFace, ChaosFigure } from '../kit/render/art'
import type { LiveEvent, Words } from './scene/labels'
import { CHAOS_IDS, EVENT } from './scene/model'

const FIGURES: ChaosFigure[] = ['moving', 'cursed', 'drunk', 'insure', 'coupe', 'flag', 'blade', 'mirror', 'fan', 'jester']

/** What each of the 21's chaos cards shows and says on its painted face, in the player's language. */
export function cardFaces(t: TFunction): ChaosFace[] {
  return CHAOS_IDS.map((id, i) => {
    const key = `blackjack.table.face.${id.replace('blackjack.', '')}`
    return { id, figure: FIGURES[i]!, name: t(`${key}.name`), desc: [t(`${key}.line1`), t(`${key}.line2`)], up: [t(`${key}.up1`), t(`${key}.up2`)] }
  })
}

/** Where a chaos card's words are: its painted face's, or its whole rule. */
export const cardKey = (group: 'face' | 'rule', id: string) => `blackjack.table.${group}.${baseId(id).replace('blackjack.', '')}`

type Params = Record<string, unknown>
/** A card's key among the table's words. */
const short = (id: string) => baseId(id).replace('blackjack.', '')

/** The words the 21's scene draws, in the player's language; `nameOf` names a seat (the live region's). */
export function makeWords(t: TFunction, format: (n: number) => string, nameOf: (seat: number) => string = (seat) => `#${seat + 1}`): Words {
  const k = (key: string, o?: Record<string, unknown>) => t(`blackjack.table.${key}`, o)
  const ev = (id: string, key: string, o?: Record<string, unknown>) => k(`event.${short(id)}.${key}`, o)
  /** A card's name on its face, with the "+" of an improved one. */
  const card = (id: string) => named(t(`${cardKey('face', id)}.name`), id)
  const rule = (id: string, p: Params) => ev(id, 'name', { target: p.target, threshold: p.threshold })
  /** What a card does, by its key under `own.does`; an improved one says it its own way where it does more. */
  const does = (id: string, key: string, o: Params) => (isUpgraded(id) && k(`own.does.${key}_up`, { ...o, defaultValue: '' })) || k(`own.does.${key}`, o)
  const hits = (p: Params) => p.variant === 'hit_to_18'
  const live = (e: LiveEvent): string => {
    switch (e.kind) {
      case 'deal': return k('live.deal', { round: e.round })
      case 'act': return k(`live.act.${e.act}`, { name: nameOf(e.seat), total: e.total })
      case 'surrender': return k('live.surrender', { name: nameOf(e.seat), refund: format(e.refund) })
      case 'dealer': return e.natural ? k('live.dealerNatural') : k(e.busted ? 'live.dealerBust' : 'live.dealer', { total: e.total })
      case 'result': return e.delta > 0 ? k('live.won', { name: nameOf(e.seat), amount: format(e.delta) }) : e.delta < 0 ? k('live.lost', { name: nameOf(e.seat), amount: format(-e.delta) }) : k('live.push', { name: nameOf(e.seat) })
      case 'event': return k(e.on ? 'live.eventOn' : 'live.eventOff', { name: rule(e.id, e.params) })
      case 'played': return k('live.played', { name: nameOf(e.seat), card: card(e.id) })
      case 'stake': return k('live.stake', { card: card(e.id) })
    }
  }
  return {
    print: {
      natural: k('print.natural'),
      limit: (target) => k('print.limit', { target }),
      stands: (n) => k('print.stands', { n }),
      drunkHits: (n) => k('print.drunkHits', { n }),
      drunkStands: (n) => k('print.drunkStands', { n }),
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
    plays: (id) => k('plays', { name: card(id) }),
    me: k('own.you'),
    calm: k('calm'),
    tableLimit: (target) => [k('own.limit', { n: target }), k('own.tableLimit')],
    nextLimit: (target) => k('own.nextLimit', { n: target }),
    round: (n, total) => k('own.round', { n, total }),
    ruling: (id, p, left, by) => {
      const base = baseId(id)
      if (base === EVENT.moving) return [k('own.limit', { n: p.target }), k('own.limitFor', { by })]
      if (base === EVENT.drunk) return [named(k('own.drunk'), id), k(`own.${hits(p) ? 'hits' : 'stands'}${left > 1 ? 'Left' : ''}`, { n: p.threshold, left, by })]
      return [named(k('own.cursed'), id), left > 1 ? k('own.cursedLeft', { n: left, by }) : k('own.cursedLast', { by })]
    },
    rulingShort: (id, p) => (baseId(id) === EVENT.moving ? k('own.limit', { n: p.target }) : baseId(id) === EVENT.drunk ? k('own.drunkShort', { n: p.threshold }) : k('own.cursedShort')),
    rulings: (by) => k('own.by', { names: by.join(', ') }),
    playedBy: (name, id) => k('live.played', { name, card: card(id) }),
    does: (id, p) => {
      if (baseId(id) === EVENT.drunk) return does(id, hits(p) ? 'drunk_hits' : 'drunk_stands', { n: p.threshold })
      return does(id, short(id), { n: p.target })
    },
    falls: (total) => k('own.falls', { total }),
    myFalls: (total) => k('own.myFalls', { total }),
    newCard: (id) => k('own.newCard', { name: card(id) }),
    marked: (who) => (who === null ? k('markedMe') : k('marked', { name: who })),
    insured: (again) => k(again ? 'insuredAgain' : 'insured'),
    discarded: (id) => k('discarded', { name: card(id) }),
    drag: { double: t('blackjack.double'), split: t('blackjack.split'), either: k('hud.splitOrDouble'), surrender: t('blackjack.surrender') },
    draft: (id) => k('draft', { name: card(id) }),
    toll: (n) => k('toll', { amount: format(n) }),
    bonus: (who, amount) => k(who === null ? 'bonusMe' : 'bonus', { name: who, amount: format(amount) }),
    next: (code) => k('next', { card: cardName(t, code) }),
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

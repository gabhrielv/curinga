import type { TFunction } from 'i18next'
import type { LiveEvent, Words } from './scene/stage'

/** A card code as it reads ("7D" -> "7♦", "TS" -> "10♠"). */
export function cardText(t: TFunction, code: string): string {
  const rank = code[0] === 'T' ? '10' : (code[0] ?? '')
  return `${rank}${t(`poker.table.suits.${code[1] ?? ''}`)}`
}

/** The words the scene draws and says, in the player's language; `me` is named "you". */
export function makeWords(t: TFunction, names: string[], me: number | null, format: (n: number) => string): Words {
  const name = (seat: number) => names[seat] ?? `#${seat + 1}`
  const live = (e: LiveEvent): string => {
    switch (e.kind) {
      case 'act':
        return t('poker.table.live.act', { name: name(e.seat), said: t(`poker.said.${e.action}`, { amount: format(e.amount) }) })
      case 'street':
        return t(`poker.table.live.${e.street}`, { cards: e.cards.map((c) => cardText(t, c)).join(' ') })
      case 'won': {
        const amount = format(e.amount)
        const hand = e.rank ? t(`poker.hands.${e.rank}`) : null
        if (me !== null && e.seats.length === 1 && e.seats[0] === me) return t(hand ? 'poker.table.live.youWonHand' : 'poker.table.live.youWon', { amount, hand })
        const many = e.seats.length > 1
        const list = e.seats.map(name).join(t('poker.table.live.and'))
        return t(many ? (hand ? 'poker.table.live.wonManyHand' : 'poker.table.live.wonMany') : hand ? 'poker.table.live.wonHand' : 'poker.table.live.won', { names: list, amount, hand })
      }
      case 'chaos': {
        const card = t(`events.poker.${e.card.replace('poker.', '')}.name`)
        return e.by === me ? t('poker.table.live.chaosYou', { card }) : t('poker.table.live.chaos', { name: name(e.by), card })
      }
      case 'spy':
        if (e.spy === me) return t('poker.table.live.spyYou', { target: name(e.target) })
        if (e.target === me) return t('poker.table.live.spiedYou', { spy: name(e.spy) })
        return t('poker.table.live.spy', { spy: name(e.spy), target: name(e.target) })
    }
  }
  return {
    act: (kind, amount) => t(`poker.table.plate.${kind}`, { amount }),
    fold: t('poker.table.plate.fold'),
    timeOut: t('poker.table.plate.timeOut'),
    check: t('poker.table.plate.check'),
    allIn: t('poker.table.plate.allIn'),
    wildOn: (card) => t('poker.table.plate.wildOn', { card: cardText(t, card) }),
    swapped: t('poker.table.plate.swapped'),
    locked: t('poker.table.plate.locked'),
    netBack: (amount) => t('poker.table.plate.netBack', { amount }),
    stepped: (real, up) => t('poker.table.plate.stepped', { real: t(`poker.hands.${real}`), up: t(`poker.hands.${up}`) }),
    hand: (rank) => t(`poker.hands.${rank}`),
    card: (id) => t(`events.poker.${id.replace('poker.', '')}.name`),
    plus: (amount) => t('poker.table.plate.plus', { amount }),
    doubled: t('poker.table.ladder.doubled'),
    knocked: (seats) => t('poker.table.ladder.knocked', { names: seats.map(name).join(t('poker.table.live.and')) }),
    victory: t('poker.table.ladder.victory'),
    out: (place) => t('poker.table.ladder.out', { count: place, ordinal: true }),
    finished: (place) => t('poker.table.ladder.finished', { count: place, ordinal: true }),
    live,
  }
}

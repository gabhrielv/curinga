/** The chaos cards played on their owner's turn (wave 1 spec §11.2; DESIGN.md §12 "The cards on my own
 * turn"), from the approved mockup: another player's rises to the stage with who plays it, mine leaves
 * my cards, and each flies to what it changes and acts there at once. An individual card marks only
 * its player: a figure on their medallion, or my own circle and the objects beside it. What the card
 * then does to the cards of a hand (a surrender, a split, the busted card going back) the controller
 * tells from the hands, as any other action. */

import gsap from 'gsap'
import type { BlackjackPlayView, BlackjackView, HandOutcomeView, HandView } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import type { Vec2 } from '../../kit/render/math'
import { burst, shake } from '../../kit/scene/effects'
import type { CardObj } from '../../kit/scene/world'
import { drunkIn, eventOf, eventStarts, leftHand, linesNow, reprint, sameEvent, takeFromHand } from './chaos'
import { handLabel } from './labels'
import { COLLECTIVE, EVENT, handModel, marksLeft } from './model'
import { cardOf, dealerKey, downQ, frosted, handKey, NEXT_KEY, nextPose, pickPose, SHOE_YAW, shoeTop, yawQ } from './place'
import type { Stage } from './stage'
import { baseId, playedId } from '../../kit/cardId'

/** Whether a round was settled between two views. */
const settled = (prev: BlackjackView, next: BlackjackView): boolean => next.last_round !== null && next.last_round.round !== prev.last_round?.round

/** The cards played since the view before, in order. A round only adds to its plays, and the one that
 * ended keeps them in `last_round`: its view already opens the next. */
export function newPlays(prev: BlackjackView, next: BlackjackView): BlackjackPlayView[] {
  return (settled(prev, next) ? next.last_round!.plays : next.plays).slice(prev.plays.length)
}

/** A hand of the round's outcome, as a hand in play reads (it is over: stood). `was` is the hand before
 * it: what its player's cards left on it holds to the settlement. */
export const outcomeHand = (h: HandOutcomeView, was?: HandView): HandView => ({
  cards: [...h.cards], bet: h.bet, total: h.total, soft: false, doubled: h.doubled, stood: true, busted: h.outcome === 'bust',
  cursed: h.cursed, cursed_at: h.cursed_at, bust_pending: false,
  surrendered: h.outcome === 'surrender', refund: h.refund, joker_values: [...h.joker_values], five_card: h.outcome === 'five_card',
  gala: Math.max(h.multiplier, was?.gala ?? 1), five_pays: was?.five_pays ?? 0, jokers_due: 0,
})

/** Every seat's hands as the next view has them: a round that ended keeps them in its outcome. */
export const handsAfter = (prev: BlackjackView, next: BlackjackView): HandView[][] => {
  if (!settled(prev, next)) return next.seats.map((s) => s.hands)
  const out: HandView[][] = next.seats.map(() => [])
  for (const o of next.last_round!.seats) out[o.seat] = o.hands.map((h, i) => outcomeHand(h, prev.seats[o.seat]?.hands[i]))
  return out
}

/** A card played: it shows, flies to what it changes and acts. */
export async function stagePlay(st: Stage, play: BlackjackPlayView, prev: BlackjackView, next: BlackjackView): Promise<void> {
  const place = st.c.placeOf(play.owner), mine = place === 0 && !st.model.spectator
  st.hooks.live({ kind: 'played', id: playedId(play), seat: play.owner })
  const o = mine ? fromMyCards(st, play, prev, next) : await fromSeat(st, play, place)
  st.beat('played', { text: `s${play.owner}`, cards: [playedId(play)], sig: mine })
  st.hooks.message(st.words.does(playedId(play), play.params))
  if (o) {
    if (!st.fast) sound('lens')
    if (play.id === EVENT.insurance) await overTheBust(st, o, play, place)
    else {
      await land(st, o, target(st, play, place))
      st.w.cards.delete(o.key)
    }
  }
  if (place !== 0) st.plateSay(place, null)
  if (COLLECTIVE.has(play.id)) await collective(st, play, prev, next)
  else await individual(st, play, place, next)
  st.relayout(0.3)
  st.engrave()
}

/* ---------- the card's way ---------- */
/** My card leaves my cards from where it lies, or from where I read it. */
function fromMyCards(st: Stage, play: BlackjackPlayView, prev: BlackjackView, next: BlackjackView): CardObj | null {
  const held = prev.you?.chaos_hand ?? []
  const same = held.flatMap((id, j) => (baseId(id) === play.id ? [j] : []))
  const key = `fly:mine:${play.id}`
  const o = takeFromHand(st, same.length === 1 ? same[0]! : leftHand(prev, next), key)
  if (o && !st.fast) sound('whoosh', 0.5, 500, 2200, 0.12)
  st.relayout(0.3, new Set([key]))
  return o
}

/** Another's card: out of its tag, which says what it plays, up to the stage, where it stands a second
 * (the Seguro goes straight over the card that busted the hand). */
async function fromSeat(st: Stage, play: BlackjackPlayView, place: number): Promise<CardObj> {
  const c = st.c, g = c.places[place], sg = st.w.signs[place], s = st.model.seats[place]!
  const at = g?.tag ?? c.my.cards
  const o = st.temp(playedId(play))
  Object.assign(o, { p: [at[0], 0.05, at[1]], q: downQ(0), s: 0.6, vis: true })
  s.chaos = Math.max(0, s.chaos - 1)
  if (sg) sg.chaos = s.chaos
  st.plateSay(place, st.words.plays(playedId(play)), 0.5)
  st.hooks.message(st.words.playedBy(s.name, playedId(play)))
  if (play.id === EVENT.insurance) return o
  const pose = pickPose(c)
  await st.done(st.moveCard(o, { ...pose, s: pose.s * 0.85 }, { dur: 0.5, arc: 0.6, onStart: () => { if (!st.fast) sample('card-slide', 0.5) } }))
  if (!st.fast) burst(st.w, [o.p[0], o.p[1] + 0.06, o.p[2]], 12, 'mint', { sp0: 0.2, sp1: 0.9 })
  await st.sleep(1.0)
  return o
}

/** What the card changes, on the felt: the dial, the glass, the shoe, the hole card, or the last card of
 * the hand it is for. */
function target(st: Stage, play: BlackjackPlayView, place: number): Vec2 {
  const c = st.c, s = st.model.seats[place]!
  if (play.id === EVENT.moving) return c.dealer.medal
  if (play.id === EVENT.drunk) return c.glass
  if (play.id === EVENT.cursed) return c.shoe
  const h = play.hand ?? 0, n = s.hands[h]?.cards.length ?? 0
  const card = st.w.cards.get(play.id === EVENT.faceUp ? dealerKey(1) : handKey(s.seat, h, n - 1))
  return card ? [card.p[0], card.p[2]] : (c.places[place]?.tag ?? c.my.cards)
}

/** It leaves for its target, shrinking and turning to mint light as it lands. */
async function land(st: Stage, o: CardObj, at: Vec2): Promise<void> {
  const tl = gsap.timeline()
  tl.add(st.moveCard(o, { p: [at[0], 0.12, at[1]], q: yawQ(0), s: 0.55, light: 0.4 }, { dur: 0.5, arc: 0.7, ease: 'power2.in' }), 0)
  tl.to(o, { mint: 1, duration: 0.3 }, 0.1)
  tl.to(o, { alpha: 0, duration: 0.16 }, 0.42)
  tl.call(() => { if (!st.fast) { burst(st.w, [at[0], 0.12, at[1]], 18, 'mint', { sp0: 0.3, sp1: 1.2 }); sound('ping', 4) } }, undefined, 0.52)
  await st.done(tl)
}

/** The Seguro turns over the card that busted the hand, stands there a moment and fades as the brass token
 * it strikes takes over (the insurance's own staging). */
async function overTheBust(st: Stage, o: CardObj, play: BlackjackPlayView, place: number): Promise<void> {
  const at = target(st, play, place)
  await st.done(st.moveCard(o, { p: [at[0], 0.4, at[1]], q: yawQ(0), s: st.c.S.out * 1.2, light: 0.3 }, { dur: 0.45, arc: 0.5 }))
  await st.sleep(0.35)
  if (st.fast) st.w.cards.delete(o.key)
  else st.track(gsap.to(o, { alpha: 0, mint: 1, duration: 0.25, onComplete: () => { st.w.cards.delete(o.key) } }))
}

/* ---------- what it does ---------- */
/** A collective card enters the table's rules in the middle of the round: the cartouche names it, its
 * object, the limit and the stand it sets, the arcs that say them, and what a new limit does to the hands. */
async function collective(st: Stage, play: BlackjackPlayView, prev: BlackjackView, next: BlackjackView): Promise<void> {
  const m = st.model, last = settled(prev, next) ? next.last_round! : null
  const rule = last ? { target: last.target, threshold: last.dealer_threshold } : { target: next.target, threshold: next.dealer_threshold }
  const old = linesNow(st), mine = eventOf(play)
  const e = next.events.active.find((x) => sameEvent(x, mine)) ?? mine
  st.hooks.rule(e)
  await eventStarts(st, e, rule.target)
  Object.assign(m, rule, {
    drunk: drunkIn([e]) ?? m.drunk, moving: m.moving || play.id === EVENT.moving, cursed: m.cursed || play.id === EVENT.cursed,
  })
  const burns = reprint(st, old, linesNow(st))
  if (play.id === EVENT.moving) { await st.sleep(0.35); await limitFalls(st, handsAfter(prev, next)) }
  await burns
}

/** The new limit counts for every hand on the felt at once, one after the other in the order of play:
 * one over it busts, a made blackjack cools to what it is worth now. */
async function limitFalls(st: Stage, after: HandView[][]): Promise<void> {
  const m = st.model, w = st.w
  for (const [seat, hands] of after.entries()) {
    const place = st.c.placeOf(seat), s = m.seats[place]
    for (const [h, nh] of hands.entries()) {
      const hd = s?.hands[h]
      if (!s || !hd || hd.busted || hd.surrendered || hd.cards.length !== nh.cards.length) continue
      const natural = s.hands.length === 1 && hd.cards.length === 2 && hd.stood && hd.total === 21, was = hd.total
      Object.assign(hd, handModel(nh), { cards: [...hd.cards] })
      const cards = hd.cards.flatMap((_, k) => w.cards.get(handKey(seat, h, k)) ?? [])
      if (nh.busted) {
        if (place === 0) { await st.myBust(h); continue }
        st.plateSay(place, st.words.bust(nh.total), 0.8)
        st.hooks.live({ kind: 'act', seat, act: 'bust', total: String(nh.total) })
        st.beat('bust', { text: `s${seat}` })
        if (!st.fast) {
          for (const o of cards) {
            st.track(gsap.to(o, { light: -0.4, duration: 0.3 }))
            burst(w, [o.p[0], o.p[1] + 0.02, o.p[2]], 5, 'dust', { sp0: 0.2, sp1: 0.9, l0: 0.4, l1: 0.8, s0: 0.03, s1: 0.07 })
          }
          sound('thud', 0.9); shake(w, 0.12)
        }
        await st.sleep(0.45)
      } else if (natural) {
        const worth = String(nh.total)
        if (!st.fast) { for (const o of cards) st.track(gsap.fromTo(o, { light: 0.8 }, { light: -0.1, duration: 0.6 })); sound('cool') }
        if (place === 0) st.hooks.message(st.words.myFalls(worth))
        else st.plateSay(place, st.words.falls(worth), 0.6)
        await st.sleep(0.6)
      } else if (place !== 0 && nh.total !== was && hd.stood) st.plateSay(place, st.words.act('stand', handLabel(hd, m.target)), 0.25)
    }
  }
}

/** An individual card acts on its player's hand alone. */
async function individual(st: Stage, play: BlackjackPlayView, place: number, next: BlackjackView): Promise<void> {
  const m = st.model, w = st.w, s = m.seats[place]!, O = st.t.objects, foot = place === 0
  const h = play.hand ?? 0, hd = s.hands[h]
  // the hand as the view gives it (a card that ends the round leaves nothing on it)
  const now = next.seats[play.owner]?.hands[h]
  if (hd && now) Object.assign(hd, { gala: now.gala, fiveOn: now.five_pays > 0, jokersDue: now.jokers_due })
  st.markSeat(place, marksLeft([...s.marks, playedId(play)], s.hands))
  // not lazy: the split reads whether the blade stands, in the same frame a skip finishes this
  const grow = (k: 'coupe' | 'mirror' | 'flag' | 'blade', dur: number) =>
    st.track(gsap.fromTo(O, { [k]: 0 }, { [k]: 1, duration: st.fast ? 0.001 : dur, ease: 'back.out(2)', lazy: false }))

  if (play.id === EVENT.gala) {
    hd?.cards.forEach((_, k) => { const o = w.cards.get(handKey(s.seat, h, k)); if (o && !st.fast) gsap.delayedCall(k * 0.07, () => st.sheen(o, 0.6)) })
    if (foot) {
      m.rules = { ...m.rules, gala: true }
      void st.burnMarks()
      grow('coupe', 0.6)
      if (!st.fast) {
        const [x, z] = st.c.objects.coupe
        gsap.delayedCall(0.25, () => { sound('snap'); sound('sparkle', 6) })
        burst(w, [x, 0.3, z], 12, 'mint', { sp0: 0.2, sp1: 0.9 })
      }
    }
    await st.sleep(0.6)
  } else if (play.id === EVENT.five) {
    if (foot) {
      m.rules = { ...m.rules, five: true }
      void st.burnMarks()
      if (!st.fast) sound('sparkle', 5)
    }
    await st.sleep(0.6)
  } else if (play.id === EVENT.joker) {
    if (!st.fast) { burst(w, shoeTop(st.c), 14, 'mint', { sp0: 0.2, sp1: 1.0 }); sound('bell') }
    await st.sleep(0.5)
  } else if (play.id === EVENT.faceUp) await faceUp(st, foot, next, () => grow('mirror', 0.6))
  else if (play.id === EVENT.free && foot) {
    m.rules = { ...m.rules, freeSplit: true }
    grow('blade', 0.25)
    if (!st.fast) sound('clack', 0.8)
    st.beat('blade', { text: 'in' })
    await st.sleep(0.25)
  } else if (play.id === EVENT.flag && foot) {
    grow('flag', 0.35)
    st.beat('flag')
  }
}

/** Carta virada: for me the hole card turns to frosted glass with its face behind it, and my mirror comes
 * in (improved, the shoe's next card slides half out of it behind the same glass); another's only makes the
 * back shine, for I never see what they saw. */
async function faceUp(st: Stage, foot: boolean, next: BlackjackView, mirror: () => void): Promise<void> {
  const m = st.model, w = st.w, o = w.cards.get(dealerKey(1)), code = next.dealer.cards[1]
  if (o && foot && next.dealer.hole_shown === 'you' && code) {
    m.dealer.cards[1] = code
    m.dealer.frost = true
    m.dealer.total = next.dealer.total
    st.setFace(o, code)
    if (st.fast) frosted(o)
    else {
      st.track(gsap.to(o, { burn: 1, mint: 0.8, duration: 0.6 }))
      burst(w, [o.p[0], o.p[1] + 0.04, o.p[2]], 10, 'mint', { sp0: 0.15, sp1: 0.7 })
    }
  } else if (o && !st.fast) st.sheen(o, 0.5)
  if (foot) { m.rules = { ...m.rules, mirror: true }; mirror() }
  await st.sleep(0.8)
  const shown = foot ? next.you?.next_card : null
  if (shown) await showNext(st, shown)
}

/** The shoe's next card, for my eyes only: half out of the shoe, the glass clearing over its face. */
async function showNext(st: Stage, code: string): Promise<void> {
  const w = st.w, c = st.c, pose = nextPose(c), o = cardOf(w, NEXT_KEY, code)
  st.model.next = code
  Object.assign(o, { p: [c.shoe[0], 0.2, c.shoe[1]], q: downQ(SHOE_YAW), s: 0.95, light: 0 })
  st.hooks.message(st.words.next(code))
  await st.done(st.moveCard(o, pose, { dur: 0.45, arc: 0, ease: 'power2.out', onStart: () => { if (!st.fast) sample('card-slide', 0.5) } }))
  if (st.fast) frosted(o)
  else {
    st.track(gsap.to(o, { burn: 1, mint: 0.8, duration: 0.6 }))
    burst(w, [o.p[0], o.p[1] + 0.04, o.p[2]], 10, 'mint', { sp0: 0.15, sp1: 0.7 })
    sound('ping', 3)
  }
  st.beat('next', { cards: [code], sig: true })
  await st.sleep(0.8)
}

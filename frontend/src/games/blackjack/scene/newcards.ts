/** New chaos cards under the own-turn rules (wave 1 spec §11.2; DESIGN.md §12 "The cards on my own turn"):
 * before the bets of rounds 2, 5 and 8 the shoe sends one to each seat with room, one after the other.
 * Another's goes face down to its tag; mine stops on the stage to be read, then lies with the others. */

import type { BlackjackPlayView, BlackjackView } from '../../../net/protocol'
import { sample, sound } from '../../kit/audio'
import { burst } from '../../kit/scene/effects'
import { STAGE_W } from './hand'
import { CARD_W, PX } from './layout'
import { cardOf, chaosKey, downQ, pickPose, shoeTop } from './place'
import type { Stage } from './stage'

/** The seats that got a card between two views, in the order of play: what a seat holds now, over what
 * it held once the cards of the round's last move left it. */
export function dealtTo(prev: BlackjackView, next: BlackjackView, plays: readonly BlackjackPlayView[]): number[] {
  const kept = (seat: number) => (prev.seats[seat]?.chaos_hand_size ?? 0) - plays.filter((p) => p.owner === seat).length
  return next.seats.filter((s) => !s.eliminated && s.chaos_hand_size > kept(s.seat)).map((s) => s.seat)
}

export async function newCards(st: Stage, prev: BlackjackView, next: BlackjackView, plays: readonly BlackjackPlayView[]): Promise<void> {
  if (next.plays === undefined) return
  const seats = dealtTo(prev, next, plays), mine = seats.find((seat) => st.c.placeOf(seat) === 0)
  const flights: Promise<void>[] = []
  for (const seat of seats) {
    if (seat === mine) continue
    flights.push(toSeat(st, seat))
    await st.sleep(0.11)
  }
  const id = next.you?.chaos_hand.at(-1)
  if (mine !== undefined && id !== undefined && !st.model.spectator) await toMe(st, mine, id)
  await Promise.all(flights)
}

async function toSeat(st: Stage, seat: number): Promise<void> {
  const c = st.c, w = st.w, place = c.placeOf(seat), g = c.places[place], s = st.model.seats[place]!
  if (!g) return
  const o = st.temp('blackjack.moving_target')
  Object.assign(o, { p: shoeTop(c), q: downQ(-0.32), s: 0.7, vis: true })
  st.beat('newCard', { text: `s${seat}` })
  const at = g.tag
  await st.done(st.moveCard(o, { p: [at[0], 0.06, at[1]], q: downQ(0), s: 0.5, light: 0 }, { dur: 0.45, arc: 0.6, spin: 1.5, onStart: () => { if (!st.fast) sample('card-slide', 0.35) } }))
  w.cards.delete(o.key)
  s.chaos += 1
  const sg = w.signs[place]
  if (sg) { sg.chaos = s.chaos; st.t.dirty.add(place); st.scene.drawLabels() }
  if (!st.fast) { burst(w, [at[0], 0.1, at[1]], 6, 'mint', { sp0: 0.15, sp1: 0.7 }); sound('tick', 2) }
}

async function toMe(st: Stage, seat: number, id: string): Promise<void> {
  const c = st.c, w = st.w, m = st.model, key = chaosKey(m.myChaos.length)
  // the cards I was reading go back to the felt: my hand changes
  Object.assign(st.t, { open: false, picked: null, ask: null })
  m.myChaos.push(id)
  const o = cardOf(w, key, id, true)
  Object.assign(o, { p: shoeTop(c), q: downQ(-0.32), s: 0.7, vis: true })
  const pose = pickPose(c)
  st.beat('newCard', { text: `s${seat}`, cards: [id], sig: true })
  st.relayout(0.3, new Set([key]))
  await st.done(st.moveCard(o, { ...pose, p: [pose.p[0], 0.3, pose.p[2]], s: STAGE_W / (CARD_W * PX) }, { dur: 0.6, arc: 0.7, spin: 2, onStart: () => { if (!st.fast) sample('card-slide', 0.5) } }))
  if (!st.fast) { burst(w, [o.p[0], o.p[1] + 0.05, o.p[2]], 18, 'mint', { sp0: 0.3, sp1: 1.2 }); sound('chord') }
  st.hooks.message(st.words.newCard(id))
  await st.sleep(1.6)
  if (!st.fast) sample('card-slide', 0.4)
  st.relayout(0.45)
  await st.sleep(0.45)
}

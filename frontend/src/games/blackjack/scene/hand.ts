/** My chaos cards (DESIGN §12 "The cards on my own turn"):
 * face up on the felt beside my hand, open side by side to read at any moment, one at the left with
 * its panel, and the question of which of my hands a card is for. */

import gsap from 'gsap'
import { sample } from '../../kit/audio'
import type { Vec2 } from '../../kit/render/math'
import { CARD_L, CARD_W, type Layout, PX } from './layout'
import type { TableModel } from './model'
import { cardOf, handKey, type Pose, READ_KEY, yawQ } from './place'
import type { Stage } from './stage'

/** How my chaos cards lie: open to read, one of them picked, and the hands of mine a card asks about. */
export interface HandLook {
  open: boolean
  picked: number | null
  ask: number[] | null
  /** A card in play that I read instead of one of mine: its id. */
  read?: string | null
}

/** A card open among the others, the one I read, and one held up on the stage, in design px wide. */
export const OPEN_W = 98, READ_W = 104, STAGE_W = 112
/** Between two open cards; and the one I read from the screen's left edge, then its panel. */
const GAP = 10, READ_X = 14, PANEL_GAP = 16
/** A chaos card I may play now takes this much mint. */
export const PLAYABLE_MINT = 0.55
/** The hands a card may go to, and the others. */
const ASK = { mint: 0.8, light: 0.4, off: -0.45 } as const

/** The middle of the band my cards are read in, in design px. */
const readMid = (c: Layout) => (c.read.top + c.read.bot) / 2
/** A chaos card `w` design px wide over a point of the stage. */
const cardAt = (c: Layout, px: number, py: number, w: number, y: number, light: number): Pose =>
  ({ p: [c.X(px), y, c.Z(py)], q: yawQ(0), s: w / (CARD_W * PX), light })
const lightOf = (m: TableModel, k: number) => (m.playable.includes(k) ? 0.3 : 0.05)

/** Where they rest, by how many hands of mine are down. */
export function stackAt(c: Layout, m: TableModel): Vec2 {
  const hands = m.seats[0]?.hands.length ?? 0
  return hands > 1 ? c.stackSplit : hands ? c.stack : c.stackBet
}

/** Face up on the felt, one under the other so that each figure shows. */
export function restPoses(c: Layout, m: TableModel): Pose[] {
  const n = m.myChaos.length, at = stackAt(c, m)
  const step = Math.min(c.stackStep, 0.8 / Math.max(1, n - 1))
  return m.myChaos.map((_, k) => ({ p: [at[0], 0.006 + k * 0.012, at[1] - (k - (n - 1) / 2) * step], q: yawQ(k % 2 ? -0.03 : 0.03), s: c.stackS, light: lightOf(m, k) }))
}

/** Side by side between the crupiê and my hand. Four (a full hand at the match's end, when the table is
 * clear) take two rows and the crupiê's room, the new one lit. */
export function openPoses(c: Layout, m: TableModel): Pose[] {
  const n = m.myChaos.length
  if (n <= 3) return m.myChaos.map((_, k) => cardAt(c, 195 + (k - (n - 1) / 2) * (OPEN_W + GAP), readMid(c), OPEN_W, 0.26, lightOf(m, k)))
  const top = c.read.top - 100, bot = c.read.bot - 40, gap = GAP + 2, ratio = CARD_W / CARD_L
  const w = Math.min(STAGE_W, ((bot - top - gap) / 2) * ratio), h = w / ratio
  return m.myChaos.map((_, k) => cardAt(c, 195 + ((k % 2 ? 1 : -1) * (w + gap)) / 2, (top + bot) / 2 + ((k > 1 ? 1 : -1) * (h + gap)) / 2, w, 0.26, k === n - 1 ? 0.45 : 0.05))
}

/** The one I read, at the left with its panel beside it; while it asks which hand it is for, over the
 * middle of the stage, clear of my hands. */
export function readPose(c: Layout, asking = false): Pose {
  if (!asking) return cardAt(c, READ_X + READ_W / 2, readMid(c), READ_W, 0.26, 0.25)
  const s = c.S.out * 1.26
  return { p: [0, 0.2, c.stageTop - (CARD_L * s) / 2], q: yawQ(0), s, light: 0.25 }
}

/** My cards are open: I opened them, or the match's end asks me to give one up. */
export const handOpen = (m: TableModel, look: HandLook): boolean => m.myChaos.length > 0 && (look.open || m.phase === 'discarding')

/** Where each of my chaos cards lies. */
export function handPoses(c: Layout, m: TableModel, look: HandLook): Pose[] {
  const base = handOpen(m, look) && look.picked === null ? openPoses(c, m) : restPoses(c, m)
  return base.map((pose, k) => (k === look.picked ? readPose(c, look.ask !== null) : pose))
}

/** The design px just over my hands and their plates: three or four have a row of their own above. */
export const overMine = (c: Layout, hands: number): number => (hands > 2 ? c.px.meTop - 8 - CARD_L * c.S.out * PX - 24 : c.px.meTop - 20)

/** Where the panel stands, in CSS px of the stage: beside the card I read (its middle at `top`), or,
 * asking for a hand, over my hands and their plates (from the bottom). */
export function panelAt(c: Layout, hands: number, asking: boolean): { left?: number; top?: number; bottom?: number } {
  if (!asking) return { left: (READ_X + READ_W + PANEL_GAP) * c.s, top: readMid(c) * c.s }
  return { bottom: (c.H - overMine(c, hands)) * c.s }
}

/** A look that no longer fits the table closes: my hand of chaos cards changed, or my turn ended. */
export function lookAfter(look: HandLook, was: TableModel, now: TableModel): HandLook {
  const same = was.myChaos.join() === now.myChaos.join()
  const ended = was.turn?.place === 0 && now.turn?.place !== 0
  // a card in play stays up to be read until the match is over
  const read = now.phase === 'over' || now.phase === 'discarding' ? null : (look.read ?? null)
  return same && !ended ? { ...pickLook(look), read } : { open: false, picked: null, ask: null, read }
}
const pickLook = ({ open, picked, ask }: HandLook): HandLook => ({ open, picked, ask })

/** My cards open to read, or go back to the felt (the one I was reading with them). */
export function openHand(st: Stage, on: boolean): void {
  const t = st.t
  if (t.open === on && t.picked === null && t.ask === null) return
  const asked = t.ask !== null
  Object.assign(t, { open: on, picked: null, ask: null })
  if (!st.fast) sample(on ? 'card-fan' : 'card-slide', 0.4)
  st.relayout(0.32)
  if (on) { if (st.fast) t.lights.hand.k = 0; else st.track(gsap.to(t.lights.hand, { k: 0, duration: 0.3 })) }
  if (asked) glow(st, null)
}

/** A card in play comes up to be read where one of mine would (null: it goes). */
export function readInPlay(st: Stage, id: string | null): void {
  const t = st.t, w = st.w, old = w.cards.get(READ_KEY)
  if (id !== null && (t.open || t.picked !== null)) openHand(st, false)
  if (old) { gsap.killTweensOf(old); w.cards.delete(READ_KEY) }
  t.read = id
  if (id === null) return
  const o = cardOf(w, READ_KEY, id, true), pose = readPose(st.c)
  Object.assign(o, { p: [...pose.p], q: [...pose.q], s: pose.s, light: pose.light, vis: true })
  if (st.fast) return
  sample('card-slide', 0.4)
  gsap.fromTo(o, { alpha: 0, s: pose.s * 0.85 }, { alpha: 1, s: pose.s, duration: 0.22, ease: 'power2.out' })
}

/** Which of my hands is the picked card for: the ones that can take it light in mint and the others
 * dim (null: the question is over). */
export function askHands(st: Stage, hands: number[] | null): void {
  st.t.ask = hands
  st.relayout(0.25)
  glow(st, hands)
}

function glow(st: Stage, hands: number[] | null): void {
  const poses = st.spots()
  st.model.seats[0]?.hands.forEach((hd, h) => hd.cards.forEach((_, k) => {
    const key = handKey(st.model.me, h, k), o = st.w.cards.get(key)
    if (!o) return
    const to = hands ? askLook(hands, h) : { mint: 0, light: poses.get(key)?.light ?? 0 }
    if (st.fast) Object.assign(o, to)
    else st.track(gsap.to(o, { ...to, duration: 0.25 }))
  }))
}
export const askLook = (hands: readonly number[], h: number) => (hands.includes(h) ? { mint: ASK.mint, light: ASK.light } : { mint: 0, light: ASK.off })

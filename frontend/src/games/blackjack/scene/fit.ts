/** The 21's footprints on the screen (the camera looks straight down, so the felt's plane is the
 * screen's): every card, plate, medallion, chip and object the table lays down, and the boxes
 * the HUD takes over it, for the kit's overlap test (spec §5.4). Things that lie over each other on
 * purpose share an id: the cards of one hand, the shoe and its next card, a seat's tag and its medallion, my two stacks. */

import { Q } from '../../kit/render/math'
import { CARD_H, CARD_W, CHIP_R, PLATE_D, PLATE_W } from '../../kit/render/mesh'
import type { Footprint } from '../../kit/scene/fit'
import type { BlackjackScene } from './BlackjackScene'
import { TRAY_CHIP } from './build'
import { handOpen } from './hand'
import { LABEL, myLines } from './labels'
import { BALANCE, balanceScale } from './layout'
import { myPileSlots, myPlateSpots, NEXT_KEY, pillAt, STAKE_KEY } from './place'

/** The HUD's boxes over the table, in CSS px from the mockup's own page: the cartouche,
 * the corner, the bar's buttons, the balance with its lines, the turn's pill. */
export const HUD = {
  top: (w: number) => [10, 8, w - 122, 54] as const,
  corner: (w: number) => [w - 105, 10, 95, 59] as const,
  /** The bar's buttons: the whole width in a round; right of the tray while bets are open. */
  bar: (w: number, h: number, betting: boolean) => (betting ? [186, h - 54, w - 194, 46] : [8, h - 54, w - 16, 46]) as readonly [number, number, number, number],
  /** A letter of the lines under the balance, in px. */
  letter: 7.4,
  turn: [108, 32] as const,
}

const rect = (id: string, kind: string, x: number, z: number, hw: number, hd: number, c = 1, s = 0): Footprint => ({ id, kind, t: 'r', x, z, hw, hd, c, s, r: 0 })
const circle = (id: string, kind: string, x: number, z: number, r: number): Footprint => ({ id, kind, t: 'c', x, z, hw: 0, hd: 0, c: 1, s: 0, r })

export function footprints(scene: BlackjackScene): Footprint[] {
  const t = scene.table, w = scene.world
  if (!t) return []
  const c = t.layout, m = t.model, out: Footprint[] = []
  // the cards, each group under one id
  const group = (key: string): string => {
    if (key.startsWith('d:')) return 'dealer'
    if (key === STAKE_KEY) return 'stake'
    if (key === NEXT_KEY) return 'shoe'
    if (key.startsWith('x')) return 'chaos'
    const seat = Number(key.slice(1, key.indexOf(':'))), place = c.placeOf(seat)
    // my hands each on their own (a free split's row lies beside the one in play)
    return place === 0 && m.seats[0]!.hands.length > 1 ? `hand:0:${key.split(':')[1]}` : `hand:${place}`
  }
  // my chaos cards open to be read lie over the table on purpose
  const reading = handOpen(m, t)
  for (const card of w.cards.values()) {
    if (!card.vis || (reading && group(card.key) === 'chaos')) continue
    const ax = Q.rot(card.q, [1, 0, 0])
    const len = Math.hypot(ax[0], ax[2]) || 1
    out.push(rect(group(card.key), 'card', card.p[0], card.p[2], (CARD_W * card.s) / 2, (CARD_H * card.s) / 2, ax[0] / len, ax[2] / len))
  }
  // the plates and medallions
  const k = scene.plateScale
  if (w.signs[LABEL.house]) {
    out.push(rect('row:house', 'plate', c.dealer.plate[0], c.dealer.plate[1], (PLATE_W * k * 0.86) / 2, (PLATE_D * k * 0.86) / 2))
    out.push(circle('row:house', 'medal', c.dealer.medal[0], c.dealer.medal[1], 0.405 * k * 0.62 * (t.dial.on ? 1.3 : 1)))
  }
  c.places.forEach((g, place) => {
    if (!g || !w.signs[place]) return
    out.push(rect(`row:${place}`, 'plate', g.tag[0], g.tag[1], (PLATE_W * k * g.pk) / 2, (PLATE_D * k * g.pk) / 2))
    out.push(circle(`row:${place}`, 'medal', g.medal[0], g.medal[1], 0.405 * k * 0.56))
  })
  for (const sp of myPlateSpots(c, m)) {
    if (!w.signs[LABEL.myHand + sp.h]) continue
    out.push(rect(`myplate:${sp.h}`, 'plate', sp.p[0], sp.p[1], (PLATE_W * k * sp.s) / 2, (PLATE_D * k * sp.s) / 2))
  }
  // my chips, the tray
  for (const i of myPileSlots(w)) {
    const pile = w.piles.bet[i], g = w.geo[i]
    if (pile && g && pile.shown > 0) out.push(circle('bet', 'chips', g.bet[0], g.bet[1], CHIP_R))
  }
  for (const tr of t.tray) if (tr.n) out.push(circle('tray', 'chips', tr.p[0], tr.p[1], CHIP_R * TRAY_CHIP))
  // the shoe and the glass
  out.push(rect('shoe', 'shoe', w.fixed.box[0], w.fixed.box[1], (CARD_W + 0.01) / 2, (CARD_H + 0.01) / 2, Math.cos(w.fixed.boxYaw), -Math.sin(w.fixed.boxYaw)))
  if (t.glass > 0.01) out.push(circle('glass', 'glass', c.glass[0], c.glass[1], 0.276 * t.glass))
  // my gala's coupe and my mirror, by my circle
  if (t.objects.coupe > 0.01) out.push(circle('coupe', 'object', ...c.objects.coupe, 0.225 * 0.95 * t.objects.coupe))
  if (t.objects.mirror > 0.01) out.push(circle('mirror', 'object', ...c.objects.mirror, 0.3 * 0.7 * t.objects.mirror))
  // the HUD's boxes, from CSS px
  const W = c.size.w, H = c.size.h
  const hud = (id: string, [x, y, bw, bh]: readonly [number, number, number, number]) => {
    const x0 = c.X(x / c.s), x1 = c.X((x + bw) / c.s), z1 = c.Z(y / c.s), z0 = c.Z((y + bh) / c.s)
    out.push(rect(`hud:${id}`, 'hud', (x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2))
  }
  hud('top', HUD.top(W))
  hud('corner', HUD.corner(W))
  hud('bar', HUD.bar(W, H, m.betting))
  if (!m.spectator) {
    const me = m.seats[0]!
    const lines = myLines(m, 10, scene.words)
    const balY = H - (lines.length > 1 ? 146 : 126)
    const chars = scene.words.format(me.chips).length
    hud('balance', [BALANCE.left, balY, chars * BALANCE.char * balanceScale(chars), 24])
    if (lines.length) hud('balance', [14, balY + 26, Math.max(...lines.map((l) => l.length)) * HUD.letter, 20 * lines.length])
    const pill = pillAt(c, { hands: me.hands.length, playing: m.phase === 'playing', extra: m.marks.extraHands > 0 })
    if (m.betting || m.turn?.place === 0) hud('turn', [W - HUD.turn[0] - (pill.right ?? 10), H - pill.bottom - HUD.turn[1], HUD.turn[0], HUD.turn[1]])
  }
  return out
}

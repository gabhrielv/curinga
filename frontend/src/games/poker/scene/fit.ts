/** Nothing touches anything on screen (spec F2 §7.3), from the mockup's audit: every footprint on
 * the felt (cards, chip columns with the felt their height hides on screen, the box, the discs, the
 * hourglass, the plates and medallions, the brass words) as a rectangle or a circle in the felt's
 * plane, lifted by its height; and the free felt nearest a seat where a word can land. */

import type { Vec2 } from '../../kit/render/math'
import { Q } from '../../kit/render/math'
import { plateScale } from './layout'
import { type Footprint } from '../../kit/scene/fit'
import { COL_R, pileAt, pileColumns } from '../../kit/scene/piles'
import { liftZ, type World } from '../../kit/scene/world'

const rect = (id: string, kind: string, x: number, z: number, hw: number, hd: number, yaw = 0): Footprint => ({ id, kind, t: 'r', x, z, hw, hd, c: Math.cos(yaw), s: Math.sin(yaw), r: 0 })
const circ = (id: string, kind: string, x: number, z: number, r: number): Footprint => ({ id, kind, t: 'c', x, z, hw: 0, hd: 0, c: 1, s: 0, r })

/** The wave 1 objects' meshes at scale 1 (the kit's `stepMesh`, `netMesh`, `ribbonMesh`, measured): `w` across x,
 * from `z0` (toward me) to `z1` along z, and `h` the height of their far side, which the camera's tilt throws up
 * the screen. The ribbon's bow and tails reach toward me; beyond the chips there is only its band. */
export const OBJECT_BOX = {
  step: { w: 0.338, z0: -0.104, z1: 0.104, h: 0.1385 },
  net: { w: 0.538, z0: -0.169, z1: 0.1365, h: 0.02 },
  ribbon: { w: 0.8421, z0: -0.6, z1: 0.4263, h: 0.085 },
} as const
type ObjectBox = (typeof OBJECT_BOX)[keyof typeof OBJECT_BOX]

/** Every footprint on the felt as it shows on screen now. */
export function footprints(w: World, camScale: number): Footprint[] {
  const S = Math.sin((w.elev * Math.PI) / 180)
  const items: Footprint[] = []
  const yawOf = (q: [number, number, number, number]) => { const v = Q.rot(q, [1, 0, 0]); return Math.atan2(v[2], v[0]) }
  for (const c of w.cards.values()) {
    // cards held up (my phone hand, my phone chaos cards) stand in the HUD's band, not on the felt
    if (!c.vis || c.alpha < 0.4 || c.p[1] > 0.3) continue
    // the Raio-X's card stands half out of the box and the phone's pile lies under it: both are the box's
    const boxs = c.key.startsWith('ray') || (w.phone && c.key.startsWith('pile'))
    if (!boxs && Math.hypot(c.p[0] - w.fixed.box[0], c.p[2] - w.fixed.box[1]) < 0.7 && c.p[1] > 0.05) continue // just leaving the box
    const up = Q.rot(c.q, [0, 1, 0])[1] > 0
    const seat = c.key.startsWith('s') ? c.key.slice(1).split(':')[0] : null
    // face-up cards must not touch even their own pair; face-down hands may overlap as dealt
    const id = boxs ? 'box' : c.key.startsWith('pile') ? 'pile' : c.key.startsWith('b') ? `board:${c.key}` : seat !== null ? (up ? `up:${c.key}` : `seat${seat}`) : c.key.startsWith('x') ? 'chaos' : c.key.startsWith('h') ? 'myChaos' : c.key
    items.push(rect(id, `card ${c.key}`, c.p[0], c.p[2] + liftZ(w, Math.max(0, c.p[1])), 0.31 * c.s, 0.44 * c.s, yawOf(c.q)))
  }
  // the box stands 0.3 tall: on screen it hides the felt behind it up to its lid's back edge
  const bx = w.fixed.box, bl = liftZ(w, 0.32 + w.fixed.boxY), turned = Math.abs(Math.sin(w.fixed.boxYaw)) > 0.7
  items.push(rect('box', 'box', bx[0], bx[1] + bl / 2, turned ? 0.53 : 0.4, (turned ? 0.4 : 0.53) + bl / 2))
  const piles: [string, ReturnType<typeof pileAt>][] = []
  w.geo.forEach((g, i) => {
    if ((w.piles.stack[i]?.shown ?? 0) > 0 && !g.hidePile) piles.push([`stack${i}`, pileAt(w, 'stack', i)])
    if ((w.piles.bet[i]?.shown ?? 0) > 0) piles.push([`bet${i}`, pileAt(w, 'bet', i)])
  })
  if (w.piles.pot.shown > 0) piles.push(['pot', pileAt(w, 'pot', 0)])
  // a column's top shows further back on screen: its footprint runs from its front edge to its top's back edge
  for (const [id, it] of piles) {
    for (const { x, z, y } of pileColumns(it)) {
      const lz = liftZ(w, y + 0.034)
      items.push(circ(id, 'chips', x, z, COL_R))
      if (lz > 0.02) items.push(rect(id, 'chips', x, z + lz / 2, COL_R, lz / 2 + COL_R))
    }
  }
  for (const [k, r] of [['dealer', 0.22], ['sb', 0.17], ['bb', 0.17]] as const) {
    const d = w.discs[k]
    if (d.vis <= 0.5 || (d.onBet && d.seat !== null)) continue // a blind riding on its own bet
    items.push(circ(`disc:${k}`, k, d.p[0], d.p[2], r))
  }
  if (w.hg.vis > 0.5 && w.hg.c) {
    const hl = liftZ(w, 0.62)
    items.push(circ('hourglass', 'hourglass', w.hg.c[0], w.hg.c[2], 0.22), rect('hourglass', 'hourglass', w.hg.c[0], w.hg.c[2] + hl / 2, 0.21, hl / 2))
  }
  const k = plateScale(w, camScale)
  w.geo.forEach((g, i) => {
    if (!w.signs[i]) return
    items.push(rect(`sign${i}`, 'plate', g.sign[0], g.sign[1] + (0.23 * k) / S, 0.78 * k, (0.22 * k) / S))
    if (i !== 0) for (const [x, z, r] of medal(g.sign[0], g.sign[1], k, S)) items.push(circ(`sign${i}`, 'medal', x, z, r))
  })
  // the wave 1 objects: the ribbon round the pot (the pot's own felt), the nets and steps by their owners
  const objRect = (id: string, kind: string, o: { p: [number, number, number]; q: [number, number, number, number]; s: number }, b: ObjectBox) => {
    const lz = liftZ(w, b.h * o.s)
    const mid = Q.rot(o.q, [0, 0, ((b.z0 + b.z1) / 2) * o.s])
    items.push(rect(id, kind, o.p[0] + mid[0], o.p[2] + mid[2] + lz / 2, (b.w / 2) * o.s, ((b.z1 - b.z0) / 2) * o.s + lz / 2, yawOf(o.q)))
  }
  if (w.ribbon.vis > 0.5) objRect('pot', 'ribbon', w.ribbon, OBJECT_BOX.ribbon)
  for (const o of w.objects) if (o.vis > 0.5) objRect(`${o.kind}${o.place}`, o.kind, o, OBJECT_BOX[o.kind])
  for (const st of w.stamps) {
    if (st.flat || st.alpha < 0.3 || st.k <= 0) continue
    items.push(rect(`word:${st.text}`, `word ${st.text}`, st.p[0], st.p[2] + liftZ(w, st.y0), st.size * st.aspect * 0.46, (st.size * 0.36) / S))
  }
  return items
}

/** A seat's medallion, a disc 0.42k across standing 0.91k above its plate's foot, turned to the camera: on the felt it
 * hides an oval 1/S deeper than wide, drawn as three circles along it (a little fuller than the oval at its flanks). */
function medal(x: number, z: number, k: number, S: number, r = 0.42 * k): [number, number, number][] {
  const cz = z + (0.91 * k) / S, d = r / S - r
  return [[x, cz - d, r], [x, cz, r], [x, cz + d, r]]
}

/* ---------- where a word can land: the free felt nearest its seat ---------- */
type Ob = [number, number, number]

/** Everything a word must keep off, as circles on the felt (x, z, radius), as the mockup counts them. */
export function obstacles(w: World, camScale: number, potGone = false): Ob[] {
  const ob: Ob[] = []
  const add = (x: number, z: number, r: number) => ob.push([x, z, r])
  add(w.fixed.box[0], w.fixed.box[1], 0.62)
  for (let k = 0; k < 5; k++) { const [x, z] = w.fixed.board(k); add(x, z, 0.42 * w.fixed.boardS) }
  // chip piles by their real columns: each column and the felt its height hides on screen
  const pileObs = (it: ReturnType<typeof pileAt>) => {
    for (const { x, z, y } of pileColumns(it)) { add(x, z, 0.2); const lz = liftZ(w, y + 0.034); if (lz > 0.15) add(x, z + lz, 0.2) }
  }
  if (w.piles.pot.shown > 0 && !potGone) pileObs(pileAt(w, 'pot', 0))
  // cards, the lifted ones where they show on screen (a seat's cards lie turned: a wider circle)
  for (const c of w.cards.values()) if (c.vis && c.alpha > 0.4) add(c.p[0], c.p[2] + liftZ(w, Math.max(0, c.p[1])), (c.s > 1.2 ? 0.37 : 0.42) * c.s)
  w.geo.forEach((g, i) => {
    if ((w.piles.stack[i]?.shown ?? 0) > 0 && !g.hidePile) pileObs(pileAt(w, 'stack', i))
    if ((w.piles.bet[i]?.shown ?? 0) > 0) pileObs(pileAt(w, 'bet', i))
  })
  // phone: my balance sits at the bottom left, and nothing lands below my cards, where the plates are
  if (w.phone && w.phoneZ) {
    const z0 = w.phoneZ.myZ
    for (const [x, z] of [[-2.0, z0 + 0.75], [-1.05, z0 + 0.75], [-2.0, z0 - 0.05], [-1.05, z0 - 0.05], [-2.0, z0 - 0.85]] as Vec2[]) add(x, z, 0.55)
    for (let x = -2.6; x <= 2.6; x += 0.65) add(x, z0 - 1.25, 0.6)
  }
  if (w.hg.vis && w.hg.c) add(w.hg.c[0], w.hg.c[2], 0.3)
  if (w.loupe.vis) add(w.loupe.p[0], w.loupe.p[2], 0.45)
  for (const o of w.objects) if (o.vis > 0.5) add(o.p[0], o.p[2], (OBJECT_BOX[o.kind].w / 2) * o.s + 0.1)
  // the plates and medallions stand up from the rail: the felt they hide on screen lies behind them
  const S = Math.sin((w.elev * Math.PI) / 180), k = plateScale(w, camScale)
  w.geo.forEach((g, i) => {
    if (!w.signs[i]) return
    for (const dx of [-0.62, -0.2, 0.2, 0.62]) add(g.sign[0] + dx * k, g.sign[1] + (0.23 * k) / S, 0.32 * k)
    if (i !== 0) for (const [x, z, r] of medal(g.sign[0], g.sign[1], k, S, 0.5 * k)) add(x, z, r)
  })
  // words already on the table keep their place
  for (const st of w.stamps) {
    if (st.alpha < 0.2 && st.k > 0) continue
    if (st.flat) { add(st.p[0], st.p[2], st.size * 0.45); continue }
    const hw = st.size * st.aspect * 0.42, zz = st.p[2] + liftZ(w, st.y0)
    for (let j = -1; j <= 1; j++) add(st.p[0] + j * hw, zz, st.size * 0.55)
  }
  for (const k2 of ['dealer', 'sb', 'bb'] as const) { const d = w.discs[k2]; if (d.vis) add(d.p[0], d.p[2], 0.32) }
  return ob
}

/** The free spot nearest the first candidates for a word `halfW` wide floating at height y; with
 * no clean spot it looks further, then shrinks the word (`scale`), never landing on things.
 * `potGone`: the pot is on its way to its winner, so its felt counts as free. */
export function freeSpot(w: World, camScale: number, cands: Vec2[], halfW: number, halfH: number, y = 0.3, more: Vec2[] | null = null, shrinkFirst = false, potGone = false): { at: Vec2; scale: number } {
  const ob = obstacles(w, camScale, potGone), dz = liftZ(w, y), S = Math.sin((w.elev * Math.PI) / 180)
  // overlap measured on screen: a step back on the felt is sin(elev) of a step up the screen
  const score = (c: Vec2, hw: number, k: number) => {
    let pen = k * 0.05
    const hh = (halfH * (hw / halfW)) / S
    for (let sx = -1; sx <= 1; sx += 0.5) {
      for (const sy of [-1, 0, 1]) {
        const x = c[0] + sx * hw, z = c[1] + dz + sy * hh
        for (const [ox, oz, r] of ob) { const d = Math.hypot(x - ox, (z - oz) * S); if (d < r + 0.1) pen += (r + 0.1 - d) * (sy ? 2 : 3) }
        // the letters' lower edge may hang over the near rail (it floats toward the camera there), never over the far one
        const e = (x * x) / (w.A - 0.2) ** 2 + (z * z) / (w.B - 0.15) ** 2
        if (e > 1 && !(sy < 0 && z < 0)) pen += (e - 1) * 6
      }
    }
    return pen
  }
  let best = cands[0] ?? [0, 0], bestP = Infinity, scale = 1
  const tryAll = (list: Vec2[], hw: number, sc: number) => list.forEach((c, k) => { const p = score(c, hw, k); if (p < bestP - 1e-6) { bestP = p; best = c; scale = sc } })
  tryAll(cands, halfW, 1)
  if (bestP > 0.12 && more) tryAll(more, halfW, 1)
  // a word that belongs to one place (my hand's name) gets smaller before it moves away
  if (shrinkFirst) { if (bestP > 0.12) tryAll(cands, halfW * 0.85, 0.85); if (bestP > 0.12) tryAll(cands, halfW * 0.72, 0.72) }
  if (bestP > 0.12) {
    const [x0, z0] = cands[0] ?? [0, 0]
    for (let gx = -3; gx <= 3; gx += 0.25) {
      for (let gz = -2.5; gz <= 2.5; gz += 0.25) {
        const dist = Math.hypot(gx, gz)
        if (dist > 3.2) continue
        const c: Vec2 = [x0 + gx, z0 + gz]
        const p = score(c, halfW, 0) + 0.06 + dist * 0.025
        if (p < bestP - 1e-6) { bestP = p; best = c; scale = 1 }
      }
    }
  }
  if (bestP > 0.2) tryAll([...cands, ...(more ?? [])], halfW * 0.8, 0.8)
  if (bestP > 0.2) tryAll([...cands, ...(more ?? [])], halfW * 0.65, 0.65)
  return { at: best, scale }
}

/** The free felt nearest a seat's bet for a word. */
export function seatSpot(w: World, camScale: number, place: number, halfW: number, halfH: number, y = 0.3): { at: Vec2; scale: number } {
  const g = w.geo[place]!
  const cands: Vec2[] = [
    [g.bet[0] - g.nx * 0.45, g.bet[1] - g.nz * 0.35], [g.bet[0] - g.nx * 0.95, g.bet[1] - g.nz * 0.85],
    [g.bet[0] + g.tx * 1.0, g.bet[1] + g.tz * 1.0], [g.bet[0] - g.tx * 1.0, g.bet[1] - g.tz * 1.0],
    [g.bet[0] - g.nx * 1.5 + g.tx * 0.5, g.bet[1] - g.nz * 1.4 + g.tz * 0.5], [g.bet[0] - g.nx * 1.5 - g.tx * 0.5, g.bet[1] - g.nz * 1.4 - g.tz * 0.5],
  ]
  const more: Vec2[] = []
  for (const u of [0.25, 0.42, 0.6]) for (const side of [0, 1, -1]) more.push([g.bet[0] + (0 - g.bet[0]) * u + g.tx * side * 0.9, g.bet[1] + (w.fixed.pot[1] - g.bet[1]) * u + g.tz * side * 0.9])
  return freeSpot(w, camScale, cands, halfW, halfH, y, more)
}

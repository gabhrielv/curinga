/** The world as one frame for the renderer (the mockup's `buildFrame`, `particleList` and
 * `renderFrame`): the table, the plates and medallions, the cards (the lifted ones casting a soft
 * shadow), the chips at rest and in flight, the discs, the box, the hourglass, the side tables, the
 * loupe, the wave 1 objects, gold leaf, the brass words and the glass last. */

import { CHIP_CELL } from '../../kit/render/art'
import type { Draw, Frame, Instance, Particle } from '../../kit/render/frame'
import { clamp, lerp, Q, smooth, type Vec3 } from '../../kit/render/math'
import { pileAt } from '../../kit/scene/piles'
import { type CardObj, faceQ, type Mark, placeOfSeat, type World } from '../../kit/scene/world'
import { plateScale } from './layout'

export interface CameraLike {
  cx: number
  cy: number
  scale: number
  roll: number
  shakeX: number
  shakeY: number
  elev: number
}

export interface ViewSize { w: number; h: number }

const cardItem = (c: CardObj): Instance => ({ p: c.p, s: c.s, q: c.q, a: [c.cell, c.back, c.bend, c.light], b: [c.alpha, c.gold, c.mint, c.burn] })

/** The hourglass's sand falls in steps smaller than a pixel: a table that only waits is the same picture between them. */
const SAND_STEPS = 256

/** The draws of one frame; `blobs` gets the soft shadows of lifted cards and flying chips. */
export function buildDraws(w: World, cam: CameraLike, size: ViewSize, lampPos: Vec3, blobs: Mark[]): Draw[] {
  const draws: Draw[] = []
  const D = (mesh: Draw['mesh'], items: Instance[], extra: Partial<Draw> = {}) => { if (items.length) draws.push({ mesh, items, ...extra }) }
  D('floor', [{ p: [0, 0, 0] }], { noShadow: true })
  D('table', [{ p: [0, 0, 0] }])
  // seat signs: a brass plate under a brass medallion, upright on the rosewood band, turned to the camera
  const fq = faceQ(w)
  const up = Q.rot(fq, [0, 0, 1])
  const plates: Instance[] = [], medals: Instance[] = []
  const halfW = (size.w / 2 - 6) / cam.scale
  const k = plateScale(w, cam.scale)
  w.signs.forEach((sg, i) => {
    const g = w.geo[i]
    if (!sg || !g) return
    let sx = g.sign[0]
    if (w.phone) sx = clamp(sx, -(halfW - 0.8 * k), halfW - 0.8 * k)
    // slid toward the camera along the view ray (its place on screen stays), so nothing behind cuts it
    const vv: Vec3 = [0, Math.sin((w.elev * Math.PI) / 180), -Math.cos((w.elev * Math.PI) / 180)]
    const base: Vec3 = [sx + vv[0] * 1.2, 0.02 + vv[1] * 1.2, g.sign[1] + vv[2] * 1.2]
    const pc: Vec3 = [base[0] + up[0] * 0.23 * k, base[1] + up[1] * 0.23 * k, base[2] + up[2] * 0.23 * k]
    plates.push({ p: pc, s: k, q: fq, a: [i, 0, 0, 0], b: [1, sg.on, sg.dim, 0] })
    const mc: Vec3 = [pc[0] + up[0] * 0.68 * k, pc[1] + up[1] * 0.68 * k, pc[2] + up[2] * 0.68 * k]
    // the bottom seat's plate (a spectator's view) has no medallion: it would stand over that seat's cards
    if (i !== 0) medals.push({ p: mc, s: k * (1 + sg.pop), q: fq, a: [i, 0, 0, 0], b: [1, sg.on, sg.dim, 0] })
  })
  D('plate', plates, { noShadow: true })
  D('medal', medals, { noShadow: true })
  // cards: those held up cast a soft shadow where the lamp drops it on the felt
  const cards: Instance[] = [], lifted: Instance[] = []
  for (const c of w.cards.values()) {
    if (!c.vis) continue
    if (c.p[1] > 0.22 && c.p[1] < 4) {
      lifted.push(cardItem(c))
      const f = c.p[1] / Math.max(0.5, lampPos[1] - c.p[1])
      blobs.push({ x: c.p[0] + (c.p[0] - lampPos[0]) * f, z: c.p[2] + (c.p[2] - lampPos[2]) * f, r: 0.42 * c.s + c.p[1] * 0.22, kind: 4, k: clamp(0.75 - c.p[1] * 0.18, 0.2, 0.7) * c.alpha })
    } else cards.push(cardItem(c))
  }
  D('card', cards)
  D('card', lifted, { noShadow: true })
  // chips at rest
  const chips: Instance[] = []
  w.geo.forEach((g, i) => {
    if ((w.piles.stack[i]?.shown ?? 0) > 0 && !g.hidePile) chips.push(...pileAt(w, 'stack', i).chips)
    if ((w.piles.bet[i]?.shown ?? 0) > 0) chips.push(...pileAt(w, 'bet', i).chips)
  })
  if (w.piles.pot.shown > 0) chips.push(...pileAt(w, 'pot', 0).chips)
  // chips in flight tumble and settle flat as they land; one soft shadow under each flight, by where it lands
  const flying: Instance[] = []
  const groups = new Map<string, { x: number; z: number; y: number; n: number }>()
  for (const f of w.flyers) {
    if (f.t < 0) continue
    const u = clamp(f.t / f.dur, 0, 1), e = 1 - Math.pow(1 - u, 2.2)
    const p: Vec3 = [lerp(f.p0[0], f.p1[0], e), lerp(f.p0[1], f.p1[1], u) + Math.sin(u * Math.PI) * f.arc, lerp(f.p0[2], f.p1[2], e)]
    const settle = 1 - smooth(0.6, 1, u)
    flying.push({ p, q: Q.axis(f.spin[0], f.spin[1], f.spin[2], f.t * f.spinV * settle), a: [f.den, 0, 0, 0] })
    if (p[1] > 0.12) {
      const key = `${Math.round(f.p1[0] * 4)},${Math.round(f.p1[2] * 4)}`
      const g = groups.get(key) ?? { x: 0, z: 0, y: 0, n: 0 }
      g.x += p[0]; g.z += p[2]; g.y += p[1]; g.n++
      groups.set(key, g)
    }
  }
  for (const g of groups.values()) { const y = g.y / g.n; blobs.push({ x: g.x / g.n, z: g.z / g.n, r: 0.3 + y * 0.14 + Math.min(g.n, 8) * 0.03, kind: 4, k: clamp(0.45 - y * 0.2, 0.08, 0.4) }) }
  // the chips I drag up to raise: a short stack under my finger
  if (w.dragChips) { const [x, , z] = w.dragChips; for (let k = 0; k < 7; k++) chips.push({ p: [x + Math.sin(k * 2.1) * 0.01, 0.12 + k * 0.0345, z], q: Q.axis(0, 1, 0, k * 1.3), a: [k < 3 ? 3 : 2, 0, 0, 0] }) }
  D('chip', chips, { shadowMesh: 'chipLo' })
  D('chip', flying, { noShadow: true })
  // the discs (on the phone a blind's disc rides on top of its seat's bet)
  const d = w.discs
  if (d.dealer.vis) D('disc', [{ p: d.dealer.p, q: d.dealer.q, a: [CHIP_CELL.D, 0, 0, 0], b: [d.dealer.vis, 0, 0, 0] }])
  const blinds: Instance[] = []
  for (const [key, cell] of [['sb', CHIP_CELL.SB], ['bb', CHIP_CELL.BB]] as const) {
    const disc = d[key]
    if (!disc.vis) continue
    let p = disc.p
    if (disc.onBet && disc.seat !== null) {
      const place = placeOfSeat(w, disc.seat)
      const g = w.geo[place]
      if (g) { const h = (w.piles.bet[place]?.shown ?? 0) > 0 ? pileAt(w, 'bet', place).height : 0; p = [g.bet[0], h + 0.012, g.bet[1]] }
    }
    blinds.push({ p, q: disc.q, a: [cell, 1, 0, 0], b: [disc.vis, 0, 0, 0] })
  }
  D('blind', blinds)
  // the dealer's box and the hourglass
  D('cardbox', [{ p: [w.fixed.box[0], w.fixed.boxY, w.fixed.box[1]], q: Q.axis(0, 1, 0, w.fixed.boxYaw), a: [0, 52, 0, 0] }])
  const hg = w.hg
  let hgDraw: Instance | null = null
  if (hg.vis > 0.01 && hg.c) {
    const s = (w.phone ? 0.88 : 1.05) * hg.vis
    // the glass turns about its middle: its base point follows the turn
    const mid = Q.rot(hg.q, [0, 0.31 * s, 0])
    hg.p = [hg.c[0] - mid[0], hg.c[1] - mid[1] - (0.31 - 0.31 * s), hg.c[2] - mid[2]]
    D('hgFrame', [{ p: hg.p, q: hg.q, s }])
    const lv = Math.ceil(clamp(hg.level, 0, 1) * SAND_STEPS) / SAND_STEPS
    const upv = Q.rot(hg.q, [0, 1, 0])
    const at = (h: number): Vec3 => [hg.p[0] + upv[0] * h * s, hg.p[1] + upv[1] * h * s, hg.p[2] + upv[2] * h * s]
    if (lv > 0.02) D('sandFunnel', [{ p: at(0.315), q: hg.q, s: 0.118 * s * Math.sqrt(lv), a: [0, 0, Math.sqrt(lv) * 0.75 + 0.05, 0] }])
    D('sandPile', [{ p: at(0.05), q: hg.q, s: 0.12 * s, a: [0, 0, 0.12 + (1 - lv) * 0.55, 0] }])
    hgDraw = { p: hg.p, q: hg.q, s }
  }
  // the side tables (desktop): the ashtray with a cigarette in its long holder, the glass
  const [sl, sr] = w.fixed.side
  if (!w.phone) {
    D('sidetable', [{ p: sl }, { p: sr }])
    D('ashtray', [{ p: [sl[0], sl[1] + 0.01, sl[2]] }])
    const cpos: Vec3 = [sl[0] + 0.12, sl[1] + 0.155, sl[2] - 0.12]
    D('cigarette', [{ p: cpos, q: Q.mul(Q.axis(0, 1, 0, 2.5), Q.axis(0, 0, 1, -0.08)) }])
    w.cigarTip = [cpos[0], cpos[1] + 0.02, cpos[2]]
    D('whisky', [{ p: [sr[0], sr[1] + 0.01, sr[2]] }])
    D('ice', [{ p: [sr[0] - 0.06, sr[1] + 0.33, sr[2] + 0.04], q: Q.euler(0.25, 0.5, 0.18) }, { p: [sr[0] + 0.08, sr[1] + 0.31, sr[2] - 0.06], q: Q.euler(-0.2, 1.1, 0.35) }])
  } else w.cigarTip = null
  const loupes = [{ ...w.loupe, size: 1 }, w.peek].filter((l) => l.vis > 0.01)
  if (loupes.length) D('loupe', loupes.map((l) => ({ p: l.p, q: l.q, s: l.vis * l.size })))
  // the wave 1 objects: the Rede's nets and the Degrau's steps by their owners, the Mordaça's ribbon round the
  // pot, each growing from nothing as it comes in (the mockup's)
  for (const kind of ['net', 'step'] as const) D(kind, w.objects.filter((o) => o.kind === kind && o.vis > 0.01).map((o) => ({ p: o.p, q: o.q, s: o.s * Math.min(1, o.vis) })))
  const rb = w.ribbon
  if (rb.vis > 0.01) D('ribbon', [{ p: rb.p, q: rb.q, s: rb.s * rb.vis }])
  // gold leaf
  const leaves: Instance[] = []
  for (const l of w.leaves) {
    if (l.age < 0) continue
    leaves.push({ p: l.p, s: l.s, q: l.q, a: [0, 0, 0, l.seed], b: [l.fadeAt !== null ? clamp(1 - (l.age - l.fadeAt) / 0.35, 0, 1) : clamp((l.life - l.age) / 1.2, 0, 1), 0, 0, 0] })
  }
  D('leaf', leaves, { noShadow: true })
  // the brass words
  for (const st of w.stamps) {
    if (st.alpha <= 0.01) continue
    const q = Q.mul(Q.axis(1, 0, 0, (((w.elev - 90) * Math.PI) / 180) * (1 - st.tilt)), Q.axis(0, 1, 0, st.rot))
    draws.push({
      mesh: 'stamp',
      items: [{ p: st.p, s: st.size * (1 - 0.4 * st.sq), q, a: [st.mint, st.strike, (st.aspect * (1 + 0.9 * st.sq)) / (1 - 0.4 * st.sq), 0], b: [st.alpha, st.danger, st.cere, st.flat ? 1 : 0] }],
      stamp: st.stamp, stampK: st.k, depthWrite: false, noShadow: true, noDepth: !st.flat,
    })
  }
  // glass last
  if (!w.phone) D('tumbler', [{ p: [sr[0], sr[1] + 0.01, sr[2]] }], { glass: true })
  if (hgDraw) D('hgGlass', [hgDraw], { glass: true })
  for (const lp of loupes) {
    const sx = size.w / 2 + (lp.p[0] - cam.cx) * cam.scale
    const sy = size.h / 2 - (lp.p[2] * Math.sin((w.elev * Math.PI) / 180) + (lp.p[1] + 0.04) * Math.cos((w.elev * Math.PI) / 180) - cam.cy) * cam.scale
    draws.push({ mesh: 'lens', items: [{ p: lp.p, q: lp.q, s: lp.vis * lp.size }], glass: true, lensC: [sx / size.w, 1 - sy / size.h], lensK: lp.lens })
  }
  return draws
}

export function particleList(w: World): Particle[] {
  const out: Particle[] = []
  for (const p of w.parts) {
    const life = p.age / p.life
    if (p.kind === 5) {
      const a = Math.sin(Math.min(1, life) * Math.PI) * 0.9
      out.push({ x: p.x + Math.sin(p.age * 0.9 + p.seed) * 0.12 * p.age, y: p.y, z: p.z, size: p.size + (p.grow ?? 0) * p.age, r: a, g: 0, bb: 0, a: p.seed, kind: 5 })
      continue
    }
    let a = (1 - life) * (p.kind === 6 ? 0.55 : 1)
    let size = p.size
    if (p.kind === 6) size = p.size * (1 + life * 1.8)
    if (p.grow) size = p.size + p.grow * p.age
    if (p.kind === 8) a = Math.sin(life * Math.PI) * 0.9
    const sx = p.stretch ? p.vx * 14 : 0, sy = p.stretch ? (p.vz * 0.6 + p.vy) * 14 : 0
    out.push({ x: p.x, y: p.y, z: p.z, size, r: p.col[0], g: p.col[1], bb: p.col[2], a, kind: p.kind, sx, sy, rot: p.age * 3 })
  }
  return out
}

/** One whole frame: the still lamp (higher and stronger over the long phone table), the camera with
 * its shake, punch and zoom, and the post. Moves the camera as the effects ask. */
export function frameOf(w: World, cam: CameraLike, size: ViewSize): Frame {
  const fx = w.fx, t = w.time
  const lamp = w.phone
    ? { x: w.lamp.x, y: 11.5, z: w.lamp.z, i: w.lamp.i * 1.55, cosOuter: Math.cos(0.92), cosInner: Math.cos(0.42), color: w.lamp.col }
    : { x: w.lamp.x, y: 8.6, z: w.lamp.z, i: w.lamp.i * 1.08, cosOuter: Math.cos(0.9), cosInner: Math.cos(0.3), color: w.lamp.col }
  const sh = fx.trauma * fx.trauma
  const base = w.camBase
  cam.cx = base.cx + (fx.focus ? fx.focus[0] * fx.focusK : 0)
  cam.cy = base.cy + (fx.focus ? fx.focus[1] * fx.focusK : 0)
  cam.scale = base.scale * (1 + fx.punch + fx.zoom)
  cam.shakeX = sh * 14 * Math.sin(t * 47.0) + sh * 6 * Math.sin(t * 91.0)
  cam.shakeY = sh * 12 * Math.sin(t * 53.0 + 1.3) + sh * 5 * Math.cos(t * 83.0)
  cam.roll = sh * 0.012 * Math.sin(t * 37.0) + fx.roll
  const S = Math.sin((w.elev * Math.PI) / 180), C = Math.cos((w.elev * Math.PI) / 180)
  const toScreen = (x: number, y: number, z: number): [number, number] => [size.w / 2 + (x - cam.cx) * cam.scale, size.h / 2 - (z * S + y * C - cam.cy) * cam.scale]
  const spotPx = fx.spot ? [...toScreen(fx.spot[0], 0, fx.spot[1]), fx.spot[2] * base.scale, fx.spotK] as [number, number, number, number] : undefined
  const blobs: Mark[] = []
  const draws = buildDraws(w, cam, size, [lamp.x, lamp.y, lamp.z], blobs)
  return {
    time: t, lamp, draws, particles: particleList(w),
    post: { bloom: fx.bloom, threshold: 2.0, cutZ: w.phone ? -(w.B + 1.0) : -99, vig: 0.9, sat: fx.sat, expo: fx.expo, bars: fx.bars, waves: w.waves.map((v) => [v.x, v.y, v.r, v.a]), ...(spotPx ? { spotPx } : {}) },
    marks: [...w.marks, ...blobs.slice(0, 7)].map((m) => [m.x, m.z, m.r, m.kind + clamp(m.k, 0, 0.79)]),
    up: fx.up, dim: fx.dim,
    ...(fx.spot ? { spotW: [fx.spot[0], fx.spot[1], fx.spot[2], fx.spotK] as [number, number, number, number] } : {}),
    mint: [w.mint.p[0], w.mint.p[1], w.mint.p[2], w.mint.k],
  }
}

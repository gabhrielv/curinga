/** The 21's table as one frame for the renderer (the mockup's `buildFrame`): the felt, the plates and
 * medallions lying flat, the cards, my chips, the tray, the tokens, the shoe, the glass. Seen from
 * straight above an orthographic camera cannot see height, so a card in the air reads larger. */

import { TOKEN_CELL } from '../../kit/render/art'
import type { Draw, Frame, Instance, Particle } from '../../kit/render/frame'
import { clamp, lerp, Q, type Vec2, type Vec3 } from '../../kit/render/math'
import { CHIP_H } from '../../kit/render/mesh'
import type { CardObj, Mark, World } from '../../kit/scene/world'
import { LABEL } from './labels'
import { plateK, TRAY_DENS } from './layout'
import { BLADE_YAW, LIFT, myPileSlots, myPlateSpots, objectSpot, stackItems, type Table21, yawQ } from './place'

/** A card's instance: its size grows with its height over the felt, and its bend always curls its sides
 * up, off the felt: the shader curls a card toward its face, so a face-down card's bend turns over with
 * it (none while it stands on its side, halfway through a turn). */
export function cardItem(c: CardObj): Instance {
  const lift = Math.max(0, c.p[1] - LIFT.from)
  const faceUp = Q.rot(c.q, [0, 1, 0])[1]
  return { p: c.p, s: c.s * (1 + lift * LIFT.grow), q: c.q, a: [c.cell, c.back, c.bend * faceUp, c.light], b: [c.alpha, c.gold, c.mint, c.burn] }
}

/** A tray chip's size: large enough for a thumb. */
export const TRAY_CHIP = 1.88
/** How much of its own colour a chip gives off: the tray lies on the leather, out of the lamp's cone;
 * the ones in the circles only a little, so every bet reads. Never a ring or a halo round them. */
export const CHIP_LIGHT = { tray: 0.55, felt: 0.3 } as const

export function buildDraws(w: World, t: Table21, scale: number): Draw[] {
  const draws: Draw[] = []
  const D = (mesh: Draw['mesh'], items: Instance[], extra: Partial<Draw> = {}) => { if (items.length) draws.push({ mesh, items, ...extra }) }
  const c = t.layout
  D('floor', [{ p: [0, 0, 0] }], { noShadow: true })
  D('table', [{ p: [0, 0, 0] }])
  // the plates and medallions lie flat: the crupiê's under its box, each seat's row over its cards
  const k = plateK(scale)
  const plates: Instance[] = [], medals: Instance[] = []
  const house = w.signs[LABEL.house]
  if (house) {
    plates.push({ p: [c.dealer.plate[0], 0.03, c.dealer.plate[1]], s: k * 0.86, a: [LABEL.house, 0, 0, 0], b: [1, house.on, house.dim, 0] })
    medals.push({ p: [c.dealer.medal[0], 0.09, c.dealer.medal[1]], s: k * 0.62 * (t.dial.on ? 1.3 : 1) * (1 + house.pop), q: yawQ(t.dial.ang), a: [LABEL.house, 0, 0, 0], b: [1, Math.max(house.on, t.dial.on ? 0.55 : 0), 0, 0] })
  }
  c.places.forEach((g, place) => {
    const sg = w.signs[place]
    if (!g || !sg) return
    medals.push({ p: [g.medal[0], 0.09, g.medal[1]], s: k * 0.56 * (1 + sg.pop), a: [place, 0, 0, 0], b: [1, sg.on, sg.dim, 0] })
    plates.push({ p: [g.tag[0], 0.03, g.tag[1]], s: k * g.pk * (1 + sg.pop * 0.6), a: [place, 0, 0, 0], b: [1, sg.on * 0.9, sg.dim, 0] })
  })
  // my hands' plates: above each of a split's two, or above each waiting hand of three or four
  for (const sp of myPlateSpots(c, t.model)) {
    const sg = w.signs[LABEL.myHand + sp.h]
    if (!sg) continue
    plates.push({ p: [sp.p[0], 0.03, sp.p[1]], s: k * sp.s, a: [LABEL.myHand + sp.h, 0, 0, 0], b: [1, sg.on, sg.dim, 0] })
  }
  D('plate', plates, { noShadow: true })
  D('medal', medals, { noShadow: true })
  // the cards: the ones held up cast no shadow of their own
  const cards: Instance[] = [], lifted: Instance[] = []
  for (const card of w.cards.values()) {
    if (!card.vis) continue
    if (card.p[1] > 0.22) lifted.push(cardItem(card))
    else cards.push(cardItem(card))
  }
  D('card', cards)
  D('card', lifted, { noShadow: true })
  // my chips in the circle, and the tray on my rail while bets are open
  const chips: Instance[] = []
  for (const i of myPileSlots(w)) {
    const pile = w.piles.bet[i], g = w.geo[i]
    if (pile && g && pile.shown > 0) chips.push(...stackItems(pile.shown, g.bet, i * 7 + 3))
  }
  // my pile under the finger: dragged off the circle while bets are open, or my hand's bet offered on my turn
  const held = t.dragging ? t.circle : t.offer
  if (w.dragChips && held > 0) {
    const [x, y, z] = w.dragChips
    for (const it of stackItems(held, [x, z], 3)) chips.push({ ...it, p: [it.p[0], it.p[1] + y + 0.02, it.p[2]], s: 1 + y * 0.25 })
  }
  for (const tr of t.tray) {
    const sz = TRAY_CHIP * (1 + tr.pop * 0.12)
    for (let h = 0; h < tr.n; h++) chips.push({ p: [tr.p[0] + Math.sin(h * 2.3) * 0.008, 0.01 + h * CHIP_H * sz, tr.p[1] + Math.cos(h * 1.7) * 0.008], q: yawQ(h === tr.n - 1 ? 0 : h * 1.1 + tr.den), s: sz, a: [TRAY_DENS.indexOf(tr.den) + 1, 0, CHIP_LIGHT.tray, 0] })
  }
  const lit = (it: Instance): Instance => ({ ...it, a: [it.a![0], it.a![1], it.a![2] || CHIP_LIGHT.felt, it.a![3]] })
  D('chip', chips.map(lit), { shadowMesh: 'chipLo' })
  // chips in flight tumble and settle flat as they land; seen from above, the higher the larger
  const flying: Instance[] = []
  for (const f of w.flyers) {
    if (f.t < 0) continue
    const u = clamp(f.t / f.dur, 0, 1), e = 1 - Math.pow(1 - u, 2.2)
    const p: Vec3 = [lerp(f.p0[0], f.p1[0], e), lerp(f.p0[1], f.p1[1], u) + Math.sin(u * Math.PI) * f.arc, lerp(f.p0[2], f.p1[2], e)]
    const settle = 1 - clamp((u - 0.6) / 0.4, 0, 1)
    flying.push({ p, q: Q.axis(f.spin[0], f.spin[1], f.spin[2], f.t * f.spinV * settle), s: 1 + Math.max(0, p[1]) * 0.25, a: [f.den, 0, 0, 0] })
  }
  // chips tossed from the tray, arcing into my circle and hopping on the stack
  for (const f of t.tosses) if (f.t >= 0) flying.push({ p: f.pos, q: f.q, s: 1 + Math.max(0, f.pos[1]) * 0.25, a: [f.den, 0, 0, 0] })
  D('chip', flying.map(lit), { noShadow: true })
  // the bust insurance: a brass token by each seat that holds one, mine beside my cards; the ones in flight
  D('token', [
    ...t.tokens.map((tk): Instance => ({ p: tk.p, q: tk.q, s: tk.s * (1 + Math.max(0, tk.p[1]) * 0.3), a: [TOKEN_CELL.seguro, 1, 0, 0], b: [tk.alpha, 0, 0, 0] })),
    ...t.tokenFly.map((f): Instance => ({ p: f.p, q: Q.mul(yawQ(f.spin), Q.axis(1, 0, 0, f.flip)), s: f.s * (1 + Math.max(0, f.p[1]) * 0.3), a: [TOKEN_CELL.seguro, 1, 0, 0], b: [f.a, 0, 0, 0] })),
  ])
  // the shoe, and the drunk dealer's whisky by it (glass last)
  D('cardbox', [{ p: [w.fixed.box[0], w.fixed.boxY, w.fixed.box[1]], q: yawQ(w.fixed.boxYaw), a: [0, 52, 0, 0] }])
  if (t.glass > 0.01) {
    const [gx, gz] = c.glass, gs = t.glass
    D('whisky', [{ p: [gx, 0, gz], s: gs }])
    D('ice', [{ p: [gx - 0.05 * gs, 0.27 * gs, gz + 0.04], q: Q.euler(0.25, 0.5 + w.time * 0.1, 0.18), s: gs }, { p: [gx + 0.06 * gs, 0.26 * gs, gz - 0.05], q: Q.euler(-0.2, 1.1, 0.35), s: gs }])
  }
  waveObjects(D, t, w.time)
  // gold leaf
  const leaves: Instance[] = []
  for (const l of w.leaves) {
    if (l.age < 0) continue
    leaves.push({ p: l.p, s: l.s, q: l.q, a: [0, 0, 0, l.seed], b: [l.fadeAt !== null ? clamp(1 - (l.age - l.fadeAt) / 0.35, 0, 1) : clamp((l.life - l.age) / 1.2, 0, 1), 0, 0, 0] })
  }
  D('leaf', leaves, { noShadow: true })
  // the brass words, lying flat to the camera; a word in the air reads larger as it drops
  for (const st of w.stamps) {
    if (st.alpha <= 0.01) continue
    const q = Q.axis(0, 1, 0, st.rot)
    const lift = 1 + Math.max(0, st.p[1] - st.y0) * 0.45
    draws.push({
      mesh: 'stamp',
      items: [{ p: st.p, s: st.size * (1 - 0.4 * st.sq) * lift, q, a: [0, 0, (st.aspect * (1 + 0.9 * st.sq)) / (1 - 0.4 * st.sq), 0], b: [st.alpha, st.danger, st.cere, st.flat ? 1 : 0] }],
      stamp: st.stamp, stampK: st.k, depthWrite: false, noShadow: true, noDepth: !st.flat,
    })
  }
  // glass last
  if (t.glass > 0.01) {
    const [gx, gz] = c.glass
    D('tumbler', [{ p: [gx, 0, gz], s: t.glass }], { glass: true })
  }
  return draws
}

/** The bucket's crushed ice: where each piece sits off its middle, and its turn. */
const BUCKET_ICE: readonly (readonly [number, number, number])[] = [[-0.13, 0.09, 0.4], [0.1, -0.1, 1.2], [0.13, 0.12, 2.1], [-0.1, -0.14, 0.8], [0.0, 0.16, 2.7]]

/** The wave's chaos objects (the mockup's `waveObjects`): each grows in when its event starts and
 * shrinks away when it ends. The flag is still at rest; it waves only while `flagWave` runs down. */
function waveObjects(D: (mesh: Draw['mesh'], items: Instance[], extra?: Partial<Draw>) => void, t: Table21, time: number): void {
  const c = t.layout.objects, O = t.objects
  const at = (spot: Vec2, y = 0): Vec3 => [spot[0], y, spot[1]]
  if (O.bucket > 0.01) {
    // the champagne bucket: brass, ice to the rim
    const s = O.bucket, [bx, bz] = c.bucket
    D('bucket', [{ p: at(c.bucket), q: yawQ(0.4), s: s * 1.2 }])
    D('ice', BUCKET_ICE.map(([dx, dz, r]) => ({ p: [bx + dx * s, 0.52 * s, bz + dz * s] as Vec3, q: Q.euler(0.3, r, 0.2), s: s * 0.7 })), { glass: true })
  }
  if (O.coupe > 0.01) {
    // my gala's brass coupe, the wine in it (the whisky's mesh)
    D('coupe', [{ p: at(c.coupe), s: O.coupe * 0.95 }])
    D('whisky', [{ p: at(c.coupe, 0.02), s: O.coupe * 0.8 }])
  }
  if (O.flag > 0.01) {
    const s = O.flag * (1 + O.flagLift * 0.35), frame = O.flagWave > 0 ? Math.floor(time * 9) % 6 : 0
    const q = yawQ(0.62 + Math.sin(time * 3) * 0.05 * O.flagLift)
    D('flagStaff', [{ p: at(c.flag, 0.002), q, s: s * 1.1 }])
    D(`flagCloth${frame}` as Draw['mesh'], [{ p: at(c.flag, 0.002), q, s: s * 1.1 }])
  }
  if (O.blade > 0.01) {
    const b = O.bladeAt ?? { p: at(c.blade, 0.004), yaw: BLADE_YAW }
    D('blade', [{ p: b.p, q: yawQ(b.yaw), s: O.blade * 0.85 }])
  }
  if (O.mirror > 0.01) D('mirror', [{ p: at(objectSpot(t, 'mirror'), 0.01), q: Q.mul(yawQ(2.4), Q.axis(1, 0, 0, 0.18)), s: O.mirror * 0.7 }])
  if (O.bell > 0.01) {
    const sw = O.bellSwing * Math.sin(time * 18)
    D('bell', [{ p: at(c.bell, 0.02), q: Q.mul(Q.axis(1, 0, 0, sw * 0.5), Q.axis(0, 0, 1, sw * 0.3)), s: O.bell * 1.9 }])
  }
}

/** The light each object of the wave casts on the felt, as large as the object and as strong as it has grown. */
const OBJECT_LIGHT = { bucket: 0.7, coupe: 0.5, flag: 0.55, blade: 0.55, mirror: 0.5, bell: 0.5 } as const
function objectLights(t: Table21): Mark[] {
  const out: Mark[] = []
  for (const k of Object.keys(OBJECT_LIGHT) as (keyof typeof OBJECT_LIGHT)[]) {
    const g = t.objects[k]
    if (g <= 0.01) continue
    const [x, z] = objectSpot(t, k)
    out.push({ x, z, r: OBJECT_LIGHT[k], kind: 2, k: g * 0.26, keep: true })
  }
  return out
}

export function particleList(w: World): Particle[] {
  const out: Particle[] = []
  for (const p of w.parts) {
    const life = p.age / p.life
    if (p.kind === 5) {
      out.push({ x: p.x + Math.sin(p.age * 0.9 + p.seed) * 0.12 * p.age, y: p.y, z: p.z, size: p.size + (p.grow ?? 0) * p.age, r: Math.sin(Math.min(1, life) * Math.PI) * 0.9, g: p.mintK ?? 0, bb: 0, a: p.seed, kind: 5 })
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

/** One whole frame: the phone's lamp (high and a little stronger over the long felt), the camera with
 * its shake, and the post. */
export function frameOf(w: World, t: Table21, cam: { cx: number; cy: number; scale: number; roll: number; shakeX: number; shakeY: number; elev: number }): Frame {
  const fx = w.fx, time = w.time
  const sh = fx.trauma * fx.trauma, base = w.camBase
  cam.cx = base.cx + (fx.focus ? fx.focus[0] * fx.focusK : 0)
  cam.cy = base.cy + (fx.focus ? fx.focus[1] * fx.focusK : 0)
  cam.scale = base.scale * (1 + fx.punch + fx.zoom)
  cam.shakeX = sh * 14 * Math.sin(time * 47.0) + sh * 6 * Math.sin(time * 91.0)
  cam.shakeY = sh * 12 * Math.sin(time * 53.0 + 1.3) + sh * 5 * Math.cos(time * 83.0)
  cam.roll = sh * 0.012 * Math.sin(time * 37.0) + fx.roll
  cam.elev = 90
  const lights = [...Object.values(t.lights).filter((l) => l.k > 0.01), ...objectLights(t)]
  // the spotlight of five in a row, on my cards (straight above: x and z on the felt map straight to the screen)
  const size = t.layout.size
  const spotPx = fx.spot ? [size.w / 2 + (fx.spot[0] - cam.cx) * cam.scale, size.h / 2 - (fx.spot[1] - cam.cy) * cam.scale, fx.spot[2] * base.scale, fx.spotK] as [number, number, number, number] : undefined
  return {
    time,
    lamp: { x: w.lamp.x, y: 11.5, z: w.lamp.z, i: w.lamp.i * 1.55, cosOuter: Math.cos(0.92), cosInner: Math.cos(0.42), color: w.lamp.col },
    draws: buildDraws(w, t, base.scale), particles: particleList(w),
    post: { bloom: fx.bloom, threshold: 2.0, cutZ: -(w.B + 1.0), vig: 0.9, vigLow: fx.vigLow, sat: fx.sat, expo: fx.expo, bars: fx.bars, waves: w.waves.map((v) => [v.x, v.y, v.r, v.a]), ...(spotPx ? { spotPx } : {}) },
    marks: [...lights, ...w.marks].map((mk) => [mk.x, mk.z, mk.r, mk.kind + clamp(mk.k, 0, 0.79)]),
    up: fx.up, dim: fx.dim,
    ...(fx.spot ? { spotW: [fx.spot[0], fx.spot[1], fx.spot[2], fx.spotK] as [number, number, number, number] } : {}),
    mint: [w.mint.p[0], w.mint.p[1], w.mint.p[2], w.mint.k],
  }
}

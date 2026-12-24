/** What the cards build and change on the table (wave 1 spec §12.5), carried over from the approved mockup:
 * walls that rise out of their squares and crumble, crowns let into the ranks, the plates round a shielded
 * piece, the mint gold of a piece that is something else for a time, and a legendary card's own colours over
 * the board. One function brings the table to what the view's cards say, whatever was there before; how each
 * card looks is its staging (`cards/index.ts`), and no card is named here. */

import gsap from 'gsap'
import type { ChessCardsView, ChessCardView } from '../../../net/protocol'
import { stagingFor } from '../cards'
import { SFX } from '../audio'
import type { Vec3 } from '../render/Renderer'
import type { ChessScene } from './Scene'
import { GOLD, KIND_TYPE, type Body, type FractureLine, type PieceType, type Prop, type ScenePiece } from './state'
import { fade } from './terrain'

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a)
const key = (o: { f: number; r: number }) => o.f + ':' + o.r
const MINT: Vec3 = [0.35, 1.0, 0.82]
const MINT_GLINT: Vec3 = [0.7, 2.9, 2.3]
const STONE: Vec3 = [0.46, 0.44, 0.40]

type View = Pick<ChessCardsView, 'cards' | 'colors' | 'history'>

/** Brings the table to what `next`'s cards say, once its pieces stand where they stand in it. Told after
 * `prev`, each change is shown; without it (the table opens on this view) all is there at once, in silence. */
export function showMatter(s: ChessScene, prev: View | null, next: View): void {
  const live = next.cards.filter((card) => card.live), quiet = prev === null
  props(s, live, quiet)
  crowns(s, next.cards, quiet)
  forms(s, next.cards)
  plates(s, live, quiet)
  if (prev) lost(s, prev, next)
  colours(s, live, next, quiet)
  s.st.cracks = s.st.cracks.filter(({ p }) => p.state !== 'gone' && (!p.on || (p.on.state === 'board' && p.on.armor?.split === p)))
}

/** The table before anything is on it: what the last match's cards had built is gone. */
export function clearMatter(s: ChessScene): void {
  const st = s.st
  for (const o of [st.hue, st.crown, ...st.props]) gsap.killTweensOf(o)
  st.props = []
  Object.assign(st.hue, { front: -1, k: 0, edge: 0, colors: null })
  Object.assign(st.crown, { cut: 0, lit: 0, goal: null })
}

/** The cracks are lines over a sprite: drawn again over the ones of another camera, or over a model that has
 * just arrived. */
export function redrawCracks(s: ChessScene): void {
  const st = s.st
  st.cracks = st.cracks.filter((c) => !c.p.on && !st.props.some((p) => p === c.p))
  for (const p of st.props) { p.frac = undefined; p.cracks = 0; crackProp(s, p, true) }
  for (const p of st.pieces) if (p.armor?.left === 1) { p.armor.split = null; crackPlates(s, p, true) }
}

const seconds = (s: ChessScene, quiet: boolean, d: number) => (quiet || s.st.reduced ? 0 : d)

/* ---------------------------------------------------------------- what stands on the squares */
function props(s: ChessScene, live: ChessCardView[], quiet: boolean): void {
  const want = new Map<string, { type: Prop['type']; floor: Prop['floor']; left: number }>()
  for (const card of live) {
    const { stands } = stagingFor(card.id)
    if (stands) for (const name of card.squares) { const [f, r] = s.drawn(name); want.set(key({ f, r }), { ...stands, left: card.turns ?? 0 }) }
  }
  let falling = 0
  for (const p of s.st.props) {
    const w = want.get(key(p))
    if (p.state !== 'board') continue
    if (!w || w.type !== p.type) { crumble(s, p, 0.12 * falling++); continue }
    want.delete(key(p))
    p.left = w.left
    crackProp(s, p, quiet)
  }
  let rising = 0
  for (const [at, w] of want) {
    const [f, r] = at.split(':').map(Number) as [number, number]
    raise(s, f, r, w, quiet, 0.14 * rising++)
  }
}

function raise(s: ChessScene, f: number, r: number, w: { type: Prop['type']; floor: Prop['floor']; left: number }, quiet: boolean, delay: number): void {
  const st = s.st, x = f + 0.5, z = r + 0.5
  // its stones already showed through the square it was announced on
  let t = st.terrain.find((t) => t.f === f && t.r === r)
  if (!t) st.terrain.push(t = { f, r, type: w.floor, p: 0 })
  t.type = w.floor; t.preview = t.dying = false
  gsap.killTweensOf(t)
  if (quiet) t.p = 1
  else gsap.to(t, { p: 1, duration: seconds(s, quiet, 0.4) })
  const p: Prop = {
    type: w.type, floor: w.floor, color: 'w', mat: 4, f, r, x, y: 0, z, sx: 1, sy: 1, dx: 0, state: 'board', pose: 'stand',
    rise: quiet ? 1 : 0, left: w.left, cracks: 0, crackCol: [0.05, 0.10, 0.085], crackW: 1.9,
  }
  st.props.push(p)
  if (quiet) { crackProp(s, p, true); return }
  s.later(() => { SFX.stone(0.5); s.shake(0.10) }, seconds(s, quiet, delay) * 1000)
  gsap.to(p, {
    rise: 1, duration: seconds(s, quiet, 0.62), delay: seconds(s, quiet, delay), ease: 'back.out(1.25)',
    onUpdate: () => { if (p.rise < 0.95 && Math.random() < 0.5) s.dust(x + rnd(-0.4, 0.4), z - 0.2, 2, 0, [0.42, 0.40, 0.37]) },
    onComplete: () => { s.shake(0.14); s.dust(x, z, 18, 0, STONE); crackProp(s, p, quiet) },
  })
}

/** One half of it with two turns left, the other with one. */
function crackProp(s: ChessScene, p: Prop, quiet: boolean): void {
  const spr = s.bodySprite(p)
  if (!spr || p.rise < 1 || p.state !== 'board') return
  const steps = p.left === 2 ? 1 : p.left === 1 ? 2 : 0
  while (p.cracks < steps) {
    const left = p.cracks++ === 0
    if (!quiet) { SFX.creak(0.35); s.dust(p.x, p.z, 6, 0, [0.42, 0.40, 0.37]) }
    s.cracksOn(p, [spr.w * 0.3, spr.h * 0.5], 0.5, { stay: true, now: quiet, keep: (l) => l.p0[0] < spr.w * 0.52 === left })
  }
}

function crumble(s: ChessScene, p: Prop, delay: number): void {
  const st = s.st, floor = st.terrain.find((t) => t.f === p.f && t.r === p.r && t.type === p.floor)
  if (floor) fade(s, floor, 1.1)
  p.state = 'flying' // it stands until its turn to fall comes, but nothing holds it any more
  gsap.killTweensOf(p)
  s.later(() => {
    SFX.stone(0.35); SFX.shatter(1, 0.7); s.shake(0.2); s.dust(p.x, p.z, 30, 0, STONE)
    s.shatter(p, [0, -0.15], 0.45)
    st.props = st.props.filter((x) => x !== p)
  }, seconds(s, false, delay) * 1000)
}

/* ---------------------------------------------------------------- crowns let into the ranks */
const LIT = [0, 0.36, 0.66, 1] // weaker with each turn

function crowns(s: ChessScene, cards: ChessCardView[], quiet: boolean): void {
  const c = s.st.crown, card = cards.find((x) => stagingFor(x.id).crowns)
  const goal = card ? (card.live ? LIT[Math.min(3, card.turns ?? 3)]! : 0) : null
  if (card) {
    const ranks = stagingFor(card.id).crowns!(card.upgraded)
    c.ranks = [s.V(0, ranks[0] - 1)[1], s.V(0, ranks[1] - 1)[1]]
  }
  if (goal === c.goal) return
  const lights = Boolean(goal) && !c.goal
  c.goal = goal
  gsap.killTweensOf(c)
  if (quiet) { c.cut = goal === null ? 0 : 1; c.lit = goal ?? 0; return }
  gsap.to(c, { cut: goal === null ? 0 : 1, lit: goal ?? 0, duration: seconds(s, quiet, goal === null ? 1.0 : 0.8), ease: 'power2.out' })
  if (!lights) return
  SFX.chord(); SFX.sparkle()
  if (!s.st.reduced) for (const r of c.ranks) for (let f = 0; f < 8; f++) s.later(() => s.glint(f + 0.5, 0.04, r + 0.5, 0.14, 0.6, MINT_GLINT), f * 45)
}

/* ---------------------------------------------------------------- pieces that are something else for a time */
function forms(s: ChessScene, cards: ChessCardView[]): void {
  const changed = new Map<string, ScenePiece['temp']>()
  for (const card of cards) for (const p of card.pieces) {
    const back = p.back === null ? undefined : KIND_TYPE[p.back]
    if (back) changed.set(p.square, { back, left: card.turns ?? 0 })
  }
  for (const p of s.st.pieces) p.temp = p.state === 'board' ? changed.get(s.realName(p.f, p.r)) ?? null : null
}

/** A piece turns into another in its place. */
export function morph(s: ChessScene, p: ScenePiece, type: PieceType): void {
  p.type = type
  if (p.alpha * p.vis < 0.5) return
  SFX.sparkle(); SFX.whoosh(0.35, 500, 2400, 0.12)
  s.sparks(p.x, 0.5, p.z, 22, MINT, 2.4, 0.6); s.dust(p.x, p.z, 8)
  for (let i = 0; i < 5; i++) s.glint(p.x + rnd(-0.25, 0.25), rnd(0.3, 1.2), p.z, rnd(0.08, 0.15), rnd(0.3, 0.6), MINT_GLINT)
  if (!s.st.reduced) gsap.fromTo(p, { sx: 0.62, sy: 1.34 }, { sx: 1, sy: 1, duration: 0.5, ease: 'back.out(2.4)' })
}

/* ---------------------------------------------------------------- the plates round a shielded piece */
function plates(s: ChessScene, live: ChessCardView[], quiet: boolean): void {
  const want = new Map<ScenePiece, number>()
  for (const card of live) if (stagingFor(card.id).wears) for (const { square } of card.pieces) {
    const p = s.at(...s.drawn(square))
    if (p) want.set(p, card.turns ?? 0)
  }
  for (const p of s.st.pieces) if (p.armor && p.state === 'board' && !want.has(p)) burst(s, p)
  for (const [p, left] of want) {
    // one that comes out of the Fog already wears them
    if (!p.armor) cover(s, p, left, quiet || p.alpha < 1)
    p.armor!.left = left
    if (left === 1 && !p.armor!.split) crackPlates(s, p, quiet)
  }
}

/** The shield that broke with the very move it was played for (the piece gave check): its plates close, and burst. */
function lost(s: ChessScene, prev: View, next: View): void {
  for (const card of prev.cards) {
    if (!card.live || card.marks || card.owner === null || !stagingFor(card.id).wears) continue
    if (next.cards.some((x) => x.id === card.id && x.owner === card.owner)) continue
    const ply = next.history.slice(prev.history.length).find((x) => x.color === next.colors[card.owner!])
    const p = ply && !ply.hidden ? s.at(...s.drawn(ply.lands)) : undefined
    if (!p || p.armor) continue
    cover(s, p, 1, false)
    s.later(() => { if (p.armor) burst(s, p) }, s.st.reduced ? 0 : 450)
  }
}

function cover(s: ChessScene, p: ScenePiece, left: number, quiet: boolean): void {
  p.armor = { k: quiet ? 1 : 0, left, split: null }
  if (quiet) return
  SFX.metal(1); s.shake(0.08)
  gsap.to(p.armor, { k: 1, duration: seconds(s, quiet, 0.55), ease: 'back.out(1.35)' })
  s.sparks(p.x, 0.12, p.z, 18, GOLD, 2.2, 0.5)
}

const plate = (s: ChessScene, p: ScenePiece, type: 'armorF' | 'armorB'): Body => ({
  type, on: p, pose: 'stand', color: 'b', mat: 1, x: p.x, y: p.y, z: p.z, sx: 1, sy: 1, k: s.pieceScale(), dx: 0, state: 'board', crackCol: [0.45, 2.0, 1.6],
})

function crackPlates(s: ChessScene, p: ScenePiece, quiet: boolean): void {
  const split = plate(s, p, 'armorF'), spr = s.bodySprite(split)
  if (!spr) return
  p.armor!.split = split
  if (!quiet) { SFX.metal(0.6); SFX.creak(0.3); s.shake(0.06) }
  const near = (l: FractureLine) => l.p0[0] > spr.w * 0.54 && l.p1[0] > spr.w * 0.54
  s.cracksOn(split, [spr.w * 0.72, spr.h * 0.42], 0.45, { stay: true, now: quiet, keep: near })
}

function burst(s: ChessScene, p: ScenePiece): void {
  gsap.killTweensOf(p.armor)
  p.armor = null
  SFX.metal(1.2); SFX.shatter(1, 0.5); s.shake(0.14)
  s.shatter(plate(s, p, 'armorB'), [0, 0.6], 0.55); s.shatter(plate(s, p, 'armorF'), [0, -0.5], 0.75)
  s.sparks(p.x, 0.3, p.z, 26, GOLD, 3, 0.7)
}

/* ---------------------------------------------------------------- a legendary card's colours */
/** They cross the board in a wave from the side of whoever played it, and go back the way they came. */
function colours(s: ChessScene, live: ChessCardView[], view: View, quiet: boolean): void {
  const h = s.st.hue, card = live.find((x) => stagingFor(x.id).colors), colors = card ? stagingFor(card.id).colors : null
  if (colors === h.colors) return
  h.colors = colors
  gsap.killTweensOf(h)
  if (!card || !colors) {
    gsap.to(h, { front: -0.8, edge: 0, duration: seconds(s, quiet, 0.8), ease: 'power1.inOut', onComplete: () => { h.k = 0 } })
    return
  }
  h.dark = [...colors.dark]; h.light = [...colors.light]
  const color = card.owner === null ? s.me : view.colors[card.owner] === 'white' ? 'w' : 'b'
  h.dir = color === s.me ? 1 : -1; h.k = 1
  if (quiet) { h.front = 10; h.edge = 0; return }
  SFX.whoosh(0.9, 220, 1500, 0.2); SFX.clock(); s.shake(0.1)
  if (s.st.reduced) { h.front = 10; h.edge = 0; return }
  gsap.fromTo(h, { front: -0.6 }, { front: 10, duration: 0.95, ease: 'power1.inOut' })
  gsap.fromTo(h, { edge: 1 }, { edge: 0, duration: 0.95, ease: 'power2.in' })
}

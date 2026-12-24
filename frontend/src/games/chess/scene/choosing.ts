/** Choosing on the 3D board, carried over from the approved mockup: what may be chosen keeps the lamp's
 * light while the rest of the board and its pieces go down; the chosen squares show the ground they will
 * become, or a mint light. The same light stays on the squares and pieces of a card on the table that
 * has no scenery of its own. */

import gsap from 'gsap'
import type { Choice } from '../cards/chooser'
import type { ChessScene } from './Scene'
import { KIND_TYPE, type Terrain } from './state'

const key = (f: number, r: number) => f + ':' + r

/** Shows a choice, or what changed in it; null ends it. */
export function showChoice(s: ChessScene, choice: Choice | null): void {
  const st = s.st, { pick } = st, on = choice !== null
  if (choice) {
    pick.lit = new Set(); pick.bits = [0, 0]
    for (const name of choice.lit) {
      const [f, r] = s.drawn(name), i = r * 8 + f
      pick.lit.add(key(f, r))
      pick.bits[i >> 5 as 0 | 1] = (pick.bits[i >> 5 as 0 | 1] | (1 << (i & 31))) >>> 0
    }
  }
  if (pick.on !== on) {
    pick.on = on
    gsap.killTweensOf(pick)
    gsap.to(pick, { k: on ? 1 : 0, duration: st.reduced ? 0 : on ? 0.35 : 0.3 })
  }
  preview(s, choice)
  look(s, choice)
}

/** The chosen squares, drawn as the ground their card will announce there. */
function preview(s: ChessScene, choice: Choice | null): void {
  const st = s.st, type = choice && choice.ground !== 'light' ? choice.ground : null
  const chosen = type === null ? new Set<string>() : new Set([...choice!.chosen].map((name) => key(...s.drawn(name))))
  for (const t of st.terrain) {
    if (!t.preview || t.dying) continue
    if (chosen.has(key(t.f, t.r))) { chosen.delete(key(t.f, t.r)); continue }
    t.dying = true
    gsap.to(t, { p: 0, duration: st.reduced ? 0 : choice ? 0.2 : 0.4, onComplete: () => { st.terrain = st.terrain.filter((x) => x !== t) } })
  }
  for (const at of chosen) {
    const [f, r] = at.split(':').map(Number) as [number, number]
    const t: Terrain = st.terrain.find((x) => x.preview && x.f === f && x.r === r) ?? { f, r, type: type!, p: 0, preview: true }
    if (!st.terrain.includes(t)) st.terrain.push(t)
    t.dying = false
    gsap.killTweensOf(t)
    gsap.to(t, { p: 1, duration: st.reduced ? 0 : 0.3 })
  }
}

/** The piece I am looking at, in the form it was offered. */
function look(s: ChessScene, choice: Choice | null): void {
  const st = s.st, before = st.look, type = choice?.look ? KIND_TYPE[choice.look.kind] : undefined
  if (!choice?.look || !type) { st.look = null; return }
  const [f, r] = s.drawn(choice.look.square)
  st.look = { f, r, type }
  const p = s.at(f, r)
  if (p && !st.reduced && (before?.f !== f || before.r !== r || before.type !== type)) gsap.fromTo(p, { sx: 0.75, sy: 1.2 }, { sx: 1, sy: 1, duration: 0.35, ease: 'back.out(2)' })
}

/** Lights exactly these squares, the new ones coming in and the others going out. */
export function lightSquares(s: ChessScene, names: Iterable<string>): void {
  const st = s.st, want = new Set([...names].map((name) => key(...s.drawn(name))))
  for (const l of st.lights) {
    const keep = want.delete(key(l.f, l.r))
    if (keep !== l.dying) continue
    l.dying = !keep
    gsap.killTweensOf(l)
    gsap.to(l, { k: keep ? 1 : 0, duration: st.reduced ? 0 : 0.35, onComplete: () => { if (l.dying) st.lights = st.lights.filter((x) => x !== l) } })
  }
  for (const at of want) {
    const [f, r] = at.split(':').map(Number) as [number, number]
    const l = { f, r, k: 0, dying: false }
    st.lights.push(l)
    gsap.to(l, { k: 1, duration: st.reduced ? 0 : 0.35 })
  }
}

/** Once a frame: the pieces that cannot be chosen go down with the board (all of them half way when it is
 * empty squares that are asked for). */
export function stepChoice(s: ChessScene, dt: number): void {
  const { pick, pieces, reduced } = s.st
  const among = pick.on && pieces.some((p) => p.state === 'board' && pick.lit.has(key(p.f, p.r)))
  for (const p of pieces) {
    const to = !pick.on || p.state !== 'board' || pick.lit.has(key(p.f, p.r)) ? 0 : among ? 1 : 0.55
    if (p.dim === to) continue
    p.dim += (to - p.dim) * Math.min(1, reduced ? 1 : dt * 9)
    if (Math.abs(p.dim - to) < 0.01) p.dim = to
  }
}

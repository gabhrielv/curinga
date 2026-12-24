/** The living terrain (spec F3 §8.5), carried over from the approved mockup: Lava that opens with
 * sparks and burns what stays on it, Ice that forms, holds what stands on it and makes a piece slide
 * one square on (knocking out what it meets), and the Fog that rolls over the other side's half. */

import gsap from 'gsap'
import { SFX } from '../audio'
import type { ChessScene } from './Scene'
import type { ScenePiece, Terrain } from './state'

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a)

/** Announced terrain fades in on its squares (type 3 Lava, 4 Ice). */
export function markAnnounced(s: ChessScene, kind: 'lava' | 'ice', squares: [number, number][]): void {
  const type = kind === 'lava' ? 3 : 4
  for (const [f, r] of squares) {
    // a square I had marked for my card is already there: it stays
    const t: Terrain = s.st.terrain.find((t) => t.f === f && t.r === r && t.type === type) ?? { f, r, type, p: 0 }
    if (!s.st.terrain.includes(t)) s.st.terrain.push(t)
    else if (!t.preview) continue
    t.preview = t.dying = false
    gsap.killTweensOf(t)
    gsap.to(t, { p: 1, duration: s.st.reduced ? 0 : 0.8 })
  }
}

/** An announced mark that will not open (the event went, or a king stands there) fades away. */
export function clearAnnounced(s: ChessScene, kind: 'lava' | 'ice', keep: [number, number][] = []): void {
  const type = kind === 'lava' ? 3 : 4
  for (const t of s.st.terrain.filter((t) => t.type === type && !keep.some(([f, r]) => f === t.f && r === t.r))) fade(s, t, 0.4)
}

function fade(s: ChessScene, t: Terrain, duration: number): void {
  t.dying = true
  gsap.to(t, { p: 0, duration: s.st.reduced ? 0 : duration, ease: 'power1.in', onComplete: () => { s.st.terrain = s.st.terrain.filter((x) => x !== t) } })
}

/** Lava or Ice opens on its squares; a piece already standing there lands on it. */
export function terrainOpen(s: ChessScene, kind: 'lava' | 'ice', squares: [number, number][], onStanding: (p: ScenePiece) => void): gsap.core.Timeline {
  const tl = gsap.timeline()
  const type = kind === 'lava' ? 1 : 2
  if (kind === 'lava') { SFX.rumble(1.4); SFX.crackle(1.6, 30); s.shake(0.2) } else SFX.freeze()
  squares.forEach(([f, r], i) => {
    tl.call(() => {
      let t = s.st.terrain.find((t) => t.f === f && t.r === r && (t.type === type || t.type === type + 2))
      if (!t) { t = { f, r, type, p: 0 }; s.st.terrain.push(t) }
      t.type = type; t.p = 0; t.dying = false
      gsap.to(t, { p: 1, duration: s.st.reduced ? 0 : kind === 'lava' ? 1.1 : 1.2, ease: 'power2.out' })
      const x = f + 0.5, z = r + 0.5
      const standing = s.at(f, r)
      if (standing && standing.type !== 'king') s.later(() => onStanding(standing), s.st.reduced ? 0 : 500)
      if (kind === 'lava') {
        s.sparks(x, 0.05, z, 26, [1, 0.45, 0.1], 3.2, 0.8)
        s.burst(x, 0.05, z, 10, () => ({ x: x + rnd(-0.3, 0.3), y: 0.05, z: z + rnd(-0.3, 0.3), vy: rnd(0.3, 0.8), vx: rnd(-0.1, 0.1), life: rnd(1, 1.8), size: 0.06, size1: rnd(0.3, 0.5), col: [0.1, 0.08, 0.07, 0.4], kind: 5 }))
        s.shake(0.12); SFX.boom(0.25)
      } else {
        s.burst(x, 0.08, z, 16, () => {
          const a = rnd(0, Math.PI * 2)
          return { x: x + Math.cos(a) * 0.3, y: 0.1, z: z + Math.sin(a) * 0.3, vx: Math.cos(a) * 0.5, vz: Math.sin(a) * 0.4, vy: rnd(0.05, 0.25),
            life: rnd(1.0, 1.8), size: rnd(0.06, 0.1), size1: rnd(0.25, 0.4), col: [0.88, 0.94, 1.0, 0.35], kind: 5, drag: 1.5 }
        })
      }
    }, [], i * 0.16)
  })
  return tl
}

/** Lava or Ice melts away; what the Ice held is free. */
export function terrainClose(s: ChessScene, kind: 'lava' | 'ice', voice: TerrainVoice): void {
  const type = kind === 'lava' ? 1 : 2
  for (const t of s.st.terrain.filter((t) => t.type === type)) fade(s, t, 1.0)
  if (kind === 'ice') for (const p of s.st.pieces) if (p.frozen && p.state === 'board') thaw(s, p, voice)
  if (kind === 'lava') for (const p of s.st.pieces) if (p.smolder) { p.smolder = false; gsap.to(p, { burn: 0, duration: 0.6 }) }
}

export interface TerrainVoice {
  landed(p: ScenePiece): string
  burned(p: ScenePiece): string
  slid(p: ScenePiece, square: string, victim: ScenePiece | null): string
  held(p: ScenePiece): string
  freed(p: ScenePiece): string
  fog: string
  myFog: string
  seal: string
}

/** A piece lands on open Lava: sparks, smoke, the seal "2nd turn: it burns". */
export function landOnLava(s: ChessScene, p: ScenePiece, voice: TerrainVoice): void {
  const x = p.x, z = p.z
  SFX.land(p.color === 'w' ? 0 : 1, 1); SFX.hiss(0.9); s.shake(0.14)
  s.sparks(x, 0.05, z, 34, [1, 0.42, 0.1], 3.4, 0.8)
  s.burst(x, 0.1, z, 14, () => ({ x: x + rnd(-0.2, 0.2), y: 0.1, z: z + rnd(-0.2, 0.2), vy: rnd(0.4, 1.0), life: rnd(1, 2), size: 0.08, size1: 0.4, col: [0.14, 0.12, 0.11, 0.45], kind: 5 }))
  s.ring(x, z, 1.0, [2.2, 0.7, 0.15], 0.45)
  gsap.to(p, { burn: 0.10, duration: 0.6 })
  p.smolder = true
  s.st.sealPiece = p
  s.seal.textContent = voice.seal
  s.seal.hidden = false
  s.hud.announce(voice.landed(p))
}

/** The piece chars from below; the flames come from the frame loop while it burns. */
export function burnUp(s: ChessScene, p: ScenePiece, voice: TerrainVoice, onGone: () => void): gsap.core.Timeline {
  const tl = gsap.timeline()
  tl.call(() => { SFX.crackle(2.0, 34); SFX.whoosh(1.8, 200, 900, 0.22); s.seal.hidden = true; p.burning = true; p.smolder = false })
  tl.to(p, { burn: 1.2, duration: s.st.reduced ? 0.01 : 2.0, ease: 'power1.in' })
  tl.call(() => {
    p.burning = false; p.state = 'gone'
    s.burst(p.x, 0.3, p.z, 30, () => ({ x: p.x + rnd(-0.2, 0.2), y: rnd(0.05, 0.5), z: p.z + rnd(-0.15, 0.15), vx: rnd(-0.4, 0.4), vy: rnd(0.1, 0.6), vz: rnd(-0.2, 0.2), g: 0.6, drag: 2,
      life: rnd(0.8, 1.6), size: rnd(0.012, 0.02), col: [0.35, 0.33, 0.3, 0.8], kind: 0 }))
    const l = s.addLying(p.type, p.color, false)
    const mine = p.color === s.opp // the other side's piece burnt: my gain
    s.materialize(l, true, !mine)
    s.hud.announce(voice.burned(p))
    onGone()
  }, [], Math.max(0, tl.duration() - 0.15))
  return tl
}

/** The piece skids one square on; an enemy piece there (never the king) is knocked out. */
export function slideOnIce(s: ChessScene, p: ScenePiece, from: [number, number], to: [number, number], victim: ScenePiece | null,
  voice: TerrainVoice, onHit: (victim: ScenePiece, dir: [number, number]) => void): gsap.core.Timeline {
  const tl = gsap.timeline()
  const tx = to[0] + 0.5, tz = to[1] + 0.5
  const dir: [number, number] = [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])]
  tl.call(() => { SFX.land(p.color === 'w' ? 0 : 1, 0.9); SFX.slide(0.5) })
  if (s.st.reduced) {
    tl.to(p, { x: tx, z: tz, duration: 0.1 })
    tl.call(() => { if (victim) onHit(victim, dir); p.f = to[0]; p.r = to[1] })
    return tl
  }
  // with a victim ahead the slide stays fast to the hit instead of easing out
  tl.to(p, { x: tx, z: tz, duration: victim ? 0.34 : 0.55, ease: victim ? 'power1.in' : 'power2.out' })
  tl.to(p, { rot: -0.16, duration: 0.12, ease: 'sine.out' }, '<')
  tl.to(p, { rot: 0.10, duration: 0.14, ease: 'sine.inOut' }, '>')
  if (victim) {
    tl.call(() => { onHit(victim, dir); s.shake(0.1) }, [], 0.34)
    tl.to(p, { sx: 1.08, sy: 0.9, duration: 0.05 }, 0.34)
    tl.to(p, { sx: 1, sy: 1, rot: 0, duration: 0.3, ease: 'back.out(2.4)' }, '>')
  } else {
    tl.to(p, { rot: -0.05, duration: 0.14, ease: 'sine.inOut' }, '>')
    tl.to(p, { rot: 0, duration: 0.18, ease: 'sine.out' }, '>')
  }
  // a plume of cold mist kicked up along the slide
  for (let i = 0; i < 10; i++) tl.call(() => {
    s.spawn({ x: p.x + rnd(-0.15, 0.15), y: 0.12, z: p.z - 0.05, vx: rnd(-0.4, 0.4), vy: rnd(0.05, 0.25), vz: rnd(-0.3, 0.1), drag: 1.6, life: rnd(1.0, 1.6), size: rnd(0.07, 0.11), size1: rnd(0.3, 0.45), col: [0.88, 0.94, 1.0, 0.32], kind: 5 })
  }, [], 0.04 * i)
  tl.call(() => { p.f = to[0]; p.r = to[1]; s.hud.announce(voice.slid(p, s.realName(to[0], to[1]), victim)) })
  return tl
}

/** Ice that forms under a piece holds it: it cannot move until the ice melts. */
export function freeze(s: ChessScene, p: ScenePiece, voice: TerrainVoice): void {
  if (p.state !== 'board' || p.frozen) return
  p.frozen = true
  if (s.st.sel === p) s.select(null)
  SFX.freeze(); s.shake(0.08)
  gsap.to(p, { frost: 1, duration: s.st.reduced ? 0 : 0.7, ease: 'power2.out' })
  s.burst(p.x, 0.3, p.z, 22, () => {
    const a = rnd(0, Math.PI * 2)
    return { x: p.x + Math.cos(a) * 0.2, y: rnd(0.05, 0.9), z: p.z + Math.sin(a) * 0.15, vx: Math.cos(a) * 0.4, vz: Math.sin(a) * 0.3, vy: rnd(-0.1, 0.3),
      life: rnd(0.5, 1.0), size: rnd(0.012, 0.024), col: [2.2, 2.5, 2.9, 1], kind: 3, fade: 'in-out' }
  })
  s.hud.announce(voice.held(p))
}

export function thaw(s: ChessScene, p: ScenePiece, voice: TerrainVoice): void {
  p.frozen = false
  gsap.to(p, { frost: 0, duration: s.st.reduced ? 0 : 0.9, ease: 'power1.in' })
  s.burst(p.x, 0.1, p.z, 10, () => ({ x: p.x + rnd(-0.2, 0.2), y: 0.1, z: p.z + rnd(-0.1, 0.1), vy: rnd(0.1, 0.3), life: rnd(1, 1.6), size: 0.07, size1: rnd(0.25, 0.35), col: [0.88, 0.94, 1.0, 0.3], kind: 5, drag: 1.5 }))
  s.hud.announce(voice.freed(p))
}

/** The Fog rolls in over the other side's half. */
export function fogIn(s: ChessScene, voice: TerrainVoice): void {
  SFX.fog()
  s.hud.announce(voice.fog)
  gsap.to(s.st.fog, { v: 1, duration: s.st.reduced ? 0 : 2.2, ease: 'power1.inOut' })
}

/** My own Fog: the other screen loses my half; a cold breath crosses my side of the board. */
export function myFog(s: ChessScene, voice: TerrainVoice): void {
  SFX.fog()
  s.hud.announce(voice.myFog)
  for (let i = 0; i < 26; i++) s.spawn({ x: rnd(0, 8), y: rnd(0.05, 0.3), z: rnd(0.2, 3.8), vx: rnd(-0.25, 0.25), vy: rnd(0.02, 0.12), vz: rnd(-0.1, 0.1), drag: 1.2,
    life: rnd(1.6, 2.6), size: rnd(0.12, 0.2), size1: rnd(0.5, 0.8), col: [0.85, 0.9, 0.95, 0.16], kind: 5, fade: 'in-out' })
}

export function fogOut(s: ChessScene): void {
  gsap.to(s.st.fog, { v: 0, duration: s.st.reduced ? 0 : 1.6, ease: 'power1.inOut' })
}


/** The end of a match on the table (spec F3 §8.6), carried over from the approved mockup: the
 * checkmate's scene (the room goes dark on the beaten king, it cracks and bursts in slow motion,
 * its army runs out as sand) and the stamp of every other ending. */

import gsap from 'gsap'
import { SFX } from '../audio'
import type { ChessScene } from './Scene'
import { GOLD, type Color, type ScenePiece } from './state'

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a)

/** One piece of the beaten army runs out as sand: it crumbles from the top, the grains pour down
 * and heap on its square. Whether it still stands is asked when its turn comes (the mating move,
 * built into the same timeline, may have taken it). */
function crumble(s: ChessScene, p: ScenePiece, tl: gsap.core.Timeline, at0: number): void {
  const obs = p.color === 'b'
  const pile = { x: p.x, z: p.z, r: 0.05, a: 0, col: (obs ? [0.075, 0.068, 0.074] : [0.62, 0.66, 0.70]) as [number, number, number] }
  const reduced = s.st.reduced, grains = { v: 0 }
  let standing = false
  tl.call(() => {
    standing = p.state === 'board'
    if (standing) { p.dusting = true; s.st.piles.push(pile); SFX.sand(1.3) }
  }, [], at0)
  tl.to(grains, { v: 1, duration: reduced ? 0.01 : 1.25, ease: 'power1.in', onUpdate: () => { if (standing) p.dust = grains.v } }, at0)
  tl.to(pile, { r: 0.42 * s.pieceScale(), a: 0.97, duration: reduced ? 0.01 : 1.5, ease: 'power2.out' }, at0 + 0.15)
  tl.call(() => { if (standing) { p.dusting = false; p.state = 'gone' } }, [], at0 + (reduced ? 0.02 : 1.25))
}

/** Checkmate: the room goes dark on the beaten king, it cracks and bursts, then its army turns to
 * sand from the king outward; when I win, the letters, confetti and a gold rain follow. */
export function mateCeremony(s: ChessScene, k: ScenePiece, winner: Color, word: string): gsap.core.Timeline {
  const st = s.st, tl = gsap.timeline(), iWin = winner === s.me, loser = k.color
  const L = st.layout
  tl.call(() => { const [X, Y] = s.pxOf(k.x, 0.9, k.z); st.post.spot = [X, Y, (L?.S ?? 60) * 1.25]; st.check = null })
  if (!st.reduced) {
    tl.to(st.post, { spotK: 1, bars: 1, vig: 1.1, duration: 0.7, ease: 'power2.inOut' }, '<')
    tl.to(st.lamp, { i: 0.35, duration: 0.7 }, '<')
    tl.to(st.cam, { zoom: 1.22, fx: () => s.pxOf(k.x, 0.7, k.z)[0], fy: () => s.pxOf(k.x, 0.7, k.z)[1], duration: 1.4, ease: 'power2.inOut' }, '<')
  }
  tl.call(() => SFX.heartbeat(), [], '+=0.1')
  tl.to(st.cam, { zoom: '+=0.025', duration: 0.07, yoyo: true, repeat: 1 }, '<')
  tl.call(() => SFX.heartbeat(), [], '+=0.75')
  tl.to(st.cam, { zoom: '+=0.03', duration: 0.07, yoyo: true, repeat: 1 }, '<')
  // the king cracks, light leaking through
  tl.call(() => { const spr = s.pieceSprite(k); s.cracksOn(k, [spr.w * 0.5, spr.h * 0.35], 1.1); SFX.creak(1.2) }, [], '+=0.5')
  tl.to(k, { dx: 0.02, duration: 0.05, repeat: 15, yoyo: true }, '<')
  // slow-motion burst
  const hot: [number, number, number, number] = iWin ? [2.6, 2.0, 0.9, 1] : [1.6, 1.8, 2.1, 1]
  tl.call(() => {
    s.slowMo(0.32)
    SFX.shatter(loser === 'b' ? 1 : 0, 2); SFX.boom(0.9)
    s.flash(iWin ? 0.32 : 0.18, iWin ? [1, 0.92, 0.7] : [0.8, 0.88, 1], 0.8); s.shake(0.8)
    s.shatter(k, [0, 0.4], 1.25, { crown: true })
    s.shock(k.x, 0.9, k.z, 1.4, 1.2, 900); s.later(() => s.shock(k.x, 0.6, k.z, 0.9, 1.0, 650), 220)
    s.burst(k.x, 1.0, k.z, iWin ? 90 : 40, () => ({ x: k.x + rnd(-0.3, 0.3), y: rnd(0.4, 1.8), z: k.z + rnd(-0.2, 0.2), vx: rnd(-2.2, 2.2), vy: rnd(0.4, 3.0), vz: rnd(-1.5, 1.5), g: 1.4, drag: 1.4,
      life: rnd(1.5, 3), size: rnd(0.012, 0.03), col: hot, kind: 2, fade: 'late' }))
    if (iWin) s.sparks(k.x, 1.0, k.z, 60, GOLD, 5, 1.0)
    st.check = null
  }, [], '+=1.15')
  tl.to(st.post, { spotK: 0.35, duration: 0.6 }, '<')
  tl.to(st.lamp, { i: 0.9, duration: 0.6 }, '<')
  tl.to(st.cam, { zoom: 1.0, fx: L?.ox ?? 0, fy: L?.oy ?? 0, duration: 1.2, ease: 'power2.inOut' }, '<0.3')
  tl.call(() => s.slowMo(1), [], '<0.5')
  // the army runs out as sand, nearest the king first
  const army = st.pieces.filter((p) => p.color === loser && p !== k && p.state === 'board')
  army.sort((a, b) => Math.hypot(a.x - k.x, a.z - k.z) - Math.hypot(b.x - k.x, b.z - k.z))
  const t0 = tl.duration() - 0.5
  for (const p of army) crumble(s, p, tl, t0 + Math.hypot(p.x - k.x, p.z - k.z) * 0.13)
  // "Xeque-mate" letter by letter; confetti and a gold rain only for my win
  const t1 = t0 + 1.0
  tl.to(st.cere, { v: iWin ? 1 : 0.7, duration: st.reduced ? 0 : 0.5, ease: 'power2.inOut' }, t1)
  tl.add(s.stamp(word, 0, 0, 0, { letters: true, hold: 2.4, cls: iWin ? 'mate' : 'mate danger', screen: true }), t1 + 0.3)
  tl.call(() => { if (iWin) { s.confetti(1.2, true); s.goldRain(140, true); SFX.fanfare() } else SFX.thud(0) }, [], t1 + 1.4)
  tl.to(st.cere, { v: 0, duration: st.reduced ? 0 : 0.8 }, t1 + 3.15)
  if (!st.reduced) tl.to(st.post, { bars: 0, spotK: 0, vig: 0.55, duration: 0.8 }, t1 + 3.15)
  tl.to(st.lamp, { i: 1.25, duration: 0.8 }, '<')
  return tl
}

/** Any other ending: one word stamped over the table (in danger red when I lose). */
export function endStamp(s: ChessScene, word: string, iLose: boolean): gsap.core.Timeline {
  const tl = gsap.timeline()
  tl.call(() => { SFX.stamp(); s.shake(0.15) })
  tl.add(s.stamp(word, 0, 0, 0, { screen: true, hold: 1.6, cls: iLose ? 'big danger' : 'big' }))
  return tl
}


/** The chess ladder's blows (spec F3 §8.6), carried over from the approved mockup: a pawn flies
 * to the tray, a minor piece or a rook breaks as glass, the queen explodes with her crown, a check
 * stamps over the king. My losses break too, without celebration. */

import gsap from 'gsap'
import { SFX } from '../audio'
import type { ChessScene } from './Scene'
import { GOLD, H_TYPE, ownType, VAL, type ScenePiece } from './state'
import type { Vec3 } from '../render/Renderer'

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a)

export interface Voice { capture(attacker: ScenePiece, victim: ScenePiece): string; againstMe(victim: ScenePiece): string; /** The queen or the Amazona falls. */ felled(victim: ScenePiece, mine: boolean): string; check: string; promoted(p: ScenePiece): string }

function impactMinor(s: ChessScene, victim: ScenePiece, attacker: ScenePiece, dir: [number, number], voice: Voice): void {
  const mat = victim.color === 'w' ? 0 : 1
  s.hitStop(80); s.shake(0.32); s.flash(0.10)
  SFX.land(attacker.color === 'w' ? 0 : 1, 1.4); SFX.shatter(mat, 1)
  const x = victim.x, z = victim.z
  s.shatter(victim, dir, 1.0)
  s.dust(x, z, 22); s.shock(x, 0.4, z, 0.8, 0.6, 360)
  s.sparks(x, 0.5, z, 26, GOLD, 3.2, 0.7); s.ring(x, z, 1.4, [0.9, 0.7, 0.35], 0.45)
  if (!s.st.reduced) gsap.fromTo(s.st.lamp, { i: 1.5 }, { i: 1.25, duration: 0.5, ease: 'power2.out' })
  for (let i = 0; i < 6; i++) s.glint(x + rnd(-0.5, 0.5), rnd(0.2, 1.0), z + rnd(-0.3, 0.3), rnd(0.08, 0.14), rnd(0.3, 0.7))
  const l = s.addLying(ownType(victim), victim.color, false)
  s.later(() => s.materialize(l), 650)
  s.hud.pop('+' + VAL[ownType(victim)], true)
  s.later(() => SFX.chord(), 120)
  s.hud.announce(voice.capture(attacker, victim))
}

// my piece taken: it still breaks as glass, without celebration
function impactAgainstMe(s: ChessScene, victim: ScenePiece, attacker: ScenePiece, dir: [number, number], voice: Voice): void {
  s.hitStop(50); s.shake(0.18)
  SFX.land(attacker.color === 'w' ? 0 : 1, 1.1); SFX.shatter(victim.color === 'w' ? 0 : 1, 0.6); SFX.thud(0)
  s.shatter(victim, dir, 0.7)
  s.dust(victim.x, victim.z, 14)
  for (let i = 0; i < 3; i++) s.glint(victim.x + rnd(-0.3, 0.3), rnd(0.3, 0.9), victim.z, rnd(0.08, 0.12), rnd(0.25, 0.45), [2.2, 2.4, 2.6])
  const l = s.addLying(ownType(victim), victim.color, false)
  s.later(() => s.materialize(l, false, true), 600)
  s.hud.announce(voice.againstMe(victim))
}

// the queen (or the Amazona, a queen and more) falls: celebrated when I take it, a heavy dull blow when mine is taken
function impactQueen(s: ChessScene, q: ScenePiece, attacker: ScenePiece, voice: Voice): void {
  const mine = attacker.color === s.me, am = attacker.color === 'w' ? 0 : 1, qm = q.color === 'w' ? 0 : 1
  const x = q.x, z = q.z
  if (!mine) {
    s.hitStop(90); s.shake(0.4)
    SFX.land(am, 1.5); SFX.shatter(qm, 1.2); SFX.boom(0.35); SFX.thud(0)
    s.shatter(q, [0, -1], 1.1)
    s.dust(x, z, 24); s.shock(x, 0.6, z, 0.8, 0.8, 520)
    const l = s.addLying(ownType(q), q.color, false)
    s.later(() => s.materialize(l, false, true), 800)
    s.hud.announce(voice.felled(q, false))
    return
  }
  s.hitStop(110); s.shake(0.55); s.flash(0.35, [1, 0.9, 0.6], 0.5)
  SFX.land(am, 1.6); SFX.shatter(qm, 1.6); SFX.boom(0.5)
  s.shatter(q, [0, 1], 1.35, { crown: true })
  s.shock(x, 0.8, z, 1.2, 0.9, 700)
  s.later(() => s.shock(x, 0.6, z, 0.7, 0.8, 500), 140)
  s.dust(x, z, 30); s.ring(x, z, 2.2, [0.9, 0.7, 0.3], 0.6)
  if (!s.st.reduced) gsap.fromTo(s.st.lamp, { i: 1.65 }, { i: 1.25, duration: 0.7, ease: 'power2.out' })
  s.burst(x, 1.0, z, 60, () => ({ x: x + rnd(-0.3, 0.3), y: rnd(0.4, 1.6), z: z + rnd(-0.2, 0.2), vx: rnd(-1.5, 1.5), vy: rnd(0.2, 2.4), vz: rnd(-1, 1), g: 1.2, drag: 1.8,
    life: rnd(1.2, 2.4), size: rnd(0.012, 0.026), col: [2.6, 2.0, 0.9, 1], kind: 2, fade: 'late' }))
  s.sparks(x, 0.9, z, 40, GOLD, 4, 0.9)
  if (!s.st.reduced) gsap.fromTo(s.st.post, { sweep: 0.001 }, { sweep: 0.999, duration: 1.1, delay: 0.25, ease: 'power1.inOut', onComplete: () => { s.st.post.sweep = 0 } })
  const l = s.addLying(ownType(q), q.color, false)
  s.later(() => s.materialize(l), 900)
  s.later(() => {
    s.stamp(voice.felled(q, true), 4, 2.4, 6.2, { hold: 1.3, cls: 'big' })
    SFX.fanfare(); s.confetti(1); s.hud.pop('+' + VAL[ownType(q)], true)
  }, 300)
  s.hud.announce(voice.felled(q, true))
}

/** A capture, whoever makes it and however it lands (a normal capture or a knock-out on the Ice). */
export function captureFx(s: ChessScene, victim: ScenePiece, attacker: ScenePiece, dir: [number, number], voice: Voice): void {
  const color = attacker.color
  if (victim.type === 'queen' || victim.type === 'amazon') impactQueen(s, victim, attacker, voice)
  else if (victim.type === 'pawn') {
    SFX.land(color === 'w' ? 0 : 1, 1.2); s.dust(victim.x, victim.z, 14); s.shake(0.12); s.hitStop(50)
    s.flyToTray(victim, color)
    if (color === s.me) s.hud.pop('+1', true)
    s.hud.announce(voice.capture(attacker, victim))
  } else if (color === s.me) impactMinor(s, victim, attacker, dir, voice)
  else impactAgainstMe(s, victim, attacker, dir, voice)
}

/** "Xeque" stamps over the king, the king shudders in the danger ring and the screen jolts. */
export function checkHit(s: ChessScene, k: ScenePiece, mine: boolean, voice: Voice): gsap.core.Timeline {
  const tl = gsap.timeline()
  tl.call(() => {
    s.st.check = { f: k.f, r: k.r, k: 1 }
    SFX.check(); s.shake(0.38)
    s.shock(k.x, 0.8, k.z, 1.0, 0.7, 420)
    s.hud.announce(voice.check)
  })
  tl.add(s.stamp(voice.check, k.x, H_TYPE.king + 0.55, k.z, { cls: mine ? '' : 'danger', hold: 1.1 }), 0)
  if (!s.st.reduced) {
    tl.to(k, { dx: 0.035, duration: 0.04, repeat: 9, yoyo: true, ease: 'sine.inOut' }, 0.05)
    tl.to(k, { dx: 0, duration: 0.05 })
  }
  return tl
}

/** A pawn on the last rank becomes the piece named in the move. */
export function promote(s: ChessScene, p: ScenePiece, to: ScenePiece['type'], voice: Voice): void {
  p.type = to; p.temp = null
  SFX.sparkle(); SFX.chord()
  s.glint(p.x, 1.1, p.z, 0.3, 0.6); s.ring(p.x, p.z, 1.3, [1.4, 1.1, 0.6], 0.5)
  if (!s.st.reduced) gsap.fromTo(p, { sx: 0.7, sy: 1.25 }, { sx: 1, sy: 1, duration: 0.45, ease: 'back.out(2.6)' })
  if (to === 'amazon') crowned(s, p)
  s.hud.announce(voice.promoted(p))
}

// the strongest piece of the game comes with a card, and with its own moment
function crowned(s: ChessScene, p: ScenePiece): void {
  const mint: Vec3 = [0.7, 2.9, 2.3], gold: Vec3 = [3, 2.4, 1.2]
  for (let i = 0; i < 14; i++) s.glint(p.x + rnd(-0.35, 0.35), rnd(0.5, 1.8), p.z, rnd(0.1, 0.18), rnd(0.4, 0.9), i % 2 ? mint : gold)
  s.sparks(p.x, 1.2, p.z, 36, GOLD, 3.2, 0.9)
  SFX.fanfare(); s.shake(0.15)
}


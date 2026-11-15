/** The end of the match on the table (spec §5.11), from the approved mockup (`21-motor/play21.js`
 * `endMatch`, `awardStake`). I won: a fanfare and a rain of gold leaf over the table. I lost: the
 * sound that cools and the room dims to 0.35 in 1.2 s, no celebration. Then the Draft's card leaves
 * the crupiê's box for whoever took it (spec §5.10). The room's podium waits for all of it. */

import gsap from 'gsap'
import { sound } from '../../kit/audio'
import type { Vec3 } from '../../kit/render/math'
import { burst, leafBurst, leafRain } from '../../kit/scene/effects'
import type { Beat } from '../../kit/scene/world'
import type { TableModel } from './model'
import { chaosKey, chaosPoses, downQ, type Pose, STAKE_KEY } from './place'
import type { Stage } from './stage'

const log = (st: Stage, step: string, o: Omit<Beat, 'step'> = {}) => { st.ladderLog?.push({ step, ...o }) }

/** I won the match: the fanfare and gold leaf over the whole table. */
export function victory(st: Stage): gsap.core.Timeline {
  const w = st.w
  const tl = gsap.timeline()
  tl.call(() => {
    log(st, 'victory')
    if (!st.fast) sound('fanfare')
    log(st, 'fanfare')
    if (w.reduced) return
    leafRain(w, 140, 2.4)
    leafBurst(w, [0, 0.5, 0], Math.round(90 * 0.6), { up0: 1.6, up1: 3.4, sp0: 2.0, sp1: 3.6, flat: 1.0, zk: 1.9 })
    leafRain(w, Math.round(90 * 0.5), 1.4)
    log(st, 'rain', { text: String(w.leaves.length) })
  }, undefined, 0)
  tl.to({}, { duration: 1.4 }, 0)
  return tl
}

/** I lost the match: the sound that cools, and the room dims. */
export function defeat(st: Stage): gsap.core.Timeline {
  const w = st.w
  const tl = gsap.timeline()
  tl.call(() => {
    log(st, 'defeat')
    if (!st.fast) sound('cool')
    log(st, 'cool')
    log(st, 'dim')
  }, undefined, 0)
  tl.to(w.fx, { dim: 0.35, duration: 1.2 }, 0)
  return tl
}

/** The Draft's card flies from the crupiê's box to each seat that took it (by place; 0 is me): into my
 * chaos cards as the newest one, or onto another seat's tag. `next` is the table the view asks for. */
export async function awardStake(st: Stage, to: number[], next: TableModel): Promise<void> {
  const w = st.w, c = st.c, m = st.model
  const stake = w.cards.get(STAKE_KEY)
  if (!stake || !to.length || !m.stake) return
  const chars = st.words.format(next.seats[0]?.chips ?? 0).length
  const mine = chaosPoses(c, next, chars)
  const flights = to.map(async (place, k) => {
    const o = k === 0 ? stake : st.temp(m.stake!)
    if (k > 0) { o.p = [...stake.p]; o.q = [...stake.q]; o.s = stake.s; o.vis = true }
    const g = c.places[place]
    const dest: Pose = place === 0 && mine.length
      ? mine[mine.length - 1]!
      : { p: g ? [g.tag[0], 0.05, g.tag[1]] : [c.stake[0], 0.05, c.stake[1]], q: downQ(0), s: 0.6, light: 0.3 }
    await st.done(st.moveCard(o, dest, { dur: 0.7, arc: 1.0 }))
    const at: Vec3 = [...dest.p]
    if (!w.reduced) { burst(w, at, 14, 'mint', { sp0: 0.2, sp1: 1.0 }); sound('sparkle', 6) }
    log(st, 'award', { text: String(place), at })
    w.cards.delete(o.key)
    // mine stays on the table as my newest chaos card
    if (place === 0 && mine.length) { o.key = chaosKey(mine.length - 1); w.cards.set(o.key, o) }
  })
  m.stake = null
  st.t.lights.stake.k = 0
  await Promise.all(flights)
  m.myChaos = [...next.myChaos]
  m.phase = next.phase
  st.relayout(0.3)
}

/** The match is over: my victory or my defeat (null: I only watch), then the Draft's card to its takers. */
export async function endMatch(st: Stage, o: { won: boolean | null; stakeTo: number[]; next: TableModel }): Promise<void> {
  if (o.won !== null) await st.done(o.won ? victory(st) : defeat(st))
  await awardStake(st, o.stakeTo, o.next)
}

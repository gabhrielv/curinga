/** The ends of the match on the table (spec F2 §7.8), from the approved mockup. The victory: the room
 * goes dark, a spotlight on my place, "Vitória" in brass letter by letter, a rain of gold leaf, the
 * gong; the button, the blinds and the hourglass leave. The defeat: the lamp cools, the colour
 * drains, "Fora em Nº" drops in brass, no celebration. */

import gsap from 'gsap'
import type { Stamp } from '../../kit/render/frame'
import { sound } from '../../kit/audio'
import { leafRain, leafShower, shake, stamp } from '../../kit/scene/effects'
import { freeSpot } from './fit'
import { leanTo } from './place'
import type { Stage } from './stage'
import type { Beat } from '../../kit/scene/world'

/** How wide a letter of a stamp stands on the felt, per unit of its size: its distance field is drawn
 * at 150 px with an 18 px spread (render/art.ts `sdfWord`), so its text is `aspect * 254 - 72` px wide. */
const letterWidth = (aspect: number) => (Math.max(0, aspect * 254 - 72) * 0.69) / 150

export function victory(st: Stage): gsap.core.Timeline {
  const w = st.w
  const log = (b: Beat) => { w.trace?.push(b) }
  const me = w.geo[0]
  const tl = st.track(gsap.timeline())
  tl.call(() => log({ step: 'victory' }), undefined, 0)
  tl.to(w.fx, { dim: 0.5, duration: 0.8 }, 0)
  // the dealer button, the blinds and the hourglass leave the table to the word
  for (const d of [w.discs.dealer, w.discs.sb, w.discs.bb]) if (d.vis) tl.to(d, { vis: 0, duration: 0.4 }, 0)
  tl.call(() => {
    st.turn(null, 0)
    const [lx, lz] = leanTo(w, 0)
    w.lamp.tx = lx; w.lamp.tz = lz
    w.lamp.ti = 1.6; w.lamp.tcol = [1.0, 0.82, 0.45]
    if (me) w.fx.spot = w.phone ? [me.cards[0], me.cards[1] + 0.8, 2.4] : [me.stack[0] - 0.3, me.stack[1] + 0.3, 2.2]
    w.fx.spotK = 0
    sound('gong')
    log({ step: 'spot' })
    log({ step: 'gong' })
  }, undefined, 0)
  tl.to(w.fx, { spotK: 0.85, duration: 0.8 }, 0.01)
  // letter by letter, each where the whole word puts it; every letter holds until the last has landed
  const word = [...st.words.victory]
  const size = w.phone ? 1.05 : 1.45
  const R = st.scene.renderer
  // the letters are cast when the word begins (a timeline killed before then leaves no texture behind)
  let stamps: Stamp[] = []
  let xs: number[] = []
  tl.call(() => {
    stamps = word.map((ch) => R.stampTexture(ch))
    const widths = stamps.map((s) => letterWidth(s.aspect) * size)
    const full = widths.reduce((a, b) => a + b, 0)
    let acc = 0
    xs = widths.map((wd) => { const x = acc + wd / 2 - full / 2; acc += wd; return x })
  }, undefined, 0.85)
  word.forEach((ch, k) => {
    tl.call(() => {
      st.track(stamp(w, () => stamps[k]!, (a, b, c) => R.toScreen(a, b, c), ch, { at: [xs[k]!, 2.0, w.phone ? 0.4 : 0.3], size, hold: 3.2 + (word.length - 1 - k) * 0.16, cere: true, tilt: 0.12, quiet: true, wave: k === word.length - 1 }))
      log({ step: 'letter', text: ch })
    }, undefined, 0.9 + k * 0.16)
  })
  tl.call(() => {
    sound('fanfare')
    if (!w.reduced) { leafRain(w, 150, 3); leafShower(w, 120); leafRain(w, 120, 2.4, true); log({ step: 'leafRain' }) }
    shake(w, 0.5)
  }, undefined, 0.9 + word.length * 0.16 + 0.1)
  tl.to({}, { duration: 3.2 }, 0.9 + word.length * 0.16)
  return tl
}

/** `stay`: the match is over and the room stays cold; otherwise the light comes back once the word has gone. */
export function defeat(st: Stage, text: string, stay: boolean): gsap.core.Timeline {
  const w = st.w
  const log = (b: Beat) => { w.trace?.push(b) }
  const tl = st.track(gsap.timeline())
  tl.call(() => {
    log({ step: 'defeat', text })
    sound('cool')
    w.lamp.tcol = [0.7, 0.8, 1.0]
    w.lamp.ti = 0.55
    log({ step: 'cool' })
    log({ step: 'drain' })
  }, undefined, 0)
  tl.to(w.fx, { sat: 0.55, duration: 1.6 }, 0)
  // "Fora em Nº" floats over free felt (the mockup's spot first; on screen it would sit on the board)
  tl.call(() => {
    const { hw, hh } = st.wordHalf(text, 0.85)
    const sp = freeSpot(w, st.scene.renderer.camera.scale, [[0, -0.2], [0, -0.6], [0, -1.0], [0, -1.4]], hw, hh, 1.0, null, true)
    st.stamp(text, { at: [sp.at[0], 1.0, sp.at[1]], size: 0.85 * sp.scale, hold: 2.4, quiet: true, drop: 0.32 })
  }, undefined, 0.8)
  // the word drops, holds and leaves before anything else happens on the table
  tl.to({}, { duration: 0.8 + 0.32 + 2.4 + 0.35 }, 0)
  if (!stay) {
    tl.call(() => { w.lamp.tcol = [1.0, 0.86, 0.66]; w.lamp.ti = 1; log({ step: 'warm' }) }, undefined, 2.6)
    tl.to(w.fx, { sat: 1, duration: 1.5 }, 2.6)
  }
  return tl
}

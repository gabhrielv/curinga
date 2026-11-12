import { describe, expect, it } from 'vitest'
import { SCENARIOS } from './harness'
import { CARD_W } from '../../kit/render/mesh'
import { DESK, fitCamera, layoutWorld, PHONE, PHONE_SLOTS, seatOrder } from './layout'
import { boardPose, seatCardPose } from './place'
import { createWorld } from '../../kit/scene/world'

describe('layout', () => {
  it('places me at the bottom and the others clockwise, a spectator from seat 0', () => {
    const six = SCENARIOS.six_seats.views[0]!
    expect(seatOrder(six)).toEqual([0, 1, 2, 3, 4, 5])
    const fold = SCENARIOS.fold_to_me.views[0]! // I am seat 2 of three
    expect(seatOrder(fold)).toEqual([2, 0, 1])
    const watcher = SCENARIOS.spectator.views[0]!
    expect(watcher.you).toBeNull()
    expect(seatOrder(watcher)).toEqual([0, 1, 2, 3, 4, 5])
  })

  it('uses 2 + 1 + 2 seats on the phone', () => {
    expect(PHONE_SLOTS[6]).toEqual(['LL', 'LH', 'T', 'RH', 'RL'])
    const w = createWorld({ phone: true, reduced: false })
    layoutWorld(w, 6, { w: 390, h: 844 })
    const [, ...others] = w.geo
    const left = others.filter((g) => g.sign[0] < -0.5), right = others.filter((g) => g.sign[0] > 0.5), top = others.filter((g) => Math.abs(g.sign[0]) <= 0.5)
    expect([left.length, top.length, right.length]).toEqual([2, 1, 2])
    expect(w.geo[0]!.sign[1]).toBeLessThan(Math.min(...others.map((g) => g.sign[1])))
  })

  it('the phone table runs edge to edge: the leather crosses the screen\'s sides', () => {
    for (const [width, height] of [[390, 844], [412, 915]] as const) {
      const w = createWorld({ phone: true, reduced: false })
      layoutWorld(w, 6, { w: width, h: height })
      expect(w.exp).toBe(PHONE.exp)
      const cam = { cx: 0, cy: 0, scale: 1, roll: 0, shakeX: 0, shakeY: 0, elev: 0 }
      fitCamera(w, cam, { w: width, h: height }, { top: 0, right: 0, bottom: 0, left: 0 })
      const px = (x: number) => width / 2 + (x - cam.cx) * cam.scale
      expect(px(w.A + 0.072)).toBeLessThan(width) // the brass filet is on screen
      expect(px(w.A + 0.7)).toBeGreaterThan(width) // the leather runs off the side
      expect(px(-(w.A + 0.072))).toBeGreaterThan(0)
    }
  })

  it('the desktop oval is the spec\'s 5.5 by 3.1 at 45°', () => {
    const w = createWorld({ phone: false, reduced: false })
    layoutWorld(w, 4, { w: 1440, h: 900 })
    expect([w.A, w.B, w.exp, w.elev]).toEqual([DESK.a, DESK.b, DESK.exp, DESK.elev])
    expect(w.geo).toHaveLength(4)
  })

  it('on a phone shorter than the layout was made for, the camera looks from lower so the whole layout still fits', () => {
    const at = (width: number, height: number) => { const w = createWorld({ phone: true, reduced: false }); layoutWorld(w, 6, { w: width, h: height }); return w }
    // tall enough: the camera stays at 62° and the felt grows with the screen
    expect(at(390, 844).elev).toBe(PHONE.elev)
    expect(at(412, 915).elev).toBe(PHONE.elev)
    // the browser's bars take some height: the camera lowers until the felt is as deep as the layout's reference, never under 45°
    for (const [width, height] of [[390, 750], [412, 780], [390, 664], [360, 700]] as const) {
      const w = at(width, height)
      expect(w.elev, `${width}x${height}`).toBeLessThan(PHONE.elev)
      expect(w.elev, `${width}x${height}`).toBeGreaterThanOrEqual(45)
      expect(w.B, `${width}x${height}`).toBeCloseTo(PHONE.refB, 6)
    }
  })

  it('on the phone the board\'s cards and the cards a seat shows draw large enough to read', () => {
    for (const [width, height] of [[360, 740], [390, 844], [412, 780]] as const) {
      const w = createWorld({ phone: true, reduced: false })
      layoutWorld(w, 6, { w: width, h: height })
      const cam = { cx: 0, cy: 0, scale: 1, roll: 0, shakeX: 0, shakeY: 0, elev: 0 }
      fitCamera(w, cam, { w: width, h: height }, { top: 0, right: 0, bottom: 0, left: 0 })
      const px = (s: number) => CARD_W * s * cam.scale
      // each board card over a ninth of the screen's width (34 px on a 390 phone before), each shown card over a tenth
      for (let k = 0; k < 5; k++) expect(px(boardPose(w, k, false).s), `${width} board`).toBeGreaterThanOrEqual(width * 0.115)
      expect(px(seatCardPose(w, 2, 0, 2, true, false).s), `${width} shown`).toBeGreaterThanOrEqual(width * 0.1)
    }
  })
})


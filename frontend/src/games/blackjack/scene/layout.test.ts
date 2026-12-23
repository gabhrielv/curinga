import { describe, expect, it } from 'vitest'
import { compose, REFERENCE_SIZES, seatSlots, slotOf } from './layout'

const size = (w: number, h: number) => ({ w, h })

describe("the 21's layout", () => {
  it('seats up to three on the left and two on the right', () => {
    expect([1, 2, 3, 4, 5].map(seatSlots)).toEqual([
      { left: 1, right: 0 }, { left: 1, right: 1 }, { left: 2, right: 1 }, { left: 2, right: 2 }, { left: 3, right: 2 },
    ])
  })

  it('places the others round the U after me', () => {
    for (let n = 2; n <= 6; n++) {
      for (let me = 0; me < n; me++) {
        const c = compose(size(390, 844), n, me)
        const { left, right } = seatSlots(n - 1)
        // the play order after me: up the left side, then down the right side, to the seat before me
        const order = Array.from({ length: n - 1 }, (_, d) => (me + 1 + d) % n)
        const places = order.map((seat) => c.places[c.placeOf(seat)]!)
        const sides = places.map((p) => p.side)
        expect(sides, `${n} seats, me ${me}`).toEqual([...Array<number>(left).fill(-1), ...Array<number>(right).fill(1)])
        const zs = places.map((p) => p.tag[1])
        for (let d = 1; d < left; d++) expect(zs[d]!, `left rises, ${n}/${me}`).toBeGreaterThan(zs[d - 1]!)
        for (let d = left + 1; d < n - 1; d++) expect(zs[d]!, `right falls, ${n}/${me}`).toBeLessThan(zs[d - 1]!)
        for (const p of places) expect(Math.sign(p.tag[0])).toBe(p.side)
        // and each seat's slot says the same: its side, and its row from the top
        order.forEach((seat, d) => expect(slotOf(seat, me, n)).toEqual(d < left ? { side: -1, k: left - 1 - d } : { side: 1, k: d - left }))
        expect(c.placeOf(me)).toBe(0)
      }
    }
  })

  it('the first left seat sits beside the box when three do not fit', () => {
    for (const [w, h] of REFERENCE_SIZES) {
      const c = compose(size(w, h), 6, 0)
      expect(c.besideBox, `${w}x${h}`).toBe(true)
      expect(c.px.boxLeft).toBe(146)
      // that seat is the last before the right side in play order: the top of the left column
      const top = c.places[3]!
      expect(top.beside).toBe(true)
      expect(top.top).toBeLessThan(c.px.boxBot)
    }
    const tall = compose(size(390, 960), 6, 0)
    expect(tall.besideBox).toBe(false)
    expect(tall.px.boxLeft).toBe(56)
    expect(tall.places[3]!.top).toBeGreaterThanOrEqual(tall.px.zoneTop)
    // three fit under the arcs only from 390 x 921
    expect(compose(size(390, 920), 6, 0).besideBox).toBe(true)
    expect(compose(size(390, 921), 6, 0).besideBox).toBe(false)
  })

  it('two or fewer on the left sit under the arcs at 390 x 633, and the box keeps x 56', () => {
    for (let n = 2; n <= 5; n++) {
      const c = compose(size(390, 633), n, 0)
      expect(c.besideBox).toBe(false)
      expect(c.px.boxLeft).toBe(56)
      for (const p of c.places.slice(1)) {
        expect(p!.beside).toBe(false)
        expect(p!.top).toBeGreaterThanOrEqual(c.px.zoneTop)
      }
    }
  })

  it("each place keeps the full table's height, from the top of the zone", () => {
    const full = compose(size(390, 633), 6, 0)
    const few = compose(size(390, 633), 3, 0) // one on each side
    // the lone left seat takes the first row under the arcs, the lone right seat the first on the right
    expect(few.places[1]!.top).toBe(full.places[2]!.top)
    expect(few.places[1]!.bottom).toBe(full.places[2]!.bottom)
    expect(few.places[2]!.top).toBe(full.places[4]!.top)
    expect(few.places[2]!.bottom).toBe(full.places[4]!.bottom)
  })

  it('the lerp between 633 and 844 is monotone', () => {
    let last: number[] | null = null
    for (let h = 633; h <= 844; h += 1) {
      const c = compose(size(390, h), 6, 0)
      const ys = [c.px.boxTop, c.px.boxBot, c.px.plateY, c.px.goldY, c.px.mintY, c.px.zoneTop, c.px.meY, c.px.meTop, c.px.barTop, ...c.places.slice(1).flatMap((p) => [p!.top, p!.bottom]), c.S.dealer, c.S.me, c.S.out]
      if (last) ys.forEach((y, i) => expect(y, `value ${i} at ${h}`).toBeGreaterThanOrEqual(last![i]! - 1e-9))
      last = ys
    }
    // above 844 only the room grows
    const a = compose(size(390, 844), 6, 0), b = compose(size(390, 915), 6, 0)
    expect(b.S).toEqual(a.S)
    expect(b.px.boxTop).toBe(a.px.boxTop)
  })

  it('the others and the stage start under the two printed lines', () => {
    // design px: the top of the others' zone, the top of the stage
    for (const [h, zone, stage] of [[633, 248, 262], [844, 387, 401]] as const) {
      const c = compose({ w: 390, h }, 6, 0), low = (k: 0 | 1) => c.arcs[k].c[1] - c.arcs[k].r
      expect(c.px.zoneTop).toBeCloseTo(zone, 9)
      expect(c.stageTop).toBeCloseTo(c.Z(stage), 9)
      // an arc bows toward me: its lowest point is its centre less its radius
      expect(low(1)).toBeLessThan(low(0))
      expect(c.stageTop).toBeLessThan(low(1))
    }
  })

  it("places what my own cards stand by my circle where the mockup has it", () => {
    for (const [w, h] of REFERENCE_SIZES) {
      const c = compose(size(w, h), 6, 0), [mx, mz] = c.my.circle
      const inFelt = (p: readonly number[]) => Math.abs(p[0]!) < 3.0 && Math.abs(p[1]!) < c.B
      for (const key of ['coupe', 'mirror', 'flag', 'blade'] as const) expect(inFelt(c.objects[key]), `${key} at ${w}x${h}`).toBe(true)
      // the flag above and right of my circle, the blade across its lower right
      expect(c.objects.flag[0]).toBeGreaterThan(mx)
      expect(c.objects.flag[1]).toBeGreaterThan(mz)
      expect(c.objects.blade[0]).toBeGreaterThan(mx)
      expect(c.objects.blade[1]).toBeLessThan(mz)
      // a free split's small circles: three in a row over my circle, clear of each other
      expect(c.mini).toHaveLength(3)
      for (const p of c.mini) expect(p[1]).toBeGreaterThan(mz + c.ring)
      for (let k = 1; k < 3; k++) expect(c.mini[k]![0] - c.mini[k - 1]![0]).toBeGreaterThan(2 * c.miniR)
      // the turn's pill rises over them
      expect(c.turnMini).toBeGreaterThan(c.turnBottom)
      // the waiting hands' row sits above my band, left of my circle
      expect(c.row.z).toBeGreaterThan(c.Z(c.px.meTop))
      expect(c.row.x).toBeLessThan(mx)
    }
  })

  it('a wider phone is the same table, larger', () => {
    const a = compose(size(390, 844), 6, 0), b = compose(size(412, 844 * 412 / 390), 6, 0)
    expect(b.px).toEqual(a.px)
    expect(b.scale / a.scale).toBeCloseTo(412 / 390, 9)
    expect(b.my.cards[0]).toBeCloseTo(a.my.cards[0], 9)
  })
})

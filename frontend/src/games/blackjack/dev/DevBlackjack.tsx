/** A development page (/dev/blackjack, dev builds only): one frame of the 21's phone table built by
 * hand, to look at what the kit draws for it from straight above: the printed felt, the crupiê's two
 * cards (one face down), five seats turned at the sides, my three jumbo cards with one scorched,
 * chips of every value, the shoe, the glass and the brass token. No game runs here: the layout, the
 * print and the frame are a short copy of the `21-motor` mockup's, and Task 4's scene replaces them.
 *   ?mix=<0..1>   the print caught while it burns from the house rule to an event's (mint) rule
 *   ?burn=1   the print burns to the event's rule and back, over and over
 *   ?scorch=<0..1>   how deep the cursed card is scorched (1 when left out)
 *   window.__bjReady says the first frame is there (the screenshots wait on it) */

import { useEffect, useRef } from 'react'
import { cardCell, type ChaosFace, paintArt, TOKEN_CELL } from '../../kit/render/art'
import type { Draw, Frame, Instance, PrintRect } from '../../kit/render/frame'
import { clamp, lerp, Q, type Quat } from '../../kit/render/math'
import { CHIP_H, PLATE_D, PLATE_W } from '../../kit/render/mesh'
import { TableRenderer } from '../../kit/render/Renderer'

declare global {
  interface Window { __bjReady?: boolean }
}

const PI = Math.PI
/** Px of a 390-wide phone per world unit. */
const PX = 55.71
const A = 3.0
const yawQ = (y: number): Quat => Q.axis(0, 1, 0, y)
const downQ = (y: number): Quat => Q.mul(Q.axis(0, 1, 0, y), Q.axis(0, 0, 1, PI))
/** Flat on the table, read from above. */
const FLAT: Quat = Q.id()

const FACES: ChaosFace[] = [
  { id: 'blackjack.moving_target', figure: 'moving', name: 'Limite móvel', desc: ['O alvo vira', '19 ou 25'] },
  { id: 'blackjack.cursed_card', figure: 'cursed', name: 'Amaldiçoada', desc: ['A carta marcada', 'custa uma aposta'] },
  { id: 'blackjack.drunk_dealer', figure: 'drunk', name: 'Dealer bêbado', desc: ['Pede até 18', 'ou para no 15'] },
  { id: 'blackjack.bust_insurance', figure: 'insure', name: 'Seguro', desc: ['Devolve a última', 'carta, uma vez'] },
]
const IDS = FACES.map((f) => f.id)
const cell = (code: string) => cardCell(code, IDS)

const SEATS = [
  { name: 'Bia', sub: '18 · 975', cards: ['9H', '9C'], tone: ['#1d3328', '#0a1410'] },
  { name: 'A Rocha', sub: '14 · 975', cards: ['TD', '4D'], tone: ['#2a3138', '#0c1014'] },
  { name: 'Davi', sub: '17 · 975', cards: ['7C', 'KS'], tone: ['#1d3328', '#0a1410'] },
  { name: 'O Maníaco', sub: '11 · 975', cards: ['3S', '8D'], tone: ['#3a1520', '#120609'] },
  { name: 'O Pescador', sub: '16 · 975', cards: ['KH', '6S'], tone: ['#1d3328', '#0a1410'] },
] as const

interface Place { side: number; firstTop: number; cardX: number; medal: [number, number]; tag: [number, number]; token: [number, number] }

/** The mockup's layout (`compose`), as far as this frame needs it: a vertical flow made for about
 * 390 x 633, roomier on a taller phone. */
function compose(w: number, h: number) {
  const s = w / 390, H = h / s
  const u = w / (2 * (A + 0.5))
  const B = Math.max(5.6, h / u / 2 - 0.5)
  const X = (px: number) => (px - 195) / PX, Z = (py: number) => (H / 2 - py) / PX
  const P = (px: number, py: number): [number, number] => [X(px), Z(py)]
  const t = clamp((H - 633) / (844 - 633), 0, 1), l = (a: number, b: number) => lerp(a, b, t)
  const S = { dealer: l(1.25, 1.45), me: l(1.45, 1.6) }
  const boxTop = l(70, 92), boxH = l(86, 144), boxBot = boxTop + boxH
  const plateY = boxBot + l(14, 18), goldY = plateY + l(34, 52), mintY = goldY + l(20, 30)
  const y0 = mintY + l(12, 36)
  const barTop = H - 66, meY = barTop - l(46, 70), meH = 0.87 * S.me * PX, meTop = meY - meH / 2 - 8
  const sc = l(1.3, 1.5), Lc = 0.87 * sc, Wc = 0.62 * sc, step = Wc * 0.5, pk = l(0.8, 0.9)
  const plateLen = PLATE_W * pk * 1.03, plateH = PLATE_D * pk * 1.03, medR = 0.42 * 0.56 * 1.03
  const rowH = plateH * PX + 6, tall = (n: number) => rowH + (Wc + (n - 1) * step) * PX
  const zoneTop = y0 - 4, room = meTop - zoneTop
  const seatAt = (side: number, top: number): Place => {
    const tagZ = Z(top + rowH / 2 - 3)
    return {
      side, firstTop: Z(top + rowH), cardX: side * (3.0 - 0.05 * Lc),
      medal: [side * (3.0 - medR - 0.03), tagZ], tag: [side * (3.0 - 2 * medR - 0.08 - plateLen / 2), tagZ],
      token: [side * (3.0 - 2 * medR - 0.16 - plateLen - 0.2), tagZ],
    }
  }
  const col = (side: number, n: number, top: number, bottom: number, gap = 8) => {
    const each = (bottom - top - gap * (n - 1)) / n
    return Array.from({ length: n }, (_, k) => seatAt(side, top + k * (each + gap)))
  }
  const fits = tall(2) + tall(2) + tall(3) + 12 <= room
  const left = fits ? col(-1, 3, zoneTop, meTop) : [seatAt(-1, l(66, 88)), ...col(-1, 2, zoneTop, meTop)]
  const right = col(1, 2, zoneTop, meTop - 44)
  const bx0 = fits ? 56 : 146, bcx = (bx0 + 296) / 2
  return {
    B, S, sc, Wc, step, pk, ring: l(0.5, 0.6),
    dealer: { cards: P(bcx, boxTop + boxH / 2), plate: P(bcx + 36, plateY), medal: P(bcx - 31, plateY) },
    box: [X(bx0), Z(boxBot), X(296), Z(boxTop)] as const,
    shoe: P(330, boxTop + 40), glass: P(315, boxBot + 15),
    me: { cards: P(225, meY), circle: P(326, meY + l(8, 22)) },
    seats: [...left, ...right],
    arcs: [{ c: [0, Z(goldY) + 5.6] as const, r: 5.6, size: l(0.22, 0.27) }, { c: [0, Z(mintY) + 6.4] as const, r: 6.4, size: l(0.18, 0.22) }],
    tray: [5, 25, 100, 500].map((d, k) => ({ d, p: P(27 + k * 43, H - 31) })),
    seguro: P(158, meY - meH / 2 + 8),
  }
}
type Layout = ReturnType<typeof compose>

interface Line { text: string; ink: 'gold' | 'mint' }
const HOUSE: Line[] = [{ text: 'BLACKJACK PAGA 3 PARA 2', ink: 'gold' }, { text: 'O DEALER PARA EM 17', ink: 'gold' }]
const EVENT: Line[] = [{ text: '19 EM DUAS PAGA 3 PARA 2', ink: 'mint' }, { text: 'O DEALER PARA EM 15', ink: 'mint' }]

/** The felt's printing (the mockup's `printFelt`): red is the gold ink, green the mint letters. */
function printSheet(c: Layout, lines: Line[]): { canvas: HTMLCanvasElement; rect: PrintRect } {
  const a = A + 0.1, b = c.B + 0.1, k = 260
  const cv = document.createElement('canvas')
  cv.width = Math.round(2 * a * k)
  cv.height = Math.round(2 * b * k)
  const g = cv.getContext('2d')
  if (!g) throw new Error('no 2d canvas')
  g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height)
  g.setTransform(k, 0, 0, -k, a * k, b * k) // world x right, z up
  const ink = (kind: Line['ink']) => (kind === 'mint' ? 'rgb(0,255,0)' : 'rgb(255,0,0)')
  g.lineCap = 'round'
  const ring = (x: number, z: number, r: number, w: number) => { g.strokeStyle = ink('gold'); g.lineWidth = w; g.beginPath(); g.arc(x, z, r, 0, 2 * PI); g.stroke() }
  const text = (s: string, x: number, z: number, size: number, kind: Line['ink'] = 'gold', rot = 0) => {
    g.save(); g.translate(x, z); g.scale(1, -1); g.rotate(-rot); g.fillStyle = ink(kind); g.font = `${size}px Limelight`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 0, 0); g.restore()
  }
  // a line along an arc bowing toward me, letter by letter; a longer rule shrinks to the house line's span
  c.arcs.forEach((arc, i) => {
    const line = lines[i]!
    let size = arc.size
    const widths = () => { g.font = `${size}px Limelight`; return [...line.text].map((ch) => g.measureText(ch).width + size * 0.16) }
    let ws = widths(), total = ws.reduce((m, w) => m + w, 0)
    if (total / arc.r > 0.95) { size *= 0.95 / (total / arc.r); ws = widths(); total = ws.reduce((m, w) => m + w, 0) }
    let ang = -PI / 2 - total / arc.r / 2
    ;[...line.text].forEach((ch, j) => {
      const w = ws[j]!, at = ang + w / arc.r / 2
      text(ch, arc.c[0] + Math.cos(at) * arc.r, arc.c[1] + Math.sin(at) * arc.r, size, line.ink, at + PI / 2)
      ang += w / arc.r
    })
  })
  ring(c.me.circle[0], c.me.circle[1], c.ring, 0.04); ring(c.me.circle[0], c.me.circle[1], c.ring - 0.07, 0.014)
  const [x0, z0, x1, z1] = c.box
  g.strokeStyle = ink('gold'); g.lineWidth = 0.03; g.beginPath(); g.roundRect(x0, z0, x1 - x0, z1 - z0, 0.18); g.stroke()
  g.fillStyle = '#000'; g.fillRect((x0 + x1) / 2 - 0.72, z1 - 0.2, 1.44, 0.4)
  text('CRUPIÊ', (x0 + x1) / 2, z1, 0.25)
  return { canvas: cv, rect: [-a, -b, 2 * a, 2 * b] }
}

/** A card lying on the table; seen from straight above, height reads as size. */
function card(code: string, p: [number, number, number], q: Quat, s: number, extra: { light?: number; burn?: number } = {}): Instance {
  const lift = Math.max(0, p[1] - 0.03)
  return { p, s: s * (1 + lift * 0.32), q, a: [cell(code), 52, 0, extra.light ?? 0.1], b: [1, 0, 0, extra.burn ?? 0] }
}

function frameOf(c: Layout, scale: number, time: number, scorch: number): Frame {
  const draws: Draw[] = []
  const D = (mesh: Draw['mesh'], items: Instance[], extra: Partial<Draw> = {}) => { draws.push({ mesh, items, ...extra }) }
  D('floor', [{ p: [0, 0, 0] }], { noShadow: true })
  D('table', [{ p: [0, 0, 0] }])
  // the plates and medallions: the crupiê's under its box, each seat's row over its cards
  const k = Math.max(1.0, 92 / (PLATE_W * scale))
  const plates: Instance[] = [{ p: [c.dealer.plate[0], 0.03, c.dealer.plate[1]], s: k * 0.86, q: FLAT, a: [7, 0, 0, 0], b: [1, 0, 0, 0] }]
  const medals: Instance[] = [{ p: [c.dealer.medal[0], 0.09, c.dealer.medal[1]], s: k * 0.62, q: FLAT, a: [7, 0, 0, 0], b: [1, 0, 0, 0] }]
  const cards: Instance[] = []
  c.seats.forEach((g, n) => {
    const i = n + 1, on = i === 4 ? 0.75 : 0
    medals.push({ p: [g.medal[0], 0.09, g.medal[1]], s: k * 0.56, q: FLAT, a: [i, 0, 0, 0], b: [1, on, 0, 0] })
    plates.push({ p: [g.tag[0], 0.03, g.tag[1]], s: k * c.pk, q: FLAT, a: [i, 0, 0, 0], b: [1, on * 0.9, 0, 0] })
    // its cards turned toward it, about half of each under the leather: the left side reads top to bottom, the right bottom to top
    const hand = SEATS[n]!.cards, last = (hand.length - 1) * c.step
    hand.forEach((code, j) => {
      const off = j * c.step
      const z = g.firstTop - c.Wc / 2 - (g.side < 0 ? off : last - off)
      cards.push(card(code, [g.cardX, 0.006 + j * 0.003, z], yawQ(g.side < 0 ? PI / 2 : -PI / 2), c.sc))
    })
  })
  D('plate', plates, { noShadow: true })
  D('medal', medals, { noShadow: true })
  // the crupiê's two, the second face down
  const ds = c.S.dealer, dw = 0.62 * ds
  cards.push(card('AH', [c.dealer.cards[0] - (dw + 0.08) / 2, 0.004, c.dealer.cards[1]], yawQ(0.015), ds))
  cards.push(card('QC', [c.dealer.cards[0] + (dw + 0.08) / 2, 0.007, c.dealer.cards[1]], downQ(-0.02), ds))
  // my three, the last one the cursed card, scorched
  const ms = c.S.me, mw = 0.62 * ms, x0 = c.me.cards[0] - (mw / 2 + 0.06), xr = (298 - 195) / PX - mw / 2
  const st = Math.min(mw + 0.12, (xr - x0) / 2)
  ;['5H', '9D', '6C'].forEach((code, j) => cards.push(card(code, [x0 + j * st, 0.006 + j * 0.004, c.me.cards[1]], yawQ(0), ms, { light: 0.15, burn: j === 2 ? -scorch : 0 })))
  D('card', cards)
  // chips: my bet in the circle with one of every value, a seat's bet by its tag, the tray on my rail
  const chips: Instance[] = []
  ;[4, 3, 2, 1, 0].forEach((den, h) => chips.push({ p: [c.me.circle[0] + Math.sin(h * 2.3) * 0.01, 0.01 + h * CHIP_H, c.me.circle[1] + Math.cos(h * 1.7) * 0.01], q: yawQ(h * 1.1), a: [den, 0, 0, 0] }))
  for (const tr of c.tray) {
    const den = [5, 25, 100, 500].indexOf(tr.d) + 1, sz = 1.8
    for (let h = 0; h < 5; h++) chips.push({ p: [tr.p[0] + Math.sin(h * 2.3) * 0.008, 0.01 + h * CHIP_H * sz, tr.p[1] + Math.cos(h * 1.7) * 0.008], q: yawQ(h === 4 ? 0 : h * 1.1 + tr.d), s: sz, a: [den, 0, 0, 0] })
  }
  D('chip', chips, { shadowMesh: 'chipLo' })
  // the bust insurance: the brass token beside my cards, and by one seat's tag
  const far = c.seats[3]!
  D('token', [
    { p: [c.seguro[0], 0.02, c.seguro[1]], q: yawQ(0.3), s: 1.5, a: [TOKEN_CELL.seguro, 1, 0, 0], b: [1, 0, 0, 0] },
    { p: [far.token[0], 0.02, far.token[1]], q: yawQ(1.3), s: 1.1, a: [TOKEN_CELL.seguro, 1, 0, 0], b: [1, 0, 0, 0] },
  ])
  // the shoe, and the drunk dealer's whisky by it (glass last)
  D('cardbox', [{ p: [c.shoe[0], 0, c.shoe[1]], q: yawQ(-0.32), a: [0, 52, 0, 0] }])
  const [gx, gz] = c.glass
  D('whisky', [{ p: [gx, 0, gz] }])
  D('ice', [{ p: [gx - 0.05, 0.27, gz + 0.04], q: Q.euler(0.25, 0.5, 0.18) }, { p: [gx + 0.06, 0.26, gz - 0.05], q: Q.euler(-0.2, 1.1, 0.35) }])
  D('tumbler', [{ p: [gx, 0, gz] }], { glass: true })
  return {
    time,
    // the phone's lamp: high and a little stronger, so the whole long felt stays lit
    lamp: { x: 0, y: 11.5, z: 0.3, i: 1.55, cosOuter: Math.cos(0.92), cosInner: Math.cos(0.42), color: [1.0, 0.86, 0.66] },
    draws, particles: [],
    post: { bloom: 0.14, threshold: 2.0, cutZ: -(c.B + 1.0), vig: 0.9, sat: 1, expo: 1 },
  }
}

export function DevBlackjack() {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const params = new URLSearchParams(window.location.search)
    const mix = params.has('mix') ? clamp(Number(params.get('mix')), 0, 1) : null
    const burning = params.has('burn')
    const scorch = params.has('scorch') ? clamp(Number(params.get('scorch')), 0, 1) : 1
    let raf = 0
    let alive = true
    let renderer: TableRenderer
    try { renderer = new TableRenderer(cv, { art: () => paintArt(FACES, { cardStyle: 'jumbo', tokens: true }) }) } catch { return }
    renderer.topDown = true
    let layout: Layout | null = null
    let event = false
    const reprint = (to: boolean, burn: boolean) => {
      if (!layout) return
      event = to
      const sheet = printSheet(layout, to ? EVENT : HOUSE)
      renderer.setPrint(sheet.canvas, sheet.rect, burn)
    }
    const fit = () => {
      const w = window.innerWidth, h = window.innerHeight
      renderer.resize(w, h, Math.min(3, window.devicePixelRatio || 1))
      layout = compose(w, h)
      renderer.setTable({ a: A, b: layout.B, exp: 5 })
      Object.assign(renderer.camera, { cx: 0, cy: 0, scale: w / (2 * (A + 0.5)), elev: 90 })
      reprint(false, false)
      if (mix !== null) { reprint(true, true); renderer.printMix = mix }
    }
    void renderer.init().then(async () => {
      if (!alive) return
      try { await document.fonts.load('400 60px Limelight') } catch { /* the stack falls back */ }
      if (!alive) return
      renderer.setLight(false)
      fit()
      SEATS.forEach((s, n) => { renderer.drawPlate(n + 1, s.name, s.sub); renderer.drawMedal(n + 1, s.name.replace(/^(O|A) /, '')[0]!, [s.tone[0], s.tone[1]]) })
      renderer.drawPlate(7, 'Crupiê', '11')
      renderer.drawMedal(7, 'C', ['#1b1408', '#0a0703'])
      window.addEventListener('resize', fit)
      const t0 = performance.now()
      let next = 1.2
      const loop = (now: number) => {
        if (!alive || !layout) return
        const t = (now - t0) / 1000
        if (burning) {
          // the mockup's pace: 1.8 s to burn through, then the rule rests
          if (t > next) { reprint(!event, true); next = t + 3.4 }
          const u = clamp((t - (next - 3.4)) / 1.8, 0, 1)
          renderer.printMix = u * u * (3 - 2 * u)
        }
        renderer.frame(frameOf(layout, renderer.camera.scale, t, scorch))
        window.__bjReady = true
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    })
    return () => {
      alive = false
      window.__bjReady = false
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', fit)
      renderer.dispose()
    }
  }, [])
  return <canvas ref={canvas} aria-label="blackjack table" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: '#000' }} />
}

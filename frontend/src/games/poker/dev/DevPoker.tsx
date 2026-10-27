/** A development page (/dev/poker, dev builds only): the poker table's engine drawing a hand-built
 * frame with every object on it, to look at the materials and to time frames. `?light=1` turns the
 * light mode on; `?bench=1` records frame times in `window.__pokerFrames`. */

import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { cardFaces } from '../faces'
import { cardCell, CHIP_CELL, paintArt } from '../render/art'
import type { Draw, Frame, Instance, Particle, Stamp } from '../render/frame'
import { Q, type Vec2, type Vec3 } from '../render/math'
import { PokerRenderer } from '../render/Renderer'

declare global {
  interface Window { __pokerFrames?: number[] }
}

const A = 5.5, B = 3.1, ELEV = 45
const NAMES = ['Você', 'A Rocha', 'O Maníaco', 'Maria Eduarda Albuquerque', 'O Pescador', 'O Maníaco 2']
const TONES: [string, string][] = [['#3a2a12', '#120a04'], ['#2b1a2e', '#0d0610'], ['#1f2b22', '#070d09'], ['#2e1a14', '#0f0705'], ['#1a2230', '#06090f'], ['#2a2414', '#0c0a04']]
// the mockup's six-seat footprints (desktop)
const SEATS: { cards: Vec2; stack: Vec2; bet: Vec2; sign: Vec2 }[] = [
  { cards: [-0.35, -2.35], stack: [1.49, -2.09], bet: [1.02, -1.43], sign: [0, -3.5] },
  { cards: [-3.89, -0.9], stack: [-2.6, -1.93], bet: [-2.39, -0.79], sign: [-6.2, -1.6] },
  { cards: [-3.28, 1.58], stack: [-4.2, 0.16], bet: [-2.27, 0.43], sign: [-5.0, 2.6] },
  { cards: [0.7, 2.17], stack: [-1.3, 2.04], bet: [-0.04, 1.29], sign: [0, 3.5] },
  { cards: [3.28, 1.58], stack: [4.2, 0.16], bet: [2.27, 0.43], sign: [5.0, 2.6] },
  { cards: [3.89, -0.9], stack: [2.6, -1.93], bet: [2.39, -0.79], sign: [6.2, -1.6] },
]
const HOLES = [['AS', 'KD'], ['back', 'back'], ['back', 'back'], ['QH', 'QC'], ['back', 'back'], ['back', 'back']]
const BOARD = ['QD', '9H', '4C', '2S', 'KH']

function column(at: Vec2, den: number, n: number, out: Instance[]): void {
  for (let k = 0; k < n; k++) out.push({ p: [at[0] + Math.sin(k * 2.1) * 0.006, k * 0.0345, at[1]], q: Q.axis(0, 1, 0, k * 1.3), a: [den, 0, 0, 0] })
}

function demoFrame(time: number, stamp: Stamp | null): Frame {
  const draws: Draw[] = []
  const D = (mesh: Draw['mesh'], items: Instance[], extra: Partial<Draw> = {}) => { if (items.length) draws.push({ mesh, items, ...extra }) }
  D('floor', [{ p: [0, 0, 0] }], { noShadow: true })
  D('table', [{ p: [0, 0, 0] }])
  const fq = Q.axis(1, 0, 0, ((ELEV - 90) * Math.PI) / 180)
  const up = Q.rot(fq, [0, 0, 1])
  const plates: Instance[] = [], medals: Instance[] = []
  SEATS.forEach((s, i) => {
    if (i === 0) return
    const vv: Vec3 = [0, Math.sin((ELEV * Math.PI) / 180), -Math.cos((ELEV * Math.PI) / 180)]
    const base: Vec3 = [s.sign[0], 0.02 + vv[1] * 1.2, s.sign[1] + vv[2] * 1.2]
    const pc: Vec3 = [base[0] + up[0] * 0.23, base[1] + up[1] * 0.23, base[2] + up[2] * 0.23]
    plates.push({ p: pc, q: fq, a: [i, 0, 0, 0], b: [1, i === 3 ? 1 : 0, 0, 0] })
    medals.push({ p: [pc[0] + up[0] * 0.68, pc[1] + up[1] * 0.68, pc[2] + up[2] * 0.68], q: fq, a: [i, 0, 0, 0], b: [1, i === 3 ? 1 : 0, 0, 0] })
  })
  D('plate', plates, { noShadow: true }); D('medal', medals, { noShadow: true })
  const cards: Instance[] = []
  SEATS.forEach((s, i) => HOLES[i]!.forEach((code, k) => {
    const face = code !== 'back'
    cards.push({ p: [s.cards[0] + (k - 0.5) * 0.66, 0.004 + k * 0.002, s.cards[1]], q: face ? Q.id() : Q.axis(0, 0, 1, Math.PI), a: [face ? cardCell(code) : 52, 52, 0, 0], b: [1, i === 3 ? 1 : 0, 0, 0] })
  }))
  BOARD.forEach((code, k) => cards.push({ p: [-1.36 + k * 0.68, 0.004, 0.6], a: [cardCell(code), 52, 0, 0], b: [1, 0, k === 2 ? 1 : 0, 0] }))
  cards.push({ p: [-1.3, 0.006, -0.25], q: Q.axis(0, 1, 0, -0.1), a: [cardCell('poker.wild_card'), cardCell('chaosBack'), 0, 0], b: [1, 0, 0.3, 0] })
  cards.push({ p: [-1.6, 0.6, -2.4], q: Q.mul(Q.axis(1, 0, 0, -0.4), Q.axis(0, 1, 0, 0.2)), a: [cardCell('AH'), 52, 0.5, 0.3] })
  D('card', cards)
  const chips: Instance[] = []
  SEATS.forEach((s, i) => {
    if (i === 0) return
    for (let d = 0; d < 5; d++) column([s.stack[0] + (d % 3) * 0.41, s.stack[1] + Math.floor(d / 3) * 0.36], d, 3 + ((i + d) % 6), chips)
    column(s.bet, (i + 1) % 5, 4, chips)
  })
  for (let d = 0; d < 5; d++) column([-0.23 + (d - 2) * 0.41, -0.8], d, 8, chips)
  D('chip', chips, { shadowMesh: 'chipLo' })
  D('disc', [{ p: [0.76, 0, -1.97], a: [CHIP_CELL.D, 0, 0, 0] }])
  D('blind', [{ p: [-1.5, 0, -1.15], a: [CHIP_CELL.SB, 1, 0, 0] }, { p: [2.71, 0, -0.18], a: [CHIP_CELL.BB, 1, 0, 0] }])
  D('cardbox', [{ p: [2.15, 0, 1.6], q: Q.axis(0, 1, 0, 1.52), a: [0, 52, 0, 0] }])
  const hg: Vec3 = [1.8, 0, 2.0]
  D('hgFrame', [{ p: hg, s: 1.05 }])
  D('sandFunnel', [{ p: [hg[0], 0.315 * 1.05, hg[2]], s: 0.118 * 1.05 * 0.8, a: [0, 0, 0.65, 0] }])
  D('sandPile', [{ p: [hg[0], 0.05 * 1.05, hg[2]], s: 0.12 * 1.05, a: [0, 0, 0.3, 0] }])
  const sl: Vec3 = [-6.1, -0.18, -3.5], sr: Vec3 = [6.1, -0.18, -3.5]
  D('sidetable', [{ p: sl }, { p: sr }])
  D('ashtray', [{ p: [sl[0], sl[1] + 0.01, sl[2]] }])
  D('cigarette', [{ p: [sl[0] + 0.12, sl[1] + 0.155, sl[2] - 0.12], q: Q.mul(Q.axis(0, 1, 0, 2.5), Q.axis(0, 0, 1, -0.08)) }])
  D('whisky', [{ p: [sr[0], sr[1] + 0.01, sr[2]] }])
  D('ice', [{ p: [sr[0] - 0.06, sr[1] + 0.33, sr[2] + 0.04], q: Q.euler(0.25, 0.5, 0.18) }, { p: [sr[0] + 0.08, sr[1] + 0.31, sr[2] - 0.06], q: Q.euler(-0.2, 1.1, 0.35) }])
  const leaves: Instance[] = []
  for (let k = 0; k < 40; k++) {
    const a = k * 2.399, r = 0.4 + (k % 9) * 0.35
    leaves.push({ p: [Math.cos(a) * r * 1.4, 0.5 + 0.4 * Math.sin(time * 1.3 + k), Math.sin(a) * r * 0.8], s: 0.09, q: Q.euler(time + k, k * 0.7, time * 0.6), a: [0, 0, 0, k], b: [1, 0, 0, 0] })
  }
  D('leaf', leaves, { noShadow: true })
  if (stamp) {
    const q = Q.mul(Q.axis(1, 0, 0, ((ELEV - 90) * Math.PI) / 180), Q.axis(0, 1, 0, 0))
    draws.push({ mesh: 'stamp', items: [{ p: [0, 0.9, -0.8], s: 0.9, q, a: [0, 0, stamp.aspect, 0], b: [1, 0, 1, 0] }], stamp, stampK: (time * 0.4) % 1, depthWrite: false, noShadow: true, noDepth: true })
  }
  D('tumbler', [{ p: [sr[0], sr[1] + 0.01, sr[2]] }], { glass: true })
  D('hgGlass', [{ p: hg, s: 1.05 }], { glass: true })
  const particles: Particle[] = []
  for (let k = 0; k < 24; k++) {
    const age = (time * 0.7 + k * 0.13) % 1
    particles.push({ x: -6.0 + Math.sin(k) * 0.05, y: 0.2 + age * 2.4, z: -3.6, size: 0.25 + age * 0.6, r: Math.sin(age * Math.PI) * 0.9, g: 0, bb: 0, a: k * 0.37, kind: 5 })
  }
  return {
    time, draws, particles,
    lamp: { x: 0, y: 8.6, z: 0.3 + 0.8 * Math.sin(time * 0.3), i: 1.08, cosOuter: Math.cos(0.9), cosInner: Math.cos(0.3), color: [1.0, 0.86, 0.66] },
    post: { bloom: 0.14, threshold: 2.0, vig: 0.9 },
    mint: [0, 1.3, B + 0.9, 0.55],
  }
}

export function DevPoker() {
  const { t } = useTranslation()
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = canvas.current
    if (!cv) return
    const params = new URLSearchParams(window.location.search)
    let raf = 0
    let alive = true
    let r: PokerRenderer | null = null
    let fit: (() => void) | null = null
    try { r = new PokerRenderer(cv, { art: () => paintArt(cardFaces(t)) }) } catch { return }
    const renderer = r
    const bench = params.has('bench')
    if (bench) window.__pokerFrames = []
    void renderer.init().then(() => {
      if (!alive) return
      if (params.has('light')) renderer.setLight(true)
      renderer.setTable({ a: A, b: B, exp: 2 })
      NAMES.forEach((name, i) => { renderer.drawPlate(i, name, i === 3 ? '1.234.567' : '1.500', i % 3); renderer.drawMedal(i, name.replace(/^(A|O) /, '')[0] ?? '?', TONES[i]!) })
      const stamp = renderer.stampTexture('All-in')
      fit = () => {
        const w = window.innerWidth, h = window.innerHeight
        renderer.resize(w, h, Math.min(2, window.devicePixelRatio || 1))
        const S = Math.sin((ELEV * Math.PI) / 180), C = Math.cos((ELEV * Math.PI) / 180)
        const left = -(A + 1.05), right = A + 1.05, bottom = -(B + 1.05) * S - 0.45 * C, top = (B + 0.45) * S + 1.5
        Object.assign(renderer.camera, { elev: ELEV, scale: Math.min(w / (right - left), h / (top - bottom)), cx: (left + right) / 2, cy: (bottom + top) / 2 })
      }
      fit()
      window.addEventListener('resize', fit)
      let last = performance.now()
      const loop = (now: number) => {
        if (!alive) return
        if (bench) window.__pokerFrames!.push(now - last)
        last = now
        const f = demoFrame(now / 1000, stamp)
        // ?drop=leaf,stamp,glass,particles,chip,card: leave parts out (to find what a frame costs)
        const drop = new Set((params.get('drop') ?? '').split(','))
        f.draws = f.draws.filter((d) => !drop.has(d.mesh) && !(drop.has('glass') && d.glass))
        if (drop.has('particles')) f.particles = []
        renderer.frame(f)
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    })
    return () => { alive = false; cancelAnimationFrame(raf); if (fit) window.removeEventListener('resize', fit); renderer.dispose() }
  }, [t])
  return <canvas ref={canvas} aria-label="poker engine" style={{ position: 'fixed', inset: 0, width: '100vw', height: '100vh', background: '#000' }} />
}

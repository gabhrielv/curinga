import { boom, chord, clink, fanfare, sweep, thump, tick } from '../audio/sfx'
import { burstGold, rainDrop } from '../design/effects'
import { CHIP_MIX, chipNode } from '../design/chipArt'
import { prefersReducedMotion } from '../design/motion'
import type { HandRank } from '../net/protocol'
import { fxLayer, type Timeline } from './effects'
import type { Rung } from './pokerDetect'

/*
 * The win ladder (DESIGN.md §6, "A escada"): every win plays the common tail (chips from the pot
 * to the balance, the amount, the count), and each rung adds a signature moment of its own. The
 * moments draw fixed-position elements over the table, removed when the timeline ends or is
 * cancelled, so a tap on "Pular" clears everything. Nothing here runs under reduced motion.
 */

const reduced = () => prefersReducedMotion()
const GOLD = ['#ffe08a', '#fff1b8', '#f3dd92']
const MINT = ['#3cffd0', '#eafff7', '#7a4dff']

export interface Point { x: number; y: number }

export const centerOf = (el: Element): Point & { w: number; h: number } => {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }
}

/** A fixed element over the page at viewport coordinates, removed after `ms` or on cancel. */
function fixed(tl: Timeline, className: string, at: Point, ms: number, html = ''): HTMLElement {
  const el = document.createElement('div')
  el.className = `reward-fx ${className}`
  el.setAttribute('aria-hidden', 'true')
  el.style.left = `${at.x}px`
  el.style.top = `${at.y}px`
  el.innerHTML = html
  fxLayer().appendChild(el)
  tl.at(ms, () => el.remove())
  tl.onCancel(() => el.remove())
  return el
}

export function sparks(tl: Timeline, at: Point, count: number, distance: number, colors = GOLD): void {
  for (let i = 0; i < count; i++) {
    const s = fixed(tl, 'reward-spark', at, 900)
    s.style.background = colors[i % colors.length]!
    const angle = (2 * Math.PI * i) / count + Math.random() * 0.4
    const d = distance * (0.55 + Math.random() * 0.45)
    s.animate?.([{ transform: 'rotate(45deg) scale(1.2)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * d}px, ${Math.sin(angle) * d}px) rotate(225deg) scale(.2)`, opacity: 0 }],
    { duration: 520 + Math.random() * 280, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' })
  }
}

export function ring(tl: Timeline, at: Point, scale: number, width = 3): void {
  const r = fixed(tl, 'reward-ring', at, 700)
  r.style.borderWidth = `${width}px`
  r.animate?.([{ transform: 'scale(.2)', opacity: 0.95 }, { transform: `scale(${scale})`, opacity: 0 }], { duration: 600, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' })
}

export function shakeEl(el: Element | null, px: number, ms: number): void {
  el?.animate?.([{ transform: 'none' }, { transform: `translate(${-px}px, ${px / 2}px)` }, { transform: `translate(${px * 0.8}px, ${-px * 0.6}px)` },
    { transform: `translate(${-px * 0.5}px, ${px * 0.3}px)` }, { transform: `translate(${px * 0.3}px, 0)` }, { transform: 'none' }], { duration: ms })
}

/** A full-screen warm flash. */
export function flashScreen(tl: Timeline, opacity: number): void {
  const f = fixed(tl, 'reward-screenflash', { x: 0, y: 0 }, 500)
  f.animate?.([{ opacity: 0 }, { opacity, offset: 0.25 }, { opacity: 0 }], { duration: 420, fill: 'forwards' })
}

/** The rarest wins dim the room around the table. */
export function vignette(tl: Timeline, ms: number): void {
  const v = fixed(tl, 'reward-vignette', { x: 0, y: 0 }, ms)
  v.animate?.([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }], { duration: ms, fill: 'forwards' })
}

export function rays(tl: Timeline, at: Point, ms: number): void {
  const r = fixed(tl, 'reward-rays', at, ms)
  r.animate?.([{ opacity: 0, transform: 'rotate(0)' }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.8 }, { opacity: 0, transform: 'rotate(80deg)' }], { duration: ms, fill: 'forwards' })
}

/** The art deco fan sweeping gold behind the board once. */
export function fanSweep(tl: Timeline, at: Point): void {
  sweep()
  const f = fixed(tl, 'reward-fan', at, 1400)
  f.animate?.([{ opacity: 0, transform: 'rotate(-40deg) scale(.85)' }, { opacity: 1, offset: 0.35 }, { opacity: 0, transform: 'rotate(28deg) scale(1.05)' }],
    { duration: 1300, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' })
}

/** A copy of a table card that can fly over the page; the original fades meanwhile. */
function lift(tl: Timeline, card: Element, ms: number): { el: HTMLElement; from: Point & { w: number; h: number } } {
  const from = centerOf(card)
  // The whole card (a TableCard keeps its faces' rule on its own element), drawn at its place. A copy
  // of the node, never parsed markup: CSP style-src 'self' would drop the inline styles of parsed HTML.
  const el = fixed(tl, 'reward-clone', from, ms)
  el.appendChild(card.cloneNode(true))
  el.style.width = `${from.w}px`
  el.style.height = `${from.h}px`
  el.style.marginLeft = `${-from.w / 2}px`
  el.style.marginTop = `${-from.h / 2}px`
  card.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' })
  tl.onCancel(() => card.getAnimations?.().forEach((a) => a.cancel()))
  tl.at(ms, () => card.getAnimations?.().forEach((a) => a.cancel()))
  return { el, from }
}

function fly(clone: ReturnType<typeof lift>, to: Point, scale: number, rotate: number, ms: number, arc = 60): void {
  const dx = to.x - clone.from.x, dy = to.y - clone.from.y
  clone.el.animate?.([{ transform: 'none' },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - arc}px) scale(${scale * 1.2}) rotate(${rotate * 1.6}deg)`, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(${rotate}deg)` }], { duration: ms, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'forwards' })
}

/** How far apart the hero cards land: pairs and trips, a straight's cascade, the fan's pivot (under the row) and radius. */
export interface Spacing { pair: number; cascade: number; fanDrop: number; fanRadius: number }
/** As approved for F2. */
const PHONE_SPACING: Spacing = { pair: 64, cascade: 50, fanDrop: 96, fanRadius: 112 }
/** Spec §6: pairs and trips 82 px apart, a cascade 70 px, the fan on a pivot 150 px under the row with its middle card on it. */
const DESK_SPACING: Spacing = { pair: 82, cascade: 70, fanDrop: 150, fanRadius: 150 }

/**
 * Where my win plays over the table (spec "Mesa de poker: espaço, movimento e vitórias", §6): on a
 * phone around the board, as approved for F2; on the desktop above it and 1.3 times larger: the
 * cards fly to a row 182 px over the board's top (y ≈ 230 of 900), the name stands 100 px under that
 * row (y ≈ 330), and the amount pops where the pot lies (y ≈ 548). Viewport pixels.
 */
export function ladderSpots(board: { left: number; right: number; top: number; bottom: number }, wide: boolean): { hero: Point; nameTop: number; valueTop: number; scale: number; spacing: Spacing } {
  const x = (board.left + board.right) / 2
  if (!wide) return { hero: { x, y: (board.top + board.bottom) / 2 }, nameTop: board.bottom + 10, valueTop: board.bottom + 74, scale: 1, spacing: PHONE_SPACING }
  return { hero: { x, y: board.top - 182 }, nameTop: board.top - 82, valueTop: board.bottom + 36, scale: 1.3, spacing: DESK_SPACING }
}

/** Rung 2: the five cards of my hand bump one by one with rising ticks; the others dim. */
export function scoreFive(tl: Timeline, best: Element[], others: Element[], start: number): number {
  tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
  tl.onCancel(() => others.forEach((el) => el.getAnimations?.().forEach((a) => a.cancel())))
  best.forEach((el, j) => tl.at(start + 250 + j * 150, () => {
    el.animate?.([{ transform: 'none' }, { transform: `translateY(-16px) scale(1.2) rotate(${j % 2 ? 5 : -5}deg)`, offset: 0.35 },
      { transform: 'translateY(-6px) scale(1.06)' }, { transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.3,1.6,.5,1)' })
    const at = centerOf(el)
    sparks(tl, { x: at.x, y: at.y - 18 }, 7, 42)
    tick(j, 5)
  }))
  return start + 250 + 5 * 150 + 80
}

/** Rung 3: the matching cards jump to the middle one at a time, each blow harder (pá, pá, PÁ). */
export function slams(tl: Timeline, cards: Element[], others: Element[], center: Point, stage: Element | null, start: number, ms: number, scale = 1, spacing = PHONE_SPACING): number {
  tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
  tl.onCancel(() => others.forEach((el) => el.getAnimations?.().forEach((a) => a.cancel())))
  const gap = spacing.pair, n = cards.length
  cards.forEach((card, i) => tl.at(start + 250 + i * 400, () => {
    const clone = lift(tl, card, ms - (start + 250 + i * 400))
    const to = { x: center.x + (i - (n - 1) / 2) * gap, y: center.y }
    fly(clone, to, (58 * scale) / clone.from.w, (i - (n - 1) / 2) * 4, 320)
    tl.at(320, () => {
      const big = i === n - 1
      ring(tl, to, big ? 3.6 : 1.8 + i * 0.4, big ? 5 : 3)
      sparks(tl, to, big ? 30 : 12 + i * 6, big ? 150 : 70 + i * 20)
      shakeEl(stage, [3, 5, 9, 9][Math.min(i, 3)]!, big ? 320 : 180)
      flashScreen(tl, big ? 0.4 : 0.12 + 0.08 * i)
      thump(big ? 1.6 : 1 + 0.2 * i)
      tick(i * 3, 9)
      if (big) chipFountain(tl, to, 22, 0)
    })
  }))
  return start + 250 + (n - 1) * 400 + 420
}

/** Rung 4: the five cards run to the middle in a cascade, and a giant suit (flush) lights behind. */
export function cascade(tl: Timeline, cards: Element[], others: Element[], center: Point, glyph: string | null, start: number, ms: number, scale = 1, spacing = PHONE_SPACING): number {
  tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
  tl.onCancel(() => others.forEach((el) => el.getAnimations?.().forEach((a) => a.cancel())))
  cards.forEach((card, i) => tl.at(start + 250 + i * 110, () => {
    const clone = lift(tl, card, ms - (start + 250 + i * 110))
    const to = { x: center.x + (i - 2) * spacing.cascade, y: center.y - (glyph ? 0 : (i - 2) * 6 * scale) } // a straight climbs like a staircase
    fly(clone, to, (50 * scale) / clone.from.w, (i - 2) * 3, 300, 40)
    tl.at(300, () => { ring(tl, to, 1.4, 2); sparks(tl, to, 8, 50); tick(i * 2, 9) })
  }))
  const done = start + 250 + 4 * 110 + 340
  tl.at(done - 150, () => fanSweep(tl, center))
  tl.at(done, () => {
    if (glyph) {
      const g = fixed(tl, 'reward-glyph', { x: center.x, y: center.y + 70 }, 1900, glyph)
      g.animate?.([{ transform: 'translate(-50%,-50%) scale(.2) rotate(-20deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1.15) rotate(4deg)', opacity: 1, offset: 0.35 },
        { transform: 'translate(-50%,-50%) scale(1)', opacity: 0.9, offset: 0.6 }, { transform: 'translate(-50%,-50%) scale(1.25)', opacity: 0 }], { duration: 1800, fill: 'forwards' })
    }
    thump(1.4)
    chipFountain(tl, center, 18, 0)
  })
  return done + 150
}

/**
 * Rungs 5 and 6: the five cards fly into a fan over the board, glowing; my own wild (`wild`, the
 * board card's code) sparks in mint as it lands. Another seat's wild is just a card of my hand here.
 */
export function cardFan(tl: Timeline, cards: Element[], others: Element[], center: Point, stage: Element | null, top: boolean, start: number, ms: number, scale = 1, spacing = PHONE_SPACING, wild: string | null = null): number {
  tl.at(start, () => others.forEach((el) => el.animate?.([{ opacity: 1 }, { opacity: 0.3 }], { duration: 300, fill: 'forwards' })))
  tl.onCancel(() => others.forEach((el) => el.getAnimations?.().forEach((a) => a.cancel())))
  const angles = [-30, -15, 0, 15, 30], radius = spacing.fanRadius, pivot = { x: center.x, y: center.y + spacing.fanDrop }
  cards.forEach((card, i) => tl.at(start + 250 + i * 90, () => {
    const clone = lift(tl, card, ms - (start + 250 + i * 90))
    const a = ((angles[i] ?? 0) * Math.PI) / 180
    const to = { x: pivot.x + Math.sin(a) * radius, y: pivot.y - Math.cos(a) * radius }
    fly(clone, to, (62 * scale) / clone.from.w, angles[i] ?? 0, 420, 70)
    tl.at(420, () => {
      tick(i * 2, 9)
      if (wild !== null && card.getAttribute('data-card') === wild) sparks(tl, to, 18, 80, MINT)
      clone.el.animate?.([{ filter: 'brightness(1.6) drop-shadow(0 0 10px rgba(255,200,80,.9))' }, { filter: 'brightness(1) drop-shadow(0 0 6px rgba(255,200,80,.6))' }],
        { duration: 700, fill: 'forwards' })
    })
  }))
  const landed = start + 250 + 4 * 90 + 420
  tl.at(landed - 200, () => fanSweep(tl, center))
  tl.at(landed, () => {
    ring(tl, center, 3.6, 5)
    sparks(tl, center, 34, 170)
    thump(1.8)
    shakeEl(stage, top ? 6 : 4, 260)
    chipFountain(tl, center, top ? 30 : 24, 0)
    if (top) rays(tl, center, 5200)
  })
  return landed + 220
}

export function chipFountain(tl: Timeline, at: Point, count: number, delay: number): void {
  for (let i = 0; i < count; i++) {
    tl.at(delay + i * 14, () => {
      const c = fixed(tl, 'reward-chip reward-chip-sm', at, 1800)
      c.appendChild(chipNode(CHIP_MIX[i % CHIP_MIX.length]!, 18, (i * 47) % 360))
      const vx = (Math.random() - 0.5) * 300, up = 110 + Math.random() * 130, fall = window.innerHeight - at.y + 40
      c.animate?.([{ transform: 'scale(.5)', opacity: 1 }, { transform: `translate(${vx * 0.45}px, ${-up}px) scale(1.2) scaleX(.3)`, offset: 0.35 },
        { transform: `translate(${vx * 0.75}px, ${-up * 0.6}px) scale(1.1)`, offset: 0.55 }, { transform: `translate(${vx}px, ${fall}px) scaleX(.4)`, opacity: 0.9 }],
      { duration: 1200 + Math.random() * 500, easing: 'cubic-bezier(.3,.5,.6,1)', fill: 'forwards' })
      if (i % 4 === 0) clink()
    })
  }
}

export function coinRain(tl: Timeline, count: number, delay: number): void {
  for (let i = 0; i < count; i++) {
    tl.at(delay + Math.random() * 900, () => {
      const c = fixed(tl, 'reward-chip reward-chip-sm', { x: 20 + Math.random() * (window.innerWidth - 40), y: -24 }, 2000)
      c.appendChild(chipNode(CHIP_MIX[i % CHIP_MIX.length]!, 18, (i * 47) % 360))
      c.animate?.([{ transform: 'none' }, { transform: `translateY(${window.innerHeight * 0.5}px) scaleX(.2)`, offset: 0.5 }, { transform: `translateY(${window.innerHeight + 40}px)` }],
        { duration: 1100 + Math.random() * 700, easing: 'cubic-bezier(.5,0,.8,.6)', fill: 'forwards' })
      if (i % 5 === 0) clink()
    })
  }
}

export function firework(tl: Timeline, at: Point, count: number, delay: number): void {
  tl.at(delay, () => {
    const start = { x: at.x, y: window.innerHeight - 10 }
    const rocket = fixed(tl, 'reward-spark', start, 420)
    rocket.style.background = '#fff1b8'
    rocket.animate?.([{ transform: 'rotate(45deg)' }, { transform: `translateY(${at.y - start.y}px) rotate(45deg) scale(.7)` }], { duration: 380, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'forwards' })
  })
  tl.at(delay + 380, () => {
    boom()
    ring(tl, at, 2.2, 2)
    for (let i = 0; i < count; i++) {
      const p = fixed(tl, 'reward-spark', at, 1500)
      p.style.background = ['#ffe08a', '#fff6d8', '#ffc95c', '#f3dd92'][i % 4]!
      const a = (2 * Math.PI * i) / count, d = 60 + Math.random() * 40
      p.animate?.([{ transform: 'rotate(45deg) scale(1.3)', opacity: 1 }, { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d}px) rotate(45deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${Math.cos(a) * d * 1.1}px, ${Math.sin(a) * d + 50}px) rotate(45deg) scale(.3)`, opacity: 0 }],
      { duration: 1100 + Math.random() * 300, easing: 'cubic-bezier(.1,.7,.4,1)', fill: 'forwards' })
    }
  })
}

/** The largest font size up to `size` that keeps `text` on one line across `host` (Limelight is wide). */
function fit(host: Element, text: string, size: number, padding = 0): number {
  const width = host.getBoundingClientRect().width - padding
  return width > 0 ? Math.min(size, Math.floor((width * 0.92) / (Math.max(1, text.length) * 0.62))) : size
}

/** A word that stays until the staging ends. */
function word(tl: Timeline, host: Element, className: string, text: string, size: number, ms: number): HTMLElement {
  const el = document.createElement('div')
  el.className = className
  el.setAttribute('aria-hidden', 'true')
  if (size > 0) el.style.fontSize = `${size}px`
  el.textContent = text
  host.appendChild(el)
  tl.at(ms, () => el.remove())
  tl.onCancel(() => el.remove())
  return el
}

/** Rungs 2 and 3: the hand's name stamps down with a thump. */
export function stampName(tl: Timeline, host: Element, text: string, size: number, rung: Rung, ms: number): void {
  const el = word(tl, host, 'reward-pop reward-stay', text, fit(host, text, size), ms)
  el.animate?.([{ transform: 'scale(2.8)', opacity: 0 }, { transform: 'scale(.9)', opacity: 1, offset: 0.6 }, { transform: 'scale(1)', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' })
  tl.at(170, () => {
    thump()
    const at = centerOf(el)
    if (rung >= 3) { sparks(tl, at, 20, 120); ring(tl, at, 2.6) }
  })
}

/** Rung 4: the name enters letter by letter, with a chord. */
export function letterName(tl: Timeline, host: Element, text: string, size: number, stage: Element | null, ms: number): number {
  const el = word(tl, host, 'reward-pop reward-stay', '', fit(host, text, size), ms)
  chord()
  ;[...text].forEach((ch, k) => {
    const s = document.createElement('span')
    s.className = 'reward-letter'
    s.textContent = ch === ' ' ? ' ' : ch
    el.appendChild(s)
    s.animate?.([{ transform: `translateY(-70px) rotate(${(k % 2 ? 1 : -1) * 16}deg) scale(1.7)`, opacity: 0 },
      { transform: 'translateY(6px) scale(.94)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }], { duration: 320, delay: k * 70, easing: 'cubic-bezier(.3,.9,.4,1)', fill: 'both' })
  })
  const done = text.length * 70 + 200
  tl.at(done, () => { const at = centerOf(el); sparks(tl, at, 24, 130); ring(tl, at, 2.8); shakeEl(stage, 3, 220) })
  return done + 220
}

/** Rungs 5 and 6: the name unrolls on a gold-leaf ribbon with a shine and a fanfare; the top rung slams each letter. */
export function ribbonName(tl: Timeline, host: Element, text: string, slam: boolean, stage: Element | null, ms: number): number {
  const rib = word(tl, host, 'reward-ribbon', '', fit(host, text, 36, 80), ms)
  rib.innerHTML = '<span class="reward-ribbon-text"></span><span class="reward-ribbon-shine"></span>'
  const txt = rib.firstElementChild as HTMLElement
  rib.animate?.([{ transform: 'translateX(-50%) scaleX(0) scaleY(.6)' }, { transform: 'translateX(-50%) scaleX(1.08) scaleY(1.1)', offset: 0.65 }, { transform: 'translateX(-50%)' }],
    { duration: 460, easing: 'cubic-bezier(.3,.8,.4,1)', fill: 'both' })
  fanfare()
  if (slam) {
    ;[...text].forEach((ch, k) => {
      const s = document.createElement('span')
      s.className = 'reward-letter'
      s.textContent = ch === ' ' ? ' ' : ch
      txt.appendChild(s)
      s.animate?.([{ transform: 'translateY(-60px) scale(1.8)', opacity: 0 }, { transform: 'translateY(4px) scale(.95)', opacity: 1, offset: 0.7 }, { transform: 'none', opacity: 1 }],
        { duration: 300, delay: 380 + k * 140, easing: 'cubic-bezier(.3,.9,.4,1)', fill: 'both' })
      tl.at(380 + k * 140 + 220, () => { shakeEl(stage, 4, 150); thump(1.2) })
    })
  } else {
    txt.textContent = text
    txt.animate?.([{ transform: 'scale(1.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, delay: 260, easing: 'cubic-bezier(.3,.9,.4,1)', fill: 'both' })
  }
  rib.lastElementChild?.animate?.([{ transform: 'translateX(-120px) skewX(-20deg)' }, { transform: 'translateX(400px) skewX(-20deg)' }],
    { duration: 700, delay: slam ? 380 + text.length * 140 : 600, easing: 'ease-in-out', fill: 'both' })
  tl.at(300, () => { const at = centerOf(rib); sparks(tl, at, 30, 150); ring(tl, at, 3.4, 4) })
  return slam ? 380 + text.length * 140 + 300 : 700
}

/** The amount won: it jumps in with sparks and a gold ring, then stays. */
export function valuePop(tl: Timeline, host: Element, text: string, rung: Rung, ms: number): void {
  const size = [0, 44, 44, 50, 52, 58, 66][rung]!
  const el = word(tl, host, 'reward-pop reward-stay', text, size, ms)
  el.animate?.([{ transform: 'scale(0) rotate(-8deg)', opacity: 0 }, { transform: 'scale(1.5) rotate(4deg)', opacity: 1, offset: 0.25 },
    { transform: 'scale(.9) rotate(-2deg)', offset: 0.42 }, { transform: 'scale(1.06) rotate(1deg)', offset: 0.6 }, { transform: 'none', opacity: 1 }],
  { duration: 900, easing: 'ease-out', fill: 'both' })
  tl.at(190, () => { const at = centerOf(el); sparks(tl, at, 12 + rung * 3, 70 + rung * 14); ring(tl, at, 1.7 + rung * 0.15) })
}

/** "Dobrou!" or "Eliminou Bia": stamped at the end, on a gold pill. */
export function bannerPop(tl: Timeline, host: Element, text: string, stage: Element | null, ms: number): void {
  const el = word(tl, host, 'reward-banner', text, 0, ms)
  el.animate?.([{ opacity: 0, transform: 'translateX(-50%) scale(2.2) rotate(-6deg)' }, { opacity: 1, transform: 'translateX(-50%) scale(.94) rotate(1deg)', offset: 0.6 },
    { opacity: 1, transform: 'translateX(-50%)' }], { duration: 340, fill: 'both' })
  tl.at(200, () => { shakeEl(stage, 4, 200); thump(); sparks(tl, centerOf(el), 20, 100) })
}

/** Per rung: chips flying to the balance, the count's length and its intensity (1 to 3). */
export const CHIPS: Record<Rung, number> = { 0: 0, 1: 8, 2: 8, 3: 12, 4: 14, 5: 16, 6: 22 }
export const COUNT_MS: Record<Rung, number> = { 0: 520, 1: 800, 2: 800, 3: 950, 4: 1100, 5: 1350, 6: 1900 }
export const INTENSITY: Record<Rung, number> = { 0: 0, 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3 }
export const NAME_SIZE: Record<Rung, number> = { 0: 0, 1: 0, 2: 44, 3: 52, 4: 50, 5: 44, 6: 44 }

/** Which signature a hand plays: the rung decides the size, the hand decides the shape. */
export function heroFor(rank: HandRank | null): 'none' | 'score' | 'slams' | 'cascade' | 'fan' {
  switch (rank) {
    case null: return 'none'
    case 'high_card': case 'pair': return 'score'
    case 'two_pair': case 'three_of_a_kind': return 'slams'
    case 'straight': case 'flush': return 'cascade'
    default: return 'fan'
  }
}

/** Fireworks, the coin rain and confetti for rungs 5 and 6, around `at`. */
export function celebrate(tl: Timeline, rung: Rung, at: number): void {
  if (reduced() || rung < 5) return
  const w = window.innerWidth, h = window.innerHeight
  const spots = rung >= 6 ? [[0.22, 0.3], [0.78, 0.24], [0.5, 0.16], [0.3, 0.55], [0.72, 0.5]] : [[0.22, 0.3], [0.78, 0.24], [0.5, 0.16]]
  spots.forEach(([x, y], k) => firework(tl, { x: w * x!, y: h * y! }, rung >= 6 ? 36 : 30, at + k * 320))
  coinRain(tl, rung >= 6 ? 40 : 28, at + 300)
  if (rung >= 6) for (let k = 0; k < 30; k++) tl.at(at + 400 + k * 50, rainDrop)
}

/** Confetti from the balance at the end of the count (rung 3 and up). */
export function confetti(tl: Timeline, rung: Rung, from: Element | null, at: number): void {
  if (reduced() || rung < 3) return
  tl.at(at, () => {
    const r = from?.getBoundingClientRect()
    const origin = r && window.innerWidth > 0 ? { x: (r.left + r.width / 2) / window.innerWidth, y: r.top / window.innerHeight } : { x: 0.5, y: 0.7 }
    burstGold(rung >= 5 ? 3 : rung === 4 ? 2 : 1, origin)
  })
}

/** "All-in" stamped over a point of the page (my all-in, over the table). */
export function stampOver(tl: Timeline, at: Point, text: string, size: number, ms: number): void {
  const el = fixed(tl, 'reward-allin-stamp', at, ms, '')
  el.textContent = text
  el.dataset.reward = 'allin-stamp'
  el.style.fontSize = `${size}px`
  el.animate?.([{ transform: 'translate(-50%,-50%) scale(3) rotate(-6deg)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(.88) rotate(1deg)', opacity: 1, offset: 0.35 },
    { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.5 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.8 },
    { transform: 'translate(-50%,-50%) scale(.7) translateY(-20px)', opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.3,.8,.4,1)', fill: 'forwards' })
}

/** "All-in" stamped just above an opponent's plate, in the clipping layer like every other effect. */
export function stampOn(tl: Timeline, plate: Element, text: string, ms: number): void {
  const r = plate.getBoundingClientRect()
  stampOver(tl, { x: r.left + r.width / 2, y: r.top - 14 }, text, 30, ms)
}

/** The gold rim of the oval flares once (my all-in). */
export function rimFlare(oval: Element | null): void {
  const rest = '0 0 0 0 rgb(255 224 138 / 0), inset 0 0 0 5px #0a3524, inset 0 0 0 6px rgb(212 175 55 / .35), 0 18px 30px -18px #000'
  const lit = '0 0 0 4px #ffe08a, inset 0 0 0 5px #0a3524, inset 0 0 0 6px rgb(255 224 138 / .9), 0 0 50px 10px rgb(255 190 60 / .65)'
  oval?.animate?.([{ boxShadow: rest }, { boxShadow: lit, offset: 0.2 }, { boxShadow: rest }], { duration: 1100 })
}

/** The run-out's heartbeat: two low beats per period, the table breathing with them. */
export function heartbeat(tl: Timeline, oval: Element | null, from: number, until: number, period: (at: number) => number): void {
  for (let at = from; at < until; at += period(at)) {
    tl.at(at, () => {
      thump(0.9)
      oval?.animate?.([{ transform: 'none' }, { transform: 'scale(1.012)' }, { transform: 'none' }], { duration: 300 })
    })
    tl.at(at + 170, () => thump(0.6))
  }
}

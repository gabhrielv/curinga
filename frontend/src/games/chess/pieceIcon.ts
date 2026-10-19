/** A baked piece drawn flat into a 2D canvas (the promotion sheet): the sprite's normals lit by one
 * fixed lamp, crystal or obsidian with the gold collars, without a second WebGL context. */

import type { Sprite } from './render/Renderer'

const L = (() => { const v = [-0.45, 0.6, 0.66]; const n = Math.hypot(v[0]!, v[1]!, v[2]!); return v.map((x) => x / n) as [number, number, number] })()

export function drawPieceIcon(canvas: HTMLCanvasElement, spr: Sprite, color: 'w' | 'b'): void {
  const g = canvas.getContext('2d')
  if (!g) return
  canvas.width = spr.w; canvas.height = spr.h
  const img = g.createImageData(spr.w, spr.h)
  const out = img.data
  for (let i = 0; i < spr.w * spr.h; i++) {
    const o = i * 4
    const a = spr.t0[o + 3]! / 255
    if (a <= 0) continue
    const nx = spr.t0[o]! / 127.5 - 1, ny = spr.t0[o + 1]! / 127.5 - 1, nz = spr.t0[o + 2]! / 127.5 - 1
    const gold = spr.t1[o + 1]! / 255, ao = 0.55 + 0.45 * (spr.t1[o + 2]! / 255)
    const diff = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2])
    // the lamp's highlight (view straight on: half vector between the light and the eye)
    const hx = L[0], hy = L[1], hz = L[2] + 1, hl = Math.hypot(hx, hy, hz)
    const spec = Math.pow(Math.max(0, (nx * hx + ny * hy + nz * hz) / hl), 40)
    const rim = Math.pow(1 - Math.max(0, nz), 2)
    let r: number, gg: number, b: number
    if (gold > 0.5) {
      r = 0.85 * (0.35 + 0.8 * diff) + spec; gg = 0.66 * (0.35 + 0.8 * diff) + spec * 0.9; b = 0.30 * (0.35 + 0.8 * diff) + spec * 0.6
    } else if (color === 'w') { // milky crystal, a cool rim
      const k = 0.55 + 0.45 * diff
      r = 0.86 * k + rim * 0.25 + spec * 0.8; gg = 0.89 * k + rim * 0.28 + spec * 0.8; b = 0.94 * k + rim * 0.32 + spec * 0.8
    } else { // obsidian: black glass that mirrors the lamp
      const k = 0.06 + 0.10 * diff
      r = k + rim * 0.10 + spec * 0.9; gg = k + rim * 0.10 + spec * 0.85; b = k * 1.1 + rim * 0.12 + spec * 0.8
    }
    out[o] = Math.min(255, r * ao * 255); out[o + 1] = Math.min(255, gg * ao * 255); out[o + 2] = Math.min(255, b * ao * 255); out[o + 3] = a * 255
  }
  g.putImageData(img, 0, 0)
}

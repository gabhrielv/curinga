/** The tables' painted art, from the approved `poker-motor` and `21-motor` mockups: the deck (faces with
 * art deco court figures, classic or with a casino deck's jumbo index, the joker, the backs, the game's
 * chaos cards) in one atlas, the clay chips, the dealer and blind discs and the 21's brass token in another, the tiling detail of the felt and the leather, the name plates
 * and medallions, and the signed distance field of a word for the brass letters. Painted once, in
 * 2D canvases; the renderer uploads them. */

import { baseId, isUpgraded } from '../cardId'
import { clamp, mulberry32, TAU } from './math'

type Ctx = CanvasRenderingContext2D
type Suit = 's' | 'h' | 'd' | 'c'
/** The figures a chaos card's face can carry. */
export type ChaosFigure = 'spy' | 'wild' | 'inv' | 'three' | 'moving' | 'cursed' | 'drunk' | 'insure'
  | 'coupe' | 'flag' | 'blade' | 'mirror' | 'fan' | 'jester'
  | 'swap' | 'burn' | 'gag' | 'xray' | 'net' | 'step'
/** The deck's faces: the poker's small index and centred art, or the 21's jumbo index (the rank and suit
 * large in two corners, so a card read small or half hidden still reads at a glance). */
export type CardStyle = 'classic' | 'jumbo'

/** One card cell of the atlas, in px, and the atlas's grid. A game may ask for a wider grid
 * (`paintArt`'s `cols`); the poker's stays 8 x 8. */
export const ATLAS = { cw: 320, ch: 448, cols: 8, rows: 8 } as const
const CW = ATLAS.cw, CH = ATLAS.ch
const IVORY = '#fbf7ec', GOLD = '#c9a23c', GOLD_L = '#e7c96a', RED = '#b3142a', INK = '#15151a', GREEN = '#14583c', BORD = '#6b1020'
const MINT = '#3cffd0', UV = '#5200ff', CHAOS = '#12063a'
const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']
const SUITS: Suit[] = ['s', 'h', 'd', 'c']
const DISP = "'Limelight', 'Josefin Sans', Georgia, serif", BODY = "'Josefin Sans', 'Trebuchet MS', sans-serif"
const red = (s: Suit) => s === 'h' || s === 'd'

/** One of a game's chaos cards: its server id, the figure on its face, and what the face says (from
 * i18n): its name and two short lines. A game's cards take the atlas cells from CHAOS_CELL on, in
 * the game's order. */
export interface ChaosFace {
  id: string
  figure: ChaosFigure
  name: string
  desc: [string, string]
  /** What it says instead once a run improved it ("+"). */
  up: [string, string]
}
const CHAOS_CELL = 55
/** The most chaos faces a game paints (cells 55 to 64). */
export const MAX_CHAOS = 10
/** The 21's joker (Curinga) of value 1 to 11, in cells 65 to 75 of a 12-wide atlas painted with
 * `jokers`. */
export const JOKER_CELL = CHAOS_CELL + MAX_CHAOS
export const jokerCell = (v: number): number => JOKER_CELL + Math.max(1, Math.min(11, Math.round(v))) - 1
/** A run's improved cards ("+"), painted with `plus`: their own back, then their faces in the game's
 * order (cells 76 to 86, so an atlas at least 11 cells across). */
const PLUS_CELL = JOKER_CELL + 11

const RANK_OF: Record<string, number> = Object.fromEntries('23456789TJQKA'.split('').map((r, i) => [r, i]))
const SUIT_OF: Record<string, number> = { S: 0, H: 1, D: 2, C: 3 }

/** The atlas cell of a card code ("AS", "TH"), of "joker", "back", "chaosBack", or of one of the
 * game's chaos card ids (`chaos`, in the order the game gave them to `paintArt`); improved, "chaosBack+"
 * and "game.card+". */
export function cardCell(code: string, chaos: readonly string[] = []): number {
  if (code === 'back') return 52
  if (code === 'joker') return 53
  if (code === 'chaosBack') return 54
  if (code === 'chaosBack+') return PLUS_CELL
  const k = chaos.indexOf(baseId(code))
  if (k >= 0) return isUpgraded(code) ? PLUS_CELL + 1 + k : CHAOS_CELL + k
  const rank = RANK_OF[code[0] ?? '']
  const suit = SUIT_OF[code[1] ?? '']
  if (code.length !== 2 || rank === undefined || suit === undefined) throw new Error(`no card ${code}`)
  return rank * 4 + suit
}

export async function loadFonts(): Promise<void> {
  try {
    await Promise.all([document.fonts.load('400 60px Limelight'), document.fonts.load('700 60px "Josefin Sans"'), document.fonts.load('600 60px "Josefin Sans"')])
  } catch {
    // the stack falls back to the next family
  }
}

/** A chaos card on a canvas of its own, whatever its size: its face, or the back of all of them;
 * `plus`: improved by a run. */
export function paintChaos(ctx: Ctx, face: ChaosFace | null, readable: boolean, plus = false): void {
  ctx.save()
  ctx.scale(ctx.canvas.width / CW, ctx.canvas.height / CH)
  if (face) chaosFace(ctx, face.figure, face, readable, plus)
  else if (plus) chaosBackPlus(ctx)
  else chaosBack(ctx)
  ctx.restore()
}

/* ---------- suits as paths, centred on (0, 0), about 1 unit tall ---------- */
export function suitPath(ctx: Ctx, s: Suit): void {
  ctx.beginPath()
  if (s === 'h') {
    ctx.moveTo(0, 0.42)
    ctx.bezierCurveTo(-0.08, 0.30, -0.52, 0.06, -0.48, -0.20)
    ctx.bezierCurveTo(-0.45, -0.46, -0.10, -0.52, 0, -0.24)
    ctx.bezierCurveTo(0.10, -0.52, 0.45, -0.46, 0.48, -0.20)
    ctx.bezierCurveTo(0.52, 0.06, 0.08, 0.30, 0, 0.42)
  } else if (s === 'd') {
    ctx.moveTo(0, -0.5); ctx.quadraticCurveTo(0.16, -0.18, 0.38, 0); ctx.quadraticCurveTo(0.16, 0.18, 0, 0.5)
    ctx.quadraticCurveTo(-0.16, 0.18, -0.38, 0); ctx.quadraticCurveTo(-0.16, -0.18, 0, -0.5)
  } else if (s === 's') {
    ctx.moveTo(0, -0.5)
    ctx.bezierCurveTo(-0.08, -0.34, -0.50, -0.10, -0.47, 0.13)
    ctx.bezierCurveTo(-0.44, 0.36, -0.14, 0.40, -0.05, 0.22)
    ctx.quadraticCurveTo(-0.08, 0.40, -0.20, 0.50); ctx.lineTo(0.20, 0.50); ctx.quadraticCurveTo(0.08, 0.40, 0.05, 0.22)
    ctx.bezierCurveTo(0.14, 0.40, 0.44, 0.36, 0.47, 0.13)
    ctx.bezierCurveTo(0.50, -0.10, 0.08, -0.34, 0, -0.5)
  } else {
    const lobe = (cx: number, cy: number) => { ctx.moveTo(cx + 0.205, cy); ctx.arc(cx, cy, 0.205, 0, Math.PI * 2) }
    lobe(0, -0.25); lobe(-0.25, 0.08); lobe(0.25, 0.08)
    ctx.moveTo(-0.07, 0.05); ctx.lineTo(0.07, 0.05); ctx.quadraticCurveTo(0.07, 0.38, 0.21, 0.5); ctx.lineTo(-0.21, 0.5); ctx.quadraticCurveTo(-0.07, 0.38, -0.07, 0.05)
  }
}
function pip(ctx: Ctx, s: Suit, x: number, y: number, size: number, color: string): void {
  ctx.save(); ctx.translate(x, y); ctx.scale(size, size); suitPath(ctx, s); ctx.fillStyle = color; ctx.fill('nonzero'); ctx.restore()
}
function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
}

/* ---------- the art deco court figures (top half; the card mirrors it below) ---------- */
function court(ctx: Ctx, rank: string, s: Suit, w: number, h: number): void {
  // w, h: the half panel in px; y = 0 at the top, y = h at the card's middle line
  const P = red(s) ? RED : INK, P2 = red(s) ? INK : GREEN, skin = '#f3e6cc', line = INK;
  const X = (u: number) => w / 2 + u * w, Y = (v: number) => v * h;
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  // sunburst behind the head
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  ctx.strokeStyle = 'rgba(201,162,60,.38)'; ctx.lineWidth = 1.4;
  for (let i = 0; i < 26; i++) { const a = Math.PI + i / 25 * Math.PI; ctx.beginPath(); ctx.moveTo(X(0), Y(0.46)); ctx.lineTo(X(0) + Math.cos(a) * w, Y(0.46) + Math.sin(a) * w); ctx.stroke(); }
  ctx.restore();
  const stroke = (lw = 2) => { ctx.lineWidth = lw; ctx.strokeStyle = line; ctx.stroke(); };
  // shoulders and robe: straight sides, so the two halves meet as one tall figure
  const robe = () => {
    ctx.beginPath();
    ctx.moveTo(X(-0.46), Y(1.0)); ctx.lineTo(X(-0.46), Y(0.80));
    ctx.bezierCurveTo(X(-0.45), Y(0.70), X(-0.30), Y(0.655), X(-0.14), Y(0.645));
    ctx.lineTo(X(0), Y(0.70)); ctx.lineTo(X(0.14), Y(0.645));
    ctx.bezierCurveTo(X(0.30), Y(0.655), X(0.45), Y(0.70), X(0.46), Y(0.80));
    ctx.lineTo(X(0.46), Y(1.0));
  };
  robe(); ctx.closePath(); ctx.fillStyle = P; ctx.fill();
  ctx.save(); ctx.clip();
  // three broad chevrons of gold, each with an ivory hairline
  for (let k = 0; k < 3; k++) {
    const y = 0.80 + k * 0.10;
    ctx.beginPath(); ctx.moveTo(X(-0.5), Y(y - 0.10)); ctx.lineTo(X(0), Y(y + 0.03)); ctx.lineTo(X(0.5), Y(y - 0.10));
    ctx.lineTo(X(0.5), Y(y - 0.065)); ctx.lineTo(X(0), Y(y + 0.065)); ctx.lineTo(X(-0.5), Y(y - 0.065)); ctx.closePath();
    ctx.fillStyle = GOLD_L; ctx.fill();
    ctx.beginPath(); ctx.moveTo(X(-0.5), Y(y - 0.05)); ctx.lineTo(X(0), Y(y + 0.08)); ctx.lineTo(X(0.5), Y(y - 0.05));
    ctx.strokeStyle = IVORY; ctx.lineWidth = 1.2; ctx.stroke();
  }
  // a sash in the second colour
  ctx.fillStyle = P2; ctx.beginPath(); ctx.moveTo(X(-0.40), Y(0.70)); ctx.lineTo(X(-0.28), Y(0.665)); ctx.lineTo(X(0.30), Y(1.0)); ctx.lineTo(X(0.14), Y(1.0)); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = GOLD; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.restore();
  robe(); stroke(2.2);
  // collar: an ivory V edged in gold
  ctx.beginPath(); ctx.moveTo(X(-0.15), Y(0.645)); ctx.lineTo(X(0), Y(0.84)); ctx.lineTo(X(0.15), Y(0.645)); ctx.lineTo(X(0.07), Y(0.64)); ctx.lineTo(X(0), Y(0.72)); ctx.lineTo(X(-0.07), Y(0.64)); ctx.closePath();
  ctx.fillStyle = IVORY; ctx.fill(); ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.stroke();
  // neck
  ctx.fillStyle = skin; ctx.fillRect(X(-0.045), Y(0.55), w * 0.09, h * 0.12);
  ctx.beginPath(); ctx.moveTo(X(-0.045), Y(0.55)); ctx.lineTo(X(-0.045), Y(0.66)); ctx.moveTo(X(0.045), Y(0.55)); ctx.lineTo(X(0.045), Y(0.66)); stroke(1.6);

  // hair behind the face
  if (rank === 'Q') {
    ctx.beginPath(); ctx.moveTo(X(-0.16), Y(0.56)); ctx.bezierCurveTo(X(-0.23), Y(0.42), X(-0.20), Y(0.22), X(0), Y(0.22));
    ctx.bezierCurveTo(X(0.20), Y(0.22), X(0.23), Y(0.42), X(0.16), Y(0.56)); ctx.quadraticCurveTo(X(0.10), Y(0.50), X(0.11), Y(0.40));
    ctx.lineTo(X(-0.11), Y(0.40)); ctx.quadraticCurveTo(X(-0.10), Y(0.50), X(-0.16), Y(0.56)); ctx.closePath();
    ctx.fillStyle = INK; ctx.fill();
  } else if (rank === 'J') {
    ctx.beginPath(); ctx.moveTo(X(-0.15), Y(0.50)); ctx.bezierCurveTo(X(-0.19), Y(0.36), X(-0.14), Y(0.28), X(0), Y(0.28));
    ctx.bezierCurveTo(X(0.14), Y(0.28), X(0.19), Y(0.36), X(0.15), Y(0.50)); ctx.lineTo(X(0.10), Y(0.44)); ctx.lineTo(X(-0.10), Y(0.44)); ctx.closePath();
    ctx.fillStyle = '#3a2116'; ctx.fill();
  }
  // the face
  ctx.beginPath(); ctx.ellipse(X(0), Y(0.43), w * 0.118, h * 0.15, 0, 0, Math.PI * 2); ctx.fillStyle = skin; ctx.fill(); stroke(2);
  // features: lowered lids, fine brows, a nose line, small lips
  ctx.lineWidth = 1.8; ctx.strokeStyle = line;
  for (const sx of [-1, 1]) {
    ctx.beginPath(); ctx.moveTo(X(sx * 0.018), Y(0.425)); ctx.quadraticCurveTo(X(sx * 0.045), Y(0.445), X(sx * 0.072), Y(0.422)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(sx * 0.016), Y(0.392)); ctx.quadraticCurveTo(X(sx * 0.048), Y(0.372), X(sx * 0.078), Y(0.39)); ctx.lineWidth = 1.3; ctx.stroke(); ctx.lineWidth = 1.8;
  }
  ctx.beginPath(); ctx.moveTo(X(0.008), Y(0.43)); ctx.lineTo(X(-0.004), Y(0.49)); ctx.lineTo(X(0.016), Y(0.495)); ctx.lineWidth = 1.4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(X(-0.028), Y(0.528)); ctx.quadraticCurveTo(X(0), Y(0.515), X(0.028), Y(0.528)); ctx.quadraticCurveTo(X(0), Y(0.548), X(-0.028), Y(0.528));
  ctx.fillStyle = RED; ctx.fill();
  // rank pieces
  if (rank === 'K') {
    // a stepped beard
    ctx.beginPath(); ctx.moveTo(X(-0.105), Y(0.45)); ctx.lineTo(X(-0.10), Y(0.53)); ctx.lineTo(X(-0.07), Y(0.53)); ctx.lineTo(X(-0.07), Y(0.58)); ctx.lineTo(X(-0.035), Y(0.58));
    ctx.lineTo(X(-0.035), Y(0.62)); ctx.lineTo(X(0.035), Y(0.62)); ctx.lineTo(X(0.035), Y(0.58)); ctx.lineTo(X(0.07), Y(0.58)); ctx.lineTo(X(0.07), Y(0.53)); ctx.lineTo(X(0.10), Y(0.53)); ctx.lineTo(X(0.105), Y(0.45));
    ctx.quadraticCurveTo(X(0.06), Y(0.52), X(0), Y(0.515)); ctx.quadraticCurveTo(X(-0.06), Y(0.52), X(-0.105), Y(0.45)); ctx.closePath();
    ctx.fillStyle = '#3a2116'; ctx.fill();
    ctx.strokeStyle = GOLD; ctx.lineWidth = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(-0.045), Y(0.505)); ctx.quadraticCurveTo(X(0), Y(0.49), X(0.045), Y(0.505)); ctx.lineWidth = 3; ctx.strokeStyle = '#3a2116'; ctx.stroke();
    // a ziggurat crown
    const steps: [number, number, number][] = [[0.15, 0.30, 0.25], [0.11, 0.25, 0.20], [0.07, 0.20, 0.15], [0.03, 0.15, 0.115]];
    for (const [hw, y0, y1] of steps) { ctx.beginPath(); ctx.rect(X(-hw), Y(y1), w * hw * 2, Y(y0) - Y(y1)); ctx.fillStyle = GOLD_L; ctx.fill(); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1.5; ctx.stroke(); }
    for (const [jx, col] of [[-0.09, BORD], [0, GREEN], [0.09, BORD]] as [number, string][]) { ctx.beginPath(); ctx.arc(X(jx), Y(0.277), w * 0.016, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); }
    pip(ctx, s, X(0), Y(0.085), w * 0.075, red(s) ? RED : INK);
    // the sceptre
    ctx.fillStyle = GOLD_L; ctx.fillRect(X(0.31) - 3, Y(0.22), 6, Y(0.96) - Y(0.22)); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1; ctx.strokeRect(X(0.31) - 3, Y(0.22), 6, Y(0.96) - Y(0.22));
    for (const y of [0.30, 0.55, 0.88]) { ctx.fillStyle = GOLD; ctx.fillRect(X(0.31) - 6, Y(y), 12, 5); }
    pip(ctx, s, X(0.31), Y(0.17), w * 0.09, red(s) ? RED : INK);
    ctx.beginPath(); ctx.ellipse(X(0.31), Y(0.78), w * 0.04, h * 0.035, 0, 0, Math.PI * 2); ctx.fillStyle = skin; ctx.fill(); stroke(1.6);
  } else if (rank === 'Q') {
    // a fan tiara
    ctx.save(); ctx.translate(X(0), Y(0.30));
    for (let i = 0; i <= 8; i++) { const a = Math.PI + 0.12 + i / 8 * (Math.PI - 0.24);
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a - 0.09) * w * 0.17, Math.sin(a - 0.09) * w * 0.17); ctx.lineTo(Math.cos(a + 0.09) * w * 0.17, Math.sin(a + 0.09) * w * 0.17); ctx.closePath();
      ctx.fillStyle = i % 2 ? GOLD_L : GOLD; ctx.fill(); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1; ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, w * 0.035, 0, Math.PI * 2); ctx.fillStyle = red(s) ? RED : GREEN; ctx.fill();
    ctx.restore();
    for (const sx of [-1, 1]) { ctx.beginPath(); ctx.arc(X(sx * 0.11), Y(0.50), w * 0.012, 0, Math.PI * 2); ctx.fillStyle = GOLD; ctx.fill(); ctx.beginPath(); ctx.moveTo(X(sx * 0.11), Y(0.51)); ctx.lineTo(X(sx * 0.11), Y(0.55)); ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.stroke(); }
    // the folding fan in her hand
    ctx.save(); ctx.translate(X(-0.30), Y(0.84));
    for (let i = 0; i <= 10; i++) { const a = -Math.PI * 0.92 + i / 10 * Math.PI * 0.84;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a - 0.05) * w * 0.20, Math.sin(a - 0.05) * w * 0.20); ctx.lineTo(Math.cos(a + 0.05) * w * 0.20, Math.sin(a + 0.05) * w * 0.20); ctx.closePath();
      ctx.fillStyle = i % 2 ? P : IVORY; ctx.fill(); ctx.strokeStyle = GOLD; ctx.lineWidth = 1; ctx.stroke(); }
    ctx.beginPath(); ctx.ellipse(0, 0, w * 0.04, h * 0.035, 0, 0, Math.PI * 2); ctx.fillStyle = skin; ctx.fill(); stroke(1.6);
    ctx.restore();
    pip(ctx, s, X(0.30), Y(0.16), w * 0.09, red(s) ? RED : INK);
  } else {
    // a cloche cap with a gold band and a long feather
    ctx.beginPath(); ctx.moveTo(X(-0.15), Y(0.36)); ctx.bezierCurveTo(X(-0.17), Y(0.18), X(0.17), Y(0.18), X(0.15), Y(0.36));
    ctx.lineTo(X(0.19), Y(0.37)); ctx.lineTo(X(-0.19), Y(0.37)); ctx.closePath(); ctx.fillStyle = P; ctx.fill(); stroke(1.8);
    ctx.fillStyle = GOLD_L; ctx.fillRect(X(-0.155), Y(0.315), w * 0.31, h * 0.035); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1; ctx.strokeRect(X(-0.155), Y(0.315), w * 0.31, h * 0.035);
    ctx.beginPath(); ctx.moveTo(X(0.12), Y(0.30)); ctx.bezierCurveTo(X(0.30), Y(0.10), X(0.42), Y(0.08), X(0.46), Y(0.02));
    ctx.bezierCurveTo(X(0.40), Y(0.16), X(0.30), Y(0.24), X(0.14), Y(0.33)); ctx.closePath(); ctx.fillStyle = P2; ctx.fill(); ctx.strokeStyle = GOLD; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.strokeStyle = GOLD_L; ctx.lineWidth = 1; for (let k = 1; k < 8; k++) { const t = k / 8; ctx.beginPath(); ctx.moveTo(X(0.13 + t * 0.32), Y(0.31 - t * 0.27)); ctx.lineTo(X(0.13 + t * 0.32 + 0.03), Y(0.31 - t * 0.27 + 0.05)); ctx.stroke(); }
    // a slim sword held across
    ctx.save(); ctx.translate(X(-0.32), Y(0.92)); ctx.rotate(-0.42);
    ctx.fillStyle = '#d9dde0'; ctx.beginPath(); ctx.moveTo(-3, 0); ctx.lineTo(3, 0); ctx.lineTo(1, -h * 0.62); ctx.lineTo(-1, -h * 0.62); ctx.closePath(); ctx.fill(); ctx.strokeStyle = '#6a6f74'; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = GOLD_L; ctx.fillRect(-14, -4, 28, 6); ctx.fillRect(-3, 0, 6, 18);
    ctx.restore();
    ctx.beginPath(); ctx.ellipse(X(-0.27), Y(0.86), w * 0.04, h * 0.035, 0, 0, Math.PI * 2); ctx.fillStyle = skin; ctx.fill(); stroke(1.6);
    pip(ctx, s, X(0.31), Y(0.62), w * 0.09, red(s) ? RED : INK);
  }
  ctx.restore();
}


function cardFace(ctx: Ctx, rank: string, s: Suit, style: CardStyle): void {
  const col = red(s) ? RED : INK;
  ctx.fillStyle = IVORY; ctx.fillRect(0, 0, CW, CH);
  // the stock's own grain
  const g = ctx.createRadialGradient(CW * 0.4, CH * 0.35, 20, CW / 2, CH / 2, CH * 0.75);
  g.addColorStop(0, 'rgba(255,255,255,0.0)'); g.addColorStop(1, 'rgba(120,100,60,0.06)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, CW, CH);
  // a fine gold rule inside the edge
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; roundRectPath(ctx, 9, 9, CW - 18, CH - 18, 14); ctx.stroke();
  if (style === 'jumbo') {
    // a casino deck: the rank and suit large top left and (turned) bottom right; the other two corners carry a
    // pip, or half the court figure
    const half = (fn: () => void) => { fn(); ctx.save(); ctx.translate(CW, CH); ctx.rotate(Math.PI); fn(); ctx.restore(); };
    half(() => {
      ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.font = `700 ${rank === '10' ? 112 : 140}px ${BODY}`; ctx.fillText(rank, 74, 138);
      pip(ctx, s, 74, 196, 72, col);
    });
    if (rank === 'J' || rank === 'Q' || rank === 'K') {
      const x0 = 150, y0 = 24, w = CW - x0 - 22, hh = CH / 2 - 34;
      half(() => {
        ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, hh); ctx.clip(); ctx.translate(x0, y0); court(ctx, rank, s, w, hh); ctx.restore();
        ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, w, hh);
        ctx.strokeStyle = 'rgba(201,162,60,.55)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + 5, y0 + 5, w - 10, hh - 10);
      });
    } else {
      const ace = rank === 'A';
      half(() => {
        pip(ctx, s, 228, 118 + (s === 's' || s === 'c' ? 3 : 0), ace ? 104 : 112, col);
        if (ace) { ctx.save(); ctx.translate(228, 118); ctx.scale(104, 104); suitPath(ctx, s); ctx.restore(); ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; ctx.stroke(); }
      });
    }
    return;
  }
  // the index, top left and (turned) bottom right
  const index = () => {
    ctx.fillStyle = col; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${rank === '10' ? 54 : 60}px ${BODY}`;
    ctx.fillText(rank, 44, 72);
    pip(ctx, s, 44, 104, 40, col);
  };
  index(); ctx.save(); ctx.translate(CW, CH); ctx.rotate(Math.PI); index(); ctx.restore();
  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    const x0 = 70, y0 = 30, w = CW - 140, hh = (CH - 60) / 2;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, hh * 2); ctx.clip();
    ctx.translate(x0, y0); court(ctx, rank, s, w, hh);
    ctx.restore();
    ctx.save(); ctx.translate(CW, CH); ctx.rotate(Math.PI); ctx.beginPath(); ctx.rect(x0, y0, w, hh); ctx.clip(); ctx.translate(x0, y0); court(ctx, rank, s, w, hh); ctx.restore();
    // the frame and the middle divider with a small sunburst
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, w, hh * 2);
    ctx.strokeStyle = 'rgba(201,162,60,.55)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + 5, y0 + 5, w - 10, hh * 2 - 10);
    ctx.beginPath(); ctx.moveTo(x0, CH / 2); ctx.lineTo(x0 + w, CH / 2); ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.arc(CW / 2, CH / 2, 9, 0, Math.PI * 2); ctx.fillStyle = GOLD_L; ctx.fill(); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1; ctx.stroke();
  } else {
    const ace = rank === 'A';
    if (ace) {
      ctx.save(); ctx.translate(CW / 2, CH / 2);
      for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 70, Math.sin(a) * 70); ctx.lineTo(Math.cos(a) * 128, Math.sin(a) * 128);
        ctx.strokeStyle = i % 2 ? 'rgba(201,162,60,.55)' : 'rgba(201,162,60,.25)'; ctx.lineWidth = i % 2 ? 2 : 1; ctx.stroke(); }
      ctx.beginPath(); ctx.arc(0, 0, 128, 0, Math.PI * 2); ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, 122, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(201,162,60,.5)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    }
    pip(ctx, s, CW / 2, CH / 2 + (s === 's' || s === 'c' ? 4 : 0), ace ? 150 : 168, col);
    if (ace) { ctx.save(); ctx.translate(CW / 2, CH / 2); ctx.scale(150, 150); suitPath(ctx, s); ctx.restore(); ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; ctx.stroke(); }
  }
}

function cardBack(ctx: Ctx): void {
  ctx.fillStyle = '#0c1612'; ctx.fillRect(0, 0, CW, CH);
  ctx.save(); roundRectPath(ctx, 20, 20, CW - 40, CH - 40, 10); ctx.clip();
  ctx.fillStyle = '#3a0b15'; ctx.fillRect(0, 0, CW, CH);
  ctx.strokeStyle = 'rgba(226,192,101,.85)'; ctx.lineWidth = 3.4;
  for (let k = -CH; k < CW + CH; k += 26) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + CH, CH); ctx.stroke(); ctx.beginPath(); ctx.moveTo(k, CH); ctx.lineTo(k + CH, 0); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = GOLD_L; ctx.lineWidth = 7; roundRectPath(ctx, 15, 15, CW - 30, CH - 30, 12); ctx.stroke();
  ctx.lineWidth = 2; roundRectPath(ctx, 25, 25, CW - 50, CH - 50, 9); ctx.stroke();
  // the house medallion: a C in Limelight inside a stepped deco oval
  ctx.save(); ctx.translate(CW / 2, CH / 2);
  ctx.beginPath(); ctx.ellipse(0, 0, 66, 86, 0, 0, Math.PI * 2); ctx.fillStyle = '#0c1612'; ctx.fill(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 6; ctx.stroke();
  ctx.beginPath(); ctx.ellipse(0, 0, 52, 70, 0, 0, Math.PI * 2); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.fillStyle = GOLD_L; ctx.font = `400 92px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('C', 2, 6);
  ctx.restore();
}

function jokerFace(ctx: Ctx): void {
  // the wild card: chaos ink stock, a gold double rule, a deco jester drawn like the court figures
  ctx.fillStyle = CHAOS; ctx.fillRect(0, 0, CW, CH);
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; roundRectPath(ctx, 9, 9, CW - 18, CH - 18, 14); ctx.stroke();
  const x0 = 46, y0 = 34, w = CW - 92, h = CH - 112;
  ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, h); ctx.clip();
  // sunburst in gold and ultraviolet
  for (let i = 0; i < 44; i++) { const a = i / 44 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(CW / 2, 190); ctx.lineTo(CW / 2 + Math.cos(a) * 320, 190 + Math.sin(a) * 320);
    ctx.strokeStyle = i % 2 ? 'rgba(201,162,60,.42)' : 'rgba(82,0,255,.55)'; ctx.lineWidth = i % 2 ? 1.4 : 3; ctx.stroke(); }
  const X = (u: number) => CW / 2 + u, line = INK, skin = '#f3e6cc';
  // the collar: a stepped ruff of mint and ultraviolet triangles, gold-edged
  for (let i = -4; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(X(i * 26 - 13), 262); ctx.lineTo(X(i * 26), 300 - Math.abs(i) * 4); ctx.lineTo(X(i * 26 + 13), 262); ctx.lineTo(X(i * 26), 246); ctx.closePath();
    ctx.fillStyle = i % 2 ? MINT : UV; ctx.fill(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 1.5; ctx.stroke(); }
  // shoulders with chevrons, as on the court cards
  ctx.beginPath(); ctx.moveTo(X(-120), 345); ctx.lineTo(X(-118), 300); ctx.bezierCurveTo(X(-110), 272, X(-70), 262, X(-40), 262); ctx.lineTo(X(40), 262);
  ctx.bezierCurveTo(X(70), 262, X(110), 272, X(118), 300); ctx.lineTo(X(120), 345); ctx.closePath(); ctx.fillStyle = UV; ctx.fill();
  ctx.save(); ctx.clip(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 6;
  for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(X(-130), 290 + k * 22); ctx.lineTo(X(0), 320 + k * 22); ctx.lineTo(X(130), 290 + k * 22); ctx.stroke(); }
  ctx.restore();
  // neck and face, the same lowered lids and fine lines as the kings and queens
  ctx.fillStyle = skin; ctx.fillRect(X(-10), 222, 20, 30);
  ctx.beginPath(); ctx.ellipse(X(0), 196, 30, 38, 0, 0, Math.PI * 2); ctx.fillStyle = skin; ctx.fill(); ctx.strokeStyle = line; ctx.lineWidth = 2; ctx.stroke();
  ctx.lineWidth = 1.8; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(X(sx * 4), 194); ctx.quadraticCurveTo(X(sx * 11), 199, X(sx * 18), 193); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(X(sx * 4), 185); ctx.quadraticCurveTo(X(sx * 12), 180, X(sx * 20), 185); ctx.lineWidth = 1.3; ctx.stroke(); ctx.lineWidth = 1.8; }
  ctx.beginPath(); ctx.moveTo(X(2), 196); ctx.lineTo(X(-1), 211); ctx.lineTo(X(4), 212); ctx.lineWidth = 1.4; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(X(-8), 220); ctx.quadraticCurveTo(X(0), 216, X(8), 220); ctx.quadraticCurveTo(X(0), 225, X(-8), 220); ctx.fillStyle = RED; ctx.fill();
  // a diamond of mint on one cheek, the jester's mark
  ctx.beginPath(); ctx.moveTo(X(16), 204); ctx.lineTo(X(20), 210); ctx.lineTo(X(16), 216); ctx.lineTo(X(12), 210); ctx.closePath(); ctx.fillStyle = MINT; ctx.fill();
  // the cap: three flat deco points, each ending in a gold bell
  const tips: [number, number][] = [[-92, 96], [0, 52], [92, 96]];
  ctx.beginPath(); ctx.moveTo(X(-34), 172);
  ctx.lineTo(X(-92), 96); ctx.lineTo(X(-20), 150); ctx.lineTo(X(0), 52); ctx.lineTo(X(20), 150); ctx.lineTo(X(92), 96); ctx.lineTo(X(34), 172); ctx.closePath();
  ctx.fillStyle = UV; ctx.fill(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.beginPath(); ctx.moveTo(X(-20), 150); ctx.lineTo(X(0), 52); ctx.lineTo(X(20), 150); ctx.closePath(); ctx.fillStyle = MINT; ctx.fill(); ctx.stroke();
  ctx.fillStyle = GOLD_L; ctx.fillRect(X(-36), 166, 72, 12); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1; ctx.strokeRect(X(-36), 166, 72, 12);
  for (const [x, y] of tips) { ctx.beginPath(); ctx.arc(X(x), y, 10, 0, Math.PI * 2); ctx.fillStyle = GOLD_L; ctx.fill(); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1.2; ctx.stroke(); }
  ctx.restore();
  // the frame, the name, the indices
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, w, h); ctx.strokeStyle = 'rgba(201,162,60,.5)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + 5, y0 + 5, w - 10, h - 10);
  ctx.fillStyle = GOLD_L; ctx.font = `400 50px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText('Curinga', CW / 2, CH - 36);
  ctx.fillStyle = MINT; ctx.font = `400 34px ${DISP}`; ctx.fillText('C', 24, 64);
}

/** Half a deco jester in a frame w x h: a sunburst, the shoulders with the house medallion on the
 * chest, the ruff, the face with its mint diamond, the cap with its three bells. */
function jester(ctx: Ctx, w: number, h: number): void {
  const X = (u: number) => w / 2 + u * w, Y = (v: number) => v * h, skin = '#f3e6cc'
  for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(X(0), Y(0.5)); ctx.lineTo(X(0) + Math.cos(a) * w, Y(0.5) + Math.sin(a) * w)
    ctx.strokeStyle = i % 2 ? 'rgba(201,162,60,.38)' : 'rgba(82,0,255,.5)'; ctx.lineWidth = i % 2 ? 1.2 : 2.6; ctx.stroke() }
  ctx.beginPath(); ctx.moveTo(X(-0.5), Y(1.02)); ctx.lineTo(X(-0.47), Y(0.8)); ctx.bezierCurveTo(X(-0.42), Y(0.72), X(-0.24), Y(0.7), X(-0.12), Y(0.7)); ctx.lineTo(X(0.12), Y(0.7))
  ctx.bezierCurveTo(X(0.24), Y(0.7), X(0.42), Y(0.72), X(0.47), Y(0.8)); ctx.lineTo(X(0.5), Y(1.02)); ctx.closePath(); ctx.fillStyle = UV; ctx.fill()
  ctx.save(); ctx.clip(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 4
  for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(X(-0.55), Y(0.78 + k * 0.09)); ctx.lineTo(X(0), Y(0.88 + k * 0.09)); ctx.lineTo(X(0.55), Y(0.78 + k * 0.09)); ctx.stroke() }
  ctx.restore()
  ctx.beginPath(); ctx.arc(X(0), Y(0.9), w * 0.15, 0, Math.PI * 2); ctx.fillStyle = '#0c1612'; ctx.fill(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 3.5; ctx.stroke()
  ctx.fillStyle = GOLD_L; ctx.font = `400 ${Math.round(w * 0.2)}px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('C', X(0.005), Y(0.91))
  for (let i = -3; i <= 3; i++) { const cx = X(i * 0.12); ctx.beginPath(); ctx.moveTo(cx - w * 0.06, Y(0.66)); ctx.lineTo(cx, Y(0.75) - Math.abs(i) * 2); ctx.lineTo(cx + w * 0.06, Y(0.66)); ctx.lineTo(cx, Y(0.62)); ctx.closePath()
    ctx.fillStyle = i % 2 ? MINT : UV; ctx.fill(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 1.2; ctx.stroke() }
  ctx.beginPath(); ctx.ellipse(X(0), Y(0.52), w * 0.13, h * 0.1, 0, 0, Math.PI * 2); ctx.fillStyle = skin; ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1.8; ctx.stroke()
  ctx.lineWidth = 1.5; for (const sx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(X(sx * 0.02), Y(0.51)); ctx.quadraticCurveTo(X(sx * 0.05), Y(0.525), X(sx * 0.085), Y(0.508)); ctx.stroke() }
  ctx.beginPath(); ctx.moveTo(X(-0.035), Y(0.585)); ctx.quadraticCurveTo(X(0), Y(0.575), X(0.035), Y(0.585)); ctx.quadraticCurveTo(X(0), Y(0.6), X(-0.035), Y(0.585)); ctx.fillStyle = RED; ctx.fill()
  ctx.beginPath(); ctx.moveTo(X(0.075), Y(0.535)); ctx.lineTo(X(0.092), Y(0.555)); ctx.lineTo(X(0.075), Y(0.575)); ctx.lineTo(X(0.058), Y(0.555)); ctx.closePath(); ctx.fillStyle = MINT; ctx.fill()
  ctx.beginPath(); ctx.moveTo(X(-0.16), Y(0.46)); ctx.lineTo(X(-0.44), Y(0.16)); ctx.lineTo(X(-0.09), Y(0.36)); ctx.lineTo(X(0), Y(0.05)); ctx.lineTo(X(0.09), Y(0.36)); ctx.lineTo(X(0.44), Y(0.16)); ctx.lineTo(X(0.16), Y(0.46)); ctx.closePath()
  ctx.fillStyle = UV; ctx.fill(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 2; ctx.stroke()
  ctx.beginPath(); ctx.moveTo(X(-0.09), Y(0.36)); ctx.lineTo(X(0), Y(0.05)); ctx.lineTo(X(0.09), Y(0.36)); ctx.closePath(); ctx.fillStyle = MINT; ctx.fill(); ctx.stroke()
  ctx.fillStyle = GOLD_L; ctx.fillRect(X(-0.17), Y(0.43), w * 0.34, h * 0.045)
  for (const [u, v] of [[-0.44, 0.16], [0, 0.05], [0.44, 0.16]] as [number, number][]) { ctx.beginPath(); ctx.arc(X(u), Y(v), w * 0.05, 0, Math.PI * 2); ctx.fillStyle = GOLD_L; ctx.fill(); ctx.strokeStyle = '#7a5a14'; ctx.lineWidth = 1; ctx.stroke() }
}

/** The 21's Curinga: chaos-ink stock with a gold rule; the jumbo index says what it counts now, the
 * house's C under it where a suit would be, and half a deco jester in a gold frame in the other two
 * corners, like the court cards. */
function jokerValueFace(ctx: Ctx, v: number): void {
  ctx.fillStyle = CHAOS; ctx.fillRect(0, 0, CW, CH)
  ctx.strokeStyle = GOLD; ctx.lineWidth = 2.5; roundRectPath(ctx, 9, 9, CW - 18, CH - 18, 14); ctx.stroke()
  const half = (fn: () => void) => { fn(); ctx.save(); ctx.translate(CW, CH); ctx.rotate(Math.PI); fn(); ctx.restore() }
  half(() => {
    const txt = String(v)
    ctx.fillStyle = MINT; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'
    ctx.font = `700 ${txt.length > 1 ? 112 : 140}px ${BODY}`; ctx.fillText(txt, 74, 138)
    ctx.beginPath(); ctx.arc(74, 190, 30, 0, Math.PI * 2); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 3.5; ctx.stroke()
    ctx.fillStyle = GOLD_L; ctx.font = `400 40px ${DISP}`; ctx.textBaseline = 'middle'; ctx.fillText('C', 75, 193)
    const x0 = 150, y0 = 24, w = CW - x0 - 22, hh = CH / 2 - 34
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, w, hh); ctx.clip(); ctx.translate(x0, y0); jester(ctx, w, hh); ctx.restore()
    ctx.strokeStyle = GOLD; ctx.lineWidth = 2; ctx.strokeRect(x0, y0, w, hh)
    ctx.strokeStyle = 'rgba(201,162,60,.55)'; ctx.lineWidth = 1; ctx.strokeRect(x0 + 5, y0 + 5, w - 10, hh - 10)
  })
}

function chaosBack(ctx: Ctx): void {
  ctx.fillStyle = CHAOS; ctx.fillRect(0, 0, CW, CH);
  ctx.save(); roundRectPath(ctx, 22, 22, CW - 44, CH - 44, 10); ctx.clip();
  ctx.strokeStyle = 'rgba(82,0,255,.85)'; ctx.lineWidth = 2;
  for (let k = -CH; k < CW + CH; k += 22) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k + CH, CH); ctx.stroke(); ctx.beginPath(); ctx.moveTo(k, CH); ctx.lineTo(k + CH, 0); ctx.stroke(); }
  ctx.restore();
  ctx.strokeStyle = MINT; ctx.lineWidth = 3; roundRectPath(ctx, 14, 14, CW - 28, CH - 28, 12); ctx.stroke(); ctx.lineWidth = 1.2; roundRectPath(ctx, 22, 22, CW - 44, CH - 44, 9); ctx.stroke();
  ctx.save(); ctx.translate(CW / 2, CH / 2);
  ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; ctx.lineTo(Math.cos(a) * 70, Math.sin(a) * 70); } ctx.closePath();
  ctx.fillStyle = CHAOS; ctx.fill(); ctx.strokeStyle = MINT; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = MINT; ctx.font = `400 84px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('C', 2, 6);
  ctx.restore();
}
/** An improved card's back: the same, with a gold rim and a "+" engraved in two corners. */
function chaosBackPlus(ctx: Ctx): void {
  chaosBack(ctx)
  ctx.strokeStyle = GOLD_L; ctx.lineWidth = 9; roundRectPath(ctx, 6, 6, CW - 12, CH - 12, 15); ctx.stroke()
  const plus = () => {
    ctx.beginPath(); ctx.arc(70, 78, 46, 0, Math.PI * 2); ctx.fillStyle = CHAOS; ctx.fill(); ctx.strokeStyle = GOLD_L; ctx.lineWidth = 5; ctx.stroke()
    ctx.fillStyle = GOLD_L; ctx.font = `400 80px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('+', 70, 86)
  }
  plus(); ctx.save(); ctx.translate(CW, CH); ctx.rotate(Math.PI); plus(); ctx.restore()
}
/** What marks an improved face: the gold rim, and a gold "+" right after its name (`line`, written up to
 * PLUS_ROOM narrower and as much to the left, in the font the name has now). */
const PLUS_ROOM = 32
function markPlus(ctx: Ctx, line: string, y: number): void {
  ctx.fillStyle = GOLD_L; ctx.textAlign = 'left'; ctx.fillText('+', (CW - PLUS_ROOM) / 2 + ctx.measureText(line).width / 2 + 3, y); ctx.textAlign = 'center'
  ctx.strokeStyle = GOLD_L; ctx.lineWidth = 5; roundRectPath(ctx, 5, 5, CW - 10, CH - 10, 15); ctx.stroke()
}
/** The face's words as the 21 reads them from a phone: the name on up to two lines, then the rule as
 * large as its two lines fit. */
function readableText(ctx: Ctx, c: ChaosFace, plus: boolean): void {
  const room = plus ? PLUS_ROOM : 0
  const fit = (lines: readonly string[], max: number, face: (f: number) => string, wide = CW - 48): void => {
    let f = max; ctx.font = face(f)
    while (Math.max(...lines.map((l) => ctx.measureText(l).width)) > wide && f > 24) { f--; ctx.font = face(f) }
  }
  const [first, ...rest] = c.name.split(' ')
  const names = c.name.length > 11 && rest.length ? [first!, rest.join(' ')] : [c.name]
  fit(names, names.length > 1 ? 48 : 54, (f) => `400 ${f}px ${DISP}`, CW - 48 - room)
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = MINT
  names.forEach((l, i) => ctx.fillText(l, (CW - room) / 2, (names.length > 1 ? 262 : 285) + i * 48))
  if (plus) markPlus(ctx, names.at(-1)!, names.length > 1 ? 310 : 285)
  const said = plus ? c.up : c.desc
  ctx.fillStyle = plus ? MINT : '#eafff7'
  fit(said, 38, (f) => `700 ${f}px ${BODY}`)
  said.forEach((l, i) => ctx.fillText(l, CW / 2, 364 + i * 42))
}
/** `readable`: the 21's look (the jumbo deck): a smaller figure higher up leaves room for larger words.
 * `plus`: improved by a run, it says what the improvement does, in mint, and carries its marks. */
function chaosFace(ctx: Ctx, key: ChaosFigure, c: ChaosFace, readable: boolean, plus = false): void {
  ctx.fillStyle = CHAOS; ctx.fillRect(0, 0, CW, CH);
  ctx.strokeStyle = MINT; ctx.lineWidth = 3; roundRectPath(ctx, 12, 12, CW - 24, CH - 24, 13); ctx.stroke(); ctx.lineWidth = 1; roundRectPath(ctx, 20, 20, CW - 40, CH - 40, 9); ctx.stroke();
  ctx.save(); ctx.translate(CW / 2, readable ? 122 : 170); if (readable) ctx.scale(0.82, 0.82); ctx.strokeStyle = MINT; ctx.fillStyle = MINT; ctx.lineWidth = readable ? 7 : 6;
  if (key === 'spy') { ctx.beginPath(); ctx.arc(-14, -14, 58, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 14; ctx.beginPath(); ctx.moveTo(28, 28); ctx.lineTo(78, 78); ctx.stroke(); ctx.globalAlpha = 0.35; ctx.fillStyle = UV; ctx.beginPath(); ctx.arc(-14, -14, 54, 0, Math.PI * 2); ctx.fill(); }
  else if (key === 'wild') {
    ctx.beginPath(); ctx.moveTo(-62, 52); ctx.quadraticCurveTo(-70, 0, -96, -26); ctx.quadraticCurveTo(-40, -14, -22, 8); ctx.quadraticCurveTo(-14, -50, 0, -80);
    ctx.quadraticCurveTo(14, -50, 22, 8); ctx.quadraticCurveTo(40, -14, 96, -26); ctx.quadraticCurveTo(70, 0, 62, 52); ctx.closePath();
    ctx.globalAlpha = 0.45; ctx.fillStyle = UV; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    ctx.fillStyle = MINT; for (const [x, y] of [[-96, -26], [0, -80], [96, -26]] as [number, number][]) { ctx.beginPath(); ctx.arc(x, y, 12, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillRect(-66, 50, 132, 10); }
  else if (key === 'inv') { ctx.font = `400 120px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('A', -40, 0); ctx.save(); ctx.rotate(Math.PI); ctx.fillText('A', -40, 0); ctx.restore(); }
  else if (key === 'moving') {
    // a dial: ticks round a ring, the needle between 19 and 25
    ctx.beginPath(); ctx.arc(0, 0, 78, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; ctx.lineWidth = k % 6 ? 3 : 6; ctx.beginPath(); ctx.moveTo(Math.cos(a) * (k % 6 ? 64 : 56), Math.sin(a) * (k % 6 ? 64 : 56)); ctx.lineTo(Math.cos(a) * 74, Math.sin(a) * 74); ctx.stroke(); }
    ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(34, -40); ctx.stroke(); ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
    ctx.font = `400 34px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('19', -38, 30); ctx.fillText('25', 40, 30); }
  else if (key === 'cursed') {
    // a card with a flame rising from it
    roundRectPath(ctx, -46, -14, 92, 120, 10); ctx.globalAlpha = 0.35; ctx.fillStyle = UV; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -96); ctx.quadraticCurveTo(44, -40, 26, 6); ctx.quadraticCurveTo(16, -18, 4, -24); ctx.quadraticCurveTo(10, 4, -8, 14); ctx.quadraticCurveTo(-34, -6, -18, -46); ctx.quadraticCurveTo(-8, -64, 0, -96); ctx.closePath(); ctx.fill(); }
  else if (key === 'drunk') {
    // a tumbler, its whisky line and two cubes
    ctx.beginPath(); ctx.moveTo(-60, -70); ctx.lineTo(-48, 80); ctx.lineTo(48, 80); ctx.lineTo(60, -70); ctx.stroke();
    ctx.globalAlpha = 0.4; ctx.fillStyle = UV; ctx.beginPath(); ctx.moveTo(-54, 0); ctx.lineTo(-48, 80); ctx.lineTo(48, 80); ctx.lineTo(54, 0); ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1;
    ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(-54, 0); ctx.lineTo(54, 0); ctx.stroke();
    ctx.save(); ctx.translate(-16, -10); ctx.rotate(0.3); ctx.strokeRect(-18, -18, 36, 36); ctx.restore(); ctx.save(); ctx.translate(20, -24); ctx.rotate(-0.2); ctx.strokeRect(-16, -16, 32, 32); ctx.restore(); }
  else if (key === 'insure') {
    // the brass token: a ring and its S
    ctx.beginPath(); ctx.arc(0, 0, 76, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 62, 0, Math.PI * 2); ctx.stroke();
    ctx.font = `400 108px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('S', 0, 6); }
  else if (key === 'coupe') {
    // a coupe of champagne, its bubbles rising
    ctx.beginPath(); ctx.moveTo(-72, -40); ctx.quadraticCurveTo(-70, 10, 0, 14); ctx.quadraticCurveTo(70, 10, 72, -40); ctx.closePath()
    ctx.globalAlpha = 0.4; ctx.fillStyle = UV; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke()
    ctx.beginPath(); ctx.moveTo(0, 14); ctx.lineTo(0, 76); ctx.stroke(); ctx.beginPath(); ctx.ellipse(0, 82, 40, 8, 0, 0, Math.PI * 2); ctx.stroke()
    ctx.lineWidth = 3; for (const [x, y, r] of [[-20, -62, 7], [8, -78, 5], [26, -60, 8], [-4, -96, 4], [18, -104, 6]] as [number, number, number][]) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke() } }
  else if (key === 'flag') {
    // a white flag on a staff, its finial in brass
    ctx.beginPath(); ctx.moveTo(-58, 96); ctx.lineTo(-58, -92); ctx.stroke(); ctx.beginPath(); ctx.arc(-58, -98, 9, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.moveTo(-58, -84); ctx.bezierCurveTo(-20, -104, 20, -64, 70, -82); ctx.lineTo(70, -10); ctx.bezierCurveTo(20, 8, -20, -32, -58, -12); ctx.closePath()
    ctx.globalAlpha = 0.4; ctx.fillStyle = '#eafff7'; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke() }
  else if (key === 'blade') {
    // two different cards apart, a brass blade between them
    for (const [x, a, r] of [[-48, -0.22, 'K'], [48, 0.22, '7']] as [number, number, string][]) {
      ctx.save(); ctx.translate(x, 6); ctx.rotate(a); roundRectPath(ctx, -32, -48, 64, 92, 8)
      ctx.fillStyle = CHAOS; ctx.fill(); ctx.lineWidth = 5; ctx.stroke(); ctx.font = `400 40px ${DISP}`; ctx.fillStyle = MINT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(r, 0, -2); ctx.restore() }
    ctx.beginPath(); ctx.moveTo(0, -96); ctx.lineTo(8, -40); ctx.lineTo(4, 90); ctx.lineTo(-4, 90); ctx.lineTo(-8, -40); ctx.closePath(); ctx.fill() }
  else if (key === 'mirror') {
    // the crupiê's peek mirror, an ace in its glass
    ctx.beginPath(); ctx.arc(-6, -18, 64, 0, Math.PI * 2); ctx.stroke(); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(-6, -18, 54, 0, Math.PI * 2); ctx.stroke()
    ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(38, 28); ctx.lineTo(82, 82); ctx.stroke()
    ctx.save(); ctx.translate(-6, -18); ctx.rotate(-0.18); ctx.lineWidth = 4; roundRectPath(ctx, -24, -34, 48, 68, 6); ctx.globalAlpha = 0.4; ctx.fillStyle = UV; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke()
    ctx.font = `400 40px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('A', 0, 2); ctx.restore() }
  else if (key === 'fan') {
    // five cards fanned, the fifth in mint
    [-0.5, -0.25, 0, 0.25, 0.5].forEach((a, i) => { ctx.save(); ctx.translate(0, 82); ctx.rotate(a); ctx.translate(0, -82)
      roundRectPath(ctx, -28, -50, 56, 84, 7); ctx.fillStyle = i === 4 ? 'rgba(60,255,208,.30)' : CHAOS; ctx.fill(); ctx.lineWidth = 4.5; ctx.strokeStyle = MINT; ctx.stroke()
      ctx.font = `400 30px ${DISP}`; ctx.fillStyle = MINT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), 0, -24); ctx.restore() }) }
  else if (key === 'swap') {
    // two cards trading places: one goes down to the pile, the other comes up from the deck
    for (const [x, r, fill] of [[-38, -0.18, CHAOS], [38, 0.18, 'rgba(60,255,208,.30)']] as [number, number, string][]) {
      ctx.save(); ctx.translate(x, 6); ctx.rotate(r)
      roundRectPath(ctx, -34, -50, 68, 96, 8); ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = 5; ctx.stroke(); ctx.restore() }
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-60, -74); ctx.quadraticCurveTo(0, -104, 60, -74); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(60, -74); ctx.lineTo(42, -90); ctx.moveTo(60, -74); ctx.lineTo(38, -66); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(60, 84); ctx.quadraticCurveTo(0, 114, -60, 84); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(-60, 84); ctx.lineTo(-42, 100); ctx.moveTo(-60, 84); ctx.lineTo(-38, 76); ctx.stroke() }
  else if (key === 'burn') {
    // a card face down, its edge burning in a thin flame
    ctx.save(); ctx.rotate(-0.12); roundRectPath(ctx, -46, -60, 92, 128, 9); ctx.fillStyle = CHAOS; ctx.fill(); ctx.lineWidth = 5; ctx.stroke()
    ctx.lineWidth = 2; for (let k = -40; k < 50; k += 14) { ctx.beginPath(); ctx.moveTo(k, -54); ctx.lineTo(k + 24, 60); ctx.stroke() }
    ctx.restore()
    ctx.globalAlpha = 0.45; ctx.fillStyle = UV; ctx.beginPath(); ctx.moveTo(-58, 70); ctx.quadraticCurveTo(-44, 20, -20, 40); ctx.quadraticCurveTo(-6, -10, 14, 30); ctx.quadraticCurveTo(34, -2, 52, 62); ctx.closePath(); ctx.fill()
    ctx.globalAlpha = 1; ctx.lineWidth = 5; ctx.stroke() }
  else if (key === 'gag') {
    // a stack of chips tied round with a silk ribbon and its bow
    for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.ellipse(0, 46 - k * 24, 58, 16, 0, 0, Math.PI * 2); ctx.fillStyle = CHAOS; ctx.fill(); ctx.lineWidth = 4; ctx.stroke() }
    ctx.globalAlpha = 0.45; ctx.fillStyle = UV; ctx.fillRect(-60, -6, 120, 22); ctx.globalAlpha = 1; ctx.lineWidth = 5; ctx.strokeRect(-60, -6, 120, 22)
    ctx.beginPath(); ctx.ellipse(-26, -26, 26, 14, -0.5, 0, Math.PI * 2); ctx.stroke(); ctx.beginPath(); ctx.ellipse(26, -26, 26, 14, 0.5, 0, Math.PI * 2); ctx.stroke()
    ctx.beginPath(); ctx.arc(0, -14, 9, 0, Math.PI * 2); ctx.fill() }
  else if (key === 'xray') {
    // a card back with the face showing through it: an eye in the middle of the lattice
    roundRectPath(ctx, -50, -70, 100, 140, 9); ctx.fillStyle = CHAOS; ctx.fill(); ctx.lineWidth = 5; ctx.stroke()
    ctx.lineWidth = 2; ctx.globalAlpha = 0.55; for (let k = -44; k <= 44; k += 16) { ctx.beginPath(); ctx.moveTo(k, -64); ctx.lineTo(k, 64); ctx.stroke() } ctx.globalAlpha = 1
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-58, 0); ctx.quadraticCurveTo(0, -46, 58, 0); ctx.quadraticCurveTo(0, 46, -58, 0); ctx.closePath()
    ctx.fillStyle = 'rgba(60,255,208,.25)'; ctx.fill(); ctx.stroke(); ctx.fillStyle = MINT; ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill() }
  else if (key === 'net') {
    // a net hanging between two posts, sagging under three chips
    ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-78, -60); ctx.lineTo(-78, 60); ctx.moveTo(78, -60); ctx.lineTo(78, 60); ctx.stroke()
    ctx.lineWidth = 2.5; for (let k = 0; k <= 6; k++) { const x = -78 + k * 26; ctx.beginPath(); ctx.moveTo(x, -50); ctx.quadraticCurveTo(x, 40, x * 0.7, 52); ctx.stroke() }
    for (let r = 0; r <= 4; r++) { const y = -50 + r * 22; ctx.beginPath(); ctx.moveTo(-78, y); ctx.quadraticCurveTo(0, y + 18 + r * 4, 78, y); ctx.stroke() }
    for (const [x, y] of [[-20, 34], [10, 40], [28, 26]] as [number, number][]) { ctx.beginPath(); ctx.ellipse(x, y, 16, 7, 0, 0, Math.PI * 2); ctx.fillStyle = 'rgba(60,255,208,.35)'; ctx.fill(); ctx.lineWidth = 3; ctx.stroke() } }
  else if (key === 'step') {
    // an art deco step: two blocks, a card rising onto the upper one
    ctx.lineWidth = 5; ctx.fillStyle = CHAOS
    ctx.beginPath(); ctx.rect(-80, 20, 160, 46); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.rect(-10, -26, 90, 46); ctx.fill(); ctx.stroke()
    ctx.lineWidth = 2; for (const y of [30, 56]) { ctx.beginPath(); ctx.moveTo(-72, y); ctx.lineTo(72, y); ctx.stroke() }
    ctx.save(); ctx.translate(-44, -30); ctx.rotate(-0.15); roundRectPath(ctx, -22, -32, 44, 62, 6); ctx.fillStyle = 'rgba(60,255,208,.30)'; ctx.fill(); ctx.lineWidth = 4; ctx.stroke(); ctx.restore()
    ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-14, -60); ctx.lineTo(20, -60); ctx.moveTo(20, -60); ctx.lineTo(8, -72); ctx.moveTo(20, -60); ctx.lineTo(8, -48); ctx.stroke() }
  else if (key === 'jester') {
    // the jester's cap and its three bells over the house's C
    ctx.beginPath(); ctx.moveTo(-56, 6); ctx.lineTo(-92, -64); ctx.lineTo(-24, -22); ctx.lineTo(0, -98); ctx.lineTo(24, -22); ctx.lineTo(92, -64); ctx.lineTo(56, 6); ctx.closePath()
    ctx.globalAlpha = 0.45; ctx.fillStyle = UV; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke()
    for (const [x, y] of [[-92, -64], [0, -98], [92, -64]] as [number, number][]) { ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.fill() }
    ctx.fillRect(-60, 2, 120, 10)
    ctx.beginPath(); ctx.arc(0, 56, 36, 0, Math.PI * 2); ctx.lineWidth = 5; ctx.stroke()
    ctx.font = `400 52px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('C', 1, 60) }
  else {
    // three cards fanned, the third one in mint
    [-0.32, 0, 0.32].forEach((a, i) => { ctx.save(); ctx.translate(0, 70); ctx.rotate(a); ctx.translate(0, -70);
      roundRectPath(ctx, -34, -56, 68, 96, 8); ctx.fillStyle = i === 2 ? 'rgba(60,255,208,.30)' : CHAOS; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = MINT; ctx.stroke();
      ctx.font = `400 40px ${DISP}`; ctx.fillStyle = MINT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(i + 1), 0, -8); ctx.restore(); }); }
  ctx.restore();
  if (readable) { readableText(ctx, c, plus); return }
  const room = plus ? PLUS_ROOM : 0
  // a long name shrinks until it fits between the card's rules
  ctx.fillStyle = MINT; let nf = c.name.length > 10 ? 40 : c.name.length > 8 ? 46 : 54; ctx.font = `400 ${nf}px ${DISP}`;
  while (ctx.measureText(c.name).width > CW - 44 - room && nf > 28) { nf -= 2; ctx.font = `400 ${nf}px ${DISP}`; }
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(c.name, (CW - room) / 2, 330);
  if (plus) markPlus(ctx, c.name, 330)
  ctx.fillStyle = plus ? MINT : '#eafff7'; ctx.font = `600 26px ${BODY}`; (plus ? c.up : c.desc).forEach((l, i) => ctx.fillText(l, CW / 2, 370 + i * 32));
}


function chipFace(ctx: Ctx, ch: ChipArt): void {
  const R = CS / 2;
  ctx.save(); ctx.translate(R, R);
  ctx.fillStyle = ch.body; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  // six inserts at the rim
  ctx.fillStyle = ch.insert;
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, sp = 0.2; ctx.beginPath(); ctx.arc(0, 0, R, a - sp, a + sp); ctx.arc(0, 0, R * 0.80, a + sp, a - sp, true); ctx.closePath(); ctx.fill(); }
  // a raised ring and the inlay
  ctx.beginPath(); ctx.arc(0, 0, R * 0.74, 0, Math.PI * 2); ctx.strokeStyle = ch.v === 500 ? '#8d6f17' : 'rgba(0,0,0,.25)'; ctx.lineWidth = 3; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, R * 0.66, 0, Math.PI * 2); ctx.fillStyle = ch.inlay; ctx.fill();
  ctx.beginPath(); ctx.arc(0, 0, R * 0.60, 0, Math.PI * 2); ctx.strokeStyle = ch.v === 500 ? '#8d6f17' : '#c9a23c'; ctx.lineWidth = 2; ctx.stroke();
  // the value big in the middle: it has to read on a chip a few dozen pixels wide
  ctx.fillStyle = ch.ink; ctx.font = `400 ${ch.v >= 100 ? 74 : 92}px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(ch.v), 0, R * 0.04);
  ctx.restore();
}
/* ---------- the chips: rgb = colour; 500 is a yellow clay chip (decision 19) ---------- */
interface ChipArt { v: number; body: string; edge: string; insert: string; inlay: string; ink: string }
const CHIPS: ChipArt[] = [
  { v: 1, body: '#a7b0ad', edge: '#6f7875', insert: '#f3ebd9', inlay: '#f6efdc', ink: '#3d4442' },
  { v: 5, body: '#efe6cf', edge: '#cdbf9c', insert: '#7a1424', inlay: '#fbf7ec', ink: '#7a1424' },
  { v: 25, body: '#8c1527', edge: '#5a0c18', insert: '#f3ebd9', inlay: '#f6efdc', ink: '#8c1527' },
  { v: 100, body: '#1b1b21', edge: '#08080b', insert: '#f3ebd9', inlay: '#f6efdc', ink: '#1b1b21' },
  { v: 500, body: '#d4af37', edge: '#8d6f17', insert: '#1b1b21', inlay: '#f3dd92', ink: '#5a4510' },
]
/** The chip atlas: cells of 256 px, 4 across: the chips 1, 5, 25, 100, 500, then the dealer disc and the
 * small and big blinds (2 rows). A game with tokens gets a taller sheet (4 rows) with them after the
 * discs; the poker's sheet stays as it was, so its discs filter at their rims as before. */
export const CHIP_ATLAS = { cs: 256, cols: 4, rows: 2, rowsWithTokens: 4 } as const
export const CHIP_CELL = { D: 5, SB: 6, BB: 7 } as const
/** A token: a brass disc a chaos event hands out (the `token` mesh), each kind in a chip-atlas cell of its own. */
export type TokenKind = 'seguro'
export const TOKEN_CELL: Record<TokenKind, number> = { seguro: 8 }
const CS = CHIP_ATLAS.cs

const hex = (h: string): [number, number, number] => {
  const v = parseInt(h.slice(1), 16)
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]
}

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('no 2d canvas')
  return [c, ctx]
}

function cardAtlas(chaos: readonly ChaosFace[], style: CardStyle, cols: number, jokers: boolean, plus: boolean): HTMLCanvasElement {
  if (chaos.length > MAX_CHAOS) throw new Error('too many chaos cards for the atlas')
  const cells = plus ? PLUS_CELL + 1 + chaos.length : jokers ? jokerCell(11) + 1 : CHAOS_CELL + chaos.length
  if (cells > cols * ATLAS.rows) throw new Error('the atlas is too small for its cells')
  const [c, ctx] = canvas(CW * cols, CH * ATLAS.rows)
  const at = (i: number, fn: (x: Ctx) => void) => {
    ctx.save(); ctx.translate((i % cols) * CW, Math.floor(i / cols) * CH); ctx.beginPath(); ctx.rect(0, 0, CW, CH); ctx.clip(); fn(ctx); ctx.restore()
  }
  RANKS.forEach((r, ri) => SUITS.forEach((s, si) => at(ri * 4 + si, (x) => cardFace(x, r, s, style))))
  at(52, cardBack); at(53, jokerFace); at(54, chaosBack)
  chaos.forEach((c, i) => at(CHAOS_CELL + i, (x) => chaosFace(x, c.figure, c, style === 'jumbo')))
  if (jokers) for (let v = 1; v <= 11; v++) at(jokerCell(v), (x) => jokerValueFace(x, v))
  if (!plus) return c
  at(PLUS_CELL, chaosBackPlus)
  chaos.forEach((c, i) => at(PLUS_CELL + 1 + i, (x) => chaosFace(x, c.figure, c, style === 'jumbo', true)))
  return c
}

function chipAtlas(tokens: boolean): HTMLCanvasElement {
  const [c, ctx] = canvas(CS * CHIP_ATLAS.cols, CS * (tokens ? CHIP_ATLAS.rowsWithTokens : CHIP_ATLAS.rows))
  CHIPS.forEach((ch, i) => { ctx.save(); ctx.translate((i % 4) * CS, Math.floor(i / 4) * CS); chipFace(ctx, ch); ctx.restore() })
  const disc = (i: number, label: string, ground: string, ink: string, rule: string) => {
    ctx.save(); ctx.translate((i % 4) * CS + CS / 2, Math.floor(i / 4) * CS + CS / 2)
    ctx.fillStyle = ground; ctx.beginPath(); ctx.arc(0, 0, CS / 2, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.arc(0, 0, CS / 2 - 18, 0, Math.PI * 2); ctx.strokeStyle = rule; ctx.lineWidth = 4; ctx.stroke()
    ctx.beginPath(); ctx.arc(0, 0, CS / 2 - 26, 0, Math.PI * 2); ctx.lineWidth = 1.5; ctx.stroke()
    ctx.fillStyle = ink; ctx.font = label === 'D' ? `400 120px ${DISP}` : `700 84px ${BODY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, 0, label === 'D' ? 8 : 6)
    ctx.restore()
  }
  disc(CHIP_CELL.D, 'D', '#f6efdc', '#2a1a08', '#b8922e'); disc(CHIP_CELL.SB, 'SB', '#6b1020', '#f3dd92', '#d4af37'); disc(CHIP_CELL.BB, 'BB', '#6b1020', '#f3dd92', '#d4af37')
  // the 21's bust insurance: a brass token, its word cut in, a mint ring (a chaos object)
  if (tokens) {
    const i = TOKEN_CELL.seguro
    ctx.save(); ctx.translate((i % 4) * CS + CS / 2, Math.floor(i / 4) * CS + CS / 2)
    const g = ctx.createRadialGradient(-40, -50, 10, 0, 0, CS / 2); g.addColorStop(0, '#fff0b8'); g.addColorStop(0.35, '#e2c065'); g.addColorStop(0.8, '#b08a2c'); g.addColorStop(1, '#7a5a14')
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, CS / 2, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.arc(0, 0, CS / 2 - 16, 0, Math.PI * 2); ctx.strokeStyle = MINT; ctx.lineWidth = 9; ctx.stroke()
    ctx.beginPath(); ctx.arc(0, 0, CS / 2 - 30, 0, Math.PI * 2); ctx.strokeStyle = '#5a4510'; ctx.lineWidth = 2; ctx.stroke()
    ctx.fillStyle = '#2a1a08'; ctx.font = `400 104px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('S', 0, -14)
    ctx.font = `700 34px ${BODY}`; ctx.fillText('SEGURO', 0, 62)
    ctx.restore()
  }
  return c
}

/* ---------- tiling detail: the felt (fine grain, medium grain, fibres, grain) and the leather (pebble edge, pebble id, two noises) ---------- */
export interface Detail { size: number; data: Uint8Array }
const N = 512
function valueNoise(rnd: () => number, scale: number): (x: number, y: number) => number {
  const g = new Float32Array((scale + 1) * (scale + 1))
  for (let i = 0; i < g.length; i++) g[i] = rnd()
  for (let i = 0; i <= scale; i++) { g[i * (scale + 1) + scale] = g[i * (scale + 1)]!; g[scale * (scale + 1) + i] = g[i]! }
  return (x, y) => {
    const fx = x * scale, fy = y * scale, ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
    const a = g[iy * (scale + 1) + ix]!, b = g[iy * (scale + 1) + ix + 1]!, c = g[(iy + 1) * (scale + 1) + ix]!, d = g[(iy + 1) * (scale + 1) + ix + 1]!
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy
  }
}
function detail(): { felt: Detail; leather: Detail } {
  const rnd = mulberry32(7)
  const fine = valueNoise(rnd, 256), med = valueNoise(rnd, 64), low = valueNoise(rnd, 8), low2 = valueNoise(rnd, 16), fine2 = valueNoise(rnd, 200)
  // fibres: short curved strokes on a canvas, drawn on every side so they tile
  const [, cx] = canvas(N, N)
  cx.fillStyle = '#000'; cx.fillRect(0, 0, N, N); cx.lineCap = 'round'
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * N, y = rnd() * N, a = rnd() * TAU, l = 4 + rnd() * 16, c = 60 + rnd() * 195
    cx.strokeStyle = `rgb(${c},${c},${c})`; cx.lineWidth = 0.6 + rnd() * 0.8
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        cx.beginPath(); cx.moveTo(x + ox, y + oy)
        cx.quadraticCurveTo(x + ox + Math.cos(a + 0.6) * l * 0.5, y + oy + Math.sin(a + 0.6) * l * 0.5, x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); cx.stroke()
      }
    }
  }
  const fib = cx.getImageData(0, 0, N, N).data
  const felt = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, o = (y * N + x) * 4
      felt[o] = fine(u, v) * 255; felt[o + 1] = (med(u, v) * 0.6 + low2(u, v) * 0.4) * 255; felt[o + 2] = fib[o]!; felt[o + 3] = fine2(u, v) * 255
    }
  }
  // leather pebbles: a tiling voronoi of 32 x 32 cells
  const C = 32
  const pts: [number, number, number][] = []
  for (let j = 0; j < C; j++) for (let i = 0; i < C; i++) pts.push([(i + 0.15 + rnd() * 0.7) / C, (j + 0.15 + rnd() * 0.7) / C, rnd()])
  const lea = new Uint8Array(N * N * 4)
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, ci = Math.floor(u * C), cj = Math.floor(v * C)
      let d1 = 9, d2 = 9, id = 0
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ii = (ci + di + C) % C, jj = (cj + dj + C) % C, p = pts[jj * C + ii]!
          const px = p[0] + Math.floor((ci + di) / C), py = p[1] + Math.floor((cj + dj) / C)
          const d = Math.hypot((px - u) * C, (py - v) * C)
          if (d < d1) { d2 = d1; d1 = d; id = p[2] } else if (d < d2) d2 = d
        }
      }
      const o = (y * N + x) * 4
      lea[o] = Math.min(1, d2 - d1) * 255; lea[o + 1] = id * 255; lea[o + 2] = med(u, v) * 255; lea[o + 3] = low((u * 4) % 1, (v * 4) % 1) * 255
    }
  }
  return { felt: { size: N, data: felt }, leather: { size: N, data: lea } }
}

/* ---------- live labels: name plates (engraved letters) and medallions (a monogram) ---------- */
/** The label atlas: 2 x 6 plates of 512 x 128, then 4 x 2 medallions of 256. */
export const LABELS = { lw: 512, lh: 128, ms: 256, w: 1024, h: 1280 } as const

/** Plate `i`: the name in Limelight and a line below it (chips, or a word); alpha is the
 * engraving. `nChaos` small engraved card backs at its right end: the chaos cards a bot holds. */
export function drawPlate(ctx: Ctx, i: number, name: string, sub: string, nChaos = 0): void {
  const { lw: LW, lh: LH } = LABELS
  const x = (i % 2) * LW, y = Math.floor(i / 2) * LH
  ctx.clearRect(x, y, LW, LH)
  ctx.fillStyle = '#fff'
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'
  // a long name shrinks to fit; the line below shrinks the same way
  let fs = 66; ctx.font = `400 ${fs}px ${DISP}`
  while (ctx.measureText(name).width > LW - 50 && fs > 30) { fs -= 2; ctx.font = `400 ${fs}px ${DISP}` }
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff'
  ctx.fillText(name, x + LW / 2, y + 56); ctx.lineWidth = 3.2; ctx.strokeText(name, x + LW / 2, y + 56)
  let ss = 50; ctx.font = `400 ${ss}px ${DISP}`
  const room = LW - 50 - nChaos * 30
  while (ctx.measureText(sub).width > room && ss > 26) { ss -= 2; ctx.font = `400 ${ss}px ${DISP}` }
  ctx.fillText(sub, x + LW / 2, y + 112); ctx.lineWidth = 2.6; ctx.strokeText(sub, x + LW / 2, y + 112)
  for (let k = 0; k < nChaos; k++) {
    const cx = x + LW - 46 - k * 30, cy = y + 74
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.12 + k * 0.12)
    ctx.lineWidth = 4; ctx.strokeRect(-13, -19, 26, 38); ctx.lineWidth = 2; ctx.strokeRect(-7, -12, 14, 24)
    ctx.restore()
  }
}
export function drawMedal(ctx: Ctx, i: number, letter: string, tone: [string, string]): void {
  const { lh: LH, ms: MS } = LABELS
  const x = (i % 4) * MS, y = LH * 6 + Math.floor(i / 4) * MS
  ctx.clearRect(x, y, MS, MS)
  ctx.save(); ctx.translate(x + MS / 2, y + MS / 2)
  const g = ctx.createRadialGradient(-30, -40, 10, 0, 0, MS / 2)
  g.addColorStop(0, tone[0]); g.addColorStop(1, tone[1])
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, MS / 2, 0, Math.PI * 2); ctx.fill()
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * 70, Math.sin(a) * 70); ctx.lineTo(Math.cos(a) * 118, Math.sin(a) * 118); ctx.strokeStyle = 'rgba(212,175,55,.22)'; ctx.lineWidth = 2; ctx.stroke()
  }
  ctx.beginPath(); ctx.arc(0, 0, 72, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(243,221,146,.75)'; ctx.lineWidth = 3; ctx.stroke()
  ctx.fillStyle = '#ffe9a8'; ctx.font = `400 112px ${DISP}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(letter, 0, 8)
  ctx.restore()
}

/* ---------- signed distance field of a word, for the brass letters ---------- */
function edt1(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0; v[0] = 0; z[0] = -1e20; z[1] = 1e20
  for (let q = 1; q < n; q++) {
    let s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!)
    while (s <= z[k]!) { k--; s = ((f[q]! + q * q) - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!) }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20
  }
  k = 0
  for (let q = 0; q < n; q++) { while (z[k + 1]! < q) k++; d[q] = (q - v[k]!) * (q - v[k]!) + f[v[k]!]! }
}
function edt(grid: Float64Array, w: number, h: number): void {
  const m = Math.max(w, h)
  const f = new Float64Array(m), d = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1)
  for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) f[y] = grid[y * w + x]!; edt1(f, h, d, v, z); for (let y = 0; y < h; y++) grid[y * w + x] = d[y]! }
  for (let y = 0; y < h; y++) { for (let x = 0; x < w; x++) f[x] = grid[y * w + x]!; edt1(f, w, d, v, z); for (let x = 0; x < w; x++) grid[y * w + x] = Math.sqrt(d[x]!) }
}
/** A word as a distance field: alpha = 0.5 + signed distance / spread / 2. */
export function sdfWord(text: string, opts: { size?: number; spread?: number } = {}): { canvas: HTMLCanvasElement; aspect: number } {
  const size = opts.size ?? 150, spread = opts.spread ?? 18, font = `400 ${size}px ${DISP}`
  const [, m] = canvas(1, 1); m.font = font
  const tw = Math.ceil(m.measureText(text).width)
  const w = tw + spread * 4, h = Math.ceil(size * 1.45) + spread * 2
  const [c, ctx] = canvas(w, h)
  ctx.font = font; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.fillText(text, w / 2, h / 2 + size * 0.06)
  // Limelight's hairlines (the bowls of D, P, 0) vanish at stamp size: give every stroke a minimum width
  ctx.lineJoin = 'round'; ctx.lineWidth = size * 0.055; ctx.strokeStyle = '#fff'; ctx.strokeText(text, w / 2, h / 2 + size * 0.06)
  const img = ctx.getImageData(0, 0, w, h)
  const n = w * h, inside = new Float64Array(n), outside = new Float64Array(n)
  for (let i = 0; i < n; i++) { const a = img.data[i * 4 + 3]! / 255; outside[i] = a > 0.5 ? 0 : 1e20; inside[i] = a > 0.5 ? 1e20 : 0 }
  edt(outside, w, h); edt(inside, w, h)
  for (let i = 0; i < n; i++) {
    const sd = outside[i]! - inside[i]! // > 0 outside the letter
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = 255
    img.data[i * 4 + 3] = Math.round(clamp(0.5 - sd / (spread * 2), 0, 1) * 255)
  }
  ctx.putImageData(img, 0, 0)
  return { canvas: c, aspect: w / h }
}

/** Everything the renderer uploads once. */
export interface ArtSet {
  cards: TexImageSource
  chips: TexImageSource
  /** Drawn on as the match goes (plates, medallions); uploaded again when it changes. */
  labels: HTMLCanvasElement
  felt: Detail
  leather: Detail
  /** Each chip's body and insert colour (0..1 sRGB), for the edge shader. */
  chipColors: [number[], number[]][]
  /** The chip atlas's rows (CHIP_ATLAS.rows when left out). */
  chipRows?: number
  /** The card atlas's columns (ATLAS.cols when left out); it always has ATLAS.rows rows. */
  cardCols?: number
}

/** Paints the whole set, with the faces of the game's chaos cards. The deck is the classic one unless the
 * game asks for the jumbo index, and the chip atlas has the tokens only for a game that uses them. A game
 * may widen the card atlas (`cols`, 12 for the 21), paint the 21's joker by value (`jokers`) and add a
 * run's improved cards (`plus`; without it the sheet is what a room always had). */
export async function paintArt(
  chaos: readonly ChaosFace[],
  opts: { cardStyle?: CardStyle; tokens?: boolean; cols?: number; jokers?: boolean; plus?: boolean } = {},
): Promise<ArtSet> {
  const tokens = opts.tokens ?? false
  const cols = opts.cols ?? ATLAS.cols
  await loadFonts()
  const [labels] = canvas(LABELS.w, LABELS.h)
  return {
    cards: cardAtlas(chaos, opts.cardStyle ?? 'classic', cols, opts.jokers ?? false, opts.plus ?? false), chips: chipAtlas(tokens), labels, ...detail(),
    chipColors: CHIPS.map((c) => [hex(c.body), hex(c.insert)]), chipRows: tokens ? CHIP_ATLAS.rowsWithTokens : CHIP_ATLAS.rows, cardCols: cols,
  }
}

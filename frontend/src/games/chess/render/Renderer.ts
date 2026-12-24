/* The chess table's WebGL2 renderer, carried over from the approved mockup
   (.superpowers/brainstorm/xadrez-motor/engine.js). The scene assembles a Frame every animation
   frame; the renderer draws it in three passes (see shaders.ts). */

import type { BakedSprite } from './bake'
import { camera } from './camera'
import {
  FS_BLIT, FS_BLOB, FS_BLUR, FS_BOARD, FS_BRIGHT, FS_FLAT, FS_LINE, FS_PART, FS_POST, FS_SHADOW, FS_SHARD,
  FS_SPRITE, FS_VOLUME, VS_BLOB, VS_FLAT, VS_FULL, VS_LINE, VS_PART, VS_SHARD, VS_SPRITE,
} from './shaders'

export type Vec2 = [number, number]
export type Vec3 = [number, number, number]

/** A baked piece or table object: two RGBA textures (normal + coverage, thickness/gold/AO/height)
 * and, for the clock and the book, a float texture of material ids; with its GPU copies once added. */
export interface Sprite extends BakedSprite {
  tex0?: WebGLTexture
  tex1?: WebGLTexture
  tex2?: WebGLTexture
}

export interface SpriteDraw {
  kind: 'sprite'
  spr: Sprite
  anchor: Vec2
  axU: Vec2
  axV: Vec2
  mat: number
  light: Vec3
  alpha: number
  burn: number
  gray: number
  lift: number
  dust: number
  frost: number
  tint: [number, number, number, number]
  axisPx: number
  z: number
  order?: number
  glow?: Vec3
  /** Rising out of the board: the fraction of its height still below it. */
  sink?: number
  /** Changed for a time: the turns it has left, and its height. */
  mint?: Vec2
  objTex?: WebGLTexture | null
  refLen?: number
}

export interface ShardsDraw {
  kind: 'shards'
  spr: Sprite
  mat: number
  light: Vec3
  data: Float32Array
  n: number
  z: number
  order?: number
  axisPx: number
  gray: number
}

export interface LinesDraw {
  kind: 'lines'
  spr: Sprite
  data: Float32Array
  n: number
  col: Vec3
  z: number
  order?: number
  glowW: number
  /** How wide the dark split is (0.85 when left out). */
  darkW?: number
}

export interface FlatDraw {
  tex: WebGLTexture
  n: Vec3
  alpha?: number
  gloss?: number
  emit?: number
  gray?: number
  corners: [Vec3, Vec3, Vec3, Vec3] // top-left, top-right, bottom-left, bottom-right
}

export type Draw = SpriteDraw | ShardsDraw | LinesDraw

export interface Shadow { spr: Sprite; anchor: Vec2; axU: Vec2; axV: Vec2; a: number; dust: number }
export interface Blob { c: Vec2; r: Vec2; a: number }
export interface Ring { c: Vec2; r: Vec2; a: number; col: Vec3 }
export interface Dot { c: Vec2; r: Vec2; solid: boolean }
export interface Pile { c: Vec2; r: Vec2; h: number; a: number; col: Vec3 }

/** Everything one animation frame draws. */
export interface Frame {
  cam: Float32Array
  inv: Float32Array
  time: number
  lamp: Vec3
  lampI: number
  glyphs: WebGLTexture
  px: number
  ter: Float32Array
  marks: Float32Array
  /** Choosing squares: one bit for each that may be chosen, and how far the rest goes down. */
  pick: [number, number]
  pickK: number
  /** A card's own colours over the squares: the wave (how far, from which side, how much, its bright front). */
  hue: [number, number, number, number]
  hueDark: Vec3
  hueLight: Vec3
  /** Crowns let into two ranks: which, how deep, how lit. */
  crown: [number, number, number, number]
  boardDark: number
  sweep: number
  boardDirty: boolean
  boardAnim: boolean
  boardEvery: number
  flatsA: FlatDraw[]
  draws: Draw[]
  blobs: Blob[]
  shadows: Shadow[]
  reflections: SpriteDraw[]
  rings: Ring[]
  dots: Dot[]
  piles: Pile[]
  fog: number
  fogHalf: number
  holes: Float32Array
  ice: Float32Array
  heat: Float32Array
  partData: Float32Array
  partN: number
  ovData: Float32Array
  ovN: number
  cere: number
  fr: number
  table: number
  coordIn: number
  waves: Float32Array
  flash: Float32Array
  bloom: number
  sat: number
  expo: number
  bars: number
  vig: number
  spot: Float32Array
  spotK: number
}

interface Target { t: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }
interface Targets { w: number; h: number; board: Target; bg: Target; scene: Target; b1: Target; b1b: Target; b2: Target; b2b: Target }

type Programs = Record<
  'board' | 'sprite' | 'shadow' | 'blob' | 'shard' | 'line' | 'part' | 'vol' | 'flat' | 'bright' | 'blur' | 'post' | 'blit',
  WebGLProgram
>

const ZERO4 = new Float32Array(4)
// the dynamic buffers' sizes: a frame never draws more than these
const MAX_PART = 4000
const MAX_LINE = 600
const MAX_SHARD_V = 6000

export class Renderer {
  readonly canvas: HTMLCanvasElement
  readonly gl: WebGL2RenderingContext
  readonly partData: Float32Array
  readonly ovData: Float32Array
  private readonly hdr: boolean
  private readonly aniso: EXT_texture_filter_anisotropic | null
  private readonly anisoMax: number
  private readonly p: Programs
  private readonly locCache = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>()
  private readonly quad: WebGLBuffer
  private readonly vaoQuad: WebGLVertexArrayObject
  private readonly partBuf: WebGLBuffer
  private readonly vaoPart: WebGLVertexArrayObject
  private readonly lineBuf: WebGLBuffer
  private readonly vaoLine: WebGLVertexArrayObject
  private readonly shardBuf: WebGLBuffer
  private readonly vaoShard: WebGLVertexArrayObject
  private readonly flatData = new Float32Array(4 * 5)
  private readonly flatBuf: WebGLBuffer
  private readonly vaoFlat: WebGLVertexArrayObject
  private readonly vaoEmpty: WebGLVertexArrayObject
  private readonly dummy: WebGLTexture
  private readonly dummyF: WebGLTexture
  private readonly maxTex: number
  /** Every texture this renderer made (the render targets aside): dispose frees them. */
  private readonly textures = new Set<WebGLTexture>()
  private targets: Targets | null = null
  private frameNo = 0
  private boardValid = false
  private disposed = false

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    // a WebGL drawn on the CPU (no GPU, or the GPU blocked) takes seconds a frame: the flat board instead
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: true })
    if (!gl) throw new Error('webgl2')
    this.gl = gl
    this.hdr = Boolean(gl.getExtension('EXT_color_buffer_float'))
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic')
    this.anisoMax = this.aniso ? Math.min(16, gl.getParameter(this.aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 1
    gl.getExtension('OES_texture_float_linear')
    this.maxTex = (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096
    this.p = {
      board: this.prog(VS_FULL, FS_BOARD), sprite: this.prog(VS_SPRITE, FS_SPRITE), shadow: this.prog(VS_SPRITE, FS_SHADOW),
      blob: this.prog(VS_BLOB, FS_BLOB), shard: this.prog(VS_SHARD, FS_SHARD), line: this.prog(VS_LINE, FS_LINE),
      part: this.prog(VS_PART, FS_PART), vol: this.prog(VS_FULL, FS_VOLUME), flat: this.prog(VS_FLAT, FS_FLAT),
      bright: this.prog(VS_FULL, FS_BRIGHT), blur: this.prog(VS_FULL, FS_BLUR), post: this.prog(VS_FULL, FS_POST), blit: this.prog(VS_FULL, FS_BLIT),
    }
    // geometry
    this.quad = must(gl.createBuffer())
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    this.vaoQuad = must(gl.createVertexArray())
    gl.bindVertexArray(this.vaoQuad)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    // particles
    this.partData = new Float32Array(MAX_PART * 12)
    this.ovData = new Float32Array(MAX_PART * 12)
    this.partBuf = must(gl.createBuffer())
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.partData.byteLength, gl.DYNAMIC_DRAW)
    this.vaoPart = must(gl.createVertexArray())
    gl.bindVertexArray(this.vaoPart)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(1 + i, 1)
    }
    // lines
    this.lineBuf = must(gl.createBuffer())
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf)
    gl.bufferData(gl.ARRAY_BUFFER, MAX_LINE * 10 * 4, gl.DYNAMIC_DRAW)
    this.vaoLine = must(gl.createVertexArray())
    gl.bindVertexArray(this.vaoLine)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 40, 0); gl.vertexAttribDivisor(1, 1)
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 16); gl.vertexAttribDivisor(2, 1)
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 40, 32); gl.vertexAttribDivisor(3, 1)
    // shards
    this.shardBuf = must(gl.createBuffer())
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shardBuf)
    gl.bufferData(gl.ARRAY_BUFFER, MAX_SHARD_V * 6 * 4, gl.DYNAMIC_DRAW)
    this.vaoShard = must(gl.createVertexArray())
    gl.bindVertexArray(this.vaoShard)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 8)
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 24, 16)
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 24, 20)
    this.flatBuf = must(gl.createBuffer())
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flatBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.flatData.byteLength, gl.DYNAMIC_DRAW)
    this.vaoFlat = must(gl.createVertexArray())
    gl.bindVertexArray(this.vaoFlat)
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12)
    this.vaoEmpty = must(gl.createVertexArray())
    gl.bindVertexArray(null)
    this.dummy = this.texFrom(1, 1, new Uint8Array([0, 0, 0, 0]), false)
    this.dummyF = this.own(must(gl.createTexture())); gl.bindTexture(gl.TEXTURE_2D, this.dummyF)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array(4))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  }

  /** Stops drawing and frees on the GPU everything it made. The context itself stays with its
   * canvas (React may mount the same canvas again, as StrictMode does), and goes with it when the
   * canvas leaves the page. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    const gl = this.gl
    this.dropTargets()
    for (const t of this.textures) gl.deleteTexture(t)
    this.textures.clear()
    for (const p of Object.values(this.p)) gl.deleteProgram(p)
    this.locCache.clear()
    for (const b of [this.quad, this.partBuf, this.lineBuf, this.shardBuf, this.flatBuf]) gl.deleteBuffer(b)
    for (const v of [this.vaoQuad, this.vaoPart, this.vaoLine, this.vaoShard, this.vaoFlat, this.vaoEmpty]) gl.deleteVertexArray(v)
  }

  private own(t: WebGLTexture): WebGLTexture { this.textures.add(t); return t }

  private dropTargets(): void {
    const gl = this.gl, old = this.targets
    if (!old) return
    for (const k of ['board', 'bg', 'scene', 'b1', 'b1b', 'b2', 'b2b'] as const) { gl.deleteTexture(old[k].t); gl.deleteFramebuffer(old[k].fb) }
    this.targets = null
  }

  private prog(vs: string, fs: string): WebGLProgram {
    const gl = this.gl
    const mk = (type: number, src: string): WebGLShader => {
      const s = must(gl.createShader(type)); gl.shaderSource(s, src); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + (gl.getShaderInfoLog(s) ?? ''))
      return s
    }
    const p = must(gl.createProgram())
    const v = mk(gl.VERTEX_SHADER, vs), f = mk(gl.FRAGMENT_SHADER, fs)
    gl.attachShader(p, v); gl.attachShader(p, f)
    gl.linkProgram(p)
    // the shaders go with the program from here on
    gl.deleteShader(v); gl.deleteShader(f)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + (gl.getProgramInfoLog(p) ?? ''))
    return p
  }

  private u(p: WebGLProgram, name: string): WebGLUniformLocation | null {
    let m = this.locCache.get(p)
    if (!m) { m = new Map(); this.locCache.set(p, m) }
    let l = m.get(name)
    if (l === undefined) { l = this.gl.getUniformLocation(p, name); m.set(name, l) }
    return l
  }

  private texFrom(width: number, height: number, data: Uint8Array, mip: boolean): WebGLTexture {
    const gl = this.gl, t = this.own(must(gl.createTexture()))
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (mip) gl.generateMipmap(gl.TEXTURE_2D)
    return t
  }

  texCanvas(cv: HTMLCanvasElement): WebGLTexture {
    const gl = this.gl, t = this.own(must(gl.createTexture()))
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv)
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, this.anisoMax)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.generateMipmap(gl.TEXTURE_2D)
    return t
  }

  updateCanvasTex(tex: WebGLTexture, cv: HTMLCanvasElement): void {
    const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv)
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, this.anisoMax)
    gl.generateMipmap(gl.TEXTURE_2D)
  }

  /** Uploads a baked sprite's textures. */
  addSprite(s: Sprite): Sprite {
    s.tex0 = this.texFrom(s.w, s.h, s.t0, true)
    s.tex1 = this.texFrom(s.w, s.h, s.t1, true)
    if (s.t2) {
      const gl = this.gl, t = this.own(must(gl.createTexture()))
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, s.w, s.h, 0, gl.RGBA, gl.FLOAT, s.t2)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      s.tex2 = t
    }
    return s
  }

  private target(w: number, h: number, hdr: boolean): Target {
    const gl = this.gl, t = must(gl.createTexture())
    gl.bindTexture(gl.TEXTURE_2D, t)
    if (hdr && this.hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null)
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    const fb = must(gl.createFramebuffer())
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0)
    return { t, fb, w, h }
  }

  resize(w: number, h: number): void {
    if (this.disposed) return
    w = Math.max(1, Math.min(Math.round(w), this.maxTex)); h = Math.max(1, Math.min(Math.round(h), this.maxTex))
    if (this.targets && this.targets.w === w && this.targets.h === h) return
    this.dropTargets()
    this.frameNo = 0; this.boardValid = false
    const w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1), w4 = Math.max(1, w >> 2), h4 = Math.max(1, h >> 2)
    this.targets = {
      w, h, board: this.target(w, h, true), bg: this.target(w, h, true), scene: this.target(w, h, true),
      b1: this.target(w2, h2, true), b1b: this.target(w2, h2, true), b2: this.target(w4, h4, true), b2b: this.target(w4, h4, true),
    }
  }

  private bindT(unit: number, tex: WebGLTexture): void { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex) }
  private useTarget(t: Target | null): void {
    const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null)
    gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height)
  }
  private full(p: WebGLProgram): void { const gl = this.gl; gl.useProgram(p); gl.bindVertexArray(this.vaoEmpty); gl.drawArrays(gl.TRIANGLES, 0, 3) }

  render(f: Frame): void {
    const gl = this.gl, T = this.targets, P = this.p
    if (!T) return
    const res = new Float32Array([T.w, T.h])
    const cam = f.cam, inv = f.inv
    // ---- pass A: background. The table and board shader is the costly part: it is cached, and redrawn
    // only when something on it changed, or every other frame while live terrain moves; shadows,
    // reflections and decals on top are redrawn every frame.
    this.frameNo++
    const boardNow = f.boardDirty || !this.boardValid || (f.boardAnim && this.frameNo % (f.boardEvery || 2) === 0)
    if (boardNow) this.boardValid = true
    this.useTarget(boardNow ? T.board : T.bg)
    gl.disable(gl.BLEND)
    let p = P.board; gl.useProgram(p); this.camU(p, f)
    gl.uniformMatrix3fv(this.u(p, 'uInv'), false, inv)
    gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform1f(this.u(p, 'uTime'), f.time)
    gl.uniform3fv(this.u(p, 'uLamp'), f.lamp)
    gl.uniform1f(this.u(p, 'uLampI'), f.lampI)
    gl.uniform1f(this.u(p, 'uDark'), f.boardDark)
    gl.uniform1f(this.u(p, 'uSweep'), f.sweep); gl.uniform1f(this.u(p, 'uCoordIn'), f.coordIn)
    gl.uniform4fv(this.u(p, 'uTer'), f.ter.length ? f.ter : ZERO4)
    gl.uniform1i(this.u(p, 'uTerN'), f.ter.length / 4)
    gl.uniform4fv(this.u(p, 'uMark'), f.marks.length ? f.marks : ZERO4)
    gl.uniform1i(this.u(p, 'uMarkN'), f.marks.length / 4)
    gl.uniform2ui(this.u(p, 'uPick'), f.pick[0], f.pick[1]); gl.uniform1f(this.u(p, 'uPickK'), f.pickK)
    gl.uniform4fv(this.u(p, 'uHue'), f.hue); gl.uniform3fv(this.u(p, 'uHueDark'), f.hueDark); gl.uniform3fv(this.u(p, 'uHueLight'), f.hueLight)
    gl.uniform4fv(this.u(p, 'uCrown'), f.crown)
    gl.uniform1f(this.u(p, 'uPx'), f.px)
    this.bindT(0, f.glyphs); gl.uniform1i(this.u(p, 'uGlyph'), 0)
    if (boardNow) this.full(p)
    this.useTarget(T.bg)
    p = P.blit; gl.useProgram(p); this.bindT(0, T.board.t); gl.uniform1i(this.u(p, 'uS'), 0); gl.uniform2fv(this.u(p, 'uRes'), res); this.full(p)

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    // contact shadows
    p = P.blob; gl.useProgram(p); gl.bindVertexArray(this.vaoQuad)
    gl.uniformMatrix3fv(this.u(p, 'uCam'), false, cam); gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform1i(this.u(p, 'uKind'), 0)
    for (const b of f.blobs) {
      gl.uniform2fv(this.u(p, 'uC'), b.c); gl.uniform2fv(this.u(p, 'uR'), b.r); gl.uniform1f(this.u(p, 'uA'), b.a)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    // heaps of sand left by the defeated army
    if (f.piles.length) {
      gl.uniform1i(this.u(p, 'uKind'), 2); this.camU(p, f)
      for (const b of f.piles) {
        gl.uniform2fv(this.u(p, 'uC'), b.c); gl.uniform2fv(this.u(p, 'uR'), b.r); gl.uniform1f(this.u(p, 'uA'), b.a); gl.uniform3fv(this.u(p, 'uCol'), b.col)
        gl.uniform1f(this.u(p, 'uHgt'), b.h)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
      gl.uniform1i(this.u(p, 'uKind'), 0)
    }
    // cast shadows
    p = P.shadow; gl.useProgram(p)
    gl.uniformMatrix3fv(this.u(p, 'uCam'), false, cam); gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform1i(this.u(p, 'uT0'), 0); gl.uniform1i(this.u(p, 'uT1'), 1)
    for (const s of f.shadows) {
      this.bindT(0, must(s.spr.tex0)); this.bindT(1, must(s.spr.tex1))
      gl.uniform2fv(this.u(p, 'uAnchor'), s.anchor); gl.uniform2fv(this.u(p, 'uAxU'), s.axU); gl.uniform2fv(this.u(p, 'uAxV'), s.axV)
      gl.uniform2f(this.u(p, 'uSize'), s.spr.w, s.spr.h); gl.uniform2f(this.u(p, 'uAnc'), s.spr.ax, s.spr.ay)
      gl.uniform1f(this.u(p, 'uA'), s.a); gl.uniform1f(this.u(p, 'uDust'), s.dust)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }
    // reflections on the lacquer
    p = P.sprite; gl.useProgram(p)
    this.spriteCommon(p, f, res, this.dummy)
    gl.uniform1i(this.u(p, 'uReflect'), 1)
    for (const s of f.reflections) this.drawSprite(p, s)
    gl.uniform1i(this.u(p, 'uReflect'), 0)
    for (const fl of f.flatsA) this.drawFlat(fl, f, res)
    // fog and ice mist go under the pieces, so a piece standing in either always stays readable
    if (f.fog > 0 || f.ice.length) this.drawVolume(f, res)
    // ground rings (additive decals)
    p = P.blob; gl.useProgram(p); gl.bindVertexArray(this.vaoQuad)
    gl.uniformMatrix3fv(this.u(p, 'uCam'), false, cam); gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform1i(this.u(p, 'uKind'), 1)
    for (const b of f.rings) {
      gl.uniform2fv(this.u(p, 'uC'), b.c); gl.uniform2fv(this.u(p, 'uR'), b.r); gl.uniform1f(this.u(p, 'uA'), b.a); gl.uniform3fv(this.u(p, 'uCol'), b.col)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    }

    // ---- pass B: scene
    this.useTarget(T.scene)
    gl.disable(gl.BLEND)
    p = P.blit; gl.useProgram(p); this.bindT(0, T.bg.t); gl.uniform1i(this.u(p, 'uS'), 0); gl.uniform2fv(this.u(p, 'uRes'), res); this.full(p)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    p = P.sprite; gl.useProgram(p)
    this.spriteCommon(p, f, res, T.bg.t)
    gl.uniform1i(this.u(p, 'uReflect'), 0)
    for (const item of f.draws) {
      if (item.kind === 'sprite') { gl.useProgram(P.sprite); this.drawSprite(P.sprite, item) }
      else if (item.kind === 'shards') this.drawShards(item, f, res)
      else this.drawLines(item, f, res)
    }
    // the legal move dots, above the pieces and the fog
    if (f.dots.length) {
      p = P.blob; gl.useProgram(p); gl.bindVertexArray(this.vaoQuad)
      gl.uniformMatrix3fv(this.u(p, 'uCam'), false, cam); gl.uniform2fv(this.u(p, 'uRes'), res); gl.uniform1i(this.u(p, 'uKind'), 3)
      for (const d of f.dots) {
        gl.uniform2fv(this.u(p, 'uC'), d.c); gl.uniform2fv(this.u(p, 'uR'), d.r); gl.uniform1f(this.u(p, 'uA'), d.solid ? 1 : -0.45)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
      }
    }
    // particles
    if (f.partN > 0) {
      p = P.part; gl.useProgram(p)
      gl.uniformMatrix3fv(this.u(p, 'uCam'), false, cam); gl.uniform2fv(this.u(p, 'uRes'), res)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, f.partData, 0, Math.min(f.partN, MAX_PART) * 12)
      gl.bindVertexArray(this.vaoPart)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(f.partN, MAX_PART))
    }

    // ---- pass C: bloom + post
    gl.disable(gl.BLEND)
    this.useTarget(T.b1)
    p = P.bright; gl.useProgram(p); this.bindT(0, T.scene.t); gl.uniform1i(this.u(p, 'uS'), 0); gl.uniform2f(this.u(p, 'uRes'), T.b1.w, T.b1.h)
    gl.uniform1f(this.u(p, 'uTh'), this.hdr ? 1.2 : 0.8); this.full(p)
    p = P.blur; gl.useProgram(p)
    const blurP = p
    const blur = (src: Target, dst: Target, dx: number, dy: number) => {
      this.useTarget(dst); this.bindT(0, src.t); gl.uniform1i(this.u(blurP, 'uS'), 0); gl.uniform2f(this.u(blurP, 'uRes'), dst.w, dst.h)
      gl.uniform2f(this.u(blurP, 'uDir'), dx, dy); this.full(blurP)
    }
    blur(T.b1, T.b1b, 1, 0); blur(T.b1b, T.b1, 0, 1)
    blur(T.b1, T.b2, 1, 0); blur(T.b2, T.b2b, 0, 1); blur(T.b2b, T.b2, 1.6, 0); blur(T.b2, T.b2b, 0, 1.6)
    this.useTarget(null)
    p = P.post; gl.useProgram(p)
    this.bindT(0, T.scene.t); gl.uniform1i(this.u(p, 'uS'), 0)
    this.bindT(1, T.b1.t); gl.uniform1i(this.u(p, 'uB1'), 1)
    this.bindT(2, T.b2b.t); gl.uniform1i(this.u(p, 'uB2'), 2)
    gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform4fv(this.u(p, 'uWave'), f.waves.length ? f.waves : ZERO4); gl.uniform1i(this.u(p, 'uWaveN'), f.waves.length / 4)
    gl.uniform4fv(this.u(p, 'uFlash'), f.flash)
    gl.uniform1f(this.u(p, 'uBloom'), f.bloom); gl.uniform1f(this.u(p, 'uSat'), f.sat); gl.uniform1f(this.u(p, 'uExpo'), f.expo)
    gl.uniform1f(this.u(p, 'uBars'), f.bars); gl.uniform1f(this.u(p, 'uVig'), f.vig)
    gl.uniform3fv(this.u(p, 'uSpot'), f.spot); gl.uniform1f(this.u(p, 'uSpotK'), f.spotK)
    gl.uniform1f(this.u(p, 'uCere'), f.cere)
    gl.uniform4fv(this.u(p, 'uHeat'), f.heat.length ? f.heat : ZERO4); gl.uniform1i(this.u(p, 'uHeatN'), f.heat.length / 4)
    gl.uniform1f(this.u(p, 'uTime'), f.time)
    this.full(p)
    // overlay particles (ceremony confetti) sit above the post, like a UI layer
    if (f.ovN > 0) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
      p = P.part; gl.useProgram(p)
      gl.uniformMatrix3fv(this.u(p, 'uCam'), false, cam); gl.uniform2fv(this.u(p, 'uRes'), res)
      gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, f.ovData, 0, Math.min(f.ovN, MAX_PART) * 12)
      gl.bindVertexArray(this.vaoPart)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(f.ovN, MAX_PART))
    }
  }

  private drawVolume(f: Frame, res: Float32Array): void {
    const gl = this.gl, p = this.p.vol; gl.useProgram(p); this.camU(p, f)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.uniformMatrix3fv(this.u(p, 'uInv'), false, f.inv); gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform1f(this.u(p, 'uTime'), f.time); gl.uniform1f(this.u(p, 'uFog'), f.fog); gl.uniform1f(this.u(p, 'uLow'), 0)
    gl.uniform4fv(this.u(p, 'uHoles'), f.holes.length ? f.holes : ZERO4); gl.uniform1i(this.u(p, 'uHoleN'), f.holes.length / 4)
    gl.uniform1f(this.u(p, 'uPx'), f.px); gl.uniform1f(this.u(p, 'uHalf'), f.fogHalf)
    gl.uniform4fv(this.u(p, 'uIce'), f.ice.length ? f.ice : ZERO4); gl.uniform1i(this.u(p, 'uIceN'), f.ice.length / 4)
    gl.uniform3fv(this.u(p, 'uLamp'), f.lamp)
    this.full(p)
  }

  private camU(p: WebGLProgram, f: Frame): void {
    const gl = this.gl
    gl.uniform1f(this.u(p, 'uSE'), camera.SE); gl.uniform1f(this.u(p, 'uSR'), camera.SR); gl.uniform1f(this.u(p, 'uCE'), camera.CE)
    gl.uniform1f(this.u(p, 'uFR'), f.fr); gl.uniform1f(this.u(p, 'uTable'), f.table)
  }

  private spriteCommon(p: WebGLProgram, f: Frame, res: Float32Array, bgTex: WebGLTexture): void {
    const gl = this.gl; this.camU(p, f)
    gl.uniformMatrix3fv(this.u(p, 'uCam'), false, f.cam)
    gl.uniformMatrix3fv(this.u(p, 'uInv'), false, f.inv)
    gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform1f(this.u(p, 'uTime'), f.time)
    gl.uniform1i(this.u(p, 'uT0'), 0); gl.uniform1i(this.u(p, 'uT1'), 1); gl.uniform1i(this.u(p, 'uBg'), 2)
    gl.uniform1i(this.u(p, 'uT2'), 3); gl.uniform1i(this.u(p, 'uObj'), 4)
    this.bindT(2, bgTex)
    this.bindT(3, this.dummyF); this.bindT(4, this.dummy)
  }

  private drawSprite(p: WebGLProgram, s: SpriteDraw): void {
    const gl = this.gl
    gl.bindVertexArray(this.vaoQuad)
    this.bindT(0, must(s.spr.tex0)); this.bindT(1, must(s.spr.tex1))
    gl.uniform2fv(this.u(p, 'uAnchor'), s.anchor); gl.uniform2fv(this.u(p, 'uAxU'), s.axU); gl.uniform2fv(this.u(p, 'uAxV'), s.axV)
    gl.uniform2f(this.u(p, 'uSize'), s.spr.w, s.spr.h); gl.uniform2f(this.u(p, 'uAnc'), s.spr.ax, s.spr.ay)
    gl.uniform1i(this.u(p, 'uMat'), s.mat); gl.uniform3fv(this.u(p, 'uL'), s.light)
    gl.uniform1f(this.u(p, 'uAlpha'), s.alpha); gl.uniform1f(this.u(p, 'uBurn'), s.burn)
    gl.uniform1f(this.u(p, 'uGray'), s.gray); gl.uniform1f(this.u(p, 'uLift'), s.lift); gl.uniform1f(this.u(p, 'uDust'), s.dust); gl.uniform1f(this.u(p, 'uFrost'), s.frost)
    gl.uniform4fv(this.u(p, 'uTint'), s.tint)
    gl.uniform1f(this.u(p, 'uAxisPx'), s.axisPx); gl.uniform1f(this.u(p, 'uLens'), 1); gl.uniform1f(this.u(p, 'uRefLen'), s.refLen ?? 2)
    gl.uniform3fv(this.u(p, 'uGlow'), s.glow ?? [0, 0, 0])
    gl.uniform1f(this.u(p, 'uSink'), s.sink ?? 0); gl.uniform2fv(this.u(p, 'uMint'), s.mint ?? [0, 1])
    this.bindT(3, s.spr.tex2 ?? this.dummyF); this.bindT(4, s.objTex ?? this.dummy)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private drawFlat(item: FlatDraw, f: Frame, res: Float32Array): void {
    const gl = this.gl, p = this.p.flat
    gl.useProgram(p); this.camU(p, f)
    gl.uniformMatrix3fv(this.u(p, 'uCam'), false, f.cam); gl.uniform2fv(this.u(p, 'uRes'), res)
    gl.uniform3fv(this.u(p, 'uLamp'), f.lamp); gl.uniform1f(this.u(p, 'uLampI'), f.lampI)
    gl.uniform3fv(this.u(p, 'uN'), item.n); gl.uniform1f(this.u(p, 'uGloss'), item.gloss ?? 0)
    gl.uniform1f(this.u(p, 'uEmit'), item.emit ?? 0); gl.uniform1f(this.u(p, 'uAlpha'), item.alpha ?? 1)
    gl.uniform1f(this.u(p, 'uGray'), item.gray ?? 0)
    this.bindT(0, item.tex); gl.uniform1i(this.u(p, 'uTex'), 0)
    const d = this.flatData
    const tcs = [0, 0, 1, 0, 0, 1, 1, 1]
    item.corners.forEach((c, i) => { d.set(c, i * 5); d[i * 5 + 3] = tcs[i * 2]!; d[i * 5 + 4] = tcs[i * 2 + 1]! })
    gl.bindBuffer(gl.ARRAY_BUFFER, this.flatBuf); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d)
    gl.bindVertexArray(this.vaoFlat)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private drawShards(item: ShardsDraw, f: Frame, res: Float32Array): void {
    const gl = this.gl, p = this.p.shard
    gl.useProgram(p)
    this.spriteCommon(p, f, res, must(this.targets).bg.t)
    gl.uniform1i(this.u(p, 'uReflect'), 0)
    this.bindT(0, must(item.spr.tex0)); this.bindT(1, must(item.spr.tex1))
    gl.uniform1i(this.u(p, 'uMat'), item.mat); gl.uniform3fv(this.u(p, 'uL'), item.light)
    gl.uniform1f(this.u(p, 'uAlpha'), 1); gl.uniform1f(this.u(p, 'uBurn'), 0); gl.uniform1f(this.u(p, 'uGray'), item.gray)
    gl.uniform1f(this.u(p, 'uLift'), 0); gl.uniform1f(this.u(p, 'uDust'), 0)
    gl.uniform4fv(this.u(p, 'uTint'), [0, 0, 0, 0])
    gl.uniform1f(this.u(p, 'uAxisPx'), item.axisPx); gl.uniform1f(this.u(p, 'uLens'), 0)
    gl.uniform3fv(this.u(p, 'uGlow'), [0, 0, 0]); gl.uniform1f(this.u(p, 'uSink'), 0); gl.uniform2fv(this.u(p, 'uMint'), [0, 1])
    const n = Math.min(item.n, MAX_SHARD_V)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shardBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, item.data, 0, n * 6)
    gl.bindVertexArray(this.vaoShard)
    gl.drawArrays(gl.TRIANGLES, 0, n)
  }

  private drawLines(item: LinesDraw, f: Frame, res: Float32Array): void {
    const gl = this.gl, p = this.p.line
    gl.useProgram(p)
    gl.uniformMatrix3fv(this.u(p, 'uCam'), false, f.cam); gl.uniform2fv(this.u(p, 'uRes'), res)
    this.bindT(0, must(item.spr.tex0)); gl.uniform1i(this.u(p, 'uT0'), 0)
    gl.uniform3fv(this.u(p, 'uCol'), item.col)
    const n = Math.min(item.n, MAX_LINE)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, item.data, 0, n * 10)
    gl.bindVertexArray(this.vaoLine)
    // first the dark split, then a thin line of light inside it
    gl.uniform1i(this.u(p, 'uMode'), 0); gl.uniform1f(this.u(p, 'uWMul'), item.glowW)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n)
    gl.uniform1i(this.u(p, 'uMode'), 1); gl.uniform1f(this.u(p, 'uWMul'), item.darkW ?? 0.85)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n)
  }
}

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('webgl: an object could not be created')
  return value
}

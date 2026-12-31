/** The tables' renderer (spec F2 §7.1), from the approved `poker-motor` mockup: a small
 * real-time 3D engine under one lamp. Passes: 1 the lamp's shadow map · 2 opaque meshes with MSAA ·
 * 3 a copy, then glass that refracts it · 4 particles · 5 light in the smoke (quarter size) ·
 * 6 bloom · 7 grade, ripples, spotlight, vignette, a light sharpen.
 * Camera: orthographic, tilted by an elevation; screen up = z·sin + y·cos, depth = z·cos − y·sin.
 *
 * Without a GPU the browser may still draw WebGL in software: the renderer then runs light (no MSAA,
 * haze or bloom, a 1024 shadow map), and it also goes light after 180 slow frames in a row. When the
 * browser drops the context (a phone's tab in the background), it waits, and rebuilds everything
 * when the context comes back.
 *
 * The 21's look (`21-motor`) is here as options a table leaves off: `topDown` for a camera straight
 * above (elev 90), `setPrint` for a printed felt that burns into its next print as `printMix` runs
 * 0 to 1, and a card's negative burn for the cursed card's scorch (frame.ts). */

import { type ArtSet, ATLAS, CHIP_ATLAS, drawMedal, drawPlate, sdfWord } from './art'
import type { Draw, Frame, MeshName, PrintRect, Stamp, TableShape } from './frame'
import { deleteProgram, fbo, program, type Program, texture } from './gl'
import { M4, type Mat4, type Vec2, type Vec3 } from './math'
import {
  ashtrayMesh, bladeMesh, CHIP_H, CHIP_R, cardBoxMesh, cardMesh, chipMesh, cigaretteMesh, coupeMesh, discMesh, flagClothMesh, flagStaffMesh,
  floorMesh, hourglassFrame, hourglassGlass, iceMesh, leafMesh, lensMesh, loupeMesh, MAT, type MB, type MeshData, medallionMesh, mirrorMesh, netMesh, plateMesh, quadMesh, ribbonMesh, sandCone, sideTableMesh,
  stepMesh, tableMesh, tumblerMesh, whiskyMesh,
} from './mesh'
import { FS_BLUR, FS_BRIGHT, FS_GLASS, FS_HAZE, FS_MESH, FS_PART, FS_POST, FS_SHADOW_FULL, VS_FULL, VS_MESH, VS_PART } from './shaders'

interface GpuMesh { vao: WebGLVertexArrayObject; vb: WebGLBuffer; ib: WebGLBuffer; count: number; type: number }
interface StampEntry { canvas: HTMLCanvasElement; tex: WebGLTexture | null }
interface Sheet { canvas: HTMLCanvasElement; rect: PrintRect; tex: WebGLTexture | null }
interface Packed { first: number; n: number }

export interface Camera {
  /** The centre, in world screen units. */
  cx: number
  cy: number
  /** CSS px per world unit. */
  scale: number
  roll: number
  shakeX: number
  shakeY: number
  /** Degrees. */
  elev: number
}

const MAX_INST = 6000
const MAX_PARTS = 4000
const SLOW_FRAME = 1 / 22
/** A frame that shows nothing new is drawn this often (ms): 20 a second are enough for the haze. */
const REST_MS = 49
const SLOW_RUN = 180
/** The lamp's highlights on a table seen from straight above, where every flat face would mirror them into the camera. */
const TOP_DOWN_SPEC = 0.35

export class TableRenderer {
  readonly canvas: HTMLCanvasElement
  readonly gl: WebGL2RenderingContext
  /** WebGL drawn on the CPU (the browser said the GPU path is slow, or there is none). */
  readonly software: boolean
  /** The light mode: no MSAA, haze or bloom. */
  light: boolean
  camera: Camera = { cx: 0, cy: 0, scale: 100, roll: 0, shakeX: 0, shakeY: 0, elev: 45 }
  size = { w: 1, h: 1, dpr: 1, pw: 0, ph: 0 }
  /** Called after the context came back and everything was rebuilt (the scene redraws). */
  onRestored: (() => void) | null = null
  /** The camera looks straight down (the 21): the lamp's highlights on flat faces are held back, so
   * cards, chips, brass and glass keep their ink and hue. Only uniforms change. */
  topDown = false
  /** How far the old print has burned into the new one, 0 to 1 (the scene's timeline runs it after
   * `setPrint(…, true)`). */
  printMix = 1

  private readonly paint: () => Promise<ArtSet>
  private art: ArtSet | null = null
  private built = false
  private lost = false
  private floatFB = false
  private shape: TableShape | null = null
  private samples = 0
  private shadowSize = 2048
  private lightVP: Mat4 = M4.mul(M4.perspective(1, 1, 1, 2), M4.lookAt([0, 1, 0], [0, 0, 0], [0, 0, 1]))
  private labelsDirty = false
  private slow = 0
  private lastFrame = 0
  private readonly inst = new Float32Array(16 * MAX_INST)
  /** The last frame drawn, to know one that is the same; `at` is when. */
  private readonly last = { key: '', n: 0, inst: new Float32Array(16 * MAX_INST), stamps: [] as (Stamp | null)[], at: -Infinity }
  private readonly partData = new Float32Array(12 * MAX_PARTS)
  private readonly stamps = new Map<Stamp, StampEntry>()
  private print: Sheet | null = null
  /** The print before this one, kept while it burns away. */
  private printOld: Sheet | null = null
  // GPU objects that live as long as the context
  private progs: Record<'mesh' | 'shadow' | 'glass' | 'part' | 'haze' | 'bright' | 'blur' | 'post', Program> | null = null
  private meshes: Partial<Record<MeshName, GpuMesh>> = {}
  private fixed: { textures: WebGLTexture[]; buffers: WebGLBuffer[]; vaos: WebGLVertexArrayObject[]; framebuffers: WebGLFramebuffer[] } = { textures: [], buffers: [], vaos: [], framebuffers: [] }
  private tex: Record<'cards' | 'chips' | 'labels' | 'stampBlank' | 'shadow' | 'detail' | 'leather', WebGLTexture> | null = null
  private instBuf: WebGLBuffer | null = null
  private partBuf: WebGLBuffer | null = null
  private partVao: WebGLVertexArrayObject | null = null
  private vaoFull: WebGLVertexArrayObject | null = null
  private fShadow: WebGLFramebuffer | null = null
  // GPU objects sized to the canvas, made again on each resize
  private sized: { textures: WebGLTexture[]; framebuffers: WebGLFramebuffer[]; renderbuffers: WebGLRenderbuffer[] } = { textures: [], framebuffers: [], renderbuffers: [] }
  private t: Record<'scene' | 'depth' | 'opaque' | 'haze' | 'b1' | 'b1b' | 'b2' | 'b2b', WebGLTexture> | null = null
  private f: Record<'main' | 'scene' | 'opaque' | 'haze' | 'b1' | 'b1b' | 'b2' | 'b2b', WebGLFramebuffer> | null = null
  private half: Vec2 = [1, 1]
  private quarter: Vec2 = [1, 1]
  private readonly onLost = (e: Event) => { e.preventDefault(); this.lost = true; this.built = false }
  private readonly onBack = () => { this.lost = false; this.restore() }

  constructor(canvas: HTMLCanvasElement, opts: { art: () => Promise<ArtSet> }) {
    this.canvas = canvas
    this.paint = opts.art
    const attrs: WebGLContextAttributes = { antialias: false, alpha: false, depth: false, premultipliedAlpha: false, powerPreference: 'high-performance' }
    let gl = canvas.getContext('webgl2', { ...attrs, failIfMajorPerformanceCaveat: true })
    let software = false
    if (!gl) {
      gl = canvas.getContext('webgl2', attrs)
      software = true
    }
    if (!gl) throw new Error('webgl2')
    this.gl = gl
    this.software = software
    this.light = software
    canvas.addEventListener('webglcontextlost', this.onLost)
    canvas.addEventListener('webglcontextrestored', this.onBack)
  }

  /** Paints the art (once) and builds everything on the GPU. */
  async init(): Promise<void> {
    this.art = await this.paint()
    this.build()
  }

  private build(): void {
    const gl = this.gl
    const art = this.art
    if (!art) return
    this.floatFB = Boolean(gl.getExtension('EXT_color_buffer_float'))
    gl.getExtension('OES_texture_float_linear')
    this.progs = {
      mesh: program(gl, VS_MESH, FS_MESH, 'mesh'),
      shadow: program(gl, VS_MESH, FS_SHADOW_FULL, 'shadow'),
      glass: program(gl, VS_MESH, FS_GLASS, 'glass'),
      part: program(gl, VS_PART, FS_PART, 'part'),
      haze: program(gl, VS_FULL, FS_HAZE, 'haze'),
      bright: program(gl, VS_FULL, FS_BRIGHT, 'bright'),
      blur: program(gl, VS_FULL, FS_BLUR, 'blur'),
      post: program(gl, VS_FULL, FS_POST, 'post'),
    }
    const own = this.fixed
    const buffer = () => { const b = gl.createBuffer(); if (!b) throw new Error('buffer'); own.buffers.push(b); return b }
    const vao = () => { const v = gl.createVertexArray(); if (!v) throw new Error('vao'); own.vaos.push(v); return v }
    const tex = (t: WebGLTexture) => { own.textures.push(t); return t }
    this.instBuf = buffer()
    this.partBuf = buffer()
    this.vaoFull = vao()
    // the particles' quad
    this.partVao = vao()
    gl.bindVertexArray(this.partVao)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.partData.byteLength, gl.DYNAMIC_DRAW)
    for (let i = 0; i < 3; i++) {
      gl.enableVertexAttribArray(1 + i)
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, 48, i * 16)
      gl.vertexAttribDivisor(1 + i, 1)
    }
    gl.bindVertexArray(null)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
    gl.bufferData(gl.ARRAY_BUFFER, this.inst.byteLength, gl.DYNAMIC_DRAW)
    // textures
    this.tex = {
      cards: tex(texture(gl, { source: art.cards, internal: gl.SRGB8_ALPHA8, mips: true, aniso: 8 })),
      chips: tex(texture(gl, { source: art.chips, mips: true, aniso: 8 })),
      labels: tex(texture(gl, { source: art.labels, mips: true, aniso: 8 })),
      stampBlank: tex(texture(gl, { w: 1, h: 1, data: new Uint8Array([0, 0, 0, 0]) })),
      detail: tex(texture(gl, { w: art.felt.size, h: art.felt.size, data: art.felt.data, mips: true, wrap: gl.REPEAT, aniso: 8 })),
      leather: tex(texture(gl, { w: art.leather.size, h: art.leather.size, data: art.leather.data, mips: true, wrap: gl.REPEAT, aniso: 8 })),
      shadow: tex(this.shadowMap()),
    }
    this.fShadow = fbo(gl, null, this.tex.shadow)
    own.framebuffers.push(this.fShadow)
    // the fixed meshes
    const add = (name: MeshName, mb: MB) => { this.meshes[name] = this.upload(mb.out()) }
    add('card', cardMesh()); add('chip', chipMesh())
    add('chipLo', discMesh(CHIP_R, CHIP_H, MAT.chipFace, MAT.chipEdge, 12, 0.0))
    add('disc', discMesh(0.22, 0.05, MAT.ivory, MAT.ivory, 48, 0.01)); add('blind', discMesh(0.17, 0.04, MAT.ivory, MAT.ivory, 40, 0.008))
    add('token', discMesh(0.17, 0.04, MAT.ivory, MAT.ivory, 40, 0.008))
    add('medal', medallionMesh()); add('plate', plateMesh()); add('cardbox', cardBoxMesh())
    add('hgFrame', hourglassFrame()); add('hgGlass', hourglassGlass()); add('sandPile', sandCone(true)); add('sandFunnel', sandCone(false))
    add('tumbler', tumblerMesh()); add('whisky', whiskyMesh()); add('ice', iceMesh())
    add('ashtray', ashtrayMesh()); add('cigarette', cigaretteMesh()); add('sidetable', sideTableMesh())
    add('loupe', loupeMesh()); add('lens', lensMesh()); add('floor', floorMesh())
    add('leaf', leafMesh()); add('stamp', quadMesh(MAT.stamp))
    // the 21's wave 1 objects: the champagne coupe, the white flag (six phases of its wave), the blade, the peek mirror
    add('coupe', coupeMesh()); add('flagStaff', flagStaffMesh()); add('blade', bladeMesh()); add('mirror', mirrorMesh());
    for (let k = 0; k < 6; k++) add(`flagCloth${k}` as MeshName, flagClothMesh((k / 6) * Math.PI * 2))
    // the poker's wave 1 objects: the Degrau's brass step, the Rede's folded net, the Mordaça's ribbon round the pot
    add('step', stepMesh()); add('net', netMesh()); add('ribbon', ribbonMesh())
    for (const entry of this.stamps.values()) entry.tex = texture(gl, { source: entry.canvas, mips: true })
    for (const sheet of [this.print, this.printOld]) if (sheet) sheet.tex = this.sheetTexture(sheet.canvas)
    this.built = true
  }

  private shadowMap(): WebGLTexture {
    const gl = this.gl
    this.shadowSize = this.light ? 1024 : 2048
    const t = gl.createTexture()
    if (!t) throw new Error('texture')
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }

  /** After a context loss: everything again, at the size and shape the table had. */
  private restore(): void {
    this.meshes = {}
    this.fixed = { textures: [], buffers: [], vaos: [], framebuffers: [] }
    this.sized = { textures: [], framebuffers: [], renderbuffers: [] }
    this.t = null
    this.f = null
    this.build()
    if (!this.built) return
    const { w, h, dpr } = this.size
    this.resize(w, h, dpr)
    const shape = this.shape
    this.shape = null
    if (shape) this.setTable(shape)
    this.labelsDirty = true
    this.onRestored?.()
  }

  setTable(shape: TableShape): void {
    const s = this.shape
    if (s && s.a === shape.a && s.b === shape.b && s.exp === shape.exp && this.meshes.table) return
    this.shape = { ...shape }
    this.last.at = -Infinity
    if (!this.built) return
    const old = this.meshes.table
    if (old) this.freeMesh(old)
    this.meshes.table = this.upload(tableMesh(shape.a, shape.b, shape.exp).out())
  }

  /** The felt's printing: a canvas laid over the world rect [x, z, w, h], its red the gold ink and its
   * green the mint letters of a rule a chaos event changed. With `burn` the print before it stays, and
   * the felt burns it away into the new one as `printMix` runs from 0 to 1; without, it swaps at once. */
  setPrint(canvas: HTMLCanvasElement, rect: PrintRect, burn: boolean): void {
    this.last.at = -Infinity
    this.freeSheet(this.printOld)
    this.printOld = null
    if (burn && this.print) {
      this.printOld = this.print
      this.printMix = 0
    } else {
      this.freeSheet(this.print)
      this.printMix = 1
    }
    this.print = { canvas, rect: [...rect], tex: this.built ? this.sheetTexture(canvas) : null }
  }

  private sheetTexture(canvas: HTMLCanvasElement): WebGLTexture {
    return texture(this.gl, { source: canvas, mips: true, aniso: 8 })
  }

  private freeSheet(sheet: Sheet | null): void {
    if (sheet?.tex && !this.lost) this.gl.deleteTexture(sheet.tex)
  }

  private upload(m: MeshData): GpuMesh {
    const gl = this.gl
    const vao = gl.createVertexArray()
    const vb = gl.createBuffer()
    const ib = gl.createBuffer()
    if (!vao || !vb || !ib) throw new Error('mesh')
    gl.bindVertexArray(vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, vb)
    gl.bufferData(gl.ARRAY_BUFFER, m.data, gl.STATIC_DRAW)
    const st = 36
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0)
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12)
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, st, 24)
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 32)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.idx, gl.STATIC_DRAW)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
    for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(4 + i); gl.vertexAttribDivisor(4 + i, 1) }
    gl.bindVertexArray(null)
    return { vao, vb, ib, count: m.count, type: m.big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT }
  }

  private freeMesh(m: GpuMesh): void {
    const gl = this.gl
    gl.deleteVertexArray(m.vao)
    gl.deleteBuffer(m.vb)
    gl.deleteBuffer(m.ib)
  }

  resize(w: number, h: number, dpr: number): void {
    const s = this.size
    const pw = Math.max(1, Math.round(w * dpr))
    const ph = Math.max(1, Math.round(h * dpr))
    // the same size and its targets already made (or nothing on the GPU yet): only the CSS size changes
    if (s.pw === pw && s.ph === ph && (this.t || !this.built)) { Object.assign(s, { w, h, dpr }); return }
    Object.assign(s, { w, h, dpr, pw, ph })
    this.canvas.width = pw
    this.canvas.height = ph
    this.last.at = -Infinity // the browser wiped it
    if (!this.built) return
    const gl = this.gl
    this.freeSized()
    const own = this.sized
    const tex = (o: Parameters<typeof texture>[1]) => { const t = texture(gl, o); own.textures.push(t); return t }
    const fb = (c: WebGLTexture | null, d: WebGLTexture | null) => { const f = fbo(gl, c, d); own.framebuffers.push(f); return f }
    const cf = this.floatFB ? { internal: gl.RGBA16F, format: gl.RGBA, type: gl.HALF_FLOAT } : { internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }
    this.samples = dpr < 1.5 && !this.light ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number) : 0
    const scene = tex({ w: pw, h: ph, ...cf })
    const depth = gl.createTexture()
    if (!depth) throw new Error('texture')
    own.textures.push(depth)
    gl.bindTexture(gl.TEXTURE_2D, depth)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, pw, ph)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
    const fScene = fb(scene, depth)
    // the MSAA target, resolved into the scene and its depth
    let fMain = fScene
    if (this.samples) {
      const rb = (format: number) => {
        const r = gl.createRenderbuffer()
        if (!r) throw new Error('renderbuffer')
        own.renderbuffers.push(r)
        gl.bindRenderbuffer(gl.RENDERBUFFER, r)
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, format, pw, ph)
        return r
      }
      const color = rb(cf.internal)
      const depthRb = rb(gl.DEPTH_COMPONENT24)
      const f = gl.createFramebuffer()
      if (!f) throw new Error('framebuffer')
      own.framebuffers.push(f)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb)
      fMain = f
    }
    const opaque = tex({ w: pw, h: ph, ...cf })
    const hw = Math.max(1, pw >> 1), hh = Math.max(1, ph >> 1), qw = Math.max(1, pw >> 2), qh = Math.max(1, ph >> 2)
    this.half = [hw, hh]
    this.quarter = [qw, qh]
    const haze = tex({ w: qw, h: qh, ...cf })
    const b1 = tex({ w: hw, h: hh, ...cf }), b1b = tex({ w: hw, h: hh, ...cf })
    const b2 = tex({ w: qw, h: qh, ...cf }), b2b = tex({ w: qw, h: qh, ...cf })
    this.t = { scene, depth, opaque, haze, b1, b1b, b2, b2b }
    this.f = {
      main: fMain, scene: fScene, opaque: fb(opaque, null), haze: fb(haze, null),
      b1: fb(b1, null), b1b: fb(b1b, null), b2: fb(b2, null), b2b: fb(b2b, null),
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }

  private freeSized(): void {
    const gl = this.gl
    for (const t of this.sized.textures) gl.deleteTexture(t)
    for (const f of this.sized.framebuffers) gl.deleteFramebuffer(f)
    for (const r of this.sized.renderbuffers) gl.deleteRenderbuffer(r)
    this.sized = { textures: [], framebuffers: [], renderbuffers: [] }
    this.t = null
    this.f = null
  }

  /** Turns the light mode on or off (the MSAA target is made again). */
  setLight(on: boolean): void {
    if (this.light === on) return
    this.light = on
    const { w, h, dpr } = this.size
    this.size.pw = 0
    this.resize(w, h, dpr)
  }

  /** A world point -> CSS px inside the canvas (no shake: the HUD does not shake). */
  toScreen(x: number, y: number, z: number): Vec2 {
    const c = this.camera
    const S = Math.sin((c.elev * Math.PI) / 180)
    const C = Math.cos((c.elev * Math.PI) / 180)
    return [this.size.w / 2 + (x - c.cx) * c.scale, this.size.h / 2 - (z * S + y * C - c.cy) * c.scale]
  }

  /** CSS px -> the point on the plane y = h under it. */
  toWorld(px: number, py: number, h = 0): Vec3 {
    const c = this.camera
    const S = Math.sin((c.elev * Math.PI) / 180)
    const C = Math.cos((c.elev * Math.PI) / 180)
    const sx = (px - this.size.w / 2) / c.scale + c.cx
    const sy = -(py - this.size.h / 2) / c.scale + c.cy
    return [sx, h, (sy - h * C) / S]
  }

  /** Brass letters for a word; dispose of the stamp when its word leaves the table. */
  stampTexture(text: string, opts?: { size?: number; spread?: number }): Stamp {
    let canvas: HTMLCanvasElement
    let aspect: number
    try {
      ({ canvas, aspect } = sdfWord(text, opts))
    } catch {
      // no 2D canvas (tests): a blank stamp as wide as the word
      canvas = document.createElement('canvas')
      aspect = Math.max(1, text.length * 0.6)
    }
    const entry: StampEntry = { canvas, tex: this.built ? texture(this.gl, { source: canvas, mips: true }) : null }
    const stamp: Stamp = {
      aspect,
      dispose: () => {
        if (entry.tex && !this.lost) this.gl.deleteTexture(entry.tex)
        this.stamps.delete(stamp)
      },
    }
    this.stamps.set(stamp, entry)
    return stamp
  }

  /** Engraves seat `i`'s plate (name, a line below, the backs of its chaos cards). */
  drawPlate(i: number, name: string, sub: string, nChaos = 0): void {
    const ctx = this.art?.labels.getContext('2d')
    if (!ctx) return
    drawPlate(ctx, i, name, sub, nChaos)
    this.labelsDirty = true
  }

  /** Paints seat `i`'s medallion (a monogram until the portraits arrive). */
  drawMedal(i: number, letter: string, tone: [string, string]): void {
    const ctx = this.art?.labels.getContext('2d')
    if (!ctx) return
    drawMedal(ctx, i, letter, tone)
    this.labelsDirty = true
  }

  /** Paints on the label atlas with a game's own painter (the 21's tags and dial); the atlas is
   * uploaded again with the next frame. Nothing happens without a 2D canvas. */
  paintLabels(paint: (ctx: CanvasRenderingContext2D) => void): void {
    const ctx = this.art?.labels.getContext('2d')
    if (!ctx) return
    paint(ctx)
    this.labelsDirty = true
  }

  /** Nothing in this frame differs from the last one drawn (`count` instances are packed): only the haze
   * and the shine of the brass, which go by the time alone, would move. */
  private same(F: Frame, count: number): boolean {
    const last = this.last
    const { time: _, draws, particles, ...rest } = F
    const how = draws.map((d) => [d.mesh, d.items.length, d.glass, d.noShadow, d.shadowMesh, d.depthWrite, d.noDepth, d.stampK, d.lensC, d.lensK])
    const key = JSON.stringify([rest, how, this.camera, this.topDown, this.size, this.light], (_k, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v))
    const stamps = draws.map((d) => d.stamp ?? null)
    const n = count * 16
    let same = particles.length === 0 && !this.labelsDirty && !this.printOld && last.key === key && last.n === n && stamps.every((st, i) => st === last.stamps[i])
    for (let i = 0; same && i < n; i++) same = Math.abs(this.inst[i]! - last.inst[i]!) < 1e-4
    if (same) return true
    last.inst.set(this.inst.subarray(0, n))
    Object.assign(last, { key, n, stamps })
    return false
  }

  private pack(draws: Draw[]): Packed[] {
    const d = this.inst
    let n = 0
    const out: Packed[] = draws.map((dr) => {
      const first = n
      for (const it of dr.items) {
        if (n >= MAX_INST) break
        const o = n * 16
        const q = it.q ?? [0, 0, 0, 1], a = it.a ?? [0, 0, 0, 0], b = it.b ?? [1, 0, 0, 0]
        d[o] = it.p[0]; d[o + 1] = it.p[1]; d[o + 2] = it.p[2]; d[o + 3] = it.s ?? 1
        d[o + 4] = q[0]; d[o + 5] = q[1]; d[o + 6] = q[2]; d[o + 7] = q[3]
        d[o + 8] = a[0]; d[o + 9] = a[1]; d[o + 10] = a[2]; d[o + 11] = a[3]
        d[o + 12] = b[0]; d[o + 13] = b[1]; d[o + 14] = b[2]; d[o + 15] = b[3]
        n++
      }
      return { first, n: n - first }
    })
    return out
  }

  private drawMesh(name: MeshName, at: Packed): void {
    const gl = this.gl
    const m = this.meshes[name]
    if (!m || !at.n) return
    gl.bindVertexArray(m.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
    const base = at.first * 64
    for (let i = 0; i < 4; i++) gl.vertexAttribPointer(4 + i, 4, gl.FLOAT, false, 64, base + i * 16)
    gl.drawElementsInstanced(gl.TRIANGLES, m.count, m.type, 0, at.n)
  }

  private common(p: Program, F: Frame): void {
    const gl = this.gl, c = this.camera
    const S = Math.sin((c.elev * Math.PI) / 180), C = Math.cos((c.elev * Math.PI) / 180)
    const L = F.lamp
    gl.uniform4f(p.u('uCam'), c.cx, c.cy, c.scale, c.roll)
    gl.uniform2f(p.u('uRes'), this.size.w, this.size.h)
    gl.uniform2f(p.u('uShake'), c.shakeX, c.shakeY)
    gl.uniform1f(p.u('uSE'), S); gl.uniform1f(p.u('uCE'), C)
    gl.uniformMatrix4fv(p.u('uLightVP'), false, this.lightVP)
    gl.uniform3f(p.u('uLamp'), L.x, L.y, L.z)
    gl.uniform1f(p.u('uLampI'), L.i)
    gl.uniform2f(p.u('uCone'), L.cosOuter, L.cosInner)
    const col = L.color ?? [1.0, 0.86, 0.66]
    gl.uniform3f(p.u('uLampC'), col[0], col[1], col[2])
    gl.uniform1f(p.u('uTime'), F.time)
    gl.uniform1f(p.u('uPx'), 1 / (c.scale * this.size.dpr))
    gl.uniform1f(p.u('uUp'), F.up ?? 0)
    gl.uniform1f(p.u('uAmb'), F.amb ?? 1)
    gl.uniform1f(p.u('uDim'), F.dim ?? 0)
    const sp = F.spotW ?? [0, 0, 1, 0]
    gl.uniform4f(p.u('uSpot'), sp[0], sp[1], sp[2], sp[3])
    const mt = F.mint ?? [0, 0, 0, 0]
    gl.uniform4f(p.u('uMint'), mt[0], mt[1], mt[2], mt[3])
    gl.uniform1i(p.u('uShadowOn'), 1)
    gl.uniform1f(p.u('uShTexel'), 1 / this.shadowSize)
    gl.uniform1f(p.u('uSpecK'), this.topDown ? TOP_DOWN_SPEC : 1)
  }

  private stampTex(dr: Draw): WebGLTexture | null {
    return (dr.stamp && this.stamps.get(dr.stamp)?.tex) || this.tex?.stampBlank || null
  }

  /** Draws one frame. Nothing is drawn while the context is lost or before init. */
  frame(F: Frame): void {
    const gl = this.gl
    const progs = this.progs, T = this.tex, t = this.t, f = this.f, shape = this.shape
    if (this.lost || !this.built || !progs || !T || !t || !f || !this.fShadow || !shape) return
    this.watchSpeed()
    const packed = this.pack(F.draws)
    const count = packed.reduce((n, p) => n + p.n, 0)
    const now = performance.now()
    if (this.same(F, count) && now - this.last.at < REST_MS) return // the canvas keeps what it shows
    this.last.at = now
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instBuf)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.inst, 0, count * 16)
    const { pw, ph } = this.size
    if (this.labelsDirty && this.art) {
      gl.bindTexture(gl.TEXTURE_2D, T.labels)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.art.labels)
      gl.generateMipmap(gl.TEXTURE_2D)
      this.labelsDirty = false
    }
    // the lamp's view, for the shadow map
    const L = F.lamp
    const view = M4.lookAt([L.x, L.y, L.z], [L.x * 0.8, 0, L.z * 0.8], [0, 0, 1])
    const proj = M4.perspective(2 * Math.atan(9.5 / L.y), 1, Math.max(1, L.y - 3), L.y + 8)
    this.lightVP = M4.mul(proj, view)
    const opaque = F.draws.map((d, i) => [d, packed[i]!] as const).filter(([d]) => !d.glass)
    const glass = F.draws.map((d, i) => [d, packed[i]!] as const).filter(([d]) => d.glass)

    // 1 the shadow map
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fShadow)
    gl.viewport(0, 0, this.shadowSize, this.shadowSize)
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true)
    gl.clear(gl.DEPTH_BUFFER_BIT)
    gl.colorMask(false, false, false, false)
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3)
    const ps = progs.shadow
    gl.useProgram(ps.p)
    this.common(ps, F)
    gl.uniform1i(ps.u('uPass'), 1)
    gl.activeTexture(gl.TEXTURE5); gl.uniform1i(ps.u('uStamp'), 5)
    for (const [dr, at] of opaque) {
      if (dr.noShadow) continue
      gl.bindTexture(gl.TEXTURE_2D, this.stampTex(dr))
      this.drawMesh(dr.shadowMesh ?? dr.mesh, at)
    }
    gl.disable(gl.POLYGON_OFFSET_FILL)
    gl.colorMask(true, true, true, true)

    // 2 the opaque meshes
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.main)
    gl.viewport(0, 0, pw, ph)
    gl.clearColor(0.004, 0.005, 0.005, 1); gl.clearDepth(1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const pm = progs.mesh
    gl.useProgram(pm.p)
    this.common(pm, F)
    gl.uniform1i(pm.u('uPass'), 0)
    const bindTo = (p: Program, unit: number, tx: WebGLTexture, name: string) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tx); gl.uniform1i(p.u(name), unit) }
    bindTo(pm, 0, T.cards, 'uCards'); bindTo(pm, 1, T.chips, 'uChips'); bindTo(pm, 3, T.labels, 'uLabels'); bindTo(pm, 4, T.shadow, 'uShadow')
    bindTo(pm, 7, T.detail, 'uDetail'); bindTo(pm, 8, T.leather, 'uLeather')
    gl.uniform2f(pm.u('uAB'), shape.a, shape.b)
    gl.uniform1f(pm.u('uExp'), shape.exp)
    // the felt's print; the one before it only while it burns
    if (this.printOld && this.printMix >= 1) { this.freeSheet(this.printOld); this.printOld = null }
    const sheet = this.print?.tex ? this.print : null
    const rect = sheet?.rect ?? [0, 0, 0, 0]
    bindTo(pm, 9, sheet?.tex ?? T.stampBlank, 'uPrint'); bindTo(pm, 10, this.printOld?.tex ?? sheet?.tex ?? T.stampBlank, 'uPrintOld')
    gl.uniform4f(pm.u('uPrintR'), rect[0], rect[1], rect[2], rect[3])
    gl.uniform1f(pm.u('uPrintMix'), this.printOld ? this.printMix : 1)
    const marks = (F.marks ?? []).slice(0, 12)
    gl.uniform1i(pm.u('uMarkN'), marks.length)
    if (marks.length) gl.uniform4fv(pm.u('uMarks'), new Float32Array(marks.flat()))
    const colors = this.art?.chipColors ?? []
    gl.uniform3fv(pm.u('uChipBody'), new Float32Array(colors.flatMap((c) => c[0])))
    gl.uniform3fv(pm.u('uChipIns'), new Float32Array(colors.flatMap((c) => c[1])))
    gl.uniform2f(pm.u('uChipGrid'), CHIP_ATLAS.cols, this.art?.chipRows ?? CHIP_ATLAS.rows)
    gl.uniform2f(pm.u('uCardGrid'), this.art?.cardCols ?? ATLAS.cols, ATLAS.rows)
    gl.activeTexture(gl.TEXTURE5); gl.uniform1i(pm.u('uStamp'), 5)
    for (const [dr, at] of opaque) {
      gl.depthMask(dr.depthWrite !== false)
      if (dr.noDepth) gl.disable(gl.DEPTH_TEST)
      else gl.enable(gl.DEPTH_TEST)
      gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, this.stampTex(dr))
      gl.uniform1f(pm.u('uStampK'), dr.stampK ?? 0)
      this.drawMesh(dr.mesh, at)
    }
    gl.depthMask(true); gl.enable(gl.DEPTH_TEST)

    // 3 copy the opaque image, then glass over it
    if (glass.length) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.main); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f.opaque)
      gl.blitFramebuffer(0, 0, pw, ph, 0, 0, pw, ph, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.main)
      const pg = progs.glass
      gl.useProgram(pg.p)
      this.common(pg, F)
      gl.uniform1i(pg.u('uPass'), 0)
      bindTo(pg, 4, T.shadow, 'uShadow'); bindTo(pg, 6, t.opaque, 'uOpaque')
      gl.uniform2f(pg.u('uViewPx'), pw, ph)
      gl.disable(gl.BLEND)
      for (const [dr, at] of glass) {
        gl.uniform2f(pg.u('uLensC'), dr.lensC?.[0] ?? 0.5, dr.lensC?.[1] ?? 0.5)
        gl.uniform1f(pg.u('uLensK'), dr.lensK ?? 1)
        gl.depthMask(Boolean(dr.depthWrite))
        this.drawMesh(dr.mesh, at)
      }
      gl.depthMask(true)
      gl.enable(gl.BLEND)
    }

    // 4 particles
    const parts = this.light ? F.particles.filter((_, i) => i % 4 === 0) : F.particles
    if (parts.length && this.partVao) {
      const pd = this.partData
      let n = 0
      for (const p of parts) {
        if (n >= MAX_PARTS) break
        if (this.light && (p.kind === 0 || p.kind === 5 || p.kind === 6 || p.kind === 8)) continue // no dust or smoke
        const o = n * 12
        pd[o] = p.x; pd[o + 1] = p.y; pd[o + 2] = p.z; pd[o + 3] = p.size
        pd[o + 4] = p.r; pd[o + 5] = p.g; pd[o + 6] = p.bb; pd[o + 7] = p.a
        pd[o + 8] = p.kind; pd[o + 9] = p.sx ?? 0; pd[o + 10] = p.sy ?? 0; pd[o + 11] = p.rot ?? 0
        n++
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuf)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, pd, 0, n * 12)
      const pp = progs.part
      gl.useProgram(pp.p)
      const c = this.camera
      gl.uniform4f(pp.u('uCam'), c.cx, c.cy, c.scale, c.roll); gl.uniform2f(pp.u('uRes'), this.size.w, this.size.h); gl.uniform2f(pp.u('uShake'), c.shakeX, c.shakeY)
      gl.uniform1f(pp.u('uSE'), Math.sin((c.elev * Math.PI) / 180)); gl.uniform1f(pp.u('uCE'), Math.cos((c.elev * Math.PI) / 180))
      gl.uniform1f(pp.u('uTime'), F.time)
      gl.uniform3f(pp.u('uLamp'), L.x, L.y, L.z); gl.uniform1f(pp.u('uLampI'), L.i); gl.uniform2f(pp.u('uCone'), L.cosOuter, L.cosInner)
      gl.depthMask(false)
      gl.bindVertexArray(this.partVao)
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n)
      gl.depthMask(true)
    }
    gl.disable(gl.BLEND)

    // resolve the MSAA target
    if (this.samples) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.main); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, f.scene)
      gl.blitFramebuffer(0, 0, pw, ph, 0, 0, pw, ph, gl.COLOR_BUFFER_BIT, gl.NEAREST)
      gl.blitFramebuffer(0, 0, pw, ph, 0, 0, pw, ph, gl.DEPTH_BUFFER_BIT, gl.NEAREST)
    }
    gl.disable(gl.DEPTH_TEST)
    gl.bindVertexArray(this.vaoFull)
    const [hw, hh] = this.half, [qw, qh] = this.quarter
    const P = F.post
    const c = this.camera
    // 5 light in the smoke
    const hazeOn = !this.light && (P.haze ?? 0) > 0.001
    if (hazeOn) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.haze); gl.viewport(0, 0, qw, qh)
      const ph_ = progs.haze
      gl.useProgram(ph_.p)
      bindTo(ph_, 0, t.depth, 'uDepth')
      gl.uniform2f(ph_.u('uRes'), qw, qh); gl.uniform2f(ph_.u('uFull'), this.size.w, this.size.h)
      gl.uniform4f(ph_.u('uCam'), c.cx, c.cy, c.scale, c.roll); gl.uniform2f(ph_.u('uShake'), c.shakeX, c.shakeY)
      gl.uniform1f(ph_.u('uSE'), Math.sin((c.elev * Math.PI) / 180)); gl.uniform1f(ph_.u('uCE'), Math.cos((c.elev * Math.PI) / 180))
      gl.uniform1f(ph_.u('uTime'), F.time)
      gl.uniform3f(ph_.u('uLamp'), L.x, L.y, L.z); gl.uniform1f(ph_.u('uLampI'), L.i); gl.uniform2f(ph_.u('uCone'), L.cosOuter, L.cosInner)
      const lc = L.color ?? [1.0, 0.86, 0.66]
      gl.uniform3f(ph_.u('uLampC'), lc[0], lc[1], lc[2]); gl.uniform1f(ph_.u('uHaze'), P.haze ?? 0); gl.uniform1f(ph_.u('uCutZ'), P.cutZ ?? -99)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    // 6 bloom
    const bloomOn = !this.light && P.bloom > 0
    if (bloomOn) {
      const pb = progs.bright
      gl.useProgram(pb.p)
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.b1); gl.viewport(0, 0, hw, hh)
      bindTo(pb, 0, t.scene, 'uS')
      gl.uniform2f(pb.u('uRes'), hw, hh); gl.uniform1f(pb.u('uTh'), P.threshold ?? 0.9)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      const blur = (src: WebGLTexture, dst: WebGLFramebuffer, w: number, h: number, dx: number, dy: number) => {
        const p = progs.blur
        gl.useProgram(p.p); gl.bindFramebuffer(gl.FRAMEBUFFER, dst); gl.viewport(0, 0, w, h)
        bindTo(p, 0, src, 'uS'); gl.uniform2f(p.u('uRes'), w, h); gl.uniform2f(p.u('uDir'), dx, dy); gl.drawArrays(gl.TRIANGLES, 0, 3)
      }
      blur(t.b1, f.b1b, hw, hh, 1.5, 0); blur(t.b1b, f.b1, hw, hh, 0, 1.5)
      blur(t.b1, f.b2, qw, qh, 2.5, 0); blur(t.b2, f.b2b, qw, qh, 0, 2.5); blur(t.b2b, f.b2, qw, qh, 3.5, 0); blur(t.b2, f.b2b, qw, qh, 0, 3.5)
    }
    // 7 the post, to the screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, pw, ph)
    const pp = progs.post
    gl.useProgram(pp.p)
    bindTo(pp, 0, t.scene, 'uS'); bindTo(pp, 1, t.b1, 'uB1'); bindTo(pp, 2, t.b2b, 'uB2'); bindTo(pp, 3, t.haze, 'uHz')
    gl.uniform2f(pp.u('uRes'), pw, ph)
    const dpr = this.size.dpr
    const waves = (P.waves ?? []).slice(0, 4)
    gl.uniform1i(pp.u('uWaveN'), waves.length)
    if (waves.length) gl.uniform4fv(pp.u('uWave'), new Float32Array(waves.flatMap((w) => [w[0] * dpr, w[1] * dpr, w[2] * dpr, w[3]])))
    const fl = P.flash ?? [0, 0, 0, 0]
    gl.uniform4f(pp.u('uFlash'), fl[0], fl[1], fl[2], fl[3])
    gl.uniform1f(pp.u('uBloom'), bloomOn ? P.bloom : 0)
    gl.uniform1f(pp.u('uSat'), P.sat ?? 1); gl.uniform1f(pp.u('uExpo'), P.expo ?? 1)
    gl.uniform1f(pp.u('uBars'), P.bars ?? 0); gl.uniform1f(pp.u('uVig'), P.vig ?? 0.9); gl.uniform1f(pp.u('uVigLow'), P.vigLow ?? 0)
    gl.uniform1f(pp.u('uHazeOn'), hazeOn ? 1 : 0)
    gl.uniform1f(pp.u('uSharp'), dpr >= 1.75 ? 0.35 : 0.6)
    const sp = P.spotPx ?? [0, 0, 1, 0]
    gl.uniform4f(pp.u('uSpotPx'), sp[0] * dpr, sp[1] * dpr, sp[2] * dpr, sp[3])
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  /** The mockup's rule: 180 frames in a row slower than 1/22 s turn the light mode on for good. */
  private watchSpeed(): void {
    const now = typeof performance === 'undefined' ? 0 : performance.now()
    const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 0
    this.lastFrame = now
    if (this.light || dt <= 0 || dt > 1) return // a hidden tab is not a slow GPU
    this.slow = dt > SLOW_FRAME ? this.slow + 1 : 0
    if (this.slow > SLOW_RUN) this.setLight(true)
  }

  dispose(): void {
    const gl = this.gl
    this.canvas.removeEventListener('webglcontextlost', this.onLost)
    this.canvas.removeEventListener('webglcontextrestored', this.onBack)
    for (const s of [...this.stamps.keys()]) s.dispose()
    this.freeSheet(this.print)
    this.freeSheet(this.printOld)
    this.print = this.printOld = null
    if (!this.lost) {
      this.freeSized()
      for (const m of Object.values(this.meshes)) if (m) this.freeMesh(m)
      if (this.progs) for (const p of Object.values(this.progs)) deleteProgram(gl, p)
      for (const t of this.fixed.textures) gl.deleteTexture(t)
      for (const b of this.fixed.buffers) gl.deleteBuffer(b)
      for (const v of this.fixed.vaos) gl.deleteVertexArray(v)
      for (const f of this.fixed.framebuffers) gl.deleteFramebuffer(f)
    }
    this.meshes = {}
    this.progs = null
    this.tex = null
    this.fixed = { textures: [], buffers: [], vaos: [], framebuffers: [] }
    this.built = false
  }
}

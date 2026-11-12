/** Small WebGL2 helpers for the poker table's engine: programs with a uniform cache, textures and
 * framebuffers. */

export interface Program {
  p: WebGLProgram
  /** A uniform's location, looked up once. */
  u(name: string): WebGLUniformLocation | null
  name: string
  shaders: WebGLShader[]
}

function shader(gl: WebGL2RenderingContext, type: number, src: string, name: string): WebGLShader {
  const s = gl.createShader(type)
  if (!s) throw new Error(`shader ${name}: no shader`)
  gl.shaderSource(s, src)
  gl.compileShader(s)
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s)
    gl.deleteShader(s)
    throw new Error(`shader ${name}: ${log}`)
  }
  return s
}

export function program(gl: WebGL2RenderingContext, vs: string, fs: string, name: string): Program {
  const p = gl.createProgram()
  if (!p) throw new Error(`program ${name}: no program`)
  const shaders = [shader(gl, gl.VERTEX_SHADER, vs, `${name}.vs`), shader(gl, gl.FRAGMENT_SHADER, fs, `${name}.fs`)]
  for (const s of shaders) gl.attachShader(p, s)
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`link ${name}: ${gl.getProgramInfoLog(p)}`)
  const cache = new Map<string, WebGLUniformLocation | null>()
  const u = (n: string) => {
    if (!cache.has(n)) cache.set(n, gl.getUniformLocation(p, n))
    return cache.get(n) ?? null
  }
  return { p, u, name, shaders }
}

export function deleteProgram(gl: WebGL2RenderingContext, prog: Program): void {
  for (const s of prog.shaders) gl.deleteShader(s)
  gl.deleteProgram(prog.p)
}

export interface TextureOptions {
  source?: TexImageSource
  w?: number
  h?: number
  data?: ArrayBufferView | null
  internal?: number
  format?: number
  type?: number
  mips?: boolean
  filter?: number
  wrap?: number
  aniso?: number
}

export function texture(gl: WebGL2RenderingContext, o: TextureOptions): WebGLTexture {
  const t = gl.createTexture()
  if (!t) throw new Error('texture: none')
  gl.bindTexture(gl.TEXTURE_2D, t)
  const internal = o.internal ?? gl.RGBA8
  const format = o.format ?? gl.RGBA
  const type = o.type ?? gl.UNSIGNED_BYTE
  if (o.source) gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, type, o.source)
  else gl.texImage2D(gl.TEXTURE_2D, 0, internal, o.w ?? 1, o.h ?? 1, 0, format, type, o.data ?? null)
  const minF = o.mips ? gl.LINEAR_MIPMAP_LINEAR : (o.filter ?? gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minF)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, o.filter ?? gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, o.wrap ?? gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, o.wrap ?? gl.CLAMP_TO_EDGE)
  if (o.mips) gl.generateMipmap(gl.TEXTURE_2D)
  if (o.aniso) {
    const ext = gl.getExtension('EXT_texture_filter_anisotropic')
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(o.aniso, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number))
  }
  return t
}

export function fbo(gl: WebGL2RenderingContext, color: WebGLTexture | null, depth: WebGLTexture | null): WebGLFramebuffer {
  const f = gl.createFramebuffer()
  if (!f) throw new Error('framebuffer: none')
  gl.bindFramebuffer(gl.FRAMEBUFFER, f)
  if (color) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0)
  if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return f
}

/**
 * The painted vortex behind the room (DESIGN.md §4, SwirlBackground). A small fragment shader
 * drawn at a fraction of the screen resolution and scaled up pixelated: it reads as moving
 * pixel paint and costs almost nothing on a phone GPU.
 */

export type Rgb = [number, number, number]

const DEFAULT_PALETTE: Record<'a' | 'b' | 'c', string> = { a: '#2a0f3d', b: '#0e3b2e', c: '#3a1459' }

/**
 * Brightest linear luminance any swirl pixel may reach, so Chalk text laid directly on the
 * swirl keeps WCAG AA (asserted in contrast.test.ts). The CRT film under the plates only darkens.
 */
export const MAX_SWIRL_LUMINANCE = 0.12

/** Canvas pixels per CSS pixel: 1/6 gives the chunky pixel-paint look. */
const RESOLUTION = 1 / 6
const FRAME_MS = 1000 / 30

export function parseHexColor(value: string): Rgb | null {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value.trim())
  if (!match) return null
  return [parseInt(match[1]!, 16) / 255, parseInt(match[2]!, 16) / 255, parseInt(match[3]!, 16) / 255]
}

/** Reads --color-swirl-{a,b,c} so cosmetic themes can repaint the swirl. */
export function readSwirlPalette(element: Element = document.documentElement): [Rgb, Rgb, Rgb] {
  const style = getComputedStyle(element)
  const pick = (key: 'a' | 'b' | 'c'): Rgb =>
    parseHexColor(style.getPropertyValue(`--color-swirl-${key}`)) ?? parseHexColor(DEFAULT_PALETTE[key])!
  return [pick('a'), pick('b'), pick('c')]
}

const VERTEX = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`

// Polar twist + a few rounds of domain warping, posterized into paint bands.
const FRAGMENT = `
precision mediump float;
#define MAX_LUMINANCE ${MAX_SWIRL_LUMINANCE.toFixed(2)}
uniform vec2 u_res;
uniform float u_time;
uniform vec3 u_a;
uniform vec3 u_b;
uniform vec3 u_c;

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * u_res) / min(u_res.x, u_res.y);
  float r = length(uv);
  float twist = atan(uv.y, uv.x) + 3.2 * r - 0.1 * u_time;
  vec2 p = vec2(cos(twist), sin(twist)) * r * 2.4;
  for (int i = 0; i < 3; i++) {
    p += 0.45 * vec2(sin(p.y * 1.9 + u_time * 0.21), cos(p.x * 1.6 - u_time * 0.17));
  }
  float paint = 0.5 + 0.5 * sin(p.x * 1.3 + p.y * 1.7);
  float band = floor(paint * 5.0) / 4.0;
  float arms = 0.5 + 0.5 * sin(4.0 * twist + r * 6.0);
  vec3 color = mix(u_a, u_b, band);
  color = mix(color, u_c, arms * 0.5);
  // The approved hues are very dark: light the paint bands so the swirl reads...
  color *= 0.9 + 1.6 * band * (0.55 + 0.45 * arms);
  color *= 1.0 - 0.35 * smoothstep(0.45, 1.3, r);
  // ...but cap the luminance, so Chalk text on the swirl keeps at least 5.5:1 (DESIGN.md §2).
  vec3 linear = pow(color, vec3(2.2));
  float luminance = dot(linear, vec3(0.2126, 0.7152, 0.0722));
  color *= pow(min(1.0, MAX_LUMINANCE / max(luminance, 1e-4)), 1.0 / 2.2);
  gl_FragColor = vec4(color, 1.0);
}
`

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader)
    return null
  }
  return shader
}

interface Linked {
  program: WebGLProgram
  shaders: [WebGLShader, WebGLShader]
}

function link(gl: WebGLRenderingContext): Linked | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
  const program = vertex && fragment ? gl.createProgram() : null
  if (program && vertex && fragment) {
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    if (gl.getProgramParameter(program, gl.LINK_STATUS)) return { program, shaders: [vertex, fragment] }
  }
  gl.deleteProgram(program)
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  return null
}

function webgl(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
  try {
    return canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' })
  } catch {
    return null
  }
}

/**
 * Draws the swirl into a canvas of its own, appended to `host`. Returns a stop function that
 * frees every GPU object, loses the context and removes the canvas (browsers cap live WebGL
 * contexts, and each page mount would otherwise leak one). Returns null when WebGL is
 * unavailable, and calls `onLost` when the GPU drops the context (iOS under memory pressure),
 * so the caller can switch to its CSS fallback. With `still`, draws one frame only.
 */
export function startSwirl(
  host: HTMLElement,
  { still, onLost }: { still: boolean; onLost?: () => void },
): (() => void) | null {
  const canvas = document.createElement('canvas')
  canvas.className = 'absolute inset-0 size-full [image-rendering:pixelated]'
  const gl = webgl(canvas)
  const linked = gl ? link(gl) : null
  if (!gl || !linked) return null
  host.append(canvas)

  gl.useProgram(linked.program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(linked.program, 'a_pos')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const [a, b, c] = readSwirlPalette()
  gl.uniform3fv(gl.getUniformLocation(linked.program, 'u_a'), a)
  gl.uniform3fv(gl.getUniformLocation(linked.program, 'u_b'), b)
  gl.uniform3fv(gl.getUniformLocation(linked.program, 'u_c'), c)
  const resolution = gl.getUniformLocation(linked.program, 'u_res')
  const time = gl.getUniformLocation(linked.program, 'u_time')

  const resize = () => {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * RESOLUTION))
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * RESOLUTION))
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(resolution, canvas.width, canvas.height)
  }
  const draw = (seconds: number) => {
    gl.uniform1f(time, seconds)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  // requestAnimationFrame already pauses in hidden tabs; throttled to 30 fps. A still swirl
  // draws a fixed phase (a composed image rather than frame zero) and redraws on resize.
  let frame = 0
  let last = -Infinity
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    if (now - last < FRAME_MS) return
    last = now
    draw(now / 1000)
  }
  const onResize = () => {
    resize()
    if (still) draw(40)
  }
  const halt = () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', onResize)
  }
  const lost = (event: Event) => {
    event.preventDefault()
    halt()
    canvas.remove()
    onLost?.()
  }
  canvas.addEventListener('webglcontextlost', lost)
  window.addEventListener('resize', onResize)
  resize()
  if (still) draw(40)
  else frame = requestAnimationFrame(loop)

  return () => {
    halt()
    canvas.removeEventListener('webglcontextlost', lost)
    gl.deleteBuffer(buffer)
    gl.deleteProgram(linked.program)
    linked.shaders.forEach((shader) => gl.deleteShader(shader))
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    canvas.remove()
  }
}

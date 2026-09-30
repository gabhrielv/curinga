/**
 * The painted vortex behind the room (DESIGN.md §4, SwirlBackground). A small fragment shader
 * drawn at a fraction of the screen resolution and scaled up pixelated: it reads as moving
 * pixel paint and costs almost nothing on a phone GPU.
 */

export type Rgb = [number, number, number]

const DEFAULT_PALETTE: Record<'a' | 'b' | 'c', string> = { a: '#2a0f3d', b: '#0e3b2e', c: '#3a1459' }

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
#define MAX_LUMINANCE 0.12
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

function program(gl: WebGLRenderingContext): WebGLProgram | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
  const linked = vertex && fragment ? gl.createProgram() : null
  if (!linked || !vertex || !fragment) return null
  gl.attachShader(linked, vertex)
  gl.attachShader(linked, fragment)
  gl.linkProgram(linked)
  return gl.getProgramParameter(linked, gl.LINK_STATUS) ? linked : null
}

function webgl(canvas: HTMLCanvasElement): WebGLRenderingContext | null {
  try {
    return canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' })
  } catch {
    return null
  }
}

/**
 * Starts drawing into `canvas`. Returns a stop function, or null when WebGL is unavailable
 * (the caller keeps its CSS fallback). With `still`, draws a single frame and stops.
 */
export function startSwirl(canvas: HTMLCanvasElement, { still }: { still: boolean }): (() => void) | null {
  const gl = webgl(canvas)
  const shaders = gl ? program(gl) : null
  if (!gl || !shaders) return null

  gl.useProgram(shaders)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(shaders, 'a_pos')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)

  const [a, b, c] = readSwirlPalette()
  gl.uniform3fv(gl.getUniformLocation(shaders, 'u_a'), a)
  gl.uniform3fv(gl.getUniformLocation(shaders, 'u_b'), b)
  gl.uniform3fv(gl.getUniformLocation(shaders, 'u_c'), c)
  const resolution = gl.getUniformLocation(shaders, 'u_res')
  const time = gl.getUniformLocation(shaders, 'u_time')

  const resize = () => {
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * RESOLUTION))
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * RESOLUTION))
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(resolution, canvas.width, canvas.height)
  }
  // A fixed phase for the still frame, so it is a composed image rather than frame zero.
  const draw = (seconds: number) => {
    gl.uniform1f(time, seconds)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  resize()
  if (still) {
    draw(40)
    const redraw = () => {
      resize()
      draw(40)
    }
    window.addEventListener('resize', redraw)
    return () => window.removeEventListener('resize', redraw)
  }

  // requestAnimationFrame already pauses in hidden tabs; throttled to 30 fps.
  let frame = 0
  let last = -Infinity
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop)
    if (now - last < FRAME_MS) return
    last = now
    draw(now / 1000)
  }
  window.addEventListener('resize', resize)
  frame = requestAnimationFrame(loop)
  return () => {
    cancelAnimationFrame(frame)
    window.removeEventListener('resize', resize)
  }
}

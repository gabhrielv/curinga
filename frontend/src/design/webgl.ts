let answer: boolean | null = null

/** Whether this browser draws WebGL 2 (the engine tables): probed once on a throwaway canvas, whose
 * context is let go at once, and the answer kept. A phone without it plays the 21 on today's table. */
export function hasWebGL2(): boolean {
  if (answer !== null) return answer
  try {
    const gl = document.createElement('canvas').getContext('webgl2')
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    answer = gl !== null
  } catch {
    answer = false
  }
  return answer
}

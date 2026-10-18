/** The table's orthographic camera, shared by the renderer, the baker and the scene.
 *
 * SE is how deep the board plane runs on screen: the phone stretches it into its spare height.
 * SR is the camera's own sine, kept for the light and view directions, so a stretched board is lit
 * exactly as before. CE is the cosine of the elevation. */
export const camera = {
  SE: Math.sin((46 * Math.PI) / 180),
  CE: Math.cos((46 * Math.PI) / 180),
  SR: Math.sin((46 * Math.PI) / 180),
}

export function setElevation(deg: number, depth = 1): void {
  camera.SR = Math.sin((deg * Math.PI) / 180)
  camera.SE = camera.SR * depth
  camera.CE = Math.cos((deg * Math.PI) / 180)
}

export const DESK_ELEV = 46
export const PHONE_ELEV = 56
/** The phone board may run up to 15% deeper, into the height the bands leave spare. */
export const PHONE_DEPTH = 1.15
/** The table top, below the board plane. */
export const TABLE = -0.36

/* The baking worker: bakes each job the page sends (bakeSprite.ts) and hands the textures back
   without copying them. */

import type { BakeJob } from './bake'
import { bake } from './bakeSprite'

self.onmessage = (e: MessageEvent<BakeJob>) => {
  const out = bake(e.data)
  const buffers: ArrayBuffer[] = [out.t0.buffer as ArrayBuffer, out.t1.buffer as ArrayBuffer]
  if (out.t2) buffers.push(out.t2.buffer as ArrayBuffer)
  ;(self as unknown as Worker).postMessage(out, buffers)
}

import { lazy, Suspense } from 'react'
import { ChunkBoundary } from '../app/ChunkBoundary'
import { TableLoading } from '../games/TableLoading'

// the desk (GSAP, its papers) loads only for whoever opens a run
const RunPage = lazy(() => import('./RunPage').then((m) => ({ default: m.RunPage })))

export function Solo() {
  return (
    <ChunkBoundary fallback={<TableLoading failed />}>
      <Suspense fallback={<TableLoading />}><RunPage /></Suspense>
    </ChunkBoundary>
  )
}

import { Component, type ReactNode } from 'react'
import { LOCAL } from '../local/flag'
import { reload } from './reload'

const KEY = 'curinga.reloaded'
/** A page that reloaded this recently and still has no file will not get it by reloading. */
const JUST_NOW_MS = 60_000

/** True the first time in a while: the mark outlives the reload. */
function mayReload(): boolean {
  try {
    if (Date.now() - Number(sessionStorage.getItem(KEY)) < JUST_NOW_MS) return false
    sessionStorage.setItem(KEY, String(Date.now()))
    return true
  } catch {
    return false // nowhere to leave the mark: it could reload with no end
  }
}

/** Code loaded on demand (the chess table) that fails to arrive, after a deploy or on a bad network:
 * a way out instead of the router's error page. With no server it reloads once by itself: the game
 * comes back where it was. */
export class ChunkBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean; reloading: boolean }> {
  state = { failed: false, reloading: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  componentDidCatch(): void {
    if (!LOCAL || !navigator.onLine || !mayReload()) return // offline, the browser's own error would take its place
    this.setState({ reloading: true })
    reload()
  }

  render(): ReactNode {
    if (this.state.reloading) return null
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

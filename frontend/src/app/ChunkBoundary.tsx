import { Component, type ReactNode } from 'react'

/** Code loaded on demand (the chess table) that fails to arrive, after a deploy or on a bad network:
 * a way out instead of the router's error page. */
export class ChunkBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true }
  }

  render(): ReactNode {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

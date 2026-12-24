/** A development page (/dev/chess, dev builds only): the chess table on the server's views from the
 * fixtures (backend/scripts/chess_view_fixtures.py), to look at it and to take its pictures, the room's
 * pause button included.
 *   ?s=<scenario>&v=<view index>   start at that view (default three_cards, its first view)
 *   ?name=<name>   the other side's, to see a long one
 *   →   tells the next view;   what the table sends lands in window.__chessSent */

import { useEffect, useState } from 'react'
import { BevelButton } from '../../../design/BevelButton'
import type { ActionPayload } from '../../../net/protocol'
import { ChessTable } from '../ChessTable'
import { CARD_SCENARIOS, type CardScenario, SCENARIOS, type Scenario } from '../scene/harness'

declare global {
  interface Window { __chessSent?: ActionPayload[] }
}

export function DevChess() {
  const params = new URLSearchParams(window.location.search)
  const name = params.get('s') ?? 'three_cards'
  const { views } = CARD_SCENARIOS[name as CardScenario] ?? SCENARIOS[name as Scenario] ?? CARD_SCENARIOS.three_cards
  const [index, setIndex] = useState(Math.min(Number(params.get('v') ?? 0), views.length - 1))
  useEffect(() => {
    window.__chessSent = []
    const onKey = (e: KeyboardEvent) => { if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, views.length - 1)) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [views.length])
  return (
    <ChessTable view={views[index]!} names={['Você', params.get('name') ?? 'Bia']} botLevel={params.has('friend') ? null : 'club'} onAction={(action) => window.__chessSent?.push(action)}
      toolbar={<BevelButton size="sm" variant="secondary">Pausar</BevelButton>} />
  )
}

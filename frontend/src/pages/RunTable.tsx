/** The table of a run's fight: the game's own, with the run's pause on it. */

import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { ChunkBoundary } from '../app/ChunkBoundary'
import { SalleRoom } from '../design/SalleRoom'
import { BlackjackTable } from '../games/blackjack/BlackjackTable'
import { TableLoading } from '../games/TableLoading'
import type { ErrorInfo } from '../net/errors'
import type { ActionPayload, RunView } from '../net/protocol'
import { stopOf } from '../run/desk/geometry'
import type { MatchExtras, MatchSnapshot } from '../stores/match'
import { TABLES, useEngine } from './runTables'

const ChessTable = lazy(TABLES.chess)
const PokerTable = lazy(TABLES.poker)
const BlackjackEngineTable = lazy(TABLES.blackjack)

interface Props {
  fight: MatchSnapshot
  /** The run as it was when I sat down. */
  run: RunView
  /** What the table calls me. */
  me: string
  extras: MatchExtras | null
  refused: ErrorInfo | null
  reconnecting: boolean
  onAction: (action: ActionPayload) => void
  /** Out of the fight, which waits. */
  onLeave: () => void
  /** Back to the desk, the fight over. */
  onAccount: () => void
}

export function RunTable({ fight, run, me, extras, refused, reconnecting, onAction, onLeave, onAccount }: Props) {
  const { t } = useTranslation()
  const { view } = fight
  const engine = useEngine(view.game)
  const foes = stopOf(run, run.path.at(-1))?.foes ?? []
  const boss = run.path.at(-1) === 'boss'
  const names = [me, ...foes.map((foe) => t(boss ? `run.bosses.${foe.name}.name` : `run.foes.${view.game}.${foe.name}.name`))]
  const over = view.phase === 'over'
  const props = {
    names, refused, onAction: over ? undefined : onAction,
    run: { view: run, onLeave }, leave: over ? { label: t('run.fight.see'), onLeave: onAccount } : undefined,
  }
  if (view.game === 'blackjack' && !engine) {
    // its way out stands on the bar of my decisions
    return (
      <div className="fixed inset-0 z-30 isolate overflow-y-auto px-7 py-5 sm:px-10">
        <SalleRoom />
        <div className="mx-auto max-w-5xl"><BlackjackTable view={view} rewards {...props} onAction={onAction} /></div>
      </div>
    )
  }
  return (
    <ChunkBoundary fallback={<TableLoading failed />}>
      <Suspense fallback={<TableLoading />}>
        {view.game === 'blackjack' && <BlackjackEngineTable view={view} reconnecting={reconnecting} {...props} />}
        {view.game === 'poker' && <PokerTable view={view} reconnecting={reconnecting} {...props} />}
        {view.game === 'chess' && (
          <ChessTable view={view} reconnecting={reconnecting} botLevel={foes[0]?.style} analysis={extras?.matchId === fight.id ? extras.analysis : null} {...props} />
        )}
      </Suspense>
    </ChunkBoundary>
  )
}

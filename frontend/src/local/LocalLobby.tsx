import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import { BevelButton } from '../design/BevelButton'
import { Panel } from '../design/Panel'
import type { RoomConfig } from '../games/config'
import { RoomConfigForm } from '../games/RoomConfigForm'

/** What the room is between two matches when there is nobody to invite. */
export function LocalLobby({ config, over, onPlay }: { config: RoomConfig; over: boolean; onPlay: (config?: RoomConfig) => void }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState(false)
  return (
    <Panel className="flex flex-col gap-4">
      {!over && <p role="status">{t('local.match.gone')}</p>}
      {editing ? (
        <RoomConfigForm initial={config} submitLabel={t('local.match.play')} onSubmit={onPlay} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <BevelButton size="lg" onClick={() => onPlay()}>{t('local.match.again')}</BevelButton>
          <BevelButton variant="secondary" onClick={() => setEditing(true)}>{t('local.match.rules')}</BevelButton>
        </div>
      )}
      <Home />
    </Panel>
  )
}

/** The match of this address is not in the save any more. */
export function NoMatch() {
  const { t } = useTranslation()
  return <Panel className="mx-auto mt-6 flex max-w-sm flex-col gap-3"><p role="status">{t('local.match.gone')}</p><Home /></Panel>
}

function Home() {
  const { t } = useTranslation()
  return <Link to="/" className="inline-flex min-h-11 items-center self-start font-display underline underline-offset-4">{t('notFound.back')}</Link>
}

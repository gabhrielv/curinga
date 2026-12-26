import { useMutation, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { useMe } from '../app/session'
import { BevelButton } from '../design/BevelButton'
import { Panel } from '../design/Panel'
import { PlayingCard } from '../design/PlayingCard'
import { DEFAULT_CONFIGS, GAMES, type Game, type RoomConfig } from '../games/config'
import { RoomConfigForm } from '../games/RoomConfigForm'
import { LOCAL } from '../local/flag'
import { LocalLoading } from '../local/LocalGate'
import { localStatus } from '../local/status'
import { lastTable } from '../local/table'
import { api, unwrap } from '../net/api'
import { errorText } from '../net/errors'
import { RunCard } from './RunCard'

export function HubPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { data: me } = useMe()
  const id = useId()
  const [creating, setCreating] = useState(false)
  const [game, setGame] = useState<Game>('blackjack')
  const create = useMutation({
    mutationFn: (config: RoomConfig) => unwrap(api.POST('/api/rooms', { body: { config } })),
    onSuccess: (room) => navigate(`/r/${room.token}`, LOCAL ? { state: { start: true } } : undefined),
  })
  // it moves on while I am away from here: never told from memory
  const current = useQuery({ queryKey: ['runs', 'current'], queryFn: () => unwrap(api.GET('/api/runs/current')), gcTime: 0, staleTime: 0 })
  const going = current.data ?? null
  const [table] = useState(() => (LOCAL ? lastTable() : null))
  const match = useQuery({
    queryKey: ['table', table],
    queryFn: () => unwrap(api.GET('/api/rooms/{token}', { params: { path: { token: table! } } })),
    enabled: table !== null,
    retry: false,
    gcTime: 0,
  })
  const inPlay = match.data?.match_in_progress ? match.data : null
  const waiting = localStatus((s) => LOCAL && s.phase === 'loading') && create.isPending
  const words = LOCAL ? { title: t('local.match.title'), hint: t('local.match.hint'), open: t('local.match.choose'), create: t('local.match.play') }
    : { title: t('hub.createRoom'), hint: t('hub.createRoomHint'), open: t('room.create'), create: t('room.create') }
  const card = <RunCard run={current.isPending ? undefined : going} />

  return (
    <div className="flex flex-col gap-6">
      {waiting && <LocalLoading />}
      <div>
        <h1 className="font-display text-[clamp(2rem,6vw,2.75rem)] leading-tight [overflow-wrap:anywhere]">{LOCAL ? t('local.greeting') : t('hub.hello', { name: me?.username ?? '' })}</h1>
        <p>{t('app.tagline')}</p>
      </div>
      <div className="grid gap-x-4 gap-y-7 md:grid-cols-[3fr_2fr]">
        {going && card}
        <Panel tone="felt" role="region" aria-labelledby={id} className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id={id} className="font-display text-xl tracking-wide">{words.title}</h2>
              <p className="text-ivory-dim">{words.hint}</p>
            </div>
            <div aria-hidden className="flex shrink-0 -space-x-5">
              <div className="-rotate-6"><PlayingCard card="AS" size="sm" /></div>
              <div className="rotate-6"><PlayingCard card="JH" size="sm" /></div>
            </div>
          </div>
          {creating ? (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-sm">{t('hub.game')}</legend>
                <div className="grid grid-cols-3 gap-2">
                  {GAMES.map((g) => (
                    <BevelButton key={g} size="sm" aria-pressed={game === g} variant={game === g ? 'primary' : 'secondary'}
                      onClick={() => setGame(g)}>
                      {t(`games.${g}`)}
                    </BevelButton>
                  ))}
                </div>
              </fieldset>
              {/* One form per game: switching games starts from that game's defaults. */}
              <RoomConfigForm key={game} initial={DEFAULT_CONFIGS[game]} submitLabel={words.create} busy={create.isPending}
                onSubmit={(config) => create.mutate(config)} />
            </>
          ) : (
            <>
              {inPlay && (
                <BevelButton onClick={() => navigate(`/r/${table}`)}>{t('local.match.goOn', { game: t(`games.${inPlay.game}`) })}</BevelButton>
              )}
              <BevelButton variant={inPlay ? 'secondary' : 'primary'} onClick={() => setCreating(true)}>{words.open}</BevelButton>
            </>
          )}
          {create.error && <p role="alert" className="text-sm text-danger">{errorText(t, create.error)}</p>}
        </Panel>
        {!going && card}
      </div>
    </div>
  )
}

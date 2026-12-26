import { useQuery } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { BevelButton } from '../design/BevelButton'
import { CONTROL, FIELD } from '../design/fields'
import { LOCAL } from '../local/flag'
import { api, unwrap } from '../net/api'
import { eventName, type EventsMode, type PokerRoomConfig, type RoomConfig } from './config'

const MODES: EventsMode[] = ['off', 'chosen', 'random', 'draft']
/** Chess and poker play their chaos on or off (spec F3 §3.1, F2 §3.1); only the 21 picks or drafts its cards. */
const ON_OFF_MODES: EventsMode[] = ['off', 'random']
const MODE_KEY: Record<EventsMode, string> = {
  off: 'room.eventsOff', chosen: 'room.eventsChosen', random: 'room.eventsRandom', draft: 'room.eventsDraft',
}
const SPEEDS: PokerRoomConfig['blind_speed'][] = ['slow', 'normal', 'turbo']

/** The host's room setup for either game; the cards list shows only the room's game. */
export function RoomConfigForm({ initial, submitLabel, busy, onSubmit }: {
  initial: RoomConfig
  submitLabel: string
  busy?: boolean
  onSubmit: (config: RoomConfig) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [config, setConfig] = useState<RoomConfig>(initial)
  const catalog = useQuery({
    queryKey: ['events', config.game],
    queryFn: () => unwrap(api.GET('/api/events', { params: { query: { game: config.game } } })),
  })
  const cards = (catalog.data ?? []).filter((card) => card.game === config.game)
  const invalid = config.events_mode === 'chosen' && config.chosen_events.length === 0

  const toggle = (card: string) =>
    setConfig((c) => ({
      ...c,
      chosen_events: c.chosen_events.includes(card) ? c.chosen_events.filter((x) => x !== card) : [...c.chosen_events, card],
    }))

  const submit = (event: FormEvent) => {
    event.preventDefault()
    onSubmit({ ...config, chosen_events: config.events_mode === 'chosen' ? config.chosen_events : [] })
  }

  const select = (key: string, label: string, value: number | string, options: { value: number | string; label: string }[],
    change: (value: string) => void) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-${key}`} className="text-sm">{label}</label>
      <select id={`${id}-${key}`} className={FIELD} value={value} onChange={(e) => change(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  )
  const numbers = (values: number[]) => values.map((n) => ({ value: n, label: String(n) }))

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        {config.game !== 'chess' && select('seats', t('room.seats'), config.seats, numbers([2, 3, 4, 5, 6]),
          (v) => setConfig({ ...config, seats: Number(v) }))}
        {config.game === 'blackjack' && select('rounds', t('room.rounds'), config.total_rounds, numbers([10, 15, 20]),
          (v) => setConfig({ ...config, total_rounds: Number(v) as 10 | 15 | 20 }))}
        {config.game === 'chess' && (
          <>
            {select('clock', t('room.clock'), config.clock,
              (['5+3', '10+5', '15+10', 'none'] as const).map((c) => ({ value: c, label: c === 'none' ? t('room.noClock') : c })),
              (v) => setConfig({ ...config, clock: v as typeof config.clock }))}
            {select('level', t('room.aiLevel'), config.ai_level,
              (['beginner', 'casual', 'club', 'strong'] as const).map((l) => ({ value: l, label: t(`chess.levels.${l}`) })),
              (v) => setConfig({ ...config, ai_level: v as typeof config.ai_level }))}
          </>
        )}
        {config.game === 'poker' && (
          <>
            {select('chips', t('room.startingChips'), config.starting_chips, numbers([1000, 2000]),
              (v) => setConfig({ ...config, starting_chips: Number(v) as 1000 | 2000 }))}
            {select('hands', t('room.handLimit'), config.hand_limit,
              [{ value: 0, label: t('room.noLimit') }, ...numbers([30, 50])],
              (v) => setConfig({ ...config, hand_limit: Number(v) as 0 | 30 | 50 }))}
            {select('speed', t('room.blindSpeed'), config.blind_speed,
              SPEEDS.map((speed) => ({ value: speed, label: t(`room.speed.${speed}`) })),
              (v) => setConfig({ ...config, blind_speed: v as PokerRoomConfig['blind_speed'] }))}
          </>
        )}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm">{t('room.events')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {(config.game === 'blackjack' ? MODES : ON_OFF_MODES).map((mode) => (
            <BevelButton key={mode} size="sm" aria-pressed={config.events_mode === mode}
              variant={config.events_mode === mode ? 'primary' : 'secondary'}
              onClick={() => setConfig({ ...config, events_mode: mode } as RoomConfig)}>
              {t(MODE_KEY[mode])}
            </BevelButton>
          ))}
        </div>
        {config.events_mode === 'chosen' && (
          <ul className="flex flex-col">
            {cards.map((card) => (
              <li key={card.id}>
                <label className="flex min-h-11 items-center gap-3">
                  <input type="checkbox" className={`size-5 ${CONTROL}`} checked={config.chosen_events.includes(card.id)} onChange={() => toggle(card.id)} />
                  {eventName(t, card.id)}
                </label>
              </li>
            ))}
          </ul>
        )}
      </fieldset>
      {!LOCAL && <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className={`size-5 ${CONTROL}`} checked={config.fill_with_bots}
          onChange={(e) => setConfig({ ...config, fill_with_bots: e.target.checked })} />
        {t('room.fillBots')}
      </label>}
      <BevelButton type="submit" disabled={invalid || busy}>{submitLabel}</BevelButton>
    </form>
  )
}

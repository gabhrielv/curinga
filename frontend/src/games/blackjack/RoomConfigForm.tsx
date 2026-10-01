import { useQuery } from '@tanstack/react-query'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { BevelButton } from '../../design/BevelButton'
import { CONTROL, FIELD } from '../../design/fields'
import { api, unwrap } from '../../net/api'
import { DEFAULT_CONFIG, eventName, type BlackjackRoomConfig, type EventsMode } from './config'

const MODES: EventsMode[] = ['off', 'chosen', 'random', 'draft']
const MODE_KEY: Record<EventsMode, string> = {
  off: 'room.eventsOff', chosen: 'room.eventsChosen', random: 'room.eventsRandom', draft: 'room.eventsDraft',
}

export function RoomConfigForm({ initial = DEFAULT_CONFIG, submitLabel, busy, onSubmit }: {
  initial?: BlackjackRoomConfig
  submitLabel: string
  busy?: boolean
  onSubmit: (config: BlackjackRoomConfig) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [config, setConfig] = useState<BlackjackRoomConfig>(initial)
  const catalog = useQuery({ queryKey: ['events'], queryFn: () => unwrap(api.GET('/api/events')) })
  const cards = (catalog.data ?? []).filter((card) => card.game === 'blackjack')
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

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-seats`} className="text-sm">{t('room.seats')}</label>
          <select id={`${id}-seats`} className={FIELD} value={config.seats}
            onChange={(e) => setConfig({ ...config, seats: Number(e.target.value) })}>
            {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-rounds`} className="text-sm">{t('room.rounds')}</label>
          <select id={`${id}-rounds`} className={FIELD} value={config.total_rounds}
            onChange={(e) => setConfig({ ...config, total_rounds: Number(e.target.value) as BlackjackRoomConfig['total_rounds'] })}>
            {[10, 15, 20].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm">{t('room.events')}</legend>
        <div className="grid grid-cols-2 gap-2">
          {MODES.map((mode) => (
            <BevelButton key={mode} size="sm" aria-pressed={config.events_mode === mode}
              variant={config.events_mode === mode ? 'primary' : 'secondary'}
              onClick={() => setConfig({ ...config, events_mode: mode })}>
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
      <label className="flex min-h-11 items-center gap-3">
        <input type="checkbox" className={`size-5 ${CONTROL}`} checked={config.fill_with_bots}
          onChange={(e) => setConfig({ ...config, fill_with_bots: e.target.checked })} />
        {t('room.fillBots')}
      </label>
      <BevelButton type="submit" disabled={invalid || busy}>{submitLabel}</BevelButton>
    </form>
  )
}

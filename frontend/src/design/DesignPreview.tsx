import { useState } from 'react'
import { i18n } from '../i18n'
import { BevelButton } from './BevelButton'
import { ChipCount } from './ChipCount'
import { CrtOverlay } from './CrtOverlay'
import { Panel } from './Panel'
import { PlayingCard } from './PlayingCard'
import { SwirlBackground } from './SwirlBackground'

/** Design-system preview, rendered by the entry until the app shell and router replace it. */
export function DesignPreview() {
  const [chips, setChips] = useState(1000)
  const [crt, setCrt] = useState(true)
  return (
    <main className="mx-auto flex min-h-dvh max-w-5xl flex-col gap-6 px-4 py-8">
      <SwirlBackground />
      <CrtOverlay enabled={crt} />
      <header>
        <h1 translate="no" className="font-display text-[clamp(2rem,6vw,2.75rem)] tracking-wide">{i18n.t('app.name')}</h1>
        <p>{i18n.t('app.tagline')}</p>
      </header>
      <Panel tone="felt" className="flex flex-col gap-4">
        <div className="flex gap-2">
          <PlayingCard card="AS" />
          <PlayingCard card="TH" />
          <PlayingCard card="QD" cursed />
          <PlayingCard card={null} />
        </div>
        <p className="text-lg">
          <ChipCount value={chips} />
        </p>
        <div className="flex flex-wrap gap-3">
          <BevelButton onClick={() => setChips((c) => c + 250)}>{i18n.t('blackjack.bet')}</BevelButton>
          <BevelButton variant="blue" onClick={() => setChips((c) => Math.max(0, c - 100))}>{i18n.t('blackjack.stand')}</BevelButton>
          <BevelButton variant="red">{i18n.t('room.close')}</BevelButton>
          <BevelButton variant="ghost" aria-pressed={crt} onClick={() => setCrt((on) => !on)}>{i18n.t('settings.crt')}</BevelButton>
        </div>
      </Panel>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel tone="chaos">
          <p className="text-sm text-ink-dim">{i18n.t('events.active')}</p>
          <p className="font-display text-lg tracking-wide text-chaos-mint">{i18n.t('events.blackjack.moving_target.name')}</p>
          <p>{i18n.t('events.blackjack.moving_target.desc', { target: 19, stand: 15 })}</p>
        </Panel>
        <Panel tone="boss" className="flex items-center justify-between gap-4">
          <p className="font-display text-xl tracking-wide text-gold">{i18n.t('room.podium')}</p>
          <BevelButton variant="gold">{i18n.t('room.rematch')}</BevelButton>
        </Panel>
      </div>
    </main>
  )
}

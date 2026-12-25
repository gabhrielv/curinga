import { useEffect, useRef, useState } from 'react'
import type { RunView } from '../../net/protocol'
import { type Rarity, WAX } from '../art'
import { stamp } from './motion'
import { useLeave } from './leaving'
import { Paper } from './Paper'
import { drawnIn, lower, useWords } from './words'

interface TermProps { figure: string; rarity: Rarity; name: string; text: string; onPick: () => void }

/** One thing I may choose: its figure in the colour of its wax, its name, what it does. */
export function Term({ figure, rarity, name, text, onPick }: TermProps) {
  return (
    <button type="button" className="desk-term" onClick={onPick}>
      <i data-wax={WAX[rarity]} style={{ '--figure': `url(/run/ink-${figure}.webp)` } as React.CSSProperties} />
      <span><b>{name}</b> <span>{text}</span></span>
    </button>
  )
}

/** "Para começar": the creditor's courtesy. */
export function Blessing({ view, onPick }: { view: RunView; onPick: (index: number) => void }) {
  const { t } = useWords()
  return (
    <Paper title={t('run.desk.blessing.title')}>
      <p>{t('run.desk.blessing.text', { creditor: t(`run.creditors.${view.creditor}.name`) })}</p>
      <Courtesies onPick={onPick} />
    </Paper>
  )
}

function Courtesies({ onPick }: { onPick: (index: number) => void }) {
  const { t } = useWords()
  const leave = useLeave()
  const all = [['deal', 'card', 'common'], ['fichas', 'coins', 'rare'], ['limit', 'knot', 'legendary']] as const
  return all.map(([id, figure, rarity], index) => (
    <Term key={id} figure={figure} rarity={rarity} name={t(`run.desk.blessing.${id}`)} text={t(`run.desk.blessing.${id}Text`)}
      onPick={() => leave(() => onPick(index))} />
  ))
}

/** The Infinito's draw: each complication is stamped on the terms, and then I accept them. */
export function DrawnRules({ view, onAccept }: { view: RunView; onAccept: () => void }) {
  const { t, level, change } = useWords()
  const lines = useRef<HTMLUListElement>(null)
  const [read, setRead] = useState(false)
  useEffect(() => {
    let here = true
    const all = [...lines.current!.children] as HTMLElement[]
    for (const line of all) line.style.opacity = '0'
    void (async () => {
      for (const line of all) { await stamp(line); if (!here) return }
      setRead(true)
    })()
    return () => { here = false }
  }, [])
  return (
    <Paper title={level(view.ascension, view.infinite)} yes={{ label: t('run.desk.drawn.accept'), onPress: onAccept, disabled: !read }}>
      <p>{t('run.desk.drawn.text', { creditor: lower(t(`run.creditors.${view.creditor}.name`)) })}</p>
      <ul className="desk-drawn" ref={lines}>{drawnIn(view).map((id) => <li key={id}>{change(id)}</li>)}</ul>
    </Paper>
  )
}

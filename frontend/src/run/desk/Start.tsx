/** A run about to begin: the closed ledger asks whom I will owe, and how hard. */

import { useRef, useState } from 'react'
import { ASCENSIONS, CREDITORS } from '../creditors'
import { Cover, CreditorFace } from './Cover'
import { layoutDesk } from './geometry'
import { passBy } from './motion'
import { Paper, Scroll } from './Paper'
import { ink } from './sounds'
import { useArt, useStage } from './stage'
import { Surface } from './Surface'
import { useWords } from './words'

export interface Terms { creditor: string; ascension: number; infinite: number }
interface Props {
  /** The hardest I may choose: what winning has opened. */
  open: { ascension: number; infinite: number }
  onBegin: (terms: Terms) => void
  busy: boolean
  /** Whose ledger lies on top. */
  first?: string
  onLeave?: () => void
}

/** One number for both ladders: 0 to 10 is the Ascensão, and past it the Infinito. */
const rungOf = (open: Props['open']) => (open.infinite ? ASCENSIONS + open.infinite : open.ascension)
const partsOf = (rung: number) => ({ ascension: Math.min(rung, ASCENSIONS), infinite: Math.max(0, rung - ASCENSIONS) })

export function Start({ open, onBegin, busy, first, onLeave }: Props) {
  const { t, level } = useWords()
  const [chosen, setChosen] = useState(() => Math.max(0, CREDITORS.findIndex(({ id }) => id === first)))
  const { id: creditor } = CREDITORS[chosen]!
  const ready = useArt(creditor)
  const { measured, size } = useStage()
  const cover = useRef<HTMLDivElement>(null)
  const passing = useRef(false)
  const top = rungOf(open)
  const [rung, setRung] = useState(top)
  const [choosing, setChoosing] = useState(false)
  const terms = partsOf(rung)

  const pass = async (way: 1 | -1) => {
    if (passing.current || !cover.current) return
    passing.current = true
    ink('paper', 0.6)
    await passBy(cover.current, way, size.width, 'out')
    setChosen((was) => (was + way + CREDITORS.length) % CREDITORS.length)
    if (cover.current) await passBy(cover.current, way, size.width, 'in')
    passing.current = false
  }

  if (!ready) return <div className="desk" />
  const arrow = (way: 1 | -1, name: string) => (
    <button type="button" className="desk-turn" aria-label={name} onClick={() => void pass(way)}><Arrow way={way} /></button>
  )
  return (
    <Surface creditor={ready.creditor} art={ready.art} stage={measured} light={{ x: 0, y: -size.height * 0.08, scale: 1.3 }}
      papers={choosing ? <Level rung={rung} top={top} onRung={setRung} onUse={() => setChoosing(false)} /> : null}>
      <Cover layout={layoutDesk(size.width, size.height, false)} at={cover}>
        <CreditorFace creditor={ready.creditor} emblem={ready.art.emblem}
          before={arrow(-1, t('run.start.previous'))} after={arrow(1, t('run.start.next'))}
          foot={(
            <>
              {top > 0 && (
                <button type="button" className="desk-hard" onClick={() => setChoosing(true)}>
                  {level(terms.ascension, terms.infinite)}
                  <svg className="desk-chevron" viewBox="0 0 10 17" aria-hidden="true"><path d="M2 2l6 6.5L2 15" /></svg>
                </button>
              )}
              <button type="button" className="desk-plate" disabled={busy}
                onClick={() => onBegin({ creditor: ready.creditor, ...terms })}>{t('run.start.open')}</button>
            </>
          )} />
      </Cover>
      {onLeave && <button type="button" className="desk-out" onClick={onLeave}>{t('notFound.back')}</button>}
    </Surface>
  )
}

const Arrow = ({ way }: { way: 1 | -1 }) => (
  <svg viewBox="0 0 24 30" aria-hidden="true"><path d={way < 0 ? 'M17 4L6 15l11 11' : 'M7 4l11 11L7 26'} /></svg>
)

interface LevelProps { rung: number; top: number; onRung: (rung: number) => void; onUse: () => void }

/** How hard: a number between two arrows, with every rule it brings, the newest in red. */
function Level({ rung, top, onRung, onUse }: LevelProps) {
  const { t, level, change } = useWords()
  const { ascension, infinite } = partsOf(rung)
  const rules = Array.from({ length: ascension }, (_, i) => `a${i + 1}`)
  const title = infinite ? `∞${infinite}` : `A${ascension}`
  const next = rung < top ? t('run.start.level.won')
    : rung >= ASCENSIONS ? t('run.start.level.nextInfiniteTitle', { n: infinite + 1, title })
      : t(rung ? 'run.start.level.nextAscensionTitle' : 'run.start.level.nextAscension', { n: ascension + 1, title })
  const step = (by: 1 | -1) => { ink('mark', Math.min(11, rung + by)); onRung(rung + by) }
  return (
    <Paper title={level(ascension, infinite)} kind="sheet" yes={{ label: t('run.start.level.use'), onPress: onUse }}>
      <div className="desk-steps">
        <button type="button" className="desk-turn" aria-label={t('run.start.level.easier')} disabled={rung === 0} onClick={() => step(-1)}><Arrow way={-1} /></button>
        <button type="button" className="desk-turn" aria-label={t('run.start.level.harder')} disabled={rung === top} onClick={() => step(1)}><Arrow way={1} /></button>
      </div>
      <p className="desk-soft">{next}</p>
      {infinite > 0 && <p>{t('run.start.level.drawn', { count: infinite })}</p>}
      {rules.length === 0 ? <p>{t('run.start.level.nothing')}</p> : (
        <Scroll toEnd>
          <ol className="desk-rules">
            {rules.map((id, i) => (
              <li key={id} className={!infinite && i === rules.length - 1 ? 'desk-red' : undefined}><span className="desk-num">{i + 1}</span>{change(id)}</li>
            ))}
          </ol>
        </Scroll>
      )}
    </Paper>
  )
}

import { useWords } from './words'
import { RULER } from './geometry'

/** The mark a step leaves: red, with a tick. */
export function Mark({ turn = 0, fell = false }: { turn?: number; fell?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={fell ? 'desk-tick fell' : 'desk-tick'} style={{ transform: `rotate(${turn}deg)` }}>
      <circle cx="12" cy="12" r="10.5" /><path d="M7 12.6l3.6 3.8L17.4 8" />
    </svg>
  )
}

/** The ten steps of a fight, the ones taken marked; those after `before` fall as they come. */
export function Ruler({ marks, before = RULER }: { marks: number; before?: number }) {
  const { t } = useWords()
  return (
    <div className="desk-ruler" role="img" aria-label={t('run.desk.account.ruler', { n: marks })}>
      {Array.from({ length: RULER }, (_, i) => <i key={i}>{i < marks && <Mark turn={((i * 53) % 31) - 15} fell={i >= before} />}</i>)}
    </div>
  )
}

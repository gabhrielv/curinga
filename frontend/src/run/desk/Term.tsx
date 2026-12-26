import { asset } from '../../app/asset'
import type { CSSProperties, ReactNode } from 'react'
import { FIGURES, type Rarity, rarityOf, WAX } from '../art'
import { useWords } from './words'

interface TermProps {
  /** Without a figure it is a line to tick. */
  figure?: string
  rarity?: Rarity
  name?: string
  text: string
  note?: ReactNode
  /** What was chosen stays whole; what cannot be is faint. */
  state?: 'off' | 'chosen'
  onPick?: () => void
}

/** One thing I may choose: its figure in the colour of its wax, its name, what it does. */
export function Term({ figure, rarity, name, text, note, state, onPick }: TermProps) {
  return (
    <button type="button" className={`desk-term${figure ? '' : ' line'}`} disabled={state !== undefined} data-state={state} onClick={onPick}>
      <i data-wax={rarity && WAX[rarity]} style={figure ? { '--figure': `url(${asset(`run/ink-${figure}.webp`)})` } as CSSProperties : undefined} />
      <span>{name && <><b>{name}</b> </>}<span>{text}</span>{note && <> <em>{note}</em></>}</span>
    </button>
  )
}

type DealTermProps = Omit<TermProps, 'figure' | 'rarity' | 'name' | 'text'> & { benefit: string; text?: string }

/** A deal as a thing to choose. */
export function DealTerm({ benefit, text, ...props }: DealTermProps) {
  const { t } = useWords()
  return <Term {...props} figure={FIGURES[benefit]} rarity={rarityOf(benefit)} name={t(`run.benefits.${benefit}.name`)} text={text ?? t(`run.benefits.${benefit}.text`)} />
}

import { Paper } from '../Paper'
import { useWords } from '../words'

interface Props { paper: { debt: number; over: boolean }; onAccept: () => void; onAgain: () => void }

/** A fight lost with "Começar de novo" still whole: let it stand, or play it as if it had not happened. */
export function LostFight({ paper, onAccept, onAgain }: Props) {
  const { t, owed } = useWords()
  return (
    <Paper title={t('run.desk.lost.title')} kind="slip" no={{ label: t('run.desk.lost.accept'), onPress: onAccept }}
      yes={{ label: t('run.desk.lost.again'), onPress: onAgain }}>
      <p>{t('run.desk.lost.text', { deal: t('run.benefits.fresh_start.name') })}</p>
      <p className="desk-red">{paper.over ? t('run.desk.lost.over') : t('run.desk.lost.debt', { debt: owed(paper.debt) })}</p>
    </Paper>
  )
}

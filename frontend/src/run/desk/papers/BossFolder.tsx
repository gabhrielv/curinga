import type { RunStop, RunView } from '../../../net/protocol'
import { Paper } from '../Paper'
import { useWords } from '../words'
import { Emblem } from './Emblem'

interface Props { view: RunView; stop: RunStop; onGo: () => void; onBack: () => void }

/** The boss's folder, in black lacquer: who, the rule, what I can still ask for, and what is at stake. */
export function BossFolder({ view, stop, onGo, onBack }: Props) {
  const { t, owed } = useWords()
  return (
    <Paper title={t(`run.bosses.${view.boss.id}.name`)} kind="folder" onBack={onBack}
      yes={view.open.includes(stop.id) ? { label: t('run.desk.slip.stake'), onPress: onGo } : undefined}>
      <Emblem game={view.boss.game} />
      <p className="desk-rule">{t(`run.bosses.${view.boss.id}.rule`, view.boss.numbers)}</p>
      <p>{t('run.desk.folder.owe', { debt: owed(view.debt) })}{stop.asks !== null && <> {t('run.desk.folder.asks', { count: stop.asks })}</>}</p>
      <p className="desk-stake">{t('run.desk.folder.win')} <br />{t('run.desk.folder.lose')}</p>
    </Paper>
  )
}

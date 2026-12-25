import type { RunStop, RunView } from '../../net/protocol'
import { stopOf } from './geometry'
import { Paper } from './Paper'
import { upper, useWords } from './words'

interface Props { stop: RunStop; view: RunView; onGo: () => void; onBack: () => void }

/** What a stop is, before I go: a slip at the desk's foot, the map still in sight. */
export function StopSlip({ stop, view, onGo, onBack }: Props) {
  const { t, money, game, foes, stopName } = useWords()
  const open = view.open.includes(stop.id)
  const here = stopOf(view, view.path.at(-1))
  const cutsAcross = open && here !== undefined && !here.to.includes(stop.id)
  const fights = stop.kind === 'fight' || stop.kind === 'elite'
  const rivals = stop.foes ?? []

  const title = stop.kind === 'fight' ? t('run.desk.slip.against', { game: upper(game(stop)), foes: foes(stop) })
    : stop.kind === 'event' && !stop.event ? t('run.desk.slip.envelope')
      : stop.kind === 'boss' ? t(`run.bosses.${view.boss.id}.name`) : stopName(stop)
  const go = stop.kind === 'boss' ? 'stake' : fights ? 'play' : stop.kind === 'event' ? 'open' : 'enter'

  return (
    <Paper title={title} kind={stop.kind === 'boss' ? 'folder' : 'slip'} low={stop.kind !== 'boss'} onBack={onBack} yes={open ? { label: t(`run.desk.slip.${go}`), onPress: onGo } : undefined}>
      {fights && rivals.map((foe, i) => (
        <p key={i}>{rivals.length > 1 && <b>{t(`run.foes.${stop.game}.${foe.name}.name`)}: </b>}{t(`run.foes.${stop.game}.${foe.name}.how`)}</p>
      ))}
      {fights && stop.foe_cards > 0 && (
        <p>{t(rivals.length > 1 ? 'run.desk.slip.cardsEach' : 'run.desk.slip.cards', { count: stop.foe_cards })}</p>
      )}
      {stop.pays && (
        <p><b>{t('run.desk.slip.win')}:</b> {t(stop.kind === 'elite' ? 'run.desk.slip.paysDeal' : 'run.desk.slip.pays', { low: money(stop.pays[0]), high: money(stop.pays[1]) })}</p>
      )}
      {stop.loss !== null && <p><b>{t('run.desk.slip.lose')}:</b> {t('run.desk.slip.loses', { amount: money(stop.loss) })}</p>}
      {stop.kind === 'event' && <p>{t(stop.event ? 'run.desk.slip.envelopeRead' : 'run.desk.slip.envelopeText')}</p>}
      {stop.kind === 'shop' && <p>{t('run.desk.slip.shop')}</p>}
      {stop.kind === 'rest' && <p>{t('run.desk.slip.rest', { amount: money(stop.soothes ?? 0) })}</p>}
      {stop.kind === 'boss' && <><p>{t(`run.bosses.${view.boss.id}.rule`)}</p><p><b>{t('run.desk.slip.boss')}</b></p></>}
      {cutsAcross && <p className="desk-red">{t('run.desk.slip.shortcut')}</p>}
    </Paper>
  )
}

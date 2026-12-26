import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { RunStop, RunView } from '../../net/protocol'

/** "A Casa" in the middle of a sentence, and "xadrez" at the start of one. */
export const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1)
export const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** How the desk says things: sums, stops, rivals. */
export function useWords() {
  const { t, i18n } = useTranslation()
  return useMemo(() => {
    const format = new Intl.NumberFormat(i18n.language), list = new Intl.ListFormat(i18n.language)
    const money = (amount: number) => format.format(amount)
    const game = (stop: RunStop) => t(`run.desk.games.${stop.game}`)
    const stopName = (stop: RunStop) => {
      if (stop.kind === 'boss') return t('run.desk.stop.boss', { name: t(`run.bosses.${stop.foes![0]!.name}.name`) })
      if (stop.kind === 'event' && stop.event) return t(`run.events.${stop.event}.name`)
      return stop.game ? upper(t(`run.desk.stop.${stop.kind}`, { game: game(stop) })) : t(`run.desk.stop.${stop.kind}`)
    }
    return {
      t, money, game, stopName,
      /** A debt of zero is a word: the display face's 0 alone reads as an ornament. */
      owed: (debt: number) => (debt > 0 ? money(debt) : t('run.desk.nothing')),
      foes: (stop: RunStop) => list.format((stop.foes ?? []).map((foe) => lower(t(`run.foes.${stop.game}.${foe.name}.name`)))),
      level: (ascension: number, infinite: number) =>
        infinite ? t('run.start.level.infinite', { n: infinite })
          : ascension ? t('run.start.level.ascension', { n: ascension }) : t('run.start.level.none'),
      /** Names in a row: "A, B e C". */
      all: (names: string[]) => list.format(names),
      /** What a rule of the Ascensão or of the Infinito says. */
      change: (id: string) => t(isAscension(id) ? `run.ascension.${id}` : `run.complications.${id}`),
    }
  }, [t, i18n.language])
}

export const isAscension = (change: string) => /^a\d+$/.test(change)
/** The Infinito's draw, out of the rules in force. */
export const drawnIn = (view: RunView) => view.changes.filter((change) => !isAscension(change))

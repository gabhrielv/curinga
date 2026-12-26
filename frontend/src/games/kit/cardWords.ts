import type { TFunction } from 'i18next'
import { baseId, isUpgraded } from './cardId'

/** A card's name, with the "+" of an improved one. */
export const named = (name: string, id: string): string => (isUpgraded(id) ? `${name}+` : name)

/** What a run's improvement adds to a card, to say after its rule; null for a card as it came. */
export function improvement(t: TFunction, id: string): string | null {
  if (!isUpgraded(id)) return null
  const up = t(`events.${baseId(id)}.up`)
  return t('run.fight.improved', { up: up.charAt(0).toLowerCase() + up.slice(1) })
}

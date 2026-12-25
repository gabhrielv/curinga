/** A solo run may improve a chaos card: it is the same card, its id with a "+" ("poker.swap+"). */
const PLUS = '+'

export const isUpgraded = (id: string): boolean => id.endsWith(PLUS)

/** The card's own id, improved or not: what its rules, figure and words go by. */
export const baseId = (id: string): string => (isUpgraded(id) ? id.slice(0, -PLUS.length) : id)

/** The card a play shows: the server names it by its own id and says apart that it was improved. */
export const playedId = (play: { id: string; upgraded?: boolean }): string => (play.upgraded ? baseId(play.id) + PLUS : play.id)

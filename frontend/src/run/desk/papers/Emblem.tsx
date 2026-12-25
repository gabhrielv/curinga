import type { CSSProperties } from 'react'
import { stopOf } from '../../art'

/** The boss's game, in brass at the head of a folder. */
export const Emblem = ({ game }: { game: string }) => <i className="desk-emblem" style={{ '--figure': `url(${stopOf(game)})` } as CSSProperties} />

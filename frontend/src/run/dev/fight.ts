/** The development pages of the three tables: a recorded fight of a run (a scenario named duel…), as the
 * run's page will show it. */

import { useEffect, useRef, useState } from 'react'
import type { ActionPayload } from '../../net/protocol'
import { story } from './stories'

const leave = () => console.info('leave')
/** After the end of a fight. */
export const LEAVE = { label: 'Ver a conta', onLeave: leave }

/** The bosses of the recorded fights; anything else is an elite. */
const BOSS: Record<string, string> = { duel_peek: 'A Cartomante', duel_gift: 'O Barão', duel_lava: 'O Coveiro', duel_grandmaster: 'O Grão-Mestre' }
export const isDuel = (scenario: string) => scenario.startsWith('duel')
/** Recorded in a run: its fights, and its improved cards (plus_…). */
export const inRun = (scenario: string) => isDuel(scenario) || scenario.startsWith('plus_')
export const rivalOf = (scenario: string): string | undefined => BOSS[scenario]
const RUNS = { elite: { view: story('elite')[0]!, onLeave: leave }, boss: { view: story('boss_lost')[0]!, onLeave: leave } }
export const runOf = (scenario: string) => RUNS[rivalOf(scenario) ? 'boss' : 'elite']

/** An intent as the fixtures write their steps: "0:ask_card:debt". */
export const stepOf = (seat: number, { kind, ...more }: ActionPayload) => [seat, kind, ...Object.values(more)].join(':')

/** A scenario stepped with →, or by deciding what it recorded (anything, when it recorded no steps); what I send goes to
 * the console as "intent". */
export function useStory<View>(scenario: { seat: number | null; steps?: string[]; views: View[] }, first: number) {
  const last = scenario.views.length - 1
  const [at, setAt] = useState(Math.min(last, Math.max(0, first < 0 ? last + 1 + first : first)))
  const next = useRef(() => {})
  useEffect(() => { next.current = () => setAt(Math.min(last, at + 1)) })
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'ArrowRight') next.current() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const onAction = (action: ActionPayload) => {
    console.info('intent', action)
    if (!scenario.steps || scenario.steps[at + 1] === stepOf(scenario.seat ?? 0, action)) setAt(Math.min(last, at + 1))
  }
  return { view: scenario.views[at]!, onAction }
}

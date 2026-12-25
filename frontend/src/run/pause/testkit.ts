import type { HouseView } from '../../net/protocol'
import { SCENARIOS, type ScenarioName } from '../../games/blackjack/scene/harness'

/** My account with the house at each view of a recorded fight of the 21. */
const accounts = (name: ScenarioName): (HouseView | undefined)[] => SCENARIOS[name].views.map((view) => view.you?.house)

export const DUELS = { duel: accounts('duel'), duel_three: accounts('duel_three'), duel_fichas: accounts('duel_fichas') }

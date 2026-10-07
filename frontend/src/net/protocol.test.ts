import { describe, expectTypeOf, it } from 'vitest'
import type { RoomConfig as FormRoomConfig } from '../games/config'
import type { BlackjackRoomConfig, PokerRoomConfig, RoomConfig } from './protocol'
import type { components } from './schema'

describe('room config types', () => {
  it('are the generated API schema, used everywhere from one place', () => {
    expectTypeOf<PokerRoomConfig>().toEqualTypeOf<components['schemas']['PokerRoomConfig']>()
    expectTypeOf<BlackjackRoomConfig>().toEqualTypeOf<components['schemas']['BlackjackRoomConfig']>()
    expectTypeOf<FormRoomConfig>().toEqualTypeOf<RoomConfig>()
  })
})

import { createContext, useContext } from 'react'

/** Which way a paper goes: back down the desk, or to the side. */
export type Way = 'down' | 'side'
/** Takes the paper off the desk, then does what it was tapped for. */
export type Leave = (then: () => void, way?: Way) => void
export const Leaving = createContext<Leave>((then) => then())
export const useLeave = () => useContext(Leaving)

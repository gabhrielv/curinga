import { createContext, useContext } from 'react'

/** Takes the paper off the desk, then does what it was tapped for. */
export type Leave = (then: () => void) => void
export const Leaving = createContext<Leave>((then) => then())
export const useLeave = () => useContext(Leaving)

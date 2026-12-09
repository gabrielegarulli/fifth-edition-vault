import { createContext, useContext, type ReactNode } from 'react'

/**
 * Whether a cast draws its spell's own animation (MYDND-338, MYDND-339) and
 * the spell catalog prints it. On unless a host says otherwise. No host does
 * now: the SRD edition turned it off for 0.4.0 until MYDND-340 shipped the
 * animations as they are, and the switch stays for an edition that casts with
 * Atlas VTT's own effects only.
 */
const SpellAnimationsContext = createContext(true)

export function SpellAnimationsProvider({ value, children }: { value: boolean; children: ReactNode }) {
  return <SpellAnimationsContext.Provider value={value}>{children}</SpellAnimationsContext.Provider>
}

export const useSpellAnimations = (): boolean => useContext(SpellAnimationsContext)

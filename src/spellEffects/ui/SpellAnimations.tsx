import { createContext, useContext, type ReactNode } from 'react'

/**
 * Whether a cast draws its spell's own animation (MYDND-338, MYDND-339) and
 * the spell catalog prints it. On unless a host says otherwise: the SRD
 * edition's host turns it off (MYDND-340), so a community release casts with
 * Atlas VTT's own effects, as 0.3.1 did, until the animations are ready to ship.
 */
const SpellAnimationsContext = createContext(true)

export function SpellAnimationsProvider({ value, children }: { value: boolean; children: ReactNode }) {
  return <SpellAnimationsContext.Provider value={value}>{children}</SpellAnimationsContext.Provider>
}

export const useSpellAnimations = (): boolean => useContext(SpellAnimationsContext)

// Pages only the host has, beside the ones every build has (`model/routes`).
import { createContext, useContext, useMemo, type ComponentType } from 'react'

import { DESTINATIONS, type Destination } from '../model/routes'

export interface HostPage {
  destination: Destination
  Page: ComponentType
}

const NONE: readonly HostPage[] = []

/** The website provides its World map, to a GM. The plugin provides nothing, so it draws no tile for one. */
export const HostPagesContext = createContext<readonly HostPage[]>(NONE)

export const useHostPages = (): readonly HostPage[] => useContext(HostPagesContext)

/** Every page this host has: what a menu, the menu's builder and the search are made of. */
export function useDestinations(): readonly Destination[] {
  const pages = useHostPages()
  return useMemo(() => (pages.length ? [...DESTINATIONS, ...pages.map(p => p.destination)] : DESTINATIONS), [pages])
}

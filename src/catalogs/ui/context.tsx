import { createContext, useContext, useMemo, type ReactNode } from 'react'

import type { MonsterRow } from '../../compendium'
import type { TokenArtHost } from '../model/tokenArt'

/**
 * The open monster's place in the encounter: what `MonsterDetail`'s footer
 * draws (MYDND-64). `null` when there is no active campaign, which is where an
 * encounter lives.
 */
export interface MonsterEncounter {
  add(scaledCr?: number | null): Promise<void>
  /** How many of this monster are in the encounter already. */
  count: number
  busy: boolean
}

/**
 * The catalogs domain's slots (MYDND-200): features the catalog pages draw but
 * a host or a domain above them owns. The first was the bestiary's "Add to an encounter",
 * which is gm's, and gm draws the catalogs' `BestiaryDetail` on its own
 * encounter page, so gm cannot sit below.
 *
 * The slot is a **hook**, because the page's footer is read on every render.
 * `app` passes gm's `useMonsterEncounter`, the same function for the life of
 * the provider, so calling it from the context keeps the rules of hooks.
 */
export interface CatalogsHost {
  useMonsterEncounter: (monster: MonsterRow | null) => MonsterEncounter | null
  /**
   * Whether the note builders are here (MYDND-233): the plugin's, never the web
   * build's (ADR 0014). A page draws its "New homebrew …" only when they are.
   */
  noteBuilders: boolean
  /**
   * A monster's token art and the handover to Atlas VTT (MYDND-290). The
   * plugin's, in both editions; `null` on the web build and in the harness,
   * where the Bestiary draws none of it.
   */
  tokenArt: TokenArtHost | null
}

const CatalogsContext = createContext<CatalogsHost | null>(null)

export function CatalogsProvider({
  useMonsterEncounter,
  noteBuilders = false,
  tokenArt = null,
  children,
}: Omit<CatalogsHost, 'noteBuilders' | 'tokenArt'> & { noteBuilders?: boolean; tokenArt?: TokenArtHost | null; children: ReactNode }) {
  const host = useMemo<CatalogsHost>(
    () => ({ useMonsterEncounter, noteBuilders, tokenArt }),
    [useMonsterEncounter, noteBuilders, tokenArt],
  )
  return <CatalogsContext.Provider value={host}>{children}</CatalogsContext.Provider>
}

/** Deliberately not defaulted to a stub — a missing provider is a wiring bug. */
export function useCatalogs(): CatalogsHost {
  const host = useContext(CatalogsContext)
  if (!host) throw new Error('useCatalogs must be used inside a CatalogsProvider')
  return host
}

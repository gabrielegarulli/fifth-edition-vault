// The slot a domain above the search fills (MYDND-353): `HarvestingProvider`
// puts its components and recipes here. Empty, the search finds neither.

import { createContext, useContext, type ReactNode } from 'react'

import type { SearchExtension } from '../model/extension'

const SearchExtensionContext = createContext<SearchExtension | null>(null)

export function SearchExtensionProvider({ extension, children }: { extension: SearchExtension; children: ReactNode }) {
  return <SearchExtensionContext.Provider value={extension}>{children}</SearchExtensionContext.Provider>
}

/** The extension in force, or `null` where no domain supplied one. */
export function useSearchExtension(): SearchExtension | null {
  return useContext(SearchExtensionContext)
}

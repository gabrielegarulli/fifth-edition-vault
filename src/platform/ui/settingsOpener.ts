// How a page opens the settings modal at a section (MYDND-357), without
// importing the modal, which is `app`'s.
import { createContext, useContext } from 'react'

/**
 * Opens the settings modal, at a section when one is named (`icons:schools`,
 * `page:/spells`). `null` outside `App`, which owns the modal: a page mounted
 * on its own then draws no link to it.
 */
export type OpenSettings = (section?: string) => void

export const SettingsOpenerContext = createContext<OpenSettings | null>(null)

export const useOpenSettings = (): OpenSettings | null => useContext(SettingsOpenerContext)

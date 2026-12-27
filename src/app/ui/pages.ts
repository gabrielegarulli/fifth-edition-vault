// The pages the frame dispatches to, and the settings modal, imported outright:
// the plugin is one file. The website swaps this module for `pagesOnDemand.tsx`
// (MYDND-461), which exports the same names; add a page to both.

import type { ComponentType } from 'react'

import { BUILDER_NEW_PATH } from '../../platform'
import { CharactersPage, CharacterSheetPage } from '../../characters/host'
import { CharacterBuilderPage } from '../../builder/host'
import { CharacterConvertPage } from '../../ddbConvert/host'
import {
  BackgroundsPage,
  ClassesPage,
  ConditionsPage,
  OptionalFeaturesPage,
  LanguagesPage,
  FeatsPage,
  ItemsPage,
  MagicItemsPage,
  MonstersPage,
  SpeciesPage,
  SpellsPage,
} from '../../catalogs/host'
import { GmEncounterPage, GmLogPage, GmNotesPage, GmPartyPage, GmShopPage } from '../../gm/host'
import HomePage from './HomePage'

export { SettingsModal } from './settings/SettingsModal'

/** A page with one path of its own. */
export const PAGES: Record<string, ComponentType> = {
  '/': HomePage,
  '/spells': SpellsPage,
  '/feats': FeatsPage,
  '/items': ItemsPage,
  '/magic-items': MagicItemsPage,
  '/monsters': MonstersPage,
  '/classes': ClassesPage,
  '/species': SpeciesPage,
  '/backgrounds': BackgroundsPage,
  '/conditions': ConditionsPage,
  '/optional-features': OptionalFeaturesPage,
  '/languages': LanguagesPage,
  '/characters': CharactersPage,
  [BUILDER_NEW_PATH]: CharacterBuilderPage,
  '/gm/party': GmPartyPage,
  '/gm/encounter': GmEncounterPage,
  '/gm/shop': GmShopPage,
  '/gm/log': GmLogPage,
  '/gm/notes': GmNotesPage,
  ...({}),
}

/** A page whose path carries a note's, by `pageKey`'s names for them. */
export const NOTE_PAGES: Record<'builder' | 'convert' | 'sheet', ComponentType> = {
  builder: CharacterBuilderPage,
  convert: CharacterConvertPage,
  sheet: CharacterSheetPage,
}

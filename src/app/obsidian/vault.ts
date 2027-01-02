import type { App } from 'obsidian'

import type { SheetRules } from '../../characterModel'
import { storeCatalogsOf } from '../../characters'
import { atlasHost } from '../../characters/host'
import { createContent, type Content } from '../model/content'
import { DEFAULT_NOTE_FOLDERS, type NoteFoldersSettings, rulesSource } from '../../platform'
import { ObsidianVaultSource, obsidianParseYaml, ObsidianStateVault } from '../../platform/host'
import { createState, type State } from '../model/state'
import { createVaultCompendium } from '../../compendium/host'

/**
 * The whole content and state layers over a host `App` — the app's wiring
 * (MYDND-199).
 *
 * These were `content/obsidian.ts`'s and `state/obsidian.ts`'s, which put the
 * composition of every domain in `platform`, below all of them. They are the
 * app's now: only a composition root builds everything — the view, the
 * ` ```vault-sheet ` fence, the web build — and hands each domain's part to its
 * own provider through `DomainProviders`. A domain that needs its own stores
 * builds just those (`createVaultCompendium`, `createCharacterStores`).
 *
 * Both are stateless; building them per mount costs nothing worth caching.
 */
export function createVaultContent(
  app: App,
  // The plugin's live settings, read on every `notesIn` (MYDND-184). The
  // default is for a host with no `data.json` — the web build — and is the
  // SRD edition's `SRD 5.2.1/` or the lore vault's top level (MYDND-180).
  folders: () => NoteFoldersSettings = () => DEFAULT_NOTE_FOLDERS,
  // The character folder (`ddb.folder`), where the roster looks (MYDND-226).
  characterFolder?: () => string,
  // The active campaign's rules, read live (MYDND-278, MYDND-344).
  campaignRules?: () => SheetRules,
): Content {
  return createContent(rulesSource(new ObsidianVaultSource(app), folders), obsidianParseYaml, characterFolder, campaignRules)
}

/** The Obsidian-flavoured entry point to the state layer. */
export function createVaultState(
  app: App,
  folders?: () => NoteFoldersSettings,
  characterFolder?: () => string,
  // The active campaign's rules, read live (MYDND-278, MYDND-344).
  campaignRules?: () => SheetRules,
): State {
  // So the Atlas mirror names a bag's catalog picks (MYDND-388) and fills its
  // spell and feature lists (MYDND-475), and a vitals write knows what is worn
  // (MYDND-449).
  const catalogs = storeCatalogsOf(createVaultCompendium(app, folders), atlasHost(app))
  return createState(new ObsidianStateVault(app), folders, characterFolder, campaignRules, catalogs)
}

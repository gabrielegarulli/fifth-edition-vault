import { type App, Notice } from 'obsidian'

import { planInventoryRows, planToVaultJson, type ConversionPlan, type PlanSources } from '../../choices'
import type { DdbSettings, Sheet } from '../../characterModel'
import { DDB_ID_KEY } from '../store/characters'
import { choicesBeforeReconvert, withPreservedReconvertChoices } from '../store/reconvert'
import {
  isLocalId,
  mintLocalId,
  generateItemId,
  buildVaultSheet,
  mergeChoices,
  readVaultCharacterOrThrow,
  type VaultCharacterJson,
} from '../../characterModel'
import { parseNote, reasonOf, reported } from '../../platform'
import { characterNoteStores, type NoteStoresHost } from './noteStores'

/**
 * Saving and rebuilding a Vault character, given a host `App`.
 *
 * Out of `main.ts` (MYDND-101) so the web build runs the same two functions
 * against its in-memory vault: the builder and level-up are how a player
 * changes their character online, and a second copy of this would be a second
 * place for the projection to drift. The plugin's methods are now one-line
 * delegations.
 */

/** What a save reads from its host. The character folder is `ddb.folder`. */
export interface CharacterSaveHost extends Omit<NoteStoresHost, 'characterFolder'> {
  ddb: DdbSettings
}

const storesFor = (app: App, host: CharacterSaveHost) =>
  characterNoteStores(app, { ...host, characterFolder: () => host.ddb.folder })

/**
 * Bake, project and write a Vault character (MYDND-23, ADR 0007).
 *
 * With no `targetPath` it is a new character and gets a fresh `local:` id;
 * with one, the note's own id is kept, so a rebuild rewrites the character in
 * place rather than minting a second identity for it. Content and state are
 * built per call, the way the view builds them per mount — both are stateless.
 *
 * Two writes: the choices with the sheet they project to, which has no gear on,
 * then the numbers Atlas reads with it on, as every inventory change writes them
 * (MYDND-450).
 *
 * `opened` is the character as the form read it (MYDND-506). What the note
 * gained since is kept, merged **before** the sheet is built so its numbers count
 * it; a choice both changed refuses the save. Without it `json` is written as is,
 * which only a new character may want.
 *
 * Returns the note's path, or `null` when the write was refused; the reason
 * is always on screen.
 */
export async function saveVaultCharacter(
  app: App,
  host: CharacterSaveHost,
  form: VaultCharacterJson,
  targetPath: string | null = null,
  opened: VaultCharacterJson | null = null,
): Promise<string | null> {
  const { ddb } = host
  try {
    const { compendium, characters, syncAfterSave } = storesFor(app, host)
    const now = opened && targetPath ? await characters.readVaultCharacter(targetPath) : null
    const json = opened && now ? mergeChoices(opened, form, now) : form
    const existingId = targetPath ? await noteId(app, targetPath) : null
    const id = isLocalId(existingId) ? String(existingId) : mintLocalId()
    const { sheet, missing } = await buildVaultSheet(json, compendium, id)
    const result = await characters.saveVaultCharacter(json, sheet, ddb, targetPath, now)
    await syncAfterSave(result.path, sheet.name)
    // Saved either way: a missing note is a gap in the catalog, not a broken
    // character, and refusing would block every save on an unexported book.
    // But it is said, because the sheet is short of whatever that note grants.
    if (missing.length > 0) {
      new Notice(
        `${sheet.name} saved, but no note was found for: ${missing.join(', ')}. ` +
          'Its sheet is missing whatever those grant — export the content or fix the id.',
        20000,
      )
    }
    return result.path
  } catch (err) {
    new Notice(reported('4FVUUZ', `Could not save the character: ${reasonOf(err)}`, err), 20000)
    return null
  }
}

/**
 * The `vc_ddb_id` of the note at `path`, from the metadata cache — or from the
 * note itself while the cache has not caught up. Obsidian indexes a write
 * asynchronously, so the builder's second save, a moment after its first
 * (MYDND-116), can find no frontmatter cached; minting a fresh id then would
 * have the write refused as another character's note.
 */
async function noteId(app: App, path: string): Promise<unknown> {
  const cached: unknown = app.metadataCache.getCache(path)?.frontmatter?.[DDB_ID_KEY]
  if (cached !== undefined) return cached
  const file = app.vault.getFileByPath(path)
  return file ? parseNote(await app.vault.read(file)).frontmatter[DDB_ID_KEY] : undefined
}

/** Re-project a Vault character's charsheet from its own vault-character fence. */
export async function rebuildVaultCharacter(
  app: App,
  host: CharacterSaveHost,
  path: string,
): Promise<boolean> {
  let json: VaultCharacterJson
  try {
    const file = app.vault.getFileByPath(path)
    if (!file) throw new Error('the note no longer exists')
    json = readVaultCharacterOrThrow(await app.vault.read(file))
  } catch (err) {
    // Refused rather than rebuilt from nothing: an empty json would replace a
    // whole sheet with a blank one and look like success.
    new Notice(reported('34XSKG', `Could not rebuild ${path}: ${reasonOf(err)}`, err), 20000)
    return false
  }
  const written = await saveVaultCharacter(app, host, json, path, json)
  if (written) new Notice(`Rebuilt ${json.name}'s sheet from its choices.`)
  return written !== null
}

/** What the review page hands over once the GM presses Convert (MYDND-105). */
export interface ConvertInput {
  plan: ConversionPlan
  sources: PlanSources
  /** The note to convert in place; null for a new import or a Re-convert found by its source. */
  targetPath?: string | null
  /** Saves the D&D Beyond portrait into the vault. Injected: it needs the host's binary write and the network. */
  savePortrait?: (sheet: Sheet) => Promise<string | null>
  /** The private domains' choices a Re-convert keeps (MYDND-347), which this public one cannot name. */
  preserveKeys?: readonly string[]
}

/**
 * Turn a reviewed plan into a Vault character and write it (MYDND-105).
 *
 * Bakes twice, on purpose. The first bake is the conversion's one chance to see
 * every ability-score bonus *before* `effectsToStore` strips them; its sources
 * are stamped into `ddbImport.finalizedBonusSources`, and the second bake reads
 * that stamp exactly as every later save will. A Re-convert stamps afresh,
 * because it brings D&D Beyond's current finals with it.
 *
 * A Re-convert keeps the choices D&D Beyond cannot know (`reconvert.ts`,
 * MYDND-347). They are read first, so a broken block is refused before anything
 * is saved, and put back **before** the second bake, so the sheet counts them.
 *
 * Returns the note's path, or `null` when the write was refused; the reason is
 * always on screen.
 */
export async function convertDdbCharacter(
  app: App,
  host: CharacterSaveHost,
  input: ConvertInput,
): Promise<string | null> {
  const { ddb } = host
  const { plan } = input
  try {
    const { compendium, characters, syncAfterSave } = storesFor(app, host)

    // The id is decided before the sheet is built, because the sheet carries
    // it. A Re-convert keeps the local id the character already has.
    const existingPath = input.targetPath || characters.findByDdbSource(plan.ddbId)
    const existingId = existingPath ? await noteId(app, existingPath) : null
    const id = isLocalId(existingId) ? String(existingId) : mintLocalId()

    const file = existingPath && isLocalId(existingId) ? app.vault.getFileByPath(existingPath) : null
    const before = file ? choicesBeforeReconvert(await app.vault.read(file)) : null

    let json = planToVaultJson(plan, input.sources)
    const first = await buildVaultSheet(json, compendium, id)
    json = { ...json, ddbImport: { ...(json.ddbImport as object), finalizedBonusSources: first.abilityBonusSources } }

    if (ddb.downloadAvatar && input.savePortrait) {
      try {
        const saved = await input.savePortrait(plan.ddbSheet)
        if (saved) json = { ...json, portrait: saved }
      } catch (err) {
        // A missing portrait is not worth failing a conversion over.
        console.warn('[my-dnd-vault] portrait download failed', err)
      }
    }

    json = withPreservedReconvertChoices(json, before, input.preserveKeys)
    const { sheet, missing } = await buildVaultSheet(json, compendium, id)
    const result = await characters.convertFromDdb(
      {
        json,
        sheet,
        ddbId: plan.ddbId,
        ddbSheet: plan.ddbSheet,
        xp: plan.xp,
        items: planInventoryRows(plan, generateItemId),
        currency: plan.currency,
        preserveKeys: input.preserveKeys,
      },
      ddb,
      existingPath ?? null,
    )
    // A Re-convert, or an import converted where it sits, can be wearing something.
    await syncAfterSave(result.path, sheet.name)
    new Notice(
      `${sheet.name} ${result.firstConversion ? 'is now a Vault character' : 're-converted from D&D Beyond'}.` +
        (missing.length > 0 ? ` No note was found for: ${missing.join(', ')}.` : ''),
      missing.length > 0 ? 20000 : undefined,
    )
    return result.path
  } catch (err) {
    new Notice(reported('VEA3K3', `Could not convert the character: ${reasonOf(err)}`, err), 20000)
    return null
  }
}

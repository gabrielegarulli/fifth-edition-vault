// The character store: writing a character note (its frontmatter, fences and
// Atlas fields) from an import, a conversion or the builder.

import {
  readSheetFromNote,
  CHARSHEET_FENCE,
  SHEET_VERSION,
  type Sheet,
  VAULT_CHARACTER_FENCE,
  persistedVaultCharacter,
  ChoicesMovedOnError,
  readVaultCharacterOrThrow,
  sameChoices,
  vaultCharacterProblems,
  type VaultCharacterJson,
  isLocalId,
  extractInventoryForWrite,
  writeInventoryToNote,
  type InventoryCurrency,
  type InventoryItem,
  extractVitalsForWrite,
  seedFromSheet,
  setXp,
  writeVitalsToNote,
  DETAILS_KEY,
  readCharacterDetails,
  writeCharacterDetails,
  DEFAULT_DDB_SETTINGS,
  type KnownForm,
  withKnownForm,
} from '../../characterModel'
import { keptLists, withAtlasMirror } from './atlasMirror'
import { choicesBeforeReconvert, withPreservedReconvertChoices } from './reconvert'
import { withSceneEffect, type SceneEffect } from '../../spellEffects'
import { fromYaml, parseNote, serialiseNote, setFence, toYaml } from '../../platform'
import type { StateVault } from '../../platform'

/**
 * Writing a character note.
 *
 * Ported from `obsidian-vault-characters`' section 4 (MYDND-7). It is the
 * reason that plugin had to be absorbed rather than left alongside this one:
 * two plugins writing one file, on top of Obsidian rewriting frontmatter as a
 * side effect of the vault being open, is how state gets lost — and nothing in
 * the lore vault is in any repository, so there is no undo.
 *
 * **The managed region is the contract.** Everything between the two markers
 * belongs to this plugin and is replaced wholesale on re-sync. Everything else
 * in the note — prose below it, frontmatter keys this plugin does not own — is
 * the player's and must survive. That is invariant 1, and the tests for this
 * module exist mostly to hold it.
 *
 * ## What is inherited rather than chosen
 *
 * The `vc_` frontmatter prefix, the ` ```charsheet ` fence and
 * `vc_sheet_version` all come from the plugin this replaces, and notes carrying
 * them exist in the author's vault today — read by Atlas as well as by us.
 * They are kept deliberately: renaming them would rewrite real
 * files to no benefit. See ADR 0004.
 */

const BEGIN_MARKER = '<!-- vault-characters:begin — managed, replaced on re-sync -->'
const END_MARKER = '<!-- vault-characters:end -->'

/** The frontmatter key that makes a note a character. Identity, not the folder. */
export const DDB_ID_KEY = 'vc_ddb_id'

/**
 * The D&D Beyond id a Vault character was converted from (MYDND-105).
 *
 * Provenance, not identity: a converted character's `vc_ddb_id` is a fresh
 * `local:` id, which is what makes every surface treat it as a Vault
 * character. This key is what Re-convert fetches, and what stops a second
 * import of the same sheet from creating a second note.
 */
export const DDB_SOURCE_KEY = 'vc_ddb_source'

/** What the writer needs to know about how the user wants notes written. */
export interface CharacterNoteSettings {
  /** Folder new character notes are created in. */
  folder: string
  /** Write `statblock: true`, which is what lets an Atlas token link here. */
  exposeToAtlas: boolean
  /**
   * An Atlas statblock template to draw the note with, by its id: the sheet is
   * mirrored into that template's frontmatter keys (MYDND-190, `atlasMirror.ts`).
   * Empty or absent: no template, and a mirror written before is taken off.
   */
  atlasTemplateId?: string
}

/** Characters Obsidian will not accept in a filename. */
export function sanitiseFileName(name: unknown): string {
  return (
    String(name)
      .replace(/[\\/:*?"<>|#^[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim() || 'Character'
  )
}

/**
 * The frontmatter this plugin owns.
 *
 * `statblock: true` is the load-bearing key: it is what makes Atlas resolve
 * this note as a linkable creature (`frontmatterSource`), which is how a token
 * on a map picks up the character's name and hit points, and what lists it in
 * Atlas' own creature pickers. Where Fantasy Statblocks is installed, it also
 * puts the character in that plugin's bestiary.
 *
 * `syncedAt` is passed in rather than read from the clock here, because this
 * feeds a `Vault.process` transform and that **must be pure**: Obsidian re-runs
 * the transform if the file changed underneath, and a `new Date()` inside would
 * write a different timestamp on the retry than the one already reported.
 */
export function managedFrontmatter(
  sheet: Sheet,
  settings: CharacterNoteSettings,
  syncedAt: string,
): Record<string, unknown> {
  const fm: Record<string, unknown> = {
    name: sheet.name,
    [DDB_ID_KEY]: sheet.ddb_id,
    vc_synced: syncedAt,
    vc_sheet_version: SHEET_VERSION,
  }
  if (settings.exposeToAtlas) fm.statblock = true
  if (typeof sheet.ac === 'number') fm.ac = sheet.ac
  if (typeof sheet.hp?.max === 'number') fm.hp = sheet.hp.max
  return fm
}

/** The collections a re-sync is checked against, with how to name a loss. */
const TRACKED_COLLECTIONS = [
  { key: 'attacks', one: 'attack', many: 'attacks' },
  { key: 'feature_dice', one: 'feature die', many: 'feature dice' },
  { key: 'spells', one: 'spell level', many: 'spell levels' },
  { key: 'hit_dice', one: 'hit-dice line', many: 'hit-dice lines' },
] as const

/**
 * What a re-sync is about to take away.
 *
 * Found by testing rather than by design: re-syncing Gibbs the day he was
 * imported silently emptied his attacks, because D&D Beyond had stopped
 * reporting both Psychic Blades entries — the payload was otherwise identical.
 * A Soulknife whose only attacks disappear without a word is the sort of thing
 * noticed mid-combat, so a shrinking collection now says so.
 *
 * It deliberately does **not** keep the old values. The sheet mirrors D&D
 * Beyond, and silently preserving data that is no longer there would strand a
 * weapon on the sheet forever once it is sold. Warn, and let the player decide.
 */
export function describeSheetLosses(before: Sheet | null, after: Sheet | null): string[] {
  if (!before || !after) return []
  const losses: string[] = []
  const count = (sheet: Sheet, key: string): number => {
    const v = (sheet as unknown as Record<string, unknown>)[key]
    return Array.isArray(v) ? v.length : 0
  }

  for (const { key, one, many } of TRACKED_COLLECTIONS) {
    const was = count(before, key)
    const now = count(after, key)
    if (was > 0 && now < was) {
      const gone = was - now
      losses.push(`${gone} ${gone === 1 ? one : many} (${was} → ${now})`)
    }
  }
  return losses
}

/**
 * The note text for a sheet, preserving anything already in the file.
 *
 * Pure, and the single place the note's shape is decided — which is what lets
 * it be handed straight to `StateVault.write` as its transform.
 *
 * @throws when the existing note's frontmatter cannot be parsed. `parseNote`
 *   refuses rather than degrading to `{}`, because writing `{}` back would
 *   delete whatever the player was midway through typing.
 */
export function renderNote(
  sheet: Sheet,
  settings: CharacterNoteSettings,
  existing: string,
  syncedAt: string,
): string {
  const { frontmatter: oldFm, body: oldBody } = parseNote(existing || '')

  const fm = { ...oldFm, ...managedFrontmatter(sheet, settings, syncedAt) }
  // Turning the Atlas toggle off has to *remove* the flag, not just stop
  // writing it — otherwise a note imported while it was on stays linkable.
  if (!settings.exposeToAtlas) delete fm.statblock

  // `notePath` is runtime-only and must not reach the file: a note recording
  // its own path would be wrong the moment it were renamed.
  const persisted: Sheet = { ...sheet }
  delete persisted.notePath

  const managed = [
    BEGIN_MARKER,
    '```' + CHARSHEET_FENCE,
    toYaml(persisted).trimEnd(),
    '```',
    END_MARKER,
  ].join('\n')

  let body: string
  const begin = oldBody.indexOf(BEGIN_MARKER)
  const end = oldBody.indexOf(END_MARKER)
  if (begin !== -1 && end !== -1 && end > begin) {
    body = oldBody.slice(0, begin) + managed + oldBody.slice(end + END_MARKER.length)
  } else if (oldBody.trim()) {
    // An existing note with no managed region: put the sheet on top and keep
    // everything that was there below it.
    body = `${managed}\n\n${oldBody.replace(/^\n+/, '')}`
  } else {
    body = `${managed}\n\n## Notes\n\n`
  }

  // The leading newline is what puts a blank line between the frontmatter and
  // the body, matching the notes already in the vault.
  const text = serialiseNote({ frontmatter: fm, body: `\n${body.replace(/^\n+/, '')}` })
  // The Atlas template mirror follows the settings here, on every import,
  // re-sync and save: on with an id, off (and its keys gone) without (MYDND-190).
  return withAtlasMirror(text, settings.exposeToAtlas ? (settings.atlasTemplateId ?? '') : '')
}

/**
 * A character note with `statblock` and the template mirror set as the
 * settings say, and nothing else touched. Pure; `applyAtlasSettings`' transform.
 * A note with no charsheet fence is not a sheet this plugin wrote, and is left.
 */
export function withAtlasSettings(
  markdown: string,
  settings: Pick<CharacterNoteSettings, 'exposeToAtlas' | 'atlasTemplateId'>,
): string {
  if (!readSheetFromNote(markdown, fromYaml)) return markdown
  const { frontmatter, body } = parseNote(markdown)
  const flagged = frontmatter.statblock === true
  let text = markdown
  if (settings.exposeToAtlas && !flagged) text = serialiseNote({ frontmatter: { ...frontmatter, statblock: true }, body })
  if (!settings.exposeToAtlas && flagged) {
    const fm = { ...frontmatter }
    delete fm.statblock
    text = serialiseNote({ frontmatter: fm, body })
  }
  return withAtlasMirror(text, settings.exposeToAtlas ? (settings.atlasTemplateId ?? '') : '')
}

/** What bringing every character in step with the Atlas settings did. */
export interface AtlasApplied {
  /** How many notes changed. */
  changed: number
  /** The lists that hold somebody's own text, and so were left as they are (MYDND-475). */
  kept: { path: string; lists: string[] }[]
}

export interface SaveResult {
  path: string
  /** Collections D&D Beyond no longer reports. Empty on a first import. */
  losses: string[]
  created: boolean
}

/**
 * A Vault character's note text: the managed charsheet region, then the
 * ` ```vault-character ` fence, from one existing text (MYDND-23).
 *
 * Pure, and composed from the two writers that already exist — `renderNote` for
 * the sheet and `setFence` for the choices — so the vault-character fence is
 * placed exactly like ` ```vault-inventory ` and ` ```vault-vitals `: replaced
 * where it is, appended when it is not, and never inside the managed region
 * that a re-render replaces wholesale.
 */
export function renderVaultCharacterNote(
  json: VaultCharacterJson,
  sheet: Sheet,
  settings: CharacterNoteSettings,
  existing: string,
  syncedAt: string,
): string {
  const { frontmatter, body } = parseNote(renderNote(sheet, settings, existing, syncedAt))
  const text = serialiseNote({
    frontmatter,
    body: setFence(body, VAULT_CHARACTER_FENCE, persistedVaultCharacter(json)),
  })
  // The builder's details (MYDND-216), in the same write: frontmatter and the
  // body's details region, never the fence. Absent, the note's are left alone.
  const details = json[DETAILS_KEY]
  return details && typeof details === 'object' ? writeCharacterDetails(text, details) : text
}

/** A note's choices with its details (MYDND-216), so the builder's edit shows and keeps them. Throws, as a writer's read. */
const choicesIn = (markdown: string): VaultCharacterJson => ({
  ...readVaultCharacterOrThrow(markdown),
  [DETAILS_KEY]: readCharacterDetails(markdown),
})

/**
 * A note with one row's scene effect set, or cleared with `null` (MYDND-319).
 *
 * Pure. Only the ` ```vault-character ` fence changes, and inside it only
 * `scene_effects`: every other choice is written back as it was read. **A
 * writer refuses**: a note with no fence, or one that will not parse, throws
 * rather than write a fence holding nothing but the effect.
 */
export function withSceneEffectInNote(markdown: string, key: string, effect: SceneEffect | null): string {
  const json = readVaultCharacterOrThrow(markdown)
  const { frontmatter, body } = parseNote(markdown)
  return serialiseNote({
    frontmatter,
    body: setFence(body, VAULT_CHARACTER_FENCE, persistedVaultCharacter(withSceneEffect(json, key, effect))),
  })
}

/**
 * A note with one Beast form learned or forgotten (MYDND-408). Pure, and its
 * rules are `withSceneEffectInNote`'s: one key of the fence, or a refusal.
 */
export function withKnownFormInNote(markdown: string, form: KnownForm, known: boolean): string {
  const json = readVaultCharacterOrThrow(markdown)
  const { frontmatter, body } = parseNote(markdown)
  return serialiseNote({
    frontmatter,
    body: setFence(body, VAULT_CHARACTER_FENCE, persistedVaultCharacter(withKnownForm(json, form, known))),
  })
}

/**
 * A note with one top-level key in its ` ```vault-character ` fence set, or
 * removed when `value === undefined` (MYDND-344).
 *
 * Pure. Only the fence changes and only that key: frontmatter, charsheet and
 * every other choice are written back as read. **A writer refuses**: a note
 * with no fence, or invalid YAML, throws rather than writing a partial block.
 */
export function withVaultCharacterKeyInNote(markdown: string, key: string, value: unknown): string {
  const json = readVaultCharacterOrThrow(markdown)
  const { frontmatter, body } = parseNote(markdown)
  const next: VaultCharacterJson = { ...json }
  if (value === undefined) delete next[key]
  else next[key] = value
  return serialiseNote({
    frontmatter,
    body: setFence(body, VAULT_CHARACTER_FENCE, persistedVaultCharacter(next)),
  })
}

/** Everything a conversion writes, built by the caller from the reviewed plan (MYDND-105). */
export interface DdbConversion {
  /** The choices, with `ddbImport` stamped. */
  json: VaultCharacterJson
  /** Projected from `json`; `ddb_id` is the character's `local:` id. */
  sheet: Sheet
  /** The D&D Beyond id it came from. */
  ddbId: string
  /** The sheet as D&D Beyond reported it, which the vitals overlay seeds from. */
  ddbSheet: Sheet
  xp: number | null
  /** What D&D Beyond says it carries, as inventory rows and a purse. */
  items: InventoryItem[]
  currency: InventoryCurrency
  /** The private domains' choices a Re-convert keeps (`reconvert.ts`); none by default. */
  preserveKeys?: readonly string[]
}

/**
 * A converted character's note text, from one existing text (MYDND-105).
 *
 * Pure, and composed from the writers that already exist, so it can be handed
 * to `StateVault.write` as one transform: the whole conversion is one file
 * write (ADR 0003).
 *
 * 1. The charsheet and the ` ```vault-character ` fence (`renderVaultCharacterNote`).
 * 2. `vc_ddb_source`.
 * 3. On a **first** conversion only: the ` ```vault-vitals ` overlay seeded from
 *    D&D Beyond's hit points, never over a fence the vault already has (after
 *    the handover the vault is where the character is played, ADR 0006); and
 *    D&D Beyond's items and purse **added** to ` ```vault-inventory `.
 *
 * A re-conversion (`firstConversion: false`) replaces only the choices and the
 * sheet, keeping the choices D&D Beyond cannot know (`reconvert.ts`, MYDND-347).
 * The caller has kept them already, before it built the sheet; here they are
 * kept again from the text this write replaces. By then inventory and vitals are the vault's, and adding D&D Beyond's
 * items a second time would duplicate every one.
 */
export function renderConvertedNote(
  conversion: DdbConversion,
  settings: CharacterNoteSettings,
  existing: string,
  syncedAt: string,
  firstConversion: boolean,
): string {
  const json = firstConversion
    ? conversion.json
    : withPreservedReconvertChoices(conversion.json, choicesBeforeReconvert(existing), conversion.preserveKeys)
  let text = renderVaultCharacterNote(json, conversion.sheet, settings, existing, syncedAt)
  const { frontmatter, body } = parseNote(text)
  text = serialiseNote({ frontmatter: { ...frontmatter, [DDB_SOURCE_KEY]: conversion.ddbId }, body })
  if (!firstConversion) return text

  const vitals = extractVitalsForWrite(text)
  if (!vitals.present) {
    let seeded = seedFromSheet(vitals, conversion.ddbSheet)
    if (conversion.xp !== null) seeded = setXp(seeded, conversion.xp)
    text = writeVitalsToNote(text, seeded, syncedAt)
  }

  if (conversion.items.length > 0 || Object.values(conversion.currency).some(n => n > 0)) {
    const inv = extractInventoryForWrite(text)
    const c = conversion.currency
    text = writeInventoryToNote(text, {
      currency: {
        pp: (inv.currency.pp || 0) + c.pp,
        gp: (inv.currency.gp || 0) + c.gp,
        sp: (inv.currency.sp || 0) + c.sp,
        cp: (inv.currency.cp || 0) + c.cp,
      },
      items: [...inv.items, ...conversion.items],
    })
  }
  return text
}

export interface ConversionResult extends SaveResult {
  /** False when the note was already this Vault character: a Re-convert. */
  firstConversion: boolean
}

export interface CharacterStore {
  /** The vault path of the note holding `ddbId`, or `null` when there is none. */
  findByDdbId(ddbId: string): string | null
  /**
   * Write a sheet to its note, creating or re-syncing as appropriate: the
   * target, else the note carrying this id, else `<folder>/<name>.md` when free,
   * else `<name> 2.md` (MYDND-368). **Refuses** a note that carries another id.
   */
  save(sheet: Sheet, settings: CharacterNoteSettings, targetPath?: string | null): Promise<SaveResult>
  /**
   * Write a Vault character — its choices and the sheet projected from them —
   * in one file write (MYDND-23).
   *
   * The sheet is built by the caller (`vaultCharacter.buildVaultSheet`), which
   * is what keeps this layer free of the catalogs. `sheet.ddb_id` is the
   * character's identity and must be a `local:` id.
   *
   * `over` is the character these choices were made or merged against, as
   * `readVaultCharacter` gave it (MYDND-506). A note that no longer holds it is
   * **refused**, decided inside the write.
   */
  saveVaultCharacter(
    json: VaultCharacterJson,
    sheet: Sheet,
    settings: CharacterNoteSettings,
    targetPath?: string | null,
    over?: VaultCharacterJson | null,
  ): Promise<SaveResult>
  /**
   * A Vault character's choices, read back for the builder's edit mode
   * (MYDND-24). **Throws** on a missing note or a fence that will not parse —
   * an editor opened on a blank draft would save a blank character over it.
   */
  readVaultCharacter(path: string): Promise<VaultCharacterJson>
  /** The Vault character converted from this D&D Beyond id, or `null` (MYDND-105). */
  findByDdbSource(ddbId: string): string | null
  /**
   * Put every character note in step with the Atlas settings now, rather than
   * at its next import or save (MYDND-190): the template mirror on or off, and
   * `statblock` with it. One write per note; nothing else in a note moves.
   * Answers how many notes changed.
   */
  applyAtlasSettings(settings: Pick<CharacterNoteSettings, 'exposeToAtlas' | 'atlasTemplateId'>): Promise<AtlasApplied>
  /**
   * Write a D&D Beyond conversion in one file write (MYDND-105).
   *
   * Lands on, in order: `targetPath`; the Vault character already converted
   * from this id (a Re-convert); the note imported the old way under this id
   * (Convert in place); or a fresh path. **Refuses** a note that belongs to
   * any other character.
   */
  convertFromDdb(
    conversion: DdbConversion,
    settings: CharacterNoteSettings,
    targetPath?: string | null,
  ): Promise<ConversionResult>
  /**
   * Set or clear the scene effect a spell or attack row plays (MYDND-319), in
   * one file write that touches nothing else. Throws where the note has no
   * usable vault-character fence.
   */
  setSceneEffect(path: string, key: string, effect: SceneEffect | null): Promise<void>
  /** Learn or forget one of a Druid's known forms (MYDND-408), in one file write, as `setSceneEffect`. */
  setKnownForm(path: string, form: KnownForm, known: boolean): Promise<void>
  /**
   * Set or remove (`value === undefined`) one top-level key inside a note's
   * ` ```vault-character ` fence in one file write that touches nothing else
   * (MYDND-344). Throws where the note has no usable vault-character fence.
   */
  setVaultCharacterKey(path: string, key: string, value: unknown): Promise<void>
}

export function createCharacterStore(
  vault: StateVault,
  now: () => Date = () => new Date(),
  // The character folder from the plugin's live settings, read on every search
  // (MYDND-226). A character is searched for under it, at any depth.
  folder: () => string = () => DEFAULT_DDB_SETTINGS.folder,
): CharacterStore {
  /** Every note under the character folder: where a character is looked for. */
  const characterNotes = () => vault.notesUnder(folder())

  /**
   * The note carrying this D&D Beyond id, searched by **frontmatter**.
   *
   * A character is identified by `vc_ddb_id`, never by its filename — so a
   * player who renames `Gibbs.md` to `Gibbs the Bold.md`, or files it in
   * `characters/party/`, is re-synced in place. A note moved **out of** the
   * character folder is no longer found (MYDND-226, ADR 0013). Resolving by the sanitised sheet name instead, which is what the
   * plugin this replaces did when not invoked from the open note, would create
   * a second file beside the first and leave two notes claiming one character.
   */
  const findByDdbId = (ddbId: string): string | null => {
    const want = String(ddbId)
    for (const note of characterNotes()) {
      if (String(note.frontmatter[DDB_ID_KEY] ?? '') === want) return note.path
    }
    return null
  }

  /** The `vc_ddb_id` a note carries; `undefined` for none, or for frontmatter that cannot be parsed. */
  const noteDdbId = (markdown: string): string | undefined => {
    try {
      const id = parseNote(markdown).frontmatter[DDB_ID_KEY]
      return id === undefined ? undefined : String(id)
    } catch {
      return undefined
    }
  }

  /**
   * Where an import with no target and no note of its own lands (MYDND-368).
   *
   * Its name, `<folder>/Gibbs.md`, only if that note is free or already this
   * id. A same-named note is otherwise someone else's — a local Gibbs, another
   * D&D Beyond Gibbs, or a hand-written note — and writing there replaced its
   * sheet and id and reported "Re-synced". So the import takes `Gibbs 2`, as a
   * new Vault character does.
   */
  const importPath = async (sheet: Sheet, folder: string): Promise<string> => {
    const named = `${folder}/${sanitiseFileName(sheet.name)}.md`
    const there = await vault.read(named)
    if (there !== null && noteDdbId(there) === String(sheet.ddb_id)) return named
    return freshPath(folder, sheet.name)
  }

  const save = async (
    sheet: Sheet,
    settings: CharacterNoteSettings,
    targetPath?: string | null,
  ): Promise<SaveResult> => {
    const path = targetPath || findByDdbId(sheet.ddb_id) || (await importPath(sheet, settings.folder))

    // Read before writing, so the warning can describe what is about to go.
    // A read plus a write rather than one operation, but only the write
    // mutates — the "one mutation is one file write" rule is intact.
    const existing = await vault.read(path)

    // A writer refuses (ADR 0003): an explicit target that is another
    // character's note — another D&D Beyond id, or a Vault character's
    // `local:` one — is never re-synced over (MYDND-368). A note with no id is
    // the player's own, and importing into it is how one is absorbed.
    if (existing !== null) {
      const fmId = parseNote(existing).frontmatter[DDB_ID_KEY]
      if (fmId !== undefined && String(fmId) !== String(sheet.ddb_id)) {
        throw new Error(`${path} belongs to character ${String(fmId)}, not ${sheet.ddb_id}`)
      }
    }

    const losses = describeSheetLosses(readSheetFromNote(existing ?? '', fromYaml), sheet)

    const syncedAt = now().toISOString()
    await vault.write(path, markdown => renderNote(sheet, settings, markdown, syncedAt))

    return { path, losses, created: existing === null }
  }

  /**
   * A path for a **new** Vault character that no note already occupies.
   *
   * A *new* character called "Gibbs" is not the Gibbs whose note is already
   * there, and writing to his file would replace his sheet with this one's. So
   * a taken name becomes `Gibbs 2`, the way Obsidian names a duplicate — for a
   * new Vault character, and since MYDND-368 for an import that finds no note
   * of its own (`importPath`). Compared case-insensitively, because Windows and
   * macOS file systems are.
   */
  const freshPath = (folder: string, name: string): string => {
    const taken = new Set(vault.notesIn(folder).map(n => n.slug.toLowerCase()))
    const base = sanitiseFileName(name)
    let candidate = base
    for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) candidate = `${base} ${n}`
    return `${folder}/${candidate}.md`
  }

  const saveVaultCharacter = async (
    json: VaultCharacterJson,
    sheet: Sheet,
    settings: CharacterNoteSettings,
    targetPath?: string | null,
    over?: VaultCharacterJson | null,
  ): Promise<SaveResult> => {
    // A writer refuses (ADR 0003). Both checks are cheap, and both guard a file
    // nothing else holds a copy of.
    if (!isLocalId(sheet.ddb_id)) {
      throw new Error(`a Vault character needs a local id, not "${sheet.ddb_id}"`)
    }
    const problems = vaultCharacterProblems(json)
    if (problems.length > 0) throw new Error(`cannot save this character: ${problems.join('; ')}`)

    const path = targetPath || findByDdbId(sheet.ddb_id) || freshPath(settings.folder, sheet.name)
    const existing = await vault.read(path)

    // The note at the path must be this character or nothing. A rebuild run
    // against the wrong note — a D&D Beyond character's — would otherwise
    // replace its imported sheet with a Vault projection, and there is no undo.
    if (existing !== null) {
      const fmId = parseNote(existing).frontmatter[DDB_ID_KEY]
      if (fmId !== undefined && String(fmId) !== sheet.ddb_id) {
        throw new Error(`${path} belongs to character ${String(fmId)}, not ${sheet.ddb_id}`)
      }
    }

    const syncedAt = now().toISOString()
    await vault.write(path, markdown => {
      if (over && !sameChoices(choicesIn(markdown), over)) throw new ChoicesMovedOnError()
      return renderVaultCharacterNote(json, sheet, settings, markdown, syncedAt)
    })
    return { path, losses: [], created: existing === null }
  }

  const findByDdbSource = (ddbId: string): string | null => {
    const want = String(ddbId)
    for (const note of characterNotes()) {
      if (isLocalId(note.frontmatter[DDB_ID_KEY]) && String(note.frontmatter[DDB_SOURCE_KEY] ?? '') === want) {
        return note.path
      }
    }
    return null
  }

  const convertFromDdb = async (
    conversion: DdbConversion,
    settings: CharacterNoteSettings,
    targetPath?: string | null,
  ): Promise<ConversionResult> => {
    const { sheet, ddbId } = conversion
    if (!isLocalId(sheet.ddb_id)) {
      throw new Error(`a converted character needs a local id, not "${sheet.ddb_id}"`)
    }
    const problems = vaultCharacterProblems(conversion.json)
    if (problems.length > 0) throw new Error(`cannot convert this character: ${problems.join('; ')}`)

    const path =
      targetPath || findByDdbSource(ddbId) || findByDdbId(ddbId) || freshPath(settings.folder, sheet.name)
    const existing = await vault.read(path)

    // The note must be this character: unclaimed, the old import of this D&D
    // Beyond id, or the Vault character already converted from it, under the
    // same local id the caller built the sheet with. Anything else is another
    // character's note, and there is no undo.
    let firstConversion = true
    if (existing !== null) {
      const fm = parseNote(existing).frontmatter
      const fmId = fm[DDB_ID_KEY] === undefined ? undefined : String(fm[DDB_ID_KEY])
      if (fmId !== undefined && isLocalId(fmId)) {
        if (String(fm[DDB_SOURCE_KEY] ?? '') !== ddbId) {
          throw new Error(`${path} is Vault character ${fmId}, which was not converted from D&D Beyond ${ddbId}`)
        }
        if (fmId !== sheet.ddb_id) throw new Error(`${path} is ${fmId}, not ${sheet.ddb_id}`)
        firstConversion = false
      } else if (fmId !== undefined && fmId !== ddbId) {
        throw new Error(`${path} belongs to character ${fmId}, not ${ddbId}`)
      }
    }

    const syncedAt = now().toISOString()
    await vault.write(path, markdown => renderConvertedNote(conversion, settings, markdown, syncedAt, firstConversion))
    return { path, losses: [], created: existing === null, firstConversion }
  }

  const readVaultCharacter = async (path: string): Promise<VaultCharacterJson> => {
    const markdown = await vault.read(path)
    if (markdown === null) throw new Error('the note no longer exists')
    return choicesIn(markdown)
  }

  const applyAtlasSettings = async (
    settings: Pick<CharacterNoteSettings, 'exposeToAtlas' | 'atlasTemplateId'>,
  ): Promise<AtlasApplied> => {
    const paths = characterNotes().filter(n => n.frontmatter[DDB_ID_KEY] !== undefined).map(n => n.path)
    const applied: AtlasApplied = { changed: 0, kept: [] }
    for (const path of paths) {
      const before = await vault.read(path)
      await vault.write(path, markdown => withAtlasSettings(markdown, settings))
      // Read back, since the mirror's own part is laid on after the transform.
      const after = (await vault.read(path)) ?? ''
      if (after !== before) applied.changed += 1
      const lists = keptLists(after)
      if (lists.length > 0) applied.kept.push({ path, lists })
    }
    return applied
  }

  const setSceneEffect = async (path: string, key: string, effect: SceneEffect | null): Promise<void> => {
    await vault.write(path, markdown => withSceneEffectInNote(markdown, key, effect))
  }

  const setKnownForm = async (path: string, form: KnownForm, known: boolean): Promise<void> => {
    await vault.write(path, markdown => withKnownFormInNote(markdown, form, known))
  }

  const setVaultCharacterKey = async (path: string, key: string, value: unknown): Promise<void> => {
    await vault.write(path, markdown => withVaultCharacterKeyInNote(markdown, key, value))
  }

  return {
    findByDdbId,
    save,
    saveVaultCharacter,
    readVaultCharacter,
    findByDdbSource,
    convertFromDdb,
    applyAtlasSettings,
    setSceneEffect,
    setKnownForm,
    setVaultCharacterKey,
  }
}

/**
 * The importer every 5etools kind extends: one record in, one outcome out.
 *
 * What is already in the vault decides the write (MYDND-294): a note's
 * `source` says whose it is, its `export_hash` whether it was edited, and a
 * rules-folder note of the same slug keeps an imported one off that slug. A
 * reprint is dropped only when its newer printing is present. The why, and
 * the measurements, are in `docs/lessons/importers.md`.
 */
import { noteFields, stampedWrite } from '../../../compendium'
import { resolveRuleFolder, type NoteFoldersSettings } from '../../../platform'
import type { VaultAdapter } from '../fileHandler'
import { slugForNote, sourceForRecord } from '../helpers/mapperHelpers'
import { FIVEETOOLS_ENTITY_FOLDERS, fiveEToolsFolderFor, type FiveEToolsEntityKind } from '../entityFolders'
import type { FiveEToolsRecord, MappedNote } from '../types'
import type { IndexedKey } from '../recordIndex'

export { slugForNote }


export interface WritableVault extends VaultAdapter {
  create(path: string, content: string): Promise<unknown>
  /**
   * Rewrites an existing note in one read-modify-write: Obsidian's
   * `Vault.process`. A re-import updates a note through it (MYDND-294).
   */
  process(path: string, transform: (current: string) => string): Promise<unknown>
  createFolder?(path: string): Promise<unknown>
  getFolderByPath?(path: string): unknown
}


/**
 * What one importer did with the records it was handed. Every record lands in
 * exactly one count:
 *
 * - `imported`, the notes created;
 * - `updated`, the notes an earlier import wrote, untouched since, whose new
 *   text differs (MYDND-294);
 * - `skipped`, the SRD 5.2.1 records, the ones a subclass's `shouldSkip`
 *   drops, the notes already up to date, the notes edited since they were
 *   imported, and the records a rules folder already holds;
 * - `reprinted`, the records superseded by a newer printing (`reprintedAs`)
 *   that is present: read by this import, or a note in a rules folder.
 */
export interface ImportCounts {
  imported: number
  updated: number
  skipped: number
  reprinted: number
}

/** What the coordinator knows that one importer's records do not. */
export interface ImportContext {
  /**
   * Whether the import read a record of this name (and source, when given).
   * The coordinator answers from its whole index; alone, an importer answers
   * from the records it was handed.
   */
  isLoaded?: (name: string, source?: string) => boolean
  /**
   * The paths a record of this import has already taken, across files. The
   * first record of a name and source keeps its note; a later one of the same
   * is skipped, as before MYDND-294. 5etools prints a few statblocks twice
   * under one source (the Steel Defender, the Beasts of the Land, Sea and
   * Sky), and without this the two would rewrite each other on every run.
   * Alone, an importer keeps its own.
   */
  claimed?: Set<string>
  /**
   * Every record the import loaded under one array key, from any file: a
   * class's `classFeature`s, a subclass's `subclassFeature`s and its class
   * (MYDND-333). Alone, an importer reads them from the container it was
   * handed, if any.
   */
  records?: (key: IndexedKey) => FiveEToolsRecord[]
}

/** The `source` of the SRD edition's notes, which supersede the printings the SRD reprints. */
const SRD_NOTE_SOURCE = 'SRD 5.2.1'

/** A note already at a path: its text (`null` when it could not be read) and its `source`. */
interface ExistingNote {
  text: string | null
  source: string | undefined
}

type Outcome = keyof ImportCounts

/** One `import` call's view of the context, every answer filled in. */
type Run = Required<Pick<ImportContext, 'isLoaded' | 'claimed'>>

export abstract class EntityImporter {
  constructor(
    protected readonly vault: WritableVault,
    protected readonly folders: NoteFoldersSettings,
    protected readonly context: ImportContext = {},
  ) {}

  protected abstract readonly recordKeys: readonly string[]
  protected abstract readonly entityName: string
  /** Every kind this importer writes: the rules folders a reprint's newer printing may be in. */
  protected abstract readonly kinds: readonly FiveEToolsEntityKind[]

  /**
   * Maps one current record to a vault note.
   *
   * @param record Named 5etools record.
   * @returns Mapped note.
   */
  protected abstract map(record: FiveEToolsRecord): Promise<MappedNote> | MappedNote

  /**
   * The kind of a mapped note, which names both its 5etools folder and the
   * rules folder whose notes it must not shadow.
   *
   * @param note Mapped note.
   * @returns One of `kinds`.
   */
  protected abstract kindFor(note: MappedNote): FiveEToolsEntityKind

  /**
   * Drops records that should not become notes and counts them as skipped.
   *
   * @param _record Candidate record that is not a reprint.
   * @returns True when the record should be skipped.
   */
  protected shouldSkip(_record: FiveEToolsRecord): boolean {
    return false
  }

  /**
   * Imports current records from a vault JSON path or pre-parsed 5etools data.
   * Every record lands in one count, so the counts add up to the records
   * handed in.
   *
   * @param source Vault path to a JSON file, parsed JSON container, or record array.
   * @returns Import counts.
   */
  async import(
    source: string | Record<string, unknown> | FiveEToolsRecord[],
    onRecord?: (done: number, total: number) => void,
  ): Promise<ImportCounts> {
    const records = await this.resolveRecords(source)
    const run: Run = {
      isLoaded: this.context.isLoaded ?? loadedAmong(records),
      claimed: this.context.claimed ?? new Set<string>(),
    }
    const counts: ImportCounts = { imported: 0, updated: 0, skipped: 0, reprinted: 0 }
    for (const [index, record] of records.entries()) {
      counts[await this.importOne(record, run)] += 1
      onRecord?.(index + 1, records.length)
    }
    return counts
  }

  /**
   * One record: superseded, skipped, or written to the first path it may
   * take. The clean slug is the first, unless a rules-folder note has it: the
   * catalog lists that note in its place, so an imported note there could
   * never be opened. Then `<slug>-<source>`. At either path, a note of the
   * same `source` is this record's own, and a stamped one is updated; a note
   * of another `source` is another record's, and the next path is tried; a
   * note with no `source` is the user's, and is left alone. A path an
   * earlier record of this import took is not taken again (`claimed`).
   */
  private async importOne(record: FiveEToolsRecord, run: Run): Promise<Outcome> {
    if (await this.isSuperseded(record, run.isLoaded)) return 'reprinted'
    if (isSrd52Record(record) || this.shouldSkip(record)) return 'skipped'

    const note = await this.map(record)
    const kind = this.kindFor(note)
    const slug = note.slug ?? slugForNote(note.name)
    // As the note says it: `unknown` for a record that names none (MYDND-451).
    const source = sourceForRecord(record)

    const ruled = await this.noteAt(`${this.ruleFolder(kind)}/${slug}.md`)
    if (ruled && sameSource(ruled.source, source)) return 'skipped'

    const folder = fiveEToolsFolderFor(kind, this.folders)
    const paths = ruled ? [] : [`${folder}/${slug}.md`]
    if (sourceOf(record)) paths.push(`${folder}/${slug}-${slugForNote(source)}.md`)

    for (const path of paths) {
      const existing = await this.noteAt(path)
      if (!existing) {
        await this.ensureFolder(folder)
        await this.vault.create(path, note.markdown)
        run.claimed.add(path)
        return 'imported'
      }
      if (existing.text === null) return 'skipped'
      if (sameSource(existing.source, source)) {
        if (run.claimed.has(path)) return 'skipped'
        run.claimed.add(path)
        return this.rewrite(path, existing.text, note.markdown)
      }
      if (existing.source === undefined) return 'skipped'
    }
    return 'skipped'
  }

  /**
   * Updates a note an earlier import wrote, when it is untouched since and
   * the new text differs: one `process`, which writes only over the text it
   * was decided on. A note that changed in between is left as it now is, and
   * token art the note was given is kept (`stampedWrite`, MYDND-442). A note
   * whose text is the same is not written, but for a wrong `edition`.
   */
  private async rewrite(path: string, before: string, mapped: string): Promise<Outcome> {
    const { outcome, text } = await stampedWrite(before, mapped)
    if (outcome === 'preserved') return 'skipped'
    const next = outcome === 'unchanged' ? withCorrectedEdition(before, mapped) : text
    if (next === null) return 'skipped'
    let raced = false
    await this.vault.process(path, current => {
      if (current === before) return next
      raced = true
      return current
    })
    return raced ? 'skipped' : 'updated'
  }

  /**
   * Whether a newer printing of this record is present: read by this import,
   * or a note at its slug in one of this importer's rules folders, of its
   * source or the SRD's. A reprint whose newer printing is in neither is
   * imported, so a 2014 book imported alone is not dropped (MYDND-294).
   */
  private async isSuperseded(record: FiveEToolsRecord, isLoaded: NonNullable<ImportContext['isLoaded']>): Promise<boolean> {
    for (const target of this.reprintTargetsOf(record)) {
      if (isLoaded(target.name, target.source)) return true
      for (const kind of this.kinds) {
        const note = await this.noteAt(`${this.ruleFolder(kind)}/${slugForNote(target.name)}.md`)
        if (!note) continue
        if (!target.source || sameSource(note.source, target.source) || note.source === SRD_NOTE_SOURCE) return true
      }
    }
    return false
  }

  /**
   * The newer printings a record names, as records of this kind: by default
   * `reprintTargets`. A subclass names its own by short name and class
   * (`ClassImporter`).
   */
  protected reprintTargetsOf(record: FiveEToolsRecord): { name: string; source?: string }[] {
    return reprintTargets(record)
  }

  private ruleFolder(kind: FiveEToolsEntityKind): string {
    return resolveRuleFolder(FIVEETOOLS_ENTITY_FOLDERS[kind], this.folders)
  }

  /** The note at a path, or `null` when there is none. */
  private async noteAt(path: string): Promise<ExistingNote | null> {
    if (!(await this.vault.exists(path))) return null
    let text: string
    try {
      text = await this.vault.read(path)
    } catch {
      return { text: null, source: undefined }
    }
    const source = noteFields(text)?.source
    return { text, source: typeof source === 'string' && source.trim() ? source.trim() : undefined }
  }

  /**
   * Resolves named records, reprints included, from a path, parsed container, or record array.
   */
  private async resolveRecords(source: string | Record<string, unknown> | FiveEToolsRecord[]): Promise<FiveEToolsRecord[]> {
    if (Array.isArray(source)) {
      return source.filter(isRecord)
    }
    if (typeof source !== 'string') {
      return this.extractRecords(source, 'parsed data')
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await this.vault.read(source)) as unknown
    } catch {
      throw new Error(`Could not parse JSON: ${source}`)
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`The JSON file has no ${this.entityName} records: ${source}`)
    }
    return this.extractRecords(parsed as Record<string, unknown>, source)
  }

  private extractRecords(container: Record<string, unknown>, label: string): FiveEToolsRecord[] {
    const recordsValue = this.recordKeys
      .map(key => container[key])
      .find((value): value is unknown[] => Array.isArray(value))
    if (!recordsValue) throw new Error(`The JSON file has no ${this.entityName} records: ${label}`)
    if (!recordsValue.every(record => record && typeof record === 'object' && typeof (record as Record<string, unknown>).name === 'string')) {
      throw new Error(`The JSON file has unnamed ${this.entityName} records: ${label}`)
    }
    return recordsValue as FiveEToolsRecord[]
  }

  /**
   * Creates every segment of a configured destination folder.
   *
   * @param folder Destination folder.
   * @returns Promise resolved when folder creation is complete.
   */
  private async ensureFolder(folder: string): Promise<void> {
    if (!this.vault.createFolder || !this.vault.getFolderByPath) return
    const parts = folder.split('/')
    for (let index = 1; index <= parts.length; index += 1) {
      const path = parts.slice(0, index).join('/')
      if (!this.vault.getFolderByPath(path)) await this.vault.createFolder(path)
    }
  }
}

/** A `5.0e` edition on a line of its own, however it is quoted: any other value is left. */
const EDITION_LINE = /^(edition:[ \t]*)(["']?)5\.0e\2(?=[ \t]*\r?$)/m

/**
 * The note with `edition: 5.0e` corrected to `5.5e` and not one other byte
 * changed, when the record is a 2024 one (MYDND-477). An importer before this
 * wrote `5.0e` for most 2024 books, and `stampedWrite` compares bodies, so a
 * re-import would have left them. Only that way round: it is the mistake that
 * was made. A `5.0e` someone set by hand looks the same, and is corrected too.
 *
 * @param before The note as it is, its body untouched since it was imported.
 * @param mapped The note this import would write.
 * @returns The corrected text, or `null` when there is nothing to correct.
 */
function withCorrectedEdition(before: string, mapped: string): string | null {
  if (noteFields(mapped)?.edition !== '5.5e') return null
  const end = before.search(/\n---[ \t]*\r?(?:\n|$)/)
  if (end < 0) return null
  const next = before.slice(0, end + 1).replace(EDITION_LINE, '$1"5.5e"') + before.slice(end + 1)
  return next === before ? null : next
}

/**
 * Keeps the objects of a record array.
 *
 * @param record Candidate record.
 * @returns True when the record is an object.
 */
function isRecord(record: unknown): record is FiveEToolsRecord {
  return !!record && typeof record === 'object'
}

/** A record's source code, trimmed, or `''`. */
function sourceOf(record: FiveEToolsRecord): string {
  return typeof record.source === 'string' ? record.source.trim() : ''
}

/** Source codes compare without case: a note may say `xphb` for `XPHB`. */
function sameSource(noteSource: string | undefined, source: string): boolean {
  return (noteSource ?? '').toLowerCase() === source.toLowerCase()
}

/**
 * The newer printings a record names. `reprintedAs` holds `"Name|SOURCE"`
 * strings, or `{ uid, tag }` objects for another kind's record; a uid with no
 * source names the kind's default book, so it matches any source.
 *
 * @param record Candidate record.
 * @returns Its reprint targets, none when it is not a reprint.
 */
export function reprintTargets(record: FiveEToolsRecord): { name: string; source?: string }[] {
  const raw = record.reprintedAs
  const entries: unknown[] = Array.isArray(raw) ? raw : raw ? [raw] : []
  return entries.flatMap(entry => {
    const uid = typeof entry === 'string'
      ? entry
      : entry && typeof entry === 'object' && typeof (entry as Record<string, unknown>).uid === 'string'
        ? (entry as Record<string, unknown>).uid as string
        : ''
    const [name, source] = uid.split('|').map(part => part.trim())
    if (!name) return []
    return [source ? { name, source } : { name }]
  })
}

/**
 * The reprint test for an importer used alone: whether its own records hold
 * the newer printing.
 */
function loadedAmong(records: readonly FiveEToolsRecord[]): NonNullable<ImportContext['isLoaded']> {
  const keys = new Set<string>()
  const names = new Set<string>()
  for (const record of records) {
    const name = String(record.name).trim().toLowerCase()
    names.add(name)
    keys.add(`${name}|${sourceOf(record).toLowerCase()}`)
  }
  return (name, source) => {
    const wanted = name.trim().toLowerCase()
    return source ? keys.has(`${wanted}|${source.toLowerCase()}`) : names.has(wanted)
  }
}

/**
 * Checks whether a record belongs to SRD 5.2.1 (already bundled by the plugin).
 *
 * @param record Candidate 5etools record.
 * @returns True when `srd52` is set on the record or `source` is `srd52`.
 */
function isSrd52Record(record: FiveEToolsRecord): boolean {
  if (record.srd52 === true) return true
  if (typeof record.srd52 === 'string' && record.srd52.trim().length > 0) return true
  return typeof record.source === 'string' && record.source.trim().toLowerCase() === 'srd52'
}

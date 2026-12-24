import type { Sheet, SheetOverlay } from '../../characterModel'
import {
  extractInventoryForWrite,
  extractVitalsForWrite,
  extractVitalsFromNote,
  seedFromSheet,
  writeInventoryToNote,
  writeVitalsToNote,
  type Vitals,
} from '../../characterModel'
import type { StateVault } from '../../platform'

/**
 * The ` ```vault-vitals ` store: the one `Vault.process` write over a
 * character's vitals (MYDND-10).
 *
 * Everything it writes is decided by the pure half,
 * `characterModel/model/vitals.ts` (MYDND-200): the fence's shape, parsing and
 * serialising, and every transform a mutation applies. This file is only the
 * read-modify-write around them, so it stays in the state layer, whose rules
 * (ADR 0003) apply to it and to nothing below it.
 */

export interface VitalsStore {
  /** Read one character's vitals. */
  read(characterPath: string): Promise<Vitals>
  /**
   * Read one character's sheet as its fence has it, or null where the note has
   * none. For what a transform needs looked up first, in a catalog this layer
   * does not hold: the feats whose effects grant a damage defence (MYDND-412).
   * **Without what is worn**, so never a maximum to count from.
   */
  readSheet(characterPath: string): Promise<Sheet | null>
  /**
   * Apply a pure transform and write the result — one `vault.write`, which is
   * one file write.
   *
   * Every mutation below goes through this, so "one mutation is one file write"
   * is structural here too and not a convention per method.
   *
   * **The sheet has what is worn on it** (MYDND-449), from the note as it is in
   * the write, so its hit point maximum is the one on screen.
   */
  mutate(characterPath: string, transform: (vitals: Vitals, sheet: Sheet | null) => Vitals): Promise<Vitals>
  /**
   * Spend an inventory row — one of it, or some of its charges — and apply
   * what that does, in the **same** write (MYDND-278): a Potion of Healing heals
   * and leaves the bag together, a Wand of Fireballs' charge goes with the
   * cast's concentration, so a failed write never leaves one done without the
   * other. Answers false, writing nothing, when the row is gone or there is
   * not enough of it.
   */
  spendItem(
    characterPath: string,
    itemId: string,
    spend: ItemSpend,
    transform?: (vitals: Vitals, sheet: Sheet | null) => Vitals,
  ): Promise<boolean>
}

/** One of the row, or `charges` of its `max`. */
export type ItemSpend = { quantity: 1 } | { charges: number; max: number }

/**
 * The sheet a transform is handed, read out of the same note.
 *
 * Passed in as a reader rather than imported, because `readSheetFromNote` needs
 * a YAML parser and this module's own is the `yaml` package — the state layer
 * parses and serialises with one library in both directions (ADR 0003, rule 3).
 */
export type SheetReader = (markdown: string) => Sheet | null

/**
 * Reads what laying the worn gear over a note's sheet takes, before the write,
 * and answers the synchronous overlay the write applies (`prepareOverlay`).
 */
export type OverlayReader = (markdown: string) => Promise<SheetOverlay>

const BARE: SheetOverlay = sheet => sheet

export function createVitals(
  vault: StateVault,
  readSheet: SheetReader,
  now: () => Date = () => new Date(),
  readOverlay?: OverlayReader,
): VitalsStore {
  /**
   * The sheet a transform counts from: the fence's, with what is worn laid over
   * it (MYDND-449). The fence is the character without gear, so an Amulet of
   * Health's hit points were missing from it: damage stopped at the lower
   * maximum, and every hit after that was a failed death save on a character
   * the sheet showed standing.
   *
   * A catalog that cannot be read costs the gear, never the write.
   */
  const sheetReaderFor = async (characterPath: string): Promise<SheetReader> => {
    let overlay = BARE
    if (readOverlay) {
      try {
        overlay = await readOverlay((await vault.read(characterPath)) ?? '')
      } catch (error) {
        console.warn(`[my-dnd-vault] ${characterPath}: what is worn could not be read, so its hit points are counted without it`, error)
      }
    }
    return markdown => {
      const sheet = readSheet(markdown)
      return sheet && overlay(sheet, markdown)
    }
  }

  const read = async (characterPath: string): Promise<Vitals> => {
    const markdown = await vault.read(characterPath)
    return extractVitalsFromNote(markdown ?? '')
  }

  const readSheetOf = async (characterPath: string): Promise<Sheet | null> => {
    const markdown = await vault.read(characterPath)
    return markdown === null ? null : readSheet(markdown)
  }

  const mutate = async (
    characterPath: string,
    transform: (vitals: Vitals, sheet: Sheet | null) => Vitals,
  ): Promise<Vitals> => {
    // The timestamp is taken here, once, and closed over — never inside the
    // transform. `Vault.process` re-runs the transform if the file changed
    // underneath, and a `new Date()` in there would write a different value on
    // the retry than the one this call reports back.
    const updatedAt = now().toISOString()
    const readWornSheet = await sheetReaderFor(characterPath)
    let result: Vitals | null = null

    await vault.write(characterPath, markdown => {
      const sheet = readWornSheet(markdown)
      // Seeded unconditionally and idempotently, so the *first* mutation starts
      // the overlay where the import left off rather than at full health. See
      // the `present` note at the top of `characterModel/model/vitals.ts`.
      const vitals = seedFromSheet(extractVitalsForWrite(markdown, characterPath), sheet)
      const next = transform(vitals, sheet)
      result = next
      return writeVitalsToNote(markdown, next, updatedAt)
    })

    // `null` only if the vault never called the transform, which no
    // implementation does — but refusing to invent a value is cheaper than
    // explaining a zeroed sheet.
    if (result === null) throw new Error(`Nothing was written to ${characterPath}`)
    return { ...(result as Vitals), updatedAt }
  }

  const spendItem = async (
    characterPath: string,
    itemId: string,
    spend: ItemSpend,
    transform?: (vitals: Vitals, sheet: Sheet | null) => Vitals,
  ): Promise<boolean> => {
    const updatedAt = now().toISOString()
    const readWornSheet = transform ? await sheetReaderFor(characterPath) : readSheet
    let done = false
    await vault.write(characterPath, markdown => {
      done = false
      const inv = extractInventoryForWrite(markdown, characterPath)
      const it = inv.items.find(i => i.id === itemId)
      if (!it || !(it.quantity > 0)) return markdown
      if ('charges' in spend) {
        const used = Math.max(0, Math.floor(Number(it.charges_used ?? 0)))
        // A cast the charges cannot pay for did not happen.
        if (!(spend.charges > 0) || used + spend.charges > spend.max) return markdown
        it.charges_used = used + spend.charges
        it.updated_at = updatedAt
      } else if (it.quantity === 1) {
        // The last one leaves the bag; the row does not stay at 0.
        inv.items = inv.items.filter(i => i.id !== itemId)
      } else {
        it.quantity -= 1
        it.updated_at = updatedAt
      }
      let next = writeInventoryToNote(markdown, inv)
      if (transform) {
        const sheet = readWornSheet(next)
        next = writeVitalsToNote(next, transform(seedFromSheet(extractVitalsForWrite(next, characterPath), sheet), sheet), updatedAt)
      }
      done = true
      return next
    })
    return done
  }

  return { read, readSheet: readSheetOf, mutate, spendItem }
}

import { persistedVaultCharacter, type VaultCharacterJson } from './fence'
import { DETAILS_KEY } from './details'

/**
 * A form's choices laid over the note's, when both moved on from the same start
 * (MYDND-506).
 *
 * The builder and Level up read a character when they open and save every choice
 * at once, minutes later. Whatever was written in between (a look for a spell, a
 * Beast form learned, a level gained on the website and pulled) was replaced
 * by the copy they opened with. Now each choice is compared with that copy:
 *
 * - changed on one side only: that side's;
 * - changed on both to the same thing: that;
 * - changed on both, differently: a **conflict**, and the save is refused. A
 *   list half from each side would be a character nobody chose.
 *
 * Pure, and it never looks inside a choice, except in `KEYED`.
 */

/** Mappings of separate answers, compared entry by entry: a spell's look is not another spell's. */
const KEYED: ReadonlySet<string> = new Set([DETAILS_KEY, 'scene_effects'])

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v)

/**
 * A value with everything that says nothing taken out, and its keys in order. A
 * form writes `''`, `null` or `[]` where the note has no key, and neither is a change.
 */
function meaning(value: unknown): unknown {
  if (Array.isArray(value)) return value.length === 0 ? undefined : value.map(v => meaning(v) ?? null)
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map(key => [key, meaning(value[key])] as const)
      .filter(([, v]) => v !== undefined)
    return entries.length === 0 ? undefined : Object.fromEntries(entries)
  }
  return value === null || value === '' ? undefined : value
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(meaning(a)) === JSON.stringify(meaning(b))

/** Whether two characters hold the same choices, their details included. */
export const sameChoices = (a: VaultCharacterJson, b: VaultCharacterJson): boolean =>
  same({ ...persistedVaultCharacter(a), [DETAILS_KEY]: a[DETAILS_KEY] }, { ...persistedVaultCharacter(b), [DETAILS_KEY]: b[DETAILS_KEY] })

type Mapping = Record<string, unknown>

function mergeKeys(base: Mapping, form: Mapping, note: Mapping, nested: boolean, conflicts: string[]): Mapping {
  const out: Mapping = {}
  // The form's order first, so a save with nothing to merge writes what it always did.
  for (const key of new Set([...Object.keys(form), ...Object.keys(note)])) {
    const [b, f, n] = [base[key], form[key], note[key]]
    let value: unknown
    if (same(n, b) || same(n, f)) value = f
    else if (same(f, b)) value = n
    else if (nested && KEYED.has(key) && [b, f, n].every(v => v === undefined || v === null || isRecord(v))) {
      const inside: string[] = []
      value = mergeKeys((b ?? {}) as Mapping, (f ?? {}) as Mapping, (n ?? {}) as Mapping, false, inside)
      if (inside.length > 0) conflicts.push(key)
    } else conflicts.push(key)
    if (value !== undefined) out[key] = value
  }
  return out
}

/** `characterDetails` → `character details`, for a sentence. */
const inWords = (key: string): string => key.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()

/** A save refused because the note and the form each changed the same choice. */
export class ChoicesMovedOnError extends Error {
  constructor(keys: readonly string[] = []) {
    const what = keys.length > 0 ? ` (${keys.map(inWords).join(', ')})` : ''
    super(`the character's choices were changed somewhere else since this was opened${what}. Nothing was saved. Open it again to see them.`)
    this.name = 'ChoicesMovedOnError'
  }
}

/**
 * What to save: `form`, with what changed in the note since `base` was read.
 * Throws `ChoicesMovedOnError` naming what both sides changed.
 */
export function mergeChoices(base: VaultCharacterJson, form: VaultCharacterJson, note: VaultCharacterJson): VaultCharacterJson {
  const conflicts: string[] = []
  const merged = mergeKeys(base, form, note, true, conflicts)
  if (conflicts.length > 0) throw new ChoicesMovedOnError(conflicts)
  return merged as VaultCharacterJson
}

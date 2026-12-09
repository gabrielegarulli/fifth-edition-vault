// Condition parsing, immunity checks, Topple DC, and Atlas condition resolution (MYDND-323).

import { extractVitalsFromNote } from '../../characterModel'
import { STANDARD_CONDITIONS } from '../../compendium'
import { extractFence, fromYaml } from '../../platform'
import type { SaveAbility } from './area'

/**
 * Pure condition logic for Atlas combat automation (MYDND-323):
 * - Reading condition immunities from bestiary ` ```statblock ` notes and PC
 *   ` ```vault-vitals ` / ` ```charsheet ` notes.
 * - Parsing imposed 5e conditions from spell note prose (ignoring curing,
 *   removal, negation, immunity, and multi-save escalation clauses).
 * - Computing the 5.5e Topple weapon mastery save DC (`8 + PB + attack mod`).
 * - Resolving a canonical 5e condition name against an Atlas map's per-system
 *   condition definitions (falling back to Atlas' built-in `dnd5e-<slug>`).
 */

/** Minimal shape of an Atlas `ConditionDefinition` read from the open map. */
export interface AtlasConditionDef {
  id: string
  name: string
}

export type ConditionTrigger = 'hit' | 'save'

export interface SpellConditionSpec {
  trigger: ConditionTrigger
  /** Saving throw ability when a save guards the condition, else null. */
  save: SaveAbility | null
  /** Whether a creature that succeeds on its save takes half damage. */
  halfOnSave: boolean
  /** Canonical lowercase condition names imposed (e.g. `['restrained']`, `['prone', 'incapacitated']`). */
  conditions: string[]
  /** When the spell offers a choice (`Blinded or Deafened`), all choices in order. */
  choices?: string[]
}

/** Condition rider carried by a weapon mastery (Topple) or an attack spell (Ray of Sickness). */
export interface OnHitCondition {
  conditions: readonly string[]
  /** When present, the target makes this save on a hit before the condition lands. */
  save?: { ability: SaveAbility; dc: number | null } | null
  /** Display name for the rider in summary notices (e.g. `'Topple'`). */
  source?: string
}

export type ConditionOutcome =
  | { condition: string; status: 'applied'; atlasId: string | null; vitalsSynced: boolean }
  | { condition: string; status: 'immune' }
  | { condition: string; status: 'unsupported' }

const SAVE_MAP: Record<string, SaveAbility> = {
  strength: 'STR',
  dexterity: 'DEX',
  constitution: 'CON',
  intelligence: 'INT',
  wisdom: 'WIS',
  charisma: 'CHA',
}

const CONDITION_SET: ReadonlySet<string> = new Set(STANDARD_CONDITIONS)
const CONDITION_ALT = STANDARD_CONDITIONS.join('|')

/** Display spelling for a canonical lowercase condition (`'prone'` → `'Prone'`). */
export const conditionDisplay = (name: string): string => {
  const clean = name.trim().toLowerCase()
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : ''
}

const stripFrontmatter = (note: string): string => note.replace(/^---[\s\S]*?---\r?\n?/, '')

const NEGATIVE_CLAUSE = new RegExp(
  [
    '\\bend(?:s|ing)?\\s+(?:one|the|any|all|a)\\s+(?:\\w+\\s+)?conditions?',
    `\\bend(?:s|ing)?\\s+(?:the\\s+)?(?:\\[\\[)?(?:${CONDITION_ALT})(?:\\]\\])?`,
    '\\bremov(?:e|es|ing)\\b',
    '\\bcur(?:e|es|ing)\\b',
    '\\bsuppress(?:es|ing)?\\b',
    '\\bimmun(?:e|ity)\\s+to\\b',
    "\\bcan(?:not|'t)\\s+benefit\\s+from\\b",
    '\\bno\\s+longer\\b',
    "\\b(?:doesn't|don't|does not|do not)\\s+have\\b",
    "\\bcan(?:not|'t)\\s+be\\b",
    '\\bfails?\\s+the\\s+second\\s+save\\b',
    '\\b(?:three|3)\\s+failed\\s+saves?\\b',
    '\\bthird\\s+failed\\s+save\\b',
    '\\bfails?\\s+(?:three|3)\\b',
    '\\bif\\s+(?:it|the\\s+target|the\\s+creature)\\s+fails\\s+again\\b',
    // Flesh to Stone: "If it fails its saves three times, ... Petrified".
    '\\bfails?\\s+(?:its\\s+|their\\s+)?saves?\\s+(?:three|3)\\s+times\\b',
    // Flesh to Stone: "If you maintain your Concentration ... for the entire possible duration".
    '\\bentire\\s+(?:possible\\s+)?duration\\b',
    // A precondition, not an imposition: Mind Spike's "if it has the Invisible
    // condition, it gains no benefit", Dispel Evil and Good's "a creature that
    // is possessed by or has the Charmed or Frightened condition".
    '\\bgains?\\s+no\\s+benefit\\b',
    `\\bif\\s+(?:it|you|the\\s+target|the\\s+creature|a\\s+creature)\\s+(?:has|is|are)\\s+(?:the\\s+)?(?:\\[\\[)?(?:${CONDITION_ALT})`,
    '\\bthat\\s+(?:is\\s+\\w+\\s+by\\s+or\\s+)?has\\s+the\\b',
    // Isolation: "all other creatures have the Invisible condition toward the target".
    '\\bconditions?\\s+toward\\b',
    // The caster's own cost, not the target's: Contact Other Plane's "you take
    // 6d6 Psychic damage and have the Incapacitated condition".
    "\\byou\\s+(?:take\\b[^.]*?\\band\\s+)?(?:have|has|are|become|fall)\\s+(?:the\\s+)?(?:\\[\\[)?(?:" + CONDITION_ALT + ')',
  ].join('|'),
  'i',
)

/**
 * A line that starts one option of several: a bold label (`**Asleep.**`,
 * `***Fear.***`), a table row, or a sub-heading (`- #### Elk`). Eyebite, Symbol,
 * Reality Break, Prismatic Spray and Divine Word list conditions this way, and
 * the target gets one of them, never all.
 */
const OPTION_LINE = /^\s*(?:\*\*\*?[^*\n]+?\.\*\*\*?|\||(?:-\s+)?#{2,6}\s)/

const IMPOSITION = new RegExp(
  `(?:\\b(?:have|has|gains?|is|are|becomes?|falls?|knocked|rendered)\\s+(?:also\\s+)?(?:the\\s+)?)(?:\\[\\[)?(${CONDITION_ALT})(?:\\]\\])?(?:\\s+(and|or)\\s+(?:the\\s+)?(?:\\[\\[)?(${CONDITION_ALT})(?:\\]\\])?)?(?:\\s+conditions?)?`,
  'gi',
)

/**
 * Parses imposed standard 5e conditions and their trigger from a spell note body.
 * Returns null if the spell imposes no standard condition via a save or attack hit.
 */
export function parseSpellConditions(note: string): SpellConditionSpec | null {
  let body = stripFrontmatter(note)
  body = body.replace(/\*\*(?:Using a Higher-Level Spell Slot|At Higher Levels)\.\*\*[\s\S]*/i, '')

  // The prose in blocks: the preamble, then one block per option line.
  const blocks: { option: boolean; lines: string[] }[] = [{ option: false, lines: [] }]
  for (const line of body.split(/\r?\n/)) {
    if (OPTION_LINE.test(line)) blocks.push({ option: true, lines: [] })
    if (/^\s*(?:#|-\s+#|\*[^*]|-\s+\*\*)/.test(line)) continue
    blocks[blocks.length - 1].lines.push(line)
  }
  const prose = blocks.map(block => block.lines.join(' ')).join(' ')

  const saveMatch = /\b(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw\b/i.exec(prose)
  const save = saveMatch ? (SAVE_MAP[saveMatch[1].toLowerCase()] ?? null) : null
  const isAttack = /\b(?:on a hit|spell attack)\b/i.test(prose)
  if (!save && !isAttack) return null

  const conditions: string[] = []
  let choices: string[] | undefined
  let optionsWithConditions = 0

  for (const block of blocks) {
    let found = false
    for (const sentence of block.lines.join(' ').split(/(?<=[.!?])\s+/)) {
      if (NEGATIVE_CLAUSE.test(sentence)) continue
      IMPOSITION.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = IMPOSITION.exec(sentence)) !== null) {
        const first = match[1].toLowerCase()
        found = true
        if (!conditions.includes(first)) conditions.push(first)
        if (match[3]) {
          const conj = match[2].toLowerCase()
          const second = match[3].toLowerCase()
          if (conj === 'and') {
            if (!conditions.includes(second)) conditions.push(second)
          } else if (conj === 'or' && !choices) {
            choices = first === second ? [first] : [first, second]
          }
        }
      }
    }
    if (block.option && found) optionsWithConditions += 1
  }

  if (conditions.length === 0) return null

  // Conditions spread over two or more options are a choice the caster (or a
  // die) makes, so each is offered alone (Eyebite: Unconscious, Frightened or Poisoned).
  if (optionsWithConditions >= 2) choices = [...conditions]

  return {
    trigger: isAttack ? 'hit' : 'save',
    save,
    halfOnSave: /\bhalf as much damage\b/i.test(prose),
    conditions,
    ...(choices && choices.length > 1 ? { choices } : {}),
  }
}

/**
 * Reads a creature's condition immunities (lowercased) from its linked note.
 *
 * Supports:
 * - Bestiary ` ```statblock ` fences (`condition_immunities: Charmed, Poisoned`).
 * - Player ` ```vault-vitals ` fences (`defenses` with `type: condition_immunity`).
 * - Player ` ```charsheet ` fences (`defenses` and `worn_defenses` with `type: condition_immunity`).
 */
export function conditionImmunitiesFrom(note: string): string[] {
  const out = new Set<string>()

  // 1. Bestiary statblock fence (or bare statblock lines in tests).
  const statblock = extractFence(note, 'statblock') ?? note
  const line = /^condition_immunities:\s*(.*)$/im.exec(statblock)?.[1] ?? ''
  if (line) {
    for (const raw of line.replace(/^["']|["']$/g, '').split(/[,;]/)) {
      const value = raw.trim().toLowerCase()
      if (value) out.add(value)
    }
  }

  // 2. Player `vault-vitals` fence.
  const vitals = extractVitalsFromNote(note)
  for (const def of vitals.defenses) {
    if (def.type === 'condition_immunity' && def.value) out.add(def.value.trim().toLowerCase())
  }

  // 3. Player `charsheet` fence (`defenses` and `worn_defenses`).
  const charsheetRaw = extractFence(note, 'charsheet')
  if (charsheetRaw) {
    try {
      const parsed = fromYaml(charsheetRaw) as Record<string, unknown> | null
      for (const key of ['defenses', 'worn_defenses'] as const) {
        const list = parsed?.[key]
        if (!Array.isArray(list)) continue
        for (const entry of list) {
          const item = entry as { type?: unknown; value?: unknown } | null
          if (item?.type === 'condition_immunity' && typeof item.value === 'string' && item.value.trim()) {
            out.add(item.value.trim().toLowerCase())
          }
        }
      }
    } catch {
      // A reader degrades on malformed YAML (ADR 0003).
    }
  }

  return [...out]
}

/** Whether `immunities` blocks `condition` (case-insensitive exact match). */
export function isImmuneToCondition(condition: string, immunities: readonly string[]): boolean {
  const key = condition.trim().toLowerCase()
  if (!key) return false
  return immunities.some(entry => entry.trim().toLowerCase() === key)
}

/**
 * Whether a linked note belongs to a player character (and therefore owns a
 * ` ```vault-vitals ` fence that should stay in sync with Atlas token conditions).
 * Never returns true for a bestiary statblock note.
 */
export function isCharacterNote(note: string, frontmatter?: Record<string, unknown> | null): boolean {
  if (frontmatter && typeof frontmatter.vc_ddb_id === 'string' && frontmatter.vc_ddb_id.trim() !== '') return true
  if (extractFence(note, 'charsheet') !== null) return true
  if (extractFence(note, 'vault-character') !== null) return true
  return false
}

/**
 * Resolves a canonical 5e condition name (`'prone'`) to the condition ID used by
 * the open Atlas map's active game system / collection.
 *
 * - When Atlas reports a non-empty `definitions` list for the map, matches by
 *   case-insensitive name (or id suffix) and returns `null` if the system has no
 *   matching condition.
 * - When Atlas reports an empty list, the map is in no game system or
 *   collection and Atlas offers no conditions there at all: null, rather than
 *   an id its token badges cannot draw and its next rules change strips.
 * - When `definitions` is absent (an Atlas without `collectionRules`, or a test
 *   double), falls back to Atlas' built-in D&D 5e ID (`dnd5e-<slug>`, the shape
 *   Atlas 0.21.4 gives its own 5e system's conditions).
 */
export function resolveAtlasConditionId(
  condition: string,
  definitions?: readonly AtlasConditionDef[] | null,
): string | null {
  const key = condition.trim().toLowerCase()
  if (!key) return null

  if (definitions) {
    const byName = definitions.find(d => typeof d.name === 'string' && d.name.trim().toLowerCase() === key)
    if (byName && typeof byName.id === 'string' && byName.id) return byName.id
    const slug = key.replace(/\s+/g, '-')
    const byId = definitions.find(
      d => typeof d.id === 'string' && (d.id.toLowerCase() === slug || d.id.toLowerCase().endsWith(`-${slug}`)),
    )
    return byId?.id ?? null
  }

  return CONDITION_SET.has(key) ? `dnd5e-${key.replace(/\s+/g, '-')}` : null
}

/**
 * Computes the 5.5e Topple weapon mastery save DC:
 * `8 + Proficiency Bonus + attack ability modifier`.
 */
export function toppleDc(
  abilities: readonly { label: string; mod: number }[] | null | undefined,
  proficiencyBonus: number | null | undefined,
  attackAbility?: string | null,
): number | null {
  if (typeof proficiencyBonus !== 'number' || !Number.isFinite(proficiencyBonus)) return null
  if (!abilities || abilities.length === 0) return null
  const want = (attackAbility?.trim() || 'STR').toUpperCase()
  const ability = abilities.find(a => a.label.trim().toUpperCase() === want)
  if (!ability || !Number.isFinite(ability.mod)) return null
  return 8 + proficiencyBonus + ability.mod
}

/** Formats condition outcomes for one target into readable summary phrases. */
export function formatConditionOutcomes(outcomes: readonly ConditionOutcome[]): string[] {
  const applied: string[] = []
  const immune: string[] = []
  const unsupported: string[] = []
  for (const outcome of outcomes) {
    const name = conditionDisplay(outcome.condition)
    if (!name) continue
    if (outcome.status === 'applied' && !applied.includes(name)) applied.push(name)
    else if (outcome.status === 'immune' && !immune.includes(name)) immune.push(name)
    else if (outcome.status === 'unsupported' && !unsupported.includes(name)) unsupported.push(name)
  }
  const parts: string[] = []
  if (applied.length > 0) parts.push(applied.join(', '))
  if (immune.length > 0) parts.push(`immune to ${immune.join(', ')}`)
  if (unsupported.length > 0) parts.push(`${unsupported.join(', ')} not in map rules`)
  return parts
}

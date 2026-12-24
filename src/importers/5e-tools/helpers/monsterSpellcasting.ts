/**
 * A 5etools `spellcasting` array into statblock entries (MYDND-451).
 *
 * Follows 5etools' own `_renderSpellcasting_getEntries`: which lists a
 * spellcasting block may hold, that a `hidden` one is said by the header
 * already, and what each is called. The labels are dnd-rules-engine's
 * (`monsterNote.ts` `renderSpellcasting`), so an imported statblock reads as
 * an exported one; the lists the engine leaves out are labelled to match.
 *
 * Pure: no Obsidian, no vault.
 */
import { isRecord } from './mapperHelpers'
import { entriesText, preprocessMonsterTags, type MonsterEntry } from './monsterHelpers'

/** The statblock sections a spellcasting block can land in, by its `displayAs`. */
export interface SpellcastingSections {
  traits: MonsterEntry[]
  actions: MonsterEntry[]
  bonusActions: MonsterEntry[]
  reactions: MonsterEntry[]
  legendaryActions: MonsterEntry[]
}

/**
 * The lists keyed by a number of uses, in the order they are printed. A key
 * ending in `e` is that many uses of *each* spell; without it, the uses are
 * shared by the whole list.
 */
const USES_LABELS: ReadonlyArray<[key: string, label: (uses: string) => string]> = [
  ['recharge', uses => (Number(uses) >= 6 ? 'Recharge 6' : `Recharge ${uses}–6`)],
  ['charges', uses => `${uses} ${uses === '1' ? 'Charge' : 'Charges'}`],
  ['rest', uses => `${uses}/Short or Long Rest`],
  ['restLong', uses => `${uses}/Long Rest`],
  ['daily', uses => `${uses}/Day`],
  ['weekly', uses => `${uses}/Week`],
  ['monthly', uses => `${uses}/Month`],
  ['yearly', uses => `${uses}/Year`],
]

/**
 * Adds each spellcasting block to the section its `displayAs` names, an
 * action when it names none.
 *
 * @param spellcasting Raw 5etools `spellcasting`.
 * @param sections The statblock's sections, added to in place.
 */
export function mergeSpellcasting(spellcasting: unknown, sections: SpellcastingSections): void {
  if (!Array.isArray(spellcasting)) return
  for (const entry of spellcasting) {
    if (!isRecord(entry)) continue
    const name = typeof entry.name === 'string' ? preprocessMonsterTags(entry.name) : 'Spellcasting'
    sectionFor(entry.displayAs, sections).push({ name, desc: formatSpellcasting(entry) })
  }
}

function sectionFor(displayAs: unknown, sections: SpellcastingSections): MonsterEntry[] {
  switch (displayAs) {
    case 'trait':
      return sections.traits
    case 'bonus':
      return sections.bonusActions
    case 'reaction':
      return sections.reactions
    case 'legendary':
      return sections.legendaryActions
    default:
      return sections.actions
  }
}

/** One spellcasting block: its header, a bullet per list, its footer. */
function formatSpellcasting(entry: Record<string, unknown>): string {
  const hidden = new Set(Array.isArray(entry.hidden) ? entry.hidden : [])
  const lines = proseLines(entry.headerEntries)
  const bullet = (label: string, spells: unknown) => {
    const list = spellList(spells)
    if (list) lines.push(`- **${label}:** ${list}`)
  }

  if (!hidden.has('constant')) bullet('Constant', entry.constant)
  bullet('At Will', entry.will)
  for (const [key, label] of USES_LABELS) {
    const lists = entry[key]
    if (hidden.has(key) || !isRecord(lists)) continue
    for (const [uses, spells] of Object.entries(lists)) {
      if (hidden.has(uses)) continue
      bullet(uses.endsWith('e') ? `${label(uses.slice(0, -1))} Each` : label(uses), spells)
    }
  }
  if (!hidden.has('ritual')) bullet('Rituals', entry.ritual)
  if (!hidden.has('legendary') && isRecord(entry.legendary)) {
    for (const spells of Object.values(entry.legendary)) bullet('Legendary', spells)
  }
  if (!hidden.has('spells') && isRecord(entry.spells)) {
    for (const [level, slots] of Object.entries(entry.spells)) {
      if (isRecord(slots)) bullet(slotLabel(level, slots), slots.spells)
    }
  }

  // A blank line first, or Markdown reads the footer as part of the last bullet.
  const footer = proseLines(entry.footerEntries)
  return [lines.join('\n'), footer.join('\n')].filter(Boolean).join('\n\n')
}

/** Header or footer entries, one line each. */
function proseLines(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .map(line => (typeof line === 'string' ? preprocessMonsterTags(line) : entriesText([line])))
    .filter(Boolean)
}

/**
 * `Cantrips (at will)`, `Level 3 (2 slots)`. A warlock's `lower` is the lowest
 * level its slots also cover: `Level 1–3 (2 level 3 slots)`. A level with no
 * slots listed is cast at will.
 */
function slotLabel(level: string, value: Record<string, unknown>): string {
  if (level === '0') return 'Cantrips (at will)'
  const { slots, lower } = value
  const from = typeof lower === 'number' && String(lower) !== level ? lower : null
  const levels = `Level ${from === null ? level : `${from}–${level}`}`
  if (typeof slots !== 'number') return `${levels} (at will)`
  if (slots <= 0) return levels
  return `${levels} (${slots} ${from === null ? '' : `level ${level} `}${slots === 1 ? 'slot' : 'slots'})`
}

/** The spells as wiki links. `{ entry, hidden: true }` is one the header already names. */
function spellList(value: unknown): string {
  if (!Array.isArray(value)) return ''
  return value
    .flatMap(item => {
      if (typeof item === 'string') return [preprocessMonsterTags(item)]
      return isRecord(item) && item.hidden !== true && typeof item.entry === 'string' ? [preprocessMonsterTags(item.entry)] : []
    })
    .filter(Boolean)
    .join(', ')
}

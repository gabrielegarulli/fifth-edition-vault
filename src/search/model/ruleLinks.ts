// What the rows themselves link (MYDND-421): the weapon masteries, the weapon
// properties and the damage types, which are words in a row and no row of
// their own, with the rows that have each; the magic items that cast a spell;
// and the backgrounds that grant a feat. All from the lists the search already
// holds, so nothing is read for it.

import { MASTERY_CUE, parseCast, PROPERTY_CUE, type VariantRuleRow } from '../../compendium'
import { nameKey } from '../../platform'
import type { CompendiumRows } from './entries'
import type { ExtensionLinks, SearchExtensionIndex } from './extension'
import { entryKey, type Relation, type SearchEntry, type SearchKind } from './search'

/** The note whose fence has a part per mastery, by its name. */
const MASTERY_NOTE = 'weapon mastery properties'
/** The note whose fence has Reload and Burst Fire. */
const FIREARMS_NOTE = 'firearms'
/**
 * The two firearm properties worth a row. Their rules are not in the SRD, so
 * neither has a cue, and neither is listed where no weapon has it.
 */
const FIREARM_PROPERTIES = ['reload', 'burst-fire']

const DAMAGE_TYPES = [
  'acid',
  'bludgeoning',
  'cold',
  'fire',
  'force',
  'lightning',
  'necrotic',
  'piercing',
  'poison',
  'psychic',
  'radiant',
  'slashing',
  'thunder',
]

/** `Two-Handed` and `two handed` are one word. */
const slug = (s: string): string => nameKey(s).replace(/[\s_]+/g, '-')
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
/** `burst-fire` → `Burst Fire`; `two-handed` and `strong-draw` keep the hyphen the books write. */
const properName = (id: string): string => (id === 'burst-fire' ? 'Burst Fire' : id.split('-').map(cap).join('-'))
/** `Ammunition (Firearm)` is Ammunition, and `Magic Initiate (Druid)` the feat Magic Initiate. */
const withoutNote = (s: string): string => s.replace(/\s*\([^()]*\)\s*$/, '')
const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`

/** Lists by a word, each key once, with the word as the first row to use it spelled it. */
class Lists {
  private readonly lists = new Map<string, { name: string; keys: Set<string> }>()

  add(word: string, key: string): void {
    const id = slug(word)
    const list = this.lists.get(id)
    if (list) list.keys.add(key)
    else this.lists.set(id, { name: word.trim(), keys: new Set([key]) })
  }

  ids(): string[] {
    return [...this.lists.keys()]
  }

  name(id: string): string | undefined {
    return this.lists.get(id)?.name
  }

  keys(id: string): string[] {
    return [...(this.lists.get(id)?.keys ?? [])]
  }
}

/** An entry for a word the rules define: its rule is a part of `note`, else `details`. */
function wordEntry(
  kind: SearchKind,
  id: string,
  name: string,
  sub: string,
  details: string[],
  note?: VariantRuleRow,
): SearchEntry {
  return {
    key: entryKey(kind, id),
    kind,
    name,
    sub,
    terms: '',
    route: kind === 'damageType' ? '/spells' : '/items',
    notePath: note?.path ?? null,
    ...(note ? { catalog: { key: 'variantRules' as const, id: note.id, part: name } } : {}),
    details,
  }
}

/** Built once per vault change while a query is typed, with the catalog entries. */
export function buildRuleLinks(rows: CompendiumRows): SearchExtensionIndex {
  const masteries = new Lists()
  const properties = new Lists()
  const spellsDealing = new Lists()
  const weaponsDealing = new Lists()
  const casters = new Lists()
  const grantors = new Lists()
  const names = new Map<string, string>()

  for (const item of rows.items) {
    const key = entryKey('item', item.id)
    names.set(key, item.name)
    // A homebrew weapon may list two masteries, comma-joined.
    for (const m of (item.mastery ?? '').split(',')) if (m.trim()) masteries.add(m, key)
    for (const p of item.properties) properties.add(withoutNote(p), key)
    if (item.damageType) weaponsDealing.add(item.damageType, key)
  }
  for (const spell of rows.spells) {
    const key = entryKey('spell', spell.id)
    names.set(key, spell.name)
    for (const type of spell.damageTypes) spellsDealing.add(type, key)
  }
  for (const item of rows.magicItems) {
    const key = entryKey('magicItem', item.id)
    names.set(key, item.name)
    for (const cast of item.casts) casters.add(parseCast(cast).name, key)
  }
  for (const background of rows.backgrounds) {
    if (!background.originFeat) continue
    const key = entryKey('background', background.id)
    names.set(key, background.name)
    grantors.add(background.originFeat, key)
    grantors.add(withoutNote(background.originFeat), key)
  }

  const noteNamed = (name: string) => rows.variantRules.find(r => r.name.trim().toLowerCase() === name)
  const masteryNote = noteNamed(MASTERY_NOTE)
  const firearmsNote = noteNamed(FIREARMS_NOTE)

  const entries: SearchEntry[] = []
  for (const id of new Set([...Object.keys(MASTERY_CUE), ...masteries.ids()])) {
    const cue = MASTERY_CUE[id]
    const sub = `Weapon mastery · ${count(masteries.keys(id).length, 'weapon')}`
    entries.push(
      cue
        ? wordEntry('mastery', id, properName(id), sub, [`${cap(cue)}.`], masteryNote)
        : wordEntry('mastery', id, masteries.name(id) ?? properName(id), sub, ['The vault has no rules note for this mastery.']),
    )
  }
  // Only the properties the rules name: the rest of what a homebrew weapon
  // lists are mostly a book's own codes (`Mom`, `AD`, `PU`), which name nothing.
  for (const [id, cue] of Object.entries(PROPERTY_CUE)) {
    const sub = `Weapon property · ${count(properties.keys(id).length, 'weapon')}`
    entries.push(wordEntry('property', id, properName(id), sub, [`${cap(cue ?? '')}.`]))
  }
  for (const id of FIREARM_PROPERTIES) {
    const n = properties.keys(id).length
    if (n === 0) continue
    const details = ['The vault has no rules note for this property.']
    entries.push(wordEntry('property', id, properName(id), `Weapon property · ${count(n, 'weapon')}`, details, firearmsNote))
  }
  for (const id of DAMAGE_TYPES) {
    const spells = count(spellsDealing.keys(id).length, 'spell')
    const weapons = count(weaponsDealing.keys(id).length, 'weapon')
    entries.push(wordEntry('damageType', id, cap(id), `Damage type · ${spells} · ${weapons}`, [`Dealt by ${spells} and ${weapons}.`]))
  }

  const byName = (a: string, b: string) => (names.get(a) ?? a).localeCompare(names.get(b) ?? b)
  const group = (use: Relation, ...lists: string[][]): ExtensionLinks[] => {
    const keys = lists.flatMap(list => [...list].sort(byName))
    return keys.length > 0 ? [{ use, keys }] : []
  }

  return {
    entries,
    linked(anchor) {
      const id = slug(anchor.name)
      switch (anchor.kind) {
        case 'mastery':
          return group('weaponWith', masteries.keys(id))
        case 'property':
          return group('weaponWith', properties.keys(id))
        case 'damageType':
          return group('deals', spellsDealing.keys(id), weaponsDealing.keys(id))
        case 'spell':
          return group('casts', casters.keys(id))
        case 'feat':
          return group('grants', grantors.keys(id))
        default:
          return null
      }
    },
  }
}

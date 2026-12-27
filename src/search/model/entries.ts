// What the vault search can find (MYDND-334): each source's rows as entries,
// with the line under the name and the route its main action opens.

import {
  ABILITY_LABELS,
  type BackgroundRow,
  type CatalogKey,
  type ClassRow,
  type Compendium,
  type ConditionRow,
  type DiseaseRow,
  type FeatRow,
  type ItemRow,
  type LanguageRow,
  type MagicItemRow,
  type MonsterRow,
  type OptionalFeatureRow,
  ruleTypeLabel,
  type SpeciesRow,
  type SpellRow,
  type SubclassRow,
  type VariantRuleRow,
} from '../../compendium'
import type { RosterEntry } from '../../characterModel'
import { catalogRowPath, noteBuilderPath, OPEN_ROW_PARAM, sheetPath } from '../../platform'
import { entryKey, type SearchEntry, type SearchKind } from './search'
import type { SessionNoteRow } from '../../campaign'
import { type EncounterPreset, presetLineup } from '../../gm'

/** Each catalog's rows, as the compendium lists them. */
export interface CompendiumRows {
  spells: readonly SpellRow[]
  monsters: readonly MonsterRow[]
  magicItems: readonly MagicItemRow[]
  items: readonly ItemRow[]
  feats: readonly FeatRow[]
  classes: readonly ClassRow[]
  subclasses: readonly SubclassRow[]
  species: readonly SpeciesRow[]
  backgrounds: readonly BackgroundRow[]
  conditions: readonly ConditionRow[]
  diseases: readonly DiseaseRow[]
  optionalFeatures: readonly OptionalFeatureRow[]
  languages: readonly LanguageRow[]
  variantRules: readonly VariantRuleRow[]
}

/** Every catalog's rows, as `compendiumEntries` takes them. Not in a render: memoise it. */
export function compendiumRows(compendium: Compendium): CompendiumRows {
  return {
    spells: compendium.spells.list(),
    monsters: compendium.monsters.list(),
    magicItems: compendium.magicItems.list(),
    items: compendium.items.list(),
    feats: compendium.feats.list(),
    classes: compendium.classes.list(),
    subclasses: compendium.subclasses.list(),
    species: compendium.species.list(),
    backgrounds: compendium.backgrounds.list(),
    conditions: compendium.conditions.list(),
    diseases: compendium.diseases.list(),
    optionalFeatures: compendium.optionalFeatures.list(),
    languages: compendium.languages.list(),
    variantRules: compendium.variantRules.list(),
  }
}

/**
 * The Conditions page shelves diseases under ids of their own
 * (`ConditionsPage`'s `DISEASE_ID`), so a disease opens there by that id.
 */
const DISEASE_ROW_PREFIX = 'disease:'

const line = (...parts: (string | number | null | undefined | false)[]): string =>
  parts.filter(p => p !== null && p !== undefined && p !== false && p !== '').join(' · ')

const cap = (s: string | null | undefined): string | null => (s ? s.charAt(0).toUpperCase() + s.slice(1) : null)

/** `0.25` → `1/4`, as the Bestiary writes a challenge rating. */
export function crLabel(cr: number | null): string | null {
  if (cr === null) return null
  const fractions: Record<number, string> = { 0.125: '1/8', 0.25: '1/4', 0.5: '1/2' }
  return fractions[cr] ?? String(cr)
}

function spellLine(r: SpellRow): string {
  const school = cap(r.school)
  const level = r.level === 0 ? `${school ?? 'Cantrip'}${school ? ' cantrip' : ''}` : line(`Level ${r.level}`, r.school)
  return line(level, r.castingTime, r.range, r.concentration && 'concentration', r.ritual && 'ritual')
}

function entry(
  kind: SearchKind,
  row: { id: string; name: string; path: string; source: string | null },
  catalog: CatalogKey,
  page: string,
  sub: string,
  terms: (string | null | undefined | false)[] = [],
  openId = row.id,
): SearchEntry {
  return {
    key: entryKey(kind, row.id),
    kind,
    name: row.name,
    sub: sub || (row.source ?? ''),
    terms: [row.source, ...terms].filter(Boolean).join(' '),
    route: catalogRowPath(page, openId),
    notePath: row.path,
    catalog: { key: catalog, id: row.id },
  }
}

/**
 * A note's tags as words to find it by: `feat/fighting-style` is "fighting
 * style". The kind's own tag and the edition's are left out, since they would
 * match every row of the kind.
 */
function tagTerms(tags: readonly string[], kindTag: string): string[] {
  return tags.filter(t => t !== kindTag && !/^\d-\d+e$/.test(t)).map(t => t.slice(t.lastIndexOf('/') + 1).replace(/-/g, ' '))
}

/** `dex` → `dex Dexterity`, so either finds it. */
const abilityTerms = (abilities: readonly string[]): string[] =>
  abilities.map(key => `${key} ${ABILITY_LABELS.find(a => a.key === key)?.label ?? ''}`)

/**
 * Every rules note, as an entry that opens on its catalog's page.
 *
 * **A weapon's mastery and properties, a damage type and what an item casts
 * are not terms** (MYDND-421): `ruleLinks.ts` lists those rows as a group under
 * the word, with a heading that says why they are there.
 */
export function compendiumEntries(rows: CompendiumRows): SearchEntry[] {
  const classIds = new Map(rows.classes.map(c => [c.name.toLowerCase(), c.id]))
  return [
    ...rows.spells.map(r => entry('spell', r, 'spells', '/spells', spellLine(r), [...r.classes, r.school, ...r.subschools, ...r.affinities, ...tagTerms(r.tags, 'spell')])),
    ...rows.monsters.map(r =>
      entry('monster', r, 'monsters', '/monsters', line(r.cr !== null && `CR ${crLabel(r.cr)}`, [r.size, r.creatureType].filter(Boolean).join(' ')), [r.creatureType, ...r.subtypes, ...r.tags]),
    ),
    ...rows.magicItems.map(r =>
      entry('magicItem', r, 'magicItems', '/magic-items', line(cap(r.itemType), r.rarity, r.requiresAttunement && 'attunement'), [
        r.setName,
        r.baseItemType,
        r.attunementRestriction,
        r.cursed && 'cursed',
        r.sentient && 'sentient',
        ...tagTerms(r.tags, 'magic-item'),
      ]),
    ),
    ...rows.items.map(r => entry('item', r, 'items', '/items', line(cap(r.itemType), r.weaponCategory), [...r.tags, r.scfType && `${r.scfType} focus`])),
    ...rows.feats.map(r => entry('feat', r, 'feats', '/feats', line(cap(r.kind), r.prerequisite && `Prerequisite: ${r.prerequisite}`), [...tagTerms(r.tags, 'feat'), ...abilityTerms(r.abilities)])),
    ...rows.classes.map(r => entry('class', r, 'classes', '/classes', line(r.hitDie && `Hit die ${r.hitDie}`, r.primaryAbility), r.aliases)),
    ...rows.subclasses.map(r =>
      entry(
        'subclass',
        r,
        'subclasses',
        '/classes',
        line(r.className, r.subclassTitle),
        [r.className, ...r.aliases],
        // The Classes page opens a class, and its subclasses are on it. A
        // subclass whose class has no note opens the page on its first class.
        (r.className && classIds.get(r.className.toLowerCase())) || '',
      ),
    ),
    ...rows.species.map(r => entry('species', r, 'species', '/species', line(r.size, r.speed !== null && `${r.speed} ft`, r.darkvision && 'darkvision'), r.aliases)),
    ...rows.backgrounds.map(r => entry('background', r, 'backgrounds', '/backgrounds', line(r.originFeat && `Feat: ${r.originFeat}`, r.skillProficiencies.join(', ')), [...r.aliases, ...abilityTerms(r.abilities)])),
    ...rows.conditions.map(r => entry('condition', r, 'conditions', '/conditions', line(r.edition), r.tags)),
    ...rows.diseases.map(r =>
      entry('disease', r, 'diseases', '/conditions', line(cap(r.diseaseType), r.edition), r.tags, `${DISEASE_ROW_PREFIX}${r.id}`),
    ),
    ...rows.optionalFeatures.map(r =>
      entry('optionalFeature', r, 'optionalFeatures', '/optional-features', line(r.kind ?? r.featureTypes.join(', '), r.prerequisite && `Prerequisite: ${r.prerequisite}`), [
        ...r.tags,
        ...r.featureTypes,
        r.tree,
        r.modification && 'modification',
        r.consumes,
      ]),
    ),
    ...rows.languages.map(r => entry('language', r, 'languages', '/languages', line(cap(r.category), r.script && `${r.script} script`), r.typicalSpeakers)),
    // No page shows a rule, so it has no route: `noteToOpen` sends it to its note.
    ...rows.variantRules.map(r => ({
      ...entry('rule', r, 'variantRules', '', line(ruleTypeLabel(r.ruleType), r.source), [...r.aliases, ...tagTerms(r.tags, 'variant-rule')]),
      route: '',
    })),
  ].map(e => (e.route.endsWith(`?${OPEN_ROW_PARAM}=`) ? { ...e, route: e.route.slice(0, e.route.indexOf('?')) } : e))
}

/** What each page is for, so `buy` finds the shop and `fight` the encounter. */
const PAGE_LINES: Record<string, { sub: string; terms: string }> = {
  '/': { sub: 'This search', terms: 'start' },
  '/spells': { sub: 'Every spell, by level', terms: 'magic' },
  '/feats': { sub: 'Feats by kind', terms: '' },
  '/items': { sub: 'Weapons, armour, gear and tools', terms: 'equipment' },
  '/magic-items': { sub: 'Magic items by rarity', terms: 'wondrous' },
  '/monsters': { sub: 'Monsters by challenge', terms: 'monsters creatures' },
  '/classes': { sub: 'Classes and their subclasses', terms: '' },
  '/species': { sub: 'Species and lineages', terms: 'race' },
  '/backgrounds': { sub: 'Backgrounds', terms: '' },
  '/conditions': { sub: 'Conditions and diseases', terms: '' },
  '/optional-features': { sub: 'Invocations, manoeuvres and the like', terms: '' },
  '/languages': { sub: 'Languages and scripts', terms: '' },
  '/characters': { sub: 'The roster: import or build a character', terms: 'party pc players import build' },
  '/harvesting': { sub: 'Quarry, order, crew, checks', terms: 'loot materials' },
  '/crafting': { sub: 'Forge, enchant and cook', terms: 'make' },
  '/gm/party': { sub: 'The party’s hit points and initiative', terms: 'players' },
  '/gm/encounter': { sub: 'Initiative, hit points, turns', terms: 'combat fight initiative' },
  '/gm/shop': { sub: 'Buy and sell from the whole catalog', terms: 'buy sell gold store' },
  '/gm/log': { sub: 'What happened today', terms: 'activity history' },
  '/gm/notes': { sub: 'Session notes', terms: 'sessions' },
  '/settings': { sub: 'Campaign, look, pages, folders, imports', terms: 'options campaign preferences theme colours icons parchment' },
}

/** Every page the nav has, Home left out: it is where the search already is. */
export function pageEntries(destinations: readonly { path: string; label: string }[]): SearchEntry[] {
  return destinations
    .filter(d => d.path !== '/')
    .map(d => ({
      key: `page:${d.path}`,
      kind: 'page' as const,
      name: d.label,
      sub: PAGE_LINES[d.path]?.sub ?? '',
      terms: PAGE_LINES[d.path]?.terms ?? '',
      route: d.path,
      notePath: null,
    }))
}

export function characterEntries(roster: readonly RosterEntry[]): SearchEntry[] {
  return roster.map(c => ({
    key: `character:${c.path}`,
    kind: 'character' as const,
    name: c.name,
    sub: c.sheet ? line(`Level ${c.sheet.level}`, c.sheet.race, c.sheet.classes) : 'No sheet yet',
    terms: c.sheet ? line(...(c.sheet.subclasses ?? []), c.sheet.background) : '',
    route: sheetPath(c.path),
    notePath: c.path,
  }))
}

/**
 * The open campaign's saved encounters (MYDND-425), found by a foe's name too.
 * Acting on one opens the Encounter page at it, and never loads it. No
 * `notePath`: they share one note, and `[[its name]]` links nothing.
 */
export function encounterEntries(presets: readonly EncounterPreset[]): SearchEntry[] {
  return presets.map(p => ({
    key: entryKey('encounter', p.id),
    kind: 'encounter' as const,
    name: p.name,
    sub: p.combatants.length === 1 ? '1 foe' : `${p.combatants.length} foes`,
    terms: [...new Set(p.combatants.map(c => c.name))].join(' '),
    route: catalogRowPath('/gm/encounter', p.id),
    notePath: null,
    details: presetLineup(p.combatants),
  }))
}

export function sessionEntries(sessions: readonly SessionNoteRow[]): SearchEntry[] {
  return sessions.map(s => ({
    key: `session:${s.path}`,
    kind: 'session' as const,
    name: s.session !== null ? `Session ${s.session} — ${s.title}` : s.title,
    sub: s.date ?? 'Undated',
    terms: s.campaignId ?? '',
    route: '/gm/notes',
    notePath: s.path,
  }))
}

/** A note builder per kind of rules note it can write: plugin only (ADR 0014). */
export function builderEntries(kinds: readonly string[]): SearchEntry[] {
  return kinds.map(kind => {
    const noun = kind.replace(/-/g, ' ')
    return {
      key: `builder:${kind}`,
      kind: 'builder' as const,
      name: `New homebrew ${noun}`,
      sub: `Write a ${noun} note from a form`,
      terms: 'create homebrew write',
      route: noteBuilderPath(kind),
      notePath: null,
    }
  })
}

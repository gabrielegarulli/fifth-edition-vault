import { describe, expect, it } from 'vitest'

import type { ClassFence } from '../../../compendium'
import { blankDraft } from '../draft'

import { ctx, pickClass } from './__fixtures__/classes'
import { itemComplete, levelItems, openChoicesOf } from './completeness'
import {
  classLanguageGrants,
  featLanguageGrantsOf,
  languageGrantOptions,
  languagesHeldBesides,
  withLanguageGrantPick,
} from './languageGrants'

// MYDND-332: a class's, a subclass's and a feat's language grants in the builder.

// The real notes' text (Lore, 2026-12-05).
const ROGUE: ClassFence = {
  name: 'Rogue',
  source: 'XPHB',
  hit_die: 8,
  data: {},
  features: [
    {
      name: "Thieves' Cant",
      level: 1,
      description: "You know Thieves' Cant and one other language of your choice, which you choose from the language tables in chapter 2.",
    },
  ],
}
const RANGER: ClassFence = {
  name: 'Ranger',
  source: 'XPHB',
  hit_die: 10,
  data: {},
  features: [
    {
      name: 'Deft Explorer',
      level: 2,
      description:
        'Thanks to your travels, you gain the following benefits.\n\n#### Expertise\n\nChoose one of your skill proficiencies with which you lack Expertise. You gain Expertise in that skill.\n\n#### Languages\n\nYou know two languages of your choice from the language tables in chapter 2.',
      choices: { type: 'expertise', count: 1 },
    },
  ],
}

describe('levelItems: a feature that grants languages', () => {
  it("asks the Rogue's one pick at level 1", () => {
    const draft = pickClass(blankDraft(), 0, 'rogue', ROGUE, 1)
    const items = levelItems(draft, [ctx(0, 'rogue', ROGUE)]).filter(i => i.kind === 'languages')
    expect(items).toHaveLength(1)
    expect(items[0].language).toMatchObject({ key: "feature:rogue:1:thieves-cant", grant: { fixed: ["Thieves' Cant"], choice: { count: 1 } } })
  })

  it("asks Deft Explorer's two beside its Expertise, under another id, and not before level 2", () => {
    const at1 = pickClass(blankDraft(), 0, 'ranger', RANGER, 1)
    expect(levelItems(at1, [ctx(0, 'ranger', RANGER)])).toEqual([])
    const at2 = pickClass(blankDraft(), 0, 'ranger', RANGER, 2)
    const items = levelItems(at2, [ctx(0, 'ranger', RANGER)])
    expect(items.map(i => i.kind)).toEqual(['expertise', 'languages'])
    expect(items[1].feature.id).toBe(`${items[0].feature.id}#languages`)
  })

  it('is complete once every pick is made, and open until then on the Class step', () => {
    const draft = pickClass(blankDraft(), 0, 'ranger', RANGER, 2)
    const items = levelItems(draft, [ctx(0, 'ranger', RANGER)])
    const item = items.find(i => i.kind === 'languages')!
    const counts = { feats: [], masteryCount: 0, invocationCount: 0 }
    expect(itemComplete(item, draft, counts)).toBe(false)
    const one = withLanguageGrantPick(draft, item.language!.key, 2, 0, 'Elvish')
    expect(itemComplete(item, one, counts)).toBe(false)
    const both = withLanguageGrantPick(one, item.language!.key, 2, 1, 'Giant')
    expect(itemComplete(item, both, counts)).toBe(true)
    expect(both.languagePicks).toEqual({ 'feature:ranger:2:deft-explorer': ['Elvish', 'Giant'] })
  })
})

describe('classLanguageGrants', () => {
  it('lists the fixed grant too, which asks nothing', () => {
    const druid: ClassFence = { name: 'Druid', source: 'XPHB', hit_die: 8, data: {}, features: [{ name: 'Druidic', level: 1, description: 'You know Druidic, the secret language of Druids.' }] }
    const draft = pickClass(blankDraft(), 0, 'druid', druid, 1)
    expect(classLanguageGrants(draft, [ctx(0, 'druid', druid)])).toMatchObject([{ grant: { fixed: ['Druidic'], choice: null } }])
    expect(levelItems(draft, [ctx(0, 'druid', druid)])).toEqual([])
  })
})

describe('what a picker refuses', () => {
  it('refuses Common, the background picks, the species, a fixed grant and another grant, each with its source', () => {
    const draft = { ...pickClass(blankDraft(), 0, 'rogue', ROGUE, 1), languages: ['Dwarvish', ''] }
    const grants = classLanguageGrants(draft, [ctx(0, 'rogue', ROGUE)])
    const feat = featLanguageGrantsOf([{ id: 'wordsmith', name: 'Wordsmith', data: { languages: { choose: { count: 1 } } } }])
    const withFeatPick = withLanguageGrantPick(draft, feat[0].key, 1, 0, 'Sylvan')
    const held = languagesHeldBesides(withFeatPick, { species: ['Elvish'], grants: [...grants, ...feat], background: 'Sage' }, grants[0].key)
    expect(held).toEqual({
      common: 'every character',
      dwarvish: 'Sage',
      elvish: 'Species',
      "thieves' cant": "Thieves' Cant",
      sylvan: 'Feat: Wordsmith',
    })
    const options = languageGrantOptions({ category: 'any', suggested: null }, [], held, '')
    expect(options.find(o => o.value === 'Elvish')).toMatchObject({ disabled: true, label: 'Elvish (Species)' })
    expect(options.find(o => o.value === 'Giant')).toMatchObject({ disabled: false })
    expect(options.some(o => o.value === "Thieves' Cant")).toBe(false)
  })
})

describe('openChoicesOf: a feat grant', () => {
  it("is the Background step's until it is picked", () => {
    const feat = featLanguageGrantsOf([{ id: 'wordsmith', name: 'Wordsmith', data: { languages: { choose: { count: 1 } } } }])
    const draft = { ...blankDraft(), languages: ['Dwarvish', 'Giant'] }
    const open = (d: Parameters<typeof withLanguageGrantPick>[0]) =>
      openChoicesOf({ items: [], draft: d, feats: [], masteryCount: 0, invocationCount: () => 0, casters: [], featLanguageGrants: feat }).filter(
        c => c.text.includes('Wordsmith'),
      )
    expect(open(draft)).toEqual([{ text: 'Feat: Wordsmith languages', step: 'background' }])
    expect(open(withLanguageGrantPick(draft, feat[0].key, 1, 0, 'Orc'))).toEqual([])
  })
})

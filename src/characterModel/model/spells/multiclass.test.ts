import { describe, expect, it } from 'vitest'
import { stringify } from 'yaml'

import type { ClassFence } from '../../../compendium/model/classes'
import type { Sheet } from '../sheet/sheet'
import {
  castSpell,
  emptyVitals,
  longRest,
  pactSpent,
  parseVitals,
  refundPact,
  serialiseVitals,
  settlePact,
  shortRest,
  spendPact,
  spendSlot,
} from '../vitals'
import type { VaultCharacterJson } from '../vaultCharacter/fence'
import { projectVaultSheet } from '../vaultCharacter/project'
import { addSpell, casterCaps, classSpellExtras, removeSpell } from './characterSpells'
import { afterFreeCasting, freeCastingRank, SPELL_RECALL } from './freeCasting'
import { classCasting } from './grantCasting'
import { pactMapFor, shortRestPlan, slotCounts, slotMapFor, slotTable, type CasterEntry } from './slots'
import { spellOwner, spellsOfClass } from './spellOwner'

/**
 * A multiclass caster (MYDND-401): whose spell is whose, what each class casts
 * off, and the Pact Magic slots a Short Rest gives back. Numbers worked out
 * from the 2024 multiclass rules beside each case.
 */

const OWNERS = [
  { id: 'wizard', list: 'Wizard' },
  { id: 'cleric', list: 'Cleric' },
]
const LISTS: Record<string, string[]> = {
  shield: ['Sorcerer', 'Wizard'],
  bless: ['Cleric', 'Paladin'],
  'detect-magic': ['Cleric', 'Wizard'],
  goodberry: ['Druid'],
}
const listsOf = (s: { id: string }) => LISTS[s.id]
const pick = (id: string, cls?: string) => ({ id, name: id, level: 1, ...(cls ? { class: cls } : {}) })

describe('which class a stored spell belongs to', () => {
  it('is the class it names, whatever its lists say', () => {
    expect(spellOwner(pick('shield', 'cleric'), OWNERS, listsOf)).toBe('cleric')
  })

  it('is the first caster whose list has it when it names none', () => {
    expect(spellOwner(pick('bless'), OWNERS, listsOf)).toBe('cleric')
    expect(spellOwner(pick('detect-magic'), OWNERS, listsOf)).toBe('wizard')
  })

  it('is the first caster when no list has it, or its note is missing', () => {
    expect(spellOwner(pick('goodberry'), OWNERS, listsOf)).toBe('wizard')
    expect(spellOwner(pick('gone'), OWNERS, listsOf)).toBe('wizard')
  })

  it('is worked out again when the class it names no longer casts', () => {
    expect(spellOwner(pick('bless', 'druid'), OWNERS, listsOf)).toBe('cleric')
  })

  it('is the only caster there is, and nobody with none', () => {
    expect(spellOwner(pick('bless'), [OWNERS[0]], listsOf)).toBe('wizard')
    expect(spellOwner(pick('bless'), [], listsOf)).toBeNull()
  })

  it('shares the list out without losing a spell', () => {
    const json = { spells: { cantrips: [], known: [pick('shield'), pick('bless'), pick('detect-magic', 'cleric')], prepared: ['shield'] } }
    const ids = (cls: string) => spellsOfClass(json, cls, OWNERS, listsOf).known.map(s => s.id)
    expect(ids('wizard')).toEqual(['shield'])
    expect(ids('cleric')).toEqual(['bless', 'detect-magic'])
  })
})

describe('the same spell from two classes', () => {
  const json: VaultCharacterJson = {
    name: 'Ansa',
    spells: { cantrips: [], known: [pick('detect-magic', 'wizard')], prepared: ['detect-magic'] },
  }
  const of = (cls: string) => (s: { class?: string }) => s.class === cls
  const spell = { id: 'detect-magic', name: 'Detect Magic', level: 1 }

  it('is added once for each', () => {
    const both = addSpell(json, { ...spell, class: 'cleric' }, of('cleric'))
    expect((both.spells as { known: unknown[] }).known).toHaveLength(2)
    expect(addSpell(both, { ...spell, class: 'cleric' }, of('cleric'))).toBe(both)
  })

  it('is dropped by one, leaving the other’s and its place in the loadout', () => {
    const both = addSpell(json, { ...spell, class: 'cleric' }, of('cleric'))
    const left = removeSpell(both, 'known', 'detect-magic', { mine: of('cleric'), unprepare: false })
    expect(left.spells).toEqual({ cantrips: [], known: [pick('detect-magic', 'wizard')], prepared: ['detect-magic'] })
  })
})

describe('casterCaps', () => {
  const fence = (name: string, casterProgression: string): ClassFence => ({
    name,
    source: 'XPHB',
    hit_die: 6,
    data: { casterProgression, classTableGroups: [{ colLabels: ['Cantrips', 'Prepared Spells'], rows: [[3, 4], [3, 5], [3, 6]] }] },
    features: [],
  })

  // Wizard 3 / Cleric 3 has a level-6 caster's slots, up to 3rd rank; each
  // class alone reaches 2nd.
  it('gives each class the highest rank of its own table', () => {
    const json: VaultCharacterJson = {
      name: 'Ansa',
      classes: [
        { id: 'wizard', name: 'Wizard', level: 3, spellcastingAbility: 'int' },
        { id: 'cleric', name: 'Cleric', level: 3, spellcastingAbility: 'wis' },
      ],
    }
    const fences = new Map([['wizard', fence('Wizard', '1')], ['cleric', fence('Cleric', '1')]])
    expect(casterCaps(json, fences).map(c => [c.id, c.maxRank, c.spellsCap])).toEqual([['wizard', 2, 6], ['cleric', 2, 6]])
    const slots = slotMapFor([{ name: 'Wizard', level: 3, progression: '1' }, { name: 'Cleric', level: 3, progression: '1' }])
    expect(slots).toEqual({ '1': 4, '2': 3, '3': 3 })
  })
})

const CLASSES = [
  { id: 'cleric', name: 'Cleric', level: 5, spellcastingAbility: 'wis', subclass: { id: 'cleric-life-domain', name: 'Life Domain' } },
  { id: 'warlock', name: 'Warlock', level: 11, spellcastingAbility: 'cha' },
]
const CLERIC_WARLOCK: VaultCharacterJson = {
  name: 'Ansa',
  classes: CLASSES,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 18 },
  spells: { cantrips: [], known: [pick('bless', 'cleric'), pick('bless', 'warlock')] },
  featureChoices: {
    'warlock:11:mystic-arcanum': {
      type: 'spell_choice',
      label: 'Mystic Arcanum',
      className: 'Warlock',
      minLevel: 11,
      uses: 1,
      resets: 'long_rest',
      spells: [{ spellId: 'eyebite', spellName: 'Eyebite', spellLevel: 6 }],
    },
  },
}
const EFFECTS = [
  { type: 'spell_grant', mode: 'prepared', spell: 'Aid', source: 'Life Domain', sourceFeatureId: 'cleric-life-domain:additional-spells' },
  { type: 'spell_grant', mode: 'prepared', spell: 'Misty Step', source: 'Fey Touched', sourceFeatureId: 'fey-touched', sourceKind: 'feat' },
  { type: 'bonus_cantrips', amount: 1, source: 'Thaumaturge', sourceFeatureId: 'cleric:1:thaumaturge' },
]
const ENTRIES: CasterEntry[] = [
  { name: 'Cleric', level: 5, progression: '1' },
  { name: 'Warlock', level: 11, progression: 'pact' },
]
const project = (json: VaultCharacterJson = CLERIC_WARLOCK, entries = ENTRIES) =>
  projectVaultSheet(json, { effects: EFFECTS, proficiencyBaseline: null }, 'local:ansa', entries)

describe('the projection', () => {
  // Level 16: proficiency +5. WIS 14 → 8 + 5 + 2 = 15, +7. CHA 18 → 17, +9.
  it('gives each casting class its own ability, DC and attack', () => {
    const sheet = project()
    expect(sheet.casting_classes).toEqual([
      { class_id: 'cleric', class: 'Cleric', ability: 'WIS', mod: 2, attack: 7, dc: 15 },
      { class_id: 'warlock', class: 'Warlock', ability: 'CHA', mod: 4, attack: 9, dc: 17 },
    ])
    expect(sheet.spellcasting).toEqual({ ability: 'WIS', mod: 2, attack: 7, dc: 15, class: 'Cleric' })
  })

  it('writes no list for a single caster, whose one line is the answer', () => {
    const sheet = project({ ...CLERIC_WARLOCK, classes: [CLASSES[1]] }, [ENTRIES[1]])
    expect(sheet.casting_classes).toBeUndefined()
    expect(sheet.spellcasting?.dc).toBe(16) // level 11: 8 + 4 + 4
  })

  it('names the class of a spell its feature grants or casts free, and of no feat’s', () => {
    const sheet = project()
    expect(sheet.granted_spells?.map(g => [g.name, g.class_id])).toEqual([['Aid', 'cleric'], ['Misty Step', undefined]])
    expect(sheet.free_cast_spells?.map(f => [f.name, f.class_id])).toEqual([['Eyebite', 'warlock']])
    expect(classCasting(sheet, 'warlock')?.dc).toBe(17)
    expect(classCasting(sheet, undefined)?.dc).toBe(15)
  })

  it('lists a spell both classes have once', () => {
    expect(project().spells).toEqual([{ level: 1, spells: ['bless'] }])
  })

  it('says which slots are Pact Magic’s, inside the same total', () => {
    const sheet = project()
    expect(sheet.spell_slots).toEqual({ '1': 4, '2': 3, '3': 2, '5': 3 })
    expect(sheet.pact_slots).toEqual({ '5': 3 })
    expect(project({ ...CLERIC_WARLOCK, classes: [CLASSES[0]] }, [ENTRIES[0]]).pact_slots).toBeUndefined()
  })

  it('counts a class’s bonus cantrip for that class alone', () => {
    const sheet = { vault_bake: { effects: EFFECTS } } as unknown as Sheet
    expect(classSpellExtras(sheet, CLASSES, 'cleric').bonusCantrips).toBe(1)
    expect(classSpellExtras(sheet, CLASSES, 'warlock').bonusCantrips).toBe(0)
  })
})

/** Sorcerer 5 / Warlock 5: 4/3/2 ordinary slots and two pact slots, both reaching 3rd rank. */
const SORLOCK: CasterEntry[] = [
  { name: 'Sorcerer', level: 5, progression: '1' },
  { name: 'Warlock', level: 5, progression: 'pact' },
]
const sorlock = { ddb_id: 'local:sorlock', spell_slots: slotMapFor(SORLOCK), pact_slots: pactMapFor(SORLOCK) } as unknown as Sheet
const pact = slotTable(sorlock)!.pact!

describe('Pact Magic slots beside ordinary ones', () => {
  it('are told apart at the rank both reach', () => {
    expect(slotTable(sorlock)).toMatchObject({ pact: { rank: 3, max: 2, ordinary: 2 } })
    expect(slotCounts(slotTable(sorlock), emptyVitals()).map(c => [c.rank, c.max, !!c.pact])).toEqual([
      [1, 4, false],
      [2, 3, false],
      [3, 2, true],
      [3, 2, false],
    ])
  })

  it('come back on a Short Rest, and the ordinary ones do not', () => {
    const spent = spendPact(spendPact(spendSlot(spendSlot(emptyVitals(), 3, 2), 1, 4), pact), pact)
    expect(spent).toMatchObject({ spellSlotsUsed: { '1': 1, '3': 1 }, pactSlotsUsed: 2 })
    const rested = shortRest(spent, shortRestPlan(sorlock))
    expect(rested).toMatchObject({ spellSlotsUsed: { '1': 1, '3': 1 }, pactSlotsUsed: 0 })
    expect(longRest(spent)).toMatchObject({ spellSlotsUsed: {}, pactSlotsUsed: 0 })
  })

  it('never spend past the maximum, and give back one at a time', () => {
    const all = [1, 2, 3].reduce(v => spendPact(v, pact), emptyVitals())
    expect(all.pactSlotsUsed).toBe(2)
    expect(refundPact(all, pact).pactSlotsUsed).toBe(1)
    expect(refundPact(emptyVitals(), pact)).toEqual(emptyVitals())
  })

  it('are what a pact cast spends, with its concentration', () => {
    const cast = castSpell(emptyVitals(), { slot: { rank: 3, max: 2, pact }, concentration: 'Hex' })
    expect(cast).toMatchObject({ pactSlotsUsed: 1, spellSlotsUsed: {}, concentration: 'Hex' })
  })

  it('are kept in the fence only while some are spent', () => {
    const spent = spendPact(emptyVitals(), pact)
    expect(parseVitals(stringify(serialiseVitals(spent, '')))).toMatchObject({ pactSlotsUsed: 1 })
    expect(serialiseVitals(emptyVitals(), '')).not.toHaveProperty('pact_slots_used')
  })

  // Before MYDND-401 one counter held both. Two ordinary 3rd-rank slots, three
  // spent: at least one was a pact slot.
  it('take what an older note spent beyond the ordinary slots', () => {
    const old = { ...emptyVitals(), spellSlotsUsed: { '3': 3 } }
    expect(pactSpent(old, pact)).toBe(1)
    expect(slotCounts(slotTable(sorlock), old).filter(c => c.rank === 3).map(c => c.left)).toEqual([1, 0])
    expect(settlePact(old, pact)).toMatchObject({ spellSlotsUsed: { '3': 2 }, pactSlotsUsed: 1 })
    expect(shortRest(old, shortRestPlan(sorlock))).toMatchObject({ spellSlotsUsed: { '3': 2 }, pactSlotsUsed: 0 })
  })

  it('leave a note with nothing to move as it is', () => {
    const v = spendSlot(emptyVitals(), 3, 2)
    expect(settlePact(v, pact)).toBe(v)
  })

  // MYDND-274: a pact slot is a spell slot, so the boon rolls for it too.
  it('earn Boon of Spell Recall’s roll', () => {
    const cost = { slot: { rank: 3, max: 2, pact } }
    expect(freeCastingRank({ feats: [SPELL_RECALL] }, cost)).toBe(3)
    expect(castSpell(emptyVitals(), afterFreeCasting(cost, 3)).pactSlotsUsed).toBe(0)
  })
})

describe('a Warlock whose note does not say which slots are pact slots', () => {
  const warlock = (ddb_id: string, over: Partial<Sheet> = {}) =>
    ({ ddb_id, spell_slots: { '3': 2 }, short_rest_slot_ranks: [3], hit_dice: [{ label: 'Warlock', formula: '5d8' }], ...over }) as unknown as Sheet
  const spent = { ...emptyVitals(), spellSlotsUsed: { '3': 2 } }

  it('works them out of its levels when it came from D&D Beyond', () => {
    expect(slotTable(warlock('123'))?.pact).toEqual({ rank: 3, max: 2, ordinary: 0 })
    expect(slotCounts(slotTable(warlock('123')), spent).map(c => c.left)).toEqual([0])
  })

  it('counts them as before until a rebuild when it is a Vault character', () => {
    const sheet = warlock('local:w')
    expect(slotTable(sheet)?.pact).toBeNull()
    expect(shortRest(spent, shortRestPlan(sheet)).spellSlotsUsed).toEqual({})
  })

  it('never shows more pact slots than the total allows', () => {
    expect(slotTable(warlock('123', { pact_slots: { '3': 9 } }))?.pact?.max).toBe(2)
  })
})

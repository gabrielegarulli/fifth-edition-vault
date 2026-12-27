import { describe, expect, it } from 'vitest'
import { CopyResolver, mergeCopy } from '../copyResolver'
import { isSpellSources, RecordIndex } from '../recordIndex'
import type { FiveEToolsRecord } from '../types'

const zariel: FiveEToolsRecord = {
  name: 'Zariel',
  source: 'MTF',
  page: 178,
  srd: false,
  cr: '26',
  str: 27,
  dex: 24,
  int: 26,
  trait: [{ name: 'Magic Resistance', entries: ['The devil has advantage on saving throws against spells.'] }],
  action: [
    { name: 'Multiattack', entries: ['The devil attacks three times.'] },
    { name: 'Longsword', entries: ['{@atk mw} {@hit 16} to hit.'] },
    { name: 'Teleport', entries: ['The devil teleports.'] },
  ],
  spellcasting: [{
    name: 'Innate Spellcasting',
    headerEntries: ['The devil casts spells.'],
    will: ['{@spell alter self}'],
    daily: { '3e': ['{@spell fireball}', '{@spell fear}'] },
    spells: { 7: { slots: 1, spells: ['{@spell teleport}'] } },
  }],
  languages: ['Infernal'],
  vulnerable: ['cold'],
}

describe('5etools _copy resolution (MYDND-291)', () => {
  it('merges the base under the copy and applies replaceTxt on * to prose but not names', () => {
    const archduke = mergeCopy(zariel, {
      name: 'Archduke Zariel',
      source: 'BGDIA',
      _copy: { name: 'Zariel', source: 'MTF', _mod: { '*': { mode: 'replaceTxt', replace: 'the devil', with: 'Zariel', flags: 'i' } } },
    })
    expect(archduke.name).toBe('Archduke Zariel')
    expect(archduke.source).toBe('BGDIA')
    expect(archduke.str).toBe(27)
    expect(archduke._copy).toBeUndefined()
    expect(archduke.trait).toEqual([{ name: 'Magic Resistance', entries: ['Zariel has advantage on saving throws against spells.'] }])
    expect((archduke.spellcasting as { headerEntries: string[] }[])[0].headerEntries).toEqual(['Zariel casts spells.'])
    expect(zariel.trait).toEqual([{ name: 'Magic Resistance', entries: ['The devil has advantage on saving throws against spells.'] }])
  })

  it('inherits page, srd and the like only when _preserve names them', () => {
    const plain = mergeCopy(zariel, { name: 'Copy', source: 'X', _copy: { name: 'Zariel', source: 'MTF' } })
    expect(plain.page).toBeUndefined()
    expect(plain.srd).toBeUndefined()
    const kept = mergeCopy(zariel, { name: 'Copy', source: 'X', _copy: { name: 'Zariel', source: 'MTF', _preserve: { page: true } } })
    expect(kept.page).toBe(178)
    expect(kept.srd).toBeUndefined()
    const all = mergeCopy(zariel, { name: 'Copy', source: 'X', _copy: { name: 'Zariel', source: 'MTF', _preserve: { '*': true } } })
    expect(all.srd).toBe(false)
  })

  it('removes a field the copy sets to null, and a prop modded to "remove"', () => {
    const copy = mergeCopy(zariel, {
      name: 'Copy',
      source: 'X',
      languages: null,
      _copy: { name: 'Zariel', source: 'MTF', _mod: { trait: 'remove' } },
    } as unknown as FiveEToolsRecord)
    expect(copy.languages).toBeUndefined()
    expect(copy.trait).toBeUndefined()
  })

  it('removes by path, and nothing where the path leads nowhere (MYDND-466)', () => {
    const variant = { name: '+1 Weapon', source: 'DMG', inherits: { srd52: true, bonusWeapon: '+1' } } as unknown as FiveEToolsRecord
    const copy = mergeCopy(variant, {
      name: 'Copy',
      source: 'X',
      _copy: { name: '+1 Weapon', source: 'DMG', _mod: { 'inherits.srd52': 'remove', 'nowhere.deep': 'remove' } },
    } as unknown as FiveEToolsRecord)
    expect(copy.inherits).toEqual({ bonusWeapon: '+1' })
    expect(copy.nowhere).toBeUndefined()
  })

  it('refuses a path onto what every object shares (MYDND-466)', () => {
    // `JSON.parse`, as a file is read: in a literal, `__proto__` is not a key.
    const mod = JSON.parse(`{
      "__proto__.polluted": { "mode": "setProp", "value": "by the key" },
      "_": { "mode": "setProp", "prop": "constructor.prototype.polluted", "value": "by prop" },
      "trait": { "mode": "setProp", "prop": "__proto__.polluted", "value": "by prop" },
      "__proto__.toString": "remove"
    }`) as object
    const toString = Object.getOwnPropertyDescriptor(Object.prototype, 'toString')!
    try {
      mergeCopy(zariel, { name: 'Copy', source: 'X', _copy: { name: 'Zariel', source: 'MTF', _mod: mod } } as unknown as FiveEToolsRecord)
      expect(({} as { polluted?: string }).polluted).toBeUndefined()
      expect(Object.hasOwn(Object.prototype, 'toString')).toBe(true)
    } finally {
      delete (Object.prototype as { polluted?: string }).polluted
      Object.defineProperty(Object.prototype, 'toString', toString)
    }
  })

  it('applies the array modes: replaceArr, insertArr, appendArr, prependArr, removeArr, appendIfNotExistsArr', () => {
    const copy = mergeCopy(zariel, {
      name: 'Copy',
      source: 'X',
      _copy: {
        name: 'Zariel',
        source: 'MTF',
        _mod: {
          action: [
            { mode: 'replaceArr', replace: 'Longsword', items: { name: 'Flail', entries: ['Hits.'] } },
            { mode: 'insertArr', index: 1, items: { name: 'Bite', entries: ['Bites.'] } },
            { mode: 'removeArr', names: 'Teleport' },
            { mode: 'appendArr', items: [{ name: 'Horrid Touch', entries: ['Touches.'] }] },
          ],
          trait: { mode: 'prependArr', items: { name: 'Water Breathing', entries: ['Breathes.'] } },
          languages: { mode: 'appendIfNotExistsArr', items: ['Infernal', 'Common'] },
        },
      },
    })
    expect((copy.action as { name: string }[]).map(action => action.name)).toEqual(['Multiattack', 'Bite', 'Flail', 'Horrid Touch'])
    expect((copy.trait as { name: string }[]).map(trait => trait.name)).toEqual(['Water Breathing', 'Magic Resistance'])
    expect(copy.languages).toEqual(['Infernal', 'Common'])
  })

  it('applies setProp on a dotted path, and null removes it', () => {
    const copy = mergeCopy(zariel, {
      name: 'Copy',
      source: 'X',
      _copy: {
        name: 'Zariel',
        source: 'MTF',
        _mod: { _: [{ mode: 'setProp', prop: 'vulnerable', value: null }, { mode: 'setProp', prop: 'speed.fly', value: 60 }] },
      },
    })
    expect(copy.vulnerable).toBeUndefined()
    expect(copy.speed).toEqual({ fly: 60 })
  })

  it('adds skills as the bonus the statblock shows: ability modifier plus proficiency times level', () => {
    const copy = mergeCopy(zariel, {
      name: 'Copy',
      source: 'X',
      _copy: { name: 'Zariel', source: 'MTF', _mod: { _: { mode: 'addSkills', skills: { investigation: 2, acrobatics: 1 } } } },
    })
    // CR 26: PB +8. Int 26 is +8, expertise +16 → +24. Dex 24 is +7, +8 → +15.
    expect(copy.skill).toEqual({ investigation: '+24', acrobatics: '+15' })
  })

  it('adds, removes and replaces spells in the first spellcasting block', () => {
    const copy = mergeCopy(zariel, {
      name: 'Copy',
      source: 'X',
      _copy: {
        name: 'Zariel',
        source: 'MTF',
        _mod: {
          _: [
            { mode: 'addSpells', spells: { 5: { spells: ['{@spell conjure elemental}'] } }, will: ['{@spell light}'] },
            { mode: 'removeSpells', daily: { '3e': ['{@spell fear}'] } },
            { mode: 'replaceSpells', spells: { 7: [{ replace: '{@spell teleport}', with: '{@spell plane shift}' }] } },
          ],
        },
      },
    })
    const block = (copy.spellcasting as Record<string, unknown>[])[0]
    expect(block.will).toEqual(['{@spell alter self}', '{@spell light}'])
    expect(block.daily).toEqual({ '3e': ['{@spell fireball}'] })
    expect(block.spells).toEqual({
      5: { spells: ['{@spell conjure elemental}'] },
      7: { slots: 1, spells: ['{@spell plane shift}'] },
    })
    expect((zariel.spellcasting as Record<string, unknown>[])[0].will).toEqual(['{@spell alter self}'])
  })

  it('resolves a chain of copies across files, and returns null for a missing base or a loop', () => {
    const index = new RecordIndex()
    index.addArrays({ monster: [zariel] })
    const middle: FiveEToolsRecord = { name: 'Archduke Zariel', source: 'BGDIA', _copy: { name: 'zariel', source: 'mtf' } }
    const last: FiveEToolsRecord = { name: 'Zariel Ascendant', source: 'HB', cr: '30', _copy: { name: 'Archduke Zariel', source: 'BGDIA' } }
    const orphan: FiveEToolsRecord = { name: 'Orphan', source: 'HB', _copy: { name: 'Nobody', source: 'MM' } }
    const loopA: FiveEToolsRecord = { name: 'A', source: 'HB', _copy: { name: 'B', source: 'HB' } }
    const loopB: FiveEToolsRecord = { name: 'B', source: 'HB', _copy: { name: 'A', source: 'HB' } }
    index.addArrays({ monster: [middle, last, orphan, loopA, loopB] })
    const resolver = new CopyResolver(index)

    const resolved = resolver.resolve(last, 'monster')
    expect(resolved?.name).toBe('Zariel Ascendant')
    expect(resolved?.cr).toBe('30')
    expect(resolved?.str).toBe(27)
    expect(resolver.resolve(zariel, 'monster')).toBe(zariel)
    expect(resolver.resolve(orphan, 'monster')).toBeNull()
    expect(resolver.resolve(loopA, 'monster')).toBeNull()
  })

  it('lets an item copy a base item, and keys a subrace by its race', () => {
    const index = new RecordIndex()
    index.addArrays({
      baseitem: [{ name: 'Longsword', source: 'XPHB', dmg1: '1d8' }],
      subrace: [
        { name: 'High', source: 'PHB', raceName: 'Elf', raceSource: 'PHB', ability: 'int' },
        { name: 'High', source: 'PHB', raceName: 'Half-Elf', raceSource: 'PHB', ability: 'cha' },
      ],
    })
    const resolver = new CopyResolver(index)
    expect(resolver.resolve({ name: 'Sword', source: 'HB', _copy: { name: 'Longsword', source: 'XPHB' } }, 'item')?.dmg1).toBe('1d8')
    const subrace = resolver.resolve({ name: 'Copy', source: 'HB', _copy: { name: 'High', source: 'PHB', raceName: 'Half-Elf', raceSource: 'PHB' } }, 'subrace')
    expect(subrace?.ability).toBe('cha')
  })
})

describe('spells/sources.json', () => {
  const sources = {
    XPHB: {
      'Acid Splash': {
        class: [
          { name: 'Sorcerer', source: 'XPHB' },
          { name: 'Wizard', source: 'XPHB' },
          { name: 'Evoker', source: 'WoW', definedInSource: 'WoW' },
        ],
      },
    },
  }

  it('is recognized by shape, and nothing else is', () => {
    expect(isSpellSources(sources)).toBe(true)
    expect(isSpellSources({ spell: [{ name: 'Light' }] })).toBe(false)
    expect(isSpellSources({ _meta: {} })).toBe(false)
    expect(isSpellSources({})).toBe(false)
  })

  it('joins classes by name and source, ignoring case and classes defined elsewhere', () => {
    const index = new RecordIndex()
    index.addSpellSources(sources)
    expect(index.classesForSpell('acid splash', 'xphb')).toEqual([
      { name: 'Sorcerer', source: 'XPHB' },
      { name: 'Wizard', source: 'XPHB' },
    ])
    expect(index.classesForSpell('Acid Splash', 'PHB')).toEqual([])
  })
})

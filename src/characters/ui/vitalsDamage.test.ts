// A volley from the Atlas map, dealt to a character note in one write (MYDND-412).

import { describe, expect, it, vi } from 'vitest'

import { extractVitalsFromNote, type Sheet, type Strike } from '../../characterModel'
import { readSheetFromNote } from '../../characterModel/model/ddb/charsheet'
import type { FeatCatalog } from '../../compendium'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { fromYaml } from '../../platform/store/note'
import { createVitals } from '../store/vitals'
import { strikeCharacter } from './vitalsDamage'

const PATH = 'characters/Brunhild Ashfang.md'

/** A character with 40 hit points, resistant to fire, with Infernal Constitution, and `vitals` if given. */
const note = ({ max = 40, vitals = [] as string[] } = {}) =>
  [
    '---',
    'name: Brunhild Ashfang',
    'vc_ddb_id: "7"',
    'statblock: true',
    '---',
    '',
    '```charsheet',
    'name: "Brunhild Ashfang"',
    'ddb_id: "7"',
    ...(max === null ? [] : ['hp:', `  max: ${max}`, `  current: ${max}`]),
    'feats:',
    '  - "Infernal Constitution"',
    'defenses:',
    '  - type: "resistance"',
    '    value: "fire"',
    '    source: "Tiefling"',
    '```',
    ...(vitals.length > 0 ? ['', '```vault-vitals', ...vitals, '```'] : []),
    '',
  ].join('\n')

/** One feat in the catalog, whose one effect is resistance to cold. */
const FEATS = {
  list: () => [{ id: 'infernal-constitution', path: 'feats/infernal-constitution.md', name: 'Infernal Constitution', aliases: [] }],
  byName: () => undefined,
  detail: async () => null,
  detailFor: async (row: { id: string }) => ({
    id: row.id,
    prose: '',
    fence: { benefits: [{ key: 'b1', name: 'Infernal Constitution', effects: [{ type: 'resistance', value: 'cold' }] }] },
  }),
} as unknown as FeatCatalog

const hit = (amount: number, type: string, critical = false): Strike => ({ parts: [{ amount, type }], critical })

/** `worn` stands for what the stores' overlay lays over the sheet; `null` is one that cannot be read. */
const setup = (markdown: string, worn: Partial<Sheet> | null = {}) => {
  const vault = new MemoryVault({ [PATH]: markdown })
  const store = createVitals(vault, md => readSheetFromNote(md, fromYaml), undefined, async () => {
    if (worn === null) throw new Error('gone')
    return sheet => ({ ...sheet, ...worn })
  })
  const vitals = () => extractVitalsFromNote(vault.files.get(PATH) ?? '')
  return { vault, store, vitals }
}

describe('strikeCharacter', () => {
  it("deals a volley in one write, after the sheet's resistance and the feat's", async () => {
    const { vault, store, vitals } = setup(note())
    const struck = await strikeCharacter(store, FEATS, PATH, [hit(10, 'fire'), hit(9, 'cold'), hit(6, 'force')])
    expect(struck).toEqual({
      parts: [
        { dealt: 5, defence: 'resistant' },
        { dealt: 4, defence: 'resistant' },
        { dealt: 6, defence: null },
      ],
      current: 25,
      max: 40,
    })
    expect(vitals().damage).toBe(15)
    expect(vault.writes).toHaveLength(1)
  })

  it('makes each beam on a character at 0 a failure, and a critical two, in the one write', async () => {
    const { vault, store, vitals } = setup(note({ vitals: ['hp:', '  damage: 40'] }))
    const struck = await strikeCharacter(store, FEATS, PATH, [hit(3, 'force'), hit(3, 'force', true)])
    expect(struck).toMatchObject({ current: 0, max: 40 })
    expect(vitals().deathSaves.failures).toBe(3)
    expect(vault.writes).toHaveLength(1)
  })

  it('kills outright where a beam past 0 is the maximum or more', async () => {
    const { store, vitals } = setup(note({ vitals: ['hp:', '  damage: 35'] }))
    await strikeCharacter(store, FEATS, PATH, [hit(45, 'force')])
    expect(vitals().instantDeath).toBe(true)
  })

  it('writes the damage, and answers nothing for the token, where the sheet has no maximum', async () => {
    const { vault, store, vitals } = setup(note({ max: null as unknown as number }))
    expect(await strikeCharacter(store, FEATS, PATH, [hit(6, 'force')])).toBeNull()
    expect(vitals().damage).toBe(6)
    expect(vault.writes).toHaveLength(1)
  })

  // MYDND-438: what is worn is on the sheet the store hands the write (MYDND-449).
  describe('with what the character wears', () => {
    const MASTER = {
      ...FEATS,
      detailFor: async (row: { id: string }) => ({
        id: row.id,
        prose: '',
        fence: {
          benefits: [
            { key: 'b1', name: 'B', effects: [{ type: 'damage_reduction', amount: { kind: 'proficiency_bonus' }, damageTypes: ['slashing'], from: 'attack', requires: 'heavy_armor' }] },
          ],
        },
      }),
    } as unknown as FeatCatalog
    const slash: Strike = { ...hit(10, 'slashing'), attack: true }

    it('takes a feat’s reduction off an attack in Heavy armor, in the one write', async () => {
      const { vault, store, vitals } = setup(note(), { worn_armor: 'heavy' })
      const struck = await strikeCharacter(store, MASTER, PATH, [slash])
      expect(struck).toEqual({ parts: [{ dealt: 8, defence: null, reduced: 2 }], current: 32, max: 40 })
      expect(vitals().damage).toBe(8)
      expect(vault.writes).toHaveLength(1)
    })

    it('takes none in other armor, or in none', async () => {
      for (const worn of [{ worn_armor: 'medium' } as const, {}]) {
        const { store } = setup(note(), worn)
        expect((await strikeCharacter(store, MASTER, PATH, [slash]))?.current).toBe(30)
      }
    })

    it('meets a worn ring’s resistance', async () => {
      const { store } = setup(note(), { worn_defenses: [{ type: 'resistance', value: 'force', source: 'Ring' }] })
      expect((await strikeCharacter(store, FEATS, PATH, [hit(9, 'force')]))?.parts).toEqual([{ dealt: 4, defence: 'resistant' }])
    })

    it('still lands the damage where what is worn cannot be read', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const { store } = setup(note(), null)
      expect((await strikeCharacter(store, FEATS, PATH, [hit(9, 'force')]))?.current).toBe(31)
      expect(warn).toHaveBeenCalledOnce()
      warn.mockRestore()
    })
  })
})

import { describe, expect, it } from 'vitest'

import { parseSpellArea } from './area'
import { perPart, type Defence } from './attack'
import { parseSpellRays, resolveRayCast } from './rays'
import { areaCastSummary, type SaveTarget } from './save'

const row = (face: number, name: string, type: string): string =>
  `| ${face} | **${name}.** *Failed Save:* 12d6 ${type} damage. *Successful Save:* Half as much damage. |`

const SPRAY = [
  'Eight rays of light flash from you in a 60-foot Cone. Each creature in the Cone makes a Dexterity saving throw. For each target, roll 1d8 to determine which color ray affects it.',
  '',
  '| 1d8 | Ray |',
  '| --- | --- |',
  row(1, 'Red', 'Fire'),
  row(2, 'Orange', 'Acid'),
  row(3, 'Yellow', 'Lightning'),
  row(4, 'Green', 'Poison'),
  row(5, 'Blue', 'Cold'),
  '| 6 | **Indigo.** *Failed Save:* The target has the [[Restrained]] condition and makes a Constitution saving throw at the end of each of its turns. If it fails three times, it has the [[Petrified]] condition. |',
  '| 7 | **Violet.** *Failed Save:* The target has the [[Blinded]] condition and makes a Wisdom saving throw at the start of your next turn. |',
  '| 8 | **Special.** The target is struck by two rays. Roll twice, rerolling any 8. |',
].join('\n')

describe('reading the table of rays (MYDND-418)', () => {
  it('gives each face its damage type or its first condition, and the last one two rays', () => {
    expect(parseSpellRays(SPRAY)?.map(r => [r.name, r.type ?? r.conditions.join(), r.twice].filter(Boolean).join(' '))).toEqual([
      'Red fire', 'Orange acid', 'Yellow lightning', 'Green poison', 'Blue cold', 'Indigo restrained', 'Violet blinded', 'Special true',
    ])
    expect(parseSpellRays(SPRAY.replaceAll('\n', '\r\n'))).toHaveLength(8)
  })

  it('reads none where a face is missing or says nothing it knows', () => {
    expect(parseSpellRays(SPRAY.replace(/\| 3 .*\n/, ''))).toBeNull()
    expect(parseSpellRays(SPRAY.replace(/\| 3 .*\n/, '| 3 | **Yellow.** The smell of apple pie. |\n'))).toBeNull()
    expect(parseSpellRays('Each creature in a 20-foot-radius Sphere makes a Dexterity saving throw.')).toBeNull()
  })

  it('is the die\'s choice, so the area offers the caster none', () => {
    const area = parseSpellArea(SPRAY)
    expect(area).toMatchObject({ save: 'DEX', halfOnSave: true, conditions: ['restrained', 'blinded'] })
    expect(area?.rays).toHaveLength(8)
    expect(area?.conditionChoices).toBeUndefined()
  })
})

describe('casting it (MYDND-418)', () => {
  const RAYS = parseSpellRays(SPRAY)!
  const foe = (id: string, more: Partial<SaveTarget> = {}): SaveTarget => ({ id, label: id.toUpperCase(), saveMod: 0, ...more })

  async function cast(
    targets: SaveTarget[],
    saves: number[],
    faces: number[],
    { conditions = ['restrained', 'blinded'], defences = {} as Record<string, Defence> } = {},
  ) {
    const log: string[] = []
    const result = await resolveRayCast({
      spell: 'Prismatic Spray',
      save: 'DEX',
      halfOnSave: true,
      rays: RAYS,
      dc: 15,
      damage: { formula: '12d6' },
      targets,
      rollSave: async t => (log.push(`save ${t.id}`), { total: saves.shift()! }),
      rollRay: async (t, formula) => {
        log.push(`${formula} ${t.id}`)
        const face = faces.shift()
        return face === undefined ? null : { total: face }
      },
      rollDamage: async formula => (log.push(formula), { total: 41 }),
      hurt: perPart(async (id, amount, type) => {
        log.push(`hurt ${id} ${amount} ${type}`)
        const defence = defences[type ?? ''] ?? null
        return { dealt: defence === 'immune' ? 0 : amount, defence, current: 50, max: 100 }
      }),
      conditions,
      inflict: async (id, conds) => {
        log.push(`${conds.join('+')} ${id}`)
        return conds.map(condition => ({ condition, status: 'applied' as const, atlasId: null, vitalsSynced: false }))
      },
    })
    return { log, result, said: areaCastSummary('Prismatic Spray', result) }
  }

  it('gives every target its own ray: damage of that type, or a condition, and never both', async () => {
    const { log, said } = await cast([foe('a'), foe('b'), foe('c')], [5, 18, 7], [1, 5, 6])
    expect(log).toEqual(['save a', '1d8 a', '12d6', 'hurt a 41 fire', 'save b', '1d8 b', 'hurt b 20 cold', 'save c', '1d8 c', 'restrained c'])
    expect(said).toBe('Prismatic Spray (41 damage, DC 15 DEX): A failed (5, Red) → 50/100 HP; B saved (18, Blue) → 50/100 HP; C failed (7, Indigo) → Restrained.')
  })

  it('imposes nothing on a success, and rolls no damage where no ray deals any', async () => {
    const { log, said } = await cast([foe('a')], [18], [7])
    expect(log).toEqual(['save a', '1d8 a'])
    expect(said).toBe('Prismatic Spray (DC 15 DEX): A saved (18, Violet).')
  })

  it('strikes with two rays on an 8, rerolling any other 8, each type against its own defence', async () => {
    const both = await cast([foe('a')], [5], [8, 8, 1, 6])
    expect(both.log).toEqual(['save a', '1d8 a', '1d8 a', '1d8 a', '1d8 a', '12d6', 'hurt a 41 fire', 'restrained a'])
    expect(both.said).toContain('A failed (5, Red + Indigo) → 50/100 HP → Restrained')

    const two = await cast([foe('a')], [5], [8, 1, 5], { defences: { fire: 'immune' } })
    expect(two.log.filter(l => l.startsWith('hurt'))).toEqual(['hurt a 41 fire', 'hurt a 41 cold'])
    expect(two.result.outcomes[0].dealt).toBe(41)
    expect(two.said).toContain('A failed (5, Red immune + Blue)')
  })

  it('counts Evasion, and a condition that fails the save', async () => {
    expect((await cast([foe('a', { evades: true })], [18], [1])).log).not.toContainEqual(expect.stringMatching(/^hurt/))
    expect((await cast([foe('a', { evades: true })], [5], [1])).log).toContain('hurt a 20 fire')
    const held = await cast([foe('a', { fails: 'Paralyzed' })], [], [1])
    expect(held.log).toEqual(['1d8 a', '12d6', 'hurt a 41 fire'])
    expect(held.said).toContain('A failed (Paralyzed, Red)')
  })

  it('imposes no condition with the switch off', async () => {
    expect((await cast([foe('a')], [5], [6], { conditions: [] })).log).toEqual(['save a', '1d8 a'])
  })

  it('names the ray of a target whose save cannot be read, and touches nothing on it', async () => {
    const { log, said } = await cast([foe('a', { saveMod: null })], [], [2])
    expect(log).toEqual(['1d8 a'])
    expect(said).toBe('Prismatic Spray (DC 15 DEX): A Orange, no save modifier — resolve by hand.')
  })

  it('stops at a ray that was not rolled, and at a die that only rolls 8', async () => {
    expect((await cast([foe('a')], [5], [])).said).toContain('A failed (5, no ray rolled)')
    const stuck = await cast([foe('a')], [5], Array<number>(200).fill(8))
    expect(stuck.said).toContain('no ray rolled')
    expect(stuck.log.filter(l => l.startsWith('1d8'))).toHaveLength(40)
  })
})

import { describe, expect, it } from 'vitest'

import { parseSpellArea } from './area'
import { areaCastSummary, resolveAreaCast, saveModFromNote, type SaveTarget } from './save'

describe('reading a saving throw modifier from a note (MYDND-322)', () => {
  const MONSTER = [
    '---',
    'title: Aarakocra Aeromancer',
    '---',
    '```statblock',
    'name: Aarakocra Aeromancer',
    'stats: [10, 16, 8, 13, 17, 12]',
    'saves:',
    '  - dexterity: 5',
    '  - wisdom: 5',
    '```',
  ].join('\n')

  const PC = [
    '---',
    'name: Anguirel',
    '---',
    '```charsheet',
    'version: 1',
    'abilities:',
    '  - label: "STR"',
    '    score: 8',
    '    mod: -1',
    '  - label: "DEX"',
    '    score: 18',
    '    mod: 4',
    'saves:',
    '  - label: "STR"',
    '    proficient: true',
    '    total: 3',
    '  - label: "DEX"',
    '    proficient: false',
    '    total: 4',
    '  - label: "WIS"',
    '    proficient: false',
    '    total: -1',
    '```',
  ].join('\n')

  it('uses explicit monster save proficiency when present, else falls back to stats ability mod', () => {
    expect(saveModFromNote(MONSTER, 'DEX')).toBe(5)
    expect(saveModFromNote(MONSTER, 'WIS')).toBe(5)
    expect(saveModFromNote(MONSTER, 'STR')).toBe(0)
    expect(saveModFromNote(MONSTER, 'CON')).toBe(-1)
    expect(saveModFromNote(MONSTER, 'INT')).toBe(1)
    expect(saveModFromNote(MONSTER, 'CHA')).toBe(1)
  })

  it('reads PC saves from the charsheet fence, including negative modifiers', () => {
    expect(saveModFromNote(PC, 'STR')).toBe(3)
    expect(saveModFromNote(PC, 'DEX')).toBe(4)
    expect(saveModFromNote(PC, 'WIS')).toBe(-1)
  })

  it('falls back to charsheet abilities mod when saves list omits an ability', () => {
    const partial = ['```charsheet', 'abilities:', '  - label: "STR"', '    mod: -2', '```'].join('\n')
    expect(saveModFromNote(partial, 'STR')).toBe(-2)
  })

  it('returns null when a note has neither stats nor saves', () => {
    expect(saveModFromNote('# Unnamed NPC', 'DEX')).toBeNull()
  })
})

describe('resolving an area cast (MYDND-322)', () => {
  const FIREBALL = parseSpellArea(
    'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
    'Fireball',
  )!

  const THUNDERWAVE = parseSpellArea(
    'Each creature in a 15-foot Cube originating from you makes a Constitution saving throw. On a failed save, a creature takes 2d8 Thunder damage and is pushed 10 feet away from you. On a successful save, a creature takes half as much damage only.',
    'Thunderwave',
    '15 feet',
  )!

  const ACID_SPLASH = parseSpellArea(
    'Each creature in a 5-foot-radius Sphere centered on a point within range must succeed on a Dexterity saving throw or take 1d6 Acid damage.',
    'Acid Splash',
  )!

  it('rolls damage once, rolls saves sequentially, halves on success, respects defences, and skips unjudged tokens', async () => {
    const targets: SaveTarget[] = [
      { id: 'g1', label: 'Goblin 1', saveMod: 2 },
      { id: 'g2', label: 'Goblin 2', saveMod: 2 },
      { id: 'fe', label: 'Fire Elemental', saveMod: 3 },
      { id: 'uk', label: 'Mystery', saveMod: null },
    ]
    const rolls: Record<string, number> = { g1: 9, g2: 16, fe: 8 }
    let damageCalls = 0
    let inFlight = 0
    let maxInFlight = 0
    const hurtCalls: [string, number, string | null][] = []

    const result = await resolveAreaCast({
      spell: 'Fireball',
      area: FIREBALL,
      dc: 16,
      damage: { formula: '8d6', type: 'fire' },
      targets,
      rollDamage: async () => {
        damageCalls += 1
        return { total: 27 }
      },
      rollSave: async target => {
        inFlight += 1
        maxInFlight = Math.max(maxInFlight, inFlight)
        await new Promise(resolve => setTimeout(resolve, 1))
        inFlight -= 1
        return { total: rolls[target.id] }
      },
      hurt: async (id, amount, type) => {
        hurtCalls.push([id, amount, type])
        if (id === 'fe') return { dealt: 0, defence: 'immune', current: 102, max: 102 }
        if (id === 'g1') return { dealt: amount, defence: null, current: 0, max: 7 }
        return { dealt: amount, defence: null, current: 8, max: 21 }
      },
    })

    expect(damageCalls).toBe(1)
    expect(maxInFlight).toBe(1)
    // Goblin 1 failed (full 27), Goblin 2 met DC 16 (half rounded down = 13), Fire Elemental failed (27 -> immune), Mystery unjudged (untouched)
    expect(hurtCalls).toEqual([
      ['g1', 27, 'fire'],
      ['g2', 13, 'fire'],
      ['fe', 27, 'fire'],
    ])
    expect(result.outcomes).toMatchObject([
      { id: 'g1', saved: false, dealt: 27, hp: { current: 0, max: 7 } },
      { id: 'g2', saved: true, dealt: 13, hp: { current: 8, max: 21 } },
      { id: 'fe', saved: false, dealt: 0, defence: 'immune', hp: { current: 102, max: 102 } },
      { id: 'uk', saved: null, dealt: 0, hp: null },
    ])
    expect(areaCastSummary('Fireball', result)).toBe(
      'Fireball (27 fire, DC 16 DEX): Goblin 1 failed (9) → 0 HP; Goblin 2 saved (16) → 8/21 HP; Fire Elemental failed (8, immune) → 102/102 HP; Mystery: no save modifier — resolve by hand.',
    )
  })

  it('deals 0 damage (without calling hurt) on a successful save when the spell is not half-on-save', async () => {
    const hurtCalls: string[] = []
    const result = await resolveAreaCast({
      spell: 'Acid Splash',
      area: ACID_SPLASH,
      dc: 14,
      damage: { formula: '1d6', type: 'acid' },
      targets: [{ id: 'g1', label: 'Goblin', saveMod: 2 }],
      rollDamage: async () => ({ total: 5 }),
      rollSave: async () => ({ total: 15 }),
      hurt: async id => {
        hurtCalls.push(id)
        return null
      },
    })
    expect(hurtCalls).toEqual([])
    expect(result.outcomes[0]).toMatchObject({ saved: true, dealt: 0 })
  })

  it('pushes only creatures that fail their save on Thunderwave', async () => {
    const pushed: string[] = []
    const result = await resolveAreaCast({
      spell: 'Thunderwave',
      area: THUNDERWAVE,
      dc: 14,
      damage: { formula: '2d8', type: 'thunder' },
      targets: [
        { id: 'g1', label: 'Goblin 1', saveMod: 0 },
        { id: 'g2', label: 'Goblin 2', saveMod: 0 },
      ],
      rollDamage: async () => ({ total: 10 }),
      rollSave: async target => ({ total: target.id === 'g1' ? 8 : 15 }),
      hurt: async (_, amount) => ({ dealt: amount, defence: null, current: 15 - amount, max: 15 }),
      push: id => {
        pushed.push(id)
        return { feet: 10, stop: null }
      },
    })
    expect(pushed).toEqual(['g1'])
    expect(areaCastSummary('Thunderwave', result)).toContain('Goblin 1 pushed 10 ft')
    expect(areaCastSummary('Thunderwave', result)).not.toContain('Goblin 2 pushed')
  })

  it('summarises cleanly when no creatures are in the area', async () => {
    const result = await resolveAreaCast({
      spell: 'Fireball',
      area: FIREBALL,
      dc: 15,
      damage: { formula: '8d6', type: 'fire' },
      targets: [],
      rollDamage: async () => ({ total: 24 }),
      rollSave: async () => null,
      hurt: async () => null,
    })
    expect(areaCastSummary('Fireball', result)).toBe('Fireball (24 fire, DC 15 DEX): no creatures in the area.')
  })
})

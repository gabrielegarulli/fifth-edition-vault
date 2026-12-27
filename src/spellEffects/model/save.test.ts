import { describe, expect, it } from 'vitest'

import { parseSpellArea } from './area'
import { perPart } from './attack'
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
  )!

  const THUNDERWAVE = parseSpellArea(
    'Each creature in a 15-foot Cube originating from you makes a Constitution saving throw. On a failed save, a creature takes 2d8 Thunder damage and is pushed 10 feet away from you. On a successful save, a creature takes half as much damage only.',
    '15 feet',
  )!

  const ACID_SPLASH = parseSpellArea(
    'Each creature in a 5-foot-radius Sphere centered on a point within range must succeed on a Dexterity saving throw or take 1d6 Acid damage.',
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
      hurt: perPart(async (id, amount, type) => {
        hurtCalls.push([id, amount, type])
        if (id === 'fe') return { dealt: 0, defence: 'immune', current: 102, max: 102 }
        if (id === 'g1') return { dealt: amount, defence: null, current: 0, max: 7 }
        return { dealt: amount, defence: null, current: 8, max: 21 }
      }),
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

  it('fails a Paralyzed target with no roll, whether or not its modifier can be read (MYDND-403)', async () => {
    const asked: string[] = []
    const cast = (dc: number | null) =>
      resolveAreaCast({
        spell: 'Fireball',
        area: FIREBALL,
        dc,
        damage: { formula: '8d6', type: 'fire' },
        targets: [
          { id: 'p', label: 'Ogre', saveMod: 20, fails: 'Paralyzed' },
          { id: 'n', label: 'Mystery', saveMod: null, fails: 'Stunned' },
          { id: 'g', label: 'Goblin', saveMod: 2, fails: null },
        ],
        rollDamage: async () => ({ total: 27 }),
        rollSave: async target => {
          asked.push(target.id)
          return { total: 22 }
        },
        hurt: perPart(async (_id, amount) => ({ dealt: amount, defence: null, current: 30 - amount, max: 30 })),
      })
    const result = await cast(16)
    expect(asked).toEqual(['g'])
    expect(areaCastSummary('Fireball', result)).toBe(
      'Fireball (27 fire, DC 16 DEX): Ogre failed (Paralyzed) → 3/30 HP; Mystery failed (Stunned) → 3/30 HP; Goblin saved (22) → 17/30 HP.',
    )
    expect((await cast(null)).outcomes.map(o => o.saved)).toEqual([false, false, null])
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
      hurt: perPart(async id => {
        hurtCalls.push(id)
        return null
      }),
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
      hurt: perPart(async (_, amount) => ({ dealt: amount, defence: null, current: 15 - amount, max: 15 })),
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
      hurt: perPart(async () => null),
    })
    expect(areaCastSummary('Fireball', result)).toBe('Fireball (24 fire, DC 15 DEX): no creatures in the area.')
  })
})

describe('damage that only a success takes (MYDND-445)', () => {
  const sing = async (d20: number, saveMod: number | null = 0) => {
    const events: string[] = []
    const result = await resolveAreaCast({
      spell: 'Lure Song',
      area: { save: 'WIS', halfOnSave: false, damage: 'success' },
      dc: 14,
      damage: { formula: '2d8', type: 'psychic' },
      targets: [{ id: 'g', label: 'Goblin', saveMod }],
      rollDamage: async () => ({ total: 9 }),
      rollSave: async () => ({ total: d20 }),
      hurt: perPart(async (_, amount) => {
        events.push(`hurt ${amount}`)
        return { dealt: amount, defence: null, current: 20 - amount, max: 20 }
      }),
      conditions: ['charmed'],
      inflict: async () => {
        events.push('inflict')
        return [{ condition: 'charmed', status: 'applied', atlasId: 'dnd5e-charmed', vitalsSynced: false }]
      },
    })
    return { events, said: areaCastSummary('Lure Song', result) }
  }

  it('hurts the one that saved, and charms the one that failed', async () => {
    expect(await sing(18)).toEqual({ events: ['hurt 9'], said: 'Lure Song (9 psychic, DC 14 WIS): Goblin saved (18) → 11/20 HP.' })
    expect(await sing(5)).toEqual({ events: ['inflict'], said: 'Lure Song (9 psychic, DC 14 WIS): Goblin failed (5) → Charmed.' })
  })

  it('does nothing to a target whose save cannot be rolled', async () => {
    expect((await sing(18, null)).events).toEqual([])
  })
})

describe('damage that does not wait on the save (MYDND-415)', () => {
  const smite = (
    d20: number,
    { saveMod = 0, dc = 14, hp = 60, saveUpTo }: { saveMod?: number | null; dc?: number | null; hp?: number | null; saveUpTo?: number } = {},
  ) => {
    const events: string[] = []
    const result = resolveAreaCast({
      spell: 'Ringing Smite',
      area: { save: 'WIS', halfOnSave: false, damage: 'always', ...(saveUpTo === undefined ? {} : { saveUpTo }) },
      dc,
      damage: { formula: '4d6', type: 'psychic' },
      targets: [{ id: 'g', label: 'Goblin', saveMod }],
      rollDamage: async () => ({ total: 10 }),
      rollSave: async () => {
        events.push('save')
        return { total: d20 }
      },
      hurt: perPart(async (_, amount) => {
        events.push(`hurt ${amount}`)
        return hp === null ? null : { dealt: amount, defence: null, current: hp - amount, max: 80 }
      }),
      conditions: ['stunned'],
      inflict: async () => {
        events.push('inflict')
        return [{ condition: 'stunned', status: 'applied', atlasId: 'dnd5e-stunned', vitalsSynced: false }]
      },
    })
    return result.then(r => ({ events, said: areaCastSummary('Ringing Smite', r) }))
  }
  const HEAD = 'Ringing Smite (10 psychic, DC 14 WIS):'

  it('lands once, before the save, and the save decides only the condition', async () => {
    expect(await smite(18)).toEqual({ events: ['hurt 10', 'save'], said: `${HEAD} Goblin saved (18) → 50/80 HP.` })
    expect(await smite(5)).toEqual({
      events: ['hurt 10', 'save', 'inflict'],
      said: `${HEAD} Goblin failed (5) → 50/80 HP → Stunned.`,
    })
  })

  it('lands on a target whose save cannot be rolled, and says both', async () => {
    expect(await smite(5, { saveMod: null })).toEqual({
      events: ['hurt 10'],
      said: `${HEAD} Goblin 50/80 HP, no save modifier — resolve by hand.`,
    })
    expect((await smite(5, { dc: null, hp: null })).said).toBe(
      'Ringing Smite (10 psychic): Goblin 10 dmg, no spell save DC — resolve by hand.',
    )
  })

  it('asks the save only of a target left at the hit points the note names, or with none to read', async () => {
    expect(await smite(5, { saveUpTo: 50, hp: 61 })).toEqual({
      events: ['hurt 10'],
      said: `${HEAD} Goblin 51/80 HP → no save above 50 HP.`,
    })
    expect((await smite(5, { saveUpTo: 50, hp: 60 })).events).toEqual(['hurt 10', 'save', 'inflict'])
    expect((await smite(5, { saveUpTo: 50, hp: null })).events).toEqual(['hurt 10', 'save', 'inflict'])
  })

  it('lands the condition outright where there is no save', async () => {
    const result = await resolveAreaCast({
      spell: 'Power Word Stun',
      area: { save: null, halfOnSave: false },
      dc: 14,
      damage: null,
      targets: [{ id: 'g', label: 'Goblin', saveMod: null }],
      rollDamage: async () => null,
      rollSave: async () => null,
      hurt: perPart(async () => null),
      conditions: ['stunned'],
      inflict: async () => [{ condition: 'stunned', status: 'applied', atlasId: 'dnd5e-stunned', vitalsSynced: false }],
    })
    expect(areaCastSummary('Power Word Stun', result)).toBe('Power Word Stun: Goblin Stunned.')
  })
})

describe('a condition the area gives with no save (MYDND-418)', () => {
  const cast = (targets: SaveTarget[], roll: number, unsaved = true) =>
    resolveAreaCast({
      spell: 'Storm',
      area: { save: 'CON', halfOnSave: true, ...(unsaved ? { unsaved } : {}) },
      dc: 15,
      damage: { formula: '2d10', type: 'radiant' },
      targets,
      rollDamage: async () => ({ total: 11 }),
      rollSave: async () => ({ total: roll }),
      hurt: perPart(async (_id, amount) => ({ dealt: amount, defence: null, current: 20, max: 30 })),
      conditions: ['blinded'],
      inflict: async (_id, conds) => conds.map(condition => ({ condition, status: 'applied', atlasId: null, vitalsSynced: false })),
    })
  const FOE: SaveTarget = { id: 'a', label: 'Foe', saveMod: 0 }

  it('lands on a target that saved, and the save still halves the damage', async () => {
    const saved = await cast([FOE], 18)
    expect(saved.outcomes[0]).toMatchObject({ saved: true, dealt: 5, conditions: [{ condition: 'blinded' }] })
    expect((await cast([FOE], 18, false)).outcomes[0].conditions).toBeUndefined()
    expect((await cast([FOE], 4)).outcomes[0]).toMatchObject({ saved: false, dealt: 11, conditions: [{ condition: 'blinded' }] })
  })

  it('lands on a target whose save cannot be read, and says both', async () => {
    const unread: SaveTarget = { ...FOE, saveMod: null }
    expect(areaCastSummary('Storm', await cast([unread], 0))).toBe('Storm (11 radiant, DC 15 CON): Foe Blinded, no save modifier — resolve by hand.')
    expect(areaCastSummary('Storm', await cast([unread], 0, false))).toBe('Storm (11 radiant, DC 15 CON): Foe: no save modifier — resolve by hand.')
  })
})

describe('Evasion and cover in a cast (MYDND-409)', () => {
  const FIREBALL_SAVE = { save: 'DEX', halfOnSave: true } as const
  const cast = (area: Parameters<typeof resolveAreaCast>[0]['area'], target: Partial<SaveTarget>, rolled: number) =>
    resolveAreaCast({
      spell: 'Fireball',
      area,
      dc: 15,
      damage: { formula: '8d6', type: 'fire' },
      targets: [{ id: 'r', label: 'Rogue', saveMod: 0, ...target }],
      rollDamage: async () => ({ total: 27 }),
      rollSave: async () => ({ total: rolled }),
      hurt: async () => null,
    })

  it('takes nothing on a success and half on a failure', async () => {
    const saved = await cast(FIREBALL_SAVE, { evades: true }, 15)
    expect(saved.outcomes[0]).toMatchObject({ saved: true, dealt: 0, evaded: true })
    const failed = await cast(FIREBALL_SAVE, { evades: true }, 14)
    expect(failed.outcomes[0]).toMatchObject({ saved: false, dealt: 13, evaded: true })
    expect(areaCastSummary('Fireball', failed)).toContain('Rogue failed (14, Evasion) → 13 dmg')
  })

  it('does nothing where a success takes no damage anyway, or the save is another', async () => {
    const all = await cast({ save: 'DEX', halfOnSave: false }, { evades: true }, 14)
    expect(all.outcomes[0].dealt).toBe(27)
    expect(all.outcomes[0].evaded).toBeUndefined()
    expect((await cast({ save: 'CON', halfOnSave: true }, { evades: true }, 14)).outcomes[0].dealt).toBe(27)
  })

  it('names the cover a save was made with', async () => {
    const result = await cast(FIREBALL_SAVE, { saveMod: 2, cover: 'half' }, 16)
    expect(areaCastSummary('Fireball', result)).toContain('Rogue saved (16, Half Cover) → 13 dmg')
  })
})

describe('two kinds of damage in one cast (MYDND-441)', () => {
  const STRIKE = parseSpellArea(
    'Each creature in a 10-foot-radius, 40-foot-high Cylinder centered on a point within range makes a Dexterity saving throw, taking 5d6 Fire damage and 5d6 Radiant damage on a failed save or half as much damage on a successful one.',
  )!

  const strike = async (totals: Record<string, number | null>, save: number, target: Partial<SaveTarget> = {}, area: Parameters<typeof resolveAreaCast>[0]['area'] = STRIKE) => {
    const rolls: string[] = []
    const strikes: { amount: number; type: string | null }[][] = []
    const result = await resolveAreaCast({
      spell: 'Flame Strike',
      area,
      dc: 15,
      damage: { formula: '5d6', type: 'fire', extra: { formula: '6d6', type: 'radiant' } },
      targets: [{ id: 'a', label: 'Azer', saveMod: 1, ...target }],
      rollDamage: async (formula, label, type) => {
        rolls.push(`${label}: ${formula} ${type}`)
        const total = totals[type ?? '']
        return total === null ? null : { total }
      },
      rollSave: async () => ({ total: save }),
      hurt: async (_, dealt) => {
        strikes.push(...dealt.map(s => [...s.parts]))
        const parts = dealt.flatMap(s => s.parts).map(({ amount, type }) => (type === 'fire' ? { dealt: 0, defence: 'immune' as const } : { dealt: amount, defence: null }))
        return { parts, current: 20, max: 39 }
      },
    })
    return { rolls, strikes, result }
  }

  it('is two rolls and one strike, and each kind meets its own defence', async () => {
    const { rolls, strikes, result } = await strike({ fire: 17, radiant: 14 }, 9)
    expect(rolls).toEqual(['Flame Strike damage: 5d6 fire', 'Flame Strike extra damage: 6d6 radiant'])
    expect(strikes).toEqual([[{ amount: 17, type: 'fire' }, { amount: 14, type: 'radiant' }]])
    expect(result).toMatchObject({ damageRolled: 31, outcomes: [{ dealt: 14, defence: null, defended: 'immune to fire' }] })
    expect(areaCastSummary('Flame Strike', result)).toBe('Flame Strike (17 fire + 14 radiant, DC 15 DEX): Azer failed (9, immune to fire) → 20/39 HP.')
  })

  it.each([
    [15, 15, [8, 7]],
    [17, 14, [8, 7]],
    [14, 17, [7, 8]],
    [16, 14, [8, 7]],
  ])('halves the total once on a success: %i and %i', async (fire, radiant, halves) => {
    const { strikes } = await strike({ fire, radiant }, 18)
    expect(strikes[0].map(part => part.amount)).toEqual(halves)
    expect(halves[0] + halves[1]).toBe(Math.floor((fire + radiant) / 2))
  })

  it('halves both for Evasion, and deals neither on a success', async () => {
    expect((await strike({ fire: 16, radiant: 14 }, 9, { evades: true })).strikes).toEqual([[{ amount: 8, type: 'fire' }, { amount: 7, type: 'radiant' }]])
    expect((await strike({ fire: 16, radiant: 14 }, 18, { evades: true })).strikes).toEqual([])
  })

  it('lands both whole where the damage does not wait on the save, or there is none', async () => {
    const both = [[{ amount: 15, type: 'fire' }, { amount: 15, type: 'radiant' }]]
    expect((await strike({ fire: 15, radiant: 15 }, 18, {}, { ...STRIKE, damage: 'always' })).strikes).toEqual(both)
    expect((await strike({ fire: 15, radiant: 15 }, 18, {}, { save: null, halfOnSave: false })).strikes).toEqual(both)
  })

  it('goes on with the one kind that was rolled', async () => {
    const { strikes, result } = await strike({ fire: null, radiant: 14 }, 9)
    expect(strikes).toEqual([[{ amount: 14, type: 'radiant' }]])
    expect(areaCastSummary('Flame Strike', result)).toContain('(14 radiant, DC 15 DEX)')
  })
})

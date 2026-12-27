import { describe, expect, it } from 'vitest'

import {
  acFrom,
  acFromStatblock,
  attackCount,
  criticalFormula,
  fireShots,
  perPart,
  verdict,
  VOLLEY_STAGGER_MS,
  volleySummary,
  type Shot,
  type Strike,
} from './attack'
import { missPoint } from './beam'

/** A fence's backticks, spelled out so a note can be written inline. */
const BT = '```'

describe('how many attacks a cast makes', () => {
  it.each([
    [1, 1],
    [4, 1],
    [5, 2],
    [10, 2],
    [11, 3],
    [16, 3],
    [17, 4],
    [20, 4],
  ])('Eldritch Blast at character level %i is %i', (level, beams) => {
    expect(attackCount('Eldritch Blast', 0, level)).toBe(beams)
  })

  it('counts Scorching Ray by the slot, not the character', () => {
    expect(attackCount('Scorching Ray', 2, 20)).toBe(3)
    expect(attackCount('Scorching Ray', 3, 1)).toBe(4)
    expect(attackCount('Scorching Ray', 5, 1)).toBe(6)
  })

  it('gives the other attack spells one', () => {
    for (const spell of ['Fire Bolt', 'Ray of Frost', 'Guiding Bolt', 'Witch Bolt']) {
      expect(attackCount(spell, 1, 20)).toBe(1)
    }
  })

  // Magic Missile never rolls to hit; the others are saving throws, two of them since 2024.
  it('gives none to a spell that does not roll to hit', () => {
    for (const spell of ['Magic Missile', 'Disintegrate', 'Chain Lightning', 'Fireball', 'Inflict Wounds', 'Ray of Enfeeblement']) {
      expect(attackCount(spell, 6, 20)).toBeNull()
    }
  })
})

describe('reading an AC', () => {
  it('takes a number, however the frontmatter spells it', () => {
    expect(acFrom(17)).toBe(17)
    expect(acFrom('17')).toBe(17)
  })

  // Real spellings from the bestiary: reading the 13 would be the wrong AC.
  it('refuses a formula rather than read its first number', () => {
    expect(acFrom("13 + the spell's level")).toBeNull()
    expect(acFrom('10 + Dex')).toBeNull()
  })

  // Atlas' SRD statblocks keep their AC only in the fence (MYDND-328).
  it('reads a statblock fence, with or without its armour', () => {
    const note = (ac: string) => ['---', 'size: Large', '---', '', BT + 'statblock', 'name: Aboleth', ac, 'hp: 150', BT].join('\n')
    expect(acFromStatblock(note('ac: 17'))).toBe(17)
    expect(acFromStatblock(note('ac: "15 (natural armor)"'))).toBe(15)
    expect(acFromStatblock(note('ac: 15 (natural armor)'))).toBe(15)
    expect(acFromStatblock(note(`ac: "13 + the spell's level"`))).toBeNull()
    expect(acFromStatblock(['---', 'ac: 17', '---', 'No statblock here.'].join('\n'))).toBeNull()
  })

  it('has none for nothing', () => {
    expect(acFrom(undefined)).toBeNull()
    expect(acFrom('')).toBeNull()
    expect(acFrom(Number.NaN)).toBeNull()
  })
})

describe('a verdict', () => {
  it('holds the total against the AC, and meeting it hits', () => {
    expect(verdict(10, 21, 21)).toBe('hit')
    expect(verdict(10, 20, 21)).toBe('miss')
  })

  it('always hits on a natural 20, however high the AC', () => {
    expect(verdict(20, 21, 30)).toBe('critical')
  })

  it('always misses on a natural 1, however high the total', () => {
    expect(verdict(1, 12, 5)).toBe('miss')
  })

  it('cannot say without an AC, except for a natural die', () => {
    expect(verdict(10, 21, null)).toBe('unjudged')
    expect(verdict(20, 31, null)).toBe('critical')
    expect(verdict(1, 12, null)).toBe('miss')
  })
})

describe('a critical', () => {
  it('doubles the dice and not the bonus', () => {
    expect(criticalFormula('1d10')).toBe('2d10')
    expect(criticalFormula('2d6+3')).toBe('4d6+3')
    expect(criticalFormula('10d6+40')).toBe('20d6+40')
  })

  it('doubles every die in a mixed roll', () => {
    expect(criticalFormula('3d8+2d6')).toBe('6d8+4d6')
  })
})

// MYDND-438: Heavy Armor Master is about an attack's hit, so a strike says it is one.
describe('a hit a character reduces', () => {
  it('reaches it as an attack, and the summary says what came off', async () => {
    const seen: (readonly Strike[])[] = []
    const volley = await fireShots({
      spell: 'Longsword',
      shots: [{ id: 'b', label: 'Brunhild', ac: 10 }],
      damage: [{ formula: '1d8+3', type: 'slashing' }],
      attack: () => Promise.resolve({ total: 20, modifier: 5 }),
      rollDamage: () => Promise.resolve({ total: 10 }),
      play: () => undefined,
      hurt: (_, strikes) => {
        seen.push(strikes)
        return Promise.resolve({ parts: [{ dealt: 7, defence: null, reduced: 3 }], current: 33, max: 40 })
      },
    })
    expect(seen).toEqual([[{ parts: [{ amount: 10, type: 'slashing' }], critical: false, attack: true }]])
    expect(volleySummary('Longsword', volley)).toBe('Longsword: hit, 7 damage. Damage to Brunhild reduced by 3. Brunhild 33 of 40 HP')
  })
})

describe('firing a cast', () => {
  const ARCHMAGE: Shot = { id: 'a', label: 'Archmage', ac: 17 }

  /** Faces as the dice would give them, at +11, and a record of what happened in order. */
  function run(faces: number[], shots: Shot[], damageFormula: string | null = '1d10') {
    const steps: string[] = []
    const left = [...faces]
    return {
      steps,
      volley: fireShots({
        spell: 'Eldritch Blast',
        shots,
        damage: damageFormula ? [{ formula: damageFormula, type: null }] : [],
        attack: label => {
          const face = left.shift() ?? 10
          steps.push(`attack ${label}`)
          return Promise.resolve({ total: face + 11, modifier: 11 })
        },
        rollDamage: (formula, label) => {
          steps.push(`damage ${formula} ${label}`)
          return Promise.resolve({ total: 6 })
        },
        play: (id, miss) => void steps.push(`${miss ? 'wide of' : 'hit'} ${id}`),
        hurt: perPart((_, amount) => Promise.resolve({ dealt: amount, defence: null, current: 170 - amount, max: 170 })),
      }),
    }
  }

  // The bridge reads an AC from the note's text, so it can arrive late (MYDND-328).
  it('judges against an AC that is still being read', async () => {
    const { volley } = run([10, 2], [{ ...ARCHMAGE, ac: Promise.resolve(17) }, { ...ARCHMAGE, ac: Promise.resolve(17) }])
    expect(await volley).toMatchObject({ hits: 1, misses: 1, unjudged: 0 })
  })

  it('rolls damage only for a hit, in order, beam by beam', async () => {
    const { steps, volley } = run([10, 2], [ARCHMAGE, ARCHMAGE])
    expect(await volley).toMatchObject({ shots: 2, hits: 1, misses: 1, damage: 6 })
    expect(steps).toEqual([
      'attack Eldritch Blast 1 of 2 at Archmage',
      'hit a',
      'damage 1d10 Eldritch Blast damage',
      'attack Eldritch Blast 2 of 2 at Archmage',
      'wide of a',
    ])
  })

  it('waits for one roll before the next, so the dice stay readable', async () => {
    let inFlight = 0
    let most = 0
    const slow = () => {
      inFlight += 1
      most = Math.max(most, inFlight)
      return new Promise<{ total: number; modifier: number }>(resolve => {
        setTimeout(() => {
          inFlight -= 1
          resolve({ total: 21, modifier: 11 })
        }, 1)
      })
    }
    await fireShots({
      spell: 'Eldritch Blast',
      shots: [ARCHMAGE, ARCHMAGE, ARCHMAGE, ARCHMAGE],
      damage: [{ formula: '1d10', type: null }],
      attack: slow,
      rollDamage: slow,
      play: () => {},
      hurt: perPart(() => Promise.resolve(null)),
    })
    expect(most).toBe(1)
  })

  it('doubles the dice on a critical', async () => {
    const { steps, volley } = run([20], [ARCHMAGE])
    expect(await volley).toMatchObject({ hits: 1, criticals: 1 })
    expect(steps).toContain('damage 2d10 Eldritch Blast critical damage')
  })

  // MYDND-179: Repelling Blast. A push is the last thing a hit does, so the next
  // beam starts from where the target landed.
  describe('with a push on a hit', () => {
    const GOBLIN: Shot = { id: 'g', label: 'Goblin', ac: 12 }
    const fire = (faces: number[], shots: Shot[], ac = {}) => {
      const pushed: string[] = []
      const order: string[] = []
      const left = [...faces]
      const volley = fireShots({
        spell: 'Eldritch Blast',
        shots: shots.map(s => ({ ...s, ...ac })),
        damage: [{ formula: '1d10', type: null }],
        attack: () => {
          const face = left.shift() ?? 10
          return Promise.resolve({ total: face + 5, modifier: 5 })
        },
        rollDamage: () => Promise.resolve({ total: 6 }),
        play: () => {},
        hurt: perPart(() => {
          order.push('hurt')
          return Promise.resolve(null)
        }),
        push: id => {
          order.push('push')
          pushed.push(id)
          return { feet: 10, stop: null }
        },
      })
      return { pushed, order, volley }
    }

    it('pushes on a hit, after the damage', async () => {
      const { pushed, order, volley } = fire([15], [GOBLIN])
      expect((await volley).pushes).toEqual({ Goblin: { feet: 10, stop: null } })
      expect(pushed).toEqual(['g'])
      expect(order).toEqual(['hurt', 'push'])
    })

    it('pushes on a critical', async () => {
      const { pushed, volley } = fire([20], [GOBLIN])
      await volley
      expect(pushed).toEqual(['g'])
    })

    it('leaves a miss where it stands', async () => {
      const { pushed, volley } = fire([2], [GOBLIN])
      expect((await volley).pushes).toEqual({})
      expect(pushed).toEqual([])
    })

    // The GM decides an unjudged attack, so no token moves on it, as no hit points do.
    it('moves nothing on an attack with no AC to judge', async () => {
      const { pushed, volley } = fire([15], [GOBLIN], { ac: null })
      expect((await volley).unjudged).toBe(1)
      expect(pushed).toEqual([])
    })

    it('adds two hits on one target together', async () => {
      const { pushed, volley } = fire([15, 15], [GOBLIN, GOBLIN])
      expect((await volley).pushes).toEqual({ Goblin: { feet: 20, stop: null } })
      expect(pushed).toEqual(['g', 'g'])
    })

    it('says so at the end', async () => {
      const { volley } = fire([15], [GOBLIN])
      expect(volleySummary('Eldritch Blast', await volley)).toContain('Goblin pushed 10 ft')
    })

    it('reports nothing for a token that could not be moved', async () => {
      const volley = await fireShots({
        spell: 'Eldritch Blast',
        shots: [GOBLIN],
        damage: [],
        attack: () => Promise.resolve({ total: 20, modifier: 5 }),
        rollDamage: () => Promise.resolve(null),
        play: () => {},
        hurt: perPart(() => Promise.resolve(null)),
        push: () => null,
      })
      expect(volley.pushes).toEqual({})
    })
  })

  // Found on a recording of a real cast: the art winds up for over a second, so
  // the token jumped clear and the bolt struck the empty square behind it.
  // Since MYDND-329 multi-beam volleys overlap their clips and hold every
  // tracked write (HP, pushes, conditions) until the last effect clears.
  describe('while the bolt is in the air', () => {
    const GOBLIN: Shot = { id: 'g', label: 'Goblin', ac: 12 }

    function flight(faces: number[], shots: Shot[], { holdMisses = false } = {}) {
      const steps: string[] = []
      const arrivals: (() => void)[] = []
      const left = [...faces]
      const volley = fireShots({
        spell: 'Eldritch Blast',
        shots,
        damage: [{ formula: '1d10', type: null }],
        attack: () => {
          steps.push('attack')
          const face = left.shift() ?? 15
          return Promise.resolve({ total: face + 5, modifier: 5 })
        },
        rollDamage: () => {
          steps.push('damage')
          return Promise.resolve({ total: 6 })
        },
        play: (_, miss) => {
          steps.push(miss ? 'wide' : 'beam')
          return miss && !holdMisses ? undefined : new Promise<void>(arrived => arrivals.push(arrived))
        },
        hurt: perPart(() => {
          steps.push('hurt')
          return Promise.resolve(null)
        }),
        push: () => {
          steps.push('push')
          return { feet: 10, stop: null }
        },
      })
      return { steps, arrivals, volley }
    }
    /** As `flight`, with each clip's settlement chosen by the test. */
    function flightWith(faces: number[], shots: Shot[], settle: (miss: boolean) => Promise<void>) {
      const steps: string[] = []
      const left = [...faces]
      const volley = fireShots({
        spell: 'Eldritch Blast',
        shots,
        damage: [{ formula: '1d10', type: null }],
        attack: () => {
          steps.push('attack')
          return Promise.resolve({ total: (left.shift() ?? 15) + 5, modifier: 5 })
        },
        rollDamage: () => {
          steps.push('damage')
          return Promise.resolve({ total: 6 })
        },
        play: (_, miss) => {
          steps.push(miss ? 'wide' : 'beam')
          return settle(miss)
        },
        hurt: perPart(() => {
          steps.push('hurt')
          return Promise.resolve(null)
        }),
        push: () => {
          steps.push('push')
          return { feet: 10, stop: null }
        },
      })
      return { steps, volley }
    }
    const tick = () => new Promise(resolve => setTimeout(resolve, 0))

    it('rolls the damage, and touches nothing until it lands', async () => {
      const { steps, arrivals, volley } = flight([15], [GOBLIN])
      await tick()
      expect(steps).toEqual(['attack', 'beam', 'damage'])

      arrivals[0]()
      await volley
      expect(steps).toEqual(['attack', 'beam', 'damage', 'hurt', 'push'])
    })

    it('overlaps multi-beam clips and waits for the last one before any tracked write (MYDND-329)', async () => {
      const { steps, arrivals, volley } = flight([15, 15], [GOBLIN, GOBLIN])
      await tick()
      expect(steps).toEqual(['attack', 'beam', 'damage', 'attack', 'beam', 'damage'])
      expect(arrivals).toHaveLength(2)

      // First clip clears while second is still playing: still no tracked writes.
      arrivals[0]()
      await tick()
      expect(steps).toEqual(['attack', 'beam', 'damage', 'attack', 'beam', 'damage'])

      // Last clip clears: HP for both hits, then pushes in shot order.
      arrivals[1]()
      await volley
      expect(steps).toEqual(['attack', 'beam', 'damage', 'attack', 'beam', 'damage', 'hurt', 'hurt', 'push', 'push'])
    })

    // A miss still spawns a clip token on Atlas; a later hit must wait for it
    // too, or the hit's tracked write snapshots the miss clip into undo history.
    it('waits for an earlier miss clip before writing a later hit (MYDND-329)', async () => {
      const { steps, arrivals, volley } = flight([2, 15], [GOBLIN, GOBLIN], { holdMisses: true })
      await tick()
      expect(steps).toEqual(['attack', 'wide', 'attack', 'beam', 'damage'])
      expect(arrivals).toHaveLength(2)

      // Hit clip clears first, miss clip still on the map: still no tracked writes.
      arrivals[1]()
      await tick()
      expect(steps).toEqual(['attack', 'wide', 'attack', 'beam', 'damage'])

      arrivals[0]()
      await volley
      expect(steps).toEqual(['attack', 'wide', 'attack', 'beam', 'damage', 'hurt', 'push'])
    })

    it('does not wait on an all-miss volley even when miss clips are still playing', async () => {
      const { steps, volley } = flight([2, 2], [GOBLIN, GOBLIN], { holdMisses: true })
      await volley
      expect(steps).toEqual(['attack', 'wide', 'attack', 'wide'])
    })

    // The clip is decoration: one that fails has still left the map, so the
    // volley waits for it to settle, not to succeed (MYDND-329 review).
    it('still writes a later hit when an earlier miss clip fails to play', async () => {
      const { steps, volley } = flightWith([2, 15], [GOBLIN, GOBLIN], miss =>
        miss ? Promise.reject(new Error('clip refused')) : Promise.resolve(),
      )
      expect(await volley).toMatchObject({ hits: 1, misses: 1 })
      expect(steps).toEqual(['attack', 'wide', 'attack', 'beam', 'damage', 'hurt', 'push'])
    })

    it('leaves no rejection unhandled when an all-miss volley returns before its failed clips', async () => {
      const unhandled: unknown[] = []
      const listen = (reason: unknown) => void unhandled.push(reason)
      process.on('unhandledRejection', listen)
      try {
        const { volley } = flightWith([2, 2], [GOBLIN, GOBLIN], () => Promise.reject(new Error('clip refused')))
        await volley
        await tick()
        await tick()
      } finally {
        process.off('unhandledRejection', listen)
      }
      expect(unhandled).toEqual([])
    })

    it('waits for an accepted reaction ring to clear before later hits write (MYDND-329)', async () => {
      const steps: string[] = []
      const arrivals: (() => void)[] = []
      let resolveRing!: () => void
      const faces = [10, 20] // 10+5=15 hits AC 12 (Shield -> 17), 20 crits
      const volley = fireShots({
        spell: 'Eldritch Blast',
        shots: [GOBLIN, GOBLIN],
        damage: [{ formula: '1d10', type: null }],
        attack: () => {
          steps.push('attack')
          return Promise.resolve({ total: (faces.shift() ?? 10) + 5, modifier: 5 })
        },
        rollDamage: () => {
          steps.push('damage')
          return Promise.resolve({ total: 10 })
        },
        play: (_, miss) => {
          steps.push(miss ? 'wide' : 'beam')
          return new Promise<void>(arrived => arrivals.push(arrived))
        },
        hurt: perPart(() => {
          steps.push('hurt')
          return Promise.resolve(null)
        }),
        push: () => {
          steps.push('push')
          return { feet: 10, stop: null }
        },
        react: () =>
          Promise.resolve({
            accepted: true,
            name: 'Shield',
            bonus: 5,
            untilNextTurn: true,
            settled: new Promise<void>(r => {
              resolveRing = r
            }),
          }),
      })
      await tick()
      expect(arrivals).toHaveLength(2)
      arrivals[0]()
      arrivals[1]()
      await tick()
      // Both beams gone, Shield circle still on the map: still no tracked writes.
      expect(steps).not.toContain('hurt')

      resolveRing()
      await volley
      expect(steps).toEqual(['attack', 'wide', 'attack', 'beam', 'damage', 'hurt', 'push'])
    })

    it('pauses the shot queue on a mid-volley reaction prompt while earlier beams stay in flight (MYDND-329)', async () => {
      const steps: string[] = []
      const arrivals: (() => void)[] = []
      let answerReaction!: (accepted: boolean) => void
      const rolls = [
        { total: 24, modifier: 7 }, // beam 1: hits Archmage (AC 17) outside +5 margin
        { total: 19, modifier: 7 }, // beam 2: inside Shield margin -> pauses
        { total: 21, modifier: 7 }, // beam 3: misses boosted AC 22
      ]
      const volley = fireShots({
        spell: 'Eldritch Blast',
        shots: [ARCHMAGE, ARCHMAGE, ARCHMAGE],
        damage: [{ formula: '1d10', type: 'force' }],
        attack: label => {
          steps.push(`attack:${label}`)
          return Promise.resolve(rolls.shift() ?? { total: 10, modifier: 7 })
        },
        rollDamage: () => {
          steps.push('damage')
          return Promise.resolve({ total: 7 })
        },
        play: (_, miss) => {
          steps.push(miss ? 'wide' : 'beam')
          return new Promise<void>(arrived => arrivals.push(arrived))
        },
        hurt: perPart(() => {
          steps.push('hurt')
          return Promise.resolve({ dealt: 7, defence: null, current: 163, max: 170 })
        }),
        react: hit => {
          if (hit.total >= hit.ac + 5) return Promise.resolve(null)
          steps.push('prompt')
          return new Promise(resolve => {
            answerReaction = accepted =>
              resolve({ accepted, name: 'Shield', bonus: 5, untilNextTurn: true })
          })
        },
      })
      await tick()
      // Beam 1 is already in flight; beam 2 paused at the Shield prompt; beam 3 has NOT rolled yet.
      expect(arrivals).toHaveLength(1)
      expect(steps).toEqual([
        'attack:Eldritch Blast 1 of 3 at Archmage',
        'beam',
        'damage',
        'attack:Eldritch Blast 2 of 3 at Archmage',
        'prompt',
      ])

      answerReaction(true)
      await tick()
      expect(arrivals).toHaveLength(3)
      for (const done of arrivals) done()
      const result = await volley
      expect(result).toMatchObject({ hits: 1, misses: 2, damage: 7, blocked: ['Archmage blocked with Shield'] })
      expect(steps.filter(s => s === 'hurt')).toHaveLength(1)
    })

    it('staggers consecutive beams by at least staggerMs without double-waiting when rolls already took longer (MYDND-329)', async () => {
      let clock = 0
      const waited: number[] = []
      const launchedAt: number[] = []
      await fireShots({
        spell: 'Eldritch Blast',
        shots: [GOBLIN, GOBLIN, GOBLIN, GOBLIN],
        damage: [{ formula: '1d10', type: null }],
        attack: () => Promise.resolve({ total: 20, modifier: 5 }),
        rollDamage: () => Promise.resolve({ total: 6 }),
        play: () => {
          launchedAt.push(clock)
        },
        hurt: perPart(() => Promise.resolve(null)),
        staggerMs: VOLLEY_STAGGER_MS,
        now: () => clock,
        wait: ms => {
          waited.push(ms)
          clock += ms
          return Promise.resolve()
        },
      })
      expect(waited).toEqual([400, 400, 400])
      expect(launchedAt).toEqual([0, 400, 800, 1200])

      // When Atlas dice reveal waits already space beams >= staggerMs apart, no extra sleep runs.
      clock = 0
      const slowWaited: number[] = []
      const slowLaunched: number[] = []
      await fireShots({
        spell: 'Eldritch Blast',
        shots: [GOBLIN, GOBLIN, GOBLIN],
        damage: [{ formula: '1d10', type: null }],
        attack: () => {
          clock += 400
          return Promise.resolve({ total: 20, modifier: 5 })
        },
        rollDamage: () => {
          clock += 400
          return Promise.resolve({ total: 6 })
        },
        play: () => {
          slowLaunched.push(clock)
        },
        hurt: perPart(() => Promise.resolve(null)),
        staggerMs: VOLLEY_STAGGER_MS,
        now: () => clock,
        wait: ms => {
          slowWaited.push(ms)
          clock += ms
          return Promise.resolve()
        },
      })
      expect(slowWaited).toEqual([])
      expect(slowLaunched).toEqual([400, 1200, 2000])
    })

    it('batches on-hit conditions once per target after HP and pushes (MYDND-329)', async () => {
      const order: string[] = []
      const inflicted: [string, readonly string[]][] = []
      const volley = await fireShots({
        spell: 'Eldritch Blast',
        shots: [GOBLIN, GOBLIN],
        damage: [{ formula: '1d10', type: null }],
        attack: () => Promise.resolve({ total: 20, modifier: 5 }),
        rollDamage: () => Promise.resolve({ total: 5 }),
        play: () => {},
        hurt: perPart(() => {
          order.push('hurt')
          return Promise.resolve({ dealt: 5, defence: null, current: 2, max: 12 })
        }),
        push: () => {
          order.push('push')
          return { feet: 10, stop: null }
        },
        condition: { conditions: ['poisoned'], save: null },
        inflict: (id, conds) => {
          order.push('inflict')
          inflicted.push([id, conds])
          return Promise.resolve([{ condition: 'poisoned', status: 'applied', atlasId: 'dnd5e-poisoned', vitalsSynced: true }])
        },
      })
      expect(order).toEqual(['hurt', 'hurt', 'push', 'push', 'inflict'])
      expect(inflicted).toEqual([['g', ['poisoned']]])
      expect(volley.conditions).toEqual({
        Goblin: [{ condition: 'poisoned', status: 'applied', atlasId: 'dnd5e-poisoned', vitalsSynced: true }],
      })
    })
  })

  it('lands a condition that needs a critical on the critical alone (MYDND-479)', async () => {
    const inflicted: string[] = []
    const goblin = { id: 'g', label: 'Goblin', ac: 15 }
    const faces = [20, 15]
    await fireShots({
      spell: 'Shards',
      shots: [goblin, { ...goblin, id: 'h', label: 'Hob' }],
      damage: [],
      attack: () => Promise.resolve({ total: (faces.shift() ?? 0) + 5, modifier: 5 }),
      rollDamage: () => Promise.resolve(null),
      play: () => {},
      hurt: () => Promise.resolve(null),
      condition: { conditions: ['restrained'], onCritical: true },
      inflict: id => {
        inflicted.push(id)
        return Promise.resolve([])
      },
    })
    expect(inflicted).toEqual(['g'])
  })

  it('judges each beam against its own target', async () => {
    const { steps, volley } = run(
      [8, 8],
      [
        { id: 'weak', label: 'Goblin', ac: 12 },
        { id: 'tough', label: 'Dragon', ac: 22 },
      ],
    )
    expect(await volley).toMatchObject({ hits: 1, misses: 1 })
    expect(steps).toContain('hit weak')
    expect(steps).toContain('wide of tough')
  })

  it('rolls damage it cannot judge, and counts it apart', async () => {
    const { volley } = run([10], [{ id: 'x', label: 'Unnamed token', ac: null }])
    expect(await volley).toMatchObject({ hits: 0, unjudged: 1, damage: 6 })
  })

  it('still attacks a spell with no dice on its note', async () => {
    const { steps, volley } = run([10], [ARCHMAGE], null)
    expect(await volley).toMatchObject({ hits: 1, damage: 0 })
    expect(steps.some(s => s.startsWith('damage'))).toBe(false)
  })

  it('skips an attack nothing rolled, with no beam', async () => {
    const played: string[] = []
    const volley = await fireShots({
      spell: 'Eldritch Blast',
      shots: [ARCHMAGE],
      damage: [{ formula: '1d10', type: null }],
      attack: () => Promise.resolve(null),
      rollDamage: () => Promise.resolve(null),
      play: id => void played.push(id),
      hurt: perPart(() => Promise.resolve(null)),
    })
    expect(played).toEqual([])
    expect(volley).toMatchObject({ hits: 0, misses: 0 })
  })
})

describe('the line a cast ends on', () => {
  const volley = { shots: 4, hits: 3, criticals: 1, misses: 1, unjudged: 0, damage: 19, wounds: {}, defended: [], pushes: {} }

  it('adds up the volley', () => {
    expect(volleySummary('Eldritch Blast', volley)).toBe('Eldritch Blast: 3 of 4 hit, critical, 19 damage')
  })

  it('reads a single attack plainly', () => {
    expect(volleySummary('Fire Bolt', { ...volley, shots: 1, hits: 1, criticals: 0, misses: 0, damage: 7 })).toBe('Fire Bolt: hit, 7 damage')
    expect(volleySummary('Fire Bolt', { ...volley, shots: 1, hits: 0, criticals: 0, misses: 1, damage: 0 })).toBe('Fire Bolt: missed')
  })

  it('says when it could not judge', () => {
    const line = volleySummary('Fire Bolt', { ...volley, shots: 1, hits: 0, criticals: 0, misses: 0, unjudged: 1, damage: 7 })
    expect(line).toBe('Fire Bolt: rolled, 7 damage. No AC for that target, so check against the rolls and apply it by hand')
  })
})

describe('a miss', () => {
  it('goes clear of the token, to either side', () => {
    const from = { x: 0, y: 0 }
    const to = { x: 840, y: 0 }
    expect(missPoint(from, to, 70, 1)).toEqual({ x: 840, y: 105 })
    expect(missPoint(from, to, 70, -1)).toEqual({ x: 840, y: -105 })
  })

  it('stays where it is for two tokens on one spot', () => {
    expect(missPoint({ x: 5, y: 5 }, { x: 5, y: 5 }, 70, 1)).toEqual({ x: 5, y: 5 })
  })
})

describe('a weapon at a token (MYDND-319)', () => {
  const ORC: Shot = { id: 'o', label: 'Orc', ac: 13 }

  it("crits on the sheet's lowered face, and still doubles only the dice", async () => {
    const rolled: string[] = []
    const volley = await fireShots({
      spell: 'Longsword',
      shots: [ORC],
      damage: [{ formula: '1d8+3', type: 'slashing' }],
      critFrom: 19,
      attack: () => Promise.resolve({ total: 19 + 5, modifier: 5 }),
      rollDamage: formula => {
        rolled.push(formula)
        return Promise.resolve({ total: 9 })
      },
      play: () => {},
      hurt: perPart(() => Promise.resolve(null)),
    })
    expect(volley.criticals).toBe(1)
    expect(rolled).toEqual(['2d8+3'])
    expect(verdict(18, 23, 13, 19)).toBe('hit')
    expect(verdict(19, 6, 30, 19)).toBe('critical')
  })

  // A Flame Tongue's fire is resisted where its slashing is not.
  it('rolls each damage part and hurts with each part its own type', async () => {
    const hurt: [number, string | null][] = []
    const labels: string[] = []
    const volley = await fireShots({
      spell: 'Flame Tongue',
      shots: [ORC],
      damage: [
        { formula: '1d8+3', type: 'slashing' },
        { formula: '2d6', type: 'fire' },
      ],
      attack: () => Promise.resolve({ total: 15, modifier: 5 }),
      rollDamage: (formula, label) => {
        labels.push(label)
        return Promise.resolve({ total: formula === '2d6' ? 7 : 8 })
      },
      play: () => {},
      hurt: perPart((_, amount, type) => {
        hurt.push([amount, type])
        return Promise.resolve({ dealt: type === 'fire' ? 3 : amount, defence: type === 'fire' ? 'resistant' : null, current: 4, max: 15 })
      }),
    })
    expect(labels).toEqual(['Flame Tongue damage', 'Flame Tongue extra damage'])
    expect(hurt).toEqual([
      [8, 'slashing'],
      [7, 'fire'],
    ])
    expect(volley.damage).toBe(11)
    expect(volleySummary('Flame Tongue', volley)).toBe('Flame Tongue: hit, 11 damage. Orc is resistant. Orc 4 of 15 HP')
  })

  it('says a pull is a pull', async () => {
    const volley = await fireShots({
      spell: 'Thorn Whip',
      shots: [ORC],
      damage: [],
      attack: () => Promise.resolve({ total: 15, modifier: 5 }),
      rollDamage: () => Promise.resolve(null),
      play: () => {},
      hurt: perPart(() => Promise.resolve(null)),
      push: () => ({ feet: 10, stop: null }),
      pull: true,
    })
    expect(volleySummary('Thorn Whip', volley)).toBe('Thorn Whip: hit. Orc pulled 10 ft')
  })

  it('makes the single-attack spells a player is likely to give an effect roll to hit', () => {
    expect(attackCount('Chill Touch', 0, 1)).toBe(1)
    expect(attackCount('Thorn Whip', 0, 1)).toBe(1)
    expect(attackCount('Fireball', 3, 5)).toBeNull()
  })
})

describe('reaction-AC prompt before damage (MYDND-324)', () => {
  const ARCHMAGE: Shot = { id: 'a', label: 'Archmage', ac: 17 }
  const KNIGHT: Shot = { id: 'k', label: 'Knight', ac: 18 }

  it('accepted Shield turns a hit into a miss, deflects the bolt, and skips damage, HP, push and conditions', async () => {
    const events: string[] = []
    const volley = await fireShots({
      spell: 'Eldritch Blast',
      shots: [ARCHMAGE],
      damage: [{ formula: '1d10', type: 'force' }],
      attackKind: 'ranged',
      attack: () => Promise.resolve({ total: 19, modifier: 7 }),
      rollDamage: () => {
        events.push('damage')
        return Promise.resolve({ total: 8 })
      },
      play: (_, miss) => {
        events.push(miss ? 'play:miss' : 'play:hit')
      },
      hurt: perPart(() => {
        events.push('hurt')
        return Promise.resolve({ dealt: 8, defence: null, current: 162, max: 170 })
      }),
      push: () => {
        events.push('push')
        return { feet: 10, stop: null }
      },
      condition: { conditions: ['poisoned'], save: null },
      inflict: () => {
        events.push('inflict')
        return Promise.resolve([])
      },
      react: hit => {
        events.push(`react:${hit.total}:${hit.ac}:${hit.attackKind}`)
        return Promise.resolve({ accepted: true, name: 'Shield', bonus: 5, untilNextTurn: true })
      },
    })
    expect(events).toEqual(['react:19:17:ranged', 'play:miss'])
    expect(volley.hits).toBe(0)
    expect(volley.misses).toBe(1)
    expect(volley.damage).toBe(0)
    expect(volley.blocked).toEqual(['Archmage blocked with Shield'])
    expect(volleySummary('Eldritch Blast', volley)).toBe('Eldritch Blast: missed. Archmage blocked with Shield')
  })

  it('declined reaction proceeds with normal hit bolt, damage, HP and push', async () => {
    const events: string[] = []
    const volley = await fireShots({
      spell: 'Fire Bolt',
      shots: [ARCHMAGE],
      damage: [{ formula: '1d10', type: 'fire' }],
      attack: () => Promise.resolve({ total: 19, modifier: 7 }),
      rollDamage: () => {
        events.push('damage')
        return Promise.resolve({ total: 9 })
      },
      play: (_, miss) => {
        events.push(miss ? 'play:miss' : 'play:hit')
      },
      hurt: perPart(() => {
        events.push('hurt')
        return Promise.resolve({ dealt: 9, defence: null, current: 161, max: 170 })
      }),
      push: () => {
        events.push('push')
        return { feet: 10, stop: null }
      },
      react: () => {
        events.push('react')
        return Promise.resolve({ accepted: false, name: 'Shield', bonus: 5, untilNextTurn: true })
      },
    })
    expect(events).toEqual(['react', 'play:hit', 'damage', 'hurt', 'push'])
    expect(volley.hits).toBe(1)
    expect(volley.damage).toBe(9)
    expect(volley.blocked).toBeUndefined()
  })

  it('never prompts on a critical hit or an unjudged target with no AC', async () => {
    let prompts = 0
    const react = () => {
      prompts += 1
      return Promise.resolve({ accepted: true, name: 'Shield', bonus: 5, untilNextTurn: true })
    }
    const crit = await fireShots({
      spell: 'Longsword',
      shots: [{ id: 'a', label: 'Archmage', ac: 25 }],
      damage: [{ formula: '1d8', type: 'slashing' }],
      attack: () => Promise.resolve({ total: 26, modifier: 6 }), // natural 20
      rollDamage: () => Promise.resolve({ total: 10 }),
      play: () => {},
      hurt: perPart(() => Promise.resolve({ dealt: 10, defence: null, current: 160, max: 170 })),
      react,
    })
    const unjudged = await fireShots({
      spell: 'Longsword',
      shots: [{ id: 'u', label: 'Mystery', ac: null }],
      damage: [{ formula: '1d8', type: 'slashing' }],
      attack: () => Promise.resolve({ total: 15, modifier: 5 }),
      rollDamage: () => Promise.resolve({ total: 6 }),
      play: () => {},
      hurt: perPart(() => Promise.resolve(null)),
      react,
    })
    expect(prompts).toBe(0)
    expect(crit.criticals).toBe(1)
    expect(unjudged.unjudged).toBe(1)
  })

  it('carries untilNextTurn Shield +5 AC across remaining beams of a volley without re-prompting', async () => {
    const rolls = [
      { total: 19, modifier: 7 }, // hits 17, blocked by Shield (+5 -> 22)
      { total: 21, modifier: 7 }, // misses boosted AC 22 without re-prompting
      { total: 22, modifier: 7 }, // hits boosted AC 22 without re-prompting
    ]
    let i = 0
    let prompts = 0
    const volley = await fireShots({
      spell: 'Eldritch Blast',
      shots: [ARCHMAGE, ARCHMAGE, ARCHMAGE],
      damage: [{ formula: '1d10', type: 'force' }],
      attack: () => Promise.resolve(rolls[i++]),
      rollDamage: () => Promise.resolve({ total: 7 }),
      play: () => {},
      hurt: perPart(() => Promise.resolve({ dealt: 7, defence: null, current: 163, max: 170 })),
      react: () => {
        prompts += 1
        return Promise.resolve({ accepted: true, name: 'Shield', bonus: 5, untilNextTurn: true })
      },
    })
    expect(prompts).toBe(1)
    expect(volley.hits).toBe(1)
    expect(volley.misses).toBe(2)
    expect(volley.damage).toBe(7)
    expect(volleySummary('Eldritch Blast', volley)).toBe(
      'Eldritch Blast: 1 of 3 hit, 7 damage. Archmage blocked with Shield. Archmage 163 of 170 HP',
    )
  })

  it('does not carry single-attack Parry onto later shots, and does not re-prompt the same target', async () => {
    const rolls = [
      { total: 19, modifier: 7 }, // hits 18, blocked by Parry (+2 single attack)
      { total: 19, modifier: 7 }, // Knight AC is still 18 and reaction spent -> hits without re-prompting
    ]
    let i = 0
    let prompts = 0
    const volley = await fireShots({
      spell: 'Scorching Ray',
      shots: [KNIGHT, KNIGHT],
      damage: [{ formula: '2d6', type: 'fire' }],
      attack: () => Promise.resolve(rolls[i++]),
      rollDamage: () => Promise.resolve({ total: 8 }),
      play: () => {},
      hurt: perPart(() => Promise.resolve({ dealt: 8, defence: null, current: 44, max: 52 })),
      react: () => {
        prompts += 1
        return Promise.resolve({ accepted: true, name: 'Parry', bonus: 2, untilNextTurn: false })
      },
    })
    expect(prompts).toBe(1)
    expect(volley.hits).toBe(1)
    expect(volley.misses).toBe(1)
  })

  it('still prompts on a later beam when an earlier beam was outside the reaction margin', async () => {
    const rolls = [
      { total: 24, modifier: 7 }, // outside +5 margin -> react returns null
      { total: 19, modifier: 7 }, // inside +5 margin -> react prompts and blocks
    ]
    let i = 0
    const seenTotals: number[] = []
    const volley = await fireShots({
      spell: 'Eldritch Blast',
      shots: [ARCHMAGE, ARCHMAGE],
      damage: [{ formula: '1d10', type: 'force' }],
      attack: () => Promise.resolve(rolls[i++]),
      rollDamage: () => Promise.resolve({ total: 6 }),
      play: () => {},
      hurt: perPart(() => Promise.resolve({ dealt: 6, defence: null, current: 164, max: 170 })),
      react: hit => {
        seenTotals.push(hit.total)
        if (hit.total >= hit.ac + 5) return Promise.resolve(null)
        return Promise.resolve({ accepted: true, name: 'Shield', bonus: 5, untilNextTurn: true })
      },
    })
    expect(seenTotals).toEqual([24, 19])
    expect(volley.hits).toBe(1)
    expect(volley.misses).toBe(1)
  })
})

describe('cover on an attack (MYDND-409)', () => {
  const fire = (cover: 'half' | 'three-quarters' | null, ac: number | null, react?: Parameters<typeof fireShots>[0]['react']) =>
    fireShots({
      spell: 'Fire Bolt',
      shots: [{ id: 'g', label: 'Goblin', ac, cover }],
      damage: [],
      attack: async () => ({ total: 16, modifier: 5 }),
      rollDamage: async () => null,
      play: () => undefined,
      hurt: async () => null,
      react,
    })

  it('adds to the AC the roll is judged by, and says so', async () => {
    expect(await fire(null, 15)).toMatchObject({ hits: 1 })
    const covered = await fire('half', 15)
    expect(covered).toMatchObject({ hits: 0, misses: 1 })
    expect(volleySummary('Fire Bolt', covered)).toBe('Fire Bolt: missed. Goblin had Half Cover (AC 17)')
    expect(await fire('half', 14)).toMatchObject({ hits: 1 })
  })

  it('leaves a target with no AC to read unjudged', async () => {
    const volley = await fire('three-quarters', null)
    expect(volley).toMatchObject({ unjudged: 1 })
    expect(volley.covered).toBeUndefined()
  })

  it('hands a reaction the AC with the cover on it', async () => {
    const seen: number[] = []
    await fire('half', 14, async hit => {
      seen.push(hit.ac)
      return null
    })
    expect(seen).toEqual([16])
  })
})

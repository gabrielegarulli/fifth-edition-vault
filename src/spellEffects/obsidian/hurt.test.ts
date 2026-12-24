import { describe, expect, it } from 'vitest'
import type { App } from 'obsidian'

import {
  afterDefences,
  defencesFrom,
  fireShots,
  perPart,
  volleySummary,
  type Hurt,
  type Shot,
  type Strike,
  type Wounds,
} from '../model/attack'
import type { RawToken } from '../model/beam'
import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { aimSpell, type ReadyAim } from './bridge'
import type { SyncVitalsDamage } from './scene'
import { effectFor } from '../model/sceneEffect'

/** The spell's default effect, as a sheet with nothing assigned aims it (MYDND-319). */
const aimNamed = (app: App, spell: string, character: Parameters<typeof aimSpell>[1], range?: string | null) =>
  aimSpell(app, character, effectFor({}, 'spell', spell), range)

/** One strike of one damage roll, as a single hit or an area deals it (MYDND-412). */
const one = (amount: number, type: string | null, critical = false) => [{ parts: [{ amount, type }], critical }]

/** Damage reaching a token: the defences, the volley, and the write to Atlas. */

describe('what a hit does to the target', () => {
  const ARCHMAGE: Shot = { id: 'a', label: 'Archmage', ac: 17 }
  const fire = (faces: number[], shot: Shot, hurt: (id: string, amount: number) => Promise<Hurt | null>) => {
    const left = [...faces]
    return fireShots({
      spell: 'Fire Bolt',
      shots: faces.map(() => shot),
      damage: [{ formula: '1d10', type: null }],
      attack: () => Promise.resolve({ total: (left.shift() ?? 10) + 11, modifier: 11 }),
      rollDamage: () => Promise.resolve({ total: 6 }),
      play: () => {},
      hurt: perPart(hurt),
    })
  }

  it('hurts the target for each hit and not for a miss', async () => {
    const hurt: [string, number][] = []
    await fire([10, 2, 10], ARCHMAGE, (id, amount) => {
      hurt.push([id, amount])
      return Promise.resolve(null)
    })
    expect(hurt).toEqual([
      ['a', 6],
      ['a', 6],
    ])
  })

  // The GM has not said this hit, so nothing may come off the token.
  it('leaves the token alone when no AC could judge the attack', async () => {
    let called = false
    const volley = await fire([10], { ...ARCHMAGE, ac: null }, () => {
      called = true
      return Promise.resolve(null)
    })
    expect(called).toBe(false)
    expect(volley).toMatchObject({ unjudged: 1, damage: 6 })
  })

  it('reports what was dealt, not what was rolled', async () => {
    const volley = await fire([10], ARCHMAGE, () =>
      Promise.resolve({ dealt: 3, defence: 'resistant', current: 167, max: 170 }),
    )
    expect(volley).toMatchObject({
      damage: 3,
      wounds: { Archmage: { current: 167, max: 170 } },
      defended: ['Archmage is resistant'],
      pushes: {},
    })
  })

  it('reports the damage rolled for a token with no hit points', async () => {
    const volley = await fire([10], ARCHMAGE, () => Promise.resolve(null))
    expect(volley).toMatchObject({ damage: 6, wounds: {} })
  })

  it('says where each target ended, and a defence once', () => {
    const line = volleySummary('Fire Bolt', {
      shots: 2,
      hits: 2,
      criticals: 0,
      misses: 0,
      unjudged: 0,
      damage: 0,
      wounds: { 'Fire Elemental': { current: 102, max: 102 }, Goblin: { current: 0, max: 7 } },
      defended: ['Fire Elemental is immune'],
      pushes: {},
    })
    expect(line).toBe('Fire Bolt: 2 of 2 hit. Fire Elemental is immune. Fire Elemental 102 of 102 HP. Goblin is at 0 HP')
  })
})

describe('a statblock', () => {
  // The spellings in the bestiary, with the fence's YAML around them.
  const FENCE = [
    '```statblock',
    'resistances: Bludgeoning, Piercing, Slashing',
    'immunities: Fire, Poison',
    'vulnerabilities: "Cold"',
    'condition_immunities: Charmed, Fire',
    '```',
  ].join('\n')

  it('lists its defences in lower case', () => {
    expect(defencesFrom(FENCE)).toEqual({
      immune: ['fire', 'poison'],
      resistant: ['bludgeoning', 'piercing', 'slashing'],
      vulnerable: ['cold'],
    })
  })

  it('does not read a condition immunity as a damage immunity', () => {
    expect(defencesFrom('condition_immunities: Fire').immune).toEqual([])
  })

  it('has none where the note lists none', () => {
    expect(defencesFrom('# Goblin')).toEqual({ immune: [], resistant: [], vulnerable: [] })
  })

  it('never matches a conditional entry', () => {
    expect(afterDefences(10, 'thunder', defencesFrom('resistances: Thunder (Air Only)'))).toEqual({ dealt: 10, defence: null })
  })
})

describe('defences against damage', () => {
  const FIRE_ELEMENTAL = { immune: ['fire'], resistant: ['cold'], vulnerable: ['force'] }

  it('takes it all for an immunity', () => {
    expect(afterDefences(14, 'Fire', FIRE_ELEMENTAL)).toEqual({ dealt: 0, defence: 'immune' })
  })

  it('halves for a resistance, rounding down', () => {
    expect(afterDefences(15, 'cold', FIRE_ELEMENTAL)).toEqual({ dealt: 7, defence: 'resistant' })
  })

  it('doubles for a vulnerability', () => {
    expect(afterDefences(5, 'force', FIRE_ELEMENTAL)).toEqual({ dealt: 10, defence: 'vulnerable' })
  })

  it('halves, rounds down, then doubles for both (2024, MYDND-403)', () => {
    const both = { immune: [], resistant: ['fire'], vulnerable: ['fire'] }
    expect(afterDefences(15, 'fire', both)).toEqual({ dealt: 14, defence: 'resistant and vulnerable' })
    expect(afterDefences(1, 'fire', both)).toEqual({ dealt: 0, defence: 'resistant and vulnerable' })
    expect(afterDefences(15, 'fire', { ...both, immune: ['fire'] })).toEqual({ dealt: 0, defence: 'immune' })
  })

  it('leaves everything else, and damage of no type', () => {
    expect(afterDefences(9, 'acid', FIRE_ELEMENTAL)).toEqual({ dealt: 9, defence: null })
    expect(afterDefences(9, null, FIRE_ELEMENTAL)).toEqual({ dealt: 9, defence: null })
    expect(afterDefences(9, 'fire')).toEqual({ dealt: 9, defence: null })
  })
})

describe('taking damage off a token', () => {
  const NOTE_PATH = 'bestiary/target.md'
  const FIRE_ELEMENTAL = ['```statblock', 'immunities: Fire, Poison', 'resistances: Cold', '```'].join('\n')
  const HP = { hp: { current: 170, max: 170 } }

  /** A scene of a caster and one target, over a store whose `updateToken` is real enough. */
  function scene(target: RawToken, note = '', { canUpdate = true } = {}) {
    const fake = fakeAtlas(
      {
        m: { name: 'Mordecai Vane', notePath: 'm.md', x: 0, y: 0 },
        t: { name: 'Target', statblockPath: NOTE_PATH, x: 840, y: 0, ...target },
      },
      canUpdate ? {} : { state: { updateToken: undefined } },
    )
    const app = fake.app({
      vault: {
        getFileByPath: (path: string) => (path === NOTE_PATH ? { path } : null),
        cachedRead: () => Promise.resolve(note),
      },
      metadataCache: { getFileCache: () => null },
    }) as unknown as App
    const aim = aimNamed(app, 'Eldritch Blast', { name: 'Mordecai Vane', notePath: 'm.md' }) as ReadyAim
    return { aim, updates: fake.updates, tokens: fake.tokens }
  }

  it('takes it off the hit points and leaves the rest of the token', async () => {
    const { aim, tokens } = scene({ resources: { ...HP, ki: { current: 3, max: 5 } } })
    expect(await aim.hurt('t', one(9, 'force'))).toEqual({ parts: [{ dealt: 9, defence: null }], current: 161, max: 170 })
    expect(tokens.t.resources).toEqual({ hp: { current: 161, max: 170 }, ki: { current: 3, max: 5 } })
  })

  it('stops at 0, and reports what was dealt', async () => {
    const { aim, tokens } = scene({ resources: { hp: { current: 4, max: 7 } } })
    expect(await aim.hurt('t', one(9, 'force'))).toMatchObject({ parts: [{ dealt: 9 }], current: 0 })
    expect(tokens.t.resources).toEqual({ hp: { current: 0, max: 7 } })
  })

  it('takes nothing from a creature immune to it', async () => {
    const { aim, tokens } = scene({ resources: HP }, FIRE_ELEMENTAL)
    expect(await aim.hurt('t', one(9, 'fire'))).toMatchObject({ parts: [{ dealt: 0, defence: 'immune' }], current: 170 })
    expect(tokens.t.resources).toEqual(HP)
  })

  it('halves it for a resistance', async () => {
    const { aim } = scene({ resources: HP }, FIRE_ELEMENTAL)
    expect(await aim.hurt('t', one(9, 'cold'))).toMatchObject({ parts: [{ dealt: 4, defence: 'resistant' }], current: 166 })
  })

  it('builds on the last hit, not the hit points it started with', async () => {
    const { aim } = scene({ resources: HP })
    await aim.hurt('t', one(9, 'force'))
    expect(await aim.hurt('t', one(6, 'force'))).toMatchObject({ current: 155 })
  })

  it('leaves alone a token with no hit points', async () => {
    const { aim, updates } = scene({})
    expect(await aim.hurt('t', one(9, 'force'))).toBeNull()
    expect(updates).toEqual([])
  })

  it('leaves alone a token that left while the note was read', async () => {
    const { aim, tokens, updates } = scene({ resources: HP })
    const hurt = aim.hurt('t', one(9, 'force'))
    delete tokens.t
    expect(await hurt).toBeNull()
    expect(updates).toEqual([])
  })

  it('leaves alone a store that has lost `updateToken`', async () => {
    const { aim } = scene({ resources: HP }, '', { canUpdate: false })
    expect(await aim.hurt('t', one(9, 'force'))).toBeNull()
  })
})

describe('a volley on one target is one call (MYDND-412)', () => {
  const ORC: Shot = { id: 'o', label: 'Orc', ac: 13 }
  const GOBLIN: Shot = { id: 'g', label: 'Goblin', ac: 13 }

  it("hands every hit on a target over at once, each with its own critical", async () => {
    const calls: [string, readonly Strike[]][] = []
    const faces = [15, 20, 3, 15]
    const volley = await fireShots({
      spell: 'Eldritch Blast',
      shots: [ORC, ORC, GOBLIN, ORC],
      damage: [{ formula: '1d10', type: 'force' }],
      attack: () => Promise.resolve({ total: (faces.shift() ?? 10) + 5, modifier: 5 }),
      rollDamage: formula => Promise.resolve({ total: formula === '2d10' ? 12 : 6 }),
      play: () => {},
      hurt: (id, strikes) => {
        calls.push([id, strikes])
        return Promise.resolve(null)
      },
    })
    // The goblin's beam missed, so it is never hurt; the orc's three hits are one call.
    expect(calls).toEqual([
      [
        'o',
        [
          { parts: [{ amount: 6, type: 'force' }], critical: false, attack: true },
          { parts: [{ amount: 12, type: 'force' }], critical: true, attack: true },
          { parts: [{ amount: 6, type: 'force' }], critical: false, attack: true },
        ],
      ],
    ])
    expect(volley.damage).toBe(24)
  })

  it('reads each part back from what the target took', async () => {
    const volley = await fireShots({
      spell: 'Eldritch Blast',
      shots: [ORC, GOBLIN],
      damage: [{ formula: '1d10', type: 'force' }],
      attack: () => Promise.resolve({ total: 20, modifier: 5 }),
      rollDamage: () => Promise.resolve({ total: 6 }),
      play: () => {},
      hurt: id =>
        Promise.resolve(
          id === 'o'
            ? { parts: [{ dealt: 3, defence: 'resistant' as const }], current: 12, max: 15 }
            : { parts: [{ dealt: 6, defence: null }], current: 1, max: 7 },
        ),
    })
    expect(volley.damage).toBe(9)
    expect(volley.defended).toEqual(['Orc is resistant'])
    expect(volley.wounds).toEqual({ Orc: { current: 12, max: 15 }, Goblin: { current: 1, max: 7 } })
  })
})

describe("a strike on a character's token reaches its note (MYDND-412)", () => {
  const PC_PATH = 'characters/Brunhild Ashfang.md'
  const BESTIARY_PATH = 'bestiary/ice-mephit.md'
  const PC_NOTE = ['```vault-character', 'name: Brunhild Ashfang', '```'].join('\n')
  const MEPHIT = ['```statblock', 'resistances: Cold', '```'].join('\n')
  const WOUNDED = { parts: [{ dealt: 4, defence: 'resistant' as const }, { dealt: 9, defence: null }], current: 17, max: 40 }

  /** A caster, and a target linked to `path`, which reads as `note`. */
  function scene(path: string, note: string, hp: { current: number; max: number }, syncDamage?: SyncVitalsDamage) {
    const fake = fakeAtlas({
      m: { name: 'Mordecai Vane', notePath: 'm.md', x: 0, y: 0 },
      t: { name: 'Target', statblockPath: path, x: 840, y: 0, resources: { hp } },
    })
    const app = fake.app({
      vault: {
        getFileByPath: (p: string) => (p === path ? { path } : null),
        cachedRead: () => Promise.resolve(note),
      },
      metadataCache: { getFileCache: () => null },
    }) as unknown as App
    const aim = aimSpell(app, { name: 'Mordecai Vane', notePath: 'm.md' }, effectFor({}, 'spell', 'Eldritch Blast'), null, {
      syncDamage,
    }) as ReadyAim
    return { aim, tokens: fake.tokens, updates: fake.updates }
  }

  /** A note's side that answers `answer` and keeps what it was handed. */
  const noteSide = (answer: () => Promise<Wounds | null>) => {
    const calls: [string, readonly Strike[]][] = []
    const sync: SyncVitalsDamage = (path, strikes) => {
      calls.push([path, strikes])
      return answer()
    }
    return { calls, sync }
  }

  it('hands every strike to the note in one call, and the token follows the note', async () => {
    const { calls, sync } = noteSide(() => Promise.resolve(WOUNDED))
    const { aim, tokens, updates } = scene(PC_PATH, PC_NOTE, { current: 30, max: 40 }, sync)
    const strikes = [...one(9, 'cold'), ...one(9, 'force', true)]
    expect(await aim.hurt('t', strikes)).toEqual(WOUNDED)
    expect(calls).toEqual([[PC_PATH, strikes]])
    // 17, what the note holds: not 30 − 18 on top of it.
    expect(tokens.t.resources).toEqual({ hp: { current: 17, max: 40 } })
    expect(updates).toHaveLength(1)
  })

  it('writes nothing to the token where it already shows what the note holds', async () => {
    const { sync } = noteSide(() => Promise.resolve({ ...WOUNDED, current: 30 }))
    const { aim, updates } = scene(PC_PATH, PC_NOTE, { current: 30, max: 40 }, sync)
    await aim.hurt('t', one(9, 'cold'))
    expect(updates).toEqual([])
  })

  it("keeps the token within its own maximum", async () => {
    const { sync } = noteSide(() => Promise.resolve({ ...WOUNDED, current: 35 }))
    const { aim, tokens } = scene(PC_PATH, PC_NOTE, { current: 10, max: 20 }, sync)
    await aim.hurt('t', one(9, 'cold'))
    expect(tokens.t.resources).toEqual({ hp: { current: 20, max: 20 } })
  })

  it("leaves a monster's token to its statblock, as before", async () => {
    const { calls, sync } = noteSide(() => Promise.resolve(WOUNDED))
    const { aim, tokens } = scene(BESTIARY_PATH, MEPHIT, { current: 30, max: 30 }, sync)
    expect(await aim.hurt('t', one(9, 'cold'))).toEqual({ parts: [{ dealt: 4, defence: 'resistant' }], current: 26, max: 30 })
    expect(calls).toEqual([])
    expect(tokens.t.resources).toEqual({ hp: { current: 26, max: 30 } })
  })

  it('takes it on the token where the note would not take it', async () => {
    const { calls, sync } = noteSide(() => Promise.reject(new Error('fence will not parse')))
    const { aim, tokens } = scene(PC_PATH, PC_NOTE, { current: 30, max: 40 }, sync)
    expect(await aim.hurt('t', one(9, 'cold'))).toEqual({ parts: [{ dealt: 9, defence: null }], current: 21, max: 40 })
    expect(calls).toHaveLength(1)
    expect(tokens.t.resources).toEqual({ hp: { current: 21, max: 40 } })
  })

  it('takes it on the token where the character has no maximum to count from', async () => {
    const { sync } = noteSide(() => Promise.resolve(null))
    const { aim, tokens } = scene(PC_PATH, PC_NOTE, { current: 30, max: 40 }, sync)
    await aim.hurt('t', one(9, 'cold'))
    expect(tokens.t.resources).toEqual({ hp: { current: 21, max: 40 } })
  })

  it("takes it on the token where nothing hands it to the note (the web build, Atlas' own sheet)", async () => {
    const { aim, tokens } = scene(PC_PATH, PC_NOTE, { current: 30, max: 40 })
    await aim.hurt('t', one(9, 'cold'))
    expect(tokens.t.resources).toEqual({ hp: { current: 21, max: 40 } })
  })
})

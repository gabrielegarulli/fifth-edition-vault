import { describe, expect, it } from 'vitest'
import type { App } from 'obsidian'

import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { aimArea, readSpellCastInfo } from './areaBridge'
import { aimSpell } from './bridge'
import { parseSpellArea } from '../model/area'

const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

const NOTES: Record<string, string> = {
  'bestiary/goblin.md': '```statblock\nname: Goblin\nstats: [8, 14, 10, 10, 8, 8]\n```',
  'bestiary/air-elemental.md':
    '```statblock\nname: Air Elemental\nstats: [14, 20, 14, 6, 10, 6]\ncondition_immunities: Prone, Restrained\n```',
  'characters/Gibbs.md': [
    '---',
    'vc_ddb_id: "local:gibbs"',
    '---',
    '```charsheet',
    'name: Gibbs',
    'saves:',
    '  - label: "STR"',
    '    total: 1',
    '```',
  ].join('\n'),
  'characters/ImmunePc.md': [
    '---',
    'vc_ddb_id: "local:imm"',
    '---',
    '```charsheet',
    'name: Immune',
    '```',
    '```vault-vitals',
    'hp: { damage: 0, temp: 0 }',
    'defenses:',
    '  - type: condition_immunity',
    '    value: restrained',
    '```',
  ].join('\n'),
  'bestiary/imp.md':
    '```statblock\nname: Imp\nstats: [6, 17, 13, 11, 12, 14]\ntraits:\n  - name: "Magic Resistance"\n    desc: "Advantage."\n```',
  'characters/Held.md': [
    '```charsheet',
    'name: Held',
    'saves:',
    '  - label: "DEX"',
    '    total: 4',
    '```',
    '```vault-vitals',
    'conditions: ["paralyzed"]',
    '```',
  ].join('\n'),
  'characters/Worn.md': [
    '```charsheet',
    'name: Worn',
    'saves:',
    '  - label: "DEX"',
    '    total: 4',
    '```',
    '```vault-vitals',
    'exhaustion: 3',
    '```',
  ].join('\n'),
  'spells/entangle.md':
    'Grasping plants sprout in a 20-foot square. Each creature must succeed on a Strength saving throw or have the [[Restrained]] condition.',
}

const makeApp = (fake: ReturnType<typeof fakeAtlas>): App =>
  fake.app({
    vault: {
      getFileByPath: (path: string) => (path in NOTES ? { path, basename: path.split('/').pop() } : null),
      cachedRead: async (file: { path: string }) => NOTES[file.path],
    },
    metadataCache: {
      getFileCache: (file: { path: string } | null) =>
        file?.path.startsWith('characters/') ? { frontmatter: { vc_ddb_id: 'local:pc' } } : null,
    },
  }) as unknown as App

describe('Atlas token conditions & PC vitals sync (MYDND-323)', () => {
  it('sets per-system condition IDs tracked in Atlas undo history and syncs PC vitals only for PC notes', async () => {
    const fake = fakeAtlas(
      {
        ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
        goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 280, y: 0 },
        gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 420, y: 0 },
      },
      { conditionDefinitions: [{ id: 'sys-prone', name: 'Prone' }] },
    )
    const synced: [string, readonly string[]][] = []
    const aim = aimSpell(makeApp(fake), CASTER, null, '60 feet', {
      allowNoEffect: true,
      syncVitals: async (path, conds) => {
        synced.push([path, conds])
      },
    })
    if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)

    const goblinOut = await aim.inflict('goblin', ['prone'])
    const pcOut = await aim.inflict('gibbs', ['prone'])

    expect(goblinOut).toEqual([{ condition: 'prone', status: 'applied', atlasId: 'sys-prone', vitalsSynced: false }])
    expect(pcOut).toEqual([{ condition: 'prone', status: 'applied', atlasId: 'sys-prone', vitalsSynced: true }])
    expect(fake.tokens.goblin.conditions).toEqual(['sys-prone'])
    expect(fake.tokens.gibbs.conditions).toEqual(['sys-prone'])
    // Condition writes are GM steps, so they stay tracked on Atlas' undo history.
    expect(fake.tracking).toEqual(['tracked', 'tracked'])
    // Only the PC note was synced to vault-vitals; the monster statblock was never touched.
    expect(synced).toEqual([['characters/Gibbs.md', ['prone']]])
  })

  it('lands every condition of one cast on a PC in one vault-vitals write', async () => {
    const fake = fakeAtlas(
      {
        ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
        gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 280, y: 0 },
      },
      { conditionDefinitions: [{ id: 'sys-charmed', name: 'Charmed' }, { id: 'sys-incapacitated', name: 'Incapacitated' }] },
    )
    const synced: [string, readonly string[]][] = []
    const aim = aimSpell(makeApp(fake), CASTER, null, '60 feet', {
      allowNoEffect: true,
      syncVitals: async (path, conds) => {
        synced.push([path, conds])
      },
    })
    if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)

    const out = await aim.inflict('gibbs', ['charmed', 'incapacitated'])

    expect(out.map(o => o.status)).toEqual(['applied', 'applied'])
    expect(fake.tokens.gibbs.conditions).toEqual(['sys-charmed', 'sys-incapacitated'])
    // Hypnotic Pattern is one cast, so it is one write to the note (ADR 0003), not one per condition.
    expect(synced).toEqual([['characters/Gibbs.md', ['charmed', 'incapacitated']]])
  })

  it('writes no condition to a map in no game system, where Atlas offers none', async () => {
    const fake = fakeAtlas(
      {
        ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
        goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 280, y: 0 },
        gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 420, y: 0 },
      },
      { conditionDefinitions: [] },
    )
    const synced: [string, readonly string[]][] = []
    const aim = aimSpell(makeApp(fake), CASTER, null, '60 feet', {
      allowNoEffect: true,
      syncVitals: async (path, conds) => {
        synced.push([path, conds])
      },
    })
    if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)

    expect(await aim.inflict('goblin', ['prone'])).toEqual([{ condition: 'prone', status: 'unsupported' }])
    // The PC's sheet still agrees, though the token has nowhere to show it.
    expect(await aim.inflict('gibbs', ['prone'])).toEqual([
      { condition: 'prone', status: 'applied', atlasId: null, vitalsSynced: true },
    ])
    expect(fake.conditionWrites).toEqual([])
    expect(synced).toEqual([['characters/Gibbs.md', ['prone']]])
  })

  it('skips immune monsters and immune PCs without writing to Atlas or vault-vitals', async () => {
    const fake = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      elem: { name: 'Air Elemental', statblockPath: 'bestiary/air-elemental.md', x: 280, y: 0 },
      imm: { name: 'Immune', notePath: 'characters/ImmunePc.md', x: 420, y: 0 },
    })
    const synced: [string, readonly string[]][] = []
    const entangle = parseSpellArea(NOTES['spells/entangle.md'], '90 feet')!
    const aim = aimArea(makeApp(fake), CASTER, entangle, { look: 'mist', color: '#22c55e' }, '90 feet', async (p, c) => {
      synced.push([p, c])
    })
    if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)

    expect(await aim.inflict('elem', ['restrained'])).toEqual([{ condition: 'restrained', status: 'immune' }])
    expect(await aim.inflict('imm', ['restrained'])).toEqual([{ condition: 'restrained', status: 'immune' }])
    expect(fake.conditionWrites).toEqual([])
    expect(synced).toEqual([])
  })

  describe('what a token brings to a save (MYDND-403)', () => {
    const at = (x: number, over: Record<string, unknown>) => ({ x, y: 0, ...over })
    const IMP = { name: 'Imp', statblockPath: 'bestiary/imp.md' }
    const aimed = (tokens: Record<string, Record<string, unknown>>, options: Parameters<typeof fakeAtlas>[1] = {}) => {
      const fake = fakeAtlas({ ilse: at(0, { name: 'Ilse', notePath: CASTER.notePath }), ...tokens }, options)
      const aim = aimSpell(makeApp(fake), CASTER, null, '60 feet', { allowNoEffect: true })
      if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)
      return aim
    }

    it("fails a token under a condition in the map's own rules, and only then", async () => {
      const aim = aimed(
        { held: at(140, { ...IMP, conditions: ['sys-hold'] }), free: at(280, { ...IMP, conditions: ['sys-prone'] }) },
        { conditionDefinitions: [{ id: 'sys-hold', name: 'Paralyzed' }, { id: 'sys-prone', name: 'Prone' }] },
      )
      expect(await aim.saveOf('held', 'DEX', true)).toMatchObject({ saveMod: 3, fails: 'Paralyzed' })
      expect(await aim.saveOf('held', 'WIS', true)).toMatchObject({ saveMod: 1, fails: null })
      expect(await aim.saveOf('free', 'DEX', true)).toMatchObject({ saveMod: 3, fails: null })
    })

    it("reads a character's own conditions, set on its sheet and not on the token", async () => {
      const aim = aimed({ held: at(140, { name: 'Held', notePath: 'characters/Held.md' }) })
      expect(await aim.saveOf('held', 'DEX', true)).toEqual({ saveMod: 4, fails: 'Paralyzed', mode: null })
    })

    it("takes a character's Exhaustion off the save, 2 a level, against a spell or not", async () => {
      const aim = aimed({ worn: at(140, { name: 'Worn', notePath: 'characters/Worn.md' }) })
      expect(await aim.saveOf('worn', 'DEX', true)).toEqual({ saveMod: -2, fails: null, mode: null })
      expect((await aim.saveOf('worn', 'DEX', false)).saveMod).toBe(-2)
      // A save the sheet does not list still has no modifier to take it off.
      expect((await aim.saveOf('worn', 'CHA', true)).saveMod).toBeNull()
    })

    it('counts the token alone where there is no note to read', async () => {
      const aim = aimed({ crate: at(140, { name: 'Statue', conditions: ['dnd5e-petrified'] }) })
      expect(await aim.saveOf('crate', 'STR', true)).toEqual({ saveMod: null, fails: 'Petrified', mode: null })
    })

    it('gives Magic Resistance Advantage against a spell, and not against a weapon', async () => {
      const aim = aimed({ imp: at(140, IMP), goblin: at(280, { name: 'Goblin', statblockPath: 'bestiary/goblin.md' }) })
      expect((await aim.saveOf('imp', 'CON', true)).mode).toBe('advantage')
      expect((await aim.saveOf('imp', 'CON', false)).mode).toBeNull()
      expect((await aim.saveOf('goblin', 'CON', true)).mode).toBeNull()
    })
  })

  it('keeps the Atlas token condition if PC vitals sync fails, and reads area+condition in one pass', async () => {
    const fake = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 280, y: 0 },
    })
    const app = makeApp(fake)
    const aim = aimSpell(app, CASTER, null, '60 feet', {
      allowNoEffect: true,
      syncVitals: async () => {
        throw new Error('Malformed frontmatter')
      },
    })
    if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)

    const out = await aim.inflict('gibbs', ['charmed'])
    expect(out).toEqual([{ condition: 'charmed', status: 'applied', atlasId: 'dnd5e-charmed', vitalsSynced: false }])
    expect(fake.tokens.gibbs.conditions).toEqual(['dnd5e-charmed'])

    const info = await readSpellCastInfo(app, 'spells/entangle.md', 'Entangle', '90 feet')
    expect(info.area).toMatchObject({ shape: 'square', sizeFeet: 20, save: 'STR', conditions: ['restrained'] })
    expect(info.condition).toMatchObject({ trigger: 'save', save: 'STR', conditions: ['restrained'] })
  })
})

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
    const entangle = parseSpellArea(NOTES['spells/entangle.md'], 'Entangle', '90 feet')!
    const aim = aimArea(makeApp(fake), CASTER, entangle, { look: 'mist', color: '#22c55e' }, '90 feet', async (p, c) => {
      synced.push([p, c])
    })
    if (aim.kind !== 'ready') throw new Error(`expected ready, got ${aim.kind}`)

    expect(await aim.inflict('elem', ['restrained'])).toEqual([{ condition: 'restrained', status: 'immune' }])
    expect(await aim.inflict('imm', ['restrained'])).toEqual([{ condition: 'restrained', status: 'immune' }])
    expect(fake.conditionWrites).toEqual([])
    expect(synced).toEqual([])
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

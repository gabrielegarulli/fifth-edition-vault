import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { extractVitalsFromNote, toggleCondition } from '../../characterModel'
import { createVitals } from '../../characters/store/vitals'
import type { StateVault } from '../../platform'
import { Notice } from '../../test-support/obsidian.stub.test'
import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { RollProvider } from '../../dice/ui/RollContext'
import * as beam from '../model/beam'
import { CastButton, type CastOption } from './CastButton'
import { executeSingleTargetSaveCast } from './conditionCast'
import type { ReadyAim } from '../obsidian/bridge'
import * as bridge from '../obsidian/bridge'
import { SceneEffectsProvider } from './EffectPicker'
import { StrikeButton } from './StrikeButton'

function memoryVault(seed: Record<string, string>): StateVault {
  const files = new Map(Object.entries(seed))
  return {
    read: async path => files.get(path) ?? null,
    write: async (path, transform) => {
      const next = transform(files.get(path) ?? '')
      files.set(path, next)
    },
    notesIn: folder =>
      [...files.keys()].filter(p => p.startsWith(folder)).map(path => ({ path, slug: path, frontmatter: {} })),
    notesUnder: folder =>
      [...files.keys()].filter(p => p.startsWith(folder)).map(path => ({ path, slug: path, frontmatter: {} })),
  }
}

type RollDice = (formula: string) => { total: number; rolls: { die: string; value: number }[] }

const PC_NOTE = [
  '---',
  'vc_ddb_id: "local:gibbs"',
  'ac: 14',
  '---',
  '```charsheet',
  'name: Gibbs',
  'hp:',
  '  current: 30',
  '  max: 30',
  'saves:',
  '  - label: "STR"',
  '    total: 0',
  '  - label: "CON"',
  '    total: 1',
  '  - label: "WIS"',
  '    total: 0',
  '```',
].join('\n')

const NOTES: Record<string, string> = {
  'spells/entangle.md':
    'Grasping plants sprout from the ground in a 20-foot square within range. Each creature (other than you) in the area when you cast the spell must succeed on a Strength saving throw or have the [[Restrained]] condition until the spell ends.',
  'spells/hold-person.md':
    'Choose a Humanoid that you can see within range. The target must succeed on a Wisdom saving throw or have the [[Paralyzed]] condition for the duration.',
  'spells/blindness-deafness.md':
    'One creature that you can see within range must succeed on a Constitution saving throw, or it has the [[Blinded]] or [[Deafened]] condition (your choice) for the duration.',
  'spells/ray-of-sickness.md':
    'Make a ranged spell attack against the target. On a hit, the target takes 2d8 Poison damage and has the [[Poisoned]] condition until the end of your next turn.',
  'bestiary/goblin.md': '```statblock\nstats: [8, 14, 10, 10, 8, 8]\n```',
  'bestiary/air-elemental.md':
    '```statblock\nstats: [14, 20, 14, 6, 10, 6]\ncondition_immunities: Prone, Restrained, Poisoned\n```',
  'characters/Gibbs.md': PC_NOTE,
}

function makeApp(atlas: ReturnType<typeof fakeAtlas>, rollDice: RollDice): ObsidianApp {
  const events = { on: () => ({}), offref: () => {} }
  const scene = {
    view: {
      ...atlas.leaf.view,
      serviceManager: {
        ...atlas.leaf.view.serviceManager,
        getToolController: () => ({ getDiceTool: () => ({ rollDice }) }),
      },
    },
  }
  return {
    plugins: { plugins: { 'atlas-vtt': {} } },
    workspace: {
      ...events,
      getLeavesOfType: (type: string) => (type === 'atlas-vtt' ? [scene] : []),
    },
    vault: {
      ...events,
      getFileByPath: (path: string) => (path in NOTES ? { path, basename: path.split('/').pop() } : null),
      cachedRead: async (file: { path: string }) => NOTES[file.path],
    },
    metadataCache: {
      ...events,
      getFileCache: (file: { path: string } | null) =>
        file?.path === 'bestiary/goblin.md'
          ? { frontmatter: { ac: 13 } }
          : file?.path === 'bestiary/air-elemental.md'
            ? { frontmatter: { ac: 15 } }
            : file?.path === 'characters/Gibbs.md'
              ? { frontmatter: { ac: 14, vc_ddb_id: 'local:gibbs' } }
              : null,
    },
  } as unknown as ObsidianApp
}

function scriptedDice(script: { die: string; values: number[] }[]): RollDice {
  let index = 0
  return formula => {
    const entry = script[index++] ?? { die: 'd20', values: [10] }
    const modMatch = /([+-]\d+)$/.exec(formula)
    const mod = modMatch ? Number(modMatch[1]) : 0
    const sum = entry.values.reduce((a, b) => a + b, 0)
    return { total: sum + mod, rolls: entry.values.map(value => ({ die: entry.die, value })) }
  }
}

afterEach(() => {
  Notice.shown.length = 0
  vi.restoreAllMocks()
})

describe('Token conditions & PC vault-vitals sync (MYDND-323)', () => {
  const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

  it('StrikeButton with Topple rolls CON save on hit, sets Prone on Atlas, and syncs PC vault-vitals', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 140, y: 0, resources: { hp: { current: 30, max: 30 } } },
    })
    const vault = memoryVault({ 'characters/Gibbs.md': PC_NOTE })
    const vitalsStore = createVitals(vault, () => null)
    // 1: attack d20=12 (+6 -> 18 vs AC 14 hit), 2: dmg 1d8=5 (+4 -> 9), 3: Gibbs CON save d20=4 (+1 -> 5 vs DC 15 fail)
    const dice = scriptedDice([
      { die: 'd20', values: [12] },
      { die: 'd8', values: [5] },
      { die: 'd20', values: [4] },
    ])

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <SceneEffectsProvider
            value={{
              assigned: {},
              applyVitalsCondition: async (path, conds) => {
                await vitalsStore.mutate(path, v => conds.reduce((acc, c) => toggleCondition(acc, c, true), v))
              },
            }}
          >
            <StrikeButton
              name="Battleaxe"
              bonus={6}
              damage={[{ formula: '1d8+4', type: 'slashing' }]}
              rollTarget={{ kind: 'attack' }}
              character={CASTER}
              toppleDc={15}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Strike with Battleaxe' }))
    const menu = screen.getByRole('group', { name: 'Strike with Battleaxe at' })
    expect(within(menu).getByRole('button', { name: /Topple \(DC 15 CON → Prone\)/ }).textContent).toContain('on')

    fireEvent.click(within(menu).getByRole('button', { name: /Gibbs/ }))

    await waitFor(
      () => {
        expect(atlas.tokens.gibbs.conditions).toEqual(['dnd5e-prone'])
        expect(Notice.shown.some(m => m.includes('Gibbs: Prone'))).toBe(true)
      },
      { timeout: 4000 },
    )
    const updated = extractVitalsFromNote((await vault.read('characters/Gibbs.md')) ?? '')
    expect(updated.conditions).toEqual(['prone'])
  })

  it('CastButton places Entangle (20 ft Square), applies Restrained to failing targets, syncs PC vitals, and skips immune Air Elemental', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 700, y: 0 },
      gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 700, y: 140 },
      elem: { name: 'Air Elemental', statblockPath: 'bestiary/air-elemental.md', x: 840, y: 0 },
    })
    const vault = memoryVault({ 'characters/Gibbs.md': PC_NOTE })
    const vitalsStore = createVitals(vault, () => null)
    // Goblin fails (6 - 1 = 5), Gibbs fails (8 + 0 = 8), Air Elemental fails (5 + 2 = 7, immune)
    const dice = scriptedDice([
      { die: 'd20', values: [6] },
      { die: 'd20', values: [8] },
      { die: 'd20', values: [5] },
    ])
    const option: CastOption = {
      label: 'Cast at 1st',
      detail: '4 left',
      cost: { slot: { rank: 1, max: 4 }, concentration: 'Entangle' },
      roll: null,
      rank: 1,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <SceneEffectsProvider
            value={{
              assigned: {},
              applyVitalsCondition: async (path, conds) => {
                await vitalsStore.mutate(path, v => conds.reduce((acc, c) => toggleCondition(acc, c, true), v))
              },
            }}
          >
            <CastButton
              name="Entangle"
              options={[option]}
              busy={false}
              onCast={vi.fn()}
              character={CASTER}
              range="90 feet"
              spellPath="spells/entangle.md"
              duration="Concentration, up to 1 minute"
              saveDc={14}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Entangle' }))
    const menu = await screen.findByRole('group', { name: 'Place Entangle' })
    expect(within(menu).getByRole('button', { name: /Apply Restrained on a failed save/ }).textContent).toContain('on')

    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Square on the map' }))
    atlas.click(770, 70)

    await waitFor(
      () => {
        expect(Notice.shown.some(m => m.startsWith('Entangle (DC 14 STR):'))).toBe(true)
      },
      { timeout: 4000 },
    )
    expect(atlas.tokens.goblin.conditions).toEqual(['dnd5e-restrained'])
    expect(atlas.tokens.gibbs.conditions).toEqual(['dnd5e-restrained'])
    expect(atlas.tokens.elem.conditions).toBeUndefined()
    expect(extractVitalsFromNote((await vault.read('characters/Gibbs.md')) ?? '').conditions).toEqual(['restrained'])
    const summary = Notice.shown.find(m => m.startsWith('Entangle (DC 14 STR):')) ?? ''
    expect(summary).toContain('Gibbs failed (6) → Restrained')
    expect(summary).toContain('Goblin failed (7) → Restrained')
    expect(summary).toContain('Air Elemental failed (7) → immune to Restrained')
  })

  it('CastButton handles single-target choice-save spells (Blindness/Deafness) without an assigned scene effect', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 280, y: 0 },
    })
    const dice = scriptedDice([{ die: 'd20', values: [4] }])
    const option: CastOption = {
      label: 'Cast at 2nd',
      detail: '3 left',
      cost: { slot: { rank: 2, max: 3 }, concentration: null },
      roll: null,
      rank: 2,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <CastButton
            name="Blindness/Deafness"
            options={[option]}
            busy={false}
            onCast={vi.fn()}
            character={CASTER}
            range="120 feet"
            spellPath="spells/blindness-deafness.md"
            saveDc={15}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Blindness/Deafness' }))
    const menu = await screen.findByRole('group', { name: 'Cast Blindness/Deafness at' })
    const condBtn = within(menu).getByRole('button', { name: /Condition on a failed save/ })
    expect(condBtn.textContent).toContain('Blinded')
    // Cycle to Deafened
    fireEvent.click(condBtn)
    expect(condBtn.textContent).toContain('Deafened')

    fireEvent.click(within(menu).getByRole('button', { name: /Goblin/ }))
    await waitFor(() => {
      expect(atlas.tokens.goblin.conditions).toEqual(['dnd5e-deafened'])
    }, { timeout: 3000 })
  })

  it('CastButton applies on-hit condition for Ray of Sickness and skips immune Air Elemental', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 280, y: 0, resources: { hp: { current: 20, max: 20 } } },
    })
    // Attack d20=15 (+6 -> 21 vs AC 13 hit), damage 2d8 = 9 poison
    const dice = scriptedDice([
      { die: 'd20', values: [15] },
      { die: 'd8', values: [4, 5] },
    ])
    const option: CastOption = {
      label: 'Cast at 1st',
      detail: '4 left · 2d8',
      cost: { slot: { rank: 1, max: 4 }, concentration: null },
      roll: { kind: 'damage', formula: '2d8', damageType: 'poison' },
      rank: 1,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <CastButton
            name="Ray of Sickness"
            options={[option]}
            busy={false}
            onCast={vi.fn()}
            character={CASTER}
            range="60 feet"
            attack={{ bonus: 6, characterLevel: 5 }}
            spellPath="spells/ray-of-sickness.md"
            saveDc={14}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Ray of Sickness' }))
    const menu = await screen.findByRole('group', { name: 'Cast Ray of Sickness at' })
    expect(within(menu).getByRole('button', { name: /Apply Poisoned on a hit/ }).textContent).toContain('on')

    fireEvent.click(within(menu).getByRole('button', { name: /Goblin/ }))
    await waitFor(() => {
      expect(atlas.tokens.goblin.conditions).toEqual(['dnd5e-poisoned'])
    }, { timeout: 3000 })
  })

  it('executeSingleTargetSaveCast waits for the spell animation to finish before rolling damage and saves (MYDND-339)', async () => {
    const events: string[] = []
    let finishFx: (() => void) | null = null
    const aim = {
      kind: 'ready',
      range: 30,
      targets: [{ id: 'g', label: 'Goblin', feet: 20, hidden: false }],
      play: () => null,
      acOf: async () => 13,
      hurt: async (_id: string, amount: number) => {
        events.push(`hurt:${amount}`)
        return { dealt: amount, defence: null, current: 10, max: 14 }
      },
      saveModOf: async () => 1,
      inflict: async () => {
        events.push('inflict')
        return [{ condition: 'Prone', status: 'applied' as const }]
      },
      reactionsOf: async () => [],
      playReaction: () => null,
      push: () => null,
      pull: () => null,
      pickOnMap: () => {},
    } as unknown as ReadyAim

    const run = executeSingleTargetSaveCast({
      name: 'Sapping Sting',
      option: {
        label: 'Cast cantrip',
        detail: '1d4',
        cost: {},
        roll: { kind: 'damage', formula: '1d4', damageType: 'necrotic' },
        rank: 0,
      },
      aim,
      targetId: 'g',
      spec: { save: 'CON', halfOnSave: false, trigger: 'save', conditions: ['prone'] },
      activeConditions: ['prone'],
      saveDc: 15,
      roll: (async (_expr, label) => {
        events.push(`roll:${label}`)
        return { total: 4, faces: [4], dropped: [], modifier: 0, mode: 'normal', simulated: false }
      }) as Parameters<typeof executeSingleTargetSaveCast>[0]['roll'],
      play: () => {
        events.push('play:start')
        return new Promise<void>(resolve => {
          finishFx = () => {
            events.push('play:end')
            resolve()
          }
        })
      },
    })

    // Flush microtasks: saveModOf resolves immediately, but rolls must not start while FX is playing.
    await Promise.resolve()
    await Promise.resolve()
    expect(events).toEqual(['play:start'])

    finishFx!()
    await run
    expect(events).toEqual([
      'play:start',
      'play:end',
      'roll:Sapping Sting damage',
      'roll:Goblin CON save (DC 15)',
      'hurt:4',
      'inflict',
    ])
  })

  it('CastButton waits for a direct non-attack effect (e.g. Magic Missile) to settle before rolling damage (MYDND-339)', async () => {
    const events: string[] = []
    let finishFx: (() => void) | null = null
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 280, y: 0 },
    })
    const rollDice: RollDice = formula => {
      events.push(`roll:${formula}`)
      return { total: 10, rolls: [{ die: 'd4', value: 3 }, { die: 'd4', value: 3 }, { die: 'd4', value: 4 }] }
    }
    const origAimSpell = bridge.aimSpell
    vi.spyOn(bridge, 'aimSpell').mockImplementation((...args) => {
      const res = origAimSpell(...args)
      if (res.kind !== 'ready') return res
      return {
        ...res,
        play: () => {
          events.push('play:start')
          return new Promise<void>(resolve => {
            finishFx = () => {
              events.push('play:end')
              resolve()
            }
          })
        },
      }
    })

    const option: CastOption = {
      label: 'Cast at 1st',
      detail: '4 left · 3d4+3',
      cost: { slot: { rank: 1, max: 4 }, concentration: null },
      roll: { kind: 'damage', formula: '3d4+3', damageType: 'force' },
      rank: 1,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, rollDice)}>
        <RollProvider>
          <CastButton
            name="Magic Missile"
            options={[option]}
            busy={false}
            onCast={() => events.push('cast')}
            character={CASTER}
            range="120 feet"
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Magic Missile' }))
    const menu = await screen.findByRole('group', { name: 'Cast Magic Missile at' })
    fireEvent.click(within(menu).getByRole('button', { name: /Goblin/ }))

    await Promise.resolve()
    await Promise.resolve()
    expect(events).toEqual(['cast', 'play:start'])

    finishFx!()
    await waitFor(() => expect(events).toEqual(['cast', 'play:start', 'play:end', 'roll:3d4+3']), { timeout: 2000 })
  })
})

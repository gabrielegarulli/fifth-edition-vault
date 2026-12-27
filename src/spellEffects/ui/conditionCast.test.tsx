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
import { parseSpellArea } from '../model/area'
import * as beam from '../model/beam'
import { CastButton, type CastOption } from './CastButton'
import { executeAreaCast } from './areaCast'
import { executeSaveCast } from './conditionCast'
import type { ReadyAreaAim } from '../obsidian/areaBridge'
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
    move: () => Promise.reject(new Error('a cast moves nothing')),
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
  'spells/inflict-wounds.md':
    'A creature you touch makes a Constitution saving throw, taking 2d10 Necrotic damage on a failed save or half as much damage on a successful one.',
  'spells/ray-of-enfeeblement.md':
    'The target must make a Constitution saving throw. On a successful save, the target has Disadvantage on the next attack roll it makes until the start of your next turn.\n\nOn a failed save, the target has Disadvantage on Strength-based D20 Tests for the duration.',
  'spells/toll-the-dead.md':
    'The target must succeed on a Wisdom saving throw or take 1d8 Necrotic damage. If the target is missing any of its Hit Points, it instead takes 1d12 Necrotic damage.',
  'spells/lightning-lure.md':
    'The target must succeed on a Strength saving throw or be pulled up to 10 feet in a straight line toward you and then take 1d8 lightning damage if it is within 5 feet of you.',
  // Invented names for the smites: a book's would drop this file from the public repository.
  'spells/ringing-smite.md':
    'The target takes an extra 4d6 Psychic damage from the attack, and the target must succeed on a Wisdom saving throw or have the [[Stunned]] condition until the end of your next turn.',
  'spells/dazzling-smite.md':
    'The target hit by the strike takes an extra 3d8 Radiant damage from the attack, and the target has the [[Blinded]] condition until the spell ends. At the end of each of its turns, the [[Blinded]] target makes a Constitution saving throw, ending the spell on itself on a success.',
  'spells/gleaming-smite.md':
    'The target takes an extra 2d8 Radiant damage from the attack. The damage increases by 1d8 if the target is a Fiend or an Undead.',
  'spells/rolling-smite.md':
    'The target takes an extra 2d6 Thunder damage from the attack. Additionally, if the target is a creature, it must succeed on a Strength saving throw or be pushed 10 feet away from you and have the [[Prone]] condition.',
  'spells/daze.md':
    'The target makes a Constitution saving throw. On a failed save, the creature takes 2d6 Force damage and has the [[Stunned]] condition until the end of its next turn. On a successful save, the creature takes the damage only.',
  'spells/lure-song.md':
    "It makes a Wisdom saving throw. On a failed save, the creature is [[charmed]] until the start of your next turn. When the creature enters a space within 5 feet of you, it falls [[prone]]. On a successful save, the creature instead takes 2d8 Psychic damage.\n\nIf a creature [[charmed]] by this spell becomes [[deafened]], the spell's effects end on it.",
  'spells/phantasmal-force.md':
    'The target makes an Intelligence saving throw. On a failed save, you create a phantasmal object that is no larger than a 10-foot Cube and that is perceivable only to the target for the duration. On each of your turns, such a phantasm can deal 2d8 Psychic damage to the target.',
  // Invented, in the words of the curses whose sides deal their own dice.
  'spells/forgetting.md':
    'This spell curses a creature. The target must make a Constitution saving throw.\n\n**Successful Saving Throw.** On a successful save, the target takes 3d10 Force damage, has the [[Incapacitated]] condition until the end of its next turn, and is unaware of it.\n\n**Initial Effect.** On a failed save, the target takes 6d10 Force damage, has the [[Stunned]] condition until the end of its next turn, and is cursed.',
  'spells/soul-doll.md':
    'A Humanoid you touch makes a Constitution saving throw. On a failed save, a fragment of its soul is bound to a doll. For the duration, you can use a Magic action to do one of the following.\n\n**Harm.** You prod the doll and deal 2d8 damage to the target.\n\n**Restrain.** The target has the [[Restrained]] condition until the end of your next turn.',
  'spells/geas.md':
    'The target must succeed on a Wisdom saving throw or have the [[Charmed]] condition for the duration.\n\nWhile [[Charmed]], the creature takes 5d10 Psychic damage if it acts in a manner directly counter to your command.',
  'spells/conjure-elemental.md':
    'Whenever a creature you can see enters the spirit\'s space, you can force that creature to make a Dexterity saving throw. On a failed save, the target takes 8d8 damage, and the target has the [[Restrained]] condition until the spell ends.',
  'bestiary/imp.md':
    '```statblock\nac: 13\nstats: [6, 17, 13, 11, 12, 14]\ntraits:\n  - name: "Magic Resistance"\n    desc: "Advantage."\n```',
  'bestiary/giant.md': '```statblock\nstats: [21, 8, 19, 5, 9, 6]\n```',
  'bestiary/zombie.md': '```statblock\ntype: undead\nstats: [13, 6, 16, 3, 6, 5]\n```',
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
            : file?.path === 'bestiary/giant.md'
              ? { frontmatter: { ac: 16, size: 'Huge' } }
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

  it('rolls a Topple save plainly for a monster with Magic Resistance: a mastery is not a spell (MYDND-403)', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      imp: { name: 'Imp', statblockPath: 'bestiary/imp.md', x: 140, y: 0, resources: { hp: { current: 30, max: 30 } } },
    })
    const formulas: string[] = []
    const dice = scriptedDice([
      { die: 'd20', values: [12] },
      { die: 'd8', values: [5] },
      { die: 'd20', values: [4] },
    ])
    render(
      <ObsidianProvider
        app={makeApp(atlas, formula => {
          formulas.push(formula)
          return dice(formula)
        })}
      >
        <RollProvider>
          <StrikeButton
            name="Battleaxe"
            bonus={6}
            damage={[{ formula: '1d8+4', type: 'slashing' }]}
            rollTarget={{ kind: 'attack' }}
            character={CASTER}
            toppleDc={15}
          />
        </RollProvider>
      </ObsidianProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Strike with Battleaxe' }))
    const menu = screen.getByRole('group', { name: 'Strike with Battleaxe at' })
    fireEvent.click(within(menu).getByRole('button', { name: /Imp/ }))
    await waitFor(() => expect(atlas.tokens.imp.conditions).toEqual(['dnd5e-prone']), { timeout: 4000 })
    expect(formulas).toEqual(['1d20+6', '1d8+4', '1d20+1'])
  })

  it('StrikeButton hands a hit on a PC token to its note, and the token follows the note (MYDND-412)', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 140, y: 0, resources: { hp: { current: 30, max: 30 } } },
    })
    const calls: [string, unknown][] = []
    // 1: attack d20=12 (+6 -> 18 vs AC 14 hit), 2: dmg 1d8=5 (+4 -> 9 slashing)
    const dice = scriptedDice([
      { die: 'd20', values: [12] },
      { die: 'd8', values: [5] },
    ])

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <SceneEffectsProvider
            value={{
              assigned: {},
              applyVitalsDamage: async (path, strikes) => {
                calls.push([path, strikes])
                return { parts: [{ dealt: 4, defence: 'resistant' }], current: 26, max: 30 }
              },
            }}
          >
            <StrikeButton
              name="Battleaxe"
              bonus={6}
              damage={[{ formula: '1d8+4', type: 'slashing' }]}
              rollTarget={{ kind: 'attack' }}
              character={CASTER}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Strike with Battleaxe' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Strike with Battleaxe at' })).getByRole('button', { name: /Gibbs/ }))

    await waitFor(() => expect(atlas.tokens.gibbs.resources).toEqual({ hp: { current: 26, max: 30 } }), { timeout: 4000 })
    expect(calls).toEqual([['characters/Gibbs.md', [{ parts: [{ amount: 9, type: 'slashing' }], critical: false, attack: true }]]])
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

  it('executeSaveCast waits for the spell animation to finish before rolling damage and saves (MYDND-339)', async () => {
    const events: string[] = []
    let finishFx: (() => void) | null = null
    const aim = {
      kind: 'ready',
      range: 30,
      targets: [{ id: 'g', label: 'Goblin', feet: 20, hidden: false }],
      play: () => null,
      acOf: async () => 13,
      hurt: async (_id: string, strikes: readonly { parts: readonly { amount: number }[] }[]) => {
        const amount = strikes[0].parts[0].amount
        events.push(`hurt:${amount}`)
        return { parts: [{ dealt: amount, defence: null }], current: 10, max: 14 }
      },
      saveOf: async () => ({ saveMod: 1 }),
      coverOf: () => null,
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

    const run = executeSaveCast({
      name: 'Sapping Sting',
      option: {
        label: 'Cast cantrip',
        detail: '1d4',
        cost: {},
        roll: { kind: 'damage', formula: '1d4', damageType: 'necrotic' },
        rank: 0,
      },
      aim,
      targetIds: ['g'],
      spec: { save: 'CON', halfOnSave: false, trigger: 'save', conditions: ['prone'] },
      activeConditions: ['prone'],
      saveDc: 15,
      roll: (async (_expr, label) => {
        events.push(`roll:${label}`)
        return { total: 4, faces: [4], dropped: [], modifier: 0, mode: 'normal', simulated: false }
      }) as Parameters<typeof executeSaveCast>[0]['roll'],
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

    // Flush microtasks: saveOf resolves immediately, but rolls must not start while FX is playing.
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

describe('Single-target saves with no condition, and a pull of any size (MYDND-398)', () => {
  const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

  function cast(name: string, range: string, roll: CastOption['roll'], dice: RollDice, target: Record<string, unknown>, assigned = {}) {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      foe: { name: 'Foe', x: 420, y: 0, resources: { hp: { current: 40, max: 40 } }, ...target },
    })
    const formulas: string[] = []
    const onCast = vi.fn()
    render(
      <ObsidianProvider
        app={makeApp(atlas, formula => {
          formulas.push(formula)
          return dice(formula)
        })}
      >
        <RollProvider>
          <SceneEffectsProvider value={{ assigned }}>
            <CastButton
              name={name}
              options={[{ label: 'Cast', detail: '', cost: { concentration: null }, roll, rank: 1 }]}
              busy={false}
              onCast={onCast}
              character={CASTER}
              range={range}
              attack={{ bonus: 6, characterLevel: 5 }}
              spellPath={`spells/${name.toLowerCase().replace(/ /g, '-')}.md`}
              saveDc={14}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: `Cast ${name}` }))
    return { atlas, formulas, onCast }
  }

  const choose = async (name: string): Promise<void> => {
    const menu = await screen.findByRole('group', { name: `Cast ${name} at` })
    fireEvent.click(within(menu).getByRole('button', { name: /Foe/ }))
  }

  const GOBLIN = { statblockPath: 'bestiary/goblin.md' }
  const NECROTIC = { kind: 'damage', formula: '2d10', damageType: 'necrotic' } as const

  it.each([
    ['full on a failed save', 5, 25, 'failed (5)'],
    ['half, rounded down, on a success', 18, 33, 'saved (18)'],
  ])('Inflict Wounds rolls a Constitution save, not an attack: %s', async (_, d20, left, said) => {
    const dice = scriptedDice([
      { die: 'd10', values: [7, 8] },
      { die: 'd20', values: [d20] },
    ])
    const { atlas, formulas, onCast } = cast('Inflict Wounds', 'touch', NECROTIC, dice, GOBLIN)
    await choose('Inflict Wounds')
    await waitFor(() => expect(Notice.shown.some(m => m.includes(said))).toBe(true))
    expect(Notice.shown.some(m => m.startsWith('Inflict Wounds (15 necrotic, DC 14 CON):'))).toBe(true)
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: left, max: 40 } })
    expect(formulas).toHaveLength(2)
    expect(onCast).toHaveBeenCalledTimes(1)
  })

  it('Ray of Enfeeblement rolls its save and says how it went, with nothing to apply', async () => {
    const { atlas, formulas } = cast('Ray of Enfeeblement', '60 feet', null, scriptedDice([{ die: 'd20', values: [5] }]), GOBLIN)
    await choose('Ray of Enfeeblement')
    await waitFor(() => expect(Notice.shown).toContain('Ray of Enfeeblement (DC 14 CON): Foe failed (5).'))
    expect(formulas).toHaveLength(1)
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
    expect(atlas.tokens.foe.conditions ?? []).toEqual([])
  })

  it.each([
    ['d8s at full hit points', 40, 'd8', '2d8+3'],
    ['d12s at a target missing any', 39, 'd12', '2d12+3'],
  ])('Toll the Dead rolls %s (MYDND-413)', async (_, current, die, formula) => {
    const { atlas, formulas } = cast(
      'Toll the Dead',
      '60 feet',
      { kind: 'damage', formula: '2d8+3', damageType: 'necrotic' },
      scriptedDice([
        { die, values: [3, 4] },
        { die: 'd20', values: [5] },
      ]),
      { ...GOBLIN, resources: { hp: { current, max: 40 } } },
    )
    await choose('Toll the Dead')
    await waitFor(() => expect(Notice.shown.some(m => m.includes('failed (4)'))).toBe(true))
    expect(formulas[0]).toBe(formula)
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: current - 10, max: 40 } })
  })

  const LIGHTNING = { kind: 'damage', formula: '1d8', damageType: 'lightning' } as const
  const lure = (d20: number, target: Record<string, unknown>) =>
    cast(
      'Lightning Lure',
      '15 feet',
      LIGHTNING,
      scriptedDice([
        { die: 'd8', values: [6] },
        { die: 'd20', values: [d20] },
      ]),
      target,
    )

  it('Lightning Lure pulls on the save it rolls, then hurts what ends beside the caster (MYDND-413)', async () => {
    const { atlas } = lure(5, GOBLIN)
    const menu = await screen.findByRole('group', { name: 'Cast Lightning Lure at' })
    expect(within(menu).queryByRole('button', { name: /Pull/ })).toBeNull()
    await choose('Lightning Lure')
    await waitFor(() =>
      expect(Notice.shown).toContain('Lightning Lure (6 lightning, DC 14 STR): Foe failed (4) → 34/40 HP, Foe pulled 10 ft.'),
    )
    expect(atlas.tokens.foe.x).toBe(140)
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 34, max: 40 } })
  })

  it('Lightning Lure neither pulls nor hurts on a success', async () => {
    const { atlas } = lure(19, GOBLIN)
    await choose('Lightning Lure')
    await waitFor(() => expect(Notice.shown).toContain('Lightning Lure (6 lightning, DC 14 STR): Foe saved (18).'))
    expect(atlas.moves).toEqual([])
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
  })

  it('Lightning Lure pulls a Huge creature, which its note does not exempt, and spares one still too far off', async () => {
    const { atlas } = lure(5, { statblockPath: 'bestiary/giant.md', x: 840 })
    await choose('Lightning Lure')
    await waitFor(() =>
      expect(Notice.shown).toContain(
        'Lightning Lure (6 lightning, DC 14 STR): Foe failed (10) → too far away for the damage, Foe pulled 10 ft.',
      ),
    )
    expect(atlas.moves).toHaveLength(1)
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
  })

  describe('damage and conditions that do not wait on a save (MYDND-415)', () => {
    const PSYCHIC = { kind: 'damage', formula: '4d6', damageType: 'psychic' } as const
    const conditionsOf = (atlas: ReturnType<typeof fakeAtlas>): unknown => atlas.tokens.foe.conditions ?? []

    it.each([
      ['a success', 19, 'saved (18)', []],
      ['a failure', 5, 'failed (4)', ['dnd5e-stunned']],
    ])('a smite deals its damage on %s, and stuns only on a failure', async (_, d20, said, conditions) => {
      const dice = scriptedDice([
        { die: 'd6', values: [3, 3, 3, 3] },
        { die: 'd20', values: [d20] },
      ])
      const { atlas } = cast('Ringing Smite', 'self', PSYCHIC, dice, GOBLIN)
      await choose('Ringing Smite')
      await waitFor(() => expect(Notice.shown.some(m => m.includes(said))).toBe(true))
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 28, max: 40 } })
      expect(conditionsOf(atlas)).toEqual(conditions)
    })

    it('a smite with no save on the cast rolls its damage alone, and blinds', async () => {
      const RADIANT = { kind: 'damage', formula: '3d8', damageType: 'radiant' } as const
      const { atlas, formulas } = cast('Dazzling Smite', 'self', RADIANT, scriptedDice([{ die: 'd8', values: [4, 4, 4] }]), GOBLIN)
      const menu = await screen.findByRole('group', { name: 'Cast Dazzling Smite at' })
      expect(within(menu).getByRole('button', { name: /^Apply Blinded/ }).textContent).not.toContain('save')
      await choose('Dazzling Smite')
      await waitFor(() => expect(Notice.shown).toContain('Dazzling Smite (12 radiant): Foe 28/40 HP → Blinded.'))
      expect(formulas).toEqual(['3d8'])
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 28, max: 40 } })
      expect(conditionsOf(atlas)).toEqual(['dnd5e-blinded'])
    })

    it.each([
      ['charms on a failure and says the damage is still to come', 5, 'Geas (DC 14 WIS): Foe failed (4) → Charmed. Its 5d10 damage comes later.'],
      ['owes nothing on a success', 19, 'Geas (DC 14 WIS): Foe saved (18).'],
    ])('Geas rolls no damage on the cast: %s', async (_, d20, said) => {
      const GEAS = { kind: 'damage', formula: '5d10', damageType: 'psychic' } as const
      const { atlas, formulas } = cast('Geas', '60 feet', GEAS, scriptedDice([{ die: 'd20', values: [d20] }]), GOBLIN)
      await choose('Geas')
      await waitFor(() => expect(Notice.shown).toContain(said))
      expect(formulas).toHaveLength(1)
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
    })

    it.each([
      ['Daze', '2d6', 'force', 19, 'saved (19)', 30, []],
      ['Daze', '2d6', 'force', 5, 'failed (5)', 30, ['dnd5e-stunned']],
      ['Lure Song', '2d8', 'psychic', 19, 'saved (18)', 30, []],
      ['Lure Song', '2d8', 'psychic', 5, 'failed (4)', 40, ['dnd5e-charmed']],
    ])('%s (%s %s) on a %i: %s, left at %i, with no critical to offer (MYDND-445)', async (name, formula, damageType, d20, said, left, conditions) => {
      const dice = scriptedDice([
        { die: formula.slice(1), values: [4, 6] },
        { die: 'd20', values: [d20] },
      ])
      const { atlas } = cast(name, '60 feet', { kind: 'damage', formula, damageType }, dice, GOBLIN)
      const menu = await screen.findByRole('group', { name: `Cast ${name} at` })
      expect(within(menu).queryByRole('button', { name: /Critical/ })).toBeNull()
      expect(within(menu).getByRole('button', { name: /^Apply/ }).textContent).not.toMatch(/Prone|Deafened/)
      await choose(name)
      await waitFor(() => expect(Notice.shown.some(m => m.includes(said))).toBe(true))
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: left, max: 40 } })
      expect(conditionsOf(atlas)).toEqual(conditions)
    })

    it('Phantasmal Force asks one target for its save, places no Cube and deals nothing yet (MYDND-440)', async () => {
      const PHANTASM = { kind: 'damage', formula: '2d8', damageType: 'psychic' } as const
      const { atlas, formulas } = cast('Phantasmal Force', '60 feet', PHANTASM, scriptedDice([{ die: 'd20', values: [5] }]), GOBLIN)
      await choose('Phantasmal Force')
      await waitFor(() => expect(Notice.shown.some(m => /^Phantasmal Force \(DC 14 INT\): Foe failed .* Its 2d8 damage comes later\.$/.test(m))).toBe(true))
      expect(formulas).toHaveLength(1)
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
    })

    describe('a save whose two sides deal their own dice (MYDND-478)', () => {
      const FORCE = { kind: 'damage', formula: '6d10+2', damageType: 'force' } as const
      const D20 = (value: number) => ({ die: 'd20', values: [value] })

      it.each([
        ['a success', 19, '3d10+2', [3, 3, 4], 'Forgetting (12 force, DC 14 CON): Foe saved (19) → 28/40 HP → Incapacitated.', ['dnd5e-incapacitated']],
        ['a failure', 5, '6d10+2', [2, 2, 2, 2, 1, 1], 'Forgetting (12 force, DC 14 CON): Foe failed (5) → 28/40 HP → Stunned.', ['dnd5e-stunned']],
      ])('rolls the save first, then only the dice of %s, and lands that side alone', async (_, d20, formula, values, said, conditions) => {
        const { atlas, formulas } = cast('Forgetting', 'unlimited', FORCE, scriptedDice([D20(d20), { die: 'd10', values }]), GOBLIN)
        const menu = await screen.findByRole('group', { name: 'Cast Forgetting at' })
        expect(within(menu).getByRole('button', { name: /^Apply Stunned on a failed save, Incapacitated on a success/ })).toBeTruthy()
        await choose('Forgetting')
        await waitFor(() => expect(Notice.shown).toContain(said))
        expect(formulas).toEqual(['1d20', formula])
        expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 28, max: 40 } })
        expect(conditionsOf(atlas)).toEqual(conditions)
      })

      it('lands no condition on a success either, once the switch is off', async () => {
        const { atlas } = cast('Forgetting', 'unlimited', FORCE, scriptedDice([D20(19), { die: 'd10', values: [3, 3, 4] }]), GOBLIN)
        const menu = await screen.findByRole('group', { name: 'Cast Forgetting at' })
        fireEvent.click(within(menu).getByRole('button', { name: /^Apply Stunned/ }))
        await choose('Forgetting')
        await waitFor(() => expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 28, max: 40 } }))
        expect(conditionsOf(atlas)).toEqual([])
      })

      it('rolls nothing where the save cannot be read, and says what each side deals', async () => {
        const { atlas, formulas } = cast('Forgetting', 'unlimited', FORCE, scriptedDice([]), {})
        await choose('Forgetting')
        await waitFor(() => expect(Notice.shown.some(m => m.includes('resolve by hand') && m.endsWith('It deals 6d10+2 on a failure and 3d10+2 on a success.'))).toBe(true))
        expect(formulas).toEqual([])
        expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
        expect(conditionsOf(atlas)).toEqual([])
      })
    })

    it('a cast that opens a menu of later actions asks its save, hurts nobody and offers no condition (MYDND-478)', async () => {
      const { atlas, formulas } = cast('Soul Doll', 'touch', { kind: 'damage', formula: '2d8', damageType: null }, scriptedDice([{ die: 'd20', values: [5] }]), GOBLIN)
      const menu = await screen.findByRole('group', { name: 'Cast Soul Doll at' })
      expect(within(menu).queryByRole('button', { name: /^Apply/ })).toBeNull()
      await choose('Soul Doll')
      await waitFor(() => expect(Notice.shown.some(m => /Foe failed \(5\)\. Its 2d8 damage comes later\.$/.test(m))).toBe(true))
      expect(formulas).toHaveLength(1)
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
      expect(conditionsOf(atlas)).toEqual([])
    })

    it('Conjure Elemental asks no token for a save as it is cast', async () => {
      const COLD = { kind: 'damage', formula: '8d8', damageType: 'cold' } as const
      const { atlas, formulas, onCast } = cast('Conjure Elemental', '60 feet', COLD, scriptedDice([{ die: 'd8', values: [5] }]), GOBLIN)
      await waitFor(() => expect(formulas).toEqual(['8d8']))
      expect(onCast).toHaveBeenCalledTimes(1)
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 40, max: 40 } })
      expect(conditionsOf(atlas)).toEqual([])
    })
  })

  describe('a smite on the token, its bane, its push and its critical (MYDND-417)', () => {
    const RADIANT = { kind: 'damage', formula: '2d8', damageType: 'radiant' } as const
    const THUNDER = { kind: 'damage', formula: '2d6', damageType: 'thunder' } as const
    const ZOMBIE = { statblockPath: 'bestiary/zombie.md' }
    const press = async (name: string, label: RegExp): Promise<void> => {
      const menu = await screen.findByRole('group', { name: `Cast ${name} at` })
      fireEvent.click(within(menu).getByRole('button', { name: label }))
    }

    it.each([
      ['its own dice off a goblin', GOBLIN, '2d8', [4, 6], 30, 'Gleaming Smite (10 radiant): Foe 30/40 HP.'],
      ['its own dice off a token with no note', {}, '2d8', [4, 6], 30, 'Gleaming Smite (10 radiant): Foe 30/40 HP.'],
      ['one more off a zombie', ZOMBIE, '3d8', [4, 6, 5], 25, 'Gleaming Smite (15 radiant): Foe 25/40 HP. 1d8 more: it is Undead.'],
    ])('takes %s, with no attack and no save', async (_, target, formula, values, left, said) => {
      const { atlas, formulas, onCast } = cast('Gleaming Smite', 'self', RADIANT, scriptedDice([{ die: 'd8', values }]), target)
      await choose('Gleaming Smite')
      await waitFor(() => expect(Notice.shown).toContain(said))
      expect(formulas).toEqual([formula])
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: left, max: 40 } })
      expect(onCast).toHaveBeenCalledTimes(1)
    })

    it('doubles every die on a critical hit, the extra one too, once the switch is pressed', async () => {
      const { atlas, formulas } = cast('Gleaming Smite', 'self', RADIANT, scriptedDice([{ die: 'd8', values: [3, 3, 3, 3, 3, 3] }]), ZOMBIE)
      await press('Gleaming Smite', /^Critical hit.*off/)
      await press('Gleaming Smite', /^Critical hit.*on/)
      await press('Gleaming Smite', /^Critical hit.*off/)
      await choose('Gleaming Smite')
      await waitFor(() =>
        expect(Notice.shown).toContain(
          'Gleaming Smite (18 radiant): Foe 22/40 HP. 1d8 more: it is Undead. Critical hit: the dice are doubled.',
        ),
      )
      expect(formulas).toEqual(['6d8'])
      expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 22, max: 40 } })
    })

    it('offers no critical to a spell that adds to no attack', async () => {
      cast('Inflict Wounds', 'touch', NECROTIC, scriptedDice([]), GOBLIN)
      const menu = await screen.findByRole('group', { name: 'Cast Inflict Wounds at' })
      expect(within(menu).queryByRole('button', { name: /Critical/ })).toBeNull()
      expect(within(menu).queryByRole('button', { name: /Push/ })).toBeNull()
    })

    const rolling = (d20: number, target: Record<string, unknown>) =>
      cast(
        'Rolling Smite',
        'self',
        THUNDER,
        scriptedDice([
          { die: 'd6', values: [3, 5] },
          { die: 'd20', values: [d20] },
        ]),
        { x: 140, ...target },
      )

    it('pushes on a failed save, a Huge creature too, and lands Prone', async () => {
      const { atlas } = rolling(2, { statblockPath: 'bestiary/giant.md' })
      await choose('Rolling Smite')
      await waitFor(() =>
        expect(Notice.shown).toContain('Rolling Smite (8 thunder, DC 14 STR): Foe failed (7) → 32/40 HP → Prone, Foe pushed 10 ft.'),
      )
      expect(atlas.tokens.foe.x).toBe(420)
      expect(atlas.tokens.foe.conditions).toEqual(['dnd5e-prone'])
    })

    it('hurts and does not push on a success', async () => {
      const { atlas } = rolling(19, GOBLIN)
      await choose('Rolling Smite')
      await waitFor(() => expect(Notice.shown).toContain('Rolling Smite (8 thunder, DC 14 STR): Foe saved (18) → 32/40 HP.'))
      expect(atlas.moves).toEqual([])
    })

    it('leaves the target where it stands with the push switched off', async () => {
      const { atlas } = rolling(2, GOBLIN)
      await press('Rolling Smite', /^Push 10 ft on a failed save.*on/)
      await choose('Rolling Smite')
      await waitFor(() => expect(Notice.shown).toContain('Rolling Smite (8 thunder, DC 14 STR): Foe failed (1) → 32/40 HP → Prone.'))
      expect(atlas.moves).toEqual([])
    })
  })

  it('an area with no save lands no condition: its note hangs it on a hit the cast does not roll', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const inflict = vi.fn()
    const area = parseSpellArea(
      'Sparks fill a 10-foot Emanation originating from you. Make a melee spell attack against a creature in it. On a hit, the target has the [[Blinded]] condition.',
    )!
    expect(area).toMatchObject({ save: null, conditions: ['blinded'] })
    await executeAreaCast({
      name: 'Sparks',
      current: {
        option: { label: 'Cast', detail: '', cost: {}, roll: null, rank: 1 },
        area,
        aim: {
          playClip: async () => undefined,
          targetsAt: () => [{ id: 'g', label: 'Goblin', feet: 5, hidden: false }],
          inflict,
        } as unknown as ReadyAreaAim,
        keep: false,
        pushing: false,
        applyingCondition: true,
        chosenCondition: null,
        includeCaster: false,
        cover: 'map',
      },
      placement: { placed: { shape: 'circle', points: [{ x: 0, y: 0 }, { x: 1, y: 0 }] }, clear: () => {}, remove: () => {} },
      saveDc: 14,
      roll: vi.fn(),
    })
    expect(Notice.shown).toHaveLength(1)
    expect(inflict).not.toHaveBeenCalled()
  })
})

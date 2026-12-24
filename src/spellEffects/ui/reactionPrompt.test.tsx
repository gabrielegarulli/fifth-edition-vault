import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { Notice } from '../../test-support/obsidian.stub.test'
import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { RollProvider } from '../../dice/ui/RollContext'
import * as beam from '../model/beam'
import { SHIELD_DEFAULT_LOOK } from '../model/reaction'
import { CastButton, type CastOption } from './CastButton'
import { SceneEffectsProvider } from './EffectPicker'
import { makeReactionCheck, ReactionPrompt } from './ReactionPrompt'
import { StrikeButton } from './StrikeButton'

type RollDice = (formula: string) => { total: number; rolls: { die: string; value: number }[] }

const ARCHMAGE_NOTE = [
  '---',
  'title: Archmage',
  'ac: 17',
  '---',
  '```statblock',
  'name: Archmage',
  'ac: 17',
  'reactions:',
  '  - name: "Protective Magic (3/Day)"',
  '    desc: "The archmage casts [[Counterspell]] or [[Shield]] in response to the spell\'s trigger."',
  '```',
].join('\n')

const KNIGHT_NOTE = [
  '---',
  'title: Knight',
  'ac: 18',
  '---',
  '```statblock',
  'name: Knight',
  'ac: 18',
  'stats: [16, 11, 14, 11, 11, 15]',
  'reactions:',
  '  - name: "Parry"',
  '    desc: "*Trigger:* The knight is hit by a melee attack roll while holding a weapon. *Response:* The knight adds 2 to its AC against that attack, possibly causing it to miss."',
  '```',
].join('\n')

const NOTES: Record<string, string> = {
  'bestiary/archmage.md': ARCHMAGE_NOTE,
  'bestiary/knight.md': KNIGHT_NOTE,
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
        file?.path === 'bestiary/archmage.md'
          ? { frontmatter: { ac: 17 } }
          : file?.path === 'bestiary/knight.md'
            ? { frontmatter: { ac: 18 } }
            : null,
    },
  } as unknown as ObsidianApp
}

function scriptedDice(script: { die: string; values: number[] }[]): { rollDice: RollDice; calls: string[] } {
  let index = 0
  const calls: string[] = []
  const rollDice: RollDice = formula => {
    calls.push(formula)
    const entry = script[index++] ?? { die: 'd20', values: [10] }
    const modMatch = /([+-]\d+)$/.exec(formula)
    const mod = modMatch ? Number(modMatch[1]) : 0
    const sum = entry.values.reduce((a, b) => a + b, 0)
    return { total: sum + mod, rolls: entry.values.map(value => ({ die: entry.die, value })) }
  }
  return { rollDice, calls }
}

const FIRE_BOLT_OPTION: CastOption = {
  label: 'Cast',
  detail: 'at will · 1d10',
  cost: { concentration: null },
  roll: { kind: 'damage', formula: '1d10', damageType: 'fire' },
  rank: 0,
}

const ELDRITCH_OPTION: CastOption = {
  label: 'Cast',
  detail: 'at will · 1d10',
  cost: { concentration: null },
  roll: { kind: 'damage', formula: '1d10', damageType: 'force' },
  rank: 0,
}

/** The Archmage's Counterspell is asked about first (MYDND-409); these suites are about what follows. */
const letItBeCast = async (): Promise<void> => {
  fireEvent.click(await screen.findByRole('button', { name: 'Let it be cast' }))
}

afterEach(() => {
  Notice.shown.length = 0
  vi.restoreAllMocks()
})

describe('ReactionPrompt before damage (MYDND-324)', () => {
  const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

  it('pauses before damage on a Shield-margin hit, plays Shield on accept, and skips damage & Push', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(900)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      arch: {
        name: 'Archmage',
        statblockPath: 'bestiary/archmage.md',
        x: 280,
        y: 0,
        resources: { hp: { current: 170, max: 170 } },
      },
    })
    // Attack d20=12 (+7 -> 19 vs AC 17, within +5 Shield margin); damage should never roll!
    const { rollDice, calls } = scriptedDice([
      { die: 'd20', values: [12] },
      { die: 'd10', values: [8] },
    ])

    render(
      <ObsidianProvider app={makeApp(atlas, rollDice)}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: {} }}>
            <ReactionPrompt />
            <CastButton
              name="Eldritch Blast"
              options={[ELDRITCH_OPTION]}
              busy={false}
              onCast={() => {}}
              character={CASTER}
              range="120 feet"
              attack={{ bonus: 7, characterLevel: 1 }}
              pushFeet={10}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Eldritch Blast' }))
    const menu = screen.getByRole('group', { name: 'Cast Eldritch Blast at' })
    fireEvent.click(within(menu).getByRole('button', { name: /Archmage/ }))
    await letItBeCast()

    // Prompt appears BEFORE damage rolls, HP changes, or Push happens.
    const prompt = await screen.findByRole('alert', { name: 'Reaction prompt' })
    expect(prompt.textContent).toContain('Archmage')
    expect(prompt.textContent).toContain('19')
    expect(prompt.textContent).toContain('17')
    expect(calls).toHaveLength(1)
    expect((atlas.tokens.arch.resources as { hp: { current: number } }).hp.current).toBe(170)
    expect(atlas.moves).toEqual([])

    // Accept Shield: plays Shield circle (untracked) + deflected bolt, skips damage & Push.
    fireEvent.click(within(prompt).getByRole('button', { name: /Use Shield \(\+5 AC → 22\) · 3\/Day/ }))

    await waitFor(() => {
      expect(Notice.shown.some(n => n.includes('Archmage blocked with Shield'))).toBe(true)
    })
    expect(screen.queryByRole('alert', { name: 'Reaction prompt' })).toBeNull()
    expect(calls).toHaveLength(1) // damage never rolled
    expect((atlas.tokens.arch.resources as { hp: { current: number } }).hp.current).toBe(170)
    expect(atlas.moves).toEqual([])
    expect(atlas.drawn.some(m => m.shape === 'circle' && m.effect === SHIELD_DEFAULT_LOOK.look && m.color === SHIELD_DEFAULT_LOOK.color)).toBe(true)
    expect(atlas.tracking.every(t => t === 'untracked')).toBe(true)
    expect(atlas.tracking.length).toBeGreaterThanOrEqual(2)
  })

  it('proceeds with normal hit, damage, and Push when the GM declines Shield', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      arch: {
        name: 'Archmage',
        statblockPath: 'bestiary/archmage.md',
        x: 280,
        y: 0,
        resources: { hp: { current: 170, max: 170 } },
      },
    })
    const { rollDice } = scriptedDice([
      { die: 'd20', values: [12] }, // 12 + 7 = 19 vs AC 17
      { die: 'd10', values: [9] },
    ])

    render(
      <ObsidianProvider app={makeApp(atlas, rollDice)}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: {} }}>
            <ReactionPrompt />
            <CastButton
              name="Fire Bolt"
              options={[FIRE_BOLT_OPTION]}
              busy={false}
              onCast={() => {}}
              character={CASTER}
              range="120 feet"
              attack={{ bonus: 7, characterLevel: 1 }}
              pushFeet={10}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Fire Bolt' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Cast Fire Bolt at' })).getByRole('button', { name: /Archmage/ }))
    await letItBeCast()

    const prompt = await screen.findByRole('alert', { name: 'Reaction prompt' })
    fireEvent.click(within(prompt).getByRole('button', { name: 'Let it hit' }))

    await waitFor(() => {
      expect(Notice.shown.some(n => n.includes('Fire Bolt: hit, 9 damage'))).toBe(true)
    })
    expect((atlas.tokens.arch.resources as { hp: { current: number } }).hp.current).toBe(161)
    expect(atlas.moves).toHaveLength(1)
  })

  it('prompts Parry on a melee Strike and skips Topple when accepted, but ignores Parry on a ranged Strike', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const makeScene = () =>
      fakeAtlas({
        ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
        knight: {
          name: 'Knight',
          statblockPath: 'bestiary/knight.md',
          x: 140,
          y: 0,
          resources: { hp: { current: 52, max: 52 } },
        },
      })

    // 1. Melee Strike with Topple: 13 + 6 = 19 vs AC 18 (within Parry +2 margin)
    const meleeAtlas = makeScene()
    const meleeDice = scriptedDice([
      { die: 'd20', values: [13] },
      { die: 'd8', values: [6] },
    ])
    const { unmount } = render(
      <ObsidianProvider app={makeApp(meleeAtlas, meleeDice.rollDice)}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: {} }}>
            <ReactionPrompt />
            <StrikeButton
              name="Battleaxe"
              bonus={6}
              damage={[{ formula: '1d8+4', type: 'slashing' }]}
              swing={{ weapon: { name: 'Battleaxe', itemType: 'Melee Weapon', category: 'martial' } }}
              rollTarget={{ kind: 'attack' }}
              character={CASTER}
              toppleDc={15}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Strike with Battleaxe' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Strike with Battleaxe at' })).getByRole('button', { name: /Knight/ }))

    const prompt = await screen.findByRole('alert', { name: 'Reaction prompt' })
    fireEvent.click(within(prompt).getByRole('button', { name: /Use Parry \(\+2 AC → 20\)/ }))

    await waitFor(() => {
      expect(Notice.shown.some(n => n.includes('Knight blocked with Parry'))).toBe(true)
    })
    expect(meleeDice.calls).toHaveLength(1) // no damage roll, no Topple CON save
    expect((meleeAtlas.tokens.knight.resources as { hp: { current: number } }).hp.current).toBe(52)
    expect(meleeAtlas.conditionWrites).toEqual([])
    unmount()
    Notice.shown.length = 0

    // 2. Ranged Strike (Longbow) vs Knight: 13 + 6 = 19 vs AC 18 -> Parry is melee-only, so NO prompt!
    const rangedAtlas = makeScene()
    const rangedDice = scriptedDice([
      { die: 'd20', values: [13] },
      { die: 'd8', values: [5] },
    ])
    render(
      <ObsidianProvider app={makeApp(rangedAtlas, rangedDice.rollDice)}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: {} }}>
            <ReactionPrompt />
            <StrikeButton
              name="Longbow"
              bonus={6}
              damage={[{ formula: '1d8+3', type: 'piercing' }]}
              range="150/600 ft"
              swing={{ weapon: { name: 'Longbow', itemType: 'Ranged Weapon', category: 'martial' } }}
              rollTarget={{ kind: 'attack' }}
              character={CASTER}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Strike with Longbow' }))
    fireEvent.click(within(screen.getByRole('group', { name: 'Strike with Longbow at' })).getByRole('button', { name: /Knight/ }))

    await waitFor(() => {
      expect(Notice.shown.some(n => n.includes('Longbow: hit, 8 damage'))).toBe(true)
    })
    expect(screen.queryByRole('alert', { name: 'Reaction prompt' })).toBeNull()
    expect((rangedAtlas.tokens.knight.resources as { hp: { current: number } }).hp.current).toBe(44)
  })

  it('carries accepted Shield +5 AC across a multi-beam Eldritch Blast without re-prompting', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      arch: {
        name: 'Archmage',
        statblockPath: 'bestiary/archmage.md',
        x: 280,
        y: 0,
        resources: { hp: { current: 170, max: 170 } },
      },
    })
    // Level 5 Eldritch Blast = 2 beams:
    // Beam 1: d20=12 (+7 -> 19 vs AC 17 -> Shield prompts -> accepted, AC now 22)
    // Beam 2: d20=14 (+7 -> 21 vs boosted AC 22 -> misses automatically without re-prompting)
    const { rollDice, calls } = scriptedDice([
      { die: 'd20', values: [12] },
      { die: 'd20', values: [14] },
    ])

    render(
      <ObsidianProvider app={makeApp(atlas, rollDice)}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: {} }}>
            <ReactionPrompt />
            <CastButton
              name="Eldritch Blast"
              options={[ELDRITCH_OPTION]}
              busy={false}
              onCast={() => {}}
              character={CASTER}
              range="120 feet"
              attack={{ bonus: 7, characterLevel: 5 }}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Eldritch Blast' }))
    const menu = screen.getByRole('group', { name: 'Cast Eldritch Blast at' })
    fireEvent.click(within(menu).getByRole('button', { name: /Archmage/ }))
    fireEvent.click(within(menu).getByRole('button', { name: /Archmage/ }))
    await letItBeCast()

    const prompt = await screen.findByRole('alert', { name: 'Reaction prompt' })
    fireEvent.click(within(prompt).getByRole('button', { name: /Use Shield \(\+5 AC → 22\)/ }))

    await waitFor(() => {
      expect(Notice.shown.some(n => n.includes('0 of 2 hit') && n.includes('Archmage blocked with Shield'))).toBe(true)
    })
    expect(screen.queryByRole('alert', { name: 'Reaction prompt' })).toBeNull()
    expect(calls).toHaveLength(2) // two attacks, zero damage rolls
    expect((atlas.tokens.arch.resources as { hp: { current: number } }).hp.current).toBe(170)
  })

  it('waits for an accepted Shield circle and deflected bolt to clear before a later beam writes HP (MYDND-329)', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(1200)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      arch: {
        name: 'Archmage',
        statblockPath: 'bestiary/archmage.md',
        x: 280,
        y: 0,
        resources: { hp: { current: 170, max: 170 } },
      },
    })
    const measuresAtHurt: number[] = []
    let updates = 0
    atlas.store.subscribe(() => {
      if (atlas.updates.length === updates) return
      updates = atlas.updates.length
      measuresAtHurt.push(Object.keys(atlas.measures).length)
    })
    // Beam 1: d20=12 (+7 -> 19 vs AC 17 -> Shield accepted, +5 -> 22)
    // Beam 2: d20=20 (crit past Shield -> 2d10 = 14 damage)
    const { rollDice } = scriptedDice([
      { die: 'd20', values: [12] },
      { die: 'd20', values: [20] },
      { die: 'd10', values: [7, 7] },
    ])

    render(
      <ObsidianProvider app={makeApp(atlas, rollDice)}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: {} }}>
            <ReactionPrompt />
            <CastButton
              name="Eldritch Blast"
              options={[ELDRITCH_OPTION]}
              busy={false}
              onCast={() => {}}
              character={CASTER}
              range="120 feet"
              attack={{ bonus: 7, characterLevel: 5 }}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Eldritch Blast' }))
    const menu = screen.getByRole('group', { name: 'Cast Eldritch Blast at' })
    fireEvent.click(within(menu).getByRole('button', { name: /Archmage/ }))
    fireEvent.click(within(menu).getByRole('button', { name: /Archmage/ }))
    await letItBeCast()

    const prompt = await screen.findByRole('alert', { name: 'Reaction prompt' })
    fireEvent.click(within(prompt).getByRole('button', { name: /Use Shield \(\+5 AC → 22\)/ }))

    await waitFor(
      () => {
        expect(Notice.shown.some(n => n.includes('1 of 2 hit') && n.includes('Archmage blocked with Shield'))).toBe(true)
      },
      { timeout: 6000 },
    )
    expect((atlas.tokens.arch.resources as { hp: { current: number } }).hp.current).toBe(156)
    expect(measuresAtHurt).toEqual([0])
    expect(atlas.measures).toEqual({})
  }, 10_000)
})

describe('makeReactionCheck', () => {
  it('turns the hit into a miss when the Shield look cannot be drawn', async () => {
    const shield = { name: 'Shield', bonus: 5, meleeOnly: false, untilNextTurn: true, detail: null, look: SHIELD_DEFAULT_LOOK }
    const react = makeReactionCheck({
      aim: {
        reactionsOf: () => Promise.resolve([shield]),
        playReaction: () => {
          throw new Error('addMeasure refused')
        },
      },
      attackName: 'Fire Bolt',
      askReaction: () => Promise.resolve(shield),
    })
    await expect(react?.({ targetId: 'arch', label: 'Archmage', total: 18, ac: 17, attackKind: 'ranged' })).resolves.toEqual({
      accepted: true,
      name: 'Shield',
      bonus: 5,
      untilNextTurn: true,
    })
  })
})

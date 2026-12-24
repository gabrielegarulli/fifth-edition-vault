import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { Notice } from '../../test-support/obsidian.stub.test'
import { fakeAtlas, type FakeAtlasOptions } from '../../test-support/atlasScene.stub.test'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { RollProvider } from '../../dice/ui/RollContext'
import { COVER_FEATS } from '../../platform'
import * as beam from '../model/beam'
import { CastButton, type CastOption } from './CastButton'
import { SceneEffectsProvider } from './EffectPicker'
import { ReactionPrompt } from './ReactionPrompt'
import { StrikeButton } from './StrikeButton'

/**
 * Counterspell, cover and Include caster from the sheet's own buttons
 * (MYDND-409), against the fake scene.
 */

const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

const mage = (dc: number | null): string =>
  [
    '```statblock',
    'stats: [9, 14, 11, 17, 12, 11]',
    'actions:',
    '  - name: "Spellcasting"',
    `    desc: "It casts one of these${dc === null ? '' : ` (spell save DC ${dc})`}."`,
    'reactions:',
    '  - name: "Counterspell (2/Day)"',
    '    desc: "The mage casts [[Counterspell]]."',
    '```',
  ].join('\n')

const NOTES: Record<string, string> = {
  'spells/fireball.md':
    'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
  'spells/spirit-guardians.md':
    'Protective spirits flit around you in a 15-foot Emanation for the duration. Each creature makes a Wisdom saving throw, taking 3d8 Radiant damage on a failed save or half as much damage on a successful one.',
  'spells/sacred-flame.md':
    'The target must succeed on a Dexterity saving throw or take 1d8 Radiant damage. The target gains no benefit from Half Cover or Three-Quarters Cover for this save.',
  'spells/counterspell.md':
    'You attempt to interrupt a creature in the process of casting a spell. The creature makes a Constitution saving throw. On a failed save, the spell dissipates with no effect.',
  'bestiary/mage.md': mage(14),
  'bestiary/second-mage.md': mage(16),
  'bestiary/hedge-mage.md': mage(null),
  'bestiary/goblin.md': '```statblock\nac: 15\nstats: [8, 14, 10, 10, 8, 8]\n```',
  'characters/Ilse.md': '```charsheet\nname: "Ilse"\nsaves:\n  - label: "CON"\n    total: 2\n  - label: "WIS"\n    total: 1\n```',
}

function appOf(atlas: ReturnType<typeof fakeAtlas>, faces: number[], labels: string[] = []): ObsidianApp {
  const events = { on: () => ({}), offref: () => {} }
  const rollDice = (formula: string, source?: { abilityName?: string }) => {
    labels.push(source?.abilityName ?? formula)
    const value = faces.shift() ?? 10
    const mod = Number(/([+-]\d+)$/.exec(formula)?.[1] ?? 0)
    return { total: value + mod, rolls: [{ die: /d\d+/.exec(formula)?.[0] ?? 'd20', value }] }
  }
  const scene = {
    view: {
      ...atlas.leaf.view,
      serviceManager: { ...atlas.leaf.view.serviceManager, getToolController: () => ({ getDiceTool: () => ({ rollDice }) }) },
    },
  }
  return {
    plugins: { plugins: { 'atlas-vtt': {} } },
    workspace: { ...events, getLeavesOfType: (type: string) => (type === 'atlas-vtt' ? [scene] : []) },
    vault: {
      ...events,
      getFileByPath: (path: string) => (path in NOTES ? { path } : null),
      cachedRead: async (file: { path: string }) => NOTES[file.path],
    },
    metadataCache: { ...events, getFileCache: () => null },
  } as unknown as ObsidianApp
}

const ilse = { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0, resources: { hp: { current: 30, max: 30 } } }
const enemy = (name: string, note: string, x: number, more: Record<string, unknown> = {}) => ({
  name,
  statblockPath: `bestiary/${note}.md`,
  x,
  y: 0,
  resources: { hp: { current: 20, max: 20 } },
  ...more,
})

const slot = (roll: CastOption['roll'], concentration: string | null = null): CastOption => ({
  label: 'Cast at 3rd',
  detail: '2 left',
  cost: { slot: { rank: 3, max: 2 }, concentration },
  roll,
  rank: 3,
})
const FIREBALL = slot({ kind: 'damage', formula: '1d6', damageType: 'fire' })
const HASTE = slot(null, 'Haste')

const show = (app: ObsidianApp, children: ReactNode, feats: string[] = []) =>
  render(
    <ObsidianProvider app={app}>
      <RollProvider>
        <SceneEffectsProvider value={{ assigned: {}, feats }}>
          <ReactionPrompt />
          {children}
        </SceneEffectsProvider>
      </RollProvider>
    </ObsidianProvider>,
  )

const cast = (props: Partial<ComponentProps<typeof CastButton>> & { name: string; options: CastOption[] }) => (
  <CastButton busy={false} onCast={() => {}} character={CASTER} saveDc={15} {...props} />
)

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
/** Each roll waits for Atlas' dice to show, so a cast of several outlasts the default second. */
const said = (text: string) =>
  waitFor(() => expect(Notice.shown.some(n => n.includes(text)), Notice.shown.join(' | ')).toBe(true), { timeout: 4000 })

beforeEach(() => {
  Notice.shown.length = 0
  vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('an opponent counters a cast (MYDND-409)', () => {
  const haste = (tokens: Record<string, Record<string, unknown>>, faces: number[], option: CastOption = HASTE) => {
    const onCast = vi.fn()
    const labels: string[] = []
    show(appOf(fakeAtlas(tokens), faces, labels), cast({ name: 'Haste', options: [option], onCast }))
    press('Cast Haste')
    return { onCast, labels }
  }

  it('asks before the slot is spent, and a failed save loses the spell and keeps the slot', async () => {
    const { onCast, labels } = haste({ ilse, mage: enemy('Mage', 'mage', 280) }, [5])
    const prompt = await screen.findByRole('alert', { name: 'Reaction prompt' })
    expect(prompt.textContent).toContain('Mage is within 60 ft and can counter Ilse’s Haste')
    expect(onCast).not.toHaveBeenCalled()
    fireEvent.click(within(prompt).getByRole('button', { name: 'Use Counterspell (DC 14 CON) · 2/Day' }))
    await said('Mage countered Haste: Ilse failed the save (7 vs DC 14). The slot is kept.')
    expect(labels).toEqual(['Ilse CON save vs Counterspell (DC 14)'])
    expect(onCast).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert', { name: 'Reaction prompt' })).toBeNull()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cast Haste' }).hasAttribute('disabled')).toBe(false))
  })

  it('casts it where the save holds, and where the GM lets it be', async () => {
    const saved = haste({ ilse, mage: enemy('Mage', 'mage', 280) }, [12])
    fireEvent.click(await screen.findByRole('button', { name: /Use Counterspell/ }))
    await waitFor(() => expect(saved.onCast).toHaveBeenCalledExactlyOnceWith(HASTE.cost))
    expect(Notice.shown[0]).toContain("Ilse saved against Mage's Counterspell (14 vs DC 14)")
  })

  it('spends the slot when it is let be, with no save rolled', async () => {
    const { onCast, labels } = haste({ ilse, mage: enemy('Mage', 'mage', 280) }, [1])
    fireEvent.click(await screen.findByRole('button', { name: 'Let it be cast' }))
    await waitFor(() => expect(onCast).toHaveBeenCalledExactlyOnceWith(HASTE.cost))
    expect(labels).toEqual([])
  })

  it('offers the next one its own Counterspell after a save against the first', async () => {
    const { onCast } = haste({ ilse, far: enemy('Second', 'second-mage', 560), mage: enemy('Mage', 'mage', 280) }, [12, 12])
    fireEvent.click(await screen.findByRole('button', { name: /DC 14 CON/ }))
    fireEvent.click(await screen.findByRole('button', { name: /DC 16 CON/ }))
    await said('Second countered Haste')
    expect(onCast).not.toHaveBeenCalled()
  })

  it('still spends a free use, without its concentration, since only a slot is kept', async () => {
    const free: CastOption = { ...HASTE, cost: { use: { key: 'haste', max: 1 }, concentration: 'Haste' } }
    const { onCast } = haste({ ilse, mage: enemy('Mage', 'mage', 280) }, [1], free)
    fireEvent.click(await screen.findByRole('button', { name: /Use Counterspell/ }))
    await waitFor(() => expect(onCast).toHaveBeenCalledExactlyOnceWith({ use: { key: 'haste', max: 1 } }))
  })

  it('spends nothing where the note gives no DC to roll against', async () => {
    const { onCast, labels } = haste({ ilse, mage: enemy('Hedge Mage', 'hedge-mage', 280) }, [1])
    fireEvent.click(await screen.findByRole('button', { name: /no DC in its note/ }))
    await said('Nothing was spent')
    expect(labels).toEqual([])
    expect(onCast).not.toHaveBeenCalled()
  })

  it.each([
    ['too far away', { x: 2100 }],
    ['on the character\'s side', { side: 'players' }],
    ['Incapacitated', { conditions: ['dnd5e-stunned'] }],
    ['off the map', { offMap: true }],
  ])('casts at once with the only one %s', (_, more) => {
    const { onCast } = haste({ ilse, mage: enemy('Mage', 'mage', 280, more) }, [])
    expect(onCast).toHaveBeenCalledExactlyOnceWith(HASTE.cost)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('casts without asking where nobody near has it', async () => {
    const { onCast } = haste({ ilse, goblin: enemy('Goblin', 'goblin', 280) }, [])
    await waitFor(() => expect(onCast).toHaveBeenCalledExactlyOnceWith(HASTE.cost))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('takes a kept Emanation off the map again when it is countered', async () => {
    const atlas = fakeAtlas({ ilse, mage: enemy('Mage', 'mage', 280) })
    const onCast = vi.fn()
    show(
      appOf(atlas, [1]),
      cast({ name: 'Spirit Guardians', options: [slot(null, 'Spirit Guardians')], onCast, range: 'Self', spellPath: 'spells/spirit-guardians.md', duration: 'Concentration, up to 10 minutes' }),
    )
    press('Cast Spirit Guardians')
    await screen.findByRole('group', { name: 'Place Spirit Guardians' })
    press('Cast 15 ft Emanation around Ilse')
    fireEvent.click(await screen.findByRole('button', { name: /Use Counterspell/ }))
    await said('Mage countered Spirit Guardians')
    expect(atlas.measures).toEqual({})
    expect(onCast).not.toHaveBeenCalled()
    expect(atlas.tokens.mage.resources).toEqual({ hp: { current: 20, max: 20 } })
  })
})

describe("a character's own Counterspell", () => {
  it('has its target make the Constitution save, and says what a failure loses', async () => {
    show(
      appOf(fakeAtlas({ ilse, goblin: enemy('Goblin', 'goblin', 280) }), [4]),
      cast({ name: 'Counterspell', options: [slot(null)], range: '60 feet', spellPath: 'spells/counterspell.md' }),
    )
    press('Cast Counterspell')
    fireEvent.click(within(await screen.findByRole('group', { name: 'Cast Counterspell at' })).getByRole('button', { name: /Goblin/ }))
    await said('Goblin failed (4). Its spell is lost, and the slot kept.')
  })
})

describe('cover from the sheet (MYDND-409)', () => {
  const rubble = {
    polygon: [{ x: 100, y: -70 }, { x: 150, y: -70 }, { x: 150, y: 70 }, { x: 100, y: 70 }],
    terrain: { cover: 'half' },
  }
  const covered = (tokens: Record<string, Record<string, unknown>>) => {
    const options: FakeAtlasOptions = { state: { objects: { tokens, measures: {}, mapFeatures: { rubble } } } }
    return fakeAtlas(tokens, options)
  }
  const strike = <StrikeButton name="Longbow" bonus={5} damage={[]} range="150/600 ft" rollTarget={{ kind: 'attack' }} character={CASTER} />

  it('raises the AC a strike is judged by, shown on the target and changed by the switch', async () => {
    const tokens = { ilse, goblin: enemy('Goblin', 'goblin', 280) }
    show(appOf(covered(tokens), [11, 11]), strike)
    press('Strike with Longbow')
    // 11 + 5 is 16: over its AC of 15, and under it with Half Cover.
    press(/Goblin.*Half Cover/)
    await said('Longbow: missed. Goblin had Half Cover (AC 17)')

    await waitFor(() => expect(screen.getByRole('button', { name: 'Strike with Longbow' }).hasAttribute('disabled')).toBe(false))
    press('Strike with Longbow')
    press(/^Cover.*as marked on the map/)
    expect(screen.getByRole('button', { name: /^Cover/ }).textContent).toContain('none')
    fireEvent.click(screen.getByRole('button', { name: /Goblin/ }))
    await said('Longbow: hit')
  })

  // The SRD edition has no such feat.
  const rangedFeat = COVER_FEATS['ranged-weapon']
  it.skipIf(!rangedFeat)('starts at none for a feat that ignores it', () => {
    show(appOf(covered({ ilse, goblin: enemy('Goblin', 'goblin', 280) }), []), strike, [String(rangedFeat)])
    press('Strike with Longbow')
    expect(screen.getByRole('button', { name: /^Cover/ }).textContent).toContain('none')
    expect(screen.getByRole('button', { name: /Goblin/ }).textContent).not.toContain('Cover')
  })

  it('raises a Dexterity save, and never against Sacred Flame', async () => {
    const tokens = { ilse, goblin: enemy('Goblin', 'goblin', 280) }
    show(
      appOf(covered(tokens), []),
      cast({ name: 'Sacred Flame', options: [{ ...FIREBALL, rank: 0, cost: {} }], range: '60 feet', spellPath: 'spells/sacred-flame.md' }),
    )
    press('Cast Sacred Flame')
    await screen.findByRole('group', { name: 'Cast Sacred Flame at' })
    expect(screen.getByRole('button', { name: /^Cover/ }).textContent).toContain('none')
  })

  it('is taken from where an area starts, by the switch where the GM sets it', async () => {
    const tokens = { ilse, goblin: enemy('Goblin', 'goblin', 280) }
    const atlas = covered(tokens)
    show(
      appOf(atlas, [6, 11]),
      cast({ name: 'Fireball', options: [FIREBALL], range: '150 feet', spellPath: 'spells/fireball.md', duration: 'Instantaneous' }),
    )
    press('Cast Fireball')
    await screen.findByRole('group', { name: 'Place Fireball' })
    // Beside the goblin and past the rubble, the map gives it none; the GM says otherwise.
    press(/^Cover/)
    press(/^Cover/)
    expect(screen.getByRole('button', { name: /^Cover/ }).textContent).toContain('Half Cover (+2)')
    press('Place 20 ft Sphere on the map')
    atlas.click(280, 0)
    // 11, +2 for its Dexterity, +2 for the cover: 15, which saves.
    await said('Goblin saved (15, Half Cover)')
  })
})

describe('Include caster (MYDND-409)', () => {
  const guardians = async (include: boolean) => {
    const atlas = fakeAtlas({ ilse, goblin: enemy('Goblin', 'goblin', 280) })
    show(
      appOf(atlas, [8, 1, 1]),
      cast({
        name: 'Spirit Guardians',
        options: [slot({ kind: 'damage', formula: '1d8', damageType: 'radiant' })],
        range: 'Self',
        spellPath: 'spells/spirit-guardians.md',
        duration: 'Concentration, up to 10 minutes',
      }),
    )
    press('Cast Spirit Guardians')
    await screen.findByRole('group', { name: 'Place Spirit Guardians' })
    expect(screen.getByRole('button', { name: /^Include Ilse/ }).textContent).toContain('off')
    if (include) press(/^Include Ilse/)
    press('Cast 15 ft Emanation around Ilse')
    await said('Spirit Guardians (8 radiant')
    expect(Object.values(atlas.measures)).toMatchObject([{ follows: 'ilse', anchor: { x: 0, y: 0, rotation: 0 } }])
    return Notice.shown.find(n => n.startsWith('Spirit Guardians')) ?? ''
  }

  it('leaves the caster out until it is switched on', async () => {
    expect(await guardians(false)).not.toContain('Ilse')
  })

  it('takes the caster in once it is', async () => {
    expect(await guardians(true)).toContain('Ilse failed')
  })
})

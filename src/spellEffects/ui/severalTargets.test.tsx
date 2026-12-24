import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { RollProvider } from '../../dice/ui/RollContext'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { fakeAtlas, type FakeAtlasOptions } from '../../test-support/atlasScene.stub.test'
import { Notice } from '../../test-support/obsidian.stub.test'
import * as beam from '../model/beam'
import { CastButton, type CastOption } from './CastButton'

const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

const NOTES: Record<string, string> = {
  'spells/chain-lightning.md':
    'You launch a lightning bolt toward a target you can see within range. Three bolts then leap from that target to as many as three other targets of your choice, each of which must be within 30 feet of the first target.\n\nEach target makes a Dexterity saving throw, taking 10d8 Lightning damage on a failed save or half as much damage on a successful one.\n\n**Using a Higher-Level Spell Slot.** One additional bolt leaps from the first target to another target for each spell slot level above 6.',
  'spells/hold-person.md':
    'Choose a Humanoid that you can see within range. The target must succeed on a Wisdom saving throw or have the [[Paralyzed]] condition for the duration.\n\n**Using a Higher-Level Spell Slot.** You can target one additional Humanoid for each spell slot level above 2.',
  'bestiary/goblin.md': '```statblock\nstats: [8, 14, 10, 10, 8, 8]\n```',
}

/** A square is 140 px and 5 ft. The first five stand within 30 ft of the ogre; the wolf is 35 ft from it. */
const foe = (name: string, squares: number, row = 0) => ({
  name,
  statblockPath: 'bestiary/goblin.md',
  x: squares * 140,
  y: row * 140,
  resources: { hp: { current: 60, max: 60 } },
})
const scene = () => ({
  ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
  ogre: foe('Ogre', 4),
  bat: foe('Bat', 6),
  cat: foe('Cat', 8),
  dog: foe('Dog', 10),
  elk: foe('Elk', 4, 3),
  wolf: foe('Wolf', 11),
})
type Scene = Record<string, ReturnType<typeof foe> | { name: string; notePath: string; x: number; y: number }>

/** The faces each roll shows, in order; every formula asked for is kept. */
function dice(...script: number[][]) {
  const formulas: string[] = []
  return {
    formulas,
    rollDice(formula: string) {
      const values = script[formulas.length] ?? [10]
      formulas.push(formula)
      const mod = Number(/([+-]\d+)$/.exec(formula)?.[1] ?? 0)
      return { total: values.reduce((a, b) => a + b, 0) + mod, rolls: values.map(value => ({ die: formula.includes('d20') ? 'd20' : 'd8', value })) }
    },
  }
}
const FORTY = [4, 4, 4, 4, 4, 4, 4, 4, 4, 4]

function cast(name: string, rank: number, rolls: ReturnType<typeof dice>, tokens: Scene = scene(), options: FakeAtlasOptions = {}) {
  const atlas = fakeAtlas(tokens, options)
  const damage = name === 'Chain Lightning'
  const option: CastOption = {
    label: `Cast at ${rank}`,
    detail: '1 left',
    cost: { slot: { rank, max: 1 }, concentration: null },
    roll: damage ? { kind: 'damage', formula: '10d8', damageType: 'lightning' } : null,
    rank,
  }
  const events = { on: () => ({}), offref: () => {} }
  const view = {
    ...atlas.leaf.view,
    serviceManager: { ...atlas.leaf.view.serviceManager, getToolController: () => ({ getDiceTool: () => ({ rollDice: rolls.rollDice }) }) },
  }
  const app = {
    plugins: { plugins: { 'atlas-vtt': {} } },
    workspace: { ...events, getLeavesOfType: (type: string) => (type === 'atlas-vtt' ? [{ view }] : []) },
    vault: {
      ...events,
      getFileByPath: (path: string) => (path in NOTES ? { path, basename: path } : null),
      cachedRead: async (file: { path: string }) => NOTES[file.path],
    },
    metadataCache: { ...events, getFileCache: () => null },
  } as unknown as ObsidianApp
  const onCast = vi.fn()
  render(
    <ObsidianProvider app={app}>
      <RollProvider>
        <CastButton
          name={name}
          options={[option]}
          busy={false}
          onCast={onCast}
          character={CASTER}
          range={damage ? '150 feet' : '60 feet'}
          spellPath={`spells/${name.toLowerCase().replace(' ', '-')}.md`}
          damageTypes={damage ? ['lightning'] : []}
          saveDc={15}
        />
      </RollProvider>
    </ObsidianProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: `Cast ${name}` }))
  return { atlas, onCast, menu: () => screen.findByRole('group', { name: `Cast ${name} at` }) }
}

const row = (menu: HTMLElement, name: RegExp): HTMLElement => within(menu).getByRole('button', { name })
const hp = (atlas: ReturnType<typeof fakeAtlas>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(atlas.tokens).flatMap(([id, token]) => {
      const left = (token.resources as { hp?: { current: number } } | undefined)?.hp?.current
      return left === undefined ? [] : [[id, left]]
    }),
  )
const summary = (start: string) => waitFor(() => expect(Notice.shown.some(m => m.startsWith(start))).toBe(true), { timeout: 4000 }).then(() => Notice.shown.find(m => m.startsWith(start)) ?? '')

beforeEach(() => {
  vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
})
afterEach(() => {
  Notice.shown.length = 0
  vi.restoreAllMocks()
})

describe('one cast at several targets, each with its own save (MYDND-419)', () => {
  it('asks Chain Lightning for four, rolls the damage once and a save each, and halves on a success', async () => {
    // The saves are d20+2 against DC 15: fail, succeed, fail, succeed.
    const rolls = dice(FORTY, [3], [18], [4], [13])
    const { atlas, onCast, menu } = cast('Chain Lightning', 6, rolls)
    const list = await menu()
    expect(list.textContent).toContain('Target 1 of 4')
    fireEvent.click(row(list, /Ogre/))
    expect(list.textContent).toContain('Target 2 of 4')
    fireEvent.click(row(list, /^Bat/))
    fireEvent.click(row(list, /^Cat/))
    expect(onCast).not.toHaveBeenCalled()
    fireEvent.click(row(list, /^Dog/))

    const said = await summary('Chain Lightning (40 lightning')
    expect(rolls.formulas).toEqual(['10d8', '1d20+2', '1d20+2', '1d20+2', '1d20+2'])
    expect(hp(atlas)).toEqual({ ogre: 20, bat: 40, cat: 20, dog: 40, elk: 60, wolf: 60 })
    expect(onCast).toHaveBeenCalledTimes(1)
    expect(said).toContain('Ogre failed (5)')
    expect(said).toContain('Bat saved (20)')
    expect(screen.queryByRole('group', { name: 'Cast Chain Lightning at' })).toBeNull()
  })

  it('refuses a token twice, and one over 30 ft from the first, and keeps both in reach of Tab', async () => {
    const { atlas, onCast, menu } = cast('Chain Lightning', 6, dice())
    const list = await menu()
    row(list, /Ogre/).focus()
    fireEvent.click(row(list, /Ogre/))
    const ogre = row(list, /^Ogre/)
    expect(document.activeElement).toBe(ogre)
    const wolf = row(list, /Wolf/)
    expect(ogre.textContent).toContain('already a target')
    expect(wolf.textContent).toContain('over 30 ft from the first target')
    expect([ogre, wolf].map(b => [b.getAttribute('aria-disabled'), (b as HTMLButtonElement).disabled])).toEqual([
      ['true', false],
      ['true', false],
    ])
    fireEvent.click(ogre)
    fireEvent.click(wolf)
    expect(list.textContent).toContain('Target 2 of 4')
    expect(row(list, /^Dog/).getAttribute('aria-disabled')).toBeNull()
    expect(onCast).not.toHaveBeenCalled()
    expect(hp(atlas).ogre).toBe(60)
  })

  it('stops with fewer when told to', async () => {
    const { atlas, menu } = cast('Chain Lightning', 6, dice(FORTY, [3], [3]))
    const list = await menu()
    expect(within(list).queryByRole('button', { name: /Cast at/ })).toBeNull()
    fireEvent.click(row(list, /Ogre/))
    expect(row(list, /Cast at Ogre only/)).toBeTruthy()
    fireEvent.click(row(list, /^Bat/))
    fireEvent.click(row(list, /Cast at these 2/))
    await summary('Chain Lightning (40 lightning')
    expect(hp(atlas)).toEqual({ ogre: 20, bat: 20, cat: 60, dog: 60, elk: 60, wolf: 60 })
  })

  it('casts without asking again once nobody is left within reach', async () => {
    const { ilse, ogre, bat, wolf } = scene()
    const { atlas, menu } = cast('Chain Lightning', 6, dice(FORTY, [3], [3]), { ilse, ogre, bat, wolf })
    const list = await menu()
    fireEvent.click(row(list, /Ogre/))
    fireEvent.click(row(list, /^Bat/))
    await summary('Chain Lightning (40 lightning')
    expect(hp(atlas)).toEqual({ ogre: 20, bat: 20, wolf: 60 })
  })

  it('has one more bolt for each slot level', async () => {
    const { menu } = cast('Chain Lightning', 8, dice())
    expect((await menu()).textContent).toContain('Target 1 of 6')
  })

  it('takes them from the map: says why one is refused, asks again, and casts on Enter', async () => {
    const { atlas, onCast, menu } = cast('Chain Lightning', 6, dice(FORTY, [3], [18]))
    fireEvent.click(row(await menu(), /Click a token on the map/))
    // With nobody chosen yet, Enter is no answer.
    atlas.press('Enter')
    atlas.select('ogre')
    atlas.select('wolf')
    expect(Notice.shown).toContain('Chain Lightning: Wolf is over 30 ft from the first target.')
    expect(Notice.shown.at(-1)).toBe('Chain Lightning: click the target on the map (2 of 4). Enter to cast at the 1 chosen, Esc to stop.')
    atlas.select('bat')
    expect(onCast).not.toHaveBeenCalled()
    atlas.press('Enter')
    await summary('Chain Lightning (40 lightning')
    expect(hp(atlas)).toEqual({ ogre: 20, bat: 40, cat: 60, dog: 60, elk: 60, wolf: 60 })
    expect([atlas.listening(), atlas.listeningForKeys()]).toEqual([0, 0])
  })

  it('drops the whole cast on Escape, targets chosen or not', async () => {
    const { atlas, onCast, menu } = cast('Chain Lightning', 6, dice())
    fireEvent.click(row(await menu(), /Click a token on the map/))
    atlas.select('ogre')
    atlas.press('Escape')
    atlas.press('Enter')
    atlas.select('bat')
    expect(onCast).not.toHaveBeenCalled()
  })

  it('judges the cover of a leaping bolt from the first target, not from the caster', async () => {
    // A low wall between the caster and the ogre: the bat behind them both has it from the caster alone.
    const wall = { polygon: [{ x: 280, y: -70 }, { x: 300, y: -70 }, { x: 300, y: 70 }, { x: 280, y: 70 }], terrain: { cover: 'half' } }
    const tokens = scene()
    const { menu } = cast('Chain Lightning', 6, dice(FORTY, [3], [3]), tokens, {
      state: { objects: { tokens, measures: {}, mapFeatures: { wall } } },
    })
    const list = await menu()
    expect(row(list, /^Bat/).textContent).toContain('Half Cover')
    fireEvent.click(row(list, /^Ogre/))
    expect(row(list, /^Bat/).textContent).not.toContain('Half Cover')
    fireEvent.click(row(list, /^Bat/))
    fireEvent.click(row(list, /Cast at these 2/))
    const said = await summary('Chain Lightning (40 lightning')
    expect(said).toMatch(/Ogre failed \(7, Half Cover\)/)
    expect(said).toMatch(/Bat failed \(5\)/)
  })

  it('asks an upcast Hold Person for one more, near or far, and paralyzes only who fails', async () => {
    const { atlas, menu } = cast('Hold Person', 3, dice([3], [19]))
    const list = await menu()
    expect(list.textContent).toContain('Target 1 of 2')
    fireEvent.click(row(list, /Ogre/))
    fireEvent.click(row(list, /Wolf/))
    const said = await summary('Hold Person (DC 15 WIS)')
    expect(atlas.tokens.ogre.conditions).toEqual(['dnd5e-paralyzed'])
    expect(atlas.tokens.wolf.conditions).toBeUndefined()
    expect(said).toContain('Wolf saved')
  })

  it('asks Hold Person at its own level for one, as before', async () => {
    const { atlas, menu } = cast('Hold Person', 2, dice([3]))
    const list = await menu()
    expect(list.textContent).not.toContain('Target 1')
    fireEvent.click(row(list, /Ogre/))
    await summary('Hold Person (DC 15 WIS)')
    expect(atlas.tokens.ogre.conditions).toEqual(['dnd5e-paralyzed'])
  })
})

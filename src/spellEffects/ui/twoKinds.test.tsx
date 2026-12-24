import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import type { SpellRoll } from '../../characterModel'
import { Notice } from '../../test-support/obsidian.stub.test'
import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { RollProvider } from '../../dice/ui/RollContext'
import * as attack from '../model/attack'
import * as beam from '../model/beam'
import { CastButton } from './CastButton'

/**
 * A spell that deals two kinds of damage at once (MYDND-441): an area, a target
 * that saves, a spell attack, and a cast with nobody aimed at.
 */

type RollDice = (formula: string) => { total: number; rolls: { die: string; value: number }[] }

const SPELL_NOTES: Record<string, string> = {
  'spells/flame-strike.md':
    'Each creature in a 10-foot-radius, 40-foot-high Cylinder centered on a point within range makes a Dexterity saving throw, taking 5d6 Fire damage and 5d6 Radiant damage on a failed save or half as much damage on a successful one.',
  // Invented names: a book's would drop this file from the public repository.
  'spells/crashing-wave.md':
    'Each creature you choose in a 30-foot Emanation makes a Constitution saving throw. On a failed save, a target takes 5d6 Thunder damage and 5d6 Radiant or Necrotic damage (your choice). On a successful save, a target takes half as much damage only.',
  'spells/freezing-mind.md':
    'The target must make a Constitution saving throw. On a failed save, the target takes 2d6 Cold damage and 2d6 Psychic damage, and has the [[Poisoned]] condition for the duration.',
  'spells/searing-smite-of-dawn.md':
    'The target takes an extra 2d6 Fire damage and 2d6 Radiant damage from the attack, and the target has the [[Blinded]] condition until the spell ends.',
  'bestiary/goblin.md': '```statblock\nac: 12\nstats: [8, 14, 10, 10, 8, 8]\n```',
  'bestiary/fire-elemental.md': '```statblock\nac: 13\nstats: [10, 17, 16, 6, 10, 7]\nimmunities: Fire\n```',
  'bestiary/ghoul.md': '```statblock\nac: 12\nstats: [13, 15, 10, 7, 10, 6]\nimmunities: Necrotic\n```',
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
      getFileByPath: (path: string) => (path in SPELL_NOTES ? { path } : null),
      cachedRead: async (file: { path: string }) => SPELL_NOTES[file.path],
    },
    metadataCache: {
      ...events,
      getFileCache: (file: { path: string } | null) =>
        file?.path === 'bestiary/giant.md' ? { frontmatter: { size: 'Huge' } } : null,
    },
  } as unknown as ObsidianApp
}

/** Deterministic Atlas dice stub returning canned faces in order. */
function scriptedDice(script: { die: string; values: number[] }[]): RollDice {
  let index = 0
  return formula => {
    const entry = script[index++] ?? { die: 'd20', values: [10] }
    const modMatch = /([+-]\d+)$/.exec(formula)
    const mod = modMatch ? Number(modMatch[1]) : 0
    const sum = entry.values.reduce((a, b) => a + b, 0)
    return {
      total: sum + mod,
      rolls: entry.values.map(value => ({ die: entry.die, value })),
    }
  }
}

beforeEach(() => {
  Notice.shown.length = 0
  vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
})

afterEach(() => {
  vi.restoreAllMocks()
})

const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }
const two = (first: [string, string], second: [string, ...string[]]): SpellRoll => ({
  kind: 'damage',
  formula: first[0],
  damageType: first[1],
  extra: { formula: second[0], type: second[1], types: second.slice(1) },
})

/** Casts at one token, 30 feet to the right of the caster. */
function cast(
  name: string,
  roll: SpellRoll,
  statblockPath: string,
  script: { die: string; values: number[] }[],
  { map = true, attackBonus = null }: { map?: boolean; attackBonus?: number | null } = {},
) {
  const atlas = fakeAtlas({
    ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
    foe: { name: 'Foe', statblockPath, x: 420, y: 0, resources: { hp: { current: 60, max: 60 } } },
  })
  const formulas: string[] = []
  const dice = scriptedDice(script)
  const app = makeApp(atlas, formula => {
    formulas.push(formula)
    return dice(formula)
  })
  render(
    <ObsidianProvider app={app}>
      <RollProvider>
        <CastButton
          name={name}
          options={[{ label: 'Cast', detail: 'at will', cost: { concentration: null }, roll, rank: 5 }]}
          busy={false}
          onCast={vi.fn()}
          character={CASTER}
          range="60 feet"
          attack={attackBonus === null ? null : { bonus: attackBonus, characterLevel: 9 }}
          spellPath={map ? `spells/${name.toLowerCase().replace(/ /g, '-')}.md` : null}
          saveDc={16}
        />
      </RollProvider>
    </ObsidianProvider>,
  )
  fireEvent.click(screen.getByRole('button', { name: `Cast ${name}` }))
  return { atlas, formulas }
}

const d6 = (...values: number[]) => ({ die: 'd6', values })
const d20 = (value: number) => ({ die: 'd20', values: [value] })
const press = async (group: string, button: RegExp): Promise<void> => {
  fireEvent.click(within(await screen.findByRole('group', { name: group })).getByRole('button', { name: button }))
}

/** The bolt or the clip plays out before the dice, so longer than `waitFor`'s own second. */
const settled = (check: () => void): Promise<void> => waitFor(check, { timeout: 4000 })

describe('a cast that deals two kinds of damage (MYDND-441)', () => {
  const STRIKE = two(['5d6', 'fire'], ['5d6', 'radiant'])

  it('an area takes both off a token, each against its own defence', async () => {
    const { atlas, formulas } = cast('Flame Strike', STRIKE, 'bestiary/fire-elemental.md', [d6(4, 4, 4, 4, 4), d6(3, 3, 3, 3, 3), d20(2)])
    await press('Place Flame Strike', /^Place /)
    // Past the token, so the 10-foot radius leaves the caster out.
    atlas.move(490, 0)
    atlas.click(490, 0)
    await settled(() => expect(Notice.shown).toContain('Flame Strike (20 fire + 15 radiant, DC 16 DEX): Foe failed (5, immune to fire) → 45/60 HP.'))
    expect(formulas.slice(0, 2)).toEqual(['5d6', '5d6'])
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 45, max: 60 } })
  })

  it.each([
    ['Radiant as the note names it first', 0, 'radiant', 28],
    ['Necrotic once chosen, to which it is immune', 1, 'necrotic', 45],
    ['Radiant again, gone round', 2, 'radiant', 28],
  ])('the caster chooses the second type: %s', async (_, presses, type, left) => {
    const { atlas } = cast('Crashing Wave', two(['5d6', 'thunder'], ['5d6', 'radiant', 'necrotic']), 'bestiary/ghoul.md', [d6(3, 3, 3, 3, 3), d6(4, 4, 4, 3, 2), d20(2)])
    for (let i = 0; i < presses; i += 1) await press('Place Crashing Wave', /^Damage type/)
    await press('Place Crashing Wave', new RegExp(`^Damage type.*${type}`, 'i'))
    // That press moved it on by one: bring it back round to where the row says.
    await press('Place Crashing Wave', /^Damage type/)
    await press('Place Crashing Wave', /^Cast .* around/)
    await settled(() => expect(Notice.shown.some(m => m.startsWith(`Crashing Wave (15 thunder + 17 ${type}, DC 16 CON)`))).toBe(true))
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: left, max: 60 } })
  })

  it('offers no choice where the note gives none', async () => {
    cast('Flame Strike', STRIKE, 'bestiary/goblin.md', [])
    const menu = await screen.findByRole('group', { name: 'Place Flame Strike' })
    expect(within(menu).queryByRole('button', { name: /^Damage type/ })).toBeNull()
  })

  it('a single target that saves takes both on a failure', async () => {
    const { atlas } = cast('Freezing Mind', two(['2d6', 'cold'], ['2d6', 'psychic']), 'bestiary/goblin.md', [d6(3, 4), d6(5, 6), d20(2)])
    await press('Cast Freezing Mind at', /^Foe/)
    await settled(() => expect(Notice.shown.some(m => m.startsWith('Freezing Mind (7 cold + 11 psychic, DC 16 CON): Foe failed'))).toBe(true))
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 42, max: 60 } })
  })

  it('a critical doubles both kinds a smite adds', async () => {
    const { atlas, formulas } = cast('Searing Smite of Dawn', two(['2d6', 'fire'], ['2d6', 'radiant']), 'bestiary/goblin.md', [d6(1, 2, 3, 4), d6(2, 2, 2, 2)])
    await press('Cast Searing Smite of Dawn at', /^Critical hit/)
    await press('Cast Searing Smite of Dawn at', /Foe/)
    await settled(() => expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 42, max: 60 } }))
    expect(formulas).toEqual(['4d6', '4d6'])
  })

  it('a spell attack that hits deals both, and a critical doubles both', async () => {
    vi.spyOn(attack, 'attackCount').mockReturnValue(1)
    const { atlas, formulas } = cast('Guiding Bolt', two(['1d8', 'fire'], ['1d6', 'radiant']), 'bestiary/fire-elemental.md', [d20(20), { die: 'd8', values: [5, 5] }, d6(2, 3)], {
      map: false,
      attackBonus: 7,
    })
    await press('Cast Guiding Bolt at', /^Foe/)
    await settled(() => expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 55, max: 60 } }))
    expect(formulas.slice(1)).toEqual(['2d8', '2d6'])
  })

  it('with nobody aimed at, rolls both, one after the other', async () => {
    const { atlas, formulas } = cast('Flame Strike', STRIKE, 'bestiary/goblin.md', [d6(4, 4, 4, 4, 4), d6(3, 3, 3, 3, 3)])
    await press('Place Flame Strike', /^Cast without template/)
    await settled(() => expect(formulas).toEqual(['5d6', '5d6']))
    expect(atlas.tokens.foe.resources).toEqual({ hp: { current: 60, max: 60 } })
  })
})

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { Notice } from '../../test-support/obsidian.stub.test'
import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { RollProvider } from '../../dice/ui/RollContext'
import * as beam from '../model/beam'
import * as clip from '../model/clip'
import { CastButton, type CastOption } from './CastButton'
import { SceneEffectsProvider } from './EffectPicker'
import { SpellAnimationsProvider } from './SpellAnimations'

/**
 * UI tests for area spell placement, save rolling, damage with defences, and
 * Thunderwave's push (MYDND-322).
 */

type RollDice = (formula: string) => { total: number; rolls: { die: string; value: number }[] }

const SPELL_NOTES: Record<string, string> = {
  'spells/fireball.md':
    'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
  'spells/thunderwave.md':
    'Each creature in a 15-foot Cube originating from you makes a Constitution saving throw. On a failed save, a creature takes 2d8 Thunder damage and is pushed 10 feet away from you. On a successful save, a creature takes half as much damage only.',
  'spells/spirit-guardians.md':
    'Protective spirits flit around you in a 15-foot Emanation for the duration. Each creature makes a Wisdom saving throw, taking 3d8 Radiant damage on a failed save or half as much damage on a successful one.',
  'spells/spike-growth.md':
    'The ground in a 20-foot-radius Sphere centered on a point within range sprouts hard spikes. When a creature moves into or within the area, it takes 2d4 Piercing damage for every 5 feet it travels.',
  'spells/delayed-blast.md':
    'When the spell ends, the bead explodes, and each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 12d6 Fire damage on a failed save or half as much damage on a successful one.',
  'spells/dragons-breath.md':
    'Until the spell ends, the target can take a Magic action to exhale a 15-foot Cone. Each creature in that area makes a Dexterity saving throw, taking 3d6 damage on a failed save or half as much damage on a successful one.',
  'spells/web.md':
    'The webs fill a 20-foot Cube there for the duration. The first time a creature enters the webs on a turn or starts its turn there, it must succeed on a Dexterity saving throw or have the [[Restrained]] condition. Any 5-foot Cube of webs exposed to fire burns away, dealing 2d4 Fire damage to any creature that starts its turn in the fire.',
  // Invented: a book's own spell would drop this file from the public repository.
  'spells/hungry-dark.md':
    'A 20-foot-radius Sphere of Darkness appears, and creatures fully within it have the [[Blinded]] condition. Any creature that ends its turn there must succeed on a Dexterity saving throw or take 2d6 Acid damage.',
  'spells/acid-stream.md':
    'Acid flies in a line 60 feet long and 5 feet wide from you in a direction you choose. Each creature in the line must succeed on a Dexterity saving throw or be covered in acid. A creature covered in the acid takes 2d4 acid damage at start of each of its turns.',
  'spells/hanging-swords.md':
    'A 20-foot-radius Sphere fills with swords. Whenever a creature within the Sphere makes an attack or casts a spell, you can force it to make a Dexterity saving throw. It takes 4d8 Force damage on a failed save, or half as much damage on a successful one.',
  'spells/symbol.md':
    'The glyph is broken, and the spell ends without being triggered. Once triggered, the glyph fills a 60-foot-radius Sphere. **Death.** Each target makes a Constitution saving throw, taking 10d10 Necrotic damage on a failed save or half as much damage on a successful save.',
  'spells/prismatic-spray.md': [
    'Each creature in a 60-foot Cone makes a Dexterity saving throw.',
    '| 1d2 | Ray |',
    '| --- | --- |',
    '| 1 | **Red.** *Failed Save:* 12d6 Fire damage. *Successful Save:* Half as much damage. |',
    '| 2 | **Violet.** *Failed Save:* The target has the [[Blinded]] condition. |',
  ].join('\n'),
  'bestiary/goblin.md': '```statblock\nstats: [8, 14, 10, 10, 8, 8]\n```',
  'bestiary/fire-elemental.md': '```statblock\nstats: [10, 17, 16, 6, 10, 7]\nimmunities: Fire\n```',
  'bestiary/imp.md':
    '```statblock\nstats: [6, 17, 13, 11, 12, 14]\ntraits:\n  - name: "Magic Resistance"\n    desc: "Advantage."\n```',
  'bestiary/giant.md': '```statblock\nstats: [21, 8, 19, 5, 9, 6]\n```',
  // A player character's note (MYDND-412): its damage goes to the note, not the token.
  'characters/Gibbs.md': '```charsheet\nname: "Gibbs"\nsaves:\n  - label: "DEX"\n    total: 1\n```',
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

afterEach(() => {
  vi.restoreAllMocks()
})

describe('CastButton area spells (MYDND-322)', () => {
  const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

  it('opens the area menu without paying, and Escape cancels without spending a slot', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 700, y: 0, resources: { hp: { current: 15, max: 15 } } },
    })
    const onCast = vi.fn()
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 8d6',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
      rank: 3,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, scriptedDice([]))}>
        <RollProvider>
          <CastButton
            name="Fireball"
            options={[option]}
            busy={false}
            onCast={onCast}
            character={CASTER}
            range="150 feet"
            spellPath="spells/fireball.md"
            damageTypes={['fire']}
            duration="Instantaneous"
            saveDc={16}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    expect(onCast).not.toHaveBeenCalled()
    expect(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' })).toBeTruthy()
    expect(within(menu).getByRole('button', { name: /Keep area on map/ }).textContent).toContain('off')

    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))
    atlas.move(700, 0)
    expect(Object.keys(atlas.measures)).toHaveLength(1)

    atlas.press('Escape')
    expect(atlas.measures).toEqual({})
    expect(onCast).not.toHaveBeenCalled()
  })

  // MYDND-339: with Atlas' Pixi stage in reach, a spell fills its area with its
  // own effect, and the template under it is plain. That holds over a look the
  // player picked for the row, which is the fallback; only a picked clip wins.
  // Without the stage it keeps Atlas' shader, as before.
  it.each([
    ['no row', true, null, undefined, '#ec7500', true],
    ['no row', false, null, 'fire', '#ec7500', true],
    ['a picked look', true, { delivery: 'on-target', look: 'shadow', color: '#6b21a8' }, undefined, '#6b21a8', true],
    ['a picked look', false, { delivery: 'on-target', look: 'shadow', color: '#6b21a8' }, 'shadow', '#6b21a8', true],
    ['a picked clip', true, { delivery: 'on-target', look: 'fire', color: '#ec7500', clip: 'JB2A_DnD5e/Library/3rd_Level/Fireball/FireballExplosion_01_Orange_800x800.webm' }, 'fire', '#ec7500', true],
    // MYDND-340: the SRD edition turns the animations off, so the stage is never used.
    ['no row, animations off', true, null, 'fire', '#ec7500', false],
  ] as const)('places Fireball with its own effect when the map can draw it (%s, stage: %s)', async (_row, pixi, row, shader, color, animates) => {
    const atlas = fakeAtlas(
      {
        ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
        goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 700, y: 0, resources: { hp: { current: 15, max: 15 } } },
      },
      { pixi },
    )
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 8d6',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
      rank: 3,
    }
    render(
      <ObsidianProvider app={makeApp(atlas, scriptedDice([]))}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: row ? { 'spell:Fireball': row } : {} }}>
            <SpellAnimationsProvider value={animates}>
              <CastButton
                name="Fireball"
                options={[option]}
                busy={false}
                onCast={vi.fn()}
                character={CASTER}
                range="150 feet"
                spellPath="spells/fireball.md"
                damageTypes={['fire']}
                duration="Instantaneous"
                saveDc={16}
              />
            </SpellAnimationsProvider>
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))
    atlas.move(700, 0)
    const [preview] = Object.values(atlas.measures)
    expect(preview.effect).toBe(shader)
    expect(preview.color).toBe(color)
    atlas.press('Escape')
  })

  it('places Fireball, rolls damage once and saves sequentially, halves on success, respects immunity, and clears the temporary template', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin1: {
        name: 'Goblin',
        instanceNumber: 1,
        statblockPath: 'bestiary/goblin.md',
        x: 700,
        y: 0,
        resources: { hp: { current: 30, max: 30 } },
      },
      goblin2: {
        name: 'Goblin',
        instanceNumber: 2,
        statblockPath: 'bestiary/goblin.md',
        x: 840,
        y: 0,
        resources: { hp: { current: 30, max: 30 } },
      },
      elem: {
        name: 'Fire Elemental',
        statblockPath: 'bestiary/fire-elemental.md',
        x: 980,
        y: 0,
        resources: { hp: { current: 102, max: 102 } },
      },
    })
    const onCast = vi.fn()
    // 1st roll: 8d6 = 24 fire; 2nd: Goblin 1 DEX (+2) rolls 6 -> 8 (fail, -24 -> 6 HP);
    // 3rd: Goblin 2 DEX (+2) rolls 15 -> 17 (save, -12 -> 18 HP);
    // 4th: Fire Elemental DEX (+3) rolls 4 -> 7 (fail, immune -> 102 HP)
    const dice = scriptedDice([
      { die: 'd6', values: [3, 3, 3, 3, 3, 3, 3, 3] },
      { die: 'd20', values: [6] },
      { die: 'd20', values: [15] },
      { die: 'd20', values: [4] },
    ])
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 8d6',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
      rank: 3,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <SceneEffectsProvider value={{ assigned: { 'spell:Fireball': { delivery: 'on-target', look: 'shadow', color: '#6b21a8' } } }}>
            <CastButton
              name="Fireball"
              options={[option]}
              busy={false}
              onCast={onCast}
              character={CASTER}
              range="150 feet"
              spellPath="spells/fireball.md"
              damageTypes={['fire']}
              duration="Instantaneous"
              saveDc={16}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))

    atlas.move(700, 0)
    // Character's custom look override applies to the placed template!
    expect(atlas.drawn[0]).toMatchObject({ shape: 'circle', effect: 'shadow', color: '#6b21a8' })

    atlas.click(700, 0)

    await waitFor(() => expect(onCast).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(Notice.shown.some(m => m.startsWith('Fireball (24 fire, DC 16 DEX):'))).toBe(true), {
      timeout: 4000,
    })

    expect(atlas.tokens.goblin1.resources).toEqual({ hp: { current: 6, max: 30 } })
    expect(atlas.tokens.goblin2.resources).toEqual({ hp: { current: 18, max: 30 } })
    expect(atlas.tokens.elem.resources).toEqual({ hp: { current: 102, max: 102 } })
    expect(atlas.measures).toEqual({})
  })

  it('rolls an Imp with Magic Resistance at Advantage, and a Paralyzed Goblin not at all (MYDND-403)', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const hp = { hp: { current: 30, max: 30 } }
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 700, y: 0, resources: hp, conditions: ['dnd5e-paralyzed'] },
      imp: { name: 'Imp', statblockPath: 'bestiary/imp.md', x: 840, y: 0, resources: hp },
    })
    // 8d6 = 24, then the Imp's two d20s: 4 and 15, +3 on the higher is 18 against DC 16.
    const formulas: string[] = []
    const dice = scriptedDice([
      { die: 'd6', values: [3, 3, 3, 3, 3, 3, 3, 3] },
      { die: 'd20', values: [4] },
      { die: 'd20', values: [15] },
    ])
    render(
      <ObsidianProvider
        app={makeApp(atlas, formula => {
          formulas.push(formula)
          return dice(formula)
        })}
      >
        <RollProvider>
          <CastButton
            name="Fireball"
            options={[
              {
                label: 'Cast at 3rd',
                detail: '8d6',
                cost: { slot: { rank: 3, max: 2 }, concentration: null },
                roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
                rank: 3,
              },
            ]}
            busy={false}
            onCast={vi.fn()}
            character={CASTER}
            range="150 feet"
            spellPath="spells/fireball.md"
            damageTypes={['fire']}
            duration="Instantaneous"
            saveDc={16}
          />
        </RollProvider>
      </ObsidianProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))
    atlas.move(700, 0)
    atlas.click(700, 0)

    await waitFor(
      () =>
        expect(Notice.shown).toContain(
          'Fireball (24 fire, DC 16 DEX): Goblin failed (Paralyzed) → 6/30 HP; Imp saved (18) → 18/30 HP.',
        ),
      { timeout: 4000 },
    )
    expect(formulas).toEqual(['8d6', '1d20+3', '1d20+3'])
  })

  it("hands Fireball's damage on a PC to its note, one strike and never critical, and the token follows (MYDND-412)", async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      gibbs: { name: 'Gibbs', notePath: 'characters/Gibbs.md', x: 700, y: 0, resources: { hp: { current: 30, max: 30 } } },
    })
    const calls: [string, unknown][] = []
    // 1st roll: 8d6 = 24 fire; 2nd: Gibbs' DEX save rolls 6 (fail).
    const dice = scriptedDice([
      { die: 'd6', values: [3, 3, 3, 3, 3, 3, 3, 3] },
      { die: 'd20', values: [6] },
    ])
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 8d6',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
      rank: 3,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <SceneEffectsProvider
            value={{
              assigned: {},
              applyVitalsDamage: async (path, strikes) => {
                calls.push([path, strikes])
                return { parts: [{ dealt: 12, defence: 'resistant' }], current: 18, max: 30 }
              },
            }}
          >
            <CastButton
              name="Fireball"
              options={[option]}
              busy={false}
              onCast={vi.fn()}
              character={CASTER}
              range="150 feet"
              spellPath="spells/fireball.md"
              damageTypes={['fire']}
              duration="Instantaneous"
              saveDc={16}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))
    atlas.move(700, 0)
    atlas.click(700, 0)

    await waitFor(() => expect(atlas.tokens.gibbs.resources).toEqual({ hp: { current: 18, max: 30 } }), { timeout: 4000 })
    expect(calls).toEqual([['characters/Gibbs.md', [{ parts: [{ amount: 24, type: 'fire' }], critical: false }]]])
  })

  // MYDND-325: an undo after the cast must not bring the explosion back.
  it("plays Fireball's clip filling the area, and it is gone before any hit point is written", async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    // Longer than the roll that follows takes here (~0.8s), so a cast that did
    // not wait for the clip would write the hit point while it is on the map.
    vi.spyOn(clip, 'clipShownMs').mockReturnValue(1500)
    const CLIP = 'JB2A_DnD5e/Library/3rd_Level/Fireball/FireballExplosion_01_Orange_800x800.webm'
    const atlas = fakeAtlas(
      {
        ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
        goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 700, y: 0, resources: { hp: { current: 30, max: 30 } } },
      },
      { clips: true },
    )
    const base = makeApp(atlas, scriptedDice([{ die: 'd6', values: [3, 3, 3, 3, 3, 3, 3, 3] }, { die: 'd20', values: [2] }]))
    const app = {
      ...base,
      plugins: { plugins: { 'atlas-vtt': { manifest: { version: '0.22.2' } } } },
      vault: {
        ...base.vault,
        getFileByPath: (path: string) => (path === CLIP || path in SPELL_NOTES ? { path } : null),
        // No URL, so the clip's length goes unread at once and it is on the map
        // before any save: jsdom's <video> would wait out the whole 1.5s instead.
        getResourcePath: undefined,
      },
    } as unknown as ObsidianApp
    // Whether a clip token was on the map at each hit point written.
    const clipOnMapAtHurt: boolean[] = []
    let hurts = 0
    atlas.store.subscribe(() => {
      if (atlas.updates.length === hurts) return
      hurts = atlas.updates.length
      clipOnMapAtHurt.push(Object.values(atlas.tokens).some(t => beam.isClipToken(t)))
    })
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 8d6',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
      rank: 3,
    }

    render(
      <ObsidianProvider app={app}>
        <RollProvider>
          <SceneEffectsProvider
            value={{ assigned: { 'spell:Fireball': { delivery: 'on-target', look: 'fire', color: '#ec7500', clip: CLIP } } }}
          >
            <CastButton
              name="Fireball"
              options={[option]}
              busy={false}
              onCast={vi.fn()}
              character={CASTER}
              range="150 feet"
              spellPath="spells/fireball.md"
              damageTypes={['fire']}
              duration="Instantaneous"
              saveDc={16}
            />
          </SceneEffectsProvider>
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))
    atlas.move(700, 0)
    atlas.click(700, 0)

    await waitFor(() => expect(atlas.tokens.goblin.resources).toEqual({ hp: { current: 6, max: 30 } }), { timeout: 6000 })
    expect(atlas.added).toEqual([expect.objectContaining({ imagePath: CLIP, x: 700, y: 0, tags: [beam.CLIP_TAG] })])
    expect(clipOnMapAtHurt).toEqual([false])
    expect(Object.keys(atlas.tokens)).toEqual(['ilse', 'goblin'])
  }, 10_000)

  // MYDND-326: the template is an untracked write too, so it must be gone
  // before any tracked one, or an undo of the damage brings it back for good.
  it("clears an instantaneous cast's template before any hit point is written", async () => {
    // Longer than the roll that follows takes here (~0.8s), so a cast that
    // cleared the template only after the saves would write the hit point
    // while it is on the map.
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(1500)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 700, y: 0, resources: { hp: { current: 30, max: 30 } } },
    })
    // How many templates were on the map at each hit point written.
    const templatesAtHurt: number[] = []
    let hurts = 0
    atlas.store.subscribe(() => {
      if (atlas.updates.length === hurts) return
      hurts = atlas.updates.length
      templatesAtHurt.push(Object.keys(atlas.measures).length)
    })
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 8d6',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
      rank: 3,
    }

    render(
      <ObsidianProvider
        app={makeApp(atlas, scriptedDice([{ die: 'd6', values: [3, 3, 3, 3, 3, 3, 3, 3] }, { die: 'd20', values: [2] }]))}
      >
        <RollProvider>
          <CastButton
            name="Fireball"
            options={[option]}
            busy={false}
            onCast={vi.fn()}
            character={CASTER}
            range="150 feet"
            spellPath="spells/fireball.md"
            damageTypes={['fire']}
            duration="Instantaneous"
            saveDc={16}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))
    atlas.move(700, 0)
    atlas.click(700, 0)
    // The template is placed, and shown, before anything is rolled.
    expect(Object.keys(atlas.measures)).toHaveLength(1)

    await waitFor(() => expect(atlas.tokens.goblin.resources).toEqual({ hp: { current: 6, max: 30 } }), { timeout: 6000 })
    expect(templatesAtHurt).toEqual([0])
    expect(atlas.measures).toEqual({})
  }, 10_000)

  it('Thunderwave pushes failed saves 10 ft away (including Huge creatures) and leaves successful saves in place', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 140, y: 0, resources: { hp: { current: 20, max: 20 } } },
      giant: { name: 'Hill Giant', statblockPath: 'bestiary/giant.md', size: 2, x: 280, y: 140, resources: { hp: { current: 105, max: 105 } } },
    })
    const onCast = vi.fn()
    // 2d8 = 10 thunder; Goblin CON (+0) rolls 16 -> 16 (save, -5 HP, no push);
    // Giant CON (+4) rolls 4 -> 8 (fail, -10 HP, pushed 10 ft!)
    const dice = scriptedDice([
      { die: 'd8', values: [5, 5] },
      { die: 'd20', values: [16] },
      { die: 'd20', values: [4] },
    ])
    const option: CastOption = {
      label: 'Cast at 1st',
      detail: '4 left · 2d8',
      cost: { slot: { rank: 1, max: 4 }, concentration: null },
      roll: { kind: 'damage', formula: '2d8', damageType: 'thunder' },
      rank: 1,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <CastButton
            name="Thunderwave"
            options={[option]}
            busy={false}
            onCast={onCast}
            character={CASTER}
            range="15 feet"
            spellPath="spells/thunderwave.md"
            damageTypes={['thunder']}
            duration="Instantaneous"
            saveDc={14}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Thunderwave' }))
    const menu = await screen.findByRole('group', { name: 'Place Thunderwave' })
    expect(within(menu).getByRole('button', { name: /Push 10 ft on a failed save/ }).textContent).toContain('on')
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 15 ft Cube on the map' }))

    atlas.click(400, 0)

    await waitFor(() => expect(Notice.shown.some(m => m.startsWith('Thunderwave (10 thunder, DC 14 CON):'))).toBe(true), {
      timeout: 4000,
    })
    expect(atlas.tokens.goblin.resources).toEqual({ hp: { current: 15, max: 20 } })
    expect(atlas.tokens.giant.resources).toEqual({ hp: { current: 95, max: 105 } })
    expect(atlas.moves.map(([id]) => id)).toEqual(['giant'])
    expect(Notice.shown.at(-1)).toContain('Hill Giant pushed 10 ft')
  })

  it('respects switching Thunderwave push off in the menu', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 140, y: 0, resources: { hp: { current: 20, max: 20 } } },
    })
    const dice = scriptedDice([
      { die: 'd8', values: [4, 4] },
      { die: 'd20', values: [3] },
    ])
    const option: CastOption = {
      label: 'Cast at 1st',
      detail: '4 left · 2d8',
      cost: { slot: { rank: 1, max: 4 }, concentration: null },
      roll: { kind: 'damage', formula: '2d8', damageType: 'thunder' },
      rank: 1,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <CastButton
            name="Thunderwave"
            options={[option]}
            busy={false}
            onCast={vi.fn()}
            character={CASTER}
            range="15 feet"
            spellPath="spells/thunderwave.md"
            damageTypes={['thunder']}
            duration="Instantaneous"
            saveDc={14}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Thunderwave' }))
    const menu = await screen.findByRole('group', { name: 'Place Thunderwave' })
    const pushToggle = within(menu).getByRole('button', { name: /Push 10 ft on a failed save/ })
    fireEvent.click(pushToggle)
    expect(pushToggle.textContent).toContain('off')
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 15 ft Cube on the map' }))

    atlas.click(400, 0)
    await waitFor(() => expect(Notice.shown.some(m => m.startsWith('Thunderwave (8 thunder, DC 14 CON):'))).toBe(true))
    expect(atlas.tokens.goblin.resources).toEqual({ hp: { current: 12, max: 20 } })
    expect(atlas.moves).toEqual([])
  })

  it('defaults Keep area on map to on for persistent Emanation spells and casts directly around the caster', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas({
      ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
      goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 280, y: 0, resources: { hp: { current: 20, max: 20 } } },
    })
    const onCast = vi.fn()
    const dice = scriptedDice([
      { die: 'd8', values: [4, 4, 4] },
      { die: 'd20', values: [5] },
    ])
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 3d8',
      cost: { slot: { rank: 3, max: 2 }, concentration: 'Spirit Guardians' },
      roll: { kind: 'damage', formula: '3d8', damageType: 'radiant' },
      rank: 3,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <CastButton
            name="Spirit Guardians"
            options={[option]}
            busy={false}
            onCast={onCast}
            character={CASTER}
            range="Self"
            spellPath="spells/spirit-guardians.md"
            damageTypes={['radiant']}
            duration="Concentration, up to 10 minutes"
            saveDc={15}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Spirit Guardians' }))
    const menu = await screen.findByRole('group', { name: 'Place Spirit Guardians' })
    expect(within(menu).getByRole('button', { name: /Keep area on map/ }).textContent).toContain('on')

    fireEvent.click(within(menu).getByRole('button', { name: 'Cast 15 ft Emanation around Ilse' }))

    await waitFor(() => expect(Notice.shown.some(m => m.startsWith('Spirit Guardians (12 radiant, DC 15 WIS):'))).toBe(true))
    expect(atlas.tokens.goblin.resources).toEqual({ hp: { current: 8, max: 20 } })
    // Kept tracked on the map!
    expect(Object.keys(atlas.measures)).toEqual(['measure_1'])
    expect(atlas.tracking).toEqual(['tracked'])
  })

  it('says so when the cast fails after the slot is spent, and clears the template', async () => {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const atlas = fakeAtlas(
      {
        ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 },
        goblin: { name: 'Goblin', statblockPath: 'bestiary/goblin.md', x: 700, y: 0, resources: { hp: { current: 15, max: 15 } } },
      },
      {
        state: {
          updateToken: () => {
            throw new Error('Atlas refused the write')
          },
        },
      },
    )
    const onCast = vi.fn()
    const dice = scriptedDice([
      { die: 'd6', values: [4, 4, 4, 4, 4, 4, 4, 4] },
      { die: 'd20', values: [2] },
    ])
    const option: CastOption = {
      label: 'Cast at 3rd',
      detail: '2 left · 8d6',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: { kind: 'damage', formula: '8d6', damageType: 'fire' },
      rank: 3,
    }

    render(
      <ObsidianProvider app={makeApp(atlas, dice)}>
        <RollProvider>
          <CastButton
            name="Fireball"
            options={[option]}
            busy={false}
            onCast={onCast}
            character={CASTER}
            range="150 feet"
            spellPath="spells/fireball.md"
            damageTypes={['fire']}
            duration="Instantaneous"
            saveDc={16}
          />
        </RollProvider>
      </ObsidianProvider>,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Cast Fireball' }))
    const menu = await screen.findByRole('group', { name: 'Place Fireball' })
    fireEvent.click(within(menu).getByRole('button', { name: 'Place 20 ft Sphere on the map' }))
    atlas.move(700, 0)
    atlas.click(700, 0)

    await waitFor(() => expect(Notice.shown).toContain('Fireball stopped partway: check the map and the hit points. Report code 33RFMK.'))
    expect(onCast).toHaveBeenCalledTimes(1)
    expect(atlas.measures).toEqual({})
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cast Fireball' }).hasAttribute('disabled')).toBe(false))
  })
})

describe('an area spell that lands on the cast only what its note does (MYDND-418)', () => {
  const CASTER = { name: 'Ilse', notePath: 'characters/Ilse.md' }

  /** Two Goblins side by side, a cast button for `name`, and what the dice were asked. */
  function table(name: string, damage: { formula: string; damageType: string } | null, script: Parameters<typeof scriptedDice>[0], duration: string) {
    vi.spyOn(beam, 'boltShownMs').mockReturnValue(0)
    const goblin = (x: number) => ({ name: 'Goblin', instanceNumber: x / 140 - 4, statblockPath: 'bestiary/goblin.md', x, y: 0, resources: { hp: { current: 30, max: 30 } } })
    const atlas = fakeAtlas({ ilse: { name: 'Ilse', notePath: CASTER.notePath, x: 0, y: 0 }, g1: goblin(700), g2: goblin(840) })
    const formulas: string[] = []
    const dice = scriptedDice(script)
    const onCast = vi.fn()
    const option: CastOption = {
      label: 'Cast',
      detail: '',
      cost: { slot: { rank: 3, max: 2 }, concentration: null },
      roll: damage && { kind: 'damage', ...damage },
      rank: 3,
    }
    render(
      <ObsidianProvider app={makeApp(atlas, formula => (formulas.push(formula), dice(formula)))}>
        <RollProvider>
          <CastButton
            name={name}
            options={[option]}
            busy={false}
            onCast={onCast}
            character={CASTER}
            range="150 feet"
            spellPath={`spells/${name.toLowerCase().replace(' ', '-')}.md`}
            damageTypes={['fire']}
            duration={duration}
            saveDc={14}
          />
        </RollProvider>
      </ObsidianProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: `Cast ${name}` }))
    return { atlas, formulas, onCast }
  }

  const place = async (atlas: ReturnType<typeof fakeAtlas>, name: string): Promise<HTMLElement> => {
    const menu = await screen.findByRole('group', { name: `Place ${name}` })
    fireEvent.click(within(menu).getByRole('button', { name: /^Place .* on the map$/ }))
    atlas.move(770, 0)
    atlas.click(770, 0)
    return menu
  }

  it('places Web, keeps it, and rolls and imposes nothing', async () => {
    const { atlas, formulas, onCast } = table('Web', { formula: '2d4', damageType: 'fire' }, [], 'Concentration, up to 1 hour')
    const menu = await screen.findByRole('group', { name: 'Place Web' })
    expect(within(menu).queryByRole('button', { name: /Restrained|Cover/ })).toBeNull()
    await place(atlas, 'Web')
    await waitFor(() =>
      expect(Notice.shown).toContain('Web: nothing lands yet. Its DC 14 DEX save comes later, as creatures enter or turns pass there, and its 2d4 damage when the note says.'),
    )
    expect(onCast).toHaveBeenCalledTimes(1)
    expect(formulas).toEqual([])
    expect(atlas.tokens.g1).toMatchObject({ resources: { hp: { current: 30 } } })
    expect(atlas.tokens.g1.conditions ?? []).toEqual([])
    expect(Object.keys(atlas.measures)).toHaveLength(1)
  })

  it('blinds everyone in the dark at once, with no save and no damage', async () => {
    const { atlas, formulas } = table('Hungry Dark', { formula: '2d6', damageType: 'acid' }, [], 'Concentration, up to 1 minute')
    const menu = await screen.findByRole('group', { name: 'Place Hungry Dark' })
    expect(within(menu).getByRole('button', { name: /^Apply Blinded/ }).textContent).not.toContain('failed save')
    await place(atlas, 'Hungry Dark')
    await waitFor(() =>
      expect(Notice.shown).toContain(
        'Hungry Dark: Goblin 1 Blinded; Goblin 2 Blinded. Its DC 14 DEX save comes later, as creatures enter or turns pass there, and its 2d6 damage when the note says.',
      ),
    )
    expect(formulas).toEqual([])
    expect(atlas.tokens.g2).toMatchObject({ conditions: ['dnd5e-blinded'], resources: { hp: { current: 30 } } })
  })

  it.each([
    ['Spike Growth', '2d4', 'Its 2d4 damage comes later, as creatures move or turns pass there.'],
    ['Delayed Blast', '12d6', 'Its DC 14 DEX save comes later, when the spell ends, and its 12d6 damage when the note says.'],
    ['Hanging Swords', '4d8', 'Its DC 14 DEX save comes later, when a creature there does what the note says, and its 4d8 damage when the note says.'],
  ])('places %s, keeps it, and hurts nobody (MYDND-440)', async (name, formula, said) => {
    const { atlas, formulas, onCast } = table(name, { formula, damageType: 'fire' }, [], 'Concentration, up to 1 minute')
    await place(atlas, name)
    await waitFor(() => expect(Notice.shown).toContain(`${name}: nothing lands yet. ${said}`))
    expect(onCast).toHaveBeenCalledTimes(1)
    expect(formulas).toEqual([])
    expect(atlas.tokens.g1).toMatchObject({ resources: { hp: { current: 30 } } })
    expect(Object.keys(atlas.measures)).toHaveLength(1)
  })

  it('asks the save of an area whose damage comes later, and rolls no dice for it (MYDND-447)', async () => {
    const { atlas, formulas } = table('Acid Stream', { formula: '2d4', damageType: 'acid' }, [{ die: 'd20', values: [3] }, { die: 'd20', values: [18] }], 'Concentration, up to 1 minute')
    await place(atlas, 'Acid Stream')
    await waitFor(() =>
      expect(Notice.shown).toContain('Acid Stream (DC 14 DEX): Goblin 1 failed (5); Goblin 2 saved (20). Its 2d4 damage comes when the note says, not with this save.'),
    )
    expect(formulas).toEqual(['1d20+2', '1d20+2'])
    expect(atlas.tokens.g1).toMatchObject({ resources: { hp: { current: 30 } } })
  })

  it('spends the slot for a breath and aims no cone (MYDND-440)', async () => {
    const { atlas, formulas, onCast } = table('Dragons Breath', { formula: '3d6', damageType: 'fire' }, [], 'Concentration, up to 1 minute')
    await waitFor(() =>
      expect(Notice.shown).toContain('Dragons Breath: nothing lands yet. Its DC 14 DEX save comes later, with the action it gives, and its 3d6 damage when the note says.'),
    )
    expect(onCast).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('group', { name: 'Place Dragons Breath' })).toBeNull()
    expect(formulas).toEqual([])
    expect(atlas.drawn).toEqual([])
  })

  it('spends the slot for Symbol and puts nothing on the map', async () => {
    const { atlas, formulas, onCast } = table('Symbol', { formula: '10d10', damageType: 'necrotic' }, [], 'Permanent')
    await waitFor(() =>
      expect(Notice.shown).toContain('Symbol: nothing lands yet. Its DC 14 CON save comes later, once it is triggered, and its 10d10 damage when the note says.'),
    )
    expect(onCast).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('group', { name: 'Place Symbol' })).toBeNull()
    expect(formulas).toEqual([])
    expect(atlas.drawn).toEqual([])
  })

  it('rolls Prismatic Spray a ray for each target', async () => {
    const { atlas, formulas } = table(
      'Prismatic Spray',
      { formula: '12d6', damageType: 'acid' },
      [
        { die: 'd20', values: [3] },
        { die: 'd2', values: [1] },
        { die: 'd6', values: [2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1] },
        { die: 'd20', values: [4] },
        { die: 'd2', values: [2] },
      ],
      'Instantaneous',
    )
    await place(atlas, 'Prismatic Spray')
    await waitFor(() =>
      expect(Notice.shown).toContain('Prismatic Spray (20 damage, DC 14 DEX): Goblin 1 failed (5, Red) → 10/30 HP; Goblin 2 failed (6, Violet) → Blinded.'),
      { timeout: 4000 },
    )
    expect(formulas).toHaveLength(5)
    expect(atlas.tokens.g1).toMatchObject({ resources: { hp: { current: 10 } } })
    expect(atlas.tokens.g1.conditions ?? []).toEqual([])
    expect(atlas.tokens.g2).toMatchObject({ conditions: ['dnd5e-blinded'], resources: { hp: { current: 30 } } })
  })
})

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import { Notice } from '../../test-support/obsidian.stub.test'
import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { RollProvider } from '../../dice/ui/RollContext'
import { CastButton, type CastOption } from './CastButton'
import { SceneEffectsProvider } from './EffectPicker'
import { MapPicksProvider } from './MapPicks'
import { PushButton } from './PushButton'
import { StrikeButton } from './StrikeButton'

/**
 * Closing a sheet cancels what it left waiting for a click on the map
 * (MYDND-463), from the sheet's own buttons against the fake scene.
 */

const ILSE = { name: 'Ilse', notePath: 'characters/Ilse.md' }
const NOTES: Record<string, string> = {
  'spells/fireball.md':
    'Each creature in a 20-foot-radius Sphere centered on that point makes a Dexterity saving throw, taking 8d6 Fire damage on a failed save or half as much damage on a successful one.',
}

const appOf = (atlas: ReturnType<typeof fakeAtlas>): ObsidianApp => {
  const events = { on: () => ({}), offref: () => {} }
  return atlas.app({
    workspace: { ...events, getLeavesOfType: (type: string) => (type === 'atlas-vtt' ? [atlas.leaf] : []) },
    vault: {
      ...events,
      getFileByPath: (path: string) => (path in NOTES ? { path } : null),
      cachedRead: async (file: { path: string }) => NOTES[file.path],
    },
    metadataCache: { ...events, getFileCache: () => null },
  }) as unknown as ObsidianApp
}

const OPTION: CastOption = {
  label: 'Cast at 3rd',
  detail: '2 left',
  cost: { slot: { rank: 3, max: 2 }, concentration: null },
  roll: { kind: 'damage', formula: '1d6', damageType: 'fire' },
  rank: 3,
}

/** A sheet over a map with a goblin on it, as the page mounts one. */
function sheet(children: ReactNode, outlived = false) {
  const fake = fakeAtlas({
    ilse: { name: 'Ilse', notePath: ILSE.notePath, x: 0, y: 0 },
    goblin: { name: 'Goblin', x: 280, y: 0 },
  })
  const app = appOf(fake)
  const draw = (path: string, shown: ReactNode = children) => (
    <ObsidianProvider app={app}>
      <RollProvider>
        <SceneEffectsProvider value={{ assigned: {} }}>
          <MapPicksProvider sheet={path} outlived={outlived}>
            {shown}
          </MapPicksProvider>
        </SceneEffectsProvider>
      </RollProvider>
    </ObsidianProvider>
  )
  const { unmount, rerender } = render(draw(ILSE.notePath))
  return { fake, close: unmount, show: (path: string, shown?: ReactNode) => rerender(draw(path, shown)) }
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const choose = async (name: RegExp) => fireEvent.click(await screen.findByRole('button', { name }))
const prompt = () => Notice.made.find(n => n.containerEl.textContent?.includes('Esc to'))

const spell = (name: string, onCast: () => void, spellPath: string | null = null) => (
  <CastButton name={name} options={[OPTION]} busy={false} onCast={onCast} character={ILSE} saveDc={15} range="150 feet" spellPath={spellPath} />
)

beforeEach(() => {
  Notice.shown.length = 0
  Notice.made.length = 0
})

describe('closing a sheet with a click on the map still owed (MYDND-463)', () => {
  it('cancels a cast waiting for its target, and spends nothing', async () => {
    const onCast = vi.fn()
    const { fake, close } = sheet(spell('Fire Bolt', onCast))
    press('Cast Fire Bolt')
    await choose(/Click a token/)
    expect(prompt()?.hidden).toBe(false)
    close()
    expect(prompt()?.hidden).toBe(true)
    fake.select('goblin')
    expect(onCast).not.toHaveBeenCalled()
    expect(fake.listeningForKeys()).toBe(0)
  })

  it('cancels an area waiting for its place, preview included', async () => {
    const onCast = vi.fn()
    const { fake, close } = sheet(spell('Fireball', onCast, 'spells/fireball.md'))
    press('Cast Fireball')
    await choose(/^Place /)
    await waitFor(() => expect(prompt()).toBeDefined())
    fake.move(280, 0)
    expect(Object.keys(fake.measures)).toHaveLength(1)
    close()
    fake.click(280, 0)
    expect(prompt()?.hidden).toBe(true)
    expect(fake.measures).toEqual({})
    expect(onCast).not.toHaveBeenCalled()
  })

  it('cancels a strike and a push', async () => {
    const strike = sheet(<StrikeButton name="Dagger" bonus={5} damage={[{ formula: '1d4', type: 'piercing' }]} rollTarget={{ kind: 'attack' }} character={ILSE} />)
    press('Strike with Dagger')
    await choose(/Click a token/)
    strike.close()
    strike.fake.select('goblin')
    expect(prompt()?.hidden).toBe(true)
    expect(Notice.shown).toHaveLength(1)

    Notice.made.length = 0
    const push = sheet(<PushButton weapon="Pike" feet={10} character={ILSE} />)
    press('Push with Pike')
    await choose(/Click a token/)
    push.close()
    push.fake.select('goblin')
    expect(prompt()?.hidden).toBe(true)
    expect(push.fake.moves).toEqual([])
  })

  it('cancels when the pane goes on to another character’s sheet', async () => {
    const { fake, show } = sheet(<PushButton weapon="Pike" feet={10} character={ILSE} />)
    press('Push with Pike')
    await choose(/Click a token/)
    show('characters/Other.md')
    fake.select('goblin')
    expect(fake.moves).toEqual([])
  })

  it('goes on while the sheet is open, whatever becomes of the row', async () => {
    const { fake, show } = sheet(<PushButton weapon="Pike" feet={10} character={ILSE} />)
    press('Push with Pike')
    await choose(/Click a token/)
    show(ILSE.notePath, <p>filtered away</p>)
    fake.select('goblin')
    expect(fake.moves).toHaveLength(1)
  })

  // The card closes as Ctrl is let go, or at the press on the map that answers the pick.
  it('goes on after a sheet on Atlas’s own card closes', async () => {
    const { fake, close } = sheet(<PushButton weapon="Pike" feet={10} character={ILSE} />, true)
    press('Push with Pike')
    await choose(/Click a token/)
    close()
    expect(prompt()?.hidden).toBe(false)
    fake.select('goblin')
    expect(fake.moves).toHaveLength(1)
  })

  it('still cancels at Escape once that card has closed', async () => {
    const { fake, close } = sheet(<PushButton weapon="Pike" feet={10} character={ILSE} />, true)
    press('Push with Pike')
    await choose(/Click a token/)
    close()
    fake.press('Escape')
    fake.select('goblin')
    expect(prompt()?.hidden).toBe(true)
    expect(fake.moves).toEqual([])
  })
})

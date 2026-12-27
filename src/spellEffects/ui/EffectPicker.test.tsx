import { fireEvent, render, screen } from '@testing-library/react'
import type { App as ObsidianApp } from 'obsidian'
import { expect, it, vi } from 'vitest'

import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { fakeAtlas } from '../../test-support/atlasScene.stub.test'
import { EffectPicker, SceneEffectsProvider } from './EffectPicker'

vi.mock('../obsidian/bridge', async original => ({ ...(await original<object>()), canAim: () => true }))

/** Two rows whose names, or whose spell, come to one id: a label then names the other's field (MYDND-466). */
it('gives every open picker ids of its own', () => {
  const events = { on: () => ({}), offref: () => {} }
  const app = {
    workspace: { ...events, getLeavesOfType: () => [fakeAtlas({}).leaf] },
    vault: { ...events, getFileByPath: () => null, getFolderByPath: () => null, getFiles: () => [] },
    metadataCache: { ...events, getFileCache: () => null },
  } as unknown as ObsidianApp
  render(
    <ObsidianProvider app={app}>
      <SceneEffectsProvider value={{ assigned: {}, save: async () => {} }}>
        <EffectPicker kind="spell" name="Fire!" />
        <EffectPicker kind="spell" name="Fire?" />
        <EffectPicker kind="spell" name="Fire?" />
      </SceneEffectsProvider>
    </ObsidianProvider>,
  )
  for (const button of screen.getAllByRole('button', { name: /^Effect for/ })) fireEvent.click(button)
  const looks = screen.getAllByLabelText('Look')
  expect(looks).toHaveLength(3)
  expect(new Set(looks.map(l => l.id)).size).toBe(3)
})

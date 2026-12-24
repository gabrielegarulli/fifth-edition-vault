// The settings' setters, and which of them re-read the open panes (MYDND-460).
// A `ui` suite because the class imports `obsidian`'s values.
import type { App } from 'obsidian'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { subscribeVaultGeneration } from '../../platform/ui/hooks/generationBus'
import { SettingsStore } from '../model/settings'
import { PluginSettings } from './settingsStore'

const reread = vi.fn()
let stop = () => {}

beforeEach(() => {
  reread.mockClear()
  stop = subscribeVaultGeneration(reread)
})
afterEach(() => stop())

function settings() {
  const store = new SettingsStore({ load: () => Promise.resolve(null), save: () => Promise.resolve() })
  return { store, host: new PluginSettings({} as App, store, () => {}) }
}

describe('setDdbSettings', () => {
  it('re-reads the open panes when the character folder moves', async () => {
    const { store, host } = settings()
    reread.mockImplementation(() => expect(store.current.ddb.folder).toBe('Party'))
    await host.setDdbSettings({ folder: 'Party' })
    expect(reread).toHaveBeenCalledOnce()
  })

  it('does not for the same folder, or for a setting no list is read from', async () => {
    const { store, host } = settings()
    await host.setDdbSettings({ folder: store.current.ddb.folder })
    await host.setDdbSettings({ exposeToAtlas: false, tokenFolder: 'art', relayUrl: 'https://relay.example' })
    expect(reread).not.toHaveBeenCalled()
    expect(store.current.ddb.tokenFolder).toBe('art')
  })
})

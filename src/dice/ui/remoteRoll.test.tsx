import { useEffect, useState } from 'react'
import { act, render, screen, waitFor } from '@testing-library/react'
import type { App as ObsidianApp } from 'obsidian'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createState } from '../../app/model/state'
import type { ResolvedEffect } from '../../compendium'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { Notice } from '../../test-support/obsidian.stub.test'
import { TestProviders } from '../../test-support/providers.stub.test'
import type { EngineGroup, EngineResult } from '../model/groups'
import type { RemoteTable, RemoteThrow } from '../model/remote'
import type { RollLogEntry } from '../model/rollLog'
import { RollProvider, useRollHost, type RollOutcome } from './RollContext'
import { useRollPlace } from './useRoll'

/**
 * A roll thrown at the GM's table (MYDND-431): the engine carries on from its
 * faces as it does from Atlas's, and the table, not this vault, logs it.
 */

/** Lucky's shape: reroll a d20, the player's choice. */
const REROLL: ResolvedEffect = {
  type: 'dice_intervention',
  mode: 'reroll',
  source: 'Heroic Inspiration',
  sourceKind: 'feat',
  sourceFeatureId: 'hi',
  benefitKey: 'hi',
  benefitName: 'Heroic Inspiration',
}

const app = {
  workspace: { on: () => ({}), offref: () => undefined, getLeavesOfType: () => [] },
  vault: { on: () => ({}), offref: () => undefined, getFileByPath: () => null },
  metadataCache: { on: () => ({}), offref: () => undefined, getFileCache: () => null },
} as unknown as ObsidianApp

function Probe({ shiftKey, effects }: { shiftKey: boolean; effects: ResolvedEffect[] }) {
  const host = useRollHost()
  const [outcome, setOutcome] = useState<RollOutcome | null>(null)
  const { setEffects } = host
  useEffect(() => setEffects(effects, []), [setEffects, effects])
  return (
    <>
      <button
        type="button"
        onClick={() =>
          void host
            .roll({ expr: '1d20+5', label: 'Stealth', character: { name: 'Ana', notePath: 'characters/Ana.md' }, modifiers: { shiftKey }, rollType: 'check' })
            .then(setOutcome)
        }
      >
        go
      </button>
      {host.pending && (
        <button type="button" onClick={host.pending.accept}>
          accept
        </button>
      )}
      <pre data-testid="outcome">{outcome ? JSON.stringify(outcome) : ''}</pre>
    </>
  )
}

function mount({
  answers,
  none = false,
  shiftKey = false,
  effects = [],
  readOnly = false,
}: {
  answers: (EngineResult[] | null)[]
  none?: boolean
  shiftKey?: boolean
  effects?: ResolvedEffect[]
  readOnly?: boolean
}) {
  const vault = new MemoryVault({ 'campaigns/heroes.md': '---\ntitle: Heroes\n---\n' })
  const asked: { spec: RemoteThrow; groups: EngineGroup[] }[] = []
  const settle = vi.fn((_entry: RollLogEntry) => undefined)
  const remote: RemoteTable = {
    open: () => !none,
    subscribe: () => () => undefined,
    thrower: spec =>
      none
        ? null
        : {
            roll: groups => {
              asked.push({ spec, groups })
              return Promise.resolve(answers.shift() ?? null)
            },
            settle,
          },
  }
  render(
    <ObsidianProvider app={app}>
      <TestProviders state={createState(vault)} initialCampaignId="heroes" campaignsReadOnly={readOnly}>
        <RollProvider remote={remote}>
          <Probe shiftKey={shiftKey} effects={effects} />
        </RollProvider>
      </TestProviders>
    </ObsidianProvider>,
  )
  const outcome = async (): Promise<RollOutcome> => {
    await waitFor(() => expect(screen.getByTestId('outcome').textContent).not.toBe(''))
    return JSON.parse(screen.getByTestId('outcome').textContent) as RollOutcome
  }
  return { vault, asked, settle, outcome }
}

beforeEach(() => {
  Notice.shown.length = 0
})

describe('a roll thrown at the GM’s table', () => {
  it('counts the faces it answers, and leaves the log to the table', async () => {
    const t = mount({ answers: [[{ results: [14] }]] })
    screen.getByText('go').click()
    expect(await t.outcome()).toMatchObject({ total: 19 })
    expect(t.asked[0].spec).toEqual({ label: 'Stealth', notePath: 'characters/Ana.md', modifier: 5, advantage: null })
    expect(t.settle).toHaveBeenCalledTimes(1)
    expect(t.settle.mock.calls[0][0]).toMatchObject({ total: 19, simulated: false })
    expect(t.vault.writes).toEqual([])
  })

  it('keeps the better of the pair it threw for advantage', async () => {
    const t = mount({ answers: [[{ results: [3] }, { results: [17] }]], shiftKey: true })
    screen.getByText('go').click()
    expect(await t.outcome()).toMatchObject({ total: 22 })
    expect(t.asked[0].spec.advantage).toBe('advantage')
    expect(t.asked[0].groups).toHaveLength(2)
  })

  it('re-throws at the table too, and settles once with what it came to', async () => {
    const t = mount({ answers: [[{ results: [2] }], [{ results: [18] }]], effects: [REROLL] })
    screen.getByText('go').click()
    ;(await screen.findByText('accept')).click()
    expect(await t.outcome()).toMatchObject({ total: 23 })
    expect(t.asked).toHaveLength(2)
    expect(t.settle).toHaveBeenCalledTimes(1)
    expect(t.settle.mock.calls[0][0]).toMatchObject({ total: 23, dice: [{ face: 18, from: 2 }] })
  })

  it('simulates what the table declines, says so, and logs it here', async () => {
    const t = mount({ answers: [null] })
    screen.getByText('go').click()
    await t.outcome()
    expect(Notice.shown.some(m => m.includes('not thrown at the GM’s table'))).toBe(true)
    expect(t.settle).not.toHaveBeenCalled()
    await waitFor(() => expect(t.vault.writes).toHaveLength(1))
  })

  it('leaves the log alone where only the GM may write it, and does not complain', async () => {
    const t = mount({ answers: [], none: true, readOnly: true })
    screen.getByText('go').click()
    await t.outcome()
    expect(t.vault.writes).toEqual([])
    expect(Notice.shown.filter(m => m.includes('session log'))).toEqual([])
  })

  it('rolls the usual way where it is not the table’s to throw', async () => {
    const t = mount({ answers: [], none: true })
    screen.getByText('go').click()
    await t.outcome()
    expect(Notice.shown.some(m => m.includes('not at the GM’s table, rolled locally'))).toBe(true)
  })
})

describe('where a roll lands', () => {
  function Place({ notePath }: { notePath?: string }) {
    return <p data-testid="place">{useRollPlace(notePath)}</p>
  }
  const place = () => screen.getByTestId('place').textContent

  it('follows the live table as it opens and closes', () => {
    let on = false
    const listeners = new Set<() => void>()
    const remote: RemoteTable = {
      thrower: () => null,
      open: notePath => on && notePath !== 'characters/Bob.md',
      subscribe: listener => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
    }
    const go = (now: boolean) =>
      act(() => {
        on = now
        for (const listener of listeners) listener()
      })
    const page = (notePath: string) => (
      <ObsidianProvider app={app}>
        <TestProviders state={createState(new MemoryVault({}))}>
          <RollProvider remote={remote}>
            <Place notePath={notePath} />
          </RollProvider>
        </TestProviders>
      </ObsidianProvider>
    )
    const { rerender, unmount } = render(page('characters/Ana.md'))
    expect(place()).toBe('elsewhere')
    go(true)
    expect(place()).toBe('table')
    rerender(page('characters/Bob.md'))
    expect(place()).toBe('elsewhere')
    go(false)
    rerender(page('characters/Ana.md'))
    expect(place()).toBe('elsewhere')
    unmount()
    expect(listeners.size).toBe(0)
  })

  it('is nowhere with neither a scene nor a table to wait for', () => {
    render(
      <ObsidianProvider app={app}>
        <TestProviders state={createState(new MemoryVault({}))}>
          <RollProvider>
            <Place />
          </RollProvider>
        </TestProviders>
      </ObsidianProvider>,
    )
    expect(place()).toBe('none')
  })
})

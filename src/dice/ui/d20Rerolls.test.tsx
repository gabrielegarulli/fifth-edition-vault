import { useEffect, useState } from 'react'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { App as ObsidianApp } from 'obsidian'

import type { ResolvedEffect } from '../../compendium'
import { ObsidianProvider } from '../../platform/obsidian/ObsidianContext'
import type { OfferCost } from '../model/interventions'
import { RollProvider, useRollHost, type RollOutcome, type RollRequest } from './RollContext'
import { InterventionPrompt, RollLog } from './RollLog'

/**
 * The d20 rerolls through the real provider and prompt (MYDND-405): several
 * offers at once, what each costs, and whose roll it has to be.
 */

const thrown: string[] = []

function fakeApp(faces: number[], atlas: () => boolean): ObsidianApp {
  const events = { on: () => ({}), offref: () => {} }
  let cursor = 0
  const diceTool = {
    rollDice: (formula: string) => {
      thrown.push(formula)
      const rolls: { die: string; value: number }[] = []
      let modifiers = 0
      for (const m of formula.matchAll(/([+-]?)(\d*)d(\d+)|([+-]?\d+)/g)) {
        if (m[3] === undefined) {
          modifiers += parseInt(m[4], 10)
          continue
        }
        for (let i = 0; i < (m[2] ? parseInt(m[2], 10) : 1); i += 1) {
          rolls.push({ die: `d${m[3]}`, value: faces[cursor] ?? 10 })
          cursor += 1
        }
      }
      return { rolls, modifiers, total: rolls.reduce((a, r) => a + r.value, 0) + modifiers }
    },
  }
  const leaf = { view: { serviceManager: { getToolController: () => ({ getDiceTool: () => diceTool }) } } }
  return {
    workspace: { ...events, openLinkText: () => Promise.resolve(), getLeavesOfType: () => (atlas() ? [leaf] : []) },
    vault: { ...events, getFileByPath: () => null, getResourcePath: () => '' },
    metadataCache: { ...events, getFileCache: () => null },
  } as unknown as ObsidianApp
}

const effect = (source: string, over: Record<string, unknown>): ResolvedEffect =>
  ({ type: 'dice_intervention', source, sourceKind: 'feat', sourceFeatureId: source, benefitKey: null, benefitName: null, ...over })

const LUCK = effect('Luck', { mode: 'reroll', sides: 20, on: [1], scope: ['attack', 'check', 'save', 'initiative'] })
const RELIABLE = effect('Reliable Talent', { mode: 'floor', sides: 20, to: 10, scope: 'check', proficient: true, automatic: true })
const INDOMITABLE = effect('Indomitable', {
  mode: 'reroll', sides: 20, scope: 'save', bonus: 9, spends: { kind: 'use', key: 'indomitable', max: 1 },
})
const INSPIRATION = effect('Heroic Inspiration', { mode: 'reroll', choose: true, spends: { kind: 'inspiration' } })

const spend = vi.fn<(cost: OfferCost) => Promise<void>>()
let outcomes: (RollOutcome | null)[] = []

function Probe({ request, effects }: { request: RollRequest; effects: ResolvedEffect[] }) {
  const { roll, setEffects, clearEffects } = useRollHost()
  const [, bump] = useState(0)
  useEffect(() => setEffects(effects, [], { name: 'Pip', spend }), [setEffects, effects])
  const go = (r: RollRequest): void =>
    void roll(r).then(o => {
      outcomes.push(o)
      bump(n => n + 1)
    })
  return (
    <>
      <button type="button" onClick={() => go(request)}>go</button>
      <button type="button" onClick={() => go({ expr: '1d8', label: 'Second', character: { name: 'Goblin' } })}>second</button>
      <button type="button" onClick={clearEffects}>close</button>
      <InterventionPrompt />
      <RollLog />
    </>
  )
}

const PIP = { name: 'Pip' }

function mount(faces: number[], request: Partial<RollRequest>, effects: ResolvedEffect[], atlas = () => true) {
  render(
    <ObsidianProvider app={fakeApp(faces, atlas)}>
      <RollProvider>
        <Probe request={{ expr: '1d20+5', label: 'Test', character: PIP, rollType: 'check', ...request }} effects={effects} />
      </RollProvider>
    </ObsidianProvider>,
  )
  fireEvent.click(screen.getByText('go'))
}

const button = (name: string | RegExp) => screen.findByRole('button', { name }, { timeout: 3000 })
const settled = async (n = 1): Promise<void> => waitFor(() => expect(outcomes).toHaveLength(n), { timeout: 3000 })

beforeEach(() => {
  thrown.length = 0
  outcomes = []
  spend.mockReset().mockResolvedValue(undefined)
})

describe('d20 rerolls (MYDND-405)', () => {
  it('shows every offer at once, each button named for its source', async () => {
    mount([1, 14], { rollType: 'save' }, [LUCK, INDOMITABLE, INSPIRATION])
    await button('Use it: Luck')
    expect(screen.getByRole('button', { name: 'Use it: Indomitable' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reroll the 1: Heroic Inspiration' })).toBeTruthy()
    expect(within(screen.getByRole('group', { name: 'Change this roll' })).getByRole('alert').textContent).toContain('6')
  })

  it('offers what is left after a free reroll, and logs one line naming both', async () => {
    mount([1, 2, 17], {}, [LUCK, INSPIRATION])
    fireEvent.click(await button('Use it: Luck'))
    fireEvent.click(await button('Reroll the 2'))
    await settled()
    expect(outcomes[0]).toMatchObject({ total: 22, faces: [17] })
    expect(spend.mock.calls).toEqual([[{ kind: 'inspiration' }]])
    expect(screen.getByText('Luck, Heroic Inspiration')).toBeTruthy()
    expect(screen.getByTitle('d20, was 1, then 2')).toBeTruthy()
    // A lone d20 rerolled is a whole test again, so the table sees its total.
    expect(thrown).toEqual(['1d20+5', '1d20+5', '1d20+5'])
  })

  it('adds the Fighter level to Indomitable’s reroll and spends the use', async () => {
    mount([4, 11], { rollType: 'save' }, [INDOMITABLE])
    fireEvent.click(await button('Use it'))
    await settled()
    expect(outcomes[0]).toMatchObject({ total: 25, modifier: 14 })
    expect(thrown).toEqual(['1d20+5', '1d20+14'])
    expect(spend).toHaveBeenCalledWith({ kind: 'use', key: 'indomitable', max: 1 })
  })

  it('waits for the payment before the roll resolves', async () => {
    let paid = (): void => {}
    spend.mockImplementation(() => new Promise<void>(resolve => (paid = resolve)))
    mount([4, 11], {}, [INSPIRATION])
    fireEvent.click(await button('Reroll the 4'))
    await waitFor(() => expect(spend).toHaveBeenCalled(), { timeout: 3000 })
    expect(outcomes).toEqual([])
    paid()
    await settled()
  })

  it('rerolls the die the player picked', async () => {
    mount([2, 5, 6], { expr: '2d6', rollType: 'damage' }, [INSPIRATION])
    fireEvent.click(await button('Reroll the 5'))
    await settled()
    expect(outcomes[0]).toMatchObject({ total: 8, faces: [2, 6] })
  })

  it('applies Reliable Talent with no prompt, and names it', async () => {
    mount([3], { traits: { proficient: true } }, [RELIABLE])
    await settled()
    expect(outcomes[0]).toMatchObject({ total: 15, faces: [10] })
    expect(screen.getByText('Reliable Talent')).toBeTruthy()
  })

  it('applies Reliable Talent after the reroll, not before it', async () => {
    mount([1, 4], { traits: { proficient: true } }, [LUCK, RELIABLE])
    fireEvent.click(await button('Use it'))
    await settled()
    expect(outcomes[0]?.total).toBe(15)
  })

  it('spends nothing when the roll is kept', async () => {
    mount([4], {}, [INSPIRATION])
    fireEvent.click(await button('Keep the roll'))
    await settled()
    expect(outcomes[0]?.total).toBe(9)
    expect(spend).not.toHaveBeenCalled()
  })

  it('offers nothing on a target’s save, or a companion’s roll', async () => {
    mount([1], { character: { name: 'Goblin' }, rollType: 'save' }, [LUCK, INSPIRATION])
    await settled()
    expect(screen.queryByRole('group', { name: 'Change this roll' })).toBeNull()
  })

  it('offers nothing on a companion’s roll under the character’s own name', async () => {
    mount([1], { traits: { companion: true } }, [LUCK, INSPIRATION])
    await settled()
    expect(outcomes[0]?.total).toBe(6)
  })

  it('keeps the open roll when another is made, rather than losing it', async () => {
    mount([4, 7], {}, [INSPIRATION])
    await button('Reroll the 4')
    fireEvent.click(screen.getByText('second'))
    await settled(2)
    expect(outcomes.map(o => o?.total)).toEqual([9, 7])
  })

  it('keeps the open roll and forgets the effects when the sheet closes', async () => {
    mount([4, 4], {}, [INSPIRATION])
    await button('Reroll the 4')
    fireEvent.click(screen.getByText('close'))
    await settled()
    fireEvent.click(screen.getByText('go'))
    await settled(2)
    expect(screen.queryByRole('group', { name: 'Change this roll' })).toBeNull()
  })

  it('rerolls locally what was rolled locally, as on the web', async () => {
    mount([], {}, [effect('Any', { mode: 'reroll', sides: 20 })], () => false)
    fireEvent.click(await button('Use it'))
    await settled()
    expect(outcomes[0]?.simulated).toBe(true)
    expect(screen.getByText('Any')).toBeTruthy()
  })

  it('leaves a roll from the table alone when the scene has gone, and spends nothing', async () => {
    let open = true
    mount([4], {}, [INSPIRATION], () => open)
    const reroll = await button('Reroll the 4')
    open = false
    fireEvent.click(reroll)
    await settled()
    expect(outcomes[0]?.total).toBe(9)
    expect(spend).not.toHaveBeenCalled()
  })
})

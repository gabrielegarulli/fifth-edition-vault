import { describe, expect, it } from 'vitest'

import { MemoryVault } from '../../platform/store/__fixtures__/memoryVault'
import { FenceUnreadableError } from '../../platform/store/fenceForWrite'
import { advanceTurn, createEncounters, ENCOUNTER_FENCE, extractEncounterFromNote } from './encounter'

/**
 * The encounter's write refuses a fence it cannot read (ADR 0003 rule 2,
 * MYDND-369). The tracker still opens it, as an empty fight; the next click
 * used to save that empty fight over the GM's.
 */

const PATH = 'encounters/rimeholt.md'

const note = (lines: string[]): string =>
  ['---', 'title: "rimeholt"', 'campaign: "rimeholt"', '---', '', '```' + ENCOUNTER_FENCE, ...lines, '```', ''].join('\n')

const BROKEN: [string, string][] = [
  ['YAML that does not parse', note(['combatants: [unclosed', '  - name: x'])],
  ['a list where the block should be keys', note(['- name: "Goblin"'])],
  ['combatants that is not a list', note(['combatants: "goblins"'])],
  ['a bare `-` among the combatants', note(['round: 2', 'combatants:', '  - name: "Goblin"', '    hp: 7', '  -'])],
]

describe('the encounter store refuses an encounter it cannot read', () => {
  for (const [label, md] of BROKEN) {
    it(label, async () => {
      const vault = new MemoryVault({ [PATH]: md })
      await expect(createEncounters(vault).mutate('rimeholt', advanceTurn)).rejects.toThrow(FenceUnreadableError)
      expect(vault.files.get(PATH)).toBe(md)
    })
  }

  it('while the reader still opens it', () => {
    expect(extractEncounterFromNote(BROKEN[0][1]).combatants).toEqual([])
  })

  it('still writes an encounter that has no note yet', async () => {
    const vault = new MemoryVault()
    const after = await createEncounters(vault).mutate('rimeholt', s => ({ ...s, round: 3 }))
    expect(after.round).toBe(3)
    expect(vault.files.get(PATH)).toContain('round: 3')
  })
})

import { describe, expect, it } from 'vitest'

import { DEFAULT_NOTE_FOLDERS, parseNote } from '../../../../platform'
import { importOptionalFeatures, mapOptionalFeature, type WritableVault } from '../../'
import {
  consumesOf,
  featureTypeLabel,
  prerequisiteLevelOf,
  prerequisiteLine,
  prerequisitesOf,
  referenceName,
} from '../../helpers/optionalFeatureHelpers'

/** The vault-optional-feature fence, parsed as the catalog parses it. */
function fenceOf(markdown: string): Record<string, unknown> {
  const match = /```vault-optional-feature\n([\s\S]*?)\n```/.exec(markdown)
  if (!match) throw new Error('no vault-optional-feature fence')
  return parseNote(`---\n${match[1]}\n---\n`).frontmatter
}

describe('optional feature mapper (MYDND-330)', () => {
  it('maps an invocation: kind, codes, the prerequisite flat and structured', async () => {
    const note = await mapOptionalFeature({
      name: 'Agonizing Blast',
      source: 'XPHB',
      page: 155,
      featureType: ['EI'],
      prerequisite: [
        {
          spell: [{ choose: 'level=0|class=Warlock', entry: 'a Warlock Cantrip That Deals Damage', entrySummary: 'Warlock Cantrip That Deals Damage' }],
          level: { level: 2, class: { name: 'Warlock', source: 'XPHB', visibleStats: true } },
        },
      ],
      entries: [
        'Choose one of your known {@filter Warlock cantrips|spells|level=0|class=Warlock} that deals damage.',
        { type: 'entries', entries: [{ type: 'entries', name: 'Repeatable', entries: ['You can gain this invocation more than once.'] }] },
      ],
    })
    expect(note.kind).toBe('optionalFeature')
    const { frontmatter, body } = parseNote(note.markdown)
    expect(frontmatter).toMatchObject({
      title: 'Agonizing Blast',
      type: 'optional-feature',
      kind: 'Eldritch Invocation',
      feature_type: ['EI'],
      prerequisite: 'Level 2+ Warlock, Warlock Cantrip That Deals Damage',
      prerequisite_level: 2,
      tags: ['optional-feature'],
    })
    expect(body).toContain('**Prerequisite:** Level 2+ Warlock, Warlock Cantrip That Deals Damage')
    expect(body).toContain('Choose one of your known Warlock cantrips that deals damage.')
    expect(body).toContain('**Repeatable.** You can gain')
    expect(fenceOf(note.markdown)).toEqual({
      feature_type: ['EI'],
      prerequisites: [{ level: 2, class: 'Warlock', spells: ['Warlock Cantrip That Deals Damage'] }],
    })
  })

  it('maps a maneuver: what it spends, and no prerequisite', async () => {
    const note = await mapOptionalFeature({
      name: 'Ambush',
      source: 'XPHB',
      featureType: ['MV:B'],
      consumes: { name: 'Superiority Die' },
      entries: ['You can expend one Superiority Die.'],
    })
    const { frontmatter, body } = parseNote(note.markdown)
    expect(frontmatter).toMatchObject({ kind: 'Maneuver, Battle Master', consumes: 'Superiority Die' })
    expect(frontmatter.prerequisite).toBeUndefined()
    expect(frontmatter.prerequisite_level).toBeUndefined()
    expect(body).not.toContain('**Prerequisite:**')
    expect(fenceOf(note.markdown)).toEqual({ feature_type: ['MV:B'], consumes: { name: 'Superiority Die' } })
  })

  it('labels several codes, and keeps a homebrew code as written', async () => {
    const { frontmatter } = parseNote((await mapOptionalFeature({ name: 'Two Ways', source: 'HB', featureType: ['FS:F', 'FS:R', 'ZZ'], entries: ['x'] })).markdown)
    expect(frontmatter.kind).toBe('Fighting Style; Fighter · Fighting Style; Ranger · ZZ')
    expect(frontmatter.feature_type).toEqual(['FS:F', 'FS:R', 'ZZ'])
  })
})

describe('optional feature prerequisites', () => {
  it('reads every key the data uses, and drops the rest', () => {
    expect(
      prerequisitesOf([
        { level: 15, pact: 'Chain' },
        { optionalfeature: ['pact of the legion|wow'], item: ['A suit of armor (requires attunement)'] },
        { otherSummary: { entry: 'Renown 25+ with a {@book Dragonmarked House|EFA|5|Dragonmarked House Renown}', entrySummary: 'Dragonmarked House Renown 25+' } },
        { psionics: true },
      ]),
    ).toEqual([
      { level: 15, pact: 'Chain' },
      { features: ['Pact of the Legion'], items: ['A suit of armor (requires attunement)'] },
      { other: 'Dragonmarked House Renown 25+' },
    ])
  })

  it('says alternatives with "or", and takes the lowest level', () => {
    const alternatives = [{ level: 9, class: 'Warlock' }, { level: 5, pact: 'Blade' }]
    expect(prerequisiteLine(alternatives)).toBe('Level 9+ Warlock; or Level 5+, Pact of the Blade')
    expect(prerequisiteLevelOf(alternatives)).toBe(5)
    expect(prerequisiteLine([])).toBeNull()
    expect(prerequisiteLevelOf([{ pact: 'Tome' }])).toBeNull()
  })

  it("renders a homebrew book's tagged reference rather than title-casing its markup", () => {
    expect(prerequisitesOf([{ spell: ['{@spell Guidance}, {@spell Resistance}'] }])).toEqual([{ spells: ['Guidance, Resistance'] }])
  })

  it('names a reference as the book prints it', () => {
    expect(referenceName('eldritch blast#c')).toBe('Eldritch Blast')
    expect(referenceName('pact of the blade|xphb')).toBe('Pact of the Blade')
  })

  it('reads what a use spends, with its amount when given', () => {
    expect(consumesOf({ name: 'Superiority Die' })).toEqual({ name: 'Superiority Die' })
    expect(consumesOf({ name: 'Ki', amount: 2 })).toEqual({ name: 'Ki', amount: 2 })
    expect(consumesOf({ amount: 2 })).toBeNull()
    expect(consumesOf(undefined)).toBeNull()
  })

  it('labels a code 5etools ships', () => {
    expect(featureTypeLabel('EI')).toBe('Eldritch Invocation')
    expect(featureTypeLabel('MYBREW')).toBe('MYBREW')
  })
})

describe('optional feature importer (MYDND-330)', () => {
  it('skips an SRD 5.2.1 record and writes the rest under optional-features', async () => {
    const files: Record<string, string> = {}
    const vault: WritableVault = {
      exists: async path => path in files,
      list: async () => ({ files: [], folders: [] }),
      read: async path => files[path] ?? '',
      create: async (path, text) => {
        files[path] = text
      },
      process: async (path, transform) => {
        files[path] = transform(files[path] ?? '')
      },
    }
    const counts = await importOptionalFeatures(
      vault,
      [
        { name: 'Agonizing Blast', source: 'XPHB', srd52: true, featureType: ['EI'], entries: ['x'] },
        { name: 'Lantern Gaze', source: 'HB', featureType: ['EI'], entries: ['y'] },
      ],
      DEFAULT_NOTE_FOLDERS,
    )
    expect(counts).toMatchObject({ imported: 1, skipped: 1 })
    expect(Object.keys(files)).toEqual(['Homebrew/5etools/optional-features/lantern-gaze.md'])
  })
})

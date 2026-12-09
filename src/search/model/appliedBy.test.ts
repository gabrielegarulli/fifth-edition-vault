import { describe, expect, it } from 'vitest'

import { groupByKind, indexAppliedBy, linkTarget, linkUse, noteLinks } from './appliedBy'
import type { SearchEntry, SearchKind } from './search'

const entry = (kind: SearchKind, name: string): SearchEntry => ({
  key: `${kind}:${name}`,
  kind,
  name,
  sub: '',
  terms: '',
  route: '/',
  notePath: `${kind}/${name}.md`,
})

/** What `body` does with `target`, as the index reads it. */
const uses = (body: string, target: string) => noteLinks(body).filter(l => l.target === target).map(l => linkUse(l.context))

describe('linkTarget', () => {
  it('reads a link the ways a note writes one', () => {
    expect(linkTarget('Charmed')).toBe('charmed')
    expect(linkTarget('conditions/charmed')).toBe('charmed')
    expect(linkTarget(' Charmed.md ')).toBe('charmed')
  })
})

describe('noteLinks', () => {
  it('finds each link in the text, skipping the frontmatter and pictures', () => {
    const body = ['---', 'related: "[[Frightened]]"', '---', '![[Vampire.webp]]', 'It bites. The target has the [[Charmed|charmed]] condition.'].join('\n')
    expect(noteLinks(body)).toEqual([{ target: 'charmed', context: 'The target has the  …  condition.' }])
  })

  it('splits a fence string at its escaped line breaks', () => {
    const body = '    desc: "Regenerates.\\n\\nThe target has the [[Paralyzed]] condition until it heals."'
    expect(noteLinks(body).map(l => l.context)).toEqual(['The target has the  …  condition until it heals."'])
  })
})

// Each sentence is a real note's, from Lore on 2026-12-05.
describe('linkUse: what a note does with the condition it links', () => {
  it('gives it', () => {
    expect(uses('On a failed save, the target has the [[Charmed]] condition until the spell ends or until you or your allies damage it.', 'charmed')).toEqual(['applies'])
    // Vampire: "doesn't end the spell" is not ending the condition.
    expect(uses("The [[Charmed]] target is a willing recipient of the vampire's Bite, the damage of which doesn't end the spell.", 'charmed')).toEqual(['applies'])
    // Captivate Undead: an aside about immunity protects no one.
    expect(uses('On a failed save, for the duration, the target has the [[Charmed]] condition (ignoring any Immunity to that condition), and it is Friendly toward you.', 'charmed')).toEqual(['applies'])
  })

  it('keeps it off or ends it, for every link of a run', () => {
    expect(uses('The creature has Immunity to the [[Charmed]] and [[Frightened]] conditions until the spell ends.', 'frightened')).toEqual(['counters'])
    expect(uses('The target is no longer possessed, [[Charmed]], or [[Frightened]] by such creatures.', 'frightened')).toEqual(['counters'])
    expect(uses('If the creature has the [[Charmed]], [[Frightened]], [[Paralyzed]], [[Poisoned]], or [[Stunned]] condition, the condition ends.', 'stunned')).toEqual(['counters'])
    expect(uses('If the target is already possessed, [[Charmed]], or [[Frightened]] by such a creature, the target has Advantage on any new saving throw against the relevant effect.', 'charmed')).toEqual(['counters'])
  })

  it('reads a list item after its lead-in’s last clause', () => {
    const restoration = 'You touch a creature and magically remove one of the following effects from it:\n\n- The [[Charmed]] or [[Petrified]] condition'
    expect(uses(restoration, 'petrified')).toEqual(['counters'])
    // Pestilence: the "no longer Poisoned" before the comma is not the list's.
    const pestilence = "If it fails three times, the target is no longer [[Poisoned]], but it is subjected to the chosen contagion:\n\n- **Raging Henbane.** The creature is [[Charmed]] by all creatures it can see."
    expect(uses(pestilence, 'poisoned')).toEqual(['counters'])
    expect(uses(pestilence, 'charmed')).toEqual(['applies'])
  })

  it('only names it, as a gate or as who a creature already is', () => {
    expect(uses('A creature immune to being [[charmed]] is unaffected by this spell.', 'charmed')).toEqual(['mentions'])
    expect(uses("Creatures that can't be [[charmed]] are immune to this spell.", 'charmed')).toEqual(['mentions'])
    expect(uses('You touch a creature that is possessed by or has the [[Charmed]] condition from one or more creatures.', 'charmed')).toEqual(['mentions'])
    // The Titan's "isn't" is about the space, after the link.
    expect(uses("The titan throws a Large or smaller creature [[Grappled]] by it to a space that isn't in the air.", 'grappled')).toEqual(['applies'])
  })
})

describe('indexAppliedBy', () => {
  const notes = [
    { entry: entry('spell', 'Charm Person'), body: 'On a failed save, the target has the [[Charmed]] condition.' },
    { entry: entry('monster', 'Vampire'), body: "The [[Charmed]] target is a willing recipient of the vampire's Bite." },
    { entry: entry('spell', 'Calm Emotions'), body: 'The creature has Immunity to the [[Charmed]] and [[Frightened]] conditions.' },
    {
      entry: entry('spell', 'Dispel Evil and Good'),
      body: 'You touch a creature that is possessed by or has the [[Charmed]] condition. The target is no longer possessed or [[Charmed]] by such creatures.',
    },
    { entry: entry('spell', 'Daydream'), body: 'A creature immune to being [[charmed]] is unaffected by this spell.' },
    {
      // It gives Frightened, and a later sentence ends it: it applies.
      entry: entry('spell', 'Cause Fear'),
      body: 'The target has the [[Frightened]] condition. The target can repeat the save, ending the [[Frightened]] condition on a success.',
    },
    { entry: entry('item', 'Locket'), body: 'A trinket. See [[Charm Person]].' },
  ]
  const index = indexAppliedBy(notes, ['Charmed', 'Frightened', 'Grappled'])
  const names = (list: SearchEntry[] | undefined) => list?.map(e => e.name)

  it('lists each note once, under the strongest thing it does', () => {
    expect(names(index.get('charmed')?.applies)).toEqual(['Charm Person', 'Vampire'])
    expect(names(index.get('charmed')?.counters)).toEqual(['Calm Emotions', 'Dispel Evil and Good'])
    expect(names(index.get('charmed')?.mentions)).toEqual(['Daydream'])
    expect(names(index.get('frightened')?.applies)).toEqual(['Cause Fear'])
    expect(names(index.get('frightened')?.counters)).toEqual(['Calm Emotions'])
  })

  it('has nothing for a condition no note links, and ignores a link to anything else', () => {
    expect(index.get('grappled')).toBeUndefined()
    expect(index.has('charm person')).toBe(false)
  })

  it('groups by kind in the search’s order', () => {
    expect(groupByKind(index.get('charmed')!.applies).map(g => g.kind)).toEqual(['spell', 'monster'])
  })
})

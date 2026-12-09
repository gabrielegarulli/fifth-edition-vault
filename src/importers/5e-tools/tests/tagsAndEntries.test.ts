import { describe, expect, it } from 'vitest'
import { renderEntries } from '../helpers/entries'
import { renderTags } from '../helpers/tags'

describe('5etools inline tags (MYDND-291)', () => {
  it('shows a reference tag’s display text, or its name, without links by default', () => {
    expect(renderTags('{@spell fireball|XPHB}')).toBe('fireball')
    expect(renderTags('{@spell fireball|XPHB|the spell}')).toBe('the spell')
    expect(renderTags('{@condition Prone|XPHB}')).toBe('Prone')
    expect(renderTags('{@classFeature Rage|Barbarian|XPHB|1|XPHB|raging}')).toBe('raging')
    expect(renderTags('{@subclassFeature Sculpt Spells|Wizard|XPHB|Evoker|XPHB|3|XPHB|sculpting}')).toBe('sculpting')
  })

  it('links the six linkable references when asked', () => {
    expect(renderTags('{@spell fireball|XPHB}', { links: true })).toBe('[[spells/fireball|fireball]]')
    expect(renderTags('{@variantrule Long Rest|XPHB}', { links: true })).toBe('[[variant-rules/long-rest|Long Rest]]')
    expect(renderTags('{@skill Perception|XPHB}', { links: true })).toBe('Perception')
  })

  it('keeps the first segment of navigation tags, whose display text comes first', () => {
    expect(renderTags('{@filter Warlock spells|spells|class=Warlock}')).toBe('Warlock spells')
    expect(renderTags('{@book Chapter 7|XPHB|7}')).toBe('Chapter 7')
    expect(renderTags('{@quickref Cover||3}')).toBe('Cover')
    expect(renderTags('{@link the site|https://5e.tools}')).toBe('[the site](https://5e.tools)')
  })

  it('renders dice, checks and chances', () => {
    expect(renderTags('{@damage 2d6 + 3}')).toBe('2d6 + 3')
    expect(renderTags('{@dice 1d20|a d20}')).toBe('a d20')
    expect(renderTags('{@scaledamage 8d6|3-9|1d6}')).toBe('1d6')
    expect(renderTags('{@hit 7}')).toBe('+7')
    expect(renderTags('{@hit -1}')).toBe('-1')
    expect(renderTags('{@d20 5}')).toBe('+5')
    expect(renderTags('{@dc 15}')).toBe('DC 15')
    expect(renderTags('{@chance 25|||Random reading!|Regular reading}')).toBe('25%')
    expect(renderTags('{@skillCheck stealth 5}')).toBe('+5')
  })

  it('renders the 2024 attack and save labels', () => {
    expect(renderTags('{@atkr m}')).toBe('*Melee Attack Roll:*')
    expect(renderTags('{@atkr m,r}')).toBe('*Melee or Ranged Attack Roll:*')
    expect(renderTags('{@atk rw,mw}')).toBe('*Melee or Ranged Attack Roll:*')
    expect(renderTags('{@actSave dex}')).toBe('*Dexterity Saving Throw:*')
    expect(renderTags('{@actSaveFail} {@actSaveSuccess} {@actSaveSuccessOrFail}')).toBe('*Failure:* *Success:* *Failure or Success:*')
    expect(renderTags('{@actTrigger} {@actResponse}')).toBe('*Trigger:* *Response:*')
    expect(renderTags('{@h}7 {@hom}')).toBe('*Hit:* 7 *Hit or Miss:* ')
    expect(renderTags('{@recharge}')).toBe('(Recharge 6)')
    expect(renderTags('{@recharge 5}')).toBe('(Recharge 5–6)')
  })

  it('resolves nested tags innermost first, and leaves no markup behind', () => {
    expect(renderTags('{@b {@spell fireball|XPHB}}')).toBe('**fireball**')
    expect(renderTags('{@i {@b deep {@condition Prone}}}')).toBe('***deep Prone***')
    expect(renderTags('{@unknownTag first|second}')).toBe('first')
    expect(renderTags('plain text')).toBe('plain text')
  })
})

describe('5etools entries (MYDND-291)', () => {
  const plain = { tags: (text: string) => renderTags(text) }

  it('renders named blocks run-in, bold or plain', () => {
    const entries = ['Intro.', { type: 'entries', name: 'Mimicry', entries: ['You mimic.'] }]
    expect(renderEntries(entries, plain)).toBe('Intro.\n\n**Mimicry.** You mimic.')
    expect(renderEntries(entries, { ...plain, names: 'plain' })).toBe('Intro.\n\nMimicry. You mimic.')
  })

  it('renders a list, and an item’s nested block stays inside its bullet', () => {
    const list = {
      type: 'list',
      items: [
        'One',
        { type: 'item', name: 'Two', entry: 'Second.' },
        { type: 'item', name: 'Three', entries: ['Third.', { type: 'list', items: ['nested'] }] },
      ],
    }
    expect(renderEntries([list], plain)).toBe('- One\n- **Two.** Second.\n- **Three.** Third.\n  \n  - nested')
  })

  it('renders a table with its caption, roll cells, row objects and escaped pipes', () => {
    const table = {
      type: 'table',
      caption: 'Omens',
      colLabels: ['{@dice d6}', 'Omen'],
      rows: [
        [{ type: 'cell', roll: { min: 1, max: 3 } }, 'Weal'],
        { type: 'row', row: [{ type: 'cell', roll: { exact: 4 } }, '{@spell bless|XPHB}'] },
      ],
    }
    expect(renderEntries([table], plain)).toBe([
      '**Omens**',
      '',
      '| d6 | Omen |',
      '| --- | --- |',
      '| 1–3 | Weal |',
      '| 4 | bless |',
    ].join('\n'))
    const linked = renderEntries([{ type: 'table', colLabels: ['Spell'], rows: [['{@spell bless|XPHB}']] }], { tags: text => renderTags(text, { links: true }) })
    expect(linked).toContain('| [[spells/bless\\|bless]] |')
  })

  it('renders insets and quotes as blockquotes, and variants with their label', () => {
    expect(renderEntries([{ type: 'inset', name: 'Lore', entries: ['Old.', 'Older.'] }], plain))
      .toBe('> **Lore.** Old.\n>\n> Older.')
    expect(renderEntries([{ type: 'insetReadaloud', entries: ['Read me.'] }], plain)).toBe('> Read me.')
    expect(renderEntries([{ type: 'quote', entries: ['To be.'], by: 'Hamlet', from: 'Act III' }], plain))
      .toBe('> To be.\n>\n> — Hamlet, Act III')
    expect(renderEntries([{ type: 'variant', name: 'Swarms', entries: ['Many.'] }], plain)).toBe('> **Variant: Swarms.** Many.')
  })

  it('renders options, abilityDc and abilityAttackMod, and drops images', () => {
    expect(renderEntries([{ type: 'options', entries: [{ type: 'entries', name: 'A', entries: ['First.'] }] }], plain)).toBe('**A.** First.')
    expect(renderEntries([{ type: 'abilityDc', name: 'Spell', attributes: ['int'] }], plain))
      .toBe('**Spell save DC** = 8 + your Proficiency Bonus + your Intelligence modifier')
    expect(renderEntries([{ type: 'abilityAttackMod', name: 'Spell', attributes: ['wis', 'cha'] }], plain))
      .toBe('**Spell attack modifier** = your Proficiency Bonus + your Wisdom or Charisma modifier')
    expect(renderEntries([{ type: 'image', href: {} }, 'After.'], plain)).toBe('After.')
  })
})

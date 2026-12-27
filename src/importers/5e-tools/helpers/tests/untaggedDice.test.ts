import { describe, expect, it } from 'vitest'
import { damageTypesFromRecord } from '../spellHelpers'
import { inDiceOrder, spellDice } from '../spellDice'
import { withPlainDice } from '../untaggedDice'

/**
 * Books that write their dice as plain words (MYDND-491). The same cases as
 * `dnd-rules-engine`'s `tests/untaggedDice.test.ts`, because the two files are
 * copies: change one, change the other.
 */
describe('withPlainDice', () => {
  /** What the note gets: the dice keys, and the types in their order. */
  const read = (raw: Record<string, unknown>) => {
    const record = withPlainDice(raw)
    return { ...spellDice(record), types: inDiceOrder(damageTypesFromRecord(record.damageInflict), record.entries) }
  }
  const higher = (text: string) => [{ type: 'entries', name: 'At Higher Levels', entries: [text] }]

  it('a tagged record is handed back as it is', () => {
    const raw = { entries: ['The target takes {@damage 1d6} Fire damage, or 3d6 Cold damage.'] }
    expect(withPlainDice(raw)).toBe(raw)
    const scaled = { entries: ['It takes 3d6 Cold damage.'], entriesHigherLevel: higher('Up by {@scaledamage 3d6|1-9|1d6}.') }
    expect(withPlainDice(scaled)).toBe(scaled)
  })

  it('Death Touch: plain damage, its type, and what a slot adds', () => {
    expect(read({
        entries: ['On a hit, the target takes 4d8 necrotic damage and is cursed until the end of its next turn.'],
        entriesHigherLevel: higher('When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d8 for each slot level above 3rd.'),
      })).toEqual({ damage_dice: '4d8', upcast_dice: '1d8', types: ['necrotic'] })
  })

  it("Bleak Flame: damage equal to dice, and the Undead's healing is not it", () => {
    expect(read({
        entries: [
          'On a hit, the target takes necrotic damage equal to 2d8 + your spellcasting ability modifier. If the target is a willing Undead creature, it instead regains a number of hit points equal to 1d8 + your spellcasting ability modifier.',
        ],
        entriesHigherLevel: higher('The damage or healing increases by 1d8 for each slot level above 1st.'),
      })).toEqual({ damage_dice: '2d8', upcast_dice: '1d8', types: ['necrotic'] })
  })

  it("Bolt of Decay: the hit's dice, not the ones at the start of each turn", () => {
    const entries = 'On a hit, the target takes 1d8 necrotic damage, and at the start of each of the target’s turns, it takes 1d4 necrotic damage.'
    expect(read({ entries: [entries] }).damage_dice).toBe('1d8')
  })

  it("Shadow Lash and Earthen Fist: a cantrip's tiers out of the prose", () => {
    expect(read({ entries: ['The target takes 1d6 necrotic damage.', 'This spell’s damage increases by 1d6 when you reach 5th level (2d6), 11th level (3d6), and 17th level (4d6).'] })).toEqual({ damage_dice: '1d6', cantrip_dice: ['1d6', '2d6', '3d6', '4d6'], types: ['necrotic'] })
    expect(read({ entries: ['the  target takes 1d8 Bludgeoning damage. Cantrip Upgrade. The damage and distance a target  is pushed increases when you reach levels 5 (2d8 and 10  feet), 11 (3d8 and 15 feet), and 17 (4d8 and 20 feet).'] })).toEqual({ damage_dice: '1d8', cantrip_dice: ['1d8', '2d8', '3d8', '4d8'], types: ['bludgeoning'] })
  })

  it('Swarm: a cantrip that adds dice only from level 5', () => {
    expect(read({
        entries: ['The target must succeed on a saving throw or be Poisoned.'],
        entriesHigherLevel: higher('On a failed save, the target takes extra Poison damage when you reach levels 5 (1d10), 11 (2d10), and 17 (3d10).'),
      })).toEqual({ cantrip_dice: ['', '1d10', '2d10', '3d10'], types: ['poison'] })
  })

  it("Hallucinogenic Cloud: a slot's growth inside the main text, words broken at a line's end", () => {
    expect(read({ entries: ['A creature that ends its turn Frightened takes  2d6 Psy- chic damage. Using a Higher-Level Spell Slot. The damage increas- es by 1d6 for each spell slot level above 2.'] })).toEqual({ damage_dice: '2d6', upcast_dice: '1d6', types: ['psychic'] })
  })

  it('Soul Rend: two kinds of damage, and both grow', () => {
    expect(read({ entries: ['A creature takes 4d6 Psychic damage and 4d6 Necrotic damage. Using a Higher-Level Spell Slot. Both damage types  each increase by 1d6 for each spell slot level above 4.'] })).toEqual({ damage_dice: '4d6', extra_damage_dice: '4d6', extra_damage_types: ['necrotic'], upcast_dice: '1d6', extra_upcast_dice: '1d6', types: ['psychic', 'necrotic'] })
  })

  it('Magnetite Shard and Lungburst: a second kind the text joins its own way', () => {
    const shard = read({ entries: ['taking 4d6 Cold damage and 3d6 Piercing on a failed save or half as much damage on a successful one.'] })
    expect([shard.damage_dice, shard.extra_damage_dice, shard.extra_damage_types]).toEqual(['4d6', '3d6', ['piercing']])
    const lung = read({ name: 'Lungburst', entries: ['a creature takes 7d6 Necrotic damage, 7d6 Thunder damage, is unable to breathe and begins Suffocating.'] })
    expect([lung.damage_dice, lung.extra_damage_dice, lung.types]).toEqual(['7d6', '7d6', ['necrotic', 'thunder']])
  })

  it('Lingering Image and Foreboding: an average before the dice, and a base damage', () => {
    expect(read({ entries: ['the creature takes 14  (4d6) Psychic damage.'] })).toEqual({ damage_dice: '4d6', types: ['psychic'] })
    expect(read({ entries: ["the target takes Psychic damage equal to the total. The spell's base damage is 6d10. Using a Higher-Level Spell Slot. The base damage  increases by 1d10 for each spell slot level above 6."] })).toEqual({ damage_dice: '6d10', upcast_dice: '1d10', types: ['psychic'] })
  })

  it("Sanguine Shield: the caster's own price is not the damage", () => {
    expect(read({ entries: ['You sacrifice a portion of your life force, taking 1d6 necrotic damage, to form a shield. When the target is hit, the shield deals 2d6 necrotic damage to the attacker.'] }).damage_dice).toBe('2d6')
  })

  it("dice that are not the cast's: a stat block's, and the target's own", () => {
    const none = { types: [] }
    expect(read({ entries: ["Small Plant, Neutral AC 11 + the spell's level HP 35 Hit: 1d8 + 3 Slashing damage."] })).toEqual(none)
    // Raise Horde, its stat block a line at a time.
    const horde = { type: 'entries', name: 'Undead Horde', entries: ["{@b AC} 10 + the spell's level", '{@b Bladestorm (Skeletons Only).} Hit: 22 (4d10) Slashing damage.'] }
    expect(read({ entries: ['You raise a horde.', horde] })).toEqual(none)
    expect(read({ name: 'Boneless', entries: ['It takes 1d10 force damage for every 5 feet it is moved.'] })).toEqual(none)
  })

  it("a record's own damage types are kept", () => {
    expect(read({ entries: ['It takes 1d8 thunder damage.'], damageInflict: ['thunder', 'cold'] }).types).toEqual(['thunder', 'cold'])
  })
})

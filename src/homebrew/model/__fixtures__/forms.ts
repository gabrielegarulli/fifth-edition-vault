import { emptyEffect, type EffectForm } from '../effects'
import { emptyForm, type BuilderForm, type FeatForm } from '../forms'
import type { BuilderKind } from '../kinds'

/**
 * Every builder's form, every field filled in (MYDND-233): what the builder
 * suite reads back, and what the edit suite round-trips (MYDND-272).
 */

export const effect = (type: EffectForm['type'], over: Partial<EffectForm> = {}): EffectForm => ({ ...emptyEffect(type), ...over })

/** Hearthbound Resolve, as a GM fills the feat builder in: the full feat template's feat. */
export function hearthbound(): FeatForm {
  return {
    ...emptyForm('feat', 'Homebrew'),
    name: 'Hearthbound Resolve',
    featKind: 'general',
    prerequisite: 'Level 4+',
    description: 'You carry the warmth of home with you. You gain the following benefits.',
    benefits: [
      {
        name: 'Ability Score Increase',
        text: 'Increase your Constitution or Wisdom score by 1, to a maximum of 20.',
        effects: [effect('ability_score_choice', { options: ['con', 'wis'] })],
      },
      { name: 'Steady Flame', text: 'You have Resistance to Fire damage.', effects: [effect('resistance', { damageType: 'fire' })] },
      {
        name: "Hearth's Rest",
        text: 'When you finish a Short Rest, you can regain one spent Hit Point Die.',
        effects: [effect('feature_resource', { name: "Hearth's Rest", uses: '1', resets: 'long_rest' })],
      },
    ],
  }
}

/** Every field of every kind filled in. */
export const FULL: Record<BuilderKind, () => BuilderForm> = {
  spell: () => ({
    ...emptyForm('spell', 'Homebrew'),
    name: 'Ember Ward',
    level: '1',
    school: 'Abjuration',
    castingTime: 'Bonus Action',
    range: 'Self',
    components: 'V, S, M (a pinch of ash)',
    duration: 'Concentration, up to 1 minute',
    concentration: true,
    classes: ['Sorcerer', 'Wizard'],
    damageDice: '1d6',
    damageType: 'fire',
    upcastDice: '1d6',
    upcastEvery: '2',
    description: 'A ring of low embers circles you for the duration.',
  }),
  condition: () => ({ ...emptyForm('condition', 'Homebrew'), name: 'Smouldering', description: '**Embers.** You take 1d4 Fire damage.' }),
  language: () => ({
    ...emptyForm('language', 'Homebrew'),
    name: 'Emberspeech',
    languageType: 'exotic',
    script: 'Ignan',
    typicalSpeakers: 'Salamanders, Fire giants',
    origin: 'The Elemental Plane of Fire',
    description: 'A tongue of crackles and hisses, written in soot.',
  }),
  item: () => ({
    ...emptyForm('item', 'Lantern Codex'),
    name: 'Lantern Pole',
    itemType: 'Melee Weapon',
    costGp: '0.5',
    weight: '6',
    weaponCategory: 'simple',
    damage: '1d6',
    damageType: 'bludgeoning',
    versatileDamage: '1d8',
    properties: ['Reach', 'Versatile'],
    mastery: 'Topple',
    description: 'A 10-foot pole with an iron hook at one end.',
  }),
  'magic-item': () => ({
    ...emptyForm('magic-item', 'Homebrew'),
    name: 'Cloak of Kindled Embers',
    itemType: 'Wondrous Item',
    rarity: 'uncommon',
    requiresAttunement: true,
    attunementRestriction: 'a Lanternkeeper',
    weight: '1',
    charges: '3',
    recharge: 'dawn',
    rechargeAmount: '1d3',
    casts: ['Ember Ward'],
    effects: [effect('ac_bonus', { amount: '1' }), effect('resistance', { damageType: 'cold' })],
    description: 'While you wear this cloak, you gain a +1 bonus to Armor Class.',
  }),
  feat: hearthbound,
  // The full templates' species, background and subclass, as a GM fills the builders in (MYDND-308).
  species: () => ({
    ...emptyForm('species', 'Homebrew'),
    name: 'Mossborn',
    creatureType: 'Humanoid',
    sizes: ['Small', 'Medium'],
    speed: '30',
    darkvision: '60',
    description: 'Mossborn are patient folk of the deep woods.',
    traits: [
      { name: 'Mossy Hide', text: 'You have Resistance to Poison damage.', effects: [effect('resistance', { damageType: 'poison' })] },
      { name: 'Forest Sense', text: 'You have proficiency in the Survival skill.', effects: [effect('skill_proficiency', { skill: 'survival' })] },
      {
        name: 'Deep Roots',
        text: 'Your Hit Point maximum increases by 1, and it increases by 1 again whenever you gain a level.',
        effects: [effect('hp_bonus_per_level', { amount: '1' })],
      },
      { name: 'Woodland Tongue', text: 'You can speak, read, and write Common and one other language of your choice.', effects: [] },
    ],
    languages: ['Common'],
    languageChoices: '1',
  }),
  background: () => ({
    ...emptyForm('background', 'Homebrew'),
    name: 'Lamplighter',
    originFeat: 'Alert',
    abilities: ['dex', 'wis', 'cha'],
    skills: ['perception', 'sleight_of_hand'],
    tools: ["Tinker's tools"],
    description: 'You walked the streets at dusk, lighting the lamps one by one.',
  }),
  subclass: () => ({
    ...emptyForm('subclass', 'Homebrew'),
    name: 'Hearthguard',
    className: 'Fighter',
    classSource: 'XPHB',
    subclassTitle: 'Fighter Subclass',
    description: 'Hearthguards stand watch over the places people gather.',
    features: [
      {
        name: 'Keeper of the Flame',
        level: '3',
        text: 'You gain proficiency in Wisdom saving throws.',
        effects: [effect('saving_throw_proficiency', { ability: 'wis' })],
      },
      {
        name: 'Ward the Hearth',
        level: '3',
        text: 'As a Bonus Action, you can give each ally within 10 feet of you Temporary Hit Points equal to your Fighter level.',
        effects: [effect('feature_resource', { name: 'Ward the Hearth', usesProficiency: true, resets: 'long_rest' })],
      },
      { name: 'Unbowed', level: '10', text: 'You have Resistance to Fire damage.', effects: [effect('resistance', { damageType: 'fire' })] },
    ],
  }),
}

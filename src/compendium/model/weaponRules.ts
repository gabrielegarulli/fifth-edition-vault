// What a weapon's mastery and its properties do, in a line each: the sheet's
// cue beside a weapon (MYDND-278), and what the search shows of one whose
// rule the vault has no note for (MYDND-421).

/**
 * What each mastery lets the wielder do, as a cue beside the weapon
 * (MYDND-278). The sheet cannot see a hit, so these are reminders; Push alone
 * has a button, because it moves a token.
 */
export const MASTERY_CUE: Readonly<Partial<Record<string, string>>> = {
  cleave: 'on a hit, attack a second creature within 5 ft, without your ability modifier to damage (once per turn)',
  graze: 'on a miss, deal damage equal to your ability modifier',
  nick: 'the Light extra attack is part of the Attack action',
  push: 'on a hit, push a Large or smaller target up to 10 ft away',
  sap: 'on a hit, the target has Disadvantage on its next attack roll before your next turn',
  slow: 'on a hit that deals damage, the target’s Speed drops by 10 ft until your next turn',
  topple: 'on a hit, the target makes a Constitution save (DC 8 + ability modifier + PB) or falls Prone',
  vex: 'on a hit that deals damage, you have Advantage on your next attack against it before your next turn ends',
}

/**
 * The nine properties of the 2024 rules, by their lower-cased name. No note
 * holds their text: 5e.tools keeps it beside the items, and nothing exports it.
 */
export const PROPERTY_CUE: Readonly<Partial<Record<string, string>>> = {
  ammunition:
    'each ranged attack uses a piece of ammunition, drawn as part of the attack; loading a one-handed weapon takes a free hand. A minute after a fight recovers half of what you used',
  finesse: 'use your Strength or your Dexterity modifier for the attack and damage rolls, the same one for both',
  heavy: 'Disadvantage on attack rolls if your Strength (a melee weapon) or Dexterity (a ranged one) is under 13',
  light:
    'when you take the Attack action and attack with it, a Bonus Action later that turn makes one extra attack with a different Light weapon, without your ability modifier to damage unless it is negative',
  loading: 'fires one piece of ammunition per action, Bonus Action or Reaction, however many attacks you have',
  reach: 'adds 5 ft to your reach when you attack with it, Opportunity Attacks included',
  thrown:
    'can be thrown for a ranged attack, and drawn as part of it; a melee weapon uses the same ability modifier as in melee',
  'two-handed': 'takes two hands to attack with',
  versatile: 'can be used in one hand or two; its second damage die is for a melee attack with two hands',
}

// How a spell's note says it is resolved: a spell attack, or a saving throw, and which.

/**
 * A row of the sheet's Spells tab said "8d6" and not what stops it
 * (MYDND-414). The ability and the attack are only in the note's prose: no
 * spell note has a key for either, exported, imported or homebrew, so this
 * reads the prose, as `parseSpellArea` does when a spell is cast.
 *
 * Measured against 5e.tools' own `savingThrow` and `spellAttack` fields on the
 * 582 Lore notes whose source has them: they agree on all but a handful, and
 * those are 5e.tools listing a save the note does not ask for (Synaptic
 * Static's Constitution is the victim's own Concentration).
 *
 * A save the spell *helps* with is not one it asks for. The books write those
 * as a plural, "Advantage on Dexterity saving throws", so only the singular
 * counts.
 */
export interface SpellResolution {
  /** The caster makes a spell attack. */
  attack: boolean
  /** The saves the spell asks for, in the order the note names them. */
  saves: SpellSaveAbility[]
}

export type SpellSaveAbility = 'STR' | 'DEX' | 'CON' | 'INT' | 'WIS' | 'CHA'

const ABILITIES: Record<string, SpellSaveAbility> = {
  strength: 'STR',
  dexterity: 'DEX',
  constitution: 'CON',
  intelligence: 'INT',
  wisdom: 'WIS',
  charisma: 'CHA',
}

const NAME = Object.keys(ABILITIES).join('|')

/** "Dexterity saving throw", "Strength or Dexterity saving throw"; never "saving throws". */
const SAVE = new RegExp(`\\b((?:${NAME})(?:(?:,\\s*(?:or\\s+)?|\\s+or\\s+)(?:an?\\s+)?(?:${NAME}))*)\\s+saving\\s+throw\\b`, 'gi')

/** After a save: one the creature makes for its own sake, not against this spell. */
const NOT_THIS_SPELLS = /^\s+(?:made\s+)?to\s+(?:maintain\b|take\s+only\s+half\b)/i

const ATTACK = /\bmak(?:e|es|ing)\b[^.]{0,60}\bspell\s+attacks?\b/i

/** Reads a spell's prose. No attack and no saves for a spell that simply works. */
export function spellResolution(prose: string): SpellResolution {
  // Some homebrew notes keep their PDF's line-end hyphens: "Dexteri- ty".
  const text = prose.replace(/([a-z])-\s+([a-z])/g, '$1$2')
  const saves: SpellSaveAbility[] = []
  for (const match of text.matchAll(SAVE)) {
    if (NOT_THIS_SPELLS.test(text.slice(match.index + match[0].length))) continue
    for (const name of match[1].toLowerCase().match(new RegExp(NAME, 'g')) ?? []) {
      const ability = ABILITIES[name]
      if (!saves.includes(ability)) saves.push(ability)
    }
  }
  return { attack: ATTACK.test(text), saves }
}

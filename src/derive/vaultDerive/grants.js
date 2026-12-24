// @ts-check
// Vault character effect- and choice-driven grants: tool proficiencies,
// feature resources, senses, bonus cantrips, spell list access, granted and
// free-cast spells, familiars, metamagic, feature options, and invocations.
// Re-exported by name from `../vaultDerive.js`.

import { toolName } from '../tools.js'
import { effectKey, resolveAmount } from '../effects.js'
import {
  amountContext,
  data,
  effectsOfType,
  modMap,
  vaultAbilityScores,
} from './core.js'

/** @typedef {import('./core.js').Effect} Effect */
/** @typedef {import('./core.js').FeatureResource} FeatureResource */
/** @typedef {import('./core.js').OptionPick} OptionPick */
/** @typedef {import('./core.js').ResourceRoll} ResourceRoll */
/** @typedef {import('./core.js').Sense} Sense */
/** @typedef {import('./core.js').VaultChar} VaultChar */

/**
 * The character's tool proficiencies — Ruling 5, and the one ruling that adds
 * schema because something was already waiting for it.
 *
 * Nothing records these today: `classToolProfs` returns the class table's free
 * text, which is why the crafting flow asks the player to tick a box and treats
 * an unticked one as disadvantage. A closed vocabulary means the crafting DC can
 * read the answer instead of asking for it.
 *
 * De-duplicated and sorted, because two sources granting Smith's Tools is one
 * proficiency rather than two. Returns display names: each stored `tool` goes
 * through `toolName`, so `smiths-tools` and a legacy `Smith's Tools` collapse
 * into one "Smith's tools" (VAULT-176) — before that the sheet printed the
 * Crafter's slug as "Smiths-tools".
 *
 * @param {readonly Effect[]} [effects]
 * @returns {string[]}
 */
export function vaultToolProficiencies(effects = []) {
  const tools = effectsOfType(effects, 'tool_proficiency')
    .map(e => e.tool)
    .filter(t => typeof t === 'string' && t.length > 0)
    .map(t => toolName(/** @type {string} */ (t)))
  return [...new Set(tools)].sort()
}

/**
 * Resource pools granted by a feat rather than by a class — Ruling 1.
 *
 * Emits exactly the object `ClassResourcesPanel` already renders and
 * `shortRestPlan` already reads, so a feat resource is indistinguishable from a
 * class one on the sheet. **These must be spread into `classResourcePools`** —
 * see the comment there; a pool in a parallel list silently never recharges.
 *
 * The key is the benefit key, so `vault_state.featureUsesUsed` counts two copies
 * of a repeatable feat separately (Ruling 11). It is **derived** from the
 * envelope by `effectKey` unless the effect names one — the authoring form has
 * no key field, and before VAULT-177 every authored resource was dropped here
 * for lacking one. An explicit `key` still wins: the species free-casts mint
 * their own.
 *
 * @param {VaultChar} char
 * @param {readonly Effect[]} [effects]
 * @returns {FeatureResource[]}
 */
export function vaultFeatureResources(char, effects = []) {
  const ctx = amountContext(char, modMap(vaultAbilityScores(char, effects)))
  return /** @type {FeatureResource[]} */ (effectsOfType(effects, 'feature_resource')
    .map(e => {
      const uses = resolveAmount(e.uses ?? e.amount ?? 0, ctx)
      // A pool whose size cannot be resolved is not rendered as an empty one —
      // zero pips looks like a spent resource rather than a broken definition.
      if (uses === null || uses <= 0) return null
      // The fields only a resource carries, read as the sheet renders them.
      const own = /** @type {{ key?: string | null, detail?: string, roll?: ResourceRoll, unit?: string, pool?: unknown, shortRestRegain?: unknown }} */ (e)
      return {
        key: own.key ?? effectKey(e),
        name: e.name ?? e.source ?? 'Feature',
        uses,
        resets: e.resets ?? 'long_rest',
        ...(own.detail ? { detail: own.detail } : {}),
        ...(e.die ? { die: e.die } : {}),
        ...(own.roll ? { roll: own.roll } : {}),
        ...(own.unit ? { unit: own.unit } : {}),
        ...(own.pool ? { pool: true } : {}),
        // A long-rest pool that gives one back on a short rest: Psionic Energy Dice (MYDND-283).
        ...(typeof own.shortRestRegain === 'number' && own.shortRestRegain > 0 ? { shortRestRegain: own.shortRestRegain } : {}),
      }
    })
    .filter(row => row && row.key))
}

/**
 * @param {VaultChar} char
 * @returns {readonly unknown[]}
 */
export function vaultFamiliars(char) {
  return data(char).familiars ?? []
}

// Metamagic options chosen in the builder. Stored like invocations — the full
// option entries ({name, cost, description}) so the sheet needs no fetch — but
// spread across the three features that grant them (Sorcerer 2, 10 and 17), so
// they are collected by type rather than read off one feature. Null when none.
/**
 * @param {VaultChar} char
 * @returns {OptionPick[] | null}
 */
export function vaultMetamagic(char) {
  const picks = /** @type {OptionPick[]} */ (Object.values(data(char).featureChoices ?? {})
    .filter(c => c?.type === 'metamagic')
    .flatMap(c => c?.metamagic ?? [])
    .filter(m => m?.name))
  return picks.length > 0 ? picks : null
}

// Feature Options chosen in the builder (Cleric Divine Order, Blessed Strikes).
// Like invocations, the pick carries the option's name and description so the
// sheet renders it without a content-table fetch. Null when none.
/**
 * @param {VaultChar} char
 * @returns {{ label: string | null, name: string, description: string | null }[] | null}
 */
export function vaultFeatureOptions(char) {
  const picks = Object.values(data(char).featureChoices ?? {})
    .filter(c => c?.type === 'feature_option' && c.optionName)
    .map(c => ({
      label: c?.label ?? null,
      // The filter above kept only picks with an option name.
      name: /** @type {string} */ (c?.optionName),
      description: c?.optionDescription ?? null,
    }))
  return picks.length > 0 ? picks : null
}

// Extra cantrips granted by a feature on top of the class table's Cantrips
// column — Cleric Thaumaturge is the only source today.
// The character's special senses, from `sense` Effects. That type has sat in the
// Effect table since it was written with no consumer at all — a character sheet
// had no Senses line, which is what kept Ranger Feral Senses and the Blind
// Fighting fighting style informational and hid species Darkvision everywhere
// but the builder's Species panel.
//
// Species Darkvision is stored as a plain `content_race.data.darkvision` number
// rather than as an Effect, and `character.json.race` carries only an id and a
// name — no `data`. Rather than teach this pure module to know about races, the
// translation happens once at bake time in `@vault/derive/effectBaking.js`, so everything
// that reaches here is already in the one `sense` shape.
//
// Ranges replace rather than stack, largest wins, the same rule the Unarmed
// Strike die follows: two sources of Darkvision mean the better one, not 180 ft.
//
// **Except an effect carrying `extends` (MYDND-286)**: "You gain Darkvision with
// a range of 60 feet. If you already have Darkvision, its range increases by 60
// feet" (Umbral Sight, Warrior of Shadow, the Wild Heart's Owl). The base is the
// best *plain* range; every extender adds its `extends` to it. With no plain
// range, the best extender's own `range` is the base and the others still add,
// since each one finds the sense already there. `source` names the base, then
// the extenders, so 120 ft is not credited to one feature.
/**
 * @param {readonly Effect[]} [effects]
 * @returns {Sense[]}
 */
export function vaultSenses(effects = []) {
  /** @type {Map<string, Sense>} */
  const best = new Map()
  /** @type {Map<string, { range: number, more: number, source: string | null }[]>} */
  const extenders = new Map()
  for (const e of effectsOfType(effects, 'sense')) {
    const sense = String(e.sense ?? '').trim()
    const range = Number(e.range)
    if (!sense || !Number.isFinite(range) || range <= 0) continue
    const more = Number(e.extends)
    if (e.extends != null && Number.isFinite(more) && more > 0) {
      const list = extenders.get(sense) ?? []
      list.push({ range, more, source: e.source ?? null })
      extenders.set(sense, list)
      continue
    }
    const prev = best.get(sense)
    if (!prev || range > prev.range) {
      best.set(sense, { sense, range, source: e.source ?? null })
    }
  }
  for (const [sense, list] of extenders) {
    let base = best.get(sense) ?? null
    let rest = list
    if (!base) {
      // No plain grant: the extender with the best range grants it, the rest add.
      const first = list.reduce((a, b) => (b.range > a.range ? b : a))
      base = { sense, range: first.range, source: first.source }
      rest = list.filter(x => x !== first)
    }
    const range = rest.reduce((sum, x) => sum + x.more, base.range)
    const names = [base.source, ...rest.map(x => x.source)].filter(s => s != null && s !== '')
    best.set(sense, { sense, range, source: names.length > 0 ? names.join(', ') : null })
  }
  return [...best.values()].sort((a, b) => a.sense.localeCompare(b.sense))
}

/**
 * @param {readonly Effect[]} [effects]
 * @returns {number}
 */
export function vaultBonusCantrips(effects = []) {
  return effectsOfType(effects, 'bonus_cantrips')
    .reduce((sum, e) => sum + /** @type {number} */ (e.amount ?? 0), 0)
}

// Names of other classes whose spell lists the character may prepare from —
// Bard Magical Secrets (Cleric, Druid and Wizard from level 10). Returns a
// de-duplicated array, empty for characters with no such feature. The Spell
// Panel unions these classes' spell links into its own Add-Spell list; nothing
// here grants a spell, it only widens what may be picked.
/**
 * @param {readonly Effect[]} [effects]
 * @returns {string[]}
 */
export function vaultSpellListAccess(effects = []) {
  const names = /** @type {string[]} */ (effectsOfType(effects, 'spell_list_access')
    .flatMap(e => e.classes ?? [])
    .filter(Boolean))
  return [...new Set(names)]
}

// Spells a feature hands the character outright — Bard Words of Creation, Druid
// Druidic, Warlock Contact Patron. `mode: 'prepared'` is the PHB's "you always
// have X prepared"; `mode: 'cantrip'` is the same grant aimed at the Cantrips
// column. Both sit *outside* the class's caps, which every Spellcasting feature
// states in as many words: "those spells don't count against the number of
// spells you can prepare with this feature".
//
// The cap exemption needs no arithmetic here. A granted spell is never written
// into `character.json.spells`, so it is not in the collection either cap counts
// — the Spell Panel renders these rows from the sheet and the counts never see
// them. That is the whole reason the grant is an Effect rather than a builder
// pick.
//
// `mode: 'free_cast'` is deliberately not read. Under Ruling 2 a free cast is a
// spell that owns a resource, so its uses come from a `feature_resource` riding
// the same benefit — a join this consumer does not make, and one the Spell
// Panel's existing `freeCastSpells` path already covers for builder picks.
//
// `spellId` is optional by Ruling 2: a name is enough at author time, and the
// panel resolves it against the class spell list. De-duplicated on mode and
// name, because two features may grant the same spell and the sheet should
// show it once.
/**
 * @param {readonly Effect[]} [effects]
 * @returns {{ key: string, spellName: string, spellId: string | null, mode: 'prepared' | 'cantrip' | 'spellbook', ability: string | null, source: string | null, featureId?: string }[]}
 */
export function vaultGrantedSpells(effects = []) {
  /** @type {{ key: string, spellName: string, spellId: string | null, mode: 'prepared' | 'cantrip' | 'spellbook', ability: string | null, source: string | null, featureId?: string, detail?: string }[]} */
  const rows = []
  const seen = new Set()
  for (const e of effectsOfType(effects, 'spell_grant')) {
    // `spellbook` (VAULT-264): a 2024 Savant's free pick, written into the book.
    // Not always prepared — the sheet lists it in the book, preparable.
    if (e.mode !== 'prepared' && e.mode !== 'cantrip' && e.mode !== 'spellbook') continue
    const spellName = String(e.spell ?? '').trim()
    if (!spellName) continue
    const dedupeKey = `${e.mode}:${spellName.toLowerCase()}`
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)
    const own = /** @type {{ detail?: unknown }} */ (e)
    rows.push({
      key: `granted_${e.mode}_${spellName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      spellName,
      spellId: e.spellId ?? null,
      mode: e.mode,
      // Spellfire Spark lets one granted spell cast off an ability of the
      // player's choosing, independent of any class. Null means "use whichever
      // class list carries it", which is what the panel does for every spell.
      ability: e.ability ?? null,
      source: e.source ?? null,
      // Whose feature it is, so a multiclass caster's grant casts off its own
      // class's ability (MYDND-401).
      ...(e.sourceFeatureId ? { featureId: e.sourceFeatureId } : {}),
      // How an innate grant is cast, when that is not "with a slot" (MYDND-283):
      // "Cast only as a Ritual", "Costs 1 Focus Point".
      ...(typeof own.detail === 'string' && own.detail ? { detail: own.detail } : {}),
    })
  }
  return rows.sort((a, b) => a.spellName.localeCompare(b.spellName))
}

// Spells a feature lets you cast without a slot: Warlock Mystic Arcanum (one
// level 6-9 spell, 1/Long Rest), Wizard Spell Mastery (a level 1 and a level 2
// spell, at will) and Signature Spells (two level 3 spells, 1/Short Rest).
// `uses: null` means at will.
//
// The builder stores the granting class and level with each pick, so a
// character who later drops below the feature's level stops getting the free
// casts without the stale pick having to be deleted.
/**
 * @param {VaultChar} char
 * @returns {{ key: string, label: string, spellId: string, spellName: string, spellLevel: number, uses: number | null, resets: string | null, classId?: string }[] | null}
 */
export function vaultFreeCastSpells(char) {
  const classes = data(char).classes ?? []
  /** @type {{ key: string, label: string, spellId: string, spellName: string, spellLevel: number, uses: number | null, resets: string | null, classId?: string }[]} */
  const rows = []
  for (const [featureId, choice] of Object.entries(data(char).featureChoices ?? {})) {
    if (choice?.type !== 'spell_choice') continue
    const cls = classes.find(c => c?.name === choice.className)
    if (!cls || (cls.level ?? 0) < (choice.minLevel ?? 1)) continue
    ;(choice.spells ?? []).forEach((spell, i) => {
      if (!spell?.spellId) return
      rows.push({
        key: `freecast_${featureId}_${i}`,
        label: choice.label ?? 'Free Cast',
        spellId: spell.spellId,
        spellName: spell.spellName,
        spellLevel: spell.spellLevel,
        uses: choice.uses ?? null,
        resets: choice.resets ?? null,
        // The class it is cast as: a Cleric / Warlock's Mystic Arcanum is Charisma's (MYDND-401).
        ...(cls.id ? { classId: cls.id } : {}),
      })
    })
  }
  if (rows.length === 0) return null
  return rows.sort((a, b) => (a.spellLevel - b.spellLevel) || a.spellName.localeCompare(b.spellName))
}

// Eldritch Invocations chosen in the builder, stored in featureChoices as a
// tagged object with the full option entries ({name, description, ...}) so the
// sheet can render them without a content-table fetch. Null when none.
/**
 * @param {VaultChar} char
 * @returns {OptionPick[] | null}
 */
export function vaultInvocations(char) {
  const picks = /** @type {OptionPick[]} */ (Object.values(data(char).featureChoices ?? {})
    .filter(c => c?.type === 'invocations')
    .flatMap(c => c?.invocations ?? [])
    .filter(inv => inv?.name))
  return picks.length > 0 ? picks : null
}

// @ts-check
// Builder draft defaults, normalisation, hydration from a character row, and
// persistence shapes (`draftJson`, `resolveClasses`, `finalVaultJson`).
// Re-exported by name from `../builderDraft.js`.

import { resolvedSize } from '../speciesChoices.js'
import { subclassCasting } from '../builderSpellCaps.js'
import { arrayPickSkills, picksOf } from './scores.js'
import { backgroundSkills, expertiseSkills } from './choices.js'

/**
 * @typedef {import('./scores.js').Draft} Draft
 * @typedef {import('./scores.js').DraftClass} DraftClass
 */

export const INITIAL_DRAFT = {
  step: 0,
  name: '',
  avatarUrl: '',
  playerId: null,
  newPlayerName: '',
  race: null,
  classes: [{ id: null, name: null, source: null, level: 1, subclass: null, spellcastingAbility: null }],
  background: null,
  originFeat: null,
  backgroundBonuses: { mode: 'two_one', primary: null, secondary: null },
  abilityMethod: 'pointbuy',
  abilityScores: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 },
  saveProficiencies: [],
  skillProficiencies: [],
  masteredWeapons: [],
  featureChoices: {},
  familiars: [],
  spells: { cantrips: [], known: [] },
  equipment: { option: null, choices: {}, granted: false },
}

/**
 * @param {unknown} raw
 * @returns {{ cantrips: unknown[], known: unknown[], prepared?: unknown[] }}
 */
export function normalizeSpells(raw) {
  if (Array.isArray(raw)) return { cantrips: [], known: [] }
  if (!raw || typeof raw !== 'object') return { cantrips: [], known: [] }
  const r = /** @type {{ cantrips?: unknown, known?: unknown, prepared?: unknown }} */ (raw)
  /** @type {{ cantrips: unknown[], known: unknown[], prepared?: unknown[] }} */
  const out = {
    cantrips: Array.isArray(r.cantrips) ? /** @type {unknown[]} */ (r.cantrips) : [],
    known: Array.isArray(r.known) ? /** @type {unknown[]} */ (r.known) : [],
  }
  if (Array.isArray(r.prepared)) {
    out.prepared = /** @type {unknown[]} */ (r.prepared)
  }
  return out
}

// The Equipment step's draft state — VAULT-169.
//
//   option   the lettered option the player took ('a', 'b', 'c'), or null
//   choices  entry index → the catalog row picked, for the entries the book
//            left open ("holy symbol", "musical instrument")
//   granted  whether the kit has already been written to `inventory`
//
// **`granted` is the whole reason this is stored rather than recomputed.**
// `add_equipment_to_inventory` *stacks* — it adds to an existing row's quantity
// rather than replacing it — so a player who presses Save Character a second
// time on a finished character would silently receive their starting kit twice.
// The flag is set when the grant succeeds and is never cleared, which makes
// re-saving a no-op rather than a duplicate.
//
// `equipment` existed as an empty array before this and was written into
// `character.json` by `baseJson` while being read by nothing at all. A saved
// draft can therefore carry `[]` here, which this normalises rather than
// letting `draft.equipment.option` throw on an array.
/**
 * @param {unknown} raw
 * @returns {{ option: string | null, choices: Readonly<Record<string, unknown>>, granted: boolean }}
 */
export function normalizeEquipment(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...INITIAL_DRAFT.equipment }
  }
  const r = /** @type {{ option?: unknown, choices?: unknown, granted?: unknown }} */ (raw)
  return {
    option: typeof r.option === 'string' ? r.option : null,
    choices: r.choices && typeof r.choices === 'object' && !Array.isArray(r.choices)
      ? /** @type {Readonly<Record<string, unknown>>} */ (r.choices)
      : {},
    granted: r.granted === true,
  }
}

/**
 * @param {{ json?: unknown, builder_step?: number | null, name?: string | null, player_id?: string | null }} char a character row
 */
export function draftFromCharacter(char) {
  // A saved json, read for the keys a draft holds, as it always was.
  const j = /** @type {{
    name?: string | null,
    avatarUrl?: string | null,
    race?: unknown,
    classes?: unknown,
    background?: unknown,
    originFeat?: unknown,
    backgroundBonuses?: unknown,
    abilityMethod?: string | null,
    abilityScores?: unknown,
    saveProficiencies?: unknown,
    skillProficiencies?: unknown,
    masteredWeapons?: unknown,
    featureChoices?: unknown,
    familiars?: unknown,
    spells?: unknown,
    equipment?: unknown,
  }} */ (char.json ?? {})
  return {
    ...INITIAL_DRAFT,
    step: char.builder_step ?? 0,
    name: char.name ?? j.name ?? '',
    avatarUrl: j.avatarUrl ?? '',
    playerId: char.player_id ?? null,
    race: j.race ?? null,
    classes: j.classes ?? INITIAL_DRAFT.classes,
    background: j.background ?? null,
    originFeat: j.originFeat ?? null,
    // A saved character predating VAULT-165 has no `mode`, which reads as
    // 'two_one' everywhere. It is left absent rather than filled in, so
    // re-opening an old draft is not a silent rewrite of its bonuses.
    backgroundBonuses: j.backgroundBonuses ?? { ...INITIAL_DRAFT.backgroundBonuses },
    abilityMethod: j.abilityMethod ?? 'pointbuy',
    abilityScores: j.abilityScores ?? INITIAL_DRAFT.abilityScores,
    saveProficiencies: j.saveProficiencies ?? [],
    skillProficiencies: j.skillProficiencies ?? [],
    masteredWeapons: j.masteredWeapons ?? [],
    featureChoices: j.featureChoices ?? {},
    familiars: j.familiars ?? [],
    spells: normalizeSpells(j.spells),
    equipment: normalizeEquipment(j.equipment),
  }
}

// --- Persistence shapes -------------------------------------------------------

/**
 * @param {Draft} draft
 */
function baseJson(draft) {
  return {
    name: draft.name.trim(),
    avatarUrl: draft.avatarUrl.trim() || null,
    race: draft.race,
    classes: draft.classes,
    background: draft.background,
    originFeat: draft.originFeat,
    backgroundBonuses: draft.backgroundBonuses,
    abilityMethod: draft.abilityMethod,
    abilityScores: draft.abilityScores,
    saveProficiencies: draft.saveProficiencies,
    skillProficiencies: [...new Set([
      ...draft.skillProficiencies,
      ...arrayPickSkills(draft.featureChoices),
    ])],
    skillExpertise: expertiseSkills(draft),
    feats: picksOf(draft.featureChoices)
      .filter(c => c?.type === 'feat' || c?.type === 'boon')
      .map(c => ({ id: c?.featId, name: c?.featName, source: c?.featSource ?? null })),
    featureChoices: draft.featureChoices,
    familiars: draft.familiars,
    spells: draft.spells,
    equipment: draft.equipment,
  }
}

// In-progress autosave shape (character.json while builder_step is set).
/**
 * @param {Draft} draft
 */
export function draftJson(draft) {
  return { ...baseJson(draft), masteredWeapons: draft.masteredWeapons }
}

// `catalogSubclasses` (VAULT-263): a class that does not cast takes its chosen
// subclass's ability — the Eldritch Knight's and the Arcane Trickster's
// Intelligence. Without it they were saved with none, and every reader that
// decides "is this a caster" by the ability skipped them.
/**
 * @template {DraftClass} C
 * @param {readonly C[]} draftClasses
 * @param {readonly { id?: string | null, hit_die?: number | null, spellcasting_ability?: string | null }[]} catalogClasses
 * @param {readonly (Parameters<typeof subclassCasting>[0] & { id?: string | null })[] | null} [catalogSubclasses]
 */
export function resolveClasses(draftClasses, catalogClasses, catalogSubclasses = []) {
  return draftClasses.map(c => {
    const cd = catalogClasses.find(cl => cl.id === c.id)
    const own = cd?.spellcasting_ability === 'flexible'
      ? c.spellcastingAbility
      : cd?.spellcasting_ability ?? null
    const subclassId = c.subclass?.id
    const sub = subclassId ? (catalogSubclasses ?? []).find(s => s?.id === subclassId) : null
    return {
      ...c,
      hit_die: cd?.hit_die ?? null,
      spellcastingAbility: own && own !== 'none' ? own : subclassCasting(sub)?.ability ?? own,
    }
  })
}

// Completed Vault Character shape. masteredWeapons is deliberately absent —
// it lives in the weapon_masteries table, not character.json.
// classData is the primary (first) class — its saves seed saveProficiencies per
// 5.5e multiclass rules.
//
// **HP is deliberately not derived here** — VAULT-185. This module is pure and
// sees only the draft, and the draft cannot answer the question: a half-feat's
// +1 Constitution lives on the catalog row, Tough's `hp_bonus_per_level` lives
// in the baked effects, and a converted D&D Beyond character's scores are finals
// that already contain their feat bonus. Three different rules, one of which
// inverts the others.
//
// So the key is emitted null and `characterJson.withDerivedHp` fills it in from
// `vaultHp` once the caller has baked — the same function the sheet renders
// from, over the same effects it will store. Null is the honest placeholder
// rather than a computed number that would be wrong for a third of callers.
// `backgroundData` is the background's catalog row. Its skills are baked into
// `skillProficiencies` here, at completion, because the sheet reads skills from
// the character alone (VAULT-244: before this, a background's two skills were
// shown in the builder and never reached the sheet).
//
// **Re-opened, the saved array comes back whole** (VAULT-250). It is the class's
// picks, then every feature's skill pick, then the background's, and
// `draftFromCharacter` reads all of it back as `draft.skillProficiencies`. So a
// background changed on edit kept the old one's skills, and so did a changed
// feature pick. The class step shows and edits exactly the first
// `skillChoices.count` entries (`CoreTraitsPanel`'s slot selects, the plugin's
// `SlotSelects`), so only those are the class's picks: the rest is rebuilt below
// from the answers as they stand now.
/**
 * @param {Draft} draft
 * @param {{
 *   classData?: { data?: { skillChoices?: { count?: unknown } | null, saveProficiencies?: readonly string[] | null } | null } | null,
 *   catalogClasses: Parameters<typeof resolveClasses>[1],
 *   catalogSubclasses?: Parameters<typeof resolveClasses>[2],
 *   raceData?: (Parameters<typeof resolvedSize>[0] & { data?: { speed?: { walk?: number | null } | null } | null }) | null,
 *   backgroundData?: Parameters<typeof backgroundSkills>[0],
 * }} rows the catalog rows the json is resolved against
 */
export function finalVaultJson(draft, { classData, catalogClasses, catalogSubclasses = [], raceData, backgroundData = null }) {
  const resolved = resolveClasses(draft.classes, catalogClasses, catalogSubclasses)
  const count = Number(classData?.data?.skillChoices?.count)
  const classPicks = Number.isFinite(count) && count > 0
    ? (draft.skillProficiencies ?? []).slice(0, count)
    : draft.skillProficiencies
  const base = baseJson({ ...draft, skillProficiencies: classPicks })
  return {
    ...base,
    skillProficiencies: [...new Set([...base.skillProficiencies, ...backgroundSkills(backgroundData)])],
    classes: resolved,
    saveProficiencies: classData?.data?.saveProficiencies ?? draft.saveProficiencies,
    hp: { max: null, current: null },
    speed: raceData?.data?.speed?.walk ?? 30,
    // Resolved rather than copied from the draft: a species with one size never
    // asked, so the answer is the species' own. Null only when the row stores
    // free prose ("Depends on your lineage") and no array to resolve against.
    size: resolvedSize(raceData, draft.race?.size ?? null),
  }
}

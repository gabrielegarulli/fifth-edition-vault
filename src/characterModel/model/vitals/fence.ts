// The `vault-vitals` fence: its TypeScript types, defaults, YAML parse/serialise,
// and note extraction/write helpers.

import {
  extractFence,
  fromYaml,
  mappingForWrite,
  mappingListForWrite,
  parseNote,
  readFenceForWrite,
  serialiseNote,
  setFence,
} from '../../../platform'
import { clampExhaustion, foldExhaustion } from './exhaustion'

export const VITALS_FENCE = 'vault-vitals'

export interface DeathSaves {
  successes: number
  failures: number
}

export interface Vitals {
  /**
   * Whether a `vault-vitals` fence exists in the note.
   *
   * **The handover flag.** False means this plugin has never written to the
   * character and the charsheet fence's own `hp.current` governs; true means
   * these numbers do. See the note at the top of `vitals.ts`.
   */
  present: boolean
  /** Damage taken. `current = max - damage`, clamped on projection. */
  damage: number
  /** Temporary hit points. Not a pool that stacks — see `setTemp`. */
  temp: number
  /** Hit dice spent, keyed by the sheet's own die label (`d8`, `Rogue`). */
  hitDiceSpent: Record<string, number>
  /**
   * Spell slots spent, keyed by rank (MYDND-36). The maximum is the sheet's
   * `spell_slots`; this is the `damage` of slots, for the same reason — a level
   * up raises the maximum and must not cost the character a slot.
   */
  spellSlotsUsed: Record<string, number>
  /**
   * Pact Magic slots spent (MYDND-401), apart from the others because a Short
   * Rest gives back only these. One number: see `PactSlots`. Written as
   * `pact_slots_used` only while above 0.
   */
  pactSlotsUsed: number
  /** Free casts spent, keyed by the sheet's `free_cast_spells[].key` — `vault_state.featureUsesUsed`. */
  featureUsesUsed: Record<string, number>
  deathSaves: DeathSaves
  /**
   * Killed outright by damage (MYDND-396): at 0 hit points, damage of at least
   * the maximum; or, dropping to 0, a remainder of at least the maximum —
   * massive damage. **Its own key, not three failures**, so the sheet can say
   * which it was. Written as `instant_death: true` only while true; healing, a
   * long rest and clearing the death saves drop it.
   */
  instantDeath: boolean
  /** Experience points. `null` when the table does not track XP. */
  xp: number | null
  /** Keys of activated effects currently switched on — `vault_state`'s own. */
  activeEffects: string[]
  /**
   * Feat names this character has.
   *
   * The catalog supplies the *effects*; this supplies the *names*. Either the
   * D&D Beyond payload reported them or the GM wrote them here, which is the
   * only option for a local character. See `compendium/model/featEffects.ts`.
   */
  feats: string[]
  /**
   * Effects declared on this character by hand.
   *
   * **The escape hatch.** Built when, measured 2026-10-07, **zero of 197
   * exported feat notes carried a `dice_intervention`** — the exporter then
   * translated only `ability_score_choice`, so without this the prompt was
   * unreachable code. Since MYDND-26 the catalog carries the three the-vault
   * models (Great Weapon Fighting, Piercer, Savage Attacker); this remains the
   * way to declare one the-vault has not modelled, such as Great Weapon
   * Master's Heavy Weapon Mastery.
   *
   * It is **not** catalog authoring, which MYDND-5 ruled out for good reasons
   * (5e.tools is canonical; authoring is an exporter change). It is a statement
   * about *this character* — the same kind of thing as `feats` and
   * `activeEffects` beside it — and it is why `conditions` is here too.
   *
   * Catalog effects and these are concatenated, catalog first, so a declared
   * one never displaces a published one.
   */
  effects: Record<string, unknown>[]
  /**
   * Conditions in play. Declared, never simulated — the table owns durations.
   * **Never Exhaustion** since MYDND-310: that is `exhaustion`, below, and an
   * old `"exhaustion"` string here is folded into it on read.
   */
  conditions: string[]
  /**
   * Exhaustion level, 0 to 6 (MYDND-310) — the 2024 rules' one numeric
   * condition: −2 per level to every d20 Test, −5 ft of speed per level, death
   * at 6, one level off per long rest. Written as `exhaustion: N` only while
   * above 0.
   */
  exhaustion: number
  /**
   * Heroic Inspiration (MYDND-45) — the 2024 rules' one-reroll token. **Survives
   * both rests**, as on the web sheet: it is spent at the table, never
   * refreshed by resting, so neither rest touches it.
   */
  heroicInspiration: boolean
  /**
   * The spell this character is concentrating on, or null (MYDND-46). One at a
   * time — casting another concentration spell replaces it, which is the rule.
   * Ended by a long rest and by dropping to 0 hit points; a failed
   * Constitution save is the player's to report, by clearing it.
   */
  concentration: string | null
  /**
   * Defences the player has set by hand — the web sheet's `vault_state.defenses`
   * (MYDND-48). One entry per value; granted defences are not stored, they are
   * computed from the sheet and the effects at render.
   */
  defenses: StoredDefense[]
  /**
   * The beast form a Druid has taken, or null (MYDND-51) — the web sheet's
   * `vault_state.wildShape`. Its AC and walking speed replace the character's
   * on the sheet while it lasts; a long rest ends it.
   */
  wildShape: WildShapeForm | null
  /**
   * Damage each familiar has taken, by the familiar's `featureId` (MYDND-51).
   * Damage rather than current hit points, for `damage`'s own reason: the
   * maximum is the statblock's, and a stored current would drift from it.
   */
  familiarDamage: Record<string, number>
  updatedAt: string | null
}

export interface WildShapeForm {
  /** The bestiary note's slug. */
  id: string
  name: string
  cr: number | null
  ac: number | null
  walkSpeed: number | null
}

function wildShapeOf(raw: unknown): WildShapeForm | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || typeof r.name !== 'string') return null
  const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return { id: r.id, name: r.name, cr: n(r.cr), ac: n(r.ac), walkSpeed: n(r.walk_speed) }
}

export type DefenseType = 'resistance' | 'immunity' | 'vulnerability' | 'condition_immunity'
export interface StoredDefense {
  type: DefenseType
  value: string
}
const DEFENSE_TYPES: readonly DefenseType[] = ['resistance', 'immunity', 'vulnerability', 'condition_immunity']

/** A hand-edited list read back as only the entries that mean something. */
function defenseList(raw: unknown): StoredDefense[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap(d => {
    const type = (d as Record<string, unknown>)?.type
    const value = (d as Record<string, unknown>)?.value
    return typeof type === 'string' &&
      (DEFENSE_TYPES as readonly string[]).includes(type) &&
      typeof value === 'string' &&
      value.trim()
      ? [{ type: type as DefenseType, value: value.trim().toLowerCase() }]
      : []
  })
}

export const EMPTY_VITALS: Readonly<Vitals> = Object.freeze({
  present: false,
  damage: 0,
  temp: 0,
  hitDiceSpent: Object.freeze({}) as Record<string, number>,
  spellSlotsUsed: Object.freeze({}) as Record<string, number>,
  pactSlotsUsed: 0,
  featureUsesUsed: Object.freeze({}) as Record<string, number>,
  deathSaves: Object.freeze({ successes: 0, failures: 0 }),
  instantDeath: false,
  xp: null,
  activeEffects: Object.freeze([]) as unknown as string[],
  feats: Object.freeze([]) as unknown as string[],
  effects: Object.freeze([]) as unknown as Record<string, unknown>[],
  conditions: Object.freeze([]) as unknown as string[],
  exhaustion: 0,
  heroicInspiration: false,
  concentration: null,
  defenses: Object.freeze([]) as unknown as StoredDefense[],
  wildShape: null,
  familiarDamage: Object.freeze({}) as Record<string, number>,
  updatedAt: null,
})

/**
 * A fresh, mutable empty value. `EMPTY_VITALS` is frozen all the way down, and
 * spreading it shares those frozen maps — so every collection is new here.
 */
export function emptyVitals(): Vitals {
  return {
    ...EMPTY_VITALS,
    hitDiceSpent: {},
    spellSlotsUsed: {},
    featureUsesUsed: {},
    deathSaves: { successes: 0, failures: 0 },
    activeEffects: [],
    feats: [],
    effects: [],
    conditions: [],
    defenses: [],
    familiarDamage: {},
  }
}

export const nonNegative = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

const stringList = (v: unknown): string[] => {
  if (!Array.isArray(v)) return []
  return v.map(x => String(x ?? '').trim()).filter(x => x !== '')
}

/**
 * Hand-declared effects, kept only when they are objects naming a `type`.
 *
 * Anything else is dropped rather than passed through: an effect with no type
 * reaches `interventions()` and is skipped there anyway, and a string in the
 * list would be a YAML mistake worth not propagating.
 */
const effectList = (v: unknown): Record<string, unknown>[] => {
  if (!Array.isArray(v)) return []
  return v.filter(
    (e): e is Record<string, unknown> =>
      !!e && typeof e === 'object' && !Array.isArray(e) && typeof (e as { type?: unknown }).type === 'string',
  )
}

const countMap = (v: unknown): Record<string, number> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(v as Record<string, unknown>)) {
    const n = nonNegative(value)
    if (n > 0) out[key] = n
  }
  return out
}

/**
 * Read a vitals fence.
 *
 * **A reader degrades** (ADR 0003): malformed YAML here gives empty vitals, not
 * an exception, because a fence somebody broke by hand must not take out the
 * character sheet. The writer's refusal is `extractVitalsForWrite` below
 * (MYDND-369), which every write reads through instead of this.
 */
export function parseVitals(text: string | null | undefined): Vitals {
  if (!text) return emptyVitals()

  let parsed: unknown
  try {
    parsed = fromYaml(text)
  } catch {
    return emptyVitals()
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return emptyVitals()
  }

  const raw = parsed as Record<string, unknown>
  const hp = (raw.hp && typeof raw.hp === 'object' ? raw.hp : {}) as Record<string, unknown>
  const saves = (raw.death_saves && typeof raw.death_saves === 'object' ? raw.death_saves : {}) as Record<
    string,
    unknown
  >
  const xpRaw = Number(raw.xp)
  // A note written before MYDND-310 keeps its level in `conditions`.
  const { exhaustion, conditions } = foldExhaustion(clampExhaustion(raw.exhaustion), stringList(raw.conditions))

  return {
    // A fence that parsed is a fence that exists, so the overlay governs from
    // here. A fence that did *not* parse falls through to the empty value
    // above, which leaves the sheet governing — the safe direction, because
    // the alternative is reporting full health off a broken block.
    present: true,
    damage: nonNegative(hp.damage),
    temp: nonNegative(hp.temp),
    hitDiceSpent: countMap(raw.hit_dice_spent),
    spellSlotsUsed: countMap(raw.spell_slots_used),
    pactSlotsUsed: nonNegative(raw.pact_slots_used),
    featureUsesUsed: countMap(raw.feature_uses_used),
    deathSaves: {
      // Three is the whole rule; a fourth success or failure is not a bigger
      // number, it is a character who stopped dying or stopped living.
      successes: Math.min(3, nonNegative(saves.successes)),
      failures: Math.min(3, nonNegative(saves.failures)),
    },
    // Only a literal `true`, as `heroic_inspiration`: a hand-typed `no` is a
    // string, and truthiness would kill the character.
    instantDeath: raw.instant_death === true,
    xp: Number.isFinite(xpRaw) && raw.xp !== null && raw.xp !== undefined ? Math.max(0, Math.floor(xpRaw)) : null,
    activeEffects: stringList(raw.active_effects),
    feats: stringList(raw.feats),
    effects: effectList(raw.effects),
    conditions,
    exhaustion,
    // Only a literal `true`: a hand-typed `heroic_inspiration: no` is the
    // string "no", and truthiness would hand out a reroll.
    heroicInspiration: raw.heroic_inspiration === true,
    concentration: typeof raw.concentration === 'string' && raw.concentration.trim() ? raw.concentration.trim() : null,
    defenses: defenseList(raw.defenses),
    wildShape: wildShapeOf(raw.wild_shape),
    familiarDamage: countMap(raw.familiar_damage),
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : null,
  }
}

/**
 * The fence body for some vitals.
 *
 * Empty collections and a null XP are **omitted**, so a character nobody has
 * damaged carries `hp: {damage: 0, temp: 0}` and not six empty keys. MYDND-4
 * learned this the other way round: a `saving_throws:` key emitted with nothing
 * under it parses back as `null`, not as an empty list.
 */
export function serialiseVitals(vitals: Vitals, updatedAt: string): Record<string, unknown> {
  const out: Record<string, unknown> = {
    hp: { damage: vitals.damage, temp: vitals.temp },
  }
  if (Object.keys(vitals.hitDiceSpent).length > 0) out.hit_dice_spent = { ...vitals.hitDiceSpent }
  if (Object.keys(vitals.spellSlotsUsed).length > 0) out.spell_slots_used = { ...vitals.spellSlotsUsed }
  if (vitals.pactSlotsUsed > 0) out.pact_slots_used = vitals.pactSlotsUsed
  if (Object.keys(vitals.featureUsesUsed).length > 0) out.feature_uses_used = { ...vitals.featureUsesUsed }
  if (vitals.deathSaves.successes > 0 || vitals.deathSaves.failures > 0) {
    out.death_saves = { successes: vitals.deathSaves.successes, failures: vitals.deathSaves.failures }
  }
  if (vitals.instantDeath) out.instant_death = true
  if (vitals.xp !== null) out.xp = vitals.xp
  if (vitals.activeEffects.length > 0) out.active_effects = [...vitals.activeEffects]
  if (vitals.feats.length > 0) out.feats = [...vitals.feats]
  if (vitals.effects.length > 0) out.effects = vitals.effects.map(e => ({ ...e }))
  if (vitals.conditions.length > 0) out.conditions = [...vitals.conditions]
  if (vitals.exhaustion > 0) out.exhaustion = clampExhaustion(vitals.exhaustion)
  if (vitals.heroicInspiration) out.heroic_inspiration = true
  if (vitals.concentration) out.concentration = vitals.concentration
  if (vitals.defenses.length > 0) out.defenses = vitals.defenses.map(d => ({ type: d.type, value: d.value }))
  if (vitals.wildShape) {
    const f = vitals.wildShape
    out.wild_shape = { id: f.id, name: f.name, cr: f.cr, ac: f.ac, walk_speed: f.walkSpeed }
  }
  if (Object.keys(vitals.familiarDamage).length > 0) out.familiar_damage = { ...vitals.familiarDamage }
  out.updated_at = updatedAt
  return out
}

/** The vitals, for the reader. **Never inside a write**: see `extractVitalsForWrite`. */
export function extractVitalsFromNote(markdown: string): Vitals {
  return parseVitals(extractFence(markdown, VITALS_FENCE))
}

/**
 * The vitals, for a write that will replace them: refuses what the reader
 * degrades (ADR 0003 rule 2, MYDND-369).
 *
 * Throws when the fence is not YAML, is not a set of keys, has an `hp`,
 * `death_saves` or `wild_shape` that is not one, or `effects` / `defenses` that
 * are not a list of mappings. The reader would read each of those as nothing,
 * and the write would save the nothing: full health, no saves, no effects.
 * Absent is `emptyVitals()` with `present: false`, as for the reader, so a
 * first write still seeds from the sheet.
 */
export function extractVitalsForWrite(markdown: string, where?: string): Vitals {
  const raw = readFenceForWrite(markdown, VITALS_FENCE, where)
  if (raw === null) return parseVitals(null)
  const root = mappingForWrite(raw, VITALS_FENCE, 'the block', where)
  mappingForWrite(root?.hp, VITALS_FENCE, '`hp`', where)
  mappingForWrite(root?.death_saves, VITALS_FENCE, '`death_saves`', where)
  mappingForWrite(root?.wild_shape, VITALS_FENCE, '`wild_shape`', where)
  mappingListForWrite(root?.effects, VITALS_FENCE, '`effects`', where)
  mappingListForWrite(root?.defenses, VITALS_FENCE, '`defenses`', where)
  return parseVitals(extractFence(markdown, VITALS_FENCE))
}

export function writeVitalsToNote(markdown: string, vitals: Vitals, updatedAt: string): string {
  const { frontmatter, body } = parseNote(markdown)
  return serialiseNote({
    frontmatter,
    body: setFence(body, VITALS_FENCE, serialiseVitals(vitals, updatedAt)),
  })
}

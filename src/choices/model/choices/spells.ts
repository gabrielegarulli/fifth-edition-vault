import {
  getCasterCaps,
  isClassCaster,
  isSpellSelectionComplete,
  subclassCasting,
} from '@vault/derive/builderSpellCaps.js'
import type { CasterCaps } from '@vault/derive/builderSpellCaps.js'
import { expandedSpellAccess, type ExpandedAccess } from '@vault/derive/additionalSpells.js'
import type { Effect } from '@vault/derive/effects.js'
import { vaultBonusCantrips, vaultSpellListAccess } from '@vault/derive/vaultDerive.js'

import { baseClassName, type ClassFence, type SubclassFence } from '../../../compendium'
import { additionalSpellsAnswer, additionalSpellsKey, slotMapFor, spellOwner, spellsOfClass } from '../../../characterModel'
import { classData, type BuilderDraft, type ClassSource, type SpellPick } from '../draft'

import { asRecord } from './shared'
import { featureRows } from './features'

// Spells: casters, their caps and lists, bonus cantrips.
// One module of the builder's choices (MYDND-197); index.ts says what the folder is.

// --- Spells -------------------------------------------------------------------

/** A class's spell caps at a level: derive's own type, typed since MYDND-209. */
export type { CasterCaps }

/**
 * The highest spell rank a class's own slots reach at its own level (MYDND-124)
 * — the ranks the Spells step offers, by the slot tables the sheet's panel
 * already uses (`highestRank` of the same `casterProgression`). Each class of a
 * multiclass by its own level, as the 2024 rules prepare them.
 *
 * At least 1 for a caster: a class whose note names no progression, or whose
 * slots start later than its spells (a Tamer gains Spellcasting at 2), is offered
 * first-level spells as it was before MYDND-124, rather than none.
 */
export function maxSpellRank(fence: ClassFence | null, name: string, level: number): number {
  const progression = fence?.data?.casterProgression
  const slots = slotMapFor([{ name, level, progression: typeof progression === 'string' ? progression : null }])
  return Math.max(1, ...Object.keys(slots).map(Number))
}

/**
 * The draft's spellcasting classes, with the caps each one's table gives.
 *
 * **No Cantrips column is no cantrips when the table counts spells** (MYDND-124).
 * `getCasterCaps` answers `Infinity` for a column it cannot find — right for a
 * homebrew note with no table at all, wrong for the 2024 Paladin and Ranger,
 * whose tables have a Prepared Spells column and no cantrips because the class
 * has none. Those were offered every cantrip on the list, uncapped.
 */
export function casters(
  draft: BuilderDraft,
  sources: ReadonlyArray<ClassSource | null>,
  /** Each class row's chosen subclass fence, by `draft.classes` index (MYDND-182). */
  subclassFences: ReadonlyArray<SubclassFence | null> = [],
): Caster[] {
  return draft.classes.flatMap((dc, i): Caster[] => {
    const source = sources[i]
    if (!source) return []
    const row = classData(source)
    const level = dc.level ?? 1
    const subclass = dc.subclass ? { id: dc.subclass.id, fence: subclassFences[i] ?? null } : null
    const bonus = bonusCantrips(draft, source, subclass, level)
    const extraLists = spellListAccess(source, subclass, level, draft)
    // The Eldritch Knight and the Arcane Trickster (MYDND-182): the class does not
    // cast, its subclass does, from another class's list. Decided on the class
    // *row*, not the draft: once saved, the draft carries the subclass's
    // Intelligence, and `isClassCaster` would then read the Fighter's table.
    const sub = subclassFences[i] ?? null
    const casting = subclassCasting(sub) as { progression: string; list: string | null } | null
    const ownAbility = row.spellcasting_ability
    // What the subclass's `expanded` lists add (MYDND-285): a 2014 patron's
    // table, Divine Soul's Cleric list. The block the player took, if any.
    const block = subclass ? (additionalSpellsAnswer(draft.featureChoices?.[additionalSpellsKey(subclass.id)])?.block ?? null) : null
    const expandedAt = (maxRank: number): ExpandedAccess =>
      expandedSpellAccess(sub?.data?.additionalSpells, level, maxRank, block)
    if (sub && casting && (!ownAbility || ownAbility === 'none')) {
      const caps = getCasterCaps({ data: sub.data }, level)
      const slots = slotMapFor([{ name: source.row.name, level, progression: casting.progression }])
      const maxRank = Math.max(1, ...Object.keys(slots).map(Number))
      return [
        {
          index: i,
          classId: source.row.id,
          name: sub.name,
          list: casting.list ?? baseClassName(source.row.name),
          extraLists,
          expanded: expandedAt(maxRank),
          caps: { ...caps, cantripCap: (Number.isFinite(caps.cantripCap) ? caps.cantripCap : 0) + bonus },
          maxRank,
        },
      ]
    }
    if (isClassCaster(dc, row)) {
      const caps = getCasterCaps(row, level)
      const cantripCap = !Number.isFinite(caps.cantripCap) && Number.isFinite(caps.spellsCap) ? 0 : caps.cantripCap
      const maxRank = maxSpellRank(source.fence, source.row.name, level)
      return [
        {
          index: i,
          classId: source.row.id,
          name: source.row.name,
          list: baseClassName(source.row.name),
          extraLists,
          expanded: expandedAt(maxRank),
          caps: { ...caps, cantripCap: cantripCap + bonus },
          maxRank,
        },
      ]
    }
    return []
  })
}

/** One casting class of the draft, as the Spells step asks it. */
export interface Caster {
  /** Its `draft.classes` index. */
  index: number
  /** The class note's id, a subclass caster's too: what its picks' `class` names. */
  classId: string
  /** The class, or for a subclass that casts, the subclass ("Eldritch Knight"). */
  name: string
  /** The class whose spell list it learns from: its own, or the subclass's (Wizard). */
  list: string
  /** Other lists a feature lets it choose from: Bard Magical Secrets' Cleric, Druid and Wizard (MYDND-182). */
  extraLists: string[]
  /**
   * The spells its subclass's `expanded` lists add, named or by filter
   * (MYDND-285): the Fiend's Burning Hands on a Warlock's list.
   */
  expanded: ExpandedAccess
  caps: CasterCaps
  maxRank: number
}

/**
 * The effects a class (and its subclass) holds at `level` for the Spells step:
 * every feature reached that is not an option, and every option the draft's
 * answers pick (MYDND-279). `spellListAccess` read only the first half and
 * `bonusCantrips` only the second, so a subclass feature granting a cantrip
 * outright, or an option opening another class's list, counted in neither.
 * An option is counted by being picked; the picker offers it only once reached.
 */
function heldEffects(
  draft: BuilderDraft | null,
  source: ClassSource,
  subclass: { id: string; fence: SubclassFence | null } | null,
  level: number,
): Effect[] {
  const rows = [
    ...featureRows(source.row.id, source.fence?.features),
    ...(subclass?.fence ? featureRows(subclass.id, subclass.fence.features) : []),
  ]
  const effectsOf = (row: (typeof rows)[number] | undefined): Effect[] =>
    Array.isArray(row?.data?.effects) ? (row.data.effects as Effect[]) : []
  const reached = rows.filter(r => r.level <= level && !r.data?.optionOf).flatMap(effectsOf)
  const picked = Object.values(draft?.featureChoices ?? {}).flatMap(answer => {
    const choice = asRecord(answer)
    if (choice?.type !== 'feature_option') return []
    return effectsOf(rows.find(r => r.id === choice.optionId && r.data?.optionOf))
  })
  return [...reached, ...picked]
}

/**
 * The other classes' lists a class may choose its spells from at its level
 * (MYDND-182): Bard Magical Secrets, whose level-10 feature carries a
 * `spell_list_access` effect naming Cleric, Druid and Wizard. Read by derive's
 * `vaultSpellListAccess` over the features the class (and its subclass) has
 * reached and, since MYDND-279, the options the draft picks.
 */
export function spellListAccess(
  source: ClassSource,
  subclass: { id: string; fence: SubclassFence | null } | null,
  level: number,
  draft: BuilderDraft | null = null,
): string[] {
  return vaultSpellListAccess(heldEffects(draft, source, subclass, level))
}

/**
 * Extra cantrips a class grants on top of its table (MYDND-182): the Cleric's
 * Thaumaturge and the Druid's Magician, whose `bonus_cantrips` effect sits on the
 * Divine/Primal Order option, and since MYDND-279 a feature that grants one
 * outright. The sheet's SpellPanel adds them to its cap (`bonus_cantrips`,
 * baked); the Spells step did not, so a Thaumaturge was offered one cantrip
 * fewer than the sheet then asked for.
 *
 * Summed by `vaultBonusCantrips`. Counted against the class that owns the
 * feature. `level` is the class's; left out, every feature counts.
 */
export function bonusCantrips(
  draft: BuilderDraft,
  source: ClassSource,
  subclass: { id: string; fence: SubclassFence | null } | null = null,
  level = Infinity,
): number {
  return vaultBonusCantrips(heldEffects(draft, source, subclass, level))
}

export function affinityPicks(draft: BuilderDraft, classId: string | null, fence: ClassFence | null): Set<string> | null {
  const lists = fence?.data?.affinitySpells
  const elements = new Set(lists && typeof lists === 'object' ? Object.keys(lists) : [])
  if (!classId || elements.size === 0) return null
  const picked = new Set<string>()
  for (const [key, answer] of Object.entries(draft.featureChoices)) {
    const choice = asRecord(answer)
    const name = typeof choice?.optionName === 'string' ? choice.optionName : null
    if (key.startsWith(`${classId}:`) && choice?.type === 'feature_option' && name && elements.has(name)) picked.add(name)
  }
  return picked.size > 0 ? picked : null
}

/** Whether a spell is on the lists `picks` allow; a spell naming no element always is. */
export function offeredByAffinity(spell: { affinities: readonly string[] }, picks: ReadonlySet<string> | null): boolean {
  return !picks || spell.affinities.length === 0 || spell.affinities.some(a => picks.has(a))
}

/** Which classes' lists hold a pick, for one that names no class. */
export type PickLists = (pick: { id: string }) => readonly string[] | null | undefined

/** What telling one class's picks from another's takes. */
type PickOwner = Pick<Caster, 'classId' | 'list'>

const pickOwners = (all: readonly PickOwner[]) => all.map(c => ({ id: c.classId, list: c.list }))

/** `PickLists` off the lists the Spells step offers. */
export function pickLists(all: readonly PickOwner[], spellsFor: (className: string) => readonly { id: string }[]): PickLists {
  return pick => all.filter(c => spellsFor(c.list).some(s => s.id === pick.id)).map(c => c.list)
}

/**
 * The draft with every pick naming its class (MYDND-401), by `spellOwner`'s
 * rule: an older pick, and one whose class no longer casts. The same draft when
 * there is nothing to settle. Written only by the next change to a spell, so
 * opening a character changes nothing.
 */
export function withSpellOwners(draft: BuilderDraft, all: readonly PickOwner[], listsOf?: PickLists): BuilderDraft {
  const owners = pickOwners(all)
  const settle = (picks: SpellPick[]): SpellPick[] => {
    const named = picks.map(s => {
      const owner = spellOwner(s, owners, listsOf)
      return owner === null || owner === s.class ? s : { ...s, class: owner }
    })
    if (named.every((s, i) => s === picks[i])) return picks
    return named.filter((s, i) => named.findIndex(o => o.id === s.id && o.class === s.class) === i)
  }
  const cantrips = settle(draft.spells.cantrips)
  const known = settle(draft.spells.known)
  if (cantrips === draft.spells.cantrips && known === draft.spells.known) return draft
  return { ...draft, spells: { ...draft.spells, cantrips, known } }
}

/** One casting class's own picks. */
export function spellsOfCaster(
  draft: BuilderDraft,
  caster: PickOwner,
  all: readonly PickOwner[],
  listsOf?: PickLists,
): ReturnType<typeof spellsOfClass> {
  return spellsOfClass(draft, caster.classId, pickOwners(all), listsOf)
}

/** Whether one casting class has every spell its caps allow, out of its own picks (MYDND-401). */
export function spellsComplete(
  draft: BuilderDraft,
  caster: PickOwner & Pick<Caster, 'caps'>,
  all: readonly PickOwner[],
  listsOf?: PickLists,
): boolean {
  return isSpellSelectionComplete(spellsOfCaster(draft, caster, all, listsOf), caster.caps)
}

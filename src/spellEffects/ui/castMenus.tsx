// Menu panels for `CastButton.tsx`: target selection (including multi-beam
// picks, push/pull/condition toggles) and area placement options.

import type { RollContext } from '../../dice/host'
import { MenuPanel, type MenuEntry } from '../../platform/host'
import { describeArea } from '../model/area'
import { conditionDisplay } from '../model/condition'
import { chosenCover, coverChoiceLabel, coverName, nextCover, type CoverChoice, type CoverKind } from '../model/cover'
import type { spellPull } from '../model/push'
import { leapsFromFirst } from '../model/targets'
import type { AreaPlacementResult } from '../obsidian/areaBridge'
import type { AreaAiming } from './areaCast'
import { isAimed, mayStop, ownTargets, refusalOf, wantedPicks, type Aiming, type CastOption } from './castOptions'
import { conditionMenuEntry } from './conditionCast'

/** The cover switch of a cast or a strike: what the map marks, until the GM says otherwise (MYDND-409). */
export const coverMenuEntry = (choice: CoverChoice, onChange: (next: CoverChoice) => void): MenuEntry => ({
  label: 'Cover',
  detail: coverChoiceLabel(choice),
  keepOpen: true,
  onSelect: () => onChange(nextCover(choice)),
})

/**
 * What the second kind of damage is, where the note lets the caster choose,
 * Radiant or Necrotic (MYDND-441). Null for any other spell.
 * The choice is kept on the option, so whatever rolls it has it.
 */
export function damageTypeEntry(option: CastOption, onChange: (next: CastOption) => void): MenuEntry | null {
  const { roll } = option
  const extra = roll?.extra
  if (!roll || !extra || extra.types.length < 2) return null
  const at = extra.types.indexOf(extra.type ?? '')
  const type = extra.types[(at + 1) % extra.types.length]
  return {
    label: 'Damage type',
    detail: conditionDisplay(extra.type ?? extra.types[0]),
    keepOpen: true,
    onSelect: () => onChange({ ...option, roll: { ...roll, extra: { ...extra, type } } }),
  }
}

/** The cover a target will be judged with, for its row in the list; null where there is none. */
export function coverDetail(choice: CoverChoice, onMap: CoverKind | null): string | null {
  const cover = chosenCover(choice, onMap)
  return cover && coverName(cover)
}

/** Menu panel for aiming a spell at one target, at one for each beam, or at several that each save. */
export function TargetMenuPanel({
  name,
  current,
  pull,
  pushFeet,
  setAiming,
  onFocusOwed,
  choose,
  fire,
  pickOnMap,
  commit,
  close,
}: {
  name: string
  current: Aiming
  pull: ReturnType<typeof spellPull>
  pushFeet: number | null
  setAiming: (next: Aiming) => void
  onFocusOwed: (owed: boolean) => void
  choose: (current: Aiming, targetId: string) => void
  fire: (current: Aiming, picks: readonly string[]) => void
  pickOnMap: (current: Aiming) => void
  commit: (option: CastOption) => void
  close: () => void
}) {
  const { aim, picks, condition, several } = current
  const total = wantedPicks(current)
  const left = total - picks.length
  const last = aim.targets.find(t => t.id === picks[picks.length - 1])
  const condToggle = condition
    ? conditionMenuEntry({
        conditions: condition.conditions,
        choices: condition.choices,
        onSuccess: condition.onSuccess?.conditions,
        onCritical: current.attacks !== null && condition.onCritical === true,
        trigger: condition.trigger === 'cast' ? 'cast' : current.attacks !== null && condition.save === null ? 'hit' : 'save',
        applying: current.applyingCondition,
        chosen: current.chosenCondition,
        onChange: ({ applying, chosen }) => setAiming({ ...current, applyingCondition: applying, chosenCondition: chosen }),
      })
    : null
  const typeEntry = damageTypeEntry(current.option, option => setAiming({ ...current, option }))
  // Cover counts against an attack roll and a Dexterity save, and nothing else.
  const covers = current.attacks !== null || condition?.save === 'DEX'
  // A leaping bolt starts at the first target: that is where its cover counts from, and the spell's range is spent.
  const from = several !== null && leapsFromFirst(condition?.targets, picks) ? picks[0] : undefined
  const items: MenuEntry[] = [
    ...(total > 1 ? [{ caption: `${several !== null ? 'Target' : 'Attack'} ${picks.length + 1} of ${total}` }] : []),
    ...aim.targets.map<MenuEntry>(target => {
      const refused = refusalOf(current, target.id)
      // Reached by Tab all the same, so why it is refused can be read.
      if (refused !== null) return { label: target.label, detail: refused, unavailable: true, onSelect: () => undefined }
      const feet = from === undefined ? `${Math.round(target.feet)} ft` : null
      // Whoever can see an illusion is as far off as they like: the range is the illusion's (MYDND-447).
      const beyond = from === undefined && condition?.targets?.count !== 'any' && aim.range !== null && target.feet > aim.range
      const settles = isAimed({ ...current, picks: [...picks, target.id] })
      const chosen = picks.filter(id => id === target.id).length
      return {
        label: target.label,
        detail: [chosen > 0 ? `× ${chosen}` : null, feet, target.hidden ? 'hidden' : null, beyond ? 'out of range' : null, covers ? coverDetail(current.cover, aim.coverOf(target.id, from)) : null]
          .filter(Boolean)
          .join(' · '),
        keepOpen: !settles,
        onSelect: () => {
          onFocusOwed(settles)
          choose(current, target.id)
        },
      }
    }),
    ...(last && mayStop(current)
      ? [
          {
            label: picks.length === 1 ? `Cast at ${last.label} only` : `Cast at these ${picks.length}`,
            onSelect: () => {
              onFocusOwed(true)
              fire(current, picks)
            },
          },
        ]
      : []),
    ...(last && ownTargets(current) === null && several === null && left > 1
      ? [
          {
            label: `The other ${left} at ${last.label}`,
            onSelect: () => {
              onFocusOwed(true)
              fire(current, [...picks, ...Array.from({ length: left }, () => last.id)])
            },
          },
        ]
      : []),
    // No focus owed here: the GM's hand is on the map by the time this lands.
    { label: 'Click a token on the map', onSelect: () => pickOnMap(current) },
    // A pull on a failed save has no switch: the cast rolls that save.
    ...(pull?.on === 'hit' && current.attacks !== null
      ? [
          {
            label: `Pull ${pull.feet} ft on a hit`,
            detail: current.pulling ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setAiming({ ...current, pulling: !current.pulling }),
          },
        ]
      : []),
    // Only a spell that rolls to hit has a hit to push on.
    ...(pushFeet !== null && current.attacks !== null
      ? [
          {
            label: `Push ${pushFeet} ft on a hit`,
            detail: current.pushing ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setAiming({ ...current, pushing: !current.pushing }),
          },
        ]
      : []),
    // The attack a smite adds to was rolled elsewhere, so only the player knows it was critical.
    ...(condition?.strike && current.option.roll?.kind === 'damage'
      ? [
          {
            label: 'Critical hit',
            detail: current.critical ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setAiming({ ...current, critical: !current.critical }),
          },
        ]
      : []),
    ...(condition?.push && current.attacks === null
      ? [
          {
            label: `Push ${condition.push.feet} ft on a failed save`,
            detail: current.pushing ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setAiming({ ...current, pushing: !current.pushing }),
          },
        ]
      : []),
    ...(typeEntry ? [typeEntry] : []),
    ...(condToggle ? [condToggle] : []),
    ...(covers ? [coverMenuEntry(current.cover, cover => setAiming({ ...current, cover }))] : []),
    ...(picks.length === 0
      ? [
          {
            label: 'Cast with no target',
            onSelect: () => {
              onFocusOwed(true)
              commit(current.option)
            },
          },
        ]
      : []),
  ]
  return <MenuPanel label={`Cast ${name} at`} items={items} close={close} align="left" />
}

/** Menu panel for placing and configuring an area-of-effect spell. */
export function AreaMenuPanel({
  name,
  current,
  character,
  setAreaAiming,
  onFocusOwed,
  runArea,
  placeAreaOnMap,
  commit,
  close,
}: {
  name: string
  current: AreaAiming
  character?: RollContext | null
  setAreaAiming: (next: AreaAiming) => void
  onFocusOwed: (owed: boolean) => void
  runArea: (current: AreaAiming, placement: AreaPlacementResult) => void
  placeAreaOnMap: (current: AreaAiming) => void
  commit: (option: CastOption) => void
  close: () => void
}) {
  const { area, keep, pushing, option } = current
  const shapeLabel = describeArea(area)
  const condToggle = conditionMenuEntry({
    conditions: area.conditions,
    choices: area.conditionChoices,
    trigger: area.unsaved ? 'cast' : 'save',
    applying: current.applyingCondition,
    chosen: current.chosenCondition,
    onChange: ({ applying, chosen }) => setAreaAiming({ ...current, applyingCondition: applying, chosenCondition: chosen }),
  })
  const typeEntry = damageTypeEntry(option, next => setAreaAiming({ ...current, option: next }))
  const items: MenuEntry[] = [
    ...(area.origin === 'emanation'
      ? [
          {
            label: `Cast ${shapeLabel} around ${character?.name ?? 'caster'}`,
            onSelect: () => {
              onFocusOwed(true)
              const placement = current.aim.placeAtCaster(current.keep)
              if (placement) runArea(current, placement)
              else commit(option)
            },
          },
        ]
      : []),
    { label: `Place ${shapeLabel} on the map`, onSelect: () => placeAreaOnMap(current) },
    ...(area.pushFeet !== null
      ? [
          {
            label: `Push ${area.pushFeet} ft on a failed save`,
            detail: pushing ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setAreaAiming({ ...current, pushing: !pushing }),
          },
        ]
      : []),
    ...(typeEntry ? [typeEntry] : []),
    ...(condToggle ? [condToggle] : []),
    // "Not included in the area unless you decide otherwise" (2024).
    ...(area.origin === 'emanation'
      ? [
          {
            label: `Include ${character?.name ?? 'the caster'}`,
            detail: current.includeCaster ? 'on' : 'off',
            keepOpen: true,
            onSelect: () => setAreaAiming({ ...current, includeCaster: !current.includeCaster }),
          },
        ]
      : []),
    ...(area.save === 'DEX' ? [coverMenuEntry(current.cover, cover => setAreaAiming({ ...current, cover }))] : []),
    {
      label: 'Keep area on map',
      detail: keep ? 'on' : 'off',
      keepOpen: true,
      onSelect: () => setAreaAiming({ ...current, keep: !keep }),
    },
    {
      label: 'Cast without template',
      onSelect: () => {
        onFocusOwed(true)
        commit(option)
      },
    },
  ]
  return <MenuPanel label={`Place ${name}`} items={items} close={close} align="left" />
}

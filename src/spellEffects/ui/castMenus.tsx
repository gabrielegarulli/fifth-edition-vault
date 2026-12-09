// Menu panels for `CastButton.tsx`: target selection (including multi-beam
// picks, push/pull/condition toggles) and area placement options.

import type { RollContext } from '../../dice/host'
import { MenuPanel, type MenuEntry } from '../../platform/host'
import { describeArea } from '../model/area'
import type { spellPull } from '../model/push'
import type { AreaPlacementResult } from '../obsidian/areaBridge'
import type { AreaAiming } from './areaCast'
import type { Aiming, CastOption } from './castOptions'
import { conditionMenuEntry } from './conditionCast'

/** Menu panel for aiming a single-target or multi-beam spell. */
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
  const { aim, picks, condition } = current
  const total = current.attacks ?? 1
  const left = total - picks.length
  const last = aim.targets.find(t => t.id === picks[picks.length - 1])
  const condToggle = condition
    ? conditionMenuEntry({
        conditions: condition.conditions,
        choices: condition.choices,
        trigger: current.attacks !== null && condition.save === null ? 'hit' : 'save',
        applying: current.applyingCondition,
        chosen: current.chosenCondition,
        onChange: ({ applying, chosen }) => setAiming({ ...current, applyingCondition: applying, chosenCondition: chosen }),
      })
    : null
  const items: MenuEntry[] = [
    ...(total > 1 ? [{ caption: `Attack ${picks.length + 1} of ${total}` }] : []),
    ...aim.targets.map<MenuEntry>(target => {
      const feet = `${Math.round(target.feet)} ft`
      const beyond = aim.range !== null && target.feet > aim.range
      const chosen = picks.filter(id => id === target.id).length
      return {
        label: target.label,
        detail: [chosen > 0 ? `× ${chosen}` : null, feet, target.hidden ? 'hidden' : null, beyond ? 'out of range' : null]
          .filter(Boolean)
          .join(' · '),
        keepOpen: left > 1,
        onSelect: () => {
          onFocusOwed(left === 1)
          choose(current, target.id)
        },
      }
    }),
    ...(last && left > 1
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
    ...(pull && (pull.on === 'save' || current.attacks !== null)
      ? [
          {
            label: `Pull ${pull.feet} ft ${pull.on === 'hit' ? 'on a hit' : 'on a failed save'}`,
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
    ...(condToggle ? [condToggle] : []),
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
    trigger: 'save',
    applying: current.applyingCondition,
    chosen: current.chosenCondition,
    onChange: ({ applying, chosen }) => setAreaAiming({ ...current, applyingCondition: applying, chosenCondition: chosen }),
  })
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
    ...(condToggle ? [condToggle] : []),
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

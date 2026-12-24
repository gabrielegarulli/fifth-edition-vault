// The carrying-capacity line over a character's bag, where its campaign plays by the rule.

import { carryingCapacity, sizeForCarrying, sizeNamed } from '@vault/derive/carryingCapacity.js'
import { totalLevelOf } from '@vault/derive/levelUp.js'
import { speciesTraitsAt } from '@vault/derive/speciesChoices.js'

import { bagWeight, featureSources, isLocalId, type InventoryItem, type RosterEntry, type WeighedCatalogs } from '../../../characterModel'
import { byFeatName } from '../../../compendium'
import { useCompendium } from '../../../compendium/host'
import { ReadFailed, useCatalogRows, useDetails } from '../../../platform/host'
import { useVaultCharacterJson } from '../hooks/useVaultCharacterJson'

const pounds = (n: number): string => `${n.toLocaleString()} lb.`
const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/**
 * What the bag weighs against what the character carries (MYDND-408), by its
 * Strength, its size, and a species trait or a feat that counts it one size
 * larger.
 *
 * **It says, and changes nothing.** Over the limit the Speed is at most 5 feet,
 * and the sheet's Speed stays as it was: about a third of the item notes give no
 * weight, so the total is a floor, and the line says how many it left out. The
 * bag is counted and D&D Beyond's own list is not, since an item copied across
 * is in both.
 */
export function CarriedWeight({
  entry,
  items,
  catalogs,
  generation,
}: {
  entry: RosterEntry
  items: readonly InventoryItem[]
  catalogs: WeighedCatalogs
  generation: number
}) {
  const compendium = useCompendium()
  const speciesRows = useCatalogRows(() => compendium.species.list(), compendium.species)
  const featRows = useCatalogRows(() => compendium.feats.list(), compendium.feats)
  const local = isLocalId(entry.ddbId)
  const json = useVaultCharacterJson(entry.path, local, generation)

  const sheet = entry.sheet
  const { species, feats } = sheet
    ? featureSources(sheet, { classes: [], subclasses: [], species: speciesRows, feats: { byName: name => byFeatName(featRows, name) } })
    : { species: null, feats: [] }
  const speciesNote = useDetails(compendium.species, species ? [species.id] : [])
  const featNotes = useDetails(compendium.feats, feats.map(f => f.id))

  const unread = speciesNote.error ?? featNotes.error
  if (unread) return <ReadFailed error={unread} />

  const strength = sheet?.abilities.find(a => a.label === 'STR')?.score
  if (!sheet || typeof strength !== 'number' || (local && !json) || speciesNote.loading || featNotes.loading) return null

  const fence = species ? (speciesNote.details.get(species.id)?.fence ?? null) : null
  const traits = json ? speciesTraitsAt({ data: fence }, json.race ?? null, totalLevelOf(json)) : (fence?.traits ?? [])
  const texts = [
    ...traits.map(t => t.text),
    ...feats.flatMap(f => (featNotes.details.get(f.id)?.fence?.benefits ?? []).map(b => b.text)),
  ]
  // The size the player chose, where the species gives a choice: Small with a
  // Powerful Build carries as Medium, half of what Medium does.
  const chosen = [json?.size, json?.race?.size].find(s => typeof s === 'string')
  const own = sizeNamed(typeof chosen === 'string' ? chosen : species?.size) ?? 'medium'
  const size = sizeForCarrying(own, texts)
  const limit = carryingCapacity(strength, size)
  const { pounds: carried, unweighed } = bagWeight(items, catalogs)
  const onDdb = sheet.ddb_items?.length ?? 0
  const over = carried > limit

  const leftOut = [
    unweighed > 0 ? `${counted(unweighed, 'item has', 'items have')} no weight in the notes` : null,
    onDdb > 0 ? `${counted(onDdb, 'item is', 'items are')} on D&D Beyond` : null,
  ].filter(Boolean)

  return (
    <div role="group" aria-label="Carrying capacity" className="flex flex-col gap-1">
      <p className="m-0 text-smaller text-muted">
        Carrying <span className="font-semibold tabular-nums text-normal">{pounds(carried)}</span> of{' '}
        <span className="tabular-nums">{pounds(limit)}</span>
        {size === own ? '' : `, counting as a ${size[0].toUpperCase()}${size.slice(1)} creature`}
        {leftOut.length > 0 ? ` (not counted: ${leftOut.join(', ')})` : ''}
      </p>
      {over ? (
        <p role="status" className="m-0 text-smaller text-warning">
          {pounds(Math.round((carried - limit) * 100) / 100)} over its carrying capacity, so its Speed is at most 5 ft. The Speed on the sheet
          does not change.
        </p>
      ) : null}
    </div>
  )
}

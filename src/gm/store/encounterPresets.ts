import {
  exporterSlug,
  extractFence,
  fromYaml,
  nameKey,
  parseNote,
  serialiseNote,
  setFence,
} from '../../platform'
import type { StateVault } from '../../platform'
import type { Combatant, EncounterState } from './encounter'

/**
 * Lightweight saved encounter presets — one note per campaign under
 * `encounters/presets/<campaign>.md` (` ```vault-encounter-presets ` fence),
 * keeping `encounters/<campaign>.md` strictly as the single overwritten
 * working note for the active fight (MYDND-309).
 *
 * A preset saves the non-PC lineup stripped of live damage, initiative,
 * conditions, and concentration so a prepped encounter always loads fresh.
 * Storing all presets for a campaign in one note lets Save, Overwrite, Load,
 * and Delete run through `StateVault`'s existing single-write primitive in
 * Obsidian, plain Node tests, and the web build alike.
 */

export const ENCOUNTER_PRESETS_FOLDER = 'encounters/presets'
export const ENCOUNTER_PRESETS_FENCE = 'vault-encounter-presets'

export interface PresetCombatant {
  name: string
  kind: 'monster' | 'other'
  monsterId: string | null
  scaledCr: number | null
  dexMod: number
  maxHp: number
  ac: number | null
}

export interface EncounterPreset {
  id: string
  name: string
  combatants: PresetCombatant[]
}

const toNumber = (value: unknown, fallback = 0): number => {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

const toOptionalNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

const toId = (value: unknown): string | null =>
  value === null || value === undefined || value === '' ? null : String(value)

function normalisePresetCombatant(raw: unknown): PresetCombatant | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>
  const name = typeof r.name === 'string' ? r.name.trim() : ''
  if (!name) return null
  const monsterId = toId(r.monsterId)
  const kind: 'monster' | 'other' = r.kind === 'monster' || monsterId !== null ? 'monster' : 'other'
  return {
    name,
    kind,
    monsterId,
    scaledCr: toOptionalNumber(r.scaledCr),
    dexMod: toNumber(r.dexMod, 0),
    maxHp: Math.max(0, Math.floor(toNumber(r.maxHp, 0))),
    ac: toOptionalNumber(r.ac),
  }
}

/** Extract the savable foe lineup from an active encounter (drops PCs and live combat state). */
export function presetCombatantsFromEncounter(combatants: readonly Combatant[]): PresetCombatant[] {
  return combatants
    .filter(c => c.kind !== 'pc')
    .map(c => ({
      name: c.name,
      kind: c.kind === 'monster' ? 'monster' : 'other',
      monsterId: c.monsterId,
      scaledCr: c.scaledCr,
      dexMod: c.dexMod,
      maxHp: c.maxHp,
      ac: c.ac,
    }))
}

/** A preset's foes, one line a name, counted: `2 × Goblin`, `Ogre`. */
export function presetLineup(combatants: readonly PresetCombatant[]): string[] {
  const counts = new Map<string, number>()
  for (const c of combatants) counts.set(c.name, (counts.get(c.name) ?? 0) + 1)
  return [...counts].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name))
}

/**
 * Parse a `vault-encounter-presets` fence.
 *
 * **A reader degrades** (ADR 0003): malformed YAML returns `[]` so a hand-edit
 * never blocks opening the tracker.
 */
export function parseEncounterPresets(text: string | null | undefined): EncounterPreset[] {
  if (!text) return []
  let parsed: unknown
  try {
    parsed = fromYaml(text)
  } catch {
    return []
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []

  const list = (parsed as Record<string, unknown>).presets
  if (!Array.isArray(list)) return []

  const seen = new Set<string>()
  const out: EncounterPreset[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue
    const r = item as Record<string, unknown>
    const name = typeof r.name === 'string' ? r.name.trim() : ''
    if (!name) continue
    const id =
      typeof r.id === 'string' && r.id.trim() !== ''
        ? r.id.trim()
        : exporterSlug(name) || nameKey(name)
    if (!id || seen.has(id)) continue
    const rawCombatants = Array.isArray(r.combatants) ? r.combatants : []
    const combatants = rawCombatants
      .map(normalisePresetCombatant)
      .filter((c): c is PresetCombatant => c !== null)
    if (combatants.length === 0) continue
    seen.add(id)
    out.push({ id, name, combatants })
  }
  return out
}

export function serialiseEncounterPresets(presets: readonly EncounterPreset[]): Record<string, unknown> {
  return {
    presets: presets.map(p => ({
      id: p.id,
      name: p.name,
      combatants: p.combatants.map(c => ({ ...c })),
    })),
  }
}

export function extractEncounterPresetsFromNote(markdown: string): EncounterPreset[] {
  return parseEncounterPresets(extractFence(markdown, ENCOUNTER_PRESETS_FENCE))
}

/**
 * Save a preset by name (replacing an existing preset with the same id or nameKey).
 * Refuses empty names or empty lineups without throwing so callers stay pure.
 */
export function upsertEncounterPreset(
  presets: readonly EncounterPreset[],
  name: string,
  combatants: readonly PresetCombatant[],
): EncounterPreset[] {
  const cleanName = name.trim()
  if (!cleanName || combatants.length === 0) return [...presets]
  const id = exporterSlug(cleanName) || nameKey(cleanName)
  const key = nameKey(cleanName)
  const nextEntry: EncounterPreset = {
    id,
    name: cleanName,
    combatants: combatants.map(c => ({ ...c })),
  }
  const index = presets.findIndex(p => p.id === id || nameKey(p.name) === key)
  if (index === -1) return [...presets, nextEntry]
  return presets.map((p, i) => (i === index ? nextEntry : p))
}

export function deleteEncounterPreset(presets: readonly EncounterPreset[], id: string): EncounterPreset[] {
  return presets.filter(p => p.id !== id)
}

/**
 * Load a preset's freshly instantiated foes into the active encounter.
 *
 * Keeps any PCs already in the encounter and replaces all non-PC combatants.
 * When replacing a fight that had already started, clears PC initiatives, and
 * who was surprised and what was timed, so last fight does not carry into the new room; before combat
 * starts, keeps any PC initiatives the GM already rolled.
 */
export function loadPresetIntoEncounter(
  state: EncounterState,
  incomingFoes: readonly Combatant[],
): EncounterState {
  const pcs = state.combatants
    .filter(c => c.kind === 'pc')
    .map(c => (state.started ? { ...c, initiative: null, surprised: false, timers: [] } : c))
  return {
    combatants: [...pcs, ...incomingFoes],
    turnIndex: 0,
    round: 1,
    started: false,
  }
}

export function presetPathFor(campaignId: string): string {
  return `${ENCOUNTER_PRESETS_FOLDER}/${campaignId}.md`
}

export async function readCampaignPresets(vault: StateVault, campaignId: string): Promise<EncounterPreset[]> {
  const markdown = await vault.read(presetPathFor(campaignId))
  return extractEncounterPresetsFromNote(markdown ?? '')
}

/**
 * The writer's read of the fence. **A writer refuses** (ADR 0003,
 * `docs/lessons/state-layer.md` rule 2): where `parseEncounterPresets` degrades
 * a broken fence to `[]` and skips entries it cannot read, writing that back
 * would delete every preset the GM saved, or the one a hand-edit broke. So a
 * fence that is present but unreadable, or holds an entry the reader drops,
 * throws instead, for the GM to fix the note.
 */
export function presetsForWrite(markdown: string, path: string): EncounterPreset[] {
  const text = extractFence(markdown, ENCOUNTER_PRESETS_FENCE)
  if (!text || text.trim() === '') return []
  let parsed: unknown
  try {
    parsed = fromYaml(text)
  } catch (error) {
    throw new Error(`The presets fence in ${path} is not valid YAML (${(error as Error).message}); fix it before saving`, {
      cause: error,
    })
  }
  if (parsed === null || parsed === undefined) return []
  const list: unknown = typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).presets : undefined
  if (!Array.isArray(list)) {
    throw new Error(`The presets fence in ${path} has no \`presets:\` list; fix it before saving`)
  }
  const presets = parseEncounterPresets(text)
  if (presets.length !== list.length) {
    throw new Error(
      `${list.length - presets.length} preset(s) in ${path} could not be read (no name, no foes, or a repeated name); fix them before saving`,
    )
  }
  return presets
}

export async function mutateCampaignPresets(
  vault: StateVault,
  campaignId: string,
  transform: (presets: EncounterPreset[]) => EncounterPreset[],
): Promise<EncounterPreset[]> {
  let result: EncounterPreset[] | null = null
  const path = presetPathFor(campaignId)
  await vault.write(path, markdown => {
    const next = transform(presetsForWrite(markdown, path))
    result = next
    const doc = parseNote(markdown)
    return serialiseNote({
      frontmatter: {
        ...doc.frontmatter,
        title: `${campaignId} presets`,
        campaign: campaignId,
        preset_count: next.length,
      },
      body: setFence(doc.body, ENCOUNTER_PRESETS_FENCE, serialiseEncounterPresets(next)),
    })
  })
  if (result === null) throw new Error(`Nothing was written to ${path}`)
  return result
}

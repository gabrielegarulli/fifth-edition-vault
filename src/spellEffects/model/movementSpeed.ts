import { effectApplies, isActivated, resolveAmount } from '@vault/derive/effects.js'
import { sheetAmountContext } from '@vault/derive/sheetBenefits.js'

import type { Sheet, WildShapeForm } from '../../characterModel'
import type { ResolvedEffect } from '../../compendium'

/** Speeds after Wild Shape, activated `speed` effects, and active conditions (MYDND-320). */
export interface EffectiveMovement {
  /** Effective speed in feet for each mode (never negative). */
  speeds: Record<string, number>
  /** True while Prone: crawling adds +1× movement cost per step. */
  prone: boolean
  /** Condition names that reduced or zeroed speed, for tooltips and notices. */
  limitedBy: string[]
}

/** Conditions that reduce every movement speed to 0 ft under the 5e rules. */
const ZERO_SPEED_CONDITIONS = new Set([
  'grappled',
  'restrained',
  'paralyzed',
  'petrified',
  'stunned',
  'unconscious',
])

/**
 * Parse an Exhaustion level from a condition string: `"exhaustion"` → 1,
 * `"exhaustion 3"` → 3. A fallback since MYDND-310, whose `vault-vitals` reader
 * folds these into `exhaustion` — kept for a caller holding raw conditions.
 */
function exhaustionLevel(raw: string): number {
  const m = /^exhaustion(?:\s*[-:(]?\s*(\d+)\s*\)?)?$/i.exec(raw.trim())
  if (!m) return 0
  const level = m[1] ? Number.parseInt(m[1], 10) : 1
  return Number.isFinite(level) && level > 0 ? level : 1
}

export type SpeedSheet = Partial<Pick<Sheet, 'speeds' | 'speed' | 'proficiency_bonus' | 'abilities'>>

/**
 * Effective speeds for a character right now, taking into account:
 * 1. `sheet.speeds`, with `sheet.speed` as the walk where it has none,
 * 2. Active Wild Shape `walkSpeed` (replaces `walk`),
 * 3. Activated `speed` effects currently toggled on in `activeEffects`
 *    (passive `speed` effects are already baked into `sheet.speeds`),
 * 4. Active conditions (zero-speed conditions, Exhaustion −5 ft/level, Prone).
 *    `exhaustion` is the vitals' level (MYDND-310); a level named in
 *    `conditions` still counts, and the higher of the two wins.
 *
 * `classes` are a Vault character's, by name, for an amount that grows with a
 * class's level; a sheet keeps them only as one line of text.
 */
export function effectiveSpeeds({
  sheet,
  classes = [],
  form = null,
  effects = [],
  activeEffects = [],
  conditions = [],
  exhaustion = 0,
}: {
  sheet: SpeedSheet
  classes?: readonly { name?: string | null; level?: number | null }[]
  form?: WildShapeForm | null
  effects?: readonly ResolvedEffect[]
  activeEffects?: readonly string[]
  conditions?: readonly string[]
  /** The `vault-vitals` Exhaustion level, 0–6 (MYDND-310). */
  exhaustion?: number
}): EffectiveMovement {
  const speeds: Record<string, number> = {}
  if (sheet.speeds) {
    for (const [mode, val] of Object.entries(sheet.speeds)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) speeds[mode.toLowerCase()] = val
    }
  }
  // `speed` is the walk, so a `speeds` without one still walks (the sheet shows it).
  if (speeds.walk === undefined && typeof sheet.speed === 'number' && Number.isFinite(sheet.speed) && sheet.speed > 0) {
    speeds.walk = sheet.speed
  }

  if (form?.walkSpeed != null && Number.isFinite(form.walkSpeed) && form.walkSpeed >= 0) {
    speeds.walk = form.walkSpeed
  }

  // Layer activated `speed` effects (passive ones are already baked into `sheet.speeds`).
  const activeSet = new Set(activeEffects)
  // The shape `resolveAmount` reads, from the one place that builds it off a sheet (MYDND-403).
  const ctx = sheetAmountContext(
    {
      pb: sheet.proficiency_bonus ?? 2,
      // A fence is editable, so a line may have neither by the time it is read back.
      abilityScores: (sheet.abilities ?? [])
        .filter(a => typeof a.label === 'string' && typeof a.mod === 'number')
        .map(a => ({ key: a.label.toLowerCase(), mod: a.mod })),
    },
    { json: { classes } },
  )
  const activeSpeedEffects = effects.filter(
    e => e?.type === 'speed' && isActivated(e) && effectApplies(e, activeSet),
  )

  for (const e of activeSpeedEffects) {
    if ((e as { equalsWalk?: unknown }).equalsWalk) continue
    const mode = typeof e.mode === 'string' && e.mode.trim() ? e.mode.trim().toLowerCase() : 'walk'
    const amount = resolveAmount(e.amount ?? 0, ctx)
    if (typeof amount !== 'number' || !Number.isFinite(amount)) continue
    if (e.add) speeds[mode] = Math.max(0, (speeds[mode] ?? 0) + amount)
    else speeds[mode] = Math.max(speeds[mode] ?? 0, amount)
  }

  for (const e of activeSpeedEffects) {
    if (!(e as { equalsWalk?: unknown }).equalsWalk) continue
    const mode = typeof e.mode === 'string' && e.mode.trim() ? e.mode.trim().toLowerCase() : 'walk'
    if (mode === 'walk') continue
    if (typeof speeds.walk === 'number') speeds[mode] = Math.max(speeds[mode] ?? 0, speeds.walk)
  }

  // Conditions: speed-zeroing, Exhaustion (−5 ft/level in 2024 rules), and Prone (+1× crawl cost).
  const limitedBy: string[] = []
  let zeroed = false
  let maxExhaustion = Number.isFinite(exhaustion) && exhaustion > 0 ? Math.min(6, Math.floor(exhaustion)) : 0
  if (maxExhaustion > 0) limitedBy.push(`Exhaustion ${maxExhaustion}`)
  let prone = false

  for (const raw of conditions) {
    const key = raw.trim().toLowerCase()
    if (!key) continue
    if (ZERO_SPEED_CONDITIONS.has(key)) {
      zeroed = true
      limitedBy.push(raw.trim())
    } else if (key === 'prone') {
      prone = true
      limitedBy.push(raw.trim())
    } else {
      const lvl = exhaustionLevel(key)
      if (lvl > maxExhaustion) {
        maxExhaustion = lvl
        limitedBy.push(raw.trim())
      }
    }
  }

  if (zeroed) {
    for (const mode of Object.keys(speeds)) speeds[mode] = 0
  } else if (maxExhaustion > 0) {
    const penalty = maxExhaustion * 5
    for (const mode of Object.keys(speeds)) speeds[mode] = Math.max(0, speeds[mode] - penalty)
  }

  return { speeds, prone, limitedBy }
}

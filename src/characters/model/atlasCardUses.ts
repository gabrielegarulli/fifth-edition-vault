// Which lists of an Atlas statblock template may show limited uses on their
// entries, and which rests of the template give those uses back.

/** The ids of the community template's rest buttons, which a counter's `reset` names. */
export const REST_BUTTON = { short_rest: 'short-rest', long_rest: 'long-rest' } as const

/**
 * By list, the rests whose uses an entry of it may carry (`''` for uses no rest
 * gives back). A list that is not here shows none: the template does not say
 * `entry: { counters: true }`, or it is an older copy of the template.
 */
export type CardUses = ReadonlyMap<string, ReadonlySet<string>>

type Json = Record<string, unknown>
const isMap = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const maps = (value: unknown): Json[] => (Array.isArray(value) ? value.filter(isMap) : [])

/**
 * Whether pressing a rest button gives back an entry's own uses, as Atlas 0.25.0
 * plans a rest (`recovery/restPlan.ts`, `abilityUses`): by the button's rules for
 * the list where it has any, else those marked with the button itself or with a
 * row its other counter rules name one by one. A rule for `all` rows names none.
 */
function givesBack(button: Json, list: string, reset: string): boolean {
  const rules = maps(button.rules).flatMap(rule => {
    const target = rule.target
    return isMap(target) && target.kind === 'counters' ? [{ does: rule.does, field: target.field, rows: target.rows }] : []
  })
  const names = (rows: unknown): boolean => Array.isArray(rows) && rows.includes(reset)
  const own = rules.filter(rule => rule.field === list)
  if (own.length > 0) return own.some(rule => rule.does === 'full' && (rule.rows === 'all' || names(rule.rows)))
  return button.id === reset || rules.some(rule => names(rule.rows))
}

/**
 * What a template's file says about uses on its entries.
 *
 * **A long rest gives everything back**, so uses its button would leave spent on
 * the entry are not put there and stay in the counters block, which it refills
 * whole. The community template (v6) gives an entry's uses back only on the one
 * button they name: Second Wind on its feature would still be spent after a
 * night's sleep. A template with no such button leaves both to the player.
 */
export function cardUsesOf(template: unknown): CardUses {
  const out = new Map<string, ReadonlySet<string>>()
  if (!isMap(template)) return out
  const buttons = maps(template.recovery)
  const long = buttons.find(b => b.id === REST_BUTTON.long_rest)
  const short = buttons.find(b => b.id === REST_BUTTON.short_rest)
  for (const { key, type, entry } of maps(template.fields)) {
    if (typeof key !== 'string' || type !== 'entries' || !isMap(entry) || entry.counters !== true) continue
    const on = (button: Json | undefined, reset: string): boolean => !button || givesBack(button, key, reset)
    const { short_rest, long_rest } = REST_BUTTON
    out.set(
      key,
      new Set(['', long_rest, short_rest].filter(reset => on(long, reset) && (reset !== short_rest || on(short, reset)))),
    )
  }
  return out
}

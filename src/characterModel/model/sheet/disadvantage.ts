// How an attack row says its own roll is at Disadvantage: one spelling for
// every row, whoever builds it.

import type { SheetAttack } from './sheet'

/**
 * The row with what hinders it (MYDND-278, MYDND-399, MYDND-416), or the row
 * itself when nothing does.
 *
 * **Both halves or neither.** `disadvantage` is what the roll, the row's arrow
 * and the Strike button read; the line in `properties` is what Atlas's card
 * shows, and the sheet hides it because the arrow says the same.
 */
export function withDisadvantage(row: SheetAttack, sources: readonly string[]): SheetAttack {
  if (sources.length === 0) return row
  return {
    ...row,
    properties: [...row.properties, ...sources.map(s => `Disadvantage: ${s}`)],
    disadvantage: [...sources],
  }
}

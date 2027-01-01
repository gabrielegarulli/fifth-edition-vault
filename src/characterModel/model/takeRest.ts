// What a short or a long rest does to one character: the one rule behind the
// sheet's buttons, the Party page's and the API other plugins call (MYDND-556).

import { restRecovery } from './restRecovery'
import type { Sheet } from './sheet/sheet'
import { shortRestPlan } from './spells/slots'
import { longRest, shortRest, type Vitals } from './vitals'

export type RestKind = 'short' | 'long'

/** The vitals after a rest. The sheet decides what comes back beyond what every rest gives. */
export function takeRest(vitals: Vitals, sheet: Sheet | null, kind: RestKind): Vitals {
  return kind === 'long' ? longRest(vitals, restRecovery(sheet, 'long_rest')) : shortRest(vitals, shortRestPlan(sheet))
}

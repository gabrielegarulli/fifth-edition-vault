// The dice domain's pure surface (MYDND-201): what other domains import from
// outside ui/ and obsidian/. Nothing here reaches React or obsidian, so any test
// loads it in plain Node. Rules: scripts/eslint-domain-order.mjs.

export { isRollable, type EngineGroup, type EngineResult } from './model/groups'
export type { RemoteTable, RemoteThrow, RemoteThrower } from './model/remote'
export { logEntry, rollActivity, type LoggedDie, type RollLogEntry } from './model/rollLog'
export type { OfferCost } from './model/interventions'
export {
  conditionLabel,
  describeRollMode,
  type RollModeInfo,
  rollModes,
  type RollTarget,
  rollWithMode,
} from './model/rollModes'

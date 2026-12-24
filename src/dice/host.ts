// The dice domain's host surface (MYDND-201): what other domains import from
// ui/ and obsidian/ — React, and the Obsidian edges. The pure half is index.ts.
// Rules: scripts/eslint-domain-order.mjs.

export { noteName, resolveAtlasDice, type RollContext } from './obsidian/atlas'
export { createAtlasRoller } from './obsidian/roller'
export { rollAtTable } from './obsidian/table'
export { registerTableLog } from './obsidian/tableLog'
export { DamageValue, NoRolls, Rollable, useRollsOff } from './ui/Rollable'
export { RollProvider, useRollActions, type RollOwner } from './ui/RollContext'
export { InterventionPrompt, RollLog } from './ui/RollLog'
export { RollModeProvider, useRollMode } from './ui/RollModeContext'
export { useRoll, useRollPlace, type RollPlace } from './ui/useRoll'

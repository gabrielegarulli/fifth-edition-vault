// The gm domain's pure surface (MYDND-201): what other domains import from
// outside ui/ and obsidian/. Nothing here reaches React or obsidian, so any test
// loads it in plain Node. Rules: scripts/eslint-domain-order.mjs.

export { GM_CAMPAIGN_DEPENDANTS } from './store/campaignDependants'
export { createEncounters } from './store/encounter'
export { type EncounterPreset, presetLineup } from './store/encounterPresets'
export { createShop } from './store/shop'

// The catalogs domain's pure surface (MYDND-201): what other domains import from
// outside ui/ and obsidian/. Nothing here reaches React or obsidian, so any test
// loads it in plain Node. Rules: scripts/eslint-domain-order.mjs.

export { budgets, type Difficulty, encounterGroups, partyLabel, spentXp } from './model/bestiary'
export { initiativeMod } from './model/statblockRolls'
export {
  type ArtTarget,
  CREATURE_TYPES,
  type CreatureType,
  type TokenArtHost,
  type TypeArtReport,
  TYPE_TOKEN_KEYS,
  type TypeTokenImages,
  type TypeTokenKey,
} from './model/tokenArt'
export { type ArtOutcome, setMonsterImage } from './store/monsterArt'
export { LAYOUT_LABELS, PAGE_OPTIONS, type PageOption, type PageOptions, showsField, sortRows } from './model/pageOptions'

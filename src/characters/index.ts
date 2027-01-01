// The characters domain's pure surface (MYDND-201): what other domains import from
// outside ui/ and obsidian/. Nothing here reaches React or obsidian, so any test
// loads it in plain Node. Rules: scripts/eslint-domain-order.mjs.

export { featDraft, sheetScores } from './model/featDraft'
export { VAULT_SHEET_TEMPLATE_ID, type MirrorCatalogs } from './store/atlasMirror'
export {
  type AtlasApplied,
  type CharacterNoteSettings,
  type CharacterStore,
  DDB_ID_KEY,
  DDB_SOURCE_KEY,
  sanitiseFileName,
} from './store/characters'
export { createCharacterStores, type StoreCatalogs, storeCatalogsOf } from './store/characterStores'
export { createSheetApi, type SheetApi } from './store/sheetApi'
export type { InventoryStore } from './store/inventory'

// The platform domain's pure surface (MYDND-201): what other domains import from
// outside ui/ and obsidian/. Nothing here reaches React or obsidian, so any test
// loads it in plain Node. Rules: scripts/eslint-domain-order.mjs.

export { atlasIsAtLeast, atlasVersion } from './model/atlasVersion'
export {
  bool,
  type Catalog,
  type CatalogRow,
  createCatalog,
  type Detail,
  hasBareTag,
  type HiddenNote,
  num,
  str,
  strList,
} from './model/catalog'
export {
  ARMOUR_MASTERIES_NOTE_LINE,
  BOOK_EVASION_CLASSES,
  BOOK_SAVE_SPELLS,
  COVER_FEATS,
  CORE_CLASS_SOURCES,
  OFFICIAL_CLASS_SOURCES,
  OFFICIAL_SOURCE_TITLES,
  PLUGIN_TITLE,
  PREFERRED_ITEM_SOURCES,
  PUBLIC_REPO,
  QUIRK_COSTS_NOTE_LINE,
  RECONVERT_KEEPS,
  THIRD_PARTY_SOURCE_TITLES,
} from './model/edition'
export { extractFence } from './model/fence'
export { applyFacets, countValues, type Facet, matchAnyField, type Page, paginate } from './model/filter'
export {
  campaignsFolder,
  DEFAULT_CAMPAIGNS_FOLDER,
  DEFAULT_NOTE_FOLDERS,
  DEFAULT_SESSIONS_FOLDER,
  homebrewFolder,
  isRuleFolderKey,
  isUnderFolder,
  LOG_FOLDER,
  mergeNoteFolders,
  normaliseFolder,
  type NoteFoldersSettings,
  resolveRuleFolder,
  RULE_FOLDER_KEYS,
  type RuleFolderKey,
  sessionsFolder,
  touchesFolder,
} from './model/folders'
export type { RequestUrlFn, RequestUrlOptions, RequestUrlResult } from './model/http'
export {
  ART_STYLES,
  type ArtOverride,
  type ArtSet,
  type ArtStyle,
  artKey,
  CONDITION_ART,
  DAMAGE_ART,
  DEFAULT_LOOK,
  DISPLAY_FONTS,
  type DisplayFont,
  failingColours,
  GAME_ART,
  GAME_COLOURS,
  type IconRef,
  type LookSettings,
  mergeLook,
  mergePages,
  type PageLayout,
  pageChanged,
  type PageSettings,
  type PagesSettings,
  parseLookFile,
  RARITY_ART,
  serialiseLook,
  SET_LABELS,
  THEME_BASES,
  type ThemeBase,
} from './model/look'
export {
  addSection,
  type MenuSettings,
  MENU_NAME_MAX,
  mergeMenu,
  movePage,
  moveSection,
  nextIcon,
  nudgePage,
  ownerPath,
  PHONE_TABS,
  removeSection,
  type ResolvedSection,
  resolveMenu,
  sectionOf,
  shiftPage,
  toMenuSettings,
  updateSection,
} from './model/menu'
export { exporterSlug, nameKey, noteSlugs } from './model/names'
export { stripPreamble } from './model/preamble'
export {
  backLabel,
  BUILDER_EDIT_PREFIX,
  BUILDER_NEW_PATH,
  builderEditPath,
  builderSpellsPath,
  catalogRowPath,
  CHARACTER_SHEET_PREFIX,
  CONVERT_PREFIX,
  convertPath,
  destinationFor,
  DESTINATIONS,
  NOTE_BUILDER_PREFIX,
  NOTE_EDIT_PREFIX,
  noteEditPath,
  noteBuilderPath,
  OPEN_ROW_PARAM,
  type PaneTarget,
  parseConvertPath,
  restoredPath,
  sheetPath,
  SPELLS_STEP_HASH,
  tabFor,
} from './model/routes'
export { reasonOf, reported } from './model/reported'
export { rulesSource } from './model/rulesFolder'
export { sameValue } from './model/sameValue'
export type { ParseYaml, VaultChanges, VaultSource } from './model/source'
export { type Changes, memoOnChanges } from './model/changes'
export { FenceUnreadableError, mappingForWrite, mappingListForWrite, readFenceForWrite } from './store/fenceForWrite'
export { fromYaml, noteName, parseNote, serialiseNote, setFence, setFenceText, toYaml, uniqueName } from './store/note'
export type { NoteRef, StateVault } from './store/vault'
export { createOnly } from './store/vault'

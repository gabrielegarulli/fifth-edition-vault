// The entity kinds and their folders: a module of their own, so an importer
// can read them without importing this index, which imports the importers.
export { FIVEETOOLS_ENTITY_FOLDERS, fiveEToolsFolderFor, type FiveEToolsEntityKind } from './entityFolders'

// Coordinator & file handling
export { describeImport, FiveEToolsImportCoordinator, isWritableVault, type ImportProgress, type ImportReport } from './importCoordinator'
export { collectImportPaths, readImportFile, IMPORT_CATEGORIES, type ParsedImportFile, type VaultAdapter } from './fileHandler'

// Entity Importers
export { importFeats, type FeatImportReport, type FeatVault } from './importers/featImporter'
export { importSpells, type SpellImportReport, type SpellVault } from './importers/spellImporter'
export { importMonsters, type MonsterImportReport, type MonsterVault } from './importers/monsterImporter'
export { importItems, type ItemImportReport, type ItemVault } from './importers/itemImporter'
export { importConditions } from './importers/conditionImporter'
export { importOptionalFeatures } from './importers/optionalFeatureImporter'
export { importLanguages } from './importers/languageImporter'
export { importBackgrounds, type BackgroundImportReport, type BackgroundVault } from './importers/backgroundImporter'
export { importSpecies, type SpeciesImportReport, type SpeciesVault } from './importers/speciesImporter'
export { importClasses, ClassImporter, type ClassImportReport, type ClassVault } from './importers/classImporter'
export { type WritableVault } from './importers/entityImporter'

// Mappers & Routing
export { mapFeat } from './mappers/featMapper'
export { mapCondition } from './mappers/conditionMapper'
export { mapOptionalFeature } from './mappers/optionalFeatureMapper'
export { mapLanguage } from './mappers/languageMapper'
export { mapSpell, preprocessSpellTags } from './mappers/spellMapper'
export { mapMonster, preprocessMonsterTags } from './mappers/monsterMapper'
export { mapBackground } from './mappers/backgroundMapper'
export { mapSpecies } from './mappers/speciesMapper'
export { mapClass, type ClassMapContext } from './mappers/classMapper'
export { mapSubclass, type SubclassMapContext } from './mappers/subclassMapper'
export {
  mapItem,
  mapMagicItem,
  isMagicItem,
  isExcludedItem,
  isTreasureItem,
  itemKind,
  routeItemCategory,
  routeItemKind,
  shouldExcludeItem,
  type ItemKind,
} from './mappers/itemMapper'
export { mapMagicItem as mapMagicItemRecord } from './mappers/items/magicItemMapper'
export { mapOtherItem } from './mappers/items/otherItemMapper'
export { mapGear, mapAdventuringGear } from './mappers/items/gearMapper'
export { mapWeapon } from './mappers/items/weaponMapper'
export { mapArmorItem, mapArmor, mapArmorOrShield, mapShield } from './mappers/items/armorMapper'

// Helpers actively consumed by unit tests
export { armorAc, armorTypeName, costCopper } from './helpers/items/armorHelpers'
export { cleanGearTags, gearCostCopper, gearEntriesText, gearTypeName } from './helpers/items/gearHelpers'
export { cleanInlineTags as cleanMagicItemInlineTags } from './helpers/items/magicItemHelpers'
export { otherItemCostCopper, otherItemTypeName } from './helpers/items/otherItemHelpers'
export { weaponDamageType, weaponProperties, weaponMastery } from './helpers/items/weaponHelpers'

// Types
export { DISEASE_MARK } from './types'
export type { FiveEToolsCategory, FiveEToolsRecord, ImportCandidate, ImportFile, MappedNote } from './types'

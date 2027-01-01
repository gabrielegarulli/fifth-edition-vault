// The characters domain's host surface (MYDND-201): what other domains import from
// ui/ and obsidian/ — React, and the Obsidian edges. The pure half is index.ts.
// Rules: scripts/eslint-domain-order.mjs.

export { registerAtlasCounterFold } from './obsidian/atlasCounterFold'
export { atlasHost, installVaultSheetTemplate } from './obsidian/atlasTemplate'
export { renderCharsheetFence } from './obsidian/charsheetFence'
export { characterNoteStores } from './obsidian/noteStores'
export { pickVaultImage } from './obsidian/pickVaultImage'
export { SHEET_FENCE } from './obsidian/sheetFenceName'
export { registerSheetRulesResync } from './obsidian/sheetRulesResync'
export {
  type CharacterSaveHost,
  convertDdbCharacter,
  type ConvertInput,
  rebuildVaultCharacter,
  saveVaultCharacter,
} from './obsidian/vaultCharacterActions'
export { Portrait } from './ui/CharacterCard'
export { useCharacterRollModes } from './ui/characterRollModes'
export { CharacterSheet } from './ui/CharacterSheet'
export { ExhaustionStepper } from './ui/ExhaustionStepper'
export { default as CharacterSheetPage, CharacterSheetView } from './ui/CharacterSheetPage'
export { default as CharactersPage } from './ui/CharactersPage'
export {
  type ArmourMasteriesSlot,
  type CharactersHost,
  CharactersProvider,
  type DdbRosterSlot,
  useCharacters,
  useOptionalCharacters,
} from './ui/context'
export { FeatQuestions, useFeatQuestions } from './ui/FeatQuestions'
export { FeatureList } from './ui/FeatureList'
export { useRoster } from './ui/hooks/useRoster'
export { useVaultCharacterJson } from './ui/hooks/useVaultCharacterJson'
export { PartyInitiativeButton } from './ui/PartyInitiative'

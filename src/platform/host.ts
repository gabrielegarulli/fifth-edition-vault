// The platform domain's host surface (MYDND-201): what other domains import from
// ui/ and obsidian/ — React, and the Obsidian edges. The pure half is index.ts.
// Rules: scripts/eslint-domain-order.mjs.

export { ObsidianProvider, openNote, resourceUrl, useObsidian, useOptionalObsidian } from './obsidian/ObsidianContext'
export { obsidianParseYaml, ObsidianVaultSource } from './obsidian/source'
export type { OnlineSettings, SettingRow, SettingsGroup } from './obsidian/settingDefinitions'
export { ObsidianStateVault } from './obsidian/stateVault'
export { detachVaultJournal, vaultJournal } from './obsidian/vaultJournal'
export { watchDetach } from './obsidian/watchDetach'
export type { AccountHost } from './ui/accountHost'
export { ArtMark, markIcon, type MarkIcon, markUri, SetMark, useSchoolArt } from './ui/ArtMark'
export { PlatformProvider, useOptionalPlatform, usePlatform } from './ui/context'
export { ColourField, PALETTE } from './ui/ColourField'
export { Empty } from './ui/controls'
export { DetailLoading, DetailPane, PropRow, Prose, Section } from './ui/DetailPane'
export { bumpVaultGeneration } from './ui/hooks/generationBus'
export { useActiveCampaign, useCampaigns, useCampaignValuePercent, useSourcesOff } from './ui/hooks/useCampaigns'
export { useDetail } from './ui/hooks/useDetail'
export { useDetails } from './ui/hooks/useDetails'
export { useElementWidth } from './ui/hooks/useElementWidth'
export { type FacetSet, useFacetSet } from './ui/hooks/useFacetSet'
export { useCatalogRows, useVaultGeneration, type VaultGenerationOptions } from './ui/hooks/useVaultGeneration'
export { type DeviceStore, DeviceProvider, memoryDeviceStore, useDeviceStore } from './ui/device'
export { Icon } from './ui/Icon'
export {
  type LookHost,
  LookProvider,
  LookScope,
  type LookState,
  memoryLookHost,
  useColorScheme,
  useLook,
  useMenu,
  usePageSettings,
  useRememberedFilter,
  withPage,
} from './ui/look'
export { Markdown } from './ui/Markdown'
export { MenuButton, type MenuEntry, MenuPanel } from './ui/MenuButton'
export { type PaneHost, PaneProvider, useGo, useOpenInTab, useRouteLink } from './ui/pane'
export { requestSearch, useSearchRequest } from './ui/searchRequest'
export { SCHOOL_ART, SCHOOL_CLIP, SCHOOL_SPLATTER, type SchoolIconName } from './ui/schoolIcons.generated'
export { type OpenSettings, SettingsOpenerContext, useOpenSettings } from './ui/settingsOpener'
export { containTab, focusFirstButton, useFocusReturn, usePopup } from './ui/usePopup'

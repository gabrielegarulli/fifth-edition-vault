// The platform domain's host surface (MYDND-201): what other domains import from
// ui/ and obsidian/ — React, and the Obsidian edges. The pure half is index.ts.
// Rules: scripts/eslint-domain-order.mjs.

export { atlasApi } from './obsidian/atlasApi'
export { createFolderOnDisk } from './obsidian/folders'
export { ObsidianProvider, openNote, resourceUrl, useObsidian } from './obsidian/ObsidianContext'
export { obsidianParseYaml, ObsidianVaultSource } from './obsidian/source'
export { saveWhenTyped } from './obsidian/saveWhenTyped'
export type { OnlineSettings, SettingRow, SettingsGroup } from './obsidian/settingDefinitions'
export { ObsidianStateVault } from './obsidian/stateVault'
export { waitUntilIndexed } from './obsidian/indexed'
export { detachVaultJournal, vaultJournal } from './obsidian/vaultJournal'
export { watchDetach } from './obsidian/watchDetach'
export type { AccountHost } from './ui/accountHost'
export { ArtMark, markIcon, SetMark, useSchoolArt } from './ui/ArtMark'
export { ColourField } from './ui/ColourField'
export { Empty } from './ui/controls'
export { DetailLoading, DetailPane, PropRow, Prose, ReadFailed, Section } from './ui/DetailPane'
export { bumpVaultGeneration } from './ui/hooks/generationBus'
export { changesNote, useDetail } from './ui/hooks/useDetail'
export { useDetails } from './ui/hooks/useDetails'
export { useElementWidth } from './ui/hooks/useElementWidth'
export { type FacetSet, useFacetSet } from './ui/hooks/useFacetSet'
export { useCatalogRows, useVaultGeneration } from './ui/hooks/useVaultGeneration'
export { type DeviceStore, DeviceProvider, useDeviceStore } from './ui/device'
export { type HostPage, HostPagesContext, useDestinations, useHostPages } from './ui/hostPages'
export { Icon } from './ui/Icon'
export {
  type LookHost,
  LookProvider,
  LookScope,
  type LookState,
  useLook,
  useMenu,
  usePageSettings,
  withPage,
} from './ui/look'
export { Markdown } from './ui/Markdown'
export { MenuButton, type MenuEntry, MenuPanel } from './ui/MenuButton'
export { type PaneHost, PaneProvider, useGo, useOpenInTab, useRouteLink } from './ui/pane'
export { requestSearch, searchFor, useSearchRequest } from './ui/searchRequest'
export { SCHOOL_ART, type SchoolIconName } from './ui/schoolIcons.generated'
export { SettingsOpenerContext, useOpenSettings } from './ui/settingsOpener'
export { containTab, focusFirstButton, useFocusReturn, usePopup } from './ui/usePopup'

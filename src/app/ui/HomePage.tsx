// Home, at /: the vault search, alone (MYDND-334).

import { catalogCounts } from '../../compendium'
import { useCompendium } from '../../compendium/host'
import { SrdSetupCard } from '../../catalogs/host'
import { PLUGIN_TITLE } from '../../platform'
import { useCatalogRows } from '../../platform/host'
import { SpotlightSearch } from '../../search/host'
import { useBuilderKinds, useSrdNotes } from './context'
import { useActiveCampaign } from '../../campaign/host'

/**
 * Home, at `/`: board A of the "Home search" canvas (MYDND-334), the search
 * and nothing else. It replaced the campaign desk of MYDND-98 (the library,
 * the table, the workshop): every one of its ways in is a page in the nav, and
 * the search finds each page, catalog entry, character and session note by
 * name.
 *
 * The header keeps the title and the open campaign. The SRD edition's
 * first-run card (MYDND-185) sits under the empty box, since an empty vault
 * gives the search nothing to find.
 */
export default function HomePage() {
  const compendium = useCompendium()
  const campaign = useActiveCampaign()
  const srdNotes = useSrdNotes()
  const builderKinds = useBuilderKinds()
  // Only the SRD edition's first-run card shows it, so only that edition counts (MYDND-465).
  const total = useCatalogRows(
    () => [Object.values(catalogCounts(compendium)).reduce((a, b) => a + b, 0)],
    () => Boolean(true),
  )[0]

  return (
    <div className="bst">
      <header className="bst-header">
        <h1 className="bst-title">{PLUGIN_TITLE}</h1>
        <span className="bst-hm-campaign">
          <span className="bst-mono bst-muted">CAMPAIGN</span>
          <strong>{campaign?.name ?? 'none open'}</strong>
        </span>
      </header>
      <SpotlightSearch builderKinds={builderKinds}>
        {/* The SRD edition's first run: Obsidian installs none of the notes (MYDND-185). */}
        {srdNotes ? <SrdSetupCard srd={srdNotes} total={total} /> : null}
      </SpotlightSearch>
    </div>
  )
}

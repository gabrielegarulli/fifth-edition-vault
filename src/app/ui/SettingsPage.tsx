// The Settings page: the active campaign's rules, the 5etools import and, in
// the full edition, the harvest log's import.

import { useRef, useState } from 'react'

import { useElementWidth } from '../../platform/host'
import { CampaignSections } from './settings/CampaignSections'
import { DdbSection, FiveEToolsSection } from './settings/ImportSections'
import { type SectionId } from './settings/primitives'

/**
 * Settings — the campaign's own rules, and, in the full plugin, the harvest
 * log's one-off import (`harvesting/ui/HarvestLogSection`).
 *
 * Pulled forward out of Phase 5, with only its campaign section: a setting with
 * no way to change it is an abstraction, and this phase's whole claim is that
 * the three rules a campaign plays by are now real and readable. The GM pages
 * (`/gm/*`), the player surfaces and everything else `the-vault`'s
 * `SettingsPage` carries stay in Phase 5.
 *
 * ## The board (MYDND-97)
 *
 * The "Settings · campaign, rules, import" board of the all-sections canvas, on
 * `.bst` like every other page — which retires the `setting-item` classes this
 * page borrowed from Obsidian. A section list on the left; each section names
 * the file it writes to; the campaigns are a radio group of cards with the
 * create form as the last card; the rules show what each rarity is worth at the
 * campaign's percentage. The D&D Beyond settings are **not** drawn as controls
 * here: they are `data.json`'s, edited in Obsidian's settings tab, and this
 * section says so.
 */
export default function SettingsPage() {
  const [paneRef, width] = useElementWidth<HTMLDivElement>()
  const narrow = width > 0 && width < WIDE_WIDTH
  const [current, setCurrent] = useState<SectionId>('campaign')
  const scroller = useRef<HTMLDivElement | null>(null)

  // The page owns its scroller, so a jump is a `scrollTop` on it — never
  // `scrollIntoView`, which also scrolls whatever Obsidian has around the pane.
  const jump = (id: SectionId): void => {
    setCurrent(id)
    const box = scroller.current
    const target = box?.querySelector<HTMLElement>(`[data-section="${id}"]`)
    if (box && target) box.scrollTop = target.offsetTop - box.offsetTop - 16
  }

  return (
    <div ref={paneRef} className="bst">
      <header className={narrow ? 'bst-header bst-header--narrow' : 'bst-header'}>
        <h1 className="bst-title">Settings</h1>
        <span className="bst-note">Each section says which file it writes to</span>
      </header>
      <div className="bst-body">
        {!narrow && (
          <nav aria-label="Settings sections" className="bst-st-nav">
            {SECTIONS.map(s => (
              <button
                key={s.id}
                type="button"
                aria-current={current === s.id ? 'true' : undefined}
                className="bst-plain bst-st-navitem"
                onClick={() => jump(s.id)}
              >
                <span className="bst-st-navlabel">{s.label}</span>
                <span className="bst-st-navsub">{s.sub}</span>
              </button>
            ))}
          </nav>
        )}
        <div
          ref={scroller}
          className={narrow ? 'my-dnd-vault__scroll bst-st-main bst-st-main--narrow' : 'my-dnd-vault__scroll bst-st-main'}
        >
          <CampaignSections narrow={narrow} />
          <DdbSection narrow={narrow} />
          <FiveEToolsSection narrow={narrow} />
          {/* The harvest log is private (MYDND-200): guarded in place, so the SRD
              edition, which has no harvesting, drops the section and its import. */}
          {null}
        </div>
      </div>
    </div>
  )
}

const SECTIONS: readonly { id: SectionId; label: string; sub: string }[] = [
  { id: 'campaign', label: 'Campaign', sub: 'Which one is open' },
  { id: 'rules', label: 'Rules', sub: 'What this campaign plays by' },
  { id: 'ddb', label: 'D&D Beyond', sub: 'Where imports land' },
  { id: '5etools', label: '5etools', sub: 'Import rules data' },
  ...([]),
]

/** Below this the section list goes and the sections stack (the narrow board). */
const WIDE_WIDTH = 720

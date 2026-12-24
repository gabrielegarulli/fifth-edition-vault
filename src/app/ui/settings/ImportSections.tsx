// Import sections on the Settings page: the D&D Beyond pointer to Obsidian's
// plugin settings tab, and the 5etools JSON importer form.

import { useState } from 'react'

import { useCompendium } from '../../../compendium/host'
import { describeImport, IMPORT_CATEGORIES, type ImportProgress, type ImportReport } from '../../../importers'
import { PLUGIN_TITLE, reasonOf, reported } from '../../../platform'
import { useFiveEToolsImport } from '../context'
import { useNativeSettings } from './native'
import { Problem, Section } from './primitives'

/**
 * The D&D Beyond import's settings are in `data.json`, and they are set in
 * Obsidian's own settings tab — the surface for that file. This section says
 * so rather than drawing a second set of controls over the same values: two
 * editors for one setting is how they come to disagree (MYDND-97).
 */
export function DdbSection({ narrow }: { narrow: boolean }) {
  // In the plugin the settings modal draws the tab's own rows under this
  // (MYDND-357); the web build has no plugin to keep them.
  const here = useNativeSettings()?.sections.includes('characters')
  return (
    <Section id="ddb" title="D&D Beyond import" file="plugin data.json" narrow={narrow}>
      {here ? (
        <p className="bst-note">
          This machine&rsquo;s, not the campaign&rsquo;s: they live with the plugin, and Settings → Community plugins →{' '}
          {PLUGIN_TITLE} shows the same rows.
        </p>
      ) : (
      <div className="bst-st-pointer">
        <strong>Set in Obsidian&rsquo;s settings</strong>
        <span className="bst-note">
          Character folder, portrait folder, linking tokens to Atlas, downloading portraits and the relay server are this
          machine&rsquo;s, not the campaign&rsquo;s — so they live with the plugin, under Settings → Community plugins →
          {PLUGIN_TITLE}.
        </span>
      </div>
      )}
    </Section>
  )
}

/**
 * The 5etools importer (fifth-edition-vault#33, MYDND-287): JSON in the vault
 * into notes under `<homebrew>/5etools/<kind>`, never inside the SRD 5.2.1
 * folder. The folder shown is the one the importer writes to, read from the
 * note folders setting, and the status line keeps the last run's counts.
 */
export function FiveEToolsSection({ narrow }: { narrow: boolean }) {
  const importer = useFiveEToolsImport()
  const compendium = useCompendium()
  const [path, setPath] = useState('')
  const [report, setReport] = useState<ImportReport | null>(null)
  const [category, setCategory] = useState<(typeof IMPORT_CATEGORIES)[number]['value']>('spells')
  const isFile = path.trim().toLowerCase().endsWith('.json')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState<ImportProgress | null>(null)
  const [error, setError] = useState<string | null>(null)

  const runImport = async () => {
    if (!importer || !path.trim()) return
    setBusy(true)
    setError(null)
    setProgress(null)
    setReport(null)
    try {
      setReport(await importer(path.trim(), isFile ? category : undefined, setProgress))
    } catch (cause) {
      setError(reported('GBQ8Q4', reasonOf(cause), cause))
    } finally {
      setBusy(false)
      setProgress(null)
    }
  }

  const folder = `${compendium.homebrewFolder()}/5etools/<kind>`

  return (
    <Section id="5etools" title="5etools import" file={folder} narrow={narrow}>
      <div className="bst-st-pointer">
        <strong>Saved to {folder}</strong>
        <span className="bst-note">
          Imported spells, monsters, feats and items are written under your homebrew folder, apart from the SRD 5.2.1
          notes. A record already in SRD 5.2.1, or one whose note exists, is skipped.
        </span>
      </div>
      {!importer && <span className="bst-note">The import runs in the Obsidian plugin, which can read your vault.</span>}
      {error && <Problem>{error}</Problem>}
      <label className="bst-field">
        <span className="bst-field-label">5etools folder or JSON file, in this vault</span>
        <input
          type="text"
          value={path}
          placeholder="5etools/data/spells"
          className="bst-input"
          onChange={event => setPath(event.target.value)}
          spellCheck={false}
        />
      </label>
      {isFile && (
        <label className="bst-field">
          <span className="bst-field-label">What the file holds</span>
          <select
            className="bst-input"
            value={category}
            onChange={event => setCategory(event.target.value as typeof category)}
          >
            {IMPORT_CATEGORIES.map(option => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        className="bst-plain bst-btn-primary bst-btn-sm"
        disabled={!importer || !path.trim() || busy}
        onClick={() => void runImport()}
      >
        {progress
          ? `${progress.file} (${progress.current} / ${progress.total})`
          : busy
            ? 'Importing…'
            : 'Import 5etools Data'}
      </button>
      <p role="status" className="bst-note">
        {progress
          ? `Importing ${progress.file} (${progress.current} of ${progress.total})`
          : busy
            ? 'Importing…'
            : report
              ? describeImport(report)
              : ''}
      </p>
    </Section>
  )
}
